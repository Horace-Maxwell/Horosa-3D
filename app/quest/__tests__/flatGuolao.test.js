// 平面盘 · 七政四余(xr/flat/wheelGuolao 与 guolaoCast / guolaoBoard / guolaoWords):
// 口径锁在七政页的缺省;报出的落点就是画出来的那个字;罗计两颗报在天文上的名下;最小的字够大;少了哪样照样画;卡片只写算出来的;
// 同一刻的盘,与桌面版的圆盘(喂 Java 规则服务的标准答案)画出来的一样:两圈神煞、虚实、庙旺、星的颜色。
import React from 'react';
import ReactDOM from 'react-dom';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import DateTime from '../../components/comp/DateTime';
import GuoLaoMoiraWheel from '../../components/guolao/GuoLaoMoiraWheel';
import { applyGuolaoNodeMode } from '../../components/guolao/main/aspectsNodeMode';
import { HOUSE_BRANCH, TWELVE_SIGNS } from '../../components/guolao/moiraWheel/constants';
import { sectorTheta } from '../../components/guolao/moiraWheel/geometry';
import { buildLocalNongliLite } from '../../utils/baziLunarLocal';
import { QUEST_ROUTES } from '../engine/routes';
import { setLang } from '../questI18n';
import { profileToFields } from '../questProfile';
import { castGuolao, guolaoFields } from '../xr/flat/guolaoCast';
import { BADGES, MIN, agesOf, cornersOf, godsOf, layGods, ringsOf, spread } from '../xr/flat/guolaoBoard';
import { GODS_EN, bodyOfChar, godName, otherNode } from '../xr/flat/guolaoWords';
import * as wheel from '../xr/flat/wheelGuolao';
import { flatPaper, placeOf } from './helpers/flatPaper';

const S = 2048, HAN = /[㐀-鿿　-〿＀-￯]/, pace = { turn: async ()=>{} };
// 引擎给的真盘(只留盘上读的几样):[黄经, 赤经, 日行度]。甲 = 1990-05-17 13:20 上海;乙 = 1984-08-09 18:15 悉尼,命度的黄经在宝瓶末、赤经已进双鱼;now = 2026-12-23 18:30 上海
const REAL = {
	甲: { Sun: [56.056, 53.735, 0.964], Moon: [318.843, 321.029, 12.86], Venus: [14.785, 14.328, 1.143], Jupiter: [99.869, 100.749, 0.191], Mercury: [37.918, 36.486, 0.011], Mars: [349.612, 351.142, 0.742], Saturn: [295.218, 297.142, -0.02], 'South Node': [131.248, 133.705, -0.053], 'North Node': [311.248, 313.705, -0.053], 'Purple Clouds': [64.959, 63.014, 0], 'Dark Moon': [231.672, 227.823, 0.112], Uranus: [279.141, 279.971, -0.026], Neptune: [284.327, 285.455, -0.016], Pluto: [226.12, 228.201, -0.028], Asc: [168.033, 168.996], MC: [77.227, 76.12] },
	乙: { Sun: [136.915, 139.367, 0.959], Moon: [290.545, 292.83, 12.55], Venus: [151.876, 154.415, 1.23], Jupiter: [273.788, 274.128, -0.063], Mercury: [162.119, 162.366, 0.449], Mars: [235.706, 232.775, 0.483], Saturn: [220.293, 218.612, 0.043], 'South Node': [242.808, 240.752, -0.053], 'North Node': [62.808, 60.752, -0.053], 'Purple Clouds': [350.793, 351.542, 0], 'Dark Moon': [356.996, 359.117, 0.112], Uranus: [249.566, 247.902, -0.007], Neptune: [268.913, 268.826, -0.016], Pluto: [209.585, 213.337, 0.017], Asc: [328.931, 331.068], MC: [235.317, 232.975] },
	now: { Sun: [271.598, 271.741, 1.018], Moon: [82.687, 81.764, 15.273], Venus: [225.235, 223.737, 0.924], Jupiter: [146.848, 149.38, -0.034], Mercury: [266.344, 265.985, 1.566], Mars: [158.506, 161.273, 0.202], Saturn: [8.073, 8.397, 0.023], 'South Node': [143.297, 145.63, -0.053], 'North Node': [323.297, 325.63, -0.053], 'Purple Clouds': [175.578, 175.941, 0], 'Dark Moon': [281.122, 282.416, 0.111], Uranus: [62.584, 60.548, -0.035], Neptune: [1.645, 2.059, 0.006], Pluto: [304.106, 307.525, 0.028], Asc: [112.931, 114.754], MC: [11.91, 10.952] },
};
const SU = '壁1.975 奎11.709 娄28.528 胃40.723 昴56.077 毕67.015 觜81.156 参82.881 井95.589 鬼127.761 柳129.284 星141.777 张162.287 翼164.826 轸183.829 角201.175 亢213.099 氐222.591 房239.572 心245.156 尾252.391 箕271.310 斗281.276 牛305.127 女311.798 虚322.771 危331.329 室346.075';
const CUSPS = [168.03, 194.92, 225.16, 257.23, 289.27, 319.88, 348.03, 14.92, 45.16, 77.23, 109.27, 139.88];
const answer = (key)=>({ params: { doubingSu28: 0 }, chart: { displayCoord: 'equatorial', fixedStarSu28: SU.split(' ').map((s)=>({ name: s[0], ra: Number(s.slice(1)), lon: Number(s.slice(1)) })), objects: Object.keys(REAL[key]).map((id)=>{ const [lon, ra, lonspeed] = REAL[key][id]; return { id, lon, ra, lonspeed }; }) } });
const v = (value)=>({ value });
function fieldsOf(date, time, zone, lat, lon, gpsLat, gpsLon){
	const [year, month, day] = date.split('-').map(Number), [hour, minute] = time.split(':').map(Number), at = Object.assign(new DateTime(), { ad: 1, year, month, date: day, hour, minute, second: 0, zone });
	return { date: v(at), time: v(at.clone()), ad: v(1), zone: v(zone), lat: v(lat), lon: v(lon), gpsLat: v(gpsLat), gpsLon: v(gpsLon), tradition: v(0), strongRecption: v(0), simpleAsp: v(0), virtualPointReceiveAsp: v(0), name: v(null), pos: v(null), moiraTransitAt: v({ date: '2026/12/23', time: '18:30:00' }) };
}
const FIELDS = { 甲: fieldsOf('1990-05-17', '13:20', '+08:00', '31n13', '121e28', 31.2166, 121.4666), 乙: fieldsOf('1984-08-09', '18:15', '+10:00', '33s52', '151e13', -33.8666, 151.2166) };
const askOf = (key, over)=>({ chart: jest.fn(async (p)=>answer(p.predictive ? 'now' : key)), houses: jest.fn(async ()=>({ staticHousesBySystem: { P: CUSPS } })), ...over });
const paint = async (key, over)=>{ const canvas = document.createElement('canvas'); canvas.width = S; canvas.height = S; const ask = askOf(key, over), got = await wheel.draw({ fields: FIELDS[key], chartObj: null, canvas, pace, ask }); return { ...got, ask, log: canvas.getContext('2d').log }; };
const px = (o)=>parseFloat(/([\d.]+)px/.exec(o.font)[1]) * Math.hypot(o.m[2], o.m[3]);        // 按高矮量:挤的拼音只压窄、不压矮
const wrote = (log)=>log.filter((o)=>o.op === 'fillText' && o.mix === 'source-over');
const mod = (x)=>((x % 360) + 360) % 360, apart = (a, b)=>Math.abs(mod(a - b + 180) - 180);

// 一个字(一条拼音)占的斜方块碰没碰着
const hit = (A, B)=>[A, B].every((o)=>[[Math.cos(o.t), Math.sin(o.t)], [-Math.sin(o.t), Math.cos(o.t)]].every(([x, y])=>{ const reach = (q)=>q.w / 2 * Math.abs(Math.cos(q.t) * x + Math.sin(q.t) * y) + q.h / 2 * Math.abs(-Math.sin(q.t) * x + Math.cos(q.t) * y); return Math.abs((A.x - B.x) * x + (A.y - B.y) * y) < reach(A) + reach(B) - 0.6; }));

let off, warn, fail;
beforeAll(()=>{ off = flatPaper(); });
afterAll(()=>off());
beforeEach(()=>{ window.localStorage.clear(); setLang('zh'); warn = jest.spyOn(console, 'warn').mockImplementation(()=>{}); fail = jest.spyOn(console, 'error').mockImplementation(()=>{}); });
afterEach(()=>{ const said = fail.mock.calls.slice(); warn.mockRestore(); fail.mockRestore(); setLang('zh'); expect(said).toEqual([]); });

describe('取数', ()=>{
	test('口径锁在七政页的缺省:盘上、本机存过别的取法都不带进来,也不改传进来的 fields', async ()=>{
		const odd = { ...FIELDS.甲, doubingSu28: v(3), guolaoLifeMode: v('yumao'), guolaoNodeMode: v('northRahuSouthKetu'), guolaoNodeType: v('true'), guolaoBodyMode: v('子'), planetaryHourMethod: v('equal'), sunriseMode: v('apparent') }, was = JSON.stringify(odd), ask = askOf('甲');
		window.localStorage.setItem('horosaGuolaoLifeMode', 'gumao'); window.localStorage.setItem('horosaGuolaoTrueSolarTime', 'mean');
		const got = await castGuolao({ fields: odd, ask });
		expect(JSON.stringify(odd)).toBe(was);
		const [natal, transit] = ask.chart.mock.calls.map((c)=>c[0]);
		expect(natal).toMatchObject({ date: '1990/05/17', time: '13:20:00', zone: '+08:00', doubingSu28: 0, zodiacal: 0, hsys: 0, guolaoLifeMode: 'asc', predictive: 0 });
		['guolaoNodeType', 'guolaoLilithType', 'trueSolarTime', 'planetaryHourMethod', 'sunriseMode', 'guolaoBodyMode', 'siderealAyanamsa'].forEach((k)=>expect([k, natal[k]]).toEqual([k, undefined]));
		expect(transit).toMatchObject({ date: '2026/12/23', time: '18:30:00', zone: '+08:00', predictive: 1, lat: '31n13' });
		expect(ask.houses.mock.calls[0][0]).toMatchObject({ date: '2026/12/23', staticDate: '1990/05/17', staticTime: '13:20:00', nodeType: 'mean', nodeMode: 'northKetuSouthRahu' });
		// 宫头与本命盘用同一份截到整分的经纬:不然两边的上升差几百分之一度,十宫头离开「顶」
		const h = ask.houses.mock.calls[0][0]; expect(h.gpsLat).toBeCloseTo(31 + 13 / 60, 9); expect(h.gpsLon).toBeCloseTo(121 + 28 / 60, 9);
		// 本机算法那一层收得下,没有漏键
		expect(QUEST_ROUTES['/chart'].params(natal)).toMatchObject({ doubingSu28: 0, guolaoLifeMode: 'asc', southchart: false });
		expect(QUEST_ROUTES['/qizhengelection/pan'].params(ask.houses.mock.calls[0][0])).toEqual(ask.houses.mock.calls[0][0]);
		// 换好罗计(盘上 South Node = 计,在升交点)、挂好四柱(真太阳时)与出生时刻(岁数环靠它起算)
		const at = (id)=>got.natal.chart.objects.find((o)=>o.id === id).lon;
		expect([at('South Node'), at('North Node')]).toEqual([311.248, 131.248]);
		expect(['year', 'month', 'day', 'time'].map((k)=>got.natal.chart.nongli.bazi[k].ganzi)).toEqual(['庚午', '辛巳', '壬午', '丁未']);
		expect(got.natal.params).toMatchObject({ date: '1990/05/17', guolaoLifeMode: 'asc' });
		expect(got.rules.planets.find((p)=>p.id === 'Jupiter').dignity).toBe('升殿');
		expect(guolaoFields(odd).lat).toBe(odd.lat);
	});
	test('头显版自己的命盘 → fields 直接能用(没有指定流年时刻:取此刻)', async ()=>{
		const ask = askOf('甲'), got = await castGuolao({ fields: profileToFields({ name: '甲', date: '1990-05-17', time: '13:20', zone: '+08:00', place: { name: '上海', lat: '31n13', lon: '121e28', gpsLat: 31.2166, gpsLon: 121.4666 } }), ask });
		expect(ask.chart.mock.calls[0][0]).toMatchObject({ date: '1990/05/17', time: '13:20:00', lat: '31n13', doubingSu28: 0, guolaoLifeMode: 'asc' });
		expect(got.transitParams.date.slice(0, 4)).toBe(`${new Date(Date.now() + 8 * 3600e3).getUTCFullYear()}`);
		expect(got.rules.godHits).toHaveLength(12);
	});
	test('时柱按真太阳时:上海的钟表 12:55 还是午时,真太阳时已进未时', async ()=>{
		const f = fieldsOf('1990-05-17', '12:55', '+08:00', '31n13', '121e28', 31.2166, 121.4666), p = { date: '1990/05/17', time: '12:55:00', ad: 1, zone: '+08:00', lat: '31n13', lon: '121e28', gpsLat: 31.2166, gpsLon: 121.4666 };
		const got = await castGuolao({ fields: f, ask: askOf('甲') });
		expect(got.natal.chart.nongli.bazi.time.ganzi).toBe('丁未');
		expect(got.natal.chart.nongli.birth).toBe(buildLocalNongliLite({ ...p, timeAlg: 0 }).bazi.nongli.birth);
	});
	test('流年盘、宫头、农历、规则哪样没有都不碍事;本命盘没有就说清楚', async ()=>{
		const broken = async ()=>{ throw new Error('x'); }, got = await castGuolao({ fields: FIELDS.甲, ask: askOf('甲', { chart: async (p)=>(p.predictive ? null : answer('甲')), houses: broken, nongli: ()=>{ throw new Error('y'); }, rules: ()=>{ throw new Error('z'); } }) });
		expect([got.transit, got.houses, got.rules]).toEqual([null, null, null]);
		expect(got.natal.chart.objects).toHaveLength(16);
		await expect(castGuolao({ fields: FIELDS.甲, ask: askOf('甲', { chart: async ()=>undefined }) })).rejects.toThrow('七政盘没有算出来');
	});
	test('中途作废:抛 AbortError,不再往下算,也不留下东西', async ()=>{
		const stop = new AbortController(), rules = jest.fn(), ask = askOf('甲', { rules, houses: async ()=>{ stop.abort(); return null; } });
		await expect(wheel.draw({ fields: FIELDS.甲, canvas: document.createElement('canvas'), pace, signal: stop.signal, ask })).rejects.toMatchObject({ name: 'AbortError' });
		expect(rules).not.toHaveBeenCalled();
		const late = new AbortController(); let n = 0;
		await expect(wheel.draw({ fields: FIELDS.甲, canvas: Object.assign(document.createElement('canvas'), { width: S, height: S }), pace: { turn: async ()=>{ n += 1; if(n === 9){ late.abort(); } } }, signal: late.signal, ask: askOf('甲') })).rejects.toMatchObject({ name: 'AbortError' });
		expect(document.body.children).toHaveLength(0);
	});
});

describe('画', ()=>{
	test.each([['zh', '甲'], ['zh', '乙'], ['en', '甲'], ['en', '乙']])('%s %s:十六颗都有落点,与画出来的字同一处;方位照赤经;字够大;用完就拆', async (lang, key)=>{
		setLang(lang);
		const { bodies, ring, log, data } = await paint(key), texts = wrote(log), { half } = ringsOf({ transit: true, rules: true });
		expect(document.body.children).toHaveLength(0);
		expect(Object.keys(bodies).sort()).toEqual(Object.keys(REAL[key]).sort());
		expect(ring).toEqual({ u: 0.5, v: 0.5, r: expect.any(Number) });
		expect(ring.r).toBeGreaterThan(0.46);
		Object.keys(bodies).forEach((id)=>{
			const b = bodies[id], mark = texts.find((o)=>{ const w = placeOf(o); return o.text === b.text && Math.hypot(w[0] / S - b.u, w[1] / S - b.v) < b.size; });
			expect([id, Boolean(mark)]).toEqual([id, true]);
			expect(mark.fill).toBe(b.color); expect(px(mark) / S).toBeCloseTo(b.size, 6);
			// 盘上的方位:赤经 d 在从正右顺时针 (30 − d) 度;挤着的星让开一点
			const shown = mod(30 - Math.atan2(b.v - 0.5, b.u - 0.5) * 180 / Math.PI);
			expect([id, apart(shown, REAL[key][id][1]) < 24]).toEqual([id, true]);
			const r = Math.hypot(b.u - 0.5, b.v - 0.5) * half * 2;
			expect(r).toBeGreaterThan(272); expect(r).toBeLessThan(323);
		});
		texts.forEach((o)=>expect([o.text, px(o) / S >= 0.011]).toEqual([o.text, true]));
		texts.forEach((o)=>{ const [x, y] = placeOf(o); expect([o.text, x > 0 && x < S && y > 0 && y < S]).toEqual([o.text, true]); });
		const all = texts.map((o)=>o.text);
		if(lang === 'zh'){
			expect([bodies['North Node'].text, bodies['South Node'].text, bodies.Sun.text]).toEqual(['计', '罗', '日']);
			HOUSE_BRANCH.concat('立命', '七政四余').forEach((t)=>expect(all).toContain(t));
		}else{
			all.forEach((t)=>expect([t, HAN.test(t)]).toEqual([t, false]));
			expect([bodies['North Node'].text, bodies['South Node'].text, bodies.Asc.text]).toEqual(['K', 'L', 'Asc']);
			expect(bodies.Sun.font).toBe('ywastrochart');
			['Appearance', 'Life', 'Zhang', 'Nü', 'Chou', 'Do'].filter((t)=>t !== 'Do' || key === '甲').forEach((t)=>expect(all).toContain(t));
			texts.filter((o)=>!/ywastro/.test(o.font)).forEach((o)=>expect(o.font).toMatch(/system-ui/));
		}
		expect(data.rules.godHits).toHaveLength(12);
	});
	test('神煞一个不漏:两圈十二宫写的与规则给的一样多', async ()=>{
		const { log, data } = await paint('甲'), all = wrote(log).map((o)=>o.text).join('');
		['birth', 'transit'].forEach((kind)=>TWELVE_SIGNS.forEach((zi)=>{ const { long, gods } = godsOf(data.rules, zi, kind); expect(gods.length).toBeGreaterThan(3); [long].concat(gods).forEach((n)=>Array.from(n).forEach((c)=>expect(all).toContain(c))); }));
	});
	test('没有规则、没有流年:少那几圈,盘撑大,别的照画', async ()=>{
		const full = await paint('甲'), bare = await paint('甲', { rules: ()=>null, houses: async ()=>null, chart: async (p)=>(p.predictive ? null : answer('甲')) }), all = wrote(bare.log).map((o)=>o.text);
		expect(Object.keys(bare.bodies)).toHaveLength(16);
		expect(bare.bodies.Sun.size).toBeGreaterThan(full.bodies.Sun.size * 1.3);
		expect(all.filter((t)=>t === '日')).toHaveLength(2);              // 本命的日、午宫垣主
		['12', '命宫', '2015'].forEach((t)=>expect(all).toContain(t));     // 没有宫头:照整宫写一到十二
		expect(wrote(bare.log).every((o)=>px(o) / S >= 0.011)).toBe(true);
		const rings = [ringsOf({ transit: true, rules: true }), ringsOf({ transit: false, rules: true }), ringsOf({ transit: true, rules: false }), ringsOf({})];
		rings.forEach(({ pos, half })=>{ expect(pos).toHaveLength(13); pos.reduce((a, b)=>{ expect(b).toBeGreaterThanOrEqual(a); return b; }); expect(half).toBeGreaterThan(pos[11] * 560); });
	});
	test('预热:不问引擎,只做一回', async ()=>{
		const one = wheel.warm({ pace });
		expect(wheel.warm({ pace })).toBe(one);
		await expect(one).resolves.toBe(true);
		expect(document.body.children).toHaveLength(0);
	});
});

const PACK = JSON.parse(zlib.brotliDecompressSync(fs.readFileSync(path.join(__dirname, 'helpers/moiraAnswers.json.br'))).toString('utf8'));
describe('与桌面版同一刻的圆盘', ()=>{
	const FULL = { transit: true, rules: true }, palace = (x, y)=>Math.floor(mod(-Math.atan2(y, x) * 180 / Math.PI) / 30), tint = (c)=>/--moira-([a-z-]+)/.exec(c)[1];       // jsdom 不解样式变量:比变量名
	const twelve = ()=>Array.from({ length: 12 }, ()=>[]);
	// 标准答案里的盘已经按北计南罗换过罗计:换回去就是引擎给的那份
	const rawOf = ({ coord, objects })=>applyGuolaoNodeMode({ params: {}, chart: { ...answer('甲').chart, displayCoord: coord, objects: objects.map(([k, sign, lon, ra, lonspeed, su28, house])=>({ id: PACK.ids[k], sign, lon, ra, lonspeed, su28, house })) } }, { guolaoNodeMode: v('northKetuSouthRahu') });
	const javaOf = (i)=>{ const w = Object.fromEntries(Object.keys(PACK.want).map((k)=>[k, PACK.want[k][i]])); return w; };
	const fieldsFor = (c)=>{ const p = c.params, side = (t, neg)=>{ const [, d, h, m] = /(\d+)([a-z])(\d+)/.exec(t); return (Number(d) + m / 60) * (h === neg ? -1 : 1); }; return { ...fieldsOf(p.date.replace(/\//g, '-'), p.time.slice(0, 5), p.zone, p.lat, p.lon, side(p.lat, 's'), side(p.lon, 'w')), moiraTransitAt: v({ date: c.transitParams.date, time: c.transitParams.time }) }; };
	function desktop(c, i, fields){
		const host = document.createElement('div'), natal = applyGuolaoNodeMode({ ...rawOf(c.chart), params: c.params }, fields), now = applyGuolaoNodeMode({ ...rawOf(c.transitChart), params: c.transitParams }, fields), out = { birth: [], transit: [], ws: twelve(), stars: {} };
		document.body.appendChild(host);
		ReactDOM.render(<GuoLaoMoiraWheel rootValue={natal} value={natal.chart} transitValue={now} transitParams={c.transitParams} moiraRules={javaOf(i)} electionData={{ staticHousesBySystem: { P: CUSPS } }} election={{ hsys: 'P' }} height={1180} fields={fields} />, host);
		const at = (el)=>[Number(el.getAttribute('x')), Number(el.getAttribute('y'))];
		['birth', 'transit'].forEach((k)=>host.querySelectorAll(`.moira-star-table-layer-${k} > g`).forEach((g, n)=>{ out[k][n] = Array.from(g.children).filter((x)=>x.tagName.toLowerCase() === 'g').map((x)=>x.textContent); }));
		host.querySelectorAll('.moira-weak-solid-markers text').forEach((el)=>out.ws[palace(...at(el))].push(el.textContent));
		host.querySelectorAll('.moira-planet-layer-birth > g').forEach((g)=>{ const mark = g.querySelector('g text'), badge = Array.from(g.children).find((x)=>x.tagName.toLowerCase() === 'text'); out.stars[bodyOfChar(mark.textContent)] = [tint(mark.getAttribute('fill')), badge ? badge.textContent : '']; });
		ReactDOM.unmountComponentAtNode(host); host.remove();
		return out;
	}
	function ours({ log, bodies }){
		const { pos, half } = ringsOf(FULL), k = S / (half * 2), out = { birth: twelve(), transit: twelve(), ws: twelve(), stars: {} }, small = [];
		let last = '';
		Object.keys(bodies).forEach((id)=>{ out.stars[id] = [tint(bodies[id].color), '']; });
		wrote(log).forEach((o)=>{
			const own = o.x === 0, [px0, py0] = own ? [o.m[4], o.m[5]] : placeOf(o), x = (px0 - S / 2) / k, y = (py0 - S / 2) / k, d = Math.hypot(x, y) / 560, n = palace(x, y), turn = `${Math.atan2(o.m[1], o.m[0]).toFixed(4)}|${n}`;
			if(own && d > pos[8] && d < pos[10]){
				const list = out[d > pos[9] ? 'birth' : 'transit'][n];
				// 竖着写的一条是一个字一个字写的:同一格、同一个转角就是一条
				if(o.text.length === 1 && last === turn){ list[list.length - 1] += o.text; } else { list.push(o.text); }
				last = turn;
			}else{ last = ''; if(d > pos[0] && d < pos[1] && /[−+]/.test(o.text)){ out.ws[n].push(o.text); } else if(d > pos[7] && d < pos[8] && px(o) < 0.0135 * S && !/^(Asc|MC)$/.test(o.text)){ small.push([o, px0, py0]); } }
		});
		// 角标算在离它最近的那颗星头上:看盘的人就是这么认的
		small.forEach(([o, x, y])=>{ const near = Object.keys(bodies).sort((a, b)=>Math.hypot(bodies[a].u * S - x, bodies[a].v * S - y) - Math.hypot(bodies[b].u * S - x, bodies[b].v * S - y))[0]; out.stars[near][1] += o.text; });
		return out;
	}
	// year-47 一格二十四条,是标准答案里最挤的;leap-63 的流年就是今天
	test.each([['zh', 'year-47'], ['zh', 'year-13'], ['zh', 'year-38'], ['zh', 'leap-63'], ['en', 'year-38'], ['en', 'leap-63'], ['en', 'su-136']])('%s %s:两圈神煞、虚实、庙旺、颜色一样不差', async (lang, id)=>{
		const i = PACK.cases.findIndex((c)=>c.id === id), c = PACK.cases[i], fields = fieldsFor(c), want = desktop(c, i, fields), canvas = document.createElement('canvas');
		setLang(lang); canvas.width = S; canvas.height = S;
		// 我们这边从引擎的盘起,四柱、规则都是自己算的
		const ask = { chart: async (p)=>rawOf(p.predictive ? c.transitChart : c.chart), houses: async ()=>({ staticHousesBySystem: { P: CUSPS } }) }, got = await wheel.draw({ fields, canvas, pace, ask }), have = ours({ ...got, log: canvas.getContext('2d').log });
		expect(want.birth.concat(want.transit).every((a)=>a.length > 1)).toBe(true);
		['birth', 'transit'].forEach((k)=>TWELVE_SIGNS.forEach((zi, n)=>expect([k, zi, have[k][n]]).toEqual([k, zi, want[k][n].map(godName)])));
		expect(have.ws).toEqual(want.ws);
		expect(want.ws.join('').length).toBeGreaterThan(3);
		Object.keys(want.stars).forEach((b)=>{ const [color, badge] = want.stars[b]; expect([b, ...have.stars[b]]).toEqual([b, color, lang === 'zh' ? badge : BADGES[badge] || badge]); });
		expect(Object.values(want.stars).filter((x)=>x[1]).length).toBeGreaterThan(0);
	});
});

describe('摆字', ()=>{
	const names = Object.keys(GODS_EN).filter((n)=>n.length === 2), FULL = { transit: true, rules: true }, min = MIN * ringsOf(FULL).half * 2;
	// 跟着界面语言:英文里圈宽一点
	const bandsOf = ()=>{ const { pos } = ringsOf(FULL); return [[pos[9] * 560, pos[10] * 560], [pos[8] * 560, pos[9] * 560]]; };
	test('中文:一格里 3 到 24 条都放得下,互不相碰、不出格、不小于最小的字', ()=>{
		bandsOf().forEach(([inner, outer])=>TWELVE_SIGNS.forEach((zi, k)=>[3, 7, 12, 15, 18, 24].forEach((n)=>{
			const theta = sectorTheta(k), out = layGods({ long: '死', gods: names.slice(0, n - 1) }, theta, inner, outer, { zh: true, min });
			expect(out.map((o)=>o.text).join('').length).toBe(1 + (n - 1) * 2);
			// 每个字当成跟着半径转的方块:换到自己的坐标里比(横写的一条算两块)
			const boxes = out.reduce((all, o)=>all.concat(Array.from(o.text).map((c, i, a)=>{ const t = o.turn * Math.PI / 180, d = (i - (a.length - 1) / 2) * o.size; return { x: o.x + Math.cos(t) * d, y: o.y + Math.sin(t) * d, s: o.size }; })), []);
			boxes.forEach((b, i)=>{
				expect(b.s).toBeGreaterThanOrEqual(min - 1e-6);
				const r = Math.hypot(b.x, b.y), a = Math.atan2(b.y, b.x) * 180 / Math.PI;
				expect(r - b.s / 2).toBeGreaterThan(inner - 0.5); expect(r + b.s / 2).toBeLessThan(outer + 0.5);
				expect(apart(a, theta)).toBeLessThan(15);
				boxes.slice(i + 1).forEach((c)=>expect(Math.hypot(b.x - c.x, b.y - c.y)).toBeGreaterThan(Math.min(b.s, c.s) * 0.95));
			});
		})));
	});
	test('英文:一条一行、从外圈往里写;挤了两条并一行、再压窄,一条不漏;互不相碰、不出格、不倒着写', ()=>{
		setLang('en');
		const wide = (t)=>t.length * 0.53, seen = { pair: 0, squash: 0 };          // 头显与 Mac 的西文字体,一个字母平均约半个字号宽
		bandsOf().forEach(([inner, outer])=>[1, 6, 11, 15, 19, 24].forEach((n)=>TWELVE_SIGNS.forEach((zi, k)=>{
			const gods = names.slice(20, 20 + n), theta = sectorTheta(k), out = layGods({ long: '', gods }, theta, inner, outer, { zh: false, min, wide });
			expect(out.map((o)=>o.text).sort()).toEqual(gods.map(godName).sort());
			const boxes = out.map((o)=>{ const w = wide(o.text) * o.size * o.squash, t = o.turn * Math.PI / 180, d = o.align === 'left' ? w / 2 : -w / 2; return { x: o.x + Math.cos(t) * d, y: o.y + Math.sin(t) * d, t, w, h: o.size * 0.86 }; });
			out.forEach((o, i)=>{
				const b = boxes[i], r = Math.hypot(b.x, b.y);
				expect(o.size).toBeGreaterThanOrEqual(min - 1e-6);
				expect(r - b.w / 2).toBeGreaterThan(inner); expect(r + b.w / 2).toBeLessThan(outer);
				expect(apart(Math.atan2(b.y, b.x) * 180 / Math.PI, theta)).toBeLessThan(14.5);
				expect(Math.cos(b.t)).toBeGreaterThan(0);
				boxes.slice(i + 1).forEach((c, j)=>expect([o.text, out[i + 1 + j].text, hit(b, c)]).toEqual([o.text, out[i + 1 + j].text, false]));
				if(Math.abs(Math.hypot(o.x, o.y) - inner - 5) < 1e-6){ seen.pair += 1; }
				if(o.squash < 1){ seen.squash += 1; }
			});
			if(n <= 11){ expect(out.map((o)=>o.text)).toEqual(gods.map(godName)); }
		})));
		expect(seen.pair).toBeGreaterThan(0);
	});
	test('英文:字体宽得离谱、怎么压都排不下,才并成「+几个」,数目对得上', ()=>{
		setLang('en');
		const [, [inner, outer]] = bandsOf(), out = layGods({ long: '', gods: names.slice(0, 24) }, sectorTheta(9), inner, outer, { zh: false, min, wide: (t)=>t.length * 0.9 }), more = out.map((o)=>/^\+(\d+)$/.exec(o.text)).filter(Boolean);
		expect(more).toHaveLength(1);
		expect(out.length - 1 + Number(more[0][1])).toBe(24);
	});
	test('规则会给出的神煞都有英文写法', ()=>{
		setLang('en');
		const seen = new Set();
		PACK.want.godHits.concat(PACK.want.transitGodHits).forEach((rows)=>rows.forEach((r)=>(r.gods || []).concat(r.taisuiGods || []).forEach((n)=>seen.add(n))));
		expect(seen.size).toBeGreaterThan(90);
		seen.forEach((n)=>expect([n, HAN.test(godName(n))]).toEqual([n, false]));
	});
	test('岁数:挤的地方隔一岁写一个,前九岁总在;一圈的字推开以后不相碰', ()=>{
		const even = agesOf(Array.from({ length: 40 }, (_, i)=>-i * 3), 530, 12.8), tight = agesOf(Array.from({ length: 40 }, (_, i)=>-i * 1.5), 530, 12.8);
		expect(even.every((s)=>s >= 12.8)).toBe(true);
		expect(tight.slice(0, 9).every(Boolean)).toBe(true);
		expect([tight[9], tight[10], tight[11]].map(Boolean)).toEqual([true, false, true]);
		const got = spread([0, 3, 5, 100, 200], [8, 8, 8, 8, 8], 1);
		got.forEach((a, i)=>{ if(i){ expect(a - got[i - 1]).toBeGreaterThan(8.9); } });
		expect(got.slice(3)).toEqual([100, 200]);
	});
});

describe('卡片', ()=>{
	const card = (f)=>[f.title, f.sub, Object.fromEntries(f.rows)];
	test('极圈以内:不等宫没有就退到等宫,盘角说一句;两套都没有才不画', async ()=>{
		const cast = (pool)=>castGuolao({ fields: FIELDS.甲, ask: askOf('甲', { houses: async ()=>({ staticHousesBySystem: pool }) }) });
		const polar = await cast({ P: null, A: CUSPS }), usual = await cast({ P: CUSPS, A: CUSPS });
		expect([polar.houses.equal, usual.houses.equal, (await cast({ P: null, A: null })).houses]).toEqual([true, false, null]);
		const words = (d)=>cornersOf(d).tr.map((x)=>x[0]); expect(words(polar)).toContain('高纬度：数字圈用等宫'); expect(words(usual).length).toBe(3);
	});
	test('中文:入宿、宫、支、星座、行度、庙旺;没有的不写', async ()=>{
		const { data } = await paint('甲');
		expect(card(wheel.facts('Jupiter', data))).toEqual(['木星', '井宿 5°09′', { 宫位: '福德', 地支宫: '未宫 · 鹑首', 星座: '巨蟹 9°52′', 庙旺: '升殿' }]);
		expect(card(wheel.facts('Saturn', data))).toEqual(['土星', '斗宿 15°51′', { 宫位: '男女', 地支宫: '丑宫 · 星纪', 星座: '摩羯 25°13′', 行度: '留（方向是逆行）', 庙旺: '入垣' }]);
		expect(card(wheel.facts('North Node', data))[2]).toMatchObject({ 是什么: '月亮的升交点', 行度: '逆行', 星座: '水瓶 11°14′' });
		expect([wheel.facts('North Node', data).title, wheel.facts('South Node', data).title]).toEqual(['计都', '罗睺']);
		expect(card(wheel.facts('Asc', data))[2]).toEqual({ 宫位: '命宫', 地支宫: '巳宫 · 鹑尾', 星座: '处女 18°01′' });
		expect(wheel.facts('Chiron', data).rows).toEqual([]);
		expect(wheel.LABEL()).toBe('七政四余');
	});
	test('英文没有汉字;没有规则就没有庙旺那一行', async ()=>{
		setLang('en');
		const { data } = await paint('甲', { rules: ()=>null });
		expect(card(wheel.facts('Jupiter', data))).toEqual(['Jupiter', 'Jing · Well 5°09′', { House: 'Fortune', Branch: 'Wei', Sign: 'Cancer 9°52′' }]);
		Object.keys(REAL.甲).forEach((id)=>expect([id, HAN.test(JSON.stringify(wheel.facts(id, data)))]).toEqual([id, false]));
		expect(wheel.LABEL()).toBe('Qi Zheng Si Yu');
	});
	test('宫与支照桌面版的判读规则、也照盘上画的格子(赤经);星座照黄经,两样不在一格的说一句', async ()=>{
		const { data, bodies } = await paint('乙'), rule = (id)=>data.rules.planets.find((p)=>p.id === otherNode(id));
		Object.keys(REAL.乙).filter((id)=>rule(id)).forEach((id)=>{ const c = card(wheel.facts(id, data))[2]; expect([id, c.宫位.slice(0, 2), c.地支宫[0]]).toEqual([id, rule(id).moiraHouse, rule(id).zi]); });
		expect(card(wheel.facts('Sun', data))[2]).toMatchObject({ 宫位: '奴仆', 地支宫: '午宫 · 鹑火', 星座: '狮子 16°54′' });
		expect(card(wheel.facts('Asc', data))[2]).toEqual({ 宫位: '命宫', 地支宫: '亥宫 · 娵訾（按赤经）', 星座: '水瓶 28°55′' });
		expect(bodies.Asc.v).toBeGreaterThan(0.5);
	});
});
