import fs from 'node:fs/promises';
import os from 'node:os';

const valid = value => Number.isFinite(value) && value >= 0;
const number = value => valid(value) ? value : null;
const percent = (part, total) => valid(part) && total > 0 ? 100 * part / total : null;

function read(fn) {
  try { return fn(); } catch { return null; }
}

async function optional(fn) {
  try { return await fn(); } catch { return null; }
}

function cpuTicks(cpus) {
  if (!cpus?.length) return null;
  const ticks = { cores: cpus.length, busy: 0, idle: 0 };
  for (const { times } of cpus) {
    ticks.busy += times.user + times.nice + times.sys + times.irq;
    ticks.idle += times.idle;
  }
  return ticks;
}

function hostPercent(before, after) {
  if (!before || before.cores !== after?.cores) return null;
  const busy = after.busy - before.busy;
  const idle = after.idle - before.idle;
  return valid(idle) ? percent(busy, busy + idle) : null;
}

// Use one active default route, not a sum of bridges, veth pairs and loopback.
// The interface name and kernel counters never leave this closure.
async function network(files) {
  const [routes, devices] = await Promise.all([
    files.readFile('/proc/net/route', 'utf8'),
    files.readFile('/proc/net/dev', 'utf8'),
  ]);
  let name;
  let best = Infinity;
  for (const row of routes.trim().split('\n')) {
    const [iface, destination, , flags, , , metric, mask] = row.trim().split(/\s+/);
    if (destination !== '00000000' || mask !== '00000000' || iface === 'lo') continue;
    if ((parseInt(flags, 16) & 0x201) === 1 && Number(metric) < best) {
      name = iface;
      best = Number(metric);
    }
  }
  if (!name) return null;
  const line = devices.split('\n').find(row => row.trimStart().startsWith(name + ':'));
  if (!line) return null;
  const fields = line.slice(line.indexOf(':') + 1).trim().split(/\s+/);
  if (!/^\d+$/.test(fields[0]) || !/^\d+$/.test(fields[8])) return null;
  return { name, rx: BigInt(fields[0]), tx: BigInt(fields[8]) };
}

async function databaseBytes(files, path) {
  async function size(file) {
    const stat = await files.lstat(file);
    if (!stat.isFile()) throw new Error('Not a regular file');
    return stat.size;
  }
  const main = await size(path);
  try { return main + await size(path + '-wal'); }
  catch (error) {
    if (error.code === 'ENOENT') return main;
    throw error;
  }
}

// Missing or reset counters have no rate until two consecutive reads succeed.
// Read only kernel metrics and file metadata; never query any application data.
export function createResourceSampler({
  dataDirectory, databasePath, system = os, runtime = process,
  files = fs, clock = () => performance.now(),
} = {}) {
  let previous;
  return async function sample() {
    const now = clock();
    const cpu = read(() => cpuTicks(system.cpus()));
    const usage = read(() => runtime.cpuUsage());
    const micros = usage ? number(usage.user + usage.system) : null;
    const linux = runtime.platform === 'linux';
    const [net, meminfo, disk, dbBytes] = await Promise.all([
      linux ? optional(() => network(files)) : null,
      linux ? optional(() => files.readFile('/proc/meminfo', 'utf8')) : null,
      dataDirectory ? optional(() => files.statfs(dataDirectory)) : null,
      databasePath ? optional(() => databaseBytes(files, databasePath)) : null,
    ]);
    const elapsed = now - previous?.now;
    const hostCpu = hostPercent(previous?.cpu, cpu);
    const processCpu = elapsed > 0 && micros !== null && previous.micros !== null
      ? percent(micros - previous.micros, elapsed * 1000) : null;
    const rate = key => elapsed > 0 && net && net.name === previous.net?.name
      ? number(Number(net[key] - previous.net[key]) * 1000 / elapsed) : null;
    const rxBps = rate('rx');
    const txBps = rate('tx');
    previous = { now, cpu, micros, net };

    // Linux MemAvailable includes reclaimable pages; MemFree alone inflates usage.
    const availableKb = meminfo?.match(/^MemAvailable:\s+(\d+) kB$/m)?.[1];
    const available = availableKb ? Number(availableKb) * 1024 : read(() => system.freemem());
    const memoryTotal = number(read(() => system.totalmem()));
    const memoryUsed = memoryTotal && valid(available) ? number(memoryTotal - available) : null;
    // bfree includes reserved blocks, bavail is what the service can still write.
    const diskTotal = disk ? number(disk.blocks * disk.bsize) : null;
    const diskUsed = disk ? number((disk.blocks - disk.bfree) * disk.bsize) : null;
    const diskFree = disk ? number(disk.bavail * disk.bsize) : null;
    const load = read(() => system.loadavg());
    return {
      hostCpu, cores: cpu?.cores ?? null, uptime: number(read(() => system.uptime())),
      memoryUsed, memoryTotal, memoryPct: percent(memoryUsed, memoryTotal),
      diskUsed, diskTotal, diskFree, diskPct: percent(diskUsed, diskTotal),
      rxBps, txBps, load1: number(load?.[0]), load5: number(load?.[1]), load15: number(load?.[2]),
      processCpu, processRss: number(read(() => runtime.memoryUsage.rss())),
      processUptime: number(read(() => runtime.uptime())), dbBytes: number(dbBytes),
    };
  };
}
