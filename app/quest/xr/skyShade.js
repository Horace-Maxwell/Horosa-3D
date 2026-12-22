// 天幕:每个方向是什么颜色。白天、日出日落、暮色按太阳此刻的方位与高度取离线算好的天色表(scripts/sky/bake_sky.py),
// 月夜再加一份月光;夜里露出银河(真实的全天照片,J2000 赤道坐标,随天转)。
// 一整个球一次画完:每个像素查两三次贴图,没有逐帧重画的画布。亮的地方加一点点抖动,暗天的渐变不出现一圈圈的台阶。

export const SKY_TAB = { s: 48, v: 48, u: 32 };      // 与 bake_sky.py 一致
export const SKY_TAB_BYTES = SKY_TAB.s * SKY_TAB.v * SKY_TAB.u * 4;
const DEG = Math.PI / 180;
// 月光照的天比同样的日光照的天蓝(眼睛在暗处偏蓝)
export const MOON_TINT = [0.44, 0.68, 1.16];
// 天边整个抬高多少(正弦,约三度)
export const SINK = 0.056;
const clamp01 = (x)=>Math.max(0, Math.min(1, x));
export const smooth = (a, b, x)=>{ const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// 太阳(月亮)高度(度)→ 表里那一轴的位置
export function tableS(alt){
	return alt < 0 ? 0.5 - 0.5 * Math.sqrt(Math.min(20, -alt) / 20) : 0.5 + 0.5 * Math.sqrt(Math.min(90, alt) / 90);
}
// 天有多黑:0 = 太阳还在地平下六度以内,1 = 天文昏影之后
export const nightOf = (sunAlt)=>1 - smooth(-17, -7, sunAlt);
// 月光有多强:满月高挂 = 1(月相按照亮的那一份,弯月暗得很快)
export const moonlightOf = (moonAlt, lit)=>smooth(-1, 25, moonAlt) * Math.pow(clamp01(lit), 2.2);
// 肉眼看得见几等的星:太阳没落透、月光亮时少看到一些
export function limitMag(sunAlt, moonlight = 0){
	const dusk = sunAlt >= 0 ? -1.5 : sunAlt <= -17 ? 6.9 : -1.5 + 8.4 * smooth(0, 17, -sunAlt);
	return Math.min(dusk, 6.9 - 1.7 * moonlight * nightOf(sunAlt));
}

const VERT = `precision highp float;
attribute vec3 position;
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vDir;
void main(){
	vDir = position;
	gl_Position = viewProjection * world * vec4(position, 1.0);
}`;

const TABLE = `
uniform highp sampler3D skyTab;
const vec3 TAB = vec3(${SKY_TAB.u}.0, ${SKY_TAB.v}.0, ${SKY_TAB.s}.0);
vec3 tabAt(float az, float up, float s){
	vec3 t = vec3(sqrt(clamp(az / 3.14159265, 0.0, 1.0)), sqrt(asin(clamp(up, 0.0, 1.0)) / 1.57079633), s);
	vec3 c = texture(skyTab, (t * (TAB - 1.0) + 0.5) / TAB).rgb;
	return c * c;
}
float azGap(vec3 d, vec3 body){
	vec2 a = d.xz; vec2 b = body.xz;
	float k = length(a) * length(b);
	return k > 1e-6 ? acos(clamp(dot(a, b) / k, -1.0, 1.0)) : 1.5;
}
// 太阳那份天光:全食时整圈天边像日落(离哪边都一样)
vec3 sunSky(vec3 d, vec4 sun, vec2 ecl){
	vec3 c = tabAt(azGap(d, sun.xyz), d.y, sun.w) * ecl.x;
	if(ecl.y > 0.0){ c = mix(c, tabAt(1.2, d.y, ecl.y), smoothstep(0.0, 1.0, 1.0 - ecl.x)); }
	return c;
}
`;

const FRAG = `precision highp float;
precision highp sampler3D;
varying vec3 vDir;
${TABLE}
uniform sampler2D milky;
uniform mat3 toSky;
uniform vec4 sun;
uniform vec4 moon;
uniform vec2 eclipse;
uniform vec4 gains;      // 月光、夜底色、银河、大气开没开
uniform vec3 glow;       // 太阳近旁的光晕(颜色已乘好强度)
uniform vec3 moonGlow;
uniform float solid;     // 看见房间时:天幕只剩银河,盖住房间多少
uniform float floorFrom; // 往下看到这个角度(正弦)以下全是地面,-2 = 没有地面
void main(){
	vec3 d = normalize(vDir);
	if(d.y < floorFrom){ gl_FragColor = vec4(0.0, 0.0, 0.0, solid); return; }      // 地面盖着的那半边不必算
	vec3 up = vec3(d.x, max(d.y - ${SINK}, 0.0), d.z);      // 四周的山挡着地平线上几度:天边的颜色抬高一点,从山脊后面露出来
	vec3 c = vec3(0.0);
	float below = d.y < 0.0 ? exp(d.y * 7.0) : 1.0;
	if(gains.w > 0.0){
		if(sun.w > 0.0){ c += sunSky(up, sun, eclipse); }
		if(gains.x > 0.0){ c += tabAt(azGap(up, moon.xyz), up.y, moon.w) * vec3(${MOON_TINT.join(', ')}) * gains.x; }
		float low = exp(-asin(clamp(up.y, 0.0, 1.0)) * 4.5);
		c += mix(vec3(0.0021, 0.0029, 0.0056), vec3(0.0082, 0.0094, 0.0130), low) * gains.y;
		float sunGap = acos(clamp(dot(d, sun.xyz), -1.0, 1.0));
		c += glow * (0.55 * exp(-sunGap * 26.0) + 0.30 * exp(-sunGap * 7.0));
		float moonGap = acos(clamp(dot(d, moon.xyz), -1.0, 1.0));
		c += moonGlow * (0.6 * exp(-moonGap * 30.0) + 0.16 * exp(-moonGap * 9.0));
		c *= below;
	}
	if(gains.z > 0.0){
		vec3 q = toSky * d;
		vec2 uv = vec2((1.57079633 - atan(q.y, q.x)) / 6.28318531, 0.5 - asin(clamp(q.z, -1.0, 1.0)) / 3.14159265);
		vec3 m = textureLod(milky, uv, 0.0).rgb;
		m = m * m * mix(vec3(1.0), vec3(1.0, 0.96, 0.9), 0.5);
		float air = gains.w > 0.0 ? 1.0 - 0.85 * exp(-max(d.y, 0.0) * 9.0) : 1.0;
		c += m * gains.z * air;
	}
	c = max(vec3(0.0), mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.16));      // 颜色略浓一点
	c = 1.0 - exp(-c * 1.02);
	c = pow(c, vec3(1.0 / 2.2));
	float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
	gl_FragColor = vec4(solid < 1.0 ? c * 0.8 : c + (n - 0.5) / 255.0, solid);
}`;

// 地面:照片里近处的草石、远处的山(天空那半已经裁掉)。按此刻的天光与日光 / 月光上色;越远越染上那个方向天边的颜色
const GROUND_VERT = `precision highp float;
attribute vec3 position;
attribute vec2 uv;
#ifdef FADE
attribute vec4 color;
#endif
uniform mat4 world;
uniform mat4 viewProjection;
varying vec3 vDir;
varying vec2 vUv;
varying float vA;
void main(){
	vDir = position;
	vUv = uv;
	vA = 1.0;
#ifdef FADE
	vA = color.a;
#endif
	gl_Position = viewProjection * world * vec4(position, 1.0);
}`;
const GROUND_FRAG = `precision highp float;
precision highp sampler3D;
varying vec3 vDir;
varying vec2 vUv;
varying float vA;
${TABLE}
uniform sampler2D photo;
uniform vec4 sun;
uniform vec4 moon;
uniform vec2 eclipse;
uniform vec4 gains;
uniform vec3 light;
uniform float stay;      // 走进星空时地面化掉
uniform float nearFrom;  // 往下看到这个角度以下由脚下那片真的地画(见 groundNear),-2 = 没有
void main(){
	if(normalize(vDir).y < nearFrom){ discard; }
	vec4 t = texture2D(photo, vUv);
	float a = t.a * vA * stay;
	if(a < 0.004){ discard; }
	vec3 d = normalize(vDir);
	vec3 c = t.rgb * t.rgb * light;
	float far = smoothstep(-0.07, 0.02, d.y) * 0.16 + smoothstep(-0.006, 0.06, d.y) * 0.22;
	vec3 h = vec3(0.0);
	vec3 e = vec3(d.x, 0.13, d.z);      // 山脊上方那片天,不取贴着地平最亮的那一条:对着日落的山是暗的剪影
	if(gains.w > 0.0){
		if(sun.w > 0.0){ h += sunSky(e, sun, eclipse); }
		if(gains.x > 0.0){ h += tabAt(azGap(e, moon.xyz), 0.13, moon.w) * vec3(${MOON_TINT.join(', ')}) * gains.x; }
		h += vec3(0.0074, 0.0086, 0.0120) * gains.y;
	}else{ far = 0.0; }
	c = mix(c, h * 0.62, far);
	c = 1.0 - exp(-c * 1.02);
	gl_FragColor = vec4(pow(c, vec3(1.0 / 2.2)), a);
}`;

const sub = (a, b, t)=>a + (b - a) * t;
const mix3 = (a, b, t)=>[sub(a[0], b[0], t), sub(a[1], b[1], t), sub(a[2], b[2], t)];
// 同一张表在这边也查得到(日月行星背后那片天是什么颜色):方位差、仰角的正弦、太阳那一轴
export function tableAt(bytes, az, up, s){
	const { s: NS, v: NV, u: NU } = SKY_TAB;
	const f = [Math.sqrt(clamp01(az / Math.PI)) * (NU - 1), Math.sqrt(Math.asin(clamp01(up)) / (Math.PI / 2)) * (NV - 1), clamp01(s) * (NS - 1)];
	const i = f.map((x, k)=>Math.min([NU, NV, NS][k] - 2, Math.floor(x)));
	const t = f.map((x, k)=>x - i[k]);
	const out = [0, 0, 0];
	for(let k = 0; k < 8; k += 1){
		const a = k & 1, b = (k >> 1) & 1, c = k >> 2;
		const w = (a ? t[0] : 1 - t[0]) * (b ? t[1] : 1 - t[1]) * (c ? t[2] : 1 - t[2]);
		if(!w){ continue; }
		const o = (((i[2] + c) * NV + i[1] + b) * NU + i[0] + a) * 4;
		for(let q = 0; q < 3; q += 1){ out[q] += bytes[o + q] / 255 * w; }
	}
	return out.map((x)=>x * x);
}
const gapOf = (a, b)=>{ const k = Math.hypot(a[0], a[2]) * Math.hypot(b[0], b[2]); return k > 1e-6 ? Math.acos(Math.max(-1, Math.min(1, (a[0] * b[0] + a[2] * b[2]) / k))) : 1.5; };
// 天幕着色器里那几项加起来(银河与日月近旁的光晕不算)
export function skyColorAt(bytes, dir, { sun, sunS, moon, moonS, moonGain, eclipse, air }){
	if(!air){ return [0, 0, 0]; }
	const up = Math.max(0, dir[1] - SINK);
	const c = [0, 0, 0];
	if(sunS > 0){ tableAt(bytes, gapOf(dir, sun), up, sunS).forEach((v, i)=>{ c[i] += v * eclipse[0]; }); }
	if(moonGain > 0){ tableAt(bytes, gapOf(dir, moon), up, moonS).forEach((v, i)=>{ c[i] += v * MOON_TINT[i] * moonGain; }); }
	const low = Math.exp(-Math.asin(up) * 4.5);
	[[0.0021, 0.0082], [0.0029, 0.0094], [0.0056, 0.0130]].forEach(([a, b], i)=>{ c[i] += a + (b - a) * low; });
	return c;
}

// 照在地上的光:照片是黄昏拍的、偏蓝偏暗,白天要提亮、压蓝
export function groundLight(sunAlt, moonlight, eclipse = 1){
	const day = smooth(-1, 22, sunAlt);
	const dusk = smooth(-9, 0, sunAlt);
	const gold = dusk * (1 - smooth(4, 24, sunAlt));
	let c = [0.020, 0.024, 0.030];
	c = mix3(c, [0.42, 0.40, 0.44], dusk);
	c = mix3(c, [3.3, 3.25, 1.95], day);
	c = [c[0] * (1 + 0.55 * gold), c[1] * (1 + 0.12 * gold), c[2] * (1 - 0.12 * gold)];
	const k = Math.max(0.08, eclipse);
	const m = moonlight * nightOf(sunAlt) * 0.105;
	return [c[0] * k + m * 0.72, c[1] * k + m * 0.9, c[2] * k + m * 1.15];
}
// 太阳近旁的光晕:高处近白,贴着地平橙红;落下去就没有了
export function sunGlow(sunAlt, eclipse = 1){
	const on = smooth(-1.6, 0.6, sunAlt) * eclipse;
	const c = mix3([1.0, 0.42, 0.14], [1.0, 0.93, 0.80], smooth(0, 22, sunAlt));
	return c.map((v)=>v * on);
}

// 读天色表 + 银河照片;读不到返回 null(天文馆照原来的样子画)
export function loadSkyAssets(B, scene, { base = 'sky/', get = (u)=>fetch(u) } = {}){
	return Promise.resolve().then(()=>get(`${base}sky.bin`)).then((r)=>(r && r.ok ? r.arrayBuffer() : null)).then((buf)=>{
		if(!buf || buf.byteLength !== SKY_TAB_BYTES || !B.RawTexture3D){ return null; }
		const C = B.Constants || {};
		const bytes = new Uint8Array(buf);
		const tab = new B.RawTexture3D(bytes, SKY_TAB.u, SKY_TAB.v, SKY_TAB.s, C.TEXTUREFORMAT_RGBA !== undefined ? C.TEXTUREFORMAT_RGBA : 5, scene, false, false, B.Texture.BILINEAR_SAMPLINGMODE);
		tab.wrapU = B.Texture.CLAMP_ADDRESSMODE;
		tab.wrapV = B.Texture.CLAMP_ADDRESSMODE;
		tab.wrapR = B.Texture.CLAMP_ADDRESSMODE;
		// 等银河的照片到了再换:天幕要两样都齐才画得出来。照片没取到也算没有(引擎会拿一张棋盘格顶替)
		return new Promise((done)=>{
			const milky = new B.Texture(`${base}milkyway.webp`, scene, true, false, B.Texture.BILINEAR_SAMPLINGMODE, ()=>done(milky), ()=>done(null));
			milky.wrapU = B.Texture.WRAP_ADDRESSMODE;
			milky.wrapV = B.Texture.CLAMP_ADDRESSMODE;
		}).then((milky)=>{
			if(!milky){ tab.dispose(); return null; }
			return { tab, bytes, milky, dispose(){ tab.dispose(); milky.dispose(); } };
		});
	}).catch(()=>null);
}

const SHARED = ['world', 'viewProjection', 'sun', 'moon', 'eclipse', 'gains'];
export function skyMaterial(B, scene, assets){
	B.Effect.ShadersStore.questSkyVertexShader = VERT;
	B.Effect.ShadersStore.questSkyFragmentShader = FRAG;
	const m = new B.ShaderMaterial('quest-sky-mat', scene, 'questSky', {
		attributes: ['position'], uniforms: [...SHARED, 'toSky', 'glow', 'moonGlow', 'solid', 'floorFrom'], samplers: ['skyTab', 'milky'],
	});
	m.setTexture('skyTab', assets.tab);
	m.setTexture('milky', assets.milky);
	m.backFaceCulling = false;
	m.disableDepthWrite = true;
	return m;
}
export function groundMaterial(B, scene, assets, photo, fade){
	B.Effect.ShadersStore.questGroundVertexShader = GROUND_VERT;
	B.Effect.ShadersStore.questGroundFragmentShader = GROUND_FRAG;
	const m = new B.ShaderMaterial(`quest-ground-mat${fade ? '-near' : ''}`, scene, 'questGround', {
		attributes: ['position', 'uv', ...(fade ? ['color'] : [])], uniforms: [...SHARED, 'light', 'stay', 'nearFrom'], samplers: ['skyTab', 'photo'],
		defines: fade ? ['#define FADE'] : [], needAlphaBlending: true,
	});
	m.setTexture('skyTab', assets.tab);
	m.setTexture('photo', photo);
	m.backFaceCulling = false;
	m.disableDepthWrite = true;
	m.depthFunction = B.Constants && B.Constants.ALWAYS !== undefined ? B.Constants.ALWAYS : 519;
	return m;
}
export { DEG };
