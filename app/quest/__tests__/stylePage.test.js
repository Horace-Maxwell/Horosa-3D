// 3D 星盘「样子」页:每个按钮、每根杆从点到生效都走真的(浑天仪引擎与简洁画法的 Astro3D 都是桌面版真的那台);两种语言、两种画法、每一小页都排得下、不截字。
import * as THREE from 'three';
import * as AstroConst from '../../constants/AstroConst';
import { DEFAULT_ORBS, MOIETY_ORBS } from '../../components/astro/AstroOrbSetting';
import { buildLotGroups, buildPlanetGroups } from '../../components/astro/PlanetSelector';
import { COLOR_KEYS, SLIDERS, SKYBALL_PAGE_SETTINGS } from '../../components/astro3d/skyball/settings';
import { ChartOptKey, STYLE_ARMILLARY, STYLE_PLAIN, defaultChartOpt } from '../../components/astro3d/astro3dMain/sceneConst';
import { CHART_PREFS_DEFAULT, CHART_PREFS_KEY, chartPrefs } from '../chartPrefs';
import { setLang } from '../questI18n';
import { layoutPanel } from '../xr/xrPanel';
import { cuts, faults } from './helpers/panelInk';
import { plainTarget } from '../xr/skyball/plainLook';
import { createChartTarget } from '../xr/skyball/chartTarget';
import { CLASSICAL, ORBS, STYLE_ID, SWATCHES, createStylePage, hex6 } from '../xr/skyball/stylePage';
import { loadCatalog } from './helpers/skyWorld';
import { ballEngine, ballWorld, CHART } from './helpers/ballWorld';
import { plainEngine, setup, writtenPens } from './helpers/plainWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return Object.assign({}, m.exports, jest.requireActual('./helpers/fatLines').fatLines(m.exports));
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

let catalog, pens, shut;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); chartPrefs.forget(); setLang('zh'); pens = writtenPens(); shut = []; });
afterEach(()=>{ shut.forEach((f)=>f()); pens.mockRestore(); chartPrefs.forget(); setLang('en'); });

/** 一页「样子」接在真的引擎上;改了选哪些星,照 Chart3DPane 那样当场交给引擎 */
function page(look = STYLE_ARMILLARY, { opt = {}, set = {}, layers = {} } = {}){
	const at = { t: 1000, centre: 'geo', outside: false, fields: { orbs: { value: undefined }, orbScale: { value: undefined } }, sent: [] }, isBall = look === STYLE_ARMILLARY;
	let w = null, a = null, t = null;
	if(isBall){ w = ballWorld(THREE, catalog, { set, layers }); shut.push(()=>w.close()); }
	else { a = plainEngine(THREE, { opt }); t = plainTarget(a, ()=>true, ()=>{}); const undo = t.suspend(), shell = new THREE.Group(); shell.add(a.scene); shut.push(()=>{ shell.remove(a.scene); undo(); }); }
	const onChange = (v)=>{ at.sent.push(v); at.fields = { ...at.fields, orbs: { value: v.orbs || undefined }, orbScale: { value: v.orbScale || undefined } }; };
	const chart = {
		look: ()=>look, engine: ()=>(isBall && !at.gone ? w.e : null), plain: ()=>(isBall || at.gone ? null : a), centre: ()=>at.centre, outside: ()=>at.outside, check: jest.fn(),
		main: ()=>(at.lost ? null : { props: { fields: at.fields, onChange } }),
	};
	const save = (patch)=>{ const e = chart.engine(); if(e){ e.setSettings({ ...e.set, ...patch }); } SKYBALL_PAGE_SETTINGS.save(patch); };
	shut.push(chartPrefs.subscribe((p)=>{
		if(isBall){ w.e.setChart({ chartObj: CHART, planetDisp: new Set([...p.planets, ...p.lots]), chartDisp: p.display, fields: {} }); }
		else { a.setParams(setup({ planets: p.planets, display: p.display })); }
	}));
	const ui = createStylePage({ chart, save, now: ()=>at.t });
	const items = ()=>[].concat(...ui.rows().map((r)=>r.items || [])), tracks = ()=>ui.rows().filter((r)=>r.track), notes = ()=>ui.rows().filter((r)=>r.small).map((r)=>r.display).join();
	return { ui, at, w, e: w && w.e, a, t, chart, items, tracks, notes, tap: (id)=>ui.act(`${STYLE_ID}${id}`), find: (id)=>items().find((x)=>x.id === `${STYLE_ID}${id}`), drag: (key, v, phase)=>ui.slide(`${STYLE_ID}s:${key}`, v, phase) };
}
const LOOKS = [STYLE_ARMILLARY, STYLE_PLAIN], VIEWS = ['bodies', 'lots', 'chart', 'orbs', 'stars', 'sizes', 'colors'];
const stored = ()=>JSON.parse(localStorage.getItem(CHART_PREFS_KEY)), kept = ()=>SKYBALL_PAGE_SETTINGS.load(), plainKept = ()=>JSON.parse(localStorage.getItem(ChartOptKey));
/** 每一小页(连同各组、翻页、武装着的样子)都走一遍 */
function everywhere(p, see){
	see('home'); p.tap('reset'); see('home armed'); p.tap('back');
	VIEWS.forEach((v)=>{
		p.tap(`go:${v}`); see(v);
		if(v === 'bodies' || v === 'lots'){ p.items().filter((x)=>x.id.startsWith(`${STYLE_ID}group:`)).map((x)=>x.id).forEach((g)=>{ p.ui.act(g); see(`${v} ${g}`); if(p.find('page:1')){ p.tap('page:1'); see(`${v} ${g} 2`); } }); }
		if(v === 'orbs' && p.e){ p.tap('orbs:own'); see('orbs own'); p.tap('orbs:chart'); }
		p.tap('back');
	});
}

describe('版面', ()=>{
	test('两种语言、两种画法、里外、别的中心、关着的图层:每一小页都排得下,按钮、杆名、说明都不截字', ()=>{
		const bad = [];
		['zh', 'en'].forEach((lang)=>LOOKS.forEach((look)=>[{}, { outside: true }, { centre: 'mars' }, { off: true }, { lost: true }].forEach((o)=>{
			setLang(lang);
			const p = page(look, o.off ? { layers: { points: false, stars: false, minor: true }, opt: { '隐藏28宿距星': true, '隐藏北极和北斗': true } } : {});
			Object.assign(p.at, o);
			everywhere(p, (where)=>{
				const rows = p.ui.rows(), lay = layoutPanel({ title: 'x', module: 'chart3d', time: { current: '1990', steps: [] }, style: { rows }, tab: 'style' }), tag = `${lang} ${look} ${JSON.stringify(o)} ${where}`;
				expect(lay.tab).toBe('style'); if(lay.overflow){ bad.push(`${tag} 太高`); }
				const body = lay.buttons.filter((b)=>b.id.startsWith(STYLE_ID)), ids = body.map((b)=>b.id);
				faults(lay).concat(cuts(lay)).forEach((x)=>bad.push(`${tag} ${x}`));
				if(new Set(ids).size !== ids.length){ bad.push(`${tag} 重号`); }
				body.forEach((b)=>{ if(!b.label && b.kind !== 'track'){ bad.push(`${tag} ${b.id} 没有字`); } });
				if(lang === 'en' && /[\u3400-\u9fff]/.test(JSON.stringify(rows.map((r)=>[r.label, r.display, r.text, (r.track || {}).text, (r.items || []).map((x)=>[x.label, x.sub])])))){ bad.push(`${tag} 英文里有汉字`); }
			});
		})));
		expect(bad).toEqual([]);
	});
	test('按下去的每一个都有下文:设置、选择、命盘或这一页自己至少变了一样', ()=>{
		LOOKS.forEach((look)=>{
			const p = page(look), dead = [], state = ()=>JSON.stringify([p.ui.rows(), chartPrefs.get(), p.at.sent.length, p.e ? p.e.set : p.a.chartOpt]);
			p.at.outside = true;
			const all = [];
			everywhere(p, ()=>p.items().forEach((x)=>{ if(!x.active && !x.dim && !all.includes(x.id)){ all.push(x.id); } }));
			expect(all.length).toBeGreaterThan(120);
			all.forEach((id)=>{
				// 回到有这个按钮的那一页再点
				let hit = null; const q = page(look); q.at.outside = true;
				if(id.includes('go:') || id.endsWith('spin') || id.endsWith('reset')){ hit = q; } else { everywhere(q, ()=>{ if(!hit && q.items().some((x)=>x.id === id && !x.active && !x.dim)){ const was = JSON.stringify([q.ui.rows(), chartPrefs.get(), q.at.sent.length, q.e ? q.e.set : q.a.chartOpt]); q.ui.act(id); hit = JSON.stringify([q.ui.rows(), chartPrefs.get(), q.at.sent.length, q.e ? q.e.set : q.a.chartOpt]) === was ? 'dead' : 'ok'; } }); }
				if(hit === 'dead'){ dead.push(id); }
				shut.splice(0).forEach((f)=>f()); chartPrefs.forget(); localStorage.clear();
			});
			expect(state()).toBeTruthy();
			// 本来就是默认、本来就全选着的,点「默认」「清空」自然不变
			expect(dead.filter((x)=>!/^style:(def|none|hue:$|page)/.test(x))).toEqual([]);
		});
	}, 240000);
	test('正换着画法(两台都还没有):有一行话,点什么都不出错', ()=>{
		const p = page(); p.at.gone = true;
		expect(p.ui.rows()).toEqual([expect.objectContaining({ text: [expect.stringContaining('换画法')] })]);
		['go:stars', 'reset', 'reset', 'spin', 'hue:#ffffff', 'layer:stars', 'color:own'].forEach((x)=>expect(()=>p.tap(x)).not.toThrow());
		p.drag('starSize', 0.5, 'start'); p.drag('starSize', 0.7, 'end');
		expect(p.ui.rows().length).toBe(1);
	});
});

describe('星体与希腊点', ()=>{
	test('分组、成员、次序与桌面版「显示星体」同;本盘画不出来的那组不出', ()=>{
		const p = page();
		p.tap('go:bodies');
		const want = buildPlanetGroups().filter((x)=>!x.locked), seen = [];
		p.items().filter((x)=>x.id.includes('group:')).forEach((x)=>{ p.ui.act(x.id); seen.push([x.label, p.items().filter((i)=>i.id.startsWith('style:b:')).map((i)=>i.id.slice(8))]); });
		expect(seen).toEqual(want.map((x)=>[x.title, x.items]));
		p.tap('go:lots');
		const lots = [];
		p.items().filter((x)=>x.id.includes('group:')).forEach((x)=>{ p.ui.act(x.id); const got = ()=>p.items().filter((i)=>i.id.startsWith('style:l:')).map((i)=>i.id.slice(8)); let l = got(); if(p.find('page:1')){ p.tap('page:1'); l = l.concat(got()); } lots.push(l); });
		expect(lots).toEqual(buildLotGroups().map((x)=>x.items)); expect([].concat(...lots).length).toBe(33);
	});
	test('浑天仪:点一下当场添上、再点撤掉;记在本机;开着的卡片重新认一遍', ()=>{
		const p = page(), has = (k)=>p.e.bodies.some((x)=>x.id === k);
		p.tap('go:bodies'); p.tap('group:bodies:outer');
		expect(p.find('b:Uranus').on).toBe(false); expect(has('Uranus')).toBe(false);
		p.tap('b:Uranus');
		expect(p.find('b:Uranus').on).toBe(true); expect(has('Uranus')).toBe(true); expect(stored().planets).toContain('Uranus'); expect(p.chart.check).toHaveBeenCalled();
		p.tap('b:Uranus'); expect(has('Uranus')).toBe(false);
		// 希腊点
		const lot = CHART.lots[0].id;
		p.tap(`l:${lot}`); expect(chartPrefs.get().lots).toContain(lot); expect(has(lot)).toBe(true);
		p.w.step();
	});
	test('一开场就「选中」着的太阳:去掉它一点就没,别的照旧;另选中着一颗没勾的,改别的不碰它', ()=>{
		const p = page(), has = (k)=>p.e.bodies.some((x)=>x.id === k);
		expect(p.e.pick).toBe('b:Sun'); p.tap('b:Mars'); expect(p.e.pick).toBe('b:Sun'); p.tap('b:Sun'); expect(has('Sun')).toBe(false); expect(has('Moon')).toBe(true); expect(()=>p.w.step()).not.toThrow();
		p.e.select('b:Uranus'); expect(has('Uranus')).toBe(true); p.tap('b:Venus'); expect(p.e.pick).toBe('b:Uranus'); expect(has('Uranus')).toBe(true);
	});
	test('简洁:点一下当场添上、撤掉,星不整场重建', ()=>{
		const p = page(STYLE_PLAIN), { group } = p.a;
		p.tap('b:Neptune'); expect(p.a.planetMap.has('Neptune')).toBe(true); p.tap('b:Mars'); expect(p.a.planetMap.has('Mars')).toBe(false);
		expect(p.a.group).toBe(group);
	});
	test('全选、清空、默认只管眼前这一组', ()=>{
		const p = page();
		p.tap('b:Mars'); p.tap('go:bodies'); p.tap('group:bodies:outer');
		p.tap('all:bodies'); expect(chartPrefs.get().planets).toEqual(expect.arrayContaining(['Uranus', 'Neptune', 'Pluto', 'Sun'])); expect(chartPrefs.get().planets).not.toContain('Mars');
		p.tap('none:bodies'); expect(chartPrefs.get().planets.some((x)=>AstroConst.THREE_PLANETS.has(x))).toBe(false); expect(chartPrefs.get().planets).toContain('Sun');
		p.tap('group:bodies:seven'); p.tap('def:bodies'); expect(chartPrefs.get().planets.slice().sort()).toEqual(CHART_PREFS_DEFAULT.planets.slice().sort());
		p.tap('none:bodies'); expect(p.e.bodies.some((x)=>x.id === 'Sun')).toBe(false); expect(()=>p.w.step()).not.toThrow();
	});
	test('选了却看不到的几种都写明:图层关着(当场能打开)、换了中心、简洁画法没有希腊点', ()=>{
		const p = page(STYLE_ARMILLARY, { layers: { points: false } });
		p.tap('go:lots'); expect(p.notes()).toMatch(/交点与虚点/);
		p.tap('layer:points'); expect(p.e.set.layers.points).toBe(true); expect(kept().layers.points).toBe(true); expect(p.notes()).not.toMatch(/关着/);
		p.at.centre = 'helio'; expect(p.notes()).toMatch(/换了中心/);
		const q = page(STYLE_PLAIN); q.tap('go:lots'); expect(q.notes()).toMatch(/只画在浑天仪上/);
	});
});

describe('拖杆', ()=>{
	test('范围、档位、缺省、读数与桌面版同', ()=>{
		const p = page(), d = SKYBALL_PAGE_SETTINGS.defaults(), seen = {};
		['stars', 'sizes'].forEach((v)=>{ p.tap(`go:${v}`); p.tracks().forEach((r)=>{ seen[r.track.id.slice(8)] = r.track; }); });
		expect(Object.keys(seen).sort()).toEqual(SLIDERS.map((s)=>s.key).sort());
		SLIDERS.forEach((s)=>{
			expect(seen[s.key].text).toBe(s.fmt(d[s.key])); expect(seen[s.key].value).toBeCloseTo((d[s.key] - s.min) / (s.max - s.min), 6);
			p.drag(s.key, 0, 'start'); p.drag(s.key, 0, 'end'); expect(p.e.set[s.key]).toBe(s.min); expect(kept()[s.key]).toBe(s.min);
			p.drag(s.key, 1, 'start'); p.drag(s.key, 1, 'end'); expect(p.e.set[s.key]).toBe(s.max); expect(kept()[s.key]).toBe(s.max);
			p.drag(s.key, 0.337, 'start'); p.drag(s.key, 0.337, 'end'); expect(Math.abs((p.e.set[s.key] - s.min) / s.step - Math.round((p.e.set[s.key] - s.min) / s.step))).toBeLessThan(1e-6);
		});
	});
	test('拖着只试看(隔一小会儿一回)、不存;手停住,最后那一下补上;松手才存;丢了就回到原来', ()=>{
		const p = page(), set = jest.spyOn(p.e, 'setSettings');
		p.tap('go:sizes');
		p.drag('bodySize', 0.2, 'start'); expect(p.e.set.bodySize).toBeCloseTo(0.9, 6); expect(kept().bodySize).toBe(1);
		p.at.t += 10; p.drag('bodySize', 0.5, 'move'); p.at.t += 10; p.drag('bodySize', 0.6, 'move'); expect(set).toHaveBeenCalledTimes(1);
		expect(p.tracks().find((r)=>r.track.id.endsWith('bodySize')).track.text).toBe('145%');
		p.at.t += 60; p.ui.rows(); expect(p.e.set.bodySize).toBeCloseTo(1.45, 6); expect(kept().bodySize).toBe(1);
		p.drag('bodySize', 0.6, 'cancel'); expect(p.e.set.bodySize).toBe(1); expect(kept().bodySize).toBe(1);
		p.drag('bodySize', 1, 'start'); p.drag('bodySize', 1, 'end'); expect(kept().bodySize).toBe(2);
		p.drag('bodySize', 0.1, 'cancel'); expect(p.e.set.bodySize).toBe(2);      // 没拖着时来的「丢了」:什么都不动
	});
	test('简洁:三根杆试看时只动恒星那几个数,松手落定;范围与缺省同桌面版;丢了回到原来', ()=>{
		const p = page(STYLE_PLAIN), stars = p.t.light.stars, D = defaultChartOpt(STYLE_PLAIN);
		p.tap('go:stars');
		expect(p.tracks().map((r)=>[r.track.id.slice(8), r.track.text])).toEqual([['环境光强度', '100%'], ['恒星半径', '100%'], ['恒星距离行星圈', '50']]);
		[['环境光强度', 0, 0.3], ['恒星半径', 0.5, 8], ['恒星距离行星圈', 0, 500]].forEach(([k, min, max])=>{
			p.drag(k, 0, 'start'); p.drag(k, 0, 'end'); expect(p.a.chartOpt[k]).toBe(min); expect(plainKept()[k]).toBe(min);
			p.drag(k, 1, 'start'); expect(p.a.chartOpt[k]).toBe(min); p.drag(k, 1, 'end'); expect(p.a.chartOpt[k]).toBe(max);
		});
		p.drag('恒星半径', (1.5 - 0.5) / 7.5, 'start'); expect(stars.u.u_size.value).toBeCloseTo(1, 6);
		p.drag('恒星半径', 0, 'cancel'); expect(stars.u.u_size.value).toBeCloseTo(8 / 1.5, 6); expect(p.a.chartOpt['恒星半径']).toBe(8);
		p.a.resetOptions(); expect(p.a.chartOpt['恒星半径']).toBe(D['恒星半径']); expect(stars.u.u_size.value).toBe(1);
	});
	test('星星没画着时写明、当场能画出来(两种画法)', ()=>{
		const p = page(STYLE_ARMILLARY, { layers: { stars: false } }); p.tap('go:stars'); expect(p.notes()).toMatch(/没有画/); p.tap('layer:stars'); expect(p.e.set.layers.stars).toBe(true); expect(p.find('layer:stars')).toBe(undefined);
		const q = page(STYLE_PLAIN, { opt: { '隐藏28宿距星': true, '隐藏北极和北斗': true } }); q.tap('go:stars'); q.tap('layer:stars'); expect([q.a.chartOpt['隐藏28宿距星'], q.a.chartOpt['隐藏北极和北斗']]).toEqual([false, false]); expect(q.a.su28Group.visible).toBe(true);
	});
	test('拖到一半换了画法:不出错,也不存到另一边', ()=>{
		const p = page(); p.drag('starSize', 0.9, 'start'); p.at.gone = true;
		expect(()=>{ p.drag('starSize', 0.8, 'move'); p.ui.rows(); p.drag('starSize', 0.8, 'cancel'); }).not.toThrow();
		expect(kept().starSize).toBe(1);
	});
});

describe('颜色、恢复默认、慢慢转', ()=>{
	test('浑天仪五样、简洁四样,与桌面版那几格同;点一块当场换、存下;默认换回来', ()=>{
		const p = page(); p.tap('go:colors');
		const parts = p.items().filter((x)=>x.id.includes('part:'));
		expect(parts.map((x)=>[x.id.slice(11), x.label])).toEqual(COLOR_KEYS.map((x)=>[x.key, x.label])); parts.forEach((x)=>expect(x.swatch).toMatch(/^#[0-9a-f]{6}$/));
		COLOR_KEYS.forEach(({ key }, i)=>{
			const was = p.e.colorNow(key), hex = SWATCHES[i + 9][2];
			p.tap(`part:${key}`); expect(p.notes()).toMatch(/默认/);
			p.tap(`hue:${hex}`); expect(kept().colors[key]).toBe(hex); if(key === 'glow'){ expect(p.e.pal.glowOwn).toBeTruthy(); } else { expect(hex6(p.e.colorNow(key))).toBe(hex); } expect(p.find(`hue:${hex}`).active).toBe(true); expect(p.find(`part:${key}`).swatch).toBe(hex);
			p.tap('hue:'); expect(p.e.colorNow(key)).toBe(was); expect(kept().colors[key]).toBe('');
		});
		p.w.step();
		const q = page(STYLE_PLAIN); q.tap('go:colors');
		[['星盘背景', null], ['天球线条颜色', null], ['文本颜色', null], ['环境光颜色', '#ffffff']].forEach(([k, def])=>{
			q.tap(`part:${k}`); expect(q.find(`part:${k}`).swatch).toMatch(/^#[0-9a-f]{6}$/);
			q.tap('hue:#7cc4f0'); expect(q.a.chartOpt[k]).toBe('#7cc4f0'); expect(plainKept()[k]).toBe('#7cc4f0'); q.tap('hue:'); expect(q.a.chartOpt[k]).toBe(def);
		});
	});
	test('平面上另选过的颜色(不在这二十四块里)也认得、写得出', ()=>{
		const p = page(STYLE_ARMILLARY, { set: { colors: { back: '#123abc', line: '', text: '', glow: '', star: '' } } }); p.tap('go:colors');
		expect(p.find('part:back').swatch).toBe('#123abc'); expect(p.notes()).toMatch(/#123abc/);
		expect([hex6('rgb(1, 2, 255)'), hex6('#ABCDEF80'), hex6(0xff8800), hex6(''), hex6('red'), hex6(null)]).toEqual(['#0102ff', '#abcdef', '#ff8800', null, null, null]);
		expect(new Set(SWATCHES.map((x)=>x[2])).size).toBe(24);
	});
	test('全部恢复默认:点两下才做,隔久了要重新点;选了哪些星不动', ()=>{
		const p = page(STYLE_ARMILLARY, { set: { textSize: 1.5, orb: 9, chartOrbs: false } });
		p.tap('b:Uranus'); p.tap('reset');
		expect(p.find('reset')).toEqual(expect.objectContaining({ armed: true, label: '再点一下' })); expect(p.e.set.textSize).toBe(1.5);
		p.at.t += 6001; expect(p.find('reset').armed).toBe(undefined); p.tap('reset'); expect(p.e.set.textSize).toBe(1.5);
		p.tap('reset'); expect(p.e.set).toEqual(SKYBALL_PAGE_SETTINGS.defaults()); expect(kept()).toEqual(SKYBALL_PAGE_SETTINGS.defaults()); expect(chartPrefs.get().planets).toContain('Uranus'); expect(p.find('reset').armed).toBe(undefined);
		p.tap('reset'); p.tap('go:stars'); p.tap('back'); expect(p.find('reset').armed).toBe(undefined);      // 走开过:不算数了
		const q = page(STYLE_PLAIN, { opt: { '恒星半径': 6, '黄道盘': false, '文本颜色': '#ff0000' } }), { group } = q.a;
		q.tap('reset'); q.tap('reset'); expect(q.a.chartOpt).toEqual(defaultChartOpt(STYLE_PLAIN)); expect(q.a.group).toBe(group);
	});
	test('全部恢复默认:「盘面」那几个开关也回去(两种画法);选了哪些星、希腊点不动;正换着画法时什么都不动', ()=>{
		const { CHART_ASP_LINES: LINES, CHART_PLANETCOLORWITHSIGN: BY_SIGN, CHART_THREEPLANETASP: OUTER } = AstroConst, lot = CHART.lots[0].id;
		const q = page(STYLE_PLAIN), lines = ()=>q.a.aspectGroup.children.length, was = lines(); expect(was).toBeGreaterThan(5);
		q.tap('b:Uranus'); q.tap('b:Uranus'); q.tap(`flag:${LINES}`); q.tap(`flag:${BY_SIGN}`); expect(lines()).toBe(0);
		q.tap('reset'); expect(chartPrefs.get().display).not.toContain(LINES); q.tap('reset');
		expect(stored().display).toEqual(CHART_PREFS_DEFAULT.display); expect(lines()).toBe(was); q.tap('go:chart'); expect([LINES, BY_SIGN].map((k)=>q.find(`flag:${k}`).on)).toEqual([true, true]);
		const p = page(); p.tap('b:Uranus'); p.tap(`l:${lot}`); p.tap(`flag:${OUTER}`); expect(p.e.chartDisp).toContain(OUTER);
		p.at.gone = true; p.tap('reset'); p.tap('reset'); expect(chartPrefs.get().display).toContain(OUTER); p.at.gone = false;
		p.tap('reset'); p.tap('reset'); expect(p.e.chartDisp).toEqual(CHART_PREFS_DEFAULT.display); expect(chartPrefs.get().planets).toContain('Uranus'); expect(chartPrefs.get().lots).toContain(lot);
	});
	test('慢慢转:从外面看时才出;浑天仪只在地心盘;两种画法都改各自那份设置', ()=>{
		const p = page(); expect(p.find('spin')).toBe(undefined); p.at.outside = true; p.tap('spin'); expect(p.e.set.spin).toBe(true); expect(kept().spin).toBe(true); expect(p.find('spin').on).toBe(true); p.at.centre = 'mars'; expect(p.find('spin')).toBe(undefined);
		const q = page(STYLE_PLAIN); q.at.outside = true; q.tap('spin'); expect(plainKept()['摄像机旋转']).toBe(true); expect(q.find('spin').on).toBe(true);
	});
});

describe('盘面选项与容许度', ()=>{
	test('简洁:五项都是桌面版「星盘设置」里 3D 读的那几项,点了当场改', ()=>{
		const p = page(STYLE_PLAIN); p.tap('go:chart');
		const lines = ()=>p.a.aspectGroup.children.length, words = ()=>p.a.planetMap.get('Sun').userData.tag.badge.material.map.image.words.join();
		expect(lines()).toBeGreaterThan(5); p.tap(`flag:${AstroConst.CHART_ASP_LINES}`); expect(lines()).toBe(0); p.tap(`flag:${AstroConst.CHART_ASP_LINES}`); expect(lines()).toBeGreaterThan(5);
		const axes = p.a.axesGroup.children.length; p.tap(`flag:${AstroConst.CHART_ANGLELINE}`); expect(p.a.axesGroup.children.length).toBeLessThan(axes);
		const long = words(), deg = ()=>p.find(`flag:${AstroConst.CHART_GLYPH_ONLY}`).on; expect(deg()).toBe(true); p.tap(`flag:${AstroConst.CHART_GLYPH_ONLY}`); expect(deg()).toBe(false); expect(words().length).toBeLessThan(long.length);
		const ink = words(); p.tap(`flag:${AstroConst.CHART_PLANETCOLORWITHSIGN}`); expect(words()).not.toBe(ink);
		p.tap(`flag:${AstroConst.CHART_THREEPLANETASP}`); expect(p.notes()).toMatch(/先在「星体」里选上/); p.tap('b:Pluto'); expect(p.notes()).not.toMatch(/先在/);
		p.tap('def:chart'); expect(chartPrefs.get().display).toEqual(CHART_PREFS_DEFAULT.display);
	});
	test('浑天仪:相位线、相位符号、度数、颜色、三王星之间', ()=>{
		const p = page(); p.tap('go:chart');
		['aspects', 'aspectMarks', 'degrees'].forEach((k)=>{ p.tap(`layer:${k}`); expect(p.e.set.layers[k]).toBe(false); expect(kept().layers[k]).toBe(false); });
		['own', 'sign', 'element'].forEach((k)=>{ p.tap(`color:${k}`); expect(p.e.set.bodyColor).toBe(k); expect(p.find(`color:${k}`).active).toBe(true); });
		p.tap(`flag:${AstroConst.CHART_THREEPLANETASP}`); expect(p.e.chartDisp).toContain(AstroConst.CHART_THREEPLANETASP);
		p.tap('def:chart'); expect(['aspects', 'aspectMarks', 'degrees'].map((k)=>p.e.set.layers[k])).toEqual([true, true, true]); expect(p.e.chartDisp).toEqual(CHART_PREFS_DEFAULT.display); p.w.step();
	});
	test('容许度表与桌面版同一张', ()=>{
		expect(ORBS).toEqual(DEFAULT_ORBS.map((x)=>[x.id, x.orb])); expect(CLASSICAL).toEqual(MOIETY_ORBS);
	});
	test('浑天仪「统一一个数」:改了真的多画、少画', ()=>{
		const p = page(); p.tap('go:orbs'); expect(p.tracks().map((r)=>r.track.id)).toEqual(['style:s:orbScale', 'style:s:orbBody']);
		p.tap('orbs:own'); expect(kept().chartOrbs).toBe(false); expect(p.tracks().map((r)=>[r.track.id, r.track.text])).toEqual([['style:s:orb', '6°']]);
		const n = ()=>p.e.aspectList().length;
		p.drag('orb', 1, 'start'); p.drag('orb', 1, 'end'); const wide = n(); p.drag('orb', 0, 'start'); p.drag('orb', 0, 'end'); expect(p.e.set.orb).toBe(1); expect(n()).toBeLessThan(wide); expect(kept().orb).toBe(1);
		p.tap('orbs:chart'); expect(p.e.set.chartOrbs).toBe(true);
	});
	test('命盘的容许度:拖着不排盘、松手排一次;只交改过的;回到缺省就不交;古典半径只动七政', ()=>{
		LOOKS.forEach((look)=>{
			const p = page(look); p.tap('go:orbs');
			p.drag('orbScale', 0, 'start'); p.drag('orbScale', 0.2, 'move'); expect(p.at.sent).toEqual([]); p.drag('orbScale', 0, 'end'); expect(p.at.sent).toEqual([{ orbs: null, orbScale: 0.5 }]);
			p.tap('orb:Moon'); expect(p.tracks().map((r)=>r.label)).toContain('月亮'); expect(p.find('orb:Moon').sub).toBe('12°');
			p.drag('orbBody', 0.1, 'start'); expect(p.find('orb:Moon').sub).toBe('3°'); p.drag('orbBody', 0.1, 'end'); expect(p.at.sent[1]).toEqual({ orbs: { Moon: 3 }, orbScale: 0.5 }); expect(p.find('orb:Moon').sub).toBe('3°');
			p.tap('orb:Pluto'); p.drag('orbBody', 1, 'start'); p.drag('orbBody', 1, 'end'); expect(p.at.sent[2].orbs).toEqual({ Moon: 3, Pluto: 30 });
			p.tap('classical'); expect(p.at.sent[3]).toEqual({ orbs: { Venus: 7, Pluto: 30 }, orbScale: 0.5 });
			p.drag('orbScale', 0.25, 'start'); p.drag('orbScale', 0.25, 'end'); expect(p.at.sent[4].orbScale).toBe(null);
			p.tap('def:orbs'); expect(p.at.sent[5]).toEqual({ orbs: null, orbScale: null });
			p.drag('orbBody', 0.5, 'start'); p.drag('orbBody', 0.5, 'cancel'); expect(p.at.sent.length).toBe(6);
			p.at.lost = true; expect(p.notes()).toMatch(/改不了/); expect(()=>{ p.drag('orbBody', 0.5, 'start'); p.drag('orbBody', 0.5, 'end'); p.tap('classical'); }).not.toThrow();
		});
	});
	test('容许度记在本机:旧记录里没有这两样照旧读得出;坏的那几颗丢掉、好的留着;别的选择都不受牵连', ()=>{
		const D = CHART_PREFS_DEFAULT, read = (v)=>{ localStorage.setItem(CHART_PREFS_KEY, typeof v === 'string' ? v : JSON.stringify(v)); chartPrefs.forget(); return chartPrefs.get(); }, orbs = (v)=>{ const p = read({ planets: ['Sun'], ...v }); expect(p.planets).toEqual(['Sun']); return [p.orbs, p.orbScale]; };
		expect(read({ planets: ['Sun'], lots: [], display: [1] })).toEqual({ planets: ['Sun'], lots: [], display: [1] }); expect(read('{"orbs"')).toEqual(D); expect(read('null')).toEqual(D); expect(read('7')).toEqual(D);
		expect(orbs({ orbs: { Sun: 5, Moon: 0, Pluto: 30 }, orbScale: 0.5 })).toEqual([{ Sun: 5, Moon: 0, Pluto: 30 }, 0.5]);
		expect(orbs({ orbs: { Sun: 'x', Moon: null, Mars: -1, Venus: 31, Saturn: '9', Jupiter: 6 }, orbScale: '2' })).toEqual([{ Jupiter: 6 }, undefined]);
		[[[5], 9], ['Sun', 0], [{}, 1], [{ Sun: {} }, null], [null, -2], [7, {}]].forEach(([o, s])=>expect(orbs({ orbs: o, orbScale: s })).toEqual([undefined, undefined]));
		// 改别的一样时带着走;「默认」清掉;清掉以后存着的也没有了
		chartPrefs.set({ orbs: { Sun: 5 }, orbScale: 2 }); chartPrefs.flip('planets', 'Mars'); chartPrefs.forget(); expect(chartPrefs.get()).toEqual(expect.objectContaining({ orbs: { Sun: 5 }, orbScale: 2, planets: ['Sun', 'Mars'] }));
		chartPrefs.set({ orbs: undefined, orbScale: undefined }); expect(stored()).toEqual({ planets: ['Sun', 'Mars'], lots: D.lots, display: D.display });
		chartPrefs.set({ orbs: { Sun: 5 } }); chartPrefs.reset(); expect(chartPrefs.get()).toEqual(D); expect(chartPrefs.get().orbs).toBe(undefined);
	});
	test('天转到了别的时刻:写明这时按默认的容许度', ()=>{ const p = page(); p.tap('go:orbs'); expect(p.notes()).toMatch(/松手/); p.e.setOffset(24); expect(p.notes()).toMatch(/别的时刻/); });
});

test('id 带不带前缀都认;不认得的不出错;换了画法,「大小」页退回首页', ()=>{
	const p = page(); p.ui.act('go:sizes'); expect(p.tracks().length).toBe(3); p.ui.slide('s:glow', 1, 'start'); p.ui.slide('s:glow', 1, 'end'); expect(p.e.set.glow).toBe(2);
	['', 'nope', 'go:nowhere', 'orb:Nobody', 'group:bodies:none'].forEach((x)=>expect(()=>{ p.ui.act(x); p.ui.rows(); }).not.toThrow());
	const q = page(STYLE_PLAIN); q.ui.act('go:sizes'); expect(q.find('go:stars')).toBeTruthy();
});

// ---------- 从面板到会话:整场走真的(chartTarget + panel.js + 两台真引擎) ----------
describe('装在会话里', ()=>{
	function room(look, { opt = {}, view = 'inside' } = {}){
		const make = { [STYLE_ARMILLARY]: ()=>ballEngine(catalog), [STYLE_PLAIN]: ()=>plainEngine(THREE, { opt }) }, main = { state: { look, centerMode: 'geo' }, chart3dRef: { astro3d: make[look]() }, props: { value: CHART, fields: {}, onChange: jest.fn() }, wait: 0 };
		main.changeLook = (to)=>{ const old = main.chart3dRef.astro3d; main.state.look = to; if(look === STYLE_ARMILLARY || old.brush){ old.dispose(); } else { old.disposed = true; } main.chart3dRef.astro3d = null; main.wait = 3; };
		main.changeCenterMode = (k)=>{ main.state.centerMode = k; };
		const session = createChartTarget({ main, renderer: { compile: jest.fn(), initTexture: jest.fn(), copyTextureToTexture: jest.fn() } }), { target } = session;
		const services = { state: {}, say: jest.fn(), close: jest.fn(), show: jest.fn(), lookAt: jest.fn(), refreshPanel: jest.fn(), selected: ()=>null, locked: ()=>!!services.lock, unlock: jest.fn(), dip: ()=>true };
		const ctx = { now: 1000, dt: 0, real: 0, head: { x: 0, y: 1.6, z: 0 }, gaze: { x: 0, y: 0, z: -1 }, headUp: { x: 0, y: 1, z: 0 }, lens: 1, frames: 0, mode: view };
		const step = (n = 1, dt = 1 / 72)=>{ for(let i = 0; i < n; i += 1){ if(main.wait > 0 && (main.wait -= 1) === 0){ main.chart3dRef.astro3d = make[main.state.look](); } Object.assign(ctx, { now: ctx.now + dt * 1000, dt, real: dt, frames: ctx.frames + 1 }); target.beforeFrame(ctx); target.scene.updateMatrixWorld(true); target.afterPlace(ctx); } };
		session.mount(look); const resume = target.suspend(); target.onStart(services); target.onView(view); step(2);
		shut.push(()=>{ session.close(); if(resume){ resume(); } });
		const x = ()=>main.chart3dRef.astro3d;
		shut.push(chartPrefs.subscribe((p)=>{ const e = x(); if(!e){ return; } if(e.setChart){ e.setChart({ chartObj: CHART, planetDisp: new Set([...p.planets, ...p.lots]), chartDisp: p.display, fields: {} }); } else { e.setParams(setup({ planets: p.planets.concat(p.lots), display: p.display })); } }));
		return { main, session, target, services, ctx, step, x, rows: ()=>target.panel.pages('style').style.rows, act: (id)=>{ expect(target.panel.owns(`${STYLE_ID}${id}`)).toBe(true); target.panel.act(`${STYLE_ID}${id}`); }, slide: (k, v, phase)=>target.panel.slide(`${STYLE_ID}s:${k}`, v, phase) };
	}
	const drawn = (root, name)=>{ let n = 0; root.traverse((o)=>{ if(o.name === name){ n += 1; } }); return n; };

	test('不在这一页时一行都不排;两种画法都有这一页', ()=>{ LOOKS.forEach((look)=>{ const r = room(look); expect(r.rows().length).toBeGreaterThan(1); expect(r.target.panel.pages('time').style.rows).toBe(null); }); });
	test('简洁:点了要一帧一帧补齐,补的时候球还在、恒星与数字各只一批;场景不越积越多', ()=>{
		const r = room(STYLE_PLAIN), a = r.x(), { group } = a, size = ()=>{ let n = 0; a.scene.traverse(()=>{ n += 1; }); return n; }, was = size();
		r.act('go:bodies'); r.act('all:bodies'); r.act('group:bodies:asteroids'); r.act('all:bodies'); r.step(400);
		expect(a.planetMap.has('Vesta')).toBe(true); expect(a.group).toBe(group); expect([drawn(r.target.scene, 'quest-stars'), drawn(r.target.scene, 'quest-numbers')]).toEqual([1, 1]); expect(size()).toBeGreaterThan(was);
		r.act('none:bodies'); r.step(3); expect(size()).toBe(was); expect(a.planetMap.has('Vesta')).toBe(false);
	});
	test('简洁:从外面看时慢慢转(一秒九度),锁定着、站进去都不转;关了就停', ()=>{
		const r = room(STYLE_PLAIN, { view: 'orb' }), shell = r.x().scene.parent, q = new THREE.Quaternion(), moved = (s)=>{ q.copy(shell.quaternion); r.step(Math.round(s * 72)); return shell.quaternion.angleTo(q) * 180 / Math.PI; };
		expect(moved(1)).toBeCloseTo(0, 3); r.act('spin'); expect(moved(1)).toBeCloseTo(9, 1);
		r.services.lock = true; expect(moved(1)).toBeCloseTo(0, 3); r.services.lock = false; expect(moved(2)).toBeCloseTo(18, 1);
		r.act('spin'); expect(moved(1)).toBeCloseTo(0, 3);
		r.act('spin'); r.target.onView('inside'); r.ctx.mode = 'inside'; r.step(2); expect(moved(1)).toBeCloseTo(0, 3);
	});
	test('浑天仪:拖杆、换色、开关之后照样一帧帧画下去,字与线都还在', ()=>{
		const r = room(STYLE_ARMILLARY), info = ()=>r.target.probe.chart(), words = info().words;
		r.slide('textSize', 0, 'start'); for(let i = 1; i < 30; i += 1){ r.slide('textSize', i / 30, 'move'); r.step(2); } r.slide('textSize', 1, 'end'); expect(r.x().set.textSize).toBe(1.5);
		r.act('go:colors'); r.act('hue:#0f2620'); r.act('go:chart'); r.act('layer:degrees'); r.act('go:bodies'); r.act('group:bodies:outer'); r.act('all:bodies'); r.step(200);
		expect(info().words).toBeGreaterThan(words * 0.5); expect(info().lines).toBeGreaterThan(500); expect(r.x().bodies.some((b)=>b.id === 'Pluto')).toBe(true);
		r.act('back'); r.act('reset'); r.act('reset'); r.step(200); expect(r.x().set).toEqual(SKYBALL_PAGE_SETTINGS.defaults()); expect(info().words).toBeGreaterThan(words * 0.8);
	});
	test('开着这一页换画法:中间有一行话,换好后接着用,各改各的设置', ()=>{
		const r = room(STYLE_ARMILLARY); r.act('go:sizes'); r.target.panel.act(`ball:look:${STYLE_PLAIN}`); expect(r.rows()[0].text).toBeTruthy();
		let n = 0; do{ r.step(); n += 1; }while(r.target.probe.chart().swapping && n < 1500);
		expect(r.target.probe.chart().look).toBe(STYLE_PLAIN); expect(r.rows().length).toBeGreaterThan(1);
		r.act('go:stars'); r.slide('恒星半径', 1, 'start'); r.slide('恒星半径', 1, 'end'); expect(r.x().chartOpt['恒星半径']).toBe(8);
	});
	test('浑天仪:去掉一颗星,说它的那张卡片、说它的相位的那张卡片都收起来;还画着的不收', ()=>{
		// 会话那一头:开卡、收卡都告诉画法选中了谁(同 inspector.js 的 select)
		const r = room(STYLE_ARMILLARY), e = r.x(), { select } = r.target.inspect(); let card = null;
		Object.assign(r.services, { show: (t)=>{ card = t; select(t); }, close: ()=>{ if(card){ card = null; select(null); } }, selected: ()=>card });
		const open = (ref)=>{ r.services.show({ key: ref, ref }); r.step(); expect(card.ref).toBe(ref); }, now = ()=>card && card.ref, drawn = (id)=>e.bodies.some((x)=>x.id === id);
		const line = e.aspects.find((a)=>a.a === 'Mars' || a.b === 'Mars'), ref = `r:${line.a}|${line.b}|${line.asp}`;
		open('b:Mars'); r.act('b:Venus'); expect(now()).toBe('b:Mars'); r.act('b:Venus'); r.act('b:Mars'); expect(drawn('Mars')).toBe(false); expect(now()).toBe(null);
		r.act('b:Mars'); r.step(); open(ref); r.act('b:Mars'); expect(now()).toBe(null);
		r.act('b:Mars'); open('b:Mars'); r.act('go:bodies'); r.act('none:bodies'); expect(now()).toBe(null); r.act('def:bodies');
		// 「小行星」那一层开着,四颗总会画;没勾过、从别的卡片点过去的(选中着就画)也不收
		e.setSettings({ ...e.set, layers: { ...e.set.layers, minor: true } }); r.act('b:Ceres'); open('b:Ceres'); r.act('b:Ceres'); expect(drawn('Ceres')).toBe(true); expect(now()).toBe('b:Ceres');
		open('b:Uranus'); expect(drawn('Uranus')).toBe(true); r.act('b:Venus'); expect(now()).toBe('b:Uranus');
		open('x:Asc'); r.act('b:Moon'); expect(now()).toBe('x:Asc');
	});
	test('容许度从这里交给桌面版组件', ()=>{ const r = room(STYLE_PLAIN); r.act('go:orbs'); r.slide('orbScale', 1, 'start'); r.slide('orbScale', 1, 'end'); expect(r.main.props.onChange).toHaveBeenCalledWith({ orbs: null, orbScale: 2.5 }); });
	test('退出:简洁画法的方法、图层都放回,改过的留着', ()=>{
		const r = room(STYLE_PLAIN), a = r.x(); r.act('go:stars'); r.slide('恒星半径', 1, 'start'); r.slide('恒星半径', 1, 'end'); r.act('b:Uranus');
		r.session.close(); expect(drawn(a.scene, 'quest-stars')).toBe(0); expect(a.planetMap.has('Uranus')).toBe(true); expect(Object.prototype.hasOwnProperty.call(a, 'setParams')).toBe(false); expect(plainKept()['恒星半径']).toBe(8);
	});
});
