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
let expired = false;
try {
  await context.route('**/*', async route => {
    const request = route.request();
    const {origin, pathname} = new URL(request.url());
    const auth = request.headers().authorization;
    const reject = () => {errors.push(request.method()+' '+origin+pathname);return route.abort();};
    if (![site,admin].includes(origin) || request.url().includes(session)) return reject();
    if (auth && (origin !== admin || auth !== 'Bearer '+session)) return reject();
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
  await heading('内容运营');
  assert.equal(page.url(),admin+'/');
  assert.equal(await token(),session);
  await page.getByRole('button',{name:'订单管理',exact:true}).click();
  await heading('订单管理');
  assert.equal(page.url(),admin+'/orders');
  await page.reload();
  await heading('订单管理');
  await page.getByRole('button',{name:'内容运营',exact:true}).click();
  await heading('内容运营');
  await page.goBack();
  await heading('订单管理');
  await page.goForward();
  await heading('内容运营');
  await page.locator('.admin-platform-switch').click();
  await page.waitForURL(site+'/app');
  assert.equal(await token(),null);
  await page.goto(admin+'/');
  await heading('内容运营');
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
  expired = true;
  await page.reload();
  await page.waitForURL(admin+'/login');
  await heading('登录管理平台');
  assert.equal(await token(),null);
  assert.deepEqual(errors,[]);
  console.log('PASS: admin root, sign-in, noindex, role checks, deep link, reload, history, logout, expiry, site switches, isolated storage. No live requests.');
} finally {
  await browser.close();
}
