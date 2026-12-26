// 浑天仪(立体)· 星体与记号。
// 星体:一张方片里按视线与球求交画出一颗真的圆珠 —— 两只眼各算各的,看着就是立体的,轮廓也不起棱;月亮按日月夹角亮一边,土星带环。
// 虚点与希腊点:一粒小八面体。光晕:星体后面一团柔光。记号:小圆点、圆圈、十字、虚线圈,都是朝着人的小片。
import * as THREE from 'three';
import { HEAD, TAIL, paint, meshOf, ORDER } from './glsl';

const BEADS = 72, MARKS = 48, FIXED = 400;      // 先留这么多格;不够就换一块大的(星云星团有三百多个),绝不悄悄丢掉几个
export const BEAD = { ball: 0, moon: 1, saturn: 2, sun: 3, dot: 4, glow: 5 };
export const MARK = { dot: 0, ring: 1, cross: 2, dashed: 3, diamond: 4 };

const NAMES = ['a_at', 'a_tone', 'a_more'], STRIDE = NAMES.length * 4;
const attach = (g, buffer)=>NAMES.forEach((k, i)=>g.setAttribute(k, new THREE.InterleavedBufferAttribute(buffer, 4, i * 4)));
const sharing = (buffer)=>{ const g = new THREE.InstancedBufferGeometry(); g.setIndex([0, 1, 2, 2, 1, 3]); attach(g, buffer); g.instanceCount = 0; return g; };
const instanced = (max, base)=>{
	const g = new THREE.InstancedBufferGeometry(), buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(max * STRIDE), STRIDE, 1).setUsage(THREE.DynamicDrawUsage);
	if(base){ g.setAttribute('position', base.attributes.position); g.setAttribute('a_n', base.attributes.normal); if(base.index){ g.setIndex(base.index); } } else { g.setIndex([0, 1, 2, 2, 1, 3]); }
	attach(g, buffer);
	g.instanceCount = 0;
	return { g, buffer, max, base };
};
// 要写 n 个,放不下就换一块大的。返回换了没有
const fit = (part, mesh, n)=>{ if(n <= part.max){ return false; } const old = part.g; Object.assign(part, instanced(Math.ceil(n * 1.3), part.base)); mesh.geometry = part.g; old.dispose(); return true; };
const send = (part, mesh, n)=>{ part.g.instanceCount = n; mesh.visible = n > 0; part.buffer.clearUpdateRanges(); if(n){ part.buffer.addUpdateRange(0, n * STRIDE); part.buffer.needsUpdate = true; } };

// 珠子的中心、半径与朝向。a_at = (物体坐标, 半径),a_tone = (颜色, 种类),a_more = (淡几成, 日月夹角的余弦, 正弦, 光晕多大)
const PLACE = `layout(location=0) in vec4 a_at;
layout(location=1) in vec4 a_tone;
layout(location=2) in vec4 a_more;
uniform float u_size;
uniform vec3 u_sunAt;
uniform float u_sunGlow, u_dim;`;

const BEAD_VS = `${HEAD}
${PLACE}
out vec3 v_ray, v_tone, v_light;
out vec4 v_ball, v_look;
void main(){
	vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
	float unit = length(modelMatrix[0].xyz), r = a_at.w * u_size * unit;
	vec3 C = worldOf(a_at.xyz), eye = cameraPosition - C;
	float far = length(eye);
	vec3 V = eye / far, X = normalize(cross(abs(V.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), V)), Y = cross(V, X);
	float wide = abs(a_tone.w - 2.0) < 0.5 ? 2.3 : 1.0;
	// 近看时轮廓比半径大一点:视线与球相切的地方在球心前面
	float grow = far / sqrt(max(far * far - r * r, far * far * 0.02));
	vec3 P = C + (X * q.x + Y * q.y) * (r * wide * grow + 1.5 * far / u_look.z);
	v_ray = P - cameraPosition;
	v_ball = vec4(-eye, r);
	v_tone = a_tone.rgb;
	// 背面、地平下的只压暗,不透明:星体是实心的,透出后面的线就不像珠子了
	v_look = vec4(a_tone.w, 1.0, abs(a_tone.w - 4.0) < 0.5 ? 1.0 : a_more.x * mix(0.66, 1.0, sideOf(a_at.xyz, C)), 0.0);
	// 亮边朝着太阳那一侧,亮多少照从地球看过去的夹角:从外面看也和天上一致
	vec3 S = worldOf(u_sunAt) - C, side = S - V * dot(S, V);
	v_light = normalize(V * -a_more.y + (length(side) < 1e-4 ? X : normalize(side)) * a_more.z);
	gl_Position = a_more.x <= 0.0 || a_tone.w > 4.5 ? vec4(2.0, 2.0, 2.0, 1.0) : clipOf(P);
}`;
const BEAD_FS = `${TAIL}
uniform vec3 u_deep;
in vec3 v_ray, v_tone, v_light;
in vec4 v_ball, v_look;
void main(){
	vec3 d = normalize(v_ray), C = v_ball.xyz;
	float r = v_ball.w, b = dot(C, d), miss = sqrt(max(0.0, dot(C, C) - b * b)), w = max(fwidth(miss), 1e-6);
	float cover = clamp((r - miss) / w + 0.5, 0.0, 1.0);
	float s = sqrt(max(0.0, r * r - miss * miss));
	vec3 at = d * (b - s) - C, N = normalize(at), V = -d, L = normalize(vec3(-0.38, 0.80, 0.0) + V * 0.75);
	vec3 c = v_tone;
	if(v_look.x > 2.5 && v_look.x < 3.5){
		float face = max(0.0, dot(N, V));
		c = mix(v_tone * vec3(1.0, 0.70, 0.38), mix(v_tone, vec3(1.0, 0.98, 0.88), 0.5), pow(face, 0.7));
	}else{
		float lit = dot(N, L), rim = pow(1.0 - max(0.0, dot(N, V)), 3.0);
		c = v_tone * (0.52 + 0.56 * smoothstep(-0.55, 0.9, lit)) + vec3(1.0, 0.98, 0.94) * pow(max(0.0, dot(reflect(d, N), L)), 22.0) * 0.55 + v_tone * rim * 0.28;
		if(v_look.x > 0.5 && v_look.x < 1.5){ c = mix(vec3(0.055, 0.075, 0.13), v_tone * (0.82 + 0.18 * dot(N, V)), smoothstep(-0.09, 0.13, dot(N, v_light))); }
		if(v_look.x > 3.5){ c = mix(v_tone, vec3(0.08, 0.14, 0.23), smoothstep(0.62, 0.72, miss / r)); }
	}
	c = mix(u_deep, min(c, vec3(1.0)), v_look.z);
	vec4 c4 = vec4(c * cover, cover);
	if(abs(v_look.x - 2.0) < 0.5){
		// 土星环:平面与视线求交,前半圈盖在球上、后半圈被球挡住
		vec3 up = normalize(vec3(0.34, 0.88, 0.32));
		float k = dot(d, up), t = abs(k) < 1e-4 ? -1.0 : dot(C, up) / k;
		vec3 h = d * t - C;
		float q = length(h) / r, e = max(fwidth(q), 1e-5);
		float ring = t > 0.0 ? clamp((q - 1.32) / e + 0.5, 0.0, 1.0) * clamp((2.18 - q) / e + 0.5, 0.0, 1.0) * (1.0 - 0.8 * smoothstep(0.03 + e, 0.0, abs(q - 1.86))) * 0.9 : 0.0;
		if(cover > 0.5 && t > b - s){ ring = 0.0; }
		vec3 g = mix(v_tone, vec3(1.0, 0.96, 0.86), 0.35) * (0.72 + 0.28 * smoothstep(1.3, 1.8, q));
		c4 = vec4(mix(u_deep, g, v_look.z) * ring, ring) + c4 * (1.0 - ring);
	}
	c4 *= v_look.y;
	if(c4.a < 0.02){ discard; }
	o = c4;
}`;

const HALO_VS = `${HEAD}
${PLACE}
out vec2 v_q;
out vec4 v_ink;
void main(){
	v_q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
	float unit = length(modelMatrix[0].xyz), r = a_at.w * u_size * unit * abs(a_more.w);
	vec3 C = worldOf(a_at.xyz), eye = cameraPosition - C, V = normalize(eye);
	vec3 X = normalize(cross(abs(V.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), V)), Y = cross(V, X);
	float a = a_more.x * (abs(a_tone.w - 3.0) < 0.5 || a_tone.w > 4.5 ? u_sunGlow : 0.40) * mix(0.45, 1.0, sideOf(a_at.xyz, C)) * u_dim;
	v_ink = vec4(a_tone.rgb, a);
	gl_Position = a <= 0.0 || a_more.w == 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : clipOf(C - V * r * 0.1 + (X * v_q.x + Y * v_q.y) * r);
}`;
const HALO_FS = `${TAIL}
uniform float u_glow;
in vec2 v_q;
in vec4 v_ink;
void main(){
	float t = length(v_q);
	float g = t < 0.22 ? mix(0.95, 0.5, t / 0.22) : (t < 0.55 ? mix(0.5, 0.13, (t - 0.22) / 0.33) : mix(0.13, 0.0, clamp((t - 0.55) / 0.45, 0.0, 1.0)));
	g *= v_ink.a;
	if(g < 0.004){ discard; }
	o = vec4(v_ink.rgb * g, g * u_glow);
}`;

const GEM_VS = `${HEAD}
layout(location=0) in vec3 position;
layout(location=1) in vec3 a_n;
layout(location=2) in vec4 a_at;
layout(location=3) in vec4 a_tone;
layout(location=4) in vec4 a_more;
uniform float u_size;
out vec3 v_normal, v_eye;
out vec4 v_ink;
void main(){
	vec3 w = worldOf(a_at.xyz + position * a_at.w * u_size);
	v_normal = mat3(modelMatrix) * a_n;
	v_eye = cameraPosition - w;
	v_ink = vec4(a_tone.rgb, a_more.x * mix(0.5, 1.0, sideOf(a_at.xyz, worldOf(a_at.xyz))));
	gl_Position = a_more.x <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : clipOf(w);
}`;
const GEM_FS = `${TAIL}
in vec3 v_normal, v_eye;
in vec4 v_ink;
void main(){
	vec3 N = normalize(v_normal), V = normalize(v_eye), R = reflect(-V, N);
	float k = 0.42 + 0.42 * max(0.0, dot(N, normalize(vec3(-0.4, 0.8, 0.45)))) + 0.30 * pow(max(0.0, dot(R, normalize(vec3(-0.4, 0.8, 0.45)))), 6.0) + 0.22 * pow(1.0 - max(0.0, dot(N, V)), 2.0);
	o = vec4(min(v_ink.rgb * k + vec3(0.10) * k * k, vec3(1.0)) * v_ink.a, v_ink.a);
}`;

const MARK_VS = `${HEAD}
layout(location=0) in vec4 a_at;
layout(location=1) in vec4 a_tone;
layout(location=2) in vec4 a_more;
out vec2 v_q;
out vec4 v_ink;
out vec3 v_shape;
void main(){
	vec3 p = u_frames[int(a_at.w + 0.5)] * a_at.xyz, w = worldOf(p), eye = cameraPosition - w;
	float far = length(eye);
	vec3 V = eye / far, X = normalize(cross(abs(V.y) > 0.99 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), V)), Y = cross(V, X);
	v_q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
	float side = a_more.y == a_more.z ? 1.0 : sideOf(p, w), a = mix(a_more.z, a_more.y, side);
	// 画多大:正数 = 桌面像素,负数 = 半径的几成(随球一起放大)
	float px = 1.0 / u_look.z, r = a_more.x < 0.0 ? -a_more.x * length(modelMatrix[0].xyz) / far : a_more.x * u_look.x, ext = max(r, 1.2 * px) + a_more.w * 0.5 * u_look.x + px;
	v_q *= ext / px;
	v_ink = vec4(a_tone.rgb, a);
	v_shape = vec3(a_tone.w, max(r, 1.2 * px) / px, max(a_more.w * u_look.x / px, 1.1));
	gl_Position = a <= 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : clipOf(w + V * far * 0.004 + (X * v_q.x + Y * v_q.y) * px * far);
}`;
const MARK_FS = `${TAIL}
in vec2 v_q;
in vec4 v_ink;
in vec3 v_shape;
void main(){
	float d = length(v_q), h = v_shape.z * 0.5, a;
	if(v_shape.x < 0.5){ a = clamp(v_shape.y + 0.5 - d, 0.0, 1.0); }
	else if(v_shape.x < 1.5 || (v_shape.x > 2.5 && v_shape.x < 3.5)){
		a = clamp(h + 0.5 - abs(d - v_shape.y), 0.0, 1.0);
		if(v_shape.x > 2.5){ a *= step(0.5, fract(atan(v_q.y, v_q.x) * 3.18309886)); a = max(a, clamp(v_shape.y + 0.5 - d, 0.0, 1.0) * 0.14); }
	}
	else if(v_shape.x < 2.5){ vec2 q = abs(v_q); a = clamp(h + 0.5 - min(q.x, q.y), 0.0, 1.0) * clamp(v_shape.y + 0.5 - max(q.x, q.y), 0.0, 1.0); }
	else { a = clamp(h + 0.5 - abs(abs(v_q.x) + abs(v_q.y) - v_shape.y), 0.0, 1.0); }
	a *= v_ink.a;
	if(a < 0.004){ discard; }
	o = vec4(v_ink.rgb * a, a);
}`;

// 记号写进一批里
const stamp = (part, mesh, list)=>{
	const n = list.length;
	fit(part, mesh, n);
	const a = part.buffer.array;
	for(let i = 0; i < n; i += 1){
		const s = list[i], k = i * STRIDE;
		a[k] = s.at[0]; a[k + 1] = s.at[1]; a[k + 2] = s.at[2]; a[k + 3] = s.frame; a[k + 4] = s.tone[0]; a[k + 5] = s.tone[1]; a[k + 6] = s.tone[2]; a[k + 7] = s.shape;
		a[k + 8] = s.size; a[k + 9] = s.near; a[k + 10] = s.far; a[k + 11] = s.width || 1.2;
	}
	send(part, mesh, n);
};

export class Beads{
	constructor(shared){
		const v = (x)=>({ value: x });
		this.u = { ...shared, u_size: v(1), u_sunAt: v(new THREE.Vector3(1, 0, 0)), u_glow: v(0.35), u_sunGlow: v(0.66), u_dim: v(1), u_deep: v(new THREE.Color(0.05, 0.07, 0.13)) };
		this.balls = instanced(BEADS); this.gems = instanced(BEADS, this.octa = new THREE.OctahedronGeometry(1, 0)); this.spots = instanced(MARKS); this.still = instanced(FIXED);
		// 光晕与珠子用同一份数据
		this.glow = sharing(this.balls.buffer);
		this.mats = [paint(BEAD_VS, BEAD_FS, this.u, { depthWrite: true, side: THREE.DoubleSide }), paint(GEM_VS, GEM_FS, this.u, { depthWrite: true }), paint(HALO_VS, HALO_FS, this.u, { side: THREE.DoubleSide }), paint(MARK_VS, MARK_FS, this.u, { side: THREE.DoubleSide }), paint(MARK_VS, MARK_FS, this.u, { side: THREE.DoubleSide })];
		this.ball = meshOf(this.balls.g, this.mats[0], ORDER.bead); this.gem = meshOf(this.gems.g, this.mats[1], ORDER.gem); this.halo = meshOf(this.glow, this.mats[2], ORDER.halo); this.mark = meshOf(this.spots.g, this.mats[3], ORDER.mark);
		this.fixed = meshOf(this.still.g, this.mats[4], ORDER.mark - 1); this.fixed.visible = false;      // 静止的在下、选中圈在上
		this.meshes = [this.ball, this.gem, this.halo, this.mark, this.fixed];
	}

	/** 从头写一遍这一刻的星体。每颗 { at(物体坐标), r, tone, kind, alpha, elong(日月夹角,度), halo } */
	write(balls, gems){
		const put = (a, i, b)=>{
			const k = i * STRIDE, e = (b.elong || 0) * Math.PI / 180;
			a[k] = b.at[0]; a[k + 1] = b.at[1]; a[k + 2] = b.at[2]; a[k + 3] = b.r; a[k + 4] = b.tone[0]; a[k + 5] = b.tone[1]; a[k + 6] = b.tone[2]; a[k + 7] = b.kind || 0;
			a[k + 8] = b.alpha; a[k + 9] = Math.cos(e); a[k + 10] = Math.sin(e); a[k + 11] = b.halo || 0;
		};
		const n = balls.length, m = gems.length;
		if(fit(this.balls, this.ball, n)){
			// 光晕那块几何跟着换:旧的那份数据已经不更新了
			const old = this.glow; this.glow = sharing(this.balls.buffer); this.halo.geometry = this.glow; old.dispose();
		}
		fit(this.gems, this.gem, m);
		for(let i = 0; i < n; i += 1){ put(this.balls.buffer.array, i, balls[i]); }
		for(let i = 0; i < m; i += 1){ put(this.gems.buffer.array, i, gems[i]); }
		send(this.balls, this.ball, n); send(this.gems, this.gem, m);
		this.glow.instanceCount = n; this.halo.visible = n > 0;
	}

	/** 跟着时刻走的记号,每一步都重写。每个 { frame, at, shape, size(桌面像素;负 = 半径几成), width, tone, near, far } */
	marks(list){ stamp(this.spots, this.mark, list); }

	/** 静止的记号(星云星团、距星、极 …):各在自己的坐标系里跟着矩阵走,画面重做时才写一遍 */
	settle(list){ stamp(this.still, this.fixed, list); }

	dispose(){ [this.balls.g, this.gems.g, this.spots.g, this.still.g, this.glow, this.octa].forEach((g)=>g.dispose()); this.mats.forEach((m)=>m.dispose()); }
}
