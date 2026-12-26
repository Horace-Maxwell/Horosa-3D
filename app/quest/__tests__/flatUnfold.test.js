import { BACK, BALL, BELT, HOLD, RUN_S, bodyAt, boardAt, dirOf, facing, hitBoard, layDown, onBelt, poseAt, quatOf, spotOf, whereIs } from '../xr/flat/unfold';
import { v3, add, sub, scale, norm, dot, len, angleDeg, qrot, qaxis, qmul } from '../xr/vecMath';

const head = v3(0.2, 1.55, -0.1), gaze = v3(0.3, -0.2, -0.9), board = boardAt(head, gaze);
const q0 = qmul(qaxis(v3(0.2, 1, 0.1), 1.1), qaxis(v3(1, 0, 0), -0.7)), sky = { C: head, R: 344, q: q0 };
const chart = { asc: 104, turn: 0, ring: { u: 0.5, v: 0.5, r: 0.4926 }, band: 0.098 };
const at = (t, from = sky, c = chart)=>poseAt(t, from, board, head, c);
const near = (a, b, d = 1e-6)=>expect(Math.abs(a - b)).toBeLessThan(d);
const some = Array.from({ length: 400 }, (_, i)=>{ const z = 1 - 2 * (i + 0.5) / 400, r = Math.sqrt(1 - z * z), a = i * 2.399963; return [r * Math.cos(a), r * Math.sin(a), z]; });

describe('盘摆在哪', ()=>{
	test('正对着人,左右上下不颠倒;射线打在哪儿与点的位置对得上', ()=>{
		near(len(sub(board.P, head)), Math.hypot(1.2, 0.08)); near(dot(board.out, board.right), 0); near(dot(board.out, board.up), 0);
		expect(board.up.y).toBeGreaterThan(0.99);
		const p = spotOf(board, 0.8, 0.3), hit = hitBoard(board, { origin: head, direction: sub(p, head) });
		near(hit.u, 0.8); near(hit.v, 0.3); near(hit.dist, len(sub(p, head)));
		const right = sub(spotOf(board, 1, 0.5), head), f = norm(sub(board.P, head));
		expect(f.z * right.x - f.x * right.z).toBeLessThan(0);      // 人往盘看,u 大的在右手边
		expect(hitBoard(board, { origin: head, direction: scale(sub(p, head), -1) })).toBe(null);
	});
	test('抬头看天顶时也有个正前方', ()=>{ expect(Number.isFinite(boardAt(head, v3(0, 1, 0)).P.x)).toBe(true); });
});

describe('摆平', ()=>{
	test('上升在正左,黄经沿逆时针走,黄道北朝着人', ()=>{
		const q = layDown(board, 104), on = (lon, lat = 0)=>{ const v = qrot(q, v3(...dirOf(lon, lat))); return [dot(v, board.right), dot(v, board.up), dot(v, board.out)]; };
		near(on(104)[0], -1); near(on(104 + 90)[1], -1); near(on(104 + 180)[0], 1); near(on(104 - 90)[1], 1); near(on(0, 90)[2], 1);
	});
	test('三根轴与四元数来回一致', ()=>{
		[q0, qaxis(v3(1, 0, 0), 3.1), qaxis(v3(0, 1, 0), 3.1), qaxis(v3(0, 0, 1), 3.1)].forEach((q)=>{
			const [x, y, z] = [v3(1, 0, 0), v3(0, 1, 0), v3(0, 0, 1)].map((v)=>qrot(q, v)), b = quatOf(x, y, z);
			some.slice(0, 20).forEach((p)=>near(len(sub(qrot(b, v3(...p)), qrot(q, v3(...p)))), 0));
		});
	});
});

describe('过场', ()=>{
	test('头一刻每颗星都在真天空的方向上;末一刻落在圈上', ()=>{
		const a = at(0); some.forEach((p)=>expect(angleDeg(sub(whereIs(a, p), head), qrot(q0, v3(...p)))).toBeLessThan(0.05));
		const z = at(1); [0, 77, 200].forEach((lon)=>{ const h = hitBoard(board, { origin: head, direction: sub(onBelt(z, lon, 1), head) }); near(Math.hypot(h.u - 0.5, h.v - 0.5), 0.4926, 1e-4); });
		near(dot(sub(whereIs(z, dirOf(40, 60)), board.P), board.out), 0, 1e-6);      // 压平了
	});
	test('从外面看、捧着球时从那颗球开始', ()=>{
		const ball = { C: v3(0, 1.2, -1.4), R: 0.6, q: q0 }, a = at(0, ball);
		some.slice(0, 30).forEach((p)=>near(len(sub(whereIs(a, p), add(ball.C, scale(qrot(q0, v3(...p)), 0.6)))), 0, 1e-6));
	});
	test('处处接得上,没有一跳', ()=>{
		const N = Math.round(RUN_S * 72);
		[sky, { C: v3(0, 1.2, -1.4), R: 0.6, q: q0 }, { C: head, R: 4, q: q0 }].forEach((from)=>{
			let was = null;
			for(let i = 0; i <= N; i += 1){
				const p = at(i / N, from), now = [p.C.x, p.C.y, p.C.z, Math.log(p.R), p.phi, p.fold, p.squash, p.land, p.band];
				if(was){ now.forEach((v, k)=>expect(Math.abs(v - was[k])).toBeLessThan(k === 3 ? 1.6 : 0.12)); }
				was = now;
			}
		});
	});
	// 站在天空里:星从身边过去的那一下。看得见的 = 视线 55° 以内、离眼 0.65 米以外(再近已经淡掉一半)
	test('星从眼前掠过不太快', ()=>{
		const N = Math.round(RUN_S * 72), f = norm(sub(board.P, head));
		let worst = 0;
		for(let i = 1; i <= N; i += 1){
			const a = at((i - 1) / N), b = at(i / N), v = [];
			some.forEach((p)=>{ const x = sub(whereIs(a, p), head), y = sub(whereIs(b, p), head); if(len(y) > 0.65 && angleDeg(y, f) < 55 && b.sky > 0.2){ v.push(angleDeg(x, y) * 72); } });
			v.sort((x, y)=>x - y);
			if(v.length > 12){ worst = Math.max(worst, v[Math.floor(v.length * 0.95)]); }
		}
		expect(worst).toBeLessThan(150);
	});
	test('先收成一颗球再转,转完才压平:停着的那一截什么都不动;球停稳时整颗在眼前,占三四十度', ()=>{
		const a = at(BALL + 0.002), b = at(BALL + 0.07), eye = head; near(len(sub(a.C, b.C)), 0, 1e-9); near(a.R, b.R, 1e-9); expect([a.phi, a.squash, a.fold, a.land]).toEqual([0, 0, 0, 0]);
		near(angleDeg(qrot(a.q, v3(1, 0, 0)), qrot(q0, v3(1, 0, 0))), 0, 1e-3); near(angleDeg(qrot(b.q, v3(0, 0, 1)), qrot(q0, v3(0, 0, 1))), 0, 1e-3);
		const wide = 2 * Math.asin(a.R / len(sub(a.C, eye))) * 180 / Math.PI; expect(wide).toBeGreaterThan(30); expect(wide).toBeLessThan(48); near(a.globe, 1, 1e-9);
		const turned = at(3.4 / RUN_S); near(angleDeg(qrot(turned.q, v3(0, 0, 1)), board.out), 0, 0.5); expect(turned.squash).toBeLessThan(0.01); expect(turned.phi).toBeLessThan(0.3);
	});
	test('成了球以后背面的暗、朝着人的亮;还在球里头、压平以后都不分', ()=>{
		const p = at(BALL + 0.03), to = norm(sub(head, p.C)), front = add(p.C, scale(to, p.R)), back = add(p.C, scale(to, -p.R));
		near(facing(p, front, head), 1); near(facing(p, back, head), BACK, 1e-9);
		[at(0), at(0.1), at(1)].forEach((q)=>some.slice(0, 20).forEach((s)=>near(facing(q, whereIs(q, s), head), 1, 1e-6)));
	});
	test('球面过头顶之前不转', ()=>{
		for(let t = 0; t < 1; t += 0.01){ const p = at(t); if(p.R > len(sub(p.C, head)) + 0.05){ expect(angleDeg(qrot(p.q, v3(1, 0, 0)), qrot(q0, v3(1, 0, 0)))).toBeLessThan(6); } }
	});
});

describe('行星', ()=>{
	const mars = { lon: 200, lat: 3 }, to = { u: 0.62, v: 0.28 };
	test('先在天上,停在黄道上等,末了落在盘上自己的位置', ()=>{
		near(len(sub(bodyAt(at(0), board, mars, to, true, chart.ring), whereIs(at(0), dirOf(200, 3)))), 0);
		const h = at(HOLD); near(len(sub(bodyAt(h, board, mars, null, true, chart.ring), whereIs(h, dirOf(200, 0)))), 0, 1e-6);
		[true, false].forEach((arc)=>near(len(sub(bodyAt(at(1), board, mars, to, arc, arc ? chart.ring : null), spotOf(board, 0.62, 0.28))), 0, 1e-6));
	});
	test('绕着圆心走,不从圆心穿过去', ()=>{
		const far = { u: 0.5 + 0.3 * Math.cos(2.8), v: 0.5 }, a = { lon: chart.asc, lat: 0 };
		for(let t = HOLD; t <= 1; t += 0.02){ const p = bodyAt(at(t), board, a, far, true, chart.ring); expect(len(sub(p, board.P))).toBeGreaterThan(0.2); }
	});
	test('黄道带立着时宽 8.6°,摆平后在盘面里', ()=>{ const a = at(0); near(angleDeg(sub(onBelt(a, 30, 0), head), sub(onBelt(a, 30, 1), head)), Math.atan(BELT) * 180 / Math.PI, 1e-3); });
});
