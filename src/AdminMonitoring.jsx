import {useState} from 'react';
import {ArrowsClockwise, Cpu, Memory, HardDrive, Pulse, Database, Timer, Robot, Waveform} from '@phosphor-icons/react';
import {MonitorChart} from './MonitorChart.jsx';
import {useMonitor} from './use-monitor.js';
import {groups, assess, bytes, pct, duration, ms, number} from './monitor-metrics.js';
import './admin-monitoring.css';

const ranges = [['1h','1 小时'],['6h','6 小时'],['24h','24 小时'],['7d','7 天']];
function summary(index, p) {
  if (index === 0) return [
    [Cpu,'CPU 使用率',pct(p.hostCpu),p.cores ? p.cores + ' 个逻辑核心' : '等待核心信息'],
    [Memory,'内存使用率',pct(p.memoryPct),bytes(p.memoryUsed) + ' / ' + bytes(p.memoryTotal)],
    [HardDrive,'数据盘使用率',pct(p.diskPct),'可用 ' + bytes(p.diskFree) + ' / ' + bytes(p.diskTotal)],
    [Pulse,'1 分钟负载',number(p.load1),'5 分钟 ' + number(p.load5) + ' · 15 分钟 ' + number(p.load15)],
  ];
  if (index === 1) return [
    [Cpu,'进程 CPU',pct(p.processCpu),'单核满载为 100%'],
    [Memory,'常驻内存',bytes(p.processRss),'OneShowLearn API'],
    [Pulse,'数据库读取',p.dbOk == null ? '—' : p.dbOk ? '正常' : '异常','耗时 ' + ms(p.dbLatencyMs)],
    [Database,'SQLite 占用',bytes(p.dbBytes),'含预写日志 WAL'],
  ];
  return [
    [Waveform,'API 请求量',number(p.rpm),'近 1 分钟已完成请求'],
    [Timer,'响应耗时 P95',ms(p.p95Ms),'近 1 分钟'],
    [Pulse,'5xx 错误率',pct(p.errorPct),'近 1 分钟 ' + number(p.errors5xx) + ' 次错误'],
    [Robot,'AI 导师调用',number(p.aiRequests),'近 5 分钟失败 ' + number(p.aiFailures) + ' 次'],
  ];
}

function Readings({index,data}) {
  const latest = data.latest;
  const group = groups[index];
  const step = data.bucketSeconds;
  const failures = index === 1 ? data.points.filter(point => point.dbOk === 0).length : 0;
  const info = [
    '主机指标包含同机其他服务。网络速率按默认网卡统计，数据盘指数据库所在分区。',
    '只统计当前 OneShowLearn API 进程。多核并行时，进程 CPU 可以超过 100%。',
    'API 不含健康检查、监控轮询和预检。AI 导师按实际发起的对话与联网调用统计，不含连接测试。',
  ];
  return <>
    <div className="mon-summaries">
      {summary(index,latest).map(([Icon,title,value,hint]) => <article key={title}>
        <div><Icon size={19} aria-hidden="true"/>{title}</div>
        <strong>{value}</strong>
        <small>{hint}</small>
      </article>)}
    </div>
    <div className="mon-caption">
      <span>{info[index]}</span>
      <span>{step === 30 ? '每 30 秒采样' : '每 ' + (step / 60) + ' 分钟均值'} · 当地时间</span>
    </div>
    {failures > 0 && <p className="mon-notice">所选范围内有 {failures} 个采样时段出现数据库读取失败，请检查对应时段的服务日志。</p>}
    <div className="mon-charts">
      {group.charts.map(chart => <article key={chart.title}>
        <div className="mon-chart-head">
          <h2>{chart.title}</h2>
          <div>{chart.series.map(s => <span key={s.key}>
            <i style={{background:s.color}}/>{s.label}
            {chart.series.length > 1 && <b>{Number.isFinite(latest[s.key]) ? chart.format(latest[s.key]) : '—'}</b>}
          </span>)}</div>
        </div>
        <MonitorChart key={data.range} {...chart} points={data.points} bucketSeconds={step}/>
      </article>)}
    </div>
    <details className="mon-info">
      <summary>如何解读这些指标？</summary>
      <p>卡片和图例显示最新采样值。曲线按所选时段展示，悬停、触摸或用左右方向键查看时间点。空白表示未采到数据；CPU 和网速需要两次采样。无请求时不计算错误率或 P95。文件上传和课程资料下载不计入 P95。</p>
      <p>CPU、内存或数据盘使用率达到 80% / 95%，接口 5xx 达到 1% / 5%，或 P95 达到 1 / 3 秒时，分别提示关注或异常。P95 是近一分钟内约 95% 的请求在此时间内完成。</p>
      <p>这台主机已运行 {duration(latest.uptime)}，本应用已运行 {duration(latest.processUptime)}。历史最多保留 7 天，重启前未采集的时段不会补写。</p>
    </details>
  </>;
}

export default function AdminMonitoring() {
  const [range,setRange] = useState('1h');
  const [index,setIndex] = useState(0);
  const [auto,setAuto] = useState(true);
  const {loading,data,error,reload} = useMonitor(range,auto);
  const p = data?.latest;
  const [level,status] = error ? ['bad','更新失败'] : assess(data);
  return <section className="mon-page">
    <header className="mon-head">
      <div>
        <div className="mon-title"><h1>服务器监控</h1>
          <span className="mon-badge" data-level={level}>{status}</span>
        </div>
        <p>{p ? <>采样于 {new Date(p.at).toLocaleString('zh-CN',{hour12:false})}
          <span>主机已运行 {duration(p.uptime)}</span></> : '后台每 30 秒采样一次，保留最近 7 天的记录。'}</p>
      </div>
      <div className="mon-refresh">
        <label><input type="checkbox" checked={auto} onChange={e=>setAuto(e.target.checked)}/>每 15 秒自动刷新</label>
        <button type="button" disabled={loading} onClick={reload}><ArrowsClockwise size={17}/>刷新</button>
      </div>
    </header>
    <div className="mon-controls">
      <div className="mon-groups" role="group" aria-label="监控类型">
        {groups.map(({name},i)=><button type="button" aria-pressed={i===index} onClick={()=>setIndex(i)} key={name}>{name}</button>)}
      </div>
      <div className="mon-ranges" role="group" aria-label="时间范围">
        {ranges.map(([key,label])=><button type="button" aria-pressed={key===range} onClick={()=>setRange(key)} key={key}>{label}</button>)}
      </div>
    </div>
    {error && <p role="alert" className="admin-error">{error}{p && ' 以下为上次获取的数据。'}</p>}
    {p && !data.persistent && <p className="mon-notice">历史文件不可用，当前只记录在内存中，重启后可能无法恢复。</p>}
    {p ? <Readings index={index} data={data}/> : !error && <p className="mon-empty" role="status">
      {loading ? '正在读取监控数据…' : '等待首次采样，数据就绪后可刷新查看。'}
    </p>}
  </section>;
}
