// 沉浸里每帧只过开着的网格(真 Babylon 7.54.3 NullEngine 实跑)
import path from 'path';
import { installEnabledCandidates, CANDIDATE_EVERY } from '../xr/meshCandidates';

let B;
beforeAll(()=>{
	// eslint-disable-next-line global-require
	B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
});

const world = ()=>{
	const scene = new B.Scene(new B.NullEngine());
	new B.FreeCamera('c', new B.Vector3(0, 0, -10), scene);
	const on = B.MeshBuilder.CreateBox('on', {}, scene);
	const offGroup = new B.TransformNode('off-group', scene);
	const child = B.MeshBuilder.CreateBox('child-of-off', {}, scene);
	child.parent = offGroup;
	offGroup.setEnabled(false);
	const hidden = B.MeshBuilder.CreateBox('mask0', {}, scene);
	hidden.layerMask = 0;
	return { scene, on, child, hidden, offGroup };
};
const names = (scene)=>{ const l = scene.getActiveMeshCandidates(); return l.data.slice(0, l.length).map((m)=>m.name); };

test('只给开着的、有相机会画的;画出来的与不换时一样', ()=>{
	const { scene } = world();
	scene.render();
	const before = scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length).map((m)=>m.name);
	const prev = scene.getActiveMeshCandidates;
	const c = installEnabledCandidates(scene);
	expect(names(scene)).toEqual(['on']);
	scene.render();
	expect(scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length).map((m)=>m.name)).toEqual(before);
	c.dispose();
	expect(scene.getActiveMeshCandidates).toBe(prev);   // 放回原来的那个
	expect(scene.getActiveMeshCandidates().length).toBe(scene.meshes.length);
});

test('隔 every 帧重算(缺省每帧);网格增删当拍重算', ()=>{
	const { scene, offGroup } = world();
	installEnabledCandidates(scene, { every: 3 });
	scene.render();
	expect(names(scene)).toEqual(['on']);
	offGroup.setEnabled(true);
	scene.render();
	expect(names(scene)).toEqual(['on']);   // 还没到重算
	scene.render();
	scene.render();
	expect(names(scene)).toEqual(['on', 'child-of-off']);
	const fresh = B.MeshBuilder.CreateBox('fresh', {}, scene);
	expect(names(scene)).toContain('fresh');
	fresh.dispose();
	expect(names(scene)).not.toContain('fresh');
	expect(CANDIDATE_EVERY).toBe(1);   // 缺省每帧重算:刚开的网格当帧就画
});

test('场景挂了八叉树不动;拆两次无害', ()=>{
	const { scene } = world();
	const before = scene.getActiveMeshCandidates;
	scene.createOrUpdateSelectionOctree();
	const octree = scene.getActiveMeshCandidates;
	expect(octree).not.toBe(before);
	expect(installEnabledCandidates(scene)).toBeNull();
	expect(scene.getActiveMeshCandidates).toBe(octree);
	scene._selectionOctree = null;
	const c = installEnabledCandidates(scene);
	c.dispose();
	expect(()=>c.dispose()).not.toThrow();
	expect(installEnabledCandidates(null)).toBeNull();
});

test('缺省每帧重算:刚开的网格当帧就画;同数量释放重建(亮星)不留已释放的、不漏新的', ()=>{
	const { scene, offGroup } = world();
	installEnabledCandidates(scene);
	scene.render();
	offGroup.setEnabled(true);
	scene.render();
	expect(scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length).map((m)=>m.name)).toContain('child-of-off');
	const old = scene.getMeshByName('on');
	old.dispose();
	B.MeshBuilder.CreateBox('on2', {}, scene);   // 数量不变
	scene.render();
	const ns = names(scene);
	expect(ns).toContain('on2');
	expect(ns).not.toContain('on');
});

test('按这只眼的视锥先筛:身后的不给(省 isReady),画出来的与不筛时一样;合并的带子(alwaysSelectAsActiveMesh)照旧给', ()=>{
	const { scene } = world();
	const behind = B.MeshBuilder.CreateBox('behind', {}, scene);
	behind.position.z = -30;
	const always = B.MeshBuilder.CreateBox('always', {}, scene);
	always.position.z = -30;
	always.alwaysSelectAsActiveMesh = true;
	scene.render();
	const active = ()=>scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length).map((m)=>m.name).sort();
	const before = active();
	const c = installEnabledCandidates(scene);
	scene.render();
	expect(active()).toEqual(before);
	const ns = names(scene);
	expect(ns).toContain('on');
	expect(ns).toContain('always');
	expect(ns).not.toContain('behind');
	const spy = jest.spyOn(behind, 'isReady');
	scene.render();
	expect(spy).not.toHaveBeenCalled();
	scene.activeCamera.setTarget(new B.Vector3(0, 0, -40));   // 转身:身后的那个进视野
	scene.render();
	expect(active()).toContain('behind');
	c.dispose();
});

test('朝着人转的(名牌):没动过时视野外的不重算世界矩阵;动进视野 / 父节点动了当帧就进来', ()=>{
	const { scene } = world();
	const group = new B.TransformNode('labels', scene);
	const out = B.MeshBuilder.CreatePlane('tag-out', {}, scene);
	out.parent = group;
	out.position.z = -30;
	out.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
	const inn = B.MeshBuilder.CreatePlane('tag-in', {}, scene);
	inn.parent = group;
	inn.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
	const c = installEnabledCandidates(scene);
	scene.render();
	scene.render();
	const spy = jest.spyOn(out, 'computeWorldMatrix');
	scene.render();
	expect(spy).not.toHaveBeenCalled();
	expect(names(scene)).toContain('tag-in');
	out.position.z = 5;   // 自己挪进视野
	scene.render();
	expect(scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length).map((m)=>m.name)).toContain('tag-out');
	out.position.z = -30;
	scene.render();
	scene.render();
	group.position.z = 35;   // 父节点挪,把它带进视野
	scene.render();
	expect(scene.getActiveMeshes().data.slice(0, scene.getActiveMeshes().length).map((m)=>m.name)).toContain('tag-out');
	c.dispose();
});
