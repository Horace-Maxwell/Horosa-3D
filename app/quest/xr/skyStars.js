// 星星:八千多颗一次画完,位置在显卡上按「J2000 → 此刻场景」一个矩阵转过去(天怎么转都不用逐颗重算、不用重传)。
// 每颗按星等定大小与亮度:亮星有一圈柔光,暗星是细点;颜色取星表里的色温;贴近地平时变暗、发红、闪得厉害 —— 和真的天一样。
// 着色器里的注释不能带英文分号:引擎按它断句,后半截会被当成代码
const NAME = 'questStars';

// 色温 → 颜色(线性,最亮的一色 = 1);真看上去颜色很淡,这里略微加重一点
export function starColor(kelvin){
	const k = Math.max(2400, Math.min(30000, Number(kelvin) || 6500)) / 100;
	const r = k <= 66 ? 255 : 329.698727 * Math.pow(k - 60, -0.1332047592);
	const g = k <= 66 ? 99.4708025861 * Math.log(k) - 161.1195681661 : 288.1221695283 * Math.pow(k - 60, -0.0755148492);
	const b = k >= 66 ? 255 : k <= 19 ? 0 : 138.5177312231 * Math.log(k - 10) - 305.0447927307;
	const lin = [r, g, b].map((v)=>Math.pow(Math.max(0, Math.min(255, v)) / 255, 2.2));
	const top = Math.max(...lin);
	return lin.map((v)=>v / top);
}
// 星等 → 画多大(在一度约 25 个像素的头显上的像素数)、多亮
export const starSize = (mag)=>3.4 + 13.5 * Math.pow(10, -0.4 * mag * 0.42);
export const starGain = (mag)=>Math.min(1.15, 1.75 * Math.pow(10, -0.4 * mag * 0.36));

export function starArrays(catalog){
	const rows = (catalog || []).filter((s)=>s && Number.isFinite(Number(s.ra)) && Number.isFinite(Number(s.decl)));
	const pos = new Float32Array(rows.length * 3);
	const col = new Float32Array(rows.length * 4);
	rows.forEach((s, i)=>{
		const a = Number(s.ra) * Math.PI / 180;
		const d = Number(s.decl) * Math.PI / 180;
		const mag = Number.isFinite(Number(s.mag)) ? Number(s.mag) : 6;
		pos[i * 3] = Math.cos(d) * Math.cos(a);
		pos[i * 3 + 1] = Math.cos(d) * Math.sin(a);
		pos[i * 3 + 2] = Math.sin(d);
		const c = starColor(s.colorTemperature);
		col.set([c[0], c[1], c[2], mag], i * 4);
	});
	return { pos, col, count: rows.length };
}

const VERT = `precision highp float;
attribute vec3 position;
attribute vec4 color;
attribute vec3 normal;    // 自行(每百万年多少弧度)
attribute vec2 uv;        // 距离(光年)、是不是太阳自己
uniform mat4 world;
uniform mat4 view;
uniform mat4 projection;
uniform mat3 sky;        // J2000 → 场景
uniform vec4 look;       // 看得见几等、面板上的星等上限、大气(折射 / 减光 / 闪烁)开没开、秒
uniform vec3 size;       // 半径(场景单位)、这个画面高多少像素、地面挡不挡
uniform float faint;     // 白天还留着的那几颗亮星有多淡
uniform vec4 deep;       // 散开了多少、一光年多少米、过了几百万年、不用
uniform vec3 centre;     // 太阳在哪
uniform vec3 eyeAt;
varying vec4 vCol;
varying vec2 vPx;        // 这颗画了几个像素、亮核占多少
const float DEG = 57.29577951;
float hash(float n){ return fract(sin(n) * 43758.5453); }
void main(){
	vec3 d = sky * normalize(position + normal * deep.z);
	float mag = color.a;
	vec3 c = color.rgb;
	float up = d.y;
	float air = 1.0;
	if(look.z > 0.5 && up > -0.02 && deep.x <= 0.0){
		// 大气把贴近地平的星抬高一点(与天文馆自己的折射同一公式)
		float alt = asin(clamp(up, -1.0, 1.0)) * DEG;
		float lift = (1.02 / tan((alt + 10.3 / (alt + 5.11)) / DEG)) * (1000.0 / 1010.0) * (283.0 / 293.0) / 60.0;
		if(alt >= -1.0 && lift > 0.0){
			float a2 = (alt + lift) / DEG;
			d.xz *= cos(a2) / max(1e-5, sqrt(max(0.0, 1.0 - up * up)));
			d.y = sin(a2);
			alt += lift;
		}
		air = 1.0 / (max(d.y, 0.0) + 0.15 * pow(max(alt, 0.0) + 3.885, -1.253));   // 光穿过几层大气
		mag += 0.17 * (air - 1.0);
		c *= pow(vec3(1.0, 0.88, 0.66), vec3((air - 1.0) * 0.10));
	}
	vec3 at = d * size.x;
	if(deep.x > 0.0){
		float ly = uv.x > 0.0 ? uv.x : 900.0;
		at = centre + d * exp(mix(log(size.x), log(max(1e-4, ly * deep.y)), deep.x));
		float off = max(0.3, length(at - eyeAt) / deep.y);
		mag += 5.0 * log2(off / ly) / 3.32192809 * deep.x;       // 走近了变亮,走远了变暗
		if(uv.y > 0.5 && off < 1.5){ mag = 99.0; }                // 太阳:人就在它跟前时不画
	}
	if(uv.y > 0.5 && deep.x < 0.9){ mag = 99.0; }
	vec4 p = projection * view * world * vec4(at, 1.0);
	float perRad = projection[1][1] * size.y * 0.5;
	float zoom = max(0.25, perRad / 1432.0);              // 头显正常看约 1,放大镜里更大(看得见更暗的星)
	float lim = look.x + 1.4 * log2(max(1.0, zoom));
	float seen = 1.0 - smoothstep(lim - 0.9, lim + 0.15, mag);
	seen = max(seen, faint * (1.0 - smoothstep(1.0, 2.2, color.a)) * step(uv.y, 0.5));
	if((uv.y < 0.5 && color.a > look.y + 1e-3) || mag > 50.0 || seen <= 0.004 || (size.z > 0.5 && d.y < -0.01 && deep.x <= 0.0)){
		gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
		gl_PointSize = 1.0;
		vCol = vec4(0.0);
		vPx = vec2(1.0);
		return;
	}
	float f = pow(10.0, -0.4 * mag);
	float px = (3.4 + 13.5 * pow(f, 0.42)) * pow(zoom, 0.55);
	float gain = min(1.15, 1.75 * pow(f, 0.36)) * seen;
	if(look.z > 0.5){
		float h = hash(position.x * 91.7 + position.y * 37.3 + position.z * 11.9);
		float w = 0.07 + 0.42 * clamp((air - 1.0) / 5.0, 0.0, 1.0);
		float t = look.w;
		float n = sin(t * (6.0 + 5.0 * h) + h * 40.0) * 0.6 + sin(t * (13.0 + 7.0 * h) + h * 90.0) * 0.4;
		gain *= 1.0 + w * n;
		c *= 1.0 + w * 0.55 * vec3(sin(t * 9.0 + h * 60.0), sin(t * 9.0 + h * 60.0 + 2.1), sin(t * 9.0 + h * 60.0 + 4.2)) * step(mag, 2.5);
	}
	gl_Position = p;
	gl_PointSize = px;
	vCol = vec4(c * gain, 1.0);
	vPx = vec2(px, (0.95 + 0.75 * pow(f, 0.25)) * pow(zoom, 0.55));
}`;
const FRAG = `precision highp float;
varying vec4 vCol;
varying vec2 vPx;
void main(){
	vec2 q = gl_PointCoord - 0.5;
	float r = length(q) * 2.0;
	if(r > 1.0 || vCol.a <= 0.0){ discard; }
	float px = r * vPx.x * 0.5;
	float core = exp(-px * px / (vPx.y * vPx.y));
	float halo = 0.30 * exp(-r * 4.2) * (1.0 - r) * (1.0 - r) * smoothstep(6.0, 14.0, vPx.x);
	float a = core + halo;
	vec3 c = mix(vCol.rgb, vec3(max(vCol.r, max(vCol.g, vCol.b))), 0.45 * core);   // 亮核偏白,颜色在外圈
	c = pow(clamp(c * a, 0.0, 1.0), vec3(1.0 / 2.2));
	gl_FragColor = vec4(c, 1.0);
}`;

export function createStars(B, scene, radius){
	B.Effect.ShadersStore[`${NAME}VertexShader`] = VERT;
	B.Effect.ShadersStore[`${NAME}FragmentShader`] = FRAG;
	const mat = new B.ShaderMaterial('quest-stars-mat', scene, NAME, {
		attributes: ['position', 'color', 'normal', 'uv'], uniforms: ['world', 'view', 'projection', 'sky', 'look', 'size', 'faint', 'deep', 'centre', 'eyeAt'], needAlphaBlending: true,
	});
	mat.pointsCloud = true;
	mat.backFaceCulling = false;
	mat.disableDepthWrite = true;
	mat.alphaMode = B.Constants && B.Constants.ALPHA_ADD !== undefined ? B.Constants.ALPHA_ADD : 1;   // 叠加:星光加在天色上
	let mesh = null;
	let of = null;
	let arrays = null;
	let extra = null;      // 距离与自行(见 deepStars;晚一步取到)
	// 画面有多高:眼睛、放大镜、平面画布各不相同,画的时候现取
	const size = new B.Vector3(radius, 1, 0);
	mat.onBindObservable.add(()=>{
		size.y = scene.getEngine().getRenderHeight();
		mat.getEffect().setVector3('size', size);
		const c = scene.activeCamera;
		if(c && c.globalPosition){ mat.getEffect().setVector3('eyeAt', c.globalPosition); }
	});
	return {
		get mesh(){ return mesh; },
		get count(){ return mesh ? mesh.metadata.count : 0; },
		mat,
		// 星表换了才重建
		get arrays(){ return arrays; },
		load(catalog, more = null){
			if(!catalog || !catalog.length || (catalog === of && more === extra)){ return false; }
			of = catalog;
			extra = more;
			if(mesh){ mesh.dispose(); }
			arrays = starArrays(catalog);
			const { count } = arrays;
			// 末尾多一颗:太阳自己(绝对星等 4.83;只有走出去以后才看得见)
			const pos = new Float32Array((count + 1) * 3);
			const col = new Float32Array((count + 1) * 4);
			const pm = new Float32Array((count + 1) * 3);
			const far = new Float32Array((count + 1) * 2);
			pos.set(arrays.pos);
			col.set(arrays.col);
			pos[count * 3 + 2] = 1;
			col.set([1, 0.93, 0.78, 4.83 + 5 * Math.log10(1e-3 / 32.6156)], count * 4);
			far.set([1e-3, 1], count * 2);
			if(more && more.ly.length === count){
				pm.set(more.pm);
				for(let i = 0; i < count; i += 1){ far[i * 2] = more.ly[i]; }
			}
			mesh = new B.Mesh('quest-stars', scene);
			const data = new B.VertexData();
			data.positions = pos;
			data.colors = col;
			data.normals = pm;
			data.uvs = far;
			data.applyToMesh(mesh, false);
			mesh.material = mat;
			mesh.isPickable = false;
			mesh.alwaysSelectAsActiveMesh = true;
			mesh.metadata = { questSky: true, count };
			return true;
		},
		look(sky, { limit, cap, air, t, ground, faint, deep = 0, metre = 1, years = 0, centre = [0, 0, 0] }){
			mat.setVector4('deep', new B.Vector4(deep, metre, years / 1e6, 0));
			mat.setVector3('centre', new B.Vector3(centre[0], centre[1], centre[2]));
			mat.setMatrix3x3('sky', sky);
			mat.setVector4('look', new B.Vector4(limit, cap, air ? 1 : 0, t));
			size.z = ground ? 1 : 0;
			mat.setVector3('size', size);
			mat.setFloat('faint', faint);
		},
		dispose(){
			if(mesh){ mesh.dispose(); mesh = null; }
			mat.dispose();
			of = null;
		},
	};
}
