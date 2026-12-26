// 天文馆的「天空几何与时钟」:投影、升落、反推赤经黄经都对得上主仓的天象;拖日月时预览、落定、作废
import * as THREE from 'three';
import { fixedPass } from '../../components/planetarium/sky/almanac';
import { angleBetween, applyT, horizonAngles, toSpherical, R2D } from '../../components/planetarium/sky/vec';
import { pageOf, planetariumClock, sceneAt } from '../xr/planetariumSky';
import { setLang } from '../questI18n';
import { BEIJING, jdOf, loadCatalog, skyWorld } from './helpers/skyWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

let cat;
beforeAll(async ()=>{ HTMLCanvasElement.prototype.getContext = ()=>({ measureText: (t)=>({ width: t.length * 12 }) }); setLang('zh'); cat = await loadCatalog(); });
afterAll(()=>setLang('en'));
const make = (o)=>{ const w = skyWorld(THREE, cat, o); return { ...w, geo: planetariumClock(w.sky) }; };

describe('几何', ()=>{
	test('一颗星投到天上:与天空自己画的同一处(给编号的连自行光行差,给坐标的差不到半分角);换一刻也对', ()=>{
		const { geo, sky, engine } = make(), vega = cat.starByHip(91262), [ra, decl] = toSpherical(vega.pos), f = geo.frame(), want = sky.seen(engine.starTarget(vega));
		expect(angleBetween(geo.project({ ra, decl, hip: 91262 }, f).h, want) * R2D).toBeLessThan(1e-6);
		expect(angleBetween(geo.project({ ra, decl }, f).h, want) * R2D).toBeLessThan(0.012);
		const p = geo.project({ ra, decl, hip: 91262 }, f);
		expect([p.az, p.alt]).toEqual(horizonAngles(p.h));
		const later = geo.project({ ra, decl, hip: 91262 }, { ...f, jd: f.jd + 0.25 });
		engine.setTime(f.jd + 0.25);
		expect(angleBetween(later.h, sky.seen(engine.starTarget(vega))) * R2D).toBeLessThan(1e-6);
		expect(geo.project({ ra, decl }, { ...f, jd: f.jd + 900 })).toBeNull();      // 星历不在手上
	});
	test('反推赤经赤纬、黄经:日月都对得上天象里的数', ()=>{
		const { geo, sky } = make({ at: '2026-12-21 21:00:00' }), f = geo.frame(), moon = sky.scn.bodies.Moon, a = geo.angles(moon.seen, f);
		const [ra, dec] = toSpherical(applyT(sky.scn.eqToHor, moon.hor));
		expect(a.ra).toBeCloseTo(ra, 3);
		expect(a.decl).toBeCloseTo(dec, 3);
		expect(a.lon).toBeCloseTo(54.2, 0);
		expect(geo.angles(null, f)).toBeNull();
	});
	test('升落:与桌面版的算法差不到两分钟;升不起来、不落各有说法', ()=>{
		const { geo, sky, store, engine } = make(), f = geo.frame(), sirius = cat.starByHip(32349), a = geo.angles(sky.seen(engine.starTarget(sirius)), f);
		const r = geo.risings(a.ra, a.decl, f), want = fixedPass(store.at, BEIJING, f.jd, { dir: engine.dirOf(engine.starTarget(sirius)) });
		expect(Math.abs(f.jd + r.top / 24 - want.transit) * 1440).toBeLessThan(2);
		expect(r.topAlt).toBeCloseTo(want.top, 1);
		expect(geo.risings(0, -80, f)).toMatchObject({ never: true, rise: null });
		expect(geo.risings(0, 85, f)).toMatchObject({ never: false, rise: null });
	});
	test('别的时刻的天象不动引擎;从外面看时不折射', ()=>{
		const { geo, sky, engine } = make(), jd = engine.jd, other = sceneAt(sky, jd + 0.5);
		expect(other.jd).toBeCloseTo(jd + 0.5, 9);
		expect(engine.jd).toBe(jd);
		expect(sceneAt(sky, jd + 1000)).toBeNull();
		expect(geo.frame().refr).toBe(true);
		sky.view = 'outside';
		expect(geo.frame().refr).toBe(false);
	});
});

describe('时钟', ()=>{
	test('拖太阳作废(系统菜单 / 退出 / 没挪动):画面回原时刻、原来在播的接着播;落定了就停在新时刻', ()=>{
		const { geo: { clock }, engine, page } = make(), jd = engine.jd;
		page.play(60);
		const from = clock.begin();
		expect(from.jd).toBe(jd);
		expect(page.playValue()).toBe(0);
		expect(clock.preview(from, 2)).toBe('2026-12-21 23:00');
		expect(engine.jd).toBeCloseTo(jd + 2 / 24, 9);
		clock.cancel();
		expect(engine.jd).toBe(jd);
		expect(page.playValue()).toBe(60);
		clock.begin();
		expect(clock.commit(0)).toBe(false);   // 没挪:同作废
		expect(page.playValue()).toBe(60);
		clock.begin();
		page.play.mockClear();
		expect(clock.commit(2)).toBe(true);
		expect(page.goTo).toHaveBeenCalledWith(jd + 2 / 24);
		expect(page.playValue()).toBe(0);
		clock.cancel();                        // 已经落定:再作废也不动
		expect(engine.jd).toBeCloseTo(jd + 2 / 24, 9);
		expect(page.play).not.toHaveBeenCalled();
	});
	test('拖出了可看的年代:不预览、不落定,回到原处并提示', ()=>{
		const { geo: { clock }, engine, page, bridge } = make(), jd = engine.jd, from = clock.begin(), far = (jdOf('3001-06-01 00:00:00') - jd) * 24;
		engine.setTime.mockClear();
		expect(clock.preview(from, far)).toBe('');
		expect(engine.setTime).not.toHaveBeenCalled();
		expect(clock.commit(far)).toBe(false);
		expect(page.goTo).not.toHaveBeenCalled();
		expect(bridge.allow).toHaveBeenCalled();
		expect(engine.jd).toBe(jd);
	});
	test('桥是引用还是里面的东西都认;没有页面时直接动引擎', ()=>{
		const { sky, engine } = make();
		expect(pageOf({ bridge: { current: { a: 1 } } })).toEqual({ a: 1 });
		expect(pageOf({ bridge: { a: 2 } })).toEqual({ a: 2 });
		expect(pageOf({ bridge: { current: null } })).toEqual({});
		sky.bridge = null;
		const { clock } = planetariumClock(sky);
		clock.go(engine.jd + 0.5);
		expect(engine.setRate).toHaveBeenLastCalledWith(0);
		expect(engine.setTime).toHaveBeenLastCalledWith(expect.any(Number));
	});
});
