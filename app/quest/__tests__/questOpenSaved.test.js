// 带着存过的命盘、不落在天文馆开机:起盘那一整段都用真的(services/astro → request → 去重缓存 → 本地计算接口),只有计算引擎是替身。
// 出过的事:引擎还没起来时先问了一声缓存,问的却是会真去算的接口,拿到「还没开始排盘」的空盘,又被去重缓存记下 ——
// 引擎起来以后再问,一直是那张空盘,页面写「没能算出这一盘」。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { getEngine } from '../engine/engineClient';
import { installQuestRoutes } from '../engine/routes';
import QuestApp from '../QuestApp';

const mockEngine = { ready: false, subs: new Set(), asked: [] };
const mockTell = ()=>({ ready: mockEngine.ready, stage: mockEngine.ready ? 'ready' : 'boot', timings: {} });
jest.mock('../engine/engineClient', ()=>({ getEngine: ()=>({
	getState: ()=>mockTell(), subscribe: (f)=>{ mockEngine.subs.add(f); return ()=>mockEngine.subs.delete(f); }, start: ()=>{}, release: ()=>{},
	call: (path, body)=>{ mockEngine.asked.push(path); return Promise.resolve(path === '/' ? { params: { ...body }, objects: [{ id: 'Sun' }] } : {}); },
}) }));
jest.mock('../xr/xrSupport', ()=>({ immersiveSupported: ()=>Promise.resolve(false) }));
const mockPanes = {};
function mockFakePane(key){
	const { forwardRef, useImperativeHandle } = require('react');      // eslint-disable-line global-require
	const C = forwardRef((props, ref)=>{ mockPanes[key] = props; useImperativeHandle(ref, ()=>({ isReady: ()=>true, loadFailed: ()=>false, xrSurface: ()=>null }), []); return <div className={`fake-${key}`} />; });
	return { __esModule: true, default: C, preload: ()=>Promise.resolve(), keepStocked: ()=>()=>{} };
}
jest.mock('../panes/PlanetariumPane', ()=>mockFakePane('planetarium'));
jest.mock('../panes/Chart3DPane', ()=>mockFakePane('chart3d'));
jest.mock('../panes/PdSpherePane', ()=>mockFakePane('pdsphere'));

const wait = (ms = 0)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); });
const until = async (ok, what)=>{ for(let i = 0; i < 60 && !ok(); i += 1){ await wait(50); } if(!ok()){ throw new Error(`等不到:${what};页面上写着:${host.textContent}`); } };
// 三页各用各的日子:内存里那几层缓存是同一份,免得后一页沾前一页的光
const SAVED = { id: 'saved', name: 'North', date: '1985-03-12', time: '14:20:00', zone: '+08:00', zoneAuto: true, place: { name: '北京', en: 'Beijing', gpsLat: 39.9042, gpsLon: 116.4074, lat: '39n54', lon: '116e24' } };
let host, height;
const engineUp = ()=>act(async ()=>{ mockEngine.ready = true; mockEngine.subs.forEach((f)=>f(mockTell())); });

describe.each([['chart3d', '1985-03-12'], ['pdsphere', '1986-04-13'], ['planetarium', '1987-05-14']])('开机落在 %s', (module, date)=>{
	let off;
	beforeEach(()=>{
		height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
		Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(){ return 800; } });
		localStorage.clear(); Object.assign(mockEngine, { ready: false, asked: [] }); mockEngine.subs.clear();
		Object.keys(mockPanes).forEach((k)=>{ delete mockPanes[k]; });
		localStorage.setItem('horosa.quest.profiles.v1', JSON.stringify([{ ...SAVED, date }]));
		localStorage.setItem('horosa.quest.session.v1', JSON.stringify({ profileId: 'saved', module }));
		host = document.createElement('div'); document.body.appendChild(host);
	});
	afterEach(()=>{ off(); act(()=>{ ReactDOM.unmountComponentAtNode(host); }); host.remove(); if(height){ Object.defineProperty(HTMLElement.prototype, 'clientHeight', height); } });

	test('引擎晚一步起来:存过的盘照样算得出来', async ()=>{
		off = installQuestRoutes(getEngine(), { holdCharts: true });
		await act(async ()=>{ ReactDOM.render(<QuestApp />, host); });
		await wait(300);
		expect(mockEngine.asked).toEqual([]);
		await engineUp();
		await until(()=>mockPanes[module], '这一页露面');
		if(module !== 'planetarium'){
			await until(()=>mockEngine.asked.includes('/'), '起盘');
			await until(()=>Object.values(mockPanes[module]).some((v)=>v && v.objects), '盘交到这一页');
		}
		await wait(100);
		expect(host.textContent).not.toMatch(/没能算出|couldn’t|could not/i);
	});
});
