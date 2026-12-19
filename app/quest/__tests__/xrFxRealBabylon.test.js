// 天文馆的声光反馈(捏合闪光 / 指尖星尘 / 防晕暗角)在真 Babylon 7.54.3 NullEngine 上实建实跑:
// 用到的 Babylon 接口都在、坐标按 ui 节点的本地米算(人节点转过、放大过也对得上手)
import path from 'path';

let B;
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
	babylonFx = require('../xr/babylonXR').babylonFx;
});
afterAll(()=>{ HTMLCanvasElement.prototype.getContext = origGetContext; });

function world(S = 1){
	const scene = new B.Scene(new B.NullEngine());
	const rig = new B.TransformNode('rig', scene);
	rig.position.set(3, 0, -2);
	rig.rotationQuaternion = B.Quaternion.RotationAxis(B.Axis.Y, Math.PI / 3);
	const ui = new B.TransformNode('ui', scene);
	ui.parent = rig;
	ui.scaling.set(S, S, S);
	const camera = new B.FreeCamera('xr', new B.Vector3(0, 1.6 * S, 0), scene);
	camera.parent = rig;
	// 一只手:食指尖 / 拇指尖两个关节网格,挂在 ui 下(本地坐标 = 米)
	const joint = (n, x, y, z)=>{ const m = B.MeshBuilder.CreateSphere(n, { diameter: 0.01 }, scene); m.parent = ui; m.position.set(x, y, z); return m; };
	const tip = joint('tip', 0.1, 1.3, 0.4);
	const thumb = joint('thumb', 0.12, 1.28, 0.38);
	const hand = { getJointMesh: (n)=>(n === 'index-finger-tip' ? tip : n === 'thumb-tip' ? thumb : null) };
	return { scene, rig, ui, camera, tip, hand };
}

test('三样都建得出来;捏合闪光亮在两指尖中间(人节点转过、放大过也在手上),扩开淡掉后灭', ()=>{
	const w = world(2);
	const fx = babylonFx(B, w.scene, w.ui, w.camera);
	const flash = w.scene.getMeshByName('quest-xr-flash-right');
	expect(flash).toBeTruthy();
	expect(w.scene.particleSystems.length).toBe(2);
	expect(w.scene.getMeshByName('quest-xr-vignette').parent).toBe(w.camera);
	fx.flash('right', w.hand);
	fx.step(1 / 72, ()=>null, 2, 0, true);
	expect(flash.isEnabled()).toBe(true);
	// 两指尖中点的世界位置(公告板网格的真实落点,不靠全局的 BillboardUseParentOrientation)
	B.TransformNode.BillboardUseParentOrientation = false;
	const mid = B.Vector3.TransformCoordinates(new B.Vector3(0.11, 1.29, 0.39), w.ui.getWorldMatrix());
	flash.computeWorldMatrix(true);   // 出图时才算;测试里没出图,手动算一次
	const at = flash.getAbsolutePosition();
	expect(at.x).toBeCloseTo(mid.x, 4);
	expect(at.y).toBeCloseTo(mid.y, 4);
	expect(at.z).toBeCloseTo(mid.z, 4);
	expect(flash.scaling.x).toBeGreaterThan(2);   // 人放大 2 倍:闪光跟着放大
	expect(flash.material.alpha).toBeGreaterThan(0);
	for(let i = 0; i < 30; i += 1){ fx.step(1 / 72, ()=>null, 2, 0, true); }
	expect(flash.isEnabled()).toBe(false);
	fx.dispose();
	expect(w.scene.particleSystems.length).toBe(0);
	expect(w.scene.getMeshByName('quest-xr-flash-right')).toBe(null);
});

test('指尖星尘:手不动不撒,挥起来才撒;发射点 = 指尖的世界位置(人节点转过、放大 S 倍也对);粒子大小随 S', ()=>{
	const S = 200;
	const w = world(S);
	const fx = babylonFx(B, w.scene, w.ui, w.camera);
	const ps = w.scene.particleSystems.find((p)=>p.name === 'quest-xr-dust-right');
	const handOf = (h)=>(h === 'right' ? w.hand : null);
	for(let i = 0; i < 10; i += 1){ fx.step(1 / 72, handOf, S, 0, false); }
	expect(ps.emitRate).toBe(0);
	for(let i = 0; i < 20; i += 1){ w.tip.position.x += 1.5 / 72; fx.step(1 / 72, handOf, S, 0, false); }
	expect(ps.emitRate).toBeGreaterThan(0);
	const want = B.Vector3.TransformCoordinates(w.tip.position, w.ui.getWorldMatrix());
	expect(ps.emitter.x).toBeCloseTo(want.x, 3);
	expect(ps.emitter.z).toBeCloseTo(want.z, 3);
	expect(w.tip.getAbsolutePosition().x).toBeCloseTo(want.x, 3);
	expect(ps.maxSize).toBeCloseTo(0.008 * S, 9);
	fx.dispose();
});

test('防晕暗角:站在地面、天空转得快才出,眼前 0.3 米(相机本地按人的缩放);从外面看不出', ()=>{
	const w = world(1);
	const fx = babylonFx(B, w.scene, w.ui, w.camera);
	const vig = w.scene.getMeshByName('quest-xr-vignette');
	for(let i = 0; i < 30; i += 1){ fx.step(1 / 72, ()=>null, 1, 2, false); }
	expect(vig.isEnabled()).toBe(false);
	for(let i = 0; i < 30; i += 1){ fx.step(1 / 72, ()=>null, 1, 2, true); }
	expect(vig.isEnabled()).toBe(true);
	expect(vig.material.alpha).toBeGreaterThan(0.5);
	expect(vig.position.z).toBeCloseTo(0.3, 9);
	expect(vig.renderingGroupId).toBe(6);
	for(let i = 0; i < 200; i += 1){ fx.step(1 / 72, ()=>null, 1, 0, true); }
	expect(vig.isEnabled()).toBe(false);
	fx.dispose();
});
