import test from 'node:test';
import assert from 'node:assert/strict';
import { createResourceSampler } from '../server/monitor-resources.mjs';

const missing = code => Object.assign(new Error(code), { code });

function fixture() {
  const f = {
    now: 1000, user: 10, idle: 20, micros: 5000, cores: 2,
    name: 'primary0', rx: 1000n, tx: 3000n, wal: 32,
    runtime: {
      platform: 'linux', cpuUsage: () => ({ user: f.micros, system: 100 }),
      memoryUsage: { rss: () => 4096 }, uptime: () => 42,
    },
    system: {
      cpus: () => Array.from({ length: f.cores }, () => ({
        times: { user: f.user, idle: f.idle, nice: 0, sys: 10, irq: 0 },
      })),
      loadavg: () => [1, 0.5, 0.1], totalmem: () => 8192, freemem: () => 2048, uptime: () => 12345,
    },
    files: {
      readFile: async path => {
        if (path === '/proc/meminfo') return 'MemFree:        2 kB\nMemAvailable:   5 kB\n';
        if (path === '/proc/net/route') return [
          'lo 00000000 0 0001 0 0 0 00000000',
          'docker0 00FFFFFF 0 0001 0 0 0 FFFFFF00',
          'down 00000000 0 0000 0 0 0 00000000',
          'backup 00000000 0 0003 0 0 999 00000000',
          f.name + '\t00000000\t0\t0003\t0\t0\t100\t00000000',
        ].join('\n');
        if (path === '/proc/net/dev') return ['lo', 'docker0', 'backup', 'down', f.name]
          .map(n => '  ' + n + ': ' + (n === f.name ? f.rx : 888) + ' 0 0 0 0 0 0 0 ' + f.tx + ' 0 0')
          .join('\n');
        throw missing('ENOENT');
      },
      statfs: async path => path === '/data' ? { blocks: 100, bfree: 65, bavail: 60, bsize: 1024 } : null,
      lstat: async path => {
        if (path === '/data/test.db') return { isFile: () => true, size: 8192 };
        if (path === '/data/test.db-wal' && f.wal !== null) return { isFile: () => true, size: f.wal };
        throw missing('ENOENT');
      },
    },
  };
  f.sample = createResourceSampler({
    clock: () => f.now, ...f, dataDirectory: '/data', databasePath: '/data/test.db',
  });
  return f;
}

test('first sample only exposes numeric summaries, available memory, disk reserve and SQLite WAL', async () => {
  const f = fixture();
  assert.deepEqual(await f.sample(), {
    hostCpu: null, cores: 2, uptime: 12345,
    memoryUsed: 3072, memoryTotal: 8192, memoryPct: 37.5,
    diskUsed: 35840, diskTotal: 102400, diskFree: 61440, diskPct: 35,
    rxBps: null, txBps: null, load1: 1, load5: 0.5, load15: 0.1,
    processCpu: null, processRss: 4096, processUptime: 42, dbBytes: 8224,
  });
  f.wal = null;
  assert.equal((await f.sample()).dbBytes, 8192);
});

test('rates use monotonic elapsed time, one default route, and 100% process CPU per core', async () => {
  const f = fixture();
  f.rx = 2n ** 55n;
  await f.sample();
  f.now += 4000;
  f.user += 1000;
  f.idle += 3000;
  f.micros += 6000000;
  f.rx += 103n;
  f.tx += 520n;
  const s = await f.sample();
  assert.equal(s.hostCpu, 25);
  assert.equal(s.processCpu, 150);
  assert.equal(s.rxBps, 25.75);
  assert.equal(s.txBps, 130);
});

test('counter resets and default-route or CPU changes never generate spikes or zero estimates', async () => {
  const f = fixture();
  await f.sample();
  f.now += 1000;
  f.rx = 0n;
  f.user = f.micros = 0;
  const reset = await f.sample();
  assert.equal(reset.rxBps, null);
  assert.equal(reset.txBps, 0);
  assert.equal(reset.processCpu, null);
  assert.equal(reset.hostCpu, null);
  f.now += 1000;
  f.name = 'alternate';
  f.cores = 4;
  const changed = await f.sample();
  assert.equal(changed.hostCpu, null);
  assert.equal(changed.rxBps, null);
  assert.equal(changed.txBps, null);
  assert.equal(changed.processCpu, 0);
  f.rx += 1n;
  assert.equal((await f.sample()).rxBps, null);
});

test('missing OS sources fall back independently; unavailable rates need two good reads again', async () => {
  const f = fixture();
  await f.sample();
  const good = { ...f.files };
  f.files.statfs = f.files.lstat = f.files.readFile = async () => { throw missing('EACCES'); };
  f.now += 1000;
  const unavailable = await f.sample();
  assert.equal(unavailable.memoryUsed, 6144);
  assert.equal(unavailable.diskPct, null);
  assert.equal(unavailable.rxBps, null);
  assert.equal(unavailable.dbBytes, null);
  assert.equal(unavailable.processRss, 4096);
  Object.assign(f.files, good);
  f.now += 1000;
  assert.equal((await f.sample()).rxBps, null);
  f.now += 1000;
  assert.equal((await f.sample()).rxBps, 0);
});

test('non-Linux sources need no kernel files, missing values are null not known zero', async () => {
  const f = fixture();
  f.runtime.platform = 'darwin';
  f.system.cpus = () => [];
  f.system.loadavg = () => { throw missing('ENOTSUP'); };
  f.runtime.cpuUsage = () => { throw missing('ENOTSUP'); };
  let reads = 0;
  f.files.readFile = () => { reads++; };
  f.files.lstat = async () => ({ isFile: () => false });
  await f.sample();
  f.now += 30000;
  const s = await f.sample();
  assert.equal(reads, 0);
  assert.equal(s.cores, null);
  assert.equal(s.memoryUsed, 6144);
  for (const field of ['rxBps', 'txBps', 'load1', 'load5', 'load15', 'processCpu', 'hostCpu', 'dbBytes']) {
    assert.equal(s[field], null);
  }
});
