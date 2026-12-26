// 天空化成平面盘:过场的时间线与摆位(纯数据,不碰 three、不碰画布)。
// 天球上的方向一律用黄道直角坐标(x 指春分点,z 指黄道北极);世界坐标是头显的 local-floor(米,右手系)。
//
// 时间线 t:0 = 天空原样,1 = 平面盘。正着放是「化成盘」,倒着放是「回到天空」。一样一样来,不叠在一起演(12-24 试戴:原先一秒半里收拢、翻平、转向全搅在一块,看不清)。
// 下面写的是第几秒(一共 RUN_S 秒):
//   0   → 0.5   天暗下去,同一位置上换成过场自己的星点、连线与黄道带
//   0.1 → 1.8   整片天往后退,收成面前的一颗玻璃天球(人像是退出了球外)
//   1.8 → 2.2   球停着,看清楚
//   2.2 → 3.4   球转过来:从黄道北极往下看、上升点在正左
//   3.3 → 4.1   黄道带往外翻平成一圈,地平圈收成升降轴,子午圈收成天顶天底轴,行星沿黄纬落到黄道上,球压平
//   4.1         盘还没算好、没画好就停在这里等(HOLD)
//   4.1 → 4.8   黄道带对上盘的外圈,每颗行星绕着圆心走到盘上自己的位置
//   4.5 → 5     盘面显出来,过场的东西收掉
import { v3, add, sub, scale, cross, dot, len, norm, qrot, qslerp } from '../vecMath';
import { clamp01, lerp, span } from '../../../components/projection/camera';

export { clamp01, lerp, span };
export const RUN_S = 5;
const KEY = { dim: [0, 0.5], cast: [0, 0.45], pull: [0.1, 1.8], spin: [2.2, 3.4], phi: [3.3, 4], fold: [3.35, 4.05], squash: [3.4, 4.1], land: [4.1, 4.8], swing: [4.1, 4.75], sky: [3.5, 4.3], chart: [4.4, 4.9], done: [4.65, 5] };
export const BALL = 1.8 / RUN_S;     // 收成一颗球的那一刻
export const HOLD = 4.1 / RUN_S;
export const BELT = 0.15;            // 黄道带的宽(天球半径的几成;立着时就是黄纬 8.6°)
const D = Math.PI / 180;

// 收拢:头尾各两成在加速、减速,中间匀速 —— 星从眼前掠过的那一下最慢(试过几种缓动,这一种的峰值最低)
const SOFT = 0.2, TOP = 1 / (1 - SOFT);
const glide = (x)=>{ const t = clamp01(x); return t < SOFT ? TOP * t * t / (2 * SOFT) : (t > 1 - SOFT ? 1 - TOP * (1 - t) * (1 - t) / (2 * SOFT) : TOP * (t - SOFT / 2)); };
const part = (t, a, b)=>glide((t - a) / (b - a));
const when = (t, [a, b])=>span(t * RUN_S, a, b);

export const dirOf = (lon, lat = 0)=>{ const c = Math.cos(lat * D); return [c * Math.cos(lon * D), c * Math.sin(lon * D), Math.sin(lat * D)]; };

// 三根轴(世界方向)→ 四元数:把黄道坐标转到世界
export function quatOf(x, y, z){
	const t = x.x + y.y + z.z;
	if(t > 0){ const s = Math.sqrt(t + 1) * 2; return { w: s / 4, x: (y.z - z.y) / s, y: (z.x - x.z) / s, z: (x.y - y.x) / s }; }
	if(x.x > y.y && x.x > z.z){ const s = Math.sqrt(1 + x.x - y.y - z.z) * 2; return { w: (y.z - z.y) / s, x: s / 4, y: (y.x + x.y) / s, z: (z.x + x.z) / s }; }
	if(y.y > z.z){ const s = Math.sqrt(1 + y.y - x.x - z.z) * 2; return { w: (z.x - x.z) / s, x: (y.x + x.y) / s, y: s / 4, z: (z.y + y.z) / s }; }
	const s = Math.sqrt(1 + z.z - x.x - y.y) * 2; return { w: (x.y - y.x) / s, x: (z.x + x.z) / s, y: (z.y + y.z) / s, z: s / 4 };
}

// 盘摆在哪:头前 dist 米、低 drop 米,正对着人。width = 盘宽
export function boardAt(head, gaze, { dist = 1.2, drop = 0.08, width = 1 } = {}){
	const f = norm(v3(gaze.x, 0, gaze.z)), P = add(head, add(scale(Math.hypot(gaze.x, gaze.z) < 1e-3 ? v3(0, 0, -1) : f, dist), v3(0, -drop, 0)));
	const out = norm(sub(head, P)), right = norm(cross(v3(0, 1, 0), out));
	return { P, out, right, up: cross(out, right), width };
}
/** 盘上一点(u 往右、v 往下,0–1)→ 世界;lift = 往人这边抬起几米 */
export const spotOf = (b, u, v, lift = 0)=>add(b.P, add(add(scale(b.right, (u - 0.5) * b.width), scale(b.up, (0.5 - v) * b.width)), scale(b.out, lift)));
/** 射线打在盘上哪里:{ u, v, dist } | null */
export function hitBoard(b, ray){
	const d = norm(ray.direction), down = dot(d, b.out);
	if(down > -1e-3){ return null; }
	const t = dot(sub(b.P, ray.origin), b.out) / down;
	if(!(t > 0)){ return null; }
	const p = sub(add(ray.origin, scale(d, t)), b.P);
	return { u: 0.5 + dot(p, b.right) / b.width, v: 0.5 - dot(p, b.up) / b.width, dist: t };
}
// 从黄道北极往下看、上升点在正左(asc 已减去这张盘自己多转的角度)
export function layDown(b, asc){
	const c = Math.cos(asc * D), s = Math.sin(asc * D), mix = (r, u)=>add(scale(b.right, r), scale(b.up, u));
	return quatOf(mix(-c, s), mix(-s, -c), b.out);
}

/**
 * 时间线上的一刻
 * @param {number} t
 * @param {object} from 起点 { C 球心, R 半径(米), q 黄道 → 世界 }:站在天空里时 C = 头
 * @param {object} board 见 boardAt @param {object} head 眼睛
 * @param {object} chart { asc, turn 盘比「上升在左」多转几度(null = 没有圈的盘), ring { u, v, r } | null, band 盘上黄道带多宽(半径的几成) }
 */
export function poseAt(t, from, board, head, { asc = 0, turn = 0, ring = null, band = BELT } = {}){
	const land = when(t, KEY.land), near = len(sub(board.P, head)), r = ring || { u: 0.5, v: 0.5, r: 0.44 };
	const pull = part(t, KEY.pull[0] / RUN_S, BALL), aside = Math.min(1, pull * 3), end = r.r * board.width / (1 + BELT), to = spotOf(board, r.u, r.v);
	// 半径按「球面离人有多近」来收,不按米数:三百米收到三米,看着几乎没动
	const R = t >= BALL ? lerp(end, r.r * board.width / (1 + band), land) : near * Math.tan(lerp(Math.atan(from.R / near), Math.atan(end / near), pull));
	const goal = layDown(board, asc - (turn || 0) * when(t, KEY.swing)), spin = when(t, KEY.spin), squash = when(t, KEY.squash);
	const C = add(scale(from.C, 1 - aside), scale(to, aside)), far = len(sub(C, head));
	return {
		C, R,      // 球心早早挪到盘那里:那时球还有好几米大,看不出来
		q: spin >= 1 ? goal : qslerp(from.q, goal, spin),
		phi: 90 * D * when(t, KEY.phi), band: lerp(BELT, band, land), fold: when(t, KEY.fold), squash, land,
		dark: when(t, KEY.dim), actors: when(t, KEY.cast) * (1 - when(t, KEY.done)), sky: 1 - when(t, KEY.sky), rings: 1 - land, belt: ring ? 1 : 1 - land, chart: when(t, KEY.chart),
		globe: (1 - span(R / Math.max(far, 1e-6), 0.5, 0.95)) * (1 - span(squash, 0, 0.5)),      // 几成是「面前的一颗球」:有玻璃的身子,背面的东西暗一截。人还在球里头时是 0
	};
}
/** 黄道坐标里的一点此刻在哪 */
export function whereIs(pose, p){ const v = qrot(pose.q, v3(p[0], p[1], p[2] * (1 - pose.squash))); return add(pose.C, scale(v, pose.R)); }
/** 球背面的东西暗到几成。at = 世界里的一点 */
export const BACK = 0.36;
export function facing(pose, at, eye){
	if(!(pose.globe > 0)){ return 1; }
	const n = norm(sub(at, pose.C)), v = norm(sub(eye, at));
	return 1 - pose.globe * (1 - BACK) * (1 - span(dot(n, v), -0.3, 0.05));
}
/** 黄道带上的一点:lon 黄经,s 0–1 从里圈到外圈 */
export function onBelt(pose, lon, s){ const e = dirOf(lon), w = s * pose.band, k = 1 + w * Math.sin(pose.phi); return whereIs(pose, [e[0] * k, e[1] * k, w * Math.cos(pose.phi)]); }

const wrap = (a)=>Math.atan2(Math.sin(a), Math.cos(a));
/** 一颗行星此刻在哪。to = 盘上的落点 { u, v } | null(这张盘不画它:留在黄道上淡掉);arc = 绕着圆心走(有圈的盘),否则直着过去 */
export function bodyAt(pose, board, { lon, lat }, to, arc, ring){
	const at = whereIs(pose, dirOf(lon, lat * (1 - pose.fold)));
	if(!to || pose.land <= 0){ return at; }
	const c = ring ? spotOf(board, ring.u, ring.v) : board.P, goal = spotOf(board, to.u, to.v);
	if(!arc){ return add(scale(at, 1 - pose.land), scale(goal, pose.land)); }
	const flat = (p)=>{ const d = sub(p, c); return [dot(d, board.right), dot(d, board.up), dot(d, board.out)]; }, a = flat(at), b = flat(goal);
	const from = Math.atan2(a[1], a[0]), r = lerp(Math.hypot(a[0], a[1]), Math.hypot(b[0], b[1]), pose.land), ang = from + wrap(Math.atan2(b[1], b[0]) - from) * pose.land;
	return add(c, add(add(scale(board.right, Math.cos(ang) * r), scale(board.up, Math.sin(ang) * r)), scale(board.out, a[2] * (1 - pose.land))));
}
