// 拨响的相位线怎么抖:原线先藏起、换一根同色粗线抖、停了把原线放回。两种来路:有自己线对象的(简洁画法)、合批画的(浑天仪,只给 hide 与两端)。
import { createStrings } from '../xr/strings3';
import { STRING_S } from '../xr/aspectStrum';

// 测试环境把这三个模块都指到同一个空壳文件:一处替身给齐三样
jest.mock('three/examples/jsm/lines/LineSegments2', ()=>({
	LineSegments2: class { constructor(g, m){ this.geometry = g; this.material = m; } },
	LineSegmentsGeometry: class { constructor(){ this.gone = 0; } setPositions(a){ this.attributes = { instanceStart: { data: { array: new Float32Array(a), needsUpdate: false } } }; } dispose(){ this.gone += 1; } },
	LineMaterial: class { constructor(o){ Object.assign(this, o); this.resolution = { x: 0, y: 0, set(x, y){ this.x = x; this.y = y; } }; } dispose(){ this.gone = true; } },
}));

const layer = ()=>{ const list = [], o = { list, add(m){ list.push(m); m.parent = o; }, remove(m){ list.splice(list.indexOf(m), 1); m.parent = null; } }; return o; };
const ends = (y = 0)=>({ a: { x: 1, y, z: -2 }, b: { x: -1, y, z: -2 } });
const eye = { x: 0, y: 0, z: 0 };

test('合批画的相位线:请它藏起那条,同色的一根抖起来,两端跟着天走;停了放回、交还显存', ()=>{
	const top = layer(), hide = jest.fn(), s = createStrings(top, ()=>[1800, 1900]);
	let y = 0;
	expect(s.pluck({ key: 'k', ...ends(), color: 0xd9a441, hide, ends: ()=>ends(y) }, eye)).toBe(true);
	expect(hide.mock.calls).toEqual([[true]]);
	expect(top.list).toHaveLength(1); expect(top.list[0].material.color).toBe(0xd9a441);
	y = 0.5; s.step(0.05);
	const a = top.list[0].geometry.attributes.instanceStart.data;
	expect(a.needsUpdate).toBe(true); expect(a.array[0]).toBeCloseTo(1, 6); expect(a.array[1]).toBeCloseTo(0.5, 6);
	expect(top.list[0].material.resolution).toMatchObject({ x: 1800, y: 1900 });
	const mesh = top.list[0];
	s.step(STRING_S + 0.1);
	expect(hide.mock.calls).toEqual([[true], [false]]);
	expect(s.count).toBe(0); expect(top.list).toHaveLength(0); expect(mesh.geometry.gone).toBe(1);
});
test('有自己线对象的:藏的是它,记上「正抖着」;再拨同一条不叠第二根;清场时放回', ()=>{
	const top = layer(), line = { visible: true, userData: {}, material: { color: { getHex: ()=>0x33aa77 } } }, s = createStrings(top), item = { key: 'k', ...ends(), line };
	s.pluck(item, eye);
	expect(line.visible).toBe(false); expect(line.userData.questStrum).toBe(true); expect(top.list[0].material.color).toBe(0x33aa77);
	s.pluck(item, eye); expect(top.list).toHaveLength(1);
	s.clear();
	expect(line.visible).toBe(true); expect(line.userData.questStrum).toBeUndefined(); expect(top.list).toHaveLength(0);
});
test('没有两端的不抖', ()=>{ expect(createStrings(layer()).pluck({ key: 'x' }, eye)).toBe(false); expect(createStrings(layer()).pluck(null, eye)).toBe(false); });
