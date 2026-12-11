// 天文馆放大镜的投影是方的(真 Babylon 实跑):镜面贴图是方的,而相机默认按当时绑着的画面取宽高比 ——
// 头显上取到的是平面画布(708×508 ≈ 1.39),镜里天空左右被压扁。lensSquare 按镜头视场钉一个 1:1 的投影
import path from 'path';

let B;
let lensSquare;
beforeAll(()=>{
	// eslint-disable-next-line global-require
	B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
	// eslint-disable-next-line global-require
	lensSquare = require('../xr/babylonXR').lensSquare;
});

test('画布宽高比 1.39 时镜头投影仍是方的;视场一变跟着重算', ()=>{
	const engine = new B.NullEngine({ renderWidth: 708, renderHeight: 508 });
	const scene = new B.Scene(engine);
	const cam = new B.TargetCamera('quest-xr-lens-cam', new B.Vector3(0, 0, 0), scene);
	cam.minZ = 0.05; cam.maxZ = 5000;
	cam.fov = 0.2;
	const before = cam.getProjectionMatrix(true).m;
	expect(before[5] / before[0]).toBeCloseTo(708 / 508, 2);   // 没钉:按画布压扁
	const lens = { cam };
	expect(lensSquare(B, scene, lens)).toBe(true);
	let m = cam.getProjectionMatrix(true).m;
	expect(m[5] / m[0]).toBeCloseTo(1, 6);
	expect(m[5]).toBeCloseTo(1 / Math.tan(0.1), 6);
	cam.fov = 0.05;
	lensSquare(B, scene, lens);
	m = cam.getProjectionMatrix(true).m;
	expect(m[5] / m[0]).toBeCloseTo(1, 6);
	expect(m[5]).toBeCloseTo(1 / Math.tan(0.025), 4);
	// 与 Babylon 自己按 1:1 算出来的一致(深度那几项也对)
	const ref = new B.Matrix();
	B.Matrix.PerspectiveFovLHToRef(0.05, 1, 0.05, 5000, ref, true, engine.isNDCHalfZRange);
	ref.m.forEach((v, i)=>expect(m[i]).toBeCloseTo(v, 4));
});

test('没有能钉投影的相机:什么都不做', ()=>{
	expect(lensSquare(B, null, null)).toBe(false);
	expect(lensSquare(B, null, { cam: {} })).toBe(false);
});
