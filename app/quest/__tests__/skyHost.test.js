// 沉浸天空的主控:方向换算、挑星、走时刻、上船下船、平面画布让出显存。画面本身由模拟头显去看
import * as THREE from 'three';
import golden from '../../components/planetarium/sky/__tests__/fixtures/skyGolden.json';
import { decodeBlock, sampleBlock } from '../../components/planetarium/sky/ephemeris';
import { computeScene } from '../../components/planetarium/sky/scene';
import { DEFAULT_LAYERS, PRESETS } from '../../components/planetarium/sky/settings';
import { angleBetween, apply, applyT, unit, unrefractVector, refractVector, wrap180, D2R, R2D } from '../../components/planetarium/sky/vec';
import { SkyEngine } from '../../components/planetarium/sky/SkyEngine';
import { EyeView, UNIT } from '../xr/sky/EyeView';
import { GROUPS, layersOf, levelUp, GlyphSheet } from '../xr/sky/SkyLabels';
import { SkyHost, SIDEREAL_DAY, FAR } from '../xr/sky/skyHost';
import { FlatSky } from '../xr/sky/flatSky';
import { swiftOf } from '../xr/sky/swift';
import { SKY_VIEWS } from '../xr/skyTarget';

// 测试环境把 three 换成了万能空壳;这里要真的向量与四元数
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});
jest.mock('../xr/threeXR', ()=>({ enterThreeXR: jest.fn() }));
jest.mock('../xr/skyRig', ()=>({ createSkyRig: jest.fn(()=>({})) }));
jest.mock('../xr/planetariumInspect', ()=>({ planetariumInspect: jest.fn() }));
jest.mock('../xr/sky/SkyStage', ()=>{
	const Three = jest.requireActual('three');
	class SkyStage{
		constructor(renderer){
			this.renderer = renderer; this.root = new Three.Group(); this.eye = new Three.Vector3(); this.limit = 6; this.dark = 1; this.tierBuf = []; this.photoShown = new Set();
			this.sky = { u_enu: { value: null }, u_proj: { value: null } }; this.view = {}; this.userLines = new Map(); this.draw = jest.fn(); this.aim = jest.fn(); this.setBatches = jest.fn(); this.dome = { visible: true }; this.milky = { visible: true };
		}
		segments(){ return { geometry: { instanceCount: 0, dispose(){} }, material: { dispose(){} } }; }
		fill(){} style(){} glaze(){ return { uniforms: { u_headUp: { value: new Three.Vector3() }, u_fade: { value: 1 } } }; }
		mesh(geometry, material){ return { geometry, material, visible: true }; }
		dispose(){ this.gone = true; }
	}
	return { SkyStage, ORDER: { label: 1, top: 2, line: 3 }, WATER_DROP: 1, keepTarget: (r, f)=>f() };
});

const ctx2d = ()=>({ setTransform(){}, clearRect(){}, fillText(){}, measureText: (t)=>({ width: t.length * 12 }), getImageData: (x, y, w, h)=>({ data: new Uint8ClampedArray(w * h * 4).fill(200) }) });
const fakeGl = ()=>new Proxy({}, { get: (t, k)=>(k in t ? t[k] : (typeof k === 'string' && k === k.toUpperCase() ? 1 : ()=>({}))) });
const fakeRenderer = ()=>({ getContext: fakeGl, getRenderTarget: ()=>null, setRenderTarget(){}, resetState(){} });
beforeAll(()=>{ HTMLCanvasElement.prototype.getContext = ctx2d; });

const c0 = golden.cases[0];
const sceneOf = (c, extra)=>computeScene(sampleBlock(decodeBlock(c.block), c.jd), { lat: c.lat, lon: c.lon, height: c.h, ...extra });
function engineOf(layers = DEFAULT_LAYERS){
	const scene = sceneOf(c0);
	const proto = { lookUp(){ this.looked = (this.looked || 0) + 1; } };
	const e = Object.assign(Object.create(proto), {
		alive: true, scene, observer: scene.observer, jd: scene.jd, rate: 0, layers: { ...layers }, selected: null, baseLimit: 6, big: true, measure: null, houses: null, trails: null, analemma: null, groundAlpha: 1, daylight: 1, on: {},
		renderer: { flat: true }, view: { flat: true }, store: { ensure: jest.fn(), find: jest.fn(()=>true) },
		catalog: { tiers: [null, null, null, null], dso: [], cones: [], loadDeep: ()=>Promise.resolve(), loadTier: ()=>Promise.resolve(), loadFeatures: ()=>Promise.resolve() },
		frame: jest.fn(), tick: jest.fn(), invalidate: jest.fn(), setRate(v){ this.rate = v; }, bodyTarget: (id)=>({ kind: 'body', id, key: `b:${id}` }), seenOf(t){ return t && t.kind === 'body' ? scene.bodies[t.id].seen : null; }, dirOf: (t)=>t.dir || null, drowned: ()=>false,
	});
	e.pick = SkyEngine.prototype.pick;
	return e;
}
const make = (layers)=>{ const engine = engineOf(layers), sky = new SkyHost({ engine, renderer: fakeRenderer(), letter: 1.5 }); return { engine, sky }; };
const pose = (o = {})=>({ q: new THREE.Quaternion(), origin: { x: 0, z: 0 }, head: { x: 0, y: 1.6, z: 0 }, ball: null, ...o });
const rayTo = (from, to)=>{ const d = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z }, l = Math.hypot(d.x, d.y, d.z); return { origin: from, direction: { x: d.x / l, y: d.y / l, z: d.z / l } }; };

describe('眼睛的窗', ()=>{
	test('站在地面:一格 = 0.1 度,方向与格子来回换算不走样', ()=>{
		const v = new EyeView().setup({});
		v.lookAt(unit([0.4, 0.8, 0.3]));
		expect(v.pxPerRad).toBeCloseTo(UNIT, 6);
		[[0.4, 0.8, 0.3], [0.1, 0.9, 0.5], [0.9, 0.4, 0.05]].forEach((h)=>{ const p = v.toScreen(unit(h)); expect(angleBetween(v.fromScreen(p[0], p[1]), unit(h))).toBeLessThan(1e-9); });
	});

	test('从外面看是真的透视:看得见的不到半个球,边上与背面没有名字', ()=>{
		const k = 0.5, v = new EyeView().setup({ ball: k }), f = unit([0.2, -0.7, 0.4]);
		v.lookAt(f);
		const side = unit([f[1], -f[0], 0]), tilt = (deg)=>unit([0, 1, 2].map((i)=>f[i] * Math.cos(deg * D2R) + side[i] * Math.sin(deg * D2R)));
		expect(Math.hypot(v.toScreen(tilt(0))[0] - v.width / 2, v.toScreen(tilt(0))[1] - v.height / 2)).toBeLessThan(1e-6);
		expect(v.toScreen(tilt(50))).not.toBeNull();
		expect(v.toScreen(tilt(62))).toBeNull();                       // acos(0.5) = 60°
		// 与真的摆一颗球算出来的视角一致:球心在前方 1 米,半径 0.5
		const a = 40 * D2R, want = Math.sin(a) * k / (1 - Math.cos(a) * k) * UNIT, p = v.toScreen(tilt(40));
		expect(Math.hypot(p[0] - v.width / 2, p[1] - v.height / 2)).toBeCloseTo(want, 6);
		expect(angleBetween(v.fromScreen(p[0], p[1]), tilt(40))).toBeLessThan(1e-7);
		expect(v.fromScreen(v.width + 1, v.height / 2)).toBeNull();
		expect(v.radius() * R2D).toBeCloseTo(60, 6);
	});
});

describe('名牌分组', ()=>{
	test('页面上每一层都有人管:或在某一组名牌里,或明确只归画面', ()=>{
		const drawn = ['atmosphere', 'milkyWay', 'photos', 'ground', 'constellationLines', 'constellationBounds', 'surfaceNames'];
		const all = GROUPS.reduce((m, g)=>m.concat(g), []);
		Object.keys(DEFAULT_LAYERS).forEach((k)=>{ expect([k, all.includes(k) || drawn.includes(k)]).toEqual([k, true]); });
		expect(new Set(all).size).toBe(all.length);
	});

	test('一组只开自己的层,判断地面与大气的几项照真值带着', ()=>{
		const on = Object.keys(DEFAULT_LAYERS).reduce((m, k)=>{ m[k] = true; return m; }, {});
		const out = layersOf({ ...on, ground: false }, 1);
		expect(Object.keys(out).filter((k)=>out[k]).sort()).toEqual(['atmosphere', 'starNames', 'stars', 'surfaceNames']);
		expect(out.ground).toBe(false);
	});

	test('「上」一直是平的:歪头不跟着歪,正看头顶时才跟着头', ()=>{
		const up = levelUp({ x: 0, y: 0, z: -1 }, { x: 0.5, y: 0.86, z: 0 }, new THREE.Vector3());
		expect(up.y).toBeCloseTo(1, 6);
		const over = levelUp({ x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: 1 }, new THREE.Vector3());
		expect(over.z).toBeGreaterThan(0.9);
	});
});

describe('字图', ()=>{
	const it0 = (text)=>({ text, look: '400 13px x|0', font: '400 13px x', size: 13, blur: 3 });
	test('同一个名字只写一次;写满了轮着用,正亮着的名字不擦', ()=>{
		const s = new GlyphSheet(fakeRenderer());
		s.rows.length = 4;                     // 真的有三十多格,留四格就够看轮换
		const kept = s.get(it0('参宿四'), 40), user = { shown: [{ pic: kept }] };
		expect(s.get(it0('参宿四'), 40)).toBe(kept);
		s.users.add(user);
		for(let i = 0; i < 400; i += 1){ s.get(it0(`n${i}`), 60); if(i % 50 === 0){ s.queue = []; } }
		expect(s.generation).toBeGreaterThan(1);
		expect(s.peek(it0('参宿四'))).toBe(kept);
		s.users.delete(user);
		for(let i = 400; i < 800; i += 1){ s.get(it0(`n${i}`), 60); if(i % 50 === 0){ s.queue = []; } }
		expect(s.peek(it0('参宿四'))).toBeUndefined();
	});
});

describe('写不下的时候', ()=>{
	const it0 = (text)=>({ text, look: '400 13px x|0', font: '400 13px x', size: 13, blur: 3 });
	test('每一格都有正亮着的名字:一个也不擦,答「没有地方」;画疏一档以后重来', ()=>{
		const s = new GlyphSheet(fakeRenderer()), shown = [], user = { shown, blank: jest.fn(()=>{ shown.length = 0; }) };
		s.rows.length = 3;
		s.users.add(user);
		let i = 0, pic = null;
		for(; i < 3000; i += 1){ pic = s.get(it0(`n${i}`), 60); if(!pic){ break; } shown.push({ text: `n${i}`, pic }); if(i % 40 === 0){ s.queue = []; } }
		expect(pic).toBeNull();
		shown.forEach((x)=>expect(s.peek(it0(x.text)) === x.pic).toBe(true));
		const was = s.density, rows = s.rows.length;
		expect(s.tighten()).toBe(true);
		expect(user.blank).toHaveBeenCalledTimes(1);
		expect(s.density).toBeLessThan(was);
		expect(s.rows.length).toBeGreaterThan(rows);
		expect(s.get(it0('南'), 14)).toBeTruthy();
		while(s.tighten()){ /* 一直疏到底 */ }
		expect(s.density).toBe(1.5);
	});
	test('这一回已经用上的格子也算占着', ()=>{
		const s = new GlyphSheet(fakeRenderer()), by = { shown: [] }, held = new Set([0, 1, 2]);
		s.rows.length = 3; s.users.add(by); s.x = 4090;
		expect(s.get(it0('甲'), 60, held, by)).toBeNull();
		held.delete(2);
		expect(s.get(it0('甲'), 60, held, by).row).toBe(2);
	});
});

describe('要数据', ()=>{
	test('没取到的隔几秒再要、越隔越久;取到了不再要;正在路上的不重要', async ()=>{
		const { sky } = make(), clock = jest.spyOn(performance, 'now'), load = jest.fn(()=>Promise.reject(new Error('断网'))), rest = async ()=>{ await null; await null; await null; };
		try{
			for(let ms = 0; ms < 4900; ms += 14){ clock.mockReturnValue(ms); sky.ask('tier3', load); await rest(); }
			expect(load).toHaveBeenCalledTimes(1);
			for(let ms = 4900; ms < 14000; ms += 14){ clock.mockReturnValue(ms); sky.ask('tier3', load); await rest(); }
			expect(load).toHaveBeenCalledTimes(2);
			load.mockImplementation(()=>Promise.resolve());
			for(let ms = 14000; ms < 90000; ms += 50){ clock.mockReturnValue(ms); sky.ask('tier3', load); await rest(); }
			expect(load).toHaveBeenCalledTimes(3);
		}finally{ clock.mockRestore(); }
	});
});

describe('方向换算', ()=>{
	test('转过身以后,天上的方向与房间里的方向仍然对得上', ()=>{
		const { sky } = make();
		sky.place(pose({ q: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.7), head: { x: 0.3, y: 1.5, z: -0.2 } }));
		const h = unit([0.3, 0.8, 0.4]);
		expect(angleBetween(sky.enuOf(sky.worldDir(h)), h)).toBeLessThan(1e-9);
		const p = sky.worldAt(h);
		expect(Math.hypot(p.x - 0.3, p.y - 1.5, p.z + 0.2)).toBeCloseTo(FAR, 6);
		// 没转身时北在正前方(-z),天顶在上
		sky.place(pose());
		expect(sky.worldDir([0, 1, 0]).z).toBe(-1);
		expect(sky.worldDir([0, 0, 1]).y).toBe(1);
	});

	test('带折射的方向换到星表坐标再换回来', ()=>{
		const { sky } = make();
		const h = unit([0.6, 0.7, 0.05]);
		expect(angleBetween(sky.seenOfJ2000(sky.j2000OfSeen(h)), h)).toBeLessThan(1e-7);
		expect(angleBetween(sky.j2000OfSeen(h), unit(applyT(sky.scn.toHor, unrefractVector(h))))).toBeLessThan(1e-12);
	});

	test('从外面看:射线先碰到近的一面;擦边没碰到时可以取最近的球边', ()=>{
		const { sky } = make(), eye = { x: 0, y: 1.6, z: 0 };
		sky.place(pose({ ball: { x: 0, y: 1.4, z: -1.35, r: 0.6 } }));
		const h = unit([0.1, -0.95, 0.2]), ray = rayTo(eye, sky.worldAt(h));
		expect(angleBetween(sky.rayEnu(ray), h)).toBeLessThan(1e-7);
		expect(angleBetween(sky.rayEnu(ray, true), h)).toBeGreaterThan(1);
		const off = rayTo(eye, { x: 0.75, y: 1.4, z: -1.35 });
		expect(sky.rayEnu(off)).toBeNull();
		expect(sky.rayEnu(off, false, 0.3)).not.toBeNull();
	});
});

describe('挑', ()=>{
	const eye = { x: 0, y: 1.6, z: 0 };
	test('木卫紧挨着木星:肉眼、镜子倍数小时认木星,放大到分得开才认木卫', ()=>{
		const { sky, engine } = make(); sky.board(); sky.place(pose()); engine.layers.ground = false;
		const j = sky.scn.bodies.Jupiter, m = ['Io', 'Europa', 'Ganymede', 'Callisto'].map((k)=>sky.scn.bodies[k]).filter(Boolean).sort((a, b)=>angleBetween(b.seen, j.seen) - angleBetween(a.seen, j.seen))[0];
		expect(m.parent).toBe('Jupiter');
		const hit = sky.pickAt(m.seen, 1, false); expect(hit && hit.key).toBe('b:Jupiter'); expect(sky.pickAt(j.seen, 1, false).key).toBe('b:Jupiter');
		sky.lensView.fov = 0.3; sky.limitLens = 14; expect(sky.pickAt(m.seen, 0.02, true).key).toBe(`b:${m.id}`);
	});

	test('指着土星挑到土星;地平线以下的隔着地面挑不到', ()=>{
		const { sky, engine } = make();
		sky.board(); sky.place(pose());
		const up = Object.values(sky.scn.bodies).find((b)=>b.id !== 'Sun' && b.seen[2] > 0.2 && !b.parent && !b.point), down = Object.values(sky.scn.bodies).find((b)=>['Sun', 'Mars', 'Venus', 'Mercury', 'Jupiter'].includes(b.id) && b.seen[2] < -0.1);
		expect(sky.pick(rayTo(eye, sky.position({ kind: 'body', id: up.id }))).key).toBe(`b:${up.id}`);
		expect(sky.pick(rayTo(eye, sky.worldAt(down.seen)))).toBeNull();
		engine.layers.ground = false;
		expect(sky.pick(rayTo(eye, sky.worldAt(down.seen))).key).toBe(`b:${down.id}`);
		// 挑完,引擎的「画面」、天体的大小都照旧
		expect(engine.view).toBe(sky.eye);
		expect(engine.renderer).toBe(sky.stage);
	});

	test('走进星空时先问那边', ()=>{
		const { sky, engine } = make();
		sky.board(); sky.place(pose());
		engine.starTarget = (s)=>({ kind: 'star', key: `s:${s.hip}` });
		sky.deep = { active: true, pick: ()=>({ hip: 27989 }), position: (t)=>(t.kind === 'star' ? { x: 1, y: 2, z: 3 } : null) };
		expect(sky.pick(rayTo(eye, { x: 0, y: 1.6, z: -5 })).key).toBe('s:27989');
		expect(sky.position({ kind: 'star' })).toEqual({ x: 1, y: 2, z: 3 });
		sky.deep.pick = ()=>null;
		expect(sky.pick(rayTo(eye, { x: 0, y: 1.6, z: -5 }))).toBeNull();
	});
});

describe('时刻', ()=>{
	// 一份会走的假星历:天照 360.9856 度 / 天转,月亮一天走十三度;手上有的那一段是 [from, to]
	const moving = (engine, from = -4000, to = 4000)=>{
		const j0 = engine.jd, s0 = sampleBlock(decodeBlock(c0.block), c0.jd), block = { step: 0.25, jd0: j0 + from, end: j0 + to }, spin = (v, a)=>{ const c = Math.cos(a), s = Math.sin(a); return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]]; };
		const have = { block };
		engine.store.find = jest.fn((jd)=>(have.block && jd >= have.block.jd0 && jd <= have.block.end ? have.block : null));
		engine.store.at = (jd)=>({ ...s0, jd, gast: (((s0.gast + 360.98564736629 * (jd - j0)) % 360) + 360) % 360, bodies: { ...s0.bodies, Moon: { ...s0.bodies.Moon, pos: spin(s0.bodies.Moon.pos, 13.2 * D2R * (jd - j0)) } } });
		Object.getPrototypeOf(engine).wantYear = ()=>{}; engine.status = jest.fn(); engine.store.fetcher = ()=>new Promise(()=>{});
		Object.getPrototypeOf(engine).lookUp = function(){ if((this.scene.jd !== this.jd || !this.sceneOf) && this.store.find(this.jd)){ this.scene = computeScene(this.store.at(this.jd), this.observer); } };
		engine.frame = jest.fn(()=>engine.lookUp());
		return have;
	};
	const go = (sky, seconds, t0 = 1000, each = ()=>{})=>{ for(let i = 0; i < Math.round(seconds * 72); i += 1){ sky.step(t0 + i * 1000 / 72, 1 / 72); each(i); } };

	// 引擎的时刻永远是真的一刻,而且那一刻的天就是按住的样子
	const whole = (sky, engine, lst)=>{ expect(Math.abs(wrap180(sky.pace.lstAt(engine.jd) - lst))).toBeLessThan(1e-4); expect(engine.scene.jd).toBe(engine.jd); };
	test('一天一秒以上:星空纹丝不动,日月行星每一帧都在走,快慢照给的来;引擎的时刻一次挪整天', ()=>{
		[1, 7, 30, 365.25, -7].forEach((rate)=>{
			const { sky, engine } = make(); moving(engine);
			const { lst, toHor } = engine.scene; let still = 0, far = 0;
			sky.board(); engine.rate = rate;
			go(sky, 0.4);
			expect(sky.leaping()).toBe(true);
			let last = sky.pace.flow;
			go(sky, 1, 2000, ()=>{ const d = sky.pace.flow - last; last = sky.pace.flow; if(!d){ still += 1; } if(Math.abs(d * 72 / rate - 1) > 0.001){ far += 1; } whole(sky, engine, lst); expect(engine.scene.flow).toBe(last); expect(Math.abs(last - engine.jd)).toBeLessThan(0.5); expect(Math.abs(engine.scene.lst - lst)).toBeLessThan(1e-6); });
			expect([rate, still, far]).toEqual([rate, 0, 0]);
			engine.scene.toHor.forEach((x, i)=>expect(x).toBeCloseTo(toHor[i], 4));
			expect([engine.scene.solarEclipse, engine.scene.totality]).toEqual([0, false]);      // 假的日食不画
			for(let i = 0; i < 40; i += 1){ sky.think(); }
			expect(sky.veil).toBe(0);                                       // 白天不闪
			const at = sky.pace.flow; for(let i = 0; i < 9; i += 1){ sky.step(9000 + i, 0); } expect(sky.pace.flow).toBe(at);      // 系统菜单盖着
		});
	});

	test('停下来:时刻当场就定了,不再动;月亮三分之一秒滑到位,一帧挪不过一度;页面听到的是定下的那一刻;换成细的星历', ()=>{
		for(let k = 0; k < 12; k += 1){
			const { sky, engine } = make(); moving(engine);
			const { lst } = engine.scene, told = jest.fn(); engine.on = { onTick: told }; engine.need = jest.fn(); sky.board(); engine.rate = 7; go(sky, 1 + k * 0.137);
			const at = engine.jd; engine.rate = 0;
			let was = engine.scene.bodies.Moon.dir, most = 0;
			go(sky, 0.5, 5000, ()=>{ expect(engine.jd).toBe(at); expect(Math.abs(engine.scene.lst - lst)).toBeLessThan(1e-3); const m = engine.scene.bodies.Moon.dir; most = Math.max(most, angleBetween(m, was) * R2D); was = m; });
			expect(sky.pace.held).toBe(false); expect(sky.leaping()).toBe(false); expect(engine.scene.flow).toBeUndefined();
			expect(engine.scene.jd).toBe(at); expect(Math.abs(computeScene(engine.store.at(at), engine.observer).lst - lst)).toBeLessThan(1e-4);
			expect(most).toBeLessThan(1);
			expect(told.mock.calls.pop()[0]).toBe(at); expect(engine.need).toHaveBeenCalledTimes(1);
		}
	});

	test('快放着点「加一天」、起盘、换地方、开始拖高度曲线:读到的都是真的一刻,星空不甩', ()=>{
		for(let k = 0; k < 12; k += 1){
			const { sky, engine } = make(); moving(engine); const { lst } = engine.scene; sky.board(); engine.rate = 7; go(sky, 1 + k / 72);
			expect(Math.abs(wrap180(sky.pace.lstAt(engine.jd + 1) - lst))).toBeLessThan(1);
		}
	});

	test('一天一步:一秒正好五个恒星日,匀着走,不走走停停;时刻总是差整数个恒星日', ()=>{
		const { sky, engine } = make(), { jd } = engine; moving(engine);
		sky.board(); sky.dayStep(true);
		expect(sky.playing()).toBe(true);
		go(sky, 0.4); let last = sky.pace.flow; const steps = [], days = new Set();
		go(sky, 2, 2000, ()=>{ steps.push((sky.pace.flow - last) / SIDEREAL_DAY * 72); last = sky.pace.flow; const n = (engine.jd - jd) / SIDEREAL_DAY; days.add(Math.round(n)); expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-5); });
		steps.forEach((x)=>expect(x).toBeCloseTo(5, 3)); expect(days.size).toBeGreaterThanOrEqual(10);
		sky.dayStep(-1); go(sky, 1, 10000); expect(sky.pace.real).toBeCloseTo(-5 * SIDEREAL_DAY, 6);
		sky.dayStep(0); expect(sky.playing()).toBe(false); go(sky, 0.5, 12000); expect(sky.leaping()).toBe(false);
	});

	test('日行迹:先照实走六小时,再快放十天:「今天」那一点仍压在太阳上;快放中途重建也一样', ()=>{
		const w = moving, { sky, engine } = make(); w(engine); const store = engine.store.at, j0 = engine.jd;
		// 太阳一年转一圈,别的不变
		engine.store.at = (jd)=>{ const s = store(jd), a = 0.98564736629 * D2R * (jd - j0), p = s.bodies.Sun.pos, c = Math.cos(a), n = Math.sin(a); return { ...s, bodies: { ...s.bodies, Sun: { ...s.bodies.Sun, pos: [p[0] * c - p[1] * n, p[0] * n + p[1] * c, p[2]] } } }; };
		const build = ()=>{ engine.analemma = { jd: engine.scene.jd, frame: engine.scene.eqToHor, points: [], lst: engine.scene.lst, sun: computeScene(engine.store.at(engine.scene.jd), engine.observer).bodies.Sun.hor }; };
		sky.board(); go(sky, 0.1); build();
		const off = ()=>{ const a = engine.analemma, days = sky.flowOf(engine.scene) - a.jd, then = computeScene(engine.store.at(a.jd + Math.round(days)), engine.observer).bodies.Sun.hor, now = engine.scene.bodies.Sun.hor; return [angleBetween(apply(sky.sunTurn(engine.scene), then), now) * R2D, days]; };
		engine.jd += 0.25; go(sky, 0.1, 2000); engine.rate = 7; go(sky, 1.5, 3000);
		const [d, days] = off(); expect(days).toBeGreaterThan(5); expect(d).toBeLessThan(1.1);      // 差的只是不到一天里太阳自己走的那一度
		build(); go(sky, 1, 6000); expect(off()[0]).toBeLessThan(1.1);
	});

	test('一小时一秒:天照实转,交给主仓引擎自己走;起步、换档三成秒到位', ()=>{
		const { sky, engine } = make(), jd = engine.jd; moving(engine);
		sky.board(); engine.rate = 1 / 24;
		sky.step(1000, 1 / 72);
		expect(engine.jd).toBe(jd);                                          // 走不走由引擎那一帧定,这里只给它多久
		expect(1000 - engine.last).toBeLessThan(2);
		go(sky, 0.4, 1100); expect(engine.last).toBeCloseTo(1100 + 28 * 1000 / 72 - 1000 / 72, 6);
		for(let i = 0; i < 40; i += 1){ sky.think(); }
		expect(sky.veil).toBe(1); expect(sky.leaping()).toBe(false); expect(sky.spin()).toBeCloseTo(15.04, 1);
	});

	test('快放时星历没到:停着等、过一会儿才说正在取,到了不猛跳', ()=>{
		const { sky, engine } = make(), jd = engine.jd, have = moving(engine, -1, 3);
		sky.board(); engine.rate = 30;
		go(sky, 1.5); const at = engine.jd;
		expect(at).toBeLessThanOrEqual(jd + 3.5); expect(sky.pace.flow).toBeLessThanOrEqual(jd + 3); expect(engine.status).toHaveBeenLastCalledWith('loading');
		const flow = sky.pace.flow; have.block = { step: 0.25, jd0: jd - 10, end: jd + 400 };
		sky.step(9000, 1 / 72); expect(sky.pace.flow - flow).toBeGreaterThan(0); expect(sky.pace.flow - flow).toBeLessThan(0.6); expect(engine.status).toHaveBeenLastCalledWith('ready');
	});

	test('快放途中拨时刻、换地方、退出:当场放开按住的那片天', ()=>{
		const set = (p, o)=>Object.assign(Object.getPrototypeOf(p), o);
		const { sky, engine } = make(); moving(engine); set(engine, { setTime(v){ this.jd = v; }, setObserver(o){ this.observer = { ...this.observer, ...o }; } });
		sky.board(); engine.rate = 7; go(sky, 1); engine.rate = 0; engine.setTime(engine.jd + 0.3);
		expect(sky.pace.held).toBe(false); sky.step(5000, 1 / 72); expect(engine.scene.lst).toBeCloseTo(computeScene(engine.store.at(engine.jd), engine.observer).lst, 6);
		engine.rate = 7; go(sky, 1); engine.setObserver({ lon: engine.observer.lon + 40 }); sky.step(9000, 1 / 72);
		whole(sky, engine, engine.scene.lst);
		expect(sky.pace.held).toBe(true); sky.land(); expect(sky.pace.held).toBe(false);
	});

	test('走到星历的边上、下一段没取到时停下:往里挪一个恒星日就放开,不永远按着', ()=>{
		for(let k = 0; k < 6; k += 1){
			const { sky, engine } = make(), have = moving(engine, -1, 3 + k * 0.17); sky.board(); engine.rate = 7; go(sky, 1.5);
			sky.far.failed = { message: 'x' }; sky.far.ensure = ()=>null; engine.rate = 0; go(sky, 0.6, 5000);
			expect(sky.pace.held).toBe(false); expect(engine.jd).toBeLessThanOrEqual(have.block.end);
		}
	});

	test('快放着退出、一天一步里拨时刻:眼前那一刻的星历重新要', ()=>{
		const { sky, engine } = make(); moving(engine); engine.need = jest.fn(); sky.board(); sky.dayStep(1); go(sky, 0.5);
		sky.pace.release(); sky.dayStep(0); expect(engine.need).toHaveBeenCalledTimes(1);
		sky.dayStep(1); go(sky, 0.5, 3000); sky.land(); expect(engine.need).toHaveBeenCalledTimes(2);
	});

	test('走得太快的:一周一秒月亮拖尾巴,一年一秒月亮只剩一圈路、内行星不写名字', ()=>{
		expect(swiftOf(1)).toEqual({ mute: [], hide: [], tails: [] });
		expect(swiftOf(7)).toEqual({ mute: [], hide: [], tails: ['Moon'] });
		expect(swiftOf(30).hide).toEqual(['Moon']);
		expect(swiftOf(-365.25).mute).toEqual(['Moon', 'Sun', 'Mercury', 'Venus', 'Mars']);
	});

	test('三小时一秒:线淡、名字收、天光减半、地面一直是实的;一小时一秒照旧', ()=>{
		const { sky, engine } = make(); moving(engine); sky.weave = sky.write = ()=>{}; sky.board(); sky.place(pose());
		engine.rate = 1 / 24; go(sky, 0.5); sky.think(); expect(sky.calm).toBe(0); expect(sky.wants(1, engine.layers)).toBe(true);
		engine.rate = 10000 / 86400; go(sky, 0.5, 3000); sky.think(); expect(sky.calm).toBe(1); expect(sky.wants(1, engine.layers)).toBe(false); expect(sky.wants(0, engine.layers)).toBe(true);
		sky.draw({ gaze: { x: 0, y: 0, z: -1 }, headUp: { x: 0, y: 1, z: 0 }, dt: 0.014, now: 5000 });
		const o = sky.stage.draw.mock.calls.pop()[2]; expect(o.baseLimit).toBeCloseTo(engine.baseLimit - 1.5, 6); expect(o.daylight).toBeLessThanOrEqual(0.5); expect(sky.stage.lineGain).toBeCloseTo(0.4, 6);
	});

	test('从加载画面接过来:系统菜单盖着(dt 是 0)地面照样长出来;没长全时脚下的太阳先不画', ()=>{
		const { sky, engine } = make(); moving(engine); sky.weave = sky.write = ()=>{}; sky.board(); sky.place(pose());
		sky.rise = 0; let away = true; sky.waiting = ()=>away;
		const frame = ()=>sky.draw({ gaze: { x: 0, y: 0, z: -1 }, headUp: { x: 0, y: 1, z: 0 }, dt: 0, real: 0.05, now: 5000 });
		frame(); expect(sky.rise).toBe(0); expect(sky.stage.rising).toBe(true);
		away = false;
		for(let i = 0; i < 13; i += 1){ frame(); }
		expect(sky.rise).toBe(1); expect(sky.stage.rising).toBe(false);
	});
});

describe('上船下船', ()=>{
	test('沉浸时不画平面画面,退出后原样还回去', ()=>{
		const { sky, engine } = make(), flat = { renderer: engine.renderer, view: engine.view }, invalidate = engine.invalidate;
		sky.board();
		expect(engine.renderer).toBe(sky.stage);
		engine.invalidate();
		expect(invalidate).not.toHaveBeenCalled();
		expect(engine.move()).toBe(false);
		sky.land();
		expect(engine.renderer).toBe(flat.renderer);
		expect(engine.view).toBe(flat.view);
		expect(engine.invalidate).toBe(invalidate);
		expect(invalidate).toHaveBeenCalledTimes(1);
		expect(Object.prototype.hasOwnProperty.call(engine, 'move')).toBe(false);
	});

	test('淡出是「收掉几成」;看见房间时天幕与地面不画', ()=>{
		const { sky } = make();
		sky.mute({ stars: 1, lines: 0.25 });
		expect(sky.fade).toMatchObject({ stars: 0, lines: 0.75, labels: 1 });
		sky.room(0.62); expect(sky.stage.room).toBe(true);
		expect(sky.ease()).toBe(false);
		sky.room(null); expect(sky.stage.room).toBe(false);
		expect(sky.ease()).toBe(true);
		expect(sky.plain).toBe(true);
		expect(sky.ease()).toBe(false);
	});

	test('预设里的每一套都能排出要写的组', ()=>{
		const { sky } = make();
		PRESETS.forEach((p)=>{ GROUPS.forEach((g, i)=>expect(typeof sky.wants(i, p.layers)).toBe('boolean')); });
		expect(sky.wants(3, PRESETS.find((p)=>p.id === 'east').layers)).toBe(true);
		expect(sky.wants(3, PRESETS.find((p)=>p.id === 'west').layers)).toBe(false);
	});
});

describe('平面画布', ()=>{
	const real = ()=>{ const r = { lost: false, draw: jest.fn(), resize: jest.fn(), restore: jest.fn(), dispose: jest.fn(), limit: 5, tierBuf: [], photoShown: new Set(), ext: { loseContext: jest.fn(()=>{ r.lost = true; }), restoreContext: jest.fn(()=>{ r.lost = false; }) } }; r.gl = { getExtension: ()=>r.ext, isContextLost: ()=>r.lost }; return r; };
	afterEach(()=>{ delete window.__horosaGlPool; jest.useRealTimers(); });

	test('沉浸会话开着就不建不画,会话结束后自己补一张', ()=>{
		jest.useFakeTimers();
		const ready = jest.fn(), f = new FlatSky({}, {}, ready);
		window.__horosaGlPool = { live: ()=>true };
		const scene = { bodies: { Jupiter: {}, Io: { parent: 'Jupiter' } } };
		f.draw(scene, 2, 3); f.draw(scene, 2, 3);
		expect(scene.bodies.Jupiter.screen).toHaveLength(2);      // 没画,可接着排名字的那一步要问木星在哪
		expect(f.real).toBeNull();
		expect(f.limit).toBe(6);
		jest.advanceTimersByTime(500);
		expect(ready).toHaveBeenCalledTimes(1);
	});

	test('回收池装上了、会话没开(平面窗口):照常画', ()=>{
		const f = new FlatSky({}, {}, ()=>{}), r = real();
		f.real = r; f.size = [10, 10, 2];
		window.__horosaGlPool = { live: ()=>false };
		f.draw({ bodies: {} }, 2, 3);
		expect(r.draw).toHaveBeenCalledTimes(1);
	});

	test('让出显存后不再画;要回来一直试到浏览器肯还为止', ()=>{
		jest.useFakeTimers();
		const f = new FlatSky({}, {}, ()=>{}), r = real();
		f.real = r; f.size = [10, 10, 2];
		expect(f.sleep()).toBe(true);
		expect(f.sleep()).toBe(false);
		f.draw(1); expect(r.draw).not.toHaveBeenCalled();
		r.ext.restoreContext = jest.fn(()=>{ if(r.ext.restoreContext.mock.calls.length > 2){ r.lost = false; } });
		f.wake();
		jest.advanceTimersByTime(300);
		expect(r.lost).toBe(false);
		f.restore();
		expect(r.restore).toHaveBeenCalled();
		f.draw(1); expect(r.draw).toHaveBeenCalledTimes(1);
	});
});

test('两种看法:地面只绕竖直轴转,从外面看那颗球在 0.25–1.6 米之间', ()=>{
	expect(SKY_VIEWS.ground.lock).toBe('yaw');
	const o = SKY_VIEWS.outside;
	expect(o.radiusM * o.scaleMin).toBeCloseTo(0.25, 9);
	expect(o.radiusM * o.scaleMax).toBeCloseTo(1.6, 9);
});
test('折射只在站着看时加', ()=>{
	const { sky } = make(), b = sky.scn.bodies.Moon, h = apply(sky.scn.toHor, b.dir);
	expect(angleBetween(sky.seenOfJ2000(b.dir), refractVector(h))).toBeLessThan(1e-9);
	sky.place(pose({ ball: { x: 0, y: 1.4, z: -1.35, r: 0.6 } }));
	expect(angleBetween(sky.seenOfJ2000(b.dir), h)).toBeLessThan(1e-9);
});

describe('停着、叫醒(换去别的模块,不拆)', ()=>{
	test('停下:快放、量角线、别的功能要的线与名字、淡出去的几样都放回;引擎还在船上,平面那边一笔不画', ()=>{
		const { engine, sky } = make(); sky.board(); sky.place(pose({ ball: { x: 0, y: 1, z: -1, r: 0.6 } }));
		sky.dayStep(1); engine.rate = 3; engine.measure = { a: [1, 0, 0] }; sky.segments(); sky.tags('路', [{ text: '甲', dir: [0, 1, 0] }]); sky.mute({ stars: 1, ground: 0.5 }); sky.stage.plain = true; sky.timeHeld = true; sky.seeThrough = 0.2;
		sky.rest();
		expect([engine.rate, engine.measure, sky.stepping, sky.user.size, sky.labels.tags.size, sky.lensLabels.tags.size]).toEqual([0, null, 0, 0, 0, 0]);
		expect(sky.fade).toEqual({ stars: 1, lines: 1, labels: 1, ground: 1, air: 1 }); expect([sky.view, sky.ball, sky.stage.plain, sky.timeHeld, sky.seeThrough]).toEqual(['ground', null, false, false, undefined]);
		expect(sky.boarded).toBe(true); const was = Object.getPrototypeOf(engine).invalidate; engine.invalidate(); expect(was).toBe(undefined); expect(engine.renderer).toBe(sky.stage);
		sky.dispose();
	});
	test('叫醒:照站在地上、平视前方摆好,名字补齐才算好;会话没了就停手', async ()=>{
		const { engine, sky } = make(); Object.assign(engine.catalog, { starByHip: ()=>null, features: {} }); sky.board(); sky.rest(); sky.stage.draw.mockClear();
		await sky.rouse(); expect(sky.stage.draw).toHaveBeenCalledTimes(1); expect(sky.view).toBe('ground'); expect(sky.stamps.every((s, g)=>s || !sky.wants(g, engine.layers))).toBe(true); expect(sky.labels.dirty).toBe(false);
		const write = jest.spyOn(sky, 'write'); await sky.rouse({ gone: ()=>true, breathe: ()=>null }); expect(write).toHaveBeenCalledTimes(1); sky.dispose();
	});
});

test('名字多得光排位置就把时候用光:每回照样写上几个,排得完(原来每隔几帧从头再来,永远排不完)', ()=>{
	const { sky } = make(), l = sky.labels, view = new EyeView().setup({}); view.lookAt([0, 1, 0.3]);
	const all = Array.from({ length: 120 }, (_, i)=>{ const a = (i % 12 - 5.5) * 0.09, b = 0.3 + (Math.floor(i / 12) - 4.5) * 0.09; return { text: `名${i}`, enu: unit([Math.sin(a), Math.cos(a), b]), size: 11 }; });
	l.setTags('t', all); let t = 0, rounds = 0; const clock = jest.spyOn(performance, 'now').mockImplementation(()=>t), raw = view.toScreen.bind(view); view.toScreen = (h)=>{ t += 0.05; return raw(h); };
	do{ l.layout(view, sky.engine.scene, false); rounds += 1; }while(l.dirty && rounds < 80);
	clock.mockRestore(); expect(l.dirty).toBe(false); expect(rounds).toBeLessThan(60); expect(l.shown.length).toBeGreaterThan(40);
});
