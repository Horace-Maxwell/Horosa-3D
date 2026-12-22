// 太阳系模型:压缩后次序与方向不变;内圈按真实比例;视线落点会在真的留日期前后掉头(逆行);线管的索引不越界。
import path from 'path';
import { INNER, ORRERY_R, castTo, createOrrery, place, spread, tube } from '../xr/orrery';
import { PLANET_IDS, helio } from '../xr/planets';

const B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));   // eslint-disable-line global-require

test('离太阳越远画得越远;都在外沿以内;内圈的距离成正比,方向与黄道坐标一致', ()=>{
	const jd = 2461396.8;
	let last = 0;
	PLANET_IDS.forEach((id)=>{
		const p = place('all', helio(id, jd));
		const r = Math.hypot(...p);
		expect(r).toBeLessThan(ORRERY_R * 1.12);
		if(id !== 'Pluto'){ expect(r).toBeGreaterThan(last); last = r; }
		const h = helio(id, jd);
		expect(Math.atan2(p[2], p[0])).toBeCloseTo(Math.atan2(h[1], h[0]), 9);
	});
	expect(spread('inner', 1.5) / spread('inner', 0.75)).toBeCloseTo(2, 9);
	INNER.forEach((id)=>expect(Math.hypot(...place('inner', helio(id, jd)))).toBeLessThan(ORRERY_R));
});

test('视线落在刻度环上;2027 年火星:1 月 10 日前后开始倒退、4 月 1 日前后恢复(与引擎算的留日期一致)', ()=>{
	const lon = (jd)=>{ const e = helio('Earth', jd); const m = helio('Mars', jd); return Math.atan2(m[1] - e[1], m[0] - e[0]); };
	const step = (jd)=>{ const d = lon(jd + 0.5) - lon(jd - 0.5); return Math.atan2(Math.sin(d), Math.cos(d)); };
	const turns = [];
	for(let jd = 2461396; jd < 2461396 + 200; jd += 1){ if(step(jd) * step(jd + 1) < 0){ turns.push(jd + 0.5); } }
	expect(turns.length).toBe(2);
	expect(Math.abs(turns[0] - 2461416)).toBeLessThan(2.5);      // 2027-01-10
	expect(Math.abs(turns[1] - 2461497)).toBeLessThan(2.5);      // 2027-04-01
	const end = castTo([0.1, 0, 0.2], [0.3, 0.01, 0.1], 0.69);
	expect(Math.hypot(end[0], end[2])).toBeCloseTo(0.69, 9);
	expect((end[0] - 0.1) * 0.2 + (end[2] - 0.2) * -0.1).toBeGreaterThan(0);
	expect(castTo([0, 0, 0], [0, 0, 0], 1)).toBeNull();
});

test('线管:闭合与不闭合的索引都在顶点以内', ()=>{
	const out = { positions: [], colors: [], indices: [] };
	tube([[0, 0, 0], [1, 0, 0], [1, 0, 1]], 0.01, [1, 1, 1], 0.5, true, out);
	tube([[0, 0, 0], [0, 1, 0]], 0.01, [1, 1, 1], (t)=>t, false, out);
	expect(out.positions.length / 3).toBe(15);
	expect(out.colors.length / 4).toBe(15);
	expect(Math.max(...out.indices)).toBeLessThan(15);
	expect(out.positions.every(Number.isFinite)).toBe(true);
});

test('建、换摆法、选视线对象、收起、释放干净', ()=>{
	const engine = new B.NullEngine();
	const scene = new B.Scene(engine);
	scene.activeCamera = new B.FreeCamera('c', new B.Vector3(0, 1.6, 0), scene);
	const ui = new B.TransformNode('ui', scene);
	const before = scene.meshes.length;
	const o = createOrrery(B, scene, ui, { plane: null, name: (id)=>id });
	expect(scene.meshes.length).toBe(before);      // 没用到就不建
	expect(o.set('all')).toBe('all');
	o.put({ x: 0, y: 1.6, z: 0 }, 0);
	o.tick({ jd: 2461396.8, moonDir: [1, 0, 0] });
	expect(o.check()).toMatchObject({ mode: 'all', drawn: true });
	expect(scene.getMeshByName('quest-orrery-Jupiter').isEnabled()).toBe(true);
	o.set('inner');
	expect(o.aim('Jupiter')).toBe(false);
	expect(o.aim('Venus')).toBe(true);
	for(let k = 0; k < 5; k += 1){ o.tick({ jd: 2461396.8 + k }); }
	expect(o.check()).toMatchObject({ target: 'Venus', trail: 5 });
	expect(scene.getMeshByName('quest-orrery-Jupiter').isEnabled()).toBe(false);
	o.tick({ jd: 2461396.8 + 400 });
	expect(o.check().trail).toBe(1);               // 跳得远:从头记
	o.set('off');
	expect(o.node.isEnabled()).toBe(false);
	o.dispose();
	expect(scene.meshes.length).toBe(before);
});
