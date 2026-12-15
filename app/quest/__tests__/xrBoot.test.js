// 头显启动脚本(site/xr-boot.js,内联在网页最前):从应用图标打开就立刻申请沉浸会话并画加载画面;
// 功能清单与会话管家一致、打开方式的判断与应用一致
import fs from 'fs';
import path from 'path';
import { KEEP_SESSION_INIT } from '../xr/sessionKeeper';
import { launchedAsApp } from '../questXrBridge';

const SRC = fs.readFileSync(path.resolve(process.cwd(), '../../../../site/xr-boot.js'), 'utf8');

function gl(){
	const calls = [];
	const g = new Proxy({ RGBA8: 0x8058 }, {
		get(t, k){
			if(k in t){ return t[k]; }
			if(typeof k === 'string' && /^[A-Z_0-9]+$/.test(k)){ return k; }
			if(k === 'makeXRCompatible'){ return ()=>Promise.resolve(); }
			return (...a)=>{ calls.push([k, ...a]); return {}; };
		},
	});
	return { g, calls };
}
function boot({ standalone = true, search = '', session = null, fail = 0, stored = null } = {}){
	const G = gl();
	const ctx2d = new Proxy({ texts: [] }, { get(t, k){ if(k in t){ return t[k]; } if(k === 'fillText'){ return (s)=>t.texts.push(s); } if(k === 'measureText'){ return (s)=>({ width: s.length * 20 }); } return ()=>{}; }, set(){ return true; } });
	let left = fail;
	const requestSession = jest.fn(()=>(left-- > 0 ? Promise.reject(Object.assign(new Error('no'), { name: 'SecurityError' })) : Promise.resolve(session)));
	const win = {
		location: { search },
		matchMedia: (q)=>({ matches: standalone && /standalone/.test(q) }),
		localStorage: { getItem: ()=>stored },
		navigator: { xr: { requestSession } },
		document: { createElement: ()=>({ getContext: (k)=>(k === '2d' ? ctx2d : G.g) }) },
		addEventListener(){},
	};
	// eslint-disable-next-line no-new-func
	new Function('window', 'XRWebGLLayer', 'XRWebGLBinding', SRC)(win, win.Layer, undefined);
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
	const z = boot({ session: s, fail: 9 });
	expect(await z.b.promise).toBe(null);
	expect(z.b.state).toBe('failed');
});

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
	expect(G.calls.filter((c)=>c[0] === 'drawArrays').length).toBe(2 * 2 * 3);
	expect(ctx2d.texts).toEqual(expect.arrayContaining(['星阙 3D', '正在载入…']));
	expect(ctx2d.texts.join('')).toContain('60 MB');
	p.release();
	tick(48);
	expect(s.rafs).toHaveLength(1);       // 还是自己的图层:接着画
	s.renderState.baseLayer = {};         // 新引擎换上了
	tick(64);
	expect(s.rafs).toHaveLength(0);
});
