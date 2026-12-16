// 沉浸里天文馆的名牌一组合成一次绘制(labelBundle;真 Babylon 7.54.3 NullEngine 实跑,图集画布用假的):
//   够数的组拷进图集、一页一个网格;传上显卡之后源名牌才藏;开关 / 地平以下 / 透明度 / 位置 / 缩放每帧照抄;
//   重画原块重拷、不空一下;字变宽换一块、新块传上去之前源名牌照旧画;后来新建的并进来;释放 / 拆下复原。
import path from 'path';
import { installLabelBundles, LABEL_BUNDLE_MIN, ATLAS_SIZE } from '../xr/labelBundle';

let B;
let shaderReady = true;
beforeAll(()=>{
	// eslint-disable-next-line global-require
	B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
	// NullEngine 里假图集贴图永远「没载入好」,着色器材质也就永远没就绪;按测试控制
	jest.spyOn(B.ShaderMaterial.prototype, 'isReady').mockImplementation(()=>shaderReady);
});
beforeEach(()=>{ shaderReady = true; });

const fakeTex = (w, h)=>({ canvas: { width: w, height: h }, getContext(){ return { canvas: this.canvas }; }, update: jest.fn() });
const atlases = [];
const makeAtlas = (scene)=>(n, side)=>{
	const a = { texture: new B.Texture(null, scene), ctx: { clearRect: jest.fn(), drawImage: jest.fn() }, upload: jest.fn(), dispose: jest.fn(), n, side };
	atlases.push(a);
	return a;
};
const label = (scene, parent, i, { w = 300, h = 120 } = {})=>{
	const plane = B.MeshBuilder.CreatePlane(`label-${i}`, { width: 10, height: 4, updatable: true }, scene);
	const mat = new B.StandardMaterial(`m-${i}`, scene);
	mat.diffuseTexture = fakeTex(w, h);
	plane.material = mat;
	plane.labelGlyphHeight = 3;
	plane.renderingGroupId = 2;
	plane.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
	plane.position.set(i * 10, 50, 700);
	plane.parent = parent;
	return plane;
};
const world = (n = 12)=>{
	atlases.length = 0;
	const scene = new B.Scene(new B.NullEngine());
	new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
	const group = new B.TransformNode('asterism-xingguan-layer', scene);
	const labels = Array.from({ length: n }, (_, i)=>label(scene, group, i));
	return { scene, group, labels };
};
const frame = (scene, k = 1)=>{ for(let i = 0; i < k; i += 1){ scene.onBeforeRenderObservable.notifyObservers(scene); } };
const pageMeshes = (scene)=>scene.meshes.filter((m)=>m.metadata && m.metadata.questLabelBundle);
const quadAlpha = (mesh, k)=>mesh.getVerticesData('alpha')[k * 4];

test('够数的一组:拷进同一页图集、一个网格;传上显卡之后源名牌才藏', ()=>{
	const { scene, group, labels } = world();
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 0 });
	expect(lb.count).toBe(0);   // 等数目稳住的这一帧才合成
	frame(scene);
	expect(lb.groupCount).toBe(1);
	expect(lb.count).toBe(12);
	expect(atlases).toHaveLength(1);
	expect(atlases[0].ctx.drawImage).toHaveBeenCalledTimes(12);
	expect(atlases[0].upload).toHaveBeenCalledTimes(1);
	expect(labels.every((m)=>m.layerMask === 0)).toBe(true);
	const [mesh] = pageMeshes(scene);
	expect(mesh.parent).toBe(group);
	expect(mesh.renderingGroupId).toBe(2);
	expect(mesh.getTotalVertices()).toBe(48);
	expect(mesh.getIndices()).toHaveLength(72);
	// 中心 = 名牌位置;角 = 牌面顶点 × 缩放;贴图坐标落在各自那一块里
	const c = mesh.getVerticesData(B.VertexBuffer.PositionKind);
	expect(Array.from(c.slice(12, 15))).toEqual([10, 50, 700]);
	const corner = mesh.getVerticesData('corner');
	expect(Math.abs(corner[0])).toBeCloseTo(5, 5);
	expect(Math.abs(corner[1])).toBeCloseTo(2, 5);
	const uv = mesh.getVerticesData(B.VertexBuffer.UVKind);
	for(let i = 0; i < uv.length; i += 1){ expect(uv[i]).toBeGreaterThanOrEqual(0); expect(uv[i]).toBeLessThanOrEqual(1); }
	const us = [uv[0], uv[2], uv[4], uv[6]];
	expect(atlases[0].side).toBeLessThan(ATLAS_SIZE);   // 12 个名牌用不着整张 2048
	expect(atlases[0].side * atlases[0].side).toBeGreaterThanOrEqual(12 * 316 * 136);
	expect((Math.max(...us) - Math.min(...us)) * atlases[0].side).toBeCloseTo(300, 3);
	expect(quadAlpha(mesh, 0)).toBe(1);
	lb.dispose();
});

test('不到 LABEL_BUNDLE_MIN 个的组不动(宿主照旧一个一个画)', ()=>{
	const { scene, labels } = world(LABEL_BUNDLE_MIN - 1);
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 0 });
	frame(scene, 3);
	expect(lb.count).toBe(0);
	expect(labels.every((m)=>m.layerMask !== 0)).toBe(true);
	expect(pageMeshes(scene)).toHaveLength(0);
	lb.dispose();
});

test('每帧照抄:关掉 / 地平以下 / 透明度 / 位置(播放重投影)/ 缩放(按视角放大)', ()=>{
	const { scene, labels } = world();
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 0 });
	frame(scene);
	const [mesh] = pageMeshes(scene);
	labels[1].setEnabled(false);
	labels[2].isVisible = false;
	labels[3].material.alpha = 0.4;
	labels[4].visibility = 0.5;
	labels[5].position.set(1, 2, 3);
	labels[6].scaling.set(3, 3, 3);
	frame(scene);
	expect(quadAlpha(mesh, 1)).toBe(0);
	expect(quadAlpha(mesh, 2)).toBe(0);
	expect(quadAlpha(mesh, 3)).toBeCloseTo(0.4, 5);
	expect(quadAlpha(mesh, 4)).toBeCloseTo(0.5, 5);
	expect(Array.from(mesh.getVerticesData(B.VertexBuffer.PositionKind).slice(5 * 12, 5 * 12 + 3))).toEqual([1, 2, 3]);
	expect(Math.abs(mesh.getVerticesData('corner')[6 * 8])).toBeCloseTo(15, 5);
	labels[1].setEnabled(true);
	frame(scene);
	expect(quadAlpha(mesh, 1)).toBe(1);
	lb.dispose();
});

test('重画(简繁切换):原块重拷、照旧显示;字变宽换贴图:换一块,传上去之前源名牌照旧画', ()=>{
	const { scene, labels } = world();
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), uploadEvery: 3, stableFrames: 0 });
	frame(scene);
	const [mesh] = pageMeshes(scene);
	const a = atlases[0];
	a.ctx.drawImage.mockClear();
	labels[0].material.diffuseTexture.update(true);   // 宿主重画后上传
	frame(scene);
	expect(a.ctx.drawImage).toHaveBeenCalledTimes(1);
	expect(labels[0].layerMask).toBe(0);
	expect(quadAlpha(mesh, 0)).toBe(1);
	// 换贴图(更宽)
	labels[1].material.diffuseTexture = fakeTex(420, 120);
	frame(scene);
	expect(labels[1].layerMask).not.toBe(0);    // 新块还没传:源名牌画
	frame(scene, 3);
	expect(labels[1].layerMask).toBe(0);
	lb.dispose();
});

test('后来新建的名牌下一帧并进来;源名牌释放就移出;拆下后全部复原', async ()=>{
	const { scene, group, labels } = world();
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 0 });
	frame(scene);
	expect(lb.count).toBe(12);
	const late = label(scene, group, 99);
	await new Promise((r)=>setTimeout(r, 0));   // Babylon 7 的「新网格」通知是异步发的
	frame(scene, 2);
	expect(lb.count).toBe(13);
	frame(scene, 3);
	expect(late.layerMask).toBe(0);
	labels[0].dispose();
	frame(scene);
	expect(lb.count).toBe(12);
	expect(pageMeshes(scene)[0].getTotalVertices()).toBe(48);
	const tex = labels[1].material.diffuseTexture;
	lb.dispose();
	expect(labels.slice(1).every((m)=>m.layerMask === 0x0FFFFFFF)).toBe(true);
	expect(Object.prototype.hasOwnProperty.call(tex, 'update')).toBe(true);   // 假贴图自带的 update 还在(没被删掉)
	expect(tex.update.mock).toBeDefined();
	expect(pageMeshes(scene)).toHaveLength(0);
	expect(atlases[0].dispose).toHaveBeenCalled();
});

test('整组释放(全量刷新重建)时图集页一起释放', ()=>{
	const { scene, labels } = world();
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 0 });
	frame(scene);
	labels.forEach((m)=>m.dispose());
	frame(scene);
	expect(lb.groupCount).toBe(0);
	expect(pageMeshes(scene)).toHaveLength(0);
	expect(atlases[0].dispose).toHaveBeenCalled();
	lb.dispose();
});

test('图集就位后源名牌贴图的显卡副本释放,重画不再传;拆下时按画布重建再传', ()=>{
	const { scene, labels } = world();
	const engine = { createDynamicTexture: jest.fn(()=>({ gl: 'new' })) };
	labels.forEach((m)=>{
		const t = m.material.diffuseTexture;
		t._texture = { gl: 'old' };
		t._generateMipMaps = true;
		t.samplingMode = 3;
		t.releaseInternalTexture = jest.fn(function release(){ this._texture = null; });
		t._getEngine = ()=>engine;
	});
	const ups = labels.map((m)=>m.material.diffuseTexture.update);
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 0 });
	frame(scene);
	const t0 = labels[0].material.diffuseTexture;
	expect(t0.releaseInternalTexture).toHaveBeenCalledTimes(1);
	expect(t0._texture).toBe(null);
	t0.update(true);   // 宿主重画:不传(显卡副本没了),改拷进图集
	expect(ups[0]).not.toHaveBeenCalled();
	frame(scene);
	expect(atlases[0].ctx.drawImage).toHaveBeenCalledTimes(13);
	lb.dispose();
	expect(engine.createDynamicTexture).toHaveBeenCalledTimes(12);
	expect(engine.createDynamicTexture).toHaveBeenCalledWith(300, 120, true, 3);
	expect(t0._texture).toEqual({ gl: 'new' });
	expect(ups[0]).toHaveBeenCalledWith(true);
	expect(labels[0].layerMask).toBe(0x0FFFFFFF);
});

test('源名牌释放时不重建它的贴图(那张跟着释放了)', ()=>{
	const { scene, labels } = world();
	const engine = { createDynamicTexture: jest.fn(()=>({})) };
	labels.forEach((m)=>{
		const t = m.material.diffuseTexture;
		t._texture = {};
		t.releaseInternalTexture = function release(){ this._texture = null; };
		t._getEngine = ()=>engine;
	});
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 0 });
	frame(scene);
	labels[0].dispose();
	expect(engine.createDynamicTexture).not.toHaveBeenCalled();
	lb.dispose();
});

test('分批建的名牌:数目稳住 stableFrames 帧才合成,一次按高矮装好;稳住前宿主照旧画', async ()=>{
	atlases.length = 0;
	const scene = new B.Scene(new B.NullEngine());
	new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
	const group = new B.TransformNode('g', scene);
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 5 });
	const made = [];
	for(let batch = 0; batch < 4; batch += 1){
		for(let i = 0; i < 10; i += 1){ made.push(label(scene, group, batch * 10 + i, { h: i % 2 ? 128 : 256 })); }
		await new Promise((r)=>setTimeout(r, 0));
		frame(scene, 2);
		expect(lb.count).toBe(0);
	}
	frame(scene, 6);
	expect(lb.count).toBe(40);
	expect(made.every((m)=>m.layerMask === 0)).toBe(true);
	expect(atlases).toHaveLength(1);   // 40 × 300×(128|256) 一页装下
	lb.dispose();
});

test('两块 1024 宽的名牌排得进同一行(块间不留空)', ()=>{
	atlases.length = 0;
	const scene = new B.Scene(new B.NullEngine());
	new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
	const group = new B.TransformNode('overlay-layer', scene);
	Array.from({ length: 12 }, (_, i)=>label(scene, group, i, { w: 1024, h: 256 }));
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 0 });
	frame(scene);
	expect(atlases).toHaveLength(1);
	expect(atlases[0].side).toBe(2048);
	lb.dispose();
});

test('着色器没编译好之前不藏源名牌;没拿到牌面顶点的不藏;右手坐标系的场景不装', ()=>{
	const { scene, labels } = world();
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 0 });
	shaderReady = false;
	frame(scene, 3);
	expect(lb.count).toBe(12);
	expect(labels.every((m)=>m.layerMask !== 0)).toBe(true);
	shaderReady = true;
	frame(scene);
	expect(labels.every((m)=>m.layerMask === 0)).toBe(true);
	lb.dispose();
	const rh = new B.Scene(new B.NullEngine());
	rh.useRightHandedSystem = true;
	expect(installLabelBundles(B, rh)).toBe(null);
});

test('着色器:颜色 = 贴图色²(与宿主关光照的标准材质一致),α = 贴图 α² × 透明度', ()=>{
	const frag = B.Effect.ShadersStore.questLabelBundleFragmentShader;
	expect(frag).toMatch(/t\.rgb \* t\.rgb/);
	expect(frag).toMatch(/t\.a \* t\.a \* vA/);
});

test('拿不到牌面顶点 / 没有画布可拷的名牌不藏(宿主照旧画)', ()=>{
	const { scene, labels } = world();
	labels[0].getIndices = ()=>null;
	labels[1].material.diffuseTexture.canvas = null;
	labels[1].material.diffuseTexture._canvas = null;
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 0 });
	frame(scene, 2);
	expect(labels[0].layerMask).not.toBe(0);
	expect(labels[1].layerMask).not.toBe(0);
	expect(labels.slice(2).every((m)=>m.layerMask === 0)).toBe(true);
	lb.dispose();
});

test('整组还关着、名牌一片一片地建(中间有几帧没新增):不提前合并;露出来才合成一次、整张图只传一次', ()=>{
	const { scene, group } = world(12);
	group.setEnabled(false);
	const lb = installLabelBundles(B, scene, { makeAtlas: makeAtlas(scene), stableFrames: 3 });
	for(let i = 12; i < 40; i += 1){
		label(scene, group, i);
		frame(scene, 6);
	}
	expect(lb.count).toBe(0);
	expect(atlases).toHaveLength(0);
	group.setEnabled(true);
	frame(scene, 8);
	expect(lb.count).toBe(40);
	expect(atlases.reduce((n, a)=>n + a.upload.mock.calls.length, 0)).toBe(atlases.length);
	lb.dispose();
});
