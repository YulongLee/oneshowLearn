// Real built public documents in a disposable, query-only database. Never production or providers.
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {guideLibrary} from '../server/guide-library.mjs';

export function seoRequestAllowed(url,method,base) {
  if(!['GET','HEAD'].includes(method))return false;
  try{return new URL(url).origin===new URL(base).origin;}catch{return false;}
}

export async function waitForSeoNativeDocument(page,expected) {
  // A context page event can expose the new tab's already-loaded about:blank.
  // Observe the exact original href before checking the real document's state.
  await page.waitForURL(expected,{waitUntil:'domcontentloaded'});
  await page.waitForLoadState('domcontentloaded');
}

export function createPublicOfferReadiness(page,base,offerResponses=[]) {
  const origin=new URL(base).origin,home=origin+'/',offerUrl=origin+'/api/commerce/offer',mainFrame=page.mainFrame();
  let document={epoch:0,url:mainFrame.url()},navigation=null;const requests=new WeakMap(),reads=[];
  const offerPath=request=>{try{return new URL(request.url()).pathname==='/api/commerce/offer';}catch{return false;}};
  const diagnostic=(error,phase)=>{
    const name=/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(error?.name)?error.name:'Error',code=/^[A-Z][A-Z0-9_]{0,63}$/.test(error?.code)?':'+error.code:'';
    // Only fixed categories leave this helper, never response text, headers or
    // raw error messages (JSON parse errors can themselves contain body text).
    const message=String(error?.message||''),category=name==='SyntaxError'||/Unexpected token|Unexpected end.*JSON|not valid JSON|JSON\.parse/i.test(message)?'json-parse':/No resource with given identifier|No data found for resource|Response body is unavailable|Protocol error.*Network\.getResponseBody/i.test(message)?'body-unavailable':/Target.*closed|page.*closed|context.*closed|browser.*closed/i.test(message)?'target-closed':/net::ERR_|ECONN|EPIPE|ETIMEDOUT|network|socket|fetch failed/i.test(message)?'transport':'unknown';
    return phase+':'+category+':'+name+code;
  };
  const body=(record,response)=>{
    if(!record.body){const status=response.status();record.body=Promise.resolve().then(()=>response.json()).then(value=>({status,value})).catch(error=>({status,error:diagnostic(error,'response-json')}));}
    return record.body;
  };
  const track=(request,response,sourceDocument)=>{
    let record=requests.get(request);if(record){if(response)body(record,response);return record;}
    record={sourceDocument};requests.set(request,record);reads.push(record);
    record.promise=response?body(record,response):Promise.resolve().then(()=>request.response()).then(response=>response?body(record,response):{status:null,error:'request-response:no-response:Error'}).catch(error=>({status:null,error:diagnostic(error,'request-response')}));
    offerResponses.push(record.promise);return record;
  };
  page.on('framenavigated',frame=>{
    if(frame!==mainFrame)return;const url=frame.url();
    // History/replaceState also emits framenavigated. Advance a document only
    // when its main-frame navigation request commits, including same-URL reload.
    if(navigation?.headers&&navigation.url===url){document={epoch:document.epoch+1,url};navigation=null;}
    else document={...document,url};
  });
  page.on('request',request=>{
    try{if(request.isNavigationRequest()&&request.resourceType()==='document'&&request.frame()===mainFrame)navigation={request,url:request.url(),headers:false};}catch{}
    if(!offerPath(request))return;let sourceDocument=null;
    try{if(request.frame()===mainFrame)sourceDocument=Object.freeze({...document});}catch{}
    track(request,null,sourceDocument);
  });
  page.on('requestfailed',request=>{if(navigation?.request===request)navigation=null;});
  // Include even a response whose request preceded observation, but never
  // invent its source document from the frame's later/current URL.
  page.on('response',response=>{const request=response.request();if(navigation?.request===request)navigation.headers=true;if(offerPath(request))track(request,response,null);});
  const beforeNavigation=async()=>{
    let consumed=0;
    while(consumed<reads.length){const batch=reads.slice(consumed);consumed=reads.length;for(const captured of await Promise.all(batch.map(record=>record.promise))){assert.ok(!captured.error,'Public offer body acknowledgement failed: status='+captured.status+'; error='+captured.error);assert.equal(captured.status,200,'Public offer acknowledgement status must remain 200');}}
  };
  const homeNavigation=async action=>{
    await beforeNavigation();const epoch=document.epoch+1;
    const response=page.waitForResponse(response=>{
      const request=response.request(),source=requests.get(request)?.sourceDocument;
      return request.method()==='GET'&&request.url()===offerUrl&&source?.epoch===epoch&&source.url===home;
    });
    const [acknowledged]=await Promise.all([response,Promise.resolve().then(action)]);
    await track(acknowledged.request(),acknowledged,null).promise;
    await beforeNavigation();
  };
  return {homeNavigation,beforeNavigation};
}

// Parse data, never execute a CMS value or a script. The browser also parses these exact blocks.
export function seoJsonBlocks(html,{id,type}={}) {
  const result=[];
  for(const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
    const attributes=match[1],value=name=>attributes.match(new RegExp('(?:^|\\s)'+name+'\\s*=\\s*(["\u0027])([^"\u0027]*)\\1','i'))?.[2];
    if(id&&value('id')!==id||type&&value('type')!==type)continue;
    result.push(JSON.parse(match[2]));
  }
  return result;
}

const safeTypes=node=>Array.isArray(node?.['@type'])?node['@type']:[node?.['@type']];
const graph=blocks=>blocks.flatMap(block=>Array.isArray(block)?graph(block):block?.['@graph']?graph(block['@graph']):[block]);
const priceInGraph=blocks=>{
  const found=[];
  const visit=value=>{if(!value||typeof value!=='object')return;if(safeTypes(value).includes('Offer'))found.push(String(value.price));for(const child of Object.values(value))if(typeof child==='object')Array.isArray(child)?child.forEach(visit):visit(child);};
  blocks.forEach(visit);return found;
};

export async function checkPublicSeoUi() {
  const temp=mkdtempSync(path.join(tmpdir(),'osl-public-seo-')),out=path.resolve('artifacts/public-seo');
  mkdirSync(out,{recursive:true});
  const origin='https://seo.example.invalid',privateMarker='ISOLATED_PRIVATE_SEO_CONTENT',draftMarker='ISOLATED_DRAFT_SEO_CONTENT';
  Object.assign(process.env,{NODE_ENV:'test',DATABASE_PATH:path.join(temp,'isolated.db'),UPLOAD_DIR:path.join(temp,'uploads'),JWT_SECRET:'isolated-public-seo-only',APP_ORIGIN:origin,APP_URL:origin,ASSET_STORAGE:'local',AI_ENABLED:'false',EMAIL_API_KEY:'',EMAIL_SMTP_HOST:'',REGISTRATION_ENABLED:'false',MINERU_API_KEY:'',PAYMENT_CONFIG_ENCRYPTION_KEY:'ce'.repeat(32)});
  const {db,row,rows,run}=await import('../server/db.mjs');
  const {createApp}=await import('../server/index.mjs');
  const {paymentConfiguration,savePaymentConfig}=await import('../server/payment-configuration.mjs');
  const {SITE_DEFAULTS}=await import('../server/site-defaults.mjs');
  const {loadPublicSeoData}=await import('../server/public-seo-data.mjs');
  const add=(sql,args=[])=>Number(run(sql,args).lastInsertRowid);
  const owner=add("INSERT INTO users(email,password_hash,name,role,email_verified) VALUES('seo-private@example.invalid','unused',?,'admin',1)",[privateMarker]);
  run('INSERT INTO workspace_state(user_id,state_json) VALUES(?,?)',[owner,JSON.stringify({notes:[{id:'seo-private-note',title:privateMarker,body:privateMarker}]})]);
  const routeId=add("INSERT INTO learning_paths(slug,title,description,status) VALUES('seo-learning-route','SEO隔离学习路线','从想法到产品的实际学习目录','published')");
  const pack=add("INSERT INTO project_packs(path_id,slug,title,subtitle,description,deliverable,status) VALUES(?,'seo-public-course','SEO公开课程','实际课程简介','学习AI产品开发的实际公开说明','实践学习记录','published')",[routeId]);
  const otherPack=add("INSERT INTO project_packs(path_id,slug,title,subtitle,description,status) VALUES(?,'seo-other-course','SEO另一门公开课程','另一门实际课程简介','另一门课程公开说明','published')",[routeId]);
  add("INSERT INTO project_packs(path_id,slug,title,description,status) VALUES(?,'seo-draft-course',?,?,'draft')",[routeId,draftMarker,draftMarker]);
  add("INSERT INTO project_packs(path_id,slug,title,description,status) VALUES(?,'seo-archived-course',?,?,'archived')",[routeId,draftMarker,draftMarker]);
  run('INSERT INTO learning_entry_settings(id,course_id) VALUES(1,?)',[pack]);
  const product=add("INSERT INTO products(pack_id,sku,title,price_cents,status) VALUES(?,'SEO-ISOLATED','SEO公开课程',49900,'active')",[pack]);
  add("INSERT INTO products(pack_id,sku,title,price_cents,status) VALUES(?,'SEO-ISOLATED-OTHER','SEO另一门公开课程',12999,'active')",[otherPack]);
  const savePrice=(sale,original)=>{const current=paymentConfiguration();return savePaymentConfig({id:owner,role:'admin'},current.version,{settings:{...current.settings,productId:product,priceCents:sale,originalPriceCents:original},secrets:{}});};
  savePrice(49900,499900);
  let firstPlacement;
  for(const [index,pid] of [pack,otherPack].entries()) {
    const chapter=add("INSERT INTO project_steps(pack_id,title,summary,status,sort_order) VALUES(?,?,?,'published',1)",[pid,'第1章 公开课程目录','公开学习方向']);
    run('INSERT INTO opc_stage_steps(step_id,phase) VALUES(?,1)',[chapter]);
    for(let number=0;number<2;number++) {
      const lesson=add("INSERT INTO learning_lessons(title,subtitle,config,status) VALUES(?,?,?,'published')",['公开课时 '+(index+1)+'-'+(number+1),'实际公开目录标题',JSON.stringify({isDemoMedia:false,tasks:[],operations:[],slides:[],mappings:[]})]);
      const placement=add("INSERT INTO lesson_placements(lesson_id,chapter_id,is_preview,sort_order,status) VALUES(?,?,?,?, 'published')",[lesson,chapter,number===0?1:0,number]);
      if(index===0&&number===0)firstPlacement=placement;
    }
    add("INSERT INTO content_items(step_id,type,title,body,resource_url,is_preview,status) VALUES(?,'document','锁定资料标题',?,'https://private.example.invalid/private.pdf',0,'published')",[chapter,privateMarker]);
  }
  const authored={...SITE_DEFAULTS.public,title:'SEO公开首页 & 安全测试',description:'真实发布的AI产品学习说明',footerTitle:'SEO公开课程入口',courseIds:[pack],projectIds:[]};
  run("INSERT INTO site_pages(key,draft_json,published_json) VALUES('public',?,?)",[JSON.stringify({...authored,title:draftMarker,description:draftMarker}),JSON.stringify(authored)]);
  let documentFailure=false;
  const app=createApp({publicDocuments:{origin,loadData:descriptor=>{if(documentFailure)throw Error(privateMarker+' internal unavailable detail');return loadPublicSeoData(descriptor);}}});
  // No catch-all shell: this exercises the document middleware's real 404 decisions.
  const {default:express}=await import('express');
  app.use('/assets',express.static(path.resolve('dist/client/assets'),{index:false}));
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const {chromium}=await import('playwright'),browser=await chromium.launch({headless:true});
  const errors=[],writes=[],external=[],providerCalls=[];let checks=0;
  const nativeFetch=globalThis.fetch;
  globalThis.fetch=(input,options)=>{const url=typeof input==='string'?input:input?.url||String(input);if(!seoRequestAllowed(url,options?.method||input?.method||'GET',base)){providerCalls.push({url,method:options?.method||'GET'});return Promise.reject(Error('Unexpected non-local/write request in isolated SEO acceptance'));}return nativeFetch(input,options);};
  const check=(ok,label)=>{assert.ok(ok,label);checks++;console.log('PASS '+label);};
  const equal=(actual,expected,label)=>{assert.deepEqual(actual,expected,label);checks++;console.log('PASS '+label);};
  const snapshot=()=>JSON.stringify({schema:rows("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type,name"),tables:rows("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").map(({name})=>[name,rows('SELECT * FROM "'+name.replaceAll('"','""')+'"')])});
  let protectedSnapshot;
  const freeze=()=>{db.exec('PRAGMA query_only=ON');protectedSnapshot=snapshot();};
  const change=fn=>{equal(snapshot(),protectedSnapshot,'previous browsing preserved all schema and table values');db.exec('PRAGMA query_only=OFF');fn();freeze();};
  freeze();
  const request=async route=>{const response=await fetch(base+route,{redirect:'manual'});return {response,html:await response.text()};};
  const context=async javaScriptEnabled=>{
    const c=await browser.newContext({viewport:{width:1440,height:1000},javaScriptEnabled,reducedMotion:'reduce'});
    await c.route('**/*',r=>{const q=r.request();if(!['GET','HEAD'].includes(q.method())){writes.push({url:q.url(),method:q.method()});return r.abort();}if(!seoRequestAllowed(q.url(),q.method(),base)){external.push(q.url());return r.abort();}return r.continue();});
    c.on('page',p=>{p.on('pageerror',error=>errors.push(error.message));p.on('console',message=>{if(message.type()==='error'&&/hydration|hydrating|Minified React error|server rendered HTML/i.test(message.text()))errors.push(message.text());});});return c;
  };
  const facts=page=>page.evaluate(()=>({title:document.title,descriptions:[...document.querySelectorAll('meta[name="description"]')].map(e=>e.content),robots:[...document.querySelectorAll('meta[name="robots"]')].map(e=>e.content),canonicals:[...document.querySelectorAll('link[rel="canonical"]')].map(e=>e.href),h1:[...document.querySelectorAll('h1')].map(e=>e.textContent.trim()),og:Object.fromEntries([...document.querySelectorAll('meta[property^="og:"]')].map(e=>[e.getAttribute('property'),e.content])),twitter:Object.fromEntries([...document.querySelectorAll('meta[name^="twitter:"]')].map(e=>[e.name,e.content])),json:[...document.querySelectorAll('script[type="application/ld+json"]')].map(e=>JSON.parse(e.textContent))}));
  const metadata=async(page,{canonical,indexed,label})=>{const d=await facts(page);check(Boolean(d.title.trim()),label+' non-empty title');equal(d.descriptions.length,1,label+' exactly one description');check(Boolean(d.descriptions[0].trim()),label+' meaningful description');equal(d.robots.length,1,label+' exactly one robots instruction');check(indexed?!/noindex/i.test(d.robots[0]):/noindex/i.test(d.robots[0]),label+' correct indexing boundary');if(canonical){equal(d.canonicals,[canonical],label+' exact trusted canonical');equal(d.og['og:title'],d.title,label+' share title matches document title');equal(d.og['og:url'],canonical,label+' share URL matches canonical');equal(d.twitter['twitter:title'],d.title,label+' Twitter title matches document title');check(Boolean(d.og['og:image'])&&new URL(d.og['og:image']).origin===origin,label+' actual trusted share image exists');equal(d.twitter['twitter:image'],d.og['og:image'],label+' Twitter and OpenGraph image agree');}else{check(d.canonicals.every(v=>!v.includes('PRIVATE')&&!v.includes('order')&&!v.includes('token')),label+' no private canonical query');if(!indexed){equal(d.og,{},label+' no inherited public share metadata');equal(d.twitter,{},label+' no inherited Twitter metadata');}}check(!JSON.stringify(d).includes(privateMarker)&&!JSON.stringify(d).includes(draftMarker),label+' no private or draft metadata');return d;};
  const decodeImages=async(page,selector)=>{const images=page.locator(selector);for(const image of await images.all()){if(!await image.isVisible())continue;await image.scrollIntoViewIfNeeded();check(await image.evaluate(async e=>{await e.decode();return e.complete&&e.naturalWidth>0&&e.naturalHeight>0;}),'actual isolated artwork decoded before visual capture');}await page.evaluate(()=>scrollTo({top:0,behavior:'instant'}));};
  let noJs,js,preHydration,releaseJavaScript;
  try {
    const home=await request('/');equal(home.response.status,200,'raw homepage is an actual successful document');check(/text\/html/i.test(home.response.headers.get('content-type')||''),'homepage HTML MIME');check(/no-store|no-cache/i.test(home.response.headers.get('cache-control')||''),'dynamic public data is not frozen in a shared cache');check(!home.html.includes(privateMarker)&&!home.html.includes(draftMarker),'raw HTML excludes all private and draft fixture markers');equal(seoJsonBlocks(home.html,{id:'public-bootstrap'}).length,1,'one inert real public bootstrap');check(seoJsonBlocks(home.html,{type:'application/ld+json'}).length>0,'raw structured data exists without JS');
    const firstCourseDocument=await request('/course-offer?course=seo-public-course');equal(firstCourseDocument.response.status,200,'actual raw course available for independent evidence parsing');writeFileSync(path.join(out,'fixture-home.html'),home.html);writeFileSync(path.join(out,'fixture-course.html'),firstCourseDocument.html);writeFileSync(path.join(out,'fixture-home-schema.json'),JSON.stringify(seoJsonBlocks(home.html,{type:'application/ld+json'})[0],null,2));writeFileSync(path.join(out,'fixture-course-schema.json'),JSON.stringify(seoJsonBlocks(firstCourseDocument.html,{type:'application/ld+json'})[0],null,2));writeFileSync(path.join(out,'fixture-evidence.json'),JSON.stringify({fixture:true,production:false,providers:false,publicOrigin:origin,documents:['fixture-home.html','fixture-course.html'],schemas:['fixture-home-schema.json','fixture-course-schema.json'],source:'Fresh built anonymous public renderer against a disposable query-only database; no real account/order/provider data.'},null,2));
    const head=await fetch(base+'/',{method:'HEAD'});equal(head.status,200,'HEAD follows homepage status');equal(await head.text(),'','HEAD contains no body');
    for(const [route,mime] of [['/robots.txt','text/plain'],['/sitemap.xml','xml'],['/llms.txt','text/plain']]) {const {response,html}=await request(route);equal(response.status,200,'crawler file '+route+' served');check((response.headers.get('content-type')||'').includes(mime),'crawler MIME '+route);check(!html.includes(privateMarker)&&!html.includes(draftMarker)&&!html.includes('seo-private@example.invalid')&&!html.includes('private.example.invalid'),'crawler file has no private/draft data '+route);check(!/<div id="root"|<script type="module"/.test(html),'crawler file is not SPA fallback '+route);if(route==='/llms.txt')check(html.includes('SEO公开课程')&&html.includes('SEO另一门公开课程')&&!html.includes('[undefined]'),'AI-readable navigation uses actual published course names');if(route==='/robots.txt')check(html.includes('Sitemap: '+origin+'/sitemap.xml'),'robots points to the exact trusted public sitemap');}
    const sitemap=(await request('/sitemap.xml')).html,locs=[...sitemap.matchAll(/<loc>([^<]*)<\/loc>/g)].map(m=>m[1].replaceAll('&amp;','&'));check(locs.length>=3,'sitemap includes homepage and real published courses');equal(locs.length,new Set(locs).size,'sitemap canonical locations are unique');check(locs.every(v=>new URL(v).origin===origin),'sitemap never trusts a request host');check(locs.some(v=>new URL(v).searchParams.get('course')==='seo-public-course')&&locs.some(v=>new URL(v).searchParams.get('course')==='seo-other-course'),'both actual published course URLs discoverable');check(!sitemap.includes('seo-draft-course')&&!sitemap.includes('seo-archived-course'),'draft and archived courses excluded from sitemap');
    for(const route of ['/seo-unknown-route','/course-offer?course=seo-draft-course','/course-offer?course=seo-archived-course','/course-offer?course=seo-missing-course','/course-offer?course=seo-public-course&course=seo-other-course','/api/seo-missing','/assets/seo-missing.js','/uploads/seo-missing.html']) {const {response,html}=await request(route);equal(response.status,404,'real missing/non-public route returns 404 '+route);check(!html.includes(privateMarker)&&!html.includes(draftMarker),'missing route has no private/draft content '+route);if(route.startsWith('/api/')||route.startsWith('/assets/')||route.startsWith('/uploads/'))check(!html.includes('public-bootstrap')&&!html.includes('sales-hero-title'),'API/assets/uploads never become a public document '+route);}
    const forgedHost=await fetch(base+'/',{headers:{Host:'forged.example.invalid','X-Forwarded-Host':'forged.example.invalid','X-Forwarded-Proto':'http'}});const forgedHtml=await forgedHost.text();equal(forgedHost.status,200,'host-forged local request still serves trusted public document');check(forgedHtml.includes(origin+'/')&&!forgedHtml.includes('forged.example.invalid'),'canonical never derives from untrusted forwarded/request hosts');
    const privateRoutes=['/app','/account?section=orders&orderId=ISOLATED_PRIVATE_ORDER','/notes','/favorites','/achievements','/tutor','/tools','/resources','/projects','/projects/preview-project-2/workspace','/paths','/opc/lessons/1','/learn/seo-public-course/lessons/'+firstPlacement,'/community','/login','/admin/login','/admin/payments','/legal/terms','/legal/privacy','/legal/purchase'];
    noJs=await context(false);const p=await noJs.newPage();
    await p.goto(base+'/');const initial=await metadata(p,{canonical:origin+'/',indexed:true,label:'no-JS homepage'});equal(initial.h1,[authored.title],'real CMS heading visible without JavaScript');check((await p.locator('body').innerText()).includes('Cody老师'),'instructor visible without JavaScript');equal(await p.locator('.sales-price-slot strong').innerText(),'¥499','actual current price visible without JavaScript');check((await p.locator('.sales-saving').innerText()).includes('¥4,500'),'genuine current savings visible without JavaScript');equal(await p.locator('.sales-phase').count(),5,'same actual five-phase roadmap without JavaScript');check(await p.locator('a[href="/paths"]').count()>0,'actual course-route destination is crawlable');check(await p.locator('a[href^="/learn/seo-public-course/lessons/"]').count()>0,'actual authorized preview is a crawlable deep link');
    for(const width of [320,390,768,1180,1440,1920,2560]) {await p.setViewportSize({width,height:1000});check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no-JS homepage fits '+width);check(await p.locator('h1').isVisible(),'no-JS H1 visible '+width);if([390,1440].includes(width)){await decodeImages(p,'.sales-page img');await p.screenshot({path:path.join(out,'homepage-no-js-'+width+'-top.png')});await p.screenshot({path:path.join(out,'homepage-no-js-'+width+'.png'),fullPage:true});}}
    await p.locator('.reading-links a[href="/guides"]').click();
    equal(p.url(),base+'/guides','homepage links to real guide library with scripts disabled');
    for(const guide of [null,...guideLibrary]){
      const route=guide?'/guides/'+guide.slug:'/guides';
      if(guide){
        const response=await p.goto(base+route);
        equal(response.status(),200,'published guide status '+route);
      }
      const d=await metadata(p,{canonical:origin+route,indexed:true,label:'no-JS '+route});
      equal(d.h1,[guide?.title||'AI 产品实战指南'],'single visible topic heading '+route);
      const structured=graph(d.json);
      check(structured.some(n=>safeTypes(n).includes('BreadcrumbList')),'guide breadcrumb '+route);
      if(guide){
        check(structured.some(n=>safeTypes(n).includes('Article')&&n.headline===guide.title),'article matches visible topic '+route);
        check((await p.locator('article .body').innerText()).trim().length>300,'substantive server-rendered article '+route);
        equal(await p.locator('.related .entry').count(),2,'related reading '+route);
      }else{
        for(const {slug} of guideLibrary)equal(await p.locator('.entry[href="/guides/'+slug+'"]').count(),1,'native directory link '+slug);
      }
      equal(await p.locator('script:not([type="application/ld+json"])').count(),0,'no client scripts '+route);
      for(const width of [320,390,768,1440,2560]){
        await p.setViewportSize({width,height:1000});
        check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'guide fits '+width+' '+route);
        if((!guide||guide.slug==='codex-workflow')&&[390,1440].includes(width))await p.screenshot({path:path.join(out,(guide?.slug||'guides')+'-'+width+'.png'),fullPage:true});
      }
    }
    await p.setViewportSize({width:1440,height:1000});
    for(const route of privateRoutes) {const response=await p.goto(base+route);equal(response.status(),200,'known private/legal shell remains available '+route);const d=await metadata(p,{indexed:false,label:'private/legal '+route});check(!graph(d.json).some(n=>safeTypes(n).includes('Course')||safeTypes(n).includes('Product')),'private/legal route has no inherited course schema '+route);check(!(await p.locator('body').innerText()).includes(privateMarker),'private shell excludes stored content '+route);}
    for(const slug of ['seo-public-course','seo-other-course']) {await p.goto(base+'/course-offer?course='+slug);const d=await metadata(p,{canonical:origin+'/course-offer?course='+slug,indexed:true,label:'no-JS course '+slug}),title=slug==='seo-public-course'?'SEO公开课程':'SEO另一门公开课程';equal(d.h1,[title],'one H1 exactly matches actual selected course '+slug);equal(await p.locator('.co-purchase h2').innerText(),title,'actual selected course body '+slug);check(await p.locator('.co-curriculum h3').count()>0,'actual course directory visible without JavaScript '+slug);check(!await p.locator('body').innerText().then(t=>t.includes(privateMarker)),'locked materials not rendered '+slug);check(graph(d.json).some(n=>safeTypes(n).includes('Course')),'actual course structured data '+slug);check(!JSON.stringify(d.json).includes('aggregateRating')&&!JSON.stringify(d.json).includes('reviewCount'),'no invented ratings/reviews '+slug);equal(await p.locator('.co-layout').evaluate(e=>getComputedStyle(e).display),'grid','server includes actual CourseOffer styles without JavaScript '+slug);for(const width of [320,390,768,1180,1440,2560]){await p.setViewportSize({width,height:1000});check(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'no-JS course fits '+slug+' '+width);}await p.setViewportSize({width:1440,height:1000});await decodeImages(p,'.co-site img');await p.screenshot({path:path.join(out,slug+'-no-js-1440-top.png')});await p.screenshot({path:path.join(out,slug+'-no-js-1440.png'),fullPage:true});}
    await p.goto(base+'/course-offer?course=seo-public-course&utm_source=test');await metadata(p,{canonical:origin+'/course-offer?course=seo-public-course',indexed:true,label:'cleaned course tracking query'});
    await p.goto(base+'/course-offer?course=seo-public-course&orderId=ISOLATED_PRIVATE_ORDER&token=ISOLATED_PRIVATE_TOKEN');await metadata(p,{indexed:false,label:'payment return stays private'});check(!JSON.stringify(await facts(p)).includes('ISOLATED_PRIVATE_ORDER')&&!JSON.stringify(await facts(p)).includes('ISOLATED_PRIVATE_TOKEN'),'return/secret params not reflected in public metadata');
    await noJs.close();noJs=null;
    documentFailure=true;for(const route of ['/','/course-offer?course=seo-public-course']){const failed=await request(route);equal(failed.response.status,503,'real document read failure is retryable '+route);check(/noindex/i.test(failed.response.headers.get('x-robots-tag')||''),'unavailable document is not indexable '+route);check(Boolean(failed.response.headers.get('retry-after')),'document failure preserves retry instruction '+route);check(!failed.html.includes(privateMarker)&&!failed.html.includes('public-bootstrap')&&!failed.html.includes('application/ld+json'),'failure neither leaks details nor invents stale successful content '+route);}documentFailure=false;
    // Hold the real client modules until every SSR decorative image has already
    // failed. An onError attached only during hydration cannot observe this event.
    // No response is fulfilled/replaced; the existing same-origin/read-only guard
    // still handles every continued request, including the released JavaScript.
    preHydration=await context(true);const failedPage=await preHydration.newPage(),sceneSelector='.sales-audience-background,.sales-capability-background,.sales-phase-background';
    let heldScripts=0;const javascriptGate=new Promise(resolve=>{releaseJavaScript=resolve;});
    await preHydration.route('**/*',async route=>{const request=route.request(),url=new URL(request.url());if(seoRequestAllowed(url.href,request.method(),base)){if(request.resourceType()==='script'){heldScripts++;await javascriptGate;}else if(request.resourceType()==='image'&&/^\/assets\/homepage-(?:audience-(?:idea|build|launch)|capability-(?:courses|ai|practice)|roadmap-(?:opportunity|development|launch|commerce|growth))-soft-v1-/.test(url.pathname))return route.abort();}return route.fallback();});
    await preHydration.addInitScript(selector=>{window.__seoEarlyImageErrors=[];document.addEventListener('error',event=>{const image=event.target;if(image?.matches?.(selector))window.__seoEarlyImageErrors.push({src:image.getAttribute('src'),complete:image.complete,naturalWidth:image.naturalWidth,reactAttached:Object.keys(image).some(key=>key.startsWith('__reactProps$'))});},true);},sceneSelector);
    await failedPage.goto(base+'/',{waitUntil:'commit'});await failedPage.locator('.sales-phase-card').last().waitFor();equal(await failedPage.locator(sceneSelector).count(),11,'real SSR includes all eleven audience/capability/roadmap decorative images before hydration');
    for(const scene of await failedPage.locator(sceneSelector).all())await scene.scrollIntoViewIfNeeded();
    await failedPage.waitForFunction(selector=>{const images=[...document.querySelectorAll(selector)];return images.length===11&&window.__seoEarlyImageErrors?.length===11&&images.every(image=>image.complete&&image.naturalWidth===0&&!Object.keys(image).some(key=>key.startsWith('__reactProps$')));},sceneSelector);
    check(heldScripts>0,'explicit JavaScript gate remains closed until native SSR image failures occurred');
    check(await failedPage.evaluate(()=>window.__seoEarlyImageErrors.length===11&&new Set(window.__seoEarlyImageErrors.map(image=>image.src)).size===11&&window.__seoEarlyImageErrors.every(image=>image.complete&&image.naturalWidth===0&&!image.reactAttached)),'all eleven native image errors precede React attachment with complete=true and naturalWidth=0');
    await failedPage.evaluate(()=>document.fonts.ready);
    const failureFacts=()=>failedPage.evaluate(()=>({headings:[...document.querySelectorAll('h1,.sales-audience-card h3,.sales-platform-case h3,.sales-phase-card h3')].map(e=>e.textContent),facts:[...document.querySelectorAll('.sales-audience-card ul>li,.sales-capability-art ul>li,.sales-phase-card ul>li')].map(e=>e.textContent),cards:[...document.querySelectorAll('.sales-audience-card,.sales-platform-case,.sales-phase')].map(e=>({width:e.offsetWidth,height:e.offsetHeight}))}));
    const failureWidths=[320,390,768,1180,1440,1920,2560],beforeFailures=new Map();
    for(const width of failureWidths){await failedPage.setViewportSize({width,height:1000});beforeFailures.set(width,await failureFacts());}
    releaseJavaScript();await failedPage.waitForFunction(selector=>document.querySelectorAll(selector).length===0,sceneSelector);await failedPage.waitForLoadState('load');
    equal(await failedPage.locator(sceneSelector).count(),0,'hydration removes all eleven already-failed decorative images without retry');
    equal(await failedPage.locator('h1').allTextContents(),[authored.title],'pre-hydration image failures preserve the exact real CMS title');equal(await failedPage.locator('.sales-page').count(),1,'early image failures do not duplicate the hydrated public page');
    for(const width of failureWidths){await failedPage.setViewportSize({width,height:1000});equal(await failureFacts(),beforeFailures.get(width),'early image fallback preserves every audience/capability/roadmap title, fact and exact card dimensions '+width);check(await failedPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'pre-hydration image fallback has no horizontal overflow '+width);if([390,1440].includes(width))await failedPage.locator('#roadmap').screenshot({path:path.join(out,'roadmap-early-image-fallback-'+width+'.png')});}
    equal(errors,[],'pre-hydration decorative failure produces zero browser/hydration errors');equal(snapshot(),protectedSnapshot,'early-image fallback browsing preserves every table/schema');await preHydration.close();preHydration=null;
    js=await context(true);const q=await js.newPage();await q.goto(base+'/');await q.locator('.sales-price-slot strong').getByText('¥499',{exact:true}).waitFor();await q.evaluate(()=>document.fonts.ready);await metadata(q,{canonical:origin+'/',indexed:true,label:'hydrated homepage'});equal(await q.locator('h1').count(),1,'hydration does not duplicate fallback heading');equal(await q.locator('.sales-page').count(),1,'hydration does not duplicate public content');
    for(const width of [320,390,768,1180,1440,1920,2560]) {await q.setViewportSize({width,height:1000});check(await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'hydrated homepage fits '+width);check(await q.locator('.sales-hero-buttons a').evaluateAll(els=>els.length===1&&els.every(e=>e.getBoundingClientRect().height>=44)),'semantic primary CTA preserves one usable action '+width);}
    await q.setViewportSize({width:1440,height:1000});const link=q.locator('.sales-hero-buttons a').first();const target=await link.getAttribute('href');check(Boolean(target?.startsWith('/')),'primary CTA has a real same-site href');await link.focus();await q.keyboard.press('Enter');await q.waitForURL(base+target);await q.waitForFunction(()=>document.querySelector('meta[name="robots"]')?.content.includes('noindex'));await metadata(q,{indexed:false,label:'SPA destination removes public indexing metadata'});check(!graph((await facts(q)).json).some(n=>safeTypes(n).includes('Course')),'SPA private destination removes prior course schema');await q.goBack();await q.locator('.sales-page').waitFor();await metadata(q,{canonical:origin+'/',indexed:true,label:'back restores public homepage metadata'});
    // Modifier/new-tab behavior must keep the guarded SPA's source document untouched.
    // Native modifier tabs have no window.opener; observe the context page, not window.open's popup event.
    await q.evaluate(()=>window.__seoSourceDocument='preserved');let popupPromise=js.waitForEvent('page');await q.locator('.sales-hero-buttons a').first().click({modifiers:[process.platform==='darwin'?'Meta':'Control']});const popup=await popupPromise;await waitForSeoNativeDocument(popup,base+target);check(popup.url().startsWith(base+target),'modifier click retains native new tab');equal(q.url(),base+'/','modifier click does not navigate source document');equal(await q.evaluate(()=>window.__seoSourceDocument),'preserved','modifier click leaves current source state intact');await popup.close();popupPromise=js.waitForEvent('page');await q.locator('.sales-hero-buttons a').first().click({button:'middle'});const middle=await popupPromise;await waitForSeoNativeDocument(middle,base+target);check(middle.url().startsWith(base+target),'middle click opens original href natively');equal(q.url(),base+'/','middle click keeps original route');await middle.close();
    // A canceled draft guard must not commit a route. No fixture save or provider call is used.
    await q.evaluate(()=>{window.__seoGuard=e=>e.preventDefault();window.addEventListener('oneshowlearn:before-navigate',window.__seoGuard);});await q.locator('.sales-hero-buttons a').first().click();equal(q.url(),base+'/','canceled departure retains original route');equal(await q.evaluate(()=>window.__seoSourceDocument),'preserved','canceled departure retains unsaved source state');await q.evaluate(()=>window.removeEventListener('oneshowlearn:before-navigate',window.__seoGuard));
    await q.goto(base+'/course-offer?course=seo-public-course');await q.locator('.co-purchase h2').getByText('SEO公开课程',{exact:true}).waitFor();await metadata(q,{canonical:origin+'/course-offer?course=seo-public-course',indexed:true,label:'hydrated actual course'});
    const courseSelector=q.locator('.co-course-select select');equal(await courseSelector.count(),1,'actual selected-course control is present');await q.locator('.co-course-options>summary').click();await courseSelector.selectOption('seo-other-course');await q.locator('.co-purchase h2').getByText('SEO另一门公开课程',{exact:true}).waitFor();await q.waitForFunction(()=>new URL(location.href).searchParams.get('course')==='seo-other-course');await metadata(q,{canonical:origin+'/course-offer?course=seo-other-course',indexed:true,label:'same-path selected course metadata'});equal(await q.locator('h1').allTextContents(),['SEO另一门公开课程'],'hydrated H1 tracks selected course');await q.goBack();await q.locator('.co-purchase h2').getByText('SEO公开课程',{exact:true}).waitFor();await metadata(q,{canonical:origin+'/course-offer?course=seo-public-course',indexed:true,label:'query back restores actual course metadata'});equal(await q.locator('h1').allTextContents(),['SEO公开课程'],'query back restores exact original course H1');
    equal(snapshot(),protectedSnapshot,'all browser and crawler reads preserved every table/schema');
    // Change only this disposable fixture between frozen read-only phases. Dynamic values must refresh in the initial HTML.
    change(()=>savePrice(29900,199900));const changed=await request('/');check(changed.html.includes('¥299')&&!changed.html.includes('¥4,500'),'fresh document uses changed configured price/saving');const changedCourse=await request('/course-offer?course=seo-public-course');check(priceInGraph(seoJsonBlocks(changedCourse.html,{type:'application/ld+json'})).some(price=>Number(price)===299),'course JSON-LD current price refreshes from server');await q.goto(base+'/');await q.locator('.sales-price-slot strong').getByText('¥299',{exact:true}).waitFor();equal(await q.locator('.sales-saving').innerText(),'立省 ¥1,700','hydrated current saving matches new initial document');
    change(()=>savePrice(29900,29900));const equalPrice=await request('/');check(!equalPrice.html.includes('sales-saving'),'equal price does not advertise a false discount');
    const injected='SEO安全标题 </script><script>window.__seoInjected=1</script> & "quoted"';change(()=>run("UPDATE site_pages SET published_json=? WHERE key='public'",[JSON.stringify({...authored,title:injected,description:'SEO安全说明 < > & "引用"'})]));const escaped=await request('/');equal(seoJsonBlocks(escaped.html,{id:'public-bootstrap'}).length,1,'CMS closing-script injection does not terminate bootstrap');await q.goto(base+'/');await q.locator('h1').waitFor();equal(await q.evaluate(()=>window.__seoInjected),undefined,'CMS title never executes as a script');check((await q.locator('h1').innerText()).includes('SEO安全标题'),'CMS actual title remains visible');check(!escaped.html.includes(draftMarker)&&!escaped.html.includes(privateMarker),'CMS injection never exposes separate private/draft records');
    equal(snapshot(),protectedSnapshot,'final frozen phase preserves exact schema/all tables');equal(errors,[],'zero browser/hydration errors');equal(writes,[],'zero browser writes/payment/model operations');equal(external,[],'zero external/provider/browser requests');equal(providerCalls,[],'zero server provider or write fetches');
    console.log(`PASS ${checks} public SEO browser checks: real initial HTML/no-JS, published-only dynamic course/price/CMS metadata, raw status/crawler files/privacy, hydration/query/back/semantic keyboard-modifier-draft behavior, 320–2560px, exact query-only schema/table preservation and zero external/write/provider requests.`);
    return checks;
  } finally {
    globalThis.fetch=nativeFetch;
    releaseJavaScript?.();if(preHydration)await preHydration.close();if(noJs)await noJs.close();if(js)await js.close();await browser.close();
    await new Promise(resolve=>{server.close(resolve);server.closeIdleConnections?.();});db.close();rmSync(temp,{recursive:true,force:true});
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href)await checkPublicSeoUi();
