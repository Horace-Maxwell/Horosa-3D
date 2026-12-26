// 浑天仪(立体)· 选中那颗的路与日行迹,快放时:太阳一直走在自己的日行迹上,行星一直走在自己那条路上;停下来线不闪没;
// 前后一年的星历不抢着取。星历用编的那一套(各星匀速转圈),取一段要零点几秒。
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballWorld, paperPens, realStore, madeBlock, settle } from './helpers/ballWorld';
import { decodeBlock, sampleBlock } from '../../components/planetarium/sky/ephemeris';
import { FRAME } from '../xr/skyball/frames';
import { trailAt } from '../xr/skyball/moving';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

const HZ = 72;
let catalog, pens;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); });
afterEach(()=>{ pens.mockRestore(); setLang('en'); });

// 与 SkyBallEngine.wantYear 同一条规矩,回包晚 lag 帧到
const setup = async (layers, { lag = 22, pick = null, inside = true } = {})=>{
	const w = ballWorld(THREE, catalog, { inside, layers: { trail: false, analemma: false, ...layers } });
	realStore(w); await settle(); w.step(0);
	const { e } = w, queue = [], asks = [];
	let frame = 0;
	e.wantYear = ()=>{
		if(e.year && Math.abs(e.year.mid - e.jd) < 6){ return; }
		if(e.yearFor !== undefined && (e.playing || Math.abs(e.yearFor - e.jd) < 6)){ return; }
		e.yearFor = e.jd; asks.push(e.jd); queue.push([frame + lag, e.jd]);
	};
	const run = async (n, each)=>{
		for(let i = 0; i < n; i += 1){
			frame += 1;
			while(queue.length && queue[0][0] <= frame){ const mid = queue.shift()[1], b = decodeBlock(madeBlock(mid - 200, mid + 200, 1)); e.year = { mid, at: (jd)=>(jd < b.jd0 || jd > b.end ? null : sampleBlock(b, jd)) }; e.yearFor = undefined; }
			w.step(1 / HZ); await settle();      // eslint-disable-line no-await-in-loop
			if(each){ each(i); }
		}
	};
	if(pick){ e.select(`b:${pick}`); }
	await run(120);
	return { ...w, run, asks };
};
// 画着的那条线离这颗星(编的星历里此刻的位置)最近差几度;没画 = null
const gap = (w, name, id)=>{
	const { arm, e } = w, c = arm.still.chunks.get(name);
	if(!c || !arm.paths[name]){ return null; }
	const s = sampleBlock(decodeBlock(madeBlock(e.jd - 1, e.jd + 1, 0.25)), e.jd), p = s.bodies[id].pos, l = Math.hypot(...p), at = arm.frames.at(FRAME.eq, p.map((x)=>x / l));
	let best = Infinity;
	for(let i = 0; i < c.length; i += 16){
		const a = arm.frames.at(c[i + 11], [c[i], c[i + 1], c[i + 2]]), b = arm.frames.at(c[i + 11], [c[i + 4], c[i + 5], c[i + 6]]), v = b.map((x, k)=>x - a[k]), n = v[0] ** 2 + v[1] ** 2 + v[2] ** 2 || 1, t = Math.max(0, Math.min(1, v.reduce((q, x, k)=>q + x * (at[k] - a[k]), 0) / n));
		best = Math.min(best, Math.hypot(...a.map((x, k)=>x + v[k] * t - at[k])));
	}
	return 2 * Math.asin(Math.min(1, best / 2)) * 180 / Math.PI;
};
const play = (e, speed, back = 1)=>{ e.set = { ...e.set, speed }; e.back = back; e.play(true); };

describe('日行迹', ()=>{
	test.each([['day', 60], ['week', 40], ['month', 14], ['year', 8]])('一秒一%s:太阳一直在线上;线不重画,只跟着日子转', async (speed, secs)=>{
		const w = await setup({ analemma: true }), { e, arm } = w, far = [];
		expect(gap(w, 'analemma', 'Sun')).toBeLessThan(0.5);
		const before = w.asks.length;
		play(e, speed);
		await w.run(HZ * secs, (i)=>{ if(i % 9 === 0){ const d = gap(w, 'analemma', 'Sun'); far.push(d === null ? 999 : d); } });
		expect(Math.max(...far)).toBeLessThan(1.5);
		expect(w.asks.length - before).toBeLessThanOrEqual(speed === 'month' ? 4 : (speed === 'week' ? 3 : 1));      // 一年一秒:年月来不及看,一段也不取
		// 年月:离此刻半年以内的才写
		const p = arm.paths.analemma;
		expect(p.marks.length > 0).toBe(Math.abs(e.jd - p.jd) <= 183);
		let blank = 0; e.stop();
		await w.run(120, ()=>{ if(gap(w, 'analemma', 'Sun') === null){ blank += 1; } });
		expect(blank).toBe(0); expect(gap(w, 'analemma', 'Sun')).toBeLessThan(0.5);
		expect(arm.paths.analemma.marks.length).toBeGreaterThan(8);      // 停下来取到了这一年的,年月回来
		w.close();
	}, 120000);
	test('慢慢走、拨到别的钟点:太阳照样在线上,不必每走几步重算一回', async ()=>{
		const w = await setup({ analemma: true }), { e, arm } = w, was = arm.paths.analemma;
		play(e, 'two'); await w.run(HZ * 6);
		expect(arm.paths.analemma).toBe(was); expect(gap(w, 'analemma', 'Sun')).toBeLessThan(0.5);
		e.stop(); e.setOffset(e.offset + 11.5); await w.run(3); expect(gap(w, 'analemma', 'Sun')).toBeLessThan(0.5);
		w.close();
	}, 60000);
});

describe('选中那颗的路', ()=>{
	test.each([['Jupiter', 'day', 40], ['Jupiter', 'week', 30], ['Jupiter', 'month', 20], ['Mars', 'month', 12], ['Venus', 'week', 20], ['Moon', 'day', 30], ['Moon', 'week', 16]])('%s,一秒一%s:一直走在自己那条路上,不忽有忽无;停下来不闪', async (id, speed, secs)=>{
		const w = await setup({ trail: true }, { pick: id }), { e } = w, far = [];
		expect(gap(w, 'trail', id)).toBeLessThan(0.6);
		const before = w.asks.length;
		play(e, speed);
		await w.run(HZ * secs, (i)=>{ if(i % 6 === 0){ const d = gap(w, 'trail', id); far.push(d === null ? 999 : d); } });
		expect(Math.max(...far)).toBeLessThan(1);
		expect(w.asks.length - before).toBeLessThanOrEqual(Math.ceil(secs / 2));
		let blank = 0; e.stop();
		await w.run(120, ()=>{ if(gap(w, 'trail', id) === null){ blank += 1; } });
		expect(blank).toBe(0); expect(gap(w, 'trail', id)).toBeLessThan(0.6);
		expect(Math.abs(w.arm.paths.trail.jd - e.jd)).toBeLessThan(2);      // 停下来取到新的一段:又是前后各半年
		w.close();
	}, 120000);
	test.each([['Jupiter', 'year'], ['Moon', 'month']])('%s,一秒一%s:快得来不及画,干脆收着,不闪;停下来画回来', async (id, speed)=>{
		const w = await setup({ trail: true }, { pick: id }), { e } = w;
		play(e, speed); expect(trailAt(e)).toBe(null);
		let drawn = 0; await w.run(4); await w.run(HZ * 5, ()=>{ if(w.arm.still.chunks.has('trail')){ drawn += 1; } });
		expect(drawn).toBe(0);
		e.stop(); await w.run(90); expect(gap(w, 'trail', id)).toBeLessThan(0.6);
		w.close();
	}, 60000);
	test('倒着放、放到一半掉头:照样在路上', async ()=>{
		const w = await setup({ trail: true }, { pick: 'Mars' }), { e } = w, far = [];
		play(e, 'month', -1); await w.run(HZ * 6, (i)=>{ if(i % 6 === 0){ far.push(gap(w, 'trail', 'Mars')); } });
		e.reverse(); await w.run(HZ * 8, (i)=>{ if(i % 6 === 0){ far.push(gap(w, 'trail', 'Mars')); } });
		expect(far.every((x)=>x !== null && x < 1)).toBe(true);
		w.close();
	}, 60000);
	test('回来得很慢(一秒一):线还在的时候都是对的,不留一条错的', async ()=>{
		const w = await setup({ trail: true }, { pick: 'Jupiter', lag: 72 }), { e } = w, far = [];
		play(e, 'month'); await w.run(HZ * 16, (i)=>{ if(i % 6 === 0){ const d = gap(w, 'trail', 'Jupiter'); if(d !== null){ far.push(d); } } });
		expect(far.length).toBeGreaterThan(100); expect(Math.max(...far)).toBeLessThan(1);
		w.close();
	}, 60000);
	test('换一颗星:旧的那条不留;取不回来的时候也不留着错的', async ()=>{
		const w = await setup({ trail: true }, { pick: 'Mars' }), { e, arm } = w;
		e.select('b:Venus'); await w.run(60);
		expect(arm.paths.trail.tag).toBe('Venus'); expect(gap(w, 'trail', 'Venus')).toBeLessThan(0.6);
		e.wantYear = ()=>{};      // 从此取不到
		play(e, 'month'); await w.run(HZ * 14); expect(arm.paths.trail).toBe(undefined); expect(arm.still.chunks.has('trail')).toBe(false);
		w.close();
	}, 60000);
	test('一条线短的一头也不越过那一段星历;虚实在此刻分界', async ()=>{
		const w = await setup({ trail: true }, { pick: 'Jupiter' }), { e, arm } = w;
		play(e, 'month'); await w.run(HZ * 5);
		const c = arm.still.chunks.get('trail'); let dashed = 0; for(let i = 0; i < c.length; i += 16){ if(c[i + 7] > 0){ dashed += 1; } }
		const p = arm.paths.trail, cut = (p.split - p.jd) / p.half * 72 + 72;
		expect(Math.abs(dashed - cut)).toBeLessThan(1.01);
		w.close();
	}, 60000);
});
