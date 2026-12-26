// 两种画法的信息卡:落宫、速度、禀赋、古典、相位都取自桌面版右栏,哪一行出不出跟它一样;每颗星、两种语言都排得下;解盘页转过去的记号两边都认。
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballWorld, paperPens } from './helpers/ballWorld';
import { CHARTS, chartOf } from './helpers/readingWorld';
import { interactionMethods } from '../../components/astro3d/astro3dMain/interaction';
import { sph } from '../../components/astro3d/sphMath';
import * as AstroConst from '../../constants/AstroConst';
import * as AstroHelper from '../../components/astro/AstroHelper';
import { detailOf } from '../../components/astro3d/skyball/detail';
import { layoutCard, wrapText } from '../xr/holo';
import { textWidth } from '../xr/xrPanel';
import { chart3dInspect } from '../xr/paneInspect';
import { Finder, armillaryInspect, cardOf } from '../xr/skyball/inspect';
import { createFacts } from '../xr/skyball/bodyFacts';
import { refOf } from '../xr/skyball/readTree';
import { listed } from '../xr/skyball/reading';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

const HAN = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/, AXES = ['Asc', 'MC', 'Desc', 'IC'];
let catalog;
beforeAll(async ()=>{ catalog = await loadCatalog(); await require('../questCanvasLang').installUiLang(Object.assign(window, { CanvasRenderingContext2D: window.CanvasRenderingContext2D || function Ctx(){} })); });
afterEach(()=>setLang('en'));

const at = (p)=>({ elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, p.x, p.y, p.z, 1] });
/** 「简洁」那一种的替身:详情出口是真的,星体放在各自的黄经上 */
function plain(key, shown = AstroConst.DEFAULT_OBJECTS){
	const chartObj = chartOf(key), has = new Set(shown), nodes = chartObj.chart.objects.filter((o)=>has.has(o.id)).map((planet)=>{ const p = sph(planet.lon, planet.lat || 0, 100); return { planet, visible: true, position: p, matrixWorld: at(p), parent: null }; });
	return { ...interactionMethods, chartMode: 'geo', chartObj, planetDisp: has, focusId: null, applyFocus: jest.fn(), getPlanetsAry: ()=>nodes, planetMap: new Map(nodes.map((n)=>[n.planet.id, n])) };
}
const good = (card, where)=>{
	const l = layoutCard({ ...card, footer: '捏住拖动', actions: {} });
	expect([where, l.overflow]).toEqual([where, false]);
	card.rows.forEach(([label, value])=>{
		expect([where, label, `${value}`.trim().length > 0 && `${label}`.trim().length > 0]).toEqual([where, label, true]);
		expect([where, label, value, wrapText(value, 34, 700, 3).join('').includes('…')]).toEqual([where, label, value, `${value}`.includes('…')]);      // 三行之内写得完
		expect(`${label}${value}`).not.toMatch(/undefined|NaN|null|\[object|\{/);
	});
	return l;
};
const label = (card, re)=>(card.rows.find((r)=>re.test(r[0])) || [])[1];
/** 一面一面翻完:行都收齐,名单取头一面的(不算「更多资料」) */
function whole(ad, t, where = t.key){
	const first = ad.detail(t);
	if(!first){ return first; }
	const rows = first.rows.slice(), n = first.pages || 1;
	good(first, `${where} 1`);
	for(let k = 1; k < n; k += 1){ ad.act('more', t); const d = ad.detail(t); expect(d.rows.length).toBeGreaterThan(0); expect(d.pages).toBe(n); good(d, `${where} ${k + 1}`); rows.push(...d.rows); }
	if(n > 1){ expect(first.list.items[0].id).toBe('more'); ad.act('more', t); expect(ad.detail(t)).toEqual(first); }      // 翻到底再点 = 回头一面
	return { ...first, rows, list: first.list && first.list.items.some((x)=>x.id !== 'more') ? { ...first.list, items: first.list.items.filter((x)=>x.id !== 'more') } : null };
}

describe('简洁', ()=>{
	test.each(CHARTS)('%s:每颗星、每个希腊点、四轴,两种语言的卡片每一面都排得下,英文不留汉字', (key)=>{
		const a = plain(key), ids = [...listed(a.chartObj, 'planet'), ...listed(a.chartObj, 'lots'), ...AXES];
		['zh', 'en'].forEach((g)=>{
			setLang(g);
			const ad = chart3dInspect(a, { turn: jest.fn() });
			ids.forEach((id)=>{ const t = { key: refOf(id), ref: refOf(id) }, d = whole(ad, t, `${key} ${g} ${id}`); expect(ad.label(t).title).toBe(d.title); expect(new Set(d.rows.map((r)=>r[0])).size).toBe(d.rows.length); if(g === 'en'){ expect(JSON.stringify(d).match(/"[^"]*[\u3000-\u9fff\uff00-\uffef][^"]*"/g)).toBe(null); } });
		});
	});
	test('落宫、速度、禀赋、古典都在,数与盘里的一致', ()=>{
		setLang('zh');
		const a = plain('north'), ad = chart3dInspect(a), card = (id)=>whole(ad, { key: refOf(id), ref: refOf(id) }), d = card('Mercury'), o = AstroHelper.getObject(a.chartObj, 'Mercury');
		expect(label(d, /^落宫$/)).toBe('第九宫'); expect(label(d, /^当前速度$/)).toContain(`${Math.round(o.lonspeed * 1000) / 1000}度`);
		expect(label(d, /^禀赋$/)).toBe('本垣，夜三分，界 · 分值 10'); expect(label(d, /^黄经$/)).toBe('65.133º');
		expect(label(d, /^偕日相$/)).toBe('自由光 (距日 18.7°)'); expect(label(d, /^宗派$/)).toBe('同宗');
		['远地点', '度数性质', '度数主星', '身体部位'].forEach((k)=>expect(label(d, new RegExp(`^${k}$`))).toBeTruthy());
		expect(label(d, /^特殊度数$/)).toBe(undefined); expect(label(card('Mars'), /^特殊度数$/)).toMatch(/^陷度/); expect(label(card('Jupiter'), /^宗派$/)).toBe('同宗 · 喜乐 11宫');
		expect(label(card('Moon'), /^月站$/)).toMatch(/^第27宿 后泻/); expect(label(card('Asc'), /^月站$/)).toMatch(/^第14宿 独星/);
	});
	test('相位名单同桌面版「标准相位」:一条不少、次序一样;点一颗转过去看它', ()=>{
		setLang('en');
		const a = plain('north'), turn = jest.fn(), ad = chart3dInspect(a, { turn }), t = { key: 'p:Moon', id: 'Moon' }, { list } = whole(ad, t);
		expect(list.items.slice(0, 4).map((x)=>[x.id, x.text, x.sub])).toEqual([['b:Venus', '60° Venus', 'Applying orb 7.378'], ['b:Jupiter', '120° Jupiter', 'Applying orb 4.803'], ['b:Mercury', '90° Mercury', 'Separating orb 5.883'], ['b:Saturn', '45° Saturn', 'Separating orb 1.965']]);
		const { Applicative, Exact, Separative, None } = a.chartObj.aspects.normalAsp.Moon, all = [].concat(Object.values(Applicative), Exact, Separative, None).filter((x)=>a.planetDisp.has(x.id));
		expect(list.items.map((x)=>x.id)).toEqual(all.map((x)=>refOf(x.id)));
		ad.act('b:Jupiter', t); expect(turn).toHaveBeenCalledWith('b:Jupiter');
		expect(()=>chart3dInspect(a).act('b:Jupiter', t)).not.toThrow();
		a.planetDisp = new Set(['Sun', 'Moon', 'Saturn']); expect(whole(ad, t).list.items.map((x)=>x.id)).toEqual(all.filter((x)=>a.planetDisp.has(x.id)).map((x)=>refOf(x.id)));
	});
	test('翻到后一面再看别的星:从头一面起;转去看别的星也是', ()=>{
		setLang('en');
		const a = plain('north'), ad = chart3dInspect(a), long = listed(a.chartObj, 'planet').filter((id)=>ad.detail({ key: refOf(id), ref: refOf(id) }).pages > 1).map((id)=>({ key: `p:${id}`, id }));
		expect(long.length).toBeGreaterThan(1);
		const [x, y] = long, one = ad.detail(x);
		ad.act('more', x); const two = ad.detail(x); expect(two.rows).not.toEqual(one.rows); expect(ad.detail({ key: refOf(x.id), ref: refOf(x.id) })).toEqual(two);
		expect(ad.detail(y).rows[0][0]).toBe('House'); ad.act('more', y); expect(ad.detail(x)).toEqual(one);
		ad.act('more', x); ad.act(refOf(y.id), x); expect(ad.detail(x)).toEqual(one); expect(()=>ad.act('more', null)).not.toThrow();
	});
	test('解盘页给的记号照样认:位置、选中、名字;没画出来的有卡片没有位置', ()=>{
		setLang('zh');
		const a = plain('north', ['Sun', 'Moon']), ad = chart3dInspect(a), sun = { key: 'b:Sun', ref: 'b:Sun' };
		expect(ad.position(sun)).toEqual(ad.position({ key: 'p:Sun', id: 'Sun' })); ad.select(sun); expect(a.focusId).toBe('Sun'); expect(ad.detail(sun)).toEqual(ad.detail({ key: 'p:Sun', id: 'Sun' }));
		const mars = { key: 'b:Mars', ref: 'b:Mars' }, d = ad.detail(mars);
		expect(ad.position(mars)).toBe(null); expect(d.title).toBe('火星'); expect(d.subtitle).toContain('盘上没有画它'); expect(label(d, /^落宫$/)).toBe('第七宫');
		ad.select(mars); expect(a.focusId).toBe(null);
		expect(ad.detail({ key: 'b:Nobody', ref: 'b:Nobody' }).rows).toEqual([]); expect(ad.detail(null)).toBe(null); expect(ad.detail({ key: 'p:Nobody', id: 'Nobody' })).toBe(null);
	});
	test('换了中心:只写它在那张图里的位置,不掺地心盘的宫位与相位', ()=>{
		setLang('zh');
		const a = plain('north'), ad = chart3dInspect(a); a.chartMode = 'helio';
		const d = whole(ad, { key: 'p:Mars', id: 'Mars' }), names = d.rows.map((r)=>r[0]);
		expect(d.list).toBe(null); ['落宫', '禀赋', '宗派', '远地点'].forEach((k)=>expect(names).not.toContain(k)); expect(names.length).toBeGreaterThan(2);
	});
});

describe('浑天仪', ()=>{
	let w, pens;
	beforeEach(()=>{ pens = paperPens(); w = ballWorld(THREE, catalog); w.e.sky.chartObj = chartOf('north'); });      // 随测试带的那张盘缺右栏要的几样:换成引擎算的整份
	afterEach(()=>{ w.close(); pens.mockRestore(); });
	const adapter = ()=>armillaryInspect(w.arm, new Finder(w.arm), { turn: jest.fn(), measuring: ()=>false, mark: jest.fn(), held: { of: ()=>null } });
	const CLASSIC = ['禀赋', '宗派', '远地点', '度数性质', '度数主星', '身体部位'];
	test('每颗星两种语言、每一面都排得下,英文不留汉字;相位一颗不少', ()=>{
		const ad = adapter(), ids = [...Object.keys(w.e.now.byId).map((id)=>`b:${id}`), ...AXES.map((id)=>`x:${id}`)];
		['zh', 'en'].forEach((g)=>{ setLang(g); ids.forEach((ref)=>{ const d = whole(ad, { key: ref, ref }, `${g} ${ref}`), raw = detailOf(w.e, ref, 'hans').groups.find((x)=>x.title === '与谁成相位'); expect(d.list ? d.list.items.map((x)=>x.id) : []).toEqual(raw ? raw.rows.map((r)=>r.ref) : []); if(g === 'en'){ expect([ref, HAN.test(JSON.stringify(d))]).toEqual([ref, false]); } }); });
	});
	test('当日升落:有中天高度时写出来,只是解释的不写', ()=>{
		setLang('zh');
		const { e } = w; e.wantDay = ()=>({ bodies: { Moon: { rise: e.now.jd, transit: e.now.jd + 0.2, set: e.now.jd + 0.4, top: 68.2, state: null }, Sun: { rise: null, set: null, transit: e.now.jd, top: null, state: null }, Mars: { state: 'down', rise: null, set: null, transit: null, top: null } } });
		const ad = adapter(), row = (ref)=>label(whole(ad, { key: ref, ref }), /^当日升落$/);
		expect(row('b:Moon')).toMatch(/ · 过中天时高 68°$/); expect(row('b:Sun')).not.toContain('走到最高处'); expect(row('b:Mars')).toBe('整天在地平以下');
		setLang('en'); const en = label(whole(ad, { key: 'b:Moon', ref: 'b:Moon' }), /^Rise and Set$/); expect(en).toMatch(/ · 68° high at transit$/); expect(en).not.toMatch(HAN);
	});
	test('名字写到七个:副名一行放得下几个写几个,其余另起一行,一个不丢', ()=>{
		['zh', 'en'].forEach((g)=>{
			setLang(g);
			const names = ['Alpha Orionis', 'Betelgeuse Betelgeuse', 'α Ori', '58 Ori', 'HIP 27989', 'HD 39801', 'HR 2061', '第八个'], c = cardOf({ title: '参宿四', type: '', names, groups: [] });
			expect(textWidth(c.subtitle, 32)).toBeLessThanOrEqual(1032);
			const row = c.rows.find((r)=>/别名与编号|Other names/.test(r[0])), got = `${c.subtitle} · ${row[1]}`.split(' · ');
			expect(got).toEqual(names.slice(0, 7)); expect(c.lead).toBe(1); expect(cardOf({ title: 'x', type: '', names: ['a', 'b'], groups: [] }).rows).toEqual([]);
			expect(cardOf({ title: 'a', type: '', names: ['a', 'b'], groups: [] }).subtitle).toBe('b');
		});
		setLang('en');
		const ad = adapter(), S = w.arm.stars; let most = 0;
		for(let i = 0; i < 60; i += 1){ const ref = `s:0.${S.order[i]}`, d = whole(ad, { key: ref, ref }), raw = detailOf(w.e, ref, 'en'); most = Math.max(most, raw.names.length); const shown = `${d.subtitle} · ${label(d, /^Other names$/) || ''}`; raw.names.slice(0, 7).filter((x)=>x !== d.title).forEach((x)=>expect(shown).toContain(x)); }
		expect(most).toBeGreaterThan(3);
	});
	test('古典那几项只在起盘那一刻写:拨动了时间就没有', ()=>{
		setLang('zh');
		const ad = adapter(), t = { key: 'b:Sun', ref: 'b:Sun' }, names = ()=>whole(ad, t).rows.map((r)=>r[0]);
		expect(names()).toEqual(expect.arrayContaining(CLASSIC));
		w.e.setOffset(5); w.step(0); const later = names(); CLASSIC.forEach((k)=>expect(later).not.toContain(k)); expect(later).toContain('高度');
	});
});

describe('一颗星只排一回', ()=>{
	test('同一张盘、同一种语言拿到的是同一份;换语言换一份;盘不全不报错', ()=>{
		const f = createFacts(), v = chartOf('north'); setLang('zh');
		const a = f.of(v, 'Sun'); expect(f.of(v, 'Sun')).toBe(a); expect(f.aspects(v, 'Sun')).toBe(f.aspects(v, 'Sun'));
		setLang('en'); const b = f.of(v, 'Sun'); expect(b).not.toBe(a); expect(JSON.stringify(b)).not.toMatch(HAN);
		[null, {}, { err: 1 }, { chart: {} }, { chart: { objects: [] } }].forEach((x)=>{ expect(f.of(x, 'Sun')).toEqual({ base: [], worth: [], classical: [] }); expect(f.aspects(x, 'Sun')).toEqual([]); });
	});
	test('排一颗要多久(开发版的 React 在这台电脑上)', ()=>{
		const long = [];
		CHARTS.forEach((key)=>['zh', 'en'].forEach((g)=>{ setLang(g); const v = chartOf(key), f = createFacts(); listed(v, 'planet').forEach((id)=>{ const t = performance.now(); f.of(v, id); f.aspects(v, id); long.push(performance.now() - t); }); }));
		long.sort((x, y)=>y - x);
		if(process.env.READ_TIMES){ console.log('一颗星 ms', long.slice(0, 6).map((x)=>x.toFixed(2)).join(' '), '中位', long[Math.floor(long.length / 2)].toFixed(3)); }
		expect(long[Math.floor(long.length / 2)]).toBeLessThan(8);
	});
});
