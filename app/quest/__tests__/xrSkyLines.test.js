// 沉浸里天文馆的线换成有宽度的带子、星点放大(skyLines):
//   几何 —— 带子贴着天球、垂直于线段,宽度按视角(远近一样粗);径向线不退化成零宽;
//   真 Babylon 7.54.3 NullEngine 实跑 —— 装上即给现有线挂带子、源线藏起;源线重投影后带子跟着重算;
//   新建的线下一帧收;引线这类沉浸自己的线不收;源线释放时带子一起走;拆下后源线与星点复原。
import path from 'path';
import { buildRibbon, ribbonSegment, installSkyLines, LINE_WIDTH_DEG, STAR_POINT_PX } from '../xr/skyLines';

const deg = (r)=>r * 180 / Math.PI;
const vlen = (x, y, z)=>Math.hypot(x, y, z);

describe('带子几何', ()=>{
	test('一段弧上的线:四个顶点、侧向垂直于线段与径向、全宽 = 视角 × 到球心的距离', ()=>{
		const R = 780;
		const a = 0.2;
		const p0 = [R, 0, 0];
		const p1 = [R * Math.cos(a), R * Math.sin(a), 0];
		const r = buildRibbon([...p0, ...p1], [0, 1], 0.1);
		expect(r.positions.length).toBe(12);
		expect(Array.from(r.indices)).toEqual([0, 1, 2, 2, 1, 3]);
		const s = Array.from(r.sides.slice(0, 3));
		const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 0];
		const d = [p1[0] - p0[0], p1[1] - p0[1], 0];
		expect(s[0] * d[0] + s[1] * d[1] + s[2] * d[2]).toBeCloseTo(0, 6);
		expect(s[0] * mid[0] + s[1] * mid[1] + s[2] * mid[2]).toBeCloseTo(0, 3);
		// 两侧各半宽:从球心看过去整条带子正好 0.1°
		const full = 2 * vlen(...s);
		expect(deg(2 * Math.atan(full / 2 / vlen(...mid)))).toBeCloseTo(0.1, 4);
		// 另一侧取反
		expect(Array.from(r.sides.slice(3, 6))).toEqual(s.map((v)=>-v));
	});
	test('离球心远一倍的线,带子也宽一倍(看上去一样粗)', ()=>{
		const w = (R)=>{
			const out = new Float32Array(12);
			const sides = new Float32Array(12);
			ribbonSegment([R, 0, 0, R, R * 0.01, 0], 0, 1, LINE_WIDTH_DEG / 2 * Math.PI / 180, out, sides, 0);
			return vlen(sides[0], sides[1], sides[2]);
		};
		expect(w(1600) / w(800)).toBeCloseTo(2, 3);
	});
	test('径向线(从球心看是一个点)不退化:侧向取线段 × 竖直;竖直的径向线(天顶方向)取 × 东西向', ()=>{
		[[0, 0, 800, 0, 0, 700], [0, 700, 0, 0, 800, 0]].forEach((p)=>{
			const r = buildRibbon(p, [0, 1]);
			expect(vlen(r.sides[0], r.sides[1], r.sides[2])).toBeGreaterThan(0);
			expect(Array.from(r.sides).every(Number.isFinite)).toBe(true);
		});
	});
	test('段数不变时原地重算(播放时逐帧重投影不逐帧分配);段数变了另分配', ()=>{
		const a = buildRibbon([780, 0, 0, 770, 100, 0], [0, 1]);
		const b = buildRibbon([0, 780, 0, 0, 770, 100], [0, 1], LINE_WIDTH_DEG, a);
		expect(b.positions).toBe(a.positions);
		expect(b.sides).toBe(a.sides);
		expect(b.indices).toBe(a.indices);
		expect(Math.round(b.positions[1])).toBe(780);
		const c = buildRibbon([0, 0, 1, 0, 1, 1, 1, 1, 1], [0, 1, 1, 2], LINE_WIDTH_DEG, b);
		expect(c.positions).not.toBe(b.positions);
		expect(c.positions.length).toBe(24);
	});
	test('多段线:每段四个顶点、六个索引;顶点多时换 32 位索引', ()=>{
		const r = buildRibbon([0, 0, 1, 0, 1, 1, 1, 1, 1], [0, 1, 1, 2]);
		expect(r.positions.length).toBe(24);
		expect(r.indices).toBeInstanceOf(Uint16Array);
		expect(Array.from(r.indices.slice(6))).toEqual([4, 5, 6, 6, 5, 7]);
		const many = 20000;
		const idx = [];
		for(let i = 0; i < many; i++){ idx.push(0, 1); }
		expect(buildRibbon([1, 0, 0, 0, 1, 0], idx).indices).toBeInstanceOf(Uint32Array);
	});
});

describe('真 Babylon 场景', ()=>{
	let B;
	beforeAll(()=>{
		// eslint-disable-next-line global-require
		B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
	});
	const world = ()=>{
		const scene = new B.Scene(new B.NullEngine());
		new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
		const group = new B.TransformNode('constellation-layer', scene);
		const line = B.MeshBuilder.CreateLines('constellation-ori', { points: [new B.Vector3(780, 0, 0), new B.Vector3(770, 100, 0), new B.Vector3(760, 150, 30)], updatable: true }, scene);
		line.parent = group;
		line.color = new B.Color3(0.5, 0.62, 0.85);
		line.alpha = 0.35;
		return { scene, group, line };
	};
	const ribbonOf = (scene, src)=>scene.meshes.find((m)=>m.metadata && m.metadata.questSkyLine && m.parent === src);
	const frame = (scene)=>scene.onBeforeRenderObservable.notifyObservers(scene);

	test('装上:现有的线挂上带子(子网格,随它显隐)、源线藏起;颜色、透明度照抄', ()=>{
		const { scene, group, line } = world();
		const sky = installSkyLines(B, scene);
		expect(sky.count).toBe(1);
		expect(line.layerMask).toBe(0);         // 源线藏起(哪台相机都不画)
		expect(line.isVisible).toBe(true);      // 不动 isVisible —— 那是宿主的
		frame(scene);
		const rib = ribbonOf(scene, line);
		expect(rib).toBeTruthy();
		expect(rib.getTotalVertices()).toBe(8);   // 两段 × 四个顶点
		expect(rib.getVerticesData('side').length).toBe(24);
		group.setEnabled(false);
		expect(rib.isEnabled()).toBe(false);   // 图层关掉:带子跟着不见
		sky.dispose();
	});

	test('源线重投影(CreateLines 复用实例)→ 带子下一帧跟着重算', ()=>{
		const { scene, line } = world();
		const sky = installSkyLines(B, scene);
		frame(scene);
		const rib = ribbonOf(scene, line);
		const before = Array.from(rib.getVerticesData(B.VertexBuffer.PositionKind).slice(0, 3));
		B.MeshBuilder.CreateLines(line.name, { points: [new B.Vector3(0, 780, 0), new B.Vector3(0, 770, 100), new B.Vector3(30, 760, 150)], instance: line });
		frame(scene);
		const after = Array.from(rib.getVerticesData(B.VertexBuffer.PositionKind).slice(0, 3));
		expect(after).not.toEqual(before);
		expect(after.map((v)=>Math.round(v))).toEqual([0, 780, 0]);
		sky.dispose();
	});

	test('之后新建的线下一帧收;沉浸自己的线(元数据带 questXR,建好后才写)不收;源线释放时带子一起走', async ()=>{
		const { scene, line } = world();
		const sky = installSkyLines(B, scene);
		const late = B.MeshBuilder.CreateLines('grid-ecliptic', { points: [new B.Vector3(0, 0, 760), new B.Vector3(100, 0, 750)], updatable: true }, scene);
		late.parent = line.parent;
		const leader = B.MeshBuilder.CreateLines('quest-xr-leader', { points: [new B.Vector3(0, 0, 0), new B.Vector3(0, 0, 1)], updatable: true }, scene);
		leader.metadata = { questXR: true };
		await new Promise((r)=>setTimeout(r, 0));   // Babylon 的「新网格」通知在建好之后才到
		frame(scene);
		expect(sky.count).toBe(2);
		expect(late.layerMask).toBe(0);
		expect(leader.layerMask).not.toBe(0);
		late.dispose();
		expect(sky.count).toBe(1);
		expect(scene.meshes.filter((m)=>m.metadata && m.metadata.questSkyLine).length).toBe(1);
		sky.dispose();
	});

	test('网格随视场淡出(源线 alpha 变):带子的透明度每帧跟上;星点放大,拆下后复原', ()=>{
		const { scene, line } = world();
		const stars = { material: { pointSize: 1.22 } };
		const sky = installSkyLines(B, scene, { getStarMesh: ()=>stars });
		frame(scene);
		expect(stars.material.pointSize).toBe(STAR_POINT_PX);
		const rib = ribbonOf(scene, line);
		const alphaOf = ()=>rib.material._floats.alpha;
		expect(alphaOf()).toBeCloseTo(0.35, 6);
		line.alpha = 0.1;
		frame(scene);
		expect(alphaOf()).toBeCloseTo(0.1, 6);
		const maskWas = 0x0FFFFFFF;
		sky.dispose();
		expect(line.layerMask).toBe(maskWas);
		expect(Object.prototype.hasOwnProperty.call(line, 'updateVerticesData')).toBe(false);
		expect(scene.meshes.some((m)=>m.metadata && m.metadata.questSkyLine)).toBe(false);
		expect(stars.material.pointSize).toBe(1.22);
	});

	test('宿主每帧按「在不在地平以下」改源线的 isVisible(天极十字线):不被我们顶掉,带子跟着藏 / 露', ()=>{
		const { scene, line } = world();
		const sky = installSkyLines(B, scene);
		frame(scene);
		const rib = ribbonOf(scene, line);
		expect(rib.isVisible).toBe(true);
		line.isVisible = false;   // 宿主:天极沉到地平以下、开着地面
		frame(scene);
		expect(rib.isVisible).toBe(false);
		expect(line.layerMask).toBe(0);
		line.isVisible = true;
		frame(scene);
		expect(rib.isVisible).toBe(true);
		sky.dispose();
	});

	test('天极十字线:带子带上源线的天极标记 —— 宿主按标记开关黄极 / 银极时,带子不被当成天赤极', ()=>{
		const scene = new B.Scene(new B.NullEngine());
		new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
		const group = new B.TransformNode('pole-layer', scene);
		const cross = B.MeshBuilder.CreateLines('pole-cross', { points: [new B.Vector3(0, 780, 10), new B.Vector3(0, 780, -10)], updatable: true }, scene);
		cross.parent = group;
		cross.metadata = { poleId: 'ecliptic-pole-north' };
		const named = B.MeshBuilder.CreateLines('galactic-pole-cross', { points: [new B.Vector3(10, 780, 0), new B.Vector3(-10, 780, 0)], updatable: true }, scene);
		named.parent = group;
		const sky = installSkyLines(B, scene);
		frame(scene);
		// 照宿主 applyLayerVisibility 的天极分支:按 poleId(没有就按名字)分三类
		const layers = { celestialPoles: false, eclipticPoles: true, galacticPoles: true };
		group.getChildMeshes().forEach((m)=>{
			const tag = (m.metadata && m.metadata.poleId) || m.name || '';
			const on = tag.indexOf('ecliptic-pole') >= 0 ? layers.eclipticPoles : (tag.indexOf('galactic-pole') >= 0 ? layers.galacticPoles : layers.celestialPoles);
			m.setEnabled(!!on);
		});
		expect(ribbonOf(scene, cross).isEnabled()).toBe(true);
		expect(ribbonOf(scene, named).isEnabled()).toBe(true);
		sky.dispose();
	});

	test('不归我们管的新线(带顶点色)、装上时已收的线(晚到的新网格通知)第一帧后都不再反复查', async ()=>{
		const { scene } = world();
		const sky = installSkyLines(B, scene);
		const colored = B.MeshBuilder.CreateLines('c', { points: [new B.Vector3(0, 0, 760), new B.Vector3(100, 0, 750)], colors: [new B.Color4(1, 0, 0, 1), new B.Color4(0, 1, 0, 1)] }, scene);
		await new Promise((r)=>setTimeout(r, 0));
		frame(scene);
		expect(colored.layerMask).not.toBe(0);
		expect(sky.pendingCount).toBe(0);
		sky.dispose();
	});

	test('没有 Babylon:不装(照旧细线)', ()=>{
		expect(installSkyLines(null, {})).toBeNull();
	});
});
