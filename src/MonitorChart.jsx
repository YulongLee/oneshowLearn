import {useEffect, useId, useMemo, useRef, useState} from 'react';
import {ceiling, sampleIndex, trace} from './monitor-chart.js';
import './monitor-chart.css';

const height = 208, top = 14, base = 170;
const pad = n => String(n).padStart(2, '0');

function stamp(at, detail, bucketSeconds) {
  const d = new Date(at);
  const day = pad(d.getMonth() + 1) + '/' + pad(d.getDate());
  const time = pad(d.getHours()) + ':' + pad(d.getMinutes());
  if (!detail) return bucketSeconds >= 1800 ? day : time;
  return day + ' ' + time + (bucketSeconds < 60 ? ':' + pad(d.getSeconds()) : '');
}

export function MonitorChart({title, points, series, format, max, bucketSeconds}) {
  const plot = useRef(null);
  const gradient = useId();
  const [width, setWidth] = useState(400);
  const [cursor, setCursor] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setWidth(Math.round(entry.contentRect.width));
    });
    observer.observe(plot.current);
    return () => observer.disconnect();
  }, []);

  const last = points.length - 1;
  const right = width - 6;
  const {left, ticks, paths, newest, x, y} = useMemo(() => {
    const limit = ceiling(points, series, max);
    const ticks = Array.from({length: 5}, (_, i) => String(format((4 - i) * limit / 4)));
    const left = 12 + Math.max(...ticks.map(t => t.replace(/[^\x00-\x7f]/g, 'xx').length)) * 7;
    // Integer-only units can round adjacent marks to the same value at low traffic.
    const shown = new Set();
    for (const i of [0, 4, 2, 1, 3]) {
      if (shown.has(ticks[i])) ticks[i] = '';
      else shown.add(ticks[i]);
    }
    const x = i => last ? left + (right - left) * i / last : right;
    const y = value => base - (base - top) * value / limit;
    const newest = points.findLastIndex(p => series.some(s => Number.isFinite(p[s.key])));
    const paths = series.map(s => ({...s, ...trace(points, s.key, x, y, base)}));
    return {left, ticks, paths, newest, x, y};
  }, [points, series, format, max, right, last]);

  if (newest < 0) return (
    <div ref={plot} className="monitor-plot" role="img" aria-label={title + '，暂无采样数据'}>
      <div className="monitor-plot-empty">暂无采样数据</div>
    </div>
  );

  const index = Math.min(cursor ?? newest, last);
  const current = points[index];
  const time = stamp(current.at, true, bucketSeconds);
  const readings = series.map(s => ({...s, text: Number.isFinite(current[s.key]) ? format(current[s.key]) : '无数据'}));
  const steps = Math.max(1, Math.min(7, last, Math.floor((right - left) / 70)));
  const marks = last ? Array.from({length: steps + 1}, (_, i) => Math.round(last * i / steps)) : [0];

  function inspect(event) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const offset = (event.clientX - bounds.left) * width / bounds.width;
    setCursor(sampleIndex((offset - left) / (right - left), points.length));
  }
  function move(event) {
    const keys = {ArrowLeft: index - 1, ArrowDown: index - 1, ArrowRight: index + 1, ArrowUp: index + 1, Home: 0, End: last};
    if (event.key === 'Escape') return setCursor(null);
    if (!Object.hasOwn(keys, event.key)) return;
    event.preventDefault();
    setCursor(Math.max(0, Math.min(last, keys[event.key])));
  }

  return <div className="monitor-plot" ref={plot} role="slider" tabIndex={0}
    aria-label={title + '，使用左右方向键查看采样数据'} aria-valuemin={0}
    aria-valuemax={last} aria-valuenow={index}
    aria-valuetext={[time, ...readings.map(s => s.label + ' ' + s.text)].join('，')}
    onPointerMove={inspect} onPointerDown={inspect}
    onPointerLeave={e => { if (e.pointerType !== 'touch') setCursor(null); }}
    onPointerCancel={() => setCursor(null)} onBlur={() => setCursor(null)}
    onFocus={e => { if (e.currentTarget.matches(':focus-visible')) setCursor(newest); }}
    onKeyDown={move}>
    <svg viewBox={'0 0 ' + width + ' ' + height} height={height} width="100%" aria-hidden="true">
      <defs>{paths.map((s, i) => <linearGradient key={s.key} id={gradient + i}
        x1="0" x2="0" y1={top} y2={base} gradientUnits="userSpaceOnUse">
        <stop stopColor={s.color} stopOpacity=".18"/>
        <stop offset="1" stopColor={s.color} stopOpacity=".02"/>
      </linearGradient>)}</defs>
      {ticks.map((label, i) => <g key={i} transform={'translate(0 ' + (top + (base - top) * i / 4) + ')'}>
        <line x1={left} x2={right} stroke="#e6e9f1" strokeDasharray={i === 4 ? undefined : '4 4'}/>
        <text x={left - 10} y="4" textAnchor="end">{label}</text>
      </g>)}
      {marks.map(i => <text key={i} x={x(i)} y={base + 25} textAnchor={i === last ? 'end' : i === 0 ? 'start' : 'middle'}>
        {stamp(points[i].at, false, bucketSeconds)}
      </text>)}
      {paths.map((s, i) => <path key={s.key} fill={'url(#' + gradient + i + ')'} d={s.area}/>)}
      {paths.map(s => <g key={s.key}>
        <path d={s.line} fill="none" stroke={s.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/>
        {s.dots.map(p => <circle key={p.x} cx={p.x} cy={p.y} r="3.5" fill={s.color} stroke="white" strokeWidth="1.5"/>)}
      </g>)}
      {cursor !== null && <g>
        <line x1={x(index)} x2={x(index)} y1={top} y2={base} stroke="#8a91a6" strokeDasharray="4 3"/>
        {series.map(s => Number.isFinite(current[s.key]) && <circle key={s.key} cx={x(index)}
          cy={y(current[s.key])} r="4.5" fill={s.color} stroke="white" strokeWidth="2"/>)}
      </g>}
    </svg>
    {cursor !== null && <div className="monitor-plot-tip" aria-hidden="true" style={
      x(index) < width / 2 ? {left: Math.max(4, Math.min(x(index) + 10, width - 194))}
        : {right: Math.max(4, Math.min(width - x(index) + 10, width - 194))}
    }>
      <div>{time}</div>
      {readings.map(s => <div key={s.key}>
        <i style={{background: s.color}}/>{s.label}<b>{s.text}</b>
      </div>)}
    </div>}
  </div>;
}
