// 手里那件东西的着色器:石头星球、气体星球、土星环、太阳与恒星、光晕、薄大气、星云照片(怎么拼见 skyHeld.js)。
// 不受光的球四面一样亮,看着像塑料珠子。这里照真星球怎么反光来打光:石头一点光泽没有,气体往边上暗,明暗界线、环影都有。
// 写出去的就是屏幕上的颜色,透明的一律先乘好。球心与自转轴直接从模型矩阵取。
// 只是示意、不是资料的:土粒、没有图的小行星那点深浅不匀、水星火星的起伏(照图的明暗猜的)、太阳的米粒大小、恒星表面的斑驳与十字光芒、照片的厚薄
import * as THREE from 'three';

export const GLOBE_VS = `precision highp float;
layout(location=0) in vec3 position;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
centroid out vec3 v_p, v_n, v_w;      // 四倍抗锯齿时,边上半个像素会取到三角形外头的法线,冒白点
void main(){
	v_p = position;
	mat3 m = mat3(modelMatrix);
	v_n = m * (position / vec3(dot(m[0], m[0]), dot(m[1], m[1]), dot(m[2], m[2])));      // 只有转与缩放,不必求逆
	vec4 w = modelMatrix * vec4(position, 1.0);
	v_w = w.xyz;
	gl_Position = projectionMatrix * viewMatrix * w;
}`;

const COMMON = `precision highp float;
uniform vec3 cameraPosition;
float hash13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float grain(){ return fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5; }
float vnoise(vec3 x){
	vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
		mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
vec3 shoulder(vec3 c){ vec3 t = max(c - 0.70, 0.0); return min(c, 0.70) + 0.30 * (1.0 - exp(-t / 0.30)); }
vec3 display(vec3 c){
	c = max(c, 0.0);
	vec3 s = mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
	return s + grain() / 255.0;
}`;

// 按经纬度取图:接缝处不断;放得比图还大时用三次曲线插值
const MAPS = `
vec2 lonlat(vec3 p){ return vec2(atan(p.z, -p.x) / 6.28318531, 0.5 - asin(clamp(p.y, -1.0, 1.0)) / 3.14159265); }
// 靠近两极,图的一行挤成一点,会露出放射状的条:那里横着多取一截,取到与竖着一样宽
vec3 cubic(sampler2D m, vec2 uv, vec2 gx, vec2 gy){
	vec2 size = vec2(textureSize(m, 0));
	float round_ = sin(uv.y * 3.14159265);
	if(round_ < 0.42){ return textureGrad(m, uv, vec2(max(max(abs(gx.x), abs(gy.x)), 1.0 / (size.x * max(round_, 0.004))), 0.0), vec2(0.0, max(max(abs(gx.y), abs(gy.y)), 1.0 / size.y))).rgb; }
	float dense = max(length(gx * size), length(gy * size));
	if(dense > 0.9){ return textureGrad(m, uv, gx, gy).rgb; }
	vec2 p = uv * size, c = floor(p - 0.5) + 0.5, f = p - c;
	vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
	vec2 w12 = w1 + w2, a = (c - 1.0) / size, b = (c + w2 / w12) / size, d = (c + 2.0) / size;
	vec3 s = textureLod(m, vec2(b.x, a.y), 0.0).rgb * w12.x * w0.y + textureLod(m, vec2(a.x, b.y), 0.0).rgb * w0.x * w12.y + textureLod(m, b, 0.0).rgb * w12.x * w12.y
		+ textureLod(m, vec2(d.x, b.y), 0.0).rgb * w3.x * w12.y + textureLod(m, vec2(b.x, d.y), 0.0).rgb * w12.x * w3.y;
	return max(s / (w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y), 0.0);
}`;

// u_law = (石头:月面反光律占几成, 气体:Minnaert 的 k, 0 石头 1 气体, 暮光带多宽)
// u_bump = (起伏多强, 1 = 有真的法线图(月亮) 0 = 照图的明暗猜坡度, 气体沿云带的细纹, 石头的土粒);第二项 = 2:没有图,只有一色
export const GLOBE_FS = `${COMMON}
${MAPS}
centroid in vec3 v_p, v_n, v_w;
uniform sampler2D u_map, u_normal, u_ringMap;
uniform vec3 u_sun;            // 朝着光(世界坐标,单位长)
uniform vec4 u_law;
uniform vec4 u_bump;
uniform vec4 u_tone;           // 曝光、图的反差、暗面留多少、饱和
uniform vec3 u_mean;           // 图的平均色(线性)
uniform vec4 u_hue;            // 真实的色相、拉过去几成(极冠仍是白的)
uniform vec4 u_air;            // 边上薄雾的颜色与多少
uniform vec4 u_ring;           // 环的内外半径(球 = 1)、有没有环、1 / 两极压扁了几成
uniform mat4 modelMatrix;
layout(location=0) out vec4 o;
void main(){
	vec3 p = normalize(v_p), N = normalize(v_n), E = normalize(cameraPosition - v_w), L = u_sun;
	vec2 uv = lonlat(p), gx = dFdx(uv), gy = dFdy(uv);
	gx.x -= floor(gx.x + 0.5); gy.x -= floor(gy.x + 0.5);
	vec3 t = cubic(u_map, uv, gx, gy); float h1 = dot(t, vec3(0.333));
	// 图在这么近处不够细:沿云带添几丝比一格图还细的纹
	if(u_law.z > 0.5 && u_bump.z > 0.0){
		float s = vnoise(vec3(p.xz * 26.0, p.y * 150.0)) * 0.6 + vnoise(vec3(p.xz * 61.0 + 7.0, p.y * 330.0)) * 0.4 - 0.5;
		t *= 1.0 + u_bump.z * s * smoothstep(1.0, 0.75, abs(p.y));
	}
	t = max(mix(u_mean, t, u_tone.y), 0.0);
	float lum = dot(t, vec3(0.2126, 0.7152, 0.0722));
	t = max(mix(vec3(lum), t, u_tone.w), 0.0);
	t = mix(t, lum * u_hue.rgb, u_hue.a * (1.0 - smoothstep(0.30, 0.55, min(t.g, t.b))));
	if(u_law.z < 0.5 && u_bump.w > 0.0){
		// 土粒,两到四个像素大:图上没有这么细的东西,光秃秃的就像塑料
		vec2 k = 1.0 - smoothstep(vec2(0.25), vec2(0.7), length(fwidth(p)) * vec2(58.0, 131.0));
		t *= 1.0 + u_bump.w * ((vnoise(p * 58.0) - 0.5) * 1.1 * k.x + (vnoise(p * 131.0 + 9.0) - 0.5) * 1.3 * k.y);
	}
	if(u_bump.y > 1.5){ t *= 1.0 + 0.20 * (vnoise(p * 7.0 + 3.0) + 0.7 * vnoise(p.zxy * 17.0) + 0.45 * vnoise(p.yzx * 39.0) - 1.075); }      // 没有图的小行星:淡淡的深浅不匀,只为不像一颗光球
	vec3 n = N;
	if(u_bump.x > 0.0){
		float s = max(length(p.xz), 1e-3);
		vec3 east = normalize(vec3(p.z, 0.0, -p.x) + vec3(1e-5, 0.0, 0.0)), north = cross(p, east);
		vec2 g;
		if(u_bump.y > 0.5 && u_bump.y < 1.5){ vec3 m = cubic(u_normal, uv, gx, gy) * 2.0 - 1.0; g = m.xy / max(m.z, 0.2); }
		else{
			vec2 px = 1.0 / vec2(textureSize(u_map, 0));
			float hx = dot(cubic(u_map, uv + vec2(px.x, 0.0), gx, gy), vec3(0.333)), hy = dot(cubic(u_map, uv - vec2(0.0, px.y), gx, gy), vec3(0.333));
			g = -vec2((hx - h1) / max(s, 0.25), hy - h1) / max(h1, 0.05);
		}
		n = normalize(N + (normalize(mat3(modelMatrix) * east) * g.x + normalize(mat3(modelMatrix) * north) * g.y) * u_bump.x * (u_bump.y > 0.5 ? 1.0 : smoothstep(0.10, 0.45, s)));
	}
	float mu = max(dot(N, E), 1e-3), sun0 = dot(N, L), sun = dot(n, L), lit;
	if(u_law.z < 0.5){
		// 月面的反光律:正着照时整个圆面差不多一样亮,侧着照才往界线暗下去。一点光泽也没有
		float g = degrees(acos(clamp(dot(E, L), -1.0, 1.0)));
		float ls = clamp(1.0 - 0.019 * g + 2.42e-4 * g * g - 1.46e-6 * g * g * g, 0.0, 1.0) * u_law.x, m0 = max(sun, 0.0), m1 = max(dot(n, E), 0.04);
		lit = (ls * 2.0 * m0 / (m0 + m1) + (1.0 - ls) * m0) * smoothstep(-0.5 * u_law.w, u_law.w, sun0);
	}else{
		// 云层:往边上暗,光越过明暗界线一点点
		float m0 = max((sun0 + u_law.w) / (1.0 + u_law.w), 0.0);
		m0 *= smoothstep(0.0, 2.0 * u_law.w, m0 + 1e-4);
		lit = pow(max(m0, 1e-4), u_law.y) * pow(mu, max(u_law.y - 0.55, 0.0)) * step(1e-4, m0);
	}
	if(u_ring.z > 0.5 && sun0 > 0.0){
		// 环投在球上的影子:环哪里密,影子哪里深
		vec3 pole = normalize(modelMatrix[1].xyz), P = (v_w - modelMatrix[3].xyz) / length(modelMatrix[0].xyz);
		float down = dot(L, pole), s = -dot(P, pole) / (abs(down) < 1e-4 ? 1e-4 : down), a = (length(P + L * s) - u_ring.x) / (u_ring.y - u_ring.x);
		if(s > 0.0 && a > 0.0 && a < 1.0){ lit *= 1.0 - 0.86 * textureLod(u_ringMap, vec2(a, 0.5), 1.0).a; }
	}
	vec3 c = t * (lit * u_tone.x + u_tone.z) + 0.0024;        // 暗面不比身后的夜空更黑
	// 边上隔着厚厚一层空气,只在照得到的那边
	float rim = pow(1.0 - mu, 3.0), day = smoothstep(-0.25, 0.35, sun0);
	c = mix(c, u_air.rgb * day, u_air.a * rim);
	o = vec4(display(shoulder(c)), 1.0);
}`;

export const RING_VS = `precision highp float;
layout(location=0) in vec3 position;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
out vec2 v_q; out vec3 v_w;
void main(){ v_q = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); v_w = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
export const RING_FS = `${COMMON}
in vec2 v_q; in vec3 v_w;
uniform sampler2D u_ringMap;
uniform vec3 u_sun;
uniform vec4 u_ring, u_tone;
uniform mat4 modelMatrix;
layout(location=0) out vec4 o;
void main(){
	float r = length(v_q), a = (r - u_ring.x) / (u_ring.y - u_ring.x), fw = fwidth(a);
	vec4 t = texture(u_ringMap, vec2(clamp(a, 0.0, 1.0), 0.5));
	float edge = smoothstep(0.0, max(fw, 0.004), a) * smoothstep(0.0, max(fw, 0.004), 1.0 - a);
	// 二百多个像素的带子装不下的细环:淡淡的,细到会闪以前先隐去
	float k = 1.0 - smoothstep(0.30, 0.70, fw * 330.0), fine = (vnoise(vec3(a * 330.0, 3.7, 1.3)) - 0.5) * k;
	float dens = clamp(t.a * (1.0 + 0.22 * fine), 0.0, 1.0);
	vec3 E = normalize(cameraPosition - v_w), n = normalize(modelMatrix[2].xyz), P = (v_w - modelMatrix[3].xyz) / length(modelMatrix[0].xyz);
	float seen = dot(E, n), sun = dot(u_sun, n), m = max(abs(seen), 0.03), m0 = max(abs(sun), 0.03);
	// 照得到的一面:冰多的地方亮。背光的一面:薄处透光,最密的一圈反而黑
	float lit = seen * sun > 0.0 ? pow(dens, 1.7) * mix(0.75, 1.0, m0) : 0.55 * dens * (1.0 - 0.85 * dens) * m0;
	// 球投在环上的影子(压扁的球),边上略软
	vec3 q = P + n * dot(P, n) * (u_ring.w - 1.0), s = normalize(u_sun + n * dot(u_sun, n) * (u_ring.w - 1.0));
	float along = dot(q, s), off = length(q - s * along);
	lit *= along < 0.0 ? smoothstep(0.985, 1.02, off) : 1.0;
	float alpha = clamp(1.0 - pow(1.0 - 0.97 * dens, 0.55 / max(m, 0.18)), 0.0, 1.0) * edge;      // 斜着看,环更挡光
	vec3 ice = t.rgb * vec3(3.55, 3.45, 3.25) * mix(vec3(0.86, 0.78, 0.70), vec3(1.0, 0.95, 0.86), smoothstep(0.35, 0.95, dens));
	vec3 c = ice * (lit * u_tone.x * 0.86 + u_tone.z * 0.9 + 0.005) * edge;
	o = vec4(display(shoulder(c / max(alpha, 0.02))) * alpha, alpha);
}`;

// 太阳与恒星:一颗发光的气球。u_hot 正中的颜色、u_cool 边上的颜色(线性,超过 1 = 比屏幕亮,慢慢收到白)
export const FIRE_FS = `${COMMON}
${MAPS}
centroid in vec3 v_p, v_n, v_w;
uniform sampler2D u_map;
uniform vec3 u_hot, u_cool, u_limb;      // 各色往边上暗多少
uniform vec4 u_fire;                     // 一个半径里几粒、反差、有没有真的黑子图、边上的眩光
uniform float u_time;
uniform vec2 u_swell;                    // 大片的斑驳:多强、一个半径里几片
layout(location=0) out vec4 o;
// 离最近两粒的中心多远:只看这一角的八格(全看贵三倍,这点反差看不出差别)
vec2 cells(vec3 x, float t){
	vec3 i = floor(x - 0.5), f = x - i; float a = 9.0, b = 9.0;
	for(int k = 0; k < 8; k++){
		vec3 g = vec3(k & 1, (k >> 1) & 1, k >> 2), h = i + g; float n = hash13(h);
		vec3 s = fract(n * vec3(1.0, 57.31, 311.7)), d = g + 0.5 + 0.30 * (abs(fract(s + t * 0.16) * 4.0 - 2.0) - 1.0) - f; float r = dot(d, d);
		if(r < a){ b = a; a = r; }else if(r < b){ b = r; }
	}
	return sqrt(vec2(a, b));
}
void main(){
	vec3 p = normalize(v_p), N = normalize(v_n), E = normalize(cameraPosition - v_w);
	float mu = max(dot(N, E), 0.0), px = length(fwidth(p));
	// 慢慢翻滚:亮粒、暗缝(小到会闪以前先隐去),底下一层淡淡的大片起伏
	vec3 t = vec3(0.0, u_time * 0.05, u_time * 0.035);
	float fine = 1.0 - smoothstep(0.24, 0.50, px * u_fire.x), boil = 0.0;
	if(fine > 0.0){
		vec3 q = p * u_fire.x; q += 0.55 * sin(q.yzx * 0.9 + 1.7 * sin(q.zxy * 0.53)) + 0.11 * sin(q.zxy * 2.9 + 2.1 * sin(q.yzx * 1.7));      // 揉皱一点:不揉就是一块块鹅卵石
		vec2 c = cells(q, u_time * 0.9);
		boil = (smoothstep(0.0, 0.55, c.y - c.x) * (1.25 - 0.75 * c.x) - 0.52) * fine * mix(1.0, 0.62, smoothstep(0.17, 0.05, px * u_fire.x));      // 凑得很近、一粒有十几个像素大时压淡些
	}
	vec3 w = vec3(p.x * 0.8 + p.y * 0.6, p.y * 0.8 - p.x * 0.6, p.z), v = vec3(w.x, w.y * 0.6 - w.z * 0.8, w.z * 0.6 + w.y * 0.8) * u_swell.y;      // 斜过来,噪声的格子才不与视线对齐
	float broad = vnoise(v + t) * 0.6 + vnoise(v.zxy * 2.3 - t * 1.6) * 0.4 - 0.5;
	float heat = 1.0 + u_fire.y * boil + u_swell.x * broad;
	if(u_fire.z > 0.5){
		vec2 uv = lonlat(p), gx = dFdx(uv), gy = dFdy(uv); gx.x -= floor(gx.x + 0.5); gy.x -= floor(gy.x + 0.5);
		float spot = clamp(1.0 - cubic(u_map, uv, gx, gy).g / 0.86, 0.0, 1.0);
		heat *= 1.0 - 0.80 * smoothstep(0.05, 0.60, spot);
		heat += 0.10 * smoothstep(0.006, 0.03, spot) * (1.0 - smoothstep(0.03, 0.12, spot)) * (1.0 - mu);      // 黑子四周的光斑,同真太阳一样靠近边上才看得见
	}
	vec3 dark = 1.0 - u_limb * (1.0 - mu);
	vec3 col = mix(u_cool, u_hot, smoothstep(0.0, 1.0, pow(mu, 0.8))) * dark * pow(vec3(max(heat, 0.02)), vec3(1.2, 1.9, 2.9));      // 凉的地方不只暗,还偏红
	col += u_cool * u_fire.w * exp(-mu * 8.0);                 // 眩光从边里头就开始,轮廓才不像剪出来的
	o = vec4(display(1.0 - exp(-col * 1.15)), 1.0);
}`;

// 球外头的光晕:一张正对着眼睛的方片。u_glow = (多亮, 十字光芒多强),u_size = 方片半边是球半径的几倍
export const GLOW_VS = `precision highp float;
layout(location=0) in vec3 position;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
uniform float u_size;
uniform vec3 cameraPosition;
out vec2 v_q; out float v_edge;
void main(){
	vec3 c = modelMatrix[3].xyz; float R = length(modelMatrix[0].xyz), d = distance(cameraPosition, c);
	v_edge = d / sqrt(max(d * d - R * R, 1e-6));       // 离得近,轮廓比半径宽一点
	vec3 f = normalize(cameraPosition - c), r = normalize(cross(modelMatrix[1].xyz, f)), u = cross(f, r);      // 上方向取这件东西自己的:取世界的竖直,低头看时两只眼的光芒歪向两边,合不到一起
	v_q = position.xy * 2.0 * u_size;
	gl_Position = projectionMatrix * viewMatrix * vec4(c + (r * v_q.x + u * v_q.y) * R, 1.0);
}`;
export const GLOW_FS = `${COMMON}
in vec2 v_q; in float v_edge;
uniform vec2 u_glow; uniform float u_size;
uniform vec3 u_cool;
layout(location=0) out vec4 o;
void main(){
	float r = length(v_q) / v_edge, out_ = 1.0 - r * v_edge / u_size;
	if(r < 0.97 || out_ <= 0.0){ discard; }
	float d = max(r - 1.0, 0.0), e = exp(-d * 3.0), g = (0.30 * e * e * e + 0.14 * e + 0.040 / (1.0 + d * d * 5.0)) * u_glow.x;
	if(u_glow.y > 0.0){
		vec2 a = abs(v_q) / v_edge; float across = min(a.x, a.y), along = max(a.x, a.y);
		if(across < 0.25){ g += exp(-across / (0.010 + 0.025 / (0.5 + along * along)) - (along - 1.0) * 1.9) * u_glow.y * smoothstep(0.7, 1.15, r); }
	}
	g *= out_ * out_ * out_ * (1.6 - 0.6 * out_);
	vec3 c = min(u_cool * g, 1.0), s1 = sqrt(c), s2 = sqrt(s1), s3 = sqrt(s2);      // 三次开方代替 sRGB 曲线(差不到半分):这一片像素多,省一点
	o = vec4(max(0.585122381 * s1 + 0.783140355 * s2 - 0.368262736 * s3 + grain() / 255.0, 0.0) * smoothstep(0.0, 0.006, g), 0.0);
}`;
// 球边外头那一丝大气,只在照得到的那边
export const AIR_FS = `${COMMON}
in vec2 v_q; in float v_edge;
uniform vec4 u_air, u_ring; uniform vec3 u_sun; uniform float u_size, u_depth;
uniform mat4 modelMatrix;
layout(location=0) out vec4 o;
void main(){
	vec3 c = modelMatrix[3].xyz, f = normalize(cameraPosition - c), rt = normalize(cross(modelMatrix[1].xyz, f)), u = cross(f, rt);      // 与 GLOW_VS 同一套横竖
	// 压扁的球看过去是个椭圆,短的那头顺着自转轴
	vec3 axis = normalize(modelMatrix[1].xyz); vec2 pole = vec2(dot(axis, rt), dot(axis, u)); float k = 1.0 / u_ring.w, lean = dot(axis, f), minor = sqrt(k * k + (1.0 - k * k) * lean * lean);
	vec2 y = pole / max(length(pole), 1e-4), e = vec2(dot(v_q, vec2(y.y, -y.x)), dot(v_q, y) / minor);
	float r = length(e) / v_edge, d = r - 1.0;
	if(d < -0.02){ discard; }
	vec3 N = normalize(rt * v_q.x + u * v_q.y);
	float day = smoothstep(-0.30, 0.45, dot(N, u_sun)), g = exp(-max(d, 0.0) / u_depth) * day * u_air.a * smoothstep(u_size, 1.0, r * v_edge);
	o = vec4(display(u_air.rgb * g) * smoothstep(0.0, 0.004, g), 0.0);
}`;

// 星云星系的照片:亮的地方往眼前鼓一点(只为有厚薄,照片本身不动),四边化开
export const PLATE_VS = `precision highp float;
layout(location=0) in vec3 position;
uniform mat4 modelMatrix, viewMatrix, projectionMatrix;
uniform sampler2D u_map; uniform float u_relief;
centroid out vec2 v_uv; out vec2 v_q;
void main(){
	v_uv = position.xy + 0.5; v_uv.y = 1.0 - v_uv.y; v_q = position.xy * 2.0;
	float l = dot(textureLod(u_map, v_uv, 4.5).rgb, vec3(0.33)), r = length(v_q);
	vec3 p = position + vec3(0.0, 0.0, u_relief * sqrt(l) * (1.0 - smoothstep(0.55, 1.0, r)));
	gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
}`;
export const PLATE_FS = `${COMMON}
centroid in vec2 v_uv; in vec2 v_q;
uniform sampler2D u_map;
layout(location=0) out vec4 o;
void main(){
	vec3 c = display(texture(u_map, v_uv).rgb); c = max(c - 0.055, 0.0) * 1.058;            // 黑底与天上那张同一个深浅
	float r = pow(pow(abs(v_q.x), 3.0) + pow(abs(v_q.y), 3.0), 1.0 / 3.0), a = 1.0 - smoothstep(0.62, 0.98, r);
	c *= 1.12; float back = max(0.80, max(c.r, max(c.g, c.b)));
	o = vec4(c * a, back * a);
}`;

export const raw = (vs, fs, uniforms, opt = {})=>new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms, toneMapped: false, ...opt });
export const PRE = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor };
// 球本身不透明,但要与面板、手排在同一批里按先后画(放进不透明那一批会先画,面板就盖住了伸到它前面的球)
export const SOLID = { transparent: true, depthWrite: true, blending: THREE.NoBlending };
