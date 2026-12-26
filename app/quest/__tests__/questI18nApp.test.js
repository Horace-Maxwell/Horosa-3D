// 平面画面的界面语言:缺省英文;顶栏的语言按钮切到中文、字跟着换、存进本机;再切回英文。
// 模块名 / 时间步长 / 界面大小这些常量里的字是取值器,切了语言不用重载就跟着换。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';

// 计算引擎停在「启动中」:顶栏 + 启动屏照常画,不真去起引擎、也不排盘
jest.mock('../engine/engineClient', ()=>({
	getEngine: ()=>({
		getState: ()=>({ ready: false, stage: 'runtime', timings: {} }),
		subscribe: ()=>()=>{},
		start: ()=>{},
		release: ()=>{},
	}),
}));
jest.mock('../xr/xrSupport', ()=>({ immersiveSupported: ()=>Promise.resolve(false) }));

const LANG_KEY = 'horosa.quest.lang.v1';

let host;
let QuestApp;
let i18n;
beforeAll(()=>{
	window.localStorage.removeItem(LANG_KEY);
	i18n = require('../questI18n');
	i18n.reloadLang();
	QuestApp = require('../QuestApp').default;
});
beforeEach(()=>{ host = document.createElement('div'); document.body.appendChild(host); });
afterEach(()=>{
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	host.remove();
	i18n.setLang('en');
});

const buttons = ()=>Array.from(host.querySelectorAll('button'));
const btn = (text)=>buttons().find((b)=>b.textContent.trim() === text);
const click = (el)=>act(()=>{ el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
// 挂上后把启动时的异步收尾(找头显所在城市、问能不能沉浸)放完,免得更新落在 act 外
const mount = ()=>act(async ()=>{
	ReactDOM.render(<QuestApp />, host);
	for(let i = 0; i < 5; i += 1){ await new Promise((r)=>setTimeout(r, 0)); }
});

test('缺省英文:顶栏、模块名、启动屏都是英文,根元素 lang = en', async ()=>{
	expect(i18n.getLang()).toBe('en');
	await mount();
	const text = host.textContent;
	expect(text).toContain('Planetarium');
	expect(text).toContain('3D chart');
	expect(text).toContain('Primary directions');
	expect(text).toContain('Loading the runtime');
	expect(text).toContain('About');
	expect(text).not.toContain('天文馆');
	expect(document.documentElement.lang).toBe('en');
	// 语言按钮写的是「另一种」语言
	expect(btn('中文')).toBeTruthy();
	expect(btn('English')).toBeFalsy();
});

test('顶栏语言按钮:切到中文,字跟着换并存进本机;再点切回英文', async ()=>{
	await mount();
	click(btn('中文'));
	expect(i18n.getLang()).toBe('zh');
	expect(window.localStorage.getItem(LANG_KEY)).toBe('zh');
	expect(document.documentElement.lang).toBe('zh-CN');
	const text = host.textContent;
	expect(text).toContain('天文馆');
	expect(text).toContain('3D 星盘');
	expect(text).toContain('主限法天球');
	expect(text).toContain('载入计算环境');
	expect(text).toContain('关于');
	expect(text).not.toContain('Planetarium');
	expect(btn('English')).toBeTruthy();

	click(btn('English'));
	expect(i18n.getLang()).toBe('en');
	expect(window.localStorage.getItem(LANG_KEY)).toBe('en');
	expect(document.documentElement.lang).toBe('en');
	expect(host.textContent).toContain('Planetarium');
});

test('存过中文:下次打开按中文', ()=>{
	window.localStorage.setItem(LANG_KEY, 'zh');
	expect(i18n.reloadLang()).toBe('zh');
	window.localStorage.setItem(LANG_KEY, 'xx');
	expect(i18n.reloadLang()).toBe('en');
});

test('常量里的字跟着语言走:模块名、时间步长、界面大小、沉浸面板状态', ()=>{
	const { MODULES } = require('../questModules');
	const { TIME_STEPS, profileDisplayName } = require('../questProfile');
	const { SCALE_PRESETS } = require('../questScale');
	const { buildXrPanelState } = require('../questXrBridge');
	const p = { id: 'now', name: '此刻', date: '2026-12-10', time: '12:00:00', zone: '+08:00', place: { name: '北京' } };

	expect(MODULES.map((m)=>m.label)).toEqual(['Planetarium', '3D chart', 'Primary directions']);
	expect(TIME_STEPS.find((s)=>s.id === 'time:+1d').label).toBe('+1 d');
	expect(SCALE_PRESETS.find((s)=>s.key === 'auto').label).toBe('Interface size: auto');
	expect(profileDisplayName(p)).toBe('Now');
	expect(profileDisplayName({ id: 'x' })).toBe('Untitled');
	expect(profileDisplayName({ id: 'x', name: '客户甲' })).toBe('客户甲');   // 用户起的名字原样
	let s = buildXrPanelState({ profile: p, profiles: [], module: 'chart3d' });
	expect(s.title).toBe('3D chart');
	expect(s.time.nowLabel).toBe('Chart for now');
	expect(s.modules.map((m)=>m.label)).toEqual(['Planetarium', '3D chart', 'Primary directions']);

	i18n.setLang('zh');
	expect(MODULES.map((m)=>m.label)).toEqual(['天文馆', '3D 星盘', '主限法天球']);
	expect(TIME_STEPS.find((s)=>s.id === 'time:+1d').label).toBe('+1日');
	expect(SCALE_PRESETS.find((s)=>s.key === 'auto').label).toBe('界面大小：自动');
	expect(profileDisplayName(p)).toBe('此刻');
	s = buildXrPanelState({ profile: p, profiles: [], module: 'chart3d' });
	expect(s.title).toBe('3D 星盘');
	expect(s.time.nowLabel).toBe('起此刻的盘');
	// 存的 id 不随语言变
	expect(MODULES.map((m)=>m.key)).toEqual(['planetarium', 'chart3d', 'pdsphere']);
	expect(TIME_STEPS.map((x)=>x.id)).toContain('time:-10m');
});

test('关于面板与命盘校验说明:英文写法', ()=>{
	const { validateProfile } = require('../questProfile');
	const { THIRD_PARTY } = require('../AboutPanel');
	expect(validateProfile({ date: '1990-02-30', time: '08:00', zone: '+08:00', place: { gpsLat: 1, gpsLon: 1 } }).errors.date).toBe('This date doesn’t exist');
	expect(THIRD_PARTY.find((t)=>t.key === 'Swiss Ephemeris').name).toBe('Swiss Ephemeris');
	i18n.setLang('zh');
	expect(THIRD_PARTY.find((t)=>t.key === 'Swiss Ephemeris').name).toBe('瑞士星历表(Swiss Ephemeris)');
});
