import {constants} from 'node:fs';
import {lstat, mkdir, open} from 'node:fs/promises';
import path from 'node:path';
import {crc32} from 'node:zlib';

const PERIOD = 30_000;
const SLOTS = 7 * 24 * 60 * 60_000 / PERIOD;
const ranges = new Map([['1h', [120, 30]], ['6h', [180, 120]], ['24h', [288, 300]], ['7d', [336, 1800]]]);
const tick = at => Math.floor(at / PERIOD);

// A single writer owns this private cache. No business tables, query strings or
// record IDs. A partial write loses at most its own slot, never adjacent samples.
function diskCache(directory, fields) {
  const filename = path.join(directory, 'ring-v1.bin');
  const header = Buffer.from('OSL-monitor-v1:' + fields.join(',') + '\n');
  const size = 8 * (fields.length + 1) + 4; // timestamp, doubles (NaN = missing), CRC
  const offset = index => header.length + index * size;
  let identity;

  async function withFile(create, fn) {
    const dir = await lstat(directory);
    if (!dir.isDirectory() || (dir.mode & 0o777) !== 0o700 || dir.uid !== process.getuid()) throw Error('Unsafe cache directory');
    const flags = constants.O_RDWR | constants.O_NOFOLLOW | constants.O_NONBLOCK;
    const file = await open(filename, create ? flags | constants.O_CREAT | constants.O_EXCL : flags, 0o600);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.nlink !== 1 || (stat.mode & 0o777) !== 0o600 || stat.uid !== dir.uid ||
          stat.size > offset(SLOTS) || (identity && (identity.dev !== stat.dev || identity.ino !== stat.ino))) {
        throw Error('Unsafe cache file');
      }
      await fn(file, stat.size);
      identity = stat;
    } finally {
      await file.close();
    }
  }

  async function write(file, bytes, position) {
    const {bytesWritten} = await file.write(bytes, 0, bytes.length, position);
    if (bytesWritten !== bytes.length) throw Error('Incomplete cache write');
  }

  return {
    async read(restore) {
      if (!path.isAbsolute(directory) || !constants.O_NOFOLLOW) throw Error('Unsupported cache path');
      try { await mkdir(directory, {mode: 0o700}); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      try {
        await withFile(false, async (file, length) => {
          const bytes = Buffer.alloc(length);
          const {bytesRead} = await file.read(bytes, 0, length, 0);
          if (bytesRead !== length || !bytes.subarray(0, header.length).equals(header)) throw Error('Invalid cache header');
          for (let i = 0; offset(i + 1) <= length; i++) {
            const at = bytes.readDoubleLE(offset(i));
            if (!Number.isSafeInteger(at) || at < 0 || tick(at) % SLOTS !== i) continue;
            const data = bytes.subarray(offset(i), offset(i + 1) - 4);
            if (bytes.readUInt32LE(offset(i + 1) - 4) !== crc32(data)) continue;
            restore(at, j => data.readDoubleLE(8 * (j + 1)));
          }
        });
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        await withFile(true, file => write(file, header, 0));
      }
    },
    async save(index, sample) {
      const bytes = Buffer.alloc(size);
      sample.forEach((value, j) => bytes.writeDoubleLE(value, 8 * j));
      bytes.writeUInt32LE(crc32(bytes.subarray(0, -4)), size - 4);
      await withFile(false, file => write(file, bytes, offset(index)));
    }
  };
}

export function createMonitorHistory({directory, fields}) {
  const keys = [...new Set(fields)].sort();
  if (!keys.length || keys.length > 64 || keys.some(k => typeof k !== 'string' || !/^[a-zA-Z]\w{0,63}$/.test(k) || k === 'at')) {
    throw TypeError('Invalid monitor fields');
  }
  // Store the week as contiguous numeric rows, not 20,160 JS dictionaries.
  const stride = keys.length + 1;
  let slots;
  let cache = null;
  let latest = null;

  function record(at, read) {
    if (!Number.isSafeInteger(at) || at < 0) return;
    slots ??= new Float64Array(SLOTS * stride).fill(NaN);
    const offset = tick(at) % SLOTS * stride;
    if (slots[offset] >= at) return;
    slots[offset] = at;
    keys.forEach((key, j) => {
      const value = read(j);
      slots[offset + j + 1] = Number.isFinite(value) && (key !== 'dbOk' || value === 0 || value === 1) ? value : NaN;
    });
    const row = slots.subarray(offset, offset + stride);
    if (!latest || at > latest[0]) latest = row;
    return row;
  }

  return {
    async load(now = Date.now()) {
      if (!directory) return;
      try {
        const disk = diskCache(directory, keys);
        await disk.read((at, read) => {
          if (at <= now && tick(at) > tick(now) - SLOTS) record(at, read);
        });
        cache = disk;
      } catch {
        cache = null;
      }
    },
    async append(sample) {
      const point = record(sample?.at, j => sample[keys[j]]);
      if (!cache || !point) return;
      try { await cache.save(tick(point[0]) % SLOTS, point); }
      catch { cache = null; }
    },
    snapshot(range, now = Date.now(), previous) {
      if (!ranges.has(range)) throw RangeError('Invalid monitor range');
      const [count, bucketSeconds] = ranges.get(range);
      const width = bucketSeconds * 1000 / PERIOD;
      const first = (Math.floor(tick(now) / width) - count + 1) * width;
      // A poll can fall between samples. Still invalidate on bucket rollover,
      // persistence loss or stale sample expiry, even when collection stalls.
      const fresh = latest && latest[0] <= now && tick(latest[0]) > tick(now) - SLOTS;
      const revision = [range, first, fresh ? latest[0] : '-', Number(!!cache)].join(':');
      if (previous === revision) return {revision, unchanged:true};
      const points = Array.from({length: count}, (_, index) => {
        const start = first + index * width;
        const point = {at: start * PERIOD};
        const offsets = [];
        for (let i = start; i < start + width; i++) {
          const offset = i % SLOTS * stride;
          const at = slots?.[offset];
          if (at <= now && tick(at) === i) offsets.push(offset);
        }
        keys.forEach((key, j) => {
          let n = 0, total = 0;
          for (const offset of offsets) {
            const value = slots[offset + j + 1];
            if (Number.isNaN(value)) continue;
            total += value;
            n++;
          }
          // A single failed probe must not disappear in a long bucket.
          point[key] = !n ? null : key === 'dbOk' ? Number(total === n) : total / n;
        });
        return point;
      });
      let current = null;
      if (fresh) {
        current = {at: latest[0]};
        keys.forEach((key, j) => { current[key] = Number.isNaN(latest[j + 1]) ? null : latest[j + 1]; });
      }
      return {revision, persistent: !!cache, latest: current, bucketSeconds, points};
    }
  };
}
