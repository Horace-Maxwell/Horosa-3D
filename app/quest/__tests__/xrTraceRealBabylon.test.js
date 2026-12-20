// 描二十八宿的画面、摘星的小球在真 Babylon 7.54.3 NullEngine 上实建实跑:用到的接口都在、换星宿 / 重摆 / 收起不报错
import path from 'path';

let B;
let babylonTraceView;
let babylonFx;
let origGetContext;
const noop = ()=>{};
const fakeCtx = ()=>new Proxy({ measureText: (t)=>({ width: `${t}`.length * 30 }), canvas: { width: 256, height: 256 } }, {
	get: (o, k)=>(k in o ? o[k] : ()=>({ addColorStop: noop })),
	set: (o, k, v)=>{ o[k] = v; return true; },
});
beforeAll(()=>{
	origGetContext = HTMLCanvasElement.prototype.getContext;
	HTMLCanvasElement.prototype.getContext = fakeCtx;
	// eslint-disable-next-line global-require
	B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
	// eslint-disable-next-line global-require
	babylonTraceView = require('../xr/traceView').babylonTraceView;
	// eslint-disable-next-line global-require
	babylonFx = require('../xr/babylonXR').babylonFx;
});
afterAll(()=>{ HTMLCanvasElement.prototype.getContext = origGetContext; });

const fig = (name, n)=>({ name, stars: Array.from({ length: n }, ()=>({})), lines: Array.from({ length: n - 1 }, (_, i)=>[i, i + 1]) });
const posOf = (n, alt = 10)=>Array.from({ length: n }, (_, i)=>({ x: 700, y: i * 20, z: i * 30, alt }));

test('一宿的星点与连线:连过的金线、没连的淡影;换一宿、星挪了重摆;地平线下的藏起来;收起 / 释放', ()=>{
	const scene = new B.Scene(new B.NullEngine());
	const v = babylonTraceView(B, scene);
	const f = fig('角宿', 4);
	v.show(f, posOf(4), 1, { drawn: new Set([0]), current: 1, next: 2, hover: null, celebrate: 0, hideBelow: true, t: 0.3 });
	const dots = scene.meshes.filter((m)=>m.name.startsWith('quest-xr-trace-dot'));
	const lines = scene.meshes.filter((m)=>m.name.startsWith('quest-xr-trace-line'));
	expect(dots.filter((d)=>d.isEnabled()).length).toBe(4);
	expect(lines.length).toBe(3);
	expect(lines[0].material.name).toBe('quest-xr-trace-line');
	expect(lines[1].material.name).toBe('quest-xr-trace-guide');
	expect(dots.every((d)=>d.renderingGroupId === 3)).toBe(true);
	// 星挪了:同一根管子重摆(不新建)
	const moved = posOf(4).map((p)=>({ ...p, x: 690 }));
	v.show(f, moved, 2, { drawn: new Set([0, 1]), current: 2, next: 3, celebrate: 0, hideBelow: true, t: 0.4 });
	expect(scene.meshes.filter((m)=>m.name.startsWith('quest-xr-trace-line')).length).toBe(3);
	lines[0].computeWorldMatrix(true);
	expect(lines[0].getBoundingInfo().boundingBox.maximumWorld.x).toBeLessThan(692);
	// 一颗在地平线下:它与连着它的线都藏起来
	const low = moved.map((p, i)=>(i === 3 ? { ...p, alt: -5 } : p));
	v.show(f, low, 3, { drawn: new Set(), current: null, next: 0, celebrate: 0, hideBelow: true, t: 0 });
	expect(dots[3].isEnabled()).toBe(false);
	expect(lines[2].isEnabled()).toBe(false);
	// 描完的余辉
	v.show(f, moved, 4, { drawn: new Set([0, 1, 2]), current: 3, next: null, celebrate: 0.5, hideBelow: false, t: 1 });
	expect(lines[0].material.name).toBe('quest-xr-trace-done');
	// 换一宿(两颗星):多出来的星点与线收起
	v.show(fig('亢宿', 2), posOf(2), 5, { drawn: new Set(), current: null, next: 0, celebrate: 0, hideBelow: false, t: 0 });
	expect(dots.filter((d)=>d.isEnabled()).length).toBe(2);
	expect(lines.filter((l)=>l.isEnabled()).length).toBe(1);
	v.band({ x: 700, y: 0, z: 0 }, { x: 700, y: 50, z: 0 });
	const band = scene.meshes.find((m)=>m.name === 'quest-xr-trace-band');
	expect(band.isEnabled()).toBe(true);
	v.band({ x: 700, y: 0, z: 0 }, { x: 700, y: 60, z: 0 });
	expect(scene.meshes.filter((m)=>m.name === 'quest-xr-trace-band').length).toBe(1);
	v.band(null, null);
	expect(band.isEnabled()).toBe(false);
	v.hide();
	expect(scene.meshes.filter((m)=>m.name.startsWith('quest-xr-trace') && m.isEnabled()).length).toBe(0);
	v.dispose();
	expect(scene.meshes.filter((m)=>m.name.startsWith('quest-xr-trace')).length).toBe(0);
	scene.dispose();
});

test('摘星的小球:按人的缩放定大小、收起;捏合点 = 拇指尖与食指尖中点换到世界坐标', ()=>{
	const scene = new B.Scene(new B.NullEngine());
	const rig = new B.TransformNode('rig', scene);
	rig.position.set(3, 0, -2);
	const ui = new B.TransformNode('ui', scene);
	ui.parent = rig;
	ui.scaling.set(2, 2, 2);
	const joint = (n, x, y, z)=>{ const m = B.MeshBuilder.CreateSphere(n, { diameter: 0.01 }, scene); m.parent = ui; m.position.set(x, y, z); return m; };
	const tip = joint('tip', 0.1, 1.3, 0.4);
	const thumb = joint('thumb', 0.12, 1.28, 0.38);
	const hand = { getJointMesh: (n)=>(n === 'index-finger-tip' ? tip : n === 'thumb-tip' ? thumb : null) };
	const fx = babylonFx(B, scene, ui, { getDirection: ()=>new B.Vector3(0, 0, 1), globalPosition: new B.Vector3(0, 1.6, 0) });
	const p = fx.pinchPoint(hand);
	expect(p.x).toBeCloseTo(3 + 0.11 * 2, 6);
	expect(p.y).toBeCloseTo(1.29 * 2, 6);
	expect(p.z).toBeCloseTo(-2 + 0.39 * 2, 6);
	fx.orb('right', p, 2, 1);
	const lit = scene.meshes.filter((m)=>m.isEnabled() && m.metadata && m.metadata.questXR && m.name.includes('orb'));
	expect(lit.length).toBeGreaterThan(0);
	expect(lit[0].scaling.x).toBeCloseTo(0.026 * 2, 6);
	fx.orb('right', null, 2, 1);
	expect(scene.meshes.filter((m)=>m.isEnabled() && m.name.includes('orb')).length).toBe(0);
	fx.orb('left', null, 2, 1);   // 没建过的收起:什么都不做
	expect(fx.pinchPoint(null)).toBe(null);
	fx.dispose();
	scene.dispose();
});

test('摘在手上的照天上的样子:复制那颗球(共用材质)、缩到手上大小、放回就丢掉、天上那颗换了就重做;暗星给颜色画小球;释放不动天上那颗', ()=>{
	const scene = new B.Scene(new B.NullEngine());
	const ui = new B.TransformNode('ui', scene);
	const moon = B.MeshBuilder.CreateSphere('body-Moon', { diameter: 20 }, scene);
	moon.position.set(0, 300, 700);
	moon.material = new B.StandardMaterial('moon-mat', scene);
	const fx = babylonFx(B, scene, ui);
	const at = { x: 0.1, y: 1.2, z: 0.4 };
	expect(fx.figure('right', 'b:Moon', ()=>({ mesh: moon }), at, 2, 0.1)).toBe(true);
	const held = scene.meshes.find((m)=>m.name === 'quest-xr-held-right');
	expect(held).toBeTruthy();
	expect(held.isEnabled()).toBe(true);
	expect(held.material).toBe(moon.material);
	expect(held.position.y).toBeCloseTo(1.2, 6);
	held.computeWorldMatrix(true);
	expect(Math.abs(held.getBoundingInfo().boundingSphere.radiusWorld / (0.035 * 2) - 1)).toBeLessThan(0.06);   // 半径约 3.5 厘米 × 人的缩放(自转了一点,包围盒略大)
	expect(held.metadata.questXR).toBe(true);
	fx.figure('right', null, null, null, 2, 0);
	expect(held.isDisposed()).toBe(true);   // 放回就丢掉复制品(下回重做,不与重载后释放掉的材质共用)
	expect(moon.isDisposed()).toBe(false);
	expect(scene.materials.includes(moon.material)).toBe(true);
	// 拿着时天上那颗被重载换掉(换时间 / 换盘):按新的那颗重做,不再用旧的复制品
	const moon2 = B.MeshBuilder.CreateSphere('body-Moon', { diameter: 20 }, scene);
	moon2.material = new B.StandardMaterial('moon-mat-2', scene);
	let src = moon;
	fx.figure('right', 'b:Moon', ()=>({ mesh: src }), at, 1, 0);
	const h1 = scene.meshes.find((m)=>m.name === 'quest-xr-held-right' && !m.isDisposed());
	moon.dispose(false, true);
	src = moon2;
	fx.figure('right', 'b:Moon', ()=>({ mesh: src }), at, 1, 0);
	expect(h1.isDisposed()).toBe(true);
	const h2 = scene.meshes.find((m)=>m.name === 'quest-xr-held-right' && !m.isDisposed());
	expect(h2.material).toBe(moon2.material);
	fx.figure('right', null, null, null, 1, 0);
	// 暗星:没有球可复制,给颜色,调用方画同色小球
	expect(fx.figure('left', 's:123', ()=>({ color: { r: 0.6, g: 0.7, b: 1 }, mag: 4.2 }), at, 1, 0)).toBe(false);
	expect(fx.figureColor('left')).toEqual({ tint: { r: 0.6, g: 0.7, b: 1 }, mag: 4.2 });
	fx.orb('left', at, 1, 1, { r: 0.6, g: 0.7, b: 1 }, 4.2);
	const orb = scene.meshes.find((m)=>m.name === 'quest-xr-orb-left');
	expect(orb.material.emissiveColor.b).toBeCloseTo(1, 6);
	fx.dispose();
	expect(scene.meshes.includes(held)).toBe(false);
	expect(moon2.isDisposed()).toBe(false);
	expect(scene.materials.includes(moon2.material)).toBe(true);
	scene.dispose();
});
