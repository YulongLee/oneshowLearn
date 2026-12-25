import {useEffect,useRef,useState} from 'react';
import {api} from './api.js';
import {ContentEditor} from './AdminCms.jsx';
import {AdminPagePreview} from './AdminPagePreview.jsx';
import {PROJECT_CATEGORIES} from './project-model.js';
import {orderedWorkbenchProjects} from './workbench-carousel-model.js';
import './admin-publishing.css';
import './admin-cms.css';

const stateLabels={draft:'草稿',published:'已发布',archived:'已归档'};
function useGuard(dirty){useEffect(()=>{const before=e=>{if(dirty){e.preventDefault();e.returnValue='';}};const navigate=e=>{if(dirty&&!window.confirm('存在未保存的内容，确定放弃吗？'))e.preventDefault();};window.addEventListener('beforeunload',before);window.addEventListener('oneshowlearn:before-navigate',navigate);return()=>{window.removeEventListener('beforeunload',before);window.removeEventListener('oneshowlearn:before-navigate',navigate);};},[dirty]);}
import {Dialog} from './AdminDialog.jsx';
const emptyLibrary={title:'',type:'document',body:'',resource_url:'',duration_seconds:0,status:'draft'};
const emptyProject={title:'',slug:'',description:'',cover_url:'',category:'other',tags:[],deliverable:'',status:'draft',sort_order:0,courseIds:[]};
function ProjectEditor({initial,courses,close,saved}){
  const [form,setForm]=useState(initial),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const dirty=JSON.stringify(form)!==JSON.stringify(initial);useGuard(dirty);
  const set=(k,v)=>setForm(x=>({...x,[k]:v}));
  const exit=()=>{if(!busy&&(!dirty||window.confirm('放弃未保存的项目修改？')))close();};
  return <Dialog title={form.id?'编辑实战项目':'新建实战项目'} close={exit}><form className="platform-form" onSubmit={async e=>{e.preventDefault();setBusy(true);setError('');try{await api(`/admin/platform/projects${form.id?`/${form.id}`:''}`,{method:form.id?'PUT':'POST',headers:form.id?{'If-Match':form.version}:{},body:JSON.stringify({...form,tags:form.tags.filter(Boolean)})});saved();}catch(e){setError(e.message);}finally{setBusy(false);}}}><fieldset disabled={busy}>
    <label>项目名称<input required maxLength={120} value={form.title} onChange={e=>set('title',e.target.value)}/></label>
    <div className="cms-form-row"><label>英文标识<input required pattern="[a-z0-9]+(-[a-z0-9]+)*" value={form.slug} onChange={e=>set('slug',e.target.value)}/></label><label>发布状态<select value={form.status} onChange={e=>set('status',e.target.value)}>{Object.entries(stateLabels).map(([v,t])=><option key={v} value={v}>{t}</option>)}</select></label></div>
    <label>项目介绍<textarea rows={5} value={form.description} onChange={e=>set('description',e.target.value)}/></label><label>成果要求<textarea rows={3} value={form.deliverable} onChange={e=>set('deliverable',e.target.value)}/></label>
    <label>封面图片（HTTPS 或 /assets/ 路径）<input value={form.cover_url} onChange={e=>set('cover_url',e.target.value)}/></label>
    <div className="cms-form-row"><label>项目分类<select value={form.category} onChange={e=>set('category',e.target.value)}>{PROJECT_CATEGORIES.slice(1).map(([id,t])=><option key={id} value={id}>{t}</option>)}</select></label><label>排序<input type="number" min="0" max="100000" value={form.sort_order} onChange={e=>set('sort_order',Number(e.target.value))}/></label></div>
    <label>技术标签（用英文逗号分隔，最多 8 个）<input value={form.tags.join(',')} onChange={e=>set('tags',e.target.value.split(',').map(x=>x.trim()))}/></label>
    <fieldset><legend>关联课程（按勾选先后排列）</legend><p className="cms-hint">项目介绍独立维护，课程正文复用原课程，不复制内容、不额外授予权限。至少一门已发布课程才能发布项目。</p>{courses.map(c=><label className="cms-checkbox" key={c.id}><input type="checkbox" checked={form.courseIds.includes(c.id)} onChange={e=>set('courseIds',e.target.checked?[...form.courseIds,c.id]:form.courseIds.filter(id=>id!==c.id))}/>{c.title} · {stateLabels[c.status]}</label>)}</fieldset>
    {error&&<p className="admin-error" role="alert">{error}</p>}<button className="admin-primary">{busy?'保存中…':'保存项目'}</button>
  </fieldset></form></Dialog>;
}


export function AdminPlatform({mode,navigate}){
  const [items,setItems]=useState([]),[courses,setCourses]=useState([]),[editing,setEditing]=useState(null),[query,setQuery]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true);
  const revision=useRef(0);
  const load=async()=>{const r=++revision.current;setLoading(true);setError('');try{const [a,b]=await Promise.all([api(`/admin/platform/${mode}`),api('/admin/cms/snapshot')]);if(r===revision.current){setItems(a.items);setCourses(b.packs);}}catch(e){if(r===revision.current)setError(e.message);}finally{if(r===revision.current)setLoading(false);}};
  useEffect(()=>{setEditing(null);setQuery('');load();return()=>{revision.current++;};},[mode]);
  const title=mode==='library'?'统一资料库':'实战项目管理';
  return <div className="cms-page"><div className="admin-page-head"><div><h1>{title}</h1><p>{mode==='library'?'一份原资料，多处引用；内容更新统一生效':'项目独立展示，关联课程提供学习内容'}</p></div><button className="admin-primary" onClick={()=>setEditing(mode==='library'?emptyLibrary:emptyProject)}>新建{mode==='library'?'资料':'项目'}</button></div>{error&&<p role="alert" className="admin-error">{error}<button onClick={load}>重试</button></p>}{loading&&<p>正在加载…</p>}<div className="cms-filters"><label><input aria-label="搜索资料或项目" placeholder="搜索名称…" value={query} onChange={e=>setQuery(e.target.value)}/></label><button onClick={load}>刷新</button></div><p className="cms-hint">{mode==='library'?'下方仅统计章节引用，不含课时关联。可在“课程资料 → 编辑资料 → 纳入统一资料库”迁入资料，保留原有学习记录和权限。':'新建项目不会自动生成课程内容。归档项目只隐藏项目介绍，不删除关联课程。'}</p><div className="cms-course-grid">{items.filter(i=>i.title.toLowerCase().includes(query.toLowerCase())).map(i=><article key={i.id}><div className="cms-course-top"><span>#{i.id}</span><span className={`admin-status ${i.status}`}>{stateLabels[i.status]}</span></div><h2>{i.title}</h2><p>{mode==='library'?`${i.type} · ${i.references.length} 处章节引用`:i.description||'未填写介绍'}</p>{mode==='library'?<ul className="platform-references">{i.references.map(r=><li key={r.id}>{r.course} / {r.chapter}<small> · {stateLabels[r.status]} · {r.is_preview?'免费预览':'课程权限'}</small></li>)}</ul>:<small>{i.courseIds.length} 门关联课程 · {i.tags.join(' / ')}</small>}<footer><button onClick={()=>setEditing(i)}>编辑{mode==='library'?'原资料':'项目'}</button>{mode==='library'&&<button onClick={()=>navigate('/admin/content')}>到章节引用 →</button>}</footer></article>)}</div>{!loading&&!items.length&&<div className="cms-empty">尚未配置{title}。不会自动生成示例内容。</div>}{editing&&(mode==='library'?<ContentEditor key={editing.id||'new'} entity="library" initial={editing} onClose={()=>setEditing(null)} onSaved={()=>{setEditing(null);load();}}/>:<ProjectEditor key={editing.id||'new'} initial={editing} courses={courses} close={()=>setEditing(null)} saved={()=>{setEditing(null);load();}}/>)}</div>;
}

function ProjectSelection({projects,ids,onChange,home}){
  return <fieldset className="publishing-projects">
    <legend>{home?'官网项目展示':'工作台推荐项目'}</legend>
    <p className="cms-hint">{home
      ?'官网保留「课程与资料」，按勾选顺序展示最多两个已发布、关联公开课程的非演示项目。没有符合条件的项目时，展示三项平台功能。'
      :'勾选的项目优先排列，范围限于工作台已加载的前 12 个项目。课程横幅随学员的学习进度变化。'}</p>
    <p className="publishing-order">{ids.length?'已选 '+ids.length+' 项 · 取消后重新勾选可排到末尾':'自动推荐 · 从已发布且关联公开课程的项目中按排序取前四项，再按页面规则展示。'}</p>
    {projects.map(p=>{
      const position=ids.indexOf(p.id);
      return <label className="cms-checkbox" key={p.id}>
        <input type="checkbox" checked={position>=0} disabled={position<0&&ids.length>=40}
          onChange={e=>onChange(e.target.checked?[...ids,p.id]:ids.filter(id=>id!==p.id))}/>
        <span>{position>=0&&<b>{position+1}. </b>}{p.title}</span><small>{stateLabels[p.status]}</small>
      </label>;
    })}
    {!projects.length&&<p>尚无项目，可在「实战项目管理」中创建。</p>}
  </fieldset>;
}

export function AdminPages(){
  const [key,setKey]=useState('public'),[data,setData]=useState(null),[form,setForm]=useState(null);
  const [projects,setProjects]=useState([]),[error,setError]=useState(''),[message,setMessage]=useState('');
  const [busy,setBusy]=useState(false),[preview,setPreview]=useState(null);
  const rev=useRef(0),home=key==='public';
  const dirty=Boolean(form&&data&&JSON.stringify(form)!==JSON.stringify(data.draft));
  useGuard(dirty);
  const endpoint='/admin/platform/pages/'+key;
  const load=async()=>{
    const r=++rev.current;
    setData(null);setForm(null);setError('');setMessage('');
    try{
      const [page,list]=await Promise.all([api(endpoint),api('/admin/platform/projects')]);
      if(r===rev.current){setData(page);setForm(page.draft);setProjects(list.items);}
    }catch(e){if(r===rev.current)setError(e.message);}
  };
  useEffect(()=>{load();return()=>{rev.current++;};},[key]);
  // Preserve the complete server draft, including historical card and workbench fields.
  const set=(k,v)=>{setMessage('');setForm(f=>({...f,[k]:v}));};
  const action=async(type)=>{
    if(busy)return;
    setBusy(true);setError('');setMessage('');
    try{
      if(type==='preview'){
        const result=await api(endpoint+'/preview',{method:'POST',body:JSON.stringify(form)});
        if(home)setPreview(result);
        else {
          const list=await api('/learning/projects?limit=12');
          setPreview({projects:orderedWorkbenchProjects(list.items,result.projects)});
        }
      }else if(type==='save'){
        const d=await api(endpoint,{method:'PUT',headers:{'If-Match':data.version},body:JSON.stringify(form)});
        setData({...data,draft:form,version:d.version});
        setMessage('草稿已保存，尚未发布。');
      }else{
        await api(endpoint+'/publish',{method:'POST',headers:{'If-Match':data.version}});
        await load();setMessage('页面已发布，刷新后生效。');
      }
    }catch(e){setError(e.message);}finally{setBusy(false);}
  };
  const restore=async id=>{
    if(!window.confirm('将用历史版本替换整份草稿，包括未展示的配置。'+(dirty?'当前未保存的修改会丢失。':'')+'确认载入？'))return;
    setBusy(true);setError('');setMessage('');
    try{
      const history=await api(endpoint+'/history/'+id);
      setForm(history.draft);
      setMessage('历史版本已载入草稿，尚未发布。');
    }catch(e){setError(e.message);}finally{setBusy(false);}
  };
  const field=(k,title,maxLength,area=false)=><label>{title}{area
    ?<textarea rows={3} value={form[k]} maxLength={maxLength} onChange={e=>set(k,e.target.value)}/>
    :<input value={form[k]} maxLength={maxLength} onChange={e=>set(k,e.target.value)}/>}</label>;
  return <div className="cms-page publishing-page">
    <div className="admin-page-head">
      <div><h1>页面配置与发布</h1><p>编辑官网首页与工作台推荐内容。可先预览，再保存草稿并发布。</p></div>
      <label>管理页面<select disabled={busy} value={key} onChange={e=>{
        if(!dirty||window.confirm('放弃当前未保存修改并切换页面？'))setKey(e.target.value);
      }}><option value="public">官网首页（未登录）</option><option value="workbench">工作台（登录后）</option></select></label>
    </div>
    {error&&<p className="admin-error" role="alert">{error}<button disabled={busy} onClick={()=>{
      if(!dirty||window.confirm('重新加载将放弃未保存的修改，是否继续？'))load();
    }}>重新加载</button></p>}
    {message&&<p className="admin-success" role="status">{message}</p>}
    {form?<form className="admin-panel platform-form" onSubmit={e=>{e.preventDefault();action('save');}}>
      <fieldset disabled={busy}>
        {home&&<>
          <fieldset className="publishing-fields"><legend>首页横幅</legend>
            {field('eyebrow','横幅标签',60)}
            {field('title','横幅标题（换行控制标题分行）',160,true)}
            {field('description','横幅说明',1000,true)}
            {field('image','横幅图片（HTTPS 或 /assets/ 路径）',2000)}
            <div className="cms-form-row">{field('ctaLabel','主按钮文字',40)}{field('ctaPath','主按钮站内地址',200)}</div>
            <div className="cms-form-row">{field('secondaryLabel','次按钮文字',40)}{field('secondaryPath','次按钮站内地址',200)}</div>
          </fieldset>
          <fieldset className="publishing-fields"><legend>底部购买区</legend>
            {field('footerTitle','底部标题',120)}{field('footerDescription','底部说明',500,true)}
          </fieldset>
        </>}
        <ProjectSelection home={home} projects={projects} ids={form.projectIds} onChange={ids=>set('projectIds',ids)}/>
        <div className="cms-actions"><button type="button" onClick={()=>action('preview')}>预览未发布内容</button>
          <button type="submit">保存草稿</button>
          <button className="admin-primary" type="button" disabled={dirty||!Number(data.version)} onClick={()=>action('publish')}>确认发布</button>
        </div>
        <p className="cms-hint">{dirty?'存在未保存修改，请先保存草稿再发布。':data.published?'已有发布版本，修改草稿不会影响前台。':'尚未发布配置，前台使用默认内容。'}</p>
      </fieldset>
      <section><h2>发布历史</h2><p>载入历史只替换编辑区内容，保存并发布后才会改变前台。</p>
        {data.history.map(h=><button type="button" disabled={busy} key={h.id} onClick={()=>restore(h.id)}>版本 #{h.id} · {h.created_at}</button>)}
      </section>
    </form>:!error&&<p>正在加载页面配置…</p>}
    {preview&&<Dialog title="仅管理员可见 · 未发布预览" close={()=>setPreview(null)}>
      {home?<AdminPagePreview configuration={preview}/>:<div className="publishing-preview">
        <h2>工作台推荐顺序</h2><p>按当前项目列表预览，优先显示可推荐的已选项目，其余项目按默认顺序补齐。</p>
        {preview.projects.length?<ol>{preview.projects.map(p=><li key={p.id}>{p.title}</li>)}</ol>:<p>暂无已发布项目。</p>}
      </div>}
    </Dialog>}
  </div>;
}
