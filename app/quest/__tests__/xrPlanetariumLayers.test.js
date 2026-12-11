// 天文馆的沉浸面板:平面画面「图层」一栏的全部开关都上了面板(分组、键、中文名与天文馆源码逐项一致),
// 加星等上限几档、「对标专业星图 / 重置图层」;点了交给天文馆自己的同名方法(与平面画面同一套,落盘口径不变)。
import path from 'path';
import { buildXrPanelState, runXrAction } from '../questXrBridge';
import { layoutPanel } from '../xr/xrPanel';
import { setLang } from '../questI18n';

let XR_LAYER_GROUPS;
let XR_MAG_STEPS;
let LAYER_GROUPS;
let DEFAULT_LAYERS;
let STAR_MAG_LIMIT_MIN;
let STAR_MAG_LIMIT_MAX;
let LABEL_SUPERSAMPLE;
beforeAll(()=>{
	setLang('zh');
	// eslint-disable-next-line global-require
	window.BABYLON = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
	// eslint-disable-next-line global-require
	({ LAYER_GROUPS, DEFAULT_LAYERS, STAR_MAG_LIMIT_MIN, STAR_MAG_LIMIT_MAX } = require('../../components/planetarium/babylon/constants'));
	// eslint-disable-next-line global-require
	({ XR_LAYER_GROUPS, XR_MAG_STEPS, LABEL_SUPERSAMPLE } = require('../panes/PlanetariumPane'));
});
afterAll(()=>{ delete window.BABYLON; });

test('面板上的图层与天文馆平面画面的「图层」一栏逐项一致(组、键、中文名、次序);每个键都是天文馆认的图层', ()=>{
	expect(XR_LAYER_GROUPS.map((g)=>g.id)).toEqual(LAYER_GROUPS.map((g)=>g.id));
	XR_LAYER_GROUPS.forEach((g, i)=>{
		expect(g.chips.map(([k, zh])=>[k, zh])).toEqual(LAYER_GROUPS[i].chips.map(([k, zh])=>[k, zh]));
		g.chips.forEach(([k, , en])=>{
			expect(Object.prototype.hasOwnProperty.call(DEFAULT_LAYERS, k)).toBe(true);
			expect(en).toBeTruthy();
		});
		expect(['show', 'circles', 'marks']).toContain(g.page);
	});
	XR_MAG_STEPS.forEach((v)=>{
		expect(v).toBeGreaterThanOrEqual(STAR_MAG_LIMIT_MIN);
		expect(v).toBeLessThanOrEqual(STAR_MAG_LIMIT_MAX);
	});
	expect(XR_MAG_STEPS[XR_MAG_STEPS.length - 1]).toBe(STAR_MAG_LIMIT_MAX);   // 最后一档 = 全部
	// 名牌纹理倍数在天文馆渲染核心载入前就设好(补丁里按它画字)
	expect(window.HOROSA_LABEL_SUPERSAMPLE).toBe(LABEL_SUPERSAMPLE);
	expect(LABEL_SUPERSAMPLE).toBe(4);
});

test('给了分组:面板按组出行(不再一整排平铺);星等 / 预设 / 开关点了交给模块', ()=>{
	const log = [];
	const surface = {
		toggles: {
			list: ()=>[{ id: 'toggle:stars', label: '恒星', on: true }],
			groups: ()=>[{ page: 'show', label: '天体', items: [{ id: 'toggle:stars', label: '恒星', on: true }] }, { page: 'marks', label: '刻度', items: [{ id: 'toggle:coordLabels', label: '坐标数字', on: false }] }],
			toggle: (k)=>log.push(['toggle', k]),
		},
		mag: { options: ()=>[{ id: 'mag:4', label: '4 等', active: true }, { id: 'mag:6.5', label: '全部' }], set: (v)=>log.push(['mag', v]) },
		presets: { options: ()=>[{ id: 'preset:pro', label: '对标专业星图' }], apply: (k)=>log.push(['preset', k]) },
	};
	const st = buildXrPanelState({ profile: null, profiles: [], module: 'planetarium', surface });
	expect(st.toggles).toEqual([]);
	expect(st.toggleGroups.map((g)=>g.label)).toEqual(['天体', '刻度']);
	const show = layoutPanel({ ...st, tab: 'show' });
	expect(show.tabs).toEqual(['time', 'show', 'marks', 'more']);
	expect(show.labels.map((l)=>l.text)).toEqual(expect.arrayContaining(['天体', '星等', '预设']));
	expect(show.buttons.some((b)=>b.id === 'toggle:coordLabels')).toBe(false);   // 在「刻度」页
	expect(layoutPanel({ ...st, tab: 'marks' }).buttons.some((b)=>b.id === 'toggle:coordLabels')).toBe(true);
	const ctx = { surface };
	['toggle:stars', 'mag:6.5', 'mag:x', 'preset:pro'].forEach((id)=>expect(runXrAction(id, ctx)).toBe(true));
	expect(log).toEqual([['toggle', 'stars'], ['mag', 6.5], ['preset', 'pro']]);
	// 模块没给星等 / 预设:点了也不出错
	expect(runXrAction('mag:3', { surface: {} })).toBe(true);
	expect(runXrAction('preset:reset', { surface: {} })).toBe(true);
});

test('没给分组的模块(3D 星盘 / 主限法):照旧一整排开关', ()=>{
	const surface = { toggles: { list: ()=>[{ id: 'toggle:a', label: 'A', on: true }], toggle(){} } };
	const st = buildXrPanelState({ profile: null, profiles: [], module: 'chart3d', surface });
	expect(st.toggleGroups).toBeNull();
	expect(st.toggles.map((t)=>t.id)).toEqual(['toggle:a']);
	const lay = layoutPanel({ ...st, tab: 'show' });
	expect(lay.tabs).toEqual(['time', 'show', 'more']);
	expect(lay.buttons.some((b)=>b.id === 'toggle:a')).toBe(true);
});
