// 写实夜空的算术与装卸:天色表查得对、天色与看得见几等星随太阳月亮变;星点数组;行星位置 / 朝向 / 亮度;
// 装上时天文馆自己的天幕星点只藏不删,卸下逐样放回。
import fs from 'fs';
import path from 'path';

window.BABYLON = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));   // eslint-disable-line global-require
const { SKY_TAB, SKY_TAB_BYTES, groundLight, limitMag, moonlightOf, nightOf, skyColorAt, sunGlow, tableAt, tableS } = require('../xr/skyShade');   // eslint-disable-line global-require
const { starArrays, starColor, starGain, starSize } = require('../xr/skyStars');   // eslint-disable-line global-require
const { PLANET_IDS, bodyAxes, helio, lighting, magnitude, orbitPath, poleOf } = require('../xr/planets');   // eslint-disable-line global-require
const { installRealSky, resetPlainSky, setTrueSize, skyState } = require('../xr/realSky');   // eslint-disable-line global-require
const { grassArrays } = require('../xr/groundNear');   // eslint-disable-line global-require

const bytes = new Uint8Array(fs.readFileSync(path.resolve(process.cwd(), '../../../../app/assets/sky/sky.bin')));
const lum = (c)=>c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
const DEG = Math.PI / 180;

describe('天色表', ()=>{
	test('大小对得上;太阳高度那一轴单调,地平线正在中间', ()=>{
		expect(bytes.length).toBe(SKY_TAB_BYTES);
		expect(tableS(0)).toBe(0.5);
		expect(tableS(-20)).toBe(0);
		expect(tableS(90)).toBe(1);
		let last = -1;
		for(let a = -20; a <= 90; a += 1){ const s = tableS(a); expect(s).toBeGreaterThan(last); last = s; }
	});
	test('白天是蓝的;太阳越低天越暗;暮色里朝太阳那边的天边偏橙、比背着太阳那边亮', ()=>{
		const noon = tableAt(bytes, 1.5, 0.7, tableS(50));
		expect(noon[2]).toBeGreaterThan(noon[0] * 1.3);
		const at = (alt)=>lum(tableAt(bytes, 1.0, 0.5, tableS(alt)));
		expect(at(20)).toBeGreaterThan(at(-4));
		expect(at(-4)).toBeGreaterThan(at(-8));
		expect(at(-8)).toBeGreaterThan(at(-14));
		expect(at(-20)).toBeLessThan(1e-4);
		const west = tableAt(bytes, 0, 0.01, tableS(-6));
		const east = tableAt(bytes, Math.PI, 0.01, tableS(-6));
		expect(west[0]).toBeGreaterThan(west[2] * 1.5);
		expect(lum(west)).toBeGreaterThan(lum(east) * 3);
	});
	test('日月行星背后那片天:夜里近黑,月夜亮一些、偏蓝;关了大气全黑', ()=>{
		const st = { sun: [0, -1, 0], sunS: 0, moon: [0, 1, 0], moonS: tableS(60), moonGain: 0, eclipse: [1, 0], air: true };
		const dark = skyColorAt(bytes, [0, 0.7, 0.7], st);
		const moonlit = skyColorAt(bytes, [0, 0.7, 0.7], { ...st, moonGain: 0.06 });
		expect(lum(dark)).toBeLessThan(0.006);
		expect(lum(moonlit)).toBeGreaterThan(lum(dark) * 1.5);
		expect(moonlit[2]).toBeGreaterThan(moonlit[0]);
		expect(skyColorAt(bytes, [0, 1, 0], { ...st, air: false })).toEqual([0, 0, 0]);
	});
});

describe('多暗能看见几等星、地上多亮', ()=>{
	test('太阳没落:看不见星;天文昏影之后看得到六等多;满月时少一等多', ()=>{
		expect(limitMag(5)).toBeLessThan(-1);
		expect(limitMag(-6)).toBeGreaterThan(-1);
		expect(limitMag(-6)).toBeLessThan(3.5);
		expect(limitMag(-18)).toBeGreaterThan(6.5);
		expect(limitMag(-30, 1)).toBeCloseTo(limitMag(-30, 0) - 1.7, 5);
		expect(nightOf(-3)).toBe(0);
		expect(nightOf(-18)).toBe(1);
		expect(moonlightOf(40, 1)).toBeCloseTo(1, 5);
		expect(moonlightOf(40, 0.5)).toBeLessThan(0.3);
		expect(moonlightOf(-5, 1)).toBe(0);
	});
	test('地面:白天比夜里亮得多,月夜比无月夜亮;太阳落下去就没有光晕,贴地平时偏红', ()=>{
		expect(lum(groundLight(40, 0))).toBeGreaterThan(lum(groundLight(-30, 0)) * 50);
		expect(lum(groundLight(-30, 1))).toBeGreaterThan(lum(groundLight(-30, 0)) * 3);
		expect(sunGlow(-5)).toEqual([0, 0, 0]);
		const low = sunGlow(1);
		expect(low[0]).toBeGreaterThan(low[2] * 3);
	});
});

describe('星', ()=>{
	test('颜色:冷星偏红、热星偏蓝;越亮画得越大越亮;数组按赤经赤纬摆在单位球上', ()=>{
		expect(starColor(3000)[2]).toBeLessThan(starColor(3000)[0]);
		expect(starColor(15000)[0]).toBeLessThan(starColor(15000)[2]);
		expect(starSize(-1.4)).toBeGreaterThan(starSize(2) * 2);
		expect(starGain(1)).toBeGreaterThan(starGain(5));
		const a = starArrays([{ ra: 90, decl: 0, mag: 1, colorTemperature: 9000 }, { ra: 0, decl: 90, mag: 3 }, { ra: NaN, decl: 1 }]);
		expect(a.count).toBe(2);
		[0, 1, 0, 0, 0, 1].forEach((v, i)=>expect(a.pos[i]).toBeCloseTo(v, 5));
		expect(a.col[3]).toBe(1);
		expect(a.col[7]).toBe(3);
	});
});

describe('行星', ()=>{
	test('J2000 时的日心距离、轨道闭合', ()=>{
		const r = (id)=>Math.hypot(...helio(id, 2451545));
		expect(r('Earth')).toBeCloseTo(0.983, 2);
		expect(r('Jupiter')).toBeCloseTo(4.965, 2);
		PLANET_IDS.forEach((id)=>{
			const ring = orbitPath(id, 2451545, 90);
			const here = helio(id, 2451545);
			const near = Math.min(...ring.map((p)=>Math.hypot(p[0] - here[0], p[1] - here[1], p[2] - here[2])));
			expect(near).toBeLessThan(r(id) * 0.06);
		});
	});
	// 对照值取自本机引擎的星历(2026-12-22 07:12 世界时)
	test('照亮的那一份与星等:同引擎算的对得上', ()=>{
		const jd = 2461396.8;
		[['Mercury', 0.988, -0.9], ['Venus', 0.431, -4.7], ['Mars', 0.916, 0.1], ['Jupiter', 0.994, -2.3], ['Saturn', 0.997, 0.7]].forEach(([id, lit, mag])=>{
			expect(lighting(id, jd).lit).toBeCloseTo(lit, 2);
			expect(Math.abs(magnitude(id, jd) - mag)).toBeLessThan(0.35);
		});
	});
	test('自转轴三根互相垂直;月亮的正脸朝着我们', ()=>{
		const dot = (a, b)=>a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
		['Sun', 'Mars', 'Saturn'].forEach((id)=>{
			const a = bodyAxes(id, 2461396.8);
			[dot(a.x, a.y), dot(a.y, a.z), dot(a.x, a.z)].forEach((v)=>expect(Math.abs(v)).toBeLessThan(1e-9));
			expect(dot(a.z, poleOf(id))).toBeCloseTo(1, 9);
		});
		const m = bodyAxes('Moon', 2461396.8, [Math.cos(20 * DEG), Math.sin(20 * DEG), 0]);
		expect(dot(m.x, [Math.cos(20 * DEG), Math.sin(20 * DEG), 0])).toBeGreaterThan(0.97);
	});
});

test('草:每次摆法一样、不长在脚下那一圈和小路上,都在地面以上', ()=>{
	const a = grassArrays(80);
	expect(grassArrays(80).positions).toEqual(a.positions);
	expect(a.colors.length / 4).toBe(a.positions.length / 3);
	expect(Math.max(...a.indices)).toBeLessThan(a.positions.length / 3);
	for(let i = 0; i < a.positions.length; i += 3){
		const [x, y, z] = a.positions.slice(i, i + 3);
		expect(y).toBeGreaterThanOrEqual(0);
		expect(Math.hypot(x, z)).toBeGreaterThan(0.75);
	}
	expect(SKY_TAB.u * SKY_TAB.v * SKY_TAB.s * 4).toBe(SKY_TAB_BYTES);
});

describe('装上与卸下', ()=>{
	const B = window.BABYLON;
	const make = async ()=>{
		const engine = new B.NullEngine();
		const scene = new B.Scene(engine);
		scene.activeCamera = new B.FreeCamera('c', new B.Vector3(0, 1.6, 0), scene);
		const mesh = (n, parent = null)=>{ const m = B.MeshBuilder.CreateSphere(n, { diameter: 20 }, scene); m.parent = parent; m.material = new B.StandardMaterial(`${n}-mat`, scene); return m; };
		const at = (m, x, y, z)=>{ m.position.set(x, y, z); m.computeWorldMatrix(true); return m; };
		const Sun = at(mesh('body-Sun'), 0, -700, 400);
		const Moon = at(mesh('body-Moon'), 300, 600, 400);
		const Saturn = at(mesh('body-Saturn'), 700, 300, 0);
		const halo = mesh('body-halo-Moon');
		const bright = mesh('bright-star-1');
		const painted = [];
		const renderer = {
			scene, viewMode: 'ground', magLimit: 6.5, layers: { stars: true, milkyWay: true, ground: true, atmosphere: true }, disposed: false, groups: [],
			bodyMeshes: { Sun, Moon, Saturn }, pickMeshes: [bright], followMeshes: [{ mesh: halo }], projectableMeshes: [], projectableLines: [],
			sky: mesh('sky-shell'), horizonGlow: mesh('horizon-glow'), horizonMist: mesh('horizon-mist-layer'), horizonPanorama: mesh('horizon-panorama-layer'), nadirCap: mesh('horizon-nadir-cap'),
			starMesh: mesh('star-point-cloud'), starPcs: { particles: [], setParticles: jest.fn() },
			starFullCatalog: [{ ra: 10, decl: 20, mag: 2, colorTemperature: 6000 }, { ra: 50, decl: -20, mag: 5 }],
			lastData: { sky: { mode: 'day' } }, makeGroup(n){ const g = new B.TransformNode(n, scene); this.groups.push(g); return g; },
		};
		Object.setPrototypeOf(renderer, { updateSky(d){ painted.push(d.sky.mode); }, createMilkyWay(){ painted.push('milky'); } });
		const inst = { renderer, state: { speed: 0 } };
		const tex = ()=>new B.Texture(null, scene);
		const real = installRealSky(B, inst, { frame: ()=>({ jd: 2461396.8, obs: { lat: 34, lon: -118 }, refr: true }) }, { load: async ()=>({ tab: tex(), milky: tex(), bytes, dispose(){} }), now: ()=>1000 });
		for(let i = 0; i < 4; i += 1){ await Promise.resolve(); }   // eslint-disable-line no-await-in-loop
		const frame = ()=>scene.onBeforeRenderObservable.notifyObservers(scene);
		return { scene, renderer, inst, real, frame, painted, Sun, Moon, Saturn, halo, bright };
	};
	test('天文馆的天幕、星点、光晕藏起来,换上自己的;昼夜换档不再重画画布;卸下逐样放回', async ()=>{
		const k = await make();
		const r = k.renderer;
		k.frame();
		expect(k.real.on).toBe(true);
		[r.sky, r.horizonGlow, r.horizonMist, r.starMesh, k.halo, k.bright].forEach((m)=>expect(m.layerMask).toBe(0));
		expect(k.scene.getMeshByName('quest-sky-dome').isEnabled()).toBe(true);
		expect(k.scene.getMeshByName('quest-stars').metadata.count).toBe(2);
		expect(k.scene.getMeshByName('quest-saturn-ring').parent === k.Saturn).toBe(true);
		expect(k.Sun.material.name).toBe('body-surface-mat-Sun-real');
		r.updateSky({ sky: { mode: 'night' } });
		r.createMilkyWay();
		expect(k.painted).toEqual([]);
		expect(r._lastSyncedSkyMode).toBe('night');
		r.starPcs.setParticles();
		expect(r.starPcs.setParticles.mock).toBeUndefined();      // 换成了空操作
		// 天文馆换盘会连材质一起释放:我们那份留着接着用
		k.Sun.material.dispose(false, true);
		k.frame();
		expect(k.Sun.material.name).toBe('body-surface-mat-Sun-real');
		k.real.dispose();
		expect(k.real.on).toBe(false);
		[r.sky, r.horizonGlow, r.horizonMist, r.starMesh, k.halo, k.bright].forEach((m)=>expect(m.layerMask).not.toBe(0));
		expect([k.Sun.material.name, r.horizonPanorama.material.name]).toEqual(['body-Sun-mat', 'horizon-panorama-layer-mat']);
		expect(k.scene.meshes.filter((m)=>/^quest-/.test(m.name)).map((m)=>m.name)).toEqual([]);
		expect(k.painted).toEqual(['day']);
		expect(r.starPcs.setParticles.mock.calls.length).toBe(1);
		expect(r._questStarLimit).toBeUndefined();
	});
	test('着色器编不过:下一帧就退回天文馆原来的画法', async ()=>{
		const k = await make();
		k.frame();
		k.scene.getMeshByName('quest-sky-dome').material.onError(null, 'x');
		k.frame();
		expect(k.real.on).toBe(false);
		expect(k.renderer.sky.layerMask).not.toBe(0);
		expect(k.renderer.starMesh.layerMask).not.toBe(0);
		k.frame();
		k.real.dispose();
	});
	test('帧率撑不住:换回天文馆原来的画法,换模块回来也不再装;看着房间时不换', async ()=>{
		const k = await make();
		k.frame();
		k.real.immerse(true, ()=>0.5);
		expect(k.real.ease()).toBe(false);
		k.real.immerse(true, ()=>null);
		expect(k.real.ease()).toBe(true);
		expect(k.real.ease()).toBe(false);
		k.frame();
		expect(k.real.on).toBe(false);
		expect(k.renderer.sky.layerMask).not.toBe(0);
		expect(k.renderer.starMesh.layerMask).not.toBe(0);
		k.real.dispose();
		const again = await make();
		again.frame();
		expect(again.real.on).toBe(false);
		expect(again.renderer.starMesh.alwaysSelectAsActiveMesh).toBe(true);   // 朝哪边看都有星
		again.real.dispose();
		resetPlainSky();
	});
	test('关「恒星」就不画星;真实大小:日月缩小,行星的球藏起来换成一点光,关掉放回', async ()=>{
		const k = await make();
		k.frame();
		k.renderer.layers.stars = false;
		setTrueSize(true);
		k.frame();
		expect(k.scene.getMeshByName('quest-stars').isEnabled()).toBe(false);
		expect(k.Moon.scaling.x).toBeLessThan(0.5);
		expect(k.Saturn.layerMask).toBe(0);
		expect(k.scene.getMeshByName('quest-saturn-ring').isEnabled()).toBe(false);
		setTrueSize(false);
		k.frame();
		expect(k.Moon.scaling.x).toBe(1);
		expect(k.Saturn.layerMask).not.toBe(0);
		k.real.dispose();
	});
	test('天色状态:全食时天暗下来、看得见亮星;关大气 = 白天也满天星;从外面看总是夜里', ()=>{
		const up = [0, 0.8, 0.6];
		const day = skyState({ sun: up, moon: up });
		const total = skyState({ sun: up, moon: up, cover: 1 });
		expect(day.limit).toBeLessThan(-1);
		expect(total.limit).toBeGreaterThan(2);
		expect(total.eclipse[0]).toBeLessThan(0.1);
		expect(total.eclipse[1]).toBeGreaterThan(0);
		expect(skyState({ sun: up, moon: up, cover: 0.4 }).eclipse[0]).toBe(1);
		const vac = skyState({ sun: up, moon: up, air: false });
		expect(vac.limit).toBeGreaterThan(6.5);
		expect(vac.sunS).toBe(0);
		expect(skyState({ sun: up, moon: up, orbit: true, night: true }).dark).toBe(1);
	});
});
