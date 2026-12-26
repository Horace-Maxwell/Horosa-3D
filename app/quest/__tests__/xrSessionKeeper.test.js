// 会话管家:整个应用只开一个沉浸会话;换模块时会话不结束,停在管家手里画加载点,新引擎接手同一个会话。
// 真机(Quest 3 浏览器 157)上沉浸启动的应用里,会话一结束系统就把整个应用关掉,所以换模块绝不能真结束会话。
import { createSessionKeeper, loadingDots, mergeSessionInit, isRelayedSession, replayInputSources, KEEP_SESSION_INIT, PARK_TIMEOUT_MS, FRAME_CRASHES, LAYER_SWEEP_MS } from '../xr/sessionKeeper';
import { XR_STALL_MS, XR_FAIL_READ_MS } from '../xrLoading';
import { releaseWhenDetached, releaseThreeRenderer, loseContextOf } from '../xr/releaseGl';

// 像浏览器的会话:监听按类型存;end() 派发结束;逐帧回调排队,tick() 跑一帧
function fakeSession(){
	const listeners = {};
	let rafSeq = 0;
	const rafs = new Map();
	const s = {
		ended: 0,
		renderState: { baseLayer: null, layers: null },
		inputSources: [],
		listeners,
		rafs,
		addEventListener(t, f){ (listeners[t] = listeners[t] || []).push(f); },
		removeEventListener(t, f){ listeners[t] = (listeners[t] || []).filter((x)=>x !== f); },
		dispatchEvent: jest.fn(),
		end(){ s.ended += 1; const ev = { type: 'end', session: s }; (listeners.end || []).slice().forEach((f)=>(typeof f === 'function' ? f(ev) : f.handleEvent(ev))); listeners.end = []; return Promise.resolve(); },
		updateRenderState(st){ Object.assign(s.renderState, st); },
		requestReferenceSpace: ()=>Promise.resolve({}),
		requestAnimationFrame(cb){ rafSeq += 1; rafs.set(rafSeq, cb); return rafSeq; },
		cancelAnimationFrame(id){ rafs.delete(id); },
		tick(t = 16){ const list = Array.from(rafs.entries()); rafs.clear(); list.forEach(([, cb])=>cb(t, { getViewerPose: ()=>null })); },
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
		runMs: (ms)=>{ const hit = list.filter((t)=>t.ms === ms); hit.forEach((t)=>{ list.splice(list.indexOf(t), 1); t.f(); }); return hit.length; },
	};
}
const flush = ()=>new Promise((r)=>setTimeout(r, 0));

async function liveKeeper(extra = {}){
	const s = fakeSession();
	const xr = { requestSession: jest.fn(()=>Promise.resolve(s)), isSessionSupported: ()=>Promise.resolve(true) };
	const tm = timers();
	const k = createSessionKeeper({ xr, doc: null, ...tm, ...extra });
	const got = await k.xr.requestSession('immersive-vr', { optionalFeatures: ['hand-tracking'], requiredFeatures: ['local-floor'] });
	return { s, xr, tm, k, got };
}

test('第一次申请走真的 xr,功能取并集(先开的模块替后开的要上);之后会话在用时别人再申请被拒,不另开', async ()=>{
	const { s, xr, k, got } = await liveKeeper();
	expect(got).toBe(s);
	expect(k.state).toBe('live');
	const init = xr.requestSession.mock.calls[0][1];
	expect(init.requiredFeatures).toEqual(['local-floor']);
	expect(init.optionalFeatures).toEqual(expect.arrayContaining(['bounded-floor', 'hand-tracking']));
	expect(init.optionalFeatures).not.toContain('local-floor');   // 必需里已有的不再重复放可选
	await expect(k.xr.requestSession('immersive-vr', {})).rejects.toMatchObject({ name: 'InvalidStateError' });
	expect(xr.requestSession).toHaveBeenCalledTimes(1);
	expect(mergeSessionInit(KEEP_SESSION_INIT, null).optionalFeatures).toEqual(KEEP_SESSION_INIT.optionalFeatures);
});

test('没 park 时 end() 照常真结束;真结束后再申请会重新开一个', async ()=>{
	const { s, xr, k } = await liveKeeper();
	const engineEnd = jest.fn();
	s.addEventListener('end', engineEnd);
	await s.end();
	expect(s.ended).toBe(1);
	expect(engineEnd).toHaveBeenCalledTimes(1);
	expect(k.state).toBe('none');
	const s2 = fakeSession();
	xr.requestSession.mockReturnValueOnce(Promise.resolve(s2));
	expect(await k.xr.requestSession('immersive-vr', {})).toBe(s2);
});

test('换模块:park 后旧引擎调 end() 不真结束 —— 旧引擎的结束监听照常收到、它剩下的监听与逐帧回调全撤掉;新引擎接手同一个会话', async ()=>{
	const { s, tm, k } = await liveKeeper();
	const oldEnd = jest.fn();
	const oldSelect = jest.fn();
	const handler = { handleEvent: jest.fn() };
	s.addEventListener('end', oldEnd, { once: true });
	s.addEventListener('end', handler);
	s.addEventListener('select', oldSelect);
	const frame = jest.fn();
	s.requestAnimationFrame(frame);
	expect(k.park()).toBe(true);
	await s.end();
	expect(s.ended).toBe(0);                       // 会话没结束
	expect(k.state).toBe('parked');
	expect(oldEnd).toHaveBeenCalledTimes(1);
	expect(oldEnd.mock.calls[0][0].type).toBe('end');
	expect(handler.handleEvent).toHaveBeenCalledTimes(1);
	expect((s.listeners.select || []).length).toBe(0);  // 旧引擎的其它监听撤掉了
	expect((s.listeners.end || []).length).toBe(1);     // 只剩管家自己盯真结束的那个
	s.tick();
	expect(frame).not.toHaveBeenCalled();          // 旧引擎排着的逐帧回调撤了
	expect(tm.list.some((t)=>t.ms === PARK_TIMEOUT_MS)).toBe(true);
	// 新引擎接手
	const got = await k.xr.requestSession('immersive-vr', { optionalFeatures: ['hand-tracking'] });
	expect(got).toBe(s);
	expect(k.state).toBe('live');
	expect(isRelayedSession(s)).toBe(true);
	expect(tm.list.some((t)=>t.ms === PARK_TIMEOUT_MS)).toBe(false);   // 等待上限撤了
	// 新租期:新引擎的监听不受上一轮影响,下次再换模块照样只撤它的
	const newSelect = jest.fn();
	s.addEventListener('select', newSelect);
	expect(k.park()).toBe(true);
	await s.end();
	expect(s.ended).toBe(0);
	expect((s.listeners.select || []).length).toBe(0);
});

test('停着时用户按系统键退出(会话真结束)→ onLost,不再交出;停太久没人接 → 真结束 + onTimeout', async ()=>{
	const onLost = jest.fn();
	const a = await liveKeeper({ onLost });
	a.k.park();
	await a.s.end();
	a.s.end();                                     // 系统结束(管家已撤掉旧引擎的,剩管家自己的)
	expect(onLost).toHaveBeenCalledTimes(1);
	expect(a.k.state).toBe('none');
	const onTimeout = jest.fn();
	const b = await liveKeeper({ onTimeout });
	b.k.park();
	await b.s.end();
	expect(b.s.ended).toBe(0);
	b.tm.runMs(PARK_TIMEOUT_MS);
	expect(PARK_TIMEOUT_MS).toBeGreaterThan(2 * XR_STALL_MS + XR_FAIL_READ_MS);   // 不抢在应用自己的兜底之前
	expect(b.s.ended).toBe(1);
	expect(onTimeout).toHaveBeenCalledTimes(1);
	expect(b.k.state).toBe('none');
});

test('unpark 撤销换模块:之后的 end() 真结束;endForReal 停着时直接结束', async ()=>{
	const a = await liveKeeper();
	a.k.park();
	a.k.unpark();
	await a.s.end();
	expect(a.s.ended).toBe(1);
	const b = await liveKeeper();
	b.k.park();
	await b.s.end();
	await b.k.endForReal();
	expect(b.s.ended).toBe(1);
	expect(b.k.state).toBe('none');
	const c = createSessionKeeper({ xr: null, doc: null, ...timers() });
	expect(c.park()).toBe(false);
	await expect(c.xr.requestSession('immersive-vr', {})).rejects.toMatchObject({ name: 'NotSupportedError' });
});

test('应用自己结束会话时说一声(系统收走的、换模块的不说)', async ()=>{
	const onLeave = jest.fn();
	const a = await liveKeeper({ onLeave });
	a.k.park();
	await a.s.end();          // 换模块:不算
	expect(onLeave).not.toHaveBeenCalled();
	await a.k.endForReal();
	expect(onLeave).toHaveBeenCalledTimes(1);
	const b = await liveKeeper({ onLeave });
	await b.s.end();          // 面板里点退出
	expect(onLeave).toHaveBeenCalledTimes(2);
});

test('停着时管家挂自己的图层画黑底 + 加载点(先试 baseLayer,开了 layers 功能被拒就改投影层);新引擎接手时停画,上下文晚几秒才丢', async ()=>{
	const calls = [];
	const ext = { loseContext: jest.fn() };
	const gl = {
		RGBA8: 0x8058, FRAMEBUFFER: 1, COLOR_BUFFER_BIT: 2, SCISSOR_TEST: 3, COLOR_ATTACHMENT0: 4, TEXTURE_2D: 5,
		makeXRCompatible: ()=>Promise.resolve(),
		bindFramebuffer: (...a)=>calls.push(['bind', ...a]),
		framebufferTexture2D: (...a)=>calls.push(['tex', ...a]),
		createFramebuffer: ()=>({ fb: 1 }),
		disable: ()=>{}, enable: ()=>{}, viewport: ()=>{},
		clearColor: (...a)=>calls.push(['color', ...a]),
		clear: ()=>calls.push(['clear']),
		scissor: (...a)=>calls.push(['scissor', ...a]),
		getExtension: ()=>ext,
	};
	const doc = { createElement: ()=>({ getContext: ()=>gl }) };
	// 1) baseLayer 可用
	{
		const Layer = function(session){ this.session = session; this.framebuffer = { fb: 'base' }; this.framebufferWidth = 200; this.framebufferHeight = 100; this.getViewport = ()=>null; };
		const { s, tm, k } = await liveKeeper({ doc, Layer, Binding: null });
		k.park();
		const p = s.end();
		await flush(); await flush();
		expect(s.renderState.baseLayer).toBeInstanceOf(Layer);
		s.tick(500);                               // 第一帧画出来 → 旧引擎才收尾
		await p;
		expect(calls.some((c)=>c[0] === 'scissor')).toBe(true);
		await k.xr.requestSession('immersive-vr', {});
		// 新引擎接手但还没换上自己的图层:管家接着画(免得中间黑半秒)
		expect(s.rafs.size).toBe(1);
		calls.length = 0;
		s.tick(600);
		expect(calls.some((c)=>c[0] === 'scissor')).toBe(true);
		// 新引擎的图层换上了:下一帧管家停画
		s.updateRenderState({ baseLayer: { engine: 1 } });
		calls.length = 0;
		s.tick(616);
		expect(calls.some((c)=>c[0] === 'scissor')).toBe(false);
		expect(s.rafs.size).toBe(0);
		expect(ext.loseContext).not.toHaveBeenCalled();
		tm.runMs(8000);
		expect(ext.loseContext).toHaveBeenCalledTimes(1);
	}
	// 1b) 新引擎一直没换上图层(起不来):管家最多再画 10 秒
	{
		ext.loseContext.mockClear();
		const Layer = function(){ this.framebuffer = {}; this.framebufferWidth = 200; this.framebufferHeight = 100; this.getViewport = ()=>null; };
		const { s, tm, k } = await liveKeeper({ doc, Layer, Binding: null });
		k.park();
		const p = s.end();
		await flush(); await flush();
		s.tick(500);
		await p;
		await k.xr.requestSession('immersive-vr', {});
		s.tick(516);
		expect(s.rafs.size).toBe(1);
		expect(tm.runMs(10000)).toBe(1);
		expect(s.rafs.size).toBe(0);
		tm.runMs(8000);
		expect(ext.loseContext).toHaveBeenCalledTimes(1);
	}
	// 2) baseLayer 被拒(会话开了 layers)→ 投影层
	{
		calls.length = 0;
		const Layer = function(){ throw Object.assign(new Error('Can\'t use baseLayer with layers feature requested'), { name: 'InvalidStateError' }); };
		const proj = { proj: 1 };
		const subs = [];
		const Binding = function(){ this.createProjectionLayer = ()=>proj; this.getViewSubImage = (l, v)=>{ subs.push(v); return { colorTexture: 't', viewport: { x: 0, y: 0, width: 100, height: 100 } }; }; };
		const { s, k } = await liveKeeper({ doc, Layer, Binding });
		// 像浏览器:交上去的图层表下一帧才生效
		let pending = null;
		s.updateRenderState = (st)=>{ pending = st; };
		const applyPending = ()=>{ if(pending){ Object.assign(s.renderState, pending); pending = null; } };
		const view = { eye: 'left' };
		const frameWithView = (t)=>{ const list = Array.from(s.rafs.entries()); s.rafs.clear(); list.forEach(([, cb])=>cb(t, { getViewerPose: ()=>({ views: [view] }) })); };
		k.park();
		const p = s.end();
		await flush(); await flush();
		expect(pending).toEqual({ layers: [proj] });
		frameWithView(500);                         // 还没生效的这一帧:不碰子图
		expect(subs).toHaveLength(0);
		applyPending();
		expect(s.renderState.layers).toEqual([proj]);
		frameWithView(516);
		expect(subs).toEqual([view]);
		expect(calls.some((c)=>c[0] === 'tex' && c[4] === 't')).toBe(true);
		await p;
		expect(k.state).toBe('parked');
	}
	// 3) 会话报了 layers 功能:不先试 baseLayer,直接投影层
	{
		const Layer = jest.fn();
		const proj = { proj: 3 };
		const Binding = function(){ this.createProjectionLayer = ()=>proj; this.getViewSubImage = ()=>null; };
		const { s, k } = await liveKeeper({ doc, Layer, Binding });
		s.enabledFeatures = ['local-floor', 'layers'];
		k.park();
		const p = s.end();
		await flush(); await flush();
		expect(Layer).not.toHaveBeenCalled();
		expect(s.renderState.layers).toEqual([proj]);
		s.tick(500);
		await p;
	}
});

test('加载画面还没起好会话就交出去了:不再把自己的图层挂上去(会把新引擎的顶掉)', async ()=>{
	let open;
	const gl = { makeXRCompatible: ()=>new Promise((r)=>{ open = r; }), getExtension: ()=>null }, Layer = jest.fn();
	const { s, tm, k } = await liveKeeper({ doc: { createElement: ()=>({ getContext: ()=>gl }) }, Layer, Binding: null });
	k.park(); const p = s.end(); await flush();
	tm.runMs(1000); await p;                              // 起得太慢:最多等一秒,旧引擎先收尾
	await k.xr.requestSession('immersive-vr', {});
	const mine = { engine: 1 }; s.updateRenderState({ baseLayer: mine });
	open(); await flush(); await flush();
	expect(Layer).not.toHaveBeenCalled(); expect(s.renderState.baseLayer).toBe(mine); expect(s.rafs.size).toBe(0);
});

test('交接时补发输入源变化:带上会话里已有的全部输入源(没有输入源就不发)', ()=>{
	const s = fakeSession();
	s.inputSources = [{ handedness: 'left' }, { handedness: 'right' }];
	expect(replayInputSources(s)).toBe(true);
	const ev = s.dispatchEvent.mock.calls[0][0];
	expect(ev.type).toBe('inputsourceschange');
	expect(ev.added).toEqual(s.inputSources);
	expect(ev.removed).toEqual([]);
	const empty = fakeSession();
	expect(replayInputSources(empty)).toBe(false);
	expect(empty.dispatchEvent).not.toHaveBeenCalled();
});

test('加载点在视口中央一排三个、亮度在暗处起伏(不刺眼)', ()=>{
	const vp = { x: 0, y: 0, width: 1000, height: 1000 };
	const dots = loadingDots(0, vp);
	expect(dots.length).toBe(3);
	expect(dots[1].x + dots[1].w / 2).toBeCloseTo(500, -1);
	expect(dots[0].y).toBe(dots[2].y);
	for(let t = 0; t < 3000; t += 137){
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
	test('three 用 forceContextLoss;没有的用 WEBGL_lose_context(已丢的不再丢)', ()=>{
		const tm = timers();
		const renderer = { domElement: { isConnected: false }, forceContextLoss: jest.fn() };
		releaseThreeRenderer(renderer, tm);
		tm.run();
		expect(renderer.forceContextLoss).toHaveBeenCalledTimes(1);
		const ext = { loseContext: jest.fn() };
		const gl = { getExtension: ()=>ext, isContextLost: ()=>false };
		releaseThreeRenderer({ domElement: { isConnected: false }, getContext: ()=>gl }, tm);
		tm.run();
		expect(ext.loseContext).toHaveBeenCalledTimes(1);
		expect(loseContextOf({ getExtension: ()=>ext, isContextLost: ()=>true })).toBe(false);
	});
});

describe('接手启动脚本开好的会话', ()=>{
	test('停着等第一个引擎:交出同一个会话、不另外申请;加载画面交给新引擎后自己停;没有等待上限', async ()=>{
		const s = fakeSession();
		const xr = { requestSession: jest.fn(), isSessionSupported: ()=>Promise.resolve(true) };
		const tm = timers();
		const k = createSessionKeeper({ xr, doc: null, ...tm });
		const painter = { ready: Promise.resolve(), release: jest.fn(), stop: jest.fn() };
		expect(k.adopt(s, painter)).toBe(true);
		expect(k.state).toBe('parked');
		expect(tm.list).toHaveLength(0);
		expect(k.adopt(fakeSession(), painter)).toBe(false);
		const got = await k.xr.requestSession('immersive-vr', { requiredFeatures: ['local-floor'] });
		expect(got).toBe(s);
		expect(xr.requestSession).not.toHaveBeenCalled();
		expect(isRelayedSession(s)).toBe(true);   // 手柄要补认
		expect(painter.release).toHaveBeenCalledTimes(1);
		expect(k.state).toBe('live');
	});
	test('新模块备料照它的节拍:加载画面画了几帧、会话还在不在;交给新引擎后还画着就还算,停了、会话没了就没有', async ()=>{
		const s = fakeSession(), painter = { ready: Promise.resolve(), release: jest.fn(), stop: jest.fn(), frames: 3, stopped: false };
		const k = createSessionKeeper({ xr: {}, doc: null, ...timers() });
		expect([k.xr.picture(), k.xr.holding()]).toEqual([null, null]);
		k.adopt(s, painter);
		expect(k.xr.picture()).toBe(3); expect(k.xr.holding()).toBe(s);
		painter.frames = 9;
		await k.xr.requestSession('immersive-vr', {});
		expect(k.xr.picture()).toBe(9); expect(k.xr.holding()).toBe(s);
		painter.stopped = true; expect(k.xr.picture()).toBe(null);      // 新引擎的图层换上了
		painter.stopped = false; s.end();
		expect([k.xr.picture(), k.xr.holding()]).toEqual([null, null]);
	});
	test('三个小方块的那种加载画面也数帧、也记最长隔了多久;系统菜单盖着的那一段不算', async ()=>{
		const gl = new Proxy({}, { get: (o, n)=>(n === 'getExtension' ? ()=>null : (n === 'then' ? undefined : ()=>({}))) }), doc = { createElement: ()=>({ getContext: ()=>gl }) };
		const Layer = function(){ this.framebufferWidth = 100; this.framebufferHeight = 50; };
		let t = 100; const clock = jest.spyOn(performance, 'now').mockImplementation(()=>t);
		window.__horosaXRProbe = {};
		const { s, k } = await liveKeeper({ doc, Layer, Binding: null });
		k.park(); const ended = s.end(); await flush();
		const go = (ms)=>{ t += ms; s.tick(t); };
		go(0); await ended; go(14); go(60); go(14);
		expect(k.xr.picture()).toBe(4);
		s.visibilityState = 'visible-blurred'; go(5000); s.visibilityState = 'visible'; go(3000); go(14);
		expect(window.__horosaXRProbe.long().pictures).toEqual([{ frames: 7, gap: 60, on: true }]);
		clock.mockRestore(); delete window.__horosaXRProbe;
	});
	test('加载中会话被系统结束:停画、通知应用;换模块时用同一种加载画面', async ()=>{
		const s = fakeSession();
		const onLost = jest.fn();
		const painter = { ready: Promise.resolve(), release: jest.fn(), stop: jest.fn() };
		const k = createSessionKeeper({ xr: {}, doc: null, ...timers(), onLost });
		k.adopt(s, painter);
		s.end();
		expect(onLost).toHaveBeenCalledTimes(1);
		expect(painter.stop).toHaveBeenCalledTimes(1);
		expect(k.state).toBe('none');

		const makePainter = jest.fn(()=>({ ready: Promise.resolve(), release: jest.fn(), stop: jest.fn() }));
		const live = await liveKeeper({ makePainter });
		live.k.park();
		await live.got.end();
		expect(makePainter).toHaveBeenCalledTimes(1);
		expect(makePainter.mock.calls[0][0]).toBe(live.s);
		expect(live.s.ended).toBe(0);
		// 交给它的逐帧回调不记进引擎的租期(新引擎接手后它还要接着画)
		makePainter.mock.calls[0][1].raf(()=>{});
		expect(live.s.rafs.size).toBe(1);
	});
});

describe('加载画面上画的已经是真星空:交接时它在上面多盖几帧', ()=>{
	const parked = async (sky = { at: {} })=>{
		const p = { ready: Promise.resolve(), stopped: false, sky, layer: sky && 'P', bare: false, release: jest.fn(), stop: jest.fn() };
		const { s, tm, k } = await liveKeeper({ makePainter: ()=>p });
		k.park(); await s.end(); await flush();
		return { s, tm, k, p };
	};

	test('新引擎的图层垫在下面;它画过五帧、加载牌也淡没了才撤上面那一层', async ()=>{
		const { s, k, p } = await parked();
		let ready = false;
		expect(k.xr.cover(()=>ready)).toBe(true);
		await k.xr.requestSession('immersive-vr', {});
		s.updateRenderState({ layers: ['E'] });
		expect(s.renderState.layers).toEqual(['E', 'P']); expect(k.xr.covered()).toBe(true);
		const loop = ()=>s.requestAnimationFrame(loop);
		s.requestAnimationFrame(loop);
		for(let i = 0; i < 6; i += 1){ s.tick(); }
		expect(s.renderState.layers).toEqual(['E', 'P']);      // 牌还没淡没
		p.bare = true;
		s.tick();
		expect(k.xr.covered()).toBe(true);      // 月面的图还没取到
		ready = true;
		s.tick();
		expect(s.renderState.layers).toEqual(['E']); expect(k.xr.covered()).toBe(false);
		s.updateRenderState({ layers: ['E', 'Q'] });
		expect(s.renderState.layers).toEqual(['E', 'Q']);
	});
	test('图层认透明度:撤的时候几帧里化掉,不是一下子变锐', async ()=>{
		const { s, k, p } = await parked();
		p.layer = { opacity: 1 }; p.bare = true;
		k.xr.cover(()=>true);
		await k.xr.requestSession('immersive-vr', {});
		s.updateRenderState({ layers: ['E'] });
		const loop = ()=>s.requestAnimationFrame(loop), seen = [];
		s.requestAnimationFrame(loop);
		for(let i = 0; i < 20 && k.xr.covered(); i += 1){ s.tick(); seen.push(p.layer.opacity); }
		expect(s.renderState.layers).toEqual(['E']);
		expect(seen.slice(0, 4)).toEqual([1, 1, 1, 1]);
		const fade = seen.filter((o)=>o < 1);
		expect(fade.length).toBeGreaterThanOrEqual(8);
		fade.forEach((o, i)=>{ expect(o).toBeGreaterThan(0); if(i){ expect(o).toBeLessThanOrEqual(fade[i - 1]); } });
	});
	test('新引擎一直没画:最多盖一秒半;没说要盖、画的是假星点:照旧', async ()=>{
		const a = await parked();
		a.k.xr.cover(()=>true);
		await a.k.xr.requestSession('immersive-vr', {});
		a.s.updateRenderState({ layers: ['E'] });
		a.tm.runMs(1500);
		expect(a.s.renderState.layers).toEqual(['E']);
		// 新引擎备料超过一秒半才挂图层:从挂上算起,不会当中露一下黑;怎么也不挂的,十秒后不再等
		const slow = await parked();
		slow.k.xr.cover(()=>true);
		await slow.k.xr.requestSession('immersive-vr', {});
		slow.tm.runMs(2000); expect(slow.k.xr.covered()).toBe(true);
		slow.s.updateRenderState({ layers: ['E'] }); expect(slow.s.renderState.layers).toEqual(['E', 'P']);
		slow.tm.runMs(1500); expect(slow.s.renderState.layers).toEqual(['E']);
		const never = await parked();
		never.k.xr.cover(()=>true);
		await never.k.xr.requestSession('immersive-vr', {});
		never.tm.runMs(10000); expect(never.k.xr.covered()).toBe(false);
		const b = await parked();
		await b.k.xr.requestSession('immersive-vr', {});
		b.s.updateRenderState({ layers: ['E'] });
		expect(b.s.renderState.layers).toEqual(['E']);
		const c = await parked(null);
		expect(c.k.xr.cover(()=>true)).toBe(false);
	});
});

describe('引擎某一帧抛错', ()=>{
	// 两个引擎都是画完这一帧再排下一帧:抛错就不再排
	const engineLoop = (s, draw)=>{ const loop = ()=>{ draw(); s.requestAnimationFrame(loop); }; s.requestAnimationFrame(loop); };
	let quiet;
	beforeEach(()=>{ quiet = jest.spyOn(console, 'error').mockImplementation(()=>{}); });
	afterEach(()=>quiet.mockRestore());

	test('偶然错一帧:下一帧照画,不定格', async ()=>{
		const onCrash = jest.fn();
		const { s } = await liveKeeper({ onCrash });
		let n = 0;
		engineLoop(s, ()=>{ n += 1; if(n === 1 || n === 5){ throw new Error('x'); } });
		for(let i = 0; i < 20; i += 1){ s.tick(); }
		expect(n).toBe(20);
		expect(onCrash).not.toHaveBeenCalled();
	});

	test('连着很多帧都错:告诉应用一次;只排一次的回调抛错,过一阵就不再跑、不算这一页坏了', async ()=>{
		const onCrash = jest.fn();
		const { s } = await liveKeeper({ onCrash });
		const once = jest.fn(()=>{ throw new Error('once'); });
		engineLoop(s, ()=>{ throw new Error('x'); });
		s.requestAnimationFrame(once);
		for(let i = 0; i < FRAME_CRASHES + 10; i += 1){ s.tick(); }
		expect(once).toHaveBeenCalledTimes(FRAME_CRASHES);
		expect(onCrash).toHaveBeenCalledTimes(1);
	});

	test('画面循环好好的、旁的一次性回调一直抛错:只丢掉它,不换页', async ()=>{
		const onCrash = jest.fn();
		const { s } = await liveKeeper({ onCrash });
		let n = 0;
		engineLoop(s, ()=>{ n += 1; });
		s.requestAnimationFrame(()=>{ throw new Error('once'); });
		for(let i = 0; i < FRAME_CRASHES + 10; i += 1){ s.tick(); }
		expect(n).toBe(FRAME_CRASHES + 10);
		expect(onCrash).not.toHaveBeenCalled();
	});

	test('撒手之后旧引擎的帧不再替它排', async ()=>{
		const { s, k } = await liveKeeper();
		const draw = jest.fn(()=>{ k.park(); s.end(); throw new Error('x'); });
		engineLoop(s, draw);
		s.tick(); await flush(); s.tick(); s.tick();
		expect(draw.mock.calls.length).toBeLessThanOrEqual(2);
		expect(s.ended).toBe(0);
	});
});

describe('换下来的投影层', ()=>{
	class FakeProjection{ constructor(){ this.destroy = jest.fn(); } }
	beforeEach(()=>{ global.XRProjectionLayer = FakeProjection; });
	afterEach(()=>{ delete global.XRProjectionLayer; });

	test('换上新的一层之后销毁旧的;还没生效就先留着;在用的、合成板(不是投影层)不动', async ()=>{
		const { s, tm } = await liveKeeper();
		const a = new FakeProjection();
		const b = new FakeProjection();
		const quad = { destroy: jest.fn() };
		s.updateRenderState({ layers: [a, quad] });
		s.updateRenderState({ layers: [a] });
		expect(tm.runMs(LAYER_SWEEP_MS)).toBe(0);
		s.updateRenderState({ layers: [b] });
		s.renderState.layers = [a];                  // 下一帧才生效,会话正停着没出帧
		tm.runMs(LAYER_SWEEP_MS);
		expect(a.destroy).not.toHaveBeenCalled();
		s.renderState.layers = [b];
		tm.runMs(LAYER_SWEEP_MS);
		expect(a.destroy).toHaveBeenCalledTimes(1);
		expect(b.destroy).not.toHaveBeenCalled();
		expect(quad.destroy).not.toHaveBeenCalled();
	});
});

test('旧引擎还在收尾就有人来接会话:等收完再交,正用着的会话上不留停放超时(不然几分钟后应用被关掉)', async ()=>{
	const { s, tm, k } = await liveKeeper();
	const order = [];
	s.addEventListener('end', ()=>order.push('旧引擎收尾'));
	k.park();
	const ending = s.end();                        // 没等它
	const got = k.xr.requestSession('immersive-vr', {}).then((x)=>{ order.push('交出'); return x; });
	expect(await got).toBe(s);
	await ending;
	await flush();
	expect(order).toEqual(['旧引擎收尾', '交出']);
	expect(k.state).toBe('live');
	expect(tm.list.some((t)=>t.ms === PARK_TIMEOUT_MS)).toBe(false);
	expect(s.ended).toBe(0);
});

test('收尾途中应用在结束监听里真退出:不再计时', async ()=>{
	const { s, tm, k } = await liveKeeper();
	s.addEventListener('end', ()=>{ if(k.state === 'parked'){ k.endForReal(); } });
	k.park();
	await s.end();
	await flush();
	expect(s.ended).toBe(1);
	expect(k.state).toBe('none');
	expect(tm.list.some((t)=>t.ms === PARK_TIMEOUT_MS)).toBe(false);
});

describe('换去的那一页还留着没拆:先不画加载画面', ()=>{
	const setup = async (extra = {})=>{
		const made = [], makePainter = jest.fn(()=>{ let up = null; const p = { frames: 1, stopped: false, ready: new Promise((r)=>{ up = r; }), up: ()=>up(), stop: jest.fn(()=>{ p.stopped = true; }), release: jest.fn() }; made.push(p); return p; });
		const w = await liveKeeper({ makePainter, ...extra }), old = jest.fn(); w.s.addEventListener('end', old);
		const go = async ()=>{ expect(w.k.park({ relay: true })).toBe(true); w.s.end(); await flush(); w.tm.runMs(0); await flush(); };
		return { ...w, made, makePainter, old, go };
	};
	test('暗透的那一帧先送出去,旧引擎再收尾;马上有人来接就一张加载画面也不画,钟也撤掉', async ()=>{
		const { k, s, tm, old, go, makePainter } = await setup();
		k.park({ relay: true }); s.end(); await flush(); expect(old).not.toHaveBeenCalled(); tm.runMs(0); await flush(); expect(old).toHaveBeenCalledTimes(1);
		expect(k.state).toBe('parked'); expect(k.xr.picture()).toBe(null); expect(s.ended).toBe(0);
		expect(await k.xr.requestSession('immersive-vr', {})).toBe(s); expect(k.state).toBe('live'); expect(makePainter).not.toHaveBeenCalled(); expect(tm.runMs(250)).toBe(0); expect(tm.runMs(PARK_TIMEOUT_MS)).toBe(0);
		// 只管这一趟:下一回没说就照旧画
		k.park(); s.end(); await flush(); expect(makePainter).toHaveBeenCalledTimes(1); expect(go).toBeTruthy();
	});
	test('过了二百五十毫秒没人接:画出来;正换上的时候有人来接,等它换好再交', async ()=>{
		const { k, s, tm, go, made } = await setup(); await go(); expect(made).toHaveLength(0); expect(tm.runMs(250)).toBe(1); expect(made).toHaveLength(1); expect(k.xr.picture()).toBe(1);
		let got = null; k.xr.requestSession('immersive-vr', {}).then((x)=>{ got = x; }); await flush(); expect(got).toBe(null); made[0].up(); await flush(); expect(got).toBe(s); expect(made[0].release).toHaveBeenCalledTimes(1);
	});
	test('又得从头搭了:当场画出来,不重画第二张;还没暗下去就知道的,照旧那样换', async ()=>{
		const { k, tm, go, made } = await setup(); await go(); k.pictureNow(); k.pictureNow(); expect(made).toHaveLength(1); expect(tm.runMs(250)).toBe(0);
		const b = await setup(); b.k.pictureNow(); expect(b.made).toHaveLength(0); b.k.park({ relay: true }); b.k.pictureNow(); b.s.end(); await flush(); expect(b.made).toHaveLength(1);
	});
	test('旧引擎收尾途中应用就发觉又得从头搭(换模块都在那时换页):收完当场画,不等那四分之一秒', async ()=>{
		const w = await setup(); w.s.addEventListener('end', ()=>w.k.pictureNow()); await w.go(); expect(w.made).toHaveLength(1); expect(w.tm.runMs(250)).toBe(0);
	});
	test('眼前正暗着人就退出了、应用真结束:钟撤掉,不往没了的会话上画', async ()=>{
		const onLost = jest.fn(), { k, s, tm, go, made } = await setup({ onLost }); await go(); s.listeners.end.slice().forEach((f)=>f({ type: 'end' })); expect(onLost).toHaveBeenCalledTimes(1); expect(k.state).toBe('none'); expect(tm.runMs(250)).toBe(0); expect(made).toHaveLength(0);
		const b = await setup(); await b.go(); b.k.endForReal(); expect(b.tm.runMs(250)).toBe(0); expect(b.k.state).toBe('none'); k.pictureNow(); expect(made).toHaveLength(0);
		const c = await setup(); c.k.park({ relay: true }); c.k.unpark(); c.s.end(); await flush(); expect(c.k.state).toBe('none'); expect(c.made).toHaveLength(0);
	});
	test('停太久没人接:加载画面出来以后照样按时真结束', async ()=>{ const onTimeout = jest.fn(), { k, tm, go } = await setup({ onTimeout }); await go(); tm.runMs(250); tm.runMs(PARK_TIMEOUT_MS); expect(onTimeout).toHaveBeenCalledTimes(1); expect(k.state).toBe('none'); });
	test('会话里还挂着写字的板:先撤板,只留暗透的那一幅,等一帧再收尾;一帧也不来的不死等', async ()=>{
		global.XRProjectionLayer = class{ constructor(){ this.destroy = jest.fn(); } };
		try{
			const { k, s, tm, old, made } = await setup(), own = new global.XRProjectionLayer(), board = { board: 1 };
			s.updateRenderState({ layers: [board, own] }); k.park({ relay: true }); s.end(); await flush();
			expect(s.renderState.layers).toEqual([own]); expect(old).not.toHaveBeenCalled(); s.tick(); await flush(); expect(old).toHaveBeenCalledTimes(1); expect(own.destroy).not.toHaveBeenCalled(); expect(made).toHaveLength(0);
			await k.xr.requestSession('immersive-vr', {}); const late = jest.fn(); s.addEventListener('end', late); s.updateRenderState({ layers: [board, own] }); k.park({ relay: true }); s.end(); await flush(); expect(late).not.toHaveBeenCalled(); expect(tm.runMs(40)).toBeGreaterThan(0); await flush(); expect(late).toHaveBeenCalledTimes(1);
		}finally{ delete global.XRProjectionLayer; }
	});
});
