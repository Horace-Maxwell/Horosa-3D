// 脚下这一片地:照片全景贴在几百米外的球壳上,两眼看到的是同一张平图,低头就像悬在半空。
// 这里把同一张照片按「人的眼睛在 eye 处看出去」投影到真的地板那么高的平面上(看着与全景逐点重合,没有接缝),
// 四周再长出一圈真的草:远近、左右眼的差、走动时的错位都是真的。只在沉浸、站在地面上看时出现。
import { NADIR_FADE_TOP, NADIR_PATCH, NADIR_SOLID_FROM } from '../../components/planetarium/babylon/skyMath';

export const R_FULL = 16;       // 这么远以内全用地板上的(米)
const R_END = 34;        // 再远渐渐让给全景(隔得远,两者看不出差)
const TOP = 42;          // 全景照片上下沿的仰角(与天文馆 createHorizonPanorama 一致)
const SPAN = 114;
const TUFTS = 620;
const BLADES = 17;
const CLEAR_M = 1.15;    // 人站的这一圈不长草
const PATH_M = 0.95;     // 小路半宽

const FLOOR_VERT = `precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vP;
void main(){
	vP = position;
	gl_Position = viewProjection * world * vec4(position, 1.0);
}`;
const f = (v)=>Number(v).toFixed(5);
const FLOOR_FRAG = `precision highp float;
varying vec3 vP;
uniform sampler2D photo;
uniform vec3 light;
uniform float eye;
uniform float stay;
void main(){
	vec3 d = normalize(vec3(vP.x, -eye, vP.z));
	float alt = asin(d.y) * 57.29577951;
	float az = atan(d.x, d.z);
	vec2 uv = vec2(0.5 - az / 6.28318531, (${f(TOP)} - alt) / ${f(SPAN)});
	vec2 gx = dFdx(uv); vec2 gy = dFdy(uv);
	gx.x -= floor(gx.x + 0.5); gy.x -= floor(gy.x + 0.5);
	vec3 c = textureGrad(photo, uv, gx, gy).rgb;
	float k = clamp((${f(NADIR_FADE_TOP)} - alt) / ${f(NADIR_FADE_TOP - NADIR_SOLID_FROM)}, 0.0, 1.0);
	if(k > 0.0){
		float rim = cos(${f(NADIR_FADE_TOP * Math.PI / 180)});
		vec2 pv = vec2(${f(NADIR_PATCH.u)}, ${f(NADIR_PATCH.v)}) + d.xz / rim * vec2(${f(NADIR_PATCH.du)}, ${f(NADIR_PATCH.dv)});
		c = mix(c, texture2D(photo, pv).rgb, k * k * (3.0 - 2.0 * k));
	}
	c = c * c * light;
	c = 1.0 - exp(-c * 1.02);
	float r = length(vP.xz);
	gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), (1.0 - smoothstep(${f(R_FULL)}, ${f(R_END)}, r)) * stay);
}`;
const GRASS_VERT = `precision highp float;
attribute vec3 position;
attribute vec4 color;     // 往哪边弯(弧度 / 2π)、离地多高(0–1)、深浅、相位
uniform mat4 world;
uniform mat4 viewProjection;
uniform float time;
varying vec3 vC;
varying float vA;
void main(){
	float h = color.g;
	float a = color.r * 6.28318531;
	float ph = color.a * 6.28318531 + position.x * 0.6 + position.z * 0.4;
	float sway = (sin(time * 1.1 + ph) * 0.6 + sin(time * 2.3 + ph * 1.7) * 0.4) * 0.028 * h * h;
	vec3 p = position + vec3(cos(a) * sway, 0.0, sin(a) * sway);
	vC = mix(vec3(0.016, 0.014, 0.015), vec3(0.150, 0.112, 0.082), h * h) * (0.45 + 0.85 * color.b);
	float r = length(position.xz);
	vA = (1.0 - smoothstep(9.0, 15.0, r));
	gl_Position = viewProjection * world * vec4(p, 1.0);
}`;
const GRASS_FRAG = `precision highp float;
varying vec3 vC;
varying float vA;
uniform vec3 light;
uniform float stay;
void main(){
	float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
	if(vA * stay < n + 0.01){ discard; }        // 远处的草一点点稀下去(不透明着画,不用排先后)
	vec3 c = 1.0 - exp(-vC * light * 1.02);
	gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;

// 固定的一套摆法(每次进来都一样):小的乘同余发生器
function sequence(seed){
	let s = seed >>> 0;
	return ()=>{ s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}
// 草:每丛十几根,一根 = 三节收尖的窄片。返回 { positions, colors, indices }
export function grassArrays(tufts = TUFTS, seed = 20261221){
	const rnd = sequence(seed);
	const positions = [];
	const colors = [];
	const indices = [];
	for(let t = 0; t < tufts; t += 1){
		const r = CLEAR_M + 13 * Math.pow(rnd(), 1.35);
		const at = rnd() * Math.PI * 2;
		const cx = Math.cos(at) * r;
		const cz = Math.sin(at) * r;
		const skip = cz > 0 && Math.abs(cx) < PATH_M;      // 照片里朝北有一条小路(场景 z = 北)
		const big = 0.45 + rnd() * 0.75;
		const tone = rnd();
		const n = Math.round(BLADES * (r < 6 ? 1 : 0.6));
		for(let b = 0; b < n && !skip; b += 1){
			const lean = rnd() * Math.PI * 2;
			const out = 0.02 + rnd() * 0.07 * big;
			const high = (0.10 + rnd() * 0.22) * big;
			const wide = (0.0020 + rnd() * 0.0022) * (1 + r * 0.13);     // 远的略宽:不然细得一闪一闪
			const bend = high * (0.25 + rnd() * 0.75);
			const bx = cx + Math.cos(lean) * out;
			const bz = cz + Math.sin(lean) * out;
			const sx = -Math.sin(lean) * wide;
			const sz = Math.cos(lean) * wide;
			const base = positions.length / 3;
			const shade = 0.35 * tone + 0.65 * rnd();
			const phase = rnd();
			[[0, 1], [0.45, 0.85], [0.8, 0.5], [1, 0]].forEach(([h, w])=>{
				const x = bx + Math.cos(lean) * bend * h * h;
				const z = bz + Math.sin(lean) * bend * h * h;
				const y = high * h * (1 - 0.12 * h);
				if(w > 0){
					positions.push(x - sx * w, y, z - sz * w, x + sx * w, y, z + sz * w);
					colors.push(lean / (Math.PI * 2), h, shade, phase, lean / (Math.PI * 2), h, shade, phase);
				}else{
					positions.push(x, y, z);
					colors.push(lean / (Math.PI * 2), h, shade, phase);
				}
			});
			indices.push(base, base + 1, base + 2, base + 2, base + 1, base + 3, base + 2, base + 3, base + 4, base + 4, base + 3, base + 5, base + 4, base + 5, base + 6);
		}
	}
	return { positions, colors, indices };
}

function discArrays(){
	const rings = [0.02, 0.3, 0.7, 1.2, 2, 3.2, 5, 8, 12, 18, 26, R_END];
	const seg = 48;
	const positions = [0, 0, 0];
	const indices = [];
	rings.forEach((r, i)=>{
		for(let k = 0; k < seg; k += 1){
			const a = 2 * Math.PI * k / seg;
			positions.push(Math.cos(a) * r, 0, Math.sin(a) * r);
			const n = (k + 1) % seg;
			if(i === 0){ indices.push(0, 1 + k, 1 + n); }
			else{ const p = 1 + (i - 1) * seg; const q = 1 + i * seg; indices.push(p + k, q + k, p + n, p + n, q + k, q + n); }
		}
	});
	return { positions, indices };
}

export function createGroundNear(B, scene, photo, { group = 2 } = {}){
	const S = B.Effect.ShadersStore;
	S.questFloorVertexShader = FLOOR_VERT;
	S.questFloorFragmentShader = FLOOR_FRAG;
	S.questGrassVertexShader = GRASS_VERT;
	S.questGrassFragmentShader = GRASS_FRAG;
	const build = (name, { positions, colors, indices }, mat, order)=>{
		const m = new B.Mesh(name, scene);
		const d = new B.VertexData();
		d.positions = positions;
		if(colors){ d.colors = colors; }
		d.indices = indices;
		d.applyToMesh(m, false);
		m.material = mat;
		m.isPickable = false;
		m.alwaysSelectAsActiveMesh = true;
		m.renderingGroupId = group;       // 与天文馆脚下那块补地同一组、紧跟着画:盖住地平以下的东西,名牌照旧在上面
		m.alphaIndex = order;
		m.metadata = { questSky: true };
		return m;
	};
	const floorMat = new B.ShaderMaterial('quest-floor-mat', scene, 'questFloor', { attributes: ['position'], uniforms: ['world', 'viewProjection', 'light', 'eye', 'stay'], samplers: ['photo'], needAlphaBlending: true });
	floorMat.setTexture('photo', photo);
	floorMat.backFaceCulling = false;
	floorMat.disableDepthWrite = true;
	floorMat.depthFunction = B.Constants && B.Constants.ALWAYS !== undefined ? B.Constants.ALWAYS : 519;
	const grassMat = new B.ShaderMaterial('quest-grass-mat', scene, 'questGrass', { attributes: ['position', 'color'], uniforms: ['world', 'viewProjection', 'light', 'time', 'stay'], needAlphaBlending: true });
	grassMat.backFaceCulling = false;
	grassMat.forceDepthWrite = true;
	const floor = build('quest-floor', discArrays(), floorMat, 1);
	const grass = build('quest-grass', grassArrays(), grassMat, 2);
	return {
		floor,
		grass,
		tick({ on, light, eye, t, stay = 1 }){
			[floor, grass].forEach((m)=>{ if(m.isEnabled() !== on){ m.setEnabled(on); } });
			if(!on){ return; }
			floorMat.setColor3('light', light);
			floorMat.setFloat('eye', eye);
			floorMat.setFloat('stay', stay);
			grassMat.setFloat('stay', stay);
			grassMat.setColor3('light', light);
			grassMat.setFloat('time', t);
		},
		dispose(){
			floor.dispose();
			grass.dispose();
			floorMat.dispose();
			grassMat.dispose();
		},
	};
}
