// 天文馆的各样功能接在真的天空上:星表、星历、方向换算、挑星、单子、画法全用真的,只有引擎那边的服务是假的(没有会话、没有显卡)。
// 假零件的那份(skyRig.test.js)管说什么、什么时候叫谁;这里管几边接得上:捏着太阳挪到哪里,太阳就走到哪里。
import * as THREE from 'three';
import { fromSpherical, angleBetween, toSpherical, apply, unit, R2D } from '../../components/planetarium/sky/vec';
import { setLang } from '../questI18n';
import { createInspector } from '../xr/inspector';
import { planetariumInspect } from '../xr/planetariumInspect';
import { planetariumClock } from '../xr/planetariumSky';
import { createSkyRig } from '../xr/skyRig';
import { SkyStage } from '../xr/sky/SkyStage';
import { lensReach } from '../xr/sky/lensReach';
import { layoutPanel, noteLines, textWidth } from '../xr/xrPanel';
import { fakeCanvas } from './helpers/smallSky';
import { loadCatalog, rayAt, rayTo, skyWorld } from './helpers/skyWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

let cat;
let canvas;
beforeAll(async ()=>{ cat = await loadCatalog(); await cat.loadTier(1); canvas = fakeCanvas(); });
afterAll(()=>canvas.restore());
beforeEach(()=>{ localStorage.clear(); setLang('zh'); });

const v = (value)=>({ value });
function start(at, opts = {}){
	const w = skyWorld(THREE, cat, { at, ...opts });
	const { sky } = w;
	const root = new THREE.Group();
	const stage = Object.assign(Object.create(SkyStage.prototype), {
		root, ball: null, room: false, dark: 1, limit: 6, tierBuf: [], opts: { baseLimit: 6 }, at: { fov: 60 }, photoShown: new Set(), dome: { visible: true },
		common: { u_air: v(null), u_sunDir: v(new THREE.Vector4()), u_moonDir: v(new THREE.Vector4()), u_night: v(new THREE.Vector4()), u_ball: v(new THREE.Vector4()), u_stay: v(1) },
		view: { u_res: v(new THREE.Vector2(1024, 1024)), u_dpr: v(1.6), u_limit: v(6), u_gain: v(1) },
		sky: { u_enu: v(new THREE.Matrix3()), u_proj: v(new THREE.Vector4(1, 1, 0, 1)) },
		starMat: { uniforms: { u_extinct: v(0.2), u_twinkle: v(new THREE.Vector2(0, 0.16)) } },
	});
	stage.milky = stage.mesh(new THREE.BufferGeometry(), stage.glaze('', '', { u_milky: v(null), u_gain: v(0) }), -930);
	Object.assign(sky, { stage, root, user: new Set(), fade: { stars: 1, lines: 1, labels: 1, ground: 1, air: 1 }, labels: { setTags: jest.fn(), count: 0 }, lineBatches: [], renderer: { capabilities: { getMaxAnisotropy: ()=>4 }, initTexture(){} } });
	const adapter = planetariumInspect(sky);
	const ins = createInspector(adapter);
	const svc = { said: [], face: null, lens: 1, gaze: { x: 0, y: 0, z: -1 } };
	Object.assign(svc, {
		say: (t)=>{ if(t){ svc.said.push(t); } }, lookAt: (pos, done)=>{ svc.face = pos ? { pos, done } : null; }, setView: (id)=>{ sky.view = id; }, show: (t)=>ins.show(t), close: ()=>ins.close(), unlock: ()=>ins.unlock(),
		sounds: { play(){}, note(){}, context: ()=>null }, refreshPanel(){}, closePanel(){}, overlay: new THREE.Scene(), session: null, rayFor: ()=>null, lensOn: ()=>svc.lens > 1.04, setLens: (f)=>{ svc.lens = f; },
		ins, selected: ()=>ins.selected, panelOpen: ()=>false, hintUp: ()=>true, gestures: { claim(){}, zooming: ()=>false }, pluck: { held: ()=>false, forget(){} }, headNow: ()=>sky.head, gazeNow: ()=>svc.gaze,
	});
	const rig = createSkyRig({ sky, bridge: w.bridge, app: { getState: ()=>({ time: { current: '2026-12-21 21:00' }, play: [] }), act(){} } });
	rig.onStart(svc);
	const ctx = { dt: 0, real: 0, away: false, head: sky.head, gaze: svc.gaze, headUp: { x: 0, y: 1, z: 0 }, view: 'ground', ball: null };
	const frame = (n = 1, dt = 1 / 72)=>{ for(let k = 0; k < n; k += 1){ ctx.dt = dt; ctx.real = dt; rig.beforeFrame(ctx); rig.afterPlace(ctx); } };
	const press = (ray, o = {})=>rig.skyDown({ i: 0, src: {}, ray, obj: adapter.pick(ray), hand: false, lens: false, late: false, ...o });
	return { ...w, rig, svc, ins, adapter, frame, press };
}
// 地平坐标里绕天极转 deg(往西为正)
const alongDay = (w, h, deg)=>{ const c = planetariumClock(w.sky), f = c.frame(), a = c.angles(h, f); return c.project({ ra: a.ra - deg, decl: a.decl, ofDate: true }, f).h; };

test('捏着太阳沿日周弧挪三十度:过了两小时,太阳就在手指着的地方;作废回到原来的时刻', ()=>{
	const w = start('2026-12-21 11:00:00');
	w.frame();
	const from = w.sky.scn.bodies.Sun.seen, jd0 = w.engine.jd;
	const h = w.press(rayAt(w.sky, w.engine.bodyTarget('Sun')));
	const path = Array.from({ length: 12 }, (_, i)=>alongDay(w, from, (i + 1) * 2.5));
	path.forEach((p)=>h.move(rayTo(w.sky, p)));
	expect(w.rig.probe.read().clock).toMatchObject({ kind: 'sun', live: true });
	expect((w.engine.jd - jd0) * 24).toBeCloseTo(2, 1);
	expect(angleBetween(w.sky.scn.bodies.Sun.seen, path[path.length - 1]) * R2D).toBeLessThan(0.3);
	expect(h.up(false)).toBe(true);
	expect(w.page.goTo).toHaveBeenCalledTimes(1);
	expect((w.engine.jd - jd0) * 24).toBeCloseTo(2, 1);
	expect(w.svc.said.pop()).toMatch(/^太阳 \+2 时 0 分 → 2026-12-21 13:0\d$/);

	const jd1 = w.engine.jd;
	const g = w.press(rayAt(w.sky, w.engine.bodyTarget('Sun')));
	const back = w.sky.scn.bodies.Sun.seen;
	[4, 8, 12].map((d)=>alongDay(w, back, -d)).forEach((p)=>g.move(rayTo(w.sky, p)));
	expect(w.engine.jd).toBeLessThan(jd1);
	w.rig.onAway();
	expect(w.engine.jd).toBeCloseTo(jd1, 9);
	g.up(true);
});

test.each([['手柄', false], ['空手', true]])('%s按着太阳还没拖,另一只手去拖信息卡上的高度曲线:这一按作罢,时刻只归曲线管;曲线作废就回到原来那一刻', (_, hand)=>{
	const w = start('2026-12-21 14:00:00');
	let ms = 1000;
	const now = jest.spyOn(performance, 'now').mockImplementation(()=>ms);
	try{
		w.frame();
		const moon = { ...w.adapter.pick(rayAt(w.sky, w.engine.bodyTarget('Moon'))) || {}, key: 'b:Moon', target: w.engine.bodyTarget('Moon') };
		w.adapter.select(moon);
		for(let i = 0; i < 500; i += 1){ ms += 5; w.adapter.position(moon); }
		const from = w.sky.scn.bodies.Sun.seen, jd0 = w.engine.jd, ray = rayAt(w.sky, w.engine.bodyTarget('Sun')), h = w.press(ray, { hand });
		w.adapter.slide(0.5, 'start');
		expect(w.adapter.dragging).toBe(true);
		const held = w.engine.jd;
		expect(held).toBeGreaterThan(jd0 + 0.2);
		w.svc.said.length = 0;
		h.move(ray); ms += 500; h.move(ray);      // 空手停住了也不再「抓住」
		[2.5, 5, 7.5, 10].forEach((d)=>h.move(rayTo(w.sky, alongDay(w, from, d))));
		expect([w.engine.jd, w.rig.probe.read().clock, w.svc.said]).toEqual([held, null, []]);
		w.adapter.slide(0.5, 'cancel');
		[12, 14].forEach((d)=>h.move(rayTo(w.sky, alongDay(w, from, d))));
		h.up(true);
		expect(w.engine.jd).toBeCloseTo(jd0, 9);
		expect(w.sky.timeHeld).toBe(false);
	}finally{ now.mockRestore(); }
});

test('捏着月亮沿黄道往东挪:一天约十二度', ()=>{
	const w = start('2026-12-21 21:00:00');
	w.frame();
	const jd0 = w.engine.jd, { scn } = w.sky, moon = scn.bodies.Moon.seen;
	const c = planetariumClock(w.sky), f = c.frame(), a = c.angles(moon, f);
	const east = (deg)=>unit(apply(scn.eclToHor, fromSpherical(a.lon + deg, a.lat)));
	const h = w.press(rayAt(w.sky, w.engine.bodyTarget('Moon')));
	for(let d = 2; d <= 24; d += 2){ h.move(rayTo(w.sky, east(d))); }
	expect(w.rig.probe.read().clock).toMatchObject({ kind: 'moon', live: true, amount: 2 });
	h.up(false);
	expect(w.engine.jd - jd0).toBeCloseTo(2, 6);
});

test('描完一宿:每一颗都点得中,画的那份与天上的星对得上', ()=>{
	const w = start('2026-12-21 21:00:00');
	const { probe } = w.rig;
	probe.setTrace(true);
	w.frame();
	const name = probe.read().trace.fig;
	expect(name).toBeTruthy();
	const at = (i)=>({ origin: w.sky.head, direction: (({ x, y, z })=>({ x, y, z }))(probe.traceInfo().dirs[i]) });
	expect(probe.traceInfo().dirs.every((d)=>d && d.alt > 2)).toBe(true);
	const h = w.press(at(probe.traceInfo().next));
	expect(h.claim).toBe(true);
	for(let k = 0; k < 60 && probe.read().trace.done === 0; k += 1){ h.move(at(probe.traceInfo().next)); w.frame(); }
	h.up(false);
	expect(probe.read().trace.done).toBe(1);
	expect(w.svc.said.pop()).toMatch(new RegExp(`^${name}\\(.+\\)描好了 · 已描 1 / 28$`));
	w.frame(30, 0.1);
	expect(probe.read().trace.fig).not.toBe(name);
	probe.setTrace(false);
	w.rig.onEnd();
});

test('量两颗星:与它们在星表里的夹角一致,名字是界面语言的', ()=>{
	const w = start('2026-12-21 21:00:00');
	const star = (hip)=>w.engine.starTarget(cat.starByHip(hip));
	const want = angleBetween(w.engine.dirOf(star(24436)), w.engine.dirOf(star(27989))) * R2D;       // 参宿七、参宿四
	w.rig.panel.act('local:measure');
	w.press(rayAt(w.sky, star(24436))).up(false);
	w.press(rayAt(w.sky, star(27989))).up(false);
	expect(w.rig.probe.read().measure.deg).toBeCloseTo(want, 6);
	expect(w.svc.said.pop()).toMatch(new RegExp(`^参宿七 — 参宿四:相距 ${Math.floor(want)}°`));
	setLang('en');
	w.press(rayAt(w.sky, star(24436))).up(false);
	w.press(rayAt(w.sky, star(27989))).up(false);
	expect(w.svc.said.pop()).toMatch(/^Rigel to Betelgeuse: 18°\d\d′\d\d″ apart$/);
	w.rig.panel.act('local:measure');
	expect(w.engine.measure).toBe(null);
});

test('找月亮、放大看:锁住、开镜;卡片、面板与单子都排得出来', ()=>{
	const w = start('2026-12-21 21:00:00');
	w.rig.panel.act('find:body:Moon');
	w.frame();
	expect(w.ins.selected.key).toBe('b:Moon');
	expect(w.svc.face.pos()).toEqual(w.adapter.position(w.ins.selected));
	w.svc.face.done(true);
	const pg = w.rig.panel.pages('find').find;
	expect(pg.items.length).toBeGreaterThanOrEqual(10);
	expect(pg.actions[0]).toMatchObject({ id: 'find-zoom', kind: 'toggle', on: false });
	w.rig.panel.act('find-zoom');
	w.frame();
	w.svc.face.done(true);
	expect(w.ins.locked).toBe(true);
	expect(w.svc.lens).toBeGreaterThan(20);
	expect(w.rig.panel.pages('find').find.actions[0].on).toBe(true);
	expect(w.rig.probe.targetOf('b:Mars').key).toBe('b:Mars');
	w.rig.panel.act('findcat:con:1');
	expect(w.rig.panel.pages('find').find.items.length).toBeGreaterThan(10);
	w.rig.onEnd();
});

test('日月行星逐颗点过去:在天上的都给「放大看」,推到圆面占镜子六成;整页排得下、说明写得全', ()=>{
	['zh', 'en'].forEach((lang)=>{
		setLang(lang);
		const w = start('2026-12-21 21:00:00'), g = { measureText: (t)=>({ width: textWidth(t, 32) * (lang === 'en' ? 0.9 : 1) }) };
		let big = 0;
		['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Node', 'SouthNode'].forEach((id)=>{
			w.svc.lens = 1; w.ins.unlock();
			w.rig.panel.act(`find:body:${id}`); w.frame();
			if(w.svc.face){ w.svc.face.done(true); }
			const st = { tab: 'find', ...w.rig.panel.pages('find') }, lay = layoutPanel(st), rows = st.over ? st.over.find : [st.find], acts = rows.flatMap((r)=>r.items || r.actions || []);
			expect([id, lay.overflow]).toEqual([id, false]);
			const at = lay.labels.find((l)=>l.note);
			if(at && at.text && acts.some((a)=>a.id === 'find-zoom')){ expect(noteLines(g, at.text, at.w).join('')).not.toContain('…'); }
			const b = w.sky.scn.bodies[id];
			if(b.point || b.seen[2] <= 0){ expect(acts.some((a)=>a.id === 'find-zoom')).toBe(false); return; }
			w.rig.panel.act('find-zoom'); w.frame(); w.svc.face.done(true);
			// 桌面版 closeFov 那一档:圆面(土星连环)占六成多
			const seen = 2 * Math.atan(0.17 / 0.8) * R2D / w.svc.lens, wide = b.radius * 2 * R2D * (id === 'Saturn' ? 2.9 : 1.6);
			expect(seen / wide).toBeCloseTo(1, 3);
			expect(w.svc.lens).toBeLessThanOrEqual(lensReach({ kind: 'body', id }, w.sky.scn));
			big += w.svc.lens > 30 ? 1 : 0;
		});
		expect(big).toBeGreaterThan(1);
		w.rig.onEnd();
	});
});

test('今晚看什么:带着看一遍,每一样都转得过去、有话说', ()=>{
	const w = start('2026-12-21 21:00:00');
	w.rig.panel.shown('events');
	const n = w.rig.panel.pages('events').events.items.length;
	expect(n).toBeGreaterThan(2);
	w.rig.panel.act('tour');
	let seen = 0;
	for(let k = 0; k < n; k += 1){
		w.svc.face = null;
		w.frame(130, 0.1);
		expect(w.svc.face).toBeTruthy();
		const p = w.svc.face.pos();
		expect(p.y).toBeGreaterThan(w.sky.head.y);        // 都在地平线上
		seen += 1;
		w.svc.face.done(true);
	}
	expect(seen).toBe(n);
	w.frame(130, 0.1);
	expect(w.svc.said.pop()).toBe('今晚就看这些');
	expect(w.svc.said).toHaveLength(n);
});

test('走进星空与太阳系模型:散开、飞出去、收回,一路不报错;收尾后天上不留东西', async ()=>{
	const w = start('2026-12-21 21:00:00');
	const { panel, probe } = w.rig;
	panel.shown('space');                              // 翻到这一页:两样先备着,画面不动
	for(let k = 0; k < 80; k += 1){ w.frame(); await Promise.resolve(); }      // eslint-disable-line no-await-in-loop
	expect(w.sky.fade).toEqual({ stars: 1, lines: 1, labels: 1, ground: 1, air: 1 });
	expect(probe.orrery()).toMatchObject({ mode: 'off', ready: true, drawn: false });
	expect(w.sky.root.children.filter((m)=>/^quest-/.test(m.name) && m.visible)).toHaveLength(0);
	panel.act('deep:open');
	for(let k = 0; k < 400 && !(probe.realSky().deep && probe.realSky().deep.s === 1); k += 1){ w.frame(1, 0.05); await Promise.resolve(); }      // eslint-disable-line no-await-in-loop
	expect(probe.realSky()).toMatchObject({ deep: { s: 1, era: 0 }, starsOn: false });
	expect(w.sky.fade.lines).toBeCloseTo(0, 6);
	expect(w.rig.micro({ type: 'forward' })).toBe(true);
	w.frame(200, 0.05);
	expect(probe.realSky().deep.away).toBeCloseTo(16, 1);
	expect(panel.space().note).toMatch(/现在离太阳 16 光年/);
	panel.act('deep:dome');
	w.frame(200, 0.05);
	expect(w.sky.fade).toEqual({ stars: 1, lines: 1, labels: 1, ground: 1, air: 1 });
	panel.act('orrery:all');
	w.frame();
	expect(probe.orrery()).toMatchObject({ mode: 'all', drawn: true });
	expect(w.rig.orreryOpen()).toBe(true);
	const e = toSpherical(w.sky.scn.bodies.Moon.dir);
	expect(e.every(Number.isFinite)).toBe(true);
	w.rig.onEnd();
	expect(w.svc.overlay.children).toHaveLength(0);
	expect(w.sky.root.children.filter((m)=>/^quest-/.test(m.name))).toHaveLength(0);
	expect(w.sky.deep).toBeFalsy();
	expect(w.bridge.note).toBe(null);
});
test('描着的那一宿整个落下去了:换一宿、说一声;一宿都不在天上就留着等', ()=>{
	const w = start('2026-12-21 21:00:00'), { probe } = w.rig;
	probe.setTrace(true);
	w.frame();
	const name = probe.read().trace.fig;
	w.engine.setTime(w.engine.jd + 16 / 24);
	w.frame(10, 0.05);
	expect(probe.read().trace.fig).toBe(name);        // 刚落下去的那一下不换
	w.frame(30, 0.05);
	expect(probe.read().trace.fig).not.toBe(name);
	expect(probe.traceInfo().dirs.every((d)=>d.alt > 0)).toBe(true);
	expect(w.svc.said.pop()).toMatch(new RegExp(`^${name}落下去了,换一宿 · .宿`));
	expect(probe.read().trace.done).toBe(0);
	w.rig.onEnd();
});

test('量角按住拖到第二颗:松手差一点,认的也是那颗亮的', ()=>{
	const w = start('2026-12-21 21:00:00'), star = (hip)=>w.engine.starTarget(cat.starByHip(hip)), goal = w.sky.seen(star(27989));
	w.svc.pick = (ray)=>w.adapter.pick(ray, 1);
	for(let k = 0; k < 24; k += 1){
		const a = k * Math.PI / 12, off = 0.8 / R2D, up = unit([-goal[0] * goal[2], -goal[1] * goal[2], 1 - goal[2] * goal[2]]), side = [goal[1] * up[2] - goal[2] * up[1], goal[2] * up[0] - goal[0] * up[2], goal[0] * up[1] - goal[1] * up[0]];
		const near = unit(goal.map((x, i)=>x + off * (Math.cos(a) * up[i] + Math.sin(a) * side[i])));
		w.rig.panel.act('local:measure');
		const h = w.press(rayAt(w.sky, star(24436)));
		h.move(rayTo(w.sky, near));
		h.up(false);
		expect(w.svc.said.pop()).toMatch(/^参宿七 — 参宿四:/);
		w.rig.panel.act('local:measure');
	}
});

describe('从外面看', ()=>{
	const ballAt = { center: { x: 0, y: 1.4, z: -1.35 }, radius: 0.6 };
	const outside = (at)=>{
		const w = start(at);
		w.sky.view = 'outside'; w.sky.ball = ballAt;
		w.sky.finger.globe = true;
		return w;
	};
	// 转着球,让太阳落到背着人的那一面
	const behind = (w, id)=>{
		const h = w.sky.scn.bodies[id].seen;
		for(let k = 0; k < 72; k += 1){
			w.sky.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), k * Math.PI / 36); w.sky.qi.copy(w.sky.q).invert();
			const p = w.sky.worldAt(h);
			if(p.z < ballAt.center.z - 0.45){ return { p, ray: { origin: { ...w.sky.head }, direction: norm({ x: p.x - w.sky.head.x, y: p.y - w.sky.head.y, z: p.z - w.sky.head.z }) } }; }
		}
		return null;
	};
	const norm = (a)=>{ const l = Math.hypot(a.x, a.y, a.z); return { x: a.x / l, y: a.y / l, z: a.z / l }; };
	test('隔着球看得见的另一面也指得中', ()=>{
		const w = outside('2026-12-21 14:00:00');
		['Sun', 'Moon', 'Jupiter', 'Saturn', 'Venus'].forEach((id)=>{
			const b = behind(w, id);
			if(!b){ return; }
			const near = w.sky.j2000OfSeen(w.sky.rayEnu(b.ray)), lit = [...Array(cat.tiers[0].count).keys()].some((i)=>cat.tiers[0].mag[i] <= 4.6 && angleBetween(cat.star(0, i).pos, near) * R2D < 3);
			if(!lit){ expect([id, (w.adapter.pick(b.ray) || {}).key]).toEqual([id, `b:${id}`]); }
		});
	});
	test('量角从另一面的星量起:稳稳点一下只算第一点;再点另一面的第二颗,量的是它们的夹角', ()=>{
		const w = outside('2026-12-21 21:00:00'), ctx = { dt: 1 / 72, real: 1 / 72, away: false, head: w.sky.head, gaze: w.svc.gaze, headUp: { x: 0, y: 1, z: 0 }, view: 'outside', ball: { ...ballAt.center, r: ballAt.radius } };
		const list = [[69673, 'α'], [91262, 'β'], [11767, 'γ'], [32349, 'δ'], [24436, 'ε'], [27989, 'ζ']].map(([hip])=>w.engine.starTarget(cat.starByHip(hip)));
		let tried = 0;
		list.forEach((t)=>{
			const h = w.sky.seenOfJ2000(w.engine.dirOf(t));
			for(let k = 0; k < 24; k += 1){
				w.sky.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), k * Math.PI / 12); w.sky.qi.copy(w.sky.q).invert();
				const p = w.sky.worldAt(h);
				if(p.z > ballAt.center.z - 0.3){ continue; }
				const ray = { origin: { ...w.sky.head }, direction: norm({ x: p.x - w.sky.head.x, y: p.y - w.sky.head.y, z: p.z - w.sky.head.z }) };
				w.rig.beforeFrame(ctx); w.rig.afterPlace(ctx);
				w.rig.panel.act('local:measure');
				const g = w.rig.skyDown({ i: 0, src: {}, ray, obj: { key: 'x', target: t }, hand: true, lens: false, late: false });
				for(let i = 0; i < 5; i += 1){ g.move(ray); }
				g.up(false);
				expect(w.svc.said.pop()).toBe('再点第二个地方');
				expect(w.engine.measure.b).toBeNull();
				w.rig.panel.act('local:measure');
				tried += 1;
				break;
			}
		});
		expect(tried).toBeGreaterThan(3);
	});
	test('拖另一面的太阳:按另一面算,不会反着走', ()=>{
		const w = outside('2026-12-21 14:00:00'), b = behind(w, 'Sun');
		expect(b).toBeTruthy();
		const far = w.rig, ball = { x: ballAt.center.x, y: ballAt.center.y, z: ballAt.center.z, r: ballAt.radius };
		const ctx = { dt: 1 / 72, real: 1 / 72, away: false, head: w.sky.head, gaze: w.svc.gaze, headUp: { x: 0, y: 1, z: 0 }, view: 'outside', ball };
		far.beforeFrame(ctx); far.afterPlace(ctx);
		const jd0 = w.engine.jd, h = far.skyDown({ i: 0, src: {}, ray: b.ray, obj: { key: 'b:Sun', target: w.engine.bodyTarget('Sun') }, hand: false, lens: false, late: false });
		const c = planetariumClock(w.sky), f = c.frame(), a = c.angles(w.sky.scn.bodies.Sun.seen, f);
		// 指着太阳两小时后在的地方(另一面)
		for(let k = 1; k <= 6; k += 1){
			const p = w.sky.worldAt(c.project({ ra: a.ra - k * 5, decl: a.decl, ofDate: true }, f).h);
			h.move({ origin: { ...w.sky.head }, direction: norm({ x: p.x - w.sky.head.x, y: p.y - w.sky.head.y, z: p.z - w.sky.head.z }) });
		}
		expect((w.engine.jd - jd0) * 24).toBeCloseTo(2, 0);
		h.up(true);
	});
});

test('量角:吸住的星偏开三度多,稳稳点一下仍只算第一点;手真的转过去才算拖', ()=>{
	const w = start('2026-12-21 21:00:00'), t = w.engine.starTarget(cat.starByHip(27989)), h = w.sky.seen(t);
	const turned = (deg)=>rayTo(w.sky, unit([h[0] + Math.tan(deg / R2D) * -h[1], h[1] + Math.tan(deg / R2D) * h[0], h[2]]));
	w.frame();
	w.rig.panel.act('local:measure');
	const g = w.press(turned(4), { obj: { key: 's:27989', target: t }, hand: true });
	for(let i = 0; i < 5; i += 1){ g.move(turned(4)); }
	g.up(false);
	expect(w.svc.said.pop()).toBe('再点第二个地方');
	const b = w.press(rayAt(w.sky, w.engine.starTarget(cat.starByHip(24436))));
	b.up(false);
	expect(w.svc.said.pop()).toMatch(/^参宿四 — 参宿七:相距 18°/);
});
