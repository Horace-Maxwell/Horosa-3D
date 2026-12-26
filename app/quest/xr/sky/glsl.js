// 沉浸里的天空 · 着色器。主仓的着色器把方向按立体投影落到一张平面画布上;头显里每只眼有自己的透视投影(还是偏心的),
// 所以只换「投影」那一段,星点、线、天体、图画的正文照用主仓的 —— 那边改了画法这边跟着变。
// 整屏逐像素算的那几样(天光、银河、山影与湖)换成网格:颜色在顶点上算,像素上只剩插值,头显才画得动。
// 注释里别写英文分号:有的引擎按它断句(shaderComments.test.js 看着)。
import * as HOST from '../../../components/planetarium/sky/shaders';

// 地平坐标(x 东、y 北、z 天顶)→ 场景坐标(x 东、y 上、z 南)
export const enuToWorld = (v)=>[v[0], v[2], -v[1]];
export const worldToEnu = (v)=>[v[0], -v[2], v[1]];

// 折射:往天顶抬 r(不到百分之一弧度,正弦余弦按级数算)。主仓那边先求高度角再求回来,头显显卡的反三角只准到万分之几,放大几百倍看就整张偏了;
// 这里只用它查抬多少,方向本身不经过它。
// 天在无穷远:方向只转不移(齐次坐标 w = 0),深度钉在最远。u_ball.w > 0 时改画成一颗看得见的球(从外面看):u_ball = (球心, 半径)
const SKY_DEPTH = '0.99998';
export const PROJECT = `uniform mat3 u_enu;
uniform vec4 u_proj;
uniform vec4 u_ball;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
const float DEG = 57.29577951308232;
float g_depth = ${SKY_DEPTH}, g_w = 1.0;
float refraction(float h){
	float a = max(h, -1.0);
	float r = 1.02 / tan((a + 10.3 / (a + 5.11)) / DEG) / 60.0 * (283.0 / 288.0);
	return h < -1.0 ? r * clamp((h + 6.0) / 5.0, 0.0, 1.0) : max(0.0, r);
}
vec3 bend(vec3 v){
	if(u_proj.w < 0.5){ return v; }
	float r = refraction(asin(clamp(v.z, -1.0, 1.0)) * DEG) / DEG, c = length(v.xy);
	float cr = 1.0 - r * r * 0.5, sr = r - r * r * r / 6.0;
	return vec3(v.xy * (c > 1e-6 ? cr - v.z * sr / c : 1.0), v.z * cr + c * sr);
}
vec4 projectSeen(vec3 e){
	vec3 w = mat3(modelMatrix) * vec3(e.x, e.z, -e.y);
	vec4 c;
	float face = 1.0;
	if(u_ball.w > 0.0){
		vec3 p = u_ball.xyz + w * u_ball.w;
		c = projectionMatrix * viewMatrix * vec4(p, 1.0);
		face = dot(p - cameraPosition, w) < 0.0 ? 1.0 : 0.16;
		g_depth = c.w > 0.0 ? c.z / c.w : 1.0;
	}else{
		c = projectionMatrix * vec4(mat3(viewMatrix) * w, 0.0);
	}
	if(c.w <= 1e-5){ return vec4(0.0, 0.0, -1.0, 0.0); }
	g_w = c.w;
	return vec4(c.xy / c.w, 1.0, face);
}
vec4 project(vec3 dir){ return projectSeen(bend(u_enu * dir)); }`;

// 把主仓着色器里的投影段换掉。那边改了写法、认不出来就当场报错(skyGlsl.test.js 与构建后的模拟头显都会撞上),不悄悄画错
const HOST_PROJECT = /uniform mat3 u_enu;[\s\S]*?return vec4\(v\.x \* k \* u_proj\.x[^\n]*\n\}/;
function swap(src, from, to, what){
	const out = src.replace(from, to);
	if(out === src){ throw new Error(`sky.glsl: ${what}`); }
	return out;
}
const xr = (src, what)=>swap(swap(src, HOST_PROJECT, ()=>PROJECT, `${what}.project`), /^#version 300 es\n/, '', `${what}.version`);

// 星点:深度钉到最远;贴近地平的闪烁一点(u_twinkle = 时间,幅度)
export const STAR_VS = swap(swap(xr(HOST.STAR_VS, 'star'), 'uniform vec3 u_beta;', 'uniform vec3 u_beta;\nuniform vec2 u_twinkle;', 'star.uniform'),
	/gl_Position = vec4\(p\.xy, 0\.0, 1\.0\);\n\tgl_PointSize = ([^\n]*);/, (all, size)=>`gl_Position = vec4(p.xy, g_depth, 1.0);
	gl_PointSize = ${size};
	float low = 1.0 - clamp(bend(u_enu * dir).z * 1.6, 0.0, 0.92);
	float beat = sin(u_twinkle.x * (5.0 + 7.0 * fract(a_pos.x * 91.7)) + a_pos.y * 411.0) * sin(u_twinkle.x * (3.1 + 4.0 * fract(a_pos.z * 57.3)) + a_pos.x * 233.0);
	v_alpha *= 1.0 + u_twinkle.y * low * beat;`, 'star.position');
export const STAR_FS = swap(HOST.STAR_FS, /^#version 300 es\n/, '', 'star.fs');
// 行星与卫星的亮点:放大镜里(u_close = 1)位置在外面按镜头算好 —— a_pos.xy 是离镜头正中偏多少(切平面),a_move.z 是多高的正弦(同 BODY_VS 的道理)
export const POINT_VS = [
	['uniform vec3 u_beta;', 'uniform vec3 u_beta;\nuniform float u_close;'],
	['vec4 p = project(dir);', `float high = u_close > 0.5 ? a_move.z : bend(u_enu * dir).z;
	vec4 flat4 = projectionMatrix * vec4(a_pos.xy, -1.0, 0.0);
	vec4 p = u_close > 0.5 ? vec4(flat4.xy / flat4.w, 1.0, 1.0) : project(dir);`],
	['max(0.03, bend(u_enu * dir).z)', 'max(0.03, high)'], ['clamp(bend(u_enu * dir).z * 1.6', 'clamp(high * 1.6'],
].reduce((src, [from, to])=>swap(src, from, ()=>to, `point.${from}`), STAR_VS);

// 线:两端各自的深度;从外面看时才分前后
export const LINE_VS = swap(swap(swap(xr(HOST.LINE_VS, 'line'), 'vec4 A = project(a_a), B = project(a_b);', 'vec4 A = project(a_a); float da = g_depth; vec4 B = project(a_b); float db = g_depth;', 'line.ends'),
	'float lim = u_proj.z > 0.5 ? -2.0 : -0.55;', 'float lim = -0.55;', 'line.limit'),
'gl_Position = vec4(p / (u_res * 0.5), 0.0, 1.0);', 'gl_Position = vec4(p / (u_res * 0.5), mix(da, db, q.x), 1.0);', 'line.position');
// 放大镜里贴着一颗星的记号(选中的圈、坑沿):u_base.w = 1 时两端记的是离它偏多少,加上它在镜头里的方向 u_base.xyz 就是(同 BODY_VS 的道理)
export const NEAR_LINE_VS = swap(LINE_VS, 'vec4 project(vec3 dir){ return projectSeen(bend(u_enu * dir)); }', ()=>`uniform vec4 u_base;
vec4 project(vec3 dir){
	if(u_base.w < 0.5){ return projectSeen(bend(u_enu * dir)); }
	vec4 c = projectionMatrix * vec4(u_base.xyz + u_enu * dir, 0.0);
	return c.w <= 1e-5 ? vec4(0.0, 0.0, -1.0, 0.0) : vec4(c.xy / c.w, 1.0, 1.0);
}`, 'near.project');
// 几十批线一次画完(LineWeb.js):方位、颜色、粗细按「第几批」从小数组里取,其余与上面一字不差。
// 32 批占 160 个四元数,顶点着色器至少给 256 个
export const WEB_SETS = 32;
export const WEB_VS = [
	['uniform mat3 u_enu;', `uniform mat3 u_frames[${WEB_SETS}];\nuniform vec4 u_tones[${WEB_SETS}];\nuniform vec2 u_hows[${WEB_SETS}];\nuniform float u_dpr;\nin float a_set;\nmat3 u_enu;`],
	['uniform vec4 u_proj;', 'vec4 u_proj;'], ['uniform float u_width;', 'float u_width;'], ['uniform vec4 u_color;', 'vec4 u_color;'],
	['void main(){', `void main(){
	int k = int(a_set + 0.5);
	u_color = u_tones[k];
	if(u_color.a <= 0.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
	u_enu = u_frames[k];
	u_proj = vec4(1.0, 1.0, 0.0, u_hows[k].y);
	u_width = u_hows[k].x * u_dpr;`],
].reduce((src, [from, to])=>swap(src, from, ()=>to, `web.${from}`), LINE_VS);
export const LINE_FS = swap(HOST.LINE_FS, /^#version 300 es\n/, '', 'line.fs');

export const PICTURE_VS = swap(swap(xr(HOST.PICTURE_VS, 'picture'), 'v_front = u_proj.z > 0.5 ? p.w : step(-0.4, p.z);', 'v_front = p.w;', 'picture.front'),
	'gl_Position = vec4(p.xy, 0.0, 1.0);', 'gl_Position = p.z < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.xy, g_depth, 1.0);', 'picture.position');
export const PICTURE_FS = swap(HOST.PICTURE_FS, /^#version 300 es\n/, '', 'picture.fs');

// 天体与光晕:贴在那个方向的切平面上的方块。u_frame 的三行 = 那里的右、上、前(地平坐标),u_size = 角半径的正切。
// 放大镜推到几千倍时,显卡的单精度数记一个方向只准到千万分之一弧度,圆面会乱跳:镜子里(u_close = 1)改用先在外面算好的 u_look ——
// 那三个方向在镜头坐标里的样子,对准了的那一个差得再小也记得准
export const BODY_VS = `precision highp float;
${PROJECT}
uniform mat3 u_frame, u_look;
uniform float u_size, u_ext, u_close;
out vec2 v_p;
void main(){
	vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1)) * 2.0 - 1.0;
	v_p = q * u_ext;
	if(u_close > 0.5){
		vec4 c = projectionMatrix * vec4(u_look * vec3(v_p * u_size, 1.0), 0.0);
		gl_Position = c.w <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(c.xy / c.w, g_depth, 1.0);
		return;
	}
	vec3 e = normalize(vec3(v_p * u_size, 1.0) * u_frame);
	vec4 p = projectSeen(e);
	// 带着各角自己的远近插值:太阳的光晕铺开五十度,不带的话偏离视线正中时晕心与日面错开好几度
	gl_Position = p.z < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.xy, g_depth, 1.0) * g_w;
}`;
export const BODY_FS = swap(HOST.BODY_FS, /^#version 300 es\n/, '', 'body.fs');
export const GLOW_FS = swap(HOST.GLOW_FS, /^#version 300 es\n/, '', 'glow.fs');
export const AIR_VS = swap(HOST.SCREEN_VS, /^#version 300 es\n/, '', 'screen.vs');
export const AIR_FS = swap(HOST.ATMOSPHERE_FS, /^#version 300 es\n/, '', 'air.fs');

// 天光表的取样(与主仓 SKYLIGHT 同式;表 = 离太阳的方位差 × 高度)
const SKYLIGHT = `uniform sampler2D u_air;
uniform vec4 u_sunDir;
vec3 skylight(vec3 h){
	float alt = asin(clamp(h.z, 0.0, 1.0));
	vec2 a = normalize(h.xy + vec2(1e-6, 0.0)), b = normalize(u_sunDir.xy + vec2(1e-6, 0.0));
	float az = acos(clamp(dot(a, b), -1.0, 1.0)) / 3.14159265;
	vec3 c = textureLod(u_air, vec2(az, sqrt(alt / 1.5707963)), 0.0).rgb;
	return c * c * u_sunDir.w;
}`;
// 一格灰阶以内的抖动:天色渐变才不起一圈圈的色带
const DITHER = 'float dither(){ return (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; }';

// 天幕:网格按「离太阳的方位差 × 高度的平方根」分格,与天光表同一套坐标,顶点上取色再插值就和逐像素取一样
export const DOME_VS = `precision highp float;
layout(location=0) in vec3 position;
${PROJECT}
uniform vec4 u_night;
${SKYLIGHT}
out vec3 v_c;
void main(){
	vec2 s = normalize(u_sunDir.xy + vec2(1e-6, 0.0));
	float c = cos(position.y);
	vec2 rel = vec2(cos(position.x), sin(position.x)) * c;
	vec3 h = vec3(rel.x * s.x - rel.y * s.y, rel.x * s.y + rel.y * s.x, sin(position.y));
	v_c = u_night.rgb + vec3(0.020, 0.016, 0.011) * exp(-max(h.z, 0.0) * 7.0) * u_night.w + skylight(h);
	vec4 p = vec4(mat3(viewMatrix) * (mat3(modelMatrix) * vec3(h.x, h.z, -h.y)), 0.0);
	vec4 q = projectionMatrix * p;
	gl_Position = vec4(q.xy, q.w * ${SKY_DEPTH}, q.w);
}`;
export const DOME_FS = `precision highp float;
in vec3 v_c;
out vec4 o;
${DITHER}
void main(){ o = vec4(v_c + dither(), 1.0); }`;

// 银河:J2000 球面,经纬网格直接就是贴图坐标
export const MILKY_VS = `precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec2 uv;
uniform mat3 u_enu;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
out vec2 v_uv;
void main(){
	vec3 e = u_enu * position;
	vec4 q = projectionMatrix * vec4(mat3(viewMatrix) * (mat3(modelMatrix) * vec3(e.x, e.z, -e.y)), 0.0);
	v_uv = uv;
	gl_Position = vec4(q.xy, q.w * ${SKY_DEPTH}, q.w);
}`;
export const MILKY_FS = `precision highp float;
in vec2 v_uv;
uniform sampler2D u_milky;
uniform float u_gain;
out vec4 o;
void main(){
	vec3 m = texture(u_milky, v_uv).rgb;
	float l = dot(m, vec3(0.35, 0.4, 0.25));
	o = vec4(mix(vec3(l), m, 0.45) * vec3(1.06, 1.0, 0.92) * u_gain, 0.0);
}`;

// 四层山林的颜色(与主仓 GROUND_FS 同式),一个方位算一次就够。d = 方位的单位向量
const LAND = `uniform vec4 u_night, u_moonDir;
vec3 darkOf(){ return u_night.rgb * (0.86 + 0.9 * u_moonDir.w * vec3(0.92, 1.0, 1.14)); }
void land(vec2 d, out vec3 veil, out vec3 t0, out vec3 t1, out vec3 t2, out vec3 t3, out float lum, out float day){
	vec3 haze = skylight(vec3(d * 0.998, 0.045)), dark = darkOf();
	lum = dot(haze, vec3(0.3, 0.5, 0.2)); day = smoothstep(0.02, 0.42, lum);
	veil = haze + dark;
	vec3 sun = vec3(0.10 + lum);
	t0 = mix(dark * 0.72, mix(vec3(0.34, 0.41, 0.49) * sun, veil, 0.42), day);
	t1 = mix(dark * 0.50, mix(vec3(0.22, 0.29, 0.31) * sun, veil, 0.20), day);
	t2 = mix(dark * 0.31, mix(vec3(0.135, 0.195, 0.165) * sun, veil, 0.07), day);
	t3 = mix(dark * 0.13, vec3(0.066, 0.100, 0.078) * sun, day);
	float dusk = smoothstep(0.0, 0.10, lum) * (1.0 - day);
	t0 = mix(t0, veil * 0.34, dusk * 0.7); t1 = mix(t1, veil * 0.20, dusk * 0.7);
}`;
// 山影:position = (方位, 高度, 层 × 2 + 离山脊多深 0–1);层 0 远山 1 近岭 2 林坡 3 近树。越近越靠前,被挡住的不重画
export const RIDGE_VS = `precision highp float;
layout(location=0) in vec3 position;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
${SKYLIGHT}
${LAND}
out vec3 v_c;
void main(){
	float c = cos(position.y), layer = floor(position.z * 0.5), deep = position.z - layer * 2.0;
	vec2 d = vec2(sin(position.x), cos(position.x));
	vec3 veil, t0, t1, t2, t3; float lum, day;
	land(d, veil, t0, t1, t2, t3, lum, day);
	v_c = layer < 0.5 ? mix(t0, veil, 0.42 * deep) : (layer < 1.5 ? mix(t1, veil, 0.30 * deep) : (layer < 2.5 ? mix(t2, veil, 0.10 * deep) : t3));
	vec4 q = projectionMatrix * vec4(mat3(viewMatrix) * (mat3(modelMatrix) * vec3(d.x * c, sin(position.y), -d.y * c)), 0.0);
	gl_Position = vec4(q.xy, q.w * (0.9994 - 0.0001 * layer), q.w);
}`;
export const FADE = `float grain(){ return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); }
uniform float u_stay;`;
export const RIDGE_FS = `precision highp float;
in vec3 v_c;
out vec4 o;
${DITHER}
#ifdef THIN
${FADE}
#endif
void main(){
#ifdef THIN
	if(grain() > u_stay){ discard; }
#endif
	o = vec4(max(v_c + dither(), 0.0), 1.0);
}`;

// 水里照出来的那一圈:横 = 方位,纵 = 倒影里的仰角(开方分布)。太阳月亮挪了才重画一次;上半 = 山影与天光,下半 = 日月拖在水上的光
export const MIRROR_FS = `precision highp float;
precision highp sampler2D;
in vec2 v_ndc;
uniform sampler2D u_ridge;
${SKYLIGHT}
${LAND}
out vec4 o;
vec4 at(float s){
	float f = floor(s);
	int i = int(mod(f, 16384.0)), j = int(mod(f + 1.0, 16384.0));
	return mix(texelFetch(u_ridge, ivec2(i & 4095, (i >> 12) + 4), 0), texelFetch(u_ridge, ivec2(j & 4095, (j >> 12) + 4), 0), s - f);
}
float glint(vec2 dir, float up, vec3 d){
	float side = acos(clamp(dot(dir, normalize(d.xy + 1e-6)), -1.0, 1.0)), gap = up - asin(clamp(d.z, -1.0, 1.0));
	return exp(-pow(side / (0.012 + 0.10 * abs(gap) + 0.05 * up), 2.0)) * exp(-abs(gap) * 2.6) * smoothstep(-0.01, 0.03, d.z);
}
void main(){
	vec2 uv = v_ndc * 0.5 + 0.5;
	float az = uv.x * 6.2831853, row = fract(uv.y * 2.0), up = row * row * 1.35;
	vec2 dir = vec2(sin(az), cos(az));
	vec3 veil, t0, t1, t2, t3; float lum, day;
	land(dir, veil, t0, t1, t2, t3, lum, day);
	vec4 top = at(uv.x * 16384.0), cover = clamp((top - up) / vec4(0.004 + 0.22 * up) + 0.5, 0.0, 1.0);
	float landIn = max(max(cover.x, cover.y), max(cover.z, cover.w));
	if(uv.y < 0.5){
		vec3 g = vec3(1.0, 0.86, 0.62) * u_sunDir.w * glint(dir, up, u_sunDir.xyz) * 0.9 + vec3(0.80, 0.85, 0.92) * u_moonDir.w * (1.0 - day) * glint(dir, up, u_moonDir.xyz) * 0.34;
		o = vec4(g * (1.0 - landIn * 0.8), 1.0);
		return;
	}
	vec4 deep = clamp((top - up) * vec4(17.0, 26.0, 60.0, 20.0), 0.0, 1.0);
	t0 = mix(t0, veil, 0.42 * deep.x); t1 = mix(t1, veil, 0.30 * deep.y); t2 = mix(t2, veil, 0.10 * deep.z);
	vec3 c = mix(mix(mix(t0, t1, cover.y), t2, cover.z), t3, cover.w);
	vec3 sky = skylight(vec3(dir * cos(min(up, 1.2)), sin(min(up, 1.2)))) + darkOf();
	o = vec4(clamp(mix(sky, c, landIn), 0.0, 1.0), 1.0);
}`;
// 湖面:真的一片水平面(离脚下 u_depth 米,到对岸约 u_far 米),走动、左右眼都有远近。越平看越像镜子,往脚下沉成深色
export const LAKE_VS = `precision highp float;
layout(location=0) in vec3 position;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
${SKYLIGHT}
${LAND}
out vec3 v_p;
out vec3 v_bed;
void main(){
	vec4 w = modelMatrix * vec4(position, 1.0);
	v_p = position;
	vec2 d = normalize(vec2(position.x, -position.z) + 1e-5);
	vec3 veil, t0, t1, t2, t3; float lum, day;
	land(d, veil, t0, t1, t2, t3, lum, day);
	v_bed = mix(darkOf() * 0.20, vec3(0.045, 0.085, 0.10) * (0.12 + lum), day);
	gl_Position = projectionMatrix * viewMatrix * w;
}`;
export const LAKE_FS = `precision highp float;
in vec3 v_p;
in vec3 v_bed;
uniform sampler2D u_mirror, u_wave;
uniform vec3 u_eye;
uniform float u_time, u_plain;
out vec4 o;
${DITHER}
#ifdef THIN
${FADE}
#endif
void main(){
#ifdef THIN
	if(grain() > u_stay){ discard; }
#endif
	vec3 h = normalize(v_p - u_eye);
	float down = clamp(-h.y, 0.0, 1.0);
	// 画得省一点:平镜子,不起波
	if(u_plain > 0.5){
		vec3 still = textureLod(u_mirror, vec2(atan(h.x, -h.z) / 6.2831853, clamp(sqrt(clamp(down / 1.35, 0.0, 1.0)) * 0.5, 0.004, 0.496) + 0.5), 0.0).rgb;
		o = vec4(max(mix(v_bed, still, (0.03 + 0.94 * pow(1.0 - down, 5.0)) * 0.9) + dither(), 0.0), 1.0);
		return;
	}
	vec2 q = v_p.xz;
	vec2 w1 = texture(u_wave, q * 0.21 + u_time * vec2(0.010, 0.006)).rg - 0.5, w2 = texture(u_wave, q * 0.067 - u_time * vec2(0.004, 0.007)).rg - 0.5;
	float wave = w1.x * 0.6 + w2.x;
	float up = asin(down) + wave * 0.055 * clamp(down * 7.0, 0.0, 1.0);
	float az = atan(h.x, -h.z) / 6.2831853 + (w1.y + w2.y) * 0.010 * (0.3 + down);
	float row = sqrt(clamp(up / 1.35, 0.0, 1.0)) * 0.5;
	vec2 at = vec2(az, clamp(row, 0.004, 0.496)), gx = vec2(0.0);
	vec3 seen = textureLod(u_mirror, at + vec2(0.0, 0.5), 0.0).rgb + textureLod(u_mirror, at, 0.0).rgb * (0.55 + 0.9 * clamp(wave + 0.35, 0.0, 1.0));
	float mirror = 0.03 + 0.94 * pow(1.0 - down, 5.0);
	o = vec4(max(mix(v_bed, seen, mirror * 0.9) + dither(), 0.0), 1.0);
}`;
// 脚下这块岸:草皮与碎石,颜色跟着天光;往外沉进水里
export const SHORE_VS = `precision highp float;
layout(location=0) in vec3 position;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
${SKYLIGHT}
${LAND}
out vec3 v_p;
out vec3 v_lit, v_wet;
void main(){
	v_p = position;
	vec2 d = normalize(vec2(position.x, -position.z) + 1e-5);
	vec3 veil, t0, t1, t2, t3; float lum, day;
	land(d, veil, t0, t1, t2, t3, lum, day);
	v_lit = mix(darkOf() * 1.05, vec3(0.150, 0.190, 0.120) * (0.12 + lum), day);
	v_wet = mix(darkOf() * 0.34, vec3(0.045, 0.085, 0.10) * (0.12 + lum), day);
	gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}`;
export const SHORE_FS = `precision highp float;
in vec3 v_p;
in vec3 v_lit, v_wet;
uniform sampler2D u_wave;
uniform float u_water;
out vec4 o;
${DITHER}
#ifdef THIN
${FADE}
#endif
void main(){
#ifdef THIN
	if(grain() > u_stay){ discard; }
#endif
	float a = texture(u_wave, v_p.xz * 0.9).b, b = texture(u_wave, v_p.zx * 0.31).b, c = texture(u_wave, v_p.xz * 3.7).b;
	float tone = 0.55 + 0.9 * (a * 0.4 + b * 0.35 + c * 0.25);
	vec3 soil = v_lit * vec3(1.05, 0.86, 0.72);
	vec3 col = mix(soil, v_lit, smoothstep(0.38, 0.58, b * 0.6 + a * 0.4)) * tone;
	float wet = 1.0 - smoothstep(u_water, u_water + 0.05, v_p.y);
	o = vec4(max(mix(col, v_wet, wet * 0.85) + dither(), 0.0), 1.0);
}`;
// 岸边的草与芦苇:color = (往哪边弯, 离地多高 0–1, 深浅, 相位)
export const GRASS_VS = `precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec4 color;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
uniform float u_time;
${SKYLIGHT}
${LAND}
out vec3 v_c;
void main(){
	float h = color.g, a = color.r * 6.28318531, ph = color.a * 6.28318531 + position.x * 0.6 + position.z * 0.4;
	float sway = (sin(u_time * 1.1 + ph) * 0.6 + sin(u_time * 2.3 + ph * 1.7) * 0.4) * 0.030 * h * h;
	vec3 p = position + vec3(cos(a) * sway, 0.0, sin(a) * sway);
	vec2 d = normalize(vec2(position.x, -position.z) + 1e-5);
	vec3 veil, t0, t1, t2, t3; float lum, day;
	land(d, veil, t0, t1, t2, t3, lum, day);
	vec3 lit = mix(darkOf() * mix(0.34, 1.55, h * h), mix(vec3(0.040, 0.060, 0.034), vec3(0.235, 0.285, 0.130), h * h) * (0.12 + lum), day);
	v_c = lit * (0.55 + 0.75 * color.b);
	gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
}`;
