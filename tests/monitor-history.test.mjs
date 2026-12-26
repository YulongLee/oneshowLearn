import test from 'node:test';
import assert from 'node:assert/strict';
import {chmod, link, mkdir, mkdtemp, readFile, readdir, stat, symlink, truncate, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createMonitorHistory} from '../server/monitor-history.mjs';

const fields = ['hostCpu', 'dbOk', 'rxBps'];

test('unchanged polls skip the payload until the time axis or sample changes', async () => {
  const store = createMonitorHistory({fields});
  const at = 300_000_000;
  await store.append({at,hostCpu:12});
  const {revision} = store.snapshot('1h',at);
  assert.deepEqual(store.snapshot('1h',at+15000,revision),{revision,unchanged:true});
  assert.equal(store.snapshot('7d',at,revision).points.length,336);
  assert.equal(store.snapshot('1h',at+30000,revision).points.length,120);
  await store.append({at:at+1000,hostCpu:16});
  assert.equal(store.snapshot('1h',at+15000,revision).latest.hostCpu,16);
});
const week = 7 * 24 * 3600_000;
const now = 6 * week + 115_000;
const fresh = directory => createMonitorHistory({fields, directory});
const temp = () => mkdtemp(join(tmpdir(), 'osl-monitor-test-'));
const file = dir => join(dir, 'ring-v1.bin');

test('fixed time axes have real gaps and independent means; database health retains failures', async () => {
  const history = fresh();
  await history.load(now);
  for (const [range, count, seconds] of [['1h',120,30], ['6h',180,120], ['24h',288,300], ['7d',336,1800]]) {
    const {points, bucketSeconds, latest, persistent} = history.snapshot(range, now);
    assert.equal(points.length, count);
    assert.equal(bucketSeconds, seconds);
    assert.equal(points.at(-1).at - points[0].at, (count - 1) * 1000 * seconds);
    assert.ok(points.every(p => p.hostCpu === null && p.rxBps === null && p.dbOk === null));
    assert.equal(latest, null);
    assert.equal(persistent, false);
  }
  assert.throws(() => history.snapshot('unsupported', now), RangeError);
  await history.append({at: now - 90_000, hostCpu: 0, dbOk: 1, rxBps: null});
  await history.append({at: now - 60_000, hostCpu: 30, dbOk: 0, rxBps: 100});
  await history.append({at: now, hostCpu: 90, dbOk: 1, rxBps: 0});
  const {points} = history.snapshot('1h', now);
  assert.deepEqual(points.slice(-4).map(p => p.hostCpu), [0,30,null,90]);
  assert.deepEqual(history.snapshot('6h', now).points.at(-1),
    {at: 6 * week, hostCpu: 40, dbOk: 0, rxBps: 50});
  assert.equal(history.snapshot('7d', now + week).latest, null);
});

test('only numeric fields are stored; same-slot replay, observer mutations and bad timestamps cannot replace data', async () => {
  assert.throws(() => createMonitorHistory({fields: ['at']}), TypeError);
  const history = fresh();
  const dirty = {at: now, hostCpu: 50, dbOk: 2, rxBps: 'secret', privateText: 'private'};
  await history.append(dirty);
  dirty.hostCpu = 99;
  await history.append({at: now - 10, hostCpu: Infinity});
  await history.append({at: NaN});
  const first = history.snapshot('1h', now);
  first.latest.hostCpu = -1;
  first.points.at(-1).dbOk = 1;
  const second = history.snapshot('1h', now);
  assert.deepEqual(second.latest, {at: now, hostCpu: 50, dbOk: null, rxBps: null});
  assert.equal(second.points.at(-1).dbOk, null);
});

test('private cache is lazy, bounded across week rollover, and recovers past samples after restart', async () => {
  const root = await temp(), dir = join(root, 'private');
  const history = fresh(dir);
  await history.append({at: now - 10});
  assert.deepEqual(await readdir(root), []);
  await history.load(now);
  const pending = history.append({at: now, hostCpu: 15, dbOk: 1, privateText: 'never persist me'});
  assert.equal(history.snapshot('1h', now).latest.hostCpu, 15);
  await pending;
  const initialSize = (await stat(file(dir))).size;
  assert.equal((await stat(dir)).mode & 0o777, 0o700);
  assert.equal((await stat(file(dir))).mode & 0o777, 0o600);
  assert.ok(!(await readFile(file(dir))).includes('never persist me'));
  await history.append({at: now + week, hostCpu: 66, dbOk: 0});
  assert.equal((await stat(file(dir))).size, initialSize);
  assert.deepEqual(await readdir(dir), ['ring-v1.bin']);
  for (const time of [now, now + 2 * week]) {
    const ignored = fresh(dir);
    await ignored.load(time);
    assert.equal(ignored.snapshot('7d', time).latest, null);
  }
  const restart = fresh(dir);
  await restart.load(now + week);
  const snapshot = restart.snapshot('1h', now + week);
  assert.equal(snapshot.persistent, true);
  assert.deepEqual(snapshot.latest, {at: now + week, hostCpu: 66, dbOk: 0, rxBps: null});
  assert.equal(snapshot.points.filter(p => p.hostCpu !== null).length, 1);
});

test('corrupted or partial slots are ignored independently; schema mismatch and oversized files fall back to memory', async () => {
  const dir = await temp();
  const history = fresh(dir);
  await history.load(now);
  await history.append({at: now - 30_000, hostCpu: 15});
  await history.append({at: now, hostCpu: 22});
  const bytes = await readFile(file(dir));
  bytes[bytes.length - 1] ^= 0x1;
  for (const data of [bytes, bytes.subarray(0, -3)]) {
    await writeFile(file(dir), data);
    const restart = fresh(dir);
    await restart.load(now);
    assert.equal(restart.snapshot('1h', now).latest.hostCpu, 15);
  }
  const mismatch = createMonitorHistory({directory:dir, fields:['wrong']});
  await mismatch.load(now);
  assert.equal(mismatch.snapshot('1h', now).persistent, false);
  await truncate(file(dir), 20_000_000);
  const oversized = fresh(dir);
  await oversized.load(now);
  assert.equal(oversized.snapshot('1h', now).persistent, false);
  assert.equal((await stat(file(dir))).size, 20_000_000);
});

test('unsafe paths, hard links and permission changes cannot redirect writes; samples remain available in memory', async () => {
  const root = await temp();
  const dir = join(root, 'target');
  await mkdir(dir, {mode: 0o700});
  const original = fresh(dir);
  await original.load(now);
  const content = await readFile(file(dir));
  const linkDir = join(root, 'dir-link');
  await symlink(dir, linkDir);
  const linkFile = await temp();
  await symlink(file(dir), file(linkFile));
  const hard = await temp();
  await link(file(dir), file(hard));
  const publicDir = await temp();
  await chmod(publicDir, 0o755);
  for (const path of [linkDir, linkFile, hard, publicDir]) {
    const unsafe = fresh(path);
    await unsafe.load(now);
    await unsafe.append({at: now, hostCpu: 23});
    assert.equal(unsafe.snapshot('1h', now).persistent, false);
    assert.equal(unsafe.snapshot('1h', now).latest.hostCpu, 23);
  }
  await original.append({at: now, hostCpu: 72});
  assert.equal(original.snapshot('1h', now).persistent, false);
  assert.deepEqual(await readFile(file(dir)), content);
  const mutable = await temp();
  const healthy = fresh(mutable);
  await healthy.load(now);
  await chmod(file(mutable), 0o644);
  await healthy.append({at: now, hostCpu: 11});
  assert.equal(healthy.snapshot('1h', now).persistent, false);
  assert.equal(healthy.snapshot('1h', now).latest.hostCpu, 11);
});
