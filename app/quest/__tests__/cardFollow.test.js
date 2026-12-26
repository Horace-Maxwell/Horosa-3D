// 手上拿着星时信息卡摆哪里:看得见、不压着手上的球、不乱跑
import { createCardFollow, goal, cardSize, polar, place, seenFrom, dirAngles, glide, HOLD_CARD } from '../xr/cardFollow';
import { CARD_M } from '../xr/holo';

const HEAD = { x: 0, y: 1.6, z: 0 }, look = (yaw, alt)=>place({ x: 0, y: 0, z: 0 }, yaw, alt, 1), hand = (yaw, alt, r = 0.45)=>place(HEAD, yaw, alt, r);
const RATIO = 0.8, size = cardSize(CARD_M, RATIO);
const run = (f, o, s = 1.5)=>{ let r = null; for(let i = 0; i < s * 72; i += 1){ r = f.step({ head: HEAD, cardM: CARD_M, ratio: RATIO, dt: 1 / 72, ...o }); } return r; };
const off = (pos, gaze)=>{ const c = polar(HEAD, pos), q = seenFrom(dirAngles(gaze), c.yaw, c.alt); return { ...q, r: c.r, alt: c.alt, yaw: c.yaw }; };
const covers = (pos, ball)=>{ const b = polar(HEAD, ball), q = seenFrom(polar(HEAD, pos), b.yaw, b.alt); return Math.abs(q.x) < size.hw + 4.4 && Math.abs(q.y) < size.hh + 4.4; };

test('手在胸前、脸前、腰间,看着球 / 平视 / 抬头看天:停下来以后卡片总在看得见的地方,不压着球,离头 0.7 米', ()=>{
	[[12, -40], [5, -15], [30, -52], [-20, -30], [0, -60]].forEach(([y, a])=>[[y, a], [0, 0], [10, 35], [-40, -10]].forEach(([gy, ga])=>{
		const f = createCardFollow(), ball = hand(y, a), gaze = look(gy, ga);
		run(f, { ball, gaze: look(y, a), away: -1 }, 0.1);
		const c = run(f, { ball, gaze, away: -1 }), q = off(c.pos, gaze);
		expect(Math.hypot(q.x / 32, q.y / 25)).toBeLessThanOrEqual(1.1);
		expect(covers(c.pos, ball)).toBe(false);
		expect(Math.abs(q.r - HOLD_CARD.dist)).toBeLessThan(0.05); expect(c.moving).toBe(false);
	}));
});
test('平时放在背着手的那边;手晃来晃去不换边', ()=>{
	[-1, 1].forEach((away)=>{ const f = createCardFollow(), c = run(f, { ball: hand(0, -30), gaze: look(0, -25), away }); expect(Math.sign(off(c.pos, look(0, -25)).x)).toBe(away); });
	const f = createCardFollow(); let was = null, flips = 0;
	for(let i = 0; i < 720; i += 1){ const c = f.step({ head: HEAD, cardM: CARD_M, ratio: RATIO, dt: 1 / 72, ball: hand(6 * Math.sin(i / 40), -30 + 3 * Math.sin(i / 23)), gaze: look(0, -25), away: -1 }); if(was && was !== c.side){ flips += 1; } was = c.side; }
	expect(flips).toBe(0);
});
test('转头去读它:它不跑;手抖一抖它不动', ()=>{
	const f = createCardFollow(), ball = hand(14, -35), first = run(f, { ball, gaze: look(14, -35), away: -1 }), at = dirAngles({ x: first.pos.x - HEAD.x, y: first.pos.y - HEAD.y, z: first.pos.z - HEAD.z });
	const c = run(f, { ball: hand(15, -34), gaze: look(at.yaw, at.alt), away: -1 }, 3);
	expect(c.pos).toEqual(first.pos);
});
test('手指着它时停住,但最多停一小会儿;指着的按钮在换就一直停;正拖曲线怎么都不动', ()=>{
	const mk = ()=>{ const f = createCardFollow(); return [f, run(f, { ball: hand(14, -35), gaze: look(14, -35), away: -1 }).pos]; }, far = { ball: hand(14, -35), gaze: look(33, -28), away: -1 };
	let [f, p] = mk(); expect(run(f, { ...far, aimed: true }, 1).pos).toEqual(p); expect(run(f, { ...far, aimed: true }, 2).pos).not.toEqual(p);
	[f, p] = mk(); expect(run(f, { ...far, aimed: true, press: true }, 4).pos).toEqual(p);
	[f, p] = mk(); expect(run(f, { ball: hand(-60, 20), gaze: look(-60, 20), away: -1, frozen: true }, 4).pos).toEqual(p);
	[f, p] = mk(); expect(run(f, { ball: hand(14, -35), gaze: look(170, 0), away: -1, aimed: true, press: true }, 1).pos).not.toEqual(p);      // 人转过身去了:不能停在背后
});
test('挪动是滑过去的:每帧不超过 4 度,不冲过头', ()=>{
	const f = createCardFollow(), ball = hand(14, -35); run(f, { ball, gaze: look(14, -35), away: -1 });
	let was = null, most = 0; const gaze = look(80, 0);
	for(let i = 0; i < 144; i += 1){ const c = f.step({ head: HEAD, cardM: CARD_M, ratio: RATIO, dt: 1 / 72, ball, gaze, away: -1 }), q = polar(HEAD, c.pos); if(was){ most = Math.max(most, Math.hypot((q.yaw - was.yaw) * Math.cos(q.alt / 57.3), q.alt - was.alt)); } was = q; }
	expect(most).toBeGreaterThan(0.5); expect(most).toBeLessThan(4);
	let x = 50, v = 0; for(let i = 0; i < 200; i += 1){ [x, v] = glide(x, 0, v, 1 / 72); expect(x).toBeGreaterThan(-0.2); } expect(Math.abs(x)).toBeLessThan(0.05);
});
test('拿着星又打开「菜单」:下沿让到面板上沿以上;放大镜开着:让到镜框外头', ()=>{
	const panel = { center: { x: 0, y: 1.12, z: -1.1 }, width: 1, height: 0.7 }, top = polar(HEAD, panel.center).alt + Math.atan(0.35 / polar(HEAD, panel.center).r) * 57.3;
	const c = run(createCardFollow(), { ball: hand(5, -30), gaze: look(0, -15), away: -1, panel }), q = polar(HEAD, c.pos); expect(q.alt - size.hh).toBeGreaterThan(top - 0.6);
	const g = goal({ gaze: { yaw: 0, alt: 0 }, ball: { yaw: 5, alt: -30, rad: 4 }, size, side: -1, away: -1, clear: 33 }); expect(Math.abs(g.yaw)).toBeGreaterThan(31);
});
test('到了就停:一千种姿势、头一直轻轻晃,停稳后十秒里不再挪(长卡、短卡、放大镜开着)', ()=>{
	[[0.6, 0], [0.97, 0], [0.97, 33]].forEach(([ratio, clear])=>{
		let restless = 0, n = 0;
		for(let y = -10; y <= 30; y += 20){ for(let a = -60; a <= -10; a += 25){ for(let gy = -30; gy <= 30; gy += 20){ for(let ga = -45; ga <= 60; ga += 35){
			const f = createCardFollow(); let wakes = 0, was = false; n += 1;
			for(let i = 0; i < 13 * 30; i += 1){ const c = f.step({ head: HEAD, cardM: CARD_M, ratio, clear, dt: 1 / 30, ball: hand(y, a), away: -1, gazeYaw: gy + 0.8 * Math.sin(i / 7), gaze: look(gy + 0.8 * Math.sin(i / 7), ga + 0.8 * Math.sin(i / 11)) }); if(i > 90 && c.moving && !was){ wakes += 1; } was = c.moving; }
			if(wakes > 1){ restless += 1; }
		} } } }
		expect([ratio, clear, n, restless]).toEqual([ratio, clear, n, 0]);
	});
});
test('抬头看天顶:头晃一两度方位就乱转,卡片不跟着转', ()=>{
	[75, 82, 87, 89].forEach((alt)=>{ const f = createCardFollow(); let moved = 0; for(let i = 0; i < 72 * 8; i += 1){ const x = alt + 1.5 * Math.sin(i / 19), y = 1.5 * Math.sin(i / 13) / Math.max(0.02, Math.cos(x / 57.3)), c = f.step({ head: HEAD, cardM: CARD_M, ratio: RATIO, dt: 1 / 72, ball: hand(10, -35), away: -1, gaze: look(y, x), gazeYaw: 0 }); if(i > 180 && c.moving){ moved += 1; } } expect([alt, moved]).toEqual([alt, 0]); });
});
test('凑近看小字:它不往后躲;走开了才跟来', ()=>{
	const f = createCardFollow(), o = { ball: hand(14, -35), gaze: look(-10, -20), gazeYaw: -10, away: -1 }, p = run(f, o).pos, d = place({ x: 0, y: 0, z: 0 }, polar(HEAD, p).yaw, polar(HEAD, p).alt, 0.27), near = { x: HEAD.x + d.x, y: HEAD.y + d.y, z: HEAD.z + d.z };
	expect(run(f, { ...o, head: near }, 3).pos).toEqual(p);
	expect(run(f, { ...o, head: { x: 0, y: 1.6, z: 1.2 }, ball: { x: 0.1, y: 1.3, z: 0.8 } }, 3).pos).not.toEqual(p);
});
test('带环的土星(半宽八厘米):停下来以后不压着环', ()=>{
	[[12, -40], [0, -20], [25, -30]].forEach(([y, a])=>{ const f = createCardFollow(), ball = hand(y, a), c = run(f, { ball, radius: 0.08, gaze: look(y, a), gazeYaw: y, away: -1 }, 3), b = polar(HEAD, ball), q = seenFrom(polar(HEAD, c.pos), b.yaw, b.alt); expect(Math.abs(q.x) > size.hw + 10 || Math.abs(q.y) > size.hh + 10).toBe(true); });
});
test('原来开着的卡片从那儿滑过来;没有就直接摆好;放下以后重新来', ()=>{
	const from = place(HEAD, -40, 30, 1.45), f = createCardFollow(), o = { head: HEAD, cardM: CARD_M, ratio: RATIO, dt: 1 / 72, ball: hand(14, -35), gaze: look(14, -35), away: -1, from };
	expect(f.step(o).pos).toEqual(from); expect(run(f, o).moving).toBe(false); f.drop(); expect(f.on).toBe(false);
	const c = createCardFollow().step({ ...o, from: null }); expect(polar(HEAD, c.pos).r).toBeCloseTo(0.7, 6); expect(c.moving).toBe(false);
});
test('卡片正滑过来时转头去看它:落在原定的地方,不接着往旁边躲', ()=>{
	const o = { ball: hand(31, -35), away: -1 }, f = createCardFollow(); run(f, { ...o, gaze: look(0, 78), gazeYaw: 0 }, 3);
	run(f, { ...o, gaze: look(0, -15), gazeYaw: 0 }, 0.45); const mid = polar(HEAD, f.step({ head: HEAD, cardM: CARD_M, ratio: RATIO, dt: 1 / 72, ...o, gaze: look(0, -15), gazeYaw: 0 }).pos);
	const whole = createCardFollow(); run(whole, { ...o, gaze: look(0, 78), gazeYaw: 0 }, 3); const goalAt = polar(HEAD, run(whole, { ...o, gaze: look(0, -15), gazeYaw: 0 }, 3).pos);
	const c = polar(HEAD, run(f, { ...o, gaze: look(goalAt.yaw, goalAt.alt), gazeYaw: goalAt.yaw }, 3).pos);
	expect(Math.abs(mid.alt - goalAt.alt)).toBeGreaterThan(1); expect(Math.abs(c.yaw - goalAt.yaw)).toBeLessThan(1); expect(Math.abs(c.alt - goalAt.alt)).toBeLessThan(1);
});
test('仰头看天顶:卡片照那一眼的上方摆正,不横过来;低下头再摆回竖直,不是一下子拧过去', ()=>{
	const roll = (c, gaze)=>{ const g = dirAngles(gaze), y = g.yaw / 57.2958, a = g.alt / 57.2958, eye = { x: -Math.sin(y) * Math.sin(a), y: Math.cos(a), z: Math.cos(y) * Math.sin(a) }, d = { x: c.pos.x - HEAD.x, y: c.pos.y - HEAD.y, z: c.pos.z - HEAD.z }, l = Math.hypot(d.x, d.y, d.z), n = { x: d.x / l, y: d.y / l, z: d.z / l }, flat = (v)=>{ const k = v.x * n.x + v.y * n.y + v.z * n.z, w = { x: v.x - n.x * k, y: v.y - n.y * k, z: v.z - n.z * k }, m = Math.hypot(w.x, w.y, w.z); return { x: w.x / m, y: w.y / m, z: w.z / m }; }, p = flat(c.up), q = flat(eye); return Math.acos(Math.min(1, p.x * q.x + p.y * q.y + p.z * q.z)) * 57.3; };
	const f = createCardFollow(), o = { ball: hand(31, -35), away: -1, gazeYaw: 0 }, c = run(f, { ...o, gaze: look(0, 80) }, 3);
	expect(roll(c, look(0, 80))).toBeLessThan(20);
	let was = c.up, most = 0; for(let i = 0; i < 144; i += 1){ const { up } = f.step({ head: HEAD, cardM: CARD_M, ratio: RATIO, dt: 1 / 72, ...o, gaze: look(0, -10) }); most = Math.max(most, Math.acos(Math.min(1, up.x * was.x + up.y * was.y + up.z * was.z)) * 57.3); was = up; }
	expect(most).toBeLessThan(9); expect(roll({ ...f.step({ head: HEAD, cardM: CARD_M, ratio: RATIO, dt: 1 / 72, ...o, gaze: look(0, -10) }) }, look(0, -10))).toBeLessThan(6);
});
test('怎么摆都压着面板、都偏出去的姿势:停下来就停着,不来回换边', ()=>{
	const panel = { center: { x: 0, y: 1.12, z: -1.1 }, width: 1, height: 0.7 }; let restless = [], n = 0;
	for(let y = -40; y <= 40; y += 20){ for(let a = -60; a <= 20; a += 20){ for(let gy = -40; gy <= 40; gy += 20){ for(let ga = -45; ga <= 45; ga += 30){ [null, panel].forEach((p)=>{
		const f = createCardFollow(); let wakes = 0, was = false; n += 1;
		for(let i = 0; i < 16 * 30; i += 1){ const s1 = 1.5 * Math.sin(i / 7), s2 = 1.5 * Math.sin(i / 11), c = f.step({ head: HEAD, cardM: CARD_M, ratio: 0.9, dt: 1 / 30, ball: hand(y + s2 / 2, a + s1 / 2), away: -1, panel: p, gazeYaw: gy + s1, gaze: look(gy + s1, ga + s2) }); if(i > 120 && c.moving && !was){ wakes += 1; } was = c.moving; }
		if(wakes > 1){ restless.push([y, a, gy, ga, !!p, wakes]); }
	}); } } } }
	expect(restless).toEqual([]); expect(n).toBe(1000);
});
test('卡片摆在背着手的那边(手指、手掌会挡);那边看不见时才摆到手这边', ()=>{
	[[1, -1], [-1, 1]].forEach(([hand1, away])=>{
		const f = createCardFollow(), side = (gy, ga, by, ba)=>run(f, { ball: hand(by * hand1, ba), gaze: look(gy * hand1, ga), away }, 2).side * hand1;
		expect([side(0, 0, 20, -20), side(22, -20, 20, -20), side(0, 0, 20, -20)]).toEqual([-1, -1, -1]);
		expect(side(48, -10, 25, -20)).toBe(1);
		expect(side(20, -10, 25, -20)).toBe(-1);      // 转回来看着手:回到背着手的那边
	});
});
test('拿着土星、星云照片这样大的,头轻轻晃着:卡片不来回换边', ()=>{
	const hops = [];
	[0.035, 0.0675, 0.075].forEach((radius)=>[-10, 0, 10, 20].forEach((y)=>[-45, -35, -25, -15].forEach((a)=>[3, 5, 8].forEach((sway)=>{
		const f = createCardFollow(), at = polar(HEAD, hand(y, a)); let flips = 0, was = null; void at;
		for(let i = 0; i < 30 * 30; i += 1){ const s = sway * Math.sin(i / 30 * Math.PI / 2), c = f.step({ head: HEAD, cardM: CARD_M, ratio: RATIO, dt: 1 / 30, ball: hand(y, a), radius, gaze: look(y + s, a + s / 2), gazeYaw: y + s, away: -1 }); if(was && was !== c.side){ flips += 1; } was = c.side; }
		if(flips > 1){ hops.push([radius, y, a, sway, flips]); }
	}))));
	expect(hops).toEqual([]);
});
