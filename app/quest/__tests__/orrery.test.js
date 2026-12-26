// 太阳系模型:压缩后次序与方向不变、不左右反;内圈按真实比例;环上的光点 = 从地球看过去的黄经,在真的留日期掉头(逆行);
// 位置与天文馆一致;名字不叠;摆在人面前;备料与编着色器不占住哪一帧、编好才亮;换摆法、收起、释放干净。
import * as THREE from 'three';
import { INNER, ORRERY_R, EDGE, bearing, createOrrery, eqToModel, helioOf, liftTags, place, spread } from '../xr/orrery';
import { PLANET_IDS, geoLongitude, helio, precession, retrograde } from '../xr/planets';
import { orreryCaption } from '../xr/skyRigSpace';
import { setLang } from '../questI18n';
import { fakeRenderer } from './helpers/fakeRenderer';
import { smallSky, fakeCanvas } from './helpers/smallSky';

// 测试环境把 three 换成了万能空壳;这里要真的
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

let canvas;
beforeEach(()=>{ canvas = fakeCanvas(); });
afterEach(()=>{ canvas.restore(); setLang('zh'); });
const JD = 2461396.8;
const vec = (a)=>new THREE.Vector3(...a);
const wrap = (d)=>((d + 540) % 360 + 360) % 360 - 180;
const HEAD = { x: 0, y: 1.6, z: 0 };
// 备料是一帧一小步:一直叫到亮出来
const until = (o, at)=>{ for(let k = 0; k < 60 && !o.check().drawn; k += 1){ o.tick(at); } expect(o.check().drawn).toBe(true); };
// 环上的光点此刻摆在哪(从太阳量,模型的架子)
const dotOf = (o)=>{ const { a_at: a, a_box: b } = o.node.getObjectByName('quest-orrery-halo').geometry.attributes; return { r: Math.hypot(a.getX(1), a.getZ(1)), y: a.getY(1), lon: Math.atan2(-a.getZ(1), a.getX(1)) * 180 / Math.PI, on: b.getZ(1) }; };

test('离太阳越远画得越远;都在外沿以内;内圈的距离成正比,方向与黄道坐标一致', ()=>{
	let last = 0;
	PLANET_IDS.forEach((id)=>{
		const p = place('all', helio(id, JD));
		const r = Math.hypot(...p);
		expect(r).toBeLessThan(ORRERY_R * 1.12);
		if(id !== 'Pluto'){ expect(r).toBeGreaterThan(last); last = r; }
		const h = helio(id, JD);
		expect(Math.atan2(-p[2], p[0])).toBeCloseTo(Math.atan2(h[1], h[0]), 9);
	});
	expect(spread('inner', 1.5) / spread('inner', 0.75)).toBeCloseTo(2, 9);
	INNER.forEach((id)=>expect(Math.hypot(...place('inner', helio(id, JD)))).toBeLessThan(ORRERY_R));
});

test('不左右反:从黄道北往下看(y 朝着人)都逆时针走;赤道与黄道换到模型里是同一副架子', ()=>{
	const up = new THREE.Vector3(0, 1, 0);
	PLANET_IDS.forEach((id)=>{
		const a = vec(place('all', helio(id, JD)));
		const b = vec(place('all', helio(id, JD + 5)));
		expect(a.clone().cross(b).dot(up)).toBeGreaterThan(0);      // 右手系里绕 +y 正转 = 从上往下看逆时针
	});
	const [x, y, z] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((e)=>vec(eqToModel(e)));
	expect(x.clone().cross(y).distanceTo(z)).toBeLessThan(1e-6);
	expect(z.y).toBeCloseTo(Math.cos(23.4392911 * Math.PI / 180), 6);      // 天极离黄道北 23.4 度
	expect(x.toArray().map((v)=>Math.round(v * 1e6) / 1e6 + 0)).toEqual([1, 0, 0]);
});

test('位置取天文馆此刻算好的:与近似根数差不到半度;天象里没有的就用根数', ()=>{
	const { scn } = smallSky();
	PLANET_IDS.forEach((id)=>{
		const a = vec(helioOf(id, scn.jd, scn));
		const b = vec(helio(id, scn.jd));
		expect(a.angleTo(b) * 180 / Math.PI).toBeLessThan(0.5);
		expect(a.length() / b.length()).toBeGreaterThan(0.98);
		expect(a.length() / b.length()).toBeLessThan(1.02);
	});
	expect(helioOf('Mars', JD, { bodies: {} })).toEqual(helio('Mars', JD));
	expect(helioOf('Pluto', JD, { bodies: { Sun: { geo: [0, -1, 0] } } })).toEqual(helio('Pluto', JD));
});

test('环上的光点 = 从地球看过去的黄经(水、金、火,走上几年都是);不是把视线延长到环上那个差三十度的数', ()=>{
	const o = createOrrery({ overlay: new THREE.Scene(), name: (id)=>id });
	o.set('inner');
	o.put(HEAD, 0);
	until(o, { jd: JD, dt: 0.01 });
	let far = 0;
	['Mercury', 'Venus', 'Mars'].forEach((id)=>{
		o.aim(id);
		for(let d = 0; d < 1500; d += 9){
			const jd = JD + d;
			o.tick({ jd, dt: 0.01 });
			const dot = dotOf(o), true_ = geoLongitude(id, jd) * 180 / Math.PI;
			expect(dot.r).toBeCloseTo(EDGE, 5);
			expect(dot).toMatchObject({ y: 0, on: 1 });
			expect(Math.abs(wrap(dot.lon - true_))).toBeLessThan(1e-3);
			expect(Math.abs(wrap(o.lon - true_ - precession(jd)))).toBeLessThan(1e-3);
			// 旧办法:视线延长到以太阳为心的环上
			const e = place('inner', helio('Earth', jd)), m = place('inner', helio(id, jd)), dx = m[0] - e[0], dz = m[2] - e[2], A = dx * dx + dz * dz, h = e[0] * dx + e[2] * dz;
			const t = (Math.sqrt(h * h - A * (e[0] * e[0] + e[2] * e[2] - EDGE * EDGE)) - h) / A;
			far = Math.max(far, Math.abs(wrap(Math.atan2(-(e[2] + dz * t), e[0] + dx * t) * 180 / Math.PI - true_)));
		}
	});
	expect(far).toBeGreaterThan(20);
	o.set('all');
	o.tick({ jd: JD, dt: 0.01 });
	expect(o.lon).toBeNull();
	expect(dotOf(o).on).toBe(0);
	o.dispose();
});

test('光点真的倒着走:2027 年火星 1 月 10 日掉头、4 月 1 日再掉头(与引擎算的留日期一致);那一段路是粉的,往前的是金的', ()=>{
	const o = createOrrery({ overlay: new THREE.Scene(), name: (id)=>id });
	o.set('inner');
	o.put(HEAD, 0);
	const start = 2461371;
	until(o, { jd: start, dt: 0.01 });
	const turns = [];
	let was = dotOf(o).lon, way = 0;
	let rose = null;                                           // 粉的那段从哪天开始有
	for(let jd = start + 1; jd < start + 210; jd += 1){
		o.tick({ jd, dt: 0.01 });
		const now = dotOf(o).lon, d = Math.sign(wrap(now - was));
		if(way && d !== way){ turns.push(jd - 1); }
		expect(o.retro).toBe(retrograde('Mars', jd));
		way = d; was = now;
		const beam = o.node.getObjectByName('quest-orrery-beam').geometry, ink = beam.attributes.a_ink;
		for(let i = 0; i < beam.instanceCount; i += 1){ if(rose === null && ink.getX(i) === 1 && ink.getY(i) < 0.5 && ink.getZ(i) > 0.5){ rose = jd; } }
	}
	expect(turns.length).toBe(2);
	expect(Math.abs(turns[0] - 2461416)).toBeLessThan(2);      // 2027-01-10
	expect(Math.abs(turns[1] - 2461497)).toBeLessThan(2);      // 2027-04-01
	expect(rose - turns[0]).toBeGreaterThanOrEqual(0);
	expect(rose - turns[0]).toBeLessThan(3);
	expect(o.check().trail).toBeGreaterThan(100);              // 五个月的路都在:看得见拐回来的那个弯
	o.dispose();
});

test('刻度从当日的春分点数起:换了年代,数字与刻度一起挪;与天文馆的黄经同一把尺子', ()=>{
	const o = createOrrery({ overlay: new THREE.Scene(), name: (id)=>id });
	o.set('inner');
	o.put(HEAD, 0);
	until(o, { jd: JD, dt: 0.01 });
	const zero = ()=>{ const a = o.node.getObjectByName('quest-orrery-tags').geometry.attributes.a_at; return Math.atan2(-a.getZ(10), a.getX(10)) * 180 / Math.PI; };      // 「0°」那一格
	[[JD, 0.38], [2159358, -11.1]].forEach(([jd, p])=>{
		o.tick({ jd, dt: 0.01 });
		expect(zero()).toBeCloseTo(-p, 0);
		expect(Math.abs(zero() + precession(jd))).toBeLessThan(0.08);      // 十年才重画一次:差不到五分之一根刻度线
	});
	// 天文馆那边:从 J2000 方向换到当日黄道
	[0, 2, 3].forEach((i)=>{
		const { scn } = smallSky({ i }), d = scn.bodies.Jupiter.dir;
		const hor = [0, 3, 6].map((k)=>scn.toHor[k] * d[0] + scn.toHor[k + 1] * d[1] + scn.toHor[k + 2] * d[2]), ecl = [0, 1].map((k)=>scn.eclToHor[k] * hor[0] + scn.eclToHor[k + 3] * hor[1] + scn.eclToHor[k + 6] * hor[2]);
		const m = eqToModel(d);
		expect(Math.abs(wrap(Math.atan2(-m[2], m[0]) * 180 / Math.PI + precession(scn.jd) - Math.atan2(ecl[1], ecl[0]) * 180 / Math.PI))).toBeLessThan(0.06);
	});
	o.dispose();
});

test('名字叠着的往上挪到刚好不叠,不叠的不动', ()=>{
	const tag = (x, y)=>({ x, y, w: 0.06, h: 0.02 });
	const list = [tag(0, 0), tag(0.01, 0.004), tag(0.02, 0.006), tag(0.5, 0)];
	const up = liftTags(list);
	expect(up[0]).toBe(0);
	expect(up[3]).toBe(0);
	const put = list.map((t, i)=>({ ...t, y: t.y + up[i] }));
	put.forEach((a, i)=>put.slice(i + 1).forEach((b)=>expect(Math.abs(a.x - b.x) >= 0.06 - 1e-9 || Math.abs(a.y - b.y) >= 0.02 - 1e-9).toBe(true)));
});

test('摆在人面前一米二、比眼睛低,远的那边抬高;朝向给转角或给视线都一样', ()=>{
	const overlay = new THREE.Scene();
	const o = createOrrery({ overlay });
	const yaw = 0.7;
	o.put({ x: 1, y: 1.6, z: 2 }, yaw);
	const a = o.node.matrixWorld.clone();
	o.put({ x: 1, y: 1.6, z: 2 }, { x: -Math.sin(yaw), z: -Math.cos(yaw) });
	o.node.matrixWorld.elements.forEach((v, i)=>expect(v).toBeCloseTo(a.elements[i], 9));
	expect(Math.hypot(o.node.position.x - 1, o.node.position.z - 2)).toBeCloseTo(1.2, 9);
	expect(o.node.position.y).toBeCloseTo(1.4, 9);
	const far = o.node.localToWorld(new THREE.Vector3(0, 0, -EDGE));
	const near = o.node.localToWorld(new THREE.Vector3(0, 0, EDGE));
	expect(far.y).toBeGreaterThan(near.y);
	expect(Math.hypot(far.x - 1, far.z - 2)).toBeGreaterThan(Math.hypot(near.x - 1, near.z - 2));
	o.put({ x: 0, y: 0.5, z: 0 }, 0);
	expect(o.node.position.y).toBeCloseTo(0.6, 9);       // 坐得很低也不沉到地里
	o.dispose();
});

test('建、换摆法、选视线对象、收起、释放干净', ()=>{
	const overlay = new THREE.Scene();
	const o = createOrrery({ overlay, name: (id)=>id });
	const mesh = (n)=>o.node.getObjectByName(`quest-orrery-${n}`);
	expect(o.node.children.length).toBe(0);              // 没用到就不建
	expect(o.set('nonsense')).toBe('off');
	expect(o.set('all')).toBe('all');
	o.put({ x: 0, y: 1.6, z: 0 }, 0);
	expect(o.check().drawn).toBe(false);
	until(o, { jd: JD, moonDir: [1, 0, 0], dt: 0.01, text: ()=>'x' });
	expect(o.check()).toMatchObject({ mode: 'all', drawn: true, lon: null });
	expect(o.check().draws).toBeLessThanOrEqual(8);
	// 哪颗画了多大:编号 = 太阳、九颗、月亮
	const size = (id)=>mesh('balls').geometry.attributes.a_at.getW(['Sun', ...PLANET_IDS, 'Moon'].indexOf(id));
	const order = ['Pluto', 'Mercury', 'Mars', 'Venus', 'Earth', 'Neptune', 'Uranus', 'Saturn', 'Jupiter'];
	order.slice(1).forEach((id, i)=>expect(size(id)).toBeGreaterThan(size(order[i])));
	expect(size('Moon')).toBeGreaterThan(0);
	expect(mesh('ring').visible).toBe(true);
	o.set('inner');
	expect(o.node.visible).toBe(false);                  // 摆好第一帧才亮出来
	expect(o.aim('Jupiter')).toBe(false);
	expect(o.aim('Earth')).toBe(false);
	expect(o.aim('Venus')).toBe(true);
	expect(o.aim('Venus')).toBe(false);
	for(let k = 0; k < 5; k += 1){ o.tick({ jd: JD + k, dt: 0.01 }); }
	expect(o.check()).toMatchObject({ target: 'Venus', trail: 5, drawn: true });
	expect(size('Jupiter')).toBe(0);
	expect(size('Moon')).toBe(0);                        // 没给月亮的方向就不画它
	expect(mesh('ring').visible).toBe(false);
	// 光点的方向 = 地球到金星的方向
	const { earth, target3 } = o.check();
	expect(dotOf(o).lon * Math.PI / 180).toBeCloseTo(bearing(earth, target3), 5);
	o.tick({ jd: JD + 400, dt: 0.01 });
	expect(o.check().trail).toBe(1);                     // 跳得远:从头记
	o.set('off');
	expect(o.node.visible).toBe(false);
	const kept = [];
	o.node.children.forEach((m)=>{ kept.push(m.geometry, m.material); });
	const gone = new Set();
	kept.forEach((x)=>x.addEventListener('dispose', ()=>gone.add(x)));
	o.dispose();
	expect(gone.size).toBe(new Set(kept).size);
	expect(overlay.children.length).toBe(0);
});

test('时刻没动就不重传位置;说明只在字变了时重写,换语言把名字与说明都重写', ()=>{
	const overlay = new THREE.Scene();
	const o = createOrrery({ overlay });
	o.set('all');
	o.put({ x: 0, y: 1.6, z: 0 }, 0);
	const text = ()=>orreryCaption('all', 'Mars', '2026-12-22');
	until(o, { jd: JD, dt: 0.02, text });
	o.tick({ jd: JD, dt: 0.02, text });
	const at = o.node.getObjectByName('quest-orrery-balls').geometry.attributes.a_at;
	const orbits = o.node.getObjectByName('quest-orrery-orbits').geometry.attributes.a_a;
	const was = [at.version, orbits.version, canvas.words.length];
	for(let k = 0; k < 30; k += 1){ o.tick({ jd: JD, dt: 0.02, text }); }
	expect([at.version, orbits.version, canvas.words.length]).toEqual(was);
	o.tick({ jd: JD + 1, dt: 0.3, text });
	expect(at.version).toBeGreaterThan(was[0]);
	expect(orbits.version).toBe(was[1]);
	expect(canvas.words).toContain('地球');
	setLang('en');
	o.tick({ jd: JD + 1, dt: 0.01, text });
	expect(canvas.words.slice(was[2])).toEqual(expect.arrayContaining(['Earth', 'Mars', 'Jupiter', '2026-12-22   order and directions are real, distances are squeezed']));
	o.dispose();
	const n = canvas.words.length;
	setLang('zh');
	expect(canvas.words.length).toBe(n);                 // 释放以后不再听
	expect(orreryCaption('inner', 'Mars', '2026-12-22', 134.7)).toBe('2026-12-22  从地球看,火星在黄经 134°(环上的光点)');
	expect(orreryCaption('inner', 'Mars', '2027-02-10', 131.2, true)).toBe('2027-02-10  从地球看,火星在黄经 131°,正在逆行');
	setLang('en');
	expect(orreryCaption('inner', 'Mars', '2026-12-22', 134.7)).toBe('2026-12-22   From Earth, Mars is at 134° (the bright dot)');
	expect(orreryCaption('inner', 'Mars', '2027-02-10', 131.2, true)).toBe('2027-02-10   From Earth, Mars is at 131°, now retrograde');
});

test('头一回打开:一帧只交一个着色器给后台编,编好之前藏着、不卡;先备着的点下去马上亮;显卡一直不回话就照画', ()=>{
	const now = jest.spyOn(performance, 'now');
	let t = 1000;
	now.mockImplementation(()=>t);
	const open = (o, r, n)=>{ let most = 0, shown = 0; for(let k = 0; k < n; k += 1){ const was = r.sent.length; o.tick({ jd: JD, dt: 0.014 }); most = Math.max(most, r.sent.length - was); shown += o.check().drawn ? 1 : 0; } return { most, shown }; };
	const make = ()=>{ const r = fakeRenderer(), o = createOrrery({ overlay: new THREE.Scene(), renderer: r, name: (id)=>id }); return [o, r]; };
	const [o, r] = make();
	o.set('all');
	expect(r.sent.length).toBe(0);                      // 点下去那一帧什么也没建
	o.put(HEAD, 0);
	expect(open(o, r, 40)).toEqual({ most: 1, shown: 0 });
	expect(new Set(r.sent)).toEqual(new Set(['disc', 'balls', 'orbits', 'ring', 'halo', 'tags', 'note'].map((n)=>`quest-orrery-${n}`)));      // 视线与轨道是同一个着色器
	r.done = true;
	expect(open(o, r, 2).shown).toBeGreaterThan(0);
	o.dispose();
	// 先备着
	const [a, ra] = make();
	ra.done = true;
	for(let k = 0; k < 40; k += 1){ a.ahead(); }
	expect(a.node.visible).toBe(false);
	a.set('inner');
	a.put(HEAD, 0);
	a.tick({ jd: JD, dt: 0.014 });
	expect(a.check().drawn).toBe(true);
	a.dispose();
	// 不回话
	const [b, rb] = make();
	b.set('all');
	expect(open(b, rb, 40).shown).toBe(0);
	t += 3000;
	expect(open(b, rb, 9).shown).toBeGreaterThan(0);
	b.dispose();
	// 编到一半退出:不再去问已经收掉的材质
	const [c, rc] = make();
	c.set('all');
	open(c, rc, 6);
	c.dispose();
	expect(()=>c.tick({ jd: JD, dt: 0.014 })).not.toThrow();
	now.mockRestore();
});
