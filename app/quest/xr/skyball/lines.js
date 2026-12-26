// 浑天仪(立体)· 线。所有的线、刻度、网、连线都是同一种东西:天球上的一小段,带自己的坐标系编号。
// 合成一批一次画完;换时刻只换矩阵,一段也不用重写。粗细按桌面像素给,换成角度画,放大镜里不会糊成粗条。
import * as THREE from 'three';
import { HEAD, TAIL, paint, meshOf } from './glsl';

export const STRIDE = 16;
const PX = 0.0028;                 // 桌面上一像素约合半径的千分之二点八:虚线的长短照它换算

/** 攒线段:每段 16 个数 = 起点、粗细、终点、虚线一节多长、颜色、坐标系、近侧浓、远侧浓、离线头多远、实的占几成 */
export class LineBag{
	constructor(){ this.f = []; }

	get count(){ return this.f.length / STRIDE; }

	seg(frame, a, b, tone, width, near, far, period = 0, start = 0, duty = 1){
		this.f.push(a[0], a[1], a[2], width, b[0], b[1], b[2], period, tone[0], tone[1], tone[2], frame, near, far, start, duty);
	}

	/** 折线。pts = [[x, y, z], …];dash = [实, 空](桌面像素) */
	curve(frame, pts, tone, width, near, far, dash){
		const period = dash ? (dash[0] + dash[1]) * PX : 0, duty = dash ? dash[0] / (dash[0] + dash[1]) : 1;
		let run = 0;
		for(let i = 1; i < pts.length; i += 1){
			const a = pts[i - 1], b = pts[i];
			this.seg(frame, a, b, tone, width, near, far, period, run, duty);
			run += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
		}
	}

	done(){ return Float32Array.from(this.f); }
}

const VS = `${HEAD}
layout(location=0) in vec4 a_a;
layout(location=1) in vec4 a_b;
layout(location=2) in vec4 a_tone;
layout(location=3) in vec4 a_ink;
uniform float u_fade;
out vec3 v_color;
out vec4 v_edge;
out vec3 v_dash;
void main(){
	mat3 F = u_frames[int(a_tone.w + 0.5)];
	vec3 pa = F * a_a.xyz, pb = F * a_b.xyz;
	vec3 A = worldOf(pa), B = worldOf(pb);
	float e = float(gl_VertexID & 1), s = float((gl_VertexID >> 1) & 1) * 2.0 - 1.0;
	vec3 P = mix(A, B, e), p = mix(pa, pb, e);
	vec3 eye = cameraPosition - P;
	float far = max(length(eye), 1e-4);
	eye /= far;
	vec3 along = B - A;
	vec3 n = cross(along, eye);
	n = normalize(length(n) < 1e-9 ? vec3(0.0, 1.0, 0.0) : n);
	float px = 1.0 / u_look.z;
	float want = 0.5 * a_a.w * u_look.x, half_ = max(want, 0.55 * px), ext = half_ + px;
	float side = dot(p, p) < 1e-6 ? 1.0 : (a_ink.x == a_ink.y ? 1.0 : sideOf(p, P));
	float a = mix(a_ink.y, a_ink.x, side) * min(1.0, 0.35 + 0.65 * want / half_) * u_fade;
	a *= mix(1.0, smoothstep(0.35, 1.1, far), u_look.y);
	v_color = a_tone.rgb;
	v_edge = vec4(s * ext / px, half_ / px, a, 0.0);
	v_dash = vec3(a_b.w > 0.0 ? (a_ink.z + e * length(a_b.xyz - a_a.xyz)) / a_b.w : -1.0, a_ink.w, 0.0);
	gl_Position = a <= 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : clipOf(P + n * (s * ext * far));
}`;
const FS = `${TAIL}
in vec3 v_color;
in vec4 v_edge;
in vec3 v_dash;
void main(){
	float a = v_edge.z * clamp(v_edge.y + 0.5 - abs(v_edge.x), 0.0, 1.0);
	if(v_dash.x >= 0.0){
		float t = fract(v_dash.x), w = fwidth(v_dash.x);
		a *= clamp((v_dash.y - t) / w + 0.5, 0.0, 1.0) + clamp((t - 1.0) / w + 0.5, 0.0, 1.0);
	}
	if(a < 0.004){ discard; }
	o = vec4(v_color * a, a);
}`;

/** 一批线。chunks 一层一块,只在开关图层、换色、换盘时重拼;dynamic = 每一刻都重写的那一批 */
export class LineBatch{
	constructor(shared, order, { max = 256, depthTest = true } = {}){
		this.chunks = new Map();
		this.max = max;
		this.u = { ...shared, u_fade: { value: 1 } };
		this.material = paint(VS, FS, this.u, { side: THREE.DoubleSide, depthTest });
		this.geometry = this.makeGeometry(max);
		this.mesh = meshOf(this.geometry, this.material, order);
		this.count = 0;
	}

	makeGeometry(max){
		const g = new THREE.InstancedBufferGeometry();
		g.setIndex([0, 1, 2, 2, 1, 3]);
		this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(max * STRIDE), STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
		['a_a', 'a_b', 'a_tone', 'a_ink'].forEach((k, i)=>g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
		g.instanceCount = 0;
		return g;
	}

	/** 换一块;data = null 去掉这一块。改完要 commit */
	put(key, data){
		const had = this.chunks.get(key);
		if(!data || !data.length){ if(had){ this.chunks.delete(key); this.dirty = true; } return; }
		if(had !== data){ this.chunks.set(key, data); this.dirty = true; }
	}

	commit(){
		if(!this.dirty){ return; }
		this.dirty = false;
		let n = 0;
		this.chunks.forEach((c)=>{ n += c.length / STRIDE; });
		this.room(n);
		let at = 0;
		this.chunks.forEach((c)=>{ this.buffer.array.set(c, at); at += c.length; });
		this.sent(n);
	}

	/** 整批重写(每一刻都变的那几样):直接从攒好的数组抄进去 */
	write(bag){
		const n = bag.count;
		this.room(n);
		const a = this.buffer.array, f = bag.f;
		for(let i = 0; i < f.length; i += 1){ a[i] = f[i]; }
		this.sent(n);
	}

	room(n){
		if(n <= this.max){ return; }
		this.max = Math.ceil(n * 1.3);
		const old = this.geometry;
		this.geometry = this.makeGeometry(this.max);
		this.mesh.geometry = this.geometry;
		old.dispose();
	}

	sent(n){
		this.count = n;
		this.geometry.instanceCount = n;
		this.mesh.visible = n > 0;
		this.buffer.clearUpdateRanges();
		if(n){ this.buffer.addUpdateRange(0, n * STRIDE); this.buffer.needsUpdate = true; }
	}

	dispose(){ this.geometry.dispose(); this.material.dispose(); }
}
