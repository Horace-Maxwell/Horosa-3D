// 走进星空:距离与自行从星表取得对;散开时先近后远不乱跳;连线端点认得出是哪颗星;飞、回太阳、年代推移、指向与收起;
// 着色器里摆的位置与这里算的是同一处。
import * as THREE from 'three';
import { ERAS, FLY_LY, M_PER_LY, DEEP_STAR_VS, createDeepStars, drift, lightYears, linkAsterisms, linkLines, magFrom, radiusAt } from '../xr/deepStars';
import { STAR_VS } from '../xr/sky/glsl';
import { fromSpherical } from '../../components/planetarium/sky/vec';
import { setLang } from '../questI18n';
import { fakeRenderer } from './helpers/fakeRenderer';
import { fakeCanvas, realCatalog, smallSky } from './helpers/smallSky';

// 测试环境把 three 换成了万能空壳;这里要真的
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const HEAD = { x: 0, y: 1.6, z: 0 };
const SIRIUS = 32349;
let cat;
let canvas;
beforeAll(async ()=>{ cat = await realCatalog(2); });
beforeEach(()=>{ canvas = fakeCanvas(); });
afterEach(()=>{ canvas.restore(); setLang('zh'); });

function setup(opt = {}){
	const sky = smallSky({ catalog: cat, ...opt });
	const deep = createDeepStars(sky);
	const head = { ...HEAD };
	const run = (sec, dt = 0.05)=>{ for(let i = 0; i < Math.round(sec / dt); i += 1){ deep.tick(dt, { head }); } };
	const until = async (ok)=>{ for(let i = 0; i < 4000 && !ok(); i += 1){ deep.tick(0.05, { head }); if(i % 20 === 0){ await Promise.resolve(); } } };
	const mesh = (n)=>sky.root.children.find((m)=>m.name === `quest-deep-${n}`);
	return { sky, deep, head, run, until, mesh };
}
const star = (hip)=>cat.starByHip(hip);
const target = (hip)=>({ kind: 'star', star: star(hip), key: star(hip).key });
const gap = (a, b)=>Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

test('星表:头两档四万五千多颗,都带距离;天狼星 8.6 光年,十万年走三十几度', ()=>{
	expect(cat.tiers[0].count).toBe(8874);
	expect(cat.tiers[1].count).toBe(36781);
	const far = [0, 1].reduce((n, t)=>{ const d = cat.tiers[t]; let k = 0; for(let i = 0; i < d.count; i += 1){ if(lightYears(d.view.getUint16(i * d.stride + 20, true) * 0.02) > 0){ k += 1; } } return n + k; }, 0);
	expect(far / (8874 + 36781)).toBeGreaterThan(0.95);
	const s = star(SIRIUS);
	expect(lightYears(s.parallax)).toBeGreaterThan(8.5);
	expect(lightYears(s.parallax)).toBeLessThan(8.7);
	expect(lightYears(0)).toBe(0);
	expect(lightYears(0.2)).toBe(0);               // 比误差还小的视差不算
	const deg = Math.hypot(...s.move) * 1e5 * 180 / Math.PI;       // 每年 1.34 角秒,外加 5.5 公里每秒走近
	expect(deg).toBeGreaterThan(35);
	expect(deg).toBeLessThan(40);
	const later = drift(s.pos, s.move, 0, 1e5);
	expect(Math.hypot(...later.dir)).toBeCloseTo(1, 12);
	expect(later.far).toBeLessThan(1.05);
});

test('散开:0 = 都在天幕上,1 = 按真实距离,中间按比例走;没有视差的放到很远;走近两倍亮一等半', ()=>{
	expect(radiusAt(8.6, 0)).toBeCloseTo(780, 6);
	expect(radiusAt(8.6, 1)).toBeCloseTo(8.6 * M_PER_LY, 6);
	expect(radiusAt(8.6, 0.5)).toBeCloseTo(Math.sqrt(780 * 8.6 * M_PER_LY), 6);
	expect(radiusAt(0, 1)).toBeGreaterThan(100);
	expect(magFrom(3, 10, 5)).toBeCloseTo(3 - 1.505, 3);
	expect(magFrom(3, 10, 10)).toBe(3);
});

test('星座连线的端点对到星上;离得远的不硬凑;星官按依巴谷编号认', ()=>{
	const pos = new Float32Array([[10, 20], [14, 22], [200, -40]].flatMap(([ra, de])=>fromSpherical(ra, de)));
	const data = { constellations: [{ lines: [[{ ra: 10.02, decl: 20.01 }, { ra: 14, decl: 22 }, { ra: 90, decl: 0 }]] }] };
	expect(linkLines(pos, 3, data)).toEqual([[0, 1]]);
	const d = cat.tiers[0];
	const all = linkLines(d.pos, d.count);
	expect(all.length).toBeGreaterThan(735);
	// 猎户的腰带:参宿一、二、三连得起来
	const at = (hip)=>cat.hip.get(hip)[1];
	const has = (a, b)=>all.some(([p, q])=>(p === at(a) && q === at(b)) || (p === at(b) && q === at(a)));
	expect(has(26727, 26311)).toBe(true);
	expect(has(26311, 25930)).toBe(true);
	const index = (hip)=>(cat.hip.has(hip) && cat.hip.get(hip)[0] === 0 ? cat.hip.get(hip)[1] : -1);
	const cn = linkAsterisms(cat.asterisms, index);
	expect(cn.length).toBeGreaterThan(900);
	const orion = cat.asterisms.find((a)=>a.name === '参宿');
	expect(linkAsterisms([orion], index).length).toBe(orion.lines.length);
	expect(linkAsterisms([{ stars: [{ hip: 1 }, {}], lines: [[0, 1]] }], ()=>0)).toEqual([]);
});

test('星点用的就是天空那一支着色器,只换了摆在哪、几等;全部一次画完', async ()=>{
	expect(DEEP_STAR_VS).not.toBe(STAR_VS);
	['u_beta);', 'u_years + '].forEach((x)=>expect(DEEP_STAR_VS).not.toContain(x));
	STAR_VS.split('\n').filter((l)=>/v_core|v_halo|v_size|gl_PointSize/.test(l)).forEach((l)=>expect(DEEP_STAR_VS).toContain(l.trim()));
	const s = setup();
	s.deep.spread(true, s.head);
	await s.until(()=>s.mesh('names') && s.deep.amount === 1);
	expect(s.mesh('stars').geometry.drawRange.count).toBe(8874 + 36781 + 1);
	expect(s.sky.drawing().length).toBeLessThanOrEqual(4);
	expect(s.mesh('stars').material.uniforms.u_gain).not.toBe(s.sky.stage.view.u_gain);       // 天空那份会收到零
	expect(s.mesh('lines').geometry.instanceCount).toBeGreaterThan(735);
	expect(canvas.words).toEqual(expect.arrayContaining(['太阳', '天狼']));
	s.deep.dispose();
	expect(s.sky.mine().length).toBe(0);
	expect(s.sky.deep).toBe(null);
});

test('接得上:还贴在天幕上时每颗星就在天空画它的方向;散开后在真实的距离上,人往旁边走近的星错开得多', async ()=>{
	const s = setup({ yaw: 0.6 });
	expect(s.deep.spread(true, s.head)).toBe(true);
	s.head.x = 0;
	await s.until(()=>s.mesh('lines'));
	const dirTo = (hip)=>{ const p = s.deep.position(target(hip)); const d = new THREE.Vector3(p.x - s.head.x, p.y - s.head.y, p.z - s.head.z); return { d: d.length(), u: d.normalize() }; };
	const domeDir = (hip)=>{ const v = s.sky.scn.toHor; const { dir } = drift(star(hip).pos, star(hip).move, 0, s.sky.scn.years); const h = [0, 1, 2].map((k)=>v[k * 3] * dir[0] + v[k * 3 + 1] * dir[1] + v[k * 3 + 2] * dir[2]); const w = s.sky.worldDir(h); return new THREE.Vector3(w.x, w.y, w.z); };
	[SIRIUS, 11767, 24436, 91262].forEach((hip)=>expect(dirTo(hip).u.angleTo(domeDir(hip))).toBeLessThan(1e-5));
	await s.until(()=>s.deep.amount === 1);
	[SIRIUS, 11767, 24436, 91262].forEach((hip)=>{
		const at = dirTo(hip);
		expect(at.u.angleTo(domeDir(hip))).toBeLessThan(1e-5);
		expect(at.d / M_PER_LY).toBeCloseTo(s.deep.light(target(hip)), 1);
	});
	const was = [SIRIUS, 24436].map((hip)=>dirTo(hip).u.clone());
	s.head.x += 0.3; s.head.z += 0.2;
	const moved = [SIRIUS, 24436].map((hip, i)=>dirTo(hip).u.angleTo(was[i]));
	expect(moved[0]).toBeGreaterThan(moved[1] * 10);
	expect(moved[0]).toBeGreaterThan(0.05);
	s.deep.dispose();
});

test('着色器里那段摆法照着算一遍,与点选用的位置落在同一处(头挪开、飞出去、换了年代都一样)', async ()=>{
	const s = setup({ yaw: -0.4 });
	s.deep.spread(true, s.head);
	await s.until(()=>s.deep.amount === 1);
	s.deep.fly({ x: 0.6, y: 0, z: -0.8 }, 40);
	s.deep.travel(50000);
	s.run(12);
	const m = s.mesh('stars');
	const { a_pos, a_move, a_far } = m.geometry.attributes;
	const u = m.material.uniforms;
	const e = s.sky.scn.toHor;
	[SIRIUS, 11767, 69673].forEach((hip)=>{
		const i = cat.hip.get(hip)[1];
		const v = [0, 1, 2].map((k)=>a_pos.array[i * 3 + k] + a_move.array[i * 3 + k] * u.u_deep.value.y);
		const k = Math.hypot(...v);
		const n = v.map((x)=>x / k);
		const h = [0, 1, 2].map((r)=>e[r * 3] * n[0] + e[r * 3 + 1] * n[1] + e[r * 3 + 2] * n[2]);
		const base = Math.exp(Math.log(780) * (1 - u.u_deep.value.x) + a_far.array[i] * u.u_deep.value.x);
		const at = s.sky.root.localToWorld(new THREE.Vector3(h[0], h[2], -h[1]).multiplyScalar(base * k).add(u.u_sun.value));
		expect(u.u_deep.value.z).toBe(0);         // 大气收完了:不再折射
		expect(gap(at, s.deep.position(target(hip))) / at.length()).toBeLessThan(1e-4);
	});
	expect(u.u_deep.value.y).toBeCloseTo(s.sky.scn.years + 50000, 6);
	s.deep.dispose();
});

test('散开、往前飞、回太阳、年代推移、指向、收起;天空自己的那层跟着收放', async ()=>{
	const bare = createDeepStars(smallSky());
	expect(bare.ready).toBe(false);
	expect(bare.spread(true)).toBe(false);
	bare.dispose();

	const { sky, deep, head, run, until } = setup();
	run(1);
	expect(sky.muted).toBe(null);                      // 没打开:什么都不动、不建
	expect(sky.mine().length).toBe(0);
	expect(deep.spread(true, head)).toBe(true);
	expect(deep.open && deep.active).toBe(true);
	expect(sky.deep).toBe(deep);
	await until(()=>deep.amount === 1);
	expect(sky.muted).toEqual({ stars: 1, lines: 1, labels: 1, ground: 1, air: 1 });
	expect(deep.away(head)).toBeCloseTo(0, 6);
	expect(gap(deep.position({ kind: 'body', id: 'Sun' }), head)).toBeLessThan(1e-6);
	expect(deep.position({ kind: 'body', id: 'Mars' })).toBe(null);

	// 指着天狼:认得出;指着没有亮星的地方:没有
	const look = (hip, from = head)=>{ const p = deep.position(target(hip)); const d = new THREE.Vector3(p.x - from.x, p.y - from.y, p.z - from.z).normalize(); return { origin: { ...from }, direction: { x: d.x, y: d.y, z: d.z } }; };
	expect(deep.pick(look(SIRIUS)).hip).toBe(SIRIUS);
	expect(deep.pick(look(24436)).hip).toBe(24436);
	const faint = cat.star(1, 30000);
	const p = deep.position(faint);
	const dim = { origin: { ...head }, direction: { x: (p.x - head.x) / gap(p, head), y: (p.y - head.y) / gap(p, head), z: (p.z - head.z) / gap(p, head) } };
	const near = deep.pick(dim, 0.02);
	expect(near === null || near.key !== faint.key).toBe(true);              // 太暗的不认

	// 朝天狼飞十六光年:它到了身后
	const ray = look(SIRIUS);
	deep.fly(ray.direction, FLY_LY);
	run(4);
	expect(deep.away(head)).toBeCloseTo(FLY_LY, 1);
	const back = look(SIRIUS).direction;
	expect(back.x * ray.direction.x + back.y * ray.direction.y + back.z * ray.direction.z).toBeLessThan(-0.99);
	expect(deep.pick(look(SIRIUS)).hip).toBe(SIRIUS);
	deep.fly(ray.direction, 1e6);                       // 再怎么飞也不飞出星海
	run(6);
	expect(deep.away(head)).toBeLessThan(4001);
	deep.goHome();
	run(8);
	expect(deep.away(head)).toBeLessThan(0.1);

	expect(deep.travel(ERAS[4])).toBe(100000);
	expect(deep.busy).toBe(true);
	run(8);
	expect(deep.now).toBe(100000);
	expect(deep.busy).toBe(false);
	expect(deep.spread(false)).toBe(false);
	run(4);
	expect(deep.amount).toBe(0);
	expect(deep.active).toBe(true);        // 年代还没拨回来
	deep.travel(0);
	run(10);
	expect(deep.active).toBe(false);
	expect(sky.muted).toEqual({ stars: 0, lines: 0, labels: 0, ground: 0, air: 0 });
	expect(sky.drawing().length).toBe(0);

	deep.spread(true, head); run(4);
	deep.reset();
	expect(deep).toMatchObject({ active: false, amount: 0, open: false });
	expect(sky.muted).toEqual({ stars: 0, lines: 0, labels: 0, ground: 0, air: 0 });
	expect(sky.drawing().length).toBe(0);
	deep.dispose();
	expect(sky.mine().length).toBe(0);
});

test('备数据分在很多帧里;连线跟着天空开着的那一套;换语言名字重写,正写着又换也只留最后的', async ()=>{
	const s = setup({ layers: { constellationLines: false, xingguan: true } });
	s.deep.spread(true, s.head);
	await Promise.resolve(); await Promise.resolve();
	let n = 0;
	while(!s.mesh('names') && n < 500){ s.deep.tick(0.02, { head: s.head }); n += 1; await Promise.resolve(); }
	expect(n).toBeGreaterThan(10);
	const cn = s.mesh('lines').geometry.instanceCount;
	expect(cn).toBeGreaterThan(900);
	s.sky.engine.layers.constellationLines = true; s.run(0.2);
	expect(s.mesh('lines').geometry.instanceCount).toBeGreaterThan(cn + 700);
	s.sky.engine.layers.xingguan = false; s.run(0.2);
	expect(s.mesh('lines').geometry.instanceCount).toBeLessThan(cn);
	canvas.words.length = 0;
	setLang('en'); s.run(0.05);
	setLang('zh'); setLang('en');
	s.run(4);
	expect(s.deep.busy).toBe(false);
	const last = canvas.words.slice(-s.mesh('names').geometry.instanceCount);
	expect(last[0]).toBe('Sun');
	expect(last).toContain('Sirius');
	expect(last.some((w)=>/[\u4e00-\u9fff]/.test(w))).toBe(false);
	s.deep.dispose();
});

test('只换了年代、没散开:地面还画着,底下的星叫地挡住了,指不到;地面收起以后照样指得到', async ()=>{
	const s = setup();
	s.deep.travel(50000);
	await s.until(()=>s.deep.now === 50000 && !s.deep.busy);
	expect(s.deep.amount).toBe(0);
	expect(s.sky.muted.ground).toBe(0);
	const hit = (h)=>s.deep.pick({ origin: { ...HEAD }, direction: s.sky.worldDir(h) });
	const row = s.sky.scn.toHor;
	const upOf = (st)=>{ const { dir } = drift(st.pos, st.move, 0, s.sky.scn.years + 50000); return row[6] * dir[0] + row[7] * dir[1] + row[8] * dir[2]; };
	const { hits, under } = (()=>{ let n = 0, m = 0; for(let az = 0; az < 360; az += 3){ for(let alt = -88; alt < 88; alt += 4){ const st = hit(fromSpherical(az, alt)); if(!st){ continue; } n += 1; if(upOf(st) < -0.006){ m += 1; } } } return { hits: n, under: m }; })();
	expect(hits).toBeGreaterThan(200);
	expect(under).toBe(0);
	s.sky.blocked = false;                                  // 地面变透明了(看着地平线下的一颗)
	expect([...Array(120)].some((_, i)=>{ const st = hit(fromSpherical(i * 3, -40)); return st && upOf(st) < -0.3; })).toBe(true);
	s.deep.dispose();
});

test('两只手一起指:候选的位置只算一份,飞着也不重算;几等按眼睛到星算,不按手', async ()=>{
	const s = setup();
	s.deep.spread(true, s.head);
	await s.until(()=>s.deep.amount === 1 && !s.deep.busy);
	const exp = jest.spyOn(Math, 'exp'), left = { x: -0.25, y: 1.2, z: -0.3 }, right = { x: 0.25, y: 1.2, z: -0.3 }, d = { x: 0, y: 0.6, z: -0.8 };
	s.deep.pick({ origin: left, direction: d });
	const once = exp.mock.calls.length;
	expect(once).toBeGreaterThan(1000);
	for(let k = 0; k < 20; k += 1){
		s.deep.fly({ x: 0, y: 0, z: -1 }, 1);
		s.deep.tick(0.014, { head: s.head });
		s.deep.pick({ origin: left, direction: d });
		s.deep.pick({ origin: right, direction: d });
	}
	expect(exp.mock.calls.length - once).toBeLessThan(200);
	exp.mockRestore();
	// 一颗看不见的暗星,手伸到它跟前也不算亮了
	s.deep.goHome(); s.run(8);
	const i = cat.tiers[0].count - 1, faint = cat.star(0, i), p = s.deep.position(faint), l = gap(p, s.head);
	const u = { x: (p.x - s.head.x) / l, y: (p.y - s.head.y) / l, z: (p.z - s.head.z) / l };
	const hand = { x: p.x - u.x * 0.3, y: p.y - u.y * 0.3, z: p.z - u.z * 0.3 };
	const got = s.deep.pick({ origin: hand, direction: u }, 0.2);
	expect(got === null || got.key !== faint.key).toBe(true);
	s.deep.dispose();
});

test('着色器先在后台编好再接过天空:编好之前天照旧;先备着的点下去就开;换连线、换名字不重编', async ()=>{
	const s = setup();
	const gl = fakeRenderer();
	s.sky.stage.renderer = gl;
	s.deep.warm();
	await s.until(()=>gl.sent.length === 1);
	expect(s.sky.muted).toBe(null);                         // 只是备着:画面不动
	expect(s.deep.active).toBe(false);
	s.deep.spread(true, s.head);
	s.run(3);
	expect(s.sky.muted).toBe(null);
	expect(s.sky.drawing().length).toBe(0);
	expect(s.deep.amount).toBe(0);
	gl.done = true;
	await s.until(()=>s.deep.amount === 1 && s.mesh('names') && s.mesh('names').visible);
	expect(gl.sent).toEqual(['quest-deep-stars', 'quest-deep-lines', 'quest-deep-names']);
	const lines = s.mesh('lines').material, names = s.mesh('names').material;
	s.sky.engine.layers.xingguan = true; s.run(0.2);
	setLang('en'); s.run(3);
	expect(s.mesh('lines').material).toBe(lines);
	expect(s.mesh('names').material).toBe(names);
	expect(canvas.words.slice(-46)).toContain('Sirius');
	expect(gl.sent.length).toBe(3);
	// 编到一半退出
	const c = setup(), gc = fakeRenderer();
	c.sky.stage.renderer = gc;
	c.deep.spread(true, c.head);
	await c.until(()=>gc.sent.length > 0);
	c.deep.dispose();
	expect(()=>c.run(1)).not.toThrow();
	expect(c.sky.mine().length).toBe(0);
	s.deep.dispose();
});
