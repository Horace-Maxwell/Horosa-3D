// 太阳系模型:悬在人面前的一套真行星,和天文馆走同一个时钟 —— 播放、拨时间,它跟着转。
//   all   —— 八大行星与冥王星。真按比例的话外圈在院子外面、内圈挤成一点,距离压缩过(次序与各自的方向不变);
//   inner —— 只看地球附近这一圈(到火星),距离按真实比例。从地球拉一条视线穿过选中的那颗;环上的光点 = 从地球看过去的方向,
//            就是它在天上的黄经(当日春分点起,与信息卡同一个数)—— 走着走着光点倒着退,就是逆行。
//            环以太阳为心,视线不从中心出发,直接延长到环上读出来的不是黄经(近的时候能差三十度);
//            所以光点按方向摆:从太阳引一根与视线平行的虚线,落在环上哪里就是哪里。
// 位置优先用天文馆此刻算好的(与天上一致),没有就取公开的近似轨道根数(见 planets.js);个头统一放大(按真实比例谁也看不见)。
// 摆法:模型坐标(米,右手系),y = 黄道北,x = 春分点,z = 黄道 y 的反方向 —— 从上往下看行星逆时针走(与真的一样)。
// 画法:底盘、日晕、轨道与刻度、星球、土星环、视线与立杆、名字、说明各一次绘制;星球全在一次里(十一张图按编号挑)。
import * as THREE from 'three';
import { uiFont } from './uiFont';
import { SATURN_RING, BODY_SIZE } from '../../components/planetarium/sky/solar';
import { SKY_BASE } from '../../components/planetarium/sky/catalog';
import { toDisplayScript } from '../../utils/scriptMode';
import { watchChartScript } from '../../utils/chartDrawGuard';
import { L, onLangChange } from '../questI18n';
import { bodyLabel } from './skyEvents';
import { bodyAxes, helio, orbitPath, eclToEq, precession, retrograde, PLANET_IDS } from './planets';
import { compileAhead } from './skyMarks';

export const ORRERY_R = 0.60;       // 外沿半径(米)
export const EDGE = 0.69;           // 刻度环
const SUN_R = 0.026;
const MOON_R = 0.0032;
const MOON_AT = 0.027;              // 月亮画在离地球多远(示意)
const AHEAD = 1.2;                  // 摆在人前面多远
const TILT = 0.46;                  // 远的那边抬高一点:坐着、站着都看得见整个面
// 画多大(米,半径):次序按真实大小,差距压小
const SIZE = { Mercury: 0.0075, Venus: 0.0115, Earth: 0.0120, Mars: 0.0090, Jupiter: 0.0290, Saturn: 0.0240, Uranus: 0.0165, Neptune: 0.0160, Pluto: 0.0060 };
const ORBIT_RGB = { Mercury: [0.72, 0.66, 0.58], Venus: [0.96, 0.84, 0.56], Earth: [0.42, 0.70, 1.0], Mars: [1.0, 0.48, 0.30], Jupiter: [0.94, 0.76, 0.58], Saturn: [0.94, 0.82, 0.56], Uranus: [0.54, 0.86, 0.92], Neptune: [0.44, 0.60, 1.0], Pluto: [0.72, 0.63, 0.56] };
const DIAL_RGB = [0.90, 0.72, 0.38];
const SIGHT_RGB = [1, 0.86, 0.5];             // 视线
const TRAIL_RGB = [[1, 0.70, 0.30], [1, 0.42, 0.62]];      // 光点走过的路:往前、往回(逆行,与天上那条路同一个颜色)
export const INNER = ['Mercury', 'Venus', 'Earth', 'Mars'];
const BIG = { all: 1, inner: 1.45 };          // 内圈只有四颗,地方宽:画大些
const BALLS = ['Sun', ...PLANET_IDS, 'Moon'];
const NAMED = ['Sun', ...PLANET_IDS];
const TAG_H = 0.0268;               // 名字那一格高多少米(字约占六成)
const NUM_H = 0.0215;
const GAP = 0.003;                  // 名字离星球顶上多远
const FOOT = 0.36;                  // 名字以下沿为准:放大时往上长
const LEAST = 0.0235;               // 离得再远,一格也至少这么多弧度高
const TRAIL = 160;                  // 光点走过的路记多少处
const TRAIL_DAYS = 0.9;             // 隔这么多天记一处(一天一步时步步都记):一共五个月,装得下火星一整段逆行
const TRAIL_IN = 0.00023;           // 旧的一处比新的一处往环里退这么多米:倒着走回来的那段不压在来路上
const DEG = Math.PI / 180;
// 亮度、边缘暗多少、暗面留多少
const LOOK = { Sun: [0.8, 0, 0], Moon: [1.5, 0.3, 0.05], Mercury: [1.7, 0.5, 0.05], Venus: [1.25, 0.6, 0.05], Earth: [1.7, 0.5, 0.05], Mars: [1.9, 0.5, 0.05], Jupiter: [1.35, 0.6, 0.05], Saturn: [1.35, 0.6, 0.05], Uranus: [1.4, 0.6, 0.05], Neptune: [1.6, 0.6, 0.05], Pluto: [1.6, 0.5, 0.05] };

// —— 算 ——
// 离太阳 au 天文单位 → 模型里离中心多少米
export function spread(mode, au){
	return mode === 'inner' ? au / 1.72 * ORRERY_R : ORRERY_R * Math.pow(au / 31.5, 0.46);
}
const local = (e)=>[e[0], e[2], -e[1]];                                                                   // 黄道 → 模型
const EC = 0.917482062;
const ES = 0.397777156;
export const eqToModel = (v)=>local([v[0], v[1] * EC + v[2] * ES, -v[1] * ES + v[2] * EC]);               // J2000 赤道 → 模型
// 黄道坐标(天文单位)→ 模型里的位置(米)
export function place(mode, p){
	const r = Math.hypot(p[0], p[1], p[2]) || 1e-9;
	const k = spread(mode, r) / r;
	return local([p[0] * k, p[1] * k, p[2] * k]);
}
// 从 a 看 b 在哪个黄经(弧度,J2000 春分点起);a、b 是模型里的位置,内圈各处按同一个比例缩,方向就是真的
export const bearing = (a, b)=>Math.atan2(a[2] - b[2], b[0] - a[0]);
// 天文馆此刻的天象 → 某颗离太阳的位置(J2000 黄道,天文单位);天象里没有就用近似根数
export function helioOf(id, jd, scene = null){
	const b = scene && scene.bodies;
	const sun = b && b.Sun && b.Sun.geo;
	if(sun){
		const g = id === 'Earth' ? [0, 0, 0] : (b[id] && b[id].geo);
		if(g){ const v = [g[0] - sun[0], g[1] - sun[1], g[2] - sun[2]]; return [v[0], v[1] * EC + v[2] * ES, -v[1] * ES + v[2] * EC]; }
	}
	return helio(id, jd);
}
// 名字别叠在一起:tags = [{ x, y(人眼看去的横、竖,米), w, h, base(离星球多高) }],前面的先占;返回各自要再抬高多少
export function liftTags(tags){
	const taken = [];
	return tags.map((t)=>{
		let up = 0;
		for(let k = 0; k < 12; k += 1){
			const y = t.y + up;
			const hit = taken.find((b)=>Math.abs(b.x - t.x) < (b.w + t.w) / 2 && Math.abs(b.y - y) < (b.h + t.h) / 2);
			if(!hit){ break; }
			up = hit.y + (hit.h + t.h) / 2 + 1e-4 - t.y;
		}
		taken.push({ ...t, y: t.y + up });
		return up;
	});
}
function nameOf(id){ return id === 'Earth' ? L('地球', 'Earth') : bodyLabel(id); }

// —— 着色器 ——
// 深度按「离眼睛只有五成五远」记:模型自己前后分得清,又不会叫一米外的芦苇、岸坡挡住,伸到它前面的手仍挡得住它
const CLIP = `uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
vec4 clip(vec3 view){
	vec4 c = projectionMatrix * vec4(view, 1.0), n = projectionMatrix * vec4(view * 0.55, 1.0);
	c.z = n.z / n.w * c.w;
	return c;
}
vec3 eyeIn(){ return transpose(mat3(modelMatrix)) * (cameraPosition - modelMatrix[3].xyz); }`;
const BALL_VS = `precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec4 a_at;
layout(location=2) in vec3 a_x;
layout(location=3) in vec3 a_y;
layout(location=4) in vec3 a_z;
layout(location=5) in vec4 a_look;
layout(location=6) in vec2 a_kind;
${CLIP}
out vec3 v_n, v_b, v_eye;
out vec4 v_look;
flat out vec3 v_sun, v_pole;
flat out int v_id;
void main(){
	vec3 p = position - a_z * dot(position, a_z) * a_look.w;
	vec3 at = a_at.xyz + p * a_at.w;
	v_n = normalize(position + a_z * dot(position, a_z) * a_look.w);
	v_b = vec3(dot(position, a_x), dot(position, a_y), dot(position, a_z));
	v_eye = eyeIn() - at;
	v_look = a_look;
	v_sun = length(a_at.xyz) > 1e-4 ? -normalize(a_at.xyz) : vec3(0.0, 1.0, 0.0);
	v_pole = a_kind.y > 0.5 ? a_z : vec3(0.0);
	v_id = int(a_kind.x + 0.5);
	gl_Position = a_at.w > 0.0 ? clip((viewMatrix * modelMatrix * vec4(at, 1.0)).xyz) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const BALL_FS = `precision highp float;
in vec3 v_n, v_b, v_eye;
in vec4 v_look;
flat in vec3 v_sun, v_pole;
flat in int v_id;
uniform sampler2D u_maps[${BALLS.length}];
uniform sampler2D u_ring;
out vec4 o;
vec3 map(int i, vec2 uv, vec2 dx, vec2 dy){
${BALLS.map((id, i)=>`	if(i == ${i}){ return textureGrad(u_maps[${i}], uv, dx, dy).rgb; }`).join('\n')}
	return vec3(0.5);
}
void main(){
	vec3 n = normalize(v_n), b = normalize(v_b), v = normalize(v_eye);
	vec2 uv = vec2(0.5 + atan(b.y, b.x) / 6.28318531, 0.5 - asin(clamp(b.z, -1.0, 1.0)) / 3.14159265);
	vec2 dx = dFdx(uv), dy = dFdy(uv);
	dx.x -= floor(dx.x + 0.5);
	dy.x -= floor(dy.x + 0.5);
	vec3 t = map(v_id, uv, dx, dy);
	t *= t;
	float mu = max(dot(n, v), 0.0);
	vec3 c;
	if(v_id == 0){
		c = mix(vec3(1.0, 0.36, 0.06), vec3(1.6, 1.22, 0.72), pow(mu, 0.75)) * (0.45 + 1.5 * t.r) * v_look.x;
	}else{
		float l = dot(n, v_sun);
		float day = smoothstep(-0.04, 0.12, l) * (0.35 + 0.65 * sqrt(max(l, 0.0)));
		if(dot(v_pole, v_pole) > 0.5){
			float k = dot(v_sun, v_pole), s = -dot(n, v_pole) / (abs(k) < 1e-4 ? 1e-4 : k);
			float r = length(n + v_sun * s);
			if(s > 0.0 && r > ${SATURN_RING[0].toFixed(5)} && r < ${SATURN_RING[1].toFixed(5)}){ day *= 1.0 - 0.75 * textureLod(u_ring, vec2((r - ${SATURN_RING[0].toFixed(5)}) / ${(SATURN_RING[1] - SATURN_RING[0]).toFixed(5)}, 0.5), 0.0).a; }
		}
		c = t * v_look.x * (day * mix(1.0, pow(mu, 0.45), v_look.y) + v_look.z);
		if(v_id == ${BALLS.indexOf('Earth')}){ c += vec3(0.16, 0.36, 0.85) * pow(1.0 - mu, 2.6) * (0.12 + day); }
	}
	c = 1.0 - exp(-c * 1.02);
	o = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;
const RING_VS = `precision highp float;
layout(location=0) in vec3 position;
uniform vec4 u_at;
uniform vec3 u_x, u_y;
${CLIP}
out vec2 v_p;
out vec3 v_rel;
void main(){
	v_p = position.xy;
	v_rel = u_x * position.x + u_y * position.y;
	gl_Position = clip((viewMatrix * modelMatrix * vec4(u_at.xyz + v_rel * u_at.w, 1.0)).xyz);
}`;
const RING_FS = `precision highp float;
in vec2 v_p;
in vec3 v_rel;
uniform vec4 u_at;
uniform vec3 u_x, u_y;
uniform sampler2D u_ring;
uniform vec3 u_eye;
out vec4 o;
void main(){
	float r = length(v_p), u = (r - ${SATURN_RING[0].toFixed(5)}) / ${(SATURN_RING[1] - SATURN_RING[0]).toFixed(5)};
	if(u < 0.0 || u > 1.0){ discard; }
	vec4 t = texture(u_ring, vec2(u, 0.5));
	vec3 sun = -normalize(u_at.xyz), n = cross(u_x, u_y);
	float along = dot(v_rel, sun), off = length(v_rel - sun * along);
	float lit = along < 0.0 ? smoothstep(0.95, 1.04, off) : 1.0;
	float same = dot(sun, n) * dot(u_eye - u_at.xyz, n) > 0.0 ? 1.0 : 0.45;
	vec3 c = t.rgb * t.rgb * 1.7 * same * mix(0.05, 1.0, lit);
	o = vec4(pow(1.0 - exp(-c), vec3(1.0 / 2.2)) * t.a, t.a);
}`;
// 线:朝着人的细带,至少一个多像素宽(再细就按比例变淡,不闪);轨道在行星刚走过的那一段亮起来
const WIRE_VS = `precision highp float;
layout(location=0) in vec3 a_a;
layout(location=1) in vec3 a_b;
layout(location=2) in vec4 a_ink;
layout(location=3) in vec4 a_info;
${CLIP}
out vec4 v_ink;
out float v_side;
out vec2 v_trail;
void main(){
	vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1) * 2.0 - 1.0);
	mat4 eye = viewMatrix * modelMatrix;
	vec3 A = (eye * vec4(a_a, 1.0)).xyz, B = (eye * vec4(a_b, 1.0)).xyz, p = mix(A, B, q.x);
	vec3 side = cross(B - A, p);
	side /= max(length(side), 1e-9);
	float want = a_info.x, half_ = max(want, 0.00042 * length(p)) * 1.6;
	v_ink = vec4(a_ink.rgb, a_ink.a * min(1.0, want * 1.6 / half_ + 0.15));
	v_side = q.y;
	v_trail = vec2(mix(a_info.y, a_info.z, q.x), a_info.w);
	gl_Position = a_ink.a <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : clip(p + side * q.y * half_);
}`;
const WIRE_FS = `precision highp float;
in vec4 v_ink;
in float v_side;
in vec2 v_trail;
uniform float u_at[${PLANET_IDS.length}];
out vec4 o;
void main(){
	float d = abs(v_side), a = v_ink.a * clamp((1.0 - d) / max(fwidth(v_side) * 1.4, 0.3), 0.0, 1.0);
	int id = int(v_trail.y + 0.5) - 1;
	float glow = 0.0;
	if(id >= 0){
		float at = 0.0;
${PLANET_IDS.map((id, i)=>`		if(id == ${i}){ at = u_at[${i}]; }`).join('\n')}
		glow = exp(-fract(at - v_trail.x + 1.0) * 7.0);
		a *= 0.52 + 0.9 * glow;
	}
	a = min(a, 1.0);
	o = vec4(mix(v_ink.rgb, vec3(1.0), glow * 0.25) * a, a);
}`;
// 底盘:一块看得透的深色玻璃,中间映着太阳的暖光。白天、看得见房间时靠它衬出轨道
const DISC_VS = `precision highp float;
layout(location=0) in vec3 position;
${CLIP}
out vec2 v_p;
void main(){ v_p = position.xz; gl_Position = clip((viewMatrix * modelMatrix * vec4(position, 1.0)).xyz); }`;
const DISC_FS = `precision highp float;
in vec2 v_p;
out vec4 o;
void main(){
	float r = length(v_p) / ${(EDGE * 1.12).toFixed(4)};
	float a = 0.72 * (1.0 - smoothstep(0.80, 1.0, r));
	vec3 c = vec3(0.020, 0.028, 0.052) + vec3(0.30, 0.17, 0.06) * exp(-r * r * 34.0) + vec3(0.05, 0.035, 0.02) * exp(-r * 4.0);
	float grain = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
	o = vec4((c + grain) * a, a);
}`;
// 正对着人的方块:日晕与名字共用一段摆法。a_box = (宽, 高, 多亮, 往上挪多少);离得再远也至少有 LEAST 弧度高,看得清
const TAG_VS = `precision highp float;
const float LEAST = ${LEAST.toFixed(4)};
layout(location=0) in vec3 a_at;
layout(location=1) in vec4 a_uv;
layout(location=2) in vec4 a_box;
${CLIP}
out vec2 v_uv;
out float v_a;
void main(){
	vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
	vec3 at = (viewMatrix * modelMatrix * vec4(a_at, 1.0)).xyz;
	vec3 r = normalize(cross(at, vec3(viewMatrix[1][0], viewMatrix[1][1], viewMatrix[1][2]))), u = normalize(cross(r, at));
	vec2 p = vec2((q.x - 0.5) * a_box.x, a_box.w + (q.y - 0.5) * a_box.y) * max(1.0, length(at) * LEAST / a_box.y);
	v_uv = mix(a_uv.xy, a_uv.zw, q);
	v_a = a_box.z;
	gl_Position = a_box.z <= 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : clip(at + r * p.x + u * p.y);
}`;
const TAG_FS = `precision highp float;
in vec2 v_uv;
in float v_a;
uniform sampler2D u_sheet;
out vec4 o;
void main(){ o = texture(u_sheet, v_uv) * v_a; }`;
const HALO_FS = `precision highp float;
in vec2 v_uv;
in float v_a;
out vec4 o;
void main(){
	float r = length(v_uv * 2.0 - 1.0), g = clamp(1.0 - r, 0.0, 1.0);
	float a = (exp(-r * 5.5) * 1.25 + exp(-r * r * 60.0) * 0.5) * g * g * v_a;
	o = vec4(mix(vec3(1.0, 0.58, 0.24), vec3(1.0, 0.86, 0.62), exp(-r * 6.0)) * a, 0.0);
}`;
const NOTE_VS = `precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec2 uv;
${CLIP}
out vec2 v_uv;
out float v_a;
void main(){ v_uv = uv; v_a = 1.0; gl_Position = clip((viewMatrix * modelMatrix * vec4(position, 1.0)).xyz); }`;

const FONT = uiFont('"PingFang SC", "Noto Sans SC", -apple-system');
const SHEET = { w: 1024, h: 384, cell: 256, row: 64 };
const NOTE = { w: 1100, h: 90 };
const ORDER = 9000;                      // 覆盖层里:在面板、手、射线之前画

// overlay = 盖在天空之上的那一层(米);renderer = 交贴图用;name(id) = 行星名;base / earth = 贴图在哪(主仓没有地球图,用我们自己的)
export function createOrrery({ overlay, renderer = null, anisotropy = 4, name = nameOf, base = `${SKY_BASE}bodies/`, earth = 'sky/earth.webp' } = {}){
	const node = new THREE.Group();
	node.name = 'quest-orrery';
	node.rotation.order = 'YXZ';
	node.visible = false;
	overlay.add(node);
	const own = [];                      // 随手收的几何、材质、贴图
	const keep = (x)=>{ own.push(x); return x; };
	let gone = false;
	let mode = 'off';
	let shown = '';                      // 轨道按哪种摆法、哪一年画的
	let target = 'Mars';
	let trail = [];                      // 光点走过的地方:[{ a 黄经(J2000), jd }]
	let look = null;                     // 光点此刻在哪个黄经(J2000,弧度)
	let drawnJd = null;
	let built = null;
	let job = null;                      // 正在备料:一帧一小步
	let ready = false;                   // 备齐了、着色器也编好了
	let noteText = null;
	let noteAt = 0;
	let clock = 0;
	const at = {};
	const lift = {};
	const wantLift = {};
	const head = new THREE.Vector3(0, 1.6, 0);
	const waiting = [];                  // 解好码、等着交给显卡的图

	const raw = (vs, fs, uniforms, opt = {})=>keep(new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms, transparent: true, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
		blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor, ...opt }));
	const mesh = (n, geo, mat, order)=>{
		const m = new THREE.Mesh(keep(geo), mat);
		m.name = `quest-orrery-${n}`;
		m.frustumCulled = false;
		m.renderOrder = ORDER + order;
		node.add(m);
		return m;
	};
	const quad = ()=>{ const g = new THREE.InstancedBufferGeometry(); g.setIndex([0, 1, 2, 2, 1, 3]); g.instanceCount = 0; return g; };
	const slot = (g, k, n, step, Type = Float32Array)=>{ const a = new THREE.InstancedBufferAttribute(new Type(n * step), step, Type === Uint8Array).setUsage(THREE.DynamicDrawUsage); g.setAttribute(k, a); return a; };
	const upload = (t)=>{ if(renderer && renderer.initTexture){ renderer.initTexture(t); } };
	const picture = (url, use, opt = {})=>{
		if(typeof fetch !== 'function' || typeof createImageBitmap !== 'function'){ return; }
		fetch(url).then((r)=>{ if(!r.ok){ throw new Error(url); } return r.blob(); }).then((b)=>createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })).then((bmp)=>{
			if(gone){ bmp.close(); return; }
			const t = keep(new THREE.Texture(bmp));
			Object.assign(t, { flipY: false, colorSpace: THREE.NoColorSpace, wrapS: THREE.RepeatWrapping, anisotropy, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, ...opt });
			t.needsUpdate = true;
			waiting.push(()=>{ upload(t); use(t); });
		}).catch(()=>{ /* 少一张图:那颗星是一色的,照样转 */ });
	};
	// 一批线:容量固定,put 写一段
	const wires = (n, max, order, uniforms)=>{
		const g = quad();
		const a = slot(g, 'a_a', max, 3);
		const b = slot(g, 'a_b', max, 3);
		const c = slot(g, 'a_ink', max, 4, Uint8Array);
		const d = slot(g, 'a_info', max, 4);
		const m = mesh(n, g, raw(WIRE_VS, WIRE_FS, uniforms), order);
		let count = 0;
		return {
			m,
			get count(){ return count; },
			reset(){ count = 0; },
			// 两头都在盘面上的一段:从(角度, 离中心多远)到(角度, 离中心多远)
			flat(a0, r0, a1, r1, half, rgb, alpha){
				if(count < max){ a.setXYZ(count, Math.cos(a0) * r0, 0, -Math.sin(a0) * r0); b.setXYZ(count, Math.cos(a1) * r1, 0, -Math.sin(a1) * r1); }
				this.put(null, null, half, rgb, alpha);
			},
			put(p, q, half, rgb, alpha, id = 0, from = 0, to = 0){
				if(count >= max){ return; }
				if(p){ a.setXYZ(count, p[0], p[1], p[2]); b.setXYZ(count, q[0], q[1], q[2]); }
				for(let k = 0; k < 3; k += 1){ c.array[count * 4 + k] = Math.round(rgb[k] * 255); }
				c.array[count * 4 + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
				d.setXYZW(count, half, from, to, id);
				count += 1;
			},
			commit(){ g.instanceCount = count; [a, b, c, d].forEach((x)=>{ x.clearUpdateRanges(); x.addUpdateRange(0, count * x.itemSize); x.needsUpdate = true; }); },
		};
	};

	const paintSheet = ()=>{
		const { g, tex, box } = built.sheet;
		g.clearRect(0, 0, SHEET.w, SHEET.h);
		g.textAlign = 'center';
		g.textBaseline = 'middle';
		g.lineJoin = 'round';
		const put = (i, word, font, color)=>{
			const x = i % 4 * SHEET.cell;
			const y = Math.floor(i / 4) * SHEET.row;
			g.font = font;
			g.lineWidth = 7;
			g.strokeStyle = 'rgba(6, 8, 14, 0.82)';
			g.strokeText(word, x + SHEET.cell / 2, y + SHEET.row / 2 + 1, SHEET.cell - 12);
			g.fillStyle = color;
			g.fillText(word, x + SHEET.cell / 2, y + SHEET.row / 2 + 1, SHEET.cell - 12);
			box[i] = Math.min(SHEET.cell - 12, g.measureText(word).width) + 10;
		};
		NAMED.forEach((id, i)=>{
			const c = id === 'Sun' ? [1, 0.86, 0.6] : ORBIT_RGB[id].map((v)=>0.45 + 0.55 * v);
			put(i, toDisplayScript(name(id)), `600 40px ${FONT}`, `rgb(${c.map((v)=>Math.round(v * 255)).join(',')})`);
		});
		// 刻度上的黄经:只写到三十度一个
		for(let k = 0; k < 12; k += 1){ put(NAMED.length + k, `${k * 30}°`, `500 34px ${FONT}`, '#d8b878'); }
		tex.needsUpdate = true;
	};
	const paintNote = (text)=>{
		const { g, tex } = built.note;
		g.clearRect(0, 0, NOTE.w, NOTE.h);
		g.font = `500 40px ${FONT}`;
		g.textAlign = 'center';
		g.textBaseline = 'middle';
		g.lineJoin = 'round';
		g.lineWidth = 7;
		g.strokeStyle = 'rgba(6, 8, 14, 0.82)';
		const word = toDisplayScript(text || '');
		g.strokeText(word, NOTE.w / 2, NOTE.h / 2 + 1, NOTE.w - 20);
		g.fillStyle = '#e9dcc4';
		g.fillText(word, NOTE.w / 2, NOTE.h / 2 + 1, NOTE.w - 20);
		tex.needsUpdate = true;
	};
	const canvas = (w, h)=>{
		if(typeof document === 'undefined'){ return null; }
		const c = document.createElement('canvas');
		c.width = w;
		c.height = h;
		const g = c.getContext('2d');
		if(!g){ return null; }
		const tex = keep(new THREE.CanvasTexture(c));
		Object.assign(tex, { colorSpace: THREE.NoColorSpace, premultiplyAlpha: true, anisotropy, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
		return { g, tex, box: [] };
	};

	// 建起来:一次一小步,每建一样就把它的着色器交给后台编;都编好了才算完
	function* build(){
		const compiling = [];
		const compile = (m)=>{ const f = compileAhead(renderer, m); f(); compiling.push(f); return m; };
		const blank = keep(new THREE.DataTexture(new Uint8Array([176, 170, 160, 255]), 1, 1));
		blank.needsUpdate = true;
		const none = keep(new THREE.DataTexture(new Uint8Array([200, 180, 140, 0]), 1, 1));
		none.needsUpdate = true;
		const maps = { value: BALLS.map(()=>blank) };
		const ringMap = { value: none };
		const phase = { value: PLANET_IDS.map(()=>0) };
		built = { maps, ringMap, phase };
		// 底盘
		const disc = new THREE.CircleGeometry(EDGE * 1.12, 72);
		disc.rotateX(-Math.PI / 2);
		compile(mesh('disc', disc, raw(DISC_VS, DISC_FS, {}), 0));
		yield 0;
		// 星球:一次画完
		const sphere = new THREE.SphereGeometry(1, 44, 26);
		const g = new THREE.InstancedBufferGeometry();
		g.index = sphere.index;
		g.setAttribute('position', sphere.attributes.position);
		const n = BALLS.length;
		built.ball = { at: slot(g, 'a_at', n, 4), x: slot(g, 'a_x', n, 3), y: slot(g, 'a_y', n, 3), z: slot(g, 'a_z', n, 3), look: slot(g, 'a_look', n, 4), kind: slot(g, 'a_kind', n, 2) };
		g.instanceCount = n;
		BALLS.forEach((id, i)=>{
			const [gain, limb, dark] = LOOK[id];
			built.ball.look.setXYZW(i, gain, limb, dark, BODY_SIZE[id] ? BODY_SIZE[id][1] : 0);
			built.ball.kind.setXY(i, i, id === 'Saturn' ? 1 : 0);
			picture(id === 'Earth' ? earth : `${base}${id.toLowerCase()}.webp`, (t)=>{ maps.value[i] = t; });
		});
		picture(`${base}saturn-ring.png`, (t)=>{ ringMap.value = t; }, { wrapS: THREE.ClampToEdgeWrapping, minFilter: THREE.LinearFilter, generateMipmaps: false });
		// 不透明,但排在底盘之后画:底盘是半透明的一层底
		compile(mesh('balls', g, raw(BALL_VS, BALL_FS, { u_maps: maps, u_ring: ringMap }, { depthWrite: true, side: THREE.FrontSide }), 1));
		yield 0;
		// 轨道与刻度(一次画完,换摆法、换年代才重画)
		built.orbits = wires('orbits', PLANET_IDS.length * 160 + 144 + 36, 2, { u_at: phase });
		compile(built.orbits.m);
		yield 0;
		// 土星环
		const ring = new THREE.BufferGeometry();
		const pos = [];
		const idx = [];
		for(let k = 0; k <= 96; k += 1){
			const a = 2 * Math.PI * k / 96;
			[SATURN_RING[0], SATURN_RING[1]].forEach((x)=>pos.push(Math.cos(a) * x, Math.sin(a) * x, 0));
			if(k < 96){ const i = k * 2; idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3); }
		}
		ring.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		ring.setIndex(idx);
		built.ring = mesh('ring', ring, raw(RING_VS, RING_FS, { u_at: { value: new THREE.Vector4() }, u_x: { value: new THREE.Vector3() }, u_y: { value: new THREE.Vector3() }, u_eye: { value: new THREE.Vector3() }, u_ring: ringMap }), 3);
		compile(built.ring);
		yield 0;
		// 视线、光点走过的路、立杆、名字的引线
		built.beam = wires('beam', TRAIL + 60, 4, { u_at: phase });
		// 日晕,与环上的光点
		const hg = quad();
		built.glow = { at: slot(hg, 'a_at', 2, 3), uv: slot(hg, 'a_uv', 2, 4), box: slot(hg, 'a_box', 2, 4) };
		[[SUN_R * 9, 0.9], [0.052, 0]].forEach(([size, a], i)=>{ built.glow.uv.setXYZW(i, 0, 0, 1, 1); built.glow.box.setXYZW(i, size, size, a, 0); });
		hg.instanceCount = 2;
		compile(mesh('halo', hg, raw(TAG_VS, HALO_FS, {}), 5));
		yield 0;
		// 名字与刻度数字
		const sheet = canvas(SHEET.w, SHEET.h);
		if(sheet){
			built.sheet = sheet;
			const tg = quad();
			const cells = NAMED.length + 12;
			built.tag = { at: slot(tg, 'a_at', cells, 3), uv: slot(tg, 'a_uv', cells, 4), box: slot(tg, 'a_box', cells, 4) };
			for(let i = 0; i < cells; i += 1){
				const x = i % 4 * SHEET.cell / SHEET.w;
				const y = 1 - Math.floor(i / 4) * SHEET.row / SHEET.h;
				built.tag.uv.setXYZW(i, x, y - SHEET.row / SHEET.h, x + SHEET.cell / SHEET.w, y);
				if(i >= NAMED.length){ built.tag.box.setXYZW(i, NUM_H * SHEET.cell / SHEET.row, NUM_H, 0.8, 0); }      // 摆在哪见 drawWires
			}
			tg.instanceCount = cells;
			compile(mesh('tags', tg, raw(TAG_VS, TAG_FS, { u_sheet: { value: sheet.tex } }), 6));
			paintSheet();
			yield 0;
			upload(sheet.tex);
			yield 0;
		}
		const note = canvas(NOTE.w, NOTE.h);
		if(note){
			built.note = note;
			const m = mesh('note', new THREE.PlaneGeometry(0.62, 0.62 * NOTE.h / NOTE.w), raw(NOTE_VS, TAG_FS, { u_sheet: { value: note.tex } }), 7);
			m.position.set(0, -0.075, EDGE + 0.085);
			m.rotation.x = -1.0;                // 板面朝着低头看它的眼睛
			compile(m);
			paintNote('');
			yield 0;
			upload(note.tex);
			yield 0;
		}
		while(!compiling.every((f)=>f())){ yield 0; }
	}
	// 往前备一步;true = 随时能画。没人在看时也可以叫它先备着
	const ahead = ()=>{
		if(waiting.length){ waiting.shift()(); }      // 解好码的图一帧交一张
		if(!ready){
			if(!job){ job = build(); }
			if(job.next().done){ job = null; ready = true; }
		}
		return ready;
	};
	const drawWires = (jd)=>{
		const w = built.orbits;
		w.reset();
		(mode === 'inner' ? INNER : PLANET_IDS).forEach((id)=>{
			const pts = orbitPath(id, jd, 160);
			const turn = pts.map((p)=>Math.atan2(p[1], p[0]) / (2 * Math.PI));
			const at3 = pts.map((p)=>place(mode, p));
			pts.forEach((_, i)=>{
				const j = (i + 1) % pts.length;
				let to = turn[j];
				if(to < turn[i] - 0.5){ to += 1; }
				w.put(at3[i], at3[j], 0.0006, ORBIT_RGB[id], 0.9, PLANET_IDS.indexOf(id) + 1, turn[i], to);
			});
		});
		// 刻度环:三十度一长、十度一短。从当日的春分点数起(模型的架子是 J2000 的,换年代时差的那几度在这里补上)
		const zero = -precession(jd) * DEG;
		for(let i = 0; i < 144; i += 1){ w.flat(i / 72 * Math.PI, EDGE, (i + 1) / 72 * Math.PI, EDGE, 0.0007, DIAL_RGB, 0.62); }
		for(let d = 0; d < 360; d += 10){ const a = zero + d * DEG; w.flat(a, EDGE, a, EDGE + (d % 30 === 0 ? 0.026 : 0.011), 0.0007, DIAL_RGB, 0.8); }
		w.commit();
		for(let k = 0; built.tag && k < 12; k += 1){ const a = zero + k * Math.PI / 6; built.tag.at.setXYZ(NAMED.length + k, Math.cos(a) * (EDGE + 0.052), 0, -Math.sin(a) * (EDGE + 0.052)); }
	};
	const from = [0, 0, 0], to = [0, 0, 0];
	const drawBeam = (ids, drawnFor)=>{
		const w = built.beam;
		w.reset();
		// 不在黄道面上的(冥王星最明显)立一根细杆,看得出高低
		ids.forEach((id)=>{ const p = at[id]; if(Math.abs(p[1]) > 0.012){ w.put(p, [p[0], 0, p[2]], 0.0005, ORBIT_RGB[id], 0.42); } });
		NAMED.forEach((id)=>{ if(lift[id] > 0.012 && (id === 'Sun' || ids.includes(id))){ const p = id === 'Sun' ? [0, 0, 0] : at[id]; const r = radius(id); w.put([p[0], p[1] + r, p[2]], [p[0], p[1] + r + 0.004 + lift[id], p[2]], 0.0004, id === 'Sun' ? [1, 0.86, 0.6] : ORBIT_RGB[id], 0.5); } });
		if(look !== null){
			const e = at.Earth, m = at[target];
			w.put(e, m, 0.0012, SIGHT_RGB, 0.95);
			// 穿过那颗再伸出去一小截,越远越淡:看得出是朝哪边看
			const step = 0.022 / (Math.hypot(m[0] - e[0], m[2] - e[2]) || 1);
			for(let k = 0; k < 4; k += 1){
				for(let i = 0; i < 3; i += 1){ from[i] = m[i] + (m[i] - e[i]) * step * k; to[i] = from[i] + (m[i] - e[i]) * step; }
				w.put(from, to, 0.0012, SIGHT_RGB, 0.7 - 0.18 * k);
			}
			// 从太阳引一根平行的虚线到环上:光点就在那儿
			for(let r = SUN_R * 1.7; r < EDGE; r += 0.04){ w.flat(look, r, look, Math.min(EDGE, r + 0.022), 0.0009, SIGHT_RGB, 0.8); }
			const n = trail.length;
			for(let i = n - 1, a = look, jd = drawnFor, r = EDGE; i >= 0; i -= 1){
				const old = trail[i], next = EDGE - TRAIL_IN * (n - i);
				w.flat(old.a, next, a, r, 0.0022, TRAIL_RGB[Math.sin(a - old.a) * (jd - old.jd) < 0 ? 1 : 0], 0.12 + 0.78 * (i + 1) / n);
				a = old.a; jd = old.jd; r = next;
			}
			built.glow.at.setXYZ(1, Math.cos(look) * EDGE, 0, -Math.sin(look) * EDGE);
			built.glow.at.needsUpdate = true;
		}
		w.commit();
		built.glow.box.setZ(1, look !== null ? 1 : 0);
		built.glow.box.needsUpdate = true;
	};
	const radius = (id)=>(id === 'Sun' ? SUN_R : SIZE[id] * BIG[mode] * (id === 'Saturn' ? 1.25 : 1));
	// 名字各自抬多高:按人看过去的样子排,叠着的往上挪
	const settle = (ids)=>{
		if(!built.tag){ return; }
		node.updateMatrixWorld(true);
		const eye = node.worldToLocal(head.clone());
		const far = Math.hypot(eye.x, eye.y, eye.z) || 1;
		const look = [-eye.x / far, -eye.y / far, -eye.z / far];
		const rl = Math.hypot(look[2], look[0]) || 1;
		const r = [-look[2] / rl, 0, look[0] / rl];
		const u = [r[1] * look[2] - r[2] * look[1], r[2] * look[0] - r[0] * look[2], r[0] * look[1] - r[1] * look[0]];
		const list = ['Sun', ...ids].map((id)=>{ const p = id === 'Sun' ? [0, 0, 0] : at[id]; const y = p[1] + radius(id) + GAP; const k = Math.max(1, Math.hypot(p[0] - eye.x, y - eye.y, p[2] - eye.z) * LEAST / TAG_H); return { id, x: p[0] * r[0] + p[2] * r[2], y: p[0] * u[0] + y * u[1] + p[2] * u[2] + TAG_H * k * FOOT, w: built.sheet.box[NAMED.indexOf(id)] / SHEET.row * TAG_H * k + 0.004, h: TAG_H * k * 0.72 }; });
		list.sort((a, b)=>a.y - b.y);
		const ups = liftTags(list);
		list.forEach((t, i)=>{ wantLift[t.id] = ups[i] / Math.max(0.3, u[1]); });
	};

	const sourceMoon = (moonDir, scene)=>{
		if(moonDir){ return moonDir; }
		const m = scene && scene.bodies && scene.bodies.Moon && scene.bodies.Moon.geo;
		if(!m){ return null; }
		const l = Math.hypot(m[0], m[1], m[2]) || 1;
		return [m[0] / l, (m[1] * EC + m[2] * ES) / l, (-m[1] * ES + m[2] * EC) / l];
	};
	const repaint = ()=>{ if(built && built.sheet){ paintSheet(); noteText = null; clock = 0; } };
	const offScript = watchChartScript(repaint);
	const offLang = onLangChange(repaint);

	const restart = ()=>{ trail = []; look = null; drawnJd = null; noteText = null; };
	const api = {
		node,
		get mode(){ return mode; },
		get target(){ return target; },
		// 环上的光点:当日的黄经(度);不在看内圈 = null
		get lon(){ return look === null ? null : ((look / DEG + precession(drawnJd)) % 360 + 360) % 360; },
		get retro(){ return look !== null && retrograde(target, drawnJd); },
		ahead,
		set(next){
			const v = ['all', 'inner'].includes(next) ? next : 'off';
			if(v === mode){ return mode; }
			mode = v;
			shown = '';
			restart();
			clock = 0;
			node.visible = false;               // 摆好第一帧再亮出来
			return mode;
		},
		// 先藏起来(从外面看天的时候);下一回 tick 又亮
		hide(){ node.visible = false; },
		// 视线看谁(内圈里除地球以外的)
		aim(id){ if(INNER.includes(id) && id !== 'Earth' && id !== target){ target = id; restart(); return true; } return false; },
		// 摆到人面前:at0 = 头的位置(米);facing = 视线方向 { x, z },或绕 y 轴的转角(three 的正方向,0 = 朝 -z)
		put(at0, facing = 0){
			const yaw = typeof facing === 'number' ? facing : Math.atan2(-facing.x, -facing.z);
			head.set(at0.x, at0.y, at0.z);
			node.position.set(at0.x - Math.sin(yaw) * AHEAD, Math.max(0.6, at0.y - 0.20), at0.z - Math.cos(yaw) * AHEAD);
			node.rotation.set(TILT, yaw, 0);
			node.updateMatrixWorld(true);
		},
		repaint,
		// scene = 天文馆此刻的天象(给了就用它的位置与月亮);moonDir = 从地球看月亮的方向(J2000 黄道单位向量,不给就从 scene 取);
		// head = 人的头(名字怎么错开按它算);text() = 下面那行说明,隔一会儿来要一次。头几帧在备料,备好了才亮出来
		tick({ jd, scene = null, moonDir = null, text = null, dt = 0, head: eye = null } = {}){
			if(mode === 'off' || !Number.isFinite(jd) || !ahead()){ return; }
			if(eye){ head.set(eye.x, eye.y, eye.z); }
			const key = `${mode}|${Math.round(jd / 3652)}`;
			if(key !== shown){ shown = key; drawWires(jd); drawnJd = null; }
			const ids = mode === 'inner' ? INNER : PLANET_IDS;
			clock -= dt;
			const fresh = clock <= 0;
			if(jd !== drawnJd){
				const { ball, phase, ring } = built;
				const dress = (i, id, p, r, back)=>{
					ball.at.setXYZW(i, p[0], p[1], p[2], r);
					const ax = bodyAxes(id, jd, back);
					if(ax){ [['x', ax.x], ['y', ax.y], ['z', ax.z]].forEach(([k, v])=>{ const m = eqToModel(v); ball[k].setXYZ(i, m[0], m[1], m[2]); }); }
				};
				dress(0, 'Sun', [0, 0, 0], SUN_R);
				PLANET_IDS.forEach((id, i)=>{
					const on = ids.includes(id);
					if(!on){ ball.at.setW(i + 1, 0); return; }
					const h = helioOf(id, jd, scene);
					const p = at[id] = place(mode, h);
					phase.value[i] = Math.atan2(h[1], h[0]) / (2 * Math.PI);
					dress(i + 1, id, p, SIZE[id] * BIG[mode]);
				});
				ring.visible = ids.includes('Saturn');
				if(ring.visible){
					const u = ring.material.uniforms;
					const ax = bodyAxes('Saturn', jd);
					u.u_at.value.set(at.Saturn[0], at.Saturn[1], at.Saturn[2], SIZE.Saturn);
					u.u_x.value.set(...eqToModel(ax.x));
					u.u_y.value.set(...eqToModel(ax.y));
				}
				// 月亮绕着地球(离多远是示意的,方向是真的)
				const md = sourceMoon(moonDir, scene);
				const im = BALLS.length - 1;
				if(md && at.Earth){
					const d = local(md);
					const e = at.Earth;
					const far = MOON_AT * BIG[mode];
					dress(im, 'Moon', [e[0] + d[0] * far, e[1] + d[1] * far, e[2] + d[2] * far], MOON_R * BIG[mode], eclToEq([-md[0], -md[1], -md[2]]));
				}else{ ball.at.setW(im, 0); }
				['at', 'x', 'y', 'z'].forEach((k)=>{ ball[k].needsUpdate = true; });
				if(mode === 'inner'){
					look = bearing(at.Earth, at[target]);
					// 走过的路:时间往前走就记一串,跳得太远从头记
					const last = trail[trail.length - 1];
					if(last && Math.abs(jd - last.jd) > 25){ trail = []; }
					if(!trail.length || Math.abs(jd - last.jd) >= TRAIL_DAYS){ trail.push({ a: look, jd }); if(trail.length > TRAIL){ trail.shift(); } }
				}
			}
			if(fresh){ clock = 0.25; settle(ids); }
			let moving = jd !== drawnJd;
			const first = !node.visible;
			['Sun', ...ids].forEach((id)=>{
				const to = wantLift[id] || 0;
				const was = lift[id] || 0;
				lift[id] = first || Math.abs(to - was) < 1e-4 ? to : was + (to - was) * (1 - Math.exp(-dt * 7));
				if(lift[id] !== was){ moving = true; }
			});
			if(moving){
				drawBeam(ids, jd);
				if(built.tag){
					NAMED.forEach((id, i)=>{
						const on = id === 'Sun' || ids.includes(id);
						const p = id === 'Sun' ? [0, 0, 0] : (at[id] || [0, 0, 0]);
						built.tag.at.setXYZ(i, p[0], p[1] + radius(id) + GAP + lift[id], p[2]);
						built.tag.box.setXYZW(i, TAG_H * SHEET.cell / SHEET.row, TAG_H, on ? 1 : 0, TAG_H * FOOT);
					});
					built.tag.at.needsUpdate = true;
					built.tag.box.needsUpdate = true;
				}
			}
			drawnJd = jd;
			// 看着环的哪一面
			const e = built.ring.material.uniforms.u_eye.value.copy(head);
			node.worldToLocal(e);
			noteAt -= dt;
			if(built.note && text && (noteText === null || noteAt <= 0)){
				const now = text();
				noteAt = 0.25;
				if(now !== noteText){ noteText = now; paintNote(now); }
			}
			node.visible = true;
		},
		check: ()=>({ mode, target, lon: api.lon, earth: at.Earth || null, target3: at[target] || null, trail: trail.length, ready, drawn: !!(ready && built.orbits.count && node.visible), draws: node.children.filter((m)=>m.visible).length }),
		dispose(){
			gone = true;
			offScript();
			offLang();
			overlay.remove(node);
			own.forEach((x)=>{ if(x.image && x.image.close){ x.image.close(); } x.dispose(); });
			own.length = 0;
			built = null;
			job = null;
			ready = false;
			look = null;
			mode = 'off';
		},
	};
	return api;
}
