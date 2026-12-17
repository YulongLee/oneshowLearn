// Disposable fixture accounts/database only. Real providers are disabled/blocked.
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createRequire} from 'node:module';
import express from 'express';
import bcrypt from 'bcryptjs';
const require=createRequire(import.meta.url),{chromium}=require('playwright');
const dir=mkdtempSync(path.join(tmpdir(),'osl-account-refinement-'));
Object.assign(process.env,{NODE_ENV:'test',DATABASE_PATH:path.join(dir,'isolated.db'),UPLOAD_DIR:path.join(dir,'uploads'),JWT_SECRET:'isolated-settings-fixture',ASSET_STORAGE:'local',AI_ENABLED:'false',EMAIL_API_KEY:''});
const {db,row,run}=await import('../server/db.mjs'),{signUser}=await import('../server/auth.mjs'),{createApp}=await import('../server/index.mjs');
const insert=(sql,args=[])=>Number(run(sql,args).lastInsertRowid),hash=bcrypt.hashSync('FixturePassword12',4);
let userCount=0;
const user=(name,role='learner')=>{const id=insert('INSERT INTO users(email,password_hash,name,role,email_verified) VALUES(?,?,?,?,1)',['settings-user-'+(++userCount)+'@example.invalid',hash,name,role]);return {id,token:signUser(row('SELECT * FROM users WHERE id=?',[id]))};};
const owner=user('隔离设置学员'),other=user('另一位设置学员'),admin=user('隔离设置管理','admin');
const lp=insert("INSERT INTO learning_paths(slug,title,status) VALUES('settings-path','隔离课程路径','published')"),pack=insert("INSERT INTO project_packs(path_id,slug,title,status) VALUES(?,'settings-course','AI OPC 完整课程','published')",[lp]);
run('INSERT INTO learning_entry_settings(id,course_id) VALUES(1,?)',[pack]);
const product=insert("INSERT INTO products(pack_id,sku,title,price_cents,status) VALUES(?,'settings-course','AI OPC 完整课程',49900,'active')",[pack]);
const {paymentConfiguration,savePaymentConfig}=await import('../server/payment-configuration.mjs');
savePaymentConfig(row('SELECT * FROM users WHERE id=?',[admin.id]),0,{settings:{...paymentConfiguration().settings,productId:product,priceCents:49900,originalPriceCents:99900},secrets:{}});
run('INSERT INTO entitlements(user_id,pack_id,source) VALUES(?,?,?)',[owner.id,pack,'isolated_fixture']);
const state={tasks:[],notes:[],favorites:[],checkIns:[],achievements:[]};
run('INSERT INTO workspace_state(user_id,state_json) VALUES(?,?)',[owner.id,JSON.stringify(state)]);
const privateBefore=JSON.stringify(row('SELECT * FROM workspace_state WHERE user_id=?',[owner.id]));
const {profileFor}=await import('../server/account-profile.mjs');
const app=createApp({publicDocuments:false}),client=path.resolve('dist/client');app.use(express.static(client));app.get('/{*route}',(_q,res)=>res.sendFile(path.join(client,'index.html')));
const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true}),errors=[],writes=[],external=[];let checks=0;
const check=(ok,label)=>{assert.ok(ok,label);checks++;},out=path.resolve('artifacts/account-refinement');mkdirSync(out,{recursive:true});
const context=async u=>{const c=await browser.newContext({viewport:{width:1700,height:1100},reducedMotion:'reduce'});await c.route('**/*',r=>{const q=r.request();if(!q.url().startsWith(base)){external.push(q.url());return r.abort();}if(!['GET','HEAD'].includes(q.method()))writes.push({url:q.url(),method:q.method()});return r.continue();});if(u)await c.addInitScript(token=>{if(location.protocol==='http:')localStorage.setItem('oneshowlearn_token',token);},u.token);c.on('page',p=>p.on('pageerror',e=>errors.push(e.message)));return c;};
const ready=async p=>{await p.getByLabel('昵称',{exact:true}).waitFor();await p.locator('.ws-profile').waitFor();};
const tab=(p,name)=>p.getByRole('navigation',{name:'设置分类'}).getByRole('button',{name:new RegExp('^'+name)});
try{
 const c=await context(owner),p=await c.newPage();await p.goto(base+'/account');await ready(p);
 check(await p.locator('.as-navigation button').count()===4,'four real settings sections');
 check(await p.locator('.as-avatar').count()===1,'one avatar');check(!await p.locator('.as-heading').innerText().then(t=>t.includes('ACCOUNT')),'no decorative eyebrow');
 check((await p.locator('.as-save-footer [role=status]').innerText()).includes('资料已同步'),'initial sync not fake autosave');
 check(await p.getByRole('button',{name:'保存修改',exact:true}).isDisabled(),'pristine save disabled');check(writes.length===0,'entry entirely read-only');
 await p.screenshot({path:path.join(out,'settings-1700.png'),fullPage:true});
 for(const width of [320,390,768,1024,1440,1920,2560]){await p.setViewportSize({width,height:1000});await p.waitForTimeout(90);const fits=await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);if(!fits)console.log(await p.evaluate(()=>[...document.querySelectorAll('.ws-topbar,.ws-topbar>*,.ws-user-actions,.ws-account-control,.ws-profile')].map(e=>({class:e.className,left:e.getBoundingClientRect().left,right:e.getBoundingClientRect().right,width:e.getBoundingClientRect().width}))));check(fits,'no overflow '+width);check(await p.locator('.account-settings button:visible').evaluateAll(els=>els.every(e=>e.getBoundingClientRect().height>=44)),'minimum targets '+width);if([390,1440,1920].includes(width))await p.screenshot({path:path.join(out,'settings-'+width+'.png'),fullPage:true});}
 await p.setViewportSize({width:1700,height:1100});
 await p.getByLabel('昵称',{exact:true}).fill('  ');await p.getByRole('button',{name:'保存修改',exact:true}).click();check(await p.locator('#account-name-error').isVisible(),'inline trimmed-name validation');check(await p.getByLabel('昵称',{exact:true}).getAttribute('aria-invalid')==='true','invalid field marked');check(writes.length===0,'invalid name never submitted');check(await p.getByLabel('昵称',{exact:true}).evaluate(e=>e===document.activeElement),'first invalid field focused');
 await p.getByLabel('昵称',{exact:true}).fill('资料编辑中的学员');await p.getByLabel('个人简介',{exact:true}).fill('自己的私人产品想法');check((await p.locator('.as-save-footer').innerText()).includes('有未保存的修改'),'manual save notice');
 await tab(p,'登录与安全').click();check(await p.locator('.as-draft-notice').isVisible(),'cross-section draft notice');await p.getByLabel('当前密码',{exact:true}).fill('temporary-password-draft');await tab(p,'学习偏好').click();await tab(p,'登录与安全').click();check(await p.getByLabel('当前密码',{exact:true}).inputValue()==='temporary-password-draft','password draft retained');await p.getByRole('button',{name:'清空输入',exact:true}).click();await tab(p,'个人资料').click();check(await p.getByLabel('个人简介',{exact:true}).inputValue()==='自己的私人产品想法','profile draft retained across sections');
 await p.locator('.as-help button').click();check(new URL(p.url()).pathname==='/account','help respects unsaved navigation guard');check(await p.locator('.as-error').innerText().then(t=>t.includes('尚未保存')),'dirty departure message');
 let fail=true,hold=false,release;await c.route('**/api/auth/profile',async r=>{if(r.request().method()!=='PUT')return r.fallback();if(hold)await new Promise(resolve=>release=resolve);if(fail)return r.fulfill({status:503,json:{error:'隔离保存失败，请重试'}});return r.fallback();});
 hold=true;await p.getByRole('button',{name:'保存修改',exact:true}).click();await p.waitForFunction(()=>document.querySelector('#account-profile fieldset')?.disabled);check(await p.getByLabel('昵称',{exact:true}).isDisabled(),'pending profile input locked');check(await tab(p,'我的订单').isDisabled()&&await p.locator('.as-help button').isDisabled(),'pending navigation controls locked');release();hold=false;await p.locator('.as-error').getByText('隔离保存失败，请重试',{exact:true}).waitFor();check((await p.locator('.as-save-footer').innerText()).includes('保存失败'),'honest failed state');check(await p.getByLabel('个人简介',{exact:true}).inputValue()==='自己的私人产品想法','failed save retains input');
 fail=false;await p.getByRole('button',{name:'保存修改',exact:true}).click();await p.getByRole('button',{name:'保存修改',exact:true}).waitFor();await p.waitForFunction(()=>document.querySelector('.as-save-footer [role=status]')?.textContent.includes('修改已保存'));check(profileFor(owner.id).name==='资料编辑中的学员'&&profileFor(owner.id).bio==='自己的私人产品想法','manual save persisted');check(profileFor(other.id).name===otherName(),'other account unchanged');
 await p.getByLabel('个人简介',{exact:true}).fill('冲突中的输入必须保留');run('UPDATE account_profiles SET revision=revision+1,bio=? WHERE user_id=?',['另一窗口已保存的简介',owner.id]);await p.getByRole('button',{name:'保存修改',exact:true}).click();await p.getByRole('button',{name:'重新载入资料',exact:true}).waitFor();check(await p.getByLabel('个人简介',{exact:true}).inputValue()==='冲突中的输入必须保留','CAS preserves draft');check(await p.getByRole('button',{name:'保存修改',exact:true}).isDisabled(),'conflict refuses blind overwrite');await p.getByRole('button',{name:'重新载入资料',exact:true}).click();await p.getByRole('button',{name:'继续编辑',exact:true}).click();check(await p.getByLabel('个人简介',{exact:true}).inputValue()==='冲突中的输入必须保留','reload confirmation cancel retains input');await p.getByRole('button',{name:'重新载入资料',exact:true}).click();await p.getByRole('button',{name:'重新载入',exact:true}).click();await p.waitForFunction(()=>document.querySelector('#account-bio')?.value==='另一窗口已保存的简介');check(true,'explicit reload fetches actual latest profile');
 const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/gS8AAAAASUVORK5CYII=','base64');
 const avatarBefore=profileFor(owner.id).avatar,avatarWrites=writes.length;await p.getByLabel('选择头像',{exact:true}).setInputFiles({name:'avatar.png',mimeType:'image/png',buffer:image});await p.locator('.as-avatar-pending').waitFor();check(profileFor(owner.id).avatar===avatarBefore&&writes.length===avatarWrites,'avatar selection local until save');check(await p.locator('.as-avatar img').getAttribute('src').then(s=>s.startsWith('data:image/jpeg;base64,')),'existing center-crop pipeline retained');await p.getByRole('button',{name:'撤销修改',exact:true}).click();check(await p.locator('.as-avatar img,.as-avatar-pending').count()===0,'undo avatar restores synced profile');
 await p.getByLabel('选择头像',{exact:true}).setInputFiles({name:'bad.txt',mimeType:'text/plain',buffer:Buffer.from('not an image')});check(await p.locator('.as-error').innerText().then(t=>t.includes('5 MB')),'invalid avatar explained');
 await p.getByLabel('昵称',{exact:true}).fill('短期修改');await p.getByRole('button',{name:'撤销修改',exact:true}).click();
 await tab(p,'学习偏好').click();const preferenceWrites=writes.length;await p.getByLabel('默认播放速度',{exact:true}).selectOption('1.5');check(await p.evaluate(()=>localStorage.getItem('osl-playback-rate'))==='1.5','actual browser-only preference');check(writes.length===preferenceWrites,'no account write for preference');await p.getByRole('button',{name:'恢复默认偏好',exact:true}).click();check(await p.getByLabel('默认播放速度',{exact:true}).inputValue()==='1','preferences restored');
 await tab(p,'我的订单').click();await p.getByRole('heading',{name:'还没有订单',exact:true}).waitFor();check((await p.locator('#account-orders').innerText()).includes('每页 20 笔'),'truthful paginated order list');check((await p.locator('#account-orders').innerText()).includes('人工确认订单'),'manual history included explicitly');
 await tab(p,'登录与安全').click();await p.getByRole('button',{name:'退出当前浏览器',exact:true}).click();check(await p.getByRole('heading',{name:'退出当前浏览器？',exact:true}).isVisible(),'current-only logout confirmed');await p.getByRole('button',{name:'取消',exact:true}).click();await p.getByRole('button',{name:'退出所有设备',exact:true}).click();check(await p.getByRole('heading',{name:'退出所有设备？',exact:true}).isVisible(),'all-device revocation distinct');await p.getByRole('button',{name:'取消',exact:true}).click();
 await tab(p,'个人资料').click();await p.locator('.as-help button').click();await p.waitForURL(base+'/support');check(true,'clean help uses real support route');
 const oc=await context(other),op=await oc.newPage();await op.goto(base+'/account');await ready(op);check(await op.getByLabel('昵称',{exact:true}).inputValue()==='另一位设置学员','owner-only profile');
 const fc=await context(other),fp=await fc.newPage();let failRead=true;await fc.route('**/api/auth/profile',r=>r.request().method()==='GET'&&failRead?r.fulfill({status:503,json:{error:'隔离资料读取失败'}}):r.fallback());await fp.goto(base+'/account');await fp.getByRole('button',{name:'重新加载',exact:true}).waitFor();check(await fp.locator('#account-name').count()===0,'failed read not empty editable form');failRead=false;await fp.getByRole('button',{name:'重新加载',exact:true}).click();await ready(fp);check(true,'profile read retry works');
 const gc=await context(),gp=await gc.newPage();await gp.goto(base+'/account');await gp.getByRole('heading',{name:'登录后管理你的账号',exact:true}).waitFor();check(await gp.locator('.as-panel,.as-help').count()===0,'guest private settings gated');await gp.getByRole('button',{name:'登录学习账号',exact:true}).click();await gp.waitForURL(/\/login\?returnTo=%2Faccount$/);check(true,'guest settings preserves its login return destination');await gp.goto(base+'/account');await gp.getByRole('heading',{name:'登录后管理你的账号',exact:true}).waitFor();
 for(const route of ['/auth/profile','/auth/identities','/commerce/orders'])check((await gc.request.get(base+'/api'+route)).status()===401,'anonymous '+route);
 check(JSON.stringify(row('SELECT * FROM workspace_state WHERE user_id=?',[owner.id]))===privateBefore,'private learning records unaffected');check(paymentConfiguration().settings.priceCents===49900,'pricing unchanged');
 check(writes.every(w=>w.url===base+'/api/auth/profile'&&w.method==='PUT'),'only explicit isolated profile writes, no payment/login/provider calls');assert.deepEqual(errors,[]);
 if(process.argv.includes('--menu')){
  const startChecks=checks,mc=await context(owner),mp=await mc.newPage();await mp.goto(base+'/account');await ready(mp);
  const openMenu=async page=>{await page.locator('.ws-profile').click();await page.locator('.ws-user-menu').waitFor();};
  const menuButton=(page,label)=>page.locator('.ws-user-menu').getByRole('button',{name:label,exact:true});
  // A slow help chunk must not let the previous settings tab swallow a logout request.
  const slow=await context(owner), pending=await slow.newPage();
  const release=Promise.withResolvers();
  await pending.route(base+'/assets/ServiceCenter-*.js',async route=>{
    await release.promise;
    await route.continue();
  });
  try {
    await pending.goto(base+'/account?section=orders');
    await pending.getByRole('heading',{name:'还没有订单',exact:true}).waitFor();
    const helpRequest=pending.waitForRequest(base+'/assets/ServiceCenter-*.js');
    await openMenu(pending);await menuButton(pending,'帮助与售后').click();
    await pending.waitForURL(base+'/support');
    await helpRequest;
    await openMenu(pending);await menuButton(pending,'退出登录').click();
    await pending.waitForURL(base+'/account?section=security&confirmLogout=current');
    await pending.getByRole('heading',{name:'退出当前浏览器？',exact:true}).waitFor();
    await pending.getByRole('button',{name:'取消',exact:true}).click();
    check(await pending.evaluate(()=>Boolean(localStorage.getItem('oneshowlearn_token'))),'logout while help loads still requires confirmation');
  } finally { release.resolve(); await pending.unrouteAll({behavior:'wait'}); await slow.close(); }
  await openMenu(mp);
  check(await mp.locator('.ws-user-menu-identity strong').innerText()===profileFor(owner.id).name,'actual menu identity');
  check(await menuButton(mp,'账号设置').count()===1&&await menuButton(mp,'退出登录').count()===1,'distinct settings/logout');
  check(await menuButton(mp,'进入管理平台').count()===0,'learner never gets management link');
  for(const width of [320,390,768,1024,1440,1920,2560]){
   await mp.setViewportSize({width,height:1000});await mp.waitForTimeout(70);
   check(await mp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'menu no page overflow '+width);
   check(await mp.locator('.ws-user-menu').evaluate(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.bottom<=innerHeight;}),'menu in viewport '+width);
   check(await mp.locator('.ws-user-menu button').evaluateAll(els=>els.every(e=>e.getBoundingClientRect().height>=44)),'menu touch targets '+width);
   if([390,1440].includes(width))await mp.screenshot({path:path.join(out,'account-menu-'+width+'.png'),fullPage:true});
  }
  await mp.setViewportSize({width:390,height:360});check(await mp.locator('.ws-user-menu').evaluate(e=>e.scrollHeight>e.clientHeight),'short-screen menu scrolls');
  await menuButton(mp,'退出登录').scrollIntoViewIfNeeded();check(await menuButton(mp,'退出登录').isVisible(),'logout reachable on short screen');
  await mp.setViewportSize({width:1440,height:1000});await mp.keyboard.press('Escape');check(await mp.locator('.ws-user-menu').count()===0,'Escape dismisses');check(await mp.locator('.ws-profile').evaluate(e=>e===document.activeElement),'Escape returns trigger focus');
  await mp.keyboard.press('ArrowDown');check(await menuButton(mp,'我的课程').evaluate(e=>e===document.activeElement),'arrow opens and focuses first');await mp.keyboard.press('End');check(await menuButton(mp,'退出登录').evaluate(e=>e===document.activeElement),'End focuses last');await mp.keyboard.press('Home');check(await menuButton(mp,'我的课程').evaluate(e=>e===document.activeElement),'Home focuses first');await mp.keyboard.press('ArrowUp');check(await menuButton(mp,'退出登录').evaluate(e=>e===document.activeElement),'arrow wraps');await mp.keyboard.press('Escape');
  await openMenu(mp);await mp.getByRole('heading',{name:'设置中心',exact:true}).click();check(await mp.locator('.ws-user-menu').count()===0,'outside pointer dismisses');
  await openMenu(mp);await mp.locator('.ws-search input').focus();check(await mp.locator('.ws-user-menu').count()===0,'tab/focus away dismisses');
  await mp.getByLabel('个人简介',{exact:true}).fill('菜单切换仍保留的隔离草稿');await openMenu(mp);await menuButton(mp,'我的订单').click();await mp.getByRole('heading',{name:'还没有订单',exact:true}).waitFor();check(new URL(mp.url()).pathname==='/account','orders stays in mounted settings');await openMenu(mp);await menuButton(mp,'账号设置').click();check(await mp.getByLabel('个人简介',{exact:true}).inputValue()==='菜单切换仍保留的隔离草稿','menu section changes preserve profile draft');
  await openMenu(mp);await menuButton(mp,'退出登录').click();await mp.getByRole('heading',{name:'退出当前浏览器？',exact:true}).waitFor();await mp.getByRole('button',{name:'取消',exact:true}).click();await openMenu(mp);await menuButton(mp,'账号设置').click();check(await mp.getByLabel('个人简介',{exact:true}).inputValue()==='菜单切换仍保留的隔离草稿','cancel logout preserves draft');
  await mp.getByRole('button',{name:'撤销修改',exact:true}).click();
  await openMenu(mp);await menuButton(mp,'我的课程').click();await mp.waitForURL(base+'/courses');check(true,'my courses real destination');await openMenu(mp);await menuButton(mp,'学习计划').click();await mp.waitForURL(base+'/plan');check(true,'plan real destination');
  await openMenu(mp);await menuButton(mp,'我的订单').click();await mp.waitForURL(base+'/account?section=orders');await mp.getByRole('heading',{name:'还没有订单',exact:true}).waitFor();check(true,'cross-route orders opens exact section');
  await openMenu(mp);await menuButton(mp,'帮助与售后').click();await mp.waitForURL(base+'/support');check(true,'support real destination');
  await openMenu(mp);await menuButton(mp,'退出登录').click();await mp.getByRole('heading',{name:'退出当前浏览器？',exact:true}).waitFor();check(await mp.evaluate(()=>Boolean(localStorage.getItem('oneshowlearn_token'))),'selection never logs out');await mp.getByRole('button',{name:'取消',exact:true}).click();check(await mp.evaluate(()=>Boolean(localStorage.getItem('oneshowlearn_token'))),'cancel keeps session');
  const exitWrites=writes.length;await openMenu(mp);await menuButton(mp,'退出登录').click();await mp.getByRole('button',{name:'确认退出当前浏览器',exact:true}).click();await mp.waitForURL(base+'/login');check(!await mp.evaluate(()=>localStorage.getItem('oneshowlearn_token')),'explicit current-browser logout works');check(writes.length===exitWrites,'current logout never calls all-device revocation');
  const ac=await context(admin),ap=await ac.newPage();await ap.goto(base+'/account');await ready(ap);await openMenu(ap);check(await menuButton(ap,'进入管理平台').count()===1,'actual management role preserved');await menuButton(ap,'进入管理平台').click();await ap.waitForURL(base+'/admin');check(true,'management destination');
  await openMenu(gp);check(await menuButton(gp,'登录 / 注册').count()===1,'guest login provided');for(const label of ['我的订单','退出登录','进入管理平台'])check(await menuButton(gp,label).count()===0,'guest excludes '+label);
  const ec=await context(other),ep=await ec.newPage();await ec.route('**/api/auth/me',r=>r.fulfill({status:401,json:{error:'隔离过期状态'}}));await ep.goto(base+'/account');await ep.locator('.ws-status-error').waitFor();await openMenu(ep);check(!await ep.locator('.ws-user-menu').innerText().then(t=>t.includes('另一位设置学员')),'failed identity never exposes stale name');check(await menuButton(ep,'我的订单').count()===0,'expired account hides private actions');
  run('UPDATE users SET name=? WHERE id=?',['超长昵称'.repeat(20),other.id]);const lc=await context(other),lpage=await lc.newPage();await lpage.goto(base+'/account');await ready(lpage);await lpage.setViewportSize({width:320,height:700});await openMenu(lpage);check(await lpage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'long actual name wraps safely');
  const bc=await context(other),bp=await bc.newPage();await bp.goto(base+'/account?section=orders');await bp.getByRole('heading',{name:'还没有订单',exact:true}).waitFor();check(await bp.locator('.as-navigation button[aria-current=page]').innerText()==='我的订单','orders deep link works after direct load');
  const nc=await context(owner),np=await nc.newPage();await np.goto(base+'/notes');await np.getByRole('button',{name:'新建笔记',exact:true}).click();await np.getByLabel('笔记标题',{exact:true}).fill('菜单退出必须保留的笔记');await openMenu(np);await menuButton(np,'退出登录').click();await np.getByRole('heading',{name:'保留未保存的修改？',exact:true}).waitFor();check(new URL(np.url()).pathname==='/notes','note departure guard precedes logout');await np.getByRole('button',{name:'继续编辑',exact:true}).click();check(await np.getByLabel('笔记标题',{exact:true}).inputValue()==='菜单退出必须保留的笔记','cancel departure keeps note draft');check(await np.evaluate(()=>Boolean(localStorage.getItem('oneshowlearn_token'))),'cancel departure keeps token');
  await openMenu(np);await menuButton(np,'返回官网').click();await np.getByRole('heading',{name:'保留未保存的修改？',exact:true}).waitFor();await np.getByRole('button',{name:'放弃修改',exact:true}).click();await np.waitForURL(base+'/');check(true,'confirmed departure uses actual public homepage');
  assert.deepEqual(errors,[]);console.log('External assets blocked:',[...new Set(external.map(url=>new URL(url).origin))]);check(!external.some(url=>/alipay|weixin|aliyuncs|dashscope|minimax/.test(url)),'no provider requests even attempted');console.log(`PASS ${checks-startChecks} account menu browser checks: actual identity/roles/guests/errors, 320–2560px and short-screen scrolling, keyboard/focus/outside, actual destinations, mounted drafts, confirmation/cancellation and local-only logout`);
 }
 console.log(`PASS ${checks} isolated settings/menu checks; zero script errors or live provider operations`);
 function otherName(){return '另一位设置学员';}
}finally{await browser.close();if(process.argv.includes('--preview'))console.log('Isolated preview: '+base+'/account');else{await new Promise(r=>server.close(r));db.close();rmSync(dir,{recursive:true,force:true});}}
