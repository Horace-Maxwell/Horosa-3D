// 日月行星的写实样子:天文馆画的示意小球换成真实影像(各张的作者与授权见 app/assets/sky/CREDITS.md),
// 按此刻太阳在哪边打光(月相、金星的盈亏都是照出来的,不是贴的),自转轴与朝着我们的那一面按天文常数摆;
// 土星带真的光环(环缝、星体投在环上的影子、环投在星体上的影子);每颗外面一圈柔光。
// 位置、大小、点选、名牌仍是天文馆那颗球的,只换它的材质;它的光晕球 / 月相圆片 / 圆环藏起来(layerMask 0)。
import { bodyAxes, lighting, magnitude, poleOf } from './planets';

export const BODY_TEX = { Sun: 'sun', Moon: 'moon', Mercury: 'mercury', Venus: 'venus', Mars: 'mars', Jupiter: 'jupiter', Saturn: 'saturn', Uranus: 'uranus', Neptune: 'neptune', Pluto: 'pluto', Earth: 'earth' };
const IDS = Object.keys(BODY_TEX).filter((id)=>id !== 'Earth');      // 天上的;地球只在太阳系模型里
// 柔光的颜色与强弱(线性);多大 = 球半径的几倍
const GLOW = {
	Sun: [[1.0, 0.72, 0.36], 1.0, 5.2], Moon: [[0.62, 0.74, 0.95], 0.30, 3.4], Mercury: [[0.80, 0.72, 0.62], 0.16, 2.9], Venus: [[1.0, 0.90, 0.66], 0.42, 3.8],
	Mars: [[1.0, 0.42, 0.20], 0.24, 3.0], Jupiter: [[1.0, 0.86, 0.66], 0.32, 3.4], Saturn: [[1.0, 0.85, 0.55], 0.20, 3.4], Uranus: [[0.50, 0.85, 0.95], 0.16, 2.9],
	Neptune: [[0.36, 0.56, 1.0], 0.16, 2.9], Pluto: [[0.75, 0.66, 0.58], 0.10, 2.6],
};
const HOST_EXTRA = /^(body-halo-|moon-phase-disc|saturn-ring)/;
const GAIN = { Sun: 1, Moon: 1.15, Mercury: 1.6, Venus: 0.95, Mars: 1.9, Jupiter: 0.95, Saturn: 0.9, Uranus: 1.2, Neptune: 1.3, Pluto: 1.4 };
export const RING_IN = 1.235;      // 光环内外沿,以土星半径计
export const RING_OUT = 2.27;

const RING_FN = `
// 离土星中心 r 个半径处,光环有多密(C 环淡、B 环浓、卡西尼缝空、A 环匀,靠外还有一道细缝)
float ringAt(float r){
	float c = smoothstep(1.235, 1.27, r) * (1.0 - smoothstep(1.50, 1.53, r)) * 0.22;
	float b = smoothstep(1.52, 1.56, r) * (1.0 - smoothstep(1.94, 1.955, r)) * (0.80 + 0.14 * sin(r * 91.0) * sin(r * 37.0));
	float g = smoothstep(1.955, 1.97, r) * (1.0 - smoothstep(2.01, 2.025, r)) * 0.10;
	float a = smoothstep(2.022, 2.035, r) * (1.0 - smoothstep(2.255, 2.27, r)) * (0.56 + 0.05 * sin(r * 120.0));
	a *= 1.0 - 0.75 * smoothstep(2.205, 2.212, r) * (1.0 - smoothstep(2.217, 2.224, r));
	return c + b + g + a;
}`;
const BALL_VERT = `precision highp float;
attribute vec3 position;
attribute vec3 normal;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vN;
varying vec3 vNw;
varying vec3 vPw;
void main(){
	vN = normal;
	vNw = mat3(world) * normal;
	vec4 p = world * vec4(position, 1.0);
	vPw = p.xyz;
	gl_Position = viewProjection * p;
}`;
const BALL_FRAG = `precision highp float;
varying vec3 vN;
varying vec3 vNw;
varying vec3 vPw;
uniform sampler2D map;
uniform mat3 toBody;      // 场景方向 → 星体自己的经纬
uniform vec3 toSun;       // 从它看太阳的方向(场景)
uniform vec4 look;        // 亮度、边缘暗多少、暗面留多少、是不是太阳
uniform vec3 behind;      // 它背后那片天的颜色(天光在它前面:白天月亮的暗面就是天的颜色)
uniform vec3 eyeAt;
uniform vec4 ring;        // 土星:环面的法向(场景),w = 有没有
${RING_FN}
void main(){
	vec3 n = normalize(vNw);
	vec3 b = toBody * normalize(vN);
	vec2 uv = vec2(0.5 + atan(b.y, b.x) / 6.28318531, 0.5 - asin(clamp(b.z, -1.0, 1.0)) / 3.14159265);
	vec2 dx = dFdx(uv); vec2 dy = dFdy(uv);
	dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);        // 经度接缝处不取到最小的那级
	vec3 t = textureGrad(map, uv, dx, dy).rgb;
	t *= t;
	vec3 v = normalize(eyeAt - vPw);
	float mu = max(dot(n, v), 0.0);
	vec3 c;
	if(look.w > 0.5){
		c = mix(vec3(1.0, 0.60, 0.22), vec3(1.0, 0.95, 0.82), pow(mu, 0.55)) * (0.85 + 0.35 * t.r) * look.x;
	}else{
		float l = dot(n, toSun);
		float day = smoothstep(-0.03, 0.10, l) * (0.35 + 0.65 * sqrt(max(l, 0.0)));
		if(ring.w > 0.5){
			float k = dot(toSun, ring.xyz);
			float s = -dot(n, ring.xyz) / (abs(k) < 1e-4 ? 1e-4 : k);
			if(s > 0.0){ day *= 1.0 - 0.75 * ringAt(length(n + toSun * s)); }
		}
		c = t * look.x * (day * mix(1.0, pow(mu, 0.45), look.y) + look.z);
	}
	c = 1.0 - exp(-(c + behind) * 1.02);
	gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), 1.0);
}`;
const RING_VERT = `precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
uniform vec3 axisX;
uniform vec3 axisY;
varying vec2 vP;
varying vec3 vRel;
void main(){
	vP = position.xy;
	vec3 rel = axisX * position.x + axisY * position.y;
	vRel = rel;
	gl_Position = viewProjection * world * vec4(rel * position.z, 1.0);
}`;
const RING_FRAG = `precision highp float;
varying vec2 vP;
varying vec3 vRel;
uniform vec3 toSun;
uniform vec3 behind;
uniform vec2 look;       // 亮度、照着光的那面还是背着光的那面
${RING_FN}
void main(){
	float r = length(vP);
	float a = ringAt(r);
	if(a < 0.01){ discard; }
	float along = dot(vRel, toSun);
	float off = length(vRel - toSun * along);
	float lit = along < 0.0 ? smoothstep(0.97, 1.02, off) : 1.0;       // 土星投在环上的影子
	vec3 c = mix(vec3(0.72, 0.60, 0.44), vec3(0.93, 0.83, 0.66), smoothstep(1.5, 1.9, r)) * look.x * mix(0.35, 1.0, look.y) * mix(0.03, 1.0, lit);
	c = 1.0 - exp(-(c + behind) * 1.02);
	gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), a);
}`;
// 柔光:十块朝着人的方片一次画完
const GLOW_VERT = `precision highp float;
attribute vec3 position;
uniform mat4 view;
uniform mat4 projection;
uniform vec4 at[${IDS.length}];     // 场景位置、半径
uniform vec4 tint[${IDS.length}];   // 颜色(已乘强弱)、星点模式下亮核多大 / 负数 = 圆面占这块方片的几分之几
varying vec2 vQ;
varying vec4 vC;
void main(){
	int i = int(position.z + 0.5);
	vec4 a = at[i];
	vQ = position.xy;
	vC = tint[i];
	vec4 p = view * vec4(a.xyz, 1.0);
	p.xy += position.xy * a.w;
	gl_Position = a.w > 0.0 ? projection * p : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const GLOW_FRAG = `precision highp float;
varying vec2 vQ;
varying vec4 vC;
void main(){
	float r = length(vQ);
	if(r >= 1.0){ discard; }
	float g = exp(-r * 5.2) * (1.0 - r) * (1.0 - r);
	if(vC.a < 0.0){ g *= smoothstep(-vC.a * 0.93, -vC.a * 1.04, r); }      // 只在圆面外面:不冲淡圆面上的细节
	float core = vC.a > 0.0 ? exp(-r * r / (vC.a * vC.a)) * 1.4 : 0.0;
	gl_FragColor = vec4(pow(clamp(vC.rgb * g + mix(vC.rgb, vec3(max(vC.r, max(vC.g, vC.b))), 0.5) * core, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

// —— 球与环的材质、环的面片(太阳系模型也用,见 orrery.js) ——
export function bodyTexture(B, scene, id, base = 'sky/', onError = null){
	const tex = new B.Texture(`${base}${BODY_TEX[id]}.webp`, scene, false, false, B.Texture.TRILINEAR_SAMPLINGMODE, null, onError);
	tex.wrapU = B.Texture.WRAP_ADDRESSMODE;
	tex.wrapV = B.Texture.CLAMP_ADDRESSMODE;
	tex.anisotropicFilteringLevel = 8;
	return tex;
}
export function ballMaterial(B, scene, name, tex){
	B.Effect.ShadersStore.questBallVertexShader = BALL_VERT;
	B.Effect.ShadersStore.questBallFragmentShader = BALL_FRAG;
	const mat = new B.ShaderMaterial(name, scene, 'questBall', {
		attributes: ['position', 'normal'], uniforms: ['world', 'viewProjection', 'toBody', 'toSun', 'look', 'behind', 'eyeAt', 'ring'], samplers: ['map'],
	});
	mat.setTexture('map', tex);
	mat.setVector4('ring', new B.Vector4(0, 1, 0, 0));
	mat.setVector3('behind', new B.Vector3(0, 0, 0));
	mat.onBindObservable.add(()=>{ const c = scene.activeCamera; const p = c && c.globalPosition; if(p){ mat.getEffect().setVector3('eyeAt', p); } });
	return mat;
}
export function ringMaterial(B, scene, name){
	B.Effect.ShadersStore.questRingVertexShader = RING_VERT;
	B.Effect.ShadersStore.questRingFragmentShader = RING_FRAG;
	const mat = new B.ShaderMaterial(name, scene, 'questRing', {
		attributes: ['position'], uniforms: ['world', 'viewProjection', 'axisX', 'axisY', 'toSun', 'behind', 'look'], needAlphaBlending: true,
	});
	mat.backFaceCulling = false;
	mat.disableDepthWrite = true;
	mat.setVector3('behind', new B.Vector3(0, 0, 0));
	return mat;
}
// 圆环面片;顶点 = (环面上的坐标,以土星半径计;z = 土星半径),朝向由着色器里两根轴给
export function ringPlane(B, scene, name, radius, mat){
	const n = 128;
	const pos = [];
	const idx = [];
	for(let k = 0; k <= n; k += 1){
		const a = 2 * Math.PI * k / n;
		[RING_IN, RING_OUT].forEach((x)=>pos.push(Math.cos(a) * x, Math.sin(a) * x, radius));
		if(k < n){ const i = k * 2; idx.push(i, i + 1, i + 2, i + 2, i + 1, i + 3); }
	}
	const m = new B.Mesh(name, scene);
	const d = new B.VertexData();
	d.positions = pos;
	d.indices = idx;
	d.applyToMesh(m, false);
	m.material = mat;
	m.isPickable = false;
	m.alwaysSelectAsActiveMesh = true;
	return m;
}

const mul = (m, v)=>[m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]];   // 列存矩阵 × 向量

// 真实大小:日月约半度;行星小到看不出圆面,按星等画成一点光。天文馆画的球:太阳 28、月亮 20(半径 820 处)
export const TRUE_SCALE = { Sun: 0.273, Moon: 0.372 };

export function createBodies(B, scene, r, { base = 'sky/' } = {}){
	const S = B.Effect.ShadersStore;
	S.questGlowVertexShader = GLOW_VERT;
	S.questGlowFragmentShader = GLOW_FRAG;
	const mats = {};         // id → { mat, tex, was: 天文馆那颗球原来的材质, mesh }
	const hid = new Map();
	const hide = (m)=>{ if(m && m.layerMask !== 0 && !hid.has(m)){ hid.set(m, m.layerMask); m.layerMask = 0; } };
	const show = (m)=>{ if(hid.has(m)){ m.layerMask = hid.get(m); hid.delete(m); } };
	const ballOf = (id)=>{
		if(mats[id]){ return mats[id]; }
		const m = { bad: false };
		const tex = bodyTexture(B, scene, id, base, ()=>{ m.bad = true; });      // 影像没取到:那颗照天文馆原来的样子
		const mat = ballMaterial(B, scene, `body-surface-mat-${id}-real`, tex);
		mat.onError = ()=>{ m.bad = true; };
		// 天文馆换盘会连材质一起释放整个图层:这一份是我们的,留着接着用
		const really = mat.dispose.bind(mat);
		mat.dispose = ()=>{};
		mats[id] = Object.assign(m, { mat, tex, really, was: null, mesh: null });
		return mats[id];
	};
	// 天文馆的球有四千多个面,十颗占了一帧里顶点的三成;明暗是逐像素算的,圆边四十来段已经看不出棱
	const slim = (mesh)=>{
		try{
			const r0 = mesh.getBoundingInfo().boundingBox.extendSize.x;
			if(B.VertexData.CreateSphere && mesh.getTotalVertices() > 1200){ B.VertexData.CreateSphere({ diameter: r0 * 2, segments: 18 }).applyToMesh(mesh); }
		}catch(e){ /* 照旧 */ }
	};
	let ring = null;
	const ringMesh = ()=>{
		if(ring){ return ring; }
		const mat = ringMaterial(B, scene, 'quest-saturn-ring-mat');
		const really = mat.dispose.bind(mat);
		mat.dispose = ()=>{};
		ring = { mat, really, mesh: null, of: null };
		return ring;
	};
	const buildRing = (radius)=>{
		const m = ringPlane(B, scene, 'quest-saturn-ring', radius, ringMesh().mat);
		m.metadata = { questSky: true };
		return m;
	};
	// 柔光那十块
	const glowMat = new B.ShaderMaterial('quest-glow-mat', scene, 'questGlow', { attributes: ['position'], uniforms: ['view', 'projection', 'at', 'tint'], needAlphaBlending: true });
	glowMat.backFaceCulling = false;
	glowMat.disableDepthWrite = true;
	glowMat.depthFunction = B.Constants && B.Constants.ALWAYS !== undefined ? B.Constants.ALWAYS : 519;
	glowMat.alphaMode = B.Constants && B.Constants.ALPHA_ADD !== undefined ? B.Constants.ALPHA_ADD : 1;
	const glow = new B.Mesh('quest-body-glow', scene);
	{
		const pos = [];
		const idx = [];
		IDS.forEach((_, i)=>{ [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([x, y])=>pos.push(x, y, i)); idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3); });
		const d = new B.VertexData();
		d.positions = pos;
		d.indices = idx;
		d.applyToMesh(glow, false);
		glow.material = glowMat;
		glow.isPickable = false;
		glow.alwaysSelectAsActiveMesh = true;
		glow.metadata = { questSky: true };
	}
	const at = new Float32Array(IDS.length * 4);
	const tint = new Float32Array(IDS.length * 4);
	const v3 = (a)=>new B.Vector3(a[0], a[1], a[2]);
	const seen = {};
	let turns = 0;

	return {
		glow,
		seen,
		get ring(){ return ring && ring.mesh; },
		// 每帧:sky = J2000 → 场景(列存);skyAt(方向) = 那个方向天的颜色;state = skyState;truth = 真实大小
		tick({ jd, sky, skyAt, state, orbit, truth, ground }){
			const meshes = r.bodyMeshes || {};
			if((turns += 1) % 600 === 0){ hid.forEach((_, m)=>{ if(m.isDisposed && m.isDisposed()){ hid.delete(m); } }); }
			(r.followMeshes || []).forEach((it)=>{ if(it && it.mesh && HOST_EXTRA.test(it.mesh.name)){ hide(it.mesh); } });
			const sunMesh = meshes.Sun;
			const sunAt = sunMesh ? sunMesh.getAbsolutePosition() : null;
			const night = orbit ? 1 : state.dark;
			IDS.forEach((id, i)=>{
				const mesh = meshes[id];
				at[i * 4 + 3] = 0;
				if(!mesh || (mesh.isDisposed && mesh.isDisposed())){ return; }
				const m = ballOf(id);
				if(m.bad || !(m.tex.isReady ? m.tex.isReady() : true)){
					if(mesh.material === m.mat && m.was){ mesh.material = m.was; }
					return;       // 影像还没到:先用原来那颗
				}
				if(mesh.material !== m.mat){
					// 天文馆换盘连着旧球一起释放的是我们这份(释放不掉,留着接着用);它自己那份材质没人管了,这里释放
					if(m.was && m.mesh && m.mesh.isDisposed && m.mesh.isDisposed()){ try{ m.was.dispose(false, false); }catch(e){ /* 已释放 */ } }
					m.was = mesh.material;
					mesh.material = m.mat;
					m.mesh = mesh;
					slim(mesh);
				}
				const p = mesh.getAbsolutePosition();
				const n = Math.hypot(p.x, p.y, p.z) || 1;
				const dir = [p.x / n, p.y / n, p.z / n];
				// 受光方向:月亮离我们近,太阳就在天上那个方向;行星按它自己在太阳系里的位置
				const lt = id === 'Sun' || id === 'Moon' ? null : lighting(id, jd);
				const toSun = lt ? mul(sky, lt.toSun) : (sunAt ? [sunAt.x, sunAt.y, sunAt.z].map((x)=>x / Math.hypot(sunAt.x, sunAt.y, sunAt.z)) : [0, 1, 0]);
				// 月亮的正脸朝着我们:它看我们的方向 = 反着的视线,换回 J2000
				const back = id === 'Moon' ? [0, 1, 2].map((c)=>-(sky[c * 3] * dir[0] + sky[c * 3 + 1] * dir[1] + sky[c * 3 + 2] * dir[2])) : null;
				const ax = bodyAxes(id, jd, back);
				const rows = [ax.x, ax.y, ax.z].map((a)=>mul(sky, a));
				const toBody = new Float32Array(9);
				for(let c = 0; c < 3; c += 1){ for(let k = 0; k < 3; k += 1){ toBody[c * 3 + k] = rows[k][c]; } }
				const scale = truth && TRUE_SCALE[id] ? TRUE_SCALE[id] : 1;
				if(mesh.scaling.x !== scale){ mesh.scaling.setAll(scale); }
				const dot1 = truth && !TRUE_SCALE[id];
				if(dot1){ hide(mesh); seen[id] = true; }else if(seen[id]){ show(mesh); seen[id] = false; }
				const behind = orbit ? [0.0021, 0.0029, 0.0056] : skyAt(dir);
				const dayDim = id === 'Sun' ? 1 : 0.42 + 0.58 * night;
				m.mat.setMatrix3x3('toBody', toBody);
				m.mat.setVector3('toSun', v3(toSun));
				m.mat.setVector4('look', new B.Vector4(GAIN[id] * dayDim * (id === 'Sun' ? 2.6 : 1), id === 'Moon' ? 0.15 : 0.75, id === 'Moon' ? 0.012 * night : 0.004, id === 'Sun' ? 1 : 0));
				m.mat.setVector3('behind', v3(id === 'Sun' ? [0, 0, 0] : behind));
				// 柔光(日食时太阳月亮由另一套画,被藏起来的不亮)
				const gone = mesh.layerMask === 0 && !dot1;
				const below = ground && dir[1] < -0.015;
				if(!gone && !below && mesh.isEnabled() && mesh.isVisible !== false){
					const [rgb, k, size] = GLOW[id];
					const rad = mesh.getBoundingInfo().boundingBox.extendSize.x;
					let power = k * (id === 'Sun' ? 0.9 : (0.10 + 0.90 * night) * (id === 'Moon' ? state.lit ** 1.3 : 1));
					let wide = rad * scale * size;
					let core = -1 / size;
					if(dot1){       // 一点光:按星等定大小亮暗,与旁边的恒星同一把尺
						const mag = magnitude(id, jd);
						const f = Math.pow(10, -0.4 * mag);
						const px = (3.4 + 13.5 * Math.pow(f, 0.42)) * 1.35;
						wide = n * px / 2 / 1432;
						core = Math.min(0.6, 1.9 / px * (0.95 + 0.75 * Math.pow(f, 0.25)));
						power = Math.min(1.2, 1.75 * Math.pow(f, 0.36)) * (mag > state.limit ? 0 : 0.15 + 0.85 * night);
					}
					at.set([p.x, p.y, p.z, power > 0.002 ? wide : 0], i * 4);
					tint.set([rgb[0] * power, rgb[1] * power, rgb[2] * power, core], i * 4);
				}
				if(id === 'Saturn'){
					const rm = ringMesh();
					const pole = mul(sky, poleOf('Saturn'));
					m.mat.setVector4('ring', new B.Vector4(pole[0], pole[1], pole[2], 1));
					if(!rm.mesh || rm.of !== mesh || rm.mesh.isDisposed()){
						if(rm.mesh && !rm.mesh.isDisposed()){ rm.mesh.dispose(false, false); }
						rm.mesh = buildRing(mesh.getBoundingInfo().boundingBox.extendSize.x);
						rm.mesh.parent = mesh;
						rm.of = mesh;
					}
					const want = !dot1 && !gone;
					if(rm.mesh.isEnabled(false) !== want){ rm.mesh.setEnabled(want); }
					rm.mesh.renderingGroupId = mesh.renderingGroupId;
					rm.mat.setVector3('axisX', v3(rows[0]));
					rm.mat.setVector3('axisY', v3(rows[1]));
					rm.mat.setVector3('toSun', v3(toSun));
					rm.mat.setVector3('behind', v3(behind));
					const sunSide = pole[0] * toSun[0] + pole[1] * toSun[1] + pole[2] * toSun[2];
					const eyeSide = -(pole[0] * dir[0] + pole[1] * dir[1] + pole[2] * dir[2]);
					rm.mat.setVector2('look', new B.Vector2(GAIN.Saturn * dayDim, sunSide * eyeSide >= 0 ? 1 : 0));
				}
			});
			glowMat.setArray4('at', Array.from(at));
			glowMat.setArray4('tint', Array.from(tint));
		},
		dispose(){
			IDS.forEach((id)=>{
				const m = mats[id];
				if(!m){ return; }
				if(m.mesh && !(m.mesh.isDisposed && m.mesh.isDisposed()) && m.mesh.material === m.mat){ m.mesh.material = m.was; m.mesh.scaling.setAll(1); }
				m.really(false, false);
				m.tex.dispose();
			});
			hid.forEach((v, m)=>{ if(!(m.isDisposed && m.isDisposed())){ m.layerMask = v; } });
			if(ring){ if(ring.mesh && !ring.mesh.isDisposed()){ ring.mesh.dispose(false, false); } ring.really(false, false); }
			glow.dispose();
			glowMat.dispose();
		},
	};
}
