// 头显里换模块(应用整条链):整个应用只开一个沉浸会话。装好的头显应用里会话一结束系统就把应用关掉
// (真机日志 cr_XRActivity: terminate!),所以换模块时旧引擎撒手、会话停在管家手里画加载点,
// 新模块画好后把同一个会话交给它的引擎 —— 会话从头到尾不结束、也不再另外申请。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';

jest.mock('../engine/engineClient', ()=>({
	getEngine: ()=>({
		getState: ()=>({ ready: true, stage: 'ready', timings: {} }),
		subscribe: ()=>()=>{},
		start: ()=>{},
		release: ()=>{},
	}),
}));
jest.mock('../../services/astro', ()=>({
	fetchChart: ()=>{ global.mockAsked = (global.mockAsked || 0) + 1; return global.mockChartFails ? Promise.reject(new Error('算不动')) : Promise.resolve({ Result: { params: {}, objects: [] } }); },
}));
jest.mock('../xr/xrSupport', ()=>({ immersiveSupported: ()=>Promise.resolve(true) }));
jest.mock('../questXrBridge', ()=>({ ...jest.requireActual('../questXrBridge'), launchedAsApp: ()=>true }));

jest.mock('../xrLoading', ()=>({ ...jest.requireActual('../xrLoading'), XR_FAIL_READ_MS: 600 }));

// 三个模块换成替身:就绪与否可控,进沉浸时记下应用给的参数
const mockPanes = {};
function mockFakePane(key){
	// eslint-disable-next-line global-require
	const { forwardRef, useEffect, useImperativeHandle, useState } = require('react');
	const C = forwardRef((props, ref)=>{
		const [, again] = useState(0);
		mockPanes[key].redraw = ()=>again((n)=>n + 1);
		mockPanes[key].mounts = mockPanes[key].mounts || 0;
		useEffect(()=>{ mockPanes[key].mounts += 1; }, []);
		if(mockPanes[key].throws){ throw new Error('画不出来'); }
		useImperativeHandle(ref, ()=>({
			isReady: ()=>!!(mockPanes[key] && mockPanes[key].ready),
			loadFailed: ()=>!!(mockPanes[key] && mockPanes[key].failed),
			xrSurface: ()=>null,
			enterXR: (opts)=>{
				mockPanes[key].entered.push(opts);
				const xr = opts.xr || navigator.xr;
				return Promise.resolve(mockPanes[key].gate).then(()=>xr.requestSession('immersive-vr', {})).then((s)=>{
					mockPanes[key].sessions.push(s);
					// 引擎搭场景时出错:自己先结束会话,再把错误交给应用
					if(mockPanes[key].setupFails === 'late' && opts.panel){ opts.panel.bindExit(()=>s.end()); }   // 真引擎先建面板(登记退出)、后起来
					if(mockPanes[key].setupFails){ return Promise.resolve(s.end()).then(()=>{ throw new Error('搭不起来'); }); }
					if(mockPanes[key].real){ return mockPanes[key].real(opts, s); }
					// 同真引擎:进去了说一声,这个 promise 到会话结束(交还)才兑现
					if(opts.onStarted){ opts.onStarted(); }
					return new Promise((res)=>{ s.addEventListener('end', ()=>res()); });
				});
			},
		}), []);
		return <div className={`fake-${key}`} />;
	});
	return { __esModule: true, default: C, preload: ()=>Promise.resolve() };
}
jest.mock('../panes/PlanetariumPane', ()=>mockFakePane('planetarium'));
jest.mock('../panes/Chart3DPane', ()=>mockFakePane('chart3d'));
jest.mock('../panes/PdSpherePane', ()=>mockFakePane('pdsphere'));

function fakeSession(id){
	const ls = {};
	const s = {
		id,
		ended: 0,
		renderState: {},
		addEventListener: (t, f)=>{ (ls[t] = ls[t] || []).push(f); },
		removeEventListener: (t, f)=>{ ls[t] = (ls[t] || []).filter((x)=>x !== f); },
		end: ()=>{ s.ended += 1; (ls.end || []).slice().forEach((f)=>f()); return Promise.resolve(); },
		fire: (t)=>(ls[t] || []).slice().forEach((f)=>f()),
		updateRenderState: ()=>{},
		requestReferenceSpace: ()=>Promise.resolve({}),
		requestAnimationFrame: ()=>1,
		cancelAnimationFrame: ()=>{},
	};
	return s;
}

let host;
let QuestApp;
const tick = async (n = 5)=>{ for(let i = 0; i < n; i += 1){ await new Promise((r)=>setTimeout(r, 0)); } };
let heightDesc;
beforeAll(()=>{
	// jsdom 没有版面:舞台高度给个正数,模块才挂得上
	heightDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(){ return 800; } });
	window.localStorage.setItem('horosa.quest.lang.v1', 'zh');
	QuestApp = require('../QuestApp').default;
});
afterAll(()=>{
	if(heightDesc){ Object.defineProperty(HTMLElement.prototype, 'clientHeight', heightDesc); }
});
beforeEach(()=>{
	['planetarium', 'chart3d', 'pdsphere'].forEach((k)=>{ mockPanes[k] = { ready: false, failed: false, entered: [], sessions: [] }; });
	host = document.createElement('div');
	document.body.appendChild(host);
});
afterEach(()=>{
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	host.remove();
	delete navigator.xr;
});

async function startIn(module, xr){
	window.localStorage.setItem('horosa.quest.session.v1', JSON.stringify({ profileId: 'now', module }));
	Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });
	mockPanes[module].ready = true;
	await act(async ()=>{ ReactDOM.render(<QuestApp />, host); await tick(); });
	// 头一次要先在城市库里认出头显在哪座城市(分段查,机器忙时要一会儿)
	for(let i = 0; i < 20 && !mockPanes[module].entered.length; i += 1){ await act(async ()=>{ await new Promise((r)=>setTimeout(r, 350)); await tick(); }); }
	expect(mockPanes[module].entered).toHaveLength(1);
	return mockPanes[module].entered[0];
}

// 引擎替身的退出:像真引擎一样调 session.end(),会话结束(或交还)后通知应用
function bindEngineExit(opts, session){
	const calls = [];
	opts.panel.bindExit((o)=>{ calls.push(o); return Promise.resolve(session.end()).then(()=>opts.onEnd()); });
	return calls;
}

test('换模块:旧引擎撒手但会话不结束;新模块画好后交给它同一个会话,不再另外申请', async ()=>{
	const s1 = fakeSession('s1');
	const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1), isSessionSupported: ()=>Promise.resolve(true) };
	const opts = await startIn('chart3d', xr);
	const exits = bindEngineExit(opts, s1);
	// 面板「更多」页点「天文馆」
	await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
	expect(exits).toEqual([{ fade: true }]);
	expect(s1.ended).toBe(0);                                   // 会话没结束(真机上结束 = 应用被关)
	expect(mockPanes.planetarium.entered).toHaveLength(0);      // 天文馆还没画好
	// 天文馆加载了好几秒才画好
	await act(async ()=>{ mockPanes.planetarium.ready = true; await new Promise((r)=>setTimeout(r, 350)); await tick(); });
	expect(mockPanes.planetarium.entered).toHaveLength(1);
	expect(mockPanes.planetarium.sessions[0]).toBe(s1);         // 交出的就是同一个会话
	expect(xr.requestSession).toHaveBeenCalledTimes(1);         // 从头到尾只申请过一次
	expect(s1.ended).toBe(0);
	// 再换回来:照样不结束
	const exits2 = bindEngineExit(mockPanes.planetarium.entered[0], s1);
	await act(async ()=>{ mockPanes.planetarium.entered[0].panel.act('module:chart3d'); await tick(); });
	expect(exits2).toEqual([{ fade: true }]);
	await act(async ()=>{ await new Promise((r)=>setTimeout(r, 350)); await tick(); });
	expect(mockPanes.chart3d.entered).toHaveLength(2);
	expect(mockPanes.chart3d.sessions[1]).toBe(s1);
	expect(xr.requestSession).toHaveBeenCalledTimes(1);
	expect(s1.ended).toBe(0);
});

test('加载途中用户按系统键退出(停着的会话被系统结束):不再自动进', async ()=>{
	const s1 = fakeSession('s1');
	const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1), isSessionSupported: ()=>Promise.resolve(true) };
	const opts = await startIn('chart3d', xr);
	bindEngineExit(opts, s1);
	await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
	await act(async ()=>{ s1.fire('end'); await tick(); });          // 系统结束会话
	await act(async ()=>{ mockPanes.planetarium.ready = true; await new Promise((r)=>setTimeout(r, 700)); await tick(); });
	expect(mockPanes.planetarium.entered).toHaveLength(0);
	expect(xr.requestSession).toHaveBeenCalledTimes(1);
});

test('换模块途中退出:新的一页是在会话里挂上的(画布借的是回收池的),回到平面窗口要重新挂一次才看得见;没借的不重挂', async ()=>{
	for(const leased of [true, false]){
		const onPage = jest.fn(()=>leased && mockPanes.planetarium.mounts === 1);
		window.__horosaGlPool = { onPage, leaving(){}, owns: ()=>false };
		const proto = { HTMLCanvasElement: window.HTMLCanvasElement, XRWebGLBinding: window.XRWebGLBinding, WebGL2RenderingContext: window.WebGL2RenderingContext };
		window.XRWebGLBinding = class { createProjectionLayer(){ return {}; } };
		window.WebGL2RenderingContext = window.WebGL2RenderingContext || class {};
		try{
			mockPanes.planetarium = { ready: false, failed: false, entered: [], sessions: [] };
			mockPanes.chart3d = { ready: false, failed: false, entered: [], sessions: [] };
			const s1 = fakeSession('s1');
			const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1), isSessionSupported: ()=>Promise.resolve(true) };
			const opts = await startIn('chart3d', xr);
			bindEngineExit(opts, s1);
			await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
			expect(mockPanes.planetarium.mounts).toBe(1);
			await act(async ()=>{ s1.fire('end'); await tick(); });
			expect(mockPanes.planetarium.mounts).toBe(leased ? 2 : 1);
			act(()=>{ ReactDOM.unmountComponentAtNode(host); });
		}finally{
			delete window.__horosaGlPool;
			Object.assign(window, proto);
		}
	}
});

test('天文馆载入失败、原来的模块也回不去:原因在加载画面上留几秒给人看,再真结束会话、改弹入口', async ()=>{
	const s1 = fakeSession('s1');
	const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1), isSessionSupported: ()=>Promise.resolve(true) };
	const opts = await startIn('chart3d', xr);
	bindEngineExit(opts, s1);
	await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
	expect(host.querySelector('[role="dialog"]')).toBeFalsy();
	expect(s1.ended).toBe(0);
	await act(async ()=>{ mockPanes.planetarium.failed = true; mockPanes.chart3d.ready = false; mockPanes.chart3d.failed = true; await new Promise((r)=>setTimeout(r, 500)); await tick(); });
	expect(s1.ended).toBe(0);
	await act(async ()=>{ await new Promise((r)=>setTimeout(r, 1800)); await tick(); });
	expect(s1.ended).toBe(1);
	expect(mockPanes.planetarium.entered).toHaveLength(0);
	expect(host.querySelector('[role="dialog"]')).toBeTruthy();
});

test('加载途中卸载应用:停着的会话真结束;沉浸中卸载(不是换模块):真结束', async ()=>{
	const s1 = fakeSession('s1');
	const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1), isSessionSupported: ()=>Promise.resolve(true) };
	const opts = await startIn('chart3d', xr);
	bindEngineExit(opts, s1);
	await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
	expect(s1.ended).toBe(0);
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	expect(s1.ended).toBe(1);
});

test('沉浸中直接卸载应用:不当换模块处理,会话真结束', async ()=>{
	const s1 = fakeSession('s1');
	const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1), isSessionSupported: ()=>Promise.resolve(true) };
	const opts = await startIn('chart3d', xr);
	bindEngineExit(opts, s1);
	await act(async ()=>{ ReactDOM.unmountComponentAtNode(host); await tick(); });
	expect(s1.ended).toBe(1);
});

describe('启动脚本一打开就开好了会话', ()=>{
	const boot = (session)=>{
		const painter = { ready: Promise.resolve(), release: jest.fn(), stop: jest.fn() };
		window.HorosaXrBoot = { state: session ? 'live' : 'failed', promise: Promise.resolve(session), session, painter, setStatus: jest.fn(), createPainter: jest.fn(()=>painter) };
		return window.HorosaXrBoot;
	};
	afterEach(()=>{ delete window.HorosaXrBoot; });

	test('第一个模块画好后接手同一个会话,不另外申请;加载画面上的字跟着走', async ()=>{
		const s0 = fakeSession('boot');
		const b = boot(s0);
		const xr = { requestSession: jest.fn(), isSessionSupported: ()=>Promise.resolve(true) };
		await startIn('chart3d', xr);
		expect(mockPanes.chart3d.sessions[0]).toBe(s0);
		expect(xr.requestSession).not.toHaveBeenCalled();
		expect(b.painter.release).toHaveBeenCalledTimes(1);
		expect(b.setStatus).toHaveBeenCalledWith(expect.objectContaining({ title: '星阙 3D', text: expect.stringContaining('正在画') }));
		expect(s0.ended).toBe(0);
	});

	test('申请不到:照旧由模块自己申请', async ()=>{
		boot(null);
		const s1 = fakeSession('s1');
		const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1), isSessionSupported: ()=>Promise.resolve(true) };
		await startIn('chart3d', xr);
		expect(mockPanes.chart3d.sessions[0]).toBe(s1);
	});

	test('要命盘的模块载入失败:人还在头显里,改进天文馆,会话不结束(结束 = 应用被关)', async ()=>{
		const s0 = fakeSession('boot');
		boot(s0);
		window.localStorage.setItem('horosa.quest.session.v1', JSON.stringify({ profileId: 'now', module: 'pdsphere' }));
		Object.defineProperty(navigator, 'xr', { value: { requestSession: jest.fn(), isSessionSupported: ()=>Promise.resolve(true) }, configurable: true });
		mockPanes.pdsphere.failed = true;
		mockPanes.planetarium.ready = true;
		await act(async ()=>{ ReactDOM.render(<QuestApp />, host); await tick(); });
		await act(async ()=>{ await new Promise((r)=>setTimeout(r, 800)); await tick(); });
		expect(mockPanes.planetarium.sessions[0]).toBe(s0);
		expect(s0.ended).toBe(0);
	});

	test('手上有画好的上一盘、新的一盘却算失败:换到天文馆,等它画好才进,会话不结束', async ()=>{
		const s0 = fakeSession('boot');
		boot(s0);
		window.localStorage.setItem('horosa.quest.session.v1', JSON.stringify({ profileId: 'now', module: 'chart3d' }));
		Object.defineProperty(navigator, 'xr', { value: { requestSession: jest.fn(), isSessionSupported: ()=>Promise.resolve(true) }, configurable: true });
		mockPanes.chart3d.failed = true;
		mockPanes.planetarium.ready = false;
		await act(async ()=>{ ReactDOM.render(<QuestApp />, host); await tick(); });
		await act(async ()=>{ await new Promise((r)=>setTimeout(r, 900)); await tick(); });
		expect(mockPanes.planetarium.entered).toHaveLength(0);
		expect(s0.ended).toBe(0);
		await act(async ()=>{ mockPanes.planetarium.ready = true; await new Promise((r)=>setTimeout(r, 400)); await tick(); });
		expect(mockPanes.planetarium.sessions[0]).toBe(s0);
	});

	test('这一页画的时候出错:只换掉这一页,应用不被卸掉、会话不结束,改进天文馆', async ()=>{
		const s0 = fakeSession('boot');
		boot(s0);
		const quiet = jest.spyOn(console, 'error').mockImplementation(()=>{});
		window.localStorage.setItem('horosa.quest.session.v1', JSON.stringify({ profileId: 'now', module: 'pdsphere' }));
		Object.defineProperty(navigator, 'xr', { value: { requestSession: jest.fn(), isSessionSupported: ()=>Promise.resolve(true) }, configurable: true });
		mockPanes.pdsphere.throws = true;
		mockPanes.planetarium.ready = true;
		await act(async ()=>{ ReactDOM.render(<QuestApp />, host); await tick(); });
		await act(async ()=>{ await new Promise((r)=>setTimeout(r, 900)); await tick(); });
		quiet.mockRestore();
		expect(s0.ended).toBe(0);
		expect(mockPanes.planetarium.sessions[0]).toBe(s0);
	});
});

describe('人在头显里、这一页坏了', ()=>{
	let quiet;
	beforeEach(()=>{ quiet = jest.spyOn(console, 'error').mockImplementation(()=>{}); });
	afterEach(()=>quiet.mockRestore());
	const oneSession = ()=>{
		const s = fakeSession('s1');
		return { s, xr: { requestSession: jest.fn().mockResolvedValueOnce(s), isSessionSupported: ()=>Promise.resolve(true) } };
	};
	const wait = async (ms)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); await tick(); });

	test('画的时候抛错:换到天文馆,会话不结束', async ()=>{
		const { s, xr } = oneSession();
		const opts = await startIn('chart3d', xr);
		bindEngineExit(opts, s);
		mockPanes.planetarium.ready = true;
		mockPanes.chart3d.throws = true;
		await act(async ()=>{ mockPanes.chart3d.redraw(); await tick(); });
		await wait(700);
		expect(s.ended).toBe(0);
		expect(mockPanes.planetarium.sessions).toEqual([s]);
	});

	test('坏的是天文馆:重新挂一次再进;一坏再坏才退出', async ()=>{
		const { s, xr } = oneSession();
		const opts = await startIn('planetarium', xr);
		bindEngineExit(opts, s);
		const mounts = mockPanes.planetarium.mounts;
		mockPanes.planetarium.throws = true;
		act(()=>{ mockPanes.planetarium.redraw(); });
		mockPanes.planetarium.throws = false;
		await wait(700);
		expect(s.ended).toBe(0);
		expect(mockPanes.planetarium.mounts).toBe(mounts + 1);
		expect(mockPanes.planetarium.sessions).toEqual([s, s]);
	});

	test('新模块的引擎接手后搭场景出错:会话不结束,换到天文馆', async ()=>{
		const { s, xr } = oneSession();
		const opts = await startIn('chart3d', xr);
		bindEngineExit(opts, s);
		mockPanes.pdsphere.ready = true;
		mockPanes.pdsphere.setupFails = true;
		mockPanes.planetarium.ready = true;
		await act(async ()=>{ opts.panel.act('module:pdsphere'); await tick(); });
		await wait(1500);
		expect(mockPanes.pdsphere.sessions).toEqual([s]);
		expect(mockPanes.planetarium.sessions).toEqual([s]);
		expect(s.ended).toBe(0);
	});

	test('新模块先登记了退出、之后才起不来(两个引擎都是这个次序):照样换到天文馆,会话不结束', async ()=>{
		const { s, xr } = oneSession();
		const opts = await startIn('chart3d', xr);
		bindEngineExit(opts, s);
		mockPanes.pdsphere.ready = true;
		mockPanes.pdsphere.setupFails = 'late';
		mockPanes.planetarium.ready = true;
		await act(async ()=>{ opts.panel.act('module:pdsphere'); await tick(); });
		await wait(1500);
		expect(mockPanes.pdsphere.sessions).toEqual([s]);
		expect(mockPanes.planetarium.sessions).toEqual([s]);
		expect(s.ended).toBe(0);
	});

	test('从好好的 3D 星盘换到天文馆、天文馆进不去:回到 3D 星盘,会话不结束', async ()=>{
		const { s, xr } = oneSession();
		const opts = await startIn('chart3d', xr);
		bindEngineExit(opts, s);
		mockPanes.planetarium.failed = true;
		await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
		await wait(1200);
		expect(mockPanes.chart3d.sessions).toEqual([s, s]);
		expect(s.ended).toBe(0);
	});

	test('面板上的「退出」仍是真退出', async ()=>{
		const { s, xr } = oneSession();
		const opts = await startIn('chart3d', xr);
		bindEngineExit(opts, s);
		await act(async ()=>{ await s.end(); await tick(); });
		expect(s.ended).toBe(1);
	});

	// 照 threeXR:退出先暗下去再 session.end();会话的 end 事件到了才 onEnd。quit = 系统键退出
	const realEngine = (fade)=>(opts, s)=>new Promise((res)=>{
		s.addEventListener('end', ()=>{ opts.onEnd(); res(); });
		opts.panel.bindExit((o)=>(o && o.fade ? new Promise((r)=>{ setTimeout(()=>r(s.end()), fade); }) : s.end()));
		if(opts.onStarted){ opts.onStarted(); }
	});
	const onceEnded = (id)=>{ const s = fakeSession(id), end = s.end; let done = false; s.end = ()=>{ if(done){ return Promise.resolve(); } done = true; return end(); }; s.quit = ()=>{ done = true; s.fire('end'); }; return s; };
	const twoSessions = ()=>{ const s = onceEnded('s1'); return { s, xr: { requestSession: jest.fn().mockResolvedValueOnce(s).mockResolvedValueOnce(onceEnded('s2')), isSessionSupported: ()=>Promise.resolve(true) } }; };

	test('命盘没算出来时点 3D 星盘:再算一遍;还不行就回天文馆,在那边说清楚;算得出来就进得去', async ()=>{
		global.mockChartFails = true;
		try{
			const { xr } = twoSessions(); ['planetarium', 'chart3d'].forEach((k)=>{ mockPanes[k].real = realEngine(10); });
			const opts = await startIn('planetarium', xr); mockPanes.chart3d.ready = true; expect(opts.notice).toBe('');
			const before = global.mockAsked; await act(async ()=>{ opts.panel.act('module:chart3d'); await tick(); }); await wait(1200);
			expect(global.mockAsked).toBeGreaterThan(before); expect(mockPanes.chart3d.entered).toHaveLength(0); expect(mockPanes.planetarium.entered).toHaveLength(2); expect(mockPanes.planetarium.entered[1].notice).toMatch(/没能算出来.*算不动/);
			global.mockChartFails = false; await act(async ()=>{ mockPanes.planetarium.entered[1].panel.act('module:chart3d'); await tick(); }); await wait(1200);
			expect(mockPanes.chart3d.entered).toHaveLength(1); expect(mockPanes.chart3d.entered[0].notice).toBe(''); expect(xr.requestSession).toHaveBeenCalledTimes(1);
		}finally{ global.mockChartFails = false; }
	});

	test('点了换模块、旧模块还在暗下去时人用系统键退出:就是退出,不接着进下一个模块', async ()=>{
		const { s, xr } = twoSessions(); ['planetarium', 'chart3d'].forEach((k)=>{ mockPanes[k].real = realEngine(350); });
		const opts = await startIn('chart3d', xr); mockPanes.planetarium.ready = true;
		await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
		await wait(100); await act(async ()=>{ s.quit(); await tick(); }); await wait(1000);
		expect(xr.requestSession).toHaveBeenCalledTimes(1); expect(mockPanes.planetarium.entered).toHaveLength(0);
	});

	test('新模块还在取脚本时人退出了:不再申请第二个会话,也不弹入口', async ()=>{
		const { s, xr } = twoSessions(); ['planetarium', 'chart3d'].forEach((k)=>{ mockPanes[k].real = realEngine(10); });
		const opts = await startIn('chart3d', xr); let open;
		mockPanes.planetarium.gate = new Promise((r)=>{ open = r; }); mockPanes.planetarium.ready = true;
		await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
		await wait(700); expect(mockPanes.planetarium.entered).toHaveLength(1);
		await act(async ()=>{ s.quit(); await tick(); }); await act(async ()=>{ open(); await tick(); }); await wait(600);
		expect(xr.requestSession).toHaveBeenCalledTimes(1); expect(mockPanes.planetarium.sessions).toHaveLength(0); expect(host.textContent).not.toContain('在天球里');
	});

	test('自动进来的那一回,点「退出」直接结束会话:不先换成加载画面,也不记成画不下去', async ()=>{
		const s = onceEnded('boot'), order = [], end = s.end, painter = { ready: Promise.resolve(), release: jest.fn(), stop: jest.fn() }; s.end = ()=>{ order.push('end'); return end(); };
		window.HorosaXrBoot = { state: 'live', promise: Promise.resolve(s), session: s, painter, setStatus: jest.fn(), createPainter: jest.fn(()=>{ order.push('picture'); return painter; }) };
		try{
			let exit = null; mockPanes.chart3d.real = (opts, got)=>new Promise((res)=>{ exit = ()=>got.end(); got.addEventListener('end', ()=>{ opts.onEnd(); res(); }); opts.panel.bindExit(exit); opts.onStarted(); });
			await startIn('chart3d', { requestSession: jest.fn(), isSessionSupported: ()=>Promise.resolve(true) });
			await act(async ()=>{ exit(); await tick(); }); await wait(300);
			expect(order).toEqual(['end']); expect(window.HorosaXrBoot.broke).toBeFalsy();
		}finally{ delete window.HorosaXrBoot; }
	});
});

// 这一条放最后:清过以后这一页就不再往里存了
test('清除资料以后、退出以前又点了换模块:会话照样结束,不把人留在加载画面里;页面上只剩一句话', async ()=>{
	const s1 = fakeSession('s1'), xr = { requestSession: jest.fn().mockResolvedValueOnce(s1), isSessionSupported: ()=>Promise.resolve(true) }, opts = await startIn('chart3d', xr); bindEngineExit(opts, s1);
	const put = Storage.prototype.setItem;
	try{
		expect(require('../eraseAll').eraseAll(window)).toBe(true); await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); }); mockPanes.planetarium.ready = true;
		await act(async ()=>{ await new Promise((r)=>setTimeout(r, 600)); await tick(); });
		expect(s1.ended).toBe(1); expect(mockPanes.planetarium.entered).toHaveLength(0); expect(host.textContent).toMatch(/资料已清掉/); expect(host.querySelector('.quest-bar')).toBeNull();
	}finally{ Storage.prototype.setItem = put; }
});
