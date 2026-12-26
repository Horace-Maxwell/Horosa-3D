// 手的样子:二十五个关节各用到、骨头两头都在表里;胶囊索引不越界;捏得越紧 pinch 越大;
// 挂到 three 的手上:关节没追到就收起,测试探针读得到哪只手画着,收尾放干净。
import * as THREE from 'three';
import { BONES, BONE_ROWS, HAND_FRAG, HAND_VERT, JOINTS, TIPS, handArrays, handPose, threeHands } from '../xr/handShape';

// 测试环境把 three 换成了万能空壳;这里要真的几何与分组
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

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
	[HAND_VERT, HAND_FRAG].forEach((s)=>s.split('\n').forEach((l)=>expect((l.split('//')[1] || '').includes(';')).toBe(false)));
});

test('捏得多紧:拇指尖与食指尖越近越大', ()=>{
	const pts = new Float32Array(75);
	const t = JOINTS.indexOf('thumb-tip') * 3;
	const at = (gap)=>{ pts[t] = gap; return handPose(pts).pinch; };
	expect(at(0.01)).toBe(1);
	expect(at(0.08)).toBe(0);
	expect(at(0.03)).toBeGreaterThan(at(0.045));
});

test('追到了才画;跟着关节走;哪只手画着读得到;收尾放干净', ()=>{
	const hand = new THREE.Group();
	hand.joints = {};
	JOINTS.forEach((n, i)=>{ const j = new THREE.Group(); j.position.set(i * 0.01, 1, -0.3); hand.joints[n] = j; });
	const g = threeHands(THREE);
	expect(g.check()).toEqual({});
	g.update(null, 'left');
	g.update(hand, 'right');
	expect(hand.children.length).toBe(2);
	expect(g.check()).toEqual({ right: { on: true, pinch: expect.any(Number) } });
	const { joints } = hand.children[0].material.uniforms;
	expect(joints.value[4 * 3]).toBeCloseTo(0.03, 6);
	expect(joints.value[4 * 3 + 2]).toBeCloseTo(-0.3, 6);
	hand.joints['ring-finger-tip'].visible = false;
	g.update(hand, 'right');
	expect(g.check().right.on).toBe(false);
	hand.joints['ring-finger-tip'].visible = true;
	g.update(hand, 'right');
	expect(hand.children.length).toBe(2);      // 还是那两张皮,不另建
	hand.visible = false;                      // 系统菜单盖着:three 把整只手收起
	g.update(hand, 'right');
	expect(g.check().right.on).toBe(false);
	g.dispose();
	expect(hand.children.length).toBe(0);
});
