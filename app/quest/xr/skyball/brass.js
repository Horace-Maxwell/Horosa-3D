// 浑天仪(立体)· 铜件:黄道带两道边环、赤道环、子午环、地平环(宽边、倒角)、自转轴、底座。
// 全部并成一张网格一次画完;每个顶点记着自己属于哪个坐标系、哪一件,换时刻只换矩阵,开关只改一排开关数。
import * as THREE from 'three';
import { FRAME, rgb } from './frames';
import { HEAD, TAIL, paint, meshOf, ORDER } from './glsl';
import { RING_IN, RING_OUT, RING_TOP } from './drawings';

// 件号:开关与配色都按它取
export const PART = { zodiac: 0, equator: 1, meridian: 2, plate: 3, rim: 4, axis: 5, stand: 6 };
const PARTS = 7;

class Forge{
	constructor(){ this.pos = []; this.nor = []; this.info = []; this.idx = []; }

	get at(){ return this.pos.length / 3; }

	vert(p, n, frame, part){ this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); this.info.push(frame, part); }

	/** 绕 z 轴转一圈的环。profile = 截面(逆时针),每点 [离轴多远, 高, 法线离轴, 法线高];相邻两点同一处换法线 = 棱 */
	ring(profile, frame, part, turns = 144, place = (p)=>p){
		const base = this.at, m = profile.length;
		for(let i = 0; i <= turns; i += 1){
			const a = i / turns * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
			profile.forEach(([r, h, nr, nh])=>this.vert(place([c * r, s * r, h]), place([c * nr, s * nr, nh]), frame, part));
		}
		for(let i = 0; i < turns; i += 1){
			for(let j = 0; j < m; j += 2){ const a = base + i * m + j, b = a + 1, c = a + m, d = b + m; this.idx.push(a, c, b, b, c, d); }
		}
	}

	/** 沿一串点的细管 */
	tube(pts, radius, frame, part, sides = 10){
		const base = this.at;
		let u = null;
		pts.forEach((p, i)=>{
			const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)], t = norm([q[0] - o[0], q[1] - o[1], q[2] - o[2]]);
			u = u ? norm(sub(u, scale(t, dot(u, t)))) : norm(cross(t, Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
			const v = cross(t, u), r = typeof radius === 'function' ? radius(i / (pts.length - 1)) : radius;
			for(let k = 0; k <= sides; k += 1){ const a = k / sides * Math.PI * 2, n = [0, 1, 2].map((x)=>u[x] * Math.cos(a) + v[x] * Math.sin(a)); this.vert([p[0] + n[0] * r, p[1] + n[1] * r, p[2] + n[2] * r], n, frame, part); }
		});
		const m = sides + 1;
		for(let i = 0; i < pts.length - 1; i += 1){ for(let k = 0; k < sides; k += 1){ const a = base + i * m + k; this.idx.push(a, a + 1, a + m, a + 1, a + m + 1, a + m); } }
	}

	knob(at, r, frame, part, seg = 14){
		const base = this.at;
		for(let i = 0; i <= seg; i += 1){ const b = (i / seg - 0.5) * Math.PI; for(let k = 0; k <= seg; k += 1){ const a = k / seg * Math.PI * 2, n = [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]; this.vert([at[0] + n[0] * r, at[1] + n[1] * r, at[2] + n[2] * r], n, frame, part); } }
		const m = seg + 1;
		for(let i = 0; i < seg; i += 1){ for(let k = 0; k < seg; k += 1){ const a = base + i * m + k; this.idx.push(a, a + 1, a + m, a + 1, a + m + 1, a + m); } }
	}

	geometry(){
		const g = new THREE.BufferGeometry();
		g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
		g.setAttribute('a_normal', new THREE.Float32BufferAttribute(this.nor, 3));
		g.setAttribute('a_info', new THREE.Float32BufferAttribute(this.info, 2));
		g.setIndex(this.at > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
		return g;
	}
}
const dot = (a, b)=>a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b)=>[a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, k)=>[a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b)=>[a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a)=>{ const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// 方截面、四角倒角的环:离轴 r0…r1,高 h0…h1
function boxed(r0, r1, h0, h1, bevel){
	const k = Math.SQRT1_2, c = [[r1, h0 + bevel, 1, 0], [r1, h1 - bevel, 1, 0], [r1, h1 - bevel, k, k], [r1 - bevel, h1, k, k], [r1 - bevel, h1, 0, 1], [r0 + bevel, h1, 0, 1], [r0 + bevel, h1, -k, k], [r0, h1 - bevel, -k, k], [r0, h1 - bevel, -1, 0], [r0, h0 + bevel, -1, 0], [r0, h0 + bevel, -k, -k], [r0 + bevel, h0, -k, -k], [r0 + bevel, h0, 0, -1], [r1 - bevel, h0, 0, -1], [r1 - bevel, h0, k, -k], [r1, h0 + bevel, k, -k]];
	return c;
}
// 贴着球面、纬度 lat 处的一道环:径向厚 t、沿球面宽 w。截面随纬度斜过去,正贴着球
function band(lat, t, w, r = 1){
	const b = lat * Math.PI / 180, c = Math.cos(b), s = Math.sin(b), bevel = Math.min(t, w) * 0.3;
	return boxed(r, r + t, -w / 2, w / 2, bevel).map(([x, y, nx, ny])=>[x * c - y * s, x * s + y * c, nx * c - ny * s, nx * s + ny * c]);
}

const LEGS = 4, FOOT = -1.13, SPREAD = 0.52;
export function forgeAll(){
	const f = new Forge();
	[-7.35, 7.35].forEach((lat)=>f.ring(band(lat, 0.010, 0.009, 1.001), FRAME.ecl, PART.zodiac));
	f.ring(band(0, 0.007, 0.0065, 1.002), FRAME.eq, PART.equator);
	// 子午环竖着:绕东西轴转一圈。比别的环大一点,从地平环的缺口里穿过去
	f.ring(band(0, 0.011, 0.012, 1.002), FRAME.hor, PART.meridian, 160, (p)=>[p[2], p[0], p[1]]);
	f.ring(boxed(RING_IN, RING_OUT, -RING_TOP, RING_TOP, 0.0022), FRAME.hor, PART.plate, 180);
	[[RING_IN - 0.004, RING_IN + 0.004], [RING_OUT - 0.005, RING_OUT + 0.005]].forEach(([a, b])=>f.ring(boxed(a, b, -RING_TOP - 0.002, RING_TOP + 0.002, 0.0022), FRAME.hor, PART.rim, 180));
	f.tube([[0, 0, -0.284], [0, 0, 0.284]], 0.0042, FRAME.eq, PART.axis);
	[1, -1].forEach((s)=>{ f.knob([0, 0, s * 0.288], 0.0085, FRAME.eq, PART.axis); f.knob([0, 0, s * 1.018], 0.014, FRAME.eq, PART.axis); });
	// 底座:四条弯腿托住地平环,落在一圈脚环上
	for(let i = 0; i < LEGS; i += 1){
		const a = (i + 0.5) / LEGS * Math.PI * 2, pts = [];
		for(let k = 0; k <= 26; k += 1){ const t = k / 26, bow = 1.138 - (1.138 - SPREAD) * (t ** 2.1), h = -RING_TOP + (FOOT + RING_TOP) * (1 - (1 - t) ** 1.35); pts.push([Math.cos(a) * bow, Math.sin(a) * bow, h]); }
		f.tube(pts, (t)=>0.0125 - 0.004 * Math.sin(t * Math.PI), FRAME.hor, PART.stand);
		f.knob([Math.cos(a) * 1.138, Math.sin(a) * 1.138, -RING_TOP - 0.012], 0.019, FRAME.hor, PART.stand);
		f.knob([Math.cos(a) * SPREAD, Math.sin(a) * SPREAD, FOOT], 0.021, FRAME.hor, PART.stand);
	}
	f.ring(boxed(SPREAD - 0.016, SPREAD + 0.016, FOOT - 0.012, FOOT + 0.012, 0.005), FRAME.hor, PART.stand, 96);
	f.ring(boxed(0.0, 0.055, FOOT - 0.010, FOOT + 0.010, 0.004), FRAME.hor, PART.stand, 40);
	for(let i = 0; i < LEGS; i += 1){ const a = (i + 0.5) / LEGS * Math.PI * 2; f.tube([[0, 0, FOOT], [Math.cos(a) * SPREAD, Math.sin(a) * SPREAD, FOOT]], 0.0075, FRAME.hor, PART.stand, 8); }
	return f.geometry();
}

const VS = `${HEAD}
layout(location=0) in vec3 position;
in vec3 a_normal;
in vec2 a_info;
uniform float u_show[${PARTS}];
uniform vec3 u_tone[${PARTS}];
out vec3 v_normal, v_eye, v_tone;
void main(){
	int part = int(a_info.y + 0.5);
	mat3 F = u_frames[int(a_info.x + 0.5)];
	vec3 w = worldOf(F * position);
	v_normal = mat3(modelMatrix) * (F * a_normal);
	v_eye = cameraPosition - w;
	v_tone = u_tone[part];
	gl_Position = u_show[part] < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : clipOf(w);
}`;
// 铜在暗处的样子:主要靠映出来的光 —— 上方一片柔光、侧面一道亮边、地平线附近一圈暖色,暗面留一点底色不发黑
export const METAL = `vec3 metal(vec3 N, vec3 V, vec3 tone){
	vec3 R = reflect(-V, N);
	float up = smoothstep(-0.7, 0.8, R.y);
	float box = smoothstep(0.80, 0.97, dot(R, normalize(vec3(-0.46, 0.80, 0.38))));
	float strip = smoothstep(0.86, 0.985, dot(R, normalize(vec3(0.82, 0.22, 0.52)))) * 0.55;
	float belt = exp(-R.y * R.y * 14.0) * 0.20;
	float wrap = max(0.0, dot(N, normalize(vec3(-0.35, 0.85, 0.40))) * 0.5 + 0.5);
	float edge = pow(1.0 - max(0.0, dot(N, V)), 4.0) * 0.22;
	vec3 c = tone * (0.13 + 0.30 * wrap * wrap + 0.34 * up + belt + edge) + mix(tone, vec3(1.0, 0.97, 0.90), 0.45) * (box * 0.62 + strip * 0.45);
	return min(c, vec3(1.0));
}`;
const FS = `${TAIL}
in vec3 v_normal, v_eye, v_tone;
${METAL}
void main(){
	vec3 V = normalize(v_eye), N = normalize(v_normal);
	if(dot(N, V) < 0.0){ N = -N; }
	o = vec4(metal(N, V, v_tone), 1.0);
}`;

export class Brass{
	constructor(shared){
		this.show = new Float32Array(PARTS);
		this.tone = new Float32Array(PARTS * 3);
		this.material = paint(VS, FS, { ...shared, u_show: { value: this.show }, u_tone: { value: this.tone } }, { depthWrite: true, side: THREE.DoubleSide, blending: THREE.NoBlending });
		this.geometry = forgeAll();
		this.mesh = meshOf(this.geometry, this.material, ORDER.brass);
	}

	color(pal){
		const gold = rgb(pal.gold), soft = rgb(pal.soft), ground = rgb(pal.ground);
		const warm = (c, k)=>c.map((x, i)=>x * k * [1, 0.93, 0.78][i]);
		[[PART.zodiac, warm(gold, 1)], [PART.equator, soft.map((x)=>x * 0.86)], [PART.meridian, soft.map((x, i)=>x * 0.62 + gold[i] * 0.2)], [PART.plate, pal.dark ? ground.map((x, i)=>x * 1.6 + gold[i] * 0.055) : ground], [PART.rim, warm(gold, 1)], [PART.axis, warm(gold, 0.95)], [PART.stand, warm(gold, 0.74)]].forEach(([k, c])=>this.tone.set(c, k * 3));
	}

	/** 哪几件露着 */
	reveal(L, { inside, disc, tilted }){
		const on = (k, v)=>{ this.show[PART[k]] = v ? 1 : 0; };
		on('zodiac', !disc && L.zodiac); on('equator', !disc && L.equator); on('meridian', !disc && L.meridian);
		on('plate', !disc && L.horizon && !inside); on('rim', !disc && L.horizon && !inside);
		on('axis', !disc && L.axis && L.earth && !inside); on('stand', !disc && L.horizon && !inside && !tilted);
		this.mesh.visible = this.show.some((x)=>x > 0);
	}

	dispose(){ this.geometry.dispose(); this.material.dispose(); }
}
