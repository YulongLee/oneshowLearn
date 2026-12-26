import {BrandIdentity} from './BrandIdentity.jsx';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  ArrowSquareOut, BookOpenText, CaretDown, CaretRight, Folders, GearSix, House,
  List, MagnifyingGlass, Receipt, Robot, SignOut, Users, X
} from '@phosphor-icons/react';
import {api, setToken} from './api.js';
import {AuthPage} from './Auth.jsx';
import {canManage} from './platforms.js';
import {prepareNavigation} from './navigation-save.js';
import {AdminSession} from './admin-session.js';
import {monitorRoute} from './admin-origin.js';
import './admin.css';
import './admin-studio.css';
export {AdminUsers, AdminEmail, AdminAccountAudit} from './AccountAdmin.jsx';
export {AdminOrders} from './AdminOrders.jsx';

// One catalogue for navigation, search, page location and editor visibility.
// Private pages are owner-only unless explicitly shared with content editors.
const home = ["/admin", "经营概览", true, "首页 内容运营"];
const account = ["/admin/account", "账号安全", true, "密码"];
const sections = [
  ['教学管理', BookOpenText, [
    ["/admin/catalog", "课程管理", true, "课程与路径 上架"],
    ["/admin/content", "章节与资料", true, "课程资料 目录"],
    ["/admin/learning", "课时与编排", true, "课时与项目编排 视频 课件 PPT 试看"],
    ["/admin/projects", "实战项目", true, "实战项目管理"],
    ["/admin/opc", "学习阶段", true, "AI OPC 编排 五个阶段"],
    ["/admin/certificates", "结业证书", false, "课程结业证书 发证"],
  ]],
  ['学员服务', Users, [
    ["/admin/users", "用户管理", false, "学员 权益 账号"],
    ["/admin/support", "售后申请", false, "工单 回复"],
  ]],
  ['交易管理', Receipt, [
    ["/admin/orders", "订单管理", true, "收款 退款登记"],
    ["/admin/redemption-codes", "课程兑换码", false, "激活码"],
    ["/admin/payments", "支付与定价", false, "商品 价格 微信 支付宝 查单"],
    ["/admin/service", "购买与服务说明", false, "协议 隐私 售后政策"],
    ["/admin/analytics", "经营分析", false, "经营与体验监测 数据 收入 转化"],
  ]],
  ['内容运营', Folders, [
    ["/admin/community", "社区与会员群", true, "官方社区内容 文章 学习指南 群码 微信群"],
    ["/admin/library", "统一资料库", true, "资源中心 模板 Prompt"],
    ["/admin/assets", "附件库", true, "素材 上传 课件"],
    ["/admin/pages", "页面配置", true, "官网 首页 工作台"],
  ]],
  ['AI 管理', Robot, [
    ["/admin/ai", "AI 导师配置", false, "AI 配置 用量 模型"],
    ["/admin/parsing", "资料自动解析", false, "文档 MinerU 知识库"],
  ]],
  ['系统设置', GearSix, [
    [monitorRoute, "服务器监控", false, "服务状态 主机 性能 曲线 CPU 内存 磁盘 网络 负载 API SQLite"],
    ["/admin/readiness", "正式交付检查", false, "健康检查 上线"],
    ["/admin/login-settings", "登录方式配置", false, "注册"],
    ["/admin/email", "邮件服务", false, "邮箱"],
    ["/admin/content-audit", "内容操作记录", true, "日志"],
    ["/admin/account-audit", "账号操作记录", false, "日志"],
  ]],
];

const compact = typeof window !== 'undefined' && window.matchMedia('(max-width: 1000px)');
function subscribeLayout(notify) {
  compact.addEventListener('change', notify);
  return () => compact.removeEventListener('change', notify);
}

function Navigation({groups, currentGroup, start, route, go, logout, signingOut, close}) {
  const [expanded, setExpanded] = useState(currentGroup || groups[0]?.[0]);
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();
  const matches = ([,label,,keywords]) => (label + ' ' + keywords).toLowerCase().includes(query);
  const results = [start, ...groups.flatMap(([name,,items]) =>
    name.toLowerCase().includes(query) ? items : items.filter(matches)), account]
    .filter(item => (item !== start && item !== account) || matches(item));
  useEffect(() => {
    setSearch('');
    if (currentGroup) setExpanded(currentGroup);
  }, [route, currentGroup]);

  function item([path, label]) {
    return <button type="button" key={path} className="studio-link"
      aria-current={route === path ? 'page' : undefined} onClick={() => go(path)}>
      {path === home[0] && <House size={18}/>} {label}
    </button>;
  }
  return <>
    <div className="studio-logo">
      <button className="admin-brand" onClick={() => go(home[0])}><BrandIdentity tagline="运营管理后台"/></button>
      {close && <button className="studio-close" onClick={close} aria-label="关闭管理导航"><X size={18}/></button>}
    </div>
    <label className="studio-search">
      <MagnifyingGlass size={18}/><input type="search" placeholder="查找功能" aria-label="查找管理功能"
        value={search} onChange={e => setSearch(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter' && query && results.length === 1) go(results[0][0]);
          if (e.key === 'Escape' && search) { e.preventDefault(); setSearch(''); }
        }}/>
    </label>
    <nav className="studio-nav" aria-label="管理导航">
      {query ? results.length ? results.map(item) : <p role="status">没有找到相关功能</p> : <>
        {item(start)}
        {groups.map(([name, Icon, items]) => {
          const open = expanded === name;
          const id = 'studio-section-' + items[0][0].slice(7);
          return <div key={name} className="studio-section">
            <button aria-expanded={open} aria-controls={id} data-current={currentGroup === name}
              onClick={()=>setExpanded(open ? '' : name)}>
              <Icon size={18}/>{name}{open ? <CaretDown size={16}/> : <CaretRight size={16}/>}
            </button>
            <div id={id} hidden={!open}>{items.map(item)}</div>
          </div>;
        })}
      </>}
    </nav>
    <button className="admin-logout" disabled={signingOut} onClick={logout}><SignOut size={18}/>{signingOut ? '正在退出…' : '退出登录'}</button>
  </>;
}

function MobileNavigation({close, ...props}) {
  const dialog = useRef(null);
  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);
  return <dialog ref={dialog} className="studio-sidebar" aria-label="管理菜单"
    onCancel={close} onClick={event => { if (event.target === dialog.current && event.clientX >= dialog.current.getBoundingClientRect().right) close(); }}>
    <Navigation {...props} close={close}/>
  </dialog>;
}

export function AdminLogin({navigate}) {
  return <AuthPage navigate={navigate} platform="admin"/>;
}

export function AdminShell({route, navigate, children}) {
  const [open, setOpen] = useState(false);
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  const [signingOut, setSigningOut] = useState(false);
  const mobile = useSyncExternalStore(subscribeLayout, () => compact.matches, () => false);
  useEffect(() => { setOpen(false); }, [mobile, route]);
  useEffect(() => {
    let active = true;
    api('/auth/me').then(({user}) => {
      if (!active) return;
      if (!canManage(user)) { navigate('/app'); return; }
      setUser(user);
    }).catch(e => {
      if (!active) return;
      if (e.status === 401) { setToken(''); navigate('/admin/login'); }
      else setError(e.message);
    });
    return () => { active = false; };
  }, []);

  async function go(path) {
    if (!signingOut && await navigate(path)) setOpen(false);
  }
  async function logout() {
    if (signingOut || !(await prepareNavigation()).ok) return;
    setSigningOut(true);
    setOpen(false);
    try { await api('/auth/logout', {method:'POST'}); }
    catch (e) {
      if (e.status !== 401) { setError(e.message); setSigningOut(false); return; }
    }
    // Remove the old workspace (including dirty-form guards) before the login return.
    setUser(null);
    setError('');
  }
  useEffect(() => {
    if (signingOut && !user) { setToken(''); navigate('/admin/login'); }
  }, [signingOut, user]);
  if (!user) return <div className="admin-state" role={error ? 'alert' : 'status'}>
    {error || (signingOut ? '正在退出…' : '正在验证管理权限…')}
    {error && <button onClick={() => window.location.reload()}>重新加载</button>}
  </div>;

  const owner = user.role === 'admin';
  const start = owner ? home : [home[0], '内容概览', true, home[3]];
  const groups = sections.map(([name, icon, items]) => [name, icon, items.filter(([, , shared]) => owner || shared)])
    .filter(([, , items]) => items.length);
  const currentGroup = groups.find(([, , items]) => items.some(([path]) => path === route))?.[0];
  const restricted = !owner && sections.some(([, , items]) => items.some(([path, , shared]) => path === route && !shared));
  const nav = {groups, currentGroup, start, route, go, logout, signingOut};

  return <AdminSession.Provider value={user}>
    <div className="admin-layout">
      {mobile ? open && <MobileNavigation {...nav} close={() => setOpen(false)}/> :
        <aside className="studio-sidebar"><Navigation {...nav}/></aside>}
      <main>
        <header className="studio-header">
          {mobile && <button onClick={() => setOpen(true)} aria-label="打开管理导航" aria-expanded={open} aria-haspopup="dialog"><List size={22}/></button>}
          <div className="studio-crumb">管理后台{currentGroup && <><CaretRight size={14}/><strong>{currentGroup}</strong></>}</div>
          <button className="admin-platform-switch" onClick={() => go('/app')} aria-label="切换到用户平台">
            <span>用户平台</span><ArrowSquareOut size={17}/>
          </button>
          <button className="studio-account" onClick={() => go(account[0])} aria-label="账号安全" title="账号安全">
            <b aria-hidden="true">{Array.from(user.name || (owner ? '管' : '编'))[0]}</b>
            <span>{user.name || '我的账号'}</span><small>{owner ? '管理员' : '编辑'}</small>
          </button>
        </header>
        <div className="admin-content">
          {error && <p className="admin-error" role="alert">{error}</p>}
          {restricted ? <section className="admin-panel"><p role="alert">仅管理员可以使用此功能。</p>
            <button className="admin-primary" onClick={() => go(home[0])}>返回内容概览</button></section> : children}
        </div>
      </main>
    </div>
  </AdminSession.Provider>;
}
