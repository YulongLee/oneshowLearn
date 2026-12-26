// All URLs, roles and samples are local fixtures. No DNS, real identities or service calls.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';

const origin = 'https://admin.oneshowlearn.com';
const browser = await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND']});
const context = await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:1000}});
const failures = [];
let role = 'admin', mode = 'normal', requests = 0;
function report(range) {
  const [size,step] = {'1h':[120,30],'6h':[180,120],'24h':[288,300],'7d':[336,1800]}[range];
  const now = Date.now();
  const points = Array.from({length:size},(_,i)=>{
    const at = now - (size-i-1)*step*1000;
    if (mode === 'empty' || (i>35 && i<42)) return {at};
    const wave = (Math.sin(i*.3)+Math.sin(i*1.57)*.32 + Math.sin(i*.09)*.7);
    return {at,hostCpu:34+wave*10,cores:8,uptime:1899801,memoryPct:57+wave*3,diskPct:34+i*.02,
      memoryUsed:9542339990,memoryTotal:17179869184,diskFree:90178311808,diskTotal:150323855360,
      load1:1+.4*wave,load5:.8+.15*wave,load15:.65+wave*.04,rxBps:408000+wave*201000,txBps:251000+wave*32700,
      processCpu:7+wave*3,processRss:301249572+wave*1e6,processUptime:123000,dbOk:1,dbLatencyMs:.12,dbBytes:2**28,
      rpm:Math.floor(145+wave*31),p95Ms:180+wave*65,errors5xx:0,errorPct:0,aiRequests:34,aiFailures:0};
  });
  const latest = mode === 'empty' ? null : {...points.at(-1)};
  if (mode === 'late') latest.at -= 120000;
  if (mode === 'red') latest.hostCpu = 97;
  return {now,points,latest,range,bucketSeconds:step,sampleSeconds:30,persistent:mode!=='memory',revision:range+':test'};
}
try {
  await context.addInitScript(()=>localStorage.setItem('oneshowlearn_token','monitor-local-only'));
  await context.route('**/*',route=>{
    const request = route.request();
    const u = new URL(request.url());
    const reject = () => { failures.push(u.origin + u.pathname); return route.abort(); };
    if (u.origin !== origin || request.method() !== 'GET') return reject();
    if (u.pathname.startsWith('/api/')) {
      if (request.headers().authorization !== 'Bearer monitor-local-only') return reject();
      if (u.pathname === '/api/auth/me') return route.fulfill({json:{user:{role,id:1,name:'监控预览'}}});
      if (role === 'admin' && u.pathname === '/api/admin/monitoring') {
        requests++;
        if (mode === 'unchanged') {
          const range = u.searchParams.get('range');
          if (request.headers()['x-monitor-revision'] !== range+':test') return reject();
          return route.fulfill({json:{now:Date.now(),range,revision:range+':test',unchanged:true}});
        }
        if (mode === 'fail' || mode === 'expired') return route.fulfill({status:mode==='expired'?403:503,json:{error:'test'}});
        return route.fulfill({json:report(u.searchParams.get('range'))});
      }
      if (u.pathname === '/api/admin/readiness') return route.fulfill({json:{
        total:0,service:{},metrics:{},items:[],limitations:[],groupReady:false,officialArticles:0
      }});
      return reject();
    }
    if (/^\/assets\/[\w.-]+$/.test(u.pathname)) return route.fulfill({path:'dist/client'+u.pathname});
    if (request.isNavigationRequest() && u.pathname==='/readiness') return route.fulfill({path:'dist/client/index.html'});
    return reject();
  });
  const page = await context.newPage();
  page.on('pageerror',error=>failures.push(error.message));
  page.setDefaultTimeout(5000);
  const button = name => page.getByRole('button',{name,exact:true});
  const heading = name => page.getByRole('heading',{name,exact:true}).waitFor();
  const waitText = text => page.getByText(text,{exact:true}).first().waitFor();
  const refresh = async(next, text) => {
    mode = next;
    await button('刷新').click();
    await page.getByText(text).first().waitFor();
  };
  const fit = async width => {
    await page.setViewportSize({width,height:1000});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    assert.equal(await page.evaluate(()=>document.body.scrollWidth<=innerWidth &&
      Array.from(document.querySelectorAll('.mon-page article, .monitor-plot, .mon-controls')).every(
        el=>el.getBoundingClientRect().right<=innerWidth+1 && el.scrollWidth<=el.clientWidth+1)),true,'layout at '+width);
  };
  const url = origin+'/readiness?view=monitor';
  await page.goto(url);
  await heading('服务器监控');
  await waitText('运行正常');
  assert.equal(await button('服务器监控').getAttribute('aria-current'),'page');
  assert.equal(await page.getByRole('slider').count(),4);
  if (process.env.OSL_MONITOR_PREVIEW) await page.screenshot({path:process.env.OSL_MONITOR_PREVIEW,fullPage:true});
  const chart = page.getByRole('slider').first();
  await chart.hover();
  await page.locator('.monitor-plot-tip').waitFor();
  await chart.press('Home');
  assert.equal(await chart.getAttribute('aria-valuenow'),'0');
  await chart.press('ArrowRight');
  assert.equal(await chart.getAttribute('aria-valuenow'),'1');
  await chart.press('Escape');
  for (const [label, count] of [['6 小时',180],['24 小时',288],['7 天',336],['1 小时',120]]) {
    await button(label).click();
    await page.locator('.monitor-plot[aria-valuemax="'+(count-1)+'"]').first().waitFor();
  }
  for (const [name,title] of [['应用与数据库','SQLite 读取耗时'],['接口与 AI','AI 导师调用'],['主机资源','系统负载']]) {
    await button(name).click();
    await heading(title);
    for (const width of [320,375,768,1001,1280,1920]) await fit(width);
  }
  const auto = page.getByLabel('每 15 秒自动刷新');
  const previous = requests;
  await auto.uncheck();
  await refresh('red','CPU 使用率高');
  assert.equal(requests,previous+1);
  mode = 'unchanged';
  const response = page.waitForResponse(r=>r.url().includes('admin/monitoring?range='));
  await button('刷新').click();
  assert.equal((await (await response).json()).unchanged,true);
  await page.locator('.mon-refresh button:enabled').waitFor();
  await waitText('CPU 使用率高');
  assert.equal(await page.getByRole('slider').count(),4);
  await auto.check();
  await refresh('late','采样已延迟');
  await refresh('memory','历史文件不可用');
  await refresh('fail','监控数据更新失败');
  assert.equal(await page.getByRole('slider').count(),4);
  await refresh('empty','等待首次采样');
  await refresh('normal','运行正常');
  await button('正式交付检查').click();
  await page.waitForURL(origin+'/readiness');
  await heading('运营准备');
  await page.locator('.mon-page').waitFor({state:'detached'});
  await button('服务器监控').click();
  await page.waitForURL(url);
  await waitText('运行正常');
  await page.goBack();
  await heading('正式交付检查');
  await page.locator('.mon-page').waitFor({state:'detached'});
  await page.goForward();
  await waitText('运行正常');
  await page.reload();
  await waitText('运行正常');
  await refresh('expired','当前账号无法查看监控');
  assert.equal(await page.getByRole('slider').count(),0);
  role = 'editor';
  const before = requests;
  await page.reload();
  await waitText('仅管理员可以使用此功能。');
  assert.equal(await button('服务器监控').count(),0);
  assert.equal(requests,before);
  assert.deepEqual(failures,[]);
  console.log('PASS monitor: owner/editor, history, reload, 3 groups, 4 ranges, 6 widths, mouse, keyboard, refresh, empty, stale, offline and revoked permissions.');
} finally {await browser.close();}
