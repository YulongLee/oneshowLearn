import { useEffect, useRef, useState } from 'react';
import { api, money } from './api.js';
import { useAdminUser } from './admin-session.js';
import { useLocationSearch } from './useLocationSearch.js';
import { AdminRefundRecord } from './AdminRefundRecord.jsx';
import './functional-hardening.css';
import './admin-transactions.css';

const statuses = { paid: '已支付', pending: '待支付', refunded: '已退款', cancelled: '已关闭' };
const providers = { wechat: '微信支付', alipay: '支付宝' };
const pageSize = 20;

export function AdminOrders() {
  const owner = useAdminUser()?.role === 'admin';
  const { search } = useLocationSearch();
  const orderNo = (new URLSearchParams(search).get('q') || '').trim().slice(0, 120);
  const [q, setQ] = useState(orderNo);
  const [offset, setOffset] = useState(0);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const listKey = JSON.stringify([offset, q, revision]);
  const data = result?.key === listKey ? result.data : null;
  const [refund, setRefund] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const refundPanel = useRef(null);
  const reload = () => setRevision(n => n + 1);
  const locked = busy || Boolean(refund);
  const changeSearch = value => {
    setQ(value); setOffset(0); setNotice('');
  };

  useEffect(() => { changeSearch(orderNo); }, [orderNo]);
  useEffect(() => {
    let active = true;
    setError('');
    const timer = setTimeout(async () => {
      try {
        const orders = await api(`/admin/orders?offset=${offset}&q=${encodeURIComponent(q.trim())}`);
        if (active) setResult({key:listKey, data:orders});
      } catch (e) {
        if (active) setError(e.message);
      }
    }, 200);
    return () => { active = false; clearTimeout(timer); };
  }, [offset, q, listKey]);
  useEffect(() => {
    if (refund) refundPanel.current?.focus();
  }, [refund]);

  const paid = async order => {
    if (!owner || locked || order.online_provider || order.status !== 'pending') return;
    if (!window.confirm(`确认线下收款 ${money(order.amount_cents)}？\n订单：${order.order_no}\n账号 #${order.user_id} · ${order.name}\n商品：${order.item_titles}\n仅在已核实实际到账后确认。此操作将开通课程权限。`)) return;
    setBusy(true); setError(''); setNotice('');
    try {
      await api(`/admin/orders/${order.id}/mark-paid`, { method: 'POST' });
      setNotice(`订单 ${order.order_no} 已确认线下收款。`); reload();
    } catch (e) {
      setError(e.message);
    } finally { setBusy(false); }
  };

  return <div className="tx-page">
    <div className="admin-page-head">
      <div><h1>订单管理</h1><p>{owner ? '在线订单由支付平台核验。线下收款和外部退款结果需人工确认。' : '只读查看订单状态，收款与退款登记由管理员处理。'}</p></div>
      <button disabled={locked} onClick={reload}>刷新</button>
    </div>
    <section className="admin-panel">
      <div className="tx-toolbar">
        <label>查找订单号<input type="search" value={q} maxLength={120} placeholder="输入完整或部分订单号" disabled={locked} onChange={e => changeSearch(e.target.value)} /></label>
        {q && <button disabled={locked} onClick={() => changeSearch('')}>清空搜索</button>}
      </div>
      {notice && <p role="status" className="admin-success">{notice}</p>}
      {error && <p role="alert" className="admin-error">{error} <button onClick={reload}>重试</button></p>}
      {!data && !error && <p role="status">正在读取订单…</p>}
      {data && <>
        {data.items.length ? <table className="tx-table orders">
          <thead><tr><th>订单 / 下单时间</th><th>用户</th><th>商品</th><th>金额 / 渠道</th><th>状态</th>{owner && <th>操作</th>}</tr></thead>
          <tbody>{data.items.map(o => <tr key={o.id}>
            <td data-label="订单"><strong>{o.order_no}</strong><small>{o.created_at}</small></td>
            <td data-label="用户">{owner ? <>{o.name}<small>{o.email || `账号 #${o.user_id}`}</small></> : `账号 #${o.user_id}`}</td>
            <td data-label="商品">{o.item_titles}</td>
            <td data-label="金额 / 渠道"><strong>{money(o.amount_cents)}</strong><small>{o.online_provider ? providers[o.online_provider] || '在线支付' : '线下收款'}</small></td>
            <td data-label="状态"><span className={`tx-status ${o.status}`}>{statuses[o.status] || o.status}</span></td>
            {owner && <td data-label="操作">
              {!o.online_provider && o.status === 'pending' ? <button disabled={locked} onClick={() => paid(o)}>确认线下收款</button>
                : ['paid', 'refunded'].includes(o.status) ? <button disabled={locked} onClick={() => setRefund(o.id)}>退款登记 / 记录</button>
                : <small>{o.status === 'pending' ? '等待平台核验' : '—'}</small>}
            </td>}
          </tr>)}</tbody>
        </table> : <p className="tx-empty">{q ? '没有匹配订单。请核对订单号。' : '暂无订单。'}</p>}
        <nav className="tx-pager" aria-label="管理订单分页">
          <span>{data.total} 笔 · 第 {Math.floor(offset / pageSize) + 1} 页</span>
          <button disabled={!offset || locked} onClick={() => setOffset(offset - pageSize)}>上一页</button>
          <button disabled={offset + pageSize >= data.total || locked} onClick={() => setOffset(offset + pageSize)}>下一页</button>
        </nav>
      </>}
    </section>
    {owner && refund && <div tabIndex={-1} ref={refundPanel} className="tx-refund">
      <AdminRefundRecord key={refund} orderId={refund} close={() => setRefund(null)} onSaved={reload} />
    </div>}
  </div>;
}
