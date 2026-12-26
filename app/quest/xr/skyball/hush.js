// 浑天仪在平面上的那张画布:人已经在头显里、正换到 3D 星盘时没人看得见它,桌面版却照样把它画出来、把当天的升落一口气算完、把几百个星名量一遍 ——
// 全在加载画面后面占着主线程。这里让它先歇着:只停「画」与「往界面上报」,命盘、星历、设置照常进来(引擎的 sky、now 照样是准的)。
// 两种收场:头显里的钟接手(takeOver,见 clock.js);没进成、会话没了 —— 自己发现,放回原样,补报、补画。
import { shadowMethods } from '../xrSupport';

export const TOLD = ['set', 'data', 'pick', 'view', 'tick'];      // 补报的次序
const CHECK_MS = 400;                                              // 隔多久看一眼会话还在不在
const resting = new WeakMap();                                     // 引擎 → { undo, told, timer }
const driven = new WeakSet();                                      // 正由头显的钟推着的:不再插手
const inVR = ()=>{ const p = typeof window !== 'undefined' ? window.__horosaGlPool : null; return !!(p && typeof p.live === 'function' && p.live()); };
const nothing = ()=>{};

// 排着的都撤掉
export function quiet(e){
	if(e.raf && typeof cancelAnimationFrame === 'function'){ cancelAnimationFrame(e.raf); }
	e.raf = 0;
	[e.slow, e.turnTimer, e.warm, e.dayTimer].forEach((t)=>clearTimeout(t));
	e.dayFor = null; e.last = 0; e.toTell = null; e.ghost = null;
}

/** 歇着。已经歇着、正由头显推着、不在头显里:什么都不做。返回歇没歇 */
export function hush(engine, live = inVR){
	const e = engine;
	if(!e || !e.alive || typeof e.wantDay !== 'function' || driven.has(e)){ return false; }
	if(resting.has(e)){ return true; }
	if(!live()){ return false; }
	quiet(e);
	const told = new Set();
	const undo = shadowMethods(e, {
		paint: nothing, frame: nothing, fade: nothing, warmWords: nothing, drain: nothing, pass: nothing,
		// 不排下一帧:排上的那一帧要等 frame 自己清掉记号,而 frame 正歇着 —— 记号就再也清不掉了
		invalidate: nothing,
		tick: ()=>{ told.add('tick'); },
		wantDay: (from)=>{ const d = e.day; return d && d.sky === e.sky && Math.abs(d.from - from) < 1e-6 ? d.table : null; },
		emit: (type)=>{ told.add(type); },
	});
	const look = ()=>{
		const r = resting.get(e);
		if(!r){ return; }
		if(!e.alive){ resting.delete(e); undo(); return; }
		if(live()){ r.timer = setTimeout(look, CHECK_MS); return; }
		wake(e);
	};
	resting.set(e, { undo, told, timer: setTimeout(look, CHECK_MS) });
	return true;
}

function rise(e){
	const r = resting.get(e);
	if(!r){ return null; }
	resting.delete(e); clearTimeout(r.timer); r.undo();
	return r.told;
}

/** 放回原样:歇着时有过的动静补报一遍,画布补画 */
export function wake(e){
	const told = rise(e);
	if(!told || !e.alive){ return; }
	e.last = 0;
	if(e.field){ e.warmWords(); }
	TOLD.forEach((t)=>{ if(told.has(t) || t === 'tick'){ e.emit(t); } });
	e.resize(); e.invalidate();
}

/** 头显里的钟接手:先放回原样(不补报、不补画),歇着时有过哪几类动静交给它,退出时由它一起补 */
export function takeOver(e){ const told = rise(e); driven.add(e); return told || new Set(); }
export function giveBack(e){ driven.delete(e); }
