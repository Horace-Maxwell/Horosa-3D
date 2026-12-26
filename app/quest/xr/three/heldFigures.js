// 摘在手上的那颗星长什么样。模块的 figure(t) 交出三种之一:
//   Object3D                      天上那一件(占星字形、行星模型):复制一份放到手上 —— 几何与贴图共用,材质另复制一份,按字形高度缩到 HELD_SIZE 米
//   { object, radius, spin }      专为手上做的一颗球:原件直接拿来用(不复制材质),缩到 radius 米,spin 弧度 / 秒慢慢自转。另外可有:
//                                 extent 看得见的半宽(土星算到环)、lift 比捏着的那一点高多少、tint 没编好时那粒光的颜色、done() 放下以后;
//                                 object.userData:here() 图到了没有(false 等着、null 取不到:这两种都由那粒光顶着)、radius 原件的半径、aim 要朝着人、facing 一直转向人(照片)、sun 朝着光的方向、side 光在左(-1)在右(1)、tick(dt)
//   { color: [r,g,b], mag }       暗星:没有模样可照,手上画成它自己颜色的小球(见 handFx 的 orb)
import * as THREE from 'three';
import { compileAhead } from '../sky/compileAhead';

export const HELD_SIZE = 0.075;
export const HELD_R = 0.035;
export const ORB_R = 0.02;           // 没有模样、画成小光球的那种
const HELD_SPIN = 0.5;        // 只说要转、没说多快
export const HELD_ORDER = 10004;      // 压过面板、信息卡与手,仍在进出沉浸的黑底下
const D = Math.PI / 180;
const PIN_S = 0.45, SLACK = 35 * D, TURN_TAU = 0.8, SHEET_TAU = 0.25, STEEP = Math.tan(60 * D);
// 光从人的左(右)上方来,与视线夹 57°:看得见明暗界线,亮的一面仍占七成多
const LIGHT = [-1, 1].map((side)=>new THREE.Vector3(side * Math.sin(55 * D) * Math.cos(21 * D), Math.sin(21 * D), Math.cos(55 * D) * Math.cos(21 * D)));
let near = null;

// 飞来的路上一直正对着人,到手就钉在世界里 —— 歪头、挪手都看得出是一颗球,不是贴在眼前的画;要转 35° 以上(左右、俯仰合着算)才慢慢跟过来。
// 俯看也算(手多半在眼睛下面三四十度,不算的话月亮露出来的是北极),最多算到 60°。照片一直慢慢转向人
function aim(s, pos, head, dt, landed){
	const ud = s.root.userData;
	if(!ud.aim || !head){ return; }
	const x = head.x - pos.x, z = head.z - pos.z, flat = Math.max(0.01, Math.hypot(x, z)), q = s.root.quaternion;
	if(!near){ near = new THREE.Object3D(); }
	near.lookAt(x, Math.max(-STEEP * flat, Math.min(STEEP * flat, head.y - pos.y)), z);
	// 到手以后还跟半秒:飞得快,往往手还没拽停星就到了,那一刻钉住的话,等手停下来看到的已经偏过去一截
	s.held = landed ? (s.held || 0) + dt : 0;
	if(s.held < PIN_S || !s.faced){ q.copy(near.quaternion); s.faced = true; }
	else{
		const over = q.angleTo(near.quaternion) - (ud.facing ? 0 : SLACK);
		if(over > 1e-4){ q.rotateTowards(near.quaternion, over * (1 - Math.exp(-dt / (ud.facing ? SHEET_TAU : TURN_TAU)))); }
	}
	if(ud.sun){ ud.sun.copy(LIGHT[ud.side > 0 ? 1 : 0]).applyQuaternion(q); }
}

// 字形高度:子孙里精灵(光晕除外)的世界纵向缩放;没有精灵(行星模型)按包围盒
function measure(root){
	if(root.userData && root.userData.radius > 0){ return 2 * root.userData.radius * root.scale.x; }      // 自己报半径的:按外框量,歪着的、带环带光晕的都会量错
	root.updateMatrixWorld(true);
	let best = 0;
	root.traverse((o)=>{
		if(o.isSprite && !/halo/i.test(o.name || '')){
			const e = o.matrixWorld.elements;
			best = Math.max(best, Math.hypot(e[4], e[5], e[6]));
		}
	});
	if(best > 0){
		return best;
	}
	const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
	return Math.max(size.x, size.y, size.z);
}

// Object3D.clone 会把 userData 整个走一遍 JSON:桌面版在上面挂着活的精灵与名牌,一走就是几十毫秒。复制时先摘下来
function cloneBare(src){
	const kept = [];
	src.traverse((o)=>{ kept.push([o, o.userData]); o.userData = {}; });
	try{
		return src.clone(true);
	}finally{
		kept.forEach(([o, d])=>{ o.userData = d; });
	}
}

// Group 不给次序:three 遇到它会从头排先后,给了就连进出沉浸的黑也盖过去
const orderOf = (o)=>(o.isGroup ? 0 : HELD_ORDER);

function copyOf(src, mats){
	const root = cloneBare(src);
	root.traverse((o)=>{
		o.frustumCulled = false;
		o.renderOrder = orderOf(o);
		if(o.material){
			const list = Array.isArray(o.material) ? o.material : [o.material];
			const cl = list.map((m)=>{
				const c = m.clone();
				c.depthTest = false;
				c.depthWrite = false;
				c.transparent = true;
				mats.push(c);
				return c;
			});
			o.material = Array.isArray(o.material) ? cl : cl[0];
		}
	});
	return root;
}

//   renderer:着色器没编好的先不露面(见 compileAhead);没给就直接画
export function heldFigures(overlay, renderer = null){
	const slots = {};
	const free = (s)=>{
		if(!s){
			return;
		}
		if(s.root){
			if(s.root.parent){ s.root.parent.remove(s.root); }
			if(s.back){ s.back(); }
		}
		s.mats.forEach((m)=>m.dispose());   // 只放复制出来的材质;贴图、几何是天上那件的
	};
	const buildCopy = (src)=>{
		const mats = [];
		const root = copyOf(src, mats);
		root.position.set(0, 0, 0);
		root.visible = true;
		const size = measure(root);
		if(size > 0 && Number.isFinite(size)){ root.scale.multiplyScalar(HELD_SIZE / size); }
		return { root, mats, spin: 0, back: null, r: HELD_SIZE / 2 };
	};
	const buildOwn = (f)=>{
		const busy = !!f.object.parent;       // 还挂在天上:另复制一个壳(材质共用),别把天上那件摘走
		const root = busy ? cloneBare(f.object) : f.object;
		const was = { x: root.scale.x, y: root.scale.y, z: root.scale.z, order: root.renderOrder };
		root.visible = true;
		root.renderOrder = orderOf(root);
		root.position.set(0, 0, 0);
		const own = f.object.userData || {}, want = Number(f.radius) > 0 ? f.radius : HELD_R, r = own.radius > 0 ? own.radius * root.scale.x : measure(root) / 2;
		root.scale.multiplyScalar(want / (r > 0 && Number.isFinite(r) ? r : 1));
		return {
			root, mats: [], r: Number(f.extent) || want, lift: Number(f.lift) || 0, spin: f.spin === true ? HELD_SPIN : Number(f.spin) || 0, tint: f.tint || null,
			ready: own.aim ? compileAhead(renderer, root) : null,
			back: busy ? null : ()=>{ root.scale.set(was.x, was.y, was.z); root.renderOrder = was.order; root.visible = false; if(f.done){ f.done(); } },
		};
	};
	const build = (src)=>{
		if(src && typeof src.clone === 'function'){ return buildCopy(src); }
		if(src && src.object && typeof src.object.clone === 'function'){ return buildOwn(src); }
		if(src && src.color){ return { root: null, mats: [], tint: { color: src.color, mag: src.mag } }; }
		return null;
	};
	const showing = (k)=>slots[k] && slots[k].root && slots[k].root.visible;
	return {
		// 第 i 只手上:key 这颗,figure() 交出天上那件;pos = 世界坐标(null = 收起,当场丢掉)。
		// head = 头位(该朝着人的按它转);landed = 已经到手(还在飞的一直正对着人)。返回 false = 没有模样可照、或还没编好(调用方画小球,颜色见 tint)
		show(i, key, figure, pos, dt = 0, head = null, landed = true){
			let s = slots[i];
			if(!pos){
				if(s){ free(s); delete slots[i]; }
				return true;
			}
			if(!s || s.key !== key){
				free(s);
				let made = null;
				try{ made = build(figure ? figure() : null); }catch(e){ made = null; }      // 复制不了(自定义对象):画小球
				s = { key, ...(made || { root: null, mats: [] }) };
				if(s.root){ overlay.add(s.root); }
				slots[i] = s;
			}
			if(!s.root){
				return false;
			}
			const { here } = s.root.userData, got = here ? here() : true, able = !s.ready || s.ready();
			if(got === null){ free(s); slots[i] = { key, root: null, mats: [], tint: s.tint }; return false; }      // 取不到:当作没有模样,光回到指尖上
			s.root.visible = !!got && able;
			if(!s.root.visible){ return false; }
			s.ready = null;
			s.root.position.set(pos.x, pos.y, pos.z);
			aim(s, pos, head, dt, landed);
			if(s.root.userData.tick){ s.root.userData.tick(dt); }
			if(s.spin){ s.root.rotation.y += s.spin * dt; }
			return true;
		},
		// 手上那件看得见的半宽(米):信息卡按它让开
		radius: (i)=>(slots[i] && slots[i].root ? slots[i].r || HELD_R : ORB_R),
		lift: (i)=>(slots[i] && slots[i].lift) || 0,      // 球心比捏着的那一点高多少米:手指托着它,不插进去
		tint: (i)=>(slots[i] && slots[i].tint) || null,
		// 测试探针用:各只手上显示着的那件(字形 / 模型、字高、手上那份材质深度测试关了没有、在哪儿、光朝哪)
		info(){
			return Object.keys(slots).filter(showing).map((k)=>{
				const s = slots[k];
				let sprite = false;
				let mat = null;
				s.root.traverse((o)=>{ if(o.isSprite){ sprite = true; } if(!mat && o.material){ mat = o.material; } });
				const p = s.root.position, l = s.root.userData.sun;
				return {
					at: { x: p.x, y: p.y, z: p.z }, sun: l ? { x: l.x, y: l.y, z: l.z } : null,
					name: `quest-xr-held-${k}`, slot: Number(k), key: s.key, sprite, size: measure(s.root), spin: s.spin,
					material: mat ? mat.name || mat.type || 'material' : null, depthTest: s.mats.some((m)=>m.depthTest),
				};
			});
		},
		dispose(){
			Object.keys(slots).forEach((k)=>{ free(slots[k]); delete slots[k]; });
		},
	};
}
