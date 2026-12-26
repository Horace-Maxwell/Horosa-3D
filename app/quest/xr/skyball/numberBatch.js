// 3D 星盘「简洁」画法进头显:黄道、赤道的度数,星座与宫号共八十来块名牌,桌面版一块一个精灵,两只眼就是一百六十多次绘制。
// 这里把它们的字图拼成一张,一次画完。精灵本身留在场景里、只挪到相机看不见的图层(与 legible3 对细线同一个办法):
// 放大名牌、站在球心时分行,照旧改的是精灵,隔几帧从它们身上抄一遍大小与摆法。
import * as THREE from 'three';
import { HIDDEN_LAYER } from '../legible3';

const WIDE = 2048, GAP = 4, EVERY = 6, STRIDE = 12;
const VS = `
attribute vec4 a_at;
attribute vec4 a_size;
attribute vec4 a_cell;
varying vec2 v_uv;
varying float v_alpha;
void main(){
	vec4 mv = modelViewMatrix * vec4(a_at.xyz, 1.0);
	mv.xy += (position.xy - (a_size.zw - vec2(0.5))) * a_size.xy * length(modelMatrix[0].xyz);
	v_uv = a_cell.xy + uv * a_cell.zw;
	v_alpha = a_at.w;
	gl_Position = v_alpha <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
}`;
const FS = `
uniform sampler2D map;
varying vec2 v_uv;
varying float v_alpha;
void main(){
	vec4 c = texture2D(map, v_uv);
	if(c.a * v_alpha < 0.004){ discard; }
	gl_FragColor = vec4(c.rgb, c.a * v_alpha);
	#include <colorspace_fragment>
}`;

/** 要合起来画的:黄道盘与宫位的全部名牌、各大圈上的度数 */
export function wheelSprites(a){
	const out = [], take = (g, ok)=>{ if(g){ g.traverse((o)=>{ if(o.isSprite && ok(o) && o.material && o.material.map && o.material.map.image && o.material.map.image.width){ out.push(o); } }); } };
	take(a.wheelGroup, ()=>true); take(a.houseGroup, ()=>true); take(a.realGroup, (o)=>o.name === 'ringNumber');
	return out;
}

/** 排格:高的先放,一排排往下;返回 { cells: [[x, y]…], tall } */
export function pack(sizes){
	const order = sizes.map((_, i)=>i).sort((p, q)=>sizes[q][1] - sizes[p][1]), cells = [];
	let x = GAP, y = GAP, row = 0;
	order.forEach((i)=>{ const [w, h] = sizes[i]; if(x + w + GAP > WIDE){ x = GAP; y += row + GAP; row = 0; } cells[i] = [x, y]; x += w + GAP; row = Math.max(row, h); });
	return { cells, tall: y + row + GAP };
}

const shown = (o, top)=>{ for(let n = o; n && n !== top; n = n.parent){ if(n.visible === false){ return false; } } return true; };
const V = new THREE.Vector3(), M = new THREE.Matrix4();

export class NumberBatch{
	/** parent = 装着整套场景的那一层(这一批画在它下面);a = Astro3D 实例 */
	constructor(a, parent){ this.a = a; this.parent = parent; this.items = []; this.left = 0; this.mesh = null; }

	stamp(){ const { a } = this; return [a.wheelGroup, a.houseGroup, a.realGroup]; }

	/** 每帧问一下:盘重建过就重拼,平时隔几帧抄一遍大小、摆法、浓淡 */
	step(){
		const now = this.stamp();
		if(!this.from || now.some((x, i)=>x !== this.from[i])){ this.from = now; this.build(); return; }
		this.left -= 1;
		if(this.left > 0 || !this.mesh){ return; }
		this.left = EVERY;
		// 换字体、换简繁后精灵各自重画过:图重拼
		if(this.items.some((s, i)=>s.material.map.version !== this.versions[i])){ this.build(); return; }
		this.sync();
	}

	build(){
		this.drop();
		this.left = EVERY;
		const list = wheelSprites(this.a);
		if(list.length < 2){ return; }
		const sizes = list.map((s)=>[s.material.map.image.width, s.material.map.image.height]), { cells, tall } = pack(sizes), canvas = document.createElement('canvas');
		canvas.width = WIDE; canvas.height = tall;
		const g = tall <= 4096 ? canvas.getContext('2d') : null;
		if(!g){ return; }      // 拼不下 / 没有画布:照旧一块一块画
		list.forEach((s, i)=>g.drawImage(s.material.map.image, cells[i][0], cells[i][1]));
		const map = new THREE.CanvasTexture(canvas), geo = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1);
		map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
		geo.setIndex(quad.index); geo.setAttribute('position', quad.attributes.position); geo.setAttribute('uv', quad.attributes.uv);
		this.buffer = new THREE.InstancedInterleavedBuffer(new Float32Array(list.length * STRIDE), STRIDE, 1);
		['a_at', 'a_size', 'a_cell'].forEach((k, i)=>geo.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buffer, 4, i * 4)));
		geo.instanceCount = list.length;
		// 画布的 y 朝下,贴图的 v 朝上
		list.forEach((s, i)=>this.buffer.array.set([cells[i][0] / WIDE, 1 - (cells[i][1] + sizes[i][1]) / tall, sizes[i][0] / WIDE, sizes[i][1] / tall], i * STRIDE + 8));
		const mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { map: { value: map } }, transparent: true, depthWrite: false });
		this.mesh = new THREE.Mesh(geo, mat);
		this.mesh.name = 'quest-numbers'; this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
		this.items = list; this.map = map;
		this.versions = list.map((s)=>s.material.map.version);
		this.masks = list.map((s)=>s.layers.mask);
		list.forEach((s)=>s.layers.set(HIDDEN_LAYER));
		this.parent.add(this.mesh);
		this.sync();
	}

	// 位置写在装着它的那一层的坐标里:整颗球怎么转、怎么放大都不必重写
	sync(){
		const b = this.buffer.array, top = this.parent;
		top.updateWorldMatrix(true, true);
		M.copy(top.matrixWorld).invert();
		const k = top.matrixWorld.getMaxScaleOnAxis() || 1;
		let moved = false;
		this.items.forEach((s, i)=>{
			V.setFromMatrixPosition(s.matrixWorld).applyMatrix4(M);
			const up = s.parent ? s.parent.matrixWorld.getMaxScaleOnAxis() / k : 1, row = [V.x, V.y, V.z, shown(s, top) ? s.material.opacity : 0, s.scale.x * up, s.scale.y * up, s.center.x, s.center.y];
			for(let j = 0; j < 8; j += 1){ const v = Math.fround(row[j]); if(Math.abs(b[i * STRIDE + j] - v) > 1e-5){ b[i * STRIDE + j] = v; moved = true; } }
		});
		if(moved){ this.buffer.needsUpdate = true; }
	}

	drop(){
		this.items.forEach((s, i)=>{ s.layers.mask = this.masks[i]; });
		this.items = [];
		if(this.mesh){ if(this.mesh.parent){ this.mesh.parent.remove(this.mesh); } this.mesh.geometry.dispose(); this.mesh.material.dispose(); this.map.dispose(); this.mesh = null; }
	}
}
