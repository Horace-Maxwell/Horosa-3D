// 头显启动脚本(site/xr-boot.js,内联在网页最前):从应用图标打开就立刻申请沉浸会话并画加载画面;
// 功能清单与会话管家一致、打开方式的判断与应用一致
import fs from 'fs';
import path from 'path';
import { KEEP_SESSION_INIT } from '../xr/sessionKeeper';
import { launchedAsApp } from '../questXrBridge';

const SRC = fs.readFileSync(path.resolve(process.cwd(), '../../../../site/xr-boot.js'), 'utf8');

function gl(){
	const calls = [];
	const g = new Proxy({ RGBA8: 0x8058, isContextLost: ()=>false }, {
		get(t, k){
			if(k in t){ return t[k]; }
			if(typeof k === 'string' && /^[A-Z_0-9]+$/.test(k)){ return k; }
			if(k === 'makeXRCompatible'){ return ()=>Promise.resolve(); }
			return (...a)=>{ calls.push([k, ...a]); return {}; };
		},
	});
	return { g, calls };
}
function boot({ standalone = true, search = '', session = null, fail = 0, failName = 'SecurityError', supported = true, stored = null, channel = undefined, visibility = 'visible', Binding = undefined } = {}){
	const G = gl();
	const ctx2d = new Proxy({ texts: [] }, { get(t, k){ if(k in t){ return t[k]; } if(k === 'fillText'){ return (s)=>t.texts.push(s); } if(k === 'measureText'){ return (s)=>({ width: s.length * 20 }); } return ()=>{}; }, set(){ return true; } });
	let left = fail;
	const requestSession = jest.fn(()=>(left-- > 0 ? Promise.reject(Object.assign(new Error('no'), { name: failName })) : Promise.resolve(session)));
	const win = {
		location: { search, reload: jest.fn() },
		sessionStorage: { m: {}, getItem(k){ return this.m[k] || null; }, setItem(k, v){ this.m[k] = v; } },
		matchMedia: (q)=>({ matches: standalone && /standalone/.test(q) }),
		localStorage: { getItem: ()=>stored },
		navigator: { xr: { requestSession, isSessionSupported: ()=>Promise.resolve(supported) } },
		BroadcastChannel: channel,
		document: { visibilityState: visibility, on: {}, ons: {}, addEventListener(t, f){ this.on[t] = f; (this.ons[t] = this.ons[t] || []).push(f); }, removeEventListener(t, f){ this.ons[t] = (this.ons[t] || []).filter((g)=>g !== f); }, createElement: ()=>({ getContext: (k)=>(k === '2d' ? ctx2d : G.g) }) },
		ons: {},
		addEventListener(t, f){ (this.ons[t] = this.ons[t] || []).push(f); },
	};
	// eslint-disable-next-line no-new-func
	new Function('window', 'XRWebGLLayer', 'XRWebGLBinding', SRC)(win, win.Layer, Binding);
	return { win, b: win.HorosaXrBoot, requestSession, G, ctx2d };
}
function fakeSession(){
	const rafs = [];
	return {
		rafs,
		renderState: {},
		enabledFeatures: ['local-floor', 'layers'],
		addEventListener(t, f){ this[`on_${t}`] = f; },
		updateRenderState(s){ Object.assign(this.renderState, s); },
		requestReferenceSpace: ()=>Promise.resolve({}),
		requestAnimationFrame(f){ rafs.push(f); return rafs.length; },
		cancelAnimationFrame: jest.fn(),
	};
}

test('画完了:自己建的显卡资源删净,上下文连同图层交进回收池;池子不收的照旧过几秒丢掉', async ()=>{
	const go = async (take)=>{
		const s = fakeSession(), layer = {}, inits = [];
		const { win, b, G } = boot({ session: s, Binding: class { createProjectionLayer(i){ inits.push(i); return layer; } getViewSubImage(){ return null; } } });
		await b.promise; await b.painter.ready;
		win.__horosaGlPool = { owns: ()=>false, take: jest.fn(()=>take) };
		const count = (re)=>G.calls.filter(([k])=>re.test(k)).length, made = count(/^create(Program|Shader|Buffer|Texture|VertexArray|Framebuffer)$/);
		jest.useFakeTimers(); b.painter.stop(); jest.advanceTimersByTime(60000); jest.useRealTimers();
		return { given: win.__horosaGlPool.take.mock.calls, layer, inits, s, made, gone: count(/^delete(Program|Shader|Buffer|Texture|VertexArray|Framebuffer)$/), shaders: G.calls.filter(([k])=>k === 'createShader').map((c)=>c.slice(1)), left: Object.keys(G.g).filter((k)=>/^create/.test(k)), lost: count(/^getExtension$/) };
	};
	const ok = await go(true);
	expect(ok.inits).toEqual([{ colorFormat: 0x8058, depthFormat: 0, scaleFactor: 1 }]);
	expect(ok.given.length).toBe(1);
	expect(ok.given[0][0].layer === ok.layer && ok.given[0][0].session === ok.s).toBe(true);
	expect([ok.given[0][0].init, ok.given[0][0].attrs]).toEqual([ok.inits[0], { xrCompatible: true, antialias: false, alpha: false, depth: false }]);
	expect(ok.made).toBeGreaterThan(5); expect([ok.gone, ok.lost, ok.left]).toEqual([ok.made, 0, []]);
	expect((await go(false)).lost).toBe(1);
	expect(ok.shaders.length).toBeGreaterThan(3); ok.shaders.forEach((a)=>expect(['VERTEX_SHADER', 'FRAGMENT_SHADER']).toContain(a[0]));      // 记账的那一层要把参数传下去
});

test('从应用图标打开:解析到脚本当场就申请,功能清单同会话管家', async ()=>{
	const s = fakeSession();
	const { b, requestSession } = boot({ session: s });
	expect(requestSession).toHaveBeenCalledTimes(1);
	expect(requestSession.mock.calls[0]).toEqual(['immersive-vr', KEEP_SESSION_INIT]);
	expect(b.state).toBe('requesting');
	expect(await b.promise).toBe(s);
	expect(b.state).toBe('live');
	expect(b.painter).toBeTruthy();
	s.on_end();
	expect(b.state).toBe('ended');
});

test('普通网页里打开:不申请;判断口径与应用的 launchedAsApp 一致', async ()=>{
	[[true, ''], [false, ''], [false, '?xr'], [false, '?a=1']].forEach(([standalone, search])=>{
		const { win, requestSession } = boot({ standalone, search, session: fakeSession() });
		expect(requestSession.mock.calls.length === 1).toBe(launchedAsApp(win));
	});
	const { b } = boot({ standalone: false });
	expect(b.state).toBe('idle');
	expect(await b.promise).toBe(null);
});

test('刚打开时被拒:隔一会儿再试;一直被拒就交给应用(结果为空,不抛)', async ()=>{
	const s = fakeSession();
	const a = boot({ session: s, fail: 1 });
	expect(await a.b.promise).toBe(s);
	expect(a.requestSession).toHaveBeenCalledTimes(2);
	const z = boot({ session: s, fail: 99 });
	expect(await z.b.promise).toBe(null);
	expect(z.b.state).toBe('failed');
}, 20000);

test('加载画面:按头的位姿画两只眼、牌上有字;交接后等新图层换上才停', async ()=>{
	const s = fakeSession();
	const { b, G, ctx2d } = boot({ standalone: false, stored: 'zh' });
	const layer = { getViewport: ()=>({ x: 0, y: 0, width: 10, height: 10 }), framebuffer: {} };
	const p = b.createPainter(s, { setTimer: ()=>{}, Layer: function Layer(){ return layer; }, Binding: null });
	const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.6, 0, 1];
	const view = { projectionMatrix: I, transform: { inverse: { matrix: I } } };
	const frame = { getViewerPose: ()=>({ views: [view, view], transform: { matrix: I } }) };
	const tick = (t)=>{ const l = s.rafs.splice(0); l.forEach((f)=>f(t, frame)); };
	await new Promise((r)=>setTimeout(r, 0));
	expect(s.rafs).toHaveLength(1);
	tick(16);
	tick(32);
	await p.ready;
	expect(p.error).toBeUndefined();
	expect(p.frames).toBe(2);
	expect(p.stopped).toBe(false); expect(p.gap).toBeGreaterThanOrEqual(0);
	expect(G.calls.filter((c)=>c[0] === 'drawArrays').length).toBe(2 * 2 * 3);
	expect(ctx2d.texts).toEqual(expect.arrayContaining(['星阙 3D', '正在载入…']));
	expect(ctx2d.texts.join('')).toContain('30 MB');
	p.release();
	tick(48);
	expect(s.rafs).toHaveLength(1);       // 还是自己的图层:接着画
	s.renderState.baseLayer = {};         // 新引擎换上了
	tick(64);
	expect(s.rafs).toHaveLength(0);
	expect(p.stopped).toBe(true); expect(p.frames).toBe(3);
});

test('还没起好就交出去了:不再把自己的图层挂上去(会把新引擎的顶掉)', async ()=>{
	const s = fakeSession(), { b, G } = boot({ standalone: false }), Layer = jest.fn();
	let open; G.g.makeXRCompatible = ()=>new Promise((r)=>{ open = r; });
	const p = b.createPainter(s, { setTimer: ()=>{}, Layer, Binding: null });
	p.release(); open(); await p.ready;
	expect(Layer).not.toHaveBeenCalled(); expect(s.renderState).toEqual({}); expect(s.rafs).toHaveLength(0); expect(p.stopped).toBe(true);
});

test('加载画面的底:平常不透;开成透视又选了看见房间的,加载时也看得见房间', async ()=>{
	const shade = async (blend, look)=>{
		const s = Object.assign(fakeSession(), { environmentBlendMode: blend });
		const { b, G } = boot({ standalone: false, stored: look });
		b.createPainter(s, { setTimer: ()=>{}, Layer: function Layer(){ return { getViewport: ()=>({ x: 0, y: 0, width: 1, height: 1 }), framebuffer: {} }; }, Binding: null });
		await new Promise((r)=>setTimeout(r, 0));
		for(let i = 0; i < 2; i += 1){ s.rafs.splice(0).forEach((f)=>f(16 * i, { getViewerPose: ()=>null })); }
		return G.calls.filter((c)=>c[0] === 'clearColor').pop().slice(1);
	};
	expect(await shade('opaque', 'clear')).toEqual([0.012, 0.012, 0.02, 1]);
	expect(await shade('alpha-blend', 'off')).toEqual([0.012, 0.012, 0.02, 1]);
	expect(await shade('alpha-blend', 'clear')).toEqual([0, 0, 0, 0]);
	expect((await shade('alpha-blend', 'dim'))[3]).toBe(0.62);
});

describe('会话没了、页面却还摆在人面前(头显浏览器把旧页面接给了新一次打开)', ()=>{
	const ended = async (opt)=>{
		const s = fakeSession();
		const r = boot({ session: s, ...opt });
		await r.b.promise;
		return { ...r, s };
	};
	afterEach(()=>jest.useRealTimers());
	test('一秒半后还看得见:重新载入,直接回到头显里', async ()=>{
		const { win, s } = await ended();
		jest.useFakeTimers();
		s.on_end();
		expect(win.location.reload).not.toHaveBeenCalled();
		jest.advanceTimersByTime(1600);
		expect(win.location.reload).toHaveBeenCalledTimes(1);
	});
	test('应用随即被系统关掉(页面藏起来)、或是应用自己退出的:不动', async ()=>{
		const a = await ended();
		const b = await ended();
		jest.useFakeTimers();
		a.s.on_end();
		a.win.document.visibilityState = 'hidden';
		b.b.leaving = true;
		b.s.on_end();
		jest.advanceTimersByTime(5000);
		expect(a.win.location.reload).not.toHaveBeenCalled();
		expect(b.win.location.reload).not.toHaveBeenCalled();
		// 之后又打开:回来
		a.win.document.visibilityState = 'visible';
		a.win.document.on.visibilitychange();
		jest.advanceTimersByTime(1600);
		expect(a.win.location.reload).toHaveBeenCalledTimes(1);
	});
	test('一分钟内最多自动回来两次', async ()=>{
		const { win, s } = await ended();
		jest.useFakeTimers();
		s.on_end();
		for(let i = 0; i < 4; i += 1){
			jest.advanceTimersByTime(1600);
			win.document.on.visibilitychange();
		}
		expect(win.location.reload).toHaveBeenCalledTimes(2);
	});
});

test('刚退出就重开:上一个会话没收完时报「不支持」,隔一会儿再试就进得去;设备真不支持则立刻作罢', async ()=>{
	const s = fakeSession();
	const a = boot({ session: s, fail: 2, failName: 'NotSupportedError' });
	expect(await a.b.promise).toBe(s);
	expect(a.requestSession).toHaveBeenCalledTimes(3);
	const b = boot({ session: s, fail: 9, failName: 'NotSupportedError', supported: false });
	expect(await b.b.promise).toBe(null);
	expect(b.requestSession).toHaveBeenCalledTimes(1);
	expect(b.b.state).toBe('failed');
});

describe('别的页面还占着会话', ()=>{
	// 同一个名字的频道互相听得见,自己发的自己听不见
	const channels = ()=>{
		const all = [];
		return class { constructor(){ all.push(this); this.onmessage = null; } postMessage(data){ all.filter((c)=>c !== this && c.onmessage).forEach((c)=>c.onmessage({ data })); } };
	};
	const fakeEnd = (s)=>{ s.end = jest.fn(()=>{ s.on_end(); return Promise.resolve(); }); return s; };

	test('新打开的被拒:请占着的那一页交出来,隔一会儿就进得去;旧的那页不再自己回来', async ()=>{
		const BC = channels();
		const old = fakeEnd(fakeSession());
		const end = old.end;
		const a = boot({ session: old, channel: BC });
		await a.b.promise;
		old.end = ()=>Promise.reject(new Error('管家接管了 end,换模块时不真结束'));
		const b = boot({ session: fakeSession(), fail: 1, failName: 'NotSupportedError', channel: BC });
		await b.b.promise;
		expect(end).toHaveBeenCalledTimes(1);
		expect(a.b.state).toBe('ended');
		expect(a.b.leaving).toBe(true);
		expect(b.b.state).toBe('live');
	});

	test('一次就进去了的不打扰别人', async ()=>{
		const BC = channels();
		const old = fakeEnd(fakeSession());
		await boot({ session: old, channel: BC }).b.promise;
		await boot({ session: fakeSession(), channel: BC }).b.promise;
		expect(old.end).not.toHaveBeenCalled();
	});

	test('交出来之后新页面却没了(浏览器把它一并关了):等几秒,自己回到头显里', async ()=>{
		const BC = channels();
		const old = fakeEnd(fakeSession());
		const a = boot({ session: old, channel: BC });
		await a.b.promise;
		jest.useFakeTimers();
		try{
			const line = new BC();
			line.postMessage({ type: 'takeover', id: 'x' });
			jest.advanceTimersByTime(4000);
			line.postMessage({ type: 'takeover', id: 'x' });   // 还在试:从头等起
			jest.advanceTimersByTime(4900);
			expect(a.win.location.reload).not.toHaveBeenCalled();
			jest.advanceTimersByTime(200);
			expect(a.win.location.reload).toHaveBeenCalledTimes(1);
		}finally{ jest.useRealTimers(); }
	});

	test('交出来之后听到新页面进去了:不回来抢', async ()=>{
		const BC = channels();
		const a = boot({ session: fakeEnd(fakeSession()), channel: BC });
		await a.b.promise;
		jest.useFakeTimers();
		try{
			const line = new BC();
			line.postMessage({ type: 'takeover', id: 'x' });
			line.postMessage({ type: 'live', id: 'x' });
			jest.advanceTimersByTime(20000);
			expect(a.win.location.reload).not.toHaveBeenCalled();
		}finally{ jest.useRealTimers(); }
	});
});

test('页面还被藏着:等露面再申请,不耗次数', async ()=>{
	const s = fakeSession();
	const { win, b, requestSession } = boot({ session: s, visibility: 'hidden' });
	await Promise.resolve();
	expect(requestSession).not.toHaveBeenCalled();
	win.document.visibilityState = 'visible';
	win.document.ons.visibilitychange.slice().forEach((f)=>f());
	expect(await b.promise).toBe(s);
	expect(requestSession).toHaveBeenCalledTimes(1);
});

describe('后来在平面窗口里点「进入天球」开的会话', ()=>{
	const second = async (opt = {})=>{
		const first = fakeSession();
		const r = boot({ session: first, ...opt });
		await r.b.promise;
		const s = fakeSession();
		s.end = jest.fn(()=>{ s.on_end(); return Promise.resolve(); });
		r.requestSession.mockImplementation(()=>Promise.resolve(s));
		return { ...r, first, s };
	};
	afterEach(()=>jest.useRealTimers());

	test('进去之后,先前排着的重新载入作废;得到焦点、藏起再露面也不重新载入', async ()=>{
		const { win, b, first, s } = await second();
		first.on_end();
		expect(await b.request('immersive-vr', {})).toBe(s);
		expect(b.state).toBe('live');
		jest.useFakeTimers();
		win.ons.focus.forEach((f)=>f());
		win.document.visibilityState = 'hidden';
		win.document.ons.visibilitychange.forEach((f)=>f());
		win.document.visibilityState = 'visible';
		win.document.ons.visibilitychange.forEach((f)=>f());
		jest.advanceTimersByTime(10000);
		expect(win.location.reload).not.toHaveBeenCalled();
	});

	test('还在申请的时候不重新载入;没申请到则照旧回来', async ()=>{
		const { win, b, first, requestSession } = await second();
		let refuse = null;
		requestSession.mockImplementation(()=>new Promise((r, j)=>{ refuse = j; }));
		jest.useFakeTimers();
		first.on_end();
		const asked = b.request('immersive-vr', {}).catch(()=>'refused');
		jest.advanceTimersByTime(3000);
		expect(win.location.reload).not.toHaveBeenCalled();
		refuse(new Error('no'));
		expect(await asked).toBe('refused');
		win.ons.focus.forEach((f)=>f());
		jest.advanceTimersByTime(1600);
		expect(win.location.reload).toHaveBeenCalledTimes(1);
	});

	test('别的页面来要:同样交得出来', async ()=>{
		const { b, first, s } = await second();
		first.on_end();
		await b.request('immersive-vr', {});
		b.yieldSession();
		expect(s.end).toHaveBeenCalledTimes(1);
		expect(b.state).toBe('ended');
	});
});

test('只是要用户点一下(普通网页):不去惊动别的窗口,试几次就作罢', async ()=>{
	const said = [];
	const BC = class { postMessage(d){ said.push(d.type); } };
	const { b, requestSession } = boot({ standalone: false, search: '?xr', session: fakeSession(), fail: 99, channel: BC });
	expect(await b.promise).toBe(null);
	expect(requestSession).toHaveBeenCalledTimes(6);
	expect(said).toEqual([]);
}, 10000);

test('一解析到就把计算引擎线程起好;应用接手前它报的消息先记着', ()=>{
	const made = [];
	class W{ constructor(url, opts){ this.url = `${url}`; this.opts = opts; made.push(this); } }
	const win = { location: { search: '' }, matchMedia: ()=>({ matches: false }), localStorage: { getItem: ()=>null }, navigator: {}, addEventListener(){}, Worker: W, URL, document: { baseURI: 'https://x.test/app/', addEventListener(){} } };
	// eslint-disable-next-line no-new-func
	new Function('window', SRC)(win);
	expect(made).toHaveLength(1);
	expect(made[0].url).toBe('https://x.test/app/engine/worker.mjs');
	expect(made[0].opts).toEqual({ type: 'module' });
	const e = win.HorosaXrBoot.engine;
	made[0].onmessage({ data: { type: 'ready' } });
	made[0].onerror({ message: 'x' });
	expect(e).toMatchObject({ worker: made[0], messages: [{ type: 'ready' }], error: { message: 'x' }, taken: false });
});

describe('引擎让路、主包等加载画面', ()=>{
	const SESSION = '{"profileId":"now","module":"planetarium"}', TZ = Intl.DateTimeFormat().resolvedOptions().timeZone, HOME = JSON.stringify({ tz: TZ, place: { gpsLat: 39.9, gpsLon: 116.4 } }), jd = Date.now() / 86400000 + 2440587.5;
	const NEXT = { engine: 'e1', session: SESSION, home: HOME, live: true, from: jd - 2, to: jd + 30, sky: null };
	class W{ constructor(){ W.n += 1; } }
	const open = ({ next = NEXT, keep = {}, engine = 'e1', standalone = true, session = fakeSession(), ask = null, able = true } = {})=>{
		W.n = 0;
		const kv = { 'horosa.quest.session.v1': SESSION, 'horosa.quest.home.v1': HOME, 'horosa.quest.nextOpen.v1': JSON.stringify(next), ...keep }, added = [];
		const el = ()=>({ getContext: (k)=>(k === '2d' ? new Proxy({}, { get: (t, p)=>(p === 'measureText' ? ()=>({ width: 1 }) : ()=>{}), set: ()=>true }) : gl().g) });
		const requestSession = jest.fn(ask || (()=>Promise.resolve(session)));
		const win = {
			__horosaBuild: { engine }, Worker: W, URL, location: { search: '' }, sessionStorage: { getItem: ()=>null, setItem(){} }, matchMedia: (q)=>({ matches: standalone && /standalone/.test(q) }),
			localStorage: { getItem: (k)=>(k in kv ? kv[k] : null), setItem(k, v){ kv[k] = v; } }, navigator: { xr: { requestSession, isSessionSupported: ()=>Promise.resolve(able) } }, addEventListener(){}, removeEventListener(){},
			document: { baseURI: 'https://x.test/', visibilityState: 'visible', addEventListener(){}, removeEventListener(){}, createElement: el, body: { appendChild: (x)=>added.push(x.src) } },
		};
		// eslint-disable-next-line no-new-func
		new Function('window', 'XRWebGLLayer', 'XRWebGLBinding', SRC)(win, function Layer(){ return { getViewport: ()=>({ x: 0, y: 0, width: 9, height: 9 }), framebuffer: {} }; }, undefined);
		return { b: win.HorosaXrBoot, added, session };
	};
	afterEach(()=>jest.useRealTimers());

	test('从图标打开、下次要看的那片天头显里存着:引擎先不起', ()=>{
		expect(open().b).toMatchObject({ hold: true, engine: null }); expect(W.n).toBe(0);
		expect(open({ next: { ...NEXT, live: false, from: 0, to: 0, home: null } }).b.hold).toBe(true);      // 看的是某一刻:日子不会过去
	});
	test('没记过、换了引擎、换了盘或页、搬了家、日子过了、记坏了、平面窗口里打开:照旧马上起', ()=>{
		[{ next: null }, { engine: 'e2' }, { engine: '' }, { keep: { 'horosa.quest.session.v1': '{"profileId":"a","module":"planetarium"}' } }, { keep: { 'horosa.quest.home.v1': '{"tz":"y"}' } },
			{ next: { ...NEXT, to: jd - 1 } }, { next: { ...NEXT, from: jd + 1 } }, { keep: { 'horosa.quest.nextOpen.v1': '{坏' } }, { standalone: false }].forEach((o)=>{
			const { b } = open(o); expect([o, b.hold, W.n]).toEqual([o, false, 1]); expect(b.engine).toBeTruthy();
		});
	});
	test('「此刻」的盘:头显换了时区、认不出城市、记的是别处的天,都不作数', ()=>{
		const held = (home, sky = null)=>open({ next: { ...NEXT, home, sky }, keep: { 'horosa.quest.home.v1': home } }).b.hold, place = { gpsLat: 39.9, gpsLon: 116.4 };
		expect(held(HOME, { lat: 39.9, lon: 116.4 })).toBe(true);
		expect(held(HOME, { lat: 51.5, lon: -0.1 })).toBe(false);
		expect(held(JSON.stringify({ tz: 'Mars/Olympus', place }))).toBe(false);
		expect(held(null)).toBe(false);      // 系统时区认不出城市:从没写过
	});
	test('主包等加载画面第一帧画出来;平面窗口里马上执行', async ()=>{
		const { b, added, session } = open();
		b.run('./umi.js');
		await b.promise; await new Promise((r)=>setTimeout(r, 0));
		expect(added).toEqual([]);
		const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], view = { projectionMatrix: I, transform: { inverse: { matrix: I } } };
		session.rafs.splice(0).forEach((f)=>f(16, { getViewerPose: ()=>({ views: [view], transform: { matrix: I } }) }));
		await Promise.resolve(); await Promise.resolve();
		expect(added).toEqual(['./umi.js']);
		await new Promise((r)=>setTimeout(r, 650)); expect(added).toHaveLength(1);
		const flat = open({ standalone: false }); flat.b.run('./umi.js'); expect(flat.added).toEqual(['./umi.js']);
	});
	test('会话迟迟批不下来:六百毫秒就不等了;没批,当场执行', async ()=>{
		jest.useFakeTimers();
		const { b, added } = open({ ask: ()=>new Promise(()=>{}) });
		b.run('./umi.js'); jest.advanceTimersByTime(590); expect(added).toEqual([]); jest.advanceTimersByTime(20); expect(added).toEqual(['./umi.js']);
		jest.useRealTimers();
		const no = open({ able: false, ask: ()=>Promise.reject(Object.assign(new Error('no'), { name: 'NotSupportedError' })) }); no.b.run('./umi.js'); expect(await no.b.promise).toBe(null); await Promise.resolve(); expect(no.added).toEqual(['./umi.js']);
	});
});
