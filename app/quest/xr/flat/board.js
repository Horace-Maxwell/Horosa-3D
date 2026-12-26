// 平面盘那块板:一张共用的画布画好一张盘就交给显卡,换过的几种留着(来回换不用重画);盘下一条按钮带。
import * as THREE from 'three';
import { toDisplayScript } from '../../../utils/scriptMode';
import { uiFont } from '../uiFont';
import { canvasPlane } from '../three/planes';
import { fitText } from '../xrPanel';
import { spotOf } from './unfold';

export const PX = 2048;
const PLATE = '#081018', ORDER = 8950;
const KEEP = 4;                          // 最多留几张贴图(一张约 21 兆,连同缩小的几级)
export const BAR_W = 1500, BAR_H = 190, BAR_M = { width: 0.93, height: 0.1178 };
const FONT = uiFont('"Inter", "SF Pro Text", "Noto Sans CJK SC", "PingFang SC", -apple-system');
const C = { plate: 'rgba(18, 16, 13, 0.88)', btn: 'rgba(255, 240, 210, 0.07)', line: 'rgba(216, 171, 82, 0.55)', gold: '#d8ab52', dark: '#15110a', text: '#f4ecdc', soft: '#c3b8a4', hot: 'rgba(216, 171, 82, 0.34)' };

const round = (g, x, y, w, h, r)=>{ g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };

/** 按钮带的版面:上面一行小字,下面一排按钮。items [{ id, label, active, strong }] → 各按钮的框(画布像素) */
export function layBar(items, widthOf){
	const pad = 20, gap = 16, h = 104, y = BAR_H - pad - h, need = items.map((x)=>widthOf(x.label) + 64), room = BAR_W - pad * 2 - gap * (items.length - 1), sum = need.reduce((a, b)=>a + b, 0);
	let x = pad;
	return items.map((it, i)=>{ const w = sum > room ? need[i] * room / sum : need[i] + (room - sum) / items.length, b = { ...it, x, y, w, h }; x += w + gap; return b; });
}
export const hitBar = (buttons, u, v)=>buttons.find((b)=>{ const x = u * BAR_W, y = (1 - v) * BAR_H; return x >= b.x - 8 && x <= b.x + b.w + 8 && y >= b.y - 10 && y <= b.y + b.h + 20; }) || null;

export function createBoard({ overlay, renderer, aniso = 1 }){
	const canvas = document.createElement('canvas');
	canvas.width = PX; canvas.height = PX;
	const made = new Map();                 // 编号 → { texture, bodies, ring, data, round, band }
	const corner = 0.03, shape = new THREE.Shape();
	{ const a = 0.5, r = corner; shape.moveTo(-a + r, -a); shape.lineTo(a - r, -a); shape.absarc(a - r, -a + r, r, -Math.PI / 2, 0, false); shape.lineTo(a, a - r); shape.absarc(a - r, a - r, r, 0, Math.PI / 2, false); shape.lineTo(-a + r, a); shape.absarc(-a + r, a - r, r, Math.PI / 2, Math.PI, false); shape.lineTo(-a, -a + r); shape.absarc(-a + r, -a + r, r, Math.PI, Math.PI * 1.5, false); }
	const square = new THREE.ShapeGeometry(shape, 8), disc = new THREE.CircleGeometry(0.5, 160), at = square.attributes.position, uv = square.attributes.uv;
	for(let i = 0; i < at.count; i += 1){ uv.setXY(i, at.getX(i) + 0.5, at.getY(i) + 0.5); }
	const blank = new THREE.DataTexture(new Uint8Array([8, 16, 24, 255]), 1, 1); blank.colorSpace = THREE.SRGBColorSpace; blank.needsUpdate = true;
	const sheet = (order)=>{ const m = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ map: blank, transparent: true, opacity: 0, depthTest: false, depthWrite: false })); m.renderOrder = order; m.frustumCulled = false; m.visible = false; overlay.add(m); return m; };
	const face = sheet(ORDER), gone = sheet(ORDER + 1);      // 换盘时旧的那张在上面淡掉
	let shown = null, words = { items: [], note: '' }, buttons = [], hover = null, busyLeft = 0;

	const bar = canvasPlane(BAR_W, BAR_H, BAR_M, (g)=>{
		g.clearRect(0, 0, BAR_W, BAR_H);
		round(g, 3, 3, BAR_W - 6, BAR_H - 6, 34); g.fillStyle = C.plate; g.fill(); g.lineWidth = 3; g.strokeStyle = C.line; g.stroke();
		g.textBaseline = 'middle'; g.textAlign = 'center';
		g.font = `500 34px ${FONT}`; g.fillStyle = C.soft;
		if(words.note){ g.fillText(fitText(g, toDisplayScript(words.note), BAR_W - 80), BAR_W / 2, 36); }
		const size = 44; g.font = `600 ${size}px ${FONT}`;
		buttons = layBar(words.items, (t)=>g.measureText(toDisplayScript(t)).width);
		buttons.forEach((b)=>{
			const hot = b.id === hover;
			round(g, b.x, b.y, b.w, b.h, 24);
			g.fillStyle = b.active ? C.gold : (hot ? C.hot : C.btn); g.fill();
			g.lineWidth = hot ? 5 : 2; g.strokeStyle = hot ? C.gold : C.line; g.stroke();
			g.fillStyle = b.active ? C.dark : C.text; g.font = `600 ${size}px ${FONT}`;
			g.fillText(fitText(g, toDisplayScript(b.label), b.w - 28), b.x + b.w / 2, b.y + b.h / 2 + 2);
		});
	}, aniso);
	if(bar){ bar.renderOrder = ORDER + 8; bar.visible = false; bar.userData.flat = true; overlay.add(bar); }

	const drop = (key)=>{ const x = made.get(key); if(!x){ return; } made.delete(key); if(face.material.map === x.texture){ face.material.map = blank; } if(gone.material.map === x.texture){ gone.material.map = blank; gone.visible = false; } x.texture.dispose(); };
	const m4 = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
	const hang = (mesh, b, p, size)=>{
		mesh.position.set(p.x, p.y, p.z);
		mesh.quaternion.setFromRotationMatrix(m4.makeBasis(X.set(b.right.x, b.right.y, b.right.z), Y.set(b.up.x, b.up.y, b.up.z), Z.set(b.out.x, b.out.y, b.out.z)));
		mesh.scale.setScalar(size); mesh.updateMatrixWorld();
	};
	return {
		bar, face,
		get shown(){ return shown; },
		has: (key)=>made.has(key), get: (key)=>made.get(key) || null,
		/** 画一张并交给显卡。job(canvas) 画、返回 { bodies, ring, data };rest() 让出一帧 */
		async make(key, job, { round: ringed, band, rest, live }){
			const g = canvas.getContext('2d');
			g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1; g.clearRect(0, 0, PX, PX);
			const got = await job(canvas);
			await rest();
			if(!live()){ return null; }
			g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'destination-over'; g.fillStyle = PLATE; g.fillRect(0, 0, PX, PX); g.restore();
			const texture = new THREE.CanvasTexture(canvas);
			texture.colorSpace = THREE.SRGBColorSpace; texture.anisotropy = Math.min(8, aniso); texture.generateMipmaps = true; texture.minFilter = THREE.LinearMipmapLinearFilter;
			if(renderer.initTexture){ renderer.initTexture(texture); }
			const x = { key, texture, bodies: got.bodies || {}, ring: got.ring || null, data: got.data, round: !!ringed, band };
			Array.from(made.keys()).filter((k)=>made.get(k) !== shown).slice(0, Math.max(0, made.size + 1 - KEEP)).forEach(drop);
			made.set(key, x);
			await rest();
			return x;
		},
		/** 摆上这一张(null = 空着) */
		show(x, fade = false){
			if(x === shown){ return; }
			if(fade && shown){ gone.geometry = face.geometry; gone.material.map = face.material.map; busyLeft = 1; gone.visible = true; }
			shown = x;
			face.geometry = x && x.round ? disc : square;
			face.material.map = x ? x.texture : blank;
		},
		/** 每帧:b 见 unfold 的 boardAt;alpha 盘面多浓,barAlpha 按钮带多浓 */
		step(b, alpha, barAlpha, dt){
			face.visible = alpha > 0.004 && !!shown; face.material.opacity = alpha;
			if(face.visible){ hang(face, b, b.P, b.width); }
			if(busyLeft > 0){ busyLeft = Math.max(0, busyLeft - dt / 0.18); gone.material.opacity = busyLeft * alpha; gone.visible = busyLeft > 0; hang(gone, b, b.P, b.width); } else { gone.visible = false; }
			if(bar){ bar.visible = barAlpha > 0.004; bar.material.opacity = barAlpha; if(bar.visible){ hang(bar, b, spotOf(b, 0.5, 1 + (0.03 + BAR_M.height / 2) / b.width), 1); } }
		},
		/** 按钮带上的字;变了才重画 */
		say(next){
			const key = JSON.stringify(next);
			if(key === words.key || !bar){ return; }
			words = { ...next, key };
			bar.userData.repaint();
		},
		barAt: (hitUv)=>(hitUv ? hitBar(buttons, hitUv.u, hitUv.v) : null),
		/** 某颗按钮的正中,按钮带自己的坐标(米) */
		button(id){ const b = buttons.find((x)=>x.id === id); return b ? { x: ((b.x + b.w / 2) / BAR_W - 0.5) * BAR_M.width, y: (0.5 - (b.y + b.h / 2) / BAR_H) * BAR_M.height } : null; },
		hoverAt(id){ if(id === hover || !bar){ return false; } hover = id; bar.userData.repaint(); return !!id; },
		clear(but = null){ Array.from(made.keys()).filter((k)=>k !== but).forEach(drop); if(!but){ shown = null; } },
		hide(){ face.visible = false; gone.visible = false; if(bar){ bar.visible = false; } },
		textures: ()=>made.size,
		dispose(){ Array.from(made.keys()).forEach(drop); [face, gone].forEach((m)=>{ overlay.remove(m); m.material.dispose(); }); square.dispose(); disc.dispose(); blank.dispose(); if(bar){ overlay.remove(bar); bar.geometry.dispose(); bar.material.map.dispose(); bar.material.dispose(); } canvas.width = 1; canvas.height = 1; },
	};
}
