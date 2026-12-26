const fmt = (value, unit = '', digits = 1) => Number.isFinite(value)
  ? Number(value.toFixed(digits)) + unit : '—';
export const pct = n => fmt(n,'%',2);
export const ms = n => fmt(n, ' ms', 2);
export const number = n => fmt(n, '', 2);
export function bytes(value) {
  if (!Number.isFinite(value)) return '—';
  const units = ['B','KB','MB','GB','TB','PB'];
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return fmt(value,' ' + units[i],2);
}
const rate = n => Number.isFinite(n) ? bytes(n) + '/s' : '—';
export function duration(s) {
  if (!Number.isFinite(s)) return '—';
  const days = Math.floor(s / 86400);
  const hours = Math.floor(s % 86400 / 3600);
  const minutes = Math.floor(s % 3600 / 60);
  return days ? days + ' 天 ' + hours + ' 小时' : hours ? hours + ' 小时 ' + minutes + ' 分钟'
    : minutes ? minutes + ' 分钟' : '不足 1 分钟';
}

const purple = '#7547df', blue = '#246dd9', teal = '#00866f', amber = '#cf7216', red = '#c6404c';
const line = (key,label,color) => ({key,label,color});
export const groups = [
  {name:'主机资源', charts:[
    {title:'CPU 使用率',series:[line('hostCpu','整机',purple)], format:pct, max:100},
    {title:'内存与磁盘',series:[line('memoryPct','内存',blue),line('diskPct','数据盘',teal)], format:pct, max:100},
    {title:'网络速率',series:[line('rxBps','接收',blue),line('txBps','发送',purple)], format:rate},
    {title:'系统负载',series:[line('load1','1 分钟',purple),line('load5','5 分钟',teal),line('load15','15 分钟',amber)],format:number},
  ]},
  {name:'应用与数据库', charts:[
    {title:'进程 CPU',series:[line('processCpu','单核为 100%',purple)],format:pct},
    {title:'进程常驻内存',series:[line('processRss','RSS',blue)],format:bytes},
    {title:'SQLite 读取耗时',series:[line('dbLatencyMs','探测查询',teal)],format:ms},
    {title:'数据库占用空间',series:[line('dbBytes','主文件与 WAL',purple)],format:bytes},
  ]},
  {name:'接口与 AI', charts:[
    {title:'API 请求量',series:[line('rpm','每分钟',blue)],format:number},
    {title:'响应耗时 P95',series:[line('p95Ms','近 1 分钟',purple)],format:ms},
    {title:'服务端错误率',series:[line('errorPct','5xx 占比',red)],format:pct},
    {title:'AI 导师调用',series:[line('aiRequests','近 5 分钟',purple),line('aiFailures','失败',red)],format:number},
  ]},
];

// Return the reason, not just a colour. Idle traffic has no latency percentile.
export function assess(data) {
  const point = data?.latest;
  if (!point) return ['idle','等待采样'];
  if (data.now - point.at > data.sampleSeconds * 3000) return ['warn','采样已延迟'];
  if (point.dbOk === 0) return ['bad','数据库读取失败'];
  const checks = [
    ['hostCpu','CPU 使用率高',80,95],['memoryPct','内存使用率高',80,95],
    ['diskPct','数据盘使用率高',80,95],['errorPct','接口错误率高',1,5],
    ['p95Ms','接口响应慢',1000,3000],
  ];
  for (const [level,index] of [['bad',3],['warn',2]]) {
    const issue = checks.find(check => point[check[0]] >= check[index]);
    if (issue) return [level,issue[1]];
  }
  if (point.aiFailures > 0) return ['warn','AI 调用有失败'];
  if (!data.persistent) return ['warn','仅内存记录'];
  if (point.hostCpu == null && point.processUptime < 35) return ['idle','采集中'];
  if (['hostCpu','memoryPct','diskPct','dbOk','aiRequests'].some(key => point[key] == null)) return ['idle','部分指标缺失'];
  return ['ok','运行正常'];
}
