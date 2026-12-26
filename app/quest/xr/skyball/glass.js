// 浑天仪(立体)· 底子:四周的夜色、玻璃球(连同球面上的银河)、站在球心时的天幕与天光、脚下的地与远山、黄道带与宿带的底色。
import * as THREE from 'three';
import { dayness } from '../../../components/astro3d/skyball/ground';
import { fromSpherical } from '../../../components/planetarium/sky/vec';
import { SKY_BASE } from '../../../components/planetarium/sky/catalog';
import { FRAME, FRAMES, toObject, onHorizon, rgb, triple } from './frames';
import { flat, DISC_IN } from './drawings';
import { HEAD, TAIL, paint, meshOf, ORDER } from './glsl';

// 方向(J2000 赤道)→ 全景照片里的亮度与色调。照片左边 = 赤经 90 度、向右赤经减小;取舍与桌面版 milky.js 同一条曲线,只是直接看照片(缩到一半,免得放大后全是噪点),暗带、分叉都清楚
const MILKY = `uniform sampler2D u_milky;
uniform vec3 u_haze;
vec4 milky(vec3 d, float gain){
	// 用哪一级缩小图按方向变得多快定:方向处处连续,照片的接缝、球边掠过去的地方都不出条纹
	float level = clamp(log2(max(length(fwidth(d)), 1e-6) * 163.0), 0.0, 7.0);
	vec2 u = vec2(0.25 - atan(d.y, d.x) / 6.2831853, 0.5 - asin(clamp(d.z, -1.0, 1.0)) / 3.14159265);
	vec3 p = textureLod(u_milky, u, level).rgb;
	float w = clamp((dot(p, vec3(0.35, 0.4, 0.25)) - 0.1) * 2.1, 0.0, 1.0);
	vec3 tint = p / max(max(p.r, max(p.g, p.b)), 0.05);
	return vec4(mix(u_haze, u_haze * tint * 1.1, 0.28), 1.0 - exp(-gain * w * (0.55 + 0.9 * w)));
}`;

// ---------- 玻璃球(从外面看) ----------
const GLASS_VS = `${HEAD}
layout(location=0) in vec3 position;
out vec3 v_at;
void main(){ v_at = worldOf(position); gl_Position = clipOf(v_at); }`;
const GLASS_FS = `precision highp float;
uniform mat4 modelMatrix;
uniform vec3 cameraPosition;
uniform mat3 u_frames[${FRAMES}];
uniform vec4 u_ball;
uniform vec4 u_gloss;
uniform vec4 u_shade;
uniform vec3 u_gold;
uniform float u_milk;
${MILKY}
in vec3 v_at;
out vec4 o;
void over(inout vec4 a, vec3 c, float k){ a = vec4(a.rgb * (1.0 - k) + c * k, a.a * (1.0 - k) + k); }
vec3 skyDir(vec3 n){ return transpose(u_frames[4]) * (transpose(mat3(modelMatrix)) * n); }
void main(){
	vec3 C = modelMatrix[3].xyz, d = normalize(v_at - cameraPosition), oc = cameraPosition - C;
	float R = length(modelMatrix[0].xyz), b = dot(oc, d), miss2 = dot(oc, oc) - b * b, q = sqrt(max(miss2, 0.0)) / R, w = fwidth(q);
	vec4 c = vec4(0.0);
	float h = R * R - miss2;
	if(h > 0.0){
		float s = sqrt(h);
		vec3 near = (oc + d * (-b - s)) / R, far = (oc + d * (-b + s)) / R;
		if(u_milk > 0.0){ vec4 m = milky(skyDir(far), 0.32); over(c, m.rgb, m.a * u_milk); }
		over(c, u_ball.rgb, u_ball.a * mix(0.86, 1.0, q));
		vec3 L = normalize(vec3(-0.40, 0.72, 0.0) - d * 0.55);
		float lit = max(0.0, dot(near, L));
		over(c, u_gloss.rgb, u_gloss.a * (0.24 + 0.9 * lit * lit * lit) * smoothstep(1.0, 0.55, q));
		over(c, u_shade.rgb, u_shade.a * smoothstep(0.55, 1.0, q));
		if(u_milk > 0.0){ vec4 m = milky(skyDir(near), 1.35); over(c, m.rgb, m.a * u_milk); }
		c.rgb += vec3(1.0, 0.97, 0.9) * u_gloss.a * 0.9 * smoothstep(0.972, 0.999, lit) * c.a;
	}
	float halo = q < 1.0 ? smoothstep(0.93, 1.0, q) * 0.10 : (1.0 - smoothstep(1.0, 1.045, q)) * 0.10;
	over(c, u_gold, halo);
	over(c, u_gold, 0.62 * (1.0 - smoothstep(0.6, 1.6, abs(q - 1.0) / max(w, 1e-5))));
	o = c;
}`;

// ---------- 天幕 ----------
// 从外面看:挂在无穷远,朝球的那一面亮一点。站在球心:贴在球面外一点点,和星在同一处,走动时不与星错开
const DOME_VS = `${HEAD}
layout(location=0) in vec3 position;
uniform vec3 u_ballAt;
out vec3 v_dir;
void main(){
	if(u_look.y > 0.5){ v_dir = position; gl_Position = clipOf(worldOf(position * 1.03)); return; }
	v_dir = position;
	gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * position, 0.0);
	gl_Position.z = gl_Position.w * 0.99999;
}`;
const DOME_FS = `precision highp float;
uniform vec4 u_look;
uniform mat3 u_frames[${FRAMES}];
uniform vec3 u_back0, u_back1, u_air, u_dusk, u_sun, u_ballAt;
uniform vec4 u_day;
uniform float u_milk, u_veil;
${MILKY}
in vec3 v_dir;
out vec4 o;
void main(){
	vec3 d = normalize(v_dir), c;
	if(u_look.y > 0.5){
		c = mix(u_back0 * 0.92, u_back1, smoothstep(-0.05, 0.85, d.y));
		if(u_milk > 0.0){ vec4 m = milky(transpose(u_frames[4]) * d, 2.1); c = mix(c, m.rgb, m.a * u_milk * smoothstep(-0.07, 0.0, d.y) * (1.0 - 0.8 * u_day.x)); }
		c = mix(c, u_air, u_day.x * 0.34);
		float near = acos(clamp(dot(d, u_sun), -1.0, 1.0));
		c = mix(c, u_dusk, u_day.z * (0.30 + u_day.y * 0.35) * exp(-near * near / (0.10 + 0.35 * u_day.y)));
	}else{
		float k = max(0.0, dot(d, u_ballAt));
		c = mix(u_back1, u_back0, 0.12 + 0.62 * k * k * k);
	}
	// 八位颜色在暗处会露出一圈圈的边:加一丁点噪声盖过去
	float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
	o = vec4((c + n / 255.0) * u_veil, u_veil);
}`;

// ---------- 带子、地面、远山:一张网格,颜色写在顶点上 ----------
const BAND_VS = `${HEAD}
layout(location=0) in vec3 position;
in vec4 a_tone;
in vec2 a_info;
out vec4 v_tone;
void main(){
	vec3 p = u_frames[int(a_info.x + 0.5)] * position, w = worldOf(p);
	float k = a_info.y > 0.5 ? 1.0 : mix(0.30, 1.0, sideOf(p, w));
	v_tone = vec4(a_tone.rgb * a_tone.a, a_tone.a) * k;
	gl_Position = clipOf(w);
}`;
const BAND_FS = `${TAIL}
in vec4 v_tone;
void main(){ o = v_tone; }`;

class Sheet{
	constructor(){ this.pos = []; this.tone = []; this.info = []; this.idx = []; }
	get at(){ return this.pos.length / 3; }
	vert(p, c, a, frame, even){ this.pos.push(p[0], p[1], p[2]); this.tone.push(c[0], c[1], c[2], a); this.info.push(frame, even ? 1 : 0); }
	/** 两条边之间的一片:lo、hi 逐点对着 */
	strip(lo, hi, c, a, frame, even = false, a2 = a){ const k = this.at; lo.forEach((p, i)=>{ this.vert(p, c, a, frame, even); this.vert(hi[i], c, a2, frame, even); }); for(let i = 0; i < lo.length - 1; i += 1){ const j = k + i * 2; this.idx.push(j, j + 1, j + 2, j + 2, j + 1, j + 3); } }
}
const sweep = (from, to, step, fn)=>{ const n = Math.max(1, Math.round((to - from) / step)), out = []; for(let i = 0; i <= n; i += 1){ out.push(fn(from + (to - from) * i / n)); } return out; };
const hill = (x)=>{ const D = Math.PI / 180; return 1.5 + 1.1 * Math.sin(x * 3 * D + 1) + 0.8 * Math.sin(x * 7 * D + 2.2) + 0.45 * Math.sin(x * 17 * D) + 0.25 * Math.sin(x * 41 * D); };

/** 底色那张网格的顶点。站在球心 / 从外面看、看不看房间、换了宿界或配色才重做 */
export function bandSheet({ pal, layers: L, mansions, inside, disc, shift, room = false }){
	const s = new Sheet(), gold = rgb(pal.gold), ground = rgb(pal.ground);
	if(disc){
		for(let k = 0; k < 12; k += 1){ s.strip(sweep(k * 30, k * 30 + 30, 3, (l)=>flat(l + shift, DISC_IN)), sweep(k * 30, k * 30 + 30, 3, (l)=>flat(l + shift, 1)), gold, k % 2 ? 0.17 : 0.08, FRAME.disc, true); }
		return s;
	}
	if(L.horizon && !inside){ s.strip(sweep(0, 360, 4, ()=>[0, 0, 0]), sweep(0, 360, 4, (a)=>onHorizon(a, 0, RIM)), ground, pal.dark ? 0.46 : 0.4, FRAME.hor, true); }
	if(inside && !room){      // 看得见房间:脚下是真的地板,画的地不盖上去
		const land = !!L.land, top = (a)=>onHorizon(a, land ? Math.max(0.2, hill(a)) : 0, 1.012), foot = (alt)=>(a)=>onHorizon(a, alt, 1.012);
		if(land){ s.strip(sweep(0, 360, 1.5, foot(-1)), sweep(0, 360, 1.5, top), ground, 0.97, FRAME.hor, true); }
		[[land ? -1 : 0, -8, 0.94, 0.86], [-8, -30, 0.86, 0.72], [-30, -89.9, 0.72, 0.6]].forEach(([a, b, from, to])=>s.strip(sweep(0, 360, 5, foot(a)), sweep(0, 360, 5, foot(b)), ground, from, FRAME.hor, true, to));
	}
	if(L.zodiac){ const shade = pal.dark ? [0.17, 0.09] : [0.24, 0.12]; for(let k = 0; k < 12; k += 1){ s.strip(sweep(k * 30, k * 30 + 30, 3, (l)=>fromSpherical(l, -7)), sweep(k * 30, k * 30 + 30, 3, (l)=>fromSpherical(l, 7)), gold, shade[k % 2], FRAME.ecl); } }
	if(L.mansions && mansions){ mansions.forEach((m)=>s.strip(sweep(m.ra, m.ra + m.width, 3, (l)=>fromSpherical(l, 0)), sweep(m.ra, m.ra + m.width, 3, (l)=>fromSpherical(l, 7)), rgb(pal.mansion[m.group]), pal.dark ? 0.15 : 0.2, FRAME.eq)); }
	return s;
}
const RIM = 1.012;

const BARE = ()=>new THREE.BufferGeometry();

export class Glass{
	/** later = 两只球壳先不切,由外头叫 forge() 一只一只来(见 armillary 的 parts) */
	constructor(shared, { later = false } = {}){
		const v = (x)=>({ value: x });
		this.table = new THREE.DataTexture(new Uint8Array(4), 1, 1);
		this.table.needsUpdate = true;
		const milk = { u_milky: v(this.table), u_haze: v(new THREE.Color()), u_milk: v(0) };
		this.u = { ...milk, u_ball: v(new THREE.Vector4()), u_gloss: v(new THREE.Vector4()), u_shade: v(new THREE.Vector4()), u_gold: v(new THREE.Color()) };
		this.d = { ...milk, u_back0: v(new THREE.Color()), u_back1: v(new THREE.Color()), u_air: v(new THREE.Color()), u_dusk: v(new THREE.Color()), u_sun: v(new THREE.Vector3(0, 1, 0)), u_ballAt: v(new THREE.Vector3(0, 0, -1)), u_day: v(new THREE.Vector4()), u_veil: v(1) };
		this.round = BARE(); this.shell = BARE();
		this.ball = meshOf(this.round, paint(GLASS_VS, GLASS_FS, { ...shared, ...this.u }, { depthTest: false }), ORDER.glass);
		this.sky = meshOf(this.shell, paint(DOME_VS, DOME_FS, { ...shared, ...this.d }, { depthTest: false, side: THREE.DoubleSide }), ORDER.sky);
		this.bandMaterial = paint(BAND_VS, BAND_FS, { ...shared }, { side: THREE.DoubleSide });
		this.band = meshOf(new THREE.BufferGeometry(), this.bandMaterial, ORDER.band);
		this.meshes = [this.sky, this.ball, this.band];
		this.blanks = ['round', 'shell'];
		if(!later){ while(this.forge()){ /* 一口气切完 */ } }
	}

	/** 切下一只球壳;返回还有没有 */
	forge(){
		const k = this.blanks.shift();
		if(k === 'round'){ this.round = this.ball.geometry = new THREE.IcosahedronGeometry(1.06, 6); }
		else if(k === 'shell'){ this.shell = this.sky.geometry = new THREE.IcosahedronGeometry(1, 5); }
		return this.blanks.length > 0;
	}

	color(pal){
		const set = (u, c, a)=>u.value.set(c[0], c[1], c[2], a), hex = (u, h)=>u.value.fromArray(rgb(h));
		set(this.u.u_ball, rgb(pal.ball), pal.dark ? 0.62 : 0.7); set(this.u.u_gloss, triple(pal.gloss), pal.dark ? 0.15 : 0.5); set(this.u.u_shade, triple(pal.shade), pal.dark ? 0.5 : 0.24);
		hex(this.u.u_gold, pal.gold); this.u.u_haze.value.fromArray(triple(pal.milky));
		hex(this.d.u_back0, pal.back0); hex(this.d.u_back1, pal.back1); hex(this.d.u_air, pal.air); hex(this.d.u_dusk, pal.dusk);
		this.pal = pal;
	}

	/** 银河的照片:解码不占画面那条线;取不到 = 不画银河,别的照常 */
	load(){
		if(this.asked || typeof fetch !== 'function' || typeof createImageBitmap !== 'function'){ return this.asked || Promise.resolve(); }
		this.asked = fetch(`${SKY_BASE}milkyway.webp`).then((r)=>{ if(!r.ok){ throw new Error(`${r.status}`); } return r.blob(); }).then((b)=>createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none', resizeWidth: 1024, resizeHeight: 512, resizeQuality: 'high' })).then((bmp)=>{
			if(this.gone){ bmp.close(); return; }
			const t = new THREE.Texture(bmp);
			t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
			t.needsUpdate = true;
			this.table.dispose();
			this.table = t; this.photo = bmp;
			this.u.u_milky.value = t;
			this.ready = true;
			if(this.onReady){ this.onReady(); }
		}).catch(()=>{});
		return this.asked;
	}

	layers(L, inside, disc){
		this.u.u_milk.value = L.milky && this.ready && !disc ? 1 : 0;
		this.ball.visible = !inside && !disc;
	}

	bands(o, key){
		if(this.bandKey === key){ return; }
		this.bandKey = key;
		const s = bandSheet(o), g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(s.pos, 3));
		g.setAttribute('a_tone', new THREE.Float32BufferAttribute(s.tone, 4));
		g.setAttribute('a_info', new THREE.Float32BufferAttribute(s.info, 2));
		g.setIndex(s.idx);
		this.band.geometry.dispose();
		this.band.geometry = g;
		this.band.visible = s.idx.length > 0;
	}

	/** 天亮不亮、太阳在哪。lit = 天光留几成(快放时收起来) */
	day(sun, air, lit = 1){
		const d = air ? dayness(sun) * lit : 0, warm = sun ? Math.max(0, 1 - Math.abs(sun.alt - 1) / 17) : 0;
		if(sun){ this.d.u_sun.value.fromArray(toObject(sun.hor)); }
		if(this.pal){ this.d.u_dusk.value.fromArray(rgb(warm > 0.05 ? this.pal.dusk : '#fff1c4')); }
		this.d.u_day.value.set(d, warm, d > 0 && sun && sun.alt > -4 ? Math.min(1, d / lit * 4) * lit : 0, 0);
	}

	/** 看房间:veil = null 不看,.62 / 0 = 天幕留几成 */
	room(veil){ this.d.u_veil.value = veil === null || veil === undefined ? 1 : veil; this.sky.visible = this.d.u_veil.value > 0; }

	dispose(){ this.gone = true; if(this.photo && this.photo.close){ this.photo.close(); } [this.round, this.shell, this.band.geometry].forEach((g)=>g.dispose()); [this.ball.material, this.sky.material, this.bandMaterial].forEach((m)=>m.dispose()); this.table.dispose(); }
}
