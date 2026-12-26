// 过场里演出的东西:星点、连线与黄道带、行星与星座的字。三个网格,一共三次绘制;逐帧只改几个数与三四十个字的位置,不新建对象。
// 星点与线的位置都在显卡上算:着色器里的摆法与 unfold.js 的 whereIs、onBelt 是同一套,改一处要改两处。
// 着色器注释里不要写半角分号。
import * as THREE from 'three';
import { v3, add, sub, scale, cross, norm, len, dot } from '../vecMath';
import { BACK, dirOf } from './unfold';

const ORDER = 8940;                      // 都在叠画层里:黑幕之后,盘面、信息卡、面板、手之前
const CELL = 128, SIDE = 8;              // 字的图集:八乘八格
const GLOW = 8;                          // 光晕的贴片是光点的几倍
const D = Math.PI / 180;

const PLACE = `
uniform vec3 u_c;
uniform float u_r;
uniform mat3 u_rot;
uniform float u_squash;
vec3 place(vec3 p){ return u_c + u_r * (u_rot * vec3(p.xy, p.z * (1.0 - u_squash))); }
uniform float u_globe;
// 成了面前的一颗球:背面的暗一截(与 unfold.js 的 facing 是同一套)
float seen(vec3 p){
	vec3 n = normalize(p - (viewMatrix * vec4(u_c, 1.0)).xyz);
	return 1.0 - u_globe * ${(1 - BACK).toFixed(2)} * (1.0 - smoothstep(-0.3, 0.05, dot(n, -normalize(p))));
}`;
const NEAR = 'smoothstep(0.45, 0.85, r)';      // 贴着脸过去的淡掉

const STAR_V = `${PLACE}
attribute vec3 a_dir;
attribute float a_mag;
varying vec2 v_at;
varying float v_a;
void main(){
	vec4 p = viewMatrix * vec4(place(a_dir), 1.0);
	float r = length(p.xyz);
	float size = r * (0.0062 - 0.0007 * a_mag);
	v_at = position.xy;
	v_a = clamp((6.0 - a_mag) / 4.2, 0.12, 1.0) * ${NEAR} * seen(p.xyz);
	p.xy += position.xy * size;
	gl_Position = projectionMatrix * p;
}`;
const STAR_F = `
uniform float u_alpha;
varying vec2 v_at;
varying float v_a;
void main(){
	float d = dot(v_at, v_at);
	if(d > 1.0){ discard; }
	float a = exp(-d * 5.0) * v_a * u_alpha;
	gl_FragColor = vec4(vec3(1.0, 0.965, 0.89), a);
	#include <colorspace_fragment>
}`;

// 线是一小段一小段的带子,正对着眼睛,宽按角度定。k:0 星座连线、1 地平圈、2 子午圈、3 黄道带(z = 从里圈到外圈几成)
const LINE_V = `${PLACE}
attribute vec3 a_from;
attribute vec3 a_to;
attribute float a_kind;
uniform vec3 u_asc;
uniform vec3 u_mc;
uniform float u_fold;
uniform float u_phi;
uniform float u_band;
uniform vec4 u_tone[4];
uniform vec4 u_width;
varying float v_side;
varying vec4 v_tone;
vec3 shape(vec3 p){
	if(a_kind > 2.5){ float s = p.z * u_band; return vec3(p.xy * (1.0 + s * sin(u_phi)), s * cos(u_phi)); }
	if(a_kind > 0.5){ vec3 x = a_kind > 1.5 ? u_mc : u_asc; return mix(p, x * dot(p, x), u_fold); }
	return p;
}
void main(){
	vec3 a = (viewMatrix * vec4(place(shape(a_from)), 1.0)).xyz;
	vec3 b = (viewMatrix * vec4(place(shape(a_to)), 1.0)).xyz;
	vec3 p = position.x < 0.5 ? a : b;
	vec3 s = cross(b - a, p);
	float l = length(s);
	float r = length(p);
	int k = int(a_kind + 0.5);
	p += (l > 1e-7 ? s / l : vec3(0.0)) * position.y * r * u_width[k];
	v_side = position.y;
	v_tone = u_tone[k];
	v_tone.a *= ${NEAR} * seen(position.x < 0.5 ? a : b);
	gl_Position = projectionMatrix * vec4(p, 1.0);
}`;
const LINE_F = `
varying float v_side;
varying vec4 v_tone;
void main(){
	gl_FragColor = vec4(v_tone.rgb, v_tone.a * (1.0 - smoothstep(0.35, 1.0, abs(v_side))));
	#include <colorspace_fragment>
}`;

// 天球的身子:一层薄玻璃,边上一圈光,中间把后头的暗天再压一压。球一压平就收掉
const GLOBE_V = `${PLACE}
varying vec3 v_n;
varying vec3 v_p;
void main(){
	vec4 p = viewMatrix * vec4(place(position), 1.0);
	v_p = p.xyz;
	v_n = p.xyz - (viewMatrix * vec4(u_c, 1.0)).xyz;
	gl_Position = projectionMatrix * p;
}`;
const GLOBE_F = `
uniform float u_alpha;
varying vec3 v_n;
varying vec3 v_p;
void main(){
	float f = 1.0 - clamp(dot(normalize(v_n), -normalize(v_p)), 0.0, 1.0);
	float rim = pow(f, 4.5);
	float edge = 1.0 - smoothstep(0.93, 1.0, f);
	vec3 c = mix(vec3(0.006, 0.009, 0.018), vec3(0.34, 0.45, 0.64), rim * 0.55);
	gl_FragColor = vec4(c, (0.60 + 0.30 * rim) * edge * u_alpha);
	#include <colorspace_fragment>
}`;

// 字与光:位置在外面算好。a_cell.xy = 天上那个字在图集里哪一格,zw = 盘上那个字的;a_mix = 换过去几成;a_cell.x < 0 = 这一片是光
const GLYPH_V = `
attribute vec3 a_pos;
attribute vec3 a_right;
attribute vec3 a_up;
attribute vec4 a_cell;
attribute vec4 a_tone;
attribute float a_mix;
varying vec2 v_at;
varying vec4 v_cell;
varying vec4 v_tone;
varying float v_mix;
void main(){
	v_at = position.xy;
	v_cell = a_cell;
	v_tone = a_tone;
	v_mix = a_mix;
	vec4 p = viewMatrix * vec4(a_pos + a_right * position.x + a_up * position.y, 1.0);
	float r = length(p.xyz);
	v_tone.a *= ${NEAR};
	gl_Position = projectionMatrix * p;
}`;
const GLYPH_F = `
uniform sampler2D u_map;
varying vec2 v_at;
varying vec4 v_cell;
varying vec4 v_tone;
varying float v_mix;
void main(){
	float a;
	if(v_cell.x < 0.0){
		float d = length(v_at);
		if(d > 1.0){ discard; }
		float core = 1.0 - smoothstep(0.10, 0.135, d);
		a = max(core, 0.55 * pow(1.0 - d, 3.0));
	}else{
		vec2 uv = vec2(v_at.x, -v_at.y) * 0.5 + 0.5;
		a = mix(texture2D(u_map, (v_cell.xy + uv) / ${SIDE}.0).a, texture2D(u_map, (v_cell.zw + uv) / ${SIDE}.0).a, v_mix);
	}
	a *= v_tone.a;
	if(a < 0.004){ discard; }
	gl_FragColor = vec4(v_tone.rgb, a);
	#include <colorspace_fragment>
}`;

const quad = (corners)=>{ const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(corners, 3)); g.setIndex([0, 1, 2, 2, 1, 3]); return g; };
const SQUARE = [-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], RIBBON = [0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0];
const paint = (vertexShader, fragmentShader, uniforms, more = {})=>new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, ...more });
const meshOf = (geo, mat, order)=>{ const m = new THREE.Mesh(geo, mat); m.renderOrder = order; m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; return m; };

/** 过大圆的一圈点:从 a 起,绕 pole */
function circle(a, pole, n){
	const u = v3(...a), w = norm(cross(v3(...pole), u)), at = (i)=>{ const t = i / n * 2 * Math.PI, c = Math.cos(t), s = Math.sin(t); return [u.x * c + w.x * s, u.y * c + w.y * s, u.z * c + w.z * s]; };
	return Array.from({ length: n }, (_, i)=>[at(i), at(i + 1)]);
}
// 黄道带:里外两圈,每五度一根短线,每三十度一根通到里圈
function belt(){
	const out = [], on = (lon, s)=>{ const e = dirOf(lon); return [e[0], e[1], s]; };
	[0, 1].forEach((s)=>{ for(let i = 0; i < 120; i += 1){ out.push([on(i * 3, s), on((i + 1) * 3, s)]); } });
	for(let d = 0; d < 360; d += 5){ out.push([on(d, d % 30 ? 0.84 : 0), on(d, 1)]); }
	return out;
}

const TONES = [['#8b8778', 0.34], ['#8b8778', 0.8], ['#8b8778', 0.55], ['#d9b36c', 0.95]];
const WIDTH = [0.05, 0.075, 0.06, 0.085].map((d)=>d * D);      // 半宽(弧度)

export const MOST = 80;                  // 字与光最多几片(二十来颗星各两片,加十二座)
const FACE = (f)=>`${f && !/[,"']/.test(f) && / /.test(f) ? `"${f}"` : f || 'serif'}`;

export function createActors({ overlay, aniso = 1 }){
	const common = { u_c: { value: new THREE.Vector3() }, u_r: { value: 1 }, u_rot: { value: new THREE.Matrix3() }, u_squash: { value: 0 }, u_globe: { value: 0 } };
	const starMat = paint(STAR_V, STAR_F, { ...common, u_alpha: { value: 0 } }, { blending: THREE.AdditiveBlending });
	const lineMat = paint(LINE_V, LINE_F, { ...common, u_asc: { value: new THREE.Vector3(1, 0, 0) }, u_mc: { value: new THREE.Vector3(0, 1, 0) }, u_fold: { value: 0 }, u_phi: { value: 0 }, u_band: { value: 0.15 }, u_tone: { value: TONES.map(([c])=>{ const k = new THREE.Color(c); return new THREE.Vector4(k.r, k.g, k.b, 0); }) }, u_width: { value: new THREE.Vector4(...WIDTH) } });
	const canvas = document.createElement('canvas');
	canvas.width = CELL * SIDE; canvas.height = CELL * SIDE;
	const g = canvas.getContext('2d'), map = new THREE.CanvasTexture(canvas);
	map.flipY = false; map.anisotropy = Math.min(4, aniso);
	const glyphMat = paint(GLYPH_V, GLYPH_F, { u_map: { value: map } });
	const glyphGeo = quad(SQUARE), slots = {};
	[['a_pos', 3], ['a_right', 3], ['a_up', 3], ['a_cell', 4], ['a_tone', 4], ['a_mix', 1]].forEach(([k, n])=>{ const at = new THREE.InstancedBufferAttribute(new Float32Array(MOST * n), n); at.setUsage(THREE.DynamicDrawUsage); slots[k] = at; glyphGeo.setAttribute(k, at); });
	glyphGeo.instanceCount = 0;
	const starsMesh = meshOf(quad(SQUARE), starMat, ORDER), linesMesh = meshOf(quad(RIBBON), lineMat, ORDER + 1), glyphs = meshOf(glyphGeo, glyphMat, ORDER + 3), globeMesh = meshOf(new THREE.SphereGeometry(1, 56, 36), paint(GLOBE_V, GLOBE_F, { ...common, u_alpha: { value: 0 } }, { side: THREE.FrontSide }), ORDER - 1), all = [globeMesh, starsMesh, linesMesh, glyphs];
	all.forEach((m)=>overlay.add(m));
	const rot = new THREE.Quaternion(), m4 = new THREE.Matrix4(), ink = new Map(), cells = new Map();
	let n = 0, lettered = typeof document.fonts === 'undefined' || !document.fonts.load;
	if(!lettered){ document.fonts.load('30px ywastrochart').then(()=>{ lettered = true; }, ()=>{ /* 没取到:过场里不写符号 */ }); }      // 没到就画,图集里存下的全是字母

	// 一个字占图集一格,笔画正中落在格子正中。返回 [列, 行];格子用完了 = 从头来(下一帧各人再要一回)
	const cellOf = (text, font, weight = 400)=>{
		const key = `${text}|${font}|${weight}`;
		let at = cells.get(key);
		if(at){ return at; }
		const i = cells.size;
		if(i >= SIDE * SIDE){ cells.clear(); g.clearRect(0, 0, canvas.width, canvas.height); return cellOf(text, font, weight); }
		at = [i % SIDE, Math.floor(i / SIDE)];
		const px = CELL * 0.62;
		g.font = `${weight} ${px}px ${FACE(font)}`; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = '#fff';
		const m = g.measureText(text), l = m.actualBoundingBoxLeft || 0, r = m.actualBoundingBoxRight || m.width, up = m.actualBoundingBoxAscent || px * 0.7, down = m.actualBoundingBoxDescent || 0, k = Math.min(1, CELL * 0.92 / Math.max(1, l + r));
		g.save();
		g.beginPath(); g.rect(at[0] * CELL, at[1] * CELL, CELL, CELL); g.clip();
		g.translate((at[0] + 0.5) * CELL, (at[1] + 0.5) * CELL); g.scale(k, k);
		g.fillText(text, (l - r) / 2, (up - down) / 2);
		g.restore();
		at.push(k);
		cells.set(key, at);
		map.needsUpdate = true;
		return at;
	};
	const toneOf = (css)=>{ let c = ink.get(css); if(!c){ c = new THREE.Color(css); ink.set(css, c); } return c; };
	const put = (pos, right, up, cell, mixTo, css, alpha)=>{
		if(n >= MOST || alpha <= 0.004){ return; }
		const c = toneOf(css);
		slots.a_pos.setXYZ(n, pos.x, pos.y, pos.z); slots.a_right.setXYZ(n, right.x, right.y, right.z); slots.a_up.setXYZ(n, up.x, up.y, up.z);
		slots.a_cell.setXYZW(n, cell ? cell[0] : -1, cell ? cell[1] : 0, mixTo ? mixTo[0] : (cell ? cell[0] : 0), mixTo ? mixTo[1] : (cell ? cell[1] : 0));
		slots.a_tone.setXYZW(n, c.r, c.g, c.b, alpha); slots.a_mix.setX(n, mixTo ? mixTo.k : 0);
		n += 1;
	};

	return {
		meshes: all,
		cellOf,
		/** 换一片天:stars [[方向, 星等]…]、lines [[方向, 方向]…](黄道坐标)、zenith / east、asc / mc(度) */
		cast({ stars, lines, zenith, east, asc, mc }){
			const seg = lines.map((l)=>[...l, 0]).concat(circle(dirOf(asc), zenith, 96).map((l)=>[...l, 1]), circle(dirOf(mc), east, 96).map((l)=>[...l, 2]), belt().map((l)=>[...l, 3]));
			const fill = (mesh, list, parts)=>{
				const geo = mesh.geometry;
				parts.forEach(([name, size, of])=>{
					const need = list.length * size, was = geo.getAttribute(name), arr = was && was.array.length >= need ? was.array : new Float32Array(need);
					list.forEach((x, i)=>{ const v = of(x); if(size === 1){ arr[i] = v; }else{ arr.set(v, i * size); } });
					if(was && arr === was.array){ was.needsUpdate = true; }else{ geo.setAttribute(name, new THREE.InstancedBufferAttribute(arr, size)); }
				});
				geo.instanceCount = list.length;
			};
			// 三不许同一份几何的实例属性越改越长:不够长就换一份新的
			[[starsMesh, SQUARE, stars.length, 'a_dir'], [linesMesh, RIBBON, seg.length, 'a_from']].forEach(([m, corners, count, key])=>{ const a = m.geometry.getAttribute(key); if(a && a.count < count){ m.geometry.dispose(); m.geometry = quad(corners); } });
			fill(starsMesh, stars, [['a_dir', 3, (x)=>x[0]], ['a_mag', 1, (x)=>x[1]]]);
			fill(linesMesh, seg, [['a_from', 3, (x)=>x[0]], ['a_to', 3, (x)=>x[1]], ['a_kind', 1, (x)=>x[2]]]);
			lineMat.uniforms.u_asc.value.set(...dirOf(asc)); lineMat.uniforms.u_mc.value.set(...dirOf(mc));
		},
		/** 照这一刻摆好。alpha = 整体多亮 */
		pose(p, alpha){
			common.u_c.value.set(p.C.x, p.C.y, p.C.z); common.u_r.value = p.R; common.u_squash.value = p.squash; common.u_globe.value = p.globe;
			common.u_rot.value.setFromMatrix4(m4.makeRotationFromQuaternion(rot.set(p.q.x, p.q.y, p.q.z, p.q.w)));
			const l = lineMat.uniforms, a = p.actors * alpha;
			l.u_fold.value = p.fold; l.u_phi.value = p.phi; l.u_band.value = p.band;
			[p.sky * (1 + 0.9 * p.globe), p.rings, p.rings, p.belt].forEach((k, i)=>{ l.u_tone.value[i].w = TONES[i][1] * a * k; });      // 成了球:星座连线描亮些
			starMat.uniforms.u_alpha.value = a * p.sky * (1 + 0.6 * p.globe);
			globeMesh.material.uniforms.u_alpha.value = a * p.globe; globeMesh.visible = a * p.globe > 0.004;
			starsMesh.visible = a * p.sky > 0.004; linesMesh.visible = a > 0.004; glyphs.visible = a > 0.004;
			n = 0;
		},
		/** 一片光:at 世界位置,eye 眼睛,deg 光点占几度(光晕另外算) */
		glow(at, eye, deg, css, alpha){
			const to = sub(eye, at), d = len(to), f = scale(to, 1 / d), right = norm(cross(Math.abs(f.y) > 0.98 ? v3(1, 0, 0) : v3(0, 1, 0), f)), s = d * Math.tan(deg / 2 * D) * GLOW;
			put(at, scale(right, s), scale(cross(f, right), s), null, null, css, alpha);
		},
		/** 一个字:size = 字号(米),angle = 顺时针转几度,face(0–1)= 从正对眼睛转到贴着盘面;to = 换成盘上的那个字 { text, font, weight, k } */
		glyph(at, eye, board, { text, font, weight, size, angle = 0, face = 0, color, alpha, to = null }){
			if(!lettered || !text){ return; }
			const f0 = norm(sub(eye, at)), f = norm(add(scale(f0, 1 - face), scale(board.out, face))), u0 = add(scale(v3(0, 1, 0), 1 - face), scale(board.up, face));
			let right = cross(u0, f);
			if(len(right) < 0.05){ right = cross(board.up, f); }
			right = norm(right);
			const up = cross(f, right), a = angle * D, c = Math.cos(a), s = Math.sin(a), own = cellOf(text, font, weight), other = to ? cellOf(to.text, to.font, to.weight) : null;
			const h = size / (0.62 * (other && to.k > 0.5 ? other[2] : own[2])) / 2, r1 = sub(scale(right, c), scale(up, s)), u1 = add(scale(right, s), scale(up, c));
			put(at, scale(r1, h), scale(u1, h), own, other ? Object.assign([other[0], other[1]], { k: to.k }) : null, color, alpha);
		},
		done(){ glyphGeo.instanceCount = n; Object.values(slots).forEach((a)=>{ a.needsUpdate = true; }); },
		hide(){ all.forEach((m)=>{ m.visible = false; }); },
		get count(){ return { stars: starsMesh.geometry.instanceCount, lines: linesMesh.geometry.instanceCount, glyphs: n }; },
		dispose(){ all.forEach((m)=>{ overlay.remove(m); m.geometry.dispose(); m.material.dispose(); }); map.dispose(); },
		facing: (at, eye, out)=>dot(norm(sub(eye, at)), out),
	};
}
