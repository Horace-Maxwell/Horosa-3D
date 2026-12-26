// 「找星」「天象」「观测地」:单子上有什么、说什么、点了让天文馆做什么(天空是真的,见 helpers/skyWorld)
import * as THREE from 'three';
import { SHOWERS } from '../../components/planetarium/sky/tonight';
import { bodyPass, fixedPass } from '../../components/planetarium/sky/almanac';
import { fromSpherical, horizonAngles, D2R, R2D } from '../../components/planetarium/sky/vec';
import { timeAt, zoneDays } from '../../components/planetarium/sky/observer';
import { clockTime } from '../clockTime';
import { setLang } from '../questI18n';
import { DAY_STEP_SPEED } from '../panes/skyPanel';
import { EVENT_CATS, EVENTS_PER_PAGE, SHOWER_IDS, SOON_DAYS, askSoon, bestHour, createEventBook, eventText, fromDesktop, showerName } from '../xr/skyEvents';
import { planetariumClock, sceneAt } from '../xr/planetariumSky';
import { CONSTELLATIONS, FIND_CATS, GUIDE_PLACES, GUIDE_STARS, SHOWPIECES, skyGuide, windOf } from '../xr/skyGuide';
import { textWidth } from '../xr/xrPanel';
import real from './helpers/skyEvents.json';
import { BEIJING, ZONE, jdOf, loadCatalog, skyWorld } from './helpers/skyWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const HAN = /[㐀-鿿]/;
const flush = ()=>new Promise((r)=>setTimeout(r, 0));
let cat;
beforeAll(async ()=>{ HTMLCanvasElement.prototype.getContext = ()=>({ measureText: (t)=>({ width: t.length * 12 }) }); cat = await loadCatalog(); });
beforeEach(()=>setLang('zh'));
afterAll(()=>setLang('en'));
const make = (o = {}, opts = {})=>{ const w = skyWorld(THREE, cat, o); return { ...w, g: skyGuide(w.sky, { asterisms: cat.asterismData || require('../../data/chineseAsterisms.json'), ...opts }) }; };      // eslint-disable-line global-require
const text = (w)=>planetariumClock(w.sky).clock.text(w.engine.jd);
const minutes = (a, b)=>Math.abs(a - b) * 1440;

describe('找星', ()=>{
	test('分类:日月行星(连交点、四颗小行星、木星四颗与土星七颗卫星、五颗彗星)三十二个、亮星二十颗、八十八个星座、名胜、二十八宿分四方各七宿;中英文名都齐、不重', ()=>{
		const { g } = make();
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const count = {};
			FIND_CATS.forEach(([c])=>{
				const all = [];
				for(let p = 0; p < 9; p += 1){
					g.find.setCat(`${c}:${p}`);
					const list = g.find.items(), next = g.find.actions().find((a)=>a.id === `findcat:${c}:${p + 1}`);
					expect(list.length).toBeLessThanOrEqual((g.find.cols || 5) * 4);
					all.push(...list);
					if(!next || next.off){ break; }      // 二十八宿翻的是另一方,不算这一类的下一页
				}
				count[c] = all.length;
				all.forEach((it)=>{ expect(it.label).toBeTruthy(); if(it.label !== 'M 3'){ expect(HAN.test(it.label)).toBe(lang === 'zh'); } });      // M 3 没有俗名,两边都写编号
				expect(new Set(all.map((x)=>x.label)).size).toBe(all.length);
				expect(new Set(all.map((x)=>x.id)).size).toBe(all.length);
			});
			expect(count).toEqual({ bodies: 32, stars: 20, con: 88, deep: SHOWPIECES.length, east: 7, north: 7, west: 7, south: 7 });
		});
		g.find.setCat('east');
		setLang('zh');
		expect(g.find.items().map((x)=>x.label)).toEqual(['角宿', '亢宿', '氐宿', '房宿', '心宿', '尾宿', '箕宿']);
	});
	test('按钮上的名字排得下', ()=>{
		const { g } = make(), long = [], SLACK = 1.04;      // 估宽按每个字母 0.58 字高,真字体窄一成多
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			FIND_CATS.forEach(([c])=>{ for(let p = 0; p < 8; p += 1){ g.find.setCat(`${c}:${p}`); const room = { 3: 468, 4: 341, 5: 265 }[g.find.cols || 5]; g.find.items().forEach((x)=>{ if(textWidth(x.label, 38) > room * SLACK){ long.push(`${x.label} ${Math.round(textWidth(x.label, 38))}/${room}`); } }); } });
		});
		expect(long).toEqual([]);
	});
	test('星座、名胜、亮星都在星表里;翻页到头箭头变暗', ()=>{
		const { g } = make();
		expect(new Set(CONSTELLATIONS).size).toBe(88);
		CONSTELLATIONS.forEach((k)=>expect(cat.figureByKey[k]).toBeTruthy());
		SHOWPIECES.forEach((k)=>expect(cat.dso.some((o)=>o.ids.includes(k))).toBe(true));
		GUIDE_STARS.forEach(([hip, zh, en])=>{ const s = cat.starByHip(hip); expect(s).toBeTruthy(); expect(s.info.names.join(' ')).toContain(en); expect(zh).toMatch(HAN); });
		g.find.setCat('con');
		const [back, ahead] = g.find.actions();
		expect(back).toMatchObject({ id: 'findcat:con:0', label: '‹', off: true });
		expect(ahead).toMatchObject({ id: 'findcat:con:1', label: '下一页 1/5', off: false });
		const first = g.find.items()[0].id;
		g.find.setCat('con:1');
		expect(g.find.items()[0].id).not.toBe(first);
		expect(g.find.cats().find((c)=>c.active).id).toBe('findcat:con');
		g.find.setCat('stars');
		expect(g.find.actions()).toEqual([]);
	});
	test('在天上的说方位与高度;在地平线下的变暗、说几点升起,给「跳到它最高时」', ()=>{
		const w = make(), { g } = w, moonAlt = Math.asin(w.sky.scn.bodies.Moon.seen[2]) * R2D;
		const row = Object.fromEntries(g.find.items().map((x)=>[x.id, x]));
		expect(row['find:body:Moon'].dim).toBe(false);
		expect(row['find:body:Sun'].dim).toBe(true);
		expect(g.find.go('body:Moon')).toMatchObject({ key: 'b:Moon', target: { kind: 'body', id: 'Moon' } });
		expect(g.find.note()).toBe(`月亮:在${windOf(w.sky.scn.bodies.Moon.seen)},高 ${Math.round(moonAlt)}°`);
		expect(g.find.items().find((x)=>x.active).id).toBe('find:body:Moon');
		expect(g.find.actions().map((a)=>a.id)).toEqual(['findcat:bodies:0', 'findcat:bodies:1']);
		g.find.go('body:Sun');
		const rise = bodyPass(w.store.at, BEIJING, w.engine.jd, 'Sun').rise;
		expect(g.find.note()).toMatch(/^太阳:在地平线下 \d+°,约 \d\d:\d\d 升起$/);
		expect(g.find.note()).toContain(planetariumClock(w.sky).clock.text(rise, 'HH:mm').slice(0, 4));
		expect(g.find.actions().map((a)=>a.id)).toEqual(['find-top', 'findcat:bodies:0', 'findcat:bodies:1']);
	});
	test('跳到最高时:正好是那一趟过中天(月亮自己在走,也对得上)', ()=>{
		[['body:Moon', '2026-12-21 08:00:00'], ['body:Jupiter', '2026-12-21 18:00:00'], ['body:Sun', '2026-12-21 21:00:00']].forEach(([id, at])=>{
			const w = make({ at }), start = w.engine.jd, want = bodyPass(w.store.at, BEIJING, start, id.slice(5));
			w.g.find.go(id);
			expect(w.g.find.top()).toBe(id);
			expect(w.page.goTo).toHaveBeenCalledTimes(1);
			expect(w.engine.jd).toBeGreaterThan(start);
			expect(minutes(w.engine.jd, want.transit)).toBeLessThan(id === 'body:Moon' ? 8 : 2);      // 过子午圈与最高点:月亮差几分钟
		});
		const w = make({ at: '2026-12-21 13:00:00' });
		w.g.find.setCat('stars');
		w.g.find.go('star:32349');
		expect(w.g.find.top()).toBe('star:32349');
		expect(minutes(w.engine.jd, fixedPass(w.store.at, BEIJING, jdOf('2026-12-21 13:00:00'), { dir: cat.starByHip(32349).pos }).transit)).toBeLessThan(2);
	});
	test('升不起来的照实说', ()=>{
		const { g } = make();
		g.find.setCat('stars');
		expect(g.find.go('star:11767').key).toBe('s:11767');
		expect(g.find.note()).toMatch(/^北极星:在北方,高 4[01]°$/);
		g.find.go('star:7588');
		expect(g.find.note()).toBe('水委一:在这个地方永远升不起来');
		expect(g.find.actions()).toEqual([]);
		g.find.go('con:Oct');
		expect(g.find.note()).toBe('南极座:在这个地方永远升不起来');
	});
	test('单子上的编号与指着时的编号是同一个;换分类忘掉刚找的', ()=>{
		const { g } = make();
		expect(g.target('con:Ori').key).toBe('c:Ori');
		expect(g.target('mansion:角').key).toBe('m:角');
		expect(g.find.go('deep:M 42').key).toBe(g.target('deep:M 42').key);
		g.find.setCat('con');
		expect(g.find.note()).toBe('点一颗,天就转到它那边;暗的此刻在地平线下');
	});
	test('找到一颗行星:给「看它走的路」,画着时多一颗「一天一步」(就是播放那一档),说明写下次转向;太阳、恒星不给', ()=>{
		const fake = { body: null, failed: false, toggle(id){ this.body = this.body === id ? null : id; return this.body; }, next: ()=>'1月10日 转逆行', check: ()=>({}), dispose: jest.fn() };
		const w = make({ at: '2026-12-22 03:00:00' }, { makePath: ()=>fake }), { g } = w;
		const ids = ()=>g.find.actions().filter((a)=>!a.id.startsWith('findcat:')).map((a)=>[a.id, a.label]), turns = ()=>g.find.actions().length - ids().length;
		g.find.go('body:Mars');
		expect(turns()).toBe(2);
		expect(ids()).toEqual([['find-path', '看它走的路']]);
		expect(g.find.path()).toBe('Mars');
		expect(ids()).toEqual([['find-path', '收起它的路'], [`play:${DAY_STEP_SPEED}`, '一天一步']]);
		expect(turns()).toBe(0);      // 按钮多了:翻页的箭头让给说明
		expect(g.find.note()).toMatch(/^火星:在.+,高 \d+° · 1月10日 转逆行$/);
		w.page.play(-DAY_STEP_SPEED);      // 倒着走也算在走
		expect(ids()[1]).toEqual(['play:0', '停下']);
		g.find.path();
		expect(ids()).toEqual([['find-path', '看它走的路'], ['play:0', '停下']]);   // 还在走:停得下来
		w.page.play(0);
		expect(ids()).toEqual([['find-path', '看它走的路']]);
		g.find.go('body:Sun');
		expect(ids().map((x)=>x[0])).toEqual(['find-top']);
		g.dispose();
		expect(fake.dispose).toHaveBeenCalled();
	});
	test('八方', ()=>{ expect([0, 44, 90, 180, 270, 359].map((az)=>windOf([Math.sin(az * D2R), Math.cos(az * D2R), 0.2]))).toEqual(['北方', '东北方', '东方', '南方', '西方', '北方']); });
});

const ev = (i, extra = {})=>({ kind: 'phase', phase: 'full', jd: 2461396 + i, date: `2027-01-${`${(i % 27) + 1}`.padStart(2, '0')}`, time: '08:00:30', target: 'Moon', ...extra });

describe('天象单子', ()=>{
	test('先要一页;往后翻到头了再要;往前同理;换分类重来,晚到的旧回话不认', async ()=>{
		const asked = [];
		const ask = jest.fn(async (p)=>{ asked.push(p); return { events: Array.from({ length: EVENTS_PER_PAGE }, (_, i)=>ev((p.back ? -1 - i : i + 1) + Math.round(p.jd - 2461396))) }; });
		const b = createEventBook({ ask, where: ()=>({ jd: 2461396, zone: '+08:00', lat: 1, lon: 2 }) });
		b.open('moon');
		expect(b.busy).toBe(true);
		expect(b.page()).toEqual([]);
		await flush();
		expect(asked[0]).toEqual({ cat: 'moon', jd: 2461396, zone: '+08:00', lat: 1, lon: 2, back: false, count: EVENTS_PER_PAGE });
		const days = ()=>b.page().map((x)=>x.ev.jd - 2461396);
		expect(days()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
		b.turn(1); await flush();
		expect(days()).toEqual([9, 10, 11, 12, 13, 14, 15, 16]);
		b.turn(-1);
		expect(days()[0]).toBe(1);
		expect(ask).toHaveBeenCalledTimes(2);   // 要来过的不再要
		b.turn(-1); await flush();
		expect(days()).toEqual([-7, -6, -5, -4, -3, -2, -1, 0]);
		expect(b.at(b.page()[0].index).jd).toBe(2461396 - 7);
		b.turn(-1);
		b.open('terms');   // 前一笔还没回来就换了
		await flush();
		expect(b.cat).toBe('terms');
		expect(days()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
	});
	test('到了可排年代的边上:多出来的不列,箭头停用;引擎报错说清楚', async ()=>{
		const b = createEventBook({ where: ()=>({ jd: 1, zone: '+00:00', lat: 0, lon: 0 }), ask: async ()=>({ events: [ev(1, { date: '2999-12-30' }), ev(9, { date: '3000-01-06' })] }) });
		b.open('moon'); await flush();
		expect(b.page().length).toBe(1);
		expect(b.canAhead()).toBe(false);
		expect(b.canBack()).toBe(true);
		const bad = createEventBook({ where: ()=>({ jd: 1, zone: '+00:00', lat: 0, lon: 0 }), ask: async ()=>{ throw new Error('x'); } });
		bad.open('moon'); await flush();
		expect(bad.failed).toBe(true);
		expect(bad.busy).toBe(false);
	});
	test('「接下来」:一次要四百天,翻页不再问引擎,钟面自己写;两头都有边', async ()=>{
		const soon = jest.fn(async (p)=>({ events: Array.from({ length: 11 }, (_, i)=>({ kind: 'moonDistance', side: i % 2 ? 'apogee' : 'perigee', km: 360000, body: 'Moon', jd: p.jd + i + 1 })) })), ask = jest.fn();
		const b = createEventBook({ ask, soon, stamp: (jd)=>({ date: '2027-01-05', time: `${jd % 10}` }), where: ()=>({ jd: 2461396, zone: '+08:00', lat: 1, lon: 2 }) });
		b.open('soon'); await flush();
		expect(soon).toHaveBeenCalledWith({ jd: 2461396, lat: 1, lon: 2, days: SOON_DAYS });
		expect(b.page()).toHaveLength(EVENTS_PER_PAGE);
		expect(b.page()[0].ev).toMatchObject({ kind: 'moonDistance', date: '2027-01-05' });
		expect([b.canBack(), b.canAhead()]).toEqual([false, true]);
		b.turn(1);
		expect(b.page()).toHaveLength(3);
		expect([b.canBack(), b.canAhead()]).toEqual([true, false]);
		expect(soon).toHaveBeenCalledTimes(1);
		expect(ask).not.toHaveBeenCalled();
		expect(await askSoon({ a: 1 }, (path)=>(path === '/planetarium/events' ? (p)=>p : null))).toEqual({ a: 1 });
		expect(await askSoon({ a: 1 }, ()=>null)).toBeNull();
	});
	const HERE = [null, { jd: 1, rate: 20, moon: 0 }, { jd: 1, rate: 20, moon: 0.8 }];
	test('每一种都有中英文写法,没有漏翻的', ()=>{
		const place = { lat: 40, lon: 116 };
		const desktop = [
			...['total', 'annular', 'partial'].map((type)=>({ kind: 'solarEclipse', type, magnitude: 0.5, jd: 1 })), ...['total', 'partial', 'penumbral'].flatMap((type)=>[-5, 20].map((altitude)=>({ kind: 'lunarEclipse', type, altitude, jd: 1 }))),
			...['inferior', 'superior', undefined].map((side)=>({ kind: 'conjunction', body: 'Venus', side, jd: 1 })), { kind: 'opposition', body: 'Mars', jd: 1 }, ...['direct', 'retrograde'].map((turn)=>({ kind: 'station', body: 'Mars', turn, jd: 1 })),
			...['east', 'west'].map((side)=>({ kind: 'elongation', body: 'Venus', side, angle: 46, jd: 1 })), { kind: 'approach', body: 'Moon', other: 'Mars', angle: 2.1, elongation: 80, jd: 1 }, ...['new', 'first', 'full', 'last'].map((phase)=>({ kind: 'moonPhase', phase, jd: 1 })),
			...['perigee', 'apogee'].map((side)=>({ kind: 'moonDistance', side, km: 401234, jd: 1 })), ...['march', 'june', 'september', 'december'].map((season)=>({ kind: 'season', season, jd: 1 })), ...Object.keys(SHOWERS).flatMap((code)=>[0, 20].map((zhr)=>({ kind: 'meteors', code, ra: 112, dec: 33, speed: 35, zhr, jd: 2461389.2 }))),
		].map((e)=>fromDesktop(e, place));
		const all = [
			...desktop,
			...['new', 'firstQuarter', 'full', 'lastQuarter'].map((phase)=>({ kind: 'phase', phase, target: 'Moon' })),
			...Array.from({ length: 24 }, (_, i)=>({ kind: 'term', lon: i * 15, target: 'Sun' })),
			...['total', 'annular', 'hybrid', 'partial'].flatMap((type)=>[null, { jd: 1, mag: 0.5, type: 'partial' }].map((here)=>({ kind: 'solarEclipse', type, here, target: 'Sun' }))),
			...['total', 'partial'].flatMap((type)=>[null, { jd: 1 }, { jd: 1, edge: 'rise' }, { jd: 1, edge: 'set' }].map((here)=>({ kind: 'lunarEclipse', type, here, target: 'Moon' }))),
			{ kind: 'conjunction', target: 'Venus', other: 'Jupiter', deg: 0.51, sun: 5 },
			...['sunrise', 'sunnoon', 'sunset', 'dusk', 'dawn', 'moonrise', 'moontransit', 'moonset'].map((kind)=>({ kind, target: 'Sun' })),
			...SHOWER_IDS.flatMap((shower)=>HERE.map((here)=>({ kind: 'meteors', shower, zhr: 20, here }))),
		];
		const terms = new Set();
		all.forEach((e)=>{
			setLang('zh');
			const zh = eventText(e);
			setLang('en');
			const en = eventText(e);
			expect(zh.title).toMatch(HAN);
			expect(`${en.title}${en.note}`).not.toMatch(HAN);
			expect(`${en.title}${en.note}${zh.title}${zh.note}`).not.toMatch(/undefined|NaN|null/);
			expect(!!zh.note).toBe(!!en.note);
			if(e.kind === 'term'){ terms.add(en.title); }
		});
		expect(terms.size).toBe(24);
		setLang('en');
		const names = Object.keys(SHOWERS).map(showerName);
		expect(names).not.toContain('Meteor shower');
		expect(new Set(names).size).toBe(names.length);
		setLang('zh');
		expect(eventText({ kind: 'term', lon: 270 }).title).toBe('冬至');
		expect(eventText(fromDesktop({ kind: 'season', season: 'december', jd: 1 })).title).toBe('冬至');
		expect(eventText(fromDesktop({ kind: 'conjunction', body: 'Venus', side: 'inferior', jd: 1 })).title).toBe('金星下合');
		expect(fromDesktop({ kind: 'something', jd: 1 })).toBeNull();
	});
	test('引擎真给的那些(北京,2026-12-21 起,每种留一件)都认得;流星雨写此地看得最好的钟点、整张仍按先后', async ()=>{
		const w = make({}, { soon: async ()=>({ events: real }) }), { g } = w;
		g.events.setCat('soon'); await flush();
		const rows = [];
		for(let p = 0; p < 4; p += 1){ rows.push(...g.events.items()); g.events.turn(1); }
		const all = [...new Map(rows.map((x)=>[x.id, x])).values()];
		expect(all).toHaveLength(real.length);
		const subs = all.map((x)=>x.sub.slice(0, 16));
		expect([...subs].sort()).toEqual(subs);
		expect(all.slice(0, 6).map((x)=>`${x.label} ${x.sub}`)).toEqual(['冬至 2026-12-22 04:50', expect.stringMatching(/^小熊座流星雨 2026-12-2[34] 0[56]:\d\d · 每小时约 8 颗,有月光$/), '望 · 满月 2026-12-24 09:28', '月亮离地球最近 2026-12-24 16:37 · 356,648 公里', '月亮近木星 2026-12-28 00:26 · 相距 1.4°', '水星上合 2027-01-02 01:07 · 与太阳同方向,看不到']);
		expect(all[all.length - 1].label).toBe('日全食');
	});
	test('流星雨挑的钟点:天够暗、辐射点那一夜最高;两头用的太阳与真天象对得上', ()=>{
		const w = skyWorld(THREE, cat), urs = { jd: jdOf('2026-12-23 04:00:00'), ra: 217, decl: 76, zhr: 10 }, best = bestHour(urs, BEIJING);
		const altAt = (jd)=>{ const scn = sceneAt(w.sky, jd), d = fromSpherical(urs.ra, urs.decl); return { sun: scn.sunAlt, alt: Math.asin(scn.eqToHor[6] * d[0] + scn.eqToHor[7] * d[1] + scn.eqToHor[8] * d[2]) * R2D }; };
		const at = altAt(best.jd);
		expect(at.sun).toBeLessThan(-11.5);
		for(let i = -70; i <= 70; i += 1){ const x = altAt(urs.jd + i / 144); if(x.sun < -12.5){ expect(x.alt).toBeLessThan(at.alt + 0.5); } }
		expect(best.rate).toBe(Math.round(10 * Math.sin(at.alt * D2R)));
		expect(bestHour(urs, { lat: -60, lon: 0 })).toBeNull();
	});
});

const SOLAR = { kind: 'solarEclipse', type: 'total', target: 'Sun', date: '2026-12-22', time: '12:06:41', jd: jdOf('2026-12-22 12:06:41'), mag: 1.08, place: { lat: 25.49, lon: 33.17 } };

describe('天象页', ()=>{
	test('点日全食:此地只看得到偏食就跳到此地食甚;「去那里看」搬到食甚处、时区不换、跳到全球食甚', async ()=>{
		const sol = { ...SOLAR, here: { jd: SOLAR.jd - 1 / 24, mag: 0.2, type: 'partial' } };
		const w = make({}, { ask: async ()=>({ events: [sol] }) }), { g } = w;
		g.events.ensure();                    // 头一次打开给的是「今晚」
		expect(g.events.cats()[0]).toMatchObject({ id: 'evcat:tonight', active: true });
		expect(g.events.cats().map((c)=>c.id)).toEqual(['evcat:tonight', ...EVENT_CATS.map((c)=>`evcat:${c.id}`)]);
		g.events.setCat('today');
		expect(g.events.note()).toBe('正在推算…');
		await flush();
		expect(g.events.items()[0]).toMatchObject({ id: 'event:0', label: '日全食', sub: '2026-12-22 12:06 · 此地食分 0.20', active: false });
		expect(g.events.go(0)).toBe('body:Sun');
		expect(text(w)).toBe('2026-12-22 11:06');
		expect(g.events.items()[0].active).toBe(true);
		expect(g.events.note()).toBe('食甚处在 25.5°N 33.2°E');
		expect(g.events.actions().map((a)=>a.id)).toEqual(['event-place', 'event-back', 'event-ahead']);
		expect(g.events.there()).toBe('body:Sun');
		expect(w.page.observe).toHaveBeenCalledWith({ lat: 25.49, lon: 33.17, name: '食甚处 25°N 33°E', en: 'Eclipse 25°N 33°E' });
		['食甚处 65°N 104°W…', 'Eclipse 65°N 104°W…'].forEach((x)=>expect(textWidth(x, 38)).toBeLessThanOrEqual(480 - 24));      // 「视角」页那颗钮上写得全
		expect(text(w)).toBe('2026-12-22 12:06');
		expect(g.events.actions().map((a)=>a.id)).toEqual(['place:home', 'event-back', 'event-ahead']);
	});
	test('点一场流星雨:跳到此地最好看的时候、转向辐射点、开始划;说明写方位高度与放快几倍;换地方后照新的算', async ()=>{
		const gem = (here)=>({ kind: 'meteors', shower: 'GEM', jd: jdOf('2026-12-22 01:20:00'), date: '2026-12-22', time: '01:20:00', ra: 112, decl: 33, speed: 35, zhr: 150, here });
		const shown = [], asked = [];
		const fake = { event: null, show(e){ this.event = e; shown.push(e); }, rate: ()=>({ perHour: 148, times: 9 }), check: ()=>({}), hold: jest.fn(), dispose: jest.fn() };
		let here = { jd: jdOf('2026-12-22 01:20:00'), rate: 150, moon: 0.4 };
		const w = make({}, { ask: async (p)=>{ asked.push(p); return { events: [gem(here)] }; }, makeMeteors: ({ label })=>{ fake.label = label; return fake; } }), { g } = w;
		g.events.setCat('meteors'); await flush();
		expect(asked[0]).toMatchObject({ cat: 'meteors', zone: ZONE, lat: BEIJING.lat, lon: BEIJING.lon });
		expect(g.events.items()[0]).toMatchObject({ label: '双子座流星雨', sub: '2026-12-22 01:20 · 每小时约 150 颗,有月光' });
		expect(g.events.go(0)).toBe('radiant');
		expect(text(w)).toBe('2026-12-22 01:20');
		expect(shown.map((e)=>e.shower)).toEqual(['GEM']);
		expect(fake.label(shown[0])).toBe('双子座流星雨从这里来');
		const t = g.target('radiant');
		expect(t).toMatchObject({ key: 'r:GEM' });
		expect(horizonAngles(g.position('radiant'))[1]).toBeGreaterThan(75);   // 半夜一点多:双子座快到头顶
		expect(g.events.note()).toMatch(/^辐射点在.+,高 \d\d°;画面放快 9 倍$/);
		here = null;
		w.engine.setObserver({ lat: -80, lon: 0 });
		g.events.sync(); await flush();
		expect(shown.length).toBe(2);
		expect(g.events.note()).toContain('此地看不到');
		g.hold(true);
		expect(fake.hold).toHaveBeenCalledWith(true);
		g.dispose();
		expect(fake.dispose).toHaveBeenCalled();
	});
	test('换了看天的地方:单子留在原来那一页、按新地方重算,点着的那一件还亮着;「去那里看」只在此地看不全时给', async ()=>{
		const asked = [];
		const list = (p)=>Array.from({ length: EVENTS_PER_PAGE }, (_, i)=>{
			const jd = Math.floor(p.jd) + 100 * (i + 1);
			return ev(1, { kind: 'solarEclipse', type: 'total', target: 'Sun', jd, place: { lat: 25.5, lon: 33.2 }, here: p.lat < 26 ? { jd, mag: 1.05, type: 'total' } : null });
		});
		const w = make({}, { ask: async (p)=>{ asked.push(p); return { events: list(p) }; } }), { g } = w;
		g.events.setCat('eclipse'); await flush();
		g.events.turn(1); await flush();
		const third = g.events.items()[2];
		g.events.go(Number(third.id.slice(6)));
		expect(g.events.actions().map((a)=>a.id)).toContain('event-place');
		g.events.sync();
		expect(asked).toHaveLength(2);                    // 地方没变:不重算
		g.events.there();
		g.events.sync(); g.events.sync();                 // 面板每帧都会叫
		await flush();
		expect(asked).toHaveLength(3);
		expect(asked[2]).toMatchObject({ cat: 'eclipse', lat: 25.5, lon: 33.2, back: false });
		expect(asked[2].jd).toBeLessThan(asked[1].jd + 101);   // 从原来那一页的第一件起
		expect(asked[2].jd).toBeGreaterThan(asked[1].jd + 98);
		expect(g.events.items()[0].sub).toContain('此地食分 1.05');
		expect(g.events.actions().map((a)=>a.id)).toEqual(['place:home', 'event-back', 'event-ahead']);
		g.places.go('home');
		g.events.sync(); await flush();
		expect(asked[3]).toMatchObject({ lat: BEIJING.lat, lon: BEIJING.lon });
		expect(g.events.items()[0].sub).toContain('此地看不到');
	});
	test('跳出可排年代的不跳;跳出去之后等那片天落地', ()=>{
		let clock = 0;
		const w = make({}, { now: ()=>clock }), { g } = w;
		expect(g.settled()).toBe(true);
		g.find.go('body:Sun');
		clock = 100;
		w.page.goTo = jest.fn((jd)=>{ w.engine.jd = jd; });      // 星历还在路上:时刻到了,天没到
		expect(g.find.top()).toBe('body:Sun');
		expect(g.settled()).toBe(false);
		w.engine.setTime(w.engine.jd);
		expect(g.settled()).toBe(true);
		w.engine.jd += 0.01;
		g.places.go('np');
		clock += 60000;
		expect(g.settled()).toBe(true);                          // 等太久了:不再等
		const { clock: c } = planetariumClock(w.sky);
		w.page.goTo.mockClear();
		expect(c.go(jdOf('3001-01-01 00:00:00'))).toBe(false);
		expect(w.page.goTo).not.toHaveBeenCalled();
		expect(w.bridge.allow).toHaveBeenCalled();
	});
});

describe('观测地', ()=>{
	test('只换纬度,经度与时区不动;当前在哪亮着;回得来', ()=>{
		const w = make(), { g } = w, on = ()=>g.places.items().filter((x)=>x.active).map((x)=>x.id);
		expect(on()).toEqual(['place:home']);
		expect(g.places.items()).toHaveLength(GUIDE_PLACES.length + 1);
		g.places.go('np');
		expect(w.page.observe).toHaveBeenLastCalledWith({ lat: 89.9, lon: BEIJING.lon, name: '北极', en: 'North Pole' });      // 两种写法都交过去:换语言时照它换
		expect(on()).toEqual(['place:np']);
		g.places.go('mirror');
		expect(w.page.observe).toHaveBeenLastCalledWith(expect.objectContaining({ lat: -BEIJING.lat }));
		expect(on()).toEqual(['place:mirror']);
		g.places.go('home');
		expect(w.page.observe).toHaveBeenLastCalledWith(null);
		expect(on()).toEqual(['place:home']);
	});
});

describe('今晚', ()=>{
	test('肉眼看的那一页:天黑以后、都在天上;点一样就去到天黑那一刻、说一句', ()=>{
		const w = make({ at: '2026-12-21 14:00:00' }), { g } = w;
		g.events.ensure();
		const items = g.events.items();
		expect(items.length).toBeGreaterThanOrEqual(4);
		items.forEach((it)=>{ expect(it.label).toBeTruthy(); expect(it.sub).toMatch(/^.+方,高 \d+°$/); });
		expect(items.map((x)=>x.label)).toContain('月亮');
		expect(g.events.note()).toMatch(/带你看一遍/);
		const id = g.events.go(items.findIndex((x)=>x.label === '月亮'));
		expect(id).toBe('body:Moon');
		expect(w.sky.scn.sunAlt).toBeLessThan(-11.8);
		expect(w.engine.jd).toBeGreaterThan(jdOf('2026-12-21 17:30:00'));
		expect(w.engine.jd).toBeLessThan(jdOf('2026-12-21 19:30:00'));
		expect(g.events.note()).toMatch(/^月亮:\d+\.\d 万公里外/);
		// 说的方位、高度就是那一刻天上的
		items.forEach((it, i)=>{ const [az, alt] = horizonAngles(g.position(g.events.go(i))); expect(it.sub).toBe(`${windOf([Math.sin(az * D2R), Math.cos(az * D2R), 0])},高 ${Math.round(alt)}°`); });
	});
	test('拿镜子看的那一页:星云星系按最高的先后排、写着要什么镜子;点了去到它最高的时候', ()=>{
		const w = make({ at: '2026-12-21 21:00:00' }), { g } = w;
		g.events.ensure();
		g.events.turn(1); g.events.turn(1);      // 第二页是行星(见 skyFind.test.js)
		const items = g.events.items();
		expect(items.length).toBeGreaterThan(3);
		items.forEach((it)=>expect(it.sub).toMatch(/^\d\d:\d\d 最高,\d+° · (肉眼|双筒镜|天文望远镜)$/));
		const id = g.events.go(2);
		expect(id).toMatch(/^deep:/);
		expect(text(w).slice(11)).toBe(items[2].sub.slice(0, 5));
		expect(horizonAngles(g.position(id))[1]).toBeCloseTo(Number(items[2].sub.match(/(\d+)°/)[1]), -1);
		expect(g.events.note().length).toBeGreaterThan(6);
		g.events.turn(-1); g.events.turn(-1);
		expect(g.events.items()[0].sub).toMatch(/方,高/);
	});
	test('钟面的时区与人在的地方差得远(去食甚处看、手拨过时区):拿镜子看的那一页仍是当地这一夜,跳过去天是黑的;天全黑那一段先黑后亮', async ()=>{
		for(const [place, zone, at] of [[{ lat: 25.3, lon: -104.1, height: 0 }, '+08:00', '2026-12-22 05:00:00'], [BEIJING, '-05:00', '2026-12-21 14:00:00']]){      // eslint-disable-line no-restricted-syntax
			const w = make({ at, place }), { g } = w, base = timeAt(w.engine.jd, clockTime('2026-12-21 12:00:00', zone));
			w.page.base = base; w.engine.zoneDays = zoneDays(base);
			g.events.setCat('tonight');
			g.events.turn(1);
			for(let i = 0; i < 400 && !/天全黑/.test(g.events.note()); i += 1){ await flush(); }      // eslint-disable-line no-await-in-loop
			const [, from, to] = g.events.note().match(/天全黑 (\d\d:\d\d) – (\d\d:\d\d)$/), night = (((Number(to.slice(0, 2)) - Number(from.slice(0, 2))) * 60 + Number(to.slice(3)) - Number(from.slice(3))) + 1440) % 1440;
			expect([zone, night > 9 * 60 && night < 12 * 60]).toEqual([zone, true]);
			g.events.turn(1);
			const items = g.events.items(), start = w.engine.jd;
			expect(items.length).toBeGreaterThan(3);
			expect(items.map((it, i)=>{ g.events.go(i); return [it.label, w.sky.scn.sunAlt < -17.5, w.engine.jd > start && w.engine.jd < start + 1]; })).toEqual(items.map((it)=>[it.label, true, true]));
			g.dispose();
		}
	});
	test('带我看一遍:一样样来,每样有话说,看完就完;英文没有汉字', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const { g } = make();
			g.events.ensure();
			const n = g.events.items().length;
			g.events.tour(true);
			expect(g.events.touring).toBe(true);
			for(let i = 0; i < n; i += 1){ const s = g.events.next(); expect(s.id).toBeTruthy(); expect(s.text.length).toBeGreaterThan(6); expect(HAN.test(s.text)).toBe(lang === 'zh'); expect(s.text).not.toMatch(/undefined|NaN/); }
			expect(g.events.next()).toBeNull();
			expect(g.events.touring).toBe(false);
			const page = JSON.stringify([g.events.cats(), g.events.items(), g.events.note(), g.events.actions(), g.places.items()]);
			expect(HAN.test(page)).toBe(lang === 'zh');
		});
	});
	test('带看途中:停在今晚那一刻、播着都不算走开;自己拨了时间、换了地方才算', ()=>{
		const w = make({ at: '2026-12-21 14:00:00' }), { g } = w;
		g.events.ensure();
		w.engine.setTime(jdOf('2026-12-21 14:00:00'));
		g.events.tour(true);
		expect(g.events.strayed()).toBe(false);      // 还没开始
		g.events.next();
		expect(g.events.strayed()).toBe(false);
		const here = w.engine.jd;
		w.page.play(600); w.engine.setTime(here + 0.3);
		expect(g.events.strayed()).toBe(false);
		g.events.next();                             // 播走了的照旧拉回今晚
		expect(w.engine.jd).toBeCloseTo(here, 6);
		w.page.goTo(jdOf('2026-12-20 09:00:00'));
		expect(g.events.strayed()).toBe(true);
		w.page.goTo(here);
		expect(g.events.strayed()).toBe(false);
		w.engine.setObserver({ lat: 10 });
		expect(g.events.strayed()).toBe(true);
		g.events.tour(false);
		expect(g.events.strayed()).toBe(false);
	});
	test('换了日子、换了地方再打开就重排;自己跳到今晚那一刻不算', ()=>{
		const w = make({ at: '2026-12-21 14:00:00' }), { g } = w;
		g.events.ensure();
		const ids = ()=>g.events.items().map((x)=>x.label), first = ids();
		g.events.go(0);
		g.events.sync();
		expect(ids()).toEqual(first);
		w.engine.setTime(jdOf('2026-12-23 23:30:00'));
		g.events.sync();
		expect(ids()).not.toEqual(first);
		w.engine.setObserver({ lat: 80 });
		g.events.sync();
		expect(g.events.items().length).toBeGreaterThan(0);
		w.engine.setObserver({ lat: -80 });      // 南极的夏天:整夜不黑
		g.events.sync();
		expect(g.events.items()).toEqual([]);
		expect(g.events.note()).toMatch(/整夜不黑/);
		expect(g.events.actions().map((a)=>a.id)).toEqual(['event-back', 'event-ahead']);      // 亮行星在暮色里也看得见:翻得过去
	});
	test('天黑的钟点按真太阳算:正好过了十二度,没有晚太多', ()=>{
		[['2026-12-21 14:00:00', 39.9], ['2026-12-21 14:00:00', 5], ['2026-12-22 09:00:00', 60]].forEach(([at, lat])=>{
			const w = make({ at, place: { ...BEIJING, lat } });
			w.g.events.ensure();
			w.g.events.go(0);
			expect(w.sky.scn.sunAlt).toBeLessThan(-12);
			expect(w.sky.scn.sunAlt).toBeGreaterThan(-20);
		});
	});
});
describe('审查出来的几处', ()=>{
	test('流星雨从哪天到哪天:月与日都对,换语言跟着换', async ()=>{
		const e = { kind: 'meteors', shower: 'COM', jd: jdOf('2026-12-22 03:00:00'), date: '2026-12-22', time: '03:00:00', ra: 161, decl: 30, speed: 65, zhr: 3, from: jdOf('2026-12-12 12:00:00'), to: jdOf('2026-12-23 12:00:00'), here: { jd: jdOf('2026-12-22 03:00:00'), rate: 2, moon: 0.4 } };
		const { g } = make({}, { ask: async ()=>({ events: [e] }) });
		g.events.setCat('meteors'); await flush(); g.events.go(0);
		const t = g.target('radiant').target;
		expect([t.name, t.days]).toEqual([showerName('COM'), '12月12日 – 12月23日']);
		setLang('en');
		expect([t.name, t.days]).toEqual(['Comae Berenicids', 'Dec 12 – Dec 23']);
	});
	test('跳到别的日子再回来:「今晚」按回来的这一天重排,点一样不会又跳走', ()=>{
		const w = make({ at: '2026-12-21 14:00:00' }), { g } = w;
		g.events.setCat('tonight'); g.events.go(0);
		w.engine.setTime(jdOf('2026-12-24 14:00:00'));
		g.events.setCat('tonight');
		w.engine.setTime(jdOf('2026-12-21 14:00:00'));
		g.events.sync();
		g.events.go(0);
		expect(text(w).slice(0, 10)).toBe('2026-12-21');
	});
	test('日月行星今天不升,不说成永远;星照旧', ()=>{
		const { g } = make({ place: { ...BEIJING, lat: 89.9 } });
		g.find.setCat('bodies'); g.find.go('body:Sun');
		expect(g.find.note()).toMatch(/^太阳:今天整天都在地平线下/);
		g.find.setCat('stars'); g.find.go('star:32349');
		expect(g.find.note()).toMatch(/永远升不起来/);
	});
	test('天黑那一刻的星历还没到手:去要、说正在推算,到了就排出来', ()=>{
		const w = make({ at: '2026-12-21 14:00:00' }), { g } = w, real = w.store.at;
		let short = true;
		w.store.at = (jd)=>(short && jd > w.engine.jd + 0.02 ? null : real(jd));
		g.events.setCat('tonight');
		expect(w.store.ensure).toHaveBeenCalled();
		expect([g.events.items(), g.events.note(), g.events.actions()]).toEqual([[], '正在推算…', []]);
		short = false;
		g.events.sync();
		expect(g.events.items().length).toBeGreaterThan(2);
		expect(g.events.note()).toMatch(/带你看一遍/);
	});
	test('单子空着:流星雨说清只推哪些年,别的说这段时间里没有', async ()=>{
		const { g } = make({}, { ask: async ()=>({ events: [], end: true }) });
		g.events.setCat('meteors'); await flush();
		expect(g.events.note()).toBe('流星雨只推 1950–2100 年的');
		g.events.setCat('planets'); await flush();
		expect(g.events.note()).toBe('这段时间里没有');
	});
});
