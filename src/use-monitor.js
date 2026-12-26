import {useEffect, useRef, useState} from 'react';
import {api} from './api.js';

export function useMonitor(range, auto) {
  const [state,setState] = useState({loading:true});
  const refresh = useRef(null);
  useEffect(() => {
    let current, last, denied = false;
    async function read(manual = false) {
      if (current || document.hidden || (denied && !manual)) return;
      const controller = new AbortController();
      current = controller;
      setState(previous => ({...previous,loading:true}));
      const timeout = setTimeout(() => controller.abort(),10000);
      try {
        const headers = last?.revision ? {'X-Monitor-Revision':last.revision} : {};
        const data = await api('/admin/monitoring?range=' + range, {headers,signal:controller.signal,cache:'no-store'});
        if (current !== controller) return;
        if (data.range !== range || !Number.isFinite(data.now)) throw Error();
        if (data.unchanged && last && data.revision === last.revision) last = {...last,now:data.now};
        else if (Array.isArray(data.points)) last = data;
        else throw Error();
        denied = false;
        setState({data:last,loading:false});
      } catch (error) {
        if (current !== controller) return;
        denied = error.status === 401 || error.status === 403;
        if (denied) last = null;
        setState({data:last,loading:false,error:denied
          ? '当前账号无法查看监控，请确认管理员登录状态。'
          : '监控数据更新失败，请重新刷新。'});
      } finally {
        clearTimeout(timeout);
        if (current === controller) current = null;
      }
    }
    refresh.current = read;
    const firstVisible = () => {
      if (!document.hidden) {
        document.removeEventListener('visibilitychange',firstVisible);
        void read();
      }
    };
    if (document.hidden) document.addEventListener('visibilitychange',firstVisible);
    void read();
    return () => {
      document.removeEventListener('visibilitychange',firstVisible);
      current?.abort();
      current = null;
      refresh.current = null;
    };
  },[range]);

  useEffect(() => {
    if (!auto) return;
    const tick = () => refresh.current?.();
    const timer = setInterval(tick,15000);
    document.addEventListener('visibilitychange',tick);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange',tick);
    };
  },[auto]);

  return {...state,data:state.data?.range === range ? state.data : null,
    reload:()=>refresh.current?.(true)};
}
