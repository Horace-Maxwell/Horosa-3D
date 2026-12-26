// 沉浸里的天空 · 名牌。写什么、写哪里、谁先谁后全由主仓的标注层(overlay.js)说了算:它照常「画」一遍,
// 这里拿一扇假的画布接住 —— 字变成贴在天上的牌子,圈与记号变成线段 —— 所以主仓加了新的标注,头显里跟着就有。
// 牌子大小按角度算(一格 = 1 / view.pxPerRad 弧度),跟着天转;挤在一起时重要的留下。
import * as THREE from 'three';
import { uiFont } from '../uiFont';
import { SegmentList } from '../../../components/planetarium/sky/gl';
import { PALETTE, TRAIL_COLORS } from '../../../components/planetarium/sky/lines';
import { apply, applyT, dot, mul, sub, transpose, refractVector, unrefractVector } from '../../../components/planetarium/sky/vec';
import { frameOf } from '../../../components/planetarium/sky/scene';
import { PROJECT } from './glsl';
import { ORDER, keepTarget } from './SkyStage';
import { UNIT } from './EyeView';

const WIDE = 4096, TALL = 4096, FONT_MOST = 17;
export const DENSITY = 3.6;              // 标准大小时一格画几个点(头显中央一度约 25 个像素,再乘 1.5 倍超采样)
const BALL = 0.82;                       // 拿在手里的球上,字比天上的小一点:一颗球就那么大
const MAX = 720, FADE = 0.2, BUDGET = 2.5, INK = 1.5, LEAST = 1.5;      // BUDGET = 排位置时量新字、INK = 写新字,一回各最多几毫秒
const FIXED = [PALETTE.horizon, PALETTE.meridian, PALETTE.analemma];
const TRAILS = new Set(Object.values(TRAIL_COLORS));
const SKY_COLORS = new Set(Object.values(PALETTE).filter((c)=>FIXED.indexOf(c) < 0));

// 标注层分组:一帧只重算一组,轮着来 —— 全开时一口气算完要好几毫秒,头显上会顿一下
export const GROUPS = [
	['bodies', 'minorPlanets', 'comets', 'nodes', 'signDegrees'], ['stars', 'starNames'], ['constellationNames', 'figures', 'zodiacSectors', 'houses'], ['xingguan', 'su28', 'beidou', 'threeEnclosures', 'su28Sectors', 'su28Grid'], ['dso'],
	['horizon', 'meridian', 'equator', 'ecliptic', 'galacticEquator', 'poles', 'eclipticPoles', 'galacticPoles', 'azimuthScale', 'altitudeScale', 'raHourScale', 'eclipticDegreeScale', 'galacticScale', 'precessionCircle', 'planetTrails', 'analemma'],
	['horizontalGrid', 'equatorialGrid', 'eclipticGrid', 'galacticGrid', 'coordLabels'],
];
// 每组都要看到真值的几项(判地面挡不挡、有没有大气),不算「开了这一层」
const CONTEXT = ['ground', 'atmosphere', 'surfaceNames'];
export function layersOf(layers, group){
	const out = {};
	Object.keys(layers).forEach((k)=>{ out[k] = false; });
	(GROUPS[group] || []).concat(CONTEXT).forEach((k)=>{ out[k] = layers[k]; });
	['stars', 'bodies', 'dso'].forEach((k)=>{ if(out[k] === undefined){ out[k] = false; } });
	// 圈名、度标认的是圈开没开
	if(group === 6 && layers.coordLabels){ ['equator', 'ecliptic', 'galacticEquator'].forEach((k)=>{ out[k] = false; }); }
	if(group === 5 && layers.coordLabels){ out.coordLabels = true; }
	return out;
}

// ---------- 假画布:圈、椭圆、折线 → 天上的线段 ----------
const parse = (s)=>{ const m = /rgba?\(([^)]+)\)/.exec(s || ''); return m ? m[1].split(',').map(Number) : [255, 255, 255, 1]; };
export const COMET_INK = 'rgba(196,222,226,0.85)';      // 桌面版 overlay.js 的 cometSign 用的颜色,别处没有
export class StrokeRecorder{
	constructor(){ this.skip = ''; this.list = new SegmentList(512); this.dash = []; this.strokeStyle = ''; this.lineWidth = 1; this.globalAlpha = 1; }

	begin(view, toSky){ this.view = view; this.toSky = toSky; this.list.reset(); this.paths = []; }
	beginPath(){ this.paths = []; }
	moveTo(x, y){ this.paths.push([[x, y]]); }
	lineTo(x, y){ if(!this.paths.length){ this.paths.push([]); } this.paths[this.paths.length - 1].push([x, y]); }
	arc(x, y, r, a, b){ this.ellipse(x, y, r, r, 0, a, b); }
	ellipse(x, y, rx, ry, rot, a, b){
		const span = Math.max(-Math.PI * 2, Math.min(Math.PI * 2, b - a)), n = Math.max(4, Math.ceil(Math.abs(span) * (Math.max(rx, ry) > 30 ? 9 : 4))), c = Math.cos(rot), s = Math.sin(rot), pts = [];
		for(let i = 0; i <= n; i += 1){ const t = a + span * i / n, u = Math.cos(t) * rx, v = Math.sin(t) * ry; pts.push([x + u * c - v * s, y + u * s + v * c]); }
		this.paths.push(pts);
	}
	stroke(){
		if(this.skip && this.strokeStyle === this.skip){ return; }
		const [r, g, b, a] = parse(this.strokeStyle), k = (a === undefined ? 1 : a) * this.globalAlpha, color = [r * k, g * k, b * k].map((x)=>Math.max(1, Math.round(x)));
		this.paths.forEach((p)=>{
			let last = null;
			p.forEach((q, i)=>{ const d = this.view.fromScreen(q[0], q[1]), at = d ? this.toSky(d) : null; if(at && last && !(this.dash.length && i % 2)){ this.list.add(last, at, color, Math.min(1, this.lineWidth / 1.6)); } last = at; });
		});
	}
	setLineDash(d){ this.dash = d; }
	clearRect(){}
	setTransform(){}
	fillRect(){}
	fillText(){}
	drawImage(){}
	save(){}
	restore(){}
}

// ---------- 字的大贴图 ----------
// 两个通道:红 = 字,绿 = 托底的暗影;颜色在画的时候给,同一个名字换颜色不用重写。
// 一格一格的架子轮着用:写满了从最早那一格腾起,别的名字原样留着
export class GlyphSheet{
	constructor(renderer, density = DENSITY){
		this.renderer = renderer;
		const gl = renderer.getContext();
		this.gl = gl;
		this.tex = gl.createTexture();
		gl.bindTexture(gl.TEXTURE_2D, this.tex);
		gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG8, WIDE, TALL);
		[[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, v])=>gl.texParameteri(gl.TEXTURE_2D, k, v));
		keepTarget(renderer, ()=>renderer.resetState());
		this.texture = new THREE.ExternalTexture(this.tex);
		this.pen = document.createElement('canvas');
		this.ctx = this.pen.getContext('2d', { willReadFrequently: true });
		this.widths = new Map();
		this.users = new Set();                                      // 用着这张图的名牌层
		this.setDensity(density);
	}

	setDensity(d){
		if(this.density === d){ return; }
		this.density = d;
		this.shelf = Math.ceil(FONT_MOST * 1.4 * d) + 2 * this.pad(3);
		this.pen.width = 1200; this.pen.height = this.shelf;
		this.clear();
	}

	pad(blur){ return blur ? Math.ceil((blur * 0.85 + 0.6) * this.density) : 3; }

	// 字太大、名字太多,整张都占满了:画得疏一档再来。已经到底了答 false
	tighten(){
		if(this.density <= LEAST){ return false; }
		this.setDensity(Math.max(LEAST, this.density * 0.8));
		this.users.forEach((u)=>u.blank());
		return true;
	}

	clear(){
		this.map = new Map();
		this.rows = Array.from({ length: Math.floor((TALL - 8) / (this.shelf + 2)) }, ()=>[]);
		this.row = 0; this.x = 0;
		this.queue = [{ x: 0, y: 0, w: 4, h: 4, data: new Uint8Array(32).fill(255) }];
		this.generation = (this.generation || 0) + 1;
	}

	ready(){}

	known(text, font, spacing){ return this.widths.has(`${font}|${spacing || 0}|${text}`); }

	width(text, font, spacing){
		const k = `${font}|${spacing || 0}|${text}`, hit = this.widths.get(k);
		if(hit !== undefined){ return hit; }
		if(this.widths.size > 8000){ this.widths.clear(); }
		const c = this.ctx;
		c.setTransform(1, 0, 0, 1, 0, 0);
		c.font = font;
		if('letterSpacing' in c){ c.letterSpacing = `${spacing || 0}px`; }
		const w = c.measureText(text).width;
		this.widths.set(k, w);
		return w;
	}

	peek(it){ return this.map.get(keyOf(it)); }

	// held:这一回排版已经用上的格子;by:替谁写(它自己上一回的名字这一回重排,不算占着)
	get(it, w, held = [], by = null){
		const hit = this.map.get(keyOf(it));
		if(hit){ return hit; }
		const c = this.ctx, blur = it.blur || 0, pad = this.pad(blur), most = this.pen.width - pad * 2, S = Math.min(this.density, most / Math.max(1, w), (this.shelf - pad * 2) / (it.size * 1.4)), W = Math.ceil(w * S) + pad * 2, H = Math.min(this.shelf, Math.ceil(it.size * 1.4 * S) + pad * 2);
		if(this.x + W + 2 > WIDE){
			// 还亮着的名字所在的格子跳过去:眼睛与放大镜共用这一张,擦了就成乱码
			const busy = new Set(held), n = this.rows.length;
			this.users.forEach((u)=>{ if(u !== by){ u.shown.forEach((x)=>{ if(x.pic){ busy.add(x.pic.row); } }); } });
			let free = -1;
			for(let k = 1; k <= n && free < 0; k += 1){ const r = (this.row + k) % n; if(!busy.has(r)){ free = r; } }
			if(free < 0){ return null; }                              // 全占着:不擦,交给排版那边想办法
			this.row = free; this.x = 0;
			this.rows[this.row].forEach((k)=>this.map.delete(k));
			this.rows[this.row] = [];
			this.generation += 1;
		}
		const draw = (shadow)=>{
			c.setTransform(1, 0, 0, 1, 0, 0);
			c.clearRect(0, 0, W, H);
			c.setTransform(S, 0, 0, S, 0, 0);
			c.font = it.font;
			if('letterSpacing' in c){ c.letterSpacing = `${it.spacing || 0}px`; }
			c.textBaseline = 'middle'; c.textAlign = 'left';
			c.fillStyle = '#fff';
			c.shadowColor = shadow ? '#fff' : 'transparent'; c.shadowBlur = shadow ? blur * S : 0;
			const x = pad / S, y = H / 2 / S;
			c.fillText(it.text, x, y);
			if(shadow){ c.fillText(it.text, x, y); }
			c.shadowBlur = 0;
			return c.getImageData(0, 0, W, H).data;
		};
		const ink = draw(false), out = new Uint8Array(W * H * 2);
		for(let i = 0, n = W * H; i < n; i += 1){ out[i * 2] = ink[i * 4 + 3]; }
		if(blur){ const dark = draw(true); for(let i = 0, n = W * H; i < n; i += 1){ out[i * 2 + 1] = dark[i * 4 + 3]; } }
		const s = { row: this.row, x: this.x, y: 6 + this.row * (this.shelf + 2), w: W, h: H, ox: pad / S, cw: W / S, ch: H / S }, key = keyOf(it);
		this.queue.push({ x: s.x, y: s.y, w: W, h: H, data: out });
		this.x += W + 2;
		this.rows[this.row].push(key);
		this.map.set(key, s);
		return s;
	}

	flush(){
		if(!this.queue.length){ return; }
		const gl = this.gl;
		keepTarget(this.renderer, ()=>{
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, this.tex);
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
			this.queue.forEach((q)=>gl.texSubImage2D(gl.TEXTURE_2D, 0, q.x, q.y, q.w, q.h, gl.RG, gl.UNSIGNED_BYTE, q.data));
			gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
			this.renderer.resetState();
		});
		this.queue = [];
	}

	dispose(){ this.gl.deleteTexture(this.tex); this.texture.dispose(); this.renderer.resetState(); }
}
const keyOf = (it)=>`${it.look}|${it.blur || 0}|${it.text}`;

// ---------- 牌子 ----------
// a_info.x:0 = a_dir 是星空坐标,1 = 地平坐标,2 = 放大镜里的:a_dir.xy 是离镜头正中偏多少(切平面),在外面算好 —— 倍率大时显卡自己算方向不够准;a_dir.z 是多高
const VS = `precision highp float;
layout(location=0) in vec3 a_dir;
layout(location=1) in vec4 a_rect;
layout(location=2) in vec4 a_uv;
layout(location=3) in vec4 a_ink;
layout(location=4) in vec4 a_shade;
layout(location=5) in vec2 a_info;
uniform vec3 u_headUp;
uniform float u_low;
out vec2 v_uv;
out vec4 v_ink, v_shade;
${PROJECT}
void main(){
	vec2 q = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
	if(a_info.x > 1.5){
		vec2 at = a_rect.xy + q * a_rect.zw;
		v_uv = mix(a_uv.xy, a_uv.zw, vec2(q.x, 1.0 - q.y));
		v_ink = vec4(a_ink.rgb, a_info.y * mix(1.0, smoothstep(-0.02, 0.004, a_dir.z), u_low));
		v_shade = a_shade;
		vec3 f = vec3(a_dir.xy, -1.0), s = normalize(cross(f, mat3(viewMatrix) * u_headUp));
		vec4 g = projectionMatrix * vec4(f + s * at.x + cross(s, f) * at.y, 0.0);
		gl_Position = a_info.y <= 0.0 || abs(a_dir.x) > 8.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(g.xy, g.w * 0.998, g.w);
		return;
	}
	vec3 e = a_info.x > 0.5 ? a_dir : bend(u_enu * a_dir);
	vec3 w = mat3(modelMatrix) * vec3(e.x, e.z, -e.y);
	vec2 p = a_rect.xy + q * a_rect.zw;
	v_uv = mix(a_uv.xy, a_uv.zw, vec2(q.x, 1.0 - q.y));
	v_ink = vec4(a_ink.rgb, a_info.y * (a_info.x > 0.5 ? 1.0 : mix(1.0, smoothstep(-0.02, 0.004, e.z), u_low)));
	v_shade = a_shade;
	vec4 c;
	if(u_ball.w > 0.0){
		vec3 at = u_ball.xyz + w * u_ball.w * 1.012, look = at - cameraPosition;
		float far = length(look);
		look /= far;
		vec3 r = normalize(cross(look, u_headUp)), u = cross(r, look);
		v_ink.a *= smoothstep(0.0, 0.10, -dot(look, w));
		c = projectionMatrix * viewMatrix * vec4(at + (r * p.x + u * p.y) * far, 1.0);
	}else{
		vec3 r = normalize(cross(w, u_headUp)), u = cross(r, w);
		c = projectionMatrix * vec4(mat3(viewMatrix) * (w + r * p.x + u * p.y), 0.0);
		c.z = c.w * 0.998;
	}
	gl_Position = a_info.y <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : c;
}`;
const FS = `precision highp float;
in vec2 v_uv;
in vec4 v_ink, v_shade;
uniform sampler2D u_sheet;
uniform float u_fade;
out vec4 o;
void main(){
	vec2 t = texture(u_sheet, v_uv).rg;
	float s = t.g * v_shade.a * (1.0 - t.r);
	o = vec4(v_ink.rgb * t.r + v_shade.rgb * s, t.r + s) * (v_ink.a * u_fade);
}`;

// 表面地名钉在那颗星的脸上:星在走、在自转,名字跟着。pin.v = 固连坐标里的单位方向;转到背面、太靠边的不写
let turned = { scene: null, id: '', m: null };
const faceTo = (scene, id)=>{ if(turned.scene !== scene || turned.id !== id){ turned = { scene, id, m: mul(scene.toHor, transpose(frameOf(scene, id))) }; } return turned.m; };      // 固连坐标 → 地平
function pinOn(scene, id, h){
	const b = scene.bodies[id], r = b.radius, off = h.map((x, i)=>(x - b.seen[i]) / r), q = dot(off, b.seen), flat = off.map((x, i)=>x - b.seen[i] * q), deep = Math.sqrt(Math.max(0, 1 - dot(flat, flat)));
	return { id, v: applyT(faceTo(scene, id), flat.map((x, i)=>x - b.seen[i] * deep)) };
}
function pinned(scene, { id, v }){
	const b = scene.bodies[id], r = b.radius, n = apply(faceTo(scene, id), v), d = dot(n, b.seen);
	return d > -0.2 ? null : b.seen.map((x, i)=>x + (n[i] - x * d) * r);
}

export class SkyLabels{
	// sheet:眼睛那一套与放大镜那一套共用一张字图。scale:牌子放大几倍(字号偏好)
	// lens:放大镜那一套,位置每帧在这里算好
	constructor(stage, overlay, sheet = null, lens = false){
		this.stage = stage;
		this.lens = lens;
		this.overlay = overlay;
		this.own = !sheet;
		this.sheet = sheet || new GlyphSheet(stage.renderer);
		this.sheet.users.add(this);
		this.pen = new StrokeRecorder();
		this.scale = 1;
		this.groups = GROUPS.map(()=>({ items: [], strokes: null }));
		this.extra = { items: [], strokes: null };                  // 量角
		this.tags = new Map();                                       // 别的功能(行星的路、流星雨……)添的名字
		this.live = new Map();
		this.shown = [];
		this.dirty = false;
		const v = (x)=>({ value: x });
		const g = new THREE.InstancedBufferGeometry();
		g.setIndex([0, 1, 2, 2, 1, 3]);
		const at = (n)=>new THREE.InstancedBufferAttribute(new Float32Array(MAX * n), n).setUsage(THREE.DynamicDrawUsage), byte = ()=>new THREE.InstancedBufferAttribute(new Uint8Array(MAX * 4), 4, true).setUsage(THREE.DynamicDrawUsage);
		this.a = { a_dir: at(3), a_rect: at(4), a_uv: at(4), a_ink: byte(), a_shade: byte(), a_info: at(2) };
		Object.keys(this.a).forEach((k)=>g.setAttribute(k, this.a[k]));
		g.instanceCount = 0;
		this.count = 0;
		this.mesh = stage.mesh(g, stage.glaze(VS, FS, { u_enu: stage.sky.u_enu, u_proj: stage.sky.u_proj, u_sheet: v(this.sheet.texture), u_headUp: v(new THREE.Vector3(0, 1, 0)), u_fade: v(1), u_low: stage.low }, { depthTest: false }), ORDER.label);
		this.strokes = stage.segments(lens);
		this.near = false;                                           // 放大镜锁着一颗、过了三十倍:记号照离它偏多少来记
		this.drawn = false;                                          // 画上去的那些是哪一种记法
		this.strokes.renderOrder = ORDER.top + 1;
		this.strokes.material.depthTest = false;
		// 主仓标注层写字的那一步换成「收下」
		this.taken = [];
		overlay.stage = { sheet: this.sheet, draw: (ctx, items)=>{ this.taken = items; return false; }, forget: ()=>{ this.sheet.clear(); this.sheet.widths.clear(); } };
		// 选中的日月行星:圈由信息卡那边每帧跟着画(见 three/hud);这里记下的线条隔一阵才重记,快放时会落在后头一跳一跳
		if(!lens && overlay.reticle){ const ring = overlay.reticle.bind(overlay); overlay.reticle = (ctx, scene, view, st, at)=>{ if(!st.selected || st.selected.kind !== 'body'){ ring(ctx, scene, view, st, at); } }; }
		const scales = overlay.scales.bind(overlay);
		overlay.scales = (scene, view, st, push, ...rest)=>scales(scene, view, st, (p, text, o)=>push(p, text, { ...o, fixed: !SKY_COLORS.has(o.color) && !TRAILS.has(o.color) }), ...rest);
	}

	// 重算一组;group = -1:量角。view 可以比铺牌子的那扇窗窄(网格数字写在它的四边)
	// held:放大镜锁着的那一个此刻在哪(过了三十倍才给):记号照离它偏多少来记,画的时候再加上它的方向 —— 差得再小也记得准,它在走、记号跟着走
	collect(group, scene, view, st, renderer, held = null){
		const layers = group < 0 ? layersOf(st.layers, -1) : layersOf(st.layers, group), into = group < 0 ? this.extra : this.groups[group];
		const bend = scene.observer.refraction !== false && !view.globe, toSky = (h)=>applyT(scene.toHor, bend ? unrefractVector(h) : h);
		const by = held ? this.stage.local(held) : null;
		this.pen.begin(view, by ? (h)=>apply(by, sub(h, held)) : toSky);
		this.pen.skip = group === 0 && st.swift && !by ? COMET_INK : '';      // 快放:彗星一秒走好几度,记号隔几帧才重描一次,会拖在它后面一跳一跳。先不描,名字、光点、选中的圈照样每帧跟着
		this.taken = [];
		this.overlay.draw(this.pen, scene, view, { ...st, hover: null, selectedDir: null, selected: group ? null : st.selected, measure: group < 0 ? st.measure : null, layers }, renderer);
		into.items = this.taken.filter((it)=>{
			const h = view.fromScreen(it.x, it.y);
			if(!h){ return false; }
			it.dir = it.fixed ? h : toSky(h);
			it.body = /^[bd]([A-Z]|\d+P$)/.test(it.key || '') ? it.key.slice(1) : null;
			it.cusp = group === 2 && /^h\d+$/.test(it.key || '') ? Number(it.key.slice(1)) : null;      // 几宫:宫头在走,名字每帧跟过去
			const face = this.lens ? /^f([A-Z][a-z]+)\d+$/.exec(it.key || '') : null;
			it.pin = face && scene.bodies[face[1]] ? pinOn(scene, face[1], h) : null;
			return true;
		});
		const n = this.pen.list.count;
		into.strokes = n ? this.pen.list.buf.slice(0, n * 28) : null;
		into.near = !!by;
		this.dirty = true;
	}

	drop(group){ const g = group < 0 ? this.extra : this.groups[group]; if(g.items.length || g.strokes){ g.items = []; g.strokes = null; this.dirty = true; } }

	// 别的功能添的名字:{ dir(J2000)或 enu(地平)或 body(天体 id), text, size, color, pr, dx, dy, align, keep, plate, alpha }
	setTags(id, items){
		if(!items || !items.length){ if(this.tags.delete(id)){ this.dirty = true; } return; }
		this.tags.set(id, items.map((x, i)=>{
			const size = x.size || 13, font = `400 ${size}px ${FAMILY}`;
			return { align: 'center', dx: 0, dy: 0, pr: 5, alpha: 1, ...x, size, font, look: `${font}|${x.spacing || 0}`, blur: x.plate ? 0 : 3, shade: 'rgba(8,7,6,0.8)', color: `rgba(${(x.color || [222, 212, 192]).join()},1)`, dir: x.enu || x.dir || [0, 0, 1], fixed: !!x.enu, body: x.body || null, key: `t${id}${x.id === undefined ? i : x.id}` };
		}));
		this.dirty = true;
	}

	// 宫名此刻在哪(别的名字原地不动)。答有没有挪
	settle(it){ if(typeof it.cusp !== 'number' || !this.house){ return false; } it.dir = this.house(it.cusp); return true; }

	seen(it, scene, bend){
		if(it.fixed){ return it.dir; }
		this.settle(it);
		if(it.pin){ return pinned(scene, it.pin); }
		const b = it.body && scene.bodies[it.body];
		if(b){ return b.seen; }
		const h = apply(scene.toHor, it.dir);
		return bend ? refractVector(h) : h;
	}

	// 谁画谁不画,写进显卡要的数组。与主仓 LabelStage 同一套规矩:已经在的让一让、挂在别人名下的随它、重要的先占位
	layout(view, scene, whole){
		const t0 = performance.now();
		this.dirty = false;
		const items = [].concat(this.extra.items, ...this.groups.map((g)=>g.items), ...this.tags.values()), taken = [], next = new Map(), shown = new Set(), show = [], sheet = this.sheet, first = !this.live.size, z = this.scale * (view.globe ? BALL : 1);
		const bend = scene.observer.refraction !== false && !view.globe, ids = new Set(), far = 16 * view.pxPerRad * view.pxPerRad;
		items.forEach((it, i)=>{ it.id = it.key || `${it.text}|${it.fixed ? 'f' : 's'}|${it.dir.map((x)=>x.toFixed(3)).join()}`; it.was = this.live.get(it.id); it.rank = it.pr - (it.was ? 0.75 : 0) + i * 1e-5; });
		items.sort((a, b)=>a.rank - b.rank);
		let measured = 0;
		items.forEach((it)=>{
			if(ids.has(it.id) || (this.muted && it.body && this.muted.has(it.body))){ return; }      // 两组都给了同一个名字(换组途中);快放时走得太快的
			const h = this.seen(it, scene, bend), p = h ? view.toScreen(h) : null;
			if(!p){ return; }
			ids.add(it.id);
			// 没量过的字量一回要零点几毫秒:量够了时候,剩下的下一回接着来
			// 每回至少量几个:名字多得光排位置就超了时候的话,不然每回都从头排、一个新的也添不上,永远排不完
			if(!whole && !sheet.known(it.text, it.font, it.spacing)){ if(measured >= 4 && performance.now() - t0 > BUDGET){ this.dirty = true; return; } measured += 1; }
			const w = sheet.width(it.text, it.font, it.spacing), tall = it.size + 3, mx = p[0] - view.width / 2, my = p[1] - view.height / 2, k = z * (view.globe ? 1 : 1 + 4 * (mx * mx + my * my) / far);
			const left = (it.dx || 0) - (it.align === 'right' ? w : (it.align || 'center') === 'center' ? w / 2 : 0), dy = it.dy || 0, x = p[0] + left * k, y = p[1] + dy * k, box = [x - 3, y - tall * k / 2, x + w * k + 3, y + tall * k / 2];
			const fits = (it.keep || !it.under || shown.has(it.under)) && (it.keep || !taken.some((t)=>box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1]));
			if(fits){ taken.push(box); shown.add(it.key); }
			const now = it.was === undefined ? (first || whole ? 1 : 0) : it.was.a;
			if(!fits && now <= 0){ return; }
			it.w = w; it.left = left; it.down = dy; it.to = fits ? 1 : 0; it.a = whole ? it.to : now;
			show.push(it);
		});
		// 一下子来了许多新名字:这一回写不完的下一回接着写,写好一个淡入一个
		const held = new Set(), hold = (it)=>{ if(it.pic){ held.add(it.pic.row); } };
		const t1 = performance.now(); let full = false, made = 0;
		show.forEach((it)=>{ it.pic = sheet.peek(it); hold(it); });
		show.forEach((it)=>{
			if(it.pic || full){ return; }
			if(!whole && made && performance.now() - t1 > INK){ this.dirty = true; return; }
			it.pic = sheet.get(it, it.w, held, this) || null; made += 1;
			if(it.pic){ hold(it); } else { full = true; }
		});
		// 这张图装不下:画疏一档,下一回从头写。最疏也装不下时,排在后面的不写
		if(full && sheet.tighten()){ return; }
		this.shown = show.filter((it)=>it.pic).slice(0, MAX - 8);
		this.shown.forEach((it)=>next.set(it.id, it));
		this.live = next;
		sheet.flush();
		this.write(view);
		this.draw();
	}

	write(view){
		const { a } = this, px = this.scale * (view.globe ? BALL : 1) / (view.globe ? UNIT : view.pxPerRad);
		let n = 0;
		const put = (it, rect, uv, color, shade, alpha)=>{
			a.a_dir.setXYZ(n, it.dir[0], it.dir[1], it.dir[2]); a.a_rect.setXYZW(n, rect[0] * px, rect[1] * px, rect[2] * px, rect[3] * px); a.a_uv.setXYZW(n, uv[0], uv[1], uv[2], uv[3]);
			const s = parse(shade), i = n * 4;
			a.a_ink.array[i] = color[0]; a.a_ink.array[i + 1] = color[1]; a.a_ink.array[i + 2] = color[2]; a.a_ink.array[i + 3] = 255;
			a.a_shade.array[i] = s[0]; a.a_shade.array[i + 1] = s[1]; a.a_shade.array[i + 2] = s[2]; a.a_shade.array[i + 3] = Math.round((s[3] === undefined ? 1 : s[3]) * 255);
			a.a_info.setXY(n, this.lens ? 2 : (it.fixed || it.body ? 1 : 0), alpha);
			n += 1;
		};
		this.shown.forEach((it)=>{
			it.slot = [];
			if(it.plate){ it.slot.push([n, 0.86]); put(it, [it.left - 9, -it.down - it.size / 2 - 6, it.w + 18, it.size + 12], [1 / WIDE, 1 / TALL, 2 / WIDE, 2 / TALL], [16, 14, 12], 'rgba(0,0,0,0)', it.a * 0.86); }
			const s = it.pic, al = it.alpha === undefined ? 1 : it.alpha;
			it.slot.push([n, al]);
			put(it, [it.left - s.ox, -it.down - s.ch / 2, s.cw, s.ch], [s.x / WIDE, s.y / TALL, (s.x + s.w) / WIDE, (s.y + s.h) / TALL], parse(it.color), it.shade, it.a * al);
		});
		this.moves = this.shown.some((it)=>it.body || typeof it.cusp === 'number');
		if(n){ Object.keys(a).forEach((k)=>{ a[k].clearUpdateRanges(); a[k].addUpdateRange(0, n * a[k].itemSize); a[k].needsUpdate = true; }); }
		this.mesh.geometry.instanceCount = n;
		this.count = n;
		this.fading = true;
	}

	draw(){
		this.drawn = this.near;
		const all = [this.extra, ...this.groups].filter((g)=>g.strokes && !!g.near === this.near).map((g)=>g.strokes), n = all.reduce((s, b)=>s + b.byteLength / 28, 0), list = this.pen.list;
		list.reset();
		if(n > list.capacity){ list.buf = new ArrayBuffer(n * 2 * 28); list.f = new Float32Array(list.buf); list.u = new Uint8Array(list.buf); list.capacity = n * 2; }
		let at = 0;
		all.forEach((b)=>{ list.u.set(new Uint8Array(b), at); at += b.byteLength; });
		list.count = n;
		if(n){ this.stage.fill(this.strokes, list); } else { this.strokes.geometry.instanceCount = 0; }
	}

	// 每帧:跟着天体走、淡入淡出。headUp = levelUp 给的「上」:一屏的名牌都横着、互相平行,歪头不跟着歪
	// axes = 放大镜那一套的:镜头的右、上、前(地平坐标)
	frame(scene, dt, headUp, alpha = 1, axes = null){
		const { a_info, a_dir } = this.a, step = dt / FADE;
		this.mesh.material.uniforms.u_headUp.value.copy(headUp);
		this.mesh.material.uniforms.u_fade.value = alpha;
		if(this.fading){
			let busy = false;
			this.shown.forEach((it)=>{
				if(it.a !== it.to){ it.a = it.to ? Math.min(1, it.a + step) : Math.max(0, it.a - step); busy = true; }
				for(let j = 0; j < it.slot.length; j += 1){ a_info.array[it.slot[j][0] * 2 + 1] = it.a * it.slot[j][1]; }
			});
			a_info.needsUpdate = true;
			this.fading = busy;
		}
		if(this.lens && axes && this.shown.length){
			const bend = scene.observer.refraction !== false, { right, up, front } = axes;
			this.shown.forEach((it)=>{
				if(it.when !== scene){ it.when = scene; it.at = this.seen(it, scene, bend); }      // 时刻没动就不重算:头在动,每帧只剩三个点积
				const h = it.at, z = h ? dot(h, front) : 0, off = z < 0.2;
				for(let j = 0; j < it.slot.length; j += 1){ if(off){ a_dir.setXYZ(it.slot[j][0], 9, 9, 1); }else{ a_dir.setXYZ(it.slot[j][0], dot(h, right) / z, dot(h, up) / z, it.fixed || it.body ? 1 : h[2]); } }
			});
			a_dir.needsUpdate = true;
		}else if(this.moves){
			this.shown.forEach((it)=>{ const b = it.body && scene.bodies[it.body]; const to = b ? b.seen : (this.settle(it) ? it.dir : null); if(to){ for(let j = 0; j < it.slot.length; j += 1){ a_dir.setXYZ(it.slot[j][0], to[0], to[1], to[2]); } } });
			a_dir.needsUpdate = true;
		}
		this.mesh.visible = this.count > 0 && alpha > 0.02;
		const held = this.near && axes ? axes.held : null;
		if(!this.lens){ this.stage.style(this.strokes, scene.toHor, alpha, 1.6, true, WHITE); return; }
		if(held){
			const { right, up, front } = axes, f = this.stage.local(held), on = (v, k, s)=>s * (f[k * 3] * v[0] + f[k * 3 + 1] * v[1] + f[k * 3 + 2] * v[2]);
			this.stage.style(this.strokes, [on(right, 0, 1), on(right, 1, 1), on(right, 2, 1), on(up, 0, 1), on(up, 1, 1), on(up, 2, 1), on(front, 0, -1), on(front, 1, -1), on(front, 2, -1)], alpha, 1.6, true, WHITE);
			this.strokes.material.uniforms.u_base.value.set(dot(held, right), dot(held, up), -dot(held, front), 1);
		}else{
			this.stage.style(this.strokes, scene.toHor, alpha, 1.6, true, WHITE);
			this.strokes.material.uniforms.u_base.value.w = 0;
		}
	}

	show(on){ this.mesh.visible = on && this.count > 0; this.strokes.visible = on && this.drawn === this.near && this.strokes.geometry.instanceCount > 0; }

	// 字图清空了:名字先撤下,下一回重写
	blank(){ this.live = new Map(); this.shown = []; this.count = 0; this.mesh.geometry.instanceCount = 0; this.dirty = true; }

	// 换了语言、字号:全部重来
	forget(){ this.live = new Map(); this.shown = []; if(this.own){ this.sheet.clear(); this.sheet.widths.clear(); } this.dirty = true; }

	dispose(){ this.sheet.users.delete(this); if(this.own){ this.sheet.dispose(); } }
}
const WHITE = [255, 255, 255];
export const FAMILY = uiFont('-apple-system, BlinkMacSystemFont, "SF Pro Text", "PingFang SC", "Hiragino Sans GB", "HorosaRareCJK"');

// 看的方向 → 名牌的「上」:没有歪头成分;快看到天顶(或脚下)时改用头自己的上方向,免得打转
export function levelUp(look, headUp, out = new THREE.Vector3()){
	const level = out.set(-look.x * look.y, 1 - look.y * look.y, -look.z * look.y), k = THREE.MathUtils.smoothstep(Math.abs(look.y), 0.94, 0.985);
	return level.normalize().lerp(headUp, k).normalize();
}
