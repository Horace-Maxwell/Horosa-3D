// 自己往天上添的记号:一批带柔光的线(createStrands)、一批正对着人的点与圈(createMarks),各自一次画完。
// 描星宿、行星走过的路、流星雨的辐射点都用它们。粗细与大小按「格」算(一格 0.1 度,与天文馆的线、星点同一把尺子),
// 放大镜里跟着换算,不会变成一根粗棍;折射、转动、从外面看时落在球面上,都与天空同一段投影(sky/glsl.js 的 PROJECT)。
import * as THREE from 'three';
import { PROJECT } from './sky/glsl';
import { compileAhead } from './sky/compileAhead';
import { angleBetween, unit, add, scale } from '../../components/planetarium/sky/vec';

export { compileAhead };
export const KIND = { dot: 0, ring: 1, station: 2, radiant: 3, beacon: 4 };

const STRAND_VS = `precision highp float;
layout(location=0) in vec3 a_a;
layout(location=1) in vec3 a_b;
layout(location=2) in vec4 a_ink;
layout(location=3) in vec4 a_look;
uniform vec2 u_res;
uniform float u_dpr;
out vec4 v_ink;
out vec4 v_edge;
${PROJECT}
void main(){
	vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
	vec4 A = project(a_a);
	float da = g_depth;
	vec4 B = project(a_b);
	float db = g_depth;
	vec2 pa = A.xy * u_res * 0.5, pb = B.xy * u_res * 0.5, d = pb - pa;
	float L = length(d);
	if(A.z < 0.0 || B.z < 0.0 || L < 1e-4 || L > u_res.x * 3.0 || a_ink.a <= 0.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
	d /= L;
	float w = a_look.x * u_dpr * 0.5, h = w + 1.0 + a_look.y * u_dpr;
	v_edge = vec4((q.y * 2.0 - 1.0) * h, w, max(a_look.y * u_dpr, 0.01), mix(a_look.z, a_look.w, q.x));
	v_ink = vec4(a_ink.rgb, a_ink.a * min(A.w, B.w));
	vec2 p = mix(pa, pb, q.x) + vec2(-d.y, d.x) * v_edge.x;
	gl_Position = vec4(p / (u_res * 0.5), mix(da, db, q.x), 1.0);
}`;
// 实心的芯 + 往外淡掉的柔光。u_flow = (此刻, 走多快, 多亮, 隔多远一个):一点光顺着线走,看得出往哪边去
const STRAND_FS = `precision highp float;
in vec4 v_ink;
in vec4 v_edge;
uniform vec4 u_flow;
uniform float u_fade;
out vec4 o;
void main(){
	float off = abs(v_edge.x), core = clamp(v_edge.y + 0.5 - off, 0.0, 1.0) * min(1.0, v_edge.y * 2.0 + 0.2);
	float far = clamp(1.0 - (off - v_edge.y) / v_edge.z, 0.0, 1.0), halo = far * far * far * 0.34 * (1.0 - core);
	float at = fract((v_edge.w - u_flow.x * u_flow.y) / u_flow.w + 0.5) - 0.5;
	float glint = u_flow.z * exp(-at * at * 260.0);
	float a = (core + halo) * v_ink.a * u_fade;
	vec3 c = mix(v_ink.rgb, vec3(1.0), clamp(glint * 0.6, 0.0, 0.85) * core) * (1.0 + glint);
	o = vec4(c * a, a * 0.35);
}`;
const MARK_VS = `precision highp float;
layout(location=0) in vec3 a_dir;
layout(location=1) in vec4 a_ink;
layout(location=2) in vec3 a_look;
uniform vec2 u_res;
uniform float u_dpr;
out vec4 v_ink;
out vec2 v_q;
out vec3 v_look;
${PROJECT}
void main(){
	vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
	vec4 p = project(a_dir);
	float r = a_look.x * u_dpr + 1.0;
	v_q = q * r;
	v_look = vec3(a_look.x * u_dpr, a_look.y, a_look.z);
	v_ink = vec4(a_ink.rgb, a_ink.a * p.w);
	gl_Position = p.z < 0.0 || a_ink.a <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.xy + q * r * 2.0 / u_res, g_depth, 1.0);
}`;
// 五种样子:0 亮点带柔光 1 圈 2 圈里一点 3 辐射点(圈与八道往外的短线) 4 一圈圈往外荡(该点哪一颗)
const MARK_FS = `precision highp float;
in vec4 v_ink;
in vec2 v_q;
in vec3 v_look;
uniform float u_time;
uniform float u_fade;
out vec4 o;
float band(float r, float at, float half_){ return clamp(half_ + 0.5 - abs(r - at), 0.0, 1.0); }
void main(){
	float R = v_look.x, r = length(v_q), t = r / R, a = 0.0, white = 0.0;
	int kind = int(v_look.y + 0.5);
	if(kind == 0){
		float core = 1.0 - smoothstep(R * 0.30 - 0.6, R * 0.30 + 0.6, r);
		float g = clamp(1.0 - t, 0.0, 1.0);
		a = core + g * g * g * 0.55 * (1.0 - core);
		white = core * 0.45;
	}else if(kind == 1){
		a = band(r, R * 0.86, max(R * 0.05, 0.7));
	}else if(kind == 2){
		float core = 1.0 - smoothstep(R * 0.26 - 0.6, R * 0.26 + 0.6, r);
		a = max(core, band(r, R * 0.62, max(R * 0.045, 0.7)) * 0.85) + pow(clamp(1.0 - t, 0.0, 1.0), 3.0) * 0.3 * (1.0 - core);
		white = core * 0.4;
	}else if(kind == 3){
		float turn = atan(v_q.y, v_q.x) / 6.2831853 * 8.0, ray = abs(fract(turn) - 0.5) / 8.0 * 6.2831853 * r;
		float reach = fract(u_time * 0.35);
		float beam = clamp(max(R * 0.018, 0.6) + 0.5 - ray, 0.0, 1.0) * smoothstep(0.44, 0.52, t) * (1.0 - smoothstep(0.80, 1.0, t));
		a = band(r, R * 0.30, max(R * 0.02, 0.6)) + beam * (0.45 + 0.55 * exp(-pow((t - 0.44 - reach * 0.6) * 7.0, 2.0)));
	}else{
		float w = fract(u_time * 0.8 + v_look.z);
		float core = 1.0 - smoothstep(R * 0.17 - 0.6, R * 0.17 + 0.6, r);
		a = core + band(r, R * (0.24 + 0.70 * w), max(R * 0.035, 0.7)) * (1.0 - w) * 0.95 + pow(clamp(1.0 - t, 0.0, 1.0), 3.0) * 0.45 * (1.0 - core);
		white = core * 0.6;
	}
	a = clamp(a, 0.0, 1.0) * v_ink.a * u_fade;
	if(a < 0.003){ discard; }
	o = vec4(mix(v_ink.rgb, vec3(1.0), white) * a, a * 0.35);
}`;

// 参考系:'j2000'(跟着天转、带折射)或 'horizon'(地平方向,不折)
function frameUniforms(stage, frame){
	return frame === 'horizon' ? { u_enu: { value: new THREE.Matrix3() }, u_proj: { value: new THREE.Vector4(1, 1, 0, 0) } } : { u_enu: stage.sky.u_enu, u_proj: stage.sky.u_proj };
}
function batch(stage, vs, fs, sizes, { frame, order, over, uniforms }){
	const geo = new THREE.InstancedBufferGeometry();
	geo.setIndex([0, 1, 2, 2, 1, 3]);
	geo.instanceCount = 0;
	const fade = { value: 1 };
	const mat = stage.glaze(vs, fs, { ...stage.view, ...frameUniforms(stage, frame), u_fade: fade, ...uniforms }, { depthTest: !over });
	const mesh = stage.mesh(geo, mat, order);
	mesh.visible = false;
	let room = 0;
	let count = 0;
	let on = true;
	const names = Object.keys(sizes);
	const grow = (n)=>{
		if(n <= room){ return; }
		const size = Math.max(16, Math.ceil(n * 1.5));
		if(room){ geo.dispose(); }      // 要换更大的数组:旧的显卡缓冲趁还挂着时放掉(换上新的就找不着它了)
		names.forEach((k)=>{
			const [step, Type] = sizes[k];
			const was = geo.attributes[k];
			const next = new Type(size * step);
			if(was){ next.set(was.array.subarray(0, count * step)); }
			geo.setAttribute(k, new THREE.InstancedBufferAttribute(next, step, Type === Uint8Array).setUsage(THREE.DynamicDrawUsage));
		});
		room = size;
	};
	const ready = compileAhead(stage.renderer, mesh);
	const show = ()=>{ mesh.visible = on && count > 0 && fade.value > 0.003 && ready(); };
	return {
		mesh,
		get count(){ return count; },
		get visible(){ return mesh.visible; },
		set visible(v){ on = !!v; show(); },
		fade(k){ fade.value = k; show(); },
		show,
		reset(){ count = 0; },
		row(){ grow(count + 1); count += 1; return count - 1; },
		rewind(n){ count = Math.min(count, n); },
		at: (k)=>geo.attributes[k],
		// 交给显卡;from 以前的没动过就不重传。真传要等到画的那一刻,这之前可能又改一回:上回那段还没传走,并进来,不能扔
		commit(from = 0){
			geo.instanceCount = count;
			if(count > from){
				names.forEach((k)=>{
					const a = geo.attributes[k], [due] = a.updateRanges;
					const lo = Math.min(from * a.itemSize, due ? due.start : Infinity), hi = Math.max(count * a.itemSize, due ? due.start + due.count : 0);
					a.clearUpdateRanges();
					a.addUpdateRange(lo, hi - lo);
					a.needsUpdate = true;
				});
			}
			show();
		},
		dispose(){ geo.dispose(); mat.dispose(); if(mesh.parent){ mesh.parent.remove(mesh); } },
	};
}
const ink = (a, i, color, alpha)=>{ for(let k = 0; k < 3; k += 1){ a.array[i * 4 + k] = Math.round(Math.max(0, Math.min(1, color[k])) * 255); } a.array[i * 4 + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255); };

// 两个方向之间的大圆,切成不超过 step 弧度的小段
export function greatArc(a, b, step = 0.05){
	const n = Math.max(1, Math.ceil(angleBetween(a, b) / step));
	const out = [a];
	for(let i = 1; i < n; i += 1){
		const w = angleBetween(a, b), s = Math.sin(w) || 1, t = i / n;
		out.push(unit(add(scale(a, Math.sin((1 - t) * w) / s), scale(b, Math.sin(t * w) / s))));
	}
	out.push(b);
	return out;
}

// 线。look = { color:[r,g,b] 0–1, alpha, width(格), glow(柔光宽几格), run:[头, 尾] 沿线的里程(流光用) }
export function createStrands(sky, { frame = 'j2000', order = -899, over = false } = {}){
	const flow = { value: new THREE.Vector4(0, 0, 0, 1) };
	const b = batch(sky.stage, STRAND_VS, STRAND_FS, { a_a: [3, Float32Array], a_b: [3, Float32Array], a_ink: [4, Uint8Array], a_look: [4, Float32Array] }, { frame, order, over, uniforms: { u_flow: flow } });
	const add2 = (p, q, { color, alpha = 1, width = 1.2, glow = 0, run = null })=>{
		const i = b.row();
		b.at('a_a').setXYZ(i, p[0], p[1], p[2]);
		b.at('a_b').setXYZ(i, q[0], q[1], q[2]);
		ink(b.at('a_ink'), i, color, alpha);
		b.at('a_look').setXYZW(i, width, glow, run ? run[0] : 0, run ? run[1] : 0);
	};
	b.add = add2;
	b.arc = (p, q, look, step = 0.05)=>{
		const pts = greatArc(p, q, step);
		const [from, to] = look.run || [0, angleBetween(p, q)];
		for(let k = 1; k < pts.length; k += 1){ add2(pts[k - 1], pts[k], { ...look, run: [from + (to - from) * (k - 1) / (pts.length - 1), from + (to - from) * k / (pts.length - 1)] }); }
	};
	// 顺着线走的光:每秒走 speed 弧度,隔 gap 弧度一个
	b.flow = (now, speed, gain, gap)=>flow.value.set(now, speed, gain, gap);
	return b;
}

// 点与圈。look = { color, alpha, size(半径,格), kind, phase }
export function createMarks(sky, { frame = 'j2000', order = -885, over = false } = {}){
	const time = { value: 0 };
	const b = batch(sky.stage, MARK_VS, MARK_FS, { a_dir: [3, Float32Array], a_ink: [4, Uint8Array], a_look: [3, Float32Array] }, { frame, order, over, uniforms: { u_time: time } });
	b.add = (dir, { color, alpha = 1, size = 4, kind = KIND.dot, phase = 0 })=>{
		const i = b.row();
		b.at('a_dir').setXYZ(i, dir[0], dir[1], dir[2]);
		ink(b.at('a_ink'), i, color, alpha);
		b.at('a_look').setXYZ(i, size, kind, phase);
	};
	b.clock = (t)=>{ time.value = t; b.show(); };
	return b;
}

// 交给天空名牌层的一组名字:叫地面挡住的那几个先不写(线与点有地面挡着,名字没有,单剩一行字浮在地上)。
// 天在转、地面会变透明,隔一会儿看一眼;变了才重给
const LOOK_S = 0.3;
export function createTags(sky, id){
	let items = [];
	let was = '';
	let left = 0;
	const give = ()=>{
		const seen = items.filter((x)=>!(sky.hidden && sky.scn && sky.hidden(sky.seenOfJ2000(x.dir))));
		const key = seen.map((x)=>x.id).join();
		if(key === was){ return; }
		was = key;
		sky.tags(id, seen.length ? seen : null);
	};
	return {
		get shown(){ return was ? was.split(',').length : 0; },
		set(next){ items = next || []; left = LOOK_S; was = null; give(); },
		tick(dt){ left -= dt; if(left > 0 || !items.length){ return; } left = LOOK_S; give(); },
		clear(){ if(items.length){ items = []; was = ''; sky.tags(id, null); } },
	};
}

// 手指着的地方、别处算好的位置 → 地平方向。收 [东, 北, 天顶]、{ enu }、场景里的单位方向或位置 { x, y, z }
export function toEnu(sky, p){
	if(!p){ return null; }
	if(Array.isArray(p)){ return p; }
	if(p.enu){ return p.enu; }
	const l = Math.hypot(p.x, p.y, p.z);
	if(Math.abs(l - 1) < 1e-3){ return sky.enuOf(p); }
	const c = sky.stage.ball ? sky.stage.ball.center : headOf(sky);
	const d = { x: p.x - c.x, y: p.y - c.y, z: p.z - c.z };
	const n = Math.hypot(d.x, d.y, d.z) || 1;
	return sky.enuOf({ x: d.x / n, y: d.y / n, z: d.z / n });
}
// 头在哪(米):站在地上时,天上的点 = 头 + 方向 × 100 米(合同),倒推回来
export function headOf(sky){
	const p = sky.worldAt([0, 0, 1]);
	const d = sky.worldDir([0, 0, 1]);
	return { x: p.x - d.x * 100, y: p.y - d.y * 100, z: p.z - d.z * 100 };
}
