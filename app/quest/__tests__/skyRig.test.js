// 天文馆在头显里「天空以外」的那些:拖太阳 / 月亮、描二十八宿、量角度、模型与走进星空、带路、拇指点一下、系统菜单、白天提示、省着画。
// 天空、引擎服务与各样画法都用假的:这里核对什么时候叫谁、说哪句话、哪种情形不该动。
import { createSkyRig } from '../xr/skyRig';
import { zoomFor } from '../xr/skyRigGuide';
import { eclipseNow } from '../xr/skyRigProbe';
import { mansionFigures } from '../xr/mansionTrace';
import { sunHours } from '../xr/skyDrag';
import { fromSpherical, unit, angleBetween, R2D } from '../../components/planetarium/sky/vec';
import { layoutPanel, noteLines, textWidth } from '../xr/xrPanel';
import { DEEP_SKY, deepFact, deepName } from '../xr/tonight';
import { L, setLang } from '../questI18n';
import ASTERISMS from '../../data/chineseAsterisms.json';

jest.mock('../xr/planetariumSky', ()=>({ planetariumClock: jest.fn(), pageOf: ()=>({}) }));
jest.mock('../xr/skyGuide', ()=>({ skyGuide: jest.fn() }));
jest.mock('../xr/skyPath', ()=>({ createSkyPath: jest.fn() }));
jest.mock('../xr/meteorView', ()=>({ createMeteors: jest.fn() }));
jest.mock('../xr/traceView', ()=>({ createTraceView: jest.fn() }));
jest.mock('../xr/orrery', ()=>({ createOrrery: jest.fn() }));
jest.mock('../xr/deepStars', ()=>({ createDeepStars: jest.fn(), ERAS: [-100000, -50000, 0, 50000, 100000], FLY_LY: 16 }));

const D = Math.PI / 180;
// 方位(自正北往东)、高度 → 头显里的单位方向(-z = 正北)
const look = (az, alt = 0)=>({ x: Math.sin(az * D) * Math.cos(alt * D), y: Math.sin(alt * D), z: -Math.cos(az * D) * Math.cos(alt * D) });
const enu = (d)=>[d.x, -d.z, d.y];
const world = (h)=>({ x: h[0], y: h[2], z: -h[1] });
const HEAD = { x: 0, y: 1.6, z: 0 };
const ray = (az, alt = 30)=>({ origin: { x: 0.2, y: 1.2, z: -0.3 }, direction: look(az, alt) });
const body = (id, az, alt, radius = 0.0045)=>{ const seen = unit(enu(look(az, alt))); return { id, seen, dir: seen, radius, lit: 0.5, mag: -10 }; };

let clockMs = 0;
beforeEach(()=>{
	localStorage.clear();
	clockMs = 1000;
	jest.spyOn(performance, 'now').mockImplementation(()=>clockMs);
	delete window.__horosaXRProbe;
	setLang('zh');
});
afterEach(()=>{ jest.restoreAllMocks(); setLang('zh'); });

function setup({ view = 'ground', night = 1, starry = true, tonight = [], deepReady = true, app: appOpts = {}, services = {}, start = true } = {}){
	const log = [];
	const sky = {
		view, plain: false, limit: 6, fade: {},
		catalog: { asterisms: ASTERISMS.asterisms, tiers: [{ count: 8874 }, { count: 36781 }] },
		scn: { jd: 2461397, sunAlt: -30, solarEclipse: 0, lunarEclipse: 0, bodies: { Sun: body('Sun', 90, 30), Moon: body('Moon', 180, 40), Mars: body('Mars', 0, 20, 2e-5) } },
		engine: { layers: { stars: true }, measure: null, dirOf: (t)=>(t.kind === 'body' ? sky.scn.bodies[t.id].dir : t.dir || null), nameOf: (t)=>({ Sun: '太阳', Moon: '月亮', Mars: '火星' }[t.id] || t.name || '') },
		enuOf: enu, worldDir: world,
		worldAt: (h)=>{ const d = world(h), c = sky.view === 'ground' ? HEAD : BALL, r = sky.view === 'ground' ? 100 : BALL.r; return { x: c.x + d.x * r, y: c.y + d.y * r, z: c.z + d.z * r }; },
		rayEnu: (r)=>enu(r.direction),
		hidden: (h)=>sky.view === 'ground' && h[2] < 0,
		j2000OfSeen: (h)=>unit(h), seenOfJ2000: (v)=>v, seen: (t)=>sky.scn.bodies[t.id].seen,
		pick: jest.fn(()=>null),
		night: ()=>night, starry: ()=>starry,
		ease: jest.fn(()=>{ sky.plain = true; return true; }),
		setLabelScale: jest.fn(),
		check: ()=>({ starsOn: true, milky: true, ground: true, dome: true, lines: 4, names: 60, photos: 0, stars: 5200, angle: ()=>1.8, real: ()=>0.52 }),
	};
	const BALL = { x: 0, y: 1.4, z: -1.35, r: 0.6 };
	const geo = {
		jd: 2461397,
		frame: ()=>({ jd: geo.jd, obs: { lat: 40, lon: 116 }, refr: true }),
		project: jest.fn((s)=>{ const h = fromSpherical(s.ra, s.decl); const up = unit([h[0], h[1], Math.abs(h[2]) + 0.2]); return { h: up, alt: Math.asin(up[2]) / D }; }),
		angles: jest.fn((h)=>{ const az = Math.atan2(h[0], h[1]) * R2D; return { ra: -az, decl: 0, lon: az }; }),
		clock: { begin: jest.fn(()=>'base'), preview: jest.fn((b, hours)=>`时刻${hours}`), commit: jest.fn(()=>true), cancel: jest.fn() },
	};
	const traceView = { show: jest.fn(), band: jest.fn(), hide: jest.fn(), dispose: jest.fn() };
	const orrery = { mode: 'off', target: 'Mars', lon: 134.6, retro: false, ahead: jest.fn(), hide: jest.fn(), set: jest.fn((m)=>{ orrery.mode = m; }), put: jest.fn(), aim: jest.fn(()=>false), tick: jest.fn(), repaint: jest.fn(), check: ()=>({ mode: orrery.mode }), dispose: jest.fn() };
	const deep = {
		ready: deepReady, open: false, active: false, amount: 0, era: 0,
		spread: jest.fn((on)=>{ deep.open = on; deep.active = on || deep.era !== 0; deep.amount = on ? 1 : 0; }), travel: jest.fn((y)=>{ deep.era = y; deep.active = deep.open || y !== 0; }),
		warm: jest.fn(), fly: jest.fn(), goHome: jest.fn(), away: jest.fn(()=>42.4), tick: jest.fn(), reset: jest.fn(()=>{ deep.open = false; deep.active = false; deep.amount = 0; deep.era = 0; }), check: ()=>({ s: deep.amount, era: deep.era, away: 0, lines: 700 }), dispose: jest.fn(),
	};
	const events = {
		cols: 2, cats: ()=>[], items: ()=>[{ id: 'event:0' }], note: ()=>'n', actions: ()=>[{ id: 'event-back' }], ensure: jest.fn(), sync: jest.fn(), setCat: jest.fn(),
		touring: false, at: 0, strayed: jest.fn(()=>false), tour: jest.fn((on)=>{ events.touring = on; events.at = 0; }),
		next: jest.fn(()=>{ const it = tonight[events.at]; events.at += 1; if(!it){ events.touring = false; return null; } return it; }),
		turn: jest.fn(), go: jest.fn(()=>'body:Moon'), there: jest.fn(()=>'body:Sun'),
	};
	const guide = {
		ready: true, settled: ()=>guide.ready, hold: jest.fn(), dispose: jest.fn(), pathState: ()=>({ drawn: true, gap: 0.01 }), meteorState: ()=>({ live: 1 }),
		target: (id)=>(/^body:/.test(id) ? { key: `b:${id.slice(5)}`, target: { kind: 'body', id: id.slice(5), key: `b:${id.slice(5)}` } } : { key: 's:1', target: { kind: 'star', key: 's:1' } }),
		position: (id)=>(/^body:/.test(id) && sky.scn.bodies[id.slice(5)] ? sky.scn.bodies[id.slice(5)].seen : null),
		find: { cols: 5, cats: ()=>[], items: jest.fn(()=>[{ id: 'find:body:Mars' }]), note: ()=>'', actions: ()=>[{ id: 'find-path' }], path: jest.fn(), setCat: jest.fn(), go: jest.fn(), top: jest.fn(()=>'body:Mars') },
		events, places: { items: ()=>[{ id: 'place:np' }], go: jest.fn() },
	};
	const path = { tick: jest.fn(), repaint: jest.fn() };
	const meteors = { tick: jest.fn(), repaint: jest.fn() };
	const air = { tick: jest.fn(), dispose: jest.fn() };
	const ins = { selected: null, locked: false, toggleLock: jest.fn(()=>{ ins.locked = !ins.locked; }) };
	const svc = {
		said: [], face: null, panel: false, lens: 1, heldBy: null, rays: {},
		say: jest.fn((text, s, lazy)=>{ svc.said.push([text, s, lazy]); }),
		lookAt: jest.fn((pos, done)=>{ svc.face = pos ? { pos, done } : null; }),
		setView: jest.fn((v)=>{ sky.view = v; }), show: jest.fn((t)=>{ ins.selected = t; }), close: jest.fn(()=>{ ins.selected = null; }), unlock: jest.fn(()=>{ ins.locked = false; }),
		sounds: { played: [], play: jest.fn((k)=>svc.sounds.played.push(k)), note: jest.fn(), context: ()=>null },
		refreshPanel: jest.fn(), closePanel: jest.fn(()=>{ svc.panel = false; }), overlay: {}, session: null, rayFor: (i)=>svc.rays[i] || null,
		lensOn: ()=>svc.lens > 1.04, setLens: jest.fn((f)=>{ svc.lens = f; }), ins, selected: ()=>ins.selected, panelOpen: ()=>svc.panel, hintUp: ()=>false,
		gestures: { claim: jest.fn(), zooming: jest.fn(()=>false) }, pluck: { held: (i)=>svc.heldBy === i, forget: jest.fn(), drop: jest.fn() },
		headNow: ()=>HEAD, gazeNow: ()=>look(0, 0), ...services,
	};
	const app = { play: 0, id: null, getState: ()=>({ time: { current: '2026-12-22 20:00' }, play: [0, 1, 60, 600].map((v)=>({ id: `play:${v}`, active: v === app.play })) }), act: jest.fn((id)=>{ app.play = Number(id.split(':')[1]); }), ...appOpts };
	const bridge = { note: null };
	const rig = createSkyRig({ sky, app, bridge, parts: {
		clock: ()=>geo, guide: (s, o)=>{ log.push(o); o.makePath({ zone: ()=>'+08:00' }); o.makeMeteors({}); return guide; }, path: ()=>path, meteors: ()=>meteors,
		traceView: ()=>traceView, deepStars: ()=>deep, orrery: jest.fn(()=>orrery), ambience: ()=>air,
	} });
	const ctx = { now: 0, dt: 1 / 72, real: 1 / 72, away: false, head: HEAD, gaze: look(0), headUp: { x: 0, y: 1, z: 0 }, view, ball: view === 'ground' ? null : BALL };
	const frame = (n = 1, dt = 1 / 72)=>{ for(let k = 0; k < n; k += 1){ ctx.dt = dt; ctx.real = dt; ctx.view = sky.view; ctx.ball = sky.view === 'ground' ? null : BALL; rig.beforeFrame(ctx); rig.afterPlace(ctx); } };
	if(start){ rig.onStart(svc); }
	const press = (o = {})=>({ i: 0, src: { hand: null }, ray: ray(90), obj: { key: 'b:Sun', target: { kind: 'body', id: 'Sun' } }, hand: false, lens: false, late: false, point: null, ...o });
	return { sky, bridge, geo, rig, svc, ins, app, guide, events, traceView, orrery, deep, path, meteors, air, ctx, frame, press, log, BALL, last: ()=>svc.said[svc.said.length - 1] };
}

describe('拖太阳 / 月亮改时间', ()=>{
	test('手柄:挪不到三度不算拖,松手仍是点选;过了门槛停播、预览、报数,松手落定', ()=>{
		const w = setup();
		const p = w.press();
		const h = w.rig.skyDown(p);
		h.move(ray(92));
		expect(w.rig.probe.read().clock).toEqual({ kind: 'sun', grabbed: true, live: false, amount: 0 });
		expect(h.up(false)).toBe(false);
		expect(w.geo.clock.begin).not.toHaveBeenCalled();

		const g = w.rig.skyDown(p);
		g.move(ray(100));
		expect(w.geo.clock.begin).toHaveBeenCalledTimes(1);
		expect(w.svc.gestures.claim).toHaveBeenLastCalledWith(p.src, true);
		expect(w.svc.pluck.forget).toHaveBeenCalledWith(0);
		expect(w.svc.unlock).toHaveBeenCalled();
		g.move(ray(120));
		const hours = w.geo.clock.preview.mock.calls.pop()[1];
		expect(hours).toBeCloseTo(sunHours(30), 5);
		expect(w.last()).toEqual(['太阳 +2 时 0 分 → 时刻2', 2.5, true]);
		expect(w.svc.sounds.played).toEqual(['pinch', 'tick']);
		expect(g.up(false)).toBe(true);
		expect(w.geo.clock.commit).toHaveBeenCalledWith(2);
		expect(w.last()).toEqual(['太阳 +2 时 0 分 → 时刻2', 2.5, false]);
		expect(w.svc.sounds.played.pop()).toBe('select');
		expect(w.svc.refreshPanel).toHaveBeenCalled();
		expect(w.rig.probe.read().clock).toBe(null);
	});
	test('空手:先停住 0.35 秒才抓住;月亮按整天挪', ()=>{
		const w = setup();
		const p = w.press({ hand: true, obj: { key: 'b:Moon' }, ray: ray(180, 40) });
		const h = w.rig.skyDown(p);
		h.move(ray(180.5, 40));
		expect(w.rig.probe.read().clock.grabbed).toBe(false);
		clockMs += 360;
		h.move(ray(180.5, 40));
		expect(w.last()).toEqual(['抓住月亮了 · 沿天空拖:改日期', 2, false]);
		expect(w.svc.gestures.claim).toHaveBeenLastCalledWith(p.src, undefined);
		h.move(ray(190, 40)); h.move(ray(205, 40));
		expect(w.geo.clock.preview.mock.calls.pop()[1]).toBe(48);
		expect(h.up(false)).toBe(true);
		expect(w.geo.clock.commit).toHaveBeenCalledWith(48);
	});
	test('空手停住抓着以后往怀里拽:让给摘星,不改时刻(不然太阳、月亮永远拽不下来)', ()=>{
		const w = setup(), h = w.rig.skyDown(w.press({ hand: true }));
		h.move(ray(90)); clockMs += 360; h.move(ray(90));
		w.svc.pluck.pull = ()=>0.5;
		h.move(ray(97)); h.move(ray(110));
		expect(w.geo.clock.begin).not.toHaveBeenCalled();
		expect(w.svc.pluck.forget).not.toHaveBeenCalled();
		expect(h.up(false)).toBe(false);
	});
	test('空手没停住就挪开、先成了两手缩放、已经摘到手上:都不抓', ()=>{
		[(w, h)=>h.move(ray(94)), (w, h)=>{ w.svc.gestures.zooming.mockReturnValue(true); h.move(ray(90)); }, (w, h)=>{ w.svc.heldBy = 0; h.move(ray(90)); }].forEach((spoil)=>{
			const w = setup();
			const h = w.rig.skyDown(w.press({ hand: true }));
			spoil(w, h);
			w.svc.heldBy = null;
			clockMs += 1000;
			h.move(ray(90)); h.move(ray(120));
			expect(w.geo.clock.begin).not.toHaveBeenCalled();
			expect(h.up(false)).toBe(false);
		});
	});
	test('作废:手跟丢十帧以上、系统菜单盖上来、引擎取消、换了视角 —— 画面回到原来的时刻,松手也不当点选', ()=>{
		[(w, h)=>{ for(let k = 0; k < 11; k += 1){ h.move(null); } }, (w)=>w.rig.onAway(), (w, h)=>h.up(true), (w)=>w.rig.onView('outside', 'ground'), (w)=>w.rig.onEnd()].forEach((stop)=>{
			const w = setup();
			const h = w.rig.skyDown(w.press());
			h.move(ray(100));
			stop(w, h);
			expect(w.geo.clock.cancel).toHaveBeenCalledTimes(1);
			expect(w.geo.clock.commit).not.toHaveBeenCalled();
			expect(h.up(false)).toBe(true);
			expect(w.geo.clock.commit).not.toHaveBeenCalled();
		});
	});
	test('手跟丢几帧又回来:接着拖', ()=>{
		const w = setup();
		const h = w.rig.skyDown(w.press());
		h.move(ray(100));
		for(let k = 0; k < 10; k += 1){ h.move(null); }
		h.move(ray(105));
		expect(w.geo.clock.cancel).not.toHaveBeenCalled();
		expect(w.rig.probe.read().clock.amount).toBeCloseTo(1, 5);
	});
	test('不接的:别的星、放大镜里、按晚了、拖着的时候另一只手、手里正拿着星', ()=>{
		const w = setup();
		expect(w.rig.skyDown(w.press({ obj: { key: 'b:Mars' } }))).toBe(null);
		expect(w.rig.skyDown(w.press({ obj: null }))).toBe(null);
		expect(w.rig.skyDown(w.press({ lens: true }))).toBe(null);
		expect(w.rig.skyDown(w.press({ late: true }))).toBe(null);
		expect(w.rig.skyDown(w.press({ ray: null }))).toBe(null);
		w.svc.heldBy = 0;
		expect(w.rig.skyDown(w.press())).toBe(null);
		w.svc.heldBy = null;
		w.rig.skyDown(w.press());
		expect(w.rig.skyDown(w.press({ i: 1 }))).toBe(null);
	});
	test('预览隔十二帧再投一次;挪不动(出了年代)就不报落定', ()=>{
		const w = setup();
		const h = w.rig.skyDown(w.press());
		h.move(ray(105));
		const n = w.geo.clock.preview.mock.calls.length;
		for(let k = 0; k < 12; k += 1){ h.move(ray(105)); }
		expect(w.geo.clock.preview.mock.calls.length).toBe(n + 1);
		w.geo.clock.commit.mockReturnValue(false);
		h.up(false);
		expect(w.geo.clock.cancel).toHaveBeenCalled();
		expect(w.svc.sounds.played).not.toContain('select');
	});
	test('从外面看、手滑出球边:取球上最近的那点,不断开', ()=>{
		const w = setup({ view: 'outside' });
		w.frame();
		w.sky.rayEnu = ()=>null;
		const at = (x)=>({ origin: { x, y: 1.4, z: 0 }, direction: { x: 0, y: 0, z: -1 } });
		const h = w.rig.skyDown(w.press({ ray: at(0.7) }));
		h.move({ origin: { x: 0.7, y: 1.4, z: 0 }, direction: look(10) });
		const dir = w.geo.angles.mock.calls.pop()[0];
		expect(Math.hypot(...dir)).toBeCloseTo(1, 6);
		expect(dir.every(Number.isFinite)).toBe(true);
	});
	test('英文界面', ()=>{
		setLang('en');
		const w = setup();
		const h = w.rig.skyDown(w.press());
		h.move(ray(105));
		expect(w.last()[0]).toBe('Sun +1 h 0 min → 时刻1');
	});
});

describe('描二十八宿', ()=>{
	const fig0 = mansionFigures(ASTERISMS)[0];
	const starRay = (w, i, fig)=>{ const s = fig.stars[i]; return { origin: { x: 0.3, y: 1.1, z: -0.2 }, direction: world(w.geo.project(s).h) }; };
	const now = (w)=>mansionFigures(ASTERISMS).find((f)=>f.name === w.rig.probe.read().trace.fig);

	test('打开:挑一宿、说在哪边、起笔处;点到星就占住这一捏,连完整宿奏和弦、报数、换下一宿', ()=>{
		const w = setup();
		w.rig.panel.act('local:trace');
		expect(w.last()[0]).toMatch(/^描二十八宿 · .宿\(.+\) · .+ · 从一闪一闪的那颗起,捏住一颗颗连下去$/);
		expect(w.last()[1]).toBe(7);
		expect(w.svc.sounds.played).toEqual(['toggle']); expect(w.svc.closePanel).toHaveBeenCalledTimes(1);      // 板让开:要描的天就在它后头
		expect(w.rig.panel.toggles().find((t)=>t.id === 'local:trace').on).toBe(true);
		const fig = now(w);
		const first = w.rig.probe.traceInfo().next;
		const p = w.press({ ray: starRay(w, first, fig), obj: null });
		const h = w.rig.skyDown(p);
		expect(h.claim).toBe(true);
		expect(w.svc.gestures.claim).toHaveBeenCalledWith(p.src, true);
		expect(w.svc.sounds.note).toHaveBeenCalledTimes(1);
		let guard = 0;
		while(w.rig.probe.read().trace.done === 0 && guard < 60){
			guard += 1;
			const info = w.rig.probe.traceInfo();
			h.move(starRay(w, info.next, fig));
			w.frame();
		}
		expect(w.rig.probe.read().trace.done).toBe(1);
		expect(w.last()).toEqual([`${fig.name}(${fig.symbol})描好了 · 已描 1 / 28`, 3, false]);
		w.svc.sounds.note.mock.calls.slice(-3).forEach((c, k)=>expect(c[1].at).toBeCloseTo(0.18 + k * 0.12, 6));
		expect(h.up(false)).toBe(true);
		// 余辉里不接新的一捏;过了就换下一宿
		expect(w.rig.skyDown(w.press({ ray: starRay(w, 0, fig), obj: null }))).toBe(null);
		w.frame(30, 0.1);
		expect(w.rig.probe.read().trace.fig).not.toBe(fig.name);
		expect(w.rig.probe.read().trace.celebrate).toBeLessThanOrEqual(0);
	});
	test('没指着这一宿的星:不占(照旧点选);捏着往外拉有一根线跟着手,松手就收', ()=>{
		const w = setup();
		w.rig.probe.setTrace(true);
		const fig = now(w);
		expect(w.rig.skyDown(w.press({ ray: { origin: HEAD, direction: { x: 0, y: -1, z: 0 } }, obj: null }))).toBe(null);
		const i = w.rig.probe.traceInfo().next;
		const h = w.rig.skyDown(w.press({ ray: starRay(w, i, fig), obj: null }));
		h.move(ray(10, 60));
		w.frame();
		expect(w.traceView.band.mock.calls.pop()[1]).toHaveLength(3);
		h.up(false);
		w.frame();
		expect(w.traceView.band).toHaveBeenLastCalledWith(null, null);
	});
	test('天没转过七秒不重投影;走进星空时收起;系统菜单盖上来不再连', ()=>{
		const w = setup();
		w.rig.probe.setTrace(true);
		w.frame();
		const n = w.geo.project.mock.calls.length;
		w.frame(5);
		expect(w.geo.project.mock.calls.length).toBe(n);
		w.geo.jd += 1e-3;
		w.frame();
		expect(w.geo.project.mock.calls.length).toBeGreaterThan(n);
		w.deep.active = true;
		w.traceView.hide.mockClear();
		w.frame();
		expect(w.traceView.hide).toHaveBeenCalled();
		w.deep.active = false;
		const h = w.rig.skyDown(w.press({ ray: starRay(w, w.rig.probe.traceInfo().next, now(w)), obj: null }));
		w.rig.onAway();
		h.move(ray(10, 60));
		w.frame();
		expect(w.traceView.band).toHaveBeenLastCalledWith(null, null);
	});
	test('全描完:说一声;再打开从头来。关掉收起说明', ()=>{
		const w = setup();
		const { probe } = w.rig;
		probe.setTrace(true);
		for(let k = 0; k < 28; k += 1){
			const fig = now(w);
			const h = w.rig.skyDown(w.press({ ray: starRay(w, probe.traceInfo().next, fig), obj: null }));
			for(let g = 0; g < 60 && probe.read().trace.done === k; g += 1){ h.move(starRay(w, probe.traceInfo().next, fig)); w.frame(); }
			h.up(false);
			w.frame(30, 0.1);
		}
		expect(probe.read().trace).toEqual({ on: true, fig: null, done: 28, celebrate: expect.any(Number) });
		expect(w.last()).toEqual(['二十八宿都描完了', 4, false]);
		probe.setTrace(false);
		expect(w.last()[0]).toBe(null);
		expect(probe.read().banner).toBe('');
		probe.setTrace(true);
		expect(probe.read().trace.done).toBe(0);
		expect(probe.read().trace.fig).toBeTruthy();
		expect(fig0.name).toBe('角宿');
	});
	test('站在地面:有星在地平线下的宿不挑;从外面看照挑', ()=>{
		const w = setup();
		w.geo.project.mockImplementation(()=>({ h: unit([0, 1, -0.2]), alt: -11.3 }));
		w.rig.probe.setTrace(true);
		expect(w.last()[0]).toMatch(/还在地平线下/);
		const o = setup({ view: 'outside' });
		o.geo.project.mockImplementation(()=>({ h: unit([0, -1, -0.2]), alt: -11.3 }));
		o.frame();
		o.rig.probe.setTrace(true);
		expect(o.last()[0]).toMatch(/· 就在前方 ·/);
	});
	test('从外面看:按球面上的位置点,手离得近也对得准', ()=>{
		const w = setup({ view: 'outside' });
		w.frame();
		w.rig.probe.setTrace(true);
		const i = w.rig.probe.traceInfo().next;
		const at = w.sky.worldAt(w.geo.project(now(w).stars[i]).h);
		const from = { x: 0.3, y: 1.1, z: -0.2 };
		const d = { x: at.x - from.x, y: at.y - from.y, z: at.z - from.z };
		const l = Math.hypot(d.x, d.y, d.z);
		expect(w.rig.skyDown(w.press({ obj: null, ray: { origin: from, direction: { x: d.x / l, y: d.y / l, z: d.z / l } } })).claim).toBe(true);
	});
});

describe('量角度', ()=>{
	test('先点一处再点一处:天上那道弧交给天空画,读数写成度分秒;第三下从头来', ()=>{
		const w = setup();
		w.svc.panel = true;
		w.rig.panel.act('local:measure');
		expect(w.svc.closePanel).toHaveBeenCalled();
		expect(w.last()).toEqual(['点两个地方,量它们之间的角度', 6, false]);
		const a = w.rig.skyDown(w.press({ ray: ray(0, 0.001), obj: null }));
		expect(a.claim).toBe(true);
		expect(a.up(false)).toBe(true);
		expect(w.last()[0]).toBe('再点第二个地方');
		w.svc.rays[0] = ray(20, 0.001);
		w.frame(10, 0.05);
		expect(w.rig.probe.read().measure.deg).toBeCloseTo(20, 3);
		w.rig.skyDown(w.press({ ray: ray(30, 0.001), obj: null })).up(false);
		expect(w.last()).toEqual(['相距 30°00′00″', 8, false]);
		expect(angleBetween(w.sky.engine.measure.a, w.sky.engine.measure.b) * R2D).toBeCloseTo(30, 4);
		w.rig.skyDown(w.press({ ray: ray(50, 0.001), obj: null }));
		expect(w.sky.engine.measure.b).toBe(null);
	});
	test('指着星取星的正中、写上名字;按住拖到另一颗也行;取消这一捏就当没点', ()=>{
		const w = setup();
		w.rig.panel.act('local:measure');
		const h = w.rig.skyDown(w.press());
		w.sky.pick.mockReturnValue({ kind: 'body', id: 'Moon', key: 'b:Moon' });
		h.move(ray(179, 40));
		h.up(false);
		const gap = angleBetween(w.sky.scn.bodies.Sun.dir, w.sky.scn.bodies.Moon.dir) * R2D;
		expect(w.last()[0]).toMatch(new RegExp(`^太阳 — 月亮:相距 ${Math.floor(gap)}°`));
		const c = w.rig.skyDown(w.press());
		c.up(true);
		expect(w.sky.engine.measure.a).toBe(null);
	});
	test('指着地面不接;走进星空、收尾时收起;与描星宿不同时开', ()=>{
		const w = setup();
		w.rig.panel.act('local:trace');
		w.rig.panel.act('local:measure');
		expect(w.rig.probe.read().trace.on).toBe(false);
		expect(w.rig.skyDown(w.press({ ray: ray(0, -30), obj: null }))).toBe(null);
		w.rig.panel.act('local:trace');
		expect(w.sky.engine.measure).toBe(null);
		w.rig.panel.act('local:measure');
		w.rig.panel.act('deep:open');
		expect(w.sky.engine.measure).toBe(null);
		w.deep.reset();
		w.rig.panel.act('local:measure');
		w.rig.onEnd();
		expect(w.sky.engine.measure).toBe(null);
	});
});

describe('太阳系模型与走进星空', ()=>{
	test('模型:要用时才建,摆在看着的那边;视线跟着选中的行星,说明写日期', ()=>{
		const w = setup();
		expect(w.rig.orreryOpen()).toBe(false);
		w.rig.panel.act('orrery:off');
		expect(w.orrery.set).not.toHaveBeenCalled();
		w.rig.panel.act('orrery:all');
		expect(w.orrery.put).toHaveBeenCalledWith(HEAD, expect.any(Number));
		expect(w.orrery.put.mock.calls[0][1]).toBeCloseTo(0, 9);
		w.frame();
		const t = w.orrery.tick.mock.calls[0][0];
		expect(t.text()).toBe('2026-12-22  次序与方向是真的,距离压缩过');
		expect(t).toMatchObject({ jd: 2461397, scene: w.sky.scn, head: HEAD });
		w.rig.panel.act('orrery:inner');
		expect(w.orrery.put).toHaveBeenCalledTimes(1);      // 换一种摆法不挪地方
		w.ins.selected = { key: 'b:Mars' };
		w.frame();
		expect(w.orrery.aim).toHaveBeenCalledWith('Mars');
		const { text } = w.orrery.tick.mock.calls.pop()[0];
		expect(text()).toBe('2026-12-22  从地球看,火星在黄经 134°(环上的光点)');
		w.orrery.retro = true;
		expect(text()).toBe('2026-12-22  从地球看,火星在黄经 134°,正在逆行');
		expect(w.rig.orreryOpen()).toBe(true);
		expect(w.rig.panel.space().models.map((m)=>[m.id, m.active])).toEqual([['orrery:off', false], ['orrery:all', false], ['orrery:inner', true]]);
		w.rig.panel.act('orrery:inner');
		expect(w.orrery.put).toHaveBeenCalledTimes(2);      // 开着又点它:摆回面前
	});
	test('从外面看时模型收着(与球叠在一处),把手与提示也不让位;回到地面重新摆到面前;在外面点它就先回地面', ()=>{
		const w = setup();
		w.rig.panel.act('orrery:inner');
		w.frame();
		w.svc.setView('outside'); w.rig.onView('outside', 'ground');
		const n = w.orrery.tick.mock.calls.length;
		w.frame(3);
		expect(w.orrery.hide).toHaveBeenCalled();
		expect(w.orrery.tick.mock.calls.length).toBe(n);
		expect(w.rig.orreryOpen()).toBe(false);
		expect(w.orrery.mode).toBe('inner');
		w.svc.setView('ground'); w.rig.onView('ground', 'outside');
		w.frame(2);
		expect(w.orrery.put).toHaveBeenCalledTimes(2);
		expect(w.orrery.tick.mock.calls.length).toBe(n + 2);
		expect(w.rig.orreryOpen()).toBe(true);

		const o = setup({ view: 'outside' });
		o.rig.panel.act('orrery:all');
		expect(o.svc.setView).toHaveBeenCalledWith('ground');
		o.frame();
		expect(o.orrery.put).toHaveBeenCalledTimes(1);
		expect(o.orrery.tick).toHaveBeenCalled();
	});
	test('翻到「宇宙」这一页就先备着(不亮出来);别的页不备', ()=>{
		const w = setup();
		w.rig.panel.shown('find');
		w.frame();
		expect(w.deep.warm).not.toHaveBeenCalled();
		w.rig.panel.shown('space');
		w.frame(2);
		expect(w.deep.warm).toHaveBeenCalled();
		expect(w.orrery.ahead).toHaveBeenCalledTimes(2);
		expect(w.orrery.tick).not.toHaveBeenCalled();
		expect(w.rig.orreryOpen()).toBe(false);
	});
	test('看内圈时那行说明讲光点怎么看,两行写得下', ()=>{
		const w = setup();
		const ruler = { measureText: (t)=>({ width: textWidth(t, 32) }) };
		w.rig.panel.act('orrery:inner');
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const space = w.rig.panel.space();
			expect(space.note).toMatch(lang === 'zh' ? /光点.*逆行/ : /dot.*retrograde/);
			const at = layoutPanel({ tab: 'space', space }).labels.find((l)=>l.note);
			expect(noteLines(ruler, space.note, at.w).join('')).not.toMatch(/…$/);
		});
	});
	test('散开:关卡片、停带看、收放大镜;摇杆与拇指前后飞;贴着时不接', ()=>{
		const w = setup();
		expect(w.rig.stick({ x: 0, y: -1, dt: 0.1 })).toBe(false);
		expect(w.rig.micro({ type: 'forward' })).toBe(false);
		w.events.touring = true;
		w.rig.panel.act('deep:open');
		expect(w.svc.close).toHaveBeenCalled();
		expect(w.events.touring).toBe(false);
		expect(w.svc.setLens).toHaveBeenCalledWith(1);
		expect(w.deep.spread).toHaveBeenCalledWith(true, HEAD);
		expect(w.rig.stick({ x: 0, y: -1, dt: 0.1 })).toBe(true);
		expect(w.deep.fly.mock.calls[0][1]).toBeCloseTo(3.6, 9);
		expect(w.rig.stick({ x: 1, y: 0.05, dt: 0.1 })).toBe(false);      // 只左右推:照旧转身
		expect(w.rig.micro({ type: 'backward' })).toBe(true);
		expect(w.deep.fly).toHaveBeenLastCalledWith(look(0, 0), -16);
		expect(w.rig.micro({ type: 'left' })).toBe(false);
		expect(w.rig.panel.space().note).toBe('一米是八光年,现在离太阳 42 光年。朝着看的方向飞;走两步也算');
		w.rig.panel.act('era:-50000');
		expect(w.deep.travel).toHaveBeenCalledWith(-50000);
		expect(w.rig.panel.space().eras.find((x)=>x.active).label).toBe('−5 万年');
		w.rig.panel.act('deep:home');
		expect(w.deep.goHome).toHaveBeenCalled();
	});
	test('从外面看时点散开:先回地面,站稳那一帧才散;散开后去外面看就收回', ()=>{
		const w = setup({ view: 'outside' });
		w.svc.setView.mockImplementation(()=>{});
		w.rig.panel.act('deep:open');
		expect(w.svc.setView).toHaveBeenCalledWith('ground');
		w.frame();
		expect(w.deep.spread).not.toHaveBeenCalled();
		w.sky.view = 'ground';
		w.frame();
		expect(w.deep.spread).toHaveBeenCalledWith(true, HEAD);
		w.rig.onView('outside', 'ground');
		expect(w.deep.reset).toHaveBeenCalled();
	});
	test('从外面看时点年代:先回地面再拨(留在外面会把球上的星掏空);点「现在」什么也不动', ()=>{
		const w = setup({ view: 'outside' });
		w.rig.panel.act('era:0');
		expect(w.svc.setView).not.toHaveBeenCalled();
		w.svc.setView.mockImplementation(()=>{});
		w.rig.panel.act('era:50000');
		expect(w.svc.setView).toHaveBeenCalledWith('ground');
		w.frame();
		expect(w.deep.travel).not.toHaveBeenCalled();
		w.sky.view = 'ground';
		w.frame(2);
		expect(w.deep.travel.mock.calls).toEqual([[50000]]);
	});
	test('拨年代:量角度收起;开着行星的卡片合上(行星不画了),开着恒星的留着', ()=>{
		const w = setup();
		w.rig.panel.act('local:measure');
		w.ins.selected = { key: 's:32349' };
		w.rig.panel.act('era:50000');
		expect(w.sky.engine.measure).toBe(null);
		expect(w.ins.selected.key).toBe('s:32349');
		w.ins.selected = { key: 'b:Mars' };
		w.rig.panel.act('era:100000');
		expect(w.ins.selected).toBe(null);
		w.ins.selected = { key: 'b:Mars' };
		w.rig.panel.act('era:0');
		expect(w.ins.selected).toBeTruthy();
	});
	test('描二十八宿、看行星走的路:正走在星空里就先回来(星不在天上那个位置,开了也看不见)', ()=>{
		const w = setup();
		w.rig.panel.act('deep:open');
		w.rig.panel.act('local:trace');
		expect(w.deep.active).toBe(false);
		w.frame();
		expect(w.traceView.show).toHaveBeenCalled();
		w.rig.panel.act('local:trace');
		w.rig.panel.act('era:50000');
		w.rig.panel.act('find-path');
		expect(w.deep.active).toBe(false);
		expect(w.guide.find.path).toHaveBeenCalled();
		// 换一页类别、换年月不算:还在星空里
		w.rig.panel.act('deep:open');
		w.rig.panel.act('findcat:stars');
		expect(w.deep.active).toBe(true);
	});
	test('带着看一遍与描星宿、量角度不同时开:天会被转走', ()=>{
		const w = setup({ tonight: [{ id: 'body:Moon', text: '月亮' }] });
		w.rig.panel.act('tour');
		w.rig.panel.act('local:trace');
		expect(w.events.touring).toBe(false);
		w.rig.panel.act('tour');
		expect(w.rig.probe.read().trace.on).toBe(false);
		w.rig.panel.act('tour');
		w.rig.panel.act('local:measure');
		w.rig.panel.act('tour');
		expect(w.sky.engine.measure).toBe(null);
	});
	test('星表还没到:没有走进星空那几行,按了也不出事', ()=>{
		const w = setup({ deepReady: false });
		expect(w.rig.panel.space()).toMatchObject({ stars: [], fly: [], eras: [] });
		w.rig.panel.act('deep:open');
		expect(w.deep.spread).not.toHaveBeenCalled();
	});
});

describe('找星、天象与带着看', ()=>{
	test('点一颗:等那片天落地,开卡片,再转过去;走在星空里先回来', ()=>{
		const w = setup();
		w.guide.ready = false;
		w.deep.active = true;
		w.rig.panel.act('find:body:Mars');
		expect(w.deep.reset).toHaveBeenCalled();
		expect(w.guide.find.go).toHaveBeenCalledWith('body:Mars');
		expect(w.svc.sounds.played.pop()).toBe('select');
		w.frame(400);
		expect(w.svc.lookAt).not.toHaveBeenCalled();
		expect(w.rig.probe.face()).toBe('body:Mars');
		w.guide.ready = true;
		w.frame();
		expect(w.svc.show.mock.calls[0][0].key).toBe('b:Mars');
		expect(w.svc.face.pos()).toEqual(w.sky.worldAt(w.sky.scn.bodies.Mars.seen));
		w.svc.face.done(true);
		expect(w.rig.probe.face()).toBe(null);
	});
	test('转不到:没有位置就作罢;引擎一直没回话,八秒后不再等', ()=>{
		const w = setup();
		w.rig.panel.act('find:star:x');
		w.frame();
		expect(w.svc.lookAt).not.toHaveBeenCalled();
		expect(w.rig.probe.face()).toBe(null);
		w.rig.panel.act('find:body:Sun');
		w.frame(1);
		w.frame(90, 0.1);
		expect(w.rig.probe.face()).toBe(null);
	});
	test('各颗按钮去对的地方', ()=>{
		const w = setup();
		const { act, owns } = w.rig.panel;
		['find-top', 'find-path', 'findcat:stars', 'evcat:eclipse', 'event:3', 'event-place', 'event-back', 'event-ahead', 'place:np'].forEach((id)=>{ expect(owns(id)).toBe(true); act(id); });
		expect(w.guide.find.top).toHaveBeenCalled();
		expect(w.guide.find.path).toHaveBeenCalled();
		expect(w.guide.find.setCat).toHaveBeenCalledWith('stars');
		expect(w.events.setCat).toHaveBeenCalledWith('eclipse');
		expect(w.events.go).toHaveBeenCalledWith(3);
		expect(w.events.there).toHaveBeenCalled();
		expect(w.events.turn.mock.calls).toEqual([[-1], [1]]);
		expect(w.guide.places.go).toHaveBeenCalledWith('np');
		// 页面那边管的不能截下来:回到命盘那一刻、此刻、拨时间、选命盘也在内
		['play:0', 'toggle:stars', 'view:ground', 'lens:m', 'local:sound', 'preset:west', 'time:home', 'time:+1h', 'now', 'profile:a'].forEach((id)=>expect(owns(id)).toBe(false));
	});
	test('只排看得见的那一页', ()=>{
		const w = setup();
		const pg = w.rig.panel.pages('events');
		expect(w.events.sync).toHaveBeenCalled();
		expect(w.guide.find.items).not.toHaveBeenCalled();
		expect(pg.events.items).toHaveLength(1);
		expect(pg.places.map((x)=>x.id)).toEqual(['place:np', 'sky-at:place']);      // 最后一颗:自己选地点(见 skyPages.test.js)
		expect([pg.timeCards, pg.casts].map((l)=>l.map((x)=>x.id))).toEqual([['sky-at:when', 'tab:view', 'sky-read'], ['cast:chart3d', 'cast:pdsphere']]);
		w.rig.panel.shown('events');
		expect(w.events.ensure).toHaveBeenCalled();
	});
	test('带着看一遍:收面板,转到一样说一句,隔十秒半换下一样;开着面板、还在转就等;看完说一声', ()=>{
		const w = setup({ tonight: [{ id: 'body:Moon', text: '月亮' }, { id: 'body:Mars', text: '火星' }] });
		w.svc.panel = true;
		w.rig.panel.act('tour');
		expect(w.svc.closePanel).toHaveBeenCalled();
		w.frame();
		expect(w.last()).toEqual(['月亮', 10, false]);
		expect(w.svc.sounds.played.pop()).toBe('snap');
		w.frame();
		w.frame(50, 0.1);                                   // 还在转:不倒数
		expect(w.events.next).toHaveBeenCalledTimes(1);
		w.svc.face.done(true);
		w.svc.panel = true;
		w.frame(200, 0.1);
		expect(w.events.next).toHaveBeenCalledTimes(1);
		w.svc.panel = false;
		w.frame(104, 0.1);
		expect(w.events.next).toHaveBeenCalledTimes(1);
		w.frame(2, 0.1);
		expect(w.last()).toEqual(['火星', 10, false]);
		w.frame();
		w.svc.face.done(true);
		w.frame(106, 0.1);
		expect(w.last()).toEqual(['今晚就看这些', 4, false]);
	});
	test('带着看到一半,人自己回了命盘那一刻:就此停下,不再转过去、不再说话', ()=>{
		const w = setup({ tonight: [{ id: 'body:Moon', text: '月亮' }, { id: 'body:Mars', text: '火星' }] });
		w.rig.panel.act('tour');
		w.frame(2);
		w.svc.face.done(true);
		w.events.strayed.mockReturnValue(true);
		w.frame(200, 0.1);
		expect(w.events.touring).toBe(false);
		expect(w.events.next).toHaveBeenCalledTimes(1);
		expect(w.last()[0]).toBe('月亮');
	});
	test('带着看到一半再按 = 停下', ()=>{
		const w = setup({ tonight: [{ id: 'body:Moon', text: '月亮' }] });
		w.rig.panel.act('tour');
		w.rig.panel.act('tour');
		w.frame(5);
		expect(w.events.next).not.toHaveBeenCalled();
	});
	test('放大看:转过去、锁住、开到装得下它的倍数;再按收起;去找别的先收镜子;地平线下的不给', ()=>{
		const w = setup();
		const zoom = ()=>w.rig.panel.pages('find').find.actions.find((a)=>a.id === 'find-zoom');
		expect(zoom()).toBe(undefined);
		w.rig.panel.act('find:body:Moon');
		w.frame();
		w.svc.face.done(true);
		expect(zoom()).toEqual({ id: 'find-zoom', label: '放大看', kind: 'toggle', on: false });
		expect(w.rig.panel.pages('events').events.actions.some((a)=>a.id === 'find-zoom')).toBe(false);      // 别的页不给
		w.svc.panel = true;
		w.rig.panel.act('find-zoom');
		expect(w.svc.panel).toBe(false);                     // 镜子开在面前:面板先收起
		w.frame();
		w.svc.face.done(true);
		expect(w.ins.locked).toBe(true);
		expect(w.svc.lens).toBeCloseTo(zoomFor({ kind: 'body', id: 'Moon' }, w.sky.scn, 1), 6);
		expect(w.svc.lens).toBeGreaterThan(20);
		expect(zoom().on).toBe(true);
		w.rig.panel.act('find:body:Sun');
		expect(w.svc.lens).toBe(1);
		w.frame();
		w.svc.face.done(true);
		expect(w.rig.panel.pages('find').find.actions[0]).toEqual({ id: 'toggle:analemma', label: '日行迹', kind: 'toggle', on: false });
		w.rig.panel.act('find-zoom');
		w.frame();
		w.svc.face.done(false);                              // 人自己转开了:不开镜
		expect(w.svc.lens).toBe(1);
		w.sky.scn.bodies.Sun.seen = unit([0, 1, -0.3]);
		expect(zoom()).toBe(undefined);
	});
	test('给了「放大看」的那一行,说明仍写得全;会挤掉说明的就不给', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const g = { measureText: (t)=>({ width: textWidth(t, 32) * (lang === 'en' ? 0.9 : 1) }) };
			// 返回几条给了按钮;写不下的那几条宁可不给按钮
			const fits = (tab, w, notes)=>notes.filter((note)=>{
				w.guide[tab].note = ()=>note;
				const pg = w.rig.panel.pages(tab)[tab];
				const at = layoutPanel({ module: 'planetarium', tab, [tab]: pg }).labels.find((l)=>l.note);
				const given = pg.actions.some((a)=>a.id === 'find-zoom');
				if(given){ expect(noteLines(g, note, at.w).join('')).not.toContain('…'); }
				return given;
			}).length;
			const f = setup();
			f.sky.scn.bodies.Mars.radius = 5e-5;
			f.guide.find.actions = ()=>[{ id: 'find-path', label: L('收起它的路', 'Hide path') }, { id: 'play:430820', label: L('一天一步', 'Day by day') }];
			f.rig.panel.act('find:body:Mars');
			expect(fits('find', f, [L('海王星:在西南方,高 45° · 12月10日 转逆行', 'Neptune: southwest, 45° up · Dec 10 · retrograde')])).toBe(1);
			const e = setup();
			e.rig.panel.act('event:0');
			e.events.actions = ()=>[{ id: 'tour', label: L('带我看', 'Tour') }, { id: 'event-back', label: '‹' }, { id: 'event-ahead', label: '›' }];
			expect(fits('events', e, DEEP_SKY.map((o)=>L(`${deepName(o)}:${deepFact(o)}`, `${deepName(o)}. ${deepFact(o)}`)))).toBeGreaterThan(0);
			expect(fits('events', e, [L('月亮:38.4 万公里外,光走一秒多就到', 'The Moon: 384,000 km away. Its light takes just over a second'), L('木星:离我们 4.2 倍日地距离,光要走 35 分钟', 'Jupiter: 4.2 times as far as the Sun. Its light takes 35 minutes'), L('M 57:行星状星云,约 2300 光年外', 'M 57: Planetary nebula, about 2,300 light-years away')])).toBe(3);
			e.events.actions = ()=>[{ id: 'event-place', label: L('去那里看', 'Go there') }, { id: 'place:home', label: L('回命盘地点', 'Back home') }, { id: 'event-back', label: '‹' }, { id: 'event-ahead', label: '›' }];
			expect(fits('events', e, [L('食甚处在 25.5°N 133.2°W', 'Best seen from 25.5°N 133.2°W')])).toBe(1);
		});
	});
	test('放大几倍:圆面占镜子六成,行星同月亮一样看得见一个圆;恒星只近一点,没有圆面的不给', ()=>{
		const scn = { bodies: { Moon: { radius: 0.0045 }, Jupiter: { radius: 1e-4 }, Node: { point: true } } };
		expect(zoomFor({ kind: 'body', id: 'Moon' }, scn, 1)).toBeCloseTo(23.99 / (0.0045 * 2 * R2D * 1.6), 1);
		expect(zoomFor({ kind: 'body', id: 'Jupiter' }, scn, 1)).toBeCloseTo(23.99 / (1e-4 * 2 * R2D * 1.6), 0);
		expect(zoomFor({ kind: 'star' }, scn, 1)).toBeCloseTo(3, 1);
		expect(zoomFor({ kind: 'body', id: 'Node' }, scn, 1)).toBe(1);
		expect(zoomFor({ kind: 'constellation' }, scn, 1)).toBe(1);
		expect(zoomFor(null, scn, 1)).toBe(1);
	});
});

describe('播放、系统菜单、提示', ()=>{
	test('拇指点一下:停;再点按上次的快慢接着播;模块不能播就让给换视角', ()=>{
		const w = setup();
		w.app.play = 600;
		expect(w.rig.tap()).toBe(true);
		expect(w.app.act).toHaveBeenLastCalledWith('play:0');
		expect(w.svc.sounds.played.pop()).toBe('pause');
		w.rig.tap();
		expect(w.app.act).toHaveBeenLastCalledWith('play:600');
		expect(w.svc.sounds.played.pop()).toBe('play');
		const none = setup({ app: { getState: ()=>({ play: [] }) } });
		expect(none.rig.tap()).toBe(false);
	});
	test('系统菜单盖上来:播着的停、收掉接着播;实时不停;这中间有人动过就不抢', ()=>{
		const w = setup();
		w.app.play = 60;
		w.rig.onAway();
		expect(w.app.play).toBe(0);
		expect(w.guide.hold).toHaveBeenLastCalledWith(true);
		w.rig.onBack();
		expect(w.app.play).toBe(60);
		expect(w.guide.hold).toHaveBeenLastCalledWith(false);
		w.app.play = 1;
		w.app.act.mockClear();
		w.rig.onAway(); w.rig.onBack();
		expect(w.app.act).not.toHaveBeenCalled();
		w.app.play = 60;
		w.rig.onAway();
		w.app.play = 600;
		w.rig.onBack();
		expect(w.app.play).toBe(600);
	});
	test('白天的提示:开场提示收起、面板关着才说,只说一回;夜里、看得见星、从外面看不说', ()=>{
		let hint = true;
		const w = setup({ night: 0, starry: false, services: { hintUp: ()=>hint } });
		w.frame(100);
		expect(w.svc.say).not.toHaveBeenCalled();
		hint = false;
		w.svc.panel = true;
		w.frame(5);
		expect(w.svc.say).not.toHaveBeenCalled();
		w.svc.panel = false;
		w.frame(5);
		expect(w.svc.say).toHaveBeenCalledTimes(1);
		expect(w.last()).toEqual(['现在是白天。想看星星:菜单「天象」里的「今晚」,或者在「显示」的「天空」里关掉「大气与天光」', 9, false]);
		[{ night: 1, starry: false }, { night: 0, starry: true }, { night: 0, starry: false, view: 'outside' }].forEach((o)=>{ const v = setup(o); v.frame(5); expect(v.svc.say).not.toHaveBeenCalled(); });
	});
	test('选中的彗星拨出了它有轨道数据的年代:收掉卡片、放开锁定,面板收起后说一声;拿在手上的不动;拨回来了就不说', ()=>{
		const w = setup(), at = { key: 'b:1P', target: { kind: 'body', id: '1P', key: 'b:1P' } };
		w.sky.scn.bodies['1P'] = body('1P', 90, 40);
		w.ins.selected = at; w.frame();
		expect(w.svc.close).not.toHaveBeenCalled();
		const kept = w.sky.scn.bodies['1P'];
		delete w.sky.scn.bodies['1P'];
		w.ins.held = true; w.frame(); expect(w.svc.close).not.toHaveBeenCalled();
		w.ins.held = false; w.svc.panel = true; w.frame(3);
		expect(w.svc.close).toHaveBeenCalledTimes(1); expect(w.svc.say).not.toHaveBeenCalled();
		w.svc.panel = false; w.frame(3);
		expect(w.svc.said).toEqual([['哈雷彗星:这个日期没有它的轨道数据,换个日期再看', 6, false]]);
		// 面板还开着就拨回来了:不说
		w.sky.scn.bodies['1P'] = kept; w.ins.selected = at; w.svc.panel = true; delete w.sky.scn.bodies['1P']; w.frame();
		w.sky.scn.bodies['1P'] = kept; w.svc.panel = false; w.frame(2);
		expect(w.svc.said).toHaveLength(1);
	});
	test('撑不住帧率:换简洁的天空,面板收起后说一声;走进星空、看着房间、已经换过、测试钉住时不换', ()=>{
		const w = setup();
		w.svc.panel = true;
		expect(w.rig.onStruggle()).toBe(true);
		w.frame();
		expect(w.svc.say).not.toHaveBeenCalled();
		w.svc.panel = false;
		w.frame();
		expect(w.last()).toEqual(['为了画面流畅,已换成简洁的天空', 7, false]);
		expect(w.rig.panel.session()).toBe(null);
		expect(w.rig.onStruggle()).toBe(false);
		const d = setup();
		d.deep.active = true;
		expect(d.rig.onStruggle()).toBe(false);
		expect(d.sky.ease).not.toHaveBeenCalled();
		d.deep.active = false;
		window.__horosaXRProbe = { keepSky: true };
		expect(d.rig.onStruggle()).toBe(false);
		expect(d.rig.probe.easeSky()).toBe(true);           // 模拟头显自己换:不出声
		d.frame();
		expect(d.svc.say).not.toHaveBeenCalled();
	});
	test('环境声:夜色、站在哪、散开多少交过去;系统菜单盖着就静下来;开关记住', ()=>{
		const w = setup({ night: 0.8 });
		w.ctx.away = true;
		w.frame();
		expect(w.air.tick).toHaveBeenLastCalledWith(1 / 72, { night: 0.8, ground: true, space: 0, on: false });
		w.rig.panel.act('local:air');
		expect(w.rig.panel.toggles()[0]).toMatchObject({ id: 'local:air', on: false });
		expect(setup().rig.panel.toggles()[0].on).toBe(false);
	});
	test('页面那边要说的话(出了可看的年代)写在提示板上;收尾后还给平面', ()=>{
		const w = setup();
		w.bridge.note('头显版可看 1–2 年');
		expect(w.last()).toEqual(['头显版可看 1–2 年', 4, false]);
		expect(w.rig.probe.read().banner).toBe('头显版可看 1–2 年');
		w.rig.onEnd();
		expect(w.bridge.note).toBe(null);
	});
	test('名牌大小:记住并交给天空', ()=>{
		const w = setup();
		w.rig.panel.act('label:xl');
		expect(w.sky.setLabelScale).toHaveBeenCalledWith(2.2);
		expect(w.rig.panel.labels().find((x)=>x.active).id).toBe('label:xl');
	});
	test('换语言:模型的说明、路、流星雨的字重写;收尾后不再理', ()=>{
		const w = setup();
		w.rig.panel.act('orrery:all');
		w.frame();
		setLang('en');
		w.frame();
		expect(w.orrery.tick.mock.calls.pop()[0].text()).toBe('2026-12-22   order and directions are real, distances are squeezed');
		[w.path, w.meteors].forEach((x)=>expect(x.repaint).toHaveBeenCalled());
		expect(w.rig.hints.extra()).toBe('Stick ←→ turn, ↑↓ magnifier · A / X: view from outside');
		const n = w.path.repaint.mock.calls.length;
		w.rig.onEnd();
		setLang('zh');
		expect(w.path.repaint.mock.calls.length).toBe(n);
		expect(w.guide.dispose).toHaveBeenCalled();
		expect(w.deep.dispose).toHaveBeenCalled();
		expect(w.orrery.dispose).toHaveBeenCalled();
		expect(w.air.dispose).toHaveBeenCalled();
		w.rig.dispose();                                      // 收过了:再收一次无妨
		expect(w.guide.dispose).toHaveBeenCalledTimes(1);
	});
	test('每帧:路、流星、星空走一步;还没开场时面板照样排得出来', ()=>{
		const w = setup();
		w.frame();
		expect(w.path.tick).toHaveBeenCalledWith(1 / 72);
		expect(w.meteors.tick).toHaveBeenCalledWith(1 / 72);
		expect(w.deep.tick).toHaveBeenCalledWith(1 / 72, { head: HEAD });
		const cold = setup({ start: false });
		expect(cold.rig.panel.space()).toBe(null);
		expect(cold.rig.panel.pages('find')).toEqual({});
		expect(cold.rig.panel.toggles().map((t)=>t.id)).toEqual(['local:air', 'local:measure']);
		expect(cold.rig.panel.session()).toBe(null);
		expect(()=>cold.rig.dispose()).not.toThrow();
	});
	test('哪一样建不出来只少那一样', ()=>{
		const w = setup({ start: false });
		const bad = ()=>{ throw new Error('x'); };
		const rig = createSkyRig({ sky: w.sky, app: w.app, parts: { clock: bad, guide: bad, deepStars: bad, ambience: bad, orrery: bad, traceView: bad } });
		rig.onStart(w.svc);
		rig.panel.act('orrery:all');
		expect(()=>{ rig.beforeFrame(w.ctx); rig.afterPlace(w.ctx); rig.onEnd(); }).not.toThrow();
	});
});

describe('模拟头显的读数', ()=>{
	test('时刻、说明、天上画着什么、画多大', ()=>{
		const w = setup();
		w.rig.panel.act('find:body:Mars');
		const { probe } = w.rig;
		expect(probe.read()).toMatchObject({ clock: null, jd: 2461397, banner: '', measure: null, trace: { on: false, fig: null, done: 0 } });
		expect(probe.realSky()).toMatchObject({ sunAlt: -30, stars: 45655, starsOn: true, eye: 1.6, near: true, limit: 6, deep: { s: 0 } });
		expect(probe.bodySize('Moon')).toEqual({ drawn: 1.8, real: 0.52 });
		expect(probe.skyParts()).toMatchObject({ stars: true, milky: true, lines: 4, names: 60 });
		expect(probe.starsDrawn()).toBe(5200);
		const before = probe.layersOn();
		w.sky.fade = { lines: 0, labels: 0 };
		expect(probe.layersOn()).toBeLessThan(before);
		expect(probe.targetOf('b:Mars').key).toBe('b:Mars');
		expect(probe.targetOf('s:9')).toBe(null);
		w.sky.plain = true;
		expect(probe.realSky()).toBe(null);
	});
	test('日月食', ()=>{
		const w = setup();
		expect(w.rig.probe.eclipse()).toBe(null);
		const { scn } = w.sky;
		scn.bodies.Moon = { ...body('Moon', 90, 30), radius: 0.0048 };
		scn.solarEclipse = 1; scn.totality = true;
		const e = w.rig.probe.eclipse();
		expect(e).toMatchObject({ kind: 'solar', cover: 1, total: true, gap: 0 });
		expect(e.mag).toBeCloseTo((0.0045 + 0.0048) / 0.009, 6);
		expect(eclipseNow({ ...scn, solarEclipse: 0, lunarEclipse: 1, shadow: { umbra: 2.7, offset: [0.3, 0.4, 0] } })).toMatchObject({ kind: 'lunar', total: true, mag: 1.6 });
		expect(eclipseNow(null)).toBe(null);
	});
});

describe('几边都要占住一页时并在一起', ()=>{
	const rows = [{ label: '', items: [{ id: 'findcat:search:a', label: 'A' }] }];
	test('找星那边自己排的那一页照给,「放大看」还在原来的单子里;别的页不受影响', ()=>{
		const w = setup();
		w.guide.pages = jest.fn((tab)=>(tab === 'find' ? { over: { find: rows } } : {}));
		w.rig.panel.act('find:body:Mars'); w.frame();
		w.svc.face.done(true);
		const pg = w.rig.panel.pages('find');
		expect([pg.over, pg.find.actions.map((x)=>x.id)]).toEqual([{ find: rows }, expect.arrayContaining(['find-zoom'])]);
		expect(w.rig.panel.pages('events').over).toBeUndefined();
		w.svc.panel = true;
		Object.assign(w.sky.scn, { moonAge: 100, lst: 30, eps: 23.44 });
		w.guide.pages = (tab)=>(tab === 'find' ? { over: { find: rows } } : {});
		w.rig.panel.act('sky-read');
		expect(w.rig.panel.pages('time').over.time.length).toBeGreaterThan(3);
		expect(w.rig.panel.pages('time').over.find).toBeUndefined();
		expect(w.rig.panel.pages('find').over).toEqual({ find: rows });
	});
	test('键盘上的键归找星管', ()=>{
		const w = setup();
		expect(w.rig.panel.owns('findcat:search:a')).toBe(true);
		w.rig.panel.act('findcat:search:a');
		expect(w.guide.find.setCat).toHaveBeenCalledWith('search:a');
	});
	test('起盘的两颗归应用管,天文馆不接', ()=>{
		const w = setup();
		['cast:chart3d', 'cast:pdsphere'].forEach((id)=>{ expect(w.rig.panel.owns(id)).toBe(false); expect(w.rig.panel.pages('more').casts.map((x)=>x.id)).toContain(id); });
	});
});

describe('放大镜推到头', ()=>{
	const at30 = (w, lens = 30)=>{ w.ctx.lens = lens; w.frame(2); };
	test.each([['zh', '锁住它,还能再放大'], ['en', 'Lock it to zoom in further']])('%s:镜心对着一颗有圆面的、没锁:说一声锁住还能再近,只说一回', (lang, text)=>{
		setLang(lang);
		const w = setup();
		w.sky.scn.sunAlt = -30;
		w.ins.hover = { key: 'b:Mars', target: { kind: 'body', id: 'Mars' } };
		at30(w, 12);
		expect(w.svc.said).toHaveLength(0);
		at30(w);
		expect(w.last()[0]).toBe(text);
		w.frame(600); const n = w.svc.said.length;
		at30(w);
		expect(w.svc.said).toHaveLength(n);
	});
	test('锁着的、恒星、开着面板时不说', ()=>{
		[(w)=>{ w.ins.locked = true; w.ins.selected = { target: { kind: 'body', id: 'Mars' } }; }, (w)=>{ w.ins.hover = { target: { kind: 'star' } }; }, (w)=>{ w.ins.hover = { target: { kind: 'body', id: 'Mars' } }; w.svc.panel = true; }, ()=>{}].forEach((f)=>{
			const w = setup();
			f(w); at30(w);
			expect(w.svc.said).toHaveLength(0);
		});
	});
});

describe('在曲线上拨到另一刻以后', ()=>{
	const t = (id)=>({ key: `b:${id}`, target: { kind: 'body', id } });
	test('还在眼前的不转;转到旁边、身后的替人转回来;锁着的、走在星空里的不管', ()=>{
		const w = setup();
		w.sky.scn.bodies.Mars = body('Mars', 20, 20);
		w.rig.card.face(t('Mars'));
		expect(w.svc.lookAt).not.toHaveBeenCalled();
		w.sky.scn.bodies.Mars = body('Mars', 350, 60);
		w.rig.card.face(t('Mars'));
		expect(w.svc.lookAt).not.toHaveBeenCalled();
		w.sky.scn.bodies.Mars = body('Mars', 200, 20);
		w.rig.card.face(t('Mars'));
		expect(w.svc.lookAt).toHaveBeenCalledTimes(1);
		expect(w.svc.face.pos()).toEqual(w.sky.worldAt(w.sky.scn.bodies.Mars.seen));
		w.ins.locked = true; w.rig.card.face(t('Mars'));
		w.ins.locked = false; w.deep.active = true; w.rig.card.face(t('Mars')); w.deep.active = false;
		expect(w.svc.lookAt).toHaveBeenCalledTimes(1);
		w.sky.view = 'outside'; w.sky.scn.bodies.Mars = body('Mars', 10, 20); w.rig.card.face(t('Mars'));
		expect(w.svc.lookAt).toHaveBeenCalledTimes(2);
	});
	test('捏着曲线时,另一只手抓不到太阳;拖着太阳时曲线也认得', ()=>{
		const w = setup();
		w.sky.timeHeld = true;
		expect(w.rig.skyDown(w.press())).toBeNull();
		w.sky.timeHeld = false;
		const h = w.rig.skyDown(w.press());
		h.move(ray(100));
		expect(w.sky.timeHeld).toBe(true);
		h.up(false);
		expect(w.sky.timeHeld).toBe(false);
		const g = w.rig.skyDown(w.press());
		g.move(ray(100)); w.rig.onAway();
		expect(w.sky.timeHeld).toBe(false);
	});
	test('会话没开之前、收场以后叫它:不出错', ()=>{
		const w = setup({ start: false });
		expect(()=>{ w.rig.card.hear('tick'); w.rig.card.face(t('Mars')); }).not.toThrow();
	});
});
