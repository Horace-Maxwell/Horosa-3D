// 「简洁」画法的八十来块度数、星座、宫号合成一次画:精灵留着(放大名牌、分行照旧改它们)、只是不再各画各的;位置大小与原来一致,盘重建重拼,退出放回。
import * as THREE from 'three';
import { NumberBatch, pack, wheelSprites } from '../xr/skyball/numberBatch';
import { HIDDEN_LAYER } from '../xr/legible3';
import { paperPens } from './helpers/ballWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
let pens;
beforeEach(()=>{ pens = paperPens(); });
afterEach(()=>{ pens.mockRestore(); });

const sprite = (name, x, w = 200)=>{ const c = document.createElement('canvas'); c.width = w; c.height = 166; const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c) })); s.name = name; s.position.set(x, 0, 0); s.scale.set(w / 166 * 15, 15, 1); return s; };
const group = (...list)=>{ const g = new THREE.Group(); list.forEach((s)=>g.add(s)); return g; };
function chart(){
	const scene = new THREE.Scene(), shell = new THREE.Group(), a = { scene, wheelGroup: group(sprite('ringNumber', 95), sprite('', 110, 90)), houseGroup: group(sprite('', 88)), realGroup: group(sprite('ringNumber', 104), sprite('赤道', 120)) };
	scene.add(a.wheelGroup, a.houseGroup, a.realGroup); shell.scale.setScalar(0.01); shell.add(scene); shell.updateMatrixWorld(true);
	return { a, shell, batch: new NumberBatch(a, shell) };
}
const row = (b, i)=>Array.from(b.buffer.array.slice(i * 12, i * 12 + 12));

test('排格不重叠、不出界', ()=>{
	const sizes = Array.from({ length: 90 }, (_, i)=>[80 + (i * 37) % 260, 100 + (i % 3) * 33]), { cells, tall } = pack(sizes);
	expect(cells).toHaveLength(90); expect(tall).toBeLessThan(2048);
	cells.forEach(([x, y], i)=>{ expect(x + sizes[i][0]).toBeLessThanOrEqual(2048); expect(y + sizes[i][1]).toBeLessThanOrEqual(tall); cells.slice(i + 1).forEach(([p, q], k)=>{ const [w, h] = sizes[i + 1 + k]; expect(x < p + w && p < x + sizes[i][0] && y < q + h && q < y + sizes[i][1]).toBe(false); }); });
});
test('合起来的是黄道盘、宫号与各圈度数,圈名不动;原精灵挪到看不见的图层,一次画完', ()=>{
	const { a, shell, batch } = chart(), list = wheelSprites(a);
	expect(list).toHaveLength(4);
	batch.step();
	expect(batch.mesh.parent).toBe(shell); expect(batch.mesh.geometry.instanceCount).toBe(4);
	list.forEach((s)=>expect(s.layers.isEnabled(HIDDEN_LAYER) && !s.layers.isEnabled(0)).toBe(true));
	expect(a.realGroup.children[1].layers.isEnabled(0)).toBe(true);
	// 位置、大小(写在壳的坐标里,乘上壳的倍数就是原来的世界大小)
	const r = row(batch, 0);
	expect(r[0]).toBeCloseTo(95, 4); expect(r[3]).toBe(1); expect(r[5]).toBeCloseTo(15, 4); expect(r[4]).toBeCloseTo(200 / 166 * 15, 3); expect(r.slice(6, 8)).toEqual([0.5, 0.5]);
});
test('别处改了精灵的大小、分行、浓淡、隐藏:隔几帧跟上;什么都没变就不重传', ()=>{
	const { a, batch } = chart(), s = a.wheelGroup.children[0];
	batch.step();
	const v = batch.buffer.version, run = ()=>{ for(let i = 0; i < 7; i += 1){ batch.step(); } };
	run(); expect(batch.buffer.version).toBe(v);
	s.scale.set(30, 25, 1); s.center.set(0.5, 1.35); s.material.opacity = 0.4; run();
	expect(row(batch, 0).slice(3, 8).map((x)=>Math.round(x * 100) / 100)).toEqual([0.4, 30, 25, 0.5, 1.35]);
	a.houseGroup.visible = false; run(); expect(row(batch, 2)[3]).toBe(0);
	expect(batch.buffer.version).toBeGreaterThan(v);
});
test('盘重建、字体重画:重拼;退出后精灵原样画回', ()=>{
	const { a, shell, batch } = chart(), old = a.houseGroup.children[0];
	batch.step(); const first = batch.mesh;
	a.scene.remove(a.houseGroup); a.houseGroup = group(sprite('', 80), sprite('', 81)); a.scene.add(a.houseGroup);
	batch.step();
	expect(batch.mesh).not.toBe(first); expect(first.parent).toBe(null); expect(batch.mesh.geometry.instanceCount).toBe(5);
	expect(old.layers.isEnabled(0)).toBe(true);
	const second = batch.mesh; a.wheelGroup.children[1].material.map.needsUpdate = true;
	for(let i = 0; i < 7; i += 1){ batch.step(); }
	expect(batch.mesh).not.toBe(second);
	batch.drop();
	expect(shell.children.filter((o)=>o.name === 'quest-numbers')).toHaveLength(0);
	wheelSprites(a).forEach((s)=>expect(s.layers.mask).toBe(1));
});
