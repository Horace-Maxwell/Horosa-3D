// 打开时引擎还没起来:天文馆有存货就直接进;要命盘的先看缓存里有没有那一盘,有就进、引擎起来以后也不重排,没有才催引擎。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';

const mockEngine = { ready: false, subs: new Set(), released: [], start: jest.fn() };
const mockCast = { hit: null, asked: 0, peeked: 0 };
jest.mock('../engine/engineClient', ()=>({ getEngine: ()=>({
	getState: ()=>({ ready: mockEngine.ready, stage: mockEngine.ready ? 'ready' : 'boot', timings: {} }), subscribe: (f)=>{ mockEngine.subs.add(f); return ()=>mockEngine.subs.delete(f); },
	start: mockEngine.start, release: (ms = 0)=>mockEngine.released.push(ms),
}) }));
jest.mock('../../services/astro', ()=>{
	const give = ()=>(mockCast.hit ? { Result: { params: {}, objects: [], mark: mockCast.hit } } : null);
	return { fetchChart: ()=>{ mockCast.asked += 1; return Promise.resolve(give()); }, cachedChart: ()=>{ mockCast.peeked += 1; return Promise.resolve(give()); } };
});
jest.mock('../xr/xrSupport', ()=>({ immersiveSupported: ()=>Promise.resolve(true) }));
jest.mock('../questXrBridge', ()=>({ ...jest.requireActual('../questXrBridge'), launchedAsApp: ()=>true }));
jest.mock('../questStock', ()=>({ ...jest.requireActual('../questStock'), stocked: ()=>mockStocked.yes }));
const mockStocked = { yes: true };
const mockPanes = {};
function mockFakePane(key){
	const { forwardRef, useImperativeHandle } = require('react');      // eslint-disable-line global-require
	const C = forwardRef((props, ref)=>{
		mockPanes[key].props = props;
		useImperativeHandle(ref, ()=>({ isReady: ()=>true, loadFailed: ()=>false, xrSurface: ()=>null, enterXR: (opts)=>mockPanes[key].fails ? Promise.reject(new Error('坏了')) : opts.xr.requestSession('immersive-vr', {}).then((s)=>{ mockPanes[key].opts = opts; opts.panel.bindExit(()=>Promise.resolve(s.end())); }) }), []);
		return <div className={`fake-${key}`} />;
	});
	return { __esModule: true, default: C, preload: ()=>Promise.resolve(), keepStocked: (a)=>{ mockPanes[key].kept = a; return ()=>{}; } };
}
jest.mock('../panes/PlanetariumPane', ()=>mockFakePane('planetarium'));
jest.mock('../panes/Chart3DPane', ()=>mockFakePane('chart3d'));
jest.mock('../panes/PdSpherePane', ()=>mockFakePane('pdsphere'));

const wait = (ms = 0)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); });
const until = async (ok, what)=>{ for(let i = 0; i < 60 && !ok(); i += 1){ await wait(50); } if(!ok()){ throw new Error(`等不到:${what}`); } };
const HOME = { id: 'home', name: '家', date: '2001-02-03', time: '04:05:00', zone: '+08:00', zoneAuto: true, place: { name: '北京', en: 'Beijing', region: '中国', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 } };
let host, height;
const mount = async (module)=>{
	localStorage.setItem('horosa.quest.profiles.v1', JSON.stringify([HOME]));
	localStorage.setItem('horosa.quest.session.v1', JSON.stringify({ profileId: 'home', module }));
	const QuestApp = require('../QuestApp').default;      // eslint-disable-line global-require
	await act(async ()=>{ ReactDOM.render(<QuestApp />, host); });
};
const engineUp = ()=>act(async ()=>{ mockEngine.ready = true; mockEngine.subs.forEach((f)=>f({ ready: true, stage: 'ready', timings: {} })); });
beforeEach(()=>{
	height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(){ return 800; } });
	localStorage.clear(); Object.assign(mockEngine, { ready: false, released: [] }); mockEngine.subs.clear(); Object.assign(mockCast, { hit: null, asked: 0, peeked: 0 }); mockStocked.yes = true;
	['planetarium', 'chart3d', 'pdsphere'].forEach((k)=>{ mockPanes[k] = {}; });
	const live = { renderState: {}, addEventListener(){}, removeEventListener(){}, end: ()=>Promise.resolve(), updateRenderState(){}, requestReferenceSpace: ()=>Promise.resolve({}), requestAnimationFrame: ()=>1, cancelAnimationFrame(){} };
	Object.defineProperty(navigator, 'xr', { value: { requestSession: ()=>Promise.resolve(live), isSessionSupported: ()=>Promise.resolve(true) }, configurable: true });
	host = document.createElement('div'); document.body.appendChild(host);
});
afterEach(()=>{
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	host.remove(); delete navigator.xr;
	if(height){ Object.defineProperty(HTMLElement.prototype, 'clientHeight', height); }
});

test('天文馆:有存货,引擎没起也进得去;没有就等引擎', async ()=>{
	await mount('planetarium');
	await until(()=>mockPanes.planetarium.opts, '进天文馆');
	expect(mockEngine.ready).toBe(false); expect(mockCast.asked).toBe(0);
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	mockPanes.planetarium = {}; mockStocked.yes = false;
	await mount('planetarium'); await wait(300);
	expect(mockPanes.planetarium.opts).toBe(undefined);
	await engineUp();
	await until(()=>mockPanes.planetarium.opts, '引擎好了再进');
});
test('要命盘的:缓存里有就先进,引擎起来以后不重排、画着的不换', async ()=>{
	mockCast.hit = 'cached';
	await mount('chart3d');
	await until(()=>mockPanes.chart3d.opts, '进三维星盘');
	expect(mockEngine.ready).toBe(false);
	const drawn = mockPanes.chart3d.props.chartObj || mockPanes.chart3d.props.value;
	await engineUp(); await wait(200);
	expect([mockCast.peeked, mockCast.asked]).toEqual([1, 0]);
	expect(mockPanes.chart3d.props.chartObj || mockPanes.chart3d.props.value).toBe(drawn);
});
test('要命盘的:缓存里没有,马上催引擎;引擎好了照常排', async ()=>{
	await mount('chart3d'); await wait(200);
	expect(mockEngine.released).toContain(0); expect(mockPanes.chart3d.opts).toBe(undefined);
	mockCast.hit = 'made';
	await engineUp();
	await until(()=>mockPanes.chart3d.opts, '进三维星盘');
	expect([mockCast.peeked, mockCast.asked]).toEqual([1, 1]);
});
const NEXT = 'horosa.quest.nextOpen.v1', panel = (key)=>mockPanes[key].opts.panel;
test('要命盘的那一页从缓存里开、引擎还没起来就出了错:去天文馆等引擎,不把应用关掉', async ()=>{
	mockCast.hit = 'cached'; mockStocked.yes = false; mockPanes.chart3d.fails = true;
	const quiet = jest.spyOn(console, 'error').mockImplementation(()=>{});
	const real = navigator.xr.requestSession, session = await real(), end = jest.spyOn(session, 'end');
	window.HorosaXrBoot = { state: 'live', session, promise: Promise.resolve(session), painter: null, setStatus(){}, getStatus: ()=>({}), marks: {} };
	try{
		await mount('chart3d');
		await until(()=>JSON.parse(localStorage.getItem('horosa.quest.session.v1')).module === 'planetarium', '换到天文馆');
		expect(end).not.toHaveBeenCalled(); expect(mockEngine.released).toContain(0);
		await engineUp();
		await until(()=>mockPanes.planetarium.opts, '引擎好了进天文馆');
		expect(end).not.toHaveBeenCalled();
	}finally{ delete window.HorosaXrBoot; quiet.mockRestore(); }
});
test('引擎还没起来就换了一盘、缓存里又没有:写着正在排盘,不拿上一盘充数;引擎起不来照实说', async ()=>{
	mockCast.hit = 'cached';
	await mount('chart3d');
	await until(()=>mockPanes.chart3d.opts, '进三维星盘');
	mockCast.hit = null;
	await act(async ()=>{ panel('chart3d').act('time:+1d'); }); await wait(700);
	expect(mockCast.peeked).toBeGreaterThan(1);
	expect(panel('chart3d').getState('home').busy).toBe(true);
	await act(async ()=>{ mockEngine.subs.forEach((f)=>f({ ready: false, stage: 'failed', error: 'x', timings: {} })); });
	expect(panel('chart3d').getState('home').busy).toBe(false); expect(host.textContent).toMatch(/calculation engine stopped|计算引擎停了/);
});
test('记给下次打开的,是下次真会开的那一盘:起了没存的不算;换了盘,上一笔当场作废', async ()=>{
	await mount('planetarium'); await engineUp();
	await until(()=>mockPanes.planetarium.kept, '开始存');
	expect(mockPanes.planetarium.kept).toMatchObject({ live: false }); expect(mockPanes.planetarium.kept.fields.name.value).toBe('家');
	localStorage.setItem(NEXT, '{"engine":"x"}');
	mockPanes.planetarium.kept = null;
	const act1 = (id)=>act(async ()=>{ panel('planetarium').act(id); });
	await act1('chart:new'); for(const c of '199007040905'){ await act1(`chart:n:${c}`); }
	await act1('chart:cast'); await wait(50);
	expect(localStorage.getItem(NEXT)).toBe('null');
	await until(()=>mockPanes.planetarium.kept, '重新开始存');
	expect(JSON.parse(localStorage.getItem('horosa.quest.session.v1')).profileId).not.toBe('home');
	expect(mockPanes.planetarium.kept.live).toBe(true);      // 那一盘没存:下次打开是「此刻」
});
