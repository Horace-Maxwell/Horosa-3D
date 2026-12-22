// 走进星空:星座从天幕上散开,每颗星退到它真实的距离(一米 = 八光年)。头动一动,近的星就错开;往前飞几十光年,
// 近处的星变亮变暗、星座走样,回头看太阳是一颗小星。还能把时间拨前拨后十万年:每颗星按自己的自行走,北斗慢慢散架。
// 距离与自行来自依巴谷与盖亚的测量(app/assets/sky/star3d.bin,做法见 scripts/sky/make_star3d.py)。
// 星点由 skyStars 的着色器摆位置;这里管状态、星座连线(同样摆到真实距离上)、指向与读数。
import CONSTELLATIONS from '../../data/constellationLines.json';

export const M_PER_LY = 1 / 8;
export const UNKNOWN_LY = 900;       // 没有可靠视差的四十几颗:都很远
export const ERAS = [-100000, -50000, 0, 50000, 100000];
export const FLY_LY = 16;            // 飞一下走多远
const DOME = 780;                    // 天幕上星点的半径(与天文馆 STAR_RADIUS 一致)
const UAS = 4.8481368e-12;           // 微角秒 → 弧度
const OPEN_S = 3.2;                  // 散开 / 收回用多久
const ERA_S = 7;
const WIRE_DEG = 0.075;
const ease = (t)=>t * t * (3 - 2 * t);

// star3d.bin → { ly, pm(每年多少弧度,J2000 直角坐标) };大小对不上返回 null
export function decode3d(buf, count){
	if(!buf || buf.byteLength !== count * 16){ return null; }
	const f = new Float32Array(buf);
	const ly = new Float32Array(count);
	const pm = new Float32Array(count * 3);
	for(let i = 0; i < count; i += 1){
		ly[i] = f[i * 4];
		for(let k = 0; k < 3; k += 1){ pm[i * 3 + k] = f[i * 4 + 1 + k] * UAS * 1e6; }     // 每百万年
	}
	return { ly, pm };
}
// 一颗星在 years 年后的方向(J2000 单位向量)
export function drift(dir, pm, i, years){
	const k = years / 1e6;
	const v = [dir[i * 3] + pm[i * 3] * k, dir[i * 3 + 1] + pm[i * 3 + 1] * k, dir[i * 3 + 2] + pm[i * 3 + 2] * k];
	const n = Math.hypot(v[0], v[1], v[2]) || 1;
	return [v[0] / n, v[1] / n, v[2] / n];
}
// 散开到 s(0 贴在天幕,1 真实距离)时离太阳多远(米):按比例走,不是直线走 —— 不然远的星一开头就全跑光了
export const radiusAt = (ly, s)=>Math.exp(Math.log(DOME) * (1 - s) + Math.log(Math.max(1e-4, (ly > 0 ? ly : UNKNOWN_LY) * M_PER_LY)) * s);

// 星座连线的每个端点对到星表里的哪颗星(半度以内);[a, b] 一段段
export function linkLines(dir, count, data = CONSTELLATIONS){
	const cell = new Map();
	const key = (x, y, z)=>`${Math.floor(x * 40)},${Math.floor(y * 40)},${Math.floor(z * 40)}`;
	for(let i = 0; i < count; i += 1){
		const k = key(dir[i * 3], dir[i * 3 + 1], dir[i * 3 + 2]);
		if(!cell.has(k)){ cell.set(k, []); }
		cell.get(k).push(i);
	}
	const find = (ra, de)=>{
		const v = [Math.cos(de) * Math.cos(ra), Math.cos(de) * Math.sin(ra), Math.sin(de)];
		let best = -1;
		let far = 0.0087;
		for(let a = -1; a <= 1; a += 1){ for(let b = -1; b <= 1; b += 1){ for(let c = -1; c <= 1; c += 1){
			(cell.get(`${Math.floor(v[0] * 40) + a},${Math.floor(v[1] * 40) + b},${Math.floor(v[2] * 40) + c}`) || []).forEach((i)=>{
				const d = Math.hypot(dir[i * 3] - v[0], dir[i * 3 + 1] - v[1], dir[i * 3 + 2] - v[2]) + i * 2e-7;      // 同样近时取亮的(星表按亮度排)
				if(d < far){ far = d; best = i; }
			});
		} } }
		return best;
	};
	const out = [];
	((data && data.constellations) || []).forEach((c)=>(c.lines || []).forEach((seg)=>{
		const ids = (seg || []).map((s)=>find(Number(s.ra) * Math.PI / 180, Number(s.decl) * Math.PI / 180));
		for(let i = 1; i < ids.length; i += 1){ if(ids[i] >= 0 && ids[i - 1] >= 0 && ids[i] !== ids[i - 1]){ out.push([ids[i - 1], ids[i]]); } }
	}));
	return out;
}

const VERT = `precision highp float;
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 view;
uniform mat4 projection;
uniform mat3 sky;
uniform vec3 centre;
uniform float halfWide;
varying float vE;
void main(){
	vec4 a = view * vec4(centre + sky * position, 1.0);
	vec4 b = view * vec4(centre + sky * normal, 1.0);
	vec3 p = mix(a.xyz, b.xyz, uv.y);
	vec3 along = b.xyz - a.xyz;
	vec3 side = normalize(cross(along, p) + vec3(1e-9));
	p += side * uv.x * halfWide * length(p);
	vE = uv.x;
	gl_Position = projection * vec4(p, 1.0);
}`;
const FRAG = `precision highp float;
varying float vE;
uniform vec4 tint;
void main(){ gl_FragColor = vec4(tint.rgb, tint.a * (1.0 - smoothstep(0.45, 1.0, abs(vE)))); }`;

export function createDeepStars(B, scene){
	B.Effect.ShadersStore.questDeepWireVertexShader = VERT;
	B.Effect.ShadersStore.questDeepWireFragmentShader = FRAG;
	const mat = new B.ShaderMaterial('quest-deep-wire', scene, 'questDeepWire', { attributes: ['position', 'normal', 'uv'], uniforms: ['view', 'projection', 'sky', 'centre', 'halfWide', 'tint'], needAlphaBlending: true });
	mat.backFaceCulling = false;
	mat.disableDepthWrite = true;
	let dir = null;            // 各星 J2000 单位向量
	let mags = null;
	let data = null;           // { ly, pm }
	let segs = null;
	let mesh = null;
	let stamp = '';
	let want = 0;
	let s = 0;                 // 散开了多少
	let from = 0;
	let t = 1;
	let era = 0;
	let eraFrom = 0;
	let eraWant = 0;
	let eraT = 1;
	const home = [0, 1.6, 0];                 // 太阳(出发点)在场景里的位置 = 散开那一刻人的头
	const shift = [0, 0, 0];                  // 飞出去多远(米):星空反着挪
	const glide = [0, 0, 0];
	const centre = ()=>[(home[0] + shift[0]) * s, (home[1] + shift[1]) * s, (home[2] + shift[2]) * s];

	const wire = ()=>{
		if(!segs){ segs = linkLines(dir, mags.length); }
		const n = segs.length;
		const pos = new Float32Array(n * 12);
		const nor = new Float32Array(n * 12);
		segs.forEach(([a, b], i)=>{
			const A = drift(dir, data.pm, a, era).map((v)=>v * radiusAt(data.ly[a], s));
			const C = drift(dir, data.pm, b, era).map((v)=>v * radiusAt(data.ly[b], s));
			for(let k = 0; k < 4; k += 1){ pos.set(A, i * 12 + k * 3); nor.set(C, i * 12 + k * 3); }
		});
		if(!mesh){
			mesh = new B.Mesh('quest-deep-lines', scene);
			const d = new B.VertexData();
			d.positions = pos;
			d.normals = nor;
			d.uvs = Float32Array.from({ length: n * 8 }, (_, i)=>[-1, 0, 1, 0, 1, 1, -1, 1][i % 8]);
			d.indices = Array.from({ length: n * 6 }, (_, i)=>Math.floor(i / 6) * 4 + [0, 1, 2, 0, 2, 3][i % 6]);
			d.applyToMesh(mesh, true);
			mesh.material = mat;
			mesh.isPickable = false;
			mesh.alwaysSelectAsActiveMesh = true;
			mesh.metadata = { questSky: true };
		}else{
			mesh.updateVerticesData(B.VertexBuffer.PositionKind, pos, false, false);
			mesh.updateVerticesData(B.VertexBuffer.NormalKind, nor, false, false);
		}
	};
	// 指得到的亮星:J2000 坐标里离太阳的位置,散开程度或年代变了才重排
	let near = null;
	const nearby = (limit)=>{
		const key = `${s.toFixed(3)}|${Math.round(era / 50)}|${limit}`;
		if(near && near.key === key){ return near; }
		const ids = [];
		for(let i = 0; i < mags.length; i += 1){ if(mags[i] <= limit){ ids.push(i); } }
		const xyz = new Float32Array(ids.length * 3);
		ids.forEach((i, k)=>{ const v = drift(dir, data.pm, i, era); const r = radiusAt(data.ly[i], s); xyz[k * 3] = v[0] * r; xyz[k * 3 + 1] = v[1] * r; xyz[k * 3 + 2] = v[2] * r; });
		near = { key, ids, xyz };
		return near;
	};
	const at = (i, sky)=>{
		const v = drift(dir, data.pm, i, era);
		const r = radiusAt(data.ly[i], s);
		const c = centre();
		return [0, 1, 2].map((k)=>c[k] + (sky[k] * v[0] + sky[3 + k] * v[1] + sky[6 + k] * v[2]) * r);
	};
	return {
		get ready(){ return !!data; },
		get open(){ return want === 1; },           // 要散开 / 已散开
		get amount(){ return s; },
		get era(){ return eraWant; },
		get now(){ return era; },
		get busy(){ return t < 1 || eraT < 1; },
		get active(){ return s > 0.001 || want === 1 || era !== 0 || eraWant !== 0; },
		centre,
		load(arrays, d){ dir = arrays.pos; mags = Float32Array.from({ length: d.ly.length }, (_, i)=>arrays.col[i * 4 + 3]); data = d; segs = null; near = null; stamp = ''; },
		// 散开(head = 人此刻的头,场景坐标)/ 收回天幕
		spread(on, head){
			if(!data || (on ? 1 : 0) === want){ return want === 1; }
			want = on ? 1 : 0;
			from = s;
			t = 0;
			if(on && head){ home[0] = head.x; home[1] = head.y; home[2] = head.z; shift.fill(0); glide.fill(0); }
			return want === 1;
		},
		travel(years){ if(data && years !== eraWant){ eraFrom = era; eraWant = years; eraT = 0; } return eraWant; },
		// 朝 look(场景单位向量)飞 ly 光年:星空迎面过来
		fly(look, ly){ if(want === 1){ [look.x, look.y, look.z].forEach((v, k)=>{ glide[k] -= v * ly * M_PER_LY; }); } },
		goHome(){ shift.forEach((v, k)=>{ glide[k] = -v; }); },
		// 离太阳多远(光年)
		away(eye){ const c = centre(); return s < 0.5 ? 0 : Math.hypot(eye.x - c[0], eye.y - c[1], eye.z - c[2]) / M_PER_LY; },
		tick(dt, sky, lines){
			if(!data){ return; }
			if(t < 1){ t = Math.min(1, t + dt / OPEN_S); s = from + (want - from) * ease(t); }
			if(eraT < 1){ eraT = Math.min(1, eraT + dt / ERA_S); era = eraT >= 1 ? eraWant : eraFrom + (eraWant - eraFrom) * ease(eraT); }
			const k = 1 - Math.exp(-dt * 2.2);
			glide.forEach((g, i)=>{ shift[i] += g * k; glide[i] -= g * k; });
			const on = lines && (s > 0.001 || era !== 0);
			if(on){
				const key = `${s.toFixed(4)}|${Math.round(era)}`;
				if(key !== stamp){ stamp = key; wire(); }
				const c = centre();
				mat.setMatrix3x3('sky', sky);
				mat.setVector3('centre', new B.Vector3(c[0], c[1], c[2]));
				mat.setFloat('halfWide', Math.tan(WIRE_DEG / 2 * Math.PI / 180) * 1.6);
				mat.setVector4('tint', new B.Vector4(0.42, 0.62, 0.95, 0.62));
			}
			if(mesh && mesh.isEnabled() !== on){ mesh.setEnabled(on); }
		},
		position: (i, sky)=>(data ? at(i, sky) : null),
		light: (i)=>(data && data.ly[i] > 0 ? data.ly[i] : null),
		// 射线指着哪颗(limit 等以内);散开后各星不在天球上,按真位置比夹角
		pick(ray, wide, sky, limit){
			if(!data){ return -1; }
			const { ids, xyz } = nearby(limit);
			const c0 = centre();
			// 射线换到 J2000、以太阳为原点(sky 按列存:转置 = 逆)
			const px = ray.origin.x - c0[0], py = ray.origin.y - c0[1], pz = ray.origin.z - c0[2];
			const { x: dx, y: dy, z: dz } = ray.direction;
			const ox = sky[0] * px + sky[1] * py + sky[2] * pz, oy = sky[3] * px + sky[4] * py + sky[5] * pz, oz = sky[6] * px + sky[7] * py + sky[8] * pz;
			const rx = sky[0] * dx + sky[1] * dy + sky[2] * dz, ry = sky[3] * dx + sky[4] * dy + sky[5] * dz, rz = sky[6] * dx + sky[7] * dy + sky[8] * dz;
			const cosMax = Math.cos(1.8 * wide * Math.PI / 180);
			let best = -1;
			let score = Infinity;
			for(let k = 0; k < ids.length; k += 1){
				const vx = xyz[k * 3] - ox, vy = xyz[k * 3 + 1] - oy, vz = xyz[k * 3 + 2] - oz;
				const c = (vx * rx + vy * ry + vz * rz) / (Math.sqrt(vx * vx + vy * vy + vz * vz) || 1);
				if(c < cosMax){ continue; }
				const q = Math.acos(Math.min(1, c)) * 57.3 + 0.12 * mags[ids[k]];
				if(q < score){ score = q; best = ids[k]; }
			}
			return best;
		},
		reset(){ want = 0; s = 0; t = 1; era = 0; eraWant = 0; eraT = 1; shift.fill(0); glide.fill(0); stamp = ''; if(mesh){ mesh.setEnabled(false); } },
		check: ()=>({ s, era, away: Math.hypot(shift[0], shift[1], shift[2]) / M_PER_LY, lines: segs ? segs.length : 0 }),
		dispose(){ if(mesh){ mesh.dispose(); mesh = null; } mat.dispose(); },
	};
}
