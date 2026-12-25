import { useEffect, useState, useRef } from "react";
import { useAdminUser } from "./admin-session.js";
import "./admin-teaching.css";
import { api } from "./api.js";
import { Dialog } from "./AdminDialog.jsx";
import "./learning-system.css";

import {uploadAsset as uploadFile} from "./upload-asset.js";
const states = [
  ["draft", "草稿"],
  ["published", "已发布"],
  ["archived", "已归档"],
];
const emptyConfig = () => ({
  isDemoMedia: false,
  videoAssetId: null,
  pptAssetId: null,
  subtitleAssetId: null,
  slides: [],
  mappings: [],
  tasks: [],
  operations: [],
});
const presets = {
  lessons: () => ({
    title: "",
    subtitle: "",
    status: "draft",
    config: emptyConfig(),
  }),
  placements: () => ({
    lesson_id: 0,
    chapter_id: null,
    stage_id: null,
    is_preview: false,
    sort_order: 0,
    status: "draft",
    materials: [],
  }),
  stages: () => ({
    project_id: 0,
    title: "",
    description: "",
    checklist: [],
    sort_order: 0,
    status: "draft",
  }),
  categories: () => ({ name: "", slug: "", sort_order: 0, is_active: true }),
  settings: () => ({
    project_id: 0,
    category_id: null,
    tech_stack: [],
    difficulty: null,
    estimated_minutes: 0,
    audience: "",
    prerequisites: "",
    access_type: "paid",
    price_cents: 0,
    is_recommended: false,
  }),
};
const tabs = [
  ["lessons", "共享课时"],
  ["placements", "课程 / 项目编排"],
  ["stages", "项目阶段"],
  ["categories", "项目分类"],
  ["settings", "项目学习配置"],
];
function ChecklistEditor({ items, onChange }) {
  return (
    <fieldset>
      <legend>实践 / 验收清单</legend>
      {items.map((item, index) => (
        <div className="ls-form-row" key={item.id}>
          <input
            aria-label={`第 ${index + 1} 项任务`}
            value={item.title}
            onChange={(e) =>
              onChange(
                items.map((v, i) =>
                  i === index ? { ...v, title: e.target.value } : v,
                ),
              )
            }
          />
          <label>
            <input
              type="checkbox"
              checked={item.required}
              onChange={(e) =>
                onChange(
                  items.map((v, i) =>
                    i === index ? { ...v, required: e.target.checked } : v,
                  ),
                )
              }
            />
            必需
          </label>
          <button
            type="button"
            onClick={() => onChange(items.filter((_, i) => i !== index))}
          >
            移除
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([
            ...items,
            { id: crypto.randomUUID(), title: "", required: true },
          ])
        }
      >
        添加清单项
      </button>
    </fieldset>
  );
}
export function AdminLearning({navigate}) {
  const admin=useAdminUser()?.role==='admin';
  const initialSelection=useRef(false);
  const [savedLessonId,setSavedLessonId]=useState(null);
  const [returnPlacementId,setReturnPlacementId]=useState(null);
  const [data, setData] = useState(null),
    [tab, setTab] = useState("lessons"),
    [draft, setDraft] = useState(null),
    [initial, setInitial] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [relatedIds, setRelatedIds] = useState(""),
    [entryChoice,setEntryChoice]=useState(null),
    [query,setQuery]=useState(''),
    [courseFilter,setCourseFilter]=useState(''),
    [uploading,setUploading]=useState(false),
    [notice,setNotice]=useState('');
  const load = () =>
    api("/admin/learning/snapshot")
      .then(snapshot=>{
        setData(snapshot);
        setError('');
        // Apply deep links once; subsequent saves/uploads preserve the current filter.
        if(initialSelection.current)return;
        initialSelection.current=true;
        const params=new URLSearchParams(window.location.search);
        if(params.has('placement')){
          const place=snapshot.placements.find(p=>String(p.id)===params.get('placement'));
          if(!place){setError('未找到指定投放，请按标题或编号重新查询。');return;}
          setReturnPlacementId(place.id);
          setTab('placements');
          setQuery('#'+place.id);
          return;
        }
        const courses=snapshot.courses||[];
        const course=params.has('pack')
          ? courses.find(c=>String(c.id)===params.get('pack'))
          : courses.length===1?courses[0]:null;
        if(course)setCourseFilter(String(course.id));
        else if(params.has('pack'))setError('未找到指定课程，请重新筛选。');
      })
      .then(() => true)
      .catch(e => { setError(e.message); return false; });
  useEffect(() => {
    load();
  }, []);
  const dirty = draft && JSON.stringify(draft) !== JSON.stringify(initial);
  useEffect(() => {
    const guard = (e) => {
      if (!dirty) return;
      if (e.type === "beforeunload") {
        e.preventDefault();
        e.returnValue = "";
      } else if (!window.confirm("有未保存的课时配置，确定离开？"))
        e.preventDefault();
    };
    window.addEventListener("beforeunload", guard);
    window.addEventListener("oneshowlearn:before-navigate", guard);
    return () => {
      window.removeEventListener("beforeunload", guard);
      window.removeEventListener("oneshowlearn:before-navigate", guard);
    };
  }, [dirty]);
  const edit = (item, target = tab) => {
    if(target!==tab){setTab(target);setQuery('');}
    setSavedLessonId(null);
    const next = item ? structuredClone(item) : presets[target]();
    if (target === "placements") next.is_preview = Boolean(next.is_preview);
    if (target === "categories") next.is_active = Boolean(next.is_active);
    if (target === "settings") next.is_recommended = Boolean(next.is_recommended);
    setDraft(next);
    setRelatedIds((next.config?.relatedPlacementIds || []).join(", "));
    setInitial(structuredClone(next));
    setError("");
    setNotice("");
  };
  const close = () => {
    if (!busy && !uploading && (!dirty || window.confirm("放弃未保存修改？"))) setDraft(null);
  };
  const set = (key, value) => setDraft((v) => ({ ...v, [key]: value }));
  const config = (key, value) =>
    setDraft((v) => ({ ...v, config: { ...v.config, [key]: value } }));
  const select = (label, key, items, nullable = false, disabled = false) => (
    <label>
      {label}
      <select
        disabled={disabled}
        value={draft[key] ?? ""}
        onChange={(e) =>
          set(
            key,
            e.target.value ? Number(e.target.value) : nullable ? null : 0,
          )
        }
      >
        <option value="">请选择</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            #{i.id} ·{" "}
            {i.project_id
              ? `${data.projects.find((p) => p.id === i.project_id)?.title || "项目"} / `
              : ""}
            {i.course ? `${i.course} / ` : ""}
            {i.title || i.name || i.original_name}
          </option>
        ))}
      </select>
    </label>
  );
  const uploadAsset=async(file,key,slideIndex)=>{
    if(!file)return;setUploading(true);setError('');
    try{const asset=await uploadFile(file,{onProgress:p=>setNotice(`正在${p.phase==='checking'?'校验':p.phase==='finalizing'?'云端整理':'上传'} ${p.percent}%`)});if(key)config(key,asset.id);if(slideIndex!==undefined)setDraft(v=>({...v,config:{...v.config,slides:v.config.slides.map((s,i)=>i===slideIndex?{...s,assetId:asset.id}:s)}}));await load();setNotice(`已上传 ${asset.name}；请保存课时以应用替换。`);}catch(e){setError(e.message);}finally{setUploading(false);}
  };
  const saveEntry=async()=>{setBusy(true);setError('');try{await api('/admin/learning/default-course',{method:'PUT',headers:{'If-Match':String(data.entrySettings?.version||0)},body:JSON.stringify({courseId:entryChoice===''?null:Number(entryChoice??data.entrySettings?.courseId)||null})});await load();setEntryChoice(null);setNotice('默认学习课程已保存。');}catch(e){setError(e.message);}finally{setBusy(false);}};
  const assetSelect = (label, key, filter) => (
    <label>
      {label}
      <select
        value={draft.config[key] ?? ""}
        onChange={(e) =>
          config(key, e.target.value ? Number(e.target.value) : null)
        }
      >
        <option value="">不配置</option>
        {data.assets.filter(filter).map((a) => (
          <option key={a.id} value={a.id}>
            {a.original_name}
          </option>
        ))}
      </select>
      <input type="file" aria-label={`上传并替换${label}`} disabled={uploading} accept={key==='videoAssetId'?'video/mp4,video/webm':key==='pptAssetId'?'.pptx,.pdf':key==='subtitleAssetId'?'.vtt':'image/png,image/jpeg,image/webp'} onChange={e=>{uploadAsset(e.target.files[0],key);e.target.value='';}}/>
    </label>
  );
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      let body = Object.fromEntries(
        Object.keys(presets[tab]()).map((k) => [k, draft[k]]),
      );
      if (tab === "settings") delete body.project_id;
      if (tab === "lessons") {
        const ids = relatedIds
          .split(/[,，]/)
          .map((v) => v.trim())
          .filter(Boolean)
          .map(Number);
        if (ids.some((id) => !Number.isSafeInteger(id) || id <= 0))
          throw new Error("关联课时 ID 必须为正整数，并使用逗号分隔。");
        body.config = {
          ...body.config,
          relatedPlacementIds: [...new Set(ids)],
        };
      }
      const result=await api(
        `/admin/learning/${tab}/${tab === "settings" ? draft.project_id : draft.id || 0}`,
        {
          method: "PUT",
          headers: { "If-Match": String(draft.version || 0) },
          body: JSON.stringify(body),
        },
      );
      setDraft(null);
      if (!await load()) {
        setData(null);
        setSavedLessonId(null);
        setNotice('');
        setError('已保存，但列表刷新失败。请重新加载后继续操作。');
        return;
      }
      const status=states.find(([key])=>key===draft.status)?.[1];
      if(tab==='lessons')setSavedLessonId(result.id);
      const nextStep=draft.status==='draft'?'草稿不向学员展示。'
        :draft.status==='archived'?'已停止展示。'
        :tab==='lessons'?'请核对投放位置和所属目录的发布状态。'
        :tab==='placements'?'请核对所属目录、试看范围与交付素材。':'';
      setNotice(tabs.find(([key])=>key===tab)[1]+'已保存'+(status?' · '+status:'')+'。'+nextStep);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  if (!data)
    return (
      <div className="admin-state">
        {error || "正在加载课时编排…"}
        {error && <button onClick={load}>重试</button>}
      </div>
    );
  const activeCourse=data.courses?.find(c=>String(c.id)===courseFilter);
  const chapterIds=new Set(data.chapters.filter(c=>String(c.pack_id)===courseFilter).map(c=>c.id));
  const coursePlacements=data.placements.filter(p=>chapterIds.has(p.chapter_id));
  const assignedLessons=new Set(coursePlacements.map(p=>p.lesson_id));
  const allAssignedLessons=new Set(data.placements.map(p=>p.lesson_id));
  const savedLesson=data.lessons.find(l=>l.id===savedLessonId);
  const returnPlacement=data.placements.find(p=>p.id===returnPlacementId);
  const returnLesson=data.lessons.find(l=>l.id===returnPlacement?.lesson_id);
  const teachingTab=['lessons','placements'].includes(tab);
  const filteredItems=data[tab].filter(item=>{
    const title=item.title||item.name||data.lessons.find(l=>l.id===item.lesson_id)?.title||data.projects.find(p=>p.id===item.project_id)?.title||'';
    const search=query.trim().toLowerCase(), id=String(item.id||item.project_id);
    if(search.startsWith('#')?search!=='#'+id:search!==id&&!title.toLowerCase().includes(search))return false;
    if(!courseFilter||!['lessons','placements'].includes(tab))return true;
    if(!activeCourse)return true;
    return tab==='placements'?chapterIds.has(item.chapter_id):assignedLessons.has(item.id);
  });
  return (
    <section className="ls-admin">
      <div className="admin-page-head">
        <div>
          <h1>课时与项目编排</h1>
          <p>
            先制作共享课时，再将它投放到课程章节或项目阶段。课时、投放和所属目录都要发布。
          </p>
        </div>
        <button className="admin-primary" disabled={busy} onClick={() => edit()}>
          新增{tabs.find((t) => t[0] === tab)[1]}
        </button>
      </div>
      <section className="ls-entry-settings">
        <label>“学习课程”默认打开<select disabled={busy} value={entryChoice??data.entrySettings?.courseId??''} onChange={e=>setEntryChoice(e.target.value)}><option value="">自动选择</option>{(data.courses||[]).filter(c=>c.status==='published').map(c=><option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
        <button disabled={busy||entryChoice===null} onClick={()=>{setSavedLessonId(null);saveEntry();}}>保存默认课程</button>
        <p>仅调整默认入口；原课程链接、学习记录和权限保持不变。</p>
      </section>
      <div className="ls-tabs">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => {
              setTab(key);
              setNotice('');setSavedLessonId(null);setQuery('');setReturnPlacementId(null);
              setDraft(null);
              setError("");
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {error && !draft && <p role="alert">{error}</p>}
      {notice&&!draft&&<div className="teaching-note" role="status">
        <p>{notice}</p>
        {savedLesson&&<div className="teaching-links">
          <span>{savedLesson.title} · 共 {data.placements.filter(p=>p.lesson_id===savedLesson.id).length} 处投放（含未发布）</span>
          <button type="button" onClick={()=>edit(savedLesson,'lessons')}>继续编辑课时</button>
          {savedLesson.status!=='archived'&&<button type="button" onClick={()=>edit({...presets.placements(),lesson_id:savedLesson.id},'placements')}>编排此课时</button>}
        </div>}
      </div>}
      <div className="ls-admin-filters">
        <input aria-label="搜索课时或项目" placeholder="按编号或标题搜索…" value={query} onChange={e=>{setQuery(e.target.value);setReturnPlacementId(null);}}/>
        {teachingTab&&<select aria-label="筛选课程" value={courseFilter} onChange={e=>{setCourseFilter(e.target.value);setReturnPlacementId(null);}}>
          <option value="">全部课程 / 项目</option>
          {(data.courses||[]).map(c=><option key={c.id} value={c.id}>{c.title}</option>)}
        </select>}
        <span>{filteredItems.length} 项</span>
      </div>
      {teachingTab&&<div className="teaching-links teaching-context">
        <div>
          <strong>{activeCourse?activeCourse.title:'全部课程 / 项目'}</strong>
          <p>{activeCourse
            ? chapterIds.size+' 个章节 · '+coursePlacements.length+' 处投放（含未发布）。选择“全部课程 / 项目”可查看尚未编排的共享课时。'
            : '共享课时可复用。修改主视频或课件会影响所有引用它的位置。'}</p>
        </div>
        {navigate&&<button onClick={()=>navigate('/admin/content'+(activeCourse?'?pack='+activeCourse.id:''))}>章节资料</button>}
        {admin&&navigate&&<button onClick={()=>navigate('/admin/readiness')}>正式交付检查</button>}
      </div>}
      {returnLesson&&<div className="teaching-note teaching-links">
        <span>交付检查 · 投放 #{returnPlacement.id} · {returnLesson.title}</span>
        <button onClick={()=>edit(returnLesson,'lessons')}>补充课时素材</button>
        <button onClick={()=>edit(returnPlacement,'placements')}>编辑投放资料</button>
      </div>}
      <div className="ls-admin-list">
        {filteredItems.map((item) => (
          <button key={item.id || item.project_id} onClick={() => edit(item)}>
            <strong>
              {item.title ||
                item.name ||
                (tab === "placements"
                  ? data.lessons.find((l) => l.id === item.lesson_id)?.title
                  : data.projects.find((p) => p.id === item.project_id)?.title)}
            </strong>
            <small>
              #{item.id || item.project_id} ·{" "}
              {states.find((s) => s[0] === item.status)?.[1] ||
                item.access_type ||
                item.slug}{" "}
              · 版本 {item.version}
              {tab === "placements"
                ? ` · ${item.chapter_id ? "课程章节" : "项目阶段"}`
                : ""}
            </small>
            {tab === "placements" && (
              <small>
                {item.chapter_id
                  ? (() => {
                      const c = data.chapters.find(
                        (c) => c.id === item.chapter_id,
                      );
                      return `${c?.course || "课程"} / ${c?.title || "章节"}`;
                    })()
                  : (() => {
                      const s = data.stages.find((s) => s.id === item.stage_id);
                      return `${data.projects.find((p) => p.id === s?.project_id)?.title || "项目"} / ${s?.title || "阶段"}`;
                    })()}
              </small>
            )}
            {tab === "stages" && (
              <small>
                {data.projects.find((p) => p.id === item.project_id)?.title}
              </small>
            )}
            {tab==='lessons'&&<small>
              {item.config.isDemoMedia?'演示素材 · ':''}
              {allAssignedLessons.has(item.id)?'已编排':'未编排'} · {item.config.videoAssetId?'有主视频':'无主视频'}
            </small>}
            <span>编辑 →</span>
          </button>
        ))}
        {!filteredItems.length && (
          <p>暂无匹配内容，可调整筛选或新增记录。</p>
        )}
      </div>
      {draft && (
        <Dialog
          title={`编辑${tabs.find((t) => t[0] === tab)[1]}`}
          close={close}
        >
          <form className="ls-form" onSubmit={save}>
            <fieldset disabled={busy||uploading}>
              {Object.hasOwn(draft, "title") && (
                <label>
                  标题
                  <input
                    required
                    maxLength={200}
                    value={draft.title}
                    onChange={(e) => set("title", e.target.value)}
                  />
                </label>
              )}
              {Object.hasOwn(draft, "status") && (
                <label>
                  发布状态
                  <select
                    value={draft.status}
                    onChange={(e) => set("status", e.target.value)}
                  >
                    {states.map(([v, t]) => (
                      <option key={v} value={v}>
                        {t}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {Object.hasOwn(draft, "sort_order") && (
                <label>
                  顺序
                  <input
                    type="number"
                    min="0"
                    value={draft.sort_order}
                    onChange={(e) => set("sort_order", Number(e.target.value))}
                  />
                </label>
              )}
              {tab === "lessons" && (
                <>
                  <label>
                    副标题
                    <input
                      value={draft.subtitle}
                      onChange={(e) => set("subtitle", e.target.value)}
                    />
                  </label>
                  <p>
                    视频、PPT
                    原件、字幕与页面图片可以在下方直接上传替换，或选择附件库已有文件。在线课件使用逐页图片，保留原
                    PPT/PDF 下载。
                  </p>
                  <label className="cms-checkbox"><input type="checkbox" checked={Boolean(draft.config.isDemoMedia)} onChange={e=>config('isDemoMedia',e.target.checked)}/>视频 / PPT 当前为演示占位素材</label>
                  <p>替换真实视频、PPT 原件及预览页后，请取消演示标记。演示素材不作为课件 AI 依据，也不允许标记正式课时完成。此课时的所有投放共用同一套素材。</p>
                  {notice&&<p role="status">{notice}</p>}
                  {assetSelect("主视频", "videoAssetId", (a) =>
                    a.mime_type.startsWith("video/"),
                  )}
                  <label>
                    视频时长（秒，用于目录展示）
                    <input
                      type="number"
                      min="0"
                      max="86400"
                      value={draft.config.durationSeconds || 0}
                      onChange={(e) =>
                        config("durationSeconds", Number(e.target.value))
                      }
                    />
                  </label>
                  <label>
                    预期成果（Markdown）
                    <textarea
                      value={draft.config.expectedResult || ""}
                      onChange={(e) => config("expectedResult", e.target.value)}
                    />
                  </label>
                  {assetSelect("预期成果截图", "resultAssetId", (a) =>
                    /^image\//.test(a.mime_type),
                  )}
                  <label>
                    关联课时位置 ID（课程与项目可互相引用，逗号分隔）
                    <input
                      value={relatedIds}
                      onChange={(e) => {
                        setRelatedIds(e.target.value);
                        config(
                          "relatedPlacementIds",
                          e.target.value
                            .split(/[,，]/)
                            .map((v) => v.trim())
                            .filter(Boolean)
                            .map(Number),
                        );
                      }}
                    />
                  </label>
                  {assetSelect("PPT / PDF 原件", "pptAssetId", a => /\.(pptx|pdf)$/i.test(a.original_name))}
                  <p className="ls-muted">AI 笔记与问 AI 仅依据当前课时文字资料。上传视频、PPT/PDF 原件或图片不会自动提取内容；请在下方逐页补充课件文字，或在课时位置关联已发布的文字稿/图文资料。</p>
                  {assetSelect("VTT 字幕", "subtitleAssetId", (a) =>
                    a.original_name.endsWith(".vtt"),
                  )}
                  <fieldset>
                    <legend>课件页面 / 跟随视频时间</legend>
                    <p role="status">AI 课件文字：{draft.config.slides.filter(s=>s.text?.trim()).length} / {draft.config.slides.length} 页已填写。空白页不会作为回答依据；资料更新保存后，下次 AI 请求使用最新内容。</p>
                    {draft.config.slides.map((slide, i) => {
                      const m = draft.config.mappings.find(
                        (m) => m.slideId === slide.id,
                      );
                      return (
                        <div className="ls-slide-edit" key={slide.id}>
                          <strong>第 {i + 1} 页</strong>
                          <select
                            aria-label={`第 ${i + 1} 页图片`}
                            value={slide.assetId || ""}
                            onChange={(e) =>
                              config(
                                "slides",
                                draft.config.slides.map((s, n) =>
                                  n === i
                                    ? { ...s, assetId: Number(e.target.value) }
                                    : s,
                                ),
                              )
                            }
                          >
                            <option value="">选择图片</option>
                            {data.assets
                              .filter((a) => a.mime_type.startsWith("image/"))
                              .map((a) => (
                                <option value={a.id} key={a.id}>
                                  {a.original_name}
                                </option>
                              ))}
                          </select>
                          <input type="file" aria-label={`上传并替换第 ${i + 1} 页图片`} accept="image/png,image/jpeg,image/webp" onChange={e=>{uploadAsset(e.target.files[0],null,i);e.target.value='';}}/>
                          <textarea
                            aria-label={`第 ${i + 1} 页文字`}
                            placeholder="页面文字，用于笔记和 AI 上下文"
                            value={slide.text}
                            onChange={(e) =>
                              config(
                                "slides",
                                draft.config.slides.map((s, n) =>
                                  n === i ? { ...s, text: e.target.value } : s,
                                ),
                              )
                            }
                          />
                          <div className="ls-form-row">
                            <label>
                              开始秒
                              <input
                                type="number"
                                min="0"
                                value={m?.start ?? ""}
                                onChange={(e) =>
                                  config("mappings", [
                                    ...draft.config.mappings.filter(
                                      (v) => v.slideId !== slide.id,
                                    ),
                                    {
                                      slideId: slide.id,
                                      start: Number(e.target.value),
                                      end:
                                        m?.end || Number(e.target.value) + 30,
                                    },
                                  ])
                                }
                              />
                            </label>
                            <label>
                              结束秒
                              <input
                                type="number"
                                min="0"
                                value={m?.end ?? ""}
                                onChange={(e) =>
                                  config("mappings", [
                                    ...draft.config.mappings.filter(
                                      (v) => v.slideId !== slide.id,
                                    ),
                                    {
                                      slideId: slide.id,
                                      start: m?.start || 0,
                                      end: Number(e.target.value),
                                    },
                                  ])
                                }
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((v) => ({
                                  ...v,
                                  config: {
                                    ...v.config,
                                    slides: v.config.slides.filter(
                                      (s) => s.id !== slide.id,
                                    ),
                                    mappings: v.config.mappings.filter(
                                      (m) => m.slideId !== slide.id,
                                    ),
                                  },
                                }))
                              }
                            >
                              移除页面
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() =>
                        config("slides", [
                          ...draft.config.slides,
                          { id: crypto.randomUUID(), assetId: 0, text: "" },
                        ])
                      }
                    >
                      添加课件页
                    </button>
                  </fieldset>
                  <ChecklistEditor
                    items={draft.config.tasks}
                    onChange={(v) => config("tasks", v)}
                  />
                  <fieldset>
                    <legend>操作步骤</legend>
                    {draft.config.operations.map((op, i) => (
                      <div key={op.id}>
                        <input
                          aria-label={`操作 ${i + 1} 标题`}
                          value={op.title}
                          onChange={(e) =>
                            config(
                              "operations",
                              draft.config.operations.map((v, n) =>
                                n === i ? { ...v, title: e.target.value } : v,
                              ),
                            )
                          }
                        />
                        <textarea
                          aria-label={`操作 ${i + 1} 说明`}
                          value={op.body}
                          onChange={(e) =>
                            config(
                              "operations",
                              draft.config.operations.map((v, n) =>
                                n === i ? { ...v, body: e.target.value } : v,
                              ),
                            )
                          }
                        />
                        <button
                          type="button"
                          onClick={() =>
                            config(
                              "operations",
                              draft.config.operations.filter((_, n) => n !== i),
                            )
                          }
                        >
                          移除步骤
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        config("operations", [
                          ...draft.config.operations,
                          { id: crypto.randomUUID(), title: "", body: "" },
                        ])
                      }
                    >
                      添加操作步骤
                    </button>
                  </fieldset>
                </>
              )}
              {tab === "placements" && (
                <>
                  {select(
                    "共享课时",
                    "lesson_id",
                    data.lessons,
                    false,
                    Boolean(draft.id),
                  )}
                  <label>
                    投放到
                    <select
                      disabled={Boolean(draft.id)}
                      value={draft.stage_id !== null ? "project" : "course"}
                      onChange={(e) =>
                        setDraft((v) => ({
                          ...v,
                          chapter_id: e.target.value === "course" ? 0 : null,
                          stage_id: e.target.value === "project" ? 0 : null,
                        }))
                      }
                    >
                      <option value="course">课程章节</option>
                      <option value="project">项目阶段</option>
                    </select>
                  </label>
                  {activeCourse&&!draft.id&&draft.stage_id===null&&<p>
                    {chapterIds.size?'当前课程：'+activeCourse.title+'。跨课程投放时，请先切换上方课程筛选。'
                      :'当前课程暂无章节，请先在章节资料中新增章节。'}
                  </p>}
                  {draft.stage_id !== null
                    ? select(
                        "项目阶段",
                        "stage_id",
                        data.stages,
                        false,
                        Boolean(draft.id),
                      )
                    : select(
                        "课程章节",
                        "chapter_id",
                        activeCourse&&!draft.id?data.chapters.filter(c=>chapterIds.has(c.id)):data.chapters,
                        false,
                        Boolean(draft.id),
                      )}
                  <label>
                    <input
                      type="checkbox"
                      checked={draft.is_preview}
                      onChange={(e) => set("is_preview", e.target.checked)}
                    />
                    允许免费试看（包括本次投放关联的全部资料）
                  </label>
                  <fieldset>
                    <legend>引用统一资料库</legend>
                    {draft.materials.map((m, i) => (
                      <div className="ls-form-row" key={i}>
                        <select
                          aria-label={`资料 ${i + 1}`}
                          value={m.library_id}
                          onChange={(e) =>
                            set(
                              "materials",
                              draft.materials.map((v, n) =>
                                n === i
                                  ? { ...v, library_id: Number(e.target.value) }
                                  : v,
                              ),
                            )
                          }
                        >
                          <option value={0}>请选择资料</option>
                          {data.library.map((l) => (
                            <option value={l.id} key={l.id}>
                              {l.title} · {l.status}
                            </option>
                          ))}
                        </select>
                        <select
                          aria-label={`资料 ${i + 1} 用途`}
                          value={m.role}
                          onChange={(e) =>
                            set(
                              "materials",
                              draft.materials.map((v, n) =>
                                n === i ? { ...v, role: e.target.value } : v,
                              ),
                            )
                          }
                        >
                          {[
                            ["article", "图文"],
                            ["code", "代码"],
                            ["prompt", "Prompt"],
                            ["file", "文件"],
                            ["transcript", "文字稿"],
                          ].map(([v, t]) => (
                            <option key={v} value={v}>
                              {t}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            set(
                              "materials",
                              draft.materials.filter((_, n) => n !== i),
                            )
                          }
                        >
                          移除引用
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        set("materials", [
                          ...draft.materials,
                          { library_id: 0, role: "article" },
                        ])
                      }
                    >
                      添加引用
                    </button>
                  </fieldset>
                  <p>
                    保存时为 Prompt
                    固定当前版本。原资料更新后，需重新保存投放才采用新版；历史版本仍保留。
                  </p>
                </>
              )}
              {tab === "stages" && (
                <>
                  {select(
                    "所属项目",
                    "project_id",
                    data.projects,
                    false,
                    Boolean(draft.id),
                  )}
                  <label>
                    阶段目标
                    <textarea
                      value={draft.description}
                      onChange={(e) => set("description", e.target.value)}
                    />
                  </label>
                  <ChecklistEditor
                    items={draft.checklist}
                    onChange={(v) => set("checklist", v)}
                  />
                </>
              )}
              {tab === "categories" && (
                <>
                  <label>
                    分类名称
                    <input
                      required
                      value={draft.name}
                      onChange={(e) => set("name", e.target.value)}
                    />
                  </label>
                  <label>
                    英文标识
                    <input
                      required
                      pattern="[a-z0-9]+(-[a-z0-9]+)*"
                      value={draft.slug}
                      onChange={(e) => set("slug", e.target.value)}
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={draft.is_active}
                      onChange={(e) => set("is_active", e.target.checked)}
                    />
                    启用分类
                  </label>
                </>
              )}
              {tab === "settings" && (
                <>
                  {select(
                    "项目",
                    "project_id",
                    data.projects,
                    false,
                    Boolean(draft.version),
                  )}
                  {select("分类", "category_id", data.categories, true)}
                  <label>
                    技术栈（逗号分隔）
                    <input
                      value={draft.tech_stack.join(",")}
                      onChange={(e) =>
                        set(
                          "tech_stack",
                          e.target.value
                            .split(",")
                            .map((t) => t.trim())
                            .filter(Boolean),
                        )
                      }
                    />
                  </label>
                  <label>
                    难度
                    <select
                      value={draft.difficulty ?? ""}
                      onChange={(e) =>
                        set(
                          "difficulty",
                          e.target.value ? Number(e.target.value) : null,
                        )
                      }
                    >
                      <option value="">待定</option>
                      {[1, 2, 3, 4, 5].map((v) => (
                        <option key={v} value={v}>
                          {v} / 5
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    预计实践分钟
                    <input
                      type="number"
                      min="0"
                      value={draft.estimated_minutes}
                      onChange={(e) =>
                        set("estimated_minutes", Number(e.target.value))
                      }
                    />
                  </label>
                  <label>
                    适合人群
                    <textarea
                      value={draft.audience}
                      onChange={(e) => set("audience", e.target.value)}
                    />
                  </label>
                  <label>
                    前置要求
                    <textarea
                      value={draft.prerequisites}
                      onChange={(e) => set("prerequisites", e.target.value)}
                    />
                  </label>
                  <label>
                    访问类型
                    <select
                      value={draft.access_type}
                      onChange={(e) => set("access_type", e.target.value)}
                    >
                      <option value="free">免费项目</option>
                      <option value="paid">
                        付费（复用订单 / 人工确认收款）
                      </option>
                      <option value="membership">会员（尚未开通）</option>
                    </select>
                  </label>
                  <label>
                    价格（人民币分，100 分 = 1 元）
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={draft.price_cents}
                      onChange={(e) =>
                        set("price_cents", Number(e.target.value))
                      }
                    />
                  </label>
                  <label>
                    <input
                      type="checkbox"
                      checked={draft.is_recommended}
                      onChange={(e) => set("is_recommended", e.target.checked)}
                    />
                    编辑推荐
                  </label>
                </>
              )}
              {error && (
                <p role="alert" className="ls-error">
                  {error}
                </p>
              )}
              {teachingTab&&<p className="teaching-save-hint">
                {draft.status==='draft'
                  ? '保存为草稿不会向学员展示。已发布记录改为草稿会停止展示。'
                  : draft.status==='archived'?'归档后将停止展示，已有学习记录保留。'
                  : tab==='lessons'?'共享课时发布后还需编排。已发布的投放会同步使用新内容。'
                  : '发布前请确认共享课时和原资料已发布，并核对免费试看范围。'}
                {draft.id&&' 已启用发证的课程如有教学目录变化，需由管理员重新确认目录。'}
              </p>}
              <button className="admin-primary" type="submit">
                {busy ? "保存中…" : "保存配置"}
              </button>
            </fieldset>
          </form>
        </Dialog>
      )}
    </section>
  );
}
