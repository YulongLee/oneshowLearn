import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter, once} from 'node:events';
import {mkdtempSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createTrafficMeter} from '../server/monitor-traffic.mjs';
import {createMonitor} from '../server/monitoring.mjs';
import {ADMIN_ORIGIN, currentRoute, adminLoginTarget, resolveNavigation, monitorRoute} from '../src/admin-origin.js';
import {assess, bytes, ms, pct} from '../src/monitor-metrics.js';

test('missing, stale and idle samples do not give false alarms or false assurance', () => {
  const latest = {at:1,dbOk:1,hostCpu:0,memoryPct:12,diskPct:5,p95Ms:null,errorPct:null,aiRequests:0};
  const report = {now:30000,sampleSeconds:30,latest,persistent:true};
  const level = patch => assess({...report,latest:{...latest,...patch}})[0];
  assert.equal(level({}),'ok');
  assert.equal(level({memoryPct:80}),'warn');
  assert.equal(level({diskPct:95}),'bad');
  assert.equal(level({p95Ms:1100}),'warn');
  assert.equal(level({dbOk:0}),'bad');
  assert.equal(level({errorPct:5}),'bad');
  assert.equal(level({hostCpu:null}),'idle');
  assert.equal(assess({...report,now:96000})[0],'warn');
  assert.equal(assess({...report,persistent:false})[0],'warn');
  assert.equal(assess({...report,latest:null})[0],'idle');
  assert.deepEqual([bytes(null),ms(null),pct(null),pct(0)],['—','—','—','0%']);
});

test('the monitor shares the private document but keeps a separate safe deep link', () => {
  const page = new URL(ADMIN_ORIGIN + '/readiness?view=monitor&extra=private');
  assert.equal(currentRoute(page), monitorRoute);
  assert.equal(adminLoginTarget(page), monitorRoute);
  assert.deepEqual(resolveNavigation(page,monitorRoute), {path:'/readiness?view=monitor'});
  assert.equal(currentRoute(new URL(ADMIN_ORIGIN + '/readiness')), '/admin/readiness');
  assert.equal(currentRoute(new URL('http://localhost/admin/readiness?view=monitor')), monitorRoute);
  assert.equal(currentRoute(new URL('http://localhost/readiness?view=monitor')), '/readiness');
  assert.equal(currentRoute(new URL(ADMIN_ORIGIN + '/orders?view=monitor')), '/admin/orders');
});

test('meter counts completed API responses, excluding preflights, probes and itself', () => {
  let now = 0, next = 0;
  const meter = createTrafficMeter(() => now);
  const send = (path, statusCode, ms, method = 'GET') => {
    const res = Object.assign(new EventEmitter(), {statusCode});
    meter.middleware({path,method}, res, () => next++);
    now += ms;
    res.emit('finish');
  };
  for (const endpoint of ['/health','/ready/','/admin/monitoring','/Admin/Monitoring/']) send(endpoint,503,1);
  send('/test',200,1,'OPTIONS');
  assert.equal(meter.snapshot().rpm,0);
  for (let i = 0; i < 19; i++) send('/test',i ? 204 : 404,9);
  send('/test',503,330);
  assert.deepEqual(meter.snapshot(),{rpm:20,errors5xx:1,p95Ms:9,errorPct:5});
  assert.equal(next,25);
  now = 60000;
  assert.deepEqual(meter.snapshot(),{rpm:0,errors5xx:0,p95Ms:null,errorPct:null});
  send('/materials/12',206,12000);
  send('/admin/uploads/session/chunks/1',500,9500,'PUT');
  assert.deepEqual(meter.snapshot(),{rpm:2,errors5xx:1,p95Ms:null,errorPct:50});
  send('/other',200,210);
  assert.ok(meter.snapshot().p95Ms >= 210 && meter.snapshot().p95Ms <= 215);
});

test('unavailable database metrics are distinct from successful zero readings', async () => {
  const directory = mkdtempSync(path.join(tmpdir(),'osl-monitor-degraded-'));
  const monitor = createMonitor({databasePath:path.join(directory,'test.db'),
    row:() => {throw Error('private database error');}, sampler:async()=>({hostCpu:60})});
  const server = new EventEmitter();
  try {
    await monitor.start(server);
    let report;
    monitor.read({user:{role:'admin'},query:{},get:()=>undefined},{json:r=>{report=r;}});
    assert.equal(report.latest.hostCpu,60);
    assert.equal(report.latest.dbOk,0);
    assert.equal(report.latest.aiRequests,null);
    assert.equal(report.latest.aiFailures,null);
    assert.doesNotMatch(JSON.stringify(report),/private database error/);
  } finally {server.emit('close');}
});

test('real app: administrator only, read-only, no secrets, fresh samples without an open dashboard', async t => {
  const directory = mkdtempSync(path.join(tmpdir(),'osl-monitor-api-'));
  Object.assign(process.env,{NODE_ENV:'test',DATABASE_PATH:path.join(directory,'test.db'),
    UPLOAD_DIR:path.join(directory,'uploads'),JWT_SECRET:'monitor-fixture-only'});
  const {createApp} = await import('../server/index.mjs');
  const {db,run,row} = await import('../server/db.mjs');
  const {signUser} = await import('../server/auth.mjs');
  const token = role => {
    const email = role + '@example.invalid';
    const id = Number(run('INSERT INTO users(email,password_hash,name,role,email_verified) VALUES(?,?,?,?,1)',
      [email,'x','private-name',role]).lastInsertRowid);
    return signUser({id,role,email});
  };
  const admin = token('admin'), editor = token('editor'), learner = token('learner');
  for (const [action,status,ago] of [['tutor','failed',10],['web','success',12],['tutor','pending',12],
    ['connection_test','failed',4],['ask','success',3],['tutor','failed',600]]) {
    run(`INSERT INTO ai_usage(id,action,model,config_version,status,created_at)
      VALUES(?,?,?,1,?,datetime('now',?))`,[action+status+ago,action,'private-model',status,'-'+ago+' seconds']);
  }
  const app = createApp({publicDocuments:false});
  // Existing routers initialize their fixture schema during construction.
  // Lock it before any request, sample or history initialization.
  db.exec('PRAGMA query_only=ON');
  const before = row('SELECT total_changes() AS count');
  const server = app.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  const url = 'http://127.0.0.1:' + server.address().port + '/api/';
  async function get(auth, status, query = '') {
    const response = await fetch(url + 'admin/monitoring' + query, {headers:auth ? {Authorization:'Bearer '+auth} : {}});
    assert.equal(response.status,status);
    assert.equal(response.headers.get('cache-control'),'private, no-store');
    return response.json();
  }
  await get(null,401);
  await get(editor,403);
  await get(learner,403);
  await get(admin,400,'?range=30d');
  await get(admin,400,'?range=1h&range=6h');
  assert.equal((await get(admin,200)).latest,null);
  assert.equal(existsSync(path.join(directory,'.osl-monitor')),false);

  await fetch(url+'health');
  await fetch(url+'ready');
  await fetch(url+'auth/me',{headers:{Authorization:'Bearer '+admin}});
  await app.locals.startMonitoring(server);
  for (const [range, bucketSeconds] of Object.entries({'1h':30,'6h':120,'24h':300,'7d':1800})) {
    const report = await get(admin,200,'?range='+range);
    assert.ok(report.revision);
    const poll = await fetch(url+'admin/monitoring?range='+range, {headers:{
      Authorization:'Bearer '+admin,'X-Monitor-Revision':report.revision,
    }});
    const result = await poll.json();
    // A real bucket boundary between these two HTTP requests also invalidates the revision.
    if (result.revision === report.revision) {
      assert.equal(result.unchanged,true);
      assert.equal('points' in result,false);
    } else assert.equal(result.points.at(-1).at > report.points.at(-1).at,true);
    assert.equal(report.range,range);
    assert.equal(report.sampleSeconds,30);
    assert.equal(report.bucketSeconds,bucketSeconds);
    assert.equal(report.persistent,true);
    assert.equal(report.latest.rpm,1);
    assert.equal(report.latest.dbOk,1);
    assert.ok(report.latest.dbBytes>0);
    assert.equal(report.latest.aiRequests,3);
    assert.equal(report.latest.aiFailures,1);
    assert.equal(report.latest.hostCpu,null);
    assert.equal(report.points.find(s=>s.dbOk===1).hostCpu,null);
    assert.ok(report.points.every(point=>!Object.hasOwn(point,'uptime')));
    assert.equal(report.points.filter(s=>s.dbOk===1).length,1);
    assert.doesNotMatch(JSON.stringify(report),/private-|example.invalid|test.db|Authorization|Bearer|127\.0\.0/);
  }
  assert.deepEqual(row('SELECT total_changes() AS count'),before);
});
