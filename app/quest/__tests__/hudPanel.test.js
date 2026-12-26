// 信息卡与开着的「菜单」:手指着卡片时它停住不动,但压着面板时照样让开;正在卡上拖高度曲线时哪儿也不去。画的是真的那一套(three/hud.js)
import * as THREE from 'three';
import { createHud } from '../xr/three/hud';
import { layoutCard, CARD_M } from '../xr/holo';
import { onPanel } from '../xr/hudLayout';
import { PANEL_M, PANEL_POSE, panelPose } from '../xr/xrPanel';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});
let was;
beforeAll(()=>{ was = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = ()=>new Proxy({}, { get: ()=>()=>({ width: 10, addColorStop(){} }), set: ()=>true }); });
afterAll(()=>{ HTMLCanvasElement.prototype.getContext = was; });

const HEAD = { x: 0, y: 1.6, z: 0 }, star = (deg, side = 0)=>({ x: 40 * Math.sin(side), y: 1.6 + 40 * Math.tan(deg * Math.PI / 180), z: -40 * Math.cos(side) });
function world(){
	const card = { title: 'Jupiter', rows: Array.from({ length: 12 }, (_, i)=>[`r${i}`, 'x']), actions: { lock: 'Lock' } };
	const at = { star: star(-4), sliding: false };
	const ins = { tag: null, card, layout: layoutCard(card), selected: { key: 'a' }, selectedPosition: ()=>at.star, hover: null, hoverPosition: ()=>null, locked: false, cardHover: null, pressed: null, dirty: { tag: false, card: true }, get sliding(){ return at.sliding; } };
	const hud = createHud({ overlay: new THREE.Group(), ins, aniso: 1 }), p = panelPose(HEAD, 0, PANEL_POSE), panel = new THREE.Object3D();
	panel.position.set(p.x, p.y, p.z);
	const step = (aimed, open)=>{ hud.update({ h: HEAD, aimOrigin: ()=>({ x: 0.2, y: 1.2, z: -0.2 }), aimed, panel: open ? panel : null }); return hud.card.position.toArray(); };
	const covers = ()=>onPanel(HEAD, hud.card.position, hud.card.scale.x * CARD_M.width, hud.card.scale.y * CARD_M.height, { center: panel.position, width: PANEL_M.width, height: PANEL_M.height });
	const frame = ({ held = null, panel: open = false, gaze = { x: 0, y: 0, z: -1 } } = {})=>{ hud.update({ h: HEAD, aimOrigin: ()=>({ x: 0.2, y: 1.2, z: -0.2 }), aimed: false, panel: open ? panel : null, dt: 1 / 72, gaze, held }); return hud.card.position.toArray(); };
	return { at, step, covers, frame, hud, leader: ()=>hud.leader.visible };
}
test('闲着的手正对着卡片时打开面板:卡片让开;让开以后又停住,星挪了也不跟着跑', ()=>{
	const w = world(), low = w.step(false, false);
	w.at.star = star(-4, 0.2);
	expect(w.step(true, false)).toEqual(low);           // 指着就不动
	expect(w.covers()).toBe(true);                       // 这一摆法真的会压着面板,不然下面几句查不出什么
	const up = w.step(true, true);
	expect(up[1]).toBeGreaterThan(low[1]); expect(w.covers()).toBe(false);
	w.at.star = star(-4, 0.5);
	expect(w.step(true, true)).toEqual(up);
	expect(w.step(false, true)).not.toEqual(up);         // 手挪开了才跟过去
});
test('正在卡上的高度曲线上拖:压着面板也不动,松了手再让', ()=>{
	const w = world(), low = w.step(false, false);
	w.at.sliding = true; w.at.star = star(20, 1.2);
	expect(w.step(true, true)).toEqual(low);
	w.at.sliding = false;
	expect(w.step(true, true)).not.toEqual(low);
});
test('放着走时星一秒跑出去几十度:卡片停在原处、收起引线,慢下来再滑过去;重新居中后直接摆好', ()=>{
	const w = world(), run = (n, speed)=>{ let r = null; for(let i = 0; i < n; i += 1){ w.at.side = (w.at.side || 0) + speed / 72 / 57.3; w.at.star = star(20, w.at.side); r = w.frame(); } return r; };
	run(10, 0); const p = run(1, 0); run(40, 90); const q = run(40, 90);
	expect(w.leader()).toBe(false); expect(run(1, 90)).toEqual(q); expect(q).not.toEqual(p);
	run(90, 0); expect(w.leader()).toBe(true); expect(run(1, 0)).not.toEqual(q);
	const a = run(1, 0); w.at.star = star(20, w.at.side - 1); w.hud.recenter(); const b = w.frame(); expect(w.frame()).toEqual(b); expect(b).not.toEqual(a);
});
test('开着面板、手拿着星左右晃:卡片一帧挪不过五度', ()=>{
	const w = world(); let was = null, most = 0;
	for(let i = 0; i < 300; i += 1){ const x = -0.25 + 0.45 * i / 300, pos = { x, y: 1.25, z: -0.4 }; w.at.star = pos; const p = w.frame({ held: { pos, radius: 0.035, side: 'right' }, panel: true, gaze: { x: x * 1.5, y: -0.5, z: -0.8 } }), v = new THREE.Vector3(p[0], p[1] - 1.6, p[2]).normalize(); if(was){ most = Math.max(most, was.angleTo(v) * 57.3); } was = v; }
	expect(most).toBeLessThan(5);
});
test('月亮飞快地走着时打开「菜单」:停着的卡片照样让开面板', ()=>{
	const w = world(), run = (n, open)=>{ let r = null; for(let i = 0; i < n; i += 1){ w.at.side = (w.at.side || 0) + 40 / 72 / 57.3; w.at.star = star(8, w.at.side); r = w.frame({ panel: open }); } return r; };
	w.at.side = -0.6; run(40, false); run(90, true); expect(w.covers()).toBe(false);
});
test('凑近看手上那颗的卡片:卡片大小不变,字真的变大', ()=>{
	const w = world(), pos = { x: 0.15, y: 1.25, z: -0.4 }, held = { pos, radius: 0.035, side: 'right' }; w.at.star = pos;
	for(let i = 0; i < 160; i += 1){ w.frame({ held }); } const k = w.hud.card.scale.x, p = w.hud.card.position.toArray(), was = { ...HEAD };
	Object.assign(HEAD, { x: p[0] * 0.4, y: 1.6 + (p[1] - 1.6) * 0.4, z: p[2] * 0.4 }); try{ for(let i = 0; i < 60; i += 1){ w.frame({ held }); } expect(w.hud.card.scale.x).toBeCloseTo(k, 3); expect(w.hud.card.position.toArray()).toEqual(p); }finally{ Object.assign(HEAD, was); }
});
