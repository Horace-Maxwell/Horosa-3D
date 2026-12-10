// 头显里换模块(应用整条链):旧会话渐暗退出 → 当场申请新会话拿着(还在扳机宽限内)→ 换模块 →
// 新模块画好后把拿着的会话交给它的引擎。原先等新模块画好才去申请,头显里天文馆要加载好几秒,
// 早过了宽限,被拒 → 人掉回平面页面。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';

jest.mock('../engine/engineClient', ()=>({
	getEngine: ()=>({
		getState: ()=>({ ready: true, stage: 'ready', timings: {} }),
		subscribe: ()=>()=>{},
		start: ()=>{},
	}),
}));
jest.mock('../../services/astro', ()=>({
	fetchChart: ()=>Promise.resolve({ Result: { params: {}, objects: [] } }),
}));
jest.mock('../xr/xrSupport', ()=>({ immersiveSupported: ()=>Promise.resolve(true) }));
jest.mock('../questXrBridge', ()=>({ ...jest.requireActual('../questXrBridge'), launchedAsApp: ()=>true }));

// 三个模块换成替身:就绪与否可控,进沉浸时记下应用给的参数
const mockPanes = {};
function mockFakePane(key){
	// eslint-disable-next-line global-require
	const { forwardRef, useImperativeHandle } = require('react');
	const C = forwardRef((props, ref)=>{
		useImperativeHandle(ref, ()=>({
			isReady: ()=>!!(mockPanes[key] && mockPanes[key].ready),
			loadFailed: ()=>!!(mockPanes[key] && mockPanes[key].failed),
			xrSurface: ()=>null,
			enterXR: (opts)=>{
				mockPanes[key].entered.push(opts);
				const xr = opts.xr || navigator.xr;
				return xr.requestSession('immersive-vr', {}).then((s)=>{ mockPanes[key].sessions.push(s); });
			},
		}), []);
		return <div className={`fake-${key}`} />;
	});
	return { __esModule: true, default: C };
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
	await act(async ()=>{ await new Promise((r)=>setTimeout(r, 350)); await tick(); });
	expect(mockPanes[module].entered).toHaveLength(1);
	return mockPanes[module].entered[0];
}

test('换模块:旧会话结束那一刻就申请新会话(新模块还没画好);画好后交给新模块,不再另外申请', async ()=>{
	const s1 = fakeSession('s1');
	const s2 = fakeSession('s2');
	const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1).mockResolvedValueOnce(s2), isSessionSupported: ()=>Promise.resolve(true) };
	const opts = await startIn('chart3d', xr);
	let exitFn = null;
	opts.panel.bindExit((o)=>{ exitFn = o; });
	// 面板「更多」页点「天文馆」
	await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
	expect(exitFn).toEqual({ fade: true });
	// 引擎渐暗完、会话结束 → onEnd
	await act(async ()=>{ opts.onEnd(); await tick(); });
	expect(xr.requestSession).toHaveBeenCalledTimes(2);       // 当场申请了,天文馆还没画好
	expect(mockPanes.planetarium.entered).toHaveLength(0);
	// 天文馆加载了好几秒才画好
	await act(async ()=>{ mockPanes.planetarium.ready = true; await new Promise((r)=>setTimeout(r, 350)); await tick(); });
	expect(mockPanes.planetarium.entered).toHaveLength(1);
	expect(mockPanes.planetarium.entered[0].xr).toBeTruthy();
	expect(mockPanes.planetarium.sessions[0]).toBe(s2);           // 交出的就是拿着的那个
	expect(xr.requestSession).toHaveBeenCalledTimes(2);       // 没再另外申请
	expect(s2.ended).toBe(0);
});

test('加载途中用户按系统键退出(拿着的会话结束):不再自动进;新会话被拒(过了宽限):照旧弹入口', async ()=>{
	const s1 = fakeSession('s1');
	const s2 = fakeSession('s2');
	const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1).mockResolvedValueOnce(s2), isSessionSupported: ()=>Promise.resolve(true) };
	const opts = await startIn('chart3d', xr);
	await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
	await act(async ()=>{ opts.onEnd(); await tick(); });
	await act(async ()=>{ s2.fire('end'); await tick(); });
	await act(async ()=>{ mockPanes.planetarium.ready = true; await new Promise((r)=>setTimeout(r, 700)); await tick(); });
	expect(mockPanes.planetarium.entered).toHaveLength(0);
	expect(xr.requestSession).toHaveBeenCalledTimes(2);
});

test('新会话申请被拒:新模块画好后照常自己申请(被拒就弹入口),不卡在加载画面', async ()=>{
	const s1 = fakeSession('s1');
	const denied = Object.assign(new Error('需要点按'), { name: 'NotAllowedError' });
	const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1).mockRejectedValue(denied), isSessionSupported: ()=>Promise.resolve(true) };
	const opts = await startIn('chart3d', xr);
	await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
	await act(async ()=>{ opts.onEnd(); await tick(); });
	await act(async ()=>{ mockPanes.planetarium.ready = true; await new Promise((r)=>setTimeout(r, 350)); await tick(); });
	expect(mockPanes.planetarium.entered).toHaveLength(1);
	expect(mockPanes.planetarium.entered[0].xr).toBeUndefined();
	expect(xr.requestSession).toHaveBeenCalledTimes(3);
	expect(host.querySelector('[role="dialog"]')).toBeTruthy();   // 被拒:弹入口,扳机一下再进
});

test('新模块载入失败:拿着的接力会话当场关掉、改弹入口(不在加载画面里干等)', async ()=>{
	const s1 = fakeSession('s1');
	const s2 = fakeSession('s2');
	const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1).mockResolvedValueOnce(s2), isSessionSupported: ()=>Promise.resolve(true) };
	const opts = await startIn('chart3d', xr);
	await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
	await act(async ()=>{ opts.onEnd(); await tick(); });
	expect(host.querySelector('[role="dialog"]')).toBeFalsy();
	await act(async ()=>{ mockPanes.planetarium.failed = true; await new Promise((r)=>setTimeout(r, 400)); await tick(); });
	expect(s2.ended).toBe(1);
	expect(mockPanes.planetarium.entered).toHaveLength(0);
	expect(host.querySelector('[role="dialog"]')).toBeTruthy();
});

test('加载途中卸载应用:拿着的会话关掉', async ()=>{
	const s1 = fakeSession('s1');
	const s2 = fakeSession('s2');
	const xr = { requestSession: jest.fn().mockResolvedValueOnce(s1).mockResolvedValueOnce(s2), isSessionSupported: ()=>Promise.resolve(true) };
	const opts = await startIn('chart3d', xr);
	await act(async ()=>{ opts.panel.act('module:planetarium'); await tick(); });
	await act(async ()=>{ opts.onEnd(); await tick(); });
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	expect(s2.ended).toBe(1);
});
