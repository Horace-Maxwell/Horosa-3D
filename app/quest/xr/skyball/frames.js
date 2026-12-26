// 浑天仪(立体)· 坐标系。物体坐标 = 一颗半径 1 的球:x 东、y 上、z 南(与头显世界同向),整颗球再由 threeXR 摆位、放大。
// 桌面版每一刻给出的是「某坐标系 → 地平(东、北、天顶)」的矩阵(9 个数、行优先);几何一律存在自己的坐标系里,
// 换时刻只换这几个矩阵,线、星、字都不必重算。
import { apply, applyT, mul, rotZ, fromSpherical } from '../../../components/planetarium/sky/vec';
import { geoToHor } from '../../../components/astro3d/skyball/earth';

// 坐标系编号(着色器里按它取矩阵):地平、当日赤道、盘上黄道(恒星黄道的偏移已并入)、回归黄道、J2000、银道、换中心看的黄道盘、地理经纬、
// 日行迹(赤道,另绕天极转过几度:日子每过一天,整条日行迹在星空里跟着太阳东移近一度)
export const FRAME = { hor: 0, eq: 1, ecl: 2, trop: 3, sky: 4, gal: 5, disc: 6, land: 7, loop: 8 };
export const FRAMES = 9;

// 地平(东、北、天顶)↔ 物体坐标
export const toObject = (h)=>[h[0], h[2], -h[1]];
export const fromObject = (p)=>[p[0], -p[2], p[1]];

const IDENTITY = [1, 0, 0, 0, 1, 0, 0, 0, 1];
// 行优先的「→ 地平」矩阵 → 着色器要的列优先「→ 物体坐标」,写进 out 的第 i 个
function put(out, i, m){
	const k = i * 9;
	for(let c = 0; c < 3; c += 1){ out[k + c * 3] = m[c]; out[k + c * 3 + 1] = m[6 + c]; out[k + c * 3 + 2] = -m[3 + c]; }
}

/** 这一刻各坐标系到地平的矩阵(行优先);now = ChartSky.moment 的结果,loop = 日行迹转过几度 */
export function matricesOf(now, loop = 0){
	return [IDENTITY, now.eqToHor, now.shift ? mul(now.eclToHor, rotZ(-now.shift)) : now.eclToHor, now.eclToHor, now.j2000ToHor, now.galToHor, IDENTITY, geoToHor(now), loop ? mul(now.eqToHor, rotZ(-loop)) : now.eqToHor];
}

export class Frames{
	constructor(){
		this.list = Array.from({ length: FRAMES }, ()=>IDENTITY);
		this.data = new Float32Array(FRAMES * 9);
		this.set(null);
	}

	set(now, loop = 0){
		if(now){ this.list = matricesOf(now, loop); }
		this.list.forEach((m, i)=>put(this.data, i, m));
		return this;
	}

	/** 某坐标系里的一点 → 物体坐标 */
	at(frame, v){ return toObject(apply(this.list[frame], v)); }

	/** 物体坐标 → 某坐标系 */
	back(frame, p){ return applyT(this.list[frame], fromObject(p)); }
}

export const onSphere = (lon, lat, r = 1)=>{ const v = fromSpherical(lon, lat); return r === 1 ? v : [v[0] * r, v[1] * r, v[2] * r]; };
// 方位(自正北顺时针)、高度 → 地平向量
export const onHorizon = (az, alt, r = 1)=>{ const a = az * Math.PI / 180, h = alt * Math.PI / 180, c = Math.cos(h) * r; return [Math.sin(a) * c, Math.cos(a) * c, Math.sin(h) * r]; };

export const rgb = (hex)=>{ const n = parseInt(`${hex || '#ffffff'}`.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
// 配色表里有几支写成「r, g, b」
export const triple = (s)=>`${s || '255, 255, 255'}`.split(',').map((x)=>Number(x) / 255);
