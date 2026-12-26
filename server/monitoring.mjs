import path from 'node:path';
import {createResourceSampler} from './monitor-resources.mjs';
import {createMonitorHistory} from './monitor-history.mjs';
import {createTrafficMeter} from './monitor-traffic.mjs';

const sampleSeconds = 30;
const chartFields = [
  'hostCpu','memoryPct','diskPct','rxBps','txBps','load1','load5','load15',
  'processCpu','processRss','dbBytes','dbOk','dbLatencyMs',
  'rpm','p95Ms','errorPct','aiRequests','aiFailures',
];
const fields = [
  'hostCpu','cores','uptime','memoryUsed','memoryTotal','memoryPct',
  'diskUsed','diskTotal','diskFree','diskPct','rxBps','txBps','load1','load5','load15',
  'processCpu','processRss','processUptime','dbBytes','dbOk','dbLatencyMs',
  'rpm','p95Ms','errorPct','errors5xx','aiRequests','aiFailures',
];

function databaseSample(row) {
  const result = {dbOk:0, dbLatencyMs:null, aiRequests:null, aiFailures:null};
  try {
    const start = performance.now();
    row('SELECT 1 FROM users LIMIT 1');
    result.dbLatencyMs = performance.now() - start;
    result.dbOk = 1;
    // Use the existing indexed usage log, not the HTTP acknowledgement of an
    // asynchronous tutor message. Do not read prompts, accounts or model names.
    const usage = row(`SELECT count(*) AS calls, count(*) FILTER (WHERE status='failed') AS failed
      FROM ai_usage WHERE created_at >= datetime('now','-5 minutes') AND created_at <= datetime('now')
      AND action IN ('tutor','web')`);
    result.aiRequests = usage.calls;
    result.aiFailures = usage.failed;
  } catch { /* An unavailable metric is not a successful check or zero calls. */ }
  return result;
}

export function createMonitor({databasePath, row, clock = Date.now, sampler, traffic = createTrafficMeter()}) {
  const dataDirectory = path.dirname(databasePath);
  const sample = sampler ?? createResourceSampler({dataDirectory, databasePath});
  const history = createMonitorHistory({directory:path.join(dataDirectory,'.osl-monitor'), fields});
  let running = false;
  async function collect() {
    if (running) return;
    running = true;
    try {
      const resources = await sample();
      await history.append({...resources,...traffic.snapshot(),...databaseSample(row),at:clock()});
    } catch {
      // Missing samples remain gaps. Monitoring must never stop the API.
      console.warn('Server monitoring sample unavailable');
    } finally {
      running = false;
    }
  }

  function read(req, res) {
    if (req.user.role !== 'admin') return res.status(403).json({error:'仅管理员可以查看服务器监控'});
    const {range = '1h'} = req.query;
    if (!['1h','6h','24h','7d'].includes(range)) return res.status(400).json({error:'请选择有效的监控时间范围'});
    const now = clock();
    const snapshot = history.snapshot(range,now,req.get('X-Monitor-Revision'));
    if (snapshot.points) {
      snapshot.points = snapshot.points.map(sample => {
        const point = {at:sample.at};
        if (chartFields.every(key => sample[key] === null)) return point;
        for (const key of chartFields) {
          point[key] = sample[key] === null ? null : Math.round(sample[key] * 1000) / 1000;
        }
        return point;
      });
    }
    return res.json({now,range,sampleSeconds,...snapshot});
  }

  // Only the listening API entry point starts the sampler. Constructing the app
  // or serving a GET never starts timers, touches the history file or writes SQL.
  function start(server) {
    let closed = false;
    const timer = setInterval(() => { if (ready) void collect(); }, sampleSeconds * 1000);
    timer.unref();
    let ready = false;
    server.once('close', () => { closed = true; clearInterval(timer); });
    return history.load(clock()).then(() => {
      if (closed) return;
      ready = true;
      return collect();
    });
  }
  return {middleware:traffic.middleware, read, start};
}
