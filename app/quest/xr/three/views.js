// 视角与摆位的算法(纯数据):有哪几种站法、内容绕着谁转、从外面看时球放哪。
//   站在里头:inside(星盘、主限法天球:球心套在头上)、ground(天文馆:站在地上,脚下那块地钉在房间里不动)
//   从外面看:orb(球捧在面前,放大就往外推)、outside(球摆在面前不挪,放大到快贴着脸为止)
// 朝向一律绕竖直轴的弧度:0 = 正前(−Z);转 Δ = 内容整个绕竖直轴转 Δ(与四元数 qyaw(Δ) 同向)
import { L } from '../../questI18n';
import { qlevel, v3 } from '../vecMath';

export const VIEW_INSIDE = 'inside';
export const VIEW_ORB = 'orb';

const BALL_LENS = { max: 8, stickRate: 1.6, aimWiden: (l)=>Math.max(0.05, 1 / l), followLocked: false };
const SKY_LENS = { max: 30, stickRate: 2, aimWiden: (l)=>Math.max(0.08, 1.5 / l), followLocked: true };
const FAR_DEFAULTS = { dist: 1.25, drop: 0.2, clear: 0.45, walkIn: 0.75, lens: null, lock: 'arc' };
const MODES = {
	inside: { near: true, radiusM: 4, scaleMin: 0.5, scaleMax: 2.5, lens: BALL_LENS, lock: 'arc', lockTau: 0.2, unlockTau: 0.35 },
	orb: { near: false, radiusM: 0.55, scaleMin: 0.35, scaleMax: 3.5, ...FAR_DEFAULTS, lockTau: 0.2, unlockTau: 0.35 },
	ground: { near: true, radiusM: 1, scaleMin: 1, scaleMax: 1, lens: SKY_LENS, lock: 'yaw', lockTau: 0.25, unlockTau: 0.4 },
	outside: { near: false, radiusM: 0.6, scaleMin: 0.25 / 0.6, scaleMax: 1.6 / 0.6, ...FAR_DEFAULTS, dist: 1.35, clear: 0.3, walkIn: 0.8, lockTau: 0.25, unlockTau: 0.4 },
};
const BALL_VIEWS = {
	[VIEW_INSIDE]: { mode: 'inside', label: ()=>L('站在球心', 'Stand inside') },
	[VIEW_ORB]: { mode: 'orb', label: ()=>L('捧在面前', 'Globe in front') },
};

// 模块给的视角补齐缺省(一样没给 = 星盘那两种)
export function resolveViews(given){
	const out = {};
	Object.entries(given || BALL_VIEWS).forEach(([id, v])=>{
		const base = MODES[v.mode] || MODES.inside;
		out[id] = { ...base, ...v, id, lens: v.lens === null || !base.lens ? null : { ...base.lens, ...(v.lens || {}) } };
	});
	return out;
}

// 换到另一种:里头 ↔ 外面(有几种外面取第一种)
export function otherView(views, id){
	const ids = Object.keys(views);
	const near = views[id] ? views[id].near : true;
	return ids.find((k)=>views[k].near !== near) || ids.find((k)=>k !== id) || id;
}

export const wrapPi = (a)=>Math.atan2(Math.sin(a), Math.cos(a));

// 地面钉在房间里的那一点:内容绕着头转 Δ 时它跟着绕头转(不然转一步,脚边的草地就滑走)。就地改 origin
export function pivotOrigin(origin, head, turn){
	const c = Math.cos(turn);
	const s = Math.sin(turn);
	const x = origin.x - head.x;
	const z = origin.z - head.z;
	origin.x = head.x + x * c + z * s;
	origin.z = head.z - x * s + z * c;
	return origin;
}

// 这个朝向(四元数)绕竖直轴转了多少;歪着的先扶正再量
export function headingOf(q){
	const l = Math.abs(q.x) + Math.abs(q.z) < 1e-9 ? q : qlevel(q);
	return wrapPi(2 * Math.atan2(l.y, l.w));
}

// 球心:在头 h 的正前方(朝向 yaw)dist 米、低 drop 米
export const ballAt = (h, yaw, dist, drop)=>v3(h.x - Math.sin(yaw) * dist, h.y - drop, h.z - Math.cos(yaw) * dist);

// 从外面看时球能有多大:球心不动,放大到球面离脸只剩 clear 为止
export function outsideRadius(v, r, gap){
	const min = v.radiusM * v.scaleMin;
	const max = v.radiusM * v.scaleMax;
	return Math.min(max, Math.max(min, gap - v.clear), Math.max(min, r));
}
