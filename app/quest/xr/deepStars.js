// 走进星空:星座从天幕上散开,量得出距离的星各自退到真实的远近(一米 = 八光年;量不出的放在很远处)。头动一动,近的星就错开;往前飞几十光年,
// 近处的星变亮变暗、星座走样,回头看太阳是一颗小星。还能把时间拨前拨后十万年:每颗星按自己的自行与视向速度直线走,北斗慢慢散架。
// 距离、自行、视向速度取自天文馆的星表(头两档,暗到八等,四万五千多颗),与天上画着的星同一份、同一个着色器,散开的那一刻接得上。
// 星点一次画完,位置全在着色器里算:飞、散开、换年代都不重传数据。连线与名字也一样,各一次。
import * as THREE from 'three';
import { uiFont } from './uiFont';
import CONSTELLATIONS from '../../data/constellationLines.json';
import { starName, starTemperature, temperatureRgb, magnitudeLimitForFov } from '../../components/planetarium/sky/catalog';
import { applyT } from '../../components/planetarium/sky/vec';
import { PALETTE, asterismColor } from '../../components/planetarium/sky/lines';
import { currentScriptMode, toDisplayScript } from '../../utils/scriptMode';
import { watchChartScript } from '../../utils/chartDrawGuard';
import { L, getLang, onLangChange } from '../questI18n';
import { STAR_VS, STAR_FS, MILKY_VS, MILKY_FS, PROJECT } from './sky/glsl';
import { labelDeg, readLabelSize } from './labelPref';
import { compileAhead, headOf } from './skyMarks';

export const M_PER_LY = 1 / 8;
export const UNKNOWN_LY = 900;       // 没有可靠视差的:都很远
export const ERAS = [-100000, -50000, 0, 50000, 100000];
export const FLY_LY = 16;            // 飞一下走多远
export const TIERS = 2;              // 用星表的头几档
const FAR_LY = 4000;                 // 最多飞出去这么远:再远就没有星了
const DOME = 780;                    // 还贴在天幕上时当作多远(米)
const PARSEC_LY = 3.26156;
const PARALLAX_MIN = 0.3;            // 视差小于这么多毫角秒:误差比它自己还大,算不出距离
const SUN_MAG = 4.83;                // 太阳搬到十秒差距外看上去几等
const OPEN_S = 3.2;                  // 散开 / 收回用多久
const VEIL_S = 1.6;                  // 大气、地面淡出用多久
const ERA_S = 7;
const PICK_MAG = 4.6;
const CHUNK = 6000;                  // 备数据时一帧处理几颗
const NAMES = 46;
const DOWN = Object.freeze([0, 0, -1]);
const ORDER = { milky: -931, line: -899, star: -890, name: -851 };
const ease = (t)=>t * t * (3 - 2 * t);
const clamp = (v, a, b)=>Math.max(a, Math.min(b, v));

// —— 算(不碰画面) ——
// 视差(毫角秒)→ 光年;没有或不可信 = 0
export const lightYears = (parallax)=>(parallax > PARALLAX_MIN ? 1000 / parallax * PARSEC_LY : 0);
// 一颗星在 years 年后:方向(J2000 单位向量)与离太阳是现在的几倍。move = 每年的位移(以现在的距离为一,自行与视向速度都在里面)
export function drift(pos, move, i, years){
	const x = pos[i * 3] + move[i * 3] * years;
	const y = pos[i * 3 + 1] + move[i * 3 + 1] * years;
	const z = pos[i * 3 + 2] + move[i * 3 + 2] * years;
	const k = Math.hypot(x, y, z) || 1;
	return { dir: [x / k, y / k, z / k], far: k };
}
// 散开到 s(0 贴在天幕,1 真实距离)时离太阳多远(米):按比例走,不是直线走 —— 不然远的星一开头就全跑光了
export const radiusAt = (ly, s)=>Math.exp(Math.log(DOME) * (1 - s) + Math.log(Math.max(1e-4, (ly > 0 ? ly : UNKNOWN_LY) * M_PER_LY)) * s);
// 走近、走远之后看上去几等:mag = 从太阳那儿看的星等,base = 那时的距离,off = 现在的距离(同一种单位)
export const magFrom = (mag, base, off)=>mag + 5 * Math.log10(Math.max(1e-3, off) / base);

// 星座连线的每个端点对到星表里的哪颗星(半度以内);[a, b] 一段段。dir 按亮度排
export function linkLines(dir, count, data = CONSTELLATIONS){
	const N = 40;
	const NEAR = 0.0087;
	const cell = new Map();
	const key = (x, y, z)=>(x + 64) * 16384 + (y + 64) * 128 + z + 64;
	for(let i = 0; i < count; i += 1){
		const k = key(Math.floor(dir[i * 3] * N), Math.floor(dir[i * 3 + 1] * N), Math.floor(dir[i * 3 + 2] * N));
		const at = cell.get(k);
		if(at){ at.push(i); }else{ cell.set(k, [i]); }
	}
	const known = new Map();
	const find = (ra, de)=>{
		const id = `${ra}|${de}`;
		if(known.has(id)){ return known.get(id); }
		const a = ra * Math.PI / 180;
		const d = de * Math.PI / 180;
		const v = [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
		const lo = v.map((x)=>Math.floor((x - NEAR) * N));
		const hi = v.map((x)=>Math.floor((x + NEAR) * N));
		let best = -1;
		let far = NEAR;
		for(let x = lo[0]; x <= hi[0]; x += 1){ for(let y = lo[1]; y <= hi[1]; y += 1){ for(let z = lo[2]; z <= hi[2]; z += 1){
			(cell.get(key(x, y, z)) || []).forEach((i)=>{
				const off = Math.hypot(dir[i * 3] - v[0], dir[i * 3 + 1] - v[1], dir[i * 3 + 2] - v[2]) + i * 2e-7;      // 同样近时取亮的
				if(off < far){ far = off; best = i; }
			});
		} } }
		known.set(id, best);
		return best;
	};
	const out = [];
	((data && data.constellations) || []).forEach((c)=>(c.lines || []).forEach((seg)=>{
		const ids = (seg || []).map((s)=>find(Number(s.ra), Number(s.decl)));
		for(let i = 1; i < ids.length; i += 1){ if(ids[i] >= 0 && ids[i - 1] >= 0 && ids[i] !== ids[i - 1]){ out.push([ids[i - 1], ids[i]]); } }
	}));
	return out;
}
// 中国星官的连线:端点有依巴谷编号,直接认。index(hip) → 第几颗(没有 = -1)
export function linkAsterisms(asterisms, index){
	const out = [];
	(asterisms || []).forEach((a)=>(a.lines || []).forEach(([p, q])=>{
		const s = a.stars[p] && a.stars[p].hip ? index(a.stars[p].hip) : -1;
		const t = a.stars[q] && a.stars[q].hip ? index(a.stars[q].hip) : -1;
		if(s >= 0 && t >= 0 && s !== t){ out.push([s, t, asterismColor(a)]); }
	}));
	return out;
}

// —— 着色器 ——
// 一颗星摆在哪(天空那个节点的坐标,米)。u_deep = (散开几成, 离现在几年, 大气还剩几成, 星淡入几成);u_sun = 太阳在哪
const PLACE = `uniform vec4 u_deep;
uniform vec3 u_sun;
uniform vec3 u_drift;
vec3 placed(vec3 pos, vec3 move, float far, out float base){
	vec3 v = pos + move * u_deep.y;
	float k = length(v);
	base = exp(mix(${Math.log(DOME).toFixed(7)}, far, u_deep.x));
	if(k < 1e-5){ return u_sun; }
	vec3 e = u_enu * normalize(v / k + u_drift * u_deep.z);
	e = normalize(mix(e, bend(e), u_deep.z));
	return u_sun + vec3(e.x, e.z, -e.y) * base * k;
}
vec4 projectAt(vec3 at, out float off){
	vec4 cam = viewMatrix * modelMatrix * vec4(at, 1.0);
	off = max(length(cam.xyz), 1e-3);
	vec4 c = projectionMatrix * cam;
	return c.w <= 1e-4 ? vec4(0.0, 0.0, -1.0, 0.0) : vec4(c.xy / c.w, 1.0, 1.0);
}`;
function swap(src, from, to, what){
	const out = src.replace(from, to);
	if(out === src){ throw new Error(`deepStars: ${what}`); }
	return out;
}
// 星点:天文馆的星点着色器,只换「在哪」与「几等」。没散开时与天上那一层逐点相同
export const DEEP_STAR_VS = [
	['layout(location=3) in vec4 a_color;', 'layout(location=3) in vec4 a_color;\nlayout(location=4) in float a_far;', 'attribute'],
	['void main(){', `${PLACE}\nuniform float u_open;\nvoid main(){`, 'place'],
	[/vec3 dir = normalize\(a_pos \+ a_move \* u_years \+ u_beta\);\s*vec4 p = project\(dir\);\s*float mag = a_mag;/, `float base, off;
	vec3 at = placed(a_pos, a_move, a_far, base), dir = a_pos;
	vec4 p = projectAt(at, off);
	bool sun = dot(a_pos, a_pos) < 0.5;
	float mag = a_mag + 5.0 * log(off / base) / 2.302585093;
	if(sun){ mag = max(mag, -2.0) + 40.0 * (1.0 - smoothstep(0.10, 0.30, off) * smoothstep(0.75, 1.0, u_deep.x)); }`, 'where'],
	['mag += u_extinct *', 'mag += u_deep.z * u_extinct *', 'air'],
	['float d = u_limit - mag;', 'float d = mix(max(u_limit, u_open), u_limit, u_deep.z) - mag;', 'limit'],
	['v_alpha *= 1.0 + u_twinkle.y * low * beat;', 'v_alpha *= (1.0 + u_deep.z * u_twinkle.y * low * beat) * u_deep.w;', 'twinkle'],
].reduce((src, [from, to, what])=>swap(src, from, to, what), STAR_VS);

// 连线:两端各是一颗星;穿到眼睛后面的那截裁掉,贴着脸的那截淡掉
const LINE_VS = `precision highp float;
layout(location=0) in vec3 a_a;
layout(location=1) in vec3 a_am;
layout(location=2) in vec3 a_b;
layout(location=3) in vec3 a_bm;
layout(location=4) in vec2 a_far;
layout(location=5) in vec4 a_ink;
uniform vec2 u_res;
uniform float u_dpr, u_width;
out vec4 v_ink;
out vec2 v_side;
out vec3 v_cam;
${PROJECT}
${PLACE}
void main(){
	vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
	float base;
	mat4 eye = viewMatrix * modelMatrix;
	vec3 A = (eye * vec4(placed(a_a, a_am, a_far.x, base), 1.0)).xyz, B = (eye * vec4(placed(a_b, a_bm, a_far.y, base), 1.0)).xyz;
	const float NEAR = -0.06;
	gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
	if(A.z > NEAR && B.z > NEAR){ return; }
	if(A.z > NEAR){ A = mix(A, B, (NEAR - A.z) / (B.z - A.z)); }
	if(B.z > NEAR){ B = mix(B, A, (NEAR - B.z) / (A.z - B.z)); }
	vec4 ca = projectionMatrix * vec4(A, 1.0), cb = projectionMatrix * vec4(B, 1.0);
	vec2 pa = ca.xy / ca.w * u_res * 0.5, pb = cb.xy / cb.w * u_res * 0.5, d = pb - pa;
	float len = length(d);
	if(len < 1e-3){ return; }
	d /= len;
	float w = u_width * u_dpr * 0.5, h = w + 1.0;
	v_side = vec2((q.y * 2.0 - 1.0) * h, w);
	v_ink = vec4(a_ink.rgb, a_ink.a * u_deep.w);
	v_cam = mix(A, B, q.x);
	vec2 at = mix(pa, pb, q.x) + vec2(-d.y, d.x) * v_side.x;
	float cw = mix(ca.w, cb.w, q.x);
	gl_Position = vec4(at / (u_res * 0.5) * cw, g_depth * cw, cw);
}`;
const LINE_FS = `precision highp float;
in vec4 v_ink;
in vec2 v_side;
in vec3 v_cam;
uniform float u_dark;
out vec4 o;
void main(){
	float a = clamp(v_side.y + 0.5 - abs(v_side.x), 0.0, 1.0) * min(1.0, v_side.y * 2.0 + 0.2) * v_ink.a * u_dark;
	a *= smoothstep(0.12, 0.9, length(v_cam));
	o = vec4(v_ink.rgb * a, a * 0.35);
}`;
// 名字:挂在各自那颗星下面,离得远近都一样大;那颗星此刻看上去有多亮,名字就有多清楚
const NAME_VS = `precision highp float;
layout(location=0) in vec3 a_pos;
layout(location=1) in vec3 a_move;
layout(location=2) in vec2 a_info;
layout(location=3) in vec4 a_uv;
layout(location=4) in vec2 a_size;
uniform float u_scale;
out vec2 v_uv;
out float v_a;
${PROJECT}
${PLACE}
void main(){
	vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
	float base;
	vec3 at = (modelMatrix * vec4(placed(a_pos, a_move, a_info.y, base), 1.0)).xyz, look = at - cameraPosition;
	float off = max(length(look), 1e-3);
	look /= off;
	bool sun = dot(a_pos, a_pos) < 0.5;
	float mag = a_info.x + 5.0 * log(off / base) / 2.302585093;
	v_a = (sun ? smoothstep(0.35, 0.8, off) : (1.0 - smoothstep(1.5, 2.6, mag))) * smoothstep(0.6, 1.0, u_deep.x);
	vec3 head = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
	vec3 up = normalize(mix(vec3(0.0, 1.0, 0.0), head, smoothstep(0.86, 0.97, abs(look.y))));
	vec3 r = normalize(cross(look, up)), u = cross(r, look);
	vec2 p = vec2(q.x - 0.5, -q.y) * a_size * u_scale - vec2(0.0, 0.011 + 0.004 * u_scale);
	vec4 c = projectionMatrix * vec4(mat3(viewMatrix) * (look + r * p.x + u * p.y), 0.0);
	v_uv = mix(a_uv.xy, a_uv.zw, q);
	gl_Position = v_a < 0.01 || a_size.x <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(c.xy, c.w * 0.998, c.w);
}`;
const NAME_FS = `precision highp float;
in vec2 v_uv;
in float v_a;
uniform sampler2D u_sheet;
out vec4 o;
void main(){ o = texture(u_sheet, v_uv) * v_a * 0.92; }`;

// —— 名字的那张图 ——
const SHEET = { w: 1024, h: 784, row: 56, font: 38 };
const FONT = uiFont('-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC"');
const nameMode = ()=>(getLang() === 'zh' ? (currentScriptMode() === 'hant' ? 'hant' : 'hans') : 'en');

// sky = 天空(合同 B)。每帧由宿主叫一次 tick(秒, { head })。
// 开着时(active)收掉天空自己的星、线、名字、地面与大气:sky.mute 的数 = 收掉几成(0 照旧,1 全收)。
// sky.deep 指向这里:点选、找位置时先问它(各星已不在天球上)
export function createDeepStars(sky){
	const { stage } = sky;
	let data = null;           // { pos, move, mag, ly, count, first(第一档几颗), links, hips }
	let art = null;            // { stars, lines, names, milky }
	let job = null;            // 正在备数据:一帧做一小段
	let want = 0;
	let s = 0;                 // 散开了多少
	let from = 0;
	let t = 1;
	let era = 0;
	let eraFrom = 0;
	let eraWant = 0;
	let eraT = 1;
	let fade = 0;              // 我们的星顶上来几成(天空自己那层同时淡出)
	let veil = 0;              // 大气收掉几成
	let muted = '';
	const home = [0, 1.6, 0];                 // 太阳(出发点)在哪 = 散开那一刻人的头(天空那个节点的坐标:转身时跟着转)
	const shift = [0, 0, 0];                  // 飞出去多远(米):星空反着挪
	const glide = [0, 0, 0];
	const head = new THREE.Vector3(0, 1.6, 0);
	const v3 = new THREE.Vector3();
	const inv = new THREE.Matrix4();
	const uni = { u_deep: { value: new THREE.Vector4(0, 0, 1, 0) }, u_sun: { value: new THREE.Vector3(0, 1.6, 0) }, u_drift: { value: new THREE.Vector3() }, u_open: { value: 7 }, u_dark: { value: 0.62 }, u_width: { value: 1.25 }, u_scale: { value: 1 } };

	const root = ()=>{ stage.root.updateWorldMatrix(true, false); return stage.root.matrixWorld; };
	const toLocal = (p)=>v3.set(p.x, p.y, p.z).applyMatrix4(inv.copy(root()).invert());
	const turnLocal = (d)=>v3.set(d.x, d.y, d.z).transformDirection(inv.copy(root()).invert());
	const active = ()=>s > 0.001 || want === 1 || era !== 0 || eraWant !== 0;
	const layers = ()=>(sky.engine && sky.engine.layers) || {};
	// 太阳在哪(天空那个节点的坐标):还贴在天幕上时就是人的头
	const centre = ()=>[0, 1, 2].map((k)=>head.getComponent(k) * (1 - s) + (home[k] + shift[k]) * s);
	const years = ()=>((sky.scn && sky.scn.years) || 0) + era;

	// —— 备数据(分帧) ——
	function* prepare(){
		const cat = sky.catalog;
		const tiers = [];
		for(let k = 0; k < TIERS; k += 1){ if(cat.tiers[k] && cat.tiers[k].detailed){ tiers.push(cat.tiers[k]); } }
		const count = tiers.reduce((n, d)=>n + d.count, 0) + 1;            // 末尾一颗是太阳
		const d = { count, first: tiers[0].count, tiers, pos: new Float32Array(count * 3), move: new Float32Array(count * 3), mag: new Float32Array(count), ly: new Float32Array(count), far: new Float32Array(count), color: new Uint8Array(count * 4) };
		yield 0;
		const tint = new Map();
		d.near = [];              // 指得到的候选:从太阳看就亮的,加上离得近、飞过去会变亮的
		let o = 0;
		for(let k = 0; k < tiers.length; k += 1){
			const src = tiers[k];
			d.pos.set(src.pos, o * 3);
			d.move.set(src.move, o * 3);
			d.mag.set(src.mag, o);
			for(let i = 0; i < src.count; i += 1){
				const ly = lightYears(src.view.getUint16(i * src.stride + 20, true) * 0.02);
				d.ly[o + i] = ly;
				d.far[o + i] = Math.log((ly || UNKNOWN_LY) * M_PER_LY);
				if(src.mag[i] <= PICK_MAG + 0.4 || (ly > 0 && ly < 130 && src.mag[i] < 7.5)){ d.near.push(o + i); }
				const c = Math.round(src.bv[i] * 50);
				let rgb = tint.get(c);
				if(!rgb){ rgb = temperatureRgb(starTemperature(src.bv[i])).map((x)=>Math.round(x * 255)); tint.set(c, rgb); }
				const a = (o + i) * 4;
				d.color[a] = rgb[0]; d.color[a + 1] = rgb[1]; d.color[a + 2] = rgb[2]; d.color[a + 3] = 255;
				if(i % CHUNK === CHUNK - 1){ yield 0; }
			}
			o += src.count;
			yield 0;
		}
		d.ly[o] = 10 * PARSEC_LY;
		d.far[o] = Math.log(d.ly[o] * M_PER_LY);
		d.mag[o] = SUN_MAG;
		d.color.set([255, 242, 214, 255], o * 4);
		const index = (hip)=>{ const at = cat.hip.get(hip); return at && at[0] < tiers.length ? at[1] + (at[0] ? tiers[0].count : 0) : -1; };
		d.western = linkLines(tiers[0].pos, tiers[0].count, { constellations: cat.lines || CONSTELLATIONS.constellations });
		yield 0;
		d.chinese = linkAsterisms(cat.asterisms, index);
		data = d;
		yield 0;
		build();
		yield 0;
		wire();
		yield 0;
		// 星点与连线的着色器先在后台编好,才接过天空自己的那一层
		const made = [art.stars, art.lines].map((m)=>compileAhead(stage.renderer, m));
		for(let k = 0; k < made.length; k += 1){ while(!made[k]()){ yield 0; } }
		art.ready = true;
		const step = letter();
		while(!step.next().done){ yield 0; }
		while(art.names && !art.named()){ yield 0; }
	}
	const mesh = (geo, vs, fs, uniforms, order, Kind)=>{
		const m = stage.mesh(geo, stage.glaze(vs, fs, { ...stage.view, u_enu: stage.sky.u_enu, u_proj: stage.sky.u_proj, ...uni, ...uniforms }), order, Kind);
		m.visible = false;
		return m;
	};
	// 亮度(u_gain)用自己的:天空那一份在走进星空时收到零
	const build = ()=>{
		const g = new THREE.BufferGeometry();
		g.setAttribute('a_pos', new THREE.BufferAttribute(data.pos, 3));
		g.setAttribute('a_move', new THREE.BufferAttribute(data.move, 3));
		g.setAttribute('a_mag', new THREE.BufferAttribute(data.mag, 1));
		g.setAttribute('a_color', new THREE.BufferAttribute(data.color, 4, true));
		g.setAttribute('a_far', new THREE.BufferAttribute(data.far, 1));
		g.setDrawRange(0, data.count);
		art = { stars: mesh(g, DEEP_STAR_VS, STAR_FS, { u_beta: { value: new THREE.Vector3() }, u_years: { value: 0 }, u_gain: { value: 1 }, u_extinct: { value: 0.2 }, u_twinkle: { value: new THREE.Vector2(0, 0.16) } }, ORDER.star, THREE.Points), lines: null, names: null, milky: null, set: '', ready: false };
		art.stars.name = 'quest-deep-stars';
		// 每扇窗(两眼、放大镜)看得见几等各不相同,画之前问一次
		art.stars.onBeforeRender = ()=>{ const v = stage.at; uni.u_open.value = magnitudeLimitForFov(v ? v.fov : 60, Math.max(6.6, (stage.opts && stage.opts.baseLimit) || 0)); };
	};
	// 连线:天空上开着哪一套就散哪一套(都没开就用西方星座)
	const setOf = ()=>{ const l = layers(); const cn = !!l.xingguan; return cn && l.constellationLines ? 'both' : (cn ? 'chinese' : 'western'); };
	const wire = ()=>{
		const set = setOf();
		if(art.set === set){ return; }
		art.set = set;
		const segs = [...(set === 'chinese' ? [] : data.western), ...(set === 'western' ? [] : data.chinese)];
		const n = segs.length;
		const a = { a_a: new Float32Array(n * 3), a_am: new Float32Array(n * 3), a_b: new Float32Array(n * 3), a_bm: new Float32Array(n * 3), a_far: new Float32Array(n * 2) };
		const color = new Uint8Array(n * 4);
		segs.forEach(([p, q, c], i)=>{
			for(let k = 0; k < 3; k += 1){
				a.a_a[i * 3 + k] = data.pos[p * 3 + k]; a.a_am[i * 3 + k] = data.move[p * 3 + k];
				a.a_b[i * 3 + k] = data.pos[q * 3 + k]; a.a_bm[i * 3 + k] = data.move[q * 3 + k];
				color[i * 4 + k] = (c || PALETTE.constellation)[k];
			}
			a.a_far[i * 2] = data.far[p]; a.a_far[i * 2 + 1] = data.far[q];
			color[i * 4 + 3] = 255;
		});
		const g = new THREE.InstancedBufferGeometry();
		g.setIndex([0, 1, 2, 2, 1, 3]);
		Object.keys(a).forEach((k)=>g.setAttribute(k, new THREE.InstancedBufferAttribute(a[k], k === 'a_far' ? 2 : 3)));
		g.setAttribute('a_ink', new THREE.InstancedBufferAttribute(color, 4, true));
		g.instanceCount = n;
		if(art.lines){ art.lines.geometry.dispose(); art.lines.geometry = g; return; }      // 只换线:材质留着,着色器不用重编
		art.lines = mesh(g, LINE_VS, LINE_FS, {}, ORDER.line);
		art.lines.name = 'quest-deep-lines';
	};
	// 名字:太阳,加上最亮的、最近的有专名的那几十颗。写在一张图上,一帧写几个
	function* letter(){
		if(typeof document === 'undefined'){ return; }
		const cat = sky.catalog;
		const mode = nameMode();
		const picks = [];
		const seen = new Set();
		const take = (i)=>{
			const star = i < data.first ? cat.star(0, i) : cat.star(1, i - data.first);
			if(!star || !star.info || !star.info.names.length || picks.length >= NAMES){ return; }
			const text = toDisplayScript(starName(star, mode));
			if(!text || seen.has(text)){ return; }      // 双星两颗同名:只写一个
			seen.add(text);
			picks.push([i, text]);
		};
		for(let i = 0; i < data.first && picks.length < NAMES - 14; i += 1){ take(i); }
		yield 0;
		data.near.filter((i)=>data.ly[i] > 0 && data.ly[i] < 30).sort((a, b)=>data.ly[a] - data.ly[b]).forEach(take);
		picks.unshift([data.count - 1, L('太阳', 'Sun')]);
		const canvas = document.createElement('canvas');
		canvas.width = SHEET.w;
		canvas.height = SHEET.h;
		const g = canvas.getContext('2d');
		if(!g){ return; }
		const n = picks.length;
		const a = { a_pos: [3, new Float32Array(n * 3)], a_move: [3, new Float32Array(n * 3)], a_info: [2, new Float32Array(n * 2)], a_uv: [4, new Float32Array(n * 4)], a_size: [2, new Float32Array(n * 2)] };
		let x = 0;
		let y = 0;
		let put = 0;
		for(let k = 0; k < n; k += 1){
			const [i, text] = picks[k];
			g.font = `500 ${SHEET.font}px ${FONT}`;
			g.textBaseline = 'middle';
			const w = Math.min(420, Math.ceil(g.measureText(text).width) + 20);
			if(x + w > SHEET.w){ x = 0; y += SHEET.row; }
			if(y + SHEET.row > SHEET.h){ break; }
			g.shadowColor = 'rgba(4,6,12,0.9)';
			g.shadowBlur = 7;
			g.fillStyle = k ? '#ded4c0' : '#ffe2a8';
			g.fillText(text, x + 10, y + SHEET.row / 2, 400);
			for(let c = 0; c < 3; c += 1){ a.a_pos[1][k * 3 + c] = data.pos[i * 3 + c]; a.a_move[1][k * 3 + c] = data.move[i * 3 + c]; }
			a.a_info[1].set([data.mag[i], data.far[i]], k * 2);
			a.a_uv[1].set([x / SHEET.w, 1 - y / SHEET.h, (x + w) / SHEET.w, 1 - (y + SHEET.row) / SHEET.h], k * 4);
			const px = Math.PI / 180 / SHEET.font;                  // 字高 = 一度(再乘「名牌多大」)
			a.a_size[1].set([w * px, SHEET.row * px], k * 2);
			x += w + 2;
			put += 1;
			if(k % 5 === 4){ yield 0; }
		}
		const tex = new THREE.CanvasTexture(canvas);
		tex.colorSpace = THREE.NoColorSpace;
		tex.premultiplyAlpha = true;
		tex.generateMipmaps = true;
		tex.minFilter = THREE.LinearMipmapLinearFilter;
		const geo = new THREE.InstancedBufferGeometry();
		geo.setIndex([0, 1, 2, 2, 1, 3]);
		Object.keys(a).forEach((k)=>geo.setAttribute(k, new THREE.InstancedBufferAttribute(a[k][1], a[k][0])));
		geo.instanceCount = put;
		if(art.names){
			const sheet = art.names.material.uniforms.u_sheet;
			sheet.value.dispose();
			sheet.value = tex;
			art.names.geometry.dispose();
			art.names.geometry = geo;
			return;
		}
		const names = mesh(geo, NAME_VS, NAME_FS, { u_sheet: { value: tex } }, ORDER.name);
		names.name = 'quest-deep-names';
		art.names = names;
		art.named = compileAhead(stage.renderer, names);
	}
	// 银河:天空那一条淡出去的同时自己照原样淡入一条(同一张图、同一张网格),散开后留淡淡一层
	const milky = ()=>{
		if(art.milky || !stage.milky){ return; }
		art.milky = mesh(stage.milky.geometry, MILKY_VS, MILKY_FS, { u_milky: stage.milky.material.uniforms.u_milky, u_gain: { value: 0 } }, ORDER.milky);
		art.milky.name = 'quest-deep-milky';
	};

	// 换了语言、简繁:名字重写(分帧)
	let again = false;             // 正写着又换了:写完再来一遍
	const repaint = ()=>{ if(!art){ return; } if(job){ again = true; }else{ job = letter(); } };
	let sized = 0;
	const offScript = watchChartScript(repaint);
	const offLang = onLangChange(repaint);

	const ready = ()=>!!(sky.catalog && sky.catalog.tiers && sky.catalog.tiers[0]);
	const working = ()=>!!(art && art.ready);
	// 开始备数据:第二档没读过就先去读,读不到也照样用头一档
	let asked = null;
	let early = false;         // 还没人要,先备着
	const start = ()=>{
		if(data || job || !ready()){ return; }
		if(!asked){
			asked = 'wait';
			const p = sky.catalog.tiers[1] || !sky.catalog.loadTier ? Promise.resolve() : sky.catalog.loadTier(1);
			p.then(()=>{ asked = 'go'; }, ()=>{ asked = 'go'; });
		}
		if(asked === 'go'){ job = prepare(); }
	};
	const mute = (next)=>{
		const key = Object.values(next).map((v)=>v.toFixed(3)).join();
		if(key === muted){ return; }
		muted = key;
		sky.mute(next);
	};
	const quiet = ()=>mute({ stars: 0, lines: 0, labels: 0, ground: 0, air: 0 });

	// 指得到的候选此刻各在哪(J2000 坐标,离太阳几米;第四个数 = 从太阳看过去有多远):散开多少、年代变了才重算,与人在哪无关,两只手共用一份
	const spots = { at: null, s: -1, y: 0 };
	const placedNear = ()=>{
		const y = years();
		if(spots.at && spots.s === s && Math.abs(spots.y - y) < 40){ return spots.at; }
		const { near, pos, move, far } = data;
		const at = spots.at || (spots.at = new Float32Array(near.length * 4));
		const dome = Math.log(DOME) * (1 - s);
		for(let k = 0; k < near.length; k += 1){
			const i = near[k], j = i * 3, r = Math.exp(dome + far[i] * s);
			at[k * 4] = (pos[j] + move[j] * y) * r;
			at[k * 4 + 1] = (pos[j + 1] + move[j + 1] * y) * r;
			at[k * 4 + 2] = (pos[j + 2] + move[j + 2] * y) * r;
			at[k * 4 + 3] = r;
		}
		spots.s = s;
		spots.y = y;
		return at;
	};
	// 天文馆选中的那个({ kind:'star', star }、{ kind:'body', id })或一颗星 → 第几颗;不归这里管 = -1
	const indexOf = (target)=>{
		if(!data || !target){ return -1; }
		if(typeof target === 'number'){ return target >= 0 && target < data.count ? target : -1; }
		if(target.kind === 'body'){ return target.id === 'Sun' ? data.count - 1 : -1; }
		const star = target.star || target;
		if(star.tier === 0){ return star.index < data.first ? star.index : -1; }
		return star.tier === 1 && data.tiers.length > 1 ? data.first + star.index : -1;
	};
	const placeOf = (i)=>{
		const c = centre();
		if(i === data.count - 1){ return v3.set(c[0], c[1], c[2]).applyMatrix4(root()); }
		const { dir, far } = drift(data.pos, data.move, i, years());
		const e = sky.scn.toHor;
		const h = [e[0] * dir[0] + e[1] * dir[1] + e[2] * dir[2], e[3] * dir[0] + e[4] * dir[1] + e[5] * dir[2], e[6] * dir[0] + e[7] * dir[1] + e[8] * dir[2]];
		const r = radiusAt(data.ly[i], s) * far;
		return v3.set(c[0] + h[0] * r, c[1] + h[2] * r, c[2] - h[1] * r).applyMatrix4(root());
	};

	const api = {
		get ready(){ return ready(); },
		get open(){ return want === 1; },           // 要散开 / 已散开
		get amount(){ return s; },
		get era(){ return eraWant; },
		get now(){ return era; },
		get busy(){ return t < 1 || eraT < 1 || !!job; },
		get active(){ return active(); },
		// 太阳此刻在哪(场景,米)
		centre(){ const c = centre(); v3.set(c[0], c[1], c[2]).applyMatrix4(root()); return { x: v3.x, y: v3.y, z: v3.z }; },
		// 散开(at = 人此刻的头,场景坐标)/ 收回天幕
		spread(on, at = null){
			if(!ready() || (on ? 1 : 0) === want){ return want === 1; }
			want = on ? 1 : 0;
			from = s;
			t = 0;
			if(on){
				const h = toLocal(at || headOf(sky));
				home[0] = h.x; home[1] = h.y; home[2] = h.z;
				shift.fill(0);
				glide.fill(0);
			}
			return want === 1;
		},
		// 先把数据与着色器备好,不改画面
		warm(){ early = true; },
		travel(y){ if(ready() && y !== eraWant){ eraFrom = era; eraWant = y; eraT = 0; } return eraWant; },
		// 朝 look(场景里的单位方向)飞 ly 光年:星空迎面过来
		fly(look, ly){
			if(want !== 1){ return; }
			const d = turnLocal(look);
			[d.x, d.y, d.z].forEach((v, k)=>{ glide[k] -= v * ly * M_PER_LY; });
			const next = Math.hypot(shift[0] + glide[0], shift[1] + glide[1], shift[2] + glide[2]);
			const most = FAR_LY * M_PER_LY;
			if(next > most){ shift.forEach((v, k)=>{ glide[k] = (v + glide[k]) * most / next - v; }); }
		},
		goHome(){ shift.forEach((v, k)=>{ glide[k] = -v; }); },
		// 离太阳多远(光年)
		away(eye = null){ if(s < 0.5){ return 0; } const c = api.centre(); const e = eye || headOf(sky); return Math.hypot(e.x - c.x, e.y - c.y, e.z - c.z) / M_PER_LY; },
		tick(dt = 0, { head: at = null } = {}){
			if(!sky.scn){ return; }
			if(job && job.next().done){ job = null; if(again){ again = false; job = letter(); } }
			if(early){ start(); }
			if(!active() && !fade && !veil){ if(muted){ quiet(); muted = ''; } return; }
			start();
			if(!working()){ return; }       // 数据还在备:天空照旧,备好了再动
			const h = toLocal(at || headOf(sky));
			head.set(h.x, h.y, h.z);
			const on = active();
			fade = clamp(fade + (on ? dt : -dt) / 0.35, 0, 1);
			veil = clamp(veil + (on ? dt : -dt) / VEIL_S, 0, 1);
			if(t < 1){ t = Math.min(1, t + dt / OPEN_S); s = from + (want - from) * ease(t); }
			if(eraT < 1){ eraT = Math.min(1, eraT + dt / ERA_S); era = eraT >= 1 ? eraWant : eraFrom + (eraWant - eraFrom) * ease(eraT); }
			const k = 1 - Math.exp(-dt * 2.2);
			for(let i = 0; i < 3; i += 1){ shift[i] += glide[i] * k; glide[i] -= glide[i] * k; }

			const shown = fade > 0;
			const air = 1 - ease(veil);
			const scn = sky.scn;
			const c = centre();
			const starsOn = layers().stars !== false || s > 0;
			uni.u_deep.value.set(s, years(), air, fade);
			uni.u_sun.value.set(c[0], c[1], c[2]);
			uni.u_drift.value.set(scn.beta[0], scn.beta[1], scn.beta[2]);
			const u = art.stars.material.uniforms;
			const base = stage.starMat && stage.starMat.uniforms;
			if(base){ u.u_extinct.value = base.u_extinct.value; u.u_twinkle.value.copy(base.u_twinkle.value); }
			art.stars.visible = shown && starsOn;
			wire();
			uni.u_dark.value = 0.62 - 0.12 * s;
			art.lines.visible = shown;
			if(art.names){
				sized -= dt;
				if(sized <= 0){ sized = 0.5; uni.u_scale.value = labelDeg(readLabelSize()) || 1; }      // 面板里能改;读存储不便宜,半秒看一眼
				art.names.visible = art.named() && shown && s > 0.6 && layers().starNames !== false;
			}
			milky();
			if(art.milky){
				const g = (0.62 - 0.30 * s) * ease(fade) * (layers().milkyWay === false ? 0 : 1);
				art.milky.material.uniforms.u_gain.value = g;
				art.milky.visible = shown && g > 0.01 && !stage.plain;
			}
			mute({ stars: fade, lines: fade, labels: fade, ground: s, air: ease(veil) });
			if(!on && !fade && !veil){ api.reset(); }
		},
		// 那颗星此刻在场景里的位置(米);target = 天文馆的星(tier、index),或太阳
		position(target){
			const i = indexOf(target);
			if(i < 0 || !sky.scn){ return null; }
			const p = placeOf(i);
			return { x: p.x, y: p.y, z: p.z };
		},
		// 离太阳几光年;没有可靠的距离 = null
		light(target){ const i = indexOf(target); return i >= 0 && data.ly[i] > 0 ? data.ly[i] : null; },
		// 射线指着哪颗(看上去够亮的);散开后各星不在天球上,按真位置比夹角。返回天文馆的星,没有 = null
		pick(ray, widen = 1){
			if(!data || !sky.scn){ return null; }
			const c = centre();
			const o = toLocal(ray.origin);
			const lo = [o.x - c[0], o.y - c[1], o.z - c[2]];
			const d = turnLocal(ray.direction);
			const [ox, oy, oz] = applyT(sky.scn.toHor, [lo[0], -lo[2], lo[1]]);
			const [rx, ry, rz] = applyT(sky.scn.toHor, [d.x, -d.z, d.y]);
			// 看上去几等按眼睛算,不按手
			const [hx, hy, hz] = applyT(sky.scn.toHor, [head.x - c[0], c[2] - head.z, head.y - c[1]]);
			const [, , , , , , ux, uy, uz] = sky.scn.toHor;
			const land = sky.hidden(DOWN);                    // 地面还画着(只换了年代、没散开):地平线下的挡住了,不认
			const at = placedNear();
			const cosMax = Math.cos(1.8 * widen * Math.PI / 180), cos2 = cosMax * cosMax;
			let best = -1;
			let score = Infinity;
			for(let k = 0; k < at.length; k += 4){
				const x = at[k] - ox, y = at[k + 1] - oy, z = at[k + 2] - oz;
				const to = x * rx + y * ry + z * rz;
				if(to <= 0){ continue; }
				const l2 = x * x + y * y + z * z;
				if(to * to < cos2 * l2){ continue; }
				const l = Math.sqrt(l2), i = data.near[k >> 2];
				if(land && x * ux + y * uy + z * uz < -0.005 * l){ continue; }
				const mag = magFrom(data.mag[i], at[k + 3], Math.hypot(at[k] - hx, at[k + 1] - hy, at[k + 2] - hz));
				if(mag > PICK_MAG){ continue; }
				const q = Math.acos(Math.min(1, to / l)) * 57.3 + 0.12 * mag;
				if(q < score){ score = q; best = i; }
			}
			if(best < 0){ return null; }
			return best < data.first ? sky.catalog.star(0, best) : sky.catalog.star(1, best - data.first);
		},
		// 立刻回到平常的天空
		reset(){
			want = 0; s = 0; t = 1; era = 0; eraWant = 0; eraT = 1; fade = 0; veil = 0;
			shift.fill(0);
			glide.fill(0);
			if(art){ [art.stars, art.lines, art.names, art.milky].forEach((m)=>{ if(m){ m.visible = false; } }); }
			if(muted){ quiet(); muted = ''; }
		},
		repaint,
		check: ()=>({ s, era, away: Math.hypot(shift[0], shift[1], shift[2]) / M_PER_LY, lines: art && art.lines ? art.lines.geometry.instanceCount : 0, stars: data ? data.count : 0, names: art && art.names ? art.names.geometry.instanceCount : 0, on: !!(art && art.stars.visible), busy: api.busy }),
		dispose(){
			api.reset();
			offScript();
			offLang();
			job = null;
			if(art){
				if(art.names){ art.names.material.uniforms.u_sheet.value.dispose(); }
				[art.stars, art.lines, art.names, art.milky].forEach((m)=>{ if(m){ if(m !== art.milky){ m.geometry.dispose(); } m.material.dispose(); stage.root.remove(m); } });
				art = null;
			}
			data = null;
			if(sky.deep === api){ sky.deep = null; }
		},
	};
	sky.deep = api;
	return api;
}
