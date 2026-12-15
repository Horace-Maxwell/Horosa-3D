// 播放时隔一阵才整套重投影、其余各帧转整片天空(xr/skyTurn):用天文馆真的重投影代码 + 真 Babylon(NullEngine)对照 ——
// 转出来的世界位置与整套重投影一遍的位置一致;地平圈等固定在地面上的不动;暂停 / 单步照旧整套做;退出后图层结构还原。
import path from 'path';

let B;
let projection;
let skyTurn;
beforeAll(()=>{
	// eslint-disable-next-line global-require
	B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
	window.BABYLON = B;
	// eslint-disable-next-line global-require
	projection = require('../../components/planetarium/babylon/rendererProjection').rendererProjectionMethods;
	// eslint-disable-next-line global-require
	skyTurn = require('../xr/skyTurn');
});

const installed = [];
const install = (...a)=>{ const t = skyTurn.installSkyTurn(...a); installed.push(t); return t; };
afterEach(()=>{ installed.splice(0).forEach((t)=>t.dispose()); });

const JD = 2460000.25;
const OBS = { lat: 39.9, lon: 116.4 };
const at = (jd)=>({ jdn: jd });

function world({ refraction = false } = {}){
	const scene = new B.Scene(new B.NullEngine());
	new B.FreeCamera('c', new B.Vector3(0, 0, 0), scene);
	const r = {
		...projection,
		scene,
		groups: [], projectableMeshes: [], projectableLines: [], followMeshes: [], bodyMeshes: {},
		starPcs: null, starMesh: null, starCatalog: [], layers: {},
		viewMode: 'ground',
		lastData: { observer: OBS },
		layerAllowsMesh: ()=>true,
		showBelowHorizon: ()=>true,
		refractionActive: ()=>refraction,
		setReadoutContext(jd, o){ this._readoutJd = jd; if(o){ this._readoutObserver = o; } },
		skyModeFromSunAlt: ()=>'night',
		updateSky(){},
	};
	const group = (name)=>{ const g = new B.TransformNode(name, scene); r.groups.push(g); return g; };
	const star = (name, g, ra, decl, opt)=>{
		const m = new B.Mesh(name, scene);
		m.parent = g;
		r.registerProjectableMesh(m, { ra, decl }, 700, opt);
		return m;
	};
	return { scene, r, group, star };
}
const pos = (m)=>{ m.computeWorldMatrix(true); let p = m.parent; const chain = []; while(p){ chain.unshift(p); p = p.parent; } chain.forEach((n)=>n.computeWorldMatrix(true)); m.computeWorldMatrix(true); const a = m.getAbsolutePosition(); return [a.x, a.y, a.z]; };
const angle = (a, b)=>{
	const d = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b));
	return Math.acos(Math.min(1, Math.max(-1, d))) * 180 / Math.PI;
};
// 可控的钟:每次整套重投影花 costMs
function clocked(r, costMs){
	let t = 0;
	const orig = r.updateProjectedTime;
	let fulls = 0;
	r.updateProjectedTime = function(...a){ fulls += 1; t += costMs; return orig.apply(this, a); };
	return { clock: ()=>t, pass: (ms)=>{ t += ms; }, fulls: ()=>fulls };
}

test('隔帧转出来的位置 = 整套重投影的位置(无折射时逐点一致),光晕名牌跟着', ()=>{
	const w = world();
	const g = w.group('starname-layer');
	const pts = [[0, 0], [83, -5], [213, 19], [37, 89], [300, -60]].map(([ra, d], i)=>w.star(`s${i}`, g, ra, d));
	const c = clocked(w.r, 15);
	const turn = install(B, w.r, { clock: c.clock });
	turn.playing(()=>w.r.updateProjectedTime(at(JD), {}));
	expect(c.fulls()).toBe(1);
	const start = pts.map(pos);
	c.pass(50);
	turn.playing(()=>w.r.updateProjectedTime(at(JD + 0.01), {}));   // 14 分钟后:天转了 3.6°
	expect(c.fulls()).toBe(1);
	expect(turn.turning).toBe(true);
	const turned = pts.map(pos);
	expect(angle(start[0], turned[0])).toBeGreaterThan(3);
	w.r.updateProjectedTime(at(JD + 0.01), {});   // 播放之外的调用:整套
	expect(c.fulls()).toBe(2);
	expect(turn.turning).toBe(false);
	pts.map(pos).forEach((p, i)=>expect(angle(p, turned[i])).toBeLessThan(1e-3));
});

test('带大气折射:隔 0.3 秒(3600 倍)之内差不到半度,到点就整套补上', ()=>{
	const w = world({ refraction: true });
	const g = w.group('starname-layer');
	const pts = [];
	for(let ra = 0; ra < 360; ra += 10){ for(let d = -80; d <= 80; d += 20){ pts.push(w.star(`s${ra}_${d}`, g, ra, d)); } }
	const c = clocked(w.r, 30);
	const turn = install(B, w.r, { clock: c.clock });
	turn.playing(()=>w.r.updateProjectedTime(at(JD), {}));
	const dt = skyTurn.TURN_MAX_MS / 1000 * 3600 / 86400;
	c.pass(skyTurn.TURN_MAX_MS - 1);
	turn.playing(()=>w.r.updateProjectedTime(at(JD + dt), {}));
	expect(c.fulls()).toBe(1);
	const turned = pts.map(pos);
	c.pass(2);
	turn.playing(()=>w.r.updateProjectedTime(at(JD + dt), {}));
	expect(c.fulls()).toBe(2);
	// 地平以上(地平下约 1° 处折射公式自己有个断点,在地面底下看不见)
	const up = pts.map((m, i)=>[pos(m), turned[i]]).filter(([p])=>p[1] > 0);
	expect(up.length).toBeGreaterThan(100);
	expect(Math.max(...up.map(([p, q])=>angle(p, q)))).toBeLessThan(0.5);
});

test('同一层里固定在地面上的(地平圈)不跟着转;退出后父子关系还原、节点拆掉', ()=>{
	const w = world();
	const g = w.group('overlay-layer');
	const horizon = new B.Mesh('horizon', w.scene);
	horizon.parent = g;
	horizon.position.set(100, 0, 0);
	const ecl = w.star('ecliptic', g, 90, 23);
	const c = clocked(w.r, 15);
	const turn = install(B, w.r, { clock: c.clock });
	turn.playing(()=>w.r.updateProjectedTime(at(JD), {}));
	const before = pos(ecl);
	c.pass(50);
	turn.playing(()=>w.r.updateProjectedTime(at(JD + 0.02), {}));
	expect(pos(horizon)).toEqual([100, 0, 0]);
	expect(angle(before, pos(ecl))).toBeGreaterThan(3);
	expect(g.getChildMeshes().map((m)=>m.name).sort()).toEqual(['ecliptic', 'horizon']);   // 图层开关按整层的网格找,照旧找得到
	turn.dispose();
	expect(ecl.parent).toBe(g);
	expect(g.getChildren(undefined, true)).toHaveLength(2);
	expect(Object.prototype.hasOwnProperty.call(w.r, 'updateProjectedTime')).toBe(true);   // 还是装上之前那一份
	expect(angle(before, pos(ecl))).toBeLessThan(1e-3);
});

test('播放中重建图层(网格个数不变):新网格接着转', ()=>{
	const w = world();
	let g = w.group('su28-layer');
	let s = w.star('a', g, 10, 10);
	const c = clocked(w.r, 15);
	const turn = install(B, w.r, { clock: c.clock });
	turn.playing(()=>w.r.updateProjectedTime(at(JD), {}));
	g.dispose();
	w.r.groups = []; w.r.projectableMeshes = [];
	g = w.group('su28-layer');
	s = w.star('a', g, 10, 10);
	turn.playing(()=>w.r.updateProjectedTime(at(JD), {}));
	c.pass(400);
	turn.playing(()=>w.r.updateProjectedTime(at(JD), {}));
	const p0 = pos(s);
	c.pass(30);
	turn.playing(()=>w.r.updateProjectedTime(at(JD + 0.01), {}));
	expect(angle(p0, pos(s))).toBeGreaterThan(3);
});

test('花得少的每帧照做;花得多的每秒至多三四次', ()=>{
	expect(skyTurn.turnInterval(1)).toBe(0);
	expect(skyTurn.turnInterval(3)).toBe(skyTurn.TURN_MIN_MS);
	expect(skyTurn.turnInterval(15)).toBe(240);
	expect(skyTurn.turnInterval(80)).toBe(skyTurn.TURN_MAX_MS);
});

test('公告板名牌(父节点在转)位置跟着、字仍朝着人', ()=>{
	const w = world();
	const g = w.group('asterism-xingguan-layer');
	const s = w.star('label', g, 40, 10);
	s.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
	w.scene.activeCamera.computeWorldMatrix(true);
	const c = clocked(w.r, 15);
	const turn = install(B, w.r, { clock: c.clock });
	turn.playing(()=>w.r.updateProjectedTime(at(JD), {}));
	c.pass(50);
	turn.playing(()=>w.r.updateProjectedTime(at(JD + 0.02), {}));
	const turned = pos(s);
	const rotTurned = Array.from(s.getWorldMatrix().m).slice(0, 11);
	w.r.updateProjectedTime(at(JD + 0.02), {});
	expect(angle(turned, pos(s))).toBeLessThan(1e-3);
	Array.from(s.getWorldMatrix().m).slice(0, 11).forEach((v, i)=>expect(v).toBeCloseTo(rotTurned[i], 5));
	turn.dispose();
	expect(B.TransformNode.BillboardUseParentOrientation).toBe(false);
});

test('播放前就分好:地平圈与十二宫线同在一层(够合并的条数),合并出来的带子也跟着转;开关按原图层名认', ()=>{
	// eslint-disable-next-line global-require
	const { installSkyLines } = require('../xr/skyLines');
	const w = world();
	const g = w.group('overlay-layer');
	const line = (name)=>{ const m = B.MeshBuilder.CreateLines(name, { points: [new B.Vector3(0, 0, 100), new B.Vector3(10, 0, 100), new B.Vector3(20, 5, 100)], updatable: true }, w.scene); m.parent = g; return m; };
	const fixed = ['horizon', 'meridian'].map(line);
	const houses = Array.from({ length: 12 }, (_, i)=>line(`house-${i}`));
	houses.forEach((m)=>w.r.registerProjectableLine(m, [[0, 0], [10, 0], [20, 5]].map(([ra, decl])=>({ ra, decl })), 700));
	const c = clocked(w.r, 15);
	const turn = install(B, w.r, { clock: c.clock });
	const lines = installSkyLines(B, w.scene, {});
	w.scene.onBeforeRenderObservable.notifyObservers(w.scene);
	const band = w.scene.meshes.find((m)=>m.metadata && m.metadata.bundle);
	expect(band).toBeTruthy();
	expect(band.parent).toBe(houses[0].parent);
	expect(band.parent).not.toBe(g);
	expect(houses[0].parent.name.indexOf('overlay-layer')).toBe(0);   // 天文馆按父节点名字的开头认图层
	expect(fixed[0].parent).toBe(g);
	turn.playing(()=>w.r.updateProjectedTime(at(JD), {}));
	c.pass(50);
	turn.playing(()=>w.r.updateProjectedTime(at(JD + 0.01), {}));
	expect(turn.turning).toBe(true);
	const q = band.parent.rotationQuaternion;
	expect(2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180 / Math.PI).toBeCloseTo(3.61, 1);
	lines.dispose();
});

test('已经合并好的组,里面的线换了父节点:按新父节点重新合并,旧的拆掉', ()=>{
	// eslint-disable-next-line global-require
	const { installSkyLines } = require('../xr/skyLines');
	const w = world();
	const g = w.group('overlay-layer');
	const h = w.group('other');
	const all = Array.from({ length: 10 }, (_, i)=>{ const m = B.MeshBuilder.CreateLines(`l${i}`, { points: [new B.Vector3(0, 0, 100), new B.Vector3(10, 0, 100)], updatable: true }, w.scene); m.parent = g; return m; });
	const lines = installSkyLines(B, w.scene, {});
	const step = ()=>w.scene.onBeforeRenderObservable.notifyObservers(w.scene);
	step();
	all.forEach((m)=>{ m.parent = h; });
	step();
	step();
	const bands = w.scene.meshes.filter((m)=>m.metadata && m.metadata.bundle);
	expect(bands).toHaveLength(1);
	expect(bands[0].parent).toBe(h);
	lines.dispose();
	expect(all.every((m)=>m.layerMask !== 0)).toBe(true);
});

test('名牌显隐每 0.1 秒看一次,网格增减过当拍就看;退出后还原', ()=>{
	const w = world();
	let n = 0;
	const orig = ()=>{ n += 1; };
	w.r.applyLabelVisibility = orig;
	const c = clocked(w.r, 1);
	const turn = install(B, w.r, { clock: c.clock });
	for(let i = 0; i < 14; i += 1){ w.r.applyLabelVisibility(); c.pass(14); }
	expect(n).toBe(2);
	new B.Mesh('x', w.scene);
	w.r.applyLabelVisibility();
	expect(n).toBe(3);
	turn.dispose();
	expect(w.r.applyLabelVisibility).toBe(orig);
});

test('按天、按月每秒地播:两次之间天上过得太久就整套重投影(日月行星自己走得快,不能只跟着天转)', ()=>{
	const w = world();
	const g = w.group('starname-layer');
	w.star('s', g, 83, -5);
	const c = clocked(w.r, 15);
	const turn = install(B, w.r, { clock: c.clock });
	turn.playing(()=>w.r.updateProjectedTime(at(JD), {}));
	c.pass(16);
	turn.playing(()=>w.r.updateProjectedTime(at(JD + 0.5), {}));
	expect(c.fulls()).toBe(2);
	expect(turn.turning).toBe(false);
	c.pass(16);
	turn.playing(()=>w.r.updateProjectedTime(at(JD + 0.5 + skyTurn.TURN_MAX_DAYS / 2), {}));
	expect(c.fulls()).toBe(2);
});
