// 头显里不能缩放视野拉近看字:天文馆的小字(星名、二十八宿区间、网格度数)按视角放大到看得清(真 Babylon NullEngine 实跑)。
import fs from 'fs';
import path from 'path';

let B;
let legibleLabels;
let restoreLabels;
let LABEL_MIN_DEG;
let LABEL_MAX_BOOST;
beforeAll(()=>{
	// eslint-disable-next-line global-require
	B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
	window.BABYLON = B;
	// eslint-disable-next-line global-require
	({ legibleLabels, restoreLabels, LABEL_MIN_DEG, LABEL_MAX_BOOST } = require('../xr/babylonXR'));
});

const deg = (h, d)=>Math.atan2(h, d) * 180 / Math.PI;
function label(scene, glyphH, dist, scale = 1){
	const m = B.MeshBuilder.CreatePlane('l', { width: 10, height: 5 }, scene);
	m.position.set(0, 0, dist);
	m.scaling.setAll(scale);
	m.labelGlyphHeight = glyphH;
	m.computeWorldMatrix(true);
	return m;
}

test('小于最小视角的字放大到正好够大;本来就够大的、没有字形高度的不动', ()=>{
	const scene = new B.Scene(new B.NullEngine());
	const small = label(scene, 5, 760);          // 约 0.38°
	const big = label(scene, 30, 760);           // 约 2.3°
	const plain = B.MeshBuilder.CreatePlane('p', { size: 1 }, scene);
	const base = new Map();
	const n = legibleLabels([small, big, plain], { x: 0, y: 0, z: 0 }, base);
	expect(n).toBe(1);
	expect(deg(5 * small.scaling.y, 760)).toBeCloseTo(LABEL_MIN_DEG, 3);
	expect(small.scaling.x).toBeCloseTo(small.scaling.y, 10);
	expect(big.scaling.y).toBe(1);
	expect(plain.scaling.y).toBe(1);
});

test('放大有上限(太小的字最多放大 LABEL_MAX_BOOST 倍,免得挤成一片)', ()=>{
	const scene = new B.Scene(new B.NullEngine());
	const tiny = label(scene, 1, 760);
	legibleLabels([tiny], { x: 0, y: 0, z: 0 }, new Map());
	expect(tiny.scaling.y).toBeCloseTo(LABEL_MAX_BOOST, 10);
});

test('按原缩放算、反复调用不越放越大;人走近了字够大就缩回原样;退出放回原缩放', ()=>{
	const scene = new B.Scene(new B.NullEngine());
	const m = label(scene, 5, 760, 1.2);
	const base = new Map();
	legibleLabels([m], { x: 0, y: 0, z: 0 }, base);
	const first = m.scaling.y;
	legibleLabels([m], { x: 0, y: 0, z: 0 }, base);
	expect(m.scaling.y).toBeCloseTo(first, 10);
	legibleLabels([m], { x: 0, y: 0, z: 700 }, base);   // 走到跟前:距离 60,不用放大
	expect(m.scaling.y).toBeCloseTo(1.2, 10);
	legibleLabels([m], { x: 0, y: 0, z: 0 }, base);
	restoreLabels(base);
	expect(m.scaling.y).toBeCloseTo(1.2, 10);
	expect(base.size).toBe(0);
});

test('眼睛位置还没有时不动;已释放的名牌跳过', ()=>{
	const scene = new B.Scene(new B.NullEngine());
	const m = label(scene, 5, 760);
	expect(legibleLabels([m], null, new Map())).toBe(0);
	expect(m.scaling.y).toBe(1);
	m.dispose();
	expect(()=>legibleLabels([m], { x: 0, y: 0, z: 0 }, new Map())).not.toThrow();
});

test('天文馆名牌带字形高度;沉浸帧循环定时重算、退出放回', ()=>{
	const stars = fs.readFileSync(path.join(__dirname, '../../components/planetarium/babylon/rendererStars.js'), 'utf8');
	expect(stars).toMatch(/plane\.labelGlyphHeight = planeH \* \(fontPx \/ baseH\);/);
	const xr = fs.readFileSync(path.join(__dirname, '../xr/babylonXR.js'), 'utf8');
	expect(xr).toMatch(/if\(\(relabel \|\| frames % LABEL_FRAMES === 1\) && headReady\(\)\)\{\n\t\t\t\trelabel = false;\n\t\t\t\tpruneLabelBase\(labelBase\);\n\t\t\t\tlegibleLabels\(scene\.meshes, eyeWorld\(\), labelBase, labelDeg\(labelSize\)\);/);
	expect(xr).toMatch(/restoreLabels\(labelBase\);\n\t\ttry\{ xr\.dispose\(\); \}/);
});

test('名牌大小按面板选的视角放大(四档);换小一档缩回去,不越放越大', ()=>{
	const { LABEL_SIZES, labelDeg } = require('../xr/labelPref');   // eslint-disable-line global-require
	const scene = new B.Scene(new B.NullEngine());
	const m = label(scene, 5, 760);   // 约 0.38°
	const base = new Map();
	LABEL_SIZES.forEach((x)=>{
		legibleLabels([m], { x: 0, y: 0, z: 0 }, base, labelDeg(x.key));
		expect(deg(5 * m.scaling.y, 760)).toBeCloseTo(x.deg, 2);   // 按比例放大(小角度近似)
	});
	legibleLabels([m], { x: 0, y: 0, z: 0 }, base, labelDeg('m'));
	expect(deg(5 * m.scaling.y, 760)).toBeCloseTo(1, 3);
	// 缺省档就是 LABEL_MIN_DEG;最小的刻度字(约 0.25°)也放得到超大档
	expect(labelDeg('nope')).toBe(LABEL_MIN_DEG);
	expect(0.25 * LABEL_MAX_BOOST).toBeGreaterThanOrEqual(labelDeg('xxl'));
});
