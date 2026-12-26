// 3D 星盘面板新添的几页:从外面看时的「视角」(固定看法、俯角与经度)、简洁画法的「找」、「解盘」与「样子」接得上。
// 接在真的 createChartTarget 上点:按钮编号 → 真的动了;两种画法、两种语言都排得下。
import React from 'react';
import { loadCatalog } from './helpers/skyWorld';
import { paperPens, CHART } from './helpers/ballWorld';
import { CHARTS } from './helpers/plainWorld';
import { chartWorld } from './helpers/chartWorld';
import { STYLE_ARMILLARY, STYLE_PLAIN } from '../../components/astro3d/astro3dMain/sceneConst';
import { VIEW_KEYS } from '../xr/skyball/viewpoints';
import { layoutPanel } from '../xr/xrPanel';
import { cuts, faults } from './helpers/panelInk';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return Object.assign({}, m.exports, jest.requireActual('./helpers/fatLines').fatLines(m.exports));
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

let catalog, pens, open;
global.React = React;      // 桌面组件的 JSX(「解盘」取它们的 render)
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); open = []; });
afterEach(()=>{ open.forEach((w)=>w.close()); pens.mockRestore(); setLang('en'); });
const world = (o)=>{ const w = chartWorld(catalog, o); open.push(w); return w; };
const LOOKS = [STYLE_ARMILLARY, STYLE_PLAIN], HAN = /[\u3400-\u9fff]/;
const session = (on)=>[{ id: 'view:inside', label: 'Stand inside', active: on }, { id: 'view:orb', label: 'Globe in front', active: !on }, { id: 'view:reset', label: 'Reset' }];
const lay = (w, tab, inside = false)=>layoutPanel({ title: 'x', module: 'chart3d', view: session(inside), lens: [{ id: 'lens:m', label: 'Medium' }], labels: w.panel.labels(), ...w.panel.pages(tab), tab });
const buttons = (w, tab, inside)=>lay(w, tab, inside).buttons.filter((b)=>!/^(tab|lang):|^(close|exit)$/.test(b.id));
const helio = { center: 'helio', bodies: ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn'].map((id, i)=>({ id, lon: i * 40, lat: 0.5, dist: 0.4 + i * 3, speed: 1 })), orbits: {} };
const check = (w, tab, tag)=>{
	const l = lay(w, tab), bad = [];
	if(l.tab !== tab || l.overflow){ bad.push(`${tag} ${l.tab} 高 ${l.height}`); }
	faults(l).concat(tab === 'read' ? [] : cuts(l)).forEach((x)=>bad.push(`${tag} ${x}`));
	if(tag.startsWith('en') && tab !== 'read'){ [...l.buttons.map((b)=>`${b.label} ${b.sub || ''}`), ...l.labels.map((x)=>x.text)].filter((x)=>HAN.test(x || '') && !/中文/.test(x)).forEach((x)=>bad.push(`${tag} 汉字 ${x}`)); }
	return bad;
};

describe('从外面看时的「视角」', ()=>{
	LOOKS.forEach((look)=>test(`${look}:看法一个不少、排得下;俯角那张小页也排得下;两种语言`, ()=>{
		const w = world({ look }), bad = [];
		['zh', 'en'].forEach((lang)=>{
			setLang(lang); w.panel.shown('view');
			const ids = buttons(w, 'view').map((b)=>b.id);
			expect(ids).toEqual(expect.arrayContaining(['view:inside', 'view:orb', 'view:reset', 'ball:lean', ...VIEW_KEYS.map((k)=>`ball:view:${k}`), 'ball:centre:geo', 'ball:centre:helio']));
			expect(w.panel.labels().length > 0).toBe(look === STYLE_ARMILLARY);      // 名牌大小在「字与刻度」
			bad.push(...check(w, 'view', `${lang} 视角`));
			w.panel.act('ball:lean');
			const lean = buttons(w, 'view'); expect(lean.map((b)=>b.id)).toEqual(expect.arrayContaining(['ball:track:pitch', 'ball:track:lon', 'ball:level', 'ball:back', 'ball:view:tilt']));
			lean.forEach((b)=>expect([b.id, w.panel.owns(b.id)]).toEqual([b.id, true]));
			bad.push(...check(w, 'view', `${lang} 俯角`));
			w.panel.act('ball:back'); expect(buttons(w, 'view').some((b)=>b.id === 'ball:lean')).toBe(true);
			['time', 'show', 'circles', 'find'].forEach((t)=>bad.push(...(lay(w, t).tab === t ? check(w, t, `${lang} ${t}`) : [])));
		});
		expect(bad).toEqual([]);
	}));
	LOOKS.forEach((look)=>test(`${look}:站在球心照旧是平常那一页,没有这几个看法;放大镜在「更多」`, ()=>{
		const w = world({ look, inside: true }), ids = buttons(w, 'view', true).map((b)=>b.id);
		expect(ids).toEqual(expect.arrayContaining(['view:inside', 'ball:centre:geo'])); expect(buttons(w, 'more', true).map((b)=>b.id)).toContain('lens:m'); expect(ids.some((x)=>x.startsWith('ball:view:') || x === 'ball:lean')).toBe(false);
	}));
	test('换了中心:浑天仪只剩俯角那根与经度,拖着盘面跟着斜;摆正 = 回到平常那么斜', ()=>{
		const w = world(); w.e.setCenterMode('helio', helio); w.main.state.centerMode = 'helio'; w.step(3);
		expect(w.chart.views()).toEqual([]); expect(buttons(w, 'view').some((b)=>b.id.startsWith('ball:view:'))).toBe(false);
		w.panel.act('ball:lean'); const pitch = ()=>w.chart.pose().pitch, was = pitch();
		['zh', 'en'].forEach((l)=>{ setLang(l); expect(check(w, 'view', `${l} 日心`)).toEqual([]); });
		w.panel.slide('ball:track:pitch', 1, 'start'); w.panel.slide('ball:track:pitch', 1, 'end'); w.step(20); expect(pitch()).toBeCloseTo(90, 3);
		w.panel.slide('ball:track:lon', 0.25, 'start'); w.step(20); expect(Math.abs(((w.chart.pose().lon - 90 + 540) % 360) - 180)).toBeLessThan(0.1); w.panel.slide('ball:track:lon', 0.25, 'end');
		w.panel.act('ball:level'); w.step(60); expect(pitch()).toBeCloseTo(was, 2);
	});
	test('拖着的时候杆停在手放的那一格,不来回跳;丢了也不留半截', ()=>{
		const w = world(); w.panel.act('ball:lean'); const tr = (k)=>buttons(w, 'view').find((b)=>b.id === `ball:track:${k}`).track;
		w.panel.slide('ball:track:pitch', 0.8, 'start'); expect(tr('pitch')).toEqual(expect.objectContaining({ value: 0.8, text: '54°' })); w.step(3); w.panel.slide('ball:track:pitch', 0.3, 'move'); expect(tr('pitch').text).toBe('−36°');
		w.panel.slide('ball:track:pitch', 0.9, 'cancel'); w.step(30); expect(tr('pitch').text).toBe('−36°'); expect(w.chart.pose().pitch).toBeCloseTo(-36, 3);
	});
	test('没有命盘、换画法途中:不出错', ()=>{
		const w = world(); w.main.stuck = true; w.panel.act(`ball:look:${STYLE_PLAIN}`); w.step(3);
		['time', 'view', 'find', 'read', 'style', 'show'].forEach((t)=>expect(()=>lay(w, t)).not.toThrow());
		['ball:view:asc', 'ball:lean', 'ball:level', 'ball:drag', 'ball:retry', 'ball:nudge:10', 'ball:find:b:Sun'].forEach((id)=>expect(()=>w.panel.act(id)).not.toThrow());
		expect(()=>w.panel.slide('ball:track:pitch', 0.5, 'start')).not.toThrow(); expect(()=>w.panel.slide('ball:track:time', 0.5, 'start')).not.toThrow();
	});
});

describe('简洁画法的「找」', ()=>{
	test('星体、四轴、极与春分点三类;两种语言都排得下、不截字、英文没有汉字;点中的亮着', ()=>{
		const w = world({ look: STYLE_PLAIN, plain: { chart: CHARTS.north } }), bad = [];
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			['body', 'angle', 'point'].forEach((c)=>{ w.panel.act(`ball:findcat:${c}`); const { find } = w.panel.pages('find'); expect(find.items.length).toBeGreaterThan(2); expect(find.cats.map((x)=>x.id)).toEqual(['body', 'angle', 'point'].map((x)=>`ball:findcat:${x}`)); bad.push(...check(w, 'find', `${lang} ${c}`)); });
		});
		expect(bad).toEqual([]);
		w.panel.act('ball:findcat:body'); w.panel.act('ball:find:b:Moon'); expect(w.panel.pages('find').find.items.find((x)=>x.id === 'ball:find:b:Moon').active).toBe(true);
	});
	test('不在这一页时不列名单(省事),但这一页一直留着位置', ()=>{ const w = world({ look: STYLE_PLAIN }); w.chart.spots = jest.fn(); const { find } = w.panel.pages('show'); expect(find).toBeTruthy(); expect(find.items).toEqual([]); expect(w.chart.spots).not.toHaveBeenCalled(); });
});

describe('「解盘」与「样子」', ()=>{
	LOOKS.forEach((look)=>test(`${look}:两页都接上了 —— 不在那一页给 null、不排;在那一页有行;按钮与拖杆按前缀转过去`, ()=>{
		const w = world({ look, plain: { chart: CHARTS.north } }); if(look === STYLE_ARMILLARY){ w.main.props.value = CHART; }
		expect(w.panel.pages('show')).toEqual(expect.objectContaining({ read: { rows: null }, style: { rows: null } }));
		expect(lay(w, 'show').tabs).toContain('read'); expect(lay(w, 'show').buttons.map((b)=>b.id)).toContain('tab:style');
		expect(w.panel.owns('read:cat:aspect')).toBe(true); expect(w.panel.owns('style:go:bodies')).toBe(true); expect(w.panel.owns('style:s:textSize')).toBe(true);
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const s = lay(w, 'style'); expect([s.tab, s.overflow]).toEqual(['style', false]); expect(s.buttons.some((b)=>b.id === 'style:go:bodies')).toBe(true);
			w.panel.act('style:go:stars'); expect(lay(w, 'style').buttons.some((b)=>b.kind === 'track')).toBe(true); w.panel.act('style:back');
			const r = lay(w, 'read'); expect([r.tab, r.overflow]).toEqual(['read', false]); expect(r.buttons.some((b)=>b.id === 'read:cat:info')).toBe(true); expect(JSON.stringify(r.labels)).not.toMatch(/没能整理|could not be prepared/);
		});
		w.panel.act('read:cat:planet'); const sun = lay(w, 'read').buttons.find((b)=>b.id === 'read:open:Sun'); expect(sun).toBeTruthy();
		w.panel.act('read:open:Sun'); w.panel.act('read:turn:b:Sun'); expect(w.services.show).toHaveBeenCalledTimes(1);
	}));
	test('拖「样子」里的杆:改的是这台引擎、松手存进同一份设置', ()=>{
		const w = world(); w.panel.pages('style'); w.panel.slide('style:s:glow', 1, 'start'); w.panel.slide('style:s:glow', 1, 'end'); expect(w.e.set.glow).toBe(2);
		w.panel.act('style:layer:aspects'); expect(w.e.set.layers.aspects).toBe(false);
	});
	test('chart.reply() = 桌面版组件手里那张盘,没有就用引擎自己的;chart.main() = 组件本身', ()=>{
		const w = world(), value = { chart: { objects: [] } }; expect(w.chart.main()).toBe(w.main); expect(w.chart.reply()).toBe(CHART); w.main.props.value = value; expect(w.chart.reply()).toBe(value);
		const p = world({ look: STYLE_PLAIN, plain: { chart: CHARTS.south } }); expect(p.chart.reply()).toBe(CHARTS.south);
	});
});
test('面板一遍一遍重排很便宜:每一页拼一次不到几毫秒,名单不重挑', ()=>{
	const w = world(); ['time', 'view', 'find', 'show', 'style'].forEach((t)=>w.panel.pages(t));
	['time', 'view', 'find', 'show'].forEach((t)=>{ const a = performance.now(); for(let i = 0; i < 50; i += 1){ w.panel.pages(t); } expect([t, (performance.now() - a) / 50 < 4]).toEqual([t, true]); });
});
