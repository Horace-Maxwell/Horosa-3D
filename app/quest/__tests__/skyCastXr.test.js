// 头显里「起 3D 星盘 / 起主限天球」:天空是真的天文馆页与引擎,从按钮的编号到交给应用的那一盘。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { message } from 'antd';
import { registerLocalComputeRoute } from '../../utils/localCompute';
import { fieldsToParams } from '../../models/astro/fields';
import { profileToFields, skyProfile } from '../questProfile';
import { runXrAction } from '../questXrBridge';
import { setLang } from '../questI18n';
import { ephemerisOf, skyFiles } from './helpers/skyPage';

jest.mock('../../components/planetarium/sky/SkyRenderer', ()=>({ ...jest.requireActual('../../components/planetarium/sky/SkyRenderer'), SkyRenderer: jest.requireActual('./helpers/skyPage').BlankRenderer }));
jest.mock('../../components/planetarium/sky/overlay', ()=>({ Overlay: jest.requireActual('./helpers/skyPage').BlankOverlay }));
jest.mock('../../components/planetarium/SkySubject', ()=>jest.requireActual('../stubs/skySubject'));
jest.mock('../../components/projection', ()=>jest.requireActual('../stubs/projection'));
jest.mock('../../components/projection/FlattenMenu', ()=>jest.requireActual('../stubs/flattenMenu'));
jest.mock('../../utils/skyMoment', ()=>jest.requireActual('../stubs/skyMoment'));
jest.mock('../../utils/pageScreenshot', ()=>jest.requireActual('../stubs/pageScreenshot'));
jest.mock('../../components/amap/GeoCoordModal', ()=>jest.requireActual('../stubs/geoCoordModal'));
const mockEnter = { bridge: null };
jest.mock('../xr/skyTarget', ()=>({ enterSkyXR: (bridge)=>{ mockEnter.bridge = bridge; return Promise.resolve('live'); } }), { virtual: true });

global.React = React;     // 桌面版页面按新写法写 JSX,测试环境按旧写法编译
const Pane = require('../panes/PlanetariumPane');

const BEIJING = { name: '北京', en: 'Beijing', region: '中国', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 };
const SYDNEY = { name: '悉尼', en: 'Sydney', region: '澳大利亚', lat: '33s52', lon: '151e12', gpsLat: -33.8688, gpsLon: 151.2093 };
const P = { id: 'a', name: '示例甲', date: '2026-12-10', time: '13:31:20', zone: '+08:00', zoneAuto: true, place: BEIJING };
const wait = (ms = 0)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); });
const until = async (ok)=>{ for(let i = 0; i < 60 && !ok(); i += 1){ await wait(30); } expect(ok()).toBe(true); };
const ref = React.createRef();
let host, offs;
beforeEach(()=>{
	setLang('zh'); localStorage.clear(); mockEnter.bridge = null;
	offs = [registerLocalComputeRoute('/planetarium/ephem', async (b)=>ephemerisOf(b)), registerLocalComputeRoute('/planetarium/events', async ()=>({ events: [] }))];
	global.fetch = jest.fn(skyFiles);
	jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(()=>null);
	jest.spyOn(message, 'info').mockImplementation(()=>{});
	host = document.createElement('div'); document.body.appendChild(host);
});
afterEach(async ()=>{
	act(()=>{ ReactDOM.unmountComponentAtNode(host); }); host.remove(); offs.forEach((f)=>f());
	await wait(120); jest.restoreAllMocks(); setLang('en');
});
const mount = async (p)=>{
	const fields = profileToFields(p);
	await act(async ()=>{ await Pane.preload(fields); });
	act(()=>{ ReactDOM.render(<Pane.default ref={ref} height={800} fields={fields} desk={{ module: 'planetarium', profile: p, profiles: [p], pick: ()=>{}, manage: ()=>{} }} />, host); });
	await until(()=>ref.current.isReady());
	await wait(60);
	await act(async ()=>{ await ref.current.enterXR({}); });
	return mockEnter.bridge.current;
};
const press = (id, more = {})=>{
	const c = { profile: P, module: 'planetarium', surface: ref.current.xrSurface(), order: [], ...more };
	c.castSky = jest.fn(()=>c.order.push('cast')); c.switchModule = jest.fn(()=>c.order.push('switch'));
	act(()=>{ expect(runXrAction(id, c)).toBe(true); });
	return c;
};

test('正看着命盘那一刻:盘已经有了,只换过去;挪了时刻:此刻另起一盘,先换盘再换页,设置照旧', async ()=>{
	await mount(P);
	let c = press('cast:chart3d');
	expect(c.order).toEqual(['switch']); expect(c.switchModule).toHaveBeenCalledWith('chart3d');
	act(()=>{ runXrAction('time:+1mo', { surface: ref.current.xrSurface() }); });
	c = press('cast:pdsphere');
	expect(c.order).toEqual(['cast', 'switch']); expect(c.switchModule).toHaveBeenCalledWith('pdsphere');
	const fields = c.castSky.mock.calls[0][0], made = skyProfile(fields, 'new', P);
	expect(made).toEqual({ id: 'new', name: '', date: '2027-01-10', time: '13:31:20', zone: '+08:00', zoneAuto: true, place: BEIJING });
	expect(fieldsToParams(fields)).toEqual(expect.objectContaining({ date: '2027/01/10', time: '13:31:20', lat: '39n54', lon: '116e24', gpsLat: 39.9042 }));
	expect(fields.hsys).toEqual(profileToFields(P).hsys);
});
test('换了地方看:还是那一刻,照那里的钟面、时区、经纬度起盘;起的是引擎此刻的时刻,播放着也一样;英文界面里命盘的地名不变成英文', async ()=>{
	const page = await mount(P);
	act(()=>{ page.goPlace({ name: '悉尼', en: 'Sydney', gpsLat: -33.8688, gpsLon: 151.2093, zone: '+11:00' }); });
	await wait(30);
	let made = skyProfile(press('cast:chart3d').castSky.mock.calls[0][0], 'new', P);
	expect(made).toEqual(expect.objectContaining({ date: '2026-12-10', time: '16:31:20', zone: '+11:00', zoneAuto: true, place: expect.objectContaining({ lat: '33s52', lon: '151e12', gpsLat: -33.8688 }) }));
	const { engine } = mockEnter.bridge.current;
	engine.jd += 1 / 24;      // 播放着:页面手上的时刻还是一秒前的
	made = skyProfile(press('cast:chart3d').castSky.mock.calls[0][0], 'new', P);
	expect(made.time).toMatch(/^17:31:(19|20|21)$/);
	setLang('en');
	expect(skyProfile({ ...press('cast:chart3d').castSky.mock.calls[0][0], gpsLat: { value: 39.9042 }, gpsLon: { value: 116.4074 }, pos: { value: 'Beijing' } }, 'n', P).place).toEqual(expect.objectContaining({ name: '北京', en: 'Beijing' }));
});
test('南纬、涵义星座的盘:在原地起的照样是涵义星座;去了北半球就不是', async ()=>{
	const south = { ...P, place: SYDNEY, zone: '+11:00', southchart: 1 }, page = await mount(south);
	act(()=>{ runXrAction('time:+1d', { surface: ref.current.xrSurface() }); });
	expect(skyProfile(press('cast:chart3d').castSky.mock.calls[0][0], 'n', south)).toEqual(expect.objectContaining({ southchart: 1, place: SYDNEY }));
	act(()=>{ page.goPlace({ name: '北京', en: 'Beijing', gpsLat: 39.9042, gpsLon: 116.4074, zone: '+08:00' }); });
	await wait(30);
	expect(skyProfile(press('cast:chart3d').castSky.mock.calls[0][0], 'n', south)).not.toHaveProperty('southchart');
});
test('天还没画好、认不得的去处、不给起盘的模块:什么都不做', async ()=>{
	const run = (id, surface, module = 'planetarium')=>{ const c = { profile: P, module, surface, castSky: jest.fn(), switchModule: jest.fn() }; expect(runXrAction(id, c)).toBe(true); return c.castSky.mock.calls.length + c.switchModule.mock.calls.length; };
	const cast = ()=>undefined;
	expect([run('cast:chart3d', { cast }), run('cast:chart3d', null), run('cast:chart3d', {}), run('cast:planetarium', { cast: ()=>null }), run('cast:x', { cast: ()=>null }), run('cast:chart3d', { cast: ()=>null }, 'chart3d')]).toEqual([0, 0, 0, 0, 0, 0]);
});
