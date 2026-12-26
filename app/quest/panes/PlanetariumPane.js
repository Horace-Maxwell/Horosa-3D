// 天文馆:桌面版的天文馆页原样挂载(时间、地点、播放、图层、找天体都在它自己的界面上)。
// 进沉浸时把这一页的引擎与操作经桥(skyBridge.js)交给 xr/skyTarget:头显里看的、调的与平面上是同一片天。
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import { message } from 'antd';
import { loadedPage } from '../../components/planetarium/sky/warm';
import { timeAt } from '../../components/planetarium/sky/observer';
import { fieldsAtMoment } from '../stubs/skyMoment';
import { L, getLang } from '../questI18n';
import { EMPTY_DESK, QuestDesk } from '../questDesk';
import { retrying } from '../xrLoading';
import { contextOf, loseContextOf, releaseWhenDetached } from '../xr/releaseGl';
import { useShownFields } from './shownFields';
import { createSkyBridge, skySurface } from './skyBridge';

export { preload, keepStocked } from './skyFirst';      // 页面脚本取到时顺手把平面画布换成会让出显存的那一种(见 xr/sky/flatSky.js)
export { XR_LAYER_GROUPS, XR_MAG_STEPS, layerGroups, magItems, playItems, presetItems } from './skyPanel';

const RETRY_MAX = 2;       // 星历没取到:自己再要两回,还不行才算画不出来
const RETRY_MS = 300;
export const loadSkyXR = ()=>retrying(()=>import(/* webpackChunkName: "quest-xr-sky" */ '../xr/skyTarget'));

function PlanetariumPane({ height, fields, desk = EMPTY_DESK, onCast }, ref){
	const bridge = useMemo(()=>createSkyBridge({ say: (text)=>message.info({ content: text, key: 'quest-sky' }) }), []);
	const retries = useRef(0);
	const retriedAt = useRef(0);
	const lang = getLang();
	const { profile } = desk;
	const chart = useRef(fields);
	chart.current = fields;

	const shownFields = useShownFields(fields, profile);
	const spoken = useRef(lang), restore = useRef(null);
	if(spoken.current !== lang){
		spoken.current = lang;
		restore.current = bridge.hold();
	}
	useEffect(()=>{
		if(!restore.current){ return undefined; }
		const back = restore.current;
		restore.current = null;
		const t = setTimeout(back, 0);      // 等页面自己那一跳落定
		return ()=>clearTimeout(t);
	}, [lang]);

	// 换模块时:布局清理先于页面自己的收尾,在这里就说好这张画布要走了,新模块当场能接过它的显卡上下文(见 xr/releaseGl.js)
	useLayoutEffect(()=>()=>{
		const e = bridge.current && bridge.current.engine;
		if(e){ releaseWhenDetached(e.canvas, ()=>loseContextOf(contextOf(e.canvas))); }
	}, [bridge]);

	// 页面只派发一件事:把此刻这片天起成一盘
	const dispatch = useCallback((action)=>{
		if(onCast && action && action.type === 'astro/nowChart' && action.payload && action.payload.fields){ onCast(action.payload.fields); }
	}, [onCast]);

	// 正看着的这一刻、这个地点起成一盘要的那份字段(同平面页的「化成盘」)。null = 看的就是当前命盘那一刻,盘已经有了;undefined = 天还没画好
	const cast = useCallback(()=>{
		const page = bridge.current;
		if(!page || !page.engine || page.engine.jd === null || !page.place){ return undefined; }
		if(page.atHome() && !page.away && !page.moment){ return null; }
		const { lat, lon, name } = page.place;
		return fieldsAtMoment(chart.current, { time: timeAt(page.engine.jd, page.base), lat, lon, place: name });
	}, [bridge]);

	// 头显里「化成平面盘」要的:看的就是当前命盘那一刻,就用命盘自己的那份
	bridge.flatFields = ()=>{ const f = cast(); return f === null ? chart.current : f; };

	// 换走了留着没拆的那一套(见 xr/keep.js)
	const hold = useRef(null);
	const drop = ()=>{ const h = hold.current; hold.current = null; if(h){ h.stay.drop(); } };
	useLayoutEffect(()=>drop, []);

	useImperativeHandle(ref, ()=>({
		isReady(){
			const page = bridge.current;
			let ok = !!(page && page.engine && page.ready && page.status === 'ready');
			// 停着的那一套:页面已经跟到此刻的命盘、那一刻的星历也到手了才叫(页面记着的「好了没有」要晚一拍)
			if(ok && hold.current){ ok = page.atHome() && !!page.engine.store.find(page.engine.jd); }
			if(ok){ retries.current = 0; }
			return ok;
		},
		// 星表、画布出错,或星历怎么也取不到:画不出来了,应用不再等它
		loadFailed(){
			const page = bridge.current;
			if(!page || page.broken || page.status !== 'failed'){ return !!(page && page.broken); }
			if(Date.now() - retriedAt.current < RETRY_MS){ return false; }      // 应用问得勤(五十毫秒一回):给上一次重取一点时间
			if(retries.current >= RETRY_MAX){ return true; }
			retriedAt.current = Date.now();
			retries.current += 1;
			page.engine.retry();
			return false;
		},
		kept: ()=>!!hold.current && hold.current.stay.ok(),
		dropKept: drop,
		xrSurface: ()=>{ const s = skySurface(bridge); return s ? Object.assign(s, { cast }) : s; },
		async enterXR(opts){
			const { enterSkyXR } = await loadSkyXR();
			const page = bridge.current;
			if(!page || !page.engine || !page.ready){
				throw new Error(L('天文馆还没画好', 'the planetarium isn’t ready yet'));
			}
			// 平面窗口可能一帧都还没画过(一打开就在头显里):这一刻的天象先算好
			page.engine.lookUp();
			page.engine.tick(true);
			const onEnd = opts && opts.onEnd, mine = { ...(opts || {}), onEnd: (...a)=>{ if(!hold.current || !hold.current.stay.resting){ bridge.sky = null; } if(onEnd){ onEnd(...a); } } };
			if(hold.current && !hold.current.stay.ok()){ drop(); }
			try{
				return await (hold.current ? hold.current.enter(mine) : enterSkyXR(bridge, mine, hold));
			}catch(e){
				bridge.sky = null;
				throw e;
			}
		},
	}), [bridge, cast]);

	const Page = (loadedPage() || {}).default;       // preload 已取到
	return (
		<div className="quest-pane quest-pane-planetarium" style={{ height }}>
			<QuestDesk.Provider value={desk}>
				{Page ? <Page fields={shownFields} active bridge={bridge} dispatch={dispatch} /> : null}
			</QuestDesk.Provider>
		</div>
	);
}

export default forwardRef(PlanetariumPane);
