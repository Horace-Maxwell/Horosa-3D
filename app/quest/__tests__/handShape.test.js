// 手的样子:二十五个关节各用到、骨头两头都在表里;胶囊索引不越界;捏得越紧 pinch 越大;
// 天文馆那边:关节没追到就收起,引擎自己的关节点不画,收尾释放干净。
import path from 'path';
import { BONES, BONE_ROWS, JOINTS, TIPS, babylonHands, handArrays, handFrag, handPose, handVert } from '../xr/handShape';

const B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));   // eslint-disable-line global-require

test('骨头表:关节都用上、没有写错名字的;胶囊几何的索引都在顶点以内', ()=>{
	expect(JOINTS.length).toBe(25);
	const used = new Set(BONES.flatMap(([a, b])=>[a, b]));
	expect(used.has(-1)).toBe(false);
	expect(used.size).toBe(25);
	BONE_ROWS.forEach((r)=>{ expect(r[2]).toBeGreaterThan(0.003); expect(r[3]).toBeLessThan(0.025); });
	const g = handArrays();
	const n = g.positions.length / 3;
	expect(g.which.length / 2).toBe(n);
	expect(Math.max(...g.indices)).toBeLessThan(n);
	expect(TIPS.filter((v)=>v === 1).length).toBe(2);
	// 着色器里的注释不带英文分号(引擎按它断句)
	[handVert({ world: 'w', viewProjection: ['v'], position: 'p', which: 'q' }), handFrag({ eye: 'e' })].forEach((s)=>s.split('\n').forEach((l)=>expect((l.split('//')[1] || '').includes(';')).toBe(false)));
});

test('捏得多紧:拇指尖与食指尖越近越大', ()=>{
	const pts = new Float32Array(75);
	const t = JOINTS.indexOf('thumb-tip') * 3;
	const at = (gap)=>{ pts[t] = gap; return handPose(pts).pinch; };
	expect(at(0.01)).toBe(1);
	expect(at(0.08)).toBe(0);
	expect(at(0.03)).toBeGreaterThan(at(0.045));
});

test('天文馆:追到了才画;跟着关节走;引擎的关节点不画;收尾放干净', ()=>{
	const scene = new B.Scene(new B.NullEngine());
	const ui = new B.TransformNode('ui', scene);
	const meshes = {};
	JOINTS.forEach((n, i)=>{ const m = new B.Mesh(n, scene); m.position.set(i * 0.01, 1, 0.3); meshes[n] = m; });
	const before = scene.meshes.length;
	const hand = { getJointMesh: (n)=>meshes[n] };
	const g = babylonHands(B, scene, ui, { hands: (h)=>(h === 'right' ? hand : null) });
	g.tick(0.016);
	expect(g.check()).toEqual({ right: { on: true, pinch: expect.any(Number) } });
	expect(meshes.wrist.layerMask).toBe(0);
	expect(scene.getMeshByName('quest-xr-hand-right').parent === ui).toBe(true);
	meshes['ring-finger-tip'].isVisible = false;
	g.tick(0.016);
	expect(g.check().right.on).toBe(false);
	g.dispose();
	expect(scene.meshes.length).toBe(before);
});
