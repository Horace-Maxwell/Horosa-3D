// 3D 星盘捧在面前时怎么摆那颗球:桌面版的几个固定看法、俯角与经度、把某一处转到面前。两种画法共用。
// 桌面版转的是镜头;头显里人的头就是镜头,所以转球。会话(threeXR)照旧只管左右转与锁定,「斜过来」只加在我们自己的那一层上
// (浑天仪的 root、简洁画法的壳)。指星、名牌、相位线都从这一层的世界矩阵算,画成什么样就点到什么样;走进球里先摆平 —— 天地不许歪。
//   这一层的朝向 = 朝人俯多少 · 绕竖轴转多少 · 哪头朝上 · 还没转完的那一截
import * as THREE from 'three';
import { SkyBallEngine } from '../../../components/astro3d/skyball/SkyBallEngine';
import { Camera } from '../../../components/astro3d/skyball/camera';
import { clamp, norm360, D2R, R2D } from '../../../components/planetarium/sky/vec';
import { sph } from '../../../components/astro3d/sphMath';
import { L } from '../../questI18n';
import { headingOf, wrapPi } from '../three/views';

export const FLY_MS = 380;              // 桌面版的 flyPreset 是 760:戴着头显等它转完嫌慢
export const TOUCH_MS = 240;            // 按到拖杆的另一处:一小段
const LEVEL = 1e-3;                     // 整场歪得比这还少 = 平着
const SETTLE_S = 0.25;
const UP = new THREE.Vector3(0, 1, 0), AX = new THREE.Vector3(), Q = new THREE.Quaternion(), ID = new THREE.Quaternion();
const smooth = (t)=>t * t * (3 - 2 * t);

/** 人此刻在球的哪一边:方位(绕竖轴,朝 +z = 0)与仰角,弧度。c = 球心;正上方分不出方位时照旧用 was */
export function eyeOf(head, c, was = 0){
	const x = head.x - c.x, y = head.y - c.y, z = head.z - c.z, flat = Math.hypot(x, z);
	return { psi: flat > 1e-3 ? Math.atan2(x, z) : was, eps: Math.atan2(y, Math.max(flat, 1e-3)) };
}

/** 球怎么摆。只记几个角,不动别人的东西 */
export class Stand{
	constructor(){ this.head = 0; this.psi = 0; this.eps = 0; this.rest = new THREE.Quaternion(); this.ms = FLY_MS; this.level(); }

	/** 摆平:不斜、不在转 */
	level(){ this.tilt = 0; this.skew = 0; this.phi = this.psi - this.head; this.t = 1; }

	/** 每帧一次。q = 整场的朝向;held = 正锁着一颗(那时整颗球当一块硬的转,锁才转得到位)。松开、整场摆平以后,斜的那条轴慢慢回到人的左右方向 */
	step(q, held, dt){
		const free = !held && Math.abs(q.x) + Math.abs(q.z) < LEVEL;
		this.head = headingOf(q);
		if(free){
			if(this.loose){ this.skew = wrapPi(this.phi + this.head - this.psi); }
			this.skew = Math.abs(this.skew) < 1e-4 ? 0 : this.skew * Math.exp(-dt / SETTLE_S);
			this.phi = this.psi - this.head + this.skew;
		}
		this.loose = !free;
		if(this.t < 1){ this.t = Math.min(1, this.t + dt * 1000 / this.ms); }
	}

	/** 人看到的俯角(度):没斜过 = 他此刻真的从多高往下看 */
	pitch(eye){ return (this.tilt ? this.tilt + this.eps : eye.eps) * R2D; }
	/** 朝着人的那一面在哪个方位(弧度);turn = 已经绕竖轴转了多少 */
	facing(eye, turn){ return wrapPi((this.tilt ? this.psi : eye.psi) - this.head - turn); }

	/** 换个看法:从人此刻站的地方算起俯 pitch 度,朝人的那一面在方位 az(弧度)。返回该绕竖轴转多少 */
	look(eye, pitch, az){
		this.psi = eye.psi; this.eps = eye.eps;
		this.tilt = pitch * D2R - eye.eps;
		if(Math.abs(this.tilt) < 1e-4){ this.tilt = 0; }
		this.skew = 0; this.phi = this.psi - this.head;
		return wrapPi(this.psi - this.head - az);
	}

	/** 写出此刻的朝向。base = 哪头朝上(四元数) */
	write(out, turn, base = null){
		out.setFromAxisAngle(UP, turn);
		if(this.tilt){ out.premultiply(Q.setFromAxisAngle(AX.set(Math.cos(this.phi), 0, -Math.sin(this.phi)), this.tilt)); }
		if(base){ out.multiply(base); }
		if(this.t < 1){ out.multiply(Q.copy(this.rest).slerp(ID, smooth(this.t))); }
		return out;
	}

	/** 从 was 平滑转到 goal(都是这一层的朝向);半路再换也接得上 */
	fly(was, goal, ms = FLY_MS){ this.rest.copy(goal).invert().multiply(was); this.ms = ms; this.t = 0; }
}

// ---------- 浑天仪:俯角与经度全借桌面版自己的算法 ----------
// 替身引擎带一台自己的镜头:算出来的数落在替身上,平面那一页正看着的样子一点不动
function stunt(e, up = e.set.up, yaw = 0, pitch = 0){
	const cam = new Camera(), s = Object.create(e);
	Object.assign(s, { cam, set: { ...e.set, up }, halt(){}, changed(){} });
	Object.assign(cam, { base: s.baseOf(up), yaw, pitch }); cam.refresh();
	return s;
}
/** 一个固定看法 → { up 哪头朝上, yaw, pitch }(桌面版镜头的那两个角,度) */
export function presetOf(e, key){
	const p = SkyBallEngine.presets().find((x)=>x.key === key);
	if(!p || !e.now){ return null; }
	const s = stunt(e, p.up);
	s.flyPreset(key);
	return { up: p.up, yaw: s.cam.yaw, pitch: s.cam.pitch };
}
/** 把地平方向 v 转到面前(同桌面版 goTo):太靠顶、太靠底的留一点斜 */
export function aimOf(e, v){ const a = stunt(e).cam.aim(v); return { yaw: a.yaw, pitch: clamp(a.pitch, -80, 80) }; }
/** 拖杆上的「经度」↔ 镜头的 yaw(度):头顶朝上 = 方位,天极朝上 = 赤经,黄极朝上 = 黄经 */
export const lonOf = (e, yaw)=>(e.centreKey !== 'geo' ? norm360(180 - yaw) : stunt(e, e.set.up, yaw).longitude);
export function yawOf(e, lon){
	if(e.centreKey !== 'geo'){ return norm360(180 - lon); }
	const s = stunt(e); s.turn(lon); return s.cam.yaw;
}

const M = new THREE.Matrix4(), QB = new THREE.Quaternion(), QM = new THREE.Quaternion(), P1 = new THREE.Vector3();
/** 「哪头朝上」在物体坐标里是怎么转的(同桌面版 baseOf:黄极朝上时黄道不动、地平在转) */
export function uprightOf(e, up, out){
	const b = e.baseOf(up);
	M.set(b[0], b[2], -b[1], 0, b[6], b[8], -b[7], 0, -b[3], -b[5], b[4], 0, 0, 0, 0, 1);
	return out.setFromRotationMatrix(M);
}
/** 刚换竖轴的那一刻:只把那一头扶到正上方、不左右转,离 uprightOf 差几度的左右转(弧度) */
export function twistOf(upright){
	QB.copy(upright).invert(); P1.copy(UP).applyQuaternion(QB);
	QM.setFromUnitVectors(P1.normalize(), UP).multiply(QB);
	return wrapPi(2 * Math.atan2(QM.y, QM.w));
}

// ---------- 简洁画法 ----------
const PLAIN_KEY = { horizon: 'horizonAsc', pole: 'northPole', ecliptic: 'eclipticPole' };
export const VIEW_KEYS = ['tilt', 'flat', 'side', 'asc', 'horizon', 'pole', 'ecliptic', 'vernal'];
const presetsOfPlain = (a)=>(a && typeof a.getCameraPresets === 'function' && a.chartObj ? a.getCameraPresets() : {});
/** 简洁画法的一个看法 → 镜头在它那套场景里的经纬(度);这张盘给不出 = null */
export const plainPreset = (a, key)=>presetsOfPlain(a)[PLAIN_KEY[key] || key] || null;
/** 场景里的经度(度)→ 方位(弧度);反过来 */
export const azOfLon = (lon)=>wrapPi((lon + 90) * D2R);
export const lonOfAz = (az)=>norm360(az * R2D - 90);
// 拖杆上的「经度」是黄经(同桌面版);「天顶朝上」时整座仪器立着,镜头绕的不是黄道,照场景自己的经度走
const spun = (a)=>(a.chartOpt && a.chartOpt['天顶朝上'] ? 0 : (typeof a.groupRotationDeg === 'function' ? a.groupRotationDeg() : 0));
export const plainLon = (a, az)=>norm360(lonOfAz(az) - spun(a));
export const plainAz = (a, lon)=>azOfLon(lon + spun(a));
/** 场景里的一个方向(经纬,度)→ 半径 1 的球上那一点 */
export const plainDir = ({ lon, lat })=>{ const p = sph(lon, lat, 1); return [p.x, p.y, p.z]; };

// ---------- 名字 ----------
const NAMES = {
	tilt: ['斜看', 'Angled'], flat: ['平面盘', 'Flat chart'], side: ['侧看', 'From the side'], asc: ['上升点', 'Ascendant'], horizon: ['出生地地平', 'Birth horizon'],
	pole: ['北天极', 'Celestial pole'], ecliptic: ['黄道极', 'Ecliptic pole'], vernal: ['春分点', 'Vernal point'],
};
export const viewName = (key)=>L(...NAMES[key]);
/** 这一刻给得出哪几个:换了中心看的不是天球,只剩俯角那一根杆(桌面版也这样) */
export const viewsOf = ({ engine, plain, centre })=>{
	if(engine){ return centre === 'geo' && engine.now && typeof engine.flyPreset === 'function' ? VIEW_KEYS : []; }
	const has = presetsOfPlain(plain);
	return VIEW_KEYS.filter((k)=>has[PLAIN_KEY[k] || k] && (centre === 'geo' || ['tilt', 'flat', 'side'].includes(k)));
};
