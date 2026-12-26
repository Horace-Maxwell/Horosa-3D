// 描二十八宿的画面:星按依巴谷编号取星表那一颗;连过的亮、没连的淡;地平线下的不画;拉着的线跟着手;描完亮起;收起干净。
import * as THREE from 'three';
import { createTrace, mansionFigures } from '../xr/mansionTrace';
import { createTraceView } from '../xr/traceView';
import { KIND, createMarks, createStrands, greatArc, headOf, toEnu } from '../xr/skyMarks';
import { starDirection } from '../../components/planetarium/sky/scene';
import { angleBetween, fromHorizon, fromSpherical } from '../../components/planetarium/sky/vec';
import { fakeRenderer } from './helpers/fakeRenderer';
import { realCatalog, smallSky } from './helpers/smallSky';

// 测试环境把 three 换成了万能空壳;这里要真的
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

let cat;
beforeAll(async ()=>{ cat = await realCatalog(2); });
const sin = (deg)=>Math.sin(deg * Math.PI / 180);
const base = { drawn: new Set(), current: null, next: 0, hover: null, celebrate: 0, hideBelow: false, t: 0 };
function setup(name = '参宿'){
	const sky = smallSky({ catalog: cat });
	const fig = mansionFigures({ asterisms: cat.asterisms }).find((f)=>f.name === name);
	const v = createTraceView(sky);
	const show = (o = {}, ver = 1)=>v.show(fig, fig.stars.map(()=>({})), ver, { ...base, ...o });
	const [lines, dots] = sky.mine();
	const rows = (mesh, k)=>{ const a = mesh.geometry.attributes[k]; return Array.from({ length: mesh.geometry.instanceCount }, (_, i)=>Array.from(a.array.slice(i * a.itemSize, (i + 1) * a.itemSize))); };
	return { sky, fig, v, show, lines, dots, rows };
}

test('二十八宿每一宿的星都认得出是星表里哪一颗,画在天空画它的那个方向上', ()=>{
	const { sky, v } = setup();
	const figs = mansionFigures({ asterisms: cat.asterisms });
	expect(figs.length).toBe(28);
	figs.forEach((fig)=>{
		v.show(fig, fig.stars.map(()=>({})), 1, base);
		const { dirs } = v.check();
		fig.stars.forEach((s, i)=>{
			const star = cat.starByHip(s.hip);
			expect([fig.name, s.hip, !!star]).toEqual([fig.name, s.hip, true]);
			expect(angleBetween(dirs[i], starDirection(star.pos, star.move, sky.scn))).toBeLessThan(1e-9);
			expect(angleBetween(dirs[i], fromSpherical(s.ra, s.decl)) * 57.3).toBeLessThan(0.1);       // 编号没认错星
		});
	});
	v.dispose();
	expect(sky.mine().length).toBe(0);
});

test('连过的亮、没连的淡;该点的那颗荡着圈;一共两次绘制', ()=>{
	const s = setup();
	s.show({ drawn: new Set([0]), current: s.fig.lines[0][1], next: s.fig.lines[1][1] });
	expect(s.sky.drawing().length).toBe(2);
	const alpha = s.rows(s.lines, 'a_ink').map((x)=>x[3]);
	expect(new Set(alpha).size).toBe(2);
	expect(Math.max(...alpha)).toBeGreaterThan(Math.min(...alpha) * 4);
	const kinds = s.rows(s.dots, 'a_look').map((x)=>x[1]);
	expect(kinds.filter((k)=>k === KIND.dot).length).toBe(s.fig.stars.length);
	expect(kinds.filter((k)=>k === KIND.beacon).length).toBe(1);
	// 样子没变:线不重传(点每帧在荡,本来就小)
	const ver = s.lines.geometry.attributes.a_a.version;
	for(let k = 0; k < 20; k += 1){ s.show({ drawn: new Set([0]), current: s.fig.lines[0][1], next: s.fig.lines[1][1], t: k / 50 }, k); }
	expect(s.lines.geometry.attributes.a_a.version).toBe(ver);
	s.show({ drawn: new Set([0, 1]) });
	expect(s.lines.geometry.attributes.a_a.version).toBeGreaterThan(ver);
});

// 显卡手上的那一份:照 three 的办法传 —— 换了新数组整份传,没换就只传记下来的那几段,传完把段清掉
function upload(mesh, gpu){
	Object.entries(mesh.geometry.attributes).forEach(([k, a])=>{
		const was = gpu[k];
		if(!was || was.of !== a){ gpu[k] = { of: a, version: a.version, data: a.array.slice() }; return; }
		if(was.version === a.version){ return; }
		if(!a.updateRanges.length){ was.data.set(a.array); }
		a.updateRanges.forEach((r)=>was.data.set(a.array.subarray(r.start, r.start + r.count), r.start));
		a.clearUpdateRanges();
		was.version = a.version;
	});
}
test('捏着连:每连上一段,显卡手上那一份当帧就亮(同一帧里又画手拉的那根,不能把整宿那次的重传顶掉)', ()=>{
	const s = setup(), gpu = {};
	mansionFigures({ asterisms: cat.asterisms }).forEach((fig)=>{
		const t = createTrace(fig), pos = fig.stars.map(()=>({}));
		const frame = ()=>{
			s.v.show(fig, pos, 1, { ...base, drawn: t.drawn, current: t.current, next: t.next() });
			s.v.band(t.current === null ? null : pos, t.current === null ? null : s.sky.seenOfJ2000(s.v.check().dirs[t.next() === null ? t.current : t.next()]));
			upload(s.lines, gpu);
			['a_a', 'a_b', 'a_ink', 'a_look'].forEach((k)=>{ const a = s.lines.geometry.attributes[k], n = s.lines.geometry.instanceCount * a.itemSize; expect([fig.name, t.drawn.size, k, Array.from(gpu[k].data.subarray(0, n))]).toEqual([fig.name, t.drawn.size, k, Array.from(a.array.subarray(0, n))]); });
		};
		frame();
		for(let k = 0; k < 80 && !t.done; k += 1){ t.touch(t.next()); frame(); frame(); }
		expect(t.done).toBe(true);
	});
});

test('地平线下的那颗与连着它的线不画;从外面看时都画;调用方说没有的也不画', ()=>{
	const s = setup();
	s.sky.seenOfJ2000 = (d)=>(angleBetween(d, s.v.check().dirs[2]) < 1e-9 ? fromHorizon(90, -5) : fromHorizon(90, 30));
	s.show();
	const all = [s.lines.geometry.instanceCount, s.dots.geometry.instanceCount];
	s.show({ hideBelow: true });
	expect(s.dots.geometry.instanceCount).toBe(all[1] - 1);
	expect(s.lines.geometry.instanceCount).toBeLessThan(all[0]);
	s.v.show(s.fig, s.fig.stars.map((_, i)=>(i === 0 ? null : {})), 2, { ...base, next: null });
	expect(s.dots.geometry.instanceCount).toBe(s.fig.stars.length - 1);
});

test('手拉着的线:从当前那颗到手指着的地方,跟着手走,松手就没;描完:整宿亮起、荡出圈,慢慢落回', ()=>{
	const s = setup();
	const cur = s.fig.lines[0][0];
	s.show({ current: cur });
	const fixed = s.lines.geometry.instanceCount;
	const to = fromHorizon(200, 40);
	s.v.band(to, to);
	const n = s.lines.geometry.instanceCount;
	expect(n).toBeGreaterThan(fixed);
	const ends = s.rows(s.lines, 'a_b');
	expect(angleBetween(s.sky.seenOfJ2000(ends[n - 1]), to)).toBeLessThan(1e-3);
	expect(angleBetween(s.rows(s.lines, 'a_a')[fixed], s.v.check().dirs[cur])).toBeLessThan(1e-3);
	s.v.band(to, s.sky.worldDir(fromHorizon(210, 40)));                 // 场景里的方向也收
	expect(angleBetween(s.sky.seenOfJ2000(s.rows(s.lines, 'a_b')[s.lines.geometry.instanceCount - 1]), fromHorizon(210, 40))).toBeLessThan(1e-3);
	s.v.band(null, null);
	expect(s.lines.geometry.instanceCount).toBe(fixed);
	s.show({ drawn: new Set(s.fig.lines.map((_, i)=>i)), next: null, celebrate: 0.8 });
	expect(s.rows(s.dots, 'a_look').filter((x)=>x[1] === KIND.ring).length).toBe(s.fig.stars.length);
	expect(new Set(s.rows(s.lines, 'a_ink').map((x)=>x[3])).size).toBe(1);
	expect(s.lines.material.uniforms.u_flow.value.z).toBeGreaterThan(0);
	s.show({ celebrate: 0 });
	expect(s.lines.material.uniforms.u_flow.value.z).toBe(0);
	s.v.hide();
	expect(s.sky.drawing().length).toBe(0);
	expect(s.v.check().on).toBe(false);
});

test('大圆切小段、手指着的地方换成地平方向', ()=>{
	const a = fromHorizon(10, 0);
	const b = fromHorizon(70, 0);
	const pts = greatArc(a, b, 0.1);
	expect(pts.length).toBe(12);
	pts.slice(1).forEach((p, i)=>{ expect(angleBetween(p, pts[i])).toBeLessThan(0.1); expect(Math.hypot(...p)).toBeCloseTo(1, 12); expect(p[2]).toBeCloseTo(0, 12); });
	expect(greatArc(a, a)).toEqual([a, a]);
	const sky = smallSky({ yaw: 0.9 });
	const h = fromHorizon(130, 25);
	const near = (x)=>x.forEach((v, k)=>expect(v).toBeCloseTo(h[k], 9));
	near(toEnu(sky, h));
	near(toEnu(sky, { enu: h }));
	near(toEnu(sky, sky.worldDir(h)));
	near(toEnu(sky, sky.worldAt(h)));
	expect(toEnu(sky, null)).toBe(null);
	expect(headOf(sky).y).toBeCloseTo(1.6, 9);
	expect(h[2]).toBeCloseTo(sin(25), 12);
});

test('线多了自动换大一号的数组,前面的不丢;粗细按格存', ()=>{
	const sky = smallSky();
	const s = createStrands(sky);
	for(let i = 0; i < 100; i += 1){ s.add(fromHorizon(i, 10), fromHorizon(i + 1, 10), { color: [1, 0.5, 0], width: 2, glow: 3 }); }
	s.commit();
	expect(s.count).toBe(100);
	const a = s.at('a_a').array;
	fromHorizon(3, 10).forEach((x, k)=>expect(a[9 + k]).toBeCloseTo(x, 6));
	expect(Array.from(s.at('a_look').array.slice(0, 2))).toEqual([2, 3]);
	expect(s.mesh).toBeInstanceOf(THREE.Mesh);
	// 没画出来的几帧里一直在改:要传的并成一段,不越攒越长;换大一号的数组时,旧的那份先放掉
	const b = s.at('a_b');
	for(let k = 0; k < 50; k += 1){ s.commit(k % 90); }
	expect(b.updateRanges).toEqual([{ start: 0, count: 300 }]);
	const freed = [];
	s.mesh.geometry.addEventListener('dispose', ()=>freed.push(s.at('a_b')));
	for(let i = 0; i < 100; i += 1){ s.add(fromHorizon(i, 10), fromHorizon(i + 1, 10), { color: [1, 0.5, 0] }); }
	expect(freed[0]).toBe(b);
	s.reset(); s.commit();
	expect(s.visible).toBe(false);
	s.dispose();
	expect(sky.mine().length).toBe(0);
});

test('线与点的着色器先在后台编好才拿出来画;一直不回话,过两秒半照画', ()=>{
	const now = jest.spyOn(performance, 'now');
	let t = 0;
	now.mockImplementation(()=>t);
	const make = ()=>{
		const sky = smallSky({ catalog: cat }), gl = fakeRenderer();
		sky.stage.renderer = gl;
		const s = createStrands(sky), m = createMarks(sky);
		const frame = ()=>{ s.fade(1); m.clock(1); return [s.visible, m.visible]; };
		s.add(fromHorizon(10, 20), fromHorizon(12, 20), { color: [1, 1, 1] }); s.commit();
		m.add(fromHorizon(10, 20), { color: [1, 1, 1] }); m.commit();
		return { gl, frame };
	};
	const a = make();
	for(let k = 0; k < 20; k += 1){ expect(a.frame()).toEqual([false, false]); }
	expect(a.gl.sent.length).toBe(2);
	a.gl.done = true;
	expect(a.frame()).toEqual([true, true]);
	expect(a.gl.sent.length).toBe(2);
	const b = make();
	t = 2400;
	expect(b.frame()).toEqual([false, false]);
	t = 2600;
	expect(b.frame()).toEqual([true, true]);
	now.mockRestore();
});
