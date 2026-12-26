// 沉浸的天空跑起来:真的星表、真的五天星历、真的 SkyStage 与名牌层(显卡与画布是假的)。看放着走时名字跟不跟、线与数字对不对得上
import * as THREE from 'three';
import golden from '../../components/planetarium/sky/__tests__/fixtures/almanacGolden.json';
import { decodeBlock } from '../../components/planetarium/sky/ephemeris';
import { SkyEngine } from '../../components/planetarium/sky/SkyEngine';
import { PALETTE } from '../../components/planetarium/sky/lines';
import { angleBetween, apply, applyT, toSpherical, D2R, R2D } from '../../components/planetarium/sky/vec';
import { setLang } from '../questI18n';
import { SkyHost } from '../xr/sky/skyHost';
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
	setLang('zh'); cat = await loadCatalog();
});
afterAll(()=>setLang('en'));

// 一帧一帧走:gaze = 看哪(北在正前)
function world(opts){
	const w = skyWorld(THREE, cat, opts), { engine } = w, year = decodeBlock(golden.block);
	Object.assign(engine, { state: 'ready', status(s){ this.state = s; }, tellStars(){}, count(){}, tick(){}, need(){}, wantYear(){}, invalidate(){}, setGlobe(){}, sceneOf: null });
	engine.view = { fov: 60, width: 100 };
	const sky = new SkyHost({ engine, renderer: renderer(), letter: opts.letter || 1.5 });
	sky.board();
	let now = 1000;
	const clock = jest.spyOn(performance, 'now').mockImplementation(()=>now);
	const run = (n, gaze = { x: 0, y: 0.35, z: -0.94 }, dt = 1 / 72)=>{ for(let i = 0; i < n; i += 1){ now += dt * 1000; sky.place({ q: new THREE.Quaternion(), origin: { x: 0, z: 0 }, head: { x: 0, y: 1.6, z: 0 }, ball: null }); sky.step(now, dt); sky.draw({ gaze, headUp: { x: 0, y: 1, z: 0 }, dt, now }); } };
	return { ...w, sky, run, year, done: ()=>{ clock.mockRestore(); sky.land = ()=>{}; } };
}

describe('放着走', ()=>{
	test.each([[600 / 86400], [3600 / 86400], [1]])('流速 %f 天一秒:名字一直在重排,不往地底下落', (rate)=>{
		const w = world({}), laid = jest.spyOn(w.sky.labels, 'layout');
		try{
			w.run(60);
			expect(w.sky.labels.count).toBeGreaterThan(10);
			w.engine.rate = rate; laid.mockClear();
			w.run(72 * 3);
			expect(laid.mock.calls.length).toBeGreaterThan(rate < 1 ? 8 : 1);
			const deep = w.sky.labels.shown.filter((it)=>!it.fixed && !it.body && it.to && apply(w.engine.scene.toHor, it.dir)[2] < Math.sin(-8 * D2R)).map((it)=>it.text);
			expect(deep).toEqual([]);
			// 播着的时候关掉一层,名字跟着没
			w.engine.layers = { ...w.engine.layers, starNames: false, constellationNames: false };
			w.run(72);
			expect(w.sky.labels.shown.some((it)=>it.to && /^[sc]/.test(it.id) && !/^s[a-z]/i.test(it.id.slice(1, 2)))).toBe(false);
		}finally{ w.done(); }
	});

	test('网格上的数字:时刻挪了三小时仍写在自己那条线上', ()=>{
		const w = world({ layers: { equatorialGrid: true, coordLabels: true } }), hours = ()=>w.sky.labels.groups[6].items.map((it)=>{ const m = /^(\d+)h$/.exec(it.text); if(!m){ return null; } const ra = toSpherical(applyT(w.engine.scene.eqToHor, apply(w.engine.scene.toHor, it.dir)))[0] / 15; return Math.abs(((ra - Number(m[1])) % 24 + 36) % 24 - 12); }).filter((x)=>x !== null);
		try{
			w.run(60);
			const still = hours();
			expect(still.length).toBeGreaterThan(2);
			still.forEach((x)=>expect(x).toBeLessThan(0.05));
			w.engine.jd += 3 / 24;
			w.run(60);
			expect(hours().length).toBeGreaterThan(2);
			hours().forEach((x)=>expect(x).toBeLessThan(0.05));
		}finally{ w.done(); }
	});

	test('宫头在走:一根线也不重传,只把圈转到新的宫头上;宫名跟着挪', ()=>{
		const w = world({ layers: { houses: true } }), list = Array.from({ length: 12 }, (x, i)=>i * 30 + 3);
		try{
			w.engine.houses = list; w.run(60);
			const set = jest.spyOn(w.sky.stage, 'setBatches'), collect = jest.spyOn(w.sky.labels, 'collect'), fixed = w.sky.fixedBatches.length;
			expect(fixed).toBeGreaterThan(3);
			w.run(30); collect.mockClear(); set.mockClear();
			const ring = ()=>w.sky.lineBatches.filter((b)=>b.cusp !== undefined), name = ()=>w.sky.labels.house(0), was = ring()[0].frame, at = name();
			expect(ring()).toHaveLength(6);
			w.engine.houses = list.map((x)=>x + 1);
			w.run(70);
			expect(set).not.toHaveBeenCalled();
			expect(collect.mock.calls.filter((c)=>c[0] !== 0)).toEqual([]);
			expect(ring()[0].frame).not.toEqual(was);
			expect(angleBetween(name(), at) * 180 / Math.PI).toBeGreaterThan(0.5);
		}finally{ w.done(); }
	});

	test('反复开关二十八宿网格:线的网格不越攒越多', ()=>{
		const w = world({}), L = w.engine.layers;
		try{
			w.engine.layers = { ...L, su28Grid: true, su28Sectors: true }; w.run(4);
			w.engine.layers = { ...L }; w.run(4);
			const n = w.sky.stage.root.children.length;
			for(let i = 0; i < 8; i += 1){ w.engine.layers = { ...L, su28Grid: true, su28Sectors: true }; w.run(3); w.engine.layers = { ...L }; w.run(3); }
			expect(w.sky.stage.root.children.length).toBe(n);
		}finally{ w.done(); }
	});

	test('选中的在地平线下、正看着它:底下的行星也写名字', ()=>{
		const w = world({ at: '2026-12-21 21:00:00' });
		try{
			const sun = w.engine.scene.bodies.Sun.seen;
			expect(sun[2]).toBeLessThan(-0.3);
			w.engine.selected = { kind: 'body', id: 'Sun', key: 'b:Sun' };
			w.run(150, { x: sun[0], y: sun[2], z: -sun[1] });
			expect(w.sky.seeThrough).toBeLessThan(0.3);
			const under = w.sky.labels.shown.filter((it)=>it.body && it.to && w.engine.scene.bodies[it.body].seen[2] < 0 && !w.engine.scene.bodies[it.body].point).map((it)=>it.body);
			expect(new Set(under).size).toBeGreaterThan(1);
			expect(w.sky.stage.low.value).toBe(0);
		}finally{ w.done(); }
	});
});

test('地面、天光为什么不见了:选中的在地平线下、天光盖着它,说得出是哪一样;正常时不说', ()=>{
	const look = (seen)=>({ x: seen[0], y: seen[2], z: -seen[1] });
	const why = (at, id, layers)=>{
		const w = world({ at, layers });
		try{
			w.engine.drowned = SkyEngine.prototype.drowned; w.engine.select = SkyEngine.prototype.select;
			w.engine.selected = id ? w.engine.bodyTarget(id) : null;
			w.run(90, id ? look(w.engine.scene.bodies[id].seen) : undefined);
			return w.sky.check().why;
		}finally{ w.done(); }
	};
	expect(why('2026-12-21 21:00:00', null)).toBe('');
	expect(why('2026-12-21 21:00:00', 'Sun')).toBe('ground');            // 夜里看地平线下的太阳:只有地面挡着
	expect(why('2026-12-21 21:00:00', 'Moon')).toBe('');
	expect(why('2026-12-21 21:00:00', 'Sun', { ground: false })).toBe('');      // 地面本来就关着
	expect(['air', 'both']).toContain(why('2026-12-21 11:00:00', 'Mars'));     // 白天看火星
	expect(why('2026-12-21 11:00:00', 'Sun')).toBe('');
});

test('日行迹:时刻挪了整圈转过去,与按新时刻重算的差不到四分之一度;播放时不重算', ()=>{
	const w = world({ layers: { analemma: true } }), make = jest.fn(function(){
		// 用手上五天里的太阳:真的要一整年,算法相同
		const { jd } = this.scene, points = [];
		for(let k = -1; k <= 1; k += 0.5){ points.push({ k, dir: w.at(jd + k), text: '1月' }); }
		this.analemma = { points, jd };
	});
	try{
		w.at = (jd)=>{ const e = w.engine, was = e.scene, j = e.jd; SkyEngine.prototype.lookUp.call(Object.assign(e, { jd })); const d = e.scene.bodies.Sun.hor; e.scene = was; e.jd = j; e.sceneOf = null; return d; };
		w.engine.year = { mid: w.engine.jd, jd0: w.engine.jd - 2, end: w.engine.jd + 2 }; w.engine.buildAnalemma = make;
		w.run(3);
		expect(make).toHaveBeenCalledTimes(1);
		w.engine.rate = 1 / 24;
		const jd = w.engine.jd;
		w.run(144);
		expect(w.engine.jd - jd).toBeGreaterThan(1.8 / 24);
		expect(make).toHaveBeenCalledTimes(1);
		const batch = w.sky.lineBatches.find((b)=>b.color === PALETTE.analemma);
		w.engine.analemma.points.forEach((p)=>{ expect(angleBetween(apply(batch.frame, p.dir), w.at(w.engine.jd + p.k)) * R2D).toBeLessThan(0.25); });
		w.engine.rate = 0;
		w.run(60);
		expect(make).toHaveBeenCalledTimes(2);      // 停稳以后按新时刻重算一遍
	}finally{ w.done(); }
});

test('放大镜:月面放到 30 倍,四种镜子大小都够写地名(圆面半径 150 格以上);大镜子不把字放大', ()=>{
	const w = world({});
	try{
		w.run(10);
		const moon = w.engine.scene.bodies.Moon, up = new THREE.Vector3(0, 1, 0);
		const sizes = [];
		[0.75, 1, 1.35, 1.75].forEach((k)=>{
			const fov = 2 * Math.atan(0.17 * k / 0.8) * R2D / 30;
			w.sky.beforeRender({ pass: 'lens', width: 900, height: 900, fovDeg: fov, pxPerRad: 450 / Math.tan(fov * D2R / 2), dir: w.sky.worldDir(moon.seen), up, lens: 30 });
			expect(0.2450 * D2R * w.sky.lensView.pxPerRad).toBeGreaterThan(150);      // 月亮最远时的视半径 14.7 角分
			sizes.push(w.sky.lensView.pxPerRad);
		});
		expect(Math.max(...sizes) / Math.min(...sizes)).toBeLessThan(1.05);      // 同一倍率下疏密相同
	}finally{ w.done(); }
});
