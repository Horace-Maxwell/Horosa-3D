// 沉浸里天文馆的线换成有宽度的带子、星点放大(skyLines):
//   几何 —— 带子贴着天球、垂直于线段,宽度按视角(远近一样粗);径向线不退化成零宽;
//   真 Babylon 7.54.3 NullEngine 实跑 —— 装上即给现有线挂带子、源线藏起;源线重投影后带子跟着重算;
//   新建的线下一帧收;引线这类沉浸自己的线不收;源线释放时带子一起走;拆下后源线与星点复原。
import path from 'path';
import { buildRibbon, ribbonSegment, installSkyLines, LINE_WIDTH_DEG, STAR_POINT_PX, BUNDLE_MIN } from '../xr/skyLines';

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

	test('关着的图层不重算不照抄(每帧省掉上千条线);开回来那一帧补上新位置与颜色', ()=>{
		const { scene, group, line } = world();
		const sky = installSkyLines(B, scene);
		frame(scene);
		const rib = ribbonOf(scene, line);
		const pos0 = Array.from(rib.getVerticesData(B.VertexBuffer.PositionKind).slice(0, 3));
		group.setEnabled(false);
		B.MeshBuilder.CreateLines('constellation-ori', { points: [new B.Vector3(0, 780, 0), new B.Vector3(0, 770, 100), new B.Vector3(30, 760, 150)], instance: line });
		line.color = new B.Color3(1, 0, 0);
		const setFloat = jest.spyOn(rib.material, 'setColor3');
		frame(scene);
		frame(scene);
		expect(Array.from(rib.getVerticesData(B.VertexBuffer.PositionKind).slice(0, 3))).toEqual(pos0);
		expect(setFloat).not.toHaveBeenCalled();
		group.setEnabled(true);
		frame(scene);
		expect(Array.from(rib.getVerticesData(B.VertexBuffer.PositionKind).slice(0, 3))).not.toEqual(pos0);
		expect(setFloat).toHaveBeenCalledTimes(1);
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

	describe('一组线多了合成一个网格(星官一层一千多条单段线:一条一个 = 每只眼一千多次绘制)', ()=>{
		const seg = (scene, group, i, color)=>{
			const a = i * 0.05;
			const m = B.MeshBuilder.CreateLines(`xg-${i}`, { points: [new B.Vector3(780 * Math.cos(a), 0, 780 * Math.sin(a)), new B.Vector3(780 * Math.cos(a + 0.02), 40, 780 * Math.sin(a + 0.02))], updatable: true }, scene);
			m.parent = group;
			m.color = color;
			m.alpha = 0.62;
			return m;
		};
		const bundleOf = (scene, group)=>scene.meshes.filter((m)=>m.metadata && m.metadata.bundle && m.parent === group);
		const perLine = (scene)=>scene.meshes.filter((m)=>m.metadata && m.metadata.questSkyLine && !m.metadata.bundle);
		const rgbaAt = (mesh, v)=>Array.from(mesh.getVerticesData('rgba').slice(v * 4, v * 4 + 4)).map((x)=>Number(x.toFixed(3)));

		test('够数的一组:一个网格、一次绘制,颜色透明度逐条带着;源线都藏起;拆掉全部复原', ()=>{
			const scene = new B.Scene(new B.NullEngine());
			new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
			const group = new B.TransformNode('asterism-xingguan-layer', scene);
			const red = new B.Color3(1, 0, 0);
			const blue = new B.Color3(0, 0, 1);
			const lines = Array.from({ length: 20 }, (_, i)=>seg(scene, group, i, i % 2 ? blue : red));
			const sky = installSkyLines(B, scene);
			frame(scene);
			expect(sky.bundleCount).toBe(1);
			const [mesh] = bundleOf(scene, group);
			expect(mesh).toBeTruthy();
			expect(perLine(scene)).toHaveLength(0);
			expect(mesh.getTotalVertices()).toBe(20 * 4);
			expect(mesh.getIndices().length).toBe(20 * 6);
			expect(rgbaAt(mesh, 0)).toEqual([1, 0, 0, 0.62]);
			expect(rgbaAt(mesh, 4)).toEqual([0, 0, 1, 0.62]);
			lines.forEach((l)=>expect(l.layerMask).toBe(0));
			sky.dispose();
			lines.forEach((l)=>expect(l.layerMask).not.toBe(0));
			expect(bundleOf(scene, group)).toHaveLength(0);
			expect(scene.materials.some((m)=>m.name.startsWith('quest-skyline'))).toBe(false);
		});

		test('一条藏起 / 换色 → 下一帧重拼;整组关着不重拼,开回来补上;源线重投影跟着动', ()=>{
			const scene = new B.Scene(new B.NullEngine());
			new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
			const group = new B.TransformNode('g', scene);
			const lines = Array.from({ length: 12 }, (_, i)=>seg(scene, group, i, new B.Color3(0.5, 0.5, 0.5)));
			const sky = installSkyLines(B, scene);
			frame(scene);
			const [mesh] = bundleOf(scene, group);
			lines[3].isVisible = false;
			frame(scene);
			expect(mesh.getTotalVertices()).toBe(11 * 4);
			lines[0].color = new B.Color3(0, 1, 0);
			frame(scene);
			expect(rgbaAt(mesh, 0)).toEqual([0, 1, 0, 0.62]);
			group.setEnabled(false);
			lines[0].color = new B.Color3(1, 1, 0);
			const spy = jest.spyOn(mesh, 'updateVerticesData');
			frame(scene);
			expect(spy).not.toHaveBeenCalled();
			group.setEnabled(true);
			frame(scene);
			expect(rgbaAt(mesh, 0)).toEqual([1, 1, 0, 0.62]);
			const before = Array.from(mesh.getVerticesData(B.VertexBuffer.PositionKind).slice(0, 3));
			B.MeshBuilder.CreateLines('xg-0', { points: [new B.Vector3(0, 780, 0), new B.Vector3(0, 770, 100)], instance: lines[0] });
			frame(scene);
			expect(Array.from(mesh.getVerticesData(B.VertexBuffer.PositionKind).slice(0, 3))).not.toEqual(before);
			sky.dispose();
		});

		test('一条条陆续建出来(分片建造):不够数时一条一个,够数那一刻整组并过去;释放的线从组里拿掉,全放完组也拆掉', async ()=>{
			const tick = ()=>new Promise((r)=>setTimeout(r, 0));   // Babylon 的「新网格」通知在建好之后才到
			const scene = new B.Scene(new B.NullEngine());
			new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
			const group = new B.TransformNode('g', scene);
			const sky = installSkyLines(B, scene);
			const lines = [];
			for(let i = 0; i < BUNDLE_MIN - 1; i += 1){ lines.push(seg(scene, group, i, new B.Color3(1, 1, 1))); }
			await tick();
			frame(scene);
			frame(scene);
			expect(perLine(scene)).toHaveLength(BUNDLE_MIN - 1);
			expect(sky.bundleCount).toBe(0);
			for(let i = BUNDLE_MIN - 1; i < BUNDLE_MIN + 3; i += 1){ lines.push(seg(scene, group, i, new B.Color3(1, 1, 1))); }
			await tick();
			frame(scene);
			frame(scene);
			expect(perLine(scene)).toHaveLength(0);
			expect(sky.bundleCount).toBe(1);
			const [mesh] = bundleOf(scene, group);
			expect(mesh.getTotalVertices()).toBe(lines.length * 4);
			lines.pop().dispose();
			frame(scene);
			expect(mesh.getTotalVertices()).toBe(lines.length * 4);
			lines.forEach((l)=>l.dispose());
			expect(sky.bundleCount).toBe(0);
			expect(mesh.isDisposed()).toBe(true);
			sky.dispose();
		});

		test('只是颜色 / 透明度变了只重写逐顶点颜色(位置不动、不另分配);段数不变时原地改写同一份数组', ()=>{
			const scene = new B.Scene(new B.NullEngine());
			new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
			const group = new B.TransformNode('g', scene);
			const lines = Array.from({ length: 10 }, (_, i)=>seg(scene, group, i, new B.Color3(0.5, 0.5, 0.5)));
			const sky = installSkyLines(B, scene);
			frame(scene);
			const [mesh] = bundleOf(scene, group);
			const spy = jest.spyOn(mesh, 'updateVerticesData');
			const setSpy = jest.spyOn(mesh, 'setVerticesData');
			lines[2].alpha = 0.3;   // 网格随视场淡出这类
			frame(scene);
			expect(spy.mock.calls.map((c)=>c[0])).toEqual(['rgba']);
			expect(rgbaAt(mesh, 8)[3]).toBeCloseTo(0.3, 3);
			spy.mockClear();
			B.MeshBuilder.CreateLines('xg-2', { points: [new B.Vector3(0, 780, 0), new B.Vector3(0, 770, 100)], instance: lines[2] });
			frame(scene);
			expect(spy.mock.calls.map((c)=>c[0]).sort()).toEqual(['position', 'rgba', 'side']);
			expect(setSpy).not.toHaveBeenCalled();
			sky.dispose();
		});

		test('渲染组不同的线不并进同一个网格', ()=>{
			const scene = new B.Scene(new B.NullEngine());
			new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
			const group = new B.TransformNode('g', scene);
			const lines = Array.from({ length: 12 }, (_, i)=>seg(scene, group, i, new B.Color3(1, 1, 1)));
			lines[0].renderingGroupId = 2;
			const sky = installSkyLines(B, scene);
			frame(scene);
			const [mesh] = bundleOf(scene, group);
			expect(mesh.renderingGroupId).toBe(0);
			expect(mesh.getTotalVertices()).toBe(11 * 4);
			expect(perLine(scene)).toHaveLength(1);
			expect(perLine(scene)[0].renderingGroupId).toBe(2);
			sky.dispose();
		});

		test('不合并的:天极十字线(宿主按标记单独开关)、自身带变换的线照旧一条一个', ()=>{
			const scene = new B.Scene(new B.NullEngine());
			new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
			const group = new B.TransformNode('pole-layer', scene);
			Array.from({ length: 10 }, (_, i)=>{
				const m = seg(scene, group, i, new B.Color3(1, 1, 1));
				if(i % 2){ m.metadata = { poleId: 'celestial' }; }else{ m.position.x = 1; }
				return m;
			});
			const sky = installSkyLines(B, scene);
			frame(scene);
			expect(sky.bundleCount).toBe(0);
			expect(perLine(scene)).toHaveLength(10);
			sky.dispose();
		});
	});
});
