// 「找星」「天象」「观测地」:单子上有什么、说什么、点了让天文馆做什么(天空几何用天文馆自己的换算)。
import path from 'path';
import { setLang } from '../questI18n';
import { clockTime } from '../clockTime';
import { createEventBook, eventText, EVENTS_PER_PAGE, SHOWER_IDS } from '../xr/skyEvents';
import { DAY_STEP_SPEED } from '../xr/dayStep';
import CHINESE_ASTERISMS from '../../data/chineseAsterisms.json';

let skyGuide;
let sameInstant;
let windOf;
let GUIDE_STARS;
let FIND_CATS;
let planetariumSky;
beforeAll(()=>{
	setLang('zh');
	// 天文馆的常量模块载入时要用 Babylon:借真的那份
	window.BABYLON = window.BABYLON || require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));   // eslint-disable-line global-require
	({ skyGuide, sameInstant, windOf, GUIDE_STARS, FIND_CATS } = require('../xr/skyGuide'));   // eslint-disable-line global-require
	({ planetariumSky } = require('../xr/planetariumSky'));   // eslint-disable-line global-require
});
afterEach(()=>setLang('zh'));

// 上海 2026-12-21 21:00:木星在东边升起不久,太阳在脚底下
const SHANGHAI = { lat: 31.23, lon: 121.47 };
const at = (alt, az)=>{   // 高度、方位(自北顺时针)→ 场景里的位置
	const d = Math.PI / 180;
	return { x: Math.cos(alt * d) * Math.sin(az * d) * 820, y: Math.sin(alt * d) * 820, z: Math.cos(alt * d) * Math.cos(az * d) * 820 };
};
function fakeInst(bodies = {}, { stars = [], override = null } = {}){
	const meshes = {};
	Object.keys(bodies).forEach((id)=>{ meshes[id] = { getAbsolutePosition: ()=>bodies[id], metadata: { body: { id, name: id } } }; });
	const inst = {
		props: { fields: { gpsLat: { value: SHANGHAI.lat }, gpsLon: { value: SHANGHAI.lon } } },
		state: { time: clockTime('2026-12-21 21:00:00', '+08:00'), observerOverride: override, speed: 0 },
		renderer: {
			_readoutObserver: SHANGHAI, bodyMeshes: meshes, refractionActive: ()=>true,
			lastData: { stars: { catalog: stars } },
		},
		jumpToTime: jest.fn((t)=>{ inst.state.time = t; inst.renderer._readoutJd = t.jdn; }),
		changeObserverGeo: jest.fn((rec)=>{ inst.state.observerOverride = { gpsLat: rec.gpsLat, gpsLon: rec.gpsLng, prevZone: '+08:00' }; inst.renderer._readoutObserver = { lat: rec.gpsLat, lon: rec.gpsLng }; }),
		clearObserverOverride: jest.fn(()=>{
			const o = inst.state.observerOverride;
			inst.state.observerOverride = null;
			inst.renderer._readoutObserver = SHANGHAI;
			if(o.prevZone !== inst.state.time.zone){ inst.state.time = inst.state.time.clone(); inst.state.time.setZone(o.prevZone); }
		}),
	};
	inst.renderer._readoutJd = inst.state.time.jdn;
	return inst;
}
const guideOf = (inst, ask)=>skyGuide(inst, { sky: planetariumSky(inst), asterisms: CHINESE_ASTERISMS, ask });
const altOf = (p)=>Math.asin(p.y / Math.hypot(p.x, p.y, p.z)) * 180 / Math.PI;
const flush = ()=>new Promise((r)=>setTimeout(r, 0));

describe('找星', ()=>{
	test('分类:日月行星十个、亮星二十颗、二十八宿分四方各七宿;中英文名都齐', ()=>{
		const g = guideOf(fakeInst());
		const count = {};
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			FIND_CATS.forEach(([c])=>{
				g.find.setCat(c);
				const list = g.find.items();
				count[c] = list.length;
				list.forEach((it)=>{
					expect(it.label).toBeTruthy();
					expect(/[㐀-鿿]/.test(it.label)).toBe(lang === 'zh');
				});
				expect(new Set(list.map((x)=>x.label)).size).toBe(list.length);
			});
		});
		expect(count).toEqual({ bodies: 10, stars: 20, east: 7, north: 7, west: 7, south: 7 });
		g.find.setCat('east');
		setLang('zh');
		expect(g.find.items().map((x)=>x.label)).toEqual(['角宿', '亢宿', '氐宿', '房宿', '心宿', '尾宿', '箕宿']);
	});
	test('亮星编号对得上天文馆的亮星专名表', ()=>{
		const { STAR_PROPER_NAMES } = require('../../components/planetarium/planetariumStarNames');   // eslint-disable-line global-require
		GUIDE_STARS.forEach(([hr, , en])=>expect(STAR_PROPER_NAMES[`${hr}`].proper).toBe(en));
	});
	test('在天上的说方位与高度;在地平线下的变暗、说几点升起,给「跳到它最高时」', ()=>{
		const inst = fakeInst({ Jupiter: at(38, 92), Sun: at(-50, 300), Moon: at(20, 225) });
		const g = guideOf(inst);
		const row = Object.fromEntries(g.find.items().map((x)=>[x.id, x]));
		expect(row['find:body:Jupiter'].dim).toBe(false);
		expect(row['find:body:Sun'].dim).toBe(true);
		expect(row['find:body:Mars'].dim).toBe(true);   // 画面上没有它
		expect(g.find.go('body:Jupiter')).toEqual({ key: 'b:Jupiter', item: { id: 'Jupiter', name: 'Jupiter' } });
		expect(g.find.note()).toBe('木星:在东方,高 38°');
		expect(g.find.actions()).toEqual([]);
		g.find.go('body:Sun');
		expect(g.find.note()).toMatch(/^太阳:在地平线下 50°,约 \d\d:\d\d 升起$/);
		expect(g.find.actions().map((a)=>a.id)).toEqual(['find-top']);
		// 跳过去:正好是它过中天的时候(按同一赤经赤纬投影,方位在正南、高度 = 90 − |纬度差|)
		const sky = planetariumSky(inst);
		const eq = sky.angles(at(-50, 300), sky.frame());
		expect(g.find.top()).toBe('body:Sun');
		const p = sky.project({ ...eq, ofDate: true }, sky.frame());
		expect(p.alt).toBeCloseTo(90 - Math.abs(SHANGHAI.lat - eq.decl), 0);
		expect(Math.abs(p.x)).toBeLessThan(12);
	});
	test('恒星直接按坐标投影;在这个纬度升不起来的照实说', ()=>{
		const polaris = { id: 'bsc5-424', hipId: 11767, name: 'HR 424', ra: 37.95, decl: 89.26, mag: 1.98 };
		const acrux = { id: 'bsc5-472', hipId: 7588, name: 'HR 472', ra: 24.4, decl: -80, mag: 0.5 };
		const g = guideOf(fakeInst({}, { stars: [polaris, acrux] }));
		g.find.setCat('stars');
		const t = g.find.go('star:bsc5-424');
		expect(t.key).toBe('s:11767');
		expect(t.item).toMatchObject({ hipId: 11767, kind: 'catalogStar', layer: 'stars' });
		expect(g.find.note()).toMatch(/^北极星:在北方,高 3[012]°$/);
		g.find.go('star:bsc5-472');
		expect(g.find.note()).toBe('水委一:在这个地方永远升不起来');
		expect(g.find.actions()).toEqual([]);
	});
	test('八方', ()=>{
		expect([0, 44, 90, 180, 270, 359].map((az)=>windOf(at(10, az)))).toEqual(['北方', '东北方', '东方', '南方', '西方', '北方']);
	});
});

const ev = (i, extra = {})=>({ kind: 'phase', phase: 'full', jd: 2461396 + i, date: `2027-01-${`${(i % 27) + 1}`.padStart(2, '0')}`, time: '08:00:30', target: 'Moon', ...extra });

describe('天象', ()=>{
	test('单子:先要一页;往后翻到头了再要;往前同理;换分类重来,晚到的旧回话不认', async ()=>{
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
	test('每一种都有中英文写法,没有漏翻的', ()=>{
		const all = [
			...['new', 'firstQuarter', 'full', 'lastQuarter'].map((phase)=>({ kind: 'phase', phase, target: 'Moon' })),
			...Array.from({ length: 24 }, (_, i)=>({ kind: 'term', lon: i * 15, target: 'Sun' })),
			...['total', 'annular', 'hybrid', 'partial'].flatMap((type)=>[null, { jd: 1, mag: 0.5, type: 'partial' }].map((here)=>({ kind: 'solarEclipse', type, here, target: 'Sun' }))),
			...['total', 'partial'].flatMap((type)=>[null, { jd: 1 }, { jd: 1, edge: 'rise' }, { jd: 1, edge: 'set' }].map((here)=>({ kind: 'lunarEclipse', type, here, target: 'Moon' }))),
			{ kind: 'opposition', target: 'Mars' }, { kind: 'elongation', side: 'east', target: 'Venus', deg: 46 }, { kind: 'elongation', side: 'west', target: 'Venus', deg: 46 },
			{ kind: 'station', turn: 'direct', target: 'Mars' }, { kind: 'station', turn: 'retrograde', target: 'Mars' },
			{ kind: 'conjunction', target: 'Venus', other: 'Jupiter', deg: 0.51, sun: 30 }, { kind: 'conjunction', target: 'Venus', other: 'Jupiter', deg: 0.51, sun: 5 },
			...['sunrise', 'sunnoon', 'sunset', 'dusk', 'dawn', 'moonrise', 'moontransit', 'moonset'].map((kind)=>({ kind, target: 'Sun' })),
			...SHOWER_IDS.flatMap((shower)=>[null, { jd: 1, rate: 20, moon: 0 }, { jd: 1, rate: 20, moon: 0.8 }].map((here)=>({ kind: 'meteors', shower, here }))),
		];
		const terms = new Set();
		all.forEach((e)=>{
			setLang('zh');
			const zh = eventText(e);
			setLang('en');
			const en = eventText(e);
			expect(zh.title).toMatch(/[㐀-鿿]/);
			expect(`${en.title}${en.note}`).not.toMatch(/[㐀-鿿]/);
			expect(!!zh.note).toBe(!!en.note);
			if(e.kind === 'term'){ terms.add(en.title); }
		});
		expect(terms.size).toBe(24);
		setLang('zh');
		expect(eventText({ kind: 'term', lon: 270 }).title).toBe('冬至');
		expect(eventText({ kind: 'term', lon: 315 }).title).toBe('立春');
	});
	test('点日全食:此地只看得到偏食就跳到此地食甚;「去那里看」搬到食甚处、时区不换、跳到全球食甚', async ()=>{
		const sol = ev(3, { kind: 'solarEclipse', type: 'total', target: 'Sun', date: '2027-08-02', time: '18:06:41', jd: 2461619.9213, mag: 1.08, place: { lat: 25.49, lon: 33.17 }, here: { jd: 2461619.9213 - 1 / 24, mag: 0.2, type: 'partial' } });
		const inst = fakeInst({ Sun: at(30, 90) });
		const g = guideOf(inst, async ()=>({ events: [sol] }));
		g.events.ensure();                    // 头一次打开给的是「今晚」
		expect(g.events.cats()[0]).toMatchObject({ id: 'evcat:tonight', active: true });
		g.events.setCat('today'); await flush();
		expect(g.events.items()[0]).toMatchObject({ id: 'event:0', label: '日全食', sub: '2027-08-02 18:06 · 此地食分 0.20', active: false });
		expect(g.events.go(0)).toBe('body:Sun');
		expect(inst.jumpToTime.mock.calls[0][0].format('YYYY-MM-DD HH:mm:ss')).toBe('2027-08-02 17:06:41');
		expect(g.events.items()[0].active).toBe(true);
		expect(g.events.note()).toBe('食甚处在 25.5°N 33.2°E');
		expect(g.events.actions().map((a)=>a.id)).toEqual(['event-place', 'event-back', 'event-ahead']);
		expect(g.events.there()).toBe('body:Sun');
		expect(inst.changeObserverGeo).toHaveBeenCalledWith(expect.objectContaining({ lat: 25.49, lng: 33.17, zone: '+08:00' }));
		expect(inst.jumpToTime.mock.calls[1][0].format('YYYY-MM-DD HH:mm:ss')).toBe('2027-08-02 18:06:41');
		expect(g.events.actions().map((a)=>a.id)).toEqual(['place:home', 'event-back', 'event-ahead']);
	});
	test('找到一颗行星:给「看它走的路」,画着时多一颗「一天一步」(就是播放那一档),说明写下次转向;太阳、恒星不给', ()=>{
		const inst = fakeInst({ Mars: at(40, 90), Sun: at(-30, 0) });
		const fake = { body: null, failed: false, toggle(id){ this.body = this.body === id ? null : id; return this.body; }, next: ()=>'1月10日 转逆行', check: ()=>({}), dispose: jest.fn() };
		const g = skyGuide(inst, { sky: planetariumSky(inst), asterisms: CHINESE_ASTERISMS, makePath: ()=>fake });
		const ids = ()=>g.find.actions().map((a)=>[a.id, a.label]);
		g.find.go('body:Mars');
		expect(ids()).toEqual([['find-path', '看它走的路']]);
		expect(g.find.path()).toBe('Mars');
		expect(ids()).toEqual([['find-path', '收起它的路'], [`play:${DAY_STEP_SPEED}`, '一天一步']]);
		expect(g.find.note()).toBe('火星:在东方,高 40° · 1月10日 转逆行');
		inst.state.speed = DAY_STEP_SPEED;
		expect(ids()[1]).toEqual(['play:0', '停下']);
		g.find.path();
		expect(ids()).toEqual([['find-path', '看它走的路'], ['play:0', '停下']]);   // 还在走:停得下来
		inst.state.speed = 0;
		expect(ids()).toEqual([['find-path', '看它走的路']]);
		g.find.go('body:Sun');
		expect(ids().map((x)=>x[0])).toEqual(['find-top']);
		g.dispose();
		expect(fake.dispose).toHaveBeenCalled();
	});
	test('点一场流星雨:跳到此地最好看的时候、转向辐射点、开始划;说明写方位高度与放快几倍;换地方后照新的算', async ()=>{
		const gem = (here)=>({ kind: 'meteors', shower: 'GEM', jd: 2461389.236, date: '2026-12-15', time: '01:40:00', ra: 112, decl: 33, speed: 35, zhr: 150, here });
		const inst = fakeInst({ Sun: at(-60, 0) });
		const shown = [];
		const fake = { event: null, show(e){ this.event = e; shown.push(e); }, rate: ()=>({ perHour: 148, times: 9 }), check: ()=>({}), dispose: jest.fn() };
		let here = { jd: 2461389.236, rate: 150, moon: 0.4 };
		const g = skyGuide(inst, { sky: planetariumSky(inst), asterisms: CHINESE_ASTERISMS, ask: async ()=>({ events: [gem(here)] }), makeMeteors: ({ label })=>{ fake.label = label; return fake; } });
		g.events.setCat('meteors'); await flush();
		expect(g.events.items()[0]).toMatchObject({ label: '双子座流星雨', sub: '2026-12-15 01:40 · 每小时约 150 颗,有月光' });
		expect(g.events.go(0)).toBe('radiant');
		expect(inst.jumpToTime.mock.calls[0][0].format('YYYY-MM-DD HH:mm:ss')).toBe('2026-12-15 01:40:00');
		expect(shown.map((e)=>e.shower)).toEqual(['GEM']);
		expect(fake.label(shown[0])).toBe('双子座流星雨从这里来');
		expect(g.target('radiant')).toBeNull();             // 没有信息卡
		expect(altOf(g.position('radiant'))).toBeGreaterThan(80);   // 上海一点四十:双子座辐射点快到头顶
		expect(g.events.note()).toMatch(/^辐射点在.+,高 8\d°;画面放快 9 倍$/);
		here = null;
		inst.renderer._readoutObserver = { lat: -80, lon: 0 };
		g.events.sync(); await flush();
		expect(shown.length).toBe(2);
		expect(g.events.note()).toContain('此地看不到');
		g.dispose();
		expect(fake.dispose).toHaveBeenCalled();
	});
	test('换了看天的地方:单子留在原来那一页、按新地方重算,点着的那一件还亮着;「去那里看」只在此地看不全时给', async ()=>{
		const asked = [];
		const list = (p)=>Array.from({ length: EVENTS_PER_PAGE }, (_, i)=>{
			const jd = Math.floor(p.jd) + 100 * (i + 1);
			return ev(1, { kind: 'solarEclipse', type: 'total', target: 'Sun', jd, place: { lat: 25.5, lon: 33.2 }, here: p.lat < 26 ? { jd, mag: 1.05, type: 'total' } : null });
		});
		const inst = fakeInst({ Sun: at(30, 90) });
		const g = guideOf(inst, async (p)=>{ asked.push(p); return { events: list(p) }; });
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
		expect(asked[3]).toMatchObject({ lat: SHANGHAI.lat, lon: SHANGHAI.lon });
		expect(g.events.items()[0].sub).toContain('此地看不到');
	});
	test('跳出可排年代的不跳;跳出去之后等那片天落地', ()=>{
		const inst = fakeInst({ Sun: at(-10, 90) });
		let clock = 0;
		const g = skyGuide(inst, { sky: planetariumSky(inst), asterisms: null, now: ()=>clock });
		expect(g.settled()).toBe(true);
		g.find.go('body:Sun');
		clock = 100;
		inst.jumpToTime = jest.fn(()=>{ inst._jumpFullPending = true; });
		expect(g.find.top()).toBe('body:Sun');
		expect(g.settled()).toBe(false);
		inst._jumpFullPending = false;
		expect(g.settled()).toBe(true);
		inst.state.time = clockTime('2999-12-31 23:00:00', '+08:00');
		inst.renderer._readoutJd = inst.state.time.jdn;
		inst.jumpToTime.mockClear();
		expect(g.find.top()).toBeNull();
		expect(inst.jumpToTime).not.toHaveBeenCalled();
	});
});

describe('观测地', ()=>{
	test('只换纬度,经度与时区不动;当前在哪亮着', ()=>{
		const inst = fakeInst();
		const g = guideOf(inst);
		expect(g.places.items().filter((x)=>x.active).map((x)=>x.id)).toEqual(['place:home']);
		g.places.go('np');
		expect(inst.changeObserverGeo).toHaveBeenLastCalledWith(expect.objectContaining({ lat: 89.9, lng: SHANGHAI.lon, zone: '+08:00' }));
		expect(g.places.items().filter((x)=>x.active).map((x)=>x.id)).toEqual(['place:np']);
		g.places.go('mirror');
		expect(inst.changeObserverGeo).toHaveBeenLastCalledWith(expect.objectContaining({ lat: -SHANGHAI.lat }));
	});
	test('回命盘地点:同一瞬间(别处换过时区的,钟面跟着换算回来)', ()=>{
		const inst = fakeInst({}, { override: { gpsLat: 51.5, gpsLon: 0, prevZone: '+08:00' } });
		inst.state.time = clockTime('2026-12-21 13:00:00', '+00:00');
		const jd = inst.state.time.jdn;
		guideOf(inst).places.go('home');
		expect(inst.clearObserverOverride).toHaveBeenCalled();
		const t = inst.jumpToTime.mock.calls[0][0];
		expect(t.jdn).toBeCloseTo(jd, 6);
		expect(t.format('YYYY-MM-DD HH:mm')).toBe('2026-12-21 21:00');
		expect(sameInstant(t, '-05:00').format('YYYY-MM-DD HH:mm')).toBe('2026-12-21 08:00');
	});
});

test('今晚:换了日子再打开就重排;自己跳到今晚那一刻不算', ()=>{
	const inst = fakeInst();
	const sirius = { id: 'bsc5-2491', name: 'HR 2491', ra: 101.287, decl: -16.716, mag: -1.46 };
	const vega = { id: 'bsc5-7001', name: 'HR 7001', ra: 279.234, decl: 38.784, mag: 0.03 };
	inst.renderer.lastData.stars.catalog = [sirius, vega];
	// 太阳在脚底下:此刻就是黑的
	inst.renderer.bodyMeshes.Sun = { getAbsolutePosition: ()=>at(-60, 0), metadata: { body: { id: 'Sun', name: 'Sun', ra: 270, decl: -23.4, lon: 270 } } };
	const g = guideOf(inst);
	g.events.ensure();
	const ids = ()=>g.events.items().map((x)=>x.label);
	const first = ids();
	expect(first).toContain('天狼星');
	expect(first).not.toContain('织女星');
	expect(g.events.go(first.indexOf('天狼星'))).toBe('star:bsc5-2491');
	g.events.sync();
	expect(ids()).toEqual(first);
	// 往后半年:同一钟点天上换了一批
	inst.jumpToTime(clockTime('2027-06-21 23:00:00', '+08:00'));
	inst.renderer.bodyMeshes.Sun.metadata.body = { id: 'Sun', name: 'Sun', ra: 90, decl: 23.4, lon: 90 };
	g.events.sync();
	expect(ids()).toContain('织女星');
	expect(ids()).not.toContain('天狼星');
});
