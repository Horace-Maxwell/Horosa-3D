// 换模块的会话接力:旧会话一结束就当场申请新会话(还在扳机的宽限内)拿在手里、画加载点,新模块画好后交给引擎。
import { createSessionRelay, loadingDots, RELAY_SESSION_INIT, isRelayedSession, replayInputSources } from '../xr/sessionRelay';
import { releaseWhenDetached, releaseThreeRenderer, releaseBabylonEngine, loseContextOf } from '../xr/releaseGl';

function fakeSession(){
	const listeners = {};
	const s = {
		ended: 0,
		renderState: { baseLayer: null },
		addEventListener: (t, f)=>{ (listeners[t] = listeners[t] || []).push(f); },
		removeEventListener: (t, f)=>{ listeners[t] = (listeners[t] || []).filter((x)=>x !== f); },
		end: ()=>{ s.ended += 1; (listeners.end || []).slice().forEach((f)=>f()); return Promise.resolve(); },
		fire: (t)=>(listeners[t] || []).slice().forEach((f)=>f()),
		updateRenderState: (st)=>{ Object.assign(s.renderState, st); },
		requestReferenceSpace: ()=>Promise.resolve({}),
		requestAnimationFrame: jest.fn(()=>1),
		cancelAnimationFrame: jest.fn(),
	};
	return s;
}
function timers(){
	const list = [];
	return {
		list,
		setTimer: (f, ms)=>{ const t = { f, ms }; list.push(t); return t; },
		clearTimer: (t)=>{ const i = list.indexOf(t); if(i >= 0){ list.splice(i, 1); } },
		run: ()=>{ const t = list.shift(); if(t){ t.f(); } },
	};
}
const flush = ()=>new Promise((r)=>setTimeout(r, 0));

test('当场申请(三个模块要的功能的并集),拿着;引擎来申请时交出同一个会话、只交一次,之后转给真的 xr', async ()=>{
	const s = fakeSession();
	const xr = { requestSession: jest.fn(()=>Promise.resolve(s)) };
	const tm = timers();
	const r = createSessionRelay({ xr, doc: null, ...tm });
	const got = await r.hold();
	expect(got).toBe(s);
	expect(r.state).toBe('held');
	expect(xr.requestSession).toHaveBeenCalledWith('immersive-vr', RELAY_SESSION_INIT);
	expect(RELAY_SESSION_INIT.optionalFeatures).toEqual(expect.arrayContaining(['local-floor', 'hand-tracking']));
	expect(await r.hold()).toBe(s);           // 再 hold 不再申请
	expect(xr.requestSession).toHaveBeenCalledTimes(1);
	const fx = r.xrFor();
	expect(await fx.requestSession('immersive-vr', { optionalFeatures: ['hand-tracking'] })).toBe(s);
	expect(r.state).toBe('handed');
	expect(tm.list.length).toBe(0);           // 等待上限的定时器撤了
	const s2 = fakeSession();
	xr.requestSession.mockReturnValueOnce(Promise.resolve(s2));
	expect(await fx.requestSession('immersive-vr', {})).toBe(s2);
	r.release();                               // 交出去了:不关
	expect(s.ended).toBe(0);
});

test('没交出去:release 关掉会话;等太久(上限)自动关;用户按系统键退出 → onLost、不再交出', async ()=>{
	const a = fakeSession();
	const r1 = createSessionRelay({ xr: { requestSession: ()=>Promise.resolve(a) }, doc: null, ...timers() });
	await r1.hold();
	r1.release();
	expect(a.ended).toBe(1);
	expect(r1.state).toBe('released');

	const b = fakeSession();
	const tm = timers();
	const onTimeout = jest.fn();
	const r2 = createSessionRelay({ xr: { requestSession: ()=>Promise.resolve(b) }, doc: null, onTimeout, ...tm });
	await r2.hold();
	expect(tm.list[0].ms).toBeGreaterThanOrEqual(15000);
	tm.run();
	expect(b.ended).toBe(1);
	expect(onTimeout).toHaveBeenCalledTimes(1);   // 应用据此改弹入口

	const c = fakeSession();
	const onLost = jest.fn();
	const xr = { requestSession: jest.fn(()=>Promise.resolve(c)) };
	const r3 = createSessionRelay({ xr, doc: null, onLost, ...timers() });
	await r3.hold();
	c.fire('end');
	expect(onLost).toHaveBeenCalledTimes(1);
	expect(r3.state).toBe('lost');
	// 用户自己退出的:引擎再来申请一律拒(AbortError),不另外申请、不把人又拉进去
	await expect(r3.xrFor().requestSession('immersive-vr', {})).rejects.toMatchObject({ name: 'AbortError' });
	expect(xr.requestSession).toHaveBeenCalledTimes(1);
	await expect(r1.xrFor().requestSession('immersive-vr', {})).rejects.toMatchObject({ name: 'AbortError' });
});

test('交出去的会话记为接力来的;补发输入源变化:带上会话里已有的全部输入源(没有输入源就不发)', async ()=>{
	const s = fakeSession();
	const r = createSessionRelay({ xr: { requestSession: ()=>Promise.resolve(s) }, doc: null, ...timers() });
	await r.hold();
	expect(isRelayedSession(s)).toBe(false);
	await r.xrFor().requestSession('immersive-vr', {});
	expect(isRelayedSession(s)).toBe(true);
	expect(isRelayedSession({})).toBe(false);
	const a = { handedness: 'left' };
	const b = { handedness: 'right' };
	const got = [];
	const target = new EventTarget();
	target.inputSources = [a, b];
	target.addEventListener('inputsourceschange', (e)=>got.push(e));
	expect(replayInputSources(target)).toBe(true);
	expect(got).toHaveLength(1);
	expect(got[0].added).toEqual([a, b]);
	expect(got[0].removed).toEqual([]);
	expect(got[0].session).toBe(target);
	target.inputSources = [];
	expect(replayInputSources(target)).toBe(false);
});

test('被拒(过了宽限)= failed、不抛,引擎照常自己申请;旧会话刚结束报「还在用」就隔一下再试一次;申请途中放弃 → 拿到就关', async ()=>{
	const r1 = createSessionRelay({ xr: { requestSession: ()=>Promise.reject(Object.assign(new Error('no'), { name: 'NotAllowedError' })) }, doc: null, ...timers() });
	expect(await r1.hold()).toBeNull();
	expect(r1.state).toBe('failed');

	const s = fakeSession();
	let n = 0;
	const xr = { requestSession: jest.fn(()=>(++n === 1 ? Promise.reject(Object.assign(new Error('busy'), { name: 'InvalidStateError' })) : Promise.resolve(s))) };
	const tm = timers();
	const r2 = createSessionRelay({ xr, doc: null, ...tm });
	const p = r2.hold();
	await flush();
	expect(tm.list[0].ms).toBe(150);
	tm.run();
	expect(await p).toBe(s);
	expect(xr.requestSession).toHaveBeenCalledTimes(2);

	const late = fakeSession();
	let resolve;
	const r3 = createSessionRelay({ xr: { requestSession: ()=>new Promise((res)=>{ resolve = res; }) }, doc: null, ...timers() });
	const p3 = r3.hold();
	await flush();
	r3.release();
	resolve(late);
	expect(await p3).toBeNull();
	expect(late.ended).toBe(1);
});

test('拿着时自己往会话里画黑底 + 加载点(有图层);交出时停画,上下文晚几秒才丢(引擎换图层之前不断)', async ()=>{
	const s = fakeSession();
	const ext = { loseContext: jest.fn() };
	const gl = {
		FRAMEBUFFER: 1, SCISSOR_TEST: 2, COLOR_BUFFER_BIT: 4,
		makeXRCompatible: ()=>Promise.resolve(),
		getExtension: ()=>ext,
		bindFramebuffer: jest.fn(), enable: jest.fn(), disable: jest.fn(), clearColor: jest.fn(), clear: jest.fn(), scissor: jest.fn(),
	};
	const doc = { createElement: ()=>({ getContext: ()=>gl }) };
	function Layer(sess, g){ this.framebuffer = 'fb'; this.framebufferWidth = 2000; this.framebufferHeight = 1000; this.getViewport = (v)=>v.vp; }
	const tm = timers();
	const r = createSessionRelay({ xr: { requestSession: ()=>Promise.resolve(s) }, doc, Layer, ...tm });
	await r.hold();
	await flush();
	expect(s.renderState.baseLayer).toBeInstanceOf(Layer);
	const frame = s.requestAnimationFrame.mock.calls[0][0];
	const views = [{ vp: { x: 0, y: 0, width: 1000, height: 1000 } }, { vp: { x: 1000, y: 0, width: 1000, height: 1000 } }];
	frame(500, { getViewerPose: ()=>({ views }) });
	expect(gl.clear).toHaveBeenCalledTimes(1 + 6);      // 全屏清黑 + 两眼各三个点
	expect(gl.scissor.mock.calls.every(([x])=>x > 400 && x < 1600)).toBe(true);
	await r.xrFor().requestSession('immersive-vr', {});
	expect(s.cancelAnimationFrame).toHaveBeenCalled();
	expect(ext.loseContext).not.toHaveBeenCalled();
	const lose = tm.list.find((t)=>t.ms >= 5000);
	expect(lose).toBeTruthy();
	lose.f();
	expect(ext.loseContext).toHaveBeenCalledTimes(1);
});

test('加载点在视口中央一排三个、亮度在暗处起伏(不刺眼)', ()=>{
	const vp = { x: 100, y: 0, width: 1000, height: 1200 };
	const ds = loadingDots(0, vp);
	expect(ds).toHaveLength(3);
	expect(ds[0].x).toBeLessThan(ds[1].x);
	expect(Math.abs(ds[1].x + ds[1].w / 2 - 600)).toBeLessThanOrEqual(1);
	for(let t = 0; t < 3000; t += 97){
		loadingDots(t, vp).forEach((d)=>{ expect(d.level).toBeGreaterThanOrEqual(0.1); expect(d.level).toBeLessThanOrEqual(0.36); });
	}
});

describe('换模块时交还旧模块的显卡上下文', ()=>{
	test('画布离开页面才丢;还在页面上就不动(最多等一阵);撤销后不再丢', ()=>{
		const tm = timers();
		const canvas = { isConnected: true };
		const lose = jest.fn();
		releaseWhenDetached(canvas, lose, tm);
		tm.run();
		expect(lose).not.toHaveBeenCalled();
		canvas.isConnected = false;
		tm.run();
		expect(lose).toHaveBeenCalledTimes(1);
		const tm2 = timers();
		const lose2 = jest.fn();
		const c2 = { isConnected: true };
		releaseWhenDetached(c2, lose2, { ...tm2, maxTries: 3 });
		for(let i = 0; i < 10; i++){ tm2.run(); }
		expect(lose2).not.toHaveBeenCalled();
		expect(tm2.list.length).toBe(0);
		const tm3 = timers();
		const lose3 = jest.fn();
		const undo = releaseWhenDetached({ isConnected: false }, lose3, tm3);
		undo();
		tm3.run();
		expect(lose3).not.toHaveBeenCalled();
	});
	test('three 用 forceContextLoss;Babylon 用 WEBGL_lose_context(已丢的不再丢)', ()=>{
		const tm = timers();
		const renderer = { domElement: { isConnected: false }, forceContextLoss: jest.fn() };
		releaseThreeRenderer(renderer, tm);
		tm.run();
		expect(renderer.forceContextLoss).toHaveBeenCalledTimes(1);
		const ext = { loseContext: jest.fn() };
		const gl = { getExtension: ()=>ext, isContextLost: ()=>false };
		const engine = { getRenderingCanvas: ()=>({ isConnected: false }), _gl: gl };
		releaseBabylonEngine(engine, tm);
		tm.run();
		expect(ext.loseContext).toHaveBeenCalledTimes(1);
		expect(loseContextOf({ getExtension: ()=>ext, isContextLost: ()=>true })).toBe(false);
	});
});
