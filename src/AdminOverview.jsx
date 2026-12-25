import {useEffect, useState} from 'react';
import {ArrowRight, ArrowsClockwise, BookOpenText, CaretRight, Chats, Files, Receipt, Ticket, Users} from '@phosphor-icons/react';
import {api, money} from './api.js';
import {useAdminUser} from './admin-session.js';
import './admin-overview.css';

// Keep each source independent: a support outage should not hide the courses.
// Match the full request key so an old range is never shown under a new label.
function useReport(path, revision) {
  const [report, setReport] = useState(null);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    const {signal} = controller;
    api(path, {signal}).then(data => {
      if (!signal.aborted) setReport({path, revision, data});
    }).catch(error => {
      if (!signal.aborted) setReport({path, revision, error});
    });
    return () => controller.abort();
  }, [path, revision]);
  return report?.path === path && report.revision === revision ? report : {};
}

function Status({report, name}) {
  return report.error ? <p className="admin-error" role="alert">{name}加载失败：{report.error.message}</p> :
    <p role="status">正在读取{name}…</p>;
}

function Metrics({items}) {
  return <dl className="overview-metrics">{items.map(([label,value]) =>
    <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>;
}

function Sales({report, navigate}) {
  if (!report.data) return <Status report={report} name="经营数据"/>;
  const {financial, cohort} = report.data;
  return <section className="overview-panel overview-sales" aria-label="交易与转化">
    <Metrics items={[
      ['支付金额', money(financial.grossCents)],
      ['付款订单', financial.orders],
      ['登记退款', money(financial.recordedRefundCents)],
      ['新增学员', cohort.registered],
    ]}/>
    <div className="overview-heading">
      <h2>新学员转化</h2>
      <button onClick={() => navigate('/admin/analytics')}>经营分析<ArrowRight size={16}/></button>
    </div>
    {cohort.registered ? <ol className="overview-bars">
      {[['注册', cohort.registered], ['提交订单', cohort.checkout], ['完成付款', cohort.paid], ['开始学习', cohort.learned]].map(([label,n]) =>
        <li key={label}><span>{label}</span>
          <span className="overview-track" aria-hidden="true"><i style={{width: n / cohort.registered * 100 + '%'}}/></span>
          <strong>{n} 人</strong><span>{Number((n / cohort.registered * 100).toFixed(1))}%</span>
        </li>)}
    </ol> : <p>这段时间没有新注册的学员。</p>}
    <p className="overview-note">转化按期内新注册人数计算。支付金额含老学员订单，未扣除退款。</p>
  </section>;
}

function Operations({support, readiness, navigate}) {
  const info = readiness.data;
  const courses = info?.capabilities.certificates.courses;
  const needsCheck = courses?.filter(c => !c.enabled || !c.current || !c.total || c.empty || c.demo).length;
  const item = (label, text, path, attention) =>
    <button className="overview-task" onClick={() => navigate(path)}>
      {label}<span className={attention ? 'needs-review' : ''}>{text}</span><CaretRight size={16}/>
    </button>;
  return <section className="overview-panel overview-actions">
    <div className="overview-heading"><h2>日常运营</h2><span>当前状态</span></div>
    {support.data ? item('售后申请', support.data.total ? support.data.total + ' 条待处理' : '无待处理', support.data.total ? '/admin/support?status=open' : '/admin/support', support.data.total) :
      <Status report={support} name="售后申请"/>}
    {info ? <>
      {item('会员学习群', info.groupReady ? '可入群' : '未开放', '/admin/community?focus=group', !info.groupReady)}
      {item('官方文章', '已发布 ' + info.officialArticles + ' 篇', '/admin/community')}
      {item('结业证书', !courses.length ? '暂无已发布课程' : needsCheck ? needsCheck + ' 门待检查' : '已启用', '/admin/certificates', needsCheck)}
      {item('交付检查', '已投放 ' + info.total + ' 处', '/admin/readiness')}
    </> : <Status report={readiness} name="交付状态"/>}
  </section>;
}

function Courses({report, navigate, owner}) {
  if (!report.data) return <Status report={report} name="课程"/>;
  const {packs,paths} = report.data;
  const published = packs.filter(p => p.status === 'published').length;
  const drafts = packs.filter(p => p.status === 'draft').length;
  return <section className="overview-panel overview-courses">
    <div className="overview-heading">
      <h2>课程维护</h2>
      <button onClick={() => navigate('/admin/catalog')}>课程管理<ArrowRight size={16}/></button>
    </div>
    {!owner && <Metrics items={[['课程总数',packs.length],['已发布',published],['草稿',drafts],
      ['章节资料',packs.reduce((sum, pack) => sum + pack.items, 0)]]}/>}
    {!packs.length && <p>还没有课程。请先在课程管理中新建课程，再添加章节和课时。</p>}
    {packs.map(pack => <div key={pack.id} className="overview-course">
      <div>
        <h3>{pack.title}<span data-status={pack.status}>
          {({published:'已发布',draft:'草稿',archived:'已归档'})[pack.status] || pack.status}
        </span></h3>
        <p>{paths.find(p => p.id === pack.path_id)?.title} · {pack.chapters} 章 · 已发布 {pack.published} / {pack.items} 项资料</p>
      </div>
      <div className="overview-links">
        <button onClick={() => navigate('/admin/content?pack=' + pack.id)}>章节资料</button>
        <button onClick={() => navigate('/admin/learning?pack=' + pack.id)}>课时编排</button>
      </div>
    </div>)}
  </section>;
}

export default function AdminOverview({navigate}) {
  const owner = useAdminUser().role === 'admin';
  const [days,setDays] = useState(7);
  const [revision,setRevision] = useState(0);
  const courses = useReport('/admin/cms/snapshot', revision);
  const sales = useReport(owner && '/admin/analytics?days=' + days, revision);
  const support = useReport(owner && '/admin/support?status=open&limit=1', revision);
  const readiness = useReport(owner && '/admin/readiness', revision);
  const shortcuts = owner ? [
    [Users, '查学员', 'users'], [Receipt, '查订单', 'orders'], [Ticket, '生成兑换码', 'redemption-codes']
  ] : [[Files, '管理资料', 'library'], [BookOpenText, '编排课时', 'learning']];
  return <div className="studio-overview">
    <div className="admin-page-head">
      <h1>{owner ? '经营概览' : '内容概览'}</h1>
      <div className="overview-toolbar">
        {owner && <select aria-label="经营数据统计周期" value={days} onChange={e => setDays(Number(e.target.value))}>
          {[7,30,90].map(n => <option key={n} value={n}>近 {n} 天</option>)}
        </select>}
        <button onClick={() => setRevision(n => n + 1)}><ArrowsClockwise size={17}/>刷新</button>
      </div>
    </div>
    <div className="overview-shortcuts" role="group" aria-label="常用操作">
      {[...shortcuts, [Chats,'写文章','community?focus=article']].map(([Icon, label, path]) =>
        <button key={path} onClick={() => navigate('/admin/' + path)}><Icon size={18}/>{label}</button>)}
    </div>
    {owner && <div className="overview-grid">
      <Sales report={sales} navigate={navigate}/>
      <Operations support={support} readiness={readiness} navigate={navigate}/>
    </div>}
    <Courses report={courses} navigate={navigate} owner={owner}/>
  </div>;
}
