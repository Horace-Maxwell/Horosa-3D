// 主限法天球在头显里的名牌、背景星与路径弧(平面画面那套避让按屏幕像素算、绘制时改每张精灵,搬到头显两只眼各改一次,大小就不一样)。
//   名牌:字还是宿主画好的那张画布,抄进一张大贴图,全部名牌(连同相位点收起时的小点)一次画完 —— 大小、朝向、挪位都从两眼正中算,
//     两眼看到的是同一块板;字号按视角定(桌面 1 像素 = 0.1°),远近、转头都不变;字一直立着,不随头歪。
//     摆不下的按重要度收起,规矩同桌面(pdLabelDeclutter):行星、四方点、选中的一对永远在,指到的升到最高;换位置先淡出再淡入,不跳。
//   背景星:两百多张小精灵并成一次画完。
//   路径弧:将走的一段虚线、走过的一段实线、领头处一截亮尾巴,一次画完,跟着转角逐帧走。
// 宿主的精灵只挪到相机看不见的图层,位置、显隐、颜色、放大倍数照旧由宿主改、这里每帧照抄;退出时原样放回。
import * as THREE from 'three';
import { LABEL_RANK } from '../../components/astro3d/pdLabelDeclutter';
import { basePointIdOf } from '../../components/astro3d/pdSphere/pointNames';
import { HIDDEN_LAYER } from './legible3';

const RAD = Math.PI / 180;
export const PX = 0.1 * RAD;       // 桌面标注字号的 1 像素 = 0.1° 视角
export const INSIDE_K = 1.15;      // 站在球心:同桌面球心档放大一点
const ORB_ANGLE = 26 * RAD;        // 捧在面前时球的角半径(缺省大小):比它近就稍放大、远就稍缩小
const FADE_IN = 0.24;              // 秒
const FADE_OUT = 0.16;
const HOP_OUT = 0.1;               // 换位置前的淡出
const DOT = 1.25 * PX;             // 相位点收起后的小点:半径
const LAYOUT_FRAMES = 10;          // 球 / 头 / 推着的点在动时,隔这么多帧重排一次
const SWEEP_FRAMES = 45;           // 名牌清单隔这么多帧整个核对一遍(平时靠场景指纹)
const LENS_FRAMES = 8;
const ATLAS_W = 2048;
const ATLAS_H = 2048;
const PAD = 4;
const FIRST_UPLOADS = 40;          // 刚进来(画面还黑着)一帧可以多抄些;之后一帧最多 UPLOADS 张
const UPLOADS = 3;
const MUST_RANK = LABEL_RANK.compass;

// —— 纯计算 ——

// 依次试的位置(横向 = 半个字宽 + 半个字高,纵向 = 一个字高,负 = 往上),与桌面同一张表;往后几处只给非画不可的用
export const SHIFTS = [[0, 0], [0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1], [0, -2], [0, 2],
	[1, 2], [-1, 2], [1, -2], [-1, -2], [0, 3], [0, -3], [1, 3], [-1, 3], [1, -3], [-1, -3], [0, 4], [0, -4]];
const NEAR = 11;

const smooth = (a, b, x)=>{ const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// 朝 d 看过去时名牌的右、上两个方向(世界坐标):上 = 世界的上;快到天顶 / 脚下时世界的上没有意义,渐换成头的上方向
export function basisAt(d, headUp, out = { r: [1, 0, 0], u: [0, 1, 0] }){
	const k = smooth(0.86, 0.97, Math.abs(d[1]));
	const x = headUp[0] * k, y = 1 - k + headUp[1] * k, z = headUp[2] * k;
	let rx = d[1] * z - d[2] * y, ry = d[2] * x - d[0] * z, rz = d[0] * y - d[1] * x;
	const l = Math.hypot(rx, ry, rz);
	if(l < 1e-6){ rx = 1; ry = 0; rz = 0; }else{ rx /= l; ry /= l; rz /= l; }
	out.r[0] = rx; out.r[1] = ry; out.r[2] = rz;
	out.u[0] = ry * d[2] - rz * d[1]; out.u[1] = rz * d[0] - rx * d[2]; out.u[2] = rx * d[1] - ry * d[0];
	return out;
}

// 摆放(同桌面 placeLabels 的规矩,屏幕换成「从眼睛看出去的方向」:没有画布边、没有接缝,转头不重排)。
// items: [{ d, r, u(单位向量), w, h(墨迹宽高), ox, oy(自带的偏移), rank, must, stay, last(上次用的位置序号,-1 = 上次收起) }],
// 长度都是切面上的长度(≈ 弧度)。返回等长的 [{ on, shift }]
export function placeAround(items){
	const n = items.length;
	const out = new Array(n);
	const turn = (it)=>it.rank + (it.stay && it.must ? 1000 : 0);
	const order = items.map((_, i)=>i).sort((a, b)=>(turn(items[b]) - turn(items[a])) || (a - b));
	const taken = [];
	const near = [];
	order.forEach((i)=>{
		const it = items[i];
		const tries = it.stay ? 1 : (it.must ? SHIFTS.length : NEAR);
		const stepX = it.w / 2 + it.h / 2;
		const reachX = it.w / 2 + (it.stay ? 0 : stepX) + 6 * PX;
		const reachY = it.h / 2 + (it.stay ? 0 : (it.must ? 4 : 2) * it.h) + 6 * PX;
		near.length = 0;
		for(let j = 0; j < taken.length; j += 1){
			const t = taken[j];
			const z = it.d[0] * t.c[0] + it.d[1] * t.c[1] + it.d[2] * t.c[2];
			if(z < 0.3){ continue; }
			const x = (it.r[0] * t.c[0] + it.r[1] * t.c[1] + it.r[2] * t.c[2]) / z - it.ox;
			const y = (it.u[0] * t.c[0] + it.u[1] * t.c[1] + it.u[2] * t.c[2]) / z - it.oy;
			if(Math.abs(x) < reachX + t.w / 2 && Math.abs(y) < reachY + t.h / 2){ near.push(x, y, t.w, t.h); }
		}
		let best = -1;
		let bestHit = Infinity;
		const last = !it.stay && it.last > 0 && it.last < SHIFTS.length ? it.last : 0;
		for(let t = 0; t < tries + (last ? 1 : 0); t += 1){
			// 原位先试,再试上次用的那处(不来回跳),再按表往下
			const k = last ? (t === 0 ? 0 : (t === 1 ? last : t - 1)) : t;
			if(last && t > 1 && k === last){ continue; }
			const dx = SHIFTS[k][0] * stepX;
			const dy = -SHIFTS[k][1] * it.h;
			const gap = (it.last === -1 && !it.must ? 5 : (k === 0 && last ? 6 : 1.5)) * PX;   // 收起过的要多空出一点才再出现
			let hit = 0;
			for(let j = 0; j < near.length; j += 4){
				const ow = Math.min(dx + it.w / 2, near[j] + near[j + 2] / 2) - Math.max(dx - it.w / 2, near[j] - near[j + 2] / 2) + gap;
				const oh = Math.min(dy + it.h / 2, near[j + 1] + near[j + 3] / 2) - Math.max(dy - it.h / 2, near[j + 1] - near[j + 3] / 2) + gap;
				if(ow > 0 && oh > 0){ hit += ow * oh; }
			}
			if(hit < bestHit){ best = k; bestHit = hit; }
			if(hit === 0){ break; }
		}
		if(best < 0 || (bestHit > 0 && !it.must)){
			out[i] = { on: false, shift: -1 };
			return;
		}
		out[i] = { on: true, shift: best };
		const x = it.ox + SHIFTS[best][0] * stepX;
		const y = it.oy - SHIFTS[best][1] * it.h;
		const c = [it.d[0] + it.r[0] * x + it.u[0] * y, it.d[1] + it.r[1] * x + it.u[1] * y, it.d[2] + it.r[2] * x + it.u[2] * y];
		const l = Math.hypot(c[0], c[1], c[2]);
		taken.push({ c: [c[0] / l, c[1] / l, c[2] / l], w: it.w, h: it.h });
	});
	return out;
}

// 大贴图里排格子:一层层架子,架子里的空当可以还回来再用
export function createShelves(W, H){
	const shelves = [];   // { y, h, gaps: [[x0, x1]…] }
	let top = 0;
	return {
		alloc(w, h){
			const need = Math.ceil(h / 8) * 8;
			if(w > W){ return null; }
			const open = shelves.filter((s)=>s.h >= need && s.h <= need * 1.5).sort((a, b)=>a.h - b.h);
			for(let i = 0; i < open.length; i += 1){
				const g = open[i].gaps.find((x)=>x[1] - x[0] >= w);
				if(g){
					const x = g[0];
					g[0] += w;
					if(g[0] >= g[1]){ open[i].gaps.splice(open[i].gaps.indexOf(g), 1); }
					return { x, y: open[i].y, w, h };
				}
			}
			if(top + need > H){ return null; }
			shelves.push({ y: top, h: need, gaps: w < W ? [[w, W]] : [] });
			top += need;
			return { x: 0, y: top - need, w, h };
		},
		free(c){
			const s = c && shelves.find((x)=>x.y === c.y);
			if(!s){ return; }
			s.gaps.push([c.x, c.x + c.w]);
			s.gaps.sort((a, b)=>a[0] - b[0]);
			for(let i = s.gaps.length - 1; i > 0; i -= 1){
				if(s.gaps[i - 1][1] >= s.gaps[i][0]){ s.gaps[i - 1][1] = Math.max(s.gaps[i - 1][1], s.gaps[i][1]); s.gaps.splice(i, 1); }
			}
		},
	};
}

// 放大镜里:字只比平时大一点(看着是放大的天空里腾出了地方,收起的相位点跟着多出来);返回字号要乘的倍数
export const lensLabelScale = (mag)=>Math.min(1.3, Math.pow(Math.max(1, mag), 0.35)) / Math.max(1, mag);

// 这张精灵此刻显不显示(它自己与每一层父组都开着)
export function shownInTree(o){
	for(let p = o; p; p = p.parent){ if(p.visible === false){ return false; } }
	return true;
}

// 哪些精灵画的是同一串字(相位点左右两侧、真实位置与本体):共用大贴图里的一格
export function sharedTextKeys(engine){
	const keys = new Map();
	const stars = engine._starBases;
	(engine.pointMeshMap || new Map()).forEach((en, pid)=>{
		const m = /^[DSN]_(.+)_(\d+)$/.exec(pid);
		if(!en || !en.dot || !m || (stars && stars.has(m[1]))){ return; }
		keys.set(en.dot, m[2] === '0' ? `b:${m[1]}` : `a:${m[1]}:${m[2]}`);
	});
	(engine._trueEntries || []).forEach((en)=>{
		const base = en && !en.isProm ? basePointIdOf(en.pid) : null;
		if(base && en.mesh && !(stars && stars.has(base)) && /^N_.+_0$/.test(en.pid)){ keys.set(en.mesh, `b:${base}`); }
	});
	return keys;
}

// —— 一次画完的名牌 ——

const LABEL_VERT = `
attribute vec4 a_pos;
attribute vec4 a_box;
attribute vec4 a_uv;
attribute vec4 a_col;
uniform vec3 u_eye;
uniform vec3 u_up;
uniform float u_size;
uniform float u_lens;
varying vec2 v_uv;
varying vec2 v_q;
varying vec4 v_col;
varying float v_dot;
void main(){
	float alpha = mix(a_pos.w, a_col.w, u_lens);
	if(alpha < 0.004){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
	vec3 d = a_pos.xyz - u_eye;
	float far = length(d);
	d /= far;
	float k = smoothstep(0.86, 0.97, abs(d.y));
	vec3 r = normalize(cross(d, mix(vec3(0.0, 1.0, 0.0), u_up, k)));
	vec3 u = cross(r, d);
	vec2 at = (position.xy * a_box.xy + a_box.zw) * u_size;
	v_q = position.xy;
	v_dot = a_uv.z < 0.0 ? 1.0 : 0.0;
	v_uv = vec2(mix(a_uv.x, a_uv.z, position.x * 0.5 + 0.5), mix(a_uv.w, a_uv.y, position.y * 0.5 + 0.5));
	v_col = vec4(a_col.rgb, alpha);
	gl_Position = projectionMatrix * viewMatrix * vec4(a_pos.xyz + (r * at.x + u * at.y) * far, 1.0);
}`;
const LABEL_FRAG = `
uniform sampler2D u_map;
varying vec2 v_uv;
varying vec2 v_q;
varying vec4 v_col;
varying float v_dot;
void main(){
	vec4 t = v_dot > 0.5 ? vec4(1.0, 1.0, 1.0, 1.0 - smoothstep(0.62, 1.0, length(v_q))) : texture2D(u_map, v_uv, -0.5);
	gl_FragColor = vec4(t.rgb * v_col.rgb, t.a * v_col.a);
	#include <colorspace_fragment>
}`;

const QUAD = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
const ATTRS = ['a_pos', 'a_box', 'a_uv', 'a_col'];

function quadMesh(material, renderOrder){
	const geometry = new THREE.InstancedBufferGeometry();
	geometry.setAttribute('position', new THREE.Float32BufferAttribute(QUAD, 3));
	geometry.setIndex([0, 1, 2, 0, 2, 3]);
	const mesh = new THREE.Mesh(geometry, material);
	mesh.frustumCulled = false;   // 位置在着色器里定,按包围球剔除会剔错
	mesh.renderOrder = renderOrder;
	mesh.raycast = ()=>{};
	return mesh;
}

export function createPdLabels(engine, { renderer }){
	const live = new Map();     // 宿主精灵 → 记录
	const masks = new Map();    // 宿主精灵 → 原来的图层
	const slots = new Map();    // 字的键 → { cell, canvas, dirty, ready, users }
	const leaving = [];         // 宿主已删、还在淡出的
	let order = [];             // 画的次序:重要的压在上面
	let atlasH = ATLAS_H;
	let shelves = createShelves(ATLAS_W, atlasH);
	let atlas = null;
	let anon = 0;
	let frame = 0;
	let dirty = true;
	let laidAt = -1e9;
	let hoverWas = null;
	let print = '';
	const pose = { eye: [0, 0, 0], up: [0, 1, 0], ball: [0, 0, 0], r: 1, inside: true, far: 1, zoomK: 1 };
	const laid = { eye: [9, 9, 9], up: [0, 0, 0], turn: 1e9 };
	const lens = { mag: 0, dir: [0, 0, -1], half: 0, frame: -1e9, laid: -1e9 };

	const newAtlas = ()=>{
		const t = new THREE.DataTexture(null, ATLAS_W, atlasH);
		t.source.dataReady = false;            // 只要显存,内容一格一格抄进去
		t.colorSpace = THREE.SRGBColorSpace;
		t.minFilter = THREE.LinearMipmapLinearFilter;
		t.magFilter = THREE.LinearFilter;
		t.generateMipmaps = true;
		t.anisotropy = 4;
		t.needsUpdate = true;
		return t;
	};
	atlas = newAtlas();
	const material = new THREE.ShaderMaterial({
		uniforms: { u_map: { value: atlas }, u_eye: { value: new THREE.Vector3() }, u_up: { value: new THREE.Vector3(0, 1, 0) }, u_size: { value: 1 }, u_lens: { value: 0 } },
		vertexShader: LABEL_VERT, fragmentShader: LABEL_FRAG, transparent: true, depthTest: false, depthWrite: false,
	});
	const mesh = quadMesh(material, 10);
	let room = 0;
	const buf = {};
	const ensureRoom = (n)=>{
		if(n <= room){ return; }
		room = Math.max(256, Math.ceil(n * 1.5));
		ATTRS.forEach((k)=>{
			const a = new THREE.InstancedBufferAttribute(new Float32Array(room * 4), 4);
			if(a.setUsage){ a.setUsage(THREE.DynamicDrawUsage); }
			mesh.geometry.setAttribute(k, a);
			buf[k] = a;
		});
	};
	ensureRoom(1);
	engine.root.add(mesh);

	// —— 清单 ——
	const groups = ()=>[engine.skyGroup, engine.frameGroup, engine.dirGroup, engine.trueGroup, engine.selGroup, engine._houseGroup];
	const scenePrint = ()=>groups().map((g)=>(g && g.children ? g.children.length : -1)).join(',');
	let resWas = null, selWas = null, trueWas = null;
	const changed = ()=>{
		const p = scenePrint();
		const c = p !== print || engine.res !== resWas || engine._selection !== selWas || engine._trueEntries !== trueWas;
		print = p; resWas = engine.res; selWas = engine._selection; trueWas = engine._trueEntries;
		return c;
	};
	const slotOf = (key)=>{
		let s = slots.get(key);
		if(!s){ s = { key, cell: null, canvas: null, dirty: false, ready: false, users: 0 }; slots.set(key, s); }
		return s;
	};
	const drop = (l)=>{
		l.slot.users -= 1;
		if(l.slot.users <= 0){ shelves.free(l.slot.cell); slots.delete(l.slot.key); }
	};
	const hide = (s)=>{
		// 宿主给平面画面挂的「绘制那一刻改大小」拿掉:下一次平面排版它自己会再挂上
		delete s.onBeforeRender;
		delete s.onAfterRender;
		s.center.set(0.5, 0.5);
		masks.set(s, s.layers.mask);
		s.layers.set(HIDDEN_LAYER);
	};
	const sweep = ()=>{
		const seen = new Set();
		const walk = (o)=>{
			if(o.isSprite && o.userData && o.userData.lab){ seen.add(o); }
			const kids = o.children;
			for(let i = 0; i < kids.length; i += 1){ walk(kids[i]); }
		};
		groups().forEach((g)=>{ if(g && g.children){ walk(g); } });
		// 宿主画收起的相位点用的那串小点:这里自己画(见 dots),它那串挪走
		const spots = engine._aspectDots;
		if(spots && spots.layers && !masks.has(spots)){ masks.set(spots, spots.layers.mask); spots.layers.set(HIDDEN_LAYER); }
		let keys = null;
		seen.forEach((s)=>{
			if(live.has(s)){ return; }
			keys = keys || sharedTextKeys(engine);
			anon += 1;
			const slot = slotOf(keys.get(s) || `#${anon}`);
			slot.users += 1;
			hide(s);
			live.set(s, {
				s, slot, ver: -1, x: 0, y: 0, z: 0, w: 0, h: 0, bw: 0, bh: 0, bx: 0, by: 0, far: 1, back: 0, rank: 0, must: false, stay: false, dim: 1,
				shown: false, on: false, k: 0, nk: 0, last: 0, fade: 0, lensOn: false, lensFade: 0, dot: s.userData.lab.rank === LABEL_RANK.aspect, dotFade: 0, r: 1, g: 1, b: 1, a: 1,
			});
			dirty = true;
		});
		live.forEach((l, s)=>{
			if(seen.has(s)){ return; }
			live.delete(s);
			masks.delete(s);
			l.on = false; l.lensOn = false; l.shown = false;
			leaving.push(l);
			dirty = true;
		});
	};

	// —— 大贴图 ——
	const fit = (canvas)=>{
		if(canvas.width + PAD * 2 <= ATLAS_W){ return canvas; }
		const c = document.createElement('canvas');
		c.width = ATLAS_W - PAD * 2;
		c.height = Math.max(1, Math.round(canvas.height * c.width / canvas.width));
		c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height);
		return c;
	};
	const place = (slot, canvas)=>{
		const c = fit(canvas);
		const w = c.width + PAD * 2, h = c.height + PAD * 2;
		if(slot.cell && (slot.cell.w !== w || slot.cell.h !== h)){ shelves.free(slot.cell); slot.cell = null; }
		if(!slot.cell){ slot.cell = shelves.alloc(w, h); }
		return slot.cell ? c : null;
	};
	const at = new THREE.Vector2();
	const upload = ()=>{
		let left = frame < 12 ? FIRST_UPLOADS : UPLOADS;
		const batch = [];
		for(const slot of slots.values()){
			if(!slot.dirty || !slot.canvas){ continue; }
			let c = place(slot, slot.canvas);
			if(!c && atlasH < ATLAS_W * 4){
				// 装不下:换一张高一倍的,全部重抄(恒星名开得很多时才会走到)
				atlasH *= 2;
				shelves = createShelves(ATLAS_W, atlasH);
				atlas.dispose();
				atlas = newAtlas();
				material.uniforms.u_map.value = atlas;
				slots.forEach((s)=>{ s.cell = null; s.dirty = !!s.canvas; });
				batch.length = 0;
				left = Infinity;
				slots.forEach((s)=>{ if(s.dirty){ const q = place(s, s.canvas); if(q){ batch.push([s, q]); } } });
				break;
			}
			if(!c){ slot.dirty = false; continue; }
			batch.push([slot, c]);
			left -= 1;
			if(left <= 0){ break; }
		}
		batch.forEach(([slot, c], i)=>{
			// 每次包一张新的贴图对象:three 认得的贴图会走「先绑读写帧缓冲再抄」,抄完把头显那张画面解绑了
			const src = new THREE.Texture(c);
			atlas.generateMipmaps = i === batch.length - 1;   // 缩小用的几级只在这一批的最后算一次
			at.set(slot.cell.x + PAD, slot.cell.y + PAD);
			renderer.copyTextureToTexture(src, atlas, null, at);
			slot.dirty = false;
			slot.ready = true;
			slot.u0 = (slot.cell.x + PAD) / ATLAS_W; slot.u1 = (slot.cell.x + PAD + c.width) / ATLAS_W;
			slot.v0 = (slot.cell.y + PAD) / atlasH; slot.v1 = (slot.cell.y + PAD + c.height) / atlasH;
		});
		atlas.generateMipmaps = true;
	};

	// —— 每帧照抄宿主:在哪、多大、什么颜色 ——
	const track = (l)=>{
		const s = l.s;
		const lab = s.userData.lab;
		const map = s.material.map;
		if(map && map.version !== l.ver){
			l.ver = map.version;       // 换语言、字体到位:宿主重画过这张画布
			if(l.slot.canvas !== map.image || l.slot.seen !== map.version){ l.slot.canvas = map.image; l.slot.seen = map.version; l.slot.dirty = true; dirty = true; }
		}
		const m = s.parent.matrixWorld.elements;
		const p = s.position;
		l.x = m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12];
		l.y = m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13];
		l.z = m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14];
		const hover = pose.hover === s;
		const far = Math.hypot(l.x - pose.eye[0], l.y - pose.eye[1], l.z - pose.eye[2]) || 1e-3;
		// 从外面看:球背面的退一档
		const c = pose.ball, e = pose.eye;
		const side = pose.inside ? 1 : ((l.x - c[0]) * (e[0] - c[0]) + (l.y - c[1]) * (e[1] - c[1]) + (l.z - c[2]) * (e[2] - c[2])) / (pose.far * pose.r);
		const back = Math.max(0, Math.min(1, (0.15 - side) / 0.6));
		l.rank = hover ? LABEL_RANK.hover : lab.rank - (lab.rank < LABEL_RANK.coord ? back * 12 : 0);
		l.must = hover || lab.rank >= MUST_RANK;
		l.stay = !!lab.stay && !hover;
		l.dim = lab.rank >= LABEL_RANK.coord || hover ? 1 : 1 - (lab.rank >= MUST_RANK ? 0.22 : 0.36) * back;
		const rel = Math.min(1.5, s.scale.y / ((lab.wy || s.scale.y) * (engine._spriteViewK || 1)));   // 选中 / 悬停的放大照旧
		const em = lab.em * PX * rel * (pose.inside ? INSIDE_K : pose.zoomK * Math.pow(pose.far / far, 0.3));
		l.h = em / (s.userData.emRatio || 0.65);
		l.w = l.h * s.scale.x / s.scale.y;
		l.bw = l.w * (s.userData.inkRatio || 0.8) + 2 * PX;
		l.bh = em * 1.02;
		// 标点的名牌沿径向往外放,从球心看正压在点上:照它自带的说明挪到点的上 / 下方
		const ls = pose.inside ? s.userData.labelSide : null;
		l.bx = 0;
		l.by = ls ? (0.5 + Math.max(0, Number(ls.gap) || 0)) * l.h * (ls.side === 'below' ? -1 : 1) : 0;
		const col = s.material.color;
		l.r = col.r; l.g = col.g; l.b = col.b;
		l.a = s.material.opacity;
		const shown = shownInTree(s);
		if(shown !== l.shown){ l.shown = shown; dirty = true; }
	};
	const itemOf = (l, k)=>{
		const d = [l.x - pose.eye[0], l.y - pose.eye[1], l.z - pose.eye[2]];
		const n = Math.hypot(d[0], d[1], d[2]) || 1e-3;
		d[0] /= n; d[1] /= n; d[2] /= n;
		const b = basisAt(d, pose.up, { r: [1, 0, 0], u: [0, 1, 0] });
		return { d, r: b.r, u: b.u, w: l.bw * k, h: l.bh * k, ox: l.bx * k, oy: l.by * k, rank: l.rank, must: l.must, stay: l.stay, last: l.last };
	};
	const layout = ()=>{
		const list = [...live.values()].filter((l)=>l.shown);
		const res = placeAround(list.map((l)=>itemOf(l, 1)));
		live.forEach((l)=>{ if(!l.shown){ l.on = false; } });
		list.forEach((l, i)=>{
			l.on = res[i].on;
			l.last = res[i].shift;
			if(l.on){ l.nk = res[i].shift; }
		});
		order = [...live.values()].sort((a, b)=>a.rank - b.rank);
		dirty = false;
		laidAt = frame;
	};
	// 放大镜里另排一次:只看镜心那一片,字小了,原先收起的相位点摆得下就出来(位置沿用外面的,镜里镜外对得上)
	const layoutLens = ()=>{
		const k = lensLabelScale(lens.mag);
		const list = [];
		live.forEach((l)=>{
			l.lensOn = false;
			if(!l.shown){ return; }
			const it = itemOf(l, k);
			const c = it.d[0] * lens.dir[0] + it.d[1] * lens.dir[1] + it.d[2] * lens.dir[2];
			if(c < Math.cos(Math.min(1.5, lens.half * 1.5 + it.w / 2))){ return; }
			it.ox += SHIFTS[l.k][0] * (it.w / 2 + it.h / 2);
			it.oy -= SHIFTS[l.k][1] * it.h;
			it.stay = true;
			it.last = l.lensFade > 0 ? 0 : -1;
			list.push([l, it]);
		});
		const res = placeAround(list.map((x)=>x[1]));
		list.forEach((x, i)=>{ x[0].lensOn = res[i].on; });
		lens.laid = frame;
	};
	// 球动了 / 头挪了 / 推着的点走了:隔几帧重排一次(原地转身不算 —— 名牌之间的位置没变)
	const moved = ()=>{
		const m = engine.root.matrixWorld.elements;
		const s = Math.hypot(m[0], m[1], m[2]) || 1;
		const ex = (pose.eye[0] - pose.ball[0]) / pose.r, ey = (pose.eye[1] - pose.ball[1]) / pose.r, ez = (pose.eye[2] - pose.ball[2]) / pose.r;
		const e = [(m[0] * ex + m[1] * ey + m[2] * ez) / s, (m[4] * ex + m[5] * ey + m[6] * ez) / s, (m[8] * ex + m[9] * ey + m[10] * ez) / s];
		const u = [m[1] / s, m[5] / s, m[9] / s];
		const turn = engine.dirGroup && engine.dirGroup.rotation ? Number(engine.dirGroup.rotation.y) || 0 : 0;
		const far = Math.hypot(e[0] - laid.eye[0], e[1] - laid.eye[1], e[2] - laid.eye[2]) > 0.02
			|| Math.hypot(u[0] - laid.up[0], u[1] - laid.up[1], u[2] - laid.up[2]) > 0.03 || Math.abs(turn - laid.turn) > 0.01;
		if(far){ laid.eye = e; laid.up = u; laid.turn = turn; }
		return far;
	};
	const toward = (v, goal, dt, up, down)=>(goal > v ? Math.min(goal, v + dt / up) : Math.max(goal, v - dt / down));
	const fade = (l, dt)=>{
		if(l.fade <= 0.02 && l.nk !== l.k){ l.k = l.nk; }
		const hop = l.nk !== l.k;
		const ready = l.slot.ready;
		l.fade = toward(l.fade, l.on && ready && !hop ? 1 : 0, dt, FADE_IN, hop ? HOP_OUT : FADE_OUT);
		l.lensFade = toward(l.lensFade, l.lensOn && ready && !hop ? 1 : 0, dt, FADE_IN, FADE_OUT);
		if(l.dot){ l.dotFade = toward(l.dotFade, l.shown ? 1 : 0, dt, FADE_IN, FADE_OUT); }
	};
	const write = ()=>{
		ensureRoom((order.length + leaving.length) * 2);
		const P = buf.a_pos.array, B = buf.a_box.array, U = buf.a_uv.array, C = buf.a_col.array;
		let n = 0;
		const put = (l, a, al, hw, hh, ox, oy, u0, v0, u1, v1)=>{
			const i = n * 4;
			P[i] = l.x; P[i + 1] = l.y; P[i + 2] = l.z; P[i + 3] = a;
			B[i] = hw; B[i + 1] = hh; B[i + 2] = ox; B[i + 3] = oy;
			U[i] = u0; U[i + 1] = v0; U[i + 2] = u1; U[i + 3] = v1;
			C[i] = l.r; C[i + 1] = l.g; C[i + 2] = l.b; C[i + 3] = al;
			n += 1;
		};
		const dots = (l)=>{ if(l.dot && l.dotFade > 0.004){ put(l, 0.75 * l.dotFade * (1 - l.fade), 0.75 * l.dotFade * (1 - l.lensFade), DOT, DOT, 0, 0, 0, 0, -1, 0); } };
		const text = (l)=>{
			if((l.fade <= 0.004 && l.lensFade <= 0.004) || !l.slot.ready){ return; }
			const k = SHIFTS[l.k], a = l.a * l.dim, q = l.slot;
			put(l, a * l.fade, a * l.lensFade, l.w / 2, l.h / 2, l.bx + k[0] * (l.bw / 2 + l.bh / 2), l.by - k[1] * l.bh, q.u0, q.v0, q.u1, q.v1);
		};
		order.forEach(dots);
		leaving.forEach(text);
		order.forEach(text);
		mesh.geometry.instanceCount = n;
		ATTRS.forEach((k)=>{
			const a = buf[k];
			if(a.clearUpdateRanges){ a.clearUpdateRanges(); a.addUpdateRange(0, n * 4); }
			a.needsUpdate = true;
		});
		return n;
	};

	const step = (dt, eye, up)=>{
		frame += 1;
		if(changed() || frame % SWEEP_FRAMES === 0){ sweep(); }
		const m = engine.root.matrixWorld.elements;
		pose.eye = eye; pose.up = up;
		pose.ball = [m[12], m[13], m[14]];
		pose.r = engine.radius * (Math.hypot(m[0], m[1], m[2]) || 1);
		pose.far = Math.hypot(eye[0] - m[12], eye[1] - m[13], eye[2] - m[14]) || 1e-3;
		const was = pose.inside;
		pose.inside = pose.far < pose.r * 0.85;
		if(was !== pose.inside){ dirty = true; }
		pose.zoomK = Math.max(0.85, Math.min(1.5, Math.pow(Math.asin(Math.min(1, pose.r / pose.far)) / ORB_ANGLE, 0.35)));
		const h = engine._hoverPid && engine.pointMeshMap.get(engine._hoverPid);
		pose.hover = h ? h.dot : null;
		if(pose.hover !== hoverWas){ hoverWas = pose.hover; dirty = true; }
		live.forEach(track);
		upload();
		if(dirty || (frame - laidAt >= LAYOUT_FRAMES && moved())){ layout(); }
		if(frame - lens.frame <= 2){
			if(frame - lens.laid >= LENS_FRAMES || laidAt === frame){ layoutLens(); }
		}else if(lens.laid > 0){
			lens.laid = -1e9;
			live.forEach((l)=>{ l.lensOn = false; });
		}
		live.forEach((l)=>fade(l, dt));
		for(let i = leaving.length - 1; i >= 0; i -= 1){
			const l = leaving[i];
			fade(l, dt);
			if(l.fade <= 0 && l.lensFade <= 0){ leaving.splice(i, 1); drop(l); }
		}
		write();
		const u = material.uniforms;
		u.u_eye.value.set(eye[0], eye[1], eye[2]);
		u.u_up.value.set(up[0], up[1], up[2]);
	};

	return {
		step,
		// 接下来画的是放大镜里那一遍(mag 倍、朝 dir、半视场 half 弧度)还是两只眼睛
		pass(isLens, { mag = 1, dir = null, half = 0 } = {}){
			material.uniforms.u_lens.value = isLens ? 1 : 0;
			material.uniforms.u_size.value = isLens ? lensLabelScale(mag) : 1;
			if(isLens){ lens.mag = mag; lens.half = half; lens.frame = frame; if(dir){ lens.dir = dir; } }
		},
		relayout(){ dirty = true; },
		get stats(){ let on = 0; live.forEach((l)=>{ if(l.on){ on += 1; } }); return { labels: live.size, on, drawn: mesh.geometry.instanceCount || 0, texts: slots.size, atlas: atlasH }; },
		// 某个精灵此刻画成多大(字高,弧度)、显到几成:测试与探针用
		sizeOf(sprite){ const l = live.get(sprite); return l ? { h: l.h, w: l.w, fade: l.fade, on: l.on, shift: l.k } : null; },
		dispose(){
			masks.forEach((mask, s)=>{ if(s.layers){ s.layers.mask = mask; } });
			masks.clear();
			live.clear();
			slots.clear();
			leaving.length = 0;
			if(mesh.parent){ mesh.parent.remove(mesh); }
			mesh.geometry.dispose();
			material.dispose();
			atlas.dispose();
		},
	};
}

// —— 背景星:宿主是两百多张小精灵,各画一次;并成一次 ——

const STAR_VERT = `
attribute vec4 a_star;
attribute vec4 a_tint;
uniform vec3 u_eye;
uniform float u_zoom;
varying vec2 v_q;
varying vec4 v_tint;
void main(){
	vec3 p = (modelMatrix * vec4(a_star.xyz, 1.0)).xyz;
	vec3 d = p - u_eye;
	float far = length(d);
	d /= far;
	vec3 r = normalize(cross(d, abs(d.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
	vec3 u = cross(r, d);
	float size = max(a_star.w * length(modelMatrix[0].xyz), far * 0.0026) * u_zoom;
	v_q = position.xy;
	v_tint = a_tint;
	gl_Position = projectionMatrix * viewMatrix * vec4(p + (r * position.x + u * position.y) * size, 1.0);
}`;
const STAR_FRAG = `
varying vec2 v_q;
varying vec4 v_tint;
void main(){
	float r = length(v_q);
	if(r >= 1.0){ discard; }
	vec3 c = mix(vec3(1.0), v_tint.rgb, min(1.0, r / 0.3));
	gl_FragColor = vec4(c, v_tint.a * (r < 0.3 ? 1.0 : 1.0 - (r - 0.3) / 0.7));
	#include <colorspace_fragment>
}`;

export function createPdStars(engine){
	const from = engine._starfield;
	const kids = from && from.children ? from.children.filter((o)=>o.isSprite && o.material) : [];
	if(!kids.length || from.parent !== engine.root){
		return { eye(){}, pass(){}, dispose(){} };
	}
	const at = new Float32Array(kids.length * 4);
	const tint = new Float32Array(kids.length * 4);
	const warm = new THREE.Color('#ffe9bd'), cool = new THREE.Color('#dfe6f2');
	// 亮的几颗宿主用暖色那张光点贴图:同一张贴图的归一类,张数少的那类是暖色
	const byMap = new Map();
	kids.forEach((o)=>byMap.set(o.material.map, (byMap.get(o.material.map) || 0) + 1));
	const few = byMap.size > 1 ? [...byMap].sort((a, b)=>a[1] - b[1])[0][0] : null;
	kids.forEach((o, i)=>{
		at.set([o.position.x, o.position.y, o.position.z, o.scale.y / 2], i * 4);
		const c = few && o.material.map === few ? warm : cool;
		tint.set([c.r, c.g, c.b, o.material.opacity], i * 4);
	});
	const material = new THREE.ShaderMaterial({
		uniforms: { u_eye: { value: new THREE.Vector3() }, u_zoom: { value: 1 } },
		vertexShader: STAR_VERT, fragmentShader: STAR_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
	});
	const mesh = quadMesh(material, 0);
	mesh.geometry.setAttribute('a_star', new THREE.InstancedBufferAttribute(at, 4));
	mesh.geometry.setAttribute('a_tint', new THREE.InstancedBufferAttribute(tint, 4));
	mesh.geometry.instanceCount = kids.length;
	engine.root.add(mesh);
	engine.root.remove(from);   // 不只是藏:每帧更新矩阵时也不再走这两百多个节点
	return {
		eye(e){ material.uniforms.u_eye.value.set(e[0], e[1], e[2]); },
		pass(isLens, mag){ material.uniforms.u_zoom.value = isLens ? 1.6 / Math.max(1, mag) : 1; },
		dispose(){
			if(mesh.parent){ mesh.parent.remove(mesh); }
			mesh.geometry.dispose();
			material.dispose();
			if(engine._starfield === from && !engine.disposed){ engine.root.add(from); }
		},
	};
}

// —— 路径弧 ——

const PATH_VERT = `
attribute vec3 a_next;
attribute vec2 a_st;
uniform vec3 u_eye;
uniform float u_half;
uniform float u_f;
varying float v_t;
varying float v_s;
void main(){
	vec3 p = (modelMatrix * vec4(position, 1.0)).xyz;
	vec3 q = (modelMatrix * vec4(a_next, 1.0)).xyz;
	vec3 e = p - u_eye;
	vec3 side = normalize(cross(e, q - p));
	float w = u_half * length(e) * (a_st.y <= u_f ? 1.25 : 0.9);
	v_s = a_st.x;
	v_t = a_st.y;
	gl_Position = projectionMatrix * viewMatrix * vec4(p + side * a_st.x * w, 1.0);
}`;
const PATH_FRAG = `
uniform vec3 u_col;
uniform float u_f;
uniform float u_len;
uniform float u_dash;
uniform float u_glow;
varying float v_t;
varying float v_s;
void main(){
	float edge = 1.0 - smoothstep(0.5, 1.0, abs(v_s));
	float ph = fract(v_t * u_dash);
	float gap = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.55, 0.63, ph));
	float done = step(v_t, u_f) * step(0.0001, u_f);
	float tail = done * u_glow * exp(-(u_f - v_t) * u_len * 7.0);
	gl_FragColor = vec4(mix(u_col, vec3(1.0), 0.65 * tail), edge * mix(0.55 * gap, 0.95, done));
	#include <colorspace_fragment>
}`;

// 折线(每点 xyz)→ 带子的顶点:每点左右各一个,另带下一点(定走向)与走到几成
export function ribbonOf(pts){
	const n = pts.length / 3;
	const pos = new Float32Array(n * 6), next = new Float32Array(n * 6), st = new Float32Array(n * 4);
	const index = [];
	let len = 0;
	for(let i = 0; i < n; i += 1){
		const a = i * 3;
		for(let k = 0; k < 3; k += 1){
			const p = pts[a + k];
			const q = i < n - 1 ? pts[a + 3 + k] : 2 * p - pts[a - 3 + k];
			pos[i * 6 + k] = p; pos[i * 6 + 3 + k] = p;
			next[i * 6 + k] = q; next[i * 6 + 3 + k] = q;
		}
		if(i < n - 1){ len += Math.hypot(pts[a + 3] - pts[a], pts[a + 4] - pts[a + 1], pts[a + 5] - pts[a + 2]); index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
		const t = n > 1 ? i / (n - 1) : 0;
		st.set([-1, t, 1, t], i * 4);
	}
	return { pos, next, st, index, len };
}

export function createPdPath(engine){
	let sel = null;
	let lines = [];
	let mesh = null;
	let fWas = 0;
	let glow = 0;
	const drop = ()=>{
		if(mesh){
			if(mesh.parent){ mesh.parent.remove(mesh); }
			mesh.geometry.dispose();
			mesh.material.dispose();
			mesh = null;
		}
		lines.forEach((o)=>{ o.geometry.dispose(); o.material.dispose(); });
		lines = [];
	};
	const build = (s)=>{
		const done = s && s.progressLine;
		const attr = done && done.geometry && done.geometry.attributes && done.geometry.attributes.position;
		if(!attr || attr.count < 2 || done.parent !== engine.selGroup){ return; }
		// 宿主的虚线与进度实线拿下来(它照旧改它们,只是不画),清选中时由这里释放
		lines = engine.selGroup.children.filter((o)=>o === done || (o.isLine && o.material && o.material.isLineDashedMaterial && o.geometry.attributes.position.count === attr.count));
		lines.forEach((o)=>engine.selGroup.remove(o));
		const rb = ribbonOf(attr.array);
		const geometry = new THREE.BufferGeometry();
		geometry.setAttribute('position', new THREE.BufferAttribute(rb.pos, 3));
		geometry.setAttribute('a_next', new THREE.BufferAttribute(rb.next, 3));
		geometry.setAttribute('a_st', new THREE.BufferAttribute(rb.st, 2));
		geometry.setIndex(rb.index);
		const len = rb.len / engine.radius;
		mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
			uniforms: { u_eye: { value: new THREE.Vector3() }, u_half: { value: 0.0021 }, u_f: { value: 0 }, u_col: { value: done.material.color.clone() }, u_len: { value: len }, u_dash: { value: len / 0.06 }, u_glow: { value: 0 } },
			vertexShader: PATH_VERT, fragmentShader: PATH_FRAG, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
		}));
		mesh.frustumCulled = false;
		mesh.renderOrder = 5;
		mesh.raycast = ()=>{};
		engine.root.add(mesh);
	};
	return {
		step(dt, eye){
			if(engine._selection !== sel){
				drop();
				sel = engine._selection;
				glow = 0;
				fWas = 0;
				if(sel){ build(sel); }
			}
			if(!mesh){ return; }
			const f = engine.poseFraction();
			glow = Math.abs(f - fWas) > 1e-6 ? Math.min(1, glow + dt * 6) : Math.max(0, glow - dt / 0.9);
			fWas = f;
			const u = mesh.material.uniforms;
			u.u_eye.value.set(eye[0], eye[1], eye[2]);
			u.u_f.value = f;
			u.u_glow.value = glow;
		},
		pass(isLens, mag){ if(mesh){ mesh.material.uniforms.u_half.value = 0.0021 * (isLens ? 1.6 / Math.max(1, mag) : 1); } },
		dispose(){
			// 还选着的:两条线还给宿主
			const back = !engine.disposed && engine._selection === sel ? lines : [];
			lines = lines.filter((o)=>back.indexOf(o) < 0);
			back.forEach((o)=>engine.selGroup.add(o));
			drop();
			sel = null;
		},
	};
}

// —— 三样合在一起:挂在天球场景「开始画之前」那一下,放大镜与两眼各画一遍时都会走到 ——
const eyeOf = (camera)=>{
	const two = camera.isArrayCamera && camera.cameras && camera.cameras.length > 1 ? camera.cameras : null;
	const a = (two ? two[0] : camera).matrixWorld.elements;
	const b = two ? two[1].matrixWorld.elements : a;
	return [(a[12] + b[12]) / 2, (a[13] + b[13]) / 2, (a[14] + b[14]) / 2];
};

export function createPdStage(engine, { renderer, clock } = {}){
	const now = clock || (()=>performance.now() / 1000);
	const { scene } = engine;
	const own = Object.prototype.hasOwnProperty.call(scene, 'onBeforeRender');
	const before = scene.onBeforeRender;
	let parts = null;
	let last = null;
	let done = false;       // 这一帧已经算过(放大镜那遍先画)
	let mag = 1;
	const start = ()=>{ parts = { stars: createPdStars(engine), path: createPdPath(engine), labels: createPdLabels(engine, { renderer }) }; };
	const stop = ()=>{ if(parts){ const p = parts; parts = null; ['labels', 'path', 'stars'].forEach((k)=>{ try{ p[k].dispose(); }catch(e){ /* 一样收不干净不连累别的 */ } }); } };
	const draw = (r, s, camera)=>{
		if(!parts || !camera){ return; }
		const isLens = !camera.isArrayCamera;
		const m = camera.matrixWorld.elements;
		if(!done){
			const t = now();
			const dt = last === null ? 0 : Math.max(0, Math.min(0.1, t - last));
			last = t;
			const eye = eyeOf(camera);
			parts.path.step(dt, eye);          // 先于名牌:它从选中那一组里拿走两条线
			parts.labels.step(dt, eye, [m[4], m[5], m[6]]);
			parts.stars.eye(eye);
		}
		done = isLens;
		const half = isLens ? (camera.fov || 24) * RAD / 2 : 0;
		const k = isLens ? (mag > 1 ? mag : 12 * RAD / half) : 1;
		parts.labels.pass(isLens, { mag: k, dir: [-m[8], -m[9], -m[10]], half });
		parts.path.pass(isLens, k);
		parts.stars.pass(isLens, k);
	};
	start();
	scene.onBeforeRender = (...a)=>{
		try{
			draw(...a);
		}catch(e){
			stop();   // 哪样对不上(宿主换了结构):退回宿主自己的精灵,不影响沉浸
		}
		if(own){ before.apply(scene, a); }
	};
	return {
		setLens(v){ mag = Number(v) || 1; },
		get labels(){ return parts ? parts.labels : null; },
		get stats(){ return parts ? parts.labels.stats : null; },
		dispose(){
			if(own){ scene.onBeforeRender = before; }else{ delete scene.onBeforeRender; }
			stop();
		},
	};
}
