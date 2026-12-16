import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import express from 'express';
import {COMMUNITY_SETTINGS,EMPTY_ARTICLE,publicGuideIssue} from '../server/community-definition.mjs';

const draft={...EMPTY_ARTICLE,title:'选择第一个产品方向',summary:'用访谈去验证需求',body:'## 第一步\n\n记录用户最近一次遇到困难的场景。'};
const confirm={confirmPublicGuide:true};

test('only publishable guide text passes the shared read and publish checks',()=>{
  assert.equal(EMPTY_ARTICLE.publicGuide,false);
  assert.equal(publicGuideIssue({...draft,coverUrl:'/api/materials/123'}),'');
  assert.equal(publicGuideIssue({...draft,body:'[公开指南](/guides) 和 [课程](/course-offer?course=ai-opc-product-company)'}),'');
  for(const invalid of [{title:''},{summary:'  '},{body:'\n'},{body:'<br/>'},{body:'![图](https://example.com/image)'},{category:'all'}]){
    assert.ok(publicGuideIssue({...draft,...invalid}));
  }
  for(const value of ['/api/materials/1','[课件](https://oneshowlearn.com/api/materials/4)',
    '/Uploads/demo.pptx','/uploads-private/a','/api/admin/cms/assets','/projects/abc/content/2',
    '/api/opc/content/7','/api//learning/placements/4','/learn/example/lessons/12','/learn/chapter/abc/lessons/4',
    '/api/learning/notes/42','/opc/lessons/5','https://user:pass@example.org/a','//user:pass@example.org',
    'https://user:p%2F%3F@example.org/a','https://user%40example.org','https://user&commat;example.org',
    'https://objects.example.org/a?q-signature=private','https://cdn.example.org/a?x-oss-security-token=private',
    'https://cdn.example.org/a?X-Amz-Credential=private','https://cdn.example.org/a?X-Goog-Signature=private',
    'https://cdn.example.org/a?sig=private','https://cdn.example.org/a#access_token=private',
    '%252Fapi%252Fmaterials%252F7','&#47;api&#x2f;materials/8','/api\\materials\\9',
    'https://example.org/file?ticket=private','https://example.org/?x=1&amp;Signature=private']){
    for(const field of ['title','summary','body'])assert.match(publicGuideIssue({...draft,[field]:value}),/受限/,field+': '+value);
  }
});

test('only a separately confirmed, saved article can publish or restore a public guide',async t=>{
  const dir=mkdtempSync(path.join(tmpdir(),'osl-guide-publication-'));
  Object.assign(process.env,{NODE_ENV:'test',DATABASE_PATH:path.join(dir,'test.db'),UPLOAD_DIR:path.join(dir,'uploads'),JWT_SECRET:'guide-test-only'});
  const {db,row,run}=await import('../server/db.mjs');
  const {signUser}=await import('../server/auth.mjs');
  const {communityRouter}=await import('../server/community-routes.mjs');
  const server=express().use(express.json()).use('/api',communityRouter()).listen(0,'127.0.0.1');
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();rmSync(dir,{recursive:true,force:true});});
  await new Promise(resolve=>server.once('listening',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/api';
  function createUser(role){
    const id=run('INSERT INTO users(email,password_hash,name,role,email_verified) VALUES(?,?,?,?,1)',[role+'@example.invalid','unused',role,role]).lastInsertRowid;
    return signUser(row('SELECT * FROM users WHERE id=?',[id]));
  }
  const admin=createUser('admin'),learner=createUser('learner');
  async function request(method,route,body,version,expected,token=admin){
    const headers={'Content-Type':'application/json','Authorization':'Bearer '+token};
    if(version)headers['If-Match']=String(version);
    const res=await fetch(url+route,{method,headers,body:JSON.stringify(body)});
    const data=await res.json();
    assert.equal(res.status,expected,JSON.stringify(data));
    return data;
  }
  const create=(draft,expected=201,kind='article')=>request('POST','/admin/community',{kind,draft},null,expected);
  const save=async(item,draft)=>(await request('PUT','/admin/community/'+item.id,{draft},item.version,200)).item;
  const act=async(item,action,body,expected=200,token)=>(await request('POST','/admin/community/'+item.id+'/'+action,body,item.version,expected,token)).item;
  const snapshot=item=>JSON.parse(row('SELECT published_json FROM community_records WHERE id=?',[item.id]).published_json);

  for(const publicGuide of ['true',1,null])await create({...draft,publicGuide},400);
  const {publicGuide,...legacy}=draft;
  let article=(await create(legacy)).item;
  assert.equal(article.draft.publicGuide,false);
  article=await act(article,'publish',confirm);
  assert.equal(article.publishedGuide,false);
  const initial=article;
  for(const invalid of [{summary:''},{body:'[私人材料](/api/materials/42?ticket=private)'}]){
    article=await save(article,{...draft,publicGuide:true,...invalid});
    await act(article,'publish',confirm,400);
    assert.equal(snapshot(article).publicGuide,false);
  }
  article=await save(article,{...draft,publicGuide:true});
  assert.equal(article.publishedGuide,false);
  await act(initial,'publish',confirm,409);
  await act(article,'publish',confirm,403,learner);
  await act(article,'publish',undefined,400);
  await act(article,'publish',{confirmPublicGuide:'true'},400);
  assert.equal(snapshot(article).publicGuide,false);
  article=await act(article,'publish',confirm);
  assert.equal(article.publishedGuide,true);
  assert.equal(snapshot(article).publicGuide,true);
  assert.equal((await fetch(url+'/community/articles/'+article.id)).status,401);
  const read=await request('GET','/community/articles/'+article.id,undefined,null,200,learner);
  assert.equal(read.item.body,draft.body);
  assert.equal(Object.hasOwn(read.item,'publicGuide'),false);

  article=await save(article,{...draft,body:'新的非公开草稿'});
  assert.equal(article.publishedGuide,true);
  assert.equal(snapshot(article).body,draft.body);
  article=await act(article,'archive');
  await act(article,'restore',undefined,400);
  assert.equal(row('SELECT archived FROM community_records WHERE id=?',[article.id]).archived,1);
  article=await act(article,'restore',confirm);
  assert.equal(article.publishedGuide,true);
  assert.equal(snapshot(article).body,draft.body);
  article=await act(article,'publish');
  assert.equal(article.publishedGuide,false);
  assert.equal(snapshot(article).body,'新的非公开草稿');
  const history=await request('GET','/admin/community/'+article.id+'/history',undefined,null,200);
  assert.deepEqual(history.items.map(h=>h.draft.publicGuide),[false,true,false]);

  await t.test('concurrent commits between validation and BEGIN cannot publish or audit a different version',async t=>{
    const other=new DatabaseSync(process.env.DATABASE_PATH);
    const exec=db.exec.bind(db);
    const marks=()=>row('SELECT (SELECT count(*) FROM community_history) AS history,(SELECT count(*) FROM cms_audit) AS audit');
    let beforeLock=null;
    t.mock.method(db,'exec',sql=>{
      if(sql==='BEGIN IMMEDIATE'&&beforeLock){
        const commit=beforeLock;
        beforeLock=null;
        commit();
      }
      return exec(sql);
    });
    t.after(()=>other.close());
    for(const action of ['save','publish','archive','restore']){
      let item=(await create({...draft,publicGuide:true})).item;
      if(action==='restore'||action==='archive')item=await act(item,'publish',confirm);
      if(action==='restore')item=await act(item,'archive');
      const oldMarks=marks();
      const nextDraft=JSON.stringify({...draft,body:'另一位编辑保存的私人草稿'});
      beforeLock=()=>other.prepare('UPDATE community_records SET draft_json=?,version=version+1 WHERE id=?').run(nextDraft,item.id);
      if(action==='save') await request('PUT','/admin/community/'+item.id,{draft},item.version,409);
      else await act(item,action,confirm,409);
      assert.equal(beforeLock,null);
      const latest=row('SELECT * FROM community_records WHERE id=?',[item.id]);
      assert.equal(latest.draft_json,nextDraft);
      assert.equal(latest.version,item.version+1);
      assert.equal(latest.archived,item.archived);
      assert.equal(JSON.parse(latest.published_json)?.body,item.published?draft.body:undefined);
      assert.deepEqual(marks(),oldMarks);
    }
  });

  const settings=(await create({...COMMUNITY_SETTINGS,publicGuide:true},201,'settings')).item;
  const config=await act(settings,'publish');
  assert.equal(config.publishedGuide,false);
  assert.equal(Object.hasOwn(snapshot(config),'publicGuide'),false);
});
