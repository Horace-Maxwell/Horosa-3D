// 一昼夜里各天体有多高:资料卡上的升、最高、落与那条高度曲线。口径与桌面版 sky/almanac.js 一致
// (真高度、含月亮视差,上边缘碰到地平算出没),只是不一次算完:那边一次要八九毫秒,头显上就是掉两三帧。
// 做法:从当地正午前一天到后两天半,每二十分钟取一次天象,每帧只取几份;存下每刻「天顶在星空里指哪」和各天体高度的正弦。
// 这一份管整个昼夜、所有天体:换看哪一颗只是加减乘除,时刻在这一昼夜里走也不用重取。取样之间按三次曲线插,差不到一秒。
import { computeScene, starDirection } from '../../components/planetarium/sky/scene';
import { HORIZON_REFRACTION, choosePass } from '../../components/planetarium/sky/almanac';
import { dayStart } from '../../components/planetarium/sky/observer';
import { clamp, refractionDeg, D2R, R2D } from '../../components/planetarium/sky/vec';

export const PER_DAY = 72;               // 一天取多少次
const BEFORE = PER_DAY + 2;              // 正午之前、之后各取多少次(两头多两份给三次插值)
const AFTER = Math.ceil(2.6 * PER_DAY) + 2;
const COUNT = BEFORE + AFTER + 1;
export const FAST = 1.1 / 24;            // 每秒走得比这还多(天):升落的字跟不上,不算(与桌面版同)
const REST_MS = 4;                       // 一帧里只干一回:position 一帧会被叫几次

const altOf = (z)=>Math.asin(clamp(z, -1, 1)) * R2D;

export function createNight(sky, { budget = 0.4, clock = ()=>performance.now() } = {}){
	const { engine } = sky;
	let grid = null;          // 算好的那一份:{ key, noon, t0, up, z, size }
	let next = null;          // 正在算的:多一个 i
	let asked = '';           // 为哪一份去要过星历(只要一次)
	let last = -1e9;

	const noonOf = (jd)=>dayStart(jd - 0.5, engine.zoneDays || 0) + 0.5;
	const wanted = ()=>{
		const { scn } = sky;
		if(!scn || Math.abs(engine.rate) > FAST){ return null; }
		const o = scn.observer, noon = noonOf(scn.jd);
		return { key: `${noon.toFixed(5)}|${o.lat}|${o.lon}|${o.height || 0}`, noon, observer: o };
	};
	const take = (g, i)=>{
		const s = engine.store.at(g.t0 + i / PER_DAY);
		if(!s){ return false; }
		const scn = computeScene(s, g.observer);
		g.up.set(scn.toHor.slice(6), i * 3);
		Object.keys(scn.bodies).forEach((id)=>{
			if(!g.z[id]){ g.z[id] = new Float32Array(COUNT).fill(-1); g.size[id] = id === 'Sun' || id === 'Moon' ? scn.bodies[id].radius * R2D : 0; }
			g.z[id][i] = scn.bodies[id].hor[2];
		});
		return true;
	};
	// 手上的星历盖不住这几天:停着的时候再要一段;要不来就算了,不反复要
	const fetchMore = (g, jd)=>{
		const { store } = engine;
		if(asked === g.key || engine.rate || store.pending || store.failed){ return; }
		asked = g.key;
		store.ensure(jd, 0);
	};

	// 每帧做一点;返回这一份好了没有
	const work = ()=>{
		const want = wanted();
		if(!want){ return false; }
		if(grid && grid.key === want.key){ return true; }
		const now = clock();
		if(now - last < REST_MS){ return false; }
		if(!next || next.key !== want.key){ next = { ...want, t0: want.noon - BEFORE / PER_DAY, up: new Float32Array(COUNT * 3), z: {}, size: {}, i: 0 }; }
		do{
			if(!take(next, next.i)){ fetchMore(next, next.t0 + next.i / PER_DAY); break; }
			next.i += 1;
		}while(next.i < COUNT && clock() - now < budget);
		last = clock();
		if(next.i < COUNT){ return false; }
		grid = next;
		next = null;
		return true;
	};
	const ready = ()=>{ const want = wanted(); return !!(want && grid && grid.key === want.key); };

	// 一个目标每次取样的高度正弦
	const line = (t)=>{
		if(t.kind === 'body'){ return grid.z[t.id] || null; }
		const d = t.star ? starDirection(t.star.pos, t.star.move, sky.scn) : t.dir;
		if(!d){ return null; }
		const { up } = grid, out = new Float32Array(COUNT);
		for(let i = 0; i < COUNT; i += 1){ out[i] = up[i * 3] * d[0] + up[i * 3 + 1] * d[1] + up[i * 3 + 2] * d[2]; }
		return out;
	};
	// 第 x 次取样(可带小数)处的值:过相邻四点的三次式
	const smooth = (v, x)=>{
		const i = clamp(Math.floor(x), 1, COUNT - 3), s = x - i;
		return (v[i - 1] * -s * (s - 1) * (s - 2) + v[i] * 3 * (s + 1) * (s - 1) * (s - 2) - v[i + 1] * 3 * (s + 1) * s * (s - 2) + v[i + 2] * (s + 1) * s * (s - 1)) / 6;
	};
	const timeOf = (x)=>grid.t0 + x / PER_DAY;
	const slotOf = (jd)=>(jd - grid.t0) * PER_DAY;
	// i 与 i + 1 之间穿过 h 的地方
	const cross = (v, i, h)=>{
		let a = i, b = i + 1, fa = v[i] - h, x = a;
		for(let k = 0; k < 24; k += 1){ x = (a + b) / 2; const f = smooth(v, x) - h; if((f > 0) === (fa > 0)){ a = x; fa = f; } else { b = x; } }
		return timeOf(x);
	};
	const crest = (v, i)=>{
		let a = i - 1, b = i + 1;
		for(let k = 0; k < 30; k += 1){ const m = a + (b - a) / 3, n = b - (b - a) / 3; if(smooth(v, m) < smooth(v, n)){ a = m; } else { b = n; } }
		return (a + b) / 2;
	};
	// 这一趟:{ rise, transit, set(儒略日或 null), top(度), state: 'up' 一直不落 / 'down' 升不起来 / null }。还没算好、没有出没可说的(交点) = null
	const pass = (t, jd)=>{
		if(!ready() || !t){ return null; }
		if(t.kind === 'body' && (!sky.scn.bodies[t.id] || sky.scn.bodies[t.id].point)){ return null; }
		const v = line(t);
		if(!v){ return null; }
		const h = Math.sin((HORIZON_REFRACTION - (t.kind === 'body' ? grid.size[t.id] : 0)) * D2R), from = Math.max(1, Math.ceil(slotOf(jd - 1))), to = Math.min(COUNT - 3, Math.floor(slotOf(jd + 1.6)));
		const out = { rises: [], sets: [], tops: [], state: null };
		let high = -1;
		for(let i = from; i <= to; i += 1){
			high = Math.max(high, v[i]);
			if(i > from && (v[i - 1] > h) !== (v[i] > h)){ (v[i] > h ? out.rises : out.sets).push(cross(v, i - 1, h)); }
			if(i > from && i < to && v[i] >= v[i - 1] && v[i] > v[i + 1]){ const x = crest(v, i); out.tops.push([timeOf(x), altOf(smooth(v, x))]); }
		}
		if(!out.rises.length && !out.sets.length){ out.state = high > h ? 'up' : 'down'; }
		return choosePass(out, jd);
	};
	// 正午到次日正午的高度曲线,每二十分钟一点:{ from, to, alt: 看上去的高度(整度), sun: 太阳高度(整度) }
	const curve = (t)=>{
		const v = ready() && t ? line(t) : null;
		if(!v){ return null; }
		const air = grid.observer.refraction !== false, alt = [], sun = [];
		for(let i = 0; i <= PER_DAY; i += 1){
			const a = altOf(v[BEFORE + i]);
			alt.push(Math.round(a + (air ? refractionDeg(a) : 0)));
			sun.push(Math.round(altOf(grid.z.Sun[BEFORE + i])));
		}
		return { from: grid.noon, to: grid.noon + 1, alt, sun };
	};
	return { work, ready, noonOf, pass, curve };
}
