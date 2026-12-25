// Production bundle, two synthetic HTTPS origins. Every request is fulfilled
// locally, including redirects and test identities; no API or DNS is contacted.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {chromium} from 'playwright';

const site = 'https://oneshowlearn.com', admin = 'https://admin.oneshowlearn.com';
const browser = await chromium.launch({args:['--host-resolver-rules=MAP * ~NOTFOUND']});
const context = await browser.newContext({serviceWorkers:'block'});
const user = {id:1, name:'隔离测试', email:'admin@example.invalid', role:'admin'};
const errors = [], session = 'isolated-browser-fixture';
let expired = false, supportError = false;
let activeSession = session;
let releasePage;
const holdSecondPage = new Promise(resolve=>{releasePage=resolve;});
try {
  await context.route('**/*', async route => {
    const request = route.request();
    const {origin, pathname} = new URL(request.url());
    const auth = request.headers().authorization;
    const reject = () => {errors.push(request.method()+' '+origin+pathname);return route.abort();};
    if (![site,admin].includes(origin) || request.url().includes(session)) return reject();
    if (auth && (origin !== admin || auth !== 'Bearer '+activeSession)) return reject();
    if (pathname.startsWith('/api/')) {
      const respond = (json,status=200)=>route.fulfill({json,status});
      if (pathname === '/api/telemetry/config' && origin === site) return respond({enabled:false});
      if (pathname === '/api/auth/status') return respond({passwordResetEnabled:true});
      if (origin !== admin) return reject();
      if (pathname === '/api/auth/login' && request.method() === 'POST') return respond({user,token:session});
      if (!auth) return reject();
      if (pathname === '/api/auth/logout' && request.method() === 'POST') return respond({ok:true});
      if (request.method() !== 'GET') return reject();
      if (pathname === '/api/auth/me') return expired ? respond({error:'会话过期'},401) : respond({user});
      if (pathname === '/api/admin/cms/snapshot') return respond({paths:[],packs:[]});
      if (user.role === 'admin') {
        if (pathname === '/api/commerce/offer') return respond({productId:null});
        if (pathname === '/api/admin/redemption-codes') {
          const params = new URL(request.url()).searchParams;
          const offset = Number(params.get('offset'));
          if (![0,30].includes(offset) || params.get('limit')!=='30') return reject();
          if (offset) await holdSecondPage;
          const products = [{id:13,title:'测试课程',price_cents:3900}];
          const items = Array.from({length:offset ? 1 : 30},(_,i)=>({
            id:31-offset-i,productTitle:products[0].title,codeLast4:'TEST',status:'active'
          }));
          return respond({products,items,total:31,offset});
        }
        if (pathname === '/api/admin/analytics') {
          const days = Number(new URL(request.url()).searchParams.get('days'));
          if (![7,30,90].includes(days)) return reject();
          return respond({days, financial:{grossCents:32000,orders:4,recordedRefundCents:2000},
            cohort:{registered:days,checkout:4,paid:2,learned:1}});
        }
        if (pathname === '/api/admin/support' && new URL(request.url()).searchParams.get('status')==='open') {
          return supportError ? respond({error:'工单暂不可用'}, 503) : respond({items:[], total:2});
        }
        if (pathname === '/api/admin/readiness') return respond({
          total:5,groupReady:false,officialArticles:1,capabilities:{certificates:{courses:[]}}
        });
      }
      if (pathname === '/api/admin/orders') return respond({items:[],total:0});
      return reject();
    }
    if (request.method() !== 'GET') return reject();
    if (/^\/assets\/[\w.-]+\.[a-z0-9]+$/.test(pathname)) return route.fulfill({path:'dist/client'+pathname});
    if (!request.isNavigationRequest()) return reject();
    // The HTTP 302 itself is exercised in check-admin-domain-proxy.mjs.
    // Playwright routing only intercepts the first request of an HTTP redirect
    // chain. A new document navigation keeps both HTTPS hops fully intercepted.
    if (origin === site && pathname === '/admin/login') {
      return route.fulfill({contentType:'text/html',body:'<script>location.replace("https://admin.oneshowlearn.com/login")</script>'});
    }
    if (origin === site && pathname !== '/login') return route.fulfill({contentType:'text/html',body:'<title>Public fixture</title>'});
    return route.fulfill({contentType:'text/html', body:readFileSync('dist/client/index.html','utf8')});
  });
  const page = await context.newPage();
  page.on('requestfailed',r=>{if(r.isNavigationRequest()) errors.push(r.failure().errorText);});
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(6000);
  const heading = name=>page.getByRole('heading',{name,exact:true}).waitFor();
  const token = ()=>page.evaluate(()=>localStorage.getItem('oneshowlearn_token'));
  const signIn = async ()=>{
    await heading('登录管理平台');
    await page.locator('input[type=email]').fill(user.email);
    await page.locator('input[type=password]').fill('Test-Only-Password');
    await page.locator('.auth-submit').click();
  };
  await page.goto(admin+'/');
  await heading('登录管理平台');
  assert.match(await page.title(),/管理平台/);
  assert.match(await page.locator('meta[name=robots]').getAttribute('content'),/noindex/);
  await signIn();
  await heading('经营概览');
  assert.equal(page.url(),admin+'/');
  assert.equal(await token(),session);
  const nav = page.getByRole('navigation',{name:'管理导航'});
  const find = page.getByRole('searchbox',{name:'查找管理功能'});
  const menu = name=>nav.getByRole('button',{name,exact:true});
  await page.getByText('2 条待处理').waitFor();
  await page.getByText('28.6%').waitFor();
  for (const days of [30,90]) {
    await page.getByLabel('经营数据统计周期').selectOption(String(days));
    await page.locator('.overview-bars').getByText(days+' 人',{exact:true}).waitFor();
  }
  supportError = true;
  await page.getByRole('button',{name:'刷新',exact:true}).click();
  await page.getByRole('alert').filter({hasText:'工单暂不可用'}).waitFor();
  await heading('课程维护');
  supportError = false;
  await page.getByRole('button',{name:'刷新',exact:true}).click();
  await page.getByText('2 条待处理').waitFor();
  await page.getByRole('button',{name:'生成兑换码',exact:true}).click();
  await heading('课程兑换码');
  const rows = page.locator('.redemption-table tbody tr');
  await rows.nth(29).waitFor();
  assert.ok(await page.getByRole('button',{name:'生成兑换码',exact:true}).isDisabled());
  // The new page number must never be paired with rows from the previous page.
  const pageRequest = page.waitForRequest(r=>r.url().includes('redemption-codes?') && r.url().includes('offset=30'));
  await page.getByRole('button',{name:'下一页'}).click();
  await pageRequest;
  assert.equal(await rows.count(),0);
  releasePage();
  await page.getByText('31 个 · 第 2 页').waitFor();
  assert.equal(await rows.count(),1);
  await page.getByLabel('兑换码状态').selectOption('active');
  await page.getByText('31 个 · 第 1 页').waitFor();
  assert.equal(await rows.count(),30);
  await menu('经营概览').click();
  await heading('经营概览');
  await find.fill('群码');
  await menu('社区与会员群').waitFor();
  await find.press('Escape');
  // Returning home from the code list retains its expanded group.
  assert.equal(await menu('交易管理').getAttribute('aria-expanded'),'true');
  await menu('交易管理').click();
  assert.equal(await menu('交易管理').getAttribute('aria-expanded'),'false');
  await menu('交易管理').click();
  await menu('订单管理').click();
  await heading('订单管理');
  assert.equal(page.url(),admin+'/orders');
  await page.reload();
  await heading('订单管理');
  await menu('经营概览').click();
  await heading('经营概览');
  await page.goBack();
  await heading('订单管理');
  await page.goForward();
  await heading('经营概览');
  await page.locator('.admin-platform-switch').click();
  await page.waitForURL(site+'/app');
  assert.equal(await token(),null);
  await page.goto(admin+'/');
  await heading('经营概览');
  for (const width of [320,390,768]) {
    await page.setViewportSize({width,height:760});
    const opener = page.getByRole('button',{name:'打开管理导航'});
    await opener.click();
    await page.getByRole('dialog',{name:'管理菜单'}).waitFor();
    await find.fill('课件');
    await menu('课时与编排').waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await find.inputValue(),'');
    await page.keyboard.press('Escape');
    await nav.waitFor({state:'hidden'});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true);
  }
  await page.setViewportSize({width:1280,height:800});
  await page.locator('.admin-logout').click();
  await page.waitForURL(admin+'/login');
  await heading('登录管理平台');
  assert.equal(await token(),null);
  await page.locator('.auth-home').click();
  await page.waitForURL(site+'/');
  await page.goto(site+'/login');
  await page.locator('.auth-platform-options > summary').click();
  await page.locator('.auth-platform-switch').click();
  await page.waitForURL(admin+'/login');
  await heading('登录管理平台');
  await page.locator('.auth-platform-switch').click();
  await page.waitForURL(site+'/login');
  await page.goto(admin+'/forgot-password');
  await heading('找回登录密码');
  await page.goto(admin+'/orders');
  user.role = 'learner';
  await signIn();
  await page.getByRole('alert').filter({hasText:'该账号没有管理权限'}).waitFor();
  assert.equal(await token(),null);
  user.role = 'editor';
  await signIn();
  await heading('订单管理');
  assert.equal(page.url(),admin+'/orders');
  assert.equal(await page.getByRole('button',{name:'支付与定价',exact:true}).count(),0);
  await menu('内容概览').click();
  await heading('内容概览');
  await heading('课程维护');
  await find.fill('支付');
  await nav.getByText('没有找到相关功能').waitFor();
  await page.goto(admin+'/analytics');
  await page.getByRole('alert').filter({hasText:'仅管理员'}).waitFor();
  await page.getByRole('button',{name:'返回内容概览'}).click();
  await heading('内容概览');
  // A different tab replaces the session directly, with no intervening logout.
  const sibling = await context.newPage();
  await sibling.goto(admin+'/login');
  user.role = 'admin';
  activeSession = session+'-other';
  await sibling.evaluate(value=>localStorage.setItem('oneshowlearn_token',value),activeSession);
  await heading('经营概览');
  await page.getByText('2 条待处理').waitFor();
  user.role = 'editor';
  activeSession = session;
  await sibling.evaluate(value=>localStorage.setItem('oneshowlearn_token',value),activeSession);
  await heading('内容概览');
  assert.equal(await page.locator('.overview-sales').count(),0);
  await sibling.close();
  await find.fill('订单管理');
  await find.press('Enter');
  await heading('订单管理');
  expired = true;
  await page.reload();
  await page.waitForURL(admin+'/login');
  await heading('登录管理平台');
  assert.equal(await token(),null);
  assert.deepEqual(errors,[]);
  console.log('PASS: admin root, sign-in, noindex, role checks, deep link, reload, history, logout, expiry, site switches, isolated storage. No live requests.');
} finally {
  releasePage();
  await browser.close();
}
