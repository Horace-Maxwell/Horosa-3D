// 平面盘 · 占星盘(xr/flat/wheelAstro):落点与画出来的字是同一处、摆在它该在的经度上;不碰原来那份盘;卡片只写算出来的
import AstroChartCircle from '../../components/astro/AstroChartCircle';
import * as AstroConst from '../../constants/AstroConst';
import * as AstroText from '../../constants/AstroText';
import { splitDegree } from '../../components/astro/AstroHelper';
import { chartPrefs } from '../chartPrefs';
import { setLang } from '../questI18n';
import { toEn } from '../uiEnglish';
import * as wheel from '../xr/flat/wheelAstro';
import { flatPaper, placeOf } from './helpers/flatPaper';
import { CHARTS, chartOf } from './helpers/readingWorld';

jest.mock('../../utils/cssVar', ()=>({ cssVar: (name, fallback)=>fallback }));

const S = 2048, HAN = /[\u3400-\u9fff\u3000-\u303f\uff00-\uffef]/;
let off;
beforeAll(()=>{ off = flatPaper(); });
afterAll(()=>off());
beforeEach(()=>{ window.localStorage.clear(); chartPrefs.forget(); setLang('zh'); });
const pace = { turn: async ()=>{} };
const paint = async (chartObj, more = {})=>{ const canvas = document.createElement('canvas'); canvas.width = S; canvas.height = S; const got = await wheel.draw({ chartObj, canvas, pace, ...more }); return { ...got, log: canvas.getContext('2d').log }; };
const mod = (v)=>((v % 360) + 360) % 360;
// 盘上的方位 → 黄经:上升点在正左,黄经逆时针增
const lonAt = (b, first)=>mod(Math.atan2(b.v - 0.5, 0.5 - b.u) * 180 / Math.PI + first);

test.each(CHARTS)('%s:勾着的星都有落点,同在一圈上,离自己的黄经不远,字与盘上画的一致', async (key)=>{
	const chartObj = chartOf(key), before = JSON.stringify(chartObj), { bodies, ring, data, log } = await paint(chartObj);
	expect(JSON.stringify(chartObj)).toBe(before);
	expect(document.body.children).toHaveLength(0);                // 用完就拆
	expect(ring).toEqual({ u: 0.5, v: 0.5, r: expect.any(Number) });
	expect(ring.r).toBeGreaterThan(0.48);
	const has = AstroConst.DEFAULT_OBJECTS.filter((id)=>chartObj.chart.objects.some((o)=>o.id === id));
	expect(Object.keys(bodies).sort()).toEqual([...has].sort());
	const first = chartObj.chart.houses.find((h)=>h.id === 'House1').lon, far = Object.values(bodies).map((b)=>Math.hypot(b.u - 0.5, b.v - 0.5));
	expect(Math.max(...far) - Math.min(...far)).toBeLessThan(1e-6);
	has.forEach((id)=>{
		const b = bodies[id], o = chartObj.chart.objects.find((x)=>x.id === id), gap = mod(lonAt(b, first) - o.lon);
		// 挤在一起的往前让,一颗让七度半
		expect([id, gap < 60 || gap > 359.99]).toEqual([id, true]);
		expect([b.text, b.weight, b.angle]).toEqual([AstroText.AstroMsg[id], '400', expect.any(Number)]);
		expect(Math.abs(b.angle)).toBeLessThan(1e-9);           // 字都正着写
		expect(b.font).toMatch(/^ywastrochart, /);
		// 真画在那儿:同一个字、同一号、同一支颜色,笔画正中与报的落点相差不到半个像素
		const put = log.filter((l)=>l.op === 'fillText' && l.mix === 'source-over' && l.text === b.text && l.fill === b.color && Math.abs(parseFloat(/([\d.]+)px/.exec(l.font)[1]) * l.m[0] - b.size * S) < 0.01);
		expect([id, put.some((l)=>{ const px = parseFloat(/([\d.]+)px/.exec(l.font)[1]), [x, y] = placeOf(l, l.x, l.y - px * 0.3); return Math.hypot(x - b.u * S, y - b.v * S) < 0.5; })]).toEqual([id, true]);
	});
	// 没跟别的挤着的,就在自己的经度上
	expect(has.filter((id)=>{ const gap = mod(lonAt(bodies[id], first) - chartObj.chart.objects.find((x)=>x.id === id).lon); return Math.min(gap, 360 - gap) < 0.01; }).length).toBeGreaterThan(4);
	expect(data.chartObj).toBe(chartObj);
});

test('最小的字也有画布宽的 1.1% 以上;不认得的图形一个没有', async ()=>{
	const complain = jest.spyOn(console, 'error').mockImplementation(()=>{}), { log } = await paint(chartOf('north'));
	const sizes = log.filter((l)=>l.op === 'fillText').map((l)=>parseFloat(/([\d.]+)px/.exec(l.font)[1]) * Math.hypot(l.m[0], l.m[1]) / S);
	expect(Math.min(...sizes)).toBeGreaterThan(0.011);
	expect(complain).not.toHaveBeenCalled();
	complain.mockRestore();
});

test('显示哪些星、只画符号、相位勾了哪几种,都照现有的设置', async ()=>{
	const chartObj = chartOf('north');
	chartPrefs.set({ planets: ['Sun', 'Moon', 'Pluto'] });
	expect(Object.keys((await paint(chartObj)).bodies).sort()).toEqual(['Moon', 'Pluto', 'Sun']);
	chartPrefs.set({ planets: [] });
	expect(await paint(chartObj)).toMatchObject({ bodies: {}, ring: { u: 0.5, v: 0.5 } });
	chartPrefs.set({ planets: AstroConst.DEFAULT_OBJECTS, display: AstroConst.CHART_DEFAULTOPTS.concat(AstroConst.CHART_GLYPH_ONLY) });
	const bare = await paint(chartObj);
	expect(bare.log.some((l)=>/º$/.test(l.text || ''))).toBe(false);
	expect(Object.keys(bare.bodies).length).toBe(12);
	window.localStorage.setItem(AstroConst.AspKey, JSON.stringify(['Asp90']));
	const { data } = await paint(chartObj), kinds = Object.keys(chartObj.aspects.normalAsp).flatMap((id)=>wheel.aspectsOf(id, data)).map((a)=>a.asp);
	expect(kinds.length).toBeGreaterThan(0);
	expect(new Set(kinds)).toEqual(new Set([90]));
});

test.each(CHARTS)('%s:卡片上列的相位与盘上画的相位线一条不多、一条不少', async (key)=>{
	const chartObj = chartOf(key), { data, log } = await paint(chartObj);
	const drawn = new Set(log.filter((l)=>l.op === 'fillText' && l.mix === 'source-over' && /ywastro/.test(l.font) && /\b14px/.test(l.font)).map((l)=>placeOf(l).map((v)=>v.toFixed(1)).join()));
	const pairs = new Set();
	Object.keys(chartObj.aspects.normalAsp).filter((id)=>data.shown.has(id)).forEach((id)=>wheel.aspectsOf(id, data).forEach((a)=>pairs.add([id, a.id].sort().concat(a.asp).join('|'))));
	expect(pairs.size).toBe(drawn.size);
	expect(pairs.size).toBeGreaterThan(3);
});

test('卡片:星座度分与盘上同一种取法;中英文都全,英文里没有汉字', async ()=>{
	for(const key of CHARTS){
		const chartObj = chartOf(key);
		chartPrefs.set({ planets: chartObj.chart.objects.map((o)=>o.id), lots: (chartObj.lots || []).map((o)=>o.id) });
		const { data, bodies } = await paint(chartObj);                    // eslint-disable-line no-await-in-loop
		expect(Object.keys(bodies).length).toBeGreaterThan(12);
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			Object.keys(bodies).forEach((id)=>{
				const f = wheel.facts(id, data), o = chartObj.chart.objects.concat(chartObj.lots || []).find((x)=>x.id === id), text = JSON.stringify(f), d = splitDegree(o.signlon);
				expect(text).not.toMatch(/undefined|NaN|null|\[object/);
				expect([id, lang === 'en' ? HAN.test(text) : HAN.test(f.title) || id === f.title]).toEqual([id, lang !== 'en']);
				expect(f.sub).toMatch(new RegExp(` ${d[0]}°${`${d[1]}`.padStart(2, '0')}′$`));
				f.rows.forEach((r)=>expect(r).toEqual([expect.stringMatching(/./), expect.stringMatching(/./)]));
			});
		});
	}
});

test('卡片:逐行写什么', ()=>{
	const o = (id, more)=>({ id, type: 'Planet', lon: 0, sign: 'Aries', signlon: 0, lat: 0, decl: 0, house: 'House3', ...more });
	const chartObj = {
		chart: { objects: [
			o('Mars', { sign: 'Taurus', signlon: 5.99, lat: -1.5, decl: 23.75, lonspeed: -0.2, outOfBounds: true, selfDignity: ['exile', 'term'], score: -3 }), o('Moon', { lonspeed: 13.2, selfDignity: [], score: 0 }), o('Venus', { lonspeed: 0.004, stationState: 'S' }),
			o('Asc', { type: 'Generic', house: 'House1' }), o('Uranus', {}), o('Pluto', {}), o('Sun', {}),
		] },
		lots: [{ id: 'Pars Spirit', type: 'Arabic Part', sign: 'Leo', signlon: 1, lat: 0, decl: 0, house: 'House5' }],
		aspects: { normalAsp: {
			Mars: { Exact: [], Applicative: [{ id: 'Moon', asp: 90, orb: 2.5 }], Separative: [], None: [{ id: 'Sun', asp: 120, orb: 0.1 }] },
			Venus: { Exact: [{ id: 'Mars', asp: 0, orb: 0.25 }], Applicative: [], Separative: [] }, Uranus: { Exact: [], Applicative: [{ id: 'Pluto', asp: 60, orb: 1 }], Separative: [{ id: 'Mars', asp: 45, orb: 1 }] },
		} },
	};
	const data = { chartObj, shown: new Set(['Mars', 'Moon', 'Venus', 'Asc', 'Uranus', 'Pluto', 'Sun', 'Pars Spirit']), asps: new Set([0, 60, 90, 120, 180]), outer: false };
	expect(wheel.facts('Mars', data)).toEqual({ title: '火星', sub: '金牛 5°59′', rows: [['宫位', '第 3 宫'], ['每天走', '0.200° · 逆行'], ['黄纬', '−1°30′'], ['赤纬', '+23°45′ · 出界'], ['禀赋', '陷、界 · −3 分'], ['合相', '金星 · 差 0°15′ · 正相位'], ['刑相', '月亮 · 差 2°30′ · 入相']] });
	expect(wheel.facts('Moon', data).rows).toEqual([['宫位', '第 3 宫'], ['每天走', '13.200° · 顺行'], ['赤纬', '0°00′'], ['禀赋', '游走 · 0 分'], ['刑相', '火星 · 差 2°30′ · 入相']]);
	expect(wheel.facts('Venus', data).rows[1]).toEqual(['每天走', '0.004° · 留驻']);
	expect(wheel.facts('Pars Spirit', data)).toEqual({ title: '精神点', sub: '狮子 1°00′', rows: [['宫位', '第 5 宫']] });        // 希腊点的黄纬赤纬引擎没算
	expect([wheel.aspectsOf('Pluto', data), wheel.aspectsOf('Pluto', { ...data, outer: true }).length]).toEqual([[], 1]);        // 三王星之间的相位,盘上不画就不写
	expect(wheel.facts('Vulcanus', data).rows).toEqual([]);
	setLang('en');
	expect(wheel.facts('Mars', data)).toEqual({ title: 'Mars', sub: 'Taurus 5°59′', rows: [['House', 'House 3'], ['Daily motion', '0.200° · retrograde'], ['Latitude', '−1°30′'], ['Declination', '+23°45′ · out of bounds'], ['Dignities', 'Detriment, Bounds · score −3'], ['Conjunction', 'Venus · orb 0°15′ · exact'], ['Square', 'Moon · orb 2°30′ · applying']] });
	expect(wheel.LABEL()).toBe('Western wheel');
	expect(wheel.nameOf('Pars Eros')).toBe('Part of Eros');
});

test('禀赋的英文与页面上那份对照表同一套说法', ()=>{
	setLang('en');
	const of = (k)=>wheel.facts('Sun', { chartObj: { chart: { objects: [{ id: 'Sun', sign: 'Leo', signlon: 1, selfDignity: [k] }] } }, shown: new Set(), asps: new Set() }).rows[0][1];
	['ruler', 'exalt', 'dayTrip', 'nightTrip', 'partTrip', 'term', 'exile', 'fall'].forEach((k)=>expect(of(k)).toBe(toEn(AstroText.AstroMsg[k], 'astrochart3D')));
	expect(of('face')).toBe('Face');
});

test('星、宫位、相位各占一步,画时一步让一帧;层次与桌面版一口气画完的一样', async ()=>{
	const turns = [], order = [], spies = ['desposeStars', 'desposeHouses', 'desposeAspects'].map((k)=>{ const own = AstroChartCircle.prototype[k]; return jest.spyOn(AstroChartCircle.prototype, k).mockImplementation(function step(...a){ order.push([k, turns.length]); return own.apply(this, a); }); });
	await paint(chartOf('north'), { pace: { turn: async ()=>{ turns.push(1); } } });
	spies.forEach((s)=>s.mockRestore());
	expect(order.map((x)=>x[0])).toEqual(['desposeStars', 'desposeHouses', 'desposeAspects']);
	expect(new Set(order.map((x)=>x[1])).size).toBe(3);
});

test('中途作废:抛 AbortError,屏幕外那块也拆掉;一开始就作废的什么都不做', async ()=>{
	const signal = { aborted: false }, n = { turns: 0 };
	await expect(paint(chartOf('north'), { signal, pace: { turn: async ()=>{ n.turns += 1; if(n.turns === 2){ signal.aborted = true; } } } })).rejects.toMatchObject({ name: 'AbortError' });
	expect([n.turns, document.body.children.length]).toEqual([2, 0]);
	await expect(paint(chartOf('north'), { signal: { aborted: true } })).rejects.toMatchObject({ name: 'AbortError' });
});

test('预热:拿编的盘画一遍就好,叫几次只做一回', async ()=>{
	const complain = jest.spyOn(console, 'error').mockImplementation(()=>{}), draws = jest.spyOn(AstroChartCircle.prototype, 'drawChart');
	expect(await Promise.all([wheel.warm({ pace }), wheel.warm({ pace })])).toEqual([true, true]);
	expect([draws.mock.calls.length, complain.mock.calls]).toEqual([1, []]);
	draws.mockRestore(); complain.mockRestore();
});

test('符号字体没取到:报错,不拿字母顶上;下回再取', async ()=>{
	jest.resetModules();
	const fresh = require('../xr/flat/wheelAstro'), canvas = document.createElement('canvas');
	canvas.width = S; canvas.height = S;
	document.fonts.load.mockResolvedValueOnce([]);
	await expect(fresh.draw({ chartObj: chartOf('north'), canvas, pace })).rejects.toThrow();
	await expect(fresh.draw({ chartObj: chartOf('north'), canvas, pace })).resolves.toMatchObject({ ring: { u: 0.5 } });
});
