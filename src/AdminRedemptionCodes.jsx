import { useEffect, useRef, useState } from 'react';
import { Copy, Key, Prohibit } from '@phosphor-icons/react';
import { api, money } from './api.js';
import './admin-cms.css';
import './admin-transactions.css';

const statusLabel = { active: '未使用', used: '已使用', revoked: '已失效', expired: '已过期' };
const pageSize = 30;
const time = value => new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z').toLocaleString('zh-CN');

function GeneratedBatch({ batch, copied, onCopy }) {
  const codes = useRef(null);
  const [failed, setFailed] = useState(false);
  const copyAll = async () => {
    setFailed(false);
    try {
      await navigator.clipboard.writeText(batch.codes.join('\n'));
    } catch {
      codes.current?.select();
      try {
        if (!document.execCommand('copy')) return setFailed(true);
      } catch { return setFailed(true); }
    }
    onCopy();
  };
  return <section className="admin-panel redemption-generated">
    <div className="admin-section-title">
      <div><h2>本批兑换码 · {batch.count} 个</h2>
        <p>{batch.product.title} · 批次 {batch.batchId} · {batch.expiresAt ? `有效至 ${time(batch.expiresAt)}` : '长期有效'}</p>
      </div>
      <button type="button" onClick={copyAll}><Copy size={16} /> {copied && !failed ? '已复制' : '复制全部'}</button>
    </div>
    <p className="redemption-warning" role="status">明文仅在本次展示，请立即复制保存。离开页面或生成下一批后无法再次查看。</p>
    {failed && <p role="alert" className="admin-error">复制失败，请选中下方兑换码手动复制。</p>}
    <textarea ref={codes} readOnly aria-label="本批完整兑换码" rows={Math.min(8, batch.count + 1)} value={batch.codes.join('\n')} />
  </section>;
}

export function AdminRedemptionCodes() {
  const [data, setData] = useState(null);
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const [loadedKey, setLoadedKey] = useState(null);
  const [revision, setRevision] = useState(0);
  // Hide stale rows on the same render that changes page, filter or revision.
  const listKey = status + ':' + offset + ':' + revision;
  const loading = loadedKey !== listKey;
  const [loadError, setLoadError] = useState('');
  const [offer, setOffer] = useState(null);
  const [form, setForm] = useState({ productId: null, count: 10, expiresAt: '', note: '' });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [generated, setGenerated] = useState(null);
  const [copiedBatch, setCopiedBatch] = useState(null);
  const copied = Boolean(generated) && copiedBatch === generated.batchId;
  const reload = () => setRevision(n => n + 1);

  useEffect(() => {
    let active = true;
    setOffer(null);
    api('/commerce/offer').then(result => {
      if (active) setOffer(result);
    }).catch(() => { if (active) setOffer({ unavailable: true }); });
    return () => { active = false; };
  }, [revision]);

  useEffect(() => {
    let active = true;
    setLoadError('');
    api(`/admin/redemption-codes?status=${status}&offset=${offset}&limit=${pageSize}`).then(next => {
      if (!active) return;
      if (offset && offset >= next.total) {
        setOffset(Math.max(0, Math.ceil(next.total / pageSize) - 1) * pageSize);
        return;
      }
      setData(next);
    }).catch(e => { if (active) setLoadError(e.message); })
      .finally(() => { if (active) setLoadedKey(listKey); });
    return () => { active = false; };
  }, [status, offset, listKey]);

  useEffect(() => {
    if (!busy && (!generated || copied)) return;
    const guard = event => {
      if (busy || !window.confirm('本批兑换码尚未复制，离开后将无法再次查看。确定离开？')) event.preventDefault();
    };
    const unload = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('oneshowlearn:before-navigate', guard);
    window.addEventListener('beforeunload', unload);
    return () => {
      window.removeEventListener('oneshowlearn:before-navigate', guard);
      window.removeEventListener('beforeunload', unload);
    };
  }, [busy, generated, copied]);

  const products = data?.products || [];
  const current = products.find(item => item.id === offer?.productId);
  const product = form.productId === null ? current : products.find(item => String(item.id) === form.productId);
  const locked = Boolean(busy) || loading;
  const generate = async event => {
    event.preventDefault();
    if (locked || !product || loadError) return;
    if (generated && !copied && !window.confirm('生成下一批后无法再次查看上一批明文。确认已保存？')) return;
    if (product !== current && !window.confirm(`确认生成「${product.title}」的兑换码？请核对所选课程，兑换后将按该商品开通。`)) return;
    setBusy('generate'); setError(''); setMessage('');
    try {
      const payload = { productId: product.id, count: Number(form.count), expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null, note: form.note };
      const result = await api('/admin/redemption-codes', { method: 'POST', body: JSON.stringify(payload) });
      setGenerated(result); setCopiedBatch(null);
      setStatus(''); setOffset(0); reload();
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  const revoke = async item => {
    if (locked || !window.confirm(`确认撤销「${item.productTitle}」兑换码 #${item.id}（尾号 ${item.codeLast4}）？撤销后不可恢复。`)) return;
    setBusy('revoke'); setError(''); setMessage('');
    try {
      await api(`/admin/redemption-codes/${item.id}/revoke`, { method: 'POST', body: '{}' });
      setMessage(`兑换码 #${item.id} 已撤销。`); reload();
    } catch (e) { setError(e.message); } finally { setBusy(''); }
  };

  return <div className="cms-page admin-redemption-codes tx-page">
    <div className="admin-page-head"><div><h1>课程兑换码</h1><p>一次性兑换码直接开通所选课程，不创建支付订单。</p></div>
      <button type="button" disabled={locked} onClick={reload}>刷新</button>
    </div>
    {error && <p className="admin-error" role="alert">{error}</p>}
    {message && <p className="admin-success" role="status">{message}</p>}
    <section className="admin-panel">
      <div className="admin-section-title"><h2><Key size={19} />生成兑换码</h2></div>
      <form className="redemption-form" onSubmit={generate}>
        <label>绑定课程<select required disabled={locked || !offer || !!loadError} value={product?.id ?? ''} onChange={e => setForm({ ...form, productId: e.target.value })}>
          <option value="">请选择已发布课程</option>
          {products.map(item => <option key={item.id} value={item.id}>{item.title} · {money(item.price_cents)}{item === current ? '（当前完整课程）' : ''}</option>)}
        </select></label>
        <label>生成数量<input required type="number" min="1" max="500" value={form.count} onChange={e => setForm({ ...form, count: e.target.value })} /><small>单批最多 500 个</small></label>
        <label>有效期（可选）<input type="datetime-local" value={form.expiresAt} onChange={e => setForm({ ...form, expiresAt: e.target.value })} /><small>留空表示长期有效</small></label>
        <label>批次备注（可选）<input maxLength="200" value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} placeholder="例如：合作伙伴 / 活动名称" /></label>
        <div className="cms-actions">
          <button className="admin-primary" disabled={locked || !offer || !!loadError || !product}>{busy === 'generate' ? '生成中…' : '生成兑换码'}</button>
          <span className="cms-hint">{loading || !offer ? '正在核对课程…' : loadError ? '课程列表加载失败，请重试。'
            : !products.length ? '暂无可绑定的已发布课程。'
            : product ? `将开通：${product.title}${product === current ? '（当前完整课程）' : '（请确认课程范围）'}`
            : offer.unavailable ? '暂时无法核对在售商品，请手动选择课程。' : !current ? '未匹配到在售完整课程，请手动选择。' : '请选择要开通的课程。'}</span>
        </div>
      </form>
    </section>
    {generated && <GeneratedBatch key={generated.batchId} batch={generated} copied={copied} onCopy={() => setCopiedBatch(generated.batchId)} />}
    <section className="admin-panel">
      <div className="admin-section-title">
        <div><h2>兑换码记录</h2><p>仅显示末 4 位。未使用记录中，已过期的兑换码不可兑换。</p></div>
        <select aria-label="兑换码状态" disabled={!!busy} value={status} onChange={e => { setStatus(e.target.value); setOffset(0); }}>
          <option value="">全部状态</option><option value="active">未使用</option><option value="used">已使用</option><option value="revoked">已失效</option>
        </select>
      </div>
      {loading ? <p role="status">正在加载兑换码…</p> : loadError ? <p role="alert" className="admin-error">{loadError} <button onClick={reload}>重试</button></p> : <>
        {data?.items.length ? <table className="tx-table redemption-table">
          <thead><tr><th>兑换码 / 备注</th><th>课程 / 有效期</th><th>状态</th><th>使用信息</th><th>操作</th></tr></thead>
          <tbody>{data.items.map(item => {
            const state = item.status === 'active' && Date.parse(item.expiresAt) <= Date.now() ? 'expired' : item.status;
            return <tr key={item.id}>
              <td data-label="兑换码"><strong>#{item.id} · •••• {item.codeLast4}</strong><small>{item.note || '无批次备注'}</small></td>
              <td data-label="课程">{item.productTitle}<small>{item.expiresAt ? `有效至 ${time(item.expiresAt)}` : '长期有效'}</small></td>
              <td data-label="状态"><span className={`tx-status ${state}`}>{statusLabel[state]}</span></td>
              <td data-label="使用信息">{item.usedAt ? <>{item.usedBy || '账号已删除'}<small>{time(item.usedAt)}</small></> : '—'}</td>
              <td data-label="操作">{state === 'active' ? <button type="button" disabled={locked} onClick={() => revoke(item)}><Prohibit size={16} />撤销</button> : '—'}</td>
            </tr>;
          })}</tbody>
        </table> : <p className="tx-empty">{status ? '没有符合该状态的兑换码。' : '还没有兑换码。生成后，学员可以在课程收银台兑换。'}</p>}
        <nav className="tx-pager" aria-label="兑换码分页">
          <span>{data?.total ?? 0} 个 · 第 {offset / pageSize + 1} 页</span>
          <button disabled={locked || !offset} onClick={() => setOffset(offset - pageSize)}>上一页</button>
          <button disabled={locked || offset + pageSize >= data.total} onClick={() => setOffset(offset + pageSize)}>下一页</button>
        </nav>
      </>}
    </section>
  </div>;
}
