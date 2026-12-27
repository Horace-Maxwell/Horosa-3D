// 星历的两头(1200 年初、2999 年底):一次要好几年的快放照样一直播到头,一帧不重取,也不把整段丢掉
import { DATA_FROM, DATA_TO, fitPlan, installEphemEdge } from '../engine/ephemEdge';
import { FarAhead } from '../xr/sky/farAhead';
import { EphemerisStore, blockPlan } from '../../components/planetarium/sky/ephemeris';
import { ephemerisOf } from './helpers/skyPage';

const YEAR = 365.25, LAST = 2816788, FIRST = 2159357.9;      // 看得到的头一刻、末一刻(最西、最东的时区)
// 引擎的规矩:伸到约 3003 年以后整段不给
const engine = (asked)=>(from, to, step)=>{ const n = Math.max(2, Math.ceil((to - from) / step - 1e-9) + 1); asked.push({ from, to, step }); return from + (n - 1) * step > 2818000 ? Promise.reject(new Error('planetarium.ephem.failed')) : Promise.resolve(ephemerisOf({ from, to, step })); };
const settle = async ()=>{ for(let i = 0; i < 6; i += 1){ await Promise.resolve(); } };      // eslint-disable-line no-await-in-loop

test('收进两头:中间的原样;伸出末端的截到五天与步长的公倍数;伸出起点的长段从头起、停着时的短段不动;全在外面 = null', ()=>{
	const mid = { from: 2461000, to: 2463800, step: 2 }; expect(fitPlan(mid)).toEqual(mid);
	[2, 1, 0.25].forEach((step)=>{ const p = fitPlan({ from: 2815000.25, to: 2817800.25, step }), span = p.to - p.from; expect(p.from).toBe(2815000.25); expect(p.to).toBeLessThanOrEqual(DATA_TO); expect(p.to).toBeGreaterThan(LAST + 1); expect([span % 5, span % step]).toEqual([0, 0]); });
	const early = fitPlan({ from: 2158000, to: 2160800, step: 2 }); expect(early.from).toBe(DATA_FROM); expect(early.to).toBeGreaterThanOrEqual(2160800); expect(DATA_FROM).toBeLessThan(FIRST);
	const still = { from: FIRST - 2, to: FIRST + 6, step: 0.25 }; expect(fitPlan(still, true)).toEqual(still); expect(fitPlan(still).from).toBe(DATA_FROM);
	expect(fitPlan({ from: DATA_TO + 1, to: DATA_TO + 700, step: 2 })).toBeNull(); expect(fitPlan({ from: 2150000, to: 2150700, step: 2 })).toBeNull();
});
describe('桌面版的存货', ()=>{
	let off = null;
	beforeEach(()=>{ off = installEphemEdge(); });
	afterEach(()=>{ off(); });
	test.each([['往后', LAST, 1], ['往前', FIRST, -1]])('一秒一年%s播到头:最后三年一直有数据,一共只要几回', async (_, edge, way)=>{
		const asked = [], store = new EphemerisStore(engine(asked)), rate = way * YEAR, holes = [];
		let jd = edge - way * 3 * YEAR;
		store.ensure(jd, rate); await settle();
		for(let i = 0; i < 216; i += 1){ jd += rate / 72; store.ensure(jd, rate); await settle(); if(!store.at(jd)){ holes.push(i); } }      // eslint-disable-line no-await-in-loop
		expect(Math.abs(edge - jd)).toBeLessThan(1e-3); expect(holes).toEqual([]); expect(store.failed).toBeNull(); expect(asked.length).toBeLessThanOrEqual(3);
	});
	test('1200 年初慢慢倒着放:要的那段从有数据的头一刻起,小行星不整段缺;停下来照旧前后都有', async ()=>{
		const asked = [], store = new EphemerisStore(engine(asked)), jd = FIRST + 17;
		store.ensure(jd, -5); await settle(); expect(asked).toHaveLength(1); expect(asked[0].from).toBe(DATA_FROM); expect(store.at(FIRST)).not.toBeNull(); expect(store.ensure(FIRST + 1, -5)).toBeNull();
		store.ensure(FIRST + 1, 0); await settle(); expect(store.covers(FIRST + 1)).toBe(true); expect(store.ensure(FIRST + 1, 0)).toBeNull(); expect(asked).toHaveLength(2);
	});
	test('到头的那段还在路上:等它,不一帧作废一次;停在最后一刻前后都有数据,不再要', async ()=>{
		const asked = []; let give = null;
		const store = new EphemerisStore((from, to, step)=>{ asked.push(1); return new Promise((ok)=>{ give = ()=>ok(ephemerisOf({ from, to, step })); }); }), jd = LAST - 200;
		store.blocks = [{ jd0: jd - 50, end: jd + 190, step: 2, n: 121 }];
		for(let i = 0; i < 30; i += 1){ store.ensure(jd + i, YEAR); }
		expect(asked).toHaveLength(1); give(); await settle(); store.ensure(jd + 31, YEAR); expect(asked).toHaveLength(1);
		const rest = new EphemerisStore(engine([])); rest.ensure(LAST, 0); await settle(); expect(rest.covers(LAST)).toBe(true); expect(rest.ensure(LAST, 0)).toBeNull();
		const first = new EphemerisStore(engine([])); first.ensure(FIRST, 0); await settle(); expect(first.covers(FIRST)).toBe(true);
	});
	test('拆掉以后桌面版的原样', ()=>{ const own = EphemerisStore.prototype, { load } = own; off(); expect(own.load).not.toBe(load); off = installEphemEdge(); const p = blockPlan(2461000, YEAR); expect(fitPlan(p)).toEqual(p); });
});
test('沉浸里快放的格子:最后一格、头一格都取得到;外头的不去要,也不算没取到', async ()=>{
	const asked = [], far = new FarAhead({ fetcher: engine(asked), onChange: null }, ()=>0);
	far.ensure(LAST - 30, YEAR); await settle(); expect(far.find(LAST).end).toBeGreaterThan(LAST); expect(far.ensure(LAST - 30, YEAR)).toBeNull(); expect(far.failed).toBeNull(); expect(asked).toHaveLength(1);
	far.ensure(FIRST + 30, -YEAR); await settle(); expect(far.find(FIRST).jd0).toBe(DATA_FROM); expect(far.ensure(FIRST + 30, -YEAR)).toBeNull(); expect(asked).toHaveLength(2);
});
