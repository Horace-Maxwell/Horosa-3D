// 天文馆里「起盘」、换命盘、换页:页面把此刻的时间地点交给应用,应用另起一盘(不动、不存原来的),换到要看的那一页。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { setLang } from '../questI18n';
import { toEn } from '../uiEnglish';
import { i18nScopeOf } from '../../utils/scriptModeScope';

const mockCharts = [];
jest.mock('../engine/engineClient', ()=>({ getEngine: ()=>({ getState: ()=>({ ready: true, stage: 'ready', timings: {} }), subscribe: ()=>()=>{}, start: ()=>{}, release: ()=>{} }) }));
jest.mock('../../services/astro', ()=>({ fetchChart: (p)=>new Promise((done)=>{ mockCharts.push({ p, done: ()=>done({ Result: { params: {}, objects: [] } }) }); }) }));
jest.mock('../xr/xrSupport', ()=>({ immersiveSupported: ()=>Promise.resolve(false) }));
const mockSeen = {};
function mockPane(key){
	const { forwardRef } = require('react');   // eslint-disable-line global-require
	return { __esModule: true, default: forwardRef((props, ref)=>{ mockSeen[key] = props; return <div className={`fake-${key}`} />; }), preload: ()=>Promise.resolve() };
}
jest.mock('../panes/PlanetariumPane', ()=>mockPane('planetarium'));
jest.mock('../panes/Chart3DPane', ()=>mockPane('chart3d'));
jest.mock('../panes/PdSpherePane', ()=>mockPane('pdsphere'));

const place = { name: '北京', en: 'Beijing', region: '中国', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 };
const A = { id: 'a', name: '示例甲', date: '1990-06-15', time: '08:30:00', zone: '+08:00', zoneAuto: true, place };
const B = { ...A, id: 'b', name: '示例乙', date: '1985-01-02' };
const tick = async ()=>{ for(let i = 0; i < 6; i += 1){ await new Promise((r)=>setTimeout(r, 0)); } };

let host, height;
beforeEach(async ()=>{
	setLang('zh');
	height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(){ return 800; } });
	localStorage.setItem('horosa.quest.profiles.v1', JSON.stringify([A, B]));
	localStorage.setItem('horosa.quest.session.v1', JSON.stringify({ profileId: 'a', module: 'planetarium' }));
	mockCharts.length = 0;
	Object.keys(mockSeen).forEach((k)=>{ delete mockSeen[k]; });
	host = document.createElement('div');
	document.body.appendChild(host);
	const QuestApp = require('../QuestApp').default;   // eslint-disable-line global-require
	await act(async ()=>{ ReactDOM.render(<QuestApp />, host); await tick(); });
	await act(tick);
});
afterEach(()=>{
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	host.remove();
	if(height){ Object.defineProperty(HTMLElement.prototype, 'clientHeight', height); }
	setLang('en');
});

test('天文馆拿到当前命盘与存过的命盘;在那里换一盘 = 应用换当前命盘;能从那里打开命盘面板', async ()=>{
	const { desk } = mockSeen.planetarium;
	expect([desk.module, desk.profile.id, desk.profiles.map((p)=>p.id)]).toEqual(['planetarium', 'a', ['a', 'b']]);
	await act(async ()=>{ desk.pick(B); await tick(); });
	expect(mockSeen.planetarium.desk.profile.id).toBe('b');
	expect(mockSeen.planetarium.fields.date.value.format('YYYY-MM-DD')).toBe('1985-01-02');
	act(()=>{ mockSeen.planetarium.desk.manage(); });
	expect(host.querySelector('.quest-sheet[role=dialog]')).toBeTruthy();
});

test('页面英文按哪一页查对照:跟着模块走,弹到 body 下的浮层也在里面', async ()=>{
	const pop = document.createElement('div');
	document.body.appendChild(pop);
	expect(i18nScopeOf(pop).split(' ')[0]).toBe('planetarium');
	expect(toEn('天顶', i18nScopeOf(pop))).toBe('Zenith');
	await act(async ()=>{ mockCharts[0].done(); window.dispatchEvent(new CustomEvent('horosa:navigate', { detail: { key: 'chart3d' } })); await tick(); });
	expect(i18nScopeOf(pop).split(' ')[0]).toBe('astrochart3D');
	expect(toEn('天顶', i18nScopeOf(pop))).toBe('Midheaven');
	await act(async ()=>{ window.dispatchEvent(new CustomEvent('horosa:navigate', { detail: { key: 'pdsphere' } })); await tick(); });
	expect(i18nScopeOf(pop).split(' ')[0]).toBe('direction');
	pop.remove();
});

test('起盘:换页与新盘一起生效,新页面不先画一遍旧盘;新盘没存、没名字,原来那盘还在', async ()=>{
	await act(async ()=>{ mockCharts[0].done(); await tick(); });
	const { fieldsAtMoment } = require('../stubs/skyMoment');   // eslint-disable-line global-require
	const { fields, onCast } = mockSeen.planetarium;
	const t = fields.time.value.clone();
	t.addDate(3);
	const next = fieldsAtMoment(fields, { time: t, lat: 51.4779, lon: 0, place: '格林尼治' });
	await act(async ()=>{
		ReactDOM.unstable_batchedUpdates(()=>{ window.dispatchEvent(new CustomEvent('horosa:navigate', { detail: { key: 'chart3d' } })); onCast(next); });
		await tick();
	});
	expect(host.querySelector('.fake-chart3d')).toBeNull();      // 旧盘已撤,新盘还没算出来
	expect(host.querySelector('.quest-placeholder').textContent).toBe('正在排盘…');
	expect(mockCharts).toHaveLength(2);
	await act(async ()=>{ mockCharts[1].done(); await tick(); });
	await act(tick);
	expect(mockSeen.chart3d.fields.gpsLat.value).toBe(51.4779);
	expect(host.querySelector('.quest-profile-chip-name').textContent).toBe('未命名');
	expect(host.querySelector('.quest-profile-chip-summary').textContent).toMatch(/^1990-06-18 08:30 · 格林尼治$/);
	expect(JSON.parse(localStorage.getItem('horosa.quest.profiles.v1')).map((p)=>p.id)).toEqual(['a', 'b']);
	// 头显版没有的页:不理
	act(()=>{ window.dispatchEvent(new CustomEvent('horosa:navigate', { detail: { key: 'dianji' } })); });
	expect(host.querySelector('.quest-module.is-active').textContent).toBe('3D 星盘');
});

test('平面上排盘:存满了照样看得到这一盘,说清楚没有存;存着的一张也不少', async ()=>{
	const KEY = 'horosa.quest.profiles.v1', full = Array.from({ length: 200 }, (_, i)=>({ ...A, id: `f${i}`, name: `第${i}张` }));
	localStorage.setItem(KEY, JSON.stringify(full));
	act(()=>{ mockSeen.planetarium.desk.manage(); });
	const button = (text)=>Array.from(host.querySelectorAll('.quest-sheet-actions button')).find((b)=>b.textContent.replace(/\s/g, '') === text);
	await act(async ()=>{ button('另存为新命盘').click(); await tick(); });
	expect(document.body.textContent).toContain('最多存 200 个,这一盘没有存。先删掉几个');
	expect(JSON.parse(localStorage.getItem(KEY)).map((p)=>p.id)).toEqual(full.map((p)=>p.id));
	expect(host.querySelector('.quest-profile-chip-name').textContent).toBe('示例甲'); expect(host.querySelector('.quest-sheet')).toBeNull();
});
