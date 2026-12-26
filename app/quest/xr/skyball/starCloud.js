// 浑天仪(立体)· 恒星。一张点云一次画完,从亮到暗排好:画到几等只改「画前多少颗」。
// 大小、浓淡、色档照桌面版(components/astro3d/skyball/stars.js 的 starPoints)。
import * as THREE from 'three';
import { temperatureRgb, starTemperature } from '../../../components/planetarium/sky/catalog';
import { clamp } from '../../../components/planetarium/sky/vec';
import { HEAD, TAIL, paint, ORDER } from './glsl';
import { rgb } from './frames';

const BINS = 7;
export const BIN_COLORS = Array.from({ length: BINS }, (_, i)=>temperatureRgb(starTemperature(i / (BINS - 1) * 2 - 0.3)).map((x)=>0.35 + 0.65 * x));

const VS = `${HEAD}
layout(location=0) in vec3 position;
in vec3 a_tone;
in float a_mag;
uniform vec4 u_star;
uniform vec4 u_own;
uniform float u_most;
out vec4 v_ink;
out vec3 v_size;
void main(){
	vec3 p = u_frames[4] * position, w = worldOf(p * u_star.z);
	float front = sideOf(p, w), px = u_look.z * u_look.x;
	float r = max(0.55, 2.9 - a_mag * 0.48) * u_star.x * px;
	float a = mix(0.17, 1.0, front) * clamp(1.08 - a_mag * 0.12, 0.36, 1.0) * u_star.y;
	a *= smoothstep(u_most + 0.02, u_most - 0.25, a_mag);
	// 比一个像素还小的星:画满一个像素,按面积减淡,转头时才不闪
	float seen = max(r, 0.62);
	a = min(1.0, a) * min(1.0, r * r / (seen * seen) * 1.3);
	float glow = front > 0.5 && a_mag < 1.8 && u_own.w < 1.5 ? 3.2 + max(0.0, 1.2 - a_mag) * 1.4 : 0.0;
	float out_ = max(seen + 1.0, r * glow);
	v_ink = vec4(mix(a_tone, u_own.rgb, step(0.5, u_own.w)), a);
	v_size = vec3(out_, seen, glow > 0.0 ? min(0.7, 0.34 * u_star.y) : 0.0);
	gl_PointSize = out_ * 2.0;
	gl_Position = a < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : clipOf(w);
}`;
const FS = `${TAIL}
in vec4 v_ink;
in vec3 v_size;
void main(){
	float d = length(gl_PointCoord - 0.5) * 2.0 * v_size.x;
	float a = v_ink.a * clamp(v_size.y + 0.5 - d, 0.0, 1.0);
	float t = d / v_size.x;
	float g = v_size.z * v_ink.a * (t < 0.4 ? mix(1.0, 0.42, t / 0.4) : mix(0.42, 0.0, clamp((t - 0.4) / 0.6, 0.0, 1.0))) * 0.8;
	a = a + g * (1.0 - a);
	if(a < 0.004){ discard; }
	o = vec4(v_ink.rgb * a, a);
}`;

export class StarCloud{
	constructor(shared){
		this.u = { ...shared, u_star: { value: new THREE.Vector4(1, 1, 1, 0) }, u_own: { value: new THREE.Vector4(1, 1, 1, 0) }, u_most: { value: 5 } };
		this.material = paint(VS, FS, this.u);
		this.geometry = new THREE.BufferGeometry();
		this.mesh = new THREE.Points(this.geometry, this.material);
		this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.renderOrder = ORDER.star; this.mesh.visible = false;
		this.mags = null;
	}

	/** field = 桌面版的 StarField(places 给出此刻年代的方向)。星表到了建一次,过了几十年重抄位置 */
	fill(field, years){
		const d = field && field.catalog.tiers[0], pos = d ? field.places(years) : null;
		if(!pos || this.pos === pos){ return !!this.mags; }
		const n = d.count;
		if(this.tier !== d){
			this.tier = d;
			this.order = Uint32Array.from({ length: n }, (_, i)=>i).sort((a, b)=>d.mag[a] - d.mag[b]);
			this.mags = Float32Array.from(this.order, (i)=>d.mag[i]);
			const tone = new Float32Array(n * 3);
			this.order.forEach((i, k)=>tone.set(BIN_COLORS[field.bins[i]], k * 3));
			this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
			this.geometry.setAttribute('a_tone', new THREE.BufferAttribute(tone, 3));
			this.geometry.setAttribute('a_mag', new THREE.BufferAttribute(this.mags, 1));
		}
		const at = this.geometry.attributes.position, a = at.array;
		this.order.forEach((i, k)=>{ a[k * 3] = pos[i * 3]; a[k * 3 + 1] = pos[i * 3 + 1]; a[k * 3 + 2] = pos[i * 3 + 2]; });
		at.needsUpdate = true;
		this.pos = pos;
		return true;
	}

	/** 画到几等、多大、多亮、多远;pal.starOwn = 用户自选的星色 */
	style({ set, pal, inside, more = 0 }){
		const most = set.starLimit + more, u = this.u;
		u.u_star.value.set(set.starSize * (inside ? 1.16 : 1), set.starLight, inside ? 1 : clamp(set.starShell, 1, 1.35), 0);
		const c = rgb(pal.star);
		u.u_own.value.set(c[0], c[1], c[2], pal.dark ? (pal.starOwn ? 1 : 0) : 2);
		u.u_most.value = most;
		this.count = this.upTo(most);
		this.geometry.setDrawRange(0, this.count);
	}

	/** 亮到 mag 等的有多少颗(从亮到暗排着,二分) */
	upTo(mag){
		if(!this.mags){ return 0; }
		let lo = 0, hi = this.mags.length;
		while(lo < hi){ const m = (lo + hi) >> 1; if(this.mags[m] <= mag){ lo = m + 1; } else { hi = m; } }
		return lo;
	}

	dispose(){ this.geometry.dispose(); this.material.dispose(); }
}
