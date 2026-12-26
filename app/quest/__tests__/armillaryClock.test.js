// 浑天仪(立体)的时刻:停下来以后十二宫照命盘自己的黄道分座;当天的升落一帧算一小段,与桌面版一次算完的同一个数;
// 星历取不到就停住、说一声,不一帧问一遍。
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballWorld, paperPens, CHART } from './helpers/ballWorld';
import { fetchPlanetariumState } from '../../services/planetarium';
import { dayAlmanac } from '../../components/planetarium/sky/almanac';
import { dayStart, zoneDays } from '../../components/planetarium/sky/observer';
import { detailOf } from '../../components/astro3d/skyball/detail';
import { SIGN_IDS } from '../../components/astro3d/skyball/palette';
import { Drive } from '../xr/skyball/clock';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

let catalog, pens;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); fetchPlanetariumState.mockReset(); fetchPlanetariumState.mockImplementation(()=>new Promise(()=>{})); });
afterEach(()=>{ pens.mockRestore(); setLang('en'); jest.useRealTimers(); });

const norm = (x)=>((x % 360) + 360) % 360;
const signs = (from)=>Array.from({ length: 12 }, (_, i)=>norm(Math.floor(norm(from) / 30) * 30 + i * 30));

describe('停下来以后的十二宫', ()=>{
	// 同一张盘换成恒星黄道(每样都少 24.2 度)、换成某种宫制
	const AYAN = 24.2;
	const chartOf = (hsys, shift, first)=>{
		const move = (o)=>{ const lon = norm(o.lon - shift); return { ...o, lon, sign: SIGN_IDS[Math.floor(lon / 30)], signlon: lon % 30 }; }, objects = CHART.chart.objects.map(move), at = (id)=>objects.find((o)=>o.id === id).lon, houses = signs(at(first));
		return { ...CHART, params: { ...CHART.params, hsys }, lots: (CHART.lots || []).map(move), chart: { ...CHART.chart, objects, houses: houses.map((lon, i)=>({ id: `House${i + 1}`, lon })) } };
	};
	// 服务只认回归黄道:照它自己的上升点 / 福点分座
	const service = (w, id)=>fetchPlanetariumState.mockImplementation(()=>{ const { now } = w.e, lon = (id === 'Asc' ? now.axes.Asc : now.byId[id].lon) + now.shift; return Promise.resolve({ overlays: { houses: signs(lon).map((x, i)=>({ id: `House${i + 1}`, lon: x })) } }); });
	const settle = async ()=>{ jest.advanceTimersByTime(400); for(let i = 0; i < 8; i += 1){ await Promise.resolve(); } };
	const world = (hsys, shift, first)=>{ const w = ballWorld(THREE, catalog), { e } = w, chartObj = chartOf(hsys, shift, first); e.setChart({ chartObj, planetDisp: e.disp, chartDisp: [], fields: { hsys: { value: hsys } } }); e.slide = null; e.offset = 0; e.moment(true); w.step(0, true); service(w, first); return w; };
	test.each([[0, AYAN, 'Asc', '整宫制、恒星黄道'], [0, 0, 'Asc', '整宫制、回归黄道'], [24, AYAN, 'Pars Fortuna', '福点整宫制、恒星黄道'], [24, 0, 'Pars Fortuna', '福点整宫制、回归黄道']])('宫制 %i、差 %f 度(%s):宫头总在座的交界上,第一宫是它此刻所在的座,星体落宫不变', async (hsys, shift, first)=>{
		jest.useFakeTimers();
		const w = world(hsys, shift, first), { e } = w;
		expect(e.sky.shift).toBeCloseTo(shift, 1);
		for(const hours of [1, 3, 7, 13]){
			e.setOffset(hours); w.step();
			await settle(); w.step();
			const { now } = e, lon = first === 'Asc' ? now.axes.Asc : now.byId[first].lon;
			expect([hours, now.cusps && now.cusps.map((x)=>Math.round(x * 100) / 100)]).toEqual([hours, signs(lon)]);
			e.bodies.forEach((b)=>expect(b.house).toBe(((Math.floor(b.lon / 30) - Math.floor(lon / 30)) % 12 + 12) % 12 + 1));
		}
		w.close();
	});
	test('别的宫制照旧向服务要,恒星黄道减去差值', async ()=>{
		jest.useFakeTimers();
		const w = world(0, AYAN, 'Asc'), { e } = w, list = Array.from({ length: 12 }, (_, i)=>norm(11 + i * 29.5));
		e.sky.system = null; e.sky.bySign = false; e.fields = { hsys: { value: 4 } };      // 这张盘借来的宫头是整座的
		fetchPlanetariumState.mockImplementation(()=>Promise.resolve({ overlays: { houses: list.map((lon, i)=>({ id: `House${i + 1}`, lon })) } }));
		e.setOffset(2); await settle();
		expect(fetchPlanetariumState).toHaveBeenCalled();
		e.now.cusps.forEach((x, i)=>expect(norm(x - list[i] + AYAN + 180)).toBeCloseTo(180, 1));
		w.close();
	});
	test('就地推不出来的宫制:走时换了图层,停下来宫界与围着它的那一圈都回来', ()=>{
		const w = ballWorld(THREE, catalog), { e, arm } = w, ring = ()=>arm.still.chunks.has('houseRing');
		e.sky.system = null; w.step();
		expect(ring()).toBe(true);
		e.set = { ...e.set, speed: 'half' }; e.playing = true; w.step(0.1);
		expect(e.now.cusps).toBe(null);
		e.setSettings({ ...e.set, layers: { ...e.set.layers, ticks: false } }); w.step(0.1);
		expect(ring()).toBe(false);
		e.playing = false; e.exact = { jd: e.jd, cusps: e.sky.cusps }; e.moment(true); w.step();
		expect(e.now.cusps).toBeTruthy(); expect(ring()).toBe(true);
		w.close();
	});
});

describe('当天的升落', ()=>{
	const need = (e)=>dayStart(e.now.jd, zoneDays(e.sky.base));
	test('每颗星的升、中天、落、最高多高,与桌面版一次算完的差不到一秒;一帧只算一小段', ()=>{
		jest.useFakeTimers();
		const w = ballWorld(THREE, catalog), { e } = w, from = need(e), was = e.day;
		expect(was).toBeUndefined();
		expect(e.wantDay(from)).toBe(null);
		jest.advanceTimersByTime(1000);      // 没有哪个定时器在两帧之间一口气算完
		expect(e.day).toBeUndefined();
		const seen = jest.spyOn(e.store, 'at');
		let frames = 0, most = 0;
		while(!e.wantDay(from) && frames < 400){ seen.mockClear(); w.step(); most = Math.max(most, seen.mock.calls.length); frames += 1; }
		expect(frames).toBeGreaterThan(8); expect(frames).toBeLessThan(200);
		const want = dayAlmanac((t)=>e.sampler(t), { lat: e.sky.lat, lon: e.sky.lon, height: 0 }, from, from + 1), got = e.wantDay(from), near = (a, b, tag)=>{ if(a === null || b === null){ expect([tag, a]).toEqual([tag, b]); } else { expect([tag, Math.abs(a - b) * 86400 < 1]).toEqual([tag, true]); } };
		expect(Object.keys(got.bodies).sort()).toEqual(Object.keys(want.bodies).sort());
		Object.keys(want.bodies).forEach((id)=>{ const a = got.bodies[id], b = want.bodies[id]; expect([id, a.state]).toEqual([id, b.state]); ['rise', 'set', 'transit'].forEach((k)=>near(a[k], b[k], `${id} ${k}`)); if(b.top !== null){ expect(Math.abs(a.top - b.top)).toBeLessThan(0.02); } });
		Object.keys(want.twilight).forEach((k)=>{ near(got.twilight[k].dawn, want.twilight[k].dawn, k); near(got.twilight[k].dusk, want.twilight[k].dusk, k); });
		expect(got.from).toBe(want.from); expect(got.to).toBe(want.to);
		// 卡片上写得出来;同一天里再问不重算
		const row = detailOf(e, 'b:Moon', 'hans').groups[0].rows.find((r)=>r.label === '当日升落');
		expect(JSON.stringify(row.value)).toMatch(/升起/);
		expect(e.wantDay(from)).toBe(got);
		w.close();
	});
	test('平面那边正等着的那一份也不在沉浸里一口气算;退出后平面照旧自己算', ()=>{
		jest.useFakeTimers();
		const w = ballWorld(THREE, catalog), { e, drive } = w;
		drive.end();
		const from = need(e);
		e.wantDay(from); drive.begin(); jest.advanceTimersByTime(1000);
		expect(e.day).toBeUndefined();
		drive.end(); e.wantDay(from); jest.advanceTimersByTime(1000);
		expect(e.day.table.bodies.Sun.rise).toBeGreaterThan(from);
		w.arm.dispose(); e.dispose();
	});
	test('播放着不算;星历还没到就等着,到了接着算', ()=>{
		const w = ballWorld(THREE, catalog), { e } = w, from = need(e), { at } = e.store, asked = [];
		e.set = { ...e.set, speed: 'real' }; e.playing = true;
		e.wantDay(from); for(let i = 0; i < 200; i += 1){ w.step(); } expect(e.wantDay(from)).toBe(null);
		e.playing = false; e.store.at = (jd)=>{ asked.push(jd); return null; };
		for(let i = 0; i < 200; i += 1){ w.step(); } expect(e.wantDay(from)).toBe(null);
		e.store.at = at; for(let i = 0; i < 200; i += 1){ w.step(); }
		expect(e.wantDay(from)).toBeTruthy();
		w.close();
	});
});

describe('播放时星历取不到', ()=>{
	const failing = ()=>{
		const w = ballWorld(THREE, catalog), { e, drive } = w, store = { asked: 0 };
		e.store.find = ()=>null; e.store.ensure = ()=>{ if(e.store.pending){ return; } store.asked += 1; e.store.pending = {}; store.reject = ()=>{ e.store.pending = null; e.store.failed = new Error('500'); }; };
		drive.onFail = jest.fn();
		return { ...w, store };
	};
	test('隔几秒再问一回,三回都不行就停下来、说一声', ()=>{
		const w = failing(), { e, store, drive } = w;
		e.play(true);
		let frames = 0;
		while(e.playing && frames < 3000){ w.step(1 / 72); if(e.store.pending){ store.reject(); } frames += 1; }
		expect(e.playing).toBe(false); expect(e.offset).toBe(0);
		expect(store.asked).toBeLessThanOrEqual(5);
		expect(drive.onFail).toHaveBeenCalledTimes(1);
		expect(frames).toBeGreaterThan(200);
		// 再点播放 = 重新来过
		e.play(true); w.step(1 / 72); expect(e.playing).toBe(true);
		w.close();
	});
	test('中途取到了:接着走,前面几回不算数', ()=>{
		const w = failing(), { e, store, drive } = w, inside = e.store.at;
		e.play(true); w.step(1 / 72); store.reject(); w.step(1 / 72);
		e.store.failed = null; e.store.pending = null; e.store.find = (jd)=>(inside(jd) ? {} : null);
		for(let i = 0; i < 400; i += 1){ w.step(1 / 72); }
		expect(e.offset).toBeGreaterThan(0); expect(e.playing).toBe(true); expect(drive.onFail).not.toHaveBeenCalled();
		w.close();
	});
	test('慢慢来的那一份(还在取)不算失败', ()=>{
		const w = failing(), { e, drive } = w;
		e.play(true); for(let i = 0; i < 2000; i += 1){ w.step(1 / 72); }
		expect(e.playing).toBe(true); expect(e.waiting).toBe(true); expect(drive.onFail).not.toHaveBeenCalled();
		w.close();
	});
});

test('时钟这一层单独拿出来也推得动', ()=>{ const w = ballWorld(THREE, catalog); expect(w.drive).toBeInstanceOf(Drive); w.close(); });
