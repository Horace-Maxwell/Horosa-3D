// 走进星空:距离与自行表读得对;散开时先近后远不乱跳;连线端点认得出是哪颗星;飞、回太阳、年代推移、指向与收起。
import fs from 'fs';
import path from 'path';
import { ERAS, FLY_LY, M_PER_LY, createDeepStars, decode3d, drift, linkLines, radiusAt } from '../xr/deepStars';
import { starArrays } from '../xr/skyStars';

const B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));   // eslint-disable-line global-require
const raw = fs.readFileSync(path.resolve(process.cwd(), '../../../../app/assets/sky/star3d.bin'));
const buf = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
const N = raw.length / 16;
const ID = Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1]);

test('表:八千四百零四颗,八成以上有距离;个数对不上就不认', ()=>{
	expect(N).toBe(8404);
	const d = decode3d(buf, N);
	expect(d.ly.filter((v)=>v > 0).length).toBeGreaterThan(N * 0.98);
	expect(d.ly[0]).toBeGreaterThan(8.5);          // 星表按亮度排,头一颗是天狼星:8.6 光年
	expect(d.ly[0]).toBeLessThan(8.7);
	expect(decode3d(buf, N - 1)).toBeNull();
	// 天狼星每年 1.34 角秒:十万年走三十几度
	const deg = Math.hypot(d.pm[0], d.pm[1], d.pm[2]) * 0.1 * 57.29578;
	expect(deg).toBeGreaterThan(35);
	expect(deg).toBeLessThan(39);
});

test('散开:0 = 都在天幕上,1 = 按真实距离,中间按比例走;没有视差的放到很远', ()=>{
	expect(radiusAt(8.6, 0)).toBeCloseTo(780, 6);
	expect(radiusAt(8.6, 1)).toBeCloseTo(8.6 * M_PER_LY, 6);
	const mid = radiusAt(8.6, 0.5);
	expect(mid).toBeCloseTo(Math.sqrt(780 * 8.6 * M_PER_LY), 6);
	expect(radiusAt(0, 1)).toBeGreaterThan(100);
	const v = drift([1, 0, 0], [0, 10, 0], 0, 100000);
	expect(Math.hypot(...v)).toBeCloseTo(1, 9);
	expect(v[1]).toBeCloseTo(Math.SQRT1_2, 6);
});

test('星座连线的端点对到星上;离得远的不硬凑', ()=>{
	const { pos } = starArrays([{ ra: 10, decl: 20, mag: 2 }, { ra: 14, decl: 22, mag: 3 }, { ra: 200, decl: -40, mag: 4 }]);
	const data = { constellations: [{ lines: [[{ ra: 10.02, decl: 20.01 }, { ra: 14, decl: 22 }, { ra: 90, decl: 0 }]] }] };
	expect(linkLines(pos, 3, data)).toEqual([[0, 1]]);
	const stars = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), '../../../../build/engine/stars.json'), 'utf8'));
	const col = Object.fromEntries(stars.fields.map((f, i)=>[f, stars.columns[i]]));
	const real = starArrays(col.ra.map((ra, i)=>({ ra, decl: col.decl[i], mag: col.mag[i] })));
	expect(linkLines(real.pos, real.count).length).toBeGreaterThan(600);
});

test('散开、往前飞、回太阳、年代推移、指向、收起', ()=>{
	const scene = new B.Scene(new B.NullEngine());
	scene.activeCamera = new B.FreeCamera('c', new B.Vector3(0, 1.6, 0), scene);
	const arrays = starArrays([{ ra: 0, decl: 0, mag: 1 }, { ra: 90, decl: 0, mag: 2 }, { ra: 0, decl: 90, mag: 6 }]);
	const deep = createDeepStars(B, scene);
	expect(deep.ready).toBe(false);
	expect(deep.spread(true)).toBe(false);
	deep.load(arrays, { ly: Float32Array.from([8, 80, 0]), pm: new Float32Array(9) });
	const head = { x: 0, y: 1.6, z: 0 };
	const run = (sec)=>{ for(let i = 0; i < sec * 20; i += 1){ deep.tick(0.05, ID, false); } };
	expect(deep.spread(true, head)).toBe(true);
	expect(deep.active).toBe(true);
	run(4);
	expect(deep.amount).toBe(1);
	expect(deep.position(0, ID)).toEqual([1, 1.6, 0].map((v)=>expect.closeTo ? expect.closeTo(v, 5) : v));
	expect(deep.away(head)).toBeCloseTo(0, 6);
	deep.fly({ x: 1, y: 0, z: 0 }, FLY_LY);
	run(4);
	expect(deep.away(head)).toBeCloseTo(FLY_LY, 1);
	expect(deep.position(0, ID)[0]).toBeCloseTo(1 - FLY_LY * M_PER_LY, 2);        // 八光年外那颗已经在身后
	deep.goHome();
	run(4);
	expect(deep.away(head)).toBeLessThan(0.1);
	const ray = { origin: head, direction: { x: 0, y: 0, z: 0 } };
	expect(deep.pick({ ...ray, direction: { x: 1, y: 0, z: 0 } }, 1, ID, 4.6)).toBe(0);
	expect(deep.pick({ ...ray, direction: { x: 0, y: 0, z: 1 } }, 1, ID, 4.6)).toBe(-1);     // 太暗的不认
	expect(deep.travel(ERAS[4])).toBe(100000);
	run(8);
	expect(deep.now).toBe(100000);
	deep.spread(false);
	run(4);
	expect(deep.amount).toBe(0);
	expect(deep.active).toBe(true);        // 年代还没拨回来
	deep.travel(0);
	run(8);
	expect(deep.active).toBe(false);
	deep.dispose();
	expect(scene.meshes.map((m)=>m.name)).toEqual([]);
});
