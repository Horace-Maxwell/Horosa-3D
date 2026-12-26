// 抓着菜单挪:抓的那一处一直在射线上、松手停在哪、推远拉近、下回打开在哪
import { BACK_S, FAR_M, HIGH, LOW, NEAR_M, STAY_YAW, createPanelDrag, pointAt, polarOf, stayAt, stayOf } from '../xr/panelDrag';
import { v3, add, sub, scale, norm, cross, dot, len, angleDeg } from '../xr/vecMath';

const HEAD = v3(0, 1.6, 0), HAND = v3(0.2, 1.25, -0.3), DT = 1 / 72, DEG = Math.PI / 180;
const at0 = v3(0, 1.12, -1.1);
const ray = (to, from = HAND)=>({ origin: from, direction: norm(sub(to, from)) });
const face = (p)=>{ const out = norm(sub(HEAD, p)), right = norm(cross(v3(0, 1, 0), out)); return { right, up: cross(out, right) }; };
// 抓住板上偏右 x、偏上 y 的一处
const grabbed = (x = 0, y = -0.3)=>{ const f = face(at0), spot = add(at0, add(scale(f.right, x), scale(f.up, y))), d = createPanelDrag(); d.begin(ray(spot), HEAD, at0, spot); return { d, spot }; };
const run = (d, r, n = 60)=>{ let p = null; for(let i = 0; i < n; i += 1){ p = d.step(r, HEAD, DT); } return p; };
const turned = (dir, yaw, pitch = 0)=>{ const c = Math.cos(yaw), s = Math.sin(yaw), v = v3(dir.x * c + dir.z * s, dir.y + pitch, -dir.x * s + dir.z * c); return norm(v); };

test('射线没怎么动:板一毫米也不挪(没点准按钮的一捏);动了才跟,起头不跳', ()=>{
	const { d, spot } = grabbed(), r = ray(spot);
	expect(len(sub(run(d, { ...r, direction: turned(r.direction, 0.8 * DEG) }), at0))).toBe(0); expect(d.moving).toBe(false);
	expect(d.end()).toEqual({ p: at0, moved: false }); expect(d.on).toBe(false);
	const g = grabbed(); let was = at0, most = 0;
	for(let i = 1; i <= 72; i += 1){ const p = g.d.step({ ...r, direction: turned(r.direction, 30 * DEG * i / 72) }, HEAD, DT); most = Math.max(most, len(sub(p, was))); was = p; }
	expect(g.d.moving).toBe(true); expect(most).toBeLessThan(0.02);
});
test('抓的那一处一直在射线上;板往手指的那边走,离人的远近大致不变', ()=>{
	[[0, -0.3], [0.4, 0.25], [-0.45, 0]].forEach(([x, y])=>{
		const { d, spot } = grabbed(x, y), r = ray(spot), to = { ...r, direction: turned(r.direction, -35 * DEG, 0.12) }, p = run(d, to, 120), f = face(p), held = add(p, add(scale(f.right, x), scale(f.up, y)));
		expect(angleDeg(sub(held, HAND), to.direction)).toBeLessThan(1.6);
		expect(polarOf(HEAD, p).yaw).toBeLessThan(-0.3); expect(Math.abs(polarOf(HEAD, p).dist - len(sub(at0, HEAD)))).toBeLessThan(0.35);
	});
});
test('手伸出去推远、收回来拉近;摇杆也行;再怎么弄也不贴脸、不飞远、不钻到脚下头顶', ()=>{
	const { d, spot } = grabbed(), r = ray(spot), far = v3(HAND.x * 1.35, HAND.y, HAND.z * 1.35), a = run(d, { ...r, origin: far }, 120);
	expect(polarOf(HEAD, a).dist - polarOf(HEAD, at0).dist).toBeGreaterThan(0.18);
	const g = grabbed(); g.d.push(-0.3); expect(polarOf(HEAD, run(g.d, r, 90)).dist).toBeLessThan(1.05); g.d.push(-9); expect(polarOf(HEAD, run(g.d, r, 200)).dist).toBeGreaterThanOrEqual(NEAR_M - 1e-6);
	g.d.push(20); expect(polarOf(HEAD, run(g.d, r, 200)).dist).toBeLessThanOrEqual(FAR_M + 1e-6);
	[[0, 1, 0.001], [0, -1, 0.001], [0.3, 0.9, -0.3]].forEach((v)=>{ const h = grabbed(), o = polarOf(HEAD, run(h.d, { origin: HAND, direction: norm(v3(...v)) }, 300)); expect(o.pitch).toBeGreaterThanOrEqual(LOW - 1e-6); expect(o.pitch).toBeLessThanOrEqual(HIGH + 1e-6); expect(Number.isFinite(o.yaw)).toBe(true); });
});
test('松手那一下射线跳开:板停在跳以前;手丢了停在原处', ()=>{
	const { d, spot } = grabbed(), r = ray(spot), to = { ...r, direction: turned(r.direction, 20 * DEG) }, p = run(d, to, 90);
	run(d, { ...r, direction: turned(r.direction, 26 * DEG) }, Math.floor((BACK_S - 0.015) / DT)); const out = d.end();
	expect(out.moved).toBe(true); expect(len(sub(out.p, p))).toBeLessThan(0.004);
	const g = grabbed(), q = run(g.d, to, 90); expect(len(sub(run(g.d, null, 60), q))).toBe(0);
});
test('下回打开照挪过的摆:跟着人面对的方向;偏得太多的收到眼角以内', ()=>{
	const p = pointAt(HEAD, { yaw: 0.4, pitch: -0.2, dist: 1.3 }), stay = stayOf(HEAD, 0, p); expect(len(sub(stayAt(HEAD, 0, stay), p))).toBeLessThan(1e-9);
	const later = polarOf(v3(1, 1.5, 2), stayAt(v3(1, 1.5, 2), 2, stay)); expect(later.yaw).toBeCloseTo(2.4, 6); expect(later.dist).toBeCloseTo(1.3, 6);
	expect(stayOf(HEAD, 0, pointAt(HEAD, { yaw: 2, pitch: 0, dist: 1 })).yaw).toBeCloseTo(STAY_YAW, 9); expect(stayOf(HEAD, 3.1, pointAt(HEAD, { yaw: -3.1, pitch: 0, dist: 1 })).yaw).toBeCloseTo(2 * Math.PI - 6.2, 6);
	expect(dot(v3(1, 0, 0), v3(1, 0, 0))).toBe(1);
});
