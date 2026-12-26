// 放大镜锁着一颗星时能推多近、镜子里画得对不对:倍率上限照桌面版的算式,天体、亮点、记号、地名在几千倍下仍落在该在的地方。
// 天空、标注层、画法都是真的,只有显卡与画布是假的;着色器里那几步这里照它的算式再走一遍(单精度)。
import * as THREE from 'three';
import { SkyEngine } from '../../components/planetarium/sky/SkyEngine';
import { refractVector, unrefractVector, unit, dot, cross, angleBetween, D2R, R2D } from '../../components/planetarium/sky/vec';
import { setLang } from '../questI18n';
import { lensFactor, writeLensSize, LENS_SIZES } from '../xr/lensPref';
import { SkyHost } from '../xr/sky/skyHost';
import { LENS_OPEN, TEXTURED, fillDeg, lensDeg, lensReach } from '../xr/sky/lensReach';
import * as G from '../xr/sky/glsl';
import { SKY_VIEWS, skyTargetOf } from '../xr/skyTarget';
import { createLens, lensFov } from '../xr/three/lens';
import { fakeRenderer } from './helpers/fakeRenderer';
import { fakeCanvas } from './helpers/smallSky';
import { loadCatalog, skyWorld } from './helpers/skyWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});
const gl = new Proxy({}, { get: (t, k)=>(k in t ? t[k] : (typeof k === 'string' && k === k.toUpperCase() ? 1 : ()=>({}))) });
const renderer = ()=>({ getContext: ()=>gl, getRenderTarget: ()=>null, setRenderTarget(){}, resetState(){}, render(){}, xr: { enabled: false }, autoClear: false, properties: { get: ()=>({}) } });
let cat;
beforeAll(async ()=>{
	HTMLCanvasElement.prototype.getContext = ()=>({ setTransform(){}, clearRect(){}, fillText(){}, measureText: (t)=>({ width: t.length * 11 }), getImageData: (x, y, w, h)=>({ data: new Uint8ClampedArray(w * h * 4) }) });
	setLang('zh'); cat = await loadCatalog(); await cat.loadFeatures();
});
beforeEach(()=>{ localStorage.clear(); setLang('zh'); });
afterAll(()=>setLang('en'));

function world(opts = {}){
	const w = skyWorld(THREE, cat, opts), { engine } = w;
	Object.assign(engine, { state: 'ready', status(s){ this.state = s; }, tellStars(){}, count(){}, tick(){}, need(){}, wantYear(){}, invalidate(){}, setGlobe(){}, sceneOf: null });
	engine.view = { fov: 60, width: 100 };
	const sky = new SkyHost({ engine, renderer: renderer(), letter: 1.5 });
	sky.board();
	let now = 1000;
	const clock = jest.spyOn(performance, 'now').mockImplementation(()=>now);
	const run = (n, dt = 1 / 72)=>{ for(let i = 0; i < n; i += 1){ now += dt * 1000; sky.place({ q: new THREE.Quaternion(), origin: { x: 0, z: 0 }, head: { x: 0, y: 1.6, z: 0 }, ball: null }); sky.step(now, dt); sky.draw({ gaze: { x: 0, y: 0.35, z: -0.94 }, headUp: { x: 0, y: 1, z: 0 }, head: { x: 0, y: 1.6, z: 0 }, dt }); } };
	// 锁着 id、放大 zoom 倍的一帧镜子;off = 头挪了,镜心偏这么多弧度
	const cam = new THREE.PerspectiveCamera();
	const look = (id, zoom, { off = 0, k = 1, frames = 1 } = {})=>{
		const t = id.length ? engine.bodyTarget(id) : id;
		engine.selected = t;
		for(let i = 0; i < frames; i += 1){
			now += 14;
			const at = sky.worldDir(engine.seenOf(t)), fovDeg = lensFov(k) / zoom;
			cam.fov = fovDeg; cam.near = 0.05; cam.far = 1000; cam.updateProjectionMatrix();
			cam.position.set(0, 0, 0); cam.lookAt(at.x + off, at.y, at.z); cam.updateMatrixWorld();
			const m = cam.matrixWorld.elements;
			sky.beforeRender({ pass: 'lens', width: 1024, height: 1024, fovDeg, pxPerRad: 512 / Math.tan(fovDeg * D2R / 2), dir: { x: -m[8], y: -m[9], z: -m[10] }, up: { x: m[4], y: m[5], z: m[6] }, lens: zoom });
		}
		return cam;
	};
	const axesOf = (id)=>{ const front = engine.seenOf(engine.bodyTarget(id)), right = unit(cross(front, [0, 0, 1])); return { right, up: cross(right, front), front, held: front }; };
	return { ...w, sky, run, look, axesOf, tick: (ms)=>{ now += ms; }, done: ()=>{ clock.mockRestore(); sky.land = ()=>{}; } };
}
const f32 = Math.fround;
// 显卡那边:投影矩阵 × (方向, 0) → 画面坐标(−1…1),一步步都收成单精度
const clip = (cam, v)=>{ const p = cam.projectionMatrix.elements; return [f32(f32(f32(p[0]) * f32(v[0])) / f32(-v[2])), f32(f32(f32(p[5]) * f32(v[1])) / f32(-v[2]))]; };
const m3 = (u, v)=>{ const e = u.value.elements; return [0, 1, 2].map((r)=>f32(f32(f32(e[r]) * f32(v[0]) + f32(e[r + 3]) * f32(v[1])) + f32(f32(e[r + 6]) * f32(v[2])))); };
const disc = (w, cam, id, p = [0, 0])=>{ const u = w.sky.stage.bodies[id].disc.material.uniforms; return clip(cam, m3(u.u_look, [p[0] * u.u_size.value, p[1] * u.u_size.value, 1])); };

describe('推得到几倍', ()=>{
	const near = (b, units)=>SkyEngine.prototype.nearestFov.call({ view: { width: units, height: units } }, { ...b, id: 'Mars' });
	test('圆面盖满镜面为止:与桌面版那条算式一致;没有圆面的仍是三十倍', ()=>{
		const w = skyWorld(THREE, cat), scn = w.engine.scene;
		Object.keys(TEXTURED).forEach((id)=>{
			const b = scn.bodies[id], t = { kind: 'body', id };
			expect(fillDeg(t, scn)).toBeCloseTo(near(b, 460), 9);
			// 圆面比镜面宽一点(1.2 倍上下),四个角也盖住大半
			const wide = b.radius * 2 * R2D / fillDeg(t, scn);
			expect(wide).toBeGreaterThan(1.1); expect(wide).toBeLessThan(1.4);
			expect(lensReach(t, scn)).toBeGreaterThan(id === 'Sun' || id === 'Moon' ? 30 : 400);
		});
		['Node', 'SouthNode', '1P', 'nobody'].forEach((id)=>expect(lensReach({ kind: 'body', id }, scn)).toBe(LENS_OPEN));
		[null, undefined, { kind: 'star' }, { kind: 'constellation' }, { kind: 'point' }, { kind: 'dso', o: {}, size: 0.01 }].forEach((t)=>expect(lensReach(t, scn)).toBe(LENS_OPEN));
		expect(lensReach({ kind: 'body', id: 'Moon' }, null)).toBe(LENS_OPEN);
	});
	test('有照片的深空天体推到长边占满;大的不缩回三十倍以下,小的不推到只剩像素', ()=>{
		const scn = { bodies: {} }, dso = (size)=>({ kind: 'dso', o: { photo: {} }, size: size * D2R });
		expect(lensDeg() / lensReach(dso(0.2), scn)).toBeCloseTo(0.2, 6);
		expect(lensReach(dso(3), scn)).toBe(LENS_OPEN);
		expect(lensDeg() / lensReach(dso(0.001), scn)).toBeCloseTo(0.03, 6);
	});
	test('大一号的镜子看得宽,上限跟着高:推到头看见的一样多', ()=>{
		const w = skyWorld(THREE, cat), t = { kind: 'body', id: 'Mars' }, seen = LENS_SIZES.map((s)=>lensDeg(lensFactor(s.key)) / lensReach(t, w.engine.scene, lensFactor(s.key)));
		seen.forEach((x)=>expect(x).toBeCloseTo(seen[0], 9));
		[0.75, 1, 1.75].forEach((k)=>expect(lensDeg(k)).toBeCloseTo(lensFov(k), 9));
	});
});

describe('接到会话上', ()=>{
	const rigOf = ()=>({ panel: { act: jest.fn() }, card: { hear: jest.fn(), face: jest.fn() }, onStart: jest.fn(), onView: jest.fn(), onAway: jest.fn(), probe: {} });
	const make = (w)=>{ const rig = rigOf(), t = skyTargetOf({ sky: Object.assign(w.sky, { yieldFlat(){} }), rig, renderer: {}, camera: {}, close(){} }), ins = { locked: false, selected: null }; t.onStart({ ins }); return { rig, t, ins, lens: t.views.ground.lens }; };
	test('锁着哪颗,上限就是哪颗的;解锁、收了卡片落回三十倍', ()=>{
		const w = skyWorld(THREE, cat), { lens, ins, rig } = make(w), pick = (id)=>({ key: `b:${id}`, target: w.engine.bodyTarget(id) });
		expect(rig.onStart).toHaveBeenCalled();
		expect(lens.max()).toBe(30);
		ins.selected = pick('Jupiter');
		expect(lens.max()).toBe(30);
		ins.locked = true;
		const jup = lens.max();
		expect(jup).toBeGreaterThan(1000);
		ins.selected = pick('Moon');
		expect(lens.max()).toBeLessThan(60);
		ins.selected = pick('Node');
		expect(lens.max()).toBe(30);
		ins.selected = null;
		expect(lens.max()).toBe(30);
		// 换了大一号的镜子:半秒内跟上
		ins.selected = pick('Jupiter'); writeLensSize('xl');
		const now = performance.now() + 600, spy = jest.spyOn(performance, 'now').mockImplementation(()=>now);
		expect(lens.max()).toBeCloseTo(jup * lensDeg(1.75) / lensDeg(1), 3);
		spy.mockRestore();
	});
	test('几份会话各管各的;从外面看没有镜子', ()=>{
		const a = make(skyWorld(THREE, cat)), b = make(skyWorld(THREE, cat));
		a.ins.locked = true; a.ins.selected = { target: { kind: 'body', id: 'Mars' } };
		expect(a.lens.max()).toBeGreaterThan(500);
		expect(b.lens.max()).toBe(30);
		expect(a.t.views.outside.lens).toBeNull();
		expect(a.t.views.ground.lock).toBe(SKY_VIEWS.ground.lock);
	});
	test('镜心认得的范围:三十倍以内照旧,再往上按倍数收', ()=>{
		const { aimWiden } = SKY_VIEWS.ground.lens;
		expect(aimWiden(2)).toBeCloseTo(0.75, 9);
		expect(aimWiden(30)).toBeCloseTo(0.08, 9);
		expect(aimWiden(3000)).toBeCloseTo(0.0008, 9);
	});
});

describe('镜子里', ()=>{
	test('木星一千多倍:圆面稳稳在正中、大小对;头微微一晃它不出镜外', ()=>{
		const w = world({ at: '2026-12-22 03:00:00' });
		try{
			w.run(4);
			const t = { kind: 'body', id: 'Jupiter' }, zoom = lensReach(t, w.engine.scene);
			[0, 3e-7, 1e-5].forEach((off)=>{
				const cam = w.look('Jupiter', zoom, { off }), [x, y] = disc(w, cam, 'Jupiter');
				expect(Math.hypot(x, y)).toBeLessThan(0.002);
				const [r] = disc(w, cam, 'Jupiter', [1, 0]);
				expect(Math.abs(r)).toBeGreaterThan(1.1); expect(Math.abs(r)).toBeLessThan(1.4);
			});
			expect(w.sky.check().lensFill).toBeGreaterThan(1.1);
			expect(w.sky.stage.close.value).toBe(1);
			// 回到眼睛那扇窗:照平常的画法
			w.sky.beforeRender({ pass: 'eyes', width: 900, height: 900, pxPerRad: 700 });
			expect(w.sky.stage.close.value).toBe(0);
			expect(w.sky.stage.axes).toBeNull();
		}finally{ w.done(); }
	});
	test('四颗卫星与木星隔多远,镜子里就隔多远(亮点与圆面两种画法)', ()=>{
		const w = world({ at: '2026-12-22 03:00:00' });
		try{
			w.run(4);
			const zoom = 150, cam = w.look('Jupiter', zoom), scn = w.engine.scene, half = Math.tan(cam.fov * D2R / 2), j = scn.bodies.Jupiter.seen, g = w.sky.stage.points.geometry.attributes;
			const pts = [];
			for(let i = 0; i < w.sky.stage.points.geometry.drawRange.count; i += 1){ pts.push([g.a_pos.getX(i), g.a_pos.getY(i), g.a_move.getZ(i)]); }
			let n = 0;
			['Io', 'Europa', 'Ganymede', 'Callisto'].forEach((id)=>{
				const b = scn.bodies[id], gap = Math.tan(angleBetween(b.seen, j)) / half;
				if(b.hidden){ return; }
				n += 1;
				if(w.sky.stage.bodies[id] && w.sky.stage.bodies[id].disc.visible){ expect(Math.hypot(...disc(w, cam, id))).toBeCloseTo(gap, 3); }
				const p = pts.map((q)=>[Math.hypot(...clip(cam, [q[0], q[1], -1])), q]).sort((a, c)=>Math.abs(a[0] - gap) - Math.abs(c[0] - gap))[0];
				expect(p[0]).toBeCloseTo(gap, 3);
				expect(p[1][2]).toBeCloseTo(b.seen[2], 6);
			});
			expect(n).toBeGreaterThan(1);
		}finally{ w.done(); }
	});
	test('月面与火星的地名贴在它们脸上;放着走时跟着走,转到背面就不写', ()=>{
		['Moon', 'Mars'].forEach((id)=>{
			const w = world({ at: '2026-12-22 03:00:00' });
			try{
				w.run(4);
				const zoom = lensReach({ kind: 'body', id }, w.engine.scene), l = w.sky.lensLabels;
				w.look(id, zoom, { frames: 60 });
				const names = ()=>l.shown.filter((it)=>it.pin && it.to);
				expect(names().length).toBeGreaterThan(id === 'Moon' ? 5 : 2);
				const spot = (it)=>l.a.a_dir.array.slice(it.slot[0][0] * 3, it.slot[0][0] * 3 + 3), b = ()=>w.engine.scene.bodies[id];
				names().forEach((it)=>{ const [x, y] = spot(it); expect(Math.hypot(x, y)).toBeLessThanOrEqual(b().radius * 1.001); });
				// 过二十分钟:星走了、转了,没重排之前名字已经在标注层重算出来的那个地方
				w.engine.setTime(w.engine.jd + 20 / 1440); w.run(1);
				l.frame(w.engine.scene, 0, w.sky.v, 1, w.axesOf(id));
				const was = new Map(names().map((it)=>[it.id, [...spot(it)]]));
				w.look(id, zoom, { frames: 60 });
				l.frame(w.engine.scene, 0, w.sky.v, 1, w.axesOf(id));
				let same = 0;
				names().forEach((it)=>{ const p = was.get(it.id), q = spot(it); if(p && Math.abs(p[0]) < 8 && Math.abs(q[0]) < 8){ same += 1; expect(Math.hypot(q[0] - p[0], q[1] - p[1])).toBeLessThan(b().radius * 0.02); } });
				expect(same).toBeGreaterThan(1);
				// 转到背面的:不写
				names().forEach((it)=>{ it.pin.v = it.pin.v.map((x)=>-x); it.when = null; });
				l.frame(w.engine.scene, 0, w.sky.v, 1, w.axesOf(id));
				names().forEach((it)=>expect(spot(it)[0]).toBe(9));
			}finally{ w.done(); }
		});
	});
	test('选中的圈与坑沿:过了三十倍照离它偏多少来记,仍围着它;退回来照平常的记法', ()=>{
		const w = world({ at: '2026-12-22 03:00:00' });
		try{
			w.run(4);
			const l = w.sky.lensLabels, zoom = lensReach({ kind: 'body', id: 'Mars' }, w.engine.scene);
			w.look('Mars', zoom, { frames: 60 });
			expect(l.near).toBe(true); expect(l.drawn).toBe(true);
			const g = l.strokes.geometry, u = l.strokes.material.uniforms;
			expect(g.instanceCount).toBeGreaterThan(0);
			expect(u.u_base.value.w).toBe(1);
			const r = w.engine.scene.bodies.Mars.radius, a = g.attributes.a_a.array;
			for(let i = 0; i < g.instanceCount; i += 1){ const v = m3(u.u_enu, [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]); expect(Math.hypot(v[0], v[1])).toBeLessThan(r * 6); }
			w.look('Mars', 20, { frames: 1 });
			expect(l.near).toBe(false);
			expect(l.strokes.visible && l.drawn !== l.near).toBe(false);      // 两种记法不混着画
			w.look('Mars', 20, { frames: 40 });
			expect(l.drawn).toBe(false);
			expect(u.u_base.value.w).toBe(0);
		}finally{ w.done(); }
	});
	test('土星的环、火星的明暗都画;换一颗、大小档不同都不出错', ()=>{
		const w = world({ at: '2026-12-21 21:00:00' });
		try{
			w.run(4);
			w.sky.stage.map = ()=>({ tex: w.sky.stage.blank, born: 0 });
			['Saturn', 'Uranus', 'Neptune', 'Venus', 'Sun', 'Pluto'].forEach((id)=>{ [0.75, 1.75].forEach((k)=>{ w.look(id, lensReach({ kind: 'body', id }, w.engine.scene, k), { k, frames: 3 }); expect(w.sky.stage.bodies[id].disc.visible).toBe(true); expect(w.sky.stage.bodies[id].disc.material.uniforms.u_body.value.elements.every(Number.isFinite)).toBe(true); }); });
			const u = w.sky.stage.bodies.Saturn.disc.material.uniforms;
			expect(u.u_ring.value.x).toBeGreaterThan(1);
			expect(u.u_ext.value).toBeGreaterThan(2);
		}finally{ w.done(); }
	});
});

describe('折射的算式', ()=>{
	// 照 glsl.js 里 bend 的写法走一遍:只拿反三角查抬多少,方向本身不经过它
	const bend = (v, wrong = 0)=>{
		const h = (Math.asin(v[2]) + wrong) * R2D, a = Math.max(h, -1), r0 = 1.02 / Math.tan((a + 10.3 / (a + 5.11)) * D2R) / 60 * (283 / 288), r = (h < -1 ? r0 * Math.min(1, Math.max(0, (h + 6) / 5)) : Math.max(0, r0)) * D2R, c = Math.hypot(v[0], v[1]);
		const cr = 1 - r * r * 0.5, sr = r - r * r * r / 6, k = c > 1e-6 ? cr - v[2] * sr / c : 1;
		return [v[0] * k, v[1] * k, v[2] * cr + c * sr];
	};
	test('与主仓的一致;显卡的反三角差万分之二,方向差不到十万分之一', ()=>{
		expect(G.PROJECT).toContain('v.z * cr + c * sr');
		[-20, -4, -0.5, 0, 0.3, 5, 30, 70, 89.99].forEach((alt)=>[0, 100, 260].forEach((az)=>{
			const v = [Math.cos(alt * D2R) * Math.sin(az * D2R), Math.cos(alt * D2R) * Math.cos(az * D2R), Math.sin(alt * D2R)];
			expect(angleBetween(unit(bend(v)), refractVector(v))).toBeLessThan(2e-7);
			if(alt > 3){ expect(angleBetween(unit(bend(v, 2e-4)), refractVector(v))).toBeLessThan(1e-5); }
		}));
		expect(dot(unrefractVector([0, 0, 1]), [0, 0, 1])).toBeCloseTo(1, 9);
	});
});

describe('头一回开镜子', ()=>{
	const open = { want: true, gaze: { x: 0, y: 0, z: -1 }, head: { x: 0, y: 1.6, z: 0 }, z: 3, size: 'm', at: null, pxPerRad: 1000, dt: 1 / 72 };
	const make = (o = fakeRenderer())=>{ const r = Object.assign(o, { getRenderTarget: ()=>null, setRenderTarget(){}, render: jest.fn(), xr: { enabled: false } }), overlay = new THREE.Group(); return { r, overlay, lens: createLens({ renderer: r, overlay, aniso: 1, near: 0.05, far: 1000 }) }; };
	let canvas;
	beforeEach(()=>{ jest.useFakeTimers(); canvas = fakeCanvas(); });
	afterEach(()=>{ jest.useRealTimers(); canvas.restore(); });

	test('进来安顿好了才在后台编镜面的着色器;编好以前镜子先不出来,不当场卡着编;只编一次', ()=>{
		const { r, overlay, lens } = make();
		jest.advanceTimersByTime(1000);
		expect([r.sent.length, overlay.children.length]).toEqual([0, 0]);      // 不拖慢进场
		jest.advanceTimersByTime(5000);
		expect([r.sent.length, overlay.children.length, lens.on, lens.cam]).toEqual([1, 0, false, null]);
		expect([lens.aim(open), lens.on]).toEqual([false, false]);
		r.done = true;
		expect([lens.aim(open), lens.on, r.sent.length]).toEqual([true, true, 1]);
		// 自带全套的着色器:不随灯光、雾、画到哪儿另编一份,先编的那份才用得上
		const glass = overlay.children.find((m)=>m.material.uniforms);
		expect([glass.material.isRawShaderMaterial, !!glass.material.uniforms.map.value]).toEqual([true, true]);
		lens.dispose();
		expect(overlay.children).toHaveLength(0);
	});
	test('还没轮到就开了:当场交代去编,编好就出来;退出早的不再去编;不会先编的显卡照旧当场开', ()=>{
		const a = make();
		expect(a.lens.aim(open)).toBe(false);
		a.r.done = true;
		expect(a.lens.aim(open)).toBe(true);
		jest.advanceTimersByTime(10000);
		expect(a.r.sent).toHaveLength(1);
		const b = make();
		b.lens.dispose(); jest.advanceTimersByTime(10000);
		expect(b.r.sent).toHaveLength(0);
		expect(make({}).lens.aim(open)).toBe(true);
	});
});
