// 天文馆的宫头线:每帧照这一刻、这个地方就地算十二个宫头的黄经。
// 原先只有计算服务一秒来一回新的,快放时一秒里天转过十五度,线就一顿一顿地跳。宫头只看恒星时、纬度、黄赤交角,式子是现成的;
// 主仓主限天球那份(pdHouseCusps)有的用它的,其余几制在这里补上,与瑞士星历逐个对过(见 liveCusps.test.js)。
// 没有式子的几制、极圈里头:服务来一回记一回,中间照它走的快慢推过去,新的来了慢慢并过去。
import { houseCusps, ascLon, mcLon } from '../../../components/astro3d/pdHouseCusps';
import { norm360, wrap180, fromSpherical, D2R, R2D } from '../../../components/planetarium/sky/vec';

const sin = (d)=>Math.sin(d * D2R), cos = (d)=>Math.cos(d * D2R), tan = (d)=>Math.tan(d * D2R);
const evenly = (first)=>Array.from({ length: 12 }, (_, i)=>norm360(first + i * 30));
const eclOfRa = (ra, eps)=>norm360(Math.atan2(sin(ra), cos(ra) * cos(eps)) * R2D);
const raOfEcl = (lon, eps)=>norm360(Math.atan2(sin(lon) * cos(eps), cos(lon)) * R2D);
// 过赤道上赤经 h 那一点、极高 pole 的位置圈与黄道的交点
const crossing = (h, pole, eps)=>norm360(Math.atan2(sin(h), cos(h) * cos(eps) - tan(pole) * sin(eps)) * R2D);
// 十宫、十一、十二、一、二、三宫头 → 十二个(对面差 180 度)
const filled = (mc, c11, c12, asc, c2, c3)=>{ const half = [asc, c2, c3, norm360(mc + 180), norm360(c11 + 180), norm360(c12 + 180)]; return half.concat(half.map((x)=>norm360(x + 180))); };
const shared = (name)=>(ramc, lat, eps)=>{ const r = houseCusps(name, ramc, lat, eps); return r && r.full ? r.cusps : null; };

function koch(ramc, lat, eps){
	const mc = mcLon(ramc, eps), a = sin(mc) * sin(eps) / cos(lat);
	if(Math.abs(a) >= 1){ return null; }
	const c = Math.atan(tan(lat) / Math.sqrt(1 - a * a)), d = Math.asin(Math.sin(c) * a) * R2D / 3, on = (x)=>crossing(ramc + x, lat, eps);
	return filled(mc, on(30 - 2 * d), on(60 - d), ascLon(ramc, lat, eps), on(120 + d), on(150 + 2 * d));
}
function campanus(ramc, lat, eps){
	const h1 = Math.asin(sin(lat) / 2) * R2D, h2 = Math.asin(Math.sqrt(3) / 2 * sin(lat)) * R2D, x1 = Math.atan(Math.sqrt(3) / cos(lat)) * R2D, x2 = Math.atan(1 / Math.sqrt(3) / cos(lat)) * R2D, on = (x, p)=>crossing(ramc + 90 + x, p, eps);
	return filled(mcLon(ramc, eps), on(-x1, h1), on(-x2, h2), ascLon(ramc, lat, eps), on(x2, h2), on(x1, h1));
}
function sripati(ramc, lat, eps){
	const c = houseCusps('porphyry', ramc, lat, eps).cusps;
	return c.map((x, i)=>{ const was = c[(i + 11) % 12]; return norm360(was + norm360(x - was) / 2); });
}
function pullen(ramc, lat, eps){
	const asc = ascLon(ramc, lat, eps), mc = mcLon(ramc, eps), a = norm360(asc - mc), b = 180 - a;
	const cut = (from, q)=>{ const d = (q - 90) / 4; return q <= 30 ? [norm360(from + q / 2), norm360(from + q / 2)] : [norm360(from + 30 + d), norm360(from + 60 + 3 * d)]; };
	const [c11, c12] = cut(mc, a), [c2, c3] = cut(asc, b);
	return filled(mc, c11, c12, asc, c2, c3);
}
// 地平圈等分:同 campanus,把纬度换成余纬、头朝下算
function azimuthal(ramc, lat, eps){
	const f = lat > 0 ? 90 - lat : -90 - lat, h1 = Math.asin(sin(f) / 2) * R2D, h2 = Math.asin(Math.sqrt(3) / 2 * sin(f)) * R2D, x1 = Math.atan(Math.sqrt(3) / cos(f)) * R2D, x2 = Math.atan(1 / Math.sqrt(3) / cos(f)) * R2D, on = (x, p)=>norm360(crossing(ramc + 270 + x, p, eps) + 180);
	return filled(mcLon(ramc, eps), on(-x1, h1), on(-x2, h2), on(0, f), on(x2, h2), on(x1, h1));
}
// 过上升点与天顶的大圆等分,再沿赤经圈落到黄道上
const turnX = ([lon, lat], a)=>{ const [x, y, z] = fromSpherical(lon, lat), c = cos(a), s = sin(a), v = [x, y * c + z * s, z * c - y * s]; return [Math.atan2(v[1], v[0]) * R2D, Math.asin(Math.max(-1, Math.min(1, v[2]))) * R2D]; };
function krusinski(ramc, lat, eps){
	let p = turnX([ascLon(ramc, lat, eps), 0], -eps);
	p = turnX([p[0] - (ramc - 90), p[1]], -(90 - lat));
	const half = Array.from({ length: 6 }, (_, i)=>{ const q = turnX([30 * i, 0], 90), r = turnX([q[0] + p[0], q[1]], 90 - lat); return eclOfRa(r[0] + ramc - 90, eps); });
	return half.concat(half.map((x)=>norm360(x + 180)));
}
function pullenRatio(ramc, lat, eps){
	const asc = ascLon(ramc, lat, eps), mc = mcLon(ramc, eps), a = norm360(asc - mc), q = Math.min(a, 180 - a);
	if(q < 1e-9){ return null; }
	const c = (180 - q) / q, k = 2 ** (2 / 3) * Math.cbrt(c * c - c), m = Math.sqrt(k + 1), r = m / 2 + Math.sqrt(-2 * (1 - 2 * c) / m - k + 2) / 2 - 0.5, x = q / (2 * r + 1), wide = [x * r ** 3, x * r ** 3 + x * r ** 4], thin = [x * r, x * r + x], [u, v] = a > 90 ? [wide, thin] : [thin, wide];
	return filled(mc, norm360(mc + u[0]), norm360(mc + u[1]), asc, norm360(asc + v[0]), norm360(asc + v[1]));
}
function apc(ramc, lat, eps){
	const p = lat * D2R, e = eps * D2R, az = ramc * D2R, tp = Math.tan(p), te = Math.tan(e), kv = Math.atan(tp * te * Math.cos(az) / (1 + tp * te * Math.sin(az))), k0 = Math.abs(p) < 1e-9 ? 0 : Math.sin(kv), mc = mcLon(ramc, eps);
	const list = Array.from({ length: 12 }, (_, i)=>{
		const n = i + 1, a = kv + az + Math.PI / 2 + (n < 8 ? (n - 1) * (Math.PI / 2 - kv) : (n - 13) * (Math.PI / 2 + kv)) / 3;
		return norm360(Math.atan2(k0 * Math.sin(az) + Math.sin(a), Math.cos(e) * (k0 * Math.cos(az) + Math.cos(a)) + Math.sin(e) * tp * Math.sin(az - a)) * R2D);
	});
	list[9] = mc; list[3] = norm360(mc + 180);
	return list;
}
// 宫制号同命盘设置(AstroConst.HOUSE_SYSTEM_OPTIONS)。any:哪个纬度都分得出;其余几制进了极圈交给服务
const ANY = { any: true };
export const SYSTEMS = {
	0: [(r, l, e)=>evenly(Math.floor(ascLon(r, l, e) / 30) * 30)], 1: [shared('core_alchabitius')], 2: [shared('regiomontanus')], 3: [shared('placidus')], 4: [koch],
	5: [(r, l, e)=>evenly(ascLon(r, l, e) - 15)], 6: [shared('topocentric')], 7: [sripati], 8: [(r, l, e)=>evenly(mcLon(r, e) + 75), ANY], 9: [shared('porphyry')], 10: [campanus],
	11: [(r, l, e)=>evenly(ascLon(r, l, e))], 12: [(r, l, e)=>evenly(mcLon(r, e) + 90), ANY], 13: [shared('meridian'), ANY],
	14: [azimuthal], 15: [(r, l, e)=>Array.from({ length: 12 }, (_, i)=>norm360(Math.atan2(sin(r + 90 + i * 30) * cos(e), cos(r + 90 + i * 30)) * R2D)), ANY],
	16: [(r, l, e)=>{ const a = raOfEcl(ascLon(r, l, e), e); return Array.from({ length: 12 }, (_, i)=>eclOfRa(a + i * 30, e)); }],
	19: [krusinski], 20: [pullen], 21: [pullenRatio], 22: [apc],
};
export function cuspsOf(code, ramc, lat, eps){
	const s = SYSTEMS[code];
	if(!s || (!s[1] && Math.abs(lat) >= 90 - eps)){ return null; }
	const list = s[0](ramc, lat, eps);
	return list && list.every(Number.isFinite) ? list : null;
}

const MERGE = 700;                     // 新的一回来了,用多少毫秒并过去
const bySign = (list)=>list.every((x)=>Math.abs(wrap180(x - Math.round(x / 30) * 30)) < 0.01);
export class LiveCusps{
	constructor(){ this.list = null; this.scene = null; this.given = null; this.was = null; this.last = null; this.stale = null; this.own = false; }

	// 这一刻的十二个宫头;没有就 null。code = 宫制号,given = 服务最近给的那一份(它说的是 jd 那一刻),now 毫秒
	at(scene, code, given, jd, now){
		if(scene === this.scene && given === this.given && code === this.code && !this.merging){ return this.list; }
		if(code !== this.code || scene.observer.lat !== this.lat || scene.observer.lon !== this.lon){ this.was = this.last = null; this.gap = null; this.stale = this.given; this.given = null; this.list = null; this.merging = false; }      // 换了宫制、地方:手上那一份说的是原来的,等新的来
		this.scene = scene; this.code = code; this.lat = scene.observer.lat; this.lon = scene.observer.lon;
		const own = cuspsOf(code, scene.lst, scene.observer.lat, scene.eps);
		this.own = !!own;            // 这一回是自己算的(同一宫制进了极圈就得问服务)
		if(own){ this.given = given; this.merging = false; this.list = own; return own; }
		if(!given || given === this.stale){ this.given = null; this.was = this.last = null; this.merging = false; this.list = null; return null; }
		if(given !== this.given){
			const shown = this.last && this.list;
			this.given = given; this.was = this.last; this.last = { jd, list: given };
			const on = this.ahead(scene.jd);
			this.gap = shown && !bySign(given) ? shown.map((x, i)=>wrap180(x - on[i])) : null;
			if(this.gap && this.gap.some((x)=>Math.abs(x) > 20)){ this.gap = null; }      // 差得远 = 换了一刻,不是接着走
			this.gapAt = now;
		}
		const t = this.gap ? (now - this.gapAt) / MERGE : 1, left = t < 1 ? 1 - t * t * (3 - 2 * t) : 0;
		this.merging = left > 0;
		const list = this.ahead(scene.jd);
		this.list = left > 0 ? list.map((x, i)=>norm360(x + this.gap[i] * left)) : list;
		return this.list;
	}

	// 照最近两回之间走的快慢推到 jd 那一刻
	ahead(jd){
		const { was, last } = this, span = was ? last.jd - was.jd : 0;
		if(!span || Math.abs(span) > 0.1 || bySign(last.list)){ return last.list; }
		const k = Math.max(-2, Math.min(2, (jd - last.jd) / span));
		return last.list.map((x, i)=>norm360(x + wrap180(x - was.list[i]) * k));
	}
}

// 画法:过宫头与两个黄极的整圈,一条线不断头。对面两宫头差 180 度的(十三制里都是)合成一圈,六圈画完
export const meets = (list)=>list.slice(0, 6).every((x, i)=>Math.abs(wrap180(list[i + 6] - x - 180)) < 1e-6);
export const arc = (from, to)=>{ const out = []; for(let b = from; b <= to; b += 10){ out.push(fromSpherical(0, b)); } return out; };
// 黄经 0 度的圈转到黄经 lon
export const spin = (lon)=>{ const c = cos(lon), s = sin(lon); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
