// 3D 星盘「简洁」画法进头显:恒星光点。桌面版一颗一个精灵,两只眼就是近百次绘制;legible3 又把小于 0.85° 的精灵一律放大到那么大,
// 「恒星大小」拖来拖去几乎看不出变化。这里把光点合成一次画,大小、远近、亮度、颜色都只是几个数:拖着杆也不重建。
// 精灵留在场景里、只是不画(也就不必隔几帧替一百多颗量一遍大小);大小与位置照旧写在精灵与组上,退出后平面接着用。
// 缺省大小时与原来一样(该放大的照样放大),拖杆在这个大小上按比例变。
// 星名:挨得近的两颗名字会叠在一起(桌面版可以拉近看,头显里不行)。行星名牌先占着位置;二十八宿、北斗、北极先写,别的从亮到暗写,压着已经写了的就不写;指着它时信息卡照样有名字。
import * as THREE from 'three';
import { RING, AMBIENT_INTENSITY_DEFAULT, colorToHex } from '../../../components/astro3d/astro3dMain/sceneConst';

const STRIDE = 8, LOOK_DEG = 0.85, MOST = 2.2;      // 后两个数同 legible3 的缺省
const RADIUS_DEF = 1.5;
const VS = `
attribute vec4 a_at;
attribute vec4 a_ink;
uniform float u_radius, u_size, u_near, u_far;
uniform float u_on[5];
varying vec2 v_q;
varying vec3 v_tone;
void main(){
	vec4 mv = modelViewMatrix * vec4(a_at.xyz * u_radius, 1.0);
	float unit = length(modelMatrix[0].xyz), base = a_at.w * unit, d = max(length(mv.xyz), 1e-4);
	float seen = degrees(atan(base, d));
	float k = seen < u_near ? min(u_far, u_near / max(seen, 1e-4)) : 1.0;
	mv.xy += position.xy * base * k * u_size;
	v_q = position.xy * 2.0;
	v_tone = a_ink.rgb;
	gl_Position = u_on[int(a_ink.w + 0.5)] < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
}`;
// 光点的浓淡照桌面版那张小图:中心近白 → 本色 → 边上化没;浅底换成墨点
const FS = `
uniform vec3 u_tint;
uniform float u_light, u_dark;
varying vec2 v_q;
varying vec3 v_tone;
void main(){
	float r = length(v_q);
	float out_ = clamp((r - 0.16) / 0.84, 0.0, 1.0);
	vec3 glow = r < 0.16 ? mix(vec3(1.0), v_tone, r / 0.16) : v_tone * (1.0 - out_);
	float ink = r < 0.16 ? 1.0 : (r < 0.336 ? mix(1.0, 0.349, (r - 0.16) / 0.176) : mix(0.349, 0.0, min(1.0, (r - 0.336) / 0.664)));
	vec3 c = mix(v_tone, glow, u_dark);
	float a = mix(ink, 1.0 - out_, u_dark) * u_light;
	vec3 lin = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
	gl_FragColor = vec4(lin * u_tint, a);
	#include <colorspace_fragment>
}`;

const C = new THREE.Color();
const srgb = (hex)=>{ const n = parseInt(`${hex || '#ffffff'}`.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x)=>x / 255); };
/** 「恒星半径」→ 光点放大几倍(桌面版 initFixedStars 同一条式子) */
export const starScale = (opt)=>Math.max(0.3, (Number(opt['恒星半径']) || RADIUS_DEF) / RADIUS_DEF);
/** 「恒星距离行星圈」→ 恒星壳的半径(桌面版 starRadius) */
export const starShell = (a, opt)=>a.radius * RING.star + (Number(opt['恒星距离行星圈']) || 0) - 50;
const groupsOf = (a)=>(typeof a.starGroups === 'function' ? a.starGroups() : []);
const RAD = Math.PI / 180, GAP = 0.15, TRIM = 0.84;      // 两个名字之间至少空这么多度;行星名牌的字占整块的几成
const magOf = (s)=>{ const m = s && (Array.isArray(s.mag) ? Number(s.mag[0]) : Number(s.mag)); return Number.isFinite(m) ? m : 3; };
const dotOf = (grp)=>grp.children.find((o)=>o.isSprite && o.material && o.material.mtype === 'StarSpriteMesh');

/** 站在球心看,名字各占多大一块(度):[左右, 上下, 半宽, 半高];小于 LOOK_DEG 的会被放大,照放大后的算 */
export function nameBox(tag, dir, r){
	const h = Math.max(1e-6, tag.scale.y / r / RAD), k = h < LOOK_DEG ? Math.min(MOST, LOOK_DEG / h) : 1, alt = Math.asin(Math.max(-1, Math.min(1, dir.y))) / RAD;
	return { yaw: Math.atan2(dir.x, -dir.z) / RAD, alt, w: tag.scale.x / r / RAD * k / 2, h: h * k / 2 };
}
const hits = (a, b)=>{
	const turn = Math.abs(((a.yaw - b.yaw) % 360 + 540) % 360 - 180) * Math.cos((a.alt + b.alt) / 2 * RAD);
	return turn < a.w + b.w + GAP && Math.abs(a.alt - b.alt) < a.h + b.h + GAP;
};

export class PlainStars{
	constructor(a){ this.a = a; this.items = []; this.mesh = null; this.from = null; }

	// 恒星层是哪一批:重建过(组换了、或组里的换了)就要重拼
	stamp(){ return [].concat(...groupsOf(this.a).map((g)=>[g, g.children[0], g.children.length])); }

	/** 恒星层动过(重建、开关、选项):该重拼的重拼,别的只改几个数 */
	sync(){
		const now = this.stamp();
		if(!this.from || now.length !== this.from.length || now.some((x, i)=>x !== this.from[i])){ this.build(now); }
		this.show(this.a.chartOpt || {});
	}

	build(now){
		this.drop();
		this.from = now;
		const { a } = this, opt = a.chartOpt || {}, items = [];
		groupsOf(a).forEach((g, k)=>g.children.forEach((grp)=>{ const dot = dotOf(grp); if(dot){ items.push({ grp, dot, k, tag: grp.children.find((o)=>o.isSprite && o !== dot) || null }); } }));
		if(!items.length || !a.group){ return; }
		const scale = starScale(opt), r = starShell(a, opt), pal = a.pal || {}, tones = [pal.star, pal.dipper, pal.star, pal.mansion, pal.mansion].map(srgb), polar = srgb(pal.polar);
		const data = new Float32Array(items.length * STRIDE), at = new THREE.Vector3();
		items.forEach((x, i)=>{
			x.base = x.dot.scale.x / scale;
			at.copy(x.grp.position).normalize();
			const tone = x.grp.planet && x.grp.planet.isBeiji ? polar : tones[x.k];
			data.set([at.x, at.y, at.z, x.base, tone[0], tone[1], tone[2], x.k], i * STRIDE);
			x.dot.visible = false;
		});
		const geo = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1), buffer = new THREE.InstancedInterleavedBuffer(data, STRIDE, 1);
		geo.setIndex(quad.index); geo.setAttribute('position', quad.attributes.position);
		geo.setAttribute('a_at', new THREE.InterleavedBufferAttribute(buffer, 4, 0)); geo.setAttribute('a_ink', new THREE.InterleavedBufferAttribute(buffer, 4, 4));
		geo.instanceCount = items.length;
		const v = (value)=>({ value });
		this.u = { u_radius: v(r), u_size: v(scale), u_near: v(LOOK_DEG), u_far: v(MOST), u_on: v([1, 1, 1, 1, 1]), u_tint: v(new THREE.Color(1, 1, 1)), u_light: v(1), u_dark: v(pal.dark ? 1 : 0) };
		const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: this.u, transparent: true, depthWrite: false, blending: pal.dark ? THREE.AdditiveBlending : THREE.NormalBlending });
		this.mesh = new THREE.Mesh(geo, mat);
		this.mesh.name = 'quest-stars'; this.mesh.frustumCulled = false;
		this.mesh.raycast = ()=>{};
		// 装在整盘那一组里:跟着上升点转、「天顶朝上」立起来、换中心时一起收起
		a.group.add(this.mesh);
		this.items = items; this.at = r;
	}

	/** 照这一份选项摆:opt 可以是拖到一半、还没存的 */
	show(opt){
		if(!this.mesh){ return; }
		const { u } = this, k = Number(opt['环境光强度']), col = colorToHex(opt['环境光颜色']);
		u.u_size.value = starScale(opt); u.u_radius.value = starShell(this.a, opt);
		u.u_light.value = Number.isFinite(k) ? Math.max(0, Math.min(1, k / AMBIENT_INTENSITY_DEFAULT)) : 1;
		u.u_tint.value.copy(Number.isFinite(col) ? C.setHex(col) : C.setHex(0xffffff));
		let any = false;
		groupsOf(this.a).forEach((g, i)=>{ const on = g.visible !== false; u.u_on.value[i] = on ? 1 : 0; any = any || on; });
		this.mesh.visible = any && u.u_light.value > 0;
		this.names();
	}

	/** 行星、四轴的名牌占着的几块(字牌四周留了白边,照桌面版排版的口径收一点) */
	taken(){
		const { a } = this;
		a.group.updateWorldMatrix(true, false);
		const mid = new THREE.Vector3().setFromMatrixPosition(a.group.matrixWorld), unit = new THREE.Vector3().setFromMatrixColumn(a.group.matrixWorld, 0).length(), at = new THREE.Vector3(), out = [];
		const tags = Array.from((a.planetMap || new Map()).values()).filter((g)=>g.visible !== false && g.userData.tag && g.userData.tag.badge).map((g)=>g.userData.tag.badge);
		// 开着四角连线时,四轴的字牌归连线那一组
		tags.concat(a.axesGroup ? a.axesGroup.children.filter((o)=>o.isSprite && o.visible !== false) : []).forEach((o)=>{
			o.updateWorldMatrix(true, false);
			at.setFromMatrixPosition(o.matrixWorld).sub(mid);
			const r = at.length() / unit;
			if(r > 0){ const b = nameBox(o, at.normalize(), r); out.push({ ...b, w: b.w * TRIM, h: b.h * TRIM }); }
		});
		return out;
	}

	// 头顶在这颗球上是哪一点:左右转不影响谁压着谁,歪了才要重排
	tilt(){ const e = this.a.group.matrixWorld.elements, d = Math.hypot(e[1], e[5], e[9]) || 1; return [e[1] / d, e[5] / d, e[9] / d]; }

	/** 每帧问一声:球立起来、放平、换了朝向,等它停稳了重排星名 */
	settle(){
		if(!this.a.group || !this.up || !this.mesh){ return; }
		const now = this.tilt(), near = (p, q)=>!!p && Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]) < 2e-3, still = near(this.last, now);
		this.last = now;
		if(still && !near(this.up, now)){ this.names(); }
	}

	/** 哪几颗写名字。看得见的才占位置;行星名牌重画、换语言以后字宽变了,要重排 */
	names(){
		const { a } = this, on = groupsOf(a).map((g)=>g.visible !== false), rank = (x)=>(x.k === 0 ? 10 : 0) + magOf(x.grp.planet), dir = new THREE.Vector3();
		if(!a.group || !this.items.some((x)=>x.tag)){ return; }
		const put = this.taken();
		this.up = this.tilt();
		this.items.filter((x)=>x.tag).sort((p, q)=>rank(p) - rank(q)).forEach((x)=>{
			if(!on[x.k]){ x.tag.visible = true; return; }
			const b = nameBox(x.tag, dir.copy(x.grp.position).transformDirection(a.group.matrixWorld), x.grp.position.length());
			x.tag.visible = !put.some((o)=>hits(o, b));
			if(x.tag.visible){ put.push(b); }
		});
	}

	/** 大小、远近落到精灵与组上:星名、信息卡、摘星、斗柄连线都跟着挪,退出后平面看到的也是这样 */
	place(opt){
		if(!this.items.length){ return; }
		const r = starShell(this.a, opt), scale = starScale(opt);
		this.items.forEach((x)=>{ x.grp.position.setLength(r); x.dot.scale.set(x.base * scale, x.base * scale, 1); });
		// 连线整条按倍数缩放:头一回记下它是照多大的壳画的
		(this.a.doubingGroup ? this.a.doubingGroup.children : []).forEach((l)=>{ const r0 = l.userData.questR0 || (l.userData.questR0 = this.at / (l.scale.x || 1)); l.scale.setScalar(r / r0); });
		this.at = r;
	}

	/** 摘到手上的那一份:精灵自己不画了,另拼一份看得见的 */
	figure(grp){
		const x = this.items.find((i)=>i.grp === grp);
		if(!x){ return null; }
		const root = new THREE.Group(), dot = x.dot.clone();
		dot.visible = true; dot.scale.set(x.base, x.base, 1);
		root.add(dot);
		return root;
	}

	drop(){
		this.items.forEach((x)=>{ x.dot.visible = true; if(x.tag){ x.tag.visible = true; } });
		this.items = []; this.from = null; this.up = null; this.last = null;
		if(this.mesh){ if(this.mesh.parent){ this.mesh.parent.remove(this.mesh); } this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.mesh = null; }
	}
}
