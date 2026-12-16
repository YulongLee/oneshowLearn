import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import express from 'express';
import {guideLibrary} from '../server/guide-library.mjs';

const origin='https://guides.example.invalid';
const pathOf=slug=>'/guides/'+slug;
const coursePath='/course-offer?course=ai-opc-product-company';
const publishedAt='2026-12-14T03:00:00.000Z';
const cms={
  title:'怎么拆解访谈记录？',summary:'从一段访谈中提炼开发任务。',category:'idea',
  body:'# 访谈示例\n\n先记录原话，区分行动与意向。\n\n[下一篇](/guides/validate-mvp)\n\n<script>unsafe()</script>',
  publicGuide:true,coverUrl:'/api/materials/91?ticket=SECRET_COVER',topic:'SECRET_TOPIC',extra:'SECRET_OTHER'
};

function pageGraph(html,path){
  assert.ok(html.includes('<link rel="canonical" href="'+origin+path+'"'));
  assert.ok(html.includes('<meta property="og:url" content="'+origin+path+'"'));
  assert.equal(html.match(/<h1\b/g)?.length,1);
  assert.match(html,/<meta name="robots" content="index, follow/);
  assert.doesNotMatch(html,/public-bootstrap|tracking_marker|unsafe\(\)/);
  const blocks=[...html.matchAll(/<script id="public-schema" type="application\/ld\+json">([^<]+)<\/script>/g)];
  assert.equal(blocks.length,1);
  assert.equal(html.match(/<script\b/g)?.length,1,'guides render without executable scripts');
  const graph=JSON.parse(blocks[0][1])['@graph'];
  const node=type=>graph.find(n=>n['@type']===type);
  assert.equal(node('WebPage').url,origin+path);
  assert.equal(node('BreadcrumbList').itemListElement.at(-1).item,origin+path);
  assert.equal(node('Offer'),undefined);
  return node;
}

test('anonymous learning guides: real SSR, crawl discovery and publication boundaries',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'osl-guide-ssr-'));
  const file=join(dir,'fixture.db');
  Object.assign(process.env,{NODE_ENV:'test',DATABASE_PATH:file,DATABASE_AUTO_MIGRATE:'true',
    UPLOAD_DIR:join(dir,'uploads'),JWT_SECRET:'guide-ssr-fixture-only',AI_ENABLED:'false',MINERU_API_KEY:''});
  const {db,run}=await import('../server/db.mjs');
  const {communityRouter}=await import('../server/community-routes.mjs');
  const {publicDocumentMiddleware}=await import('../server/public-seo.mjs');
  const writer=new DatabaseSync(file);
  const app=express().use('/api',communityRouter()).use(publicDocumentMiddleware({origin}));
  const server=app.listen(0,'127.0.0.1');
  t.after(async()=>{
    await new Promise(resolve=>server.close(resolve));
    writer.close();
    db.close();
    rmSync(dir,{recursive:true,force:true});
  });
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  const pathId=run("INSERT INTO learning_paths(slug,title,status) VALUES('ai-product','产品','published')").lastInsertRowid;
  run("INSERT INTO project_packs(path_id,slug,title,status) VALUES(?,'ai-opc-product-company','AI OPC','published')",[pathId]);

  // Give every row a tempting draft. Only explicitly opted-in snapshots may escape.
  const hidden={title:'SECRET_TITLE',summary:'SECRET_SUMMARY',category:'idea',body:'SECRET_BODY',publicGuide:true};
  function add(published,{archived=0,kind='article',date=publishedAt}={}){
    const result=run('INSERT INTO community_records(kind,draft_json,published_json,published_at,archived) VALUES(?,?,?,?,?)',
      [kind,JSON.stringify(hidden),published===null?null:JSON.stringify(published),date,archived]);
    return 'article-'+result.lastInsertRowid;
  }
  const blocked=[
    ...[1,'true',undefined,false,null].map(publicGuide=>add({...hidden,publicGuide})),
    add(null,{date:null}),add(hidden,{date:null}),add(hidden,{archived:1}),
    add({...hidden,qrUrl:'SECRET_GROUP'},{kind:'settings'}),
    add({...hidden,body:'[资料](/api/materials/98)'}),
    add({...hidden,summary:'https://example.invalid/document?ticket=SECRET_SIGNED'})
  ];
  const slug=add(cms);
  const guides=[...guideLibrary,{...cms,slug,publishedAt}];
  db.exec('PRAGMA query_only = ON');

  async function read(path,status=200){
    const get=await fetch(base+path,{redirect:'error'});
    const html=await get.text();
    assert.equal(get.status,status,path);
    assert.doesNotMatch(html,/SECRET_|\/api\/materials\/|\/uploads\//);
    if(path.startsWith('/guides')){
      assert.match(get.headers.get('content-type'),/^text\/html/);
      assert.match(get.headers.get('cache-control'),/no-store/);
      assert.match(get.headers.get('x-robots-tag'),status===200?/^index, follow/:/^noindex, nofollow/);
      assert.equal(get.headers.get('set-cookie'),null);
    }
    const head=await fetch(base+path,{method:'HEAD',redirect:'error'});
    assert.equal(head.status,status,path+' HEAD');
    assert.equal(await head.text(),'');
    for(const name of ['x-robots-tag','content-type','content-length']){
      assert.equal(head.headers.get(name),get.headers.get(name),path+' '+name);
    }
    return html;
  }

  async function missing(slug){
    const html=await read(pathOf(slug),404);
    assert.match(html,/<meta name="robots" content="noindex/);
    assert.doesNotMatch(html,/public-schema|rel="canonical"|访谈示例/);
  }

  async function discovery(expected,course=true){
    const index=await read('/guides');
    const sitemap=await read('/sitemap.xml');
    const llms=await read('/llms.txt');
    const links=expected.map(g=>origin+pathOf(g.slug));
    const nodes=pageGraph(index,'/guides')('ItemList').itemListElement;
    assert.deepEqual(nodes.map(item=>item.url),links);
    assert.deepEqual(nodes.map(item=>item.name),expected.map(g=>g.title));
    assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m=>m[1]),
      [origin+'/',...(course?[origin+coursePath]:[]),origin+'/guides',...links]);
    assert.deepEqual([...llms.matchAll(/\((https:\/\/[^)]+\/guides[^)]*)\)/g)].map(m=>m[1]),[origin+'/guides',...links]);
    for(const {slug,title} of expected){
      assert.ok(index.includes('href="'+pathOf(slug)+'"'),slug);
      assert.ok(index.includes('<h3>'+title+'</h3>'),slug);
    }
    assert.equal(index.includes('href="'+coursePath+'"'),course);
    return index+llms+sitemap;
  }

  await t.test('index, sitemap and llms expose only public guide links',async()=>{
    assert.deepEqual(guideLibrary.map(g=>g.slug),['ai-opc','validate-mvp','codex-workflow','launch-checklist','product-pricing','first-users']);
    const output=await discovery(guides);
    assert.doesNotMatch(output,/先记录原话/,'discovery uses summaries, not full content');
  });

  for(const item of guides)await t.test('SSR and canonical article metadata: '+item.slug,async()=>{
    const path=pathOf(item.slug);
    const html=await read(path+'/?utm_source=tracking_marker');
    const article=pageGraph(html,path)('Article');
    assert.equal(article.url,origin+path);
    assert.equal(article.headline,item.title);
    assert.equal(article.description,item.summary);
    assert.equal(article.datePublished,item.publishedAt);
    assert.equal(article.mainEntityOfPage['@id'],origin+path+'#webpage');
    assert.ok(html.includes('<h1>'+item.title+'</h1>'));
    assert.ok(html.includes('<meta name="description" content="'+item.summary+'"'));
    assert.match(html,/<meta property="og:type" content="article"/);
    assert.ok(html.includes('href="'+coursePath+'"'));
    assert.ok(html.includes('href="/guides"'));
    assert.match(html,/<h2>/);
    if(item.slug===slug){
      assert.match(html,/<h2>访谈示例<\/h2>/);
      assert.match(html,/先记录原话/);
      assert.match(html,/href="\/guides\/validate-mvp"/);
    }else{
      assert.match(html,/面试/);
      if(item.slug==='codex-workflow')assert.match(html,/<pre><code/);
      if(['ai-opc','product-pricing'].includes(item.slug))assert.match(html,/<table>/);
    }
  });

  await t.test('unpublished, malformed, archived and private entries are not addressable',async()=>{
    for(const id of [...blocked,'unknown-guide','ai-opc%2Fhidden','article-0001'])await missing(id);
  });

  await t.test('withdrawal invalidates discovery and direct requests in the same process',async()=>{
    const id=Number(slug.slice('article-'.length));
    writer.prepare("UPDATE community_records SET published_json=json_set(published_json,'$.publicGuide',json('false')) WHERE id=?").run(id);
    await missing(slug);
    const output=await discovery(guideLibrary);
    assert.ok(!output.includes(cms.title));
    assert.ok(!output.includes(pathOf(slug)));
    assert.ok(!(await read('/guides/first-users')).includes(pathOf(slug)));
  });

  await t.test('no link to an unpublished course remains in public guides',async()=>{
    writer.exec("UPDATE project_packs SET status='draft' WHERE slug='ai-opc-product-company'");
    await discovery(guideLibrary,false);
    assert.ok(!(await read('/guides/ai-opc')).includes(coursePath));
  });
});
