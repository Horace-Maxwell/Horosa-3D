// 平面盘的总控:天空 → 等盘 → 落定 → 换一种 → 回去;算不出来、等太久、半路改主意都收得了场。画法与取数是假的,three 是真的。
import * as THREE from 'three';
import { createFlat, framePace } from '../xr/flat/stage';
import { createFlatDoor, flatAct, flatItems } from '../xr/flatDoor';
import { layBar, BAR_W } from '../xr/flat/board';
import { risingOf } from '../xr/flat/source';
import { BALL, HOLD, RUN_S, dirOf, spotOf } from '../xr/flat/unfold';
import { v3, sub } from '../xr/vecMath';
import { wallPose } from '../xr/hudLayout';
import { L, setLang } from '../questI18n';
import { fakeCanvas } from './helpers/pdBench';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
const EYE = v3(0, 1.6, 0), GAZE = v3(0, 0, -1), DT = 1 / 72, UP = RUN_S + 1.4, DOWN = 4.1;      // 化成盘、放回去各演多久(留一点余量:盘比天多转的角度大时落得慢些)
const val = (v)=>({ value: v }), when = (d, t)=>({ date: val({ format: ()=>d }), time: val({ format: ()=>t }), zone: val('+08:00'), lat: val('39n54'), lon: val('116e24'), gpsLat: val(39.9), gpsLon: val(116.4) });
jest.mock('../../models/astro/fields', ()=>({ fieldsToParams: (f)=>({ date: f.date.value.format(), time: f.time.value.format() }) }));
let make;
beforeEach(()=>{ make = fakeCanvas(); jest.spyOn(console, 'error').mockImplementation(()=>{}); });
afterEach(()=>{ make(); console.error.mockRestore(); });

const BODIES = { Sun: { u: 0.8, v: 0.4, size: 0.04, angle: 0, text: 'A', font: 'x', weight: 400, color: '#fff' }, Moon: { u: 0.3, v: 0.7, size: 0.04, angle: 0, text: 'B', font: 'x', weight: 400, color: '#fff' } };
const flush = async ()=>{ for(let i = 0; i < 30; i += 1){ await Promise.resolve(); } };
function world({ calm = false } = {}){
	const heard = [], drawn = [], shownCards = [], held = [], w = { heard, drawn, shownCards, held, late: null, bad: null, fields: when('2026-12-21', '21:00'), jump: false, closed: 0, told: [] };
	const wheel = (kind)=>({
		draw: async ({ pace, signal, style })=>{ drawn.push(style ? `${kind}:${style}` : kind); if(w.late){ await w.late; } await pace.turn(); if(signal.aborted){ throw Object.assign(new Error('x'), { name: 'AbortError' }); } if(w.bad === kind){ throw Object.assign(new Error('算不出来'), { told: true }); } return { bodies: BODIES, ring: kind === 'india' ? null : { u: 0.5, v: 0.5, r: 0.49 }, data: { kind } }; },
		facts: (id, data)=>(id === 'Sun' ? { title: `${data.kind} 太阳`, sub: '射手', rows: [['宫位', '第 5 宫'], ['六合', '月亮']] } : null), ...(kind === 'astro' ? { aspectsOf: (id)=>(id === 'Sun' ? [{ id: 'Moon', asp: 60 }] : []) } : {}),
	});
	const source = {
		home: ()=>'回到星空', ready: ()=>w.why || '', caption: (f)=>f.date.value.format(), fields: ()=>w.fields, hold: (on)=>held.push(on), moved: ()=>{ const j = w.jump; w.jump = false; return j; },
		scene: ()=>({ stars: [[dirOf(10, 20), 1]], lines: [[dirOf(10, 20), dirOf(20, 20)]], zenith: dirOf(200, 50), east: dirOf(104, 0), asc: 104, mc: 14, bodies: [{ id: 'Sun', lon: 270, lat: 0, tone: '#fff' }, { id: 'Moon', lon: 10, lat: 4, tone: '#fff' }, { id: 'Pluto', lon: 300, lat: -3, tone: '#fff' }] }),
		from: (h)=>({ C: h, R: 344, q: { x: 0, y: 0, z: 0, w: 1 } }),
	};
	w.overlay = new THREE.Scene();
	w.opts = { overlay: w.overlay, renderer: { initTexture(){ w.sent = (w.sent || 0) + 1; } }, source, calm, sound: (k)=>heard.push(k), close: ()=>{ w.closed += 1; }, say: (t)=>w.told.push(t), show: (t)=>shownCards.push(t.key), load: async (k)=>wheel(k), ask: async ()=>({ chart: { objects: [] } }) };
	w.go = async (f, s = 1, o = {})=>{ for(let i = 0; i < s / DT; i += 1){ f.step({ dt: DT, head: EYE, look: GAZE, ...o }); await flush(); } };
	return w;
}
const at = (f, u, v)=>({ origin: EYE, direction: sub(spotOf(f.board(), u, v), EYE) });

describe('化成盘', ()=>{
	test('从天空到落定,再倒着回去:出声、停播、续播都只一次;收场后什么都不画', async ()=>{
		const w = world(), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE });
		expect(f.open('astro')).toBe(''); expect([f.on, f.landed, f.phase]).toEqual([true, false, 'rising']);
		await w.go(f, UP); expect([f.phase, f.landed, f.kind]).toEqual(['landed', true, 'astro']);
		expect(w.drawn).toEqual(['astro']); expect(w.heard).toEqual(['morph', 'select']); expect(w.held).toEqual([true]);
		expect(f.probe().bodies).toEqual(['Sun', 'Moon']); expect(f.probe().caption).toBe('2026-12-21');
		f.back(); f.back(); expect(f.phase).toBe('leaving'); await w.go(f, DOWN);
		expect(f.phase).toBe('off'); expect(w.held).toEqual([true, false]); expect(w.heard).toEqual(['morph', 'select', 'back']);
		expect(w.overlay.children.filter((m)=>m.visible)).toEqual([]);
		f.open('astro'); await w.go(f, UP); expect(f.landed).toBe(true); expect(w.drawn).toEqual(['astro']);      // 同一刻再开:不用重画
		f.dispose(); expect(w.overlay.children.length).toBe(0);
	});
	test('一样一样来:先收成面前的一颗球、停一下,再转过来,然后才压平;本来就捧着球的不用退那么久', async ()=>{
		const w = world(), f = createFlat(w.opts), seen = []; f.step({ dt: DT, head: EYE, look: GAZE }); f.open('astro');
		const globe = ()=>w.overlay.children.find((m)=>m.isMesh && m.geometry.type === 'SphereGeometry' && m.geometry.parameters.radius === 1);
		for(let i = 0; i < 72 * 4.2; i += 1){ f.step({ dt: DT, head: EYE, look: GAZE }); await flush(); if(i % 36 === 35){ seen.push(globe().visible); } }
		expect(seen.slice(0, 2)).toEqual([false, false]); expect(seen.slice(3, 7)).toEqual([true, true, true, true]);      // 两秒到三秒半:眼前有一颗球
		await w.go(f, 2.4); expect([f.landed, globe().visible]).toEqual([true, false]); f.dispose();
		const near = world(); near.opts.source.from = ()=>({ C: v3(0, 1.3, -1.4), R: 0.6, q: { x: 0, y: 0, z: 0, w: 1 } }); const g = createFlat(near.opts); g.step({ dt: DT, head: EYE, look: GAZE }); g.open('astro'); await near.go(g, 0.95); expect(g.probe().t).toBeGreaterThan(BALL); g.dispose();
	});
	test('盘还没好就停在收成一圈的地方等,写着正在起盘;好了接着落', async ()=>{
		const w = world(); let done; w.late = new Promise((r)=>{ done = r; });
		const f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE }); f.open('guolao'); await w.go(f, 5.4);
		expect(f.probe().t).toBe(HOLD); expect(f.probe().caption).toMatch(/Qi Zheng/); expect(f.bar).not.toBe(null);
		done(); await w.go(f, 2.4); expect(f.landed).toBe(true); f.dispose();
	});
	test('算不出来、等太久:说一声,放回天空;看着一张时换不成,还看原来那张', async ()=>{
		const w = world(), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE });
		w.bad = 'astro'; f.open('astro'); await w.go(f, 2); expect(f.phase).toBe('off'); expect(w.told).toEqual(['算不出来']); expect(w.held).toEqual([true, false]);
		f.open('india'); await w.go(f, UP); expect(f.kind).toBe('india'); f.open('astro'); await w.go(f, 0.5);
		expect([f.phase, f.kind]).toEqual(['landed', 'india']); expect(f.probe().note).toBe('算不出来');
		f.back(); await w.go(f, DOWN); w.bad = null; w.late = new Promise(()=>{}); w.fields = when('2027-01-01', '08:00'); f.open('astro'); await w.go(f, 28); expect(f.phase).not.toBe('landed'); expect(w.told[1]).toMatch(/too long/); await w.go(f, 2); expect(f.phase).toBe('off');
		f.dispose();
	});
	test('没成过一回再点:上回那句话收掉;改了时刻没画成的,再点亮着的那一种就是再试,换一种也照新时刻', async ()=>{
		const w = world(), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE });
		w.bad = 'astro'; f.open('astro'); await w.go(f, 2); expect(f.phase).toBe('off'); w.bad = null; f.open('astro'); await w.go(f, UP); expect([f.landed, f.probe().note, f.probe().caption]).toEqual([true, '', '2026-12-21']);
		w.bad = 'astro'; w.fields = when('2026-12-22', '08:00'); w.jump = true; await w.go(f, 1.5); expect([f.landed, f.probe().note]).toEqual([true, '算不出来']);
		w.bad = null; w.drawn.length = 0; f.open('astro'); await w.go(f, 1); expect(w.drawn).toEqual(['astro']); expect(f.probe().caption).toBe('2026-12-22');
		w.drawn.length = 0; f.open('astro'); await w.go(f, 1); expect(w.drawn).toEqual([]);      // 时刻没变:只摆回面前
		w.fields = when('2026-12-23', '08:00'); f.open('guolao'); await w.go(f, 1); expect([f.kind, f.probe().caption]).toEqual(['guolao', '2026-12-23']); f.dispose();
	});
	test('天空没准备好:不开,说原因', ()=>{ const w = world(), f = createFlat(w.opts); w.why = '星空还没画好'; expect(f.open('astro')).toBe('星空还没画好'); expect(f.on).toBe(false); expect(w.held).toEqual([]); f.dispose(); });
	test('换一种、换样式、连点两种只认后一种;落的半道上改主意,落定后再换', async ()=>{
		const w = world(), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE });
		f.open('astro'); f.open('guolao'); await w.go(f, UP); expect([f.landed, f.kind]).toEqual([true, 'guolao']); expect(f.board().width).toBeCloseTo(1.25, 2);
		f.open('astro'); f.open('india'); await w.go(f, 0.6); expect(f.probe().bodies.length).toBe(2); expect(f.kind).toBe('india'); expect(f.board().width).toBeCloseTo(0.95, 2);
		const low = spotOf(f.board(), 0.5, 1).y, b = f.barPoint('flat:style'); expect(b).toBeTruthy();
		f.press({ u: b.x / 0.93 + 0.5, v: 0.4 }); await w.go(f, 0.4); expect(w.drawn).toContain('india:north'); expect(f.probe().style).toBe('north');
		f.zoom(1.3); await w.go(f, 0.5); expect(f.board().width).toBeCloseTo(0.95 * 1.3, 2); expect(spotOf(f.board(), 0.5, 1).y).toBeCloseTo(low, 5);
		f.zoom(9); expect(f.board().width).toBeLessThanOrEqual(1.6);
		f.back(); await w.go(f, DOWN); f.open('astro'); await w.go(f, 4.3); expect([f.phase, f.probe().t > HOLD]).toEqual(['rising', true]); f.open('guolao'); await w.go(f, 2.6); expect([f.landed, f.kind]).toEqual([true, 'guolao']); f.dispose();
	});
	test('演着的时候捏一下:到头;倒着放也一样', async ()=>{
		const w = world(), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE }); expect(f.skip()).toBe(false);
		f.open('astro'); await w.go(f, 0.2); expect(f.skip()).toBe(true); await w.go(f, 0.2); expect(f.landed).toBe(false); f.skip(); await w.go(f, 0.3); expect(f.landed).toBe(true); expect(f.skip()).toBe(false);
		f.back(); await w.go(f, 0.1); expect(f.skip()).toBe(true); await w.go(f, 0.1); expect(f.phase).toBe('off'); f.dispose();
	});
	test('放回去:球张开成满天照化盘时一样慢;等着办别的事时折回那颗球就停住、淡掉,不从身边飞过去', async ()=>{
		const w = world(), f = createFlat(w.opts), leave = async (g)=>{ f.open('astro'); await w.go(f, UP); f.back(g); const ts = []; for(let i = 0; i < 600 && f.phase === 'leaving'; i += 1){ ts.push(f.probe().t); f.step({ dt: DT, head: EYE, look: GAZE }); await flush(); } return ts; };
		f.step({ dt: DT, head: EYE, look: GAZE });
		const slow = await leave(null); expect(slow.filter((t)=>t < BALL).length * DT).toBeGreaterThan(1.75); expect(slow.length * DT).toBeLessThan(DOWN);
		const done = jest.fn(), quick = await leave(done); expect(Math.min(...quick)).toBeCloseTo(BALL, 6); expect(quick.length * DT).toBeLessThan(1.5); expect(done).toHaveBeenCalledTimes(1); expect(f.phase).toBe('off');
		f.open('astro'); await w.go(f, UP); f.back(done); await w.go(f, 1); f.skip(); await w.go(f, 0.1); expect(f.phase).toBe('off'); expect(done).toHaveBeenCalledTimes(2);
		f.open('astro'); await w.go(f, UP); f.back(done); await w.go(f, 1.1); f.back(); await w.go(f, 0.4); expect(f.phase).toBe('off'); expect(done).toHaveBeenCalledTimes(3); f.dispose();      // 赶着的时候又点了「回去」:照样办完,不黑一下
	});
	test('刚要走又点了一种:从那里接着往回演,不从头来', async ()=>{
		const w = world(), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE }); f.open('astro'); await w.go(f, UP); f.back(); await w.go(f, 1.2); const { t } = f.probe(); expect(t).toBeLessThan(0.7); expect(t).toBeGreaterThan(0.3);
		f.open('guolao'); expect(f.probe().t).toBe(t); await w.go(f, UP); expect([f.landed, f.kind]).toEqual([true, 'guolao']); expect(w.held).toEqual([true]); f.dispose();
	});
	test('看着盘改了时刻:等它停下来,照新的重画', async ()=>{
		const w = world(), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE }); f.open('astro'); await w.go(f, UP);
		w.fields = when('2026-12-22', '21:00'); w.jump = true; await w.go(f, 0.4); w.jump = true; await w.go(f, 0.34); expect(w.drawn.length).toBe(1); await w.go(f, 1); expect(w.drawn).toEqual(['astro', 'astro']); expect(f.probe().caption).toBe('2026-12-22'); f.dispose();
	});
	test('看着盘换了语言:照新写法重画一张;收着的时候换:画好的作废', async ()=>{
		const w = world(), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE }); f.open('astro'); await w.go(f, UP); setLang('zh'); await w.go(f, 1.4); expect(w.drawn.length).toBe(2); expect(f.probe().labels[0]).toBe('占星盘');
		f.back(); await w.go(f, DOWN); expect(f.probe().textures).toBe(1); setLang('en'); expect(f.probe().textures).toBe(0); f.dispose(); setLang('zh'); setLang('en');
	});
	test('重画没画成:按钮带写的时刻、样式都是眼前这张的;换一种等太久也留在原来那张,等着时照样点得着', async ()=>{
		const w = world(), f = createFlat(w.opts), x = f.wrap({}); f.step({ dt: DT, head: EYE, look: GAZE }); f.open('india'); await w.go(f, UP);
		const style = ()=>{ const b = f.barPoint('flat:style'); f.press({ u: b.x / 0.93 + 0.5, v: 0.4 }); };
		w.bad = 'india'; w.fields = when('2027-01-01', '08:00'); w.jump = true; await w.go(f, 1.5); await w.go(f, 8.5); expect([f.probe().caption, f.probe().note !== '']).toEqual(['2026-12-21', true]);
		style(); await w.go(f, 0.4); expect([f.probe().style, f.phase]).toEqual(['south', 'landed']);
		w.bad = null; w.late = new Promise(()=>{}); f.open('guolao'); await w.go(f, 1); expect(f.probe().busy).toBe(true); expect(x.pick(at(f, 0.81, 0.41), 1).key).toBe('f:india:Sun');
		await w.go(f, 20); expect([f.phase, f.kind, f.probe().busy]).toEqual(['landed', 'india', false]); expect(f.probe().note).toMatch(/too long/); f.dispose();
	});
	test('同一种盘换了时刻:开着的卡片照新的重写;换了种类:收起', async ()=>{
		const w = world(); let again = 0; const f = createFlat({ ...w.opts, renew: ()=>{ again += 1; } }); f.step({ dt: DT, head: EYE, look: GAZE }); f.open('astro'); await w.go(f, UP); const { closed } = w;
		w.fields = when('2026-12-22', '21:00'); w.jump = true; await w.go(f, 1.5); expect([again, w.closed]).toEqual([1, closed]); f.open('india'); await w.go(f, 1); expect(again).toBe(1); expect(w.closed).toBeGreaterThan(closed); f.dispose();
	});
	test('转过身再点亮着的那一种:盘摆回面前', async ()=>{
		const w = world(), f = createFlat(w.opts), side = { look: v3(1, 0, 0) }; f.step({ dt: DT, head: EYE, look: GAZE }); f.open('astro'); await w.go(f, UP); await w.go(f, 0.1, side); expect(f.board().P.z).toBeLessThan(-1.1); f.open('astro'); await w.go(f, 0.1, side); expect(f.board().P.x).toBeGreaterThan(1.1); expect(f.landed).toBe(true); f.dispose();
	});
	test('看得见房间:演员亮起来以后、看着盘时不画原来的天空,回去的末了再画;看不见房间时照画(压暗)', async ()=>{
		for(const veil of [()=>0.4, ()=>null]){
			const w = world(), f = createFlat({ ...w.opts, veil }), room = veil() !== null; f.step({ dt: DT, head: EYE, look: GAZE }); expect(f.covers).toBe(false); f.open('astro'); await w.go(f, 0.04); expect(f.covers).toBe(false);
			await w.go(f, 0.5); expect(f.covers).toBe(room); await w.go(f, UP); expect([f.landed, f.covers]).toEqual([true, room]); f.back(); await w.go(f, 0.8); expect(f.covers).toBe(room); await w.go(f, 3.3); expect([f.phase, f.covers]).toEqual(['off', false]); f.dispose();
		}
	});
	test('三种盘都先备好;取不到就下回再试', async ()=>{
		const w = world(), took = [], f = createFlat({ ...w.opts, load: (k)=>{ took.push(k); return w.opts.load(k); } }); f.warm(); await w.go(f, 0.5); expect(took).toEqual(['astro', 'guolao', 'india']); f.dispose();
	});
	test('重新居中:盘跟到新的正前方', async ()=>{
		const w = world(), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE }); f.open('astro'); await w.go(f, UP); f.recenter();
		await w.go(f, 0.1, { look: v3(1, 0, 0) }); expect(f.board().P.x).toBeGreaterThan(1.1); expect(f.board().P.z).toBeCloseTo(0, 5); f.dispose();
	});
	test('关掉动画的人:很快淡过去', async ()=>{ const w = world({ calm: true }), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE }); f.open('astro'); await w.go(f, 0.7); expect(f.landed).toBe(true); f.dispose(); });
});

describe('指与查看', ()=>{
	const inner = ()=>({ pick: jest.fn(()=>({ key: 's:1' })), label: ()=>({ title: '天上的' }), detail: ()=>({ title: '天上的' }), position: ()=>v3(1, 1, 1), act: jest.fn(), emptyPick: ()=>({ key: 'e' }) });
	test('开着盘指的是盘上的星;过场里谁也指不着;回到天空照旧', async ()=>{
		const w = world(), f = createFlat(w.opts), a = inner(), x = f.wrap(a); f.step({ dt: DT, head: EYE, look: GAZE });
		expect(x.pick({}, 1).key).toBe('s:1'); f.open('astro'); await w.go(f, 0.3); expect(x.pick({ origin: EYE, direction: GAZE }, 1)).toBe(null); expect(x.emptyPick({})).toBe(null);
		await w.go(f, UP); const t = x.pick(at(f, 0.81, 0.41), 1); expect(t).toMatchObject({ key: 'f:astro:Sun', flat: true, lockable: false }); expect(x.pick(at(f, 0.5, 0.5), 1)).toBe(null);
		expect(x.label(t)).toMatchObject({ title: 'astro 太阳', kicker: '射手', plain: true });
		const d = x.detail(t); expect(d.rows).toEqual([['宫位', '第 5 宫']]); expect(d.list.items).toEqual([{ id: 'Moon', text: '六合  月亮' }]); expect(d.footer).toBeTruthy();
		x.act('Moon', t); expect(w.shownCards).toEqual(['f:astro:Moon']); expect(a.act).not.toHaveBeenCalled(); x.act('Moon', { key: 's:1' }); expect(a.act).toHaveBeenCalled();
		const p = x.position(t), q = spotOf(f.board(), 0.8, 0.4); expect(Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z)).toBeLessThan(0.006);
		expect(x.detail(x.pick(at(f, 0.3, 0.7), 1)).title).toBe('Moon');      // 画法说不出话:至少写着是谁
		f.open('guolao'); await w.go(f, 0.6); expect(x.position(t)).toBe(null); f.back(); await w.go(f, DOWN); expect(x.pick({}, 1).key).toBe('s:1'); f.dispose();
	});
	test('按钮带:每颗点得着、不重叠;卡片放在盘外侧,不压着盘', async ()=>{
		const w = world(), f = createFlat(w.opts); f.step({ dt: DT, head: EYE, look: GAZE }); f.open('india'); await w.go(f, UP);
		const ids = f.probe().bar; expect(ids).toEqual(['flat:astro', 'flat:guolao', 'flat:india', 'flat:style', 'flat:back']);
		[8, 20, 60].forEach((k)=>{ const b = layBar(ids.map((id)=>({ id, label: 'x' })), ()=>k * 6); b.forEach((x, i)=>{ expect(x.x).toBeGreaterThanOrEqual(20); expect(x.x + x.w).toBeLessThanOrEqual(BAR_W - 19.9); if(i){ expect(x.x).toBeGreaterThan(b[i - 1].x + b[i - 1].w); } }); });
		// 五颗都在时,中英文都写得全(英文一字按 0.56 个字高、汉字按一个算)
		const wide = (t)=>Array.from(t).reduce((n, c)=>n + (c.charCodeAt(0) > 255 ? 44 : 44 * 0.56), 0);
		['zh', 'en'].forEach((lang)=>{ setLang(lang); ['Back to sky', 'Back to 3D'].forEach((en, i)=>{ const labels = [...f.probe().labels.slice(0, 4), L(['回到星空', '回到 3D 星盘'][i], en)]; expect(labels.length).toBe(5); layBar(labels.map((label)=>({ id: label, label })), wide).forEach((x)=>expect([x.label, x.w - 28 >= wide(x.label)]).toEqual([x.label, true])); }); }); setLang('en');
		const p = wallPose({ head: EYE }, f.board(), { width: 0.4, height: 0.5 }, 0.7, 1), q = wallPose({ head: EYE }, f.board(), { width: 0.4, height: 0.5 }, 0.7, -1);
		expect(p.pos.x).toBeGreaterThan(0.6); expect(q.pos.x).toBeCloseTo(-p.pos.x, 5); f.dispose();
	});
});

describe('门', ()=>{
	test('没取来以前原样;连点几下只开最后一种;没取到说一声,再点重取', async ()=>{
		const w = world(), said = []; let fail = true, n = 0;
		const door = createFlatDoor({ head: ()=>EYE, look: ()=>GAZE, ...w.opts, say: (t)=>said.push(t), load: async ()=>{ n += 1; if(fail){ throw new Error('断网'); } return { createFlat: (o)=>createFlat({ ...o, load: w.opts.load }) }; } });
		door.wrapped = door.wrap({ pick: ()=>'天', extra: 5 }); expect(door.wrapped.pick()).toBe('天'); expect(door.wrapped.extra).toBe(5); expect(door.wrapped.act('x')).toBe(undefined);
		expect([door.on, door.landed, door.bar, door.skip(), door.spot({}), door.board()]).toEqual([false, false, null, false, null, null]);
		door.open('astro'); await flush(); expect(said.length).toBe(1); fail = false;
		door.open('astro'); door.open('india'); await flush(); expect([door.on, door.kind, n]).toEqual([true, 'india', 2]); expect({ ...door.wrapped }.pick({ origin: EYE, direction: GAZE })).toBe(null);
		flatAct(door, 'flat:back'); expect(door.probe().phase).toBe('leaving'); flatAct(door, 'flat:open'); expect([door.probe().phase, door.kind]).toEqual(['rising', 'india']); expect(flatItems(door).filter((x)=>x.active).map((x)=>x.id)).toEqual(['flat:india']); door.dispose(); expect(door.on).toBe(false);
	});
	test('盘开着时从菜单点要用天空的:先放回去(放得快些),放完再办;时间、显示、翻页这些当场办', async ()=>{
		const w = world(), did = [], door = createFlatDoor({ head: ()=>EYE, look: ()=>GAZE, ...w.opts, load: async ()=>({ createFlat: (o)=>createFlat({ ...o, load: w.opts.load }) }) }), go = (id)=>door.yields(id, ()=>did.push(id));
		expect(go('orrery:all')).toBe(false); door.open('astro'); await flush(); const run = async (s)=>{ for(let i = 0; i < s / DT; i += 1){ door.step({ dt: DT, head: EYE, look: GAZE }); await flush(); } }; await run(UP); expect(door.landed).toBe(true);
		['view:reset', 'orrery:off', 'findcat:planet', 'evcat:tonight', 'local:sound', 'ball:findcat:x', 'ball:layer:stars', 'ball:play:day'].forEach((id)=>expect([id, go(id)]).toEqual([id, false])); expect(door.landed).toBe(true);
		['view:outside', 'deep:open', 'find:b:Sun', 'event:3', 'tour', 'ball:measure', 'ball:look:plain', 'ball:find:Sun', 'local:trace', 'local:turn:left', 'orrery:all'].forEach((id)=>expect([id, go(id)]).toEqual([id, true])); expect(did).toEqual([]);
		await run(1.5); expect([door.on, did]).toEqual([false, ['orrery:all']]); door.dispose();      // 连点几样只办最后那样
	});
	test('取到以前会话就没了:不建', async ()=>{ const w = world(), make1 = jest.fn(), door = createFlatDoor({ head: ()=>EYE, look: ()=>GAZE, ...w.opts, load: async ()=>({ createFlat: make1 }) }); door.open('astro'); door.dispose(); await flush(); expect(make1).not.toHaveBeenCalled(); });
});

test('一帧一帧让:一帧放行一批;不来帧时隔一阵自己放行', async ()=>{
	const later = []; const p = framePace((f)=>later.push(f)); let a = 0; p.turn().then(()=>{ a += 1; }); await flush(); expect(a).toBe(0); p.flush(); await flush(); expect(a).toBe(1); p.turn().then(()=>{ a += 1; }); later.forEach((f)=>f()); await flush(); expect(a).toBe(2);
});
test('上升点:黄道与地平的交点里东边那个', ()=>{ expect(risingOf(dirOf(14, 30), dirOf(104, 0))).toBeCloseTo(104, 6); expect(risingOf(dirOf(14, 30), dirOf(284, 0))).toBeCloseTo(284, 6); });
