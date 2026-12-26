// 简洁画法站在球心看:从球心旁边穿过的相位线,符号不许落在眼前
import * as THREE from 'three';
import { asideMarks, marksBack } from '../xr/skyball/plainLook';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const R = 100, at = (deg)=>new THREE.Vector3(R * Math.cos(deg * Math.PI / 180), 0, R * Math.sin(deg * Math.PI / 180));
function world(list){
	const planetMap = new Map(Object.entries({ Sun: 0, Moon: 178, Mars: 150, Venus: 90, Jupiter: 120 }).map(([id, deg])=>{ const o = new THREE.Object3D(); o.position.copy(at(deg)); return [id, o]; }));
	const a = { radius: R, planetMap, aspectGroup: new THREE.Group() };
	const draw = ()=>{
		a.aspectGroup.clear();
		list.forEach((pair)=>{ const g = new THREE.Group(), mark = new THREE.Object3D(); g.userData.pair = pair; mark.name = 'aspectMark'; mark.position.copy(planetMap.get(pair[0]).position).add(planetMap.get(pair[1]).position).multiplyScalar(0.5); g.add(new THREE.Object3D(), mark); a.aspectGroup.add(g); });
	};
	draw();
	return { a, draw, marks: ()=>a.aspectGroup.children.map((g)=>g.children[1].position) };
}
test('对冲与一百五十度的符号挪到连线三成处,离人够远;别的不动;盘重画后照样;退出放回正中', ()=>{
	const w = world([['Sun', 'Moon'], ['Sun', 'Mars'], ['Sun', 'Jupiter'], ['Sun', 'Venus']]), seen = {}, mid = w.marks().map((p)=>p.clone());
	expect(mid.map((p)=>Math.round(p.length()))).toEqual([2, 26, 50, 71]);
	asideMarks(w.a, seen);
	const far = w.marks().map((p)=>p.length());
	expect(Math.min(...far)).toBeGreaterThan(38);
	expect(far.slice(2).map(Math.round)).toEqual([50, 71]);
	// 还在那条线上
	const line = w.a.planetMap.get('Moon').position.clone().sub(w.a.planetMap.get('Sun').position), off = w.marks()[0].clone().sub(w.a.planetMap.get('Sun').position);
	expect(off.cross(line).length()).toBeLessThan(1e-6);
	asideMarks(w.a, seen);
	expect(w.marks()[0].length()).toBeCloseTo(far[0], 9);
	w.draw();
	asideMarks(w.a, seen);
	expect(w.marks()[0].length()).toBeCloseTo(far[0], 9);
	marksBack(w.a);
	w.marks().forEach((p, i)=>expect(p.distanceTo(mid[i])).toBeLessThan(1e-9));
	expect(()=>asideMarks({ radius: R }, {})).not.toThrow();
});
