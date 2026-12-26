// 浑天仪(立体)· 当天各星的升、中天、落与晨昏。口径与桌面版 dayAlmanac 一致(真高度、含月亮视差、上边缘碰到地平算出没,一天取 97 次),
// 只是不一次算完:那边一口气几十毫秒,头显上就是十几帧不动。做法同天文馆的 skyNight:每帧取几份天象,取齐了在取样之间按三次曲线找,差不到一秒。
import { computeScene } from '../../../components/planetarium/sky/scene';
import { HORIZON_REFRACTION } from '../../../components/planetarium/sky/almanac';
import { clamp, D2R, R2D } from '../../../components/planetarium/sky/vec';

const SLOTS = 96;
const TWILIGHT = [['civil', -6], ['nautical', -12], ['astronomical', -18]];

// 第 x 次取样(可带小数)处的值:过相邻四点的三次式
const smooth = (v, x)=>{
	const i = clamp(Math.floor(x), 1, SLOTS - 2), s = x - i;
	return (v[i - 1] * -s * (s - 1) * (s - 2) + v[i] * 3 * (s + 1) * (s - 1) * (s - 2) - v[i + 1] * 3 * (s + 1) * s * (s - 2) + v[i + 2] * (s + 1) * s * (s - 1)) / 6;
};
const cross = (v, i, h)=>{ let a = i, b = i + 1; const up = v[i] > h; for(let k = 0; k < 24; k += 1){ const x = (a + b) / 2; if((smooth(v, x) > h) === up){ a = x; } else { b = x; } } return (a + b) / 2; };
const crest = (v, i)=>{ let a = i - 1, b = i + 1; for(let k = 0; k < 30; k += 1){ const m = a + (b - a) / 3, n = b - (b - a) / 3; if(smooth(v, m) < smooth(v, n)){ a = m; } else { b = n; } } return (a + b) / 2; };
/** 一列高度正弦、一条界线 → 当天头一次升、中天、落 */
function first(v, limit, from){
	const h = Math.sin(limit * D2R), at = (x)=>from + x / SLOTS, out = { rise: null, set: null, transit: null, top: null, state: null };
	let high = v[0], crossed = false;
	for(let i = 1; i <= SLOTS; i += 1){
		high = Math.max(high, v[i]);
		if((v[i - 1] > h) !== (v[i] > h)){ const k = v[i] > h ? 'rise' : 'set'; crossed = true; if(out[k] === null){ out[k] = at(cross(v, i - 1, h)); } }
		if(i < SLOTS && out.transit === null && v[i] >= v[i - 1] && v[i] > v[i + 1]){ const x = crest(v, i); out.transit = at(x); out.top = Math.asin(clamp(smooth(v, x), -1, 1)) * R2D; }
	}
	if(!crossed){ out.state = high > h ? 'up' : 'down'; }
	return out;
}

/** 一天的一份,一步一步算。step() 返回:没算完 = null;这会儿没有星历 = false;算完 = 与 dayAlmanac 同样的一份 */
export class DayJob{
	constructor(sampler, observer, from){ this.sampler = sampler; this.observer = observer; this.from = from; this.i = 0; this.z = {}; this.limit = {}; this.table = null; this.left = null; }

	step(){
		if(this.i <= SLOTS){
			const s = this.sampler(this.from + this.i / SLOTS);
			if(!s){ return false; }
			const { bodies } = computeScene(s, this.observer, '');
			if(!this.i){ Object.keys(bodies).forEach((id)=>{ const b = bodies[id]; if(!b.point && !b.parent && !b.comet){ this.z[id] = new Float64Array(SLOTS + 1); this.limit[id] = HORIZON_REFRACTION - (id === 'Sun' || id === 'Moon' ? b.radius * R2D : 0); } }); }
			Object.keys(this.z).forEach((id)=>{ this.z[id][this.i] = bodies[id].hor[2]; });
			this.i += 1;
			return null;
		}
		if(!this.table){ this.table = { from: this.from, to: this.from + 1, observer: this.observer, bodies: {}, twilight: {} }; this.left = Object.keys(this.z); }
		const id = this.left.pop();
		if(id){ this.table.bodies[id] = first(this.z[id], this.limit[id], this.from); return null; }
		TWILIGHT.forEach(([k, h])=>{ const r = first(this.z.Sun, h, this.from); this.table.twilight[k] = { dawn: r.rise, dusk: r.set, state: r.state }; });
		return this.table;
	}
}
