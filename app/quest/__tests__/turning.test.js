// 空手转动:握拳抓住天慢慢转、一格一格转过去
import { createFistTurn, createTurnGlide, curl, FIST_MS, GLIDE_MAX, LOST_MS, OPEN_MS, PER_M, TURN_MAX, turnRate } from '../xr/turning';

const TIPS = ['index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'];
// 一只手:腕到中指根 9.5 厘米;reach[i] = 第 i 指的指尖离掌心多少个手掌长;thumb = 拇指尖离食指尖几米
const hand = (x, reach, thumb = 0.05)=>{
	const y = 1.2, z = -0.4, mid = z - 0.0475, at = { wrist: { x, y, z }, 'middle-finger-phalanx-proximal': { x, y, z: z - 0.095 } };
	TIPS.forEach((n, i)=>{ at[n] = { x, y: y - reach[i] * 0.095, z: mid }; });
	at['thumb-tip'] = { x: x + thumb, y: at[TIPS[0]].y, z: mid };
	return (n)=>at[n] || null;
};
const FIST = [0.5, 0.5, 0.5, 0.5], OPEN = [1.4, 1.4, 1.4, 1.4], PINCH = [0.85, 0.7, 0.7, 0.7], RIGHT = { x: 1, y: 0, z: 0 };
const world = ()=>{
	const f = createFistTurn();
	let now = 0;
	return { f, go(at, ms = 14, opt = {}, key = 'r'){ now += ms; return f.step(key, at, RIGHT, { now, dt: ms / 1000, ...opt }); }, hold(at, ms, opt){ let sum = 0; for(let t = 0; t < ms; t += 14){ sum += this.go(at, 14, opt); } return sum; } };
};

describe('握拳转动', ()=>{
	test('攥着、捏着、张开分得开;小指被看成没收拢也算攥着;少一样关节就不猜', ()=>{
		expect(curl(hand(0, FIST)).fist).toBe(true);
		expect(curl(hand(0, [0.5, 0.5, 0.6, 1.3])).fist).toBe(true);
		expect(curl(hand(0, [0.75, 0.5, 0.5, 0.5], 0.01)).fist).toBe(false);      // 拇指尖贴着食指尖:捏着
		expect(curl(hand(0, PINCH, 0.01)).fist).toBe(false);
		expect(curl(hand(0, OPEN)).fist).toBe(false);
		expect(curl((n)=>(n === 'wrist' ? null : hand(0, FIST)(n)))).toBeNull();
	});
	const DEG = 180 / Math.PI;
	// 匀速横挪:挪 far 米用 ms 毫秒。返回 { sum 一共转了多少度, top 最快每秒几度, jerk 相邻两帧快慢差得最多几度每秒 }
	const drag = (w, from, far, ms, opt)=>{
		let sum = 0, top = 0, jerk = 0, was = null; const n = Math.round(ms / 14);
		for(let i = 1; i <= n; i += 1){ const d = w.go(hand(from + far * i / n, FIST), 14, opt) * DEG, v = d / 0.014; sum += d; top = Math.max(top, Math.abs(v)); if(was !== null){ jerk = Math.max(jerk, Math.abs(v - was)); } was = v; }
		return { sum, top, jerk };
	};
	const grabbed = ()=>{ const w = world(); w.hold(hand(0, FIST), FIST_MS + 40); return w; };
	test('攥住一小会儿才算抓住;慢慢往右挪十厘米,天跟着往右走七八度;往回挪就转回去', ()=>{
		const w = world();
		expect(w.go(hand(0, FIST))).toBe(0);
		expect(w.f.key).toBeNull();
		w.hold(hand(0, FIST), FIST_MS + 20);
		expect(w.f.key).toBe('r');
		const sum = drag(w, 0, 0.1, 1000).sum + w.hold(hand(0.1, FIST), 400) * DEG;
		expect(sum).toBeGreaterThan(6); expect(sum).toBeLessThanOrEqual(0.1 * PER_M * DEG);
		expect(Math.abs(w.hold(hand(0.1, FIST), 300))).toBeLessThan(1e-3);
		expect(drag(w, 0.1, -0.1, 1000).sum).toBeLessThan(-5);
	});
	test('手挥得再快天也慢慢转:过了上限不再加;手快了五倍,天只快三倍', ()=>{
		const slow = drag(grabbed(), 0, 0.15, 1500), fast = drag(grabbed(), 0, 0.4, 800), wild = drag(grabbed(), 0, 0.6, 200);
		expect(slow.top).toBeLessThan(9.5); expect(fast.top).toBeLessThan(26); expect(fast.top).toBeGreaterThan(18);
		[fast, wild].forEach((x)=>expect(x.top).toBeLessThanOrEqual(TURN_MAX * DEG + 1e-6)); expect(fast.top / slow.top).toBeLessThan(3.3);
		expect(turnRate(5)).toBeLessThanOrEqual(TURN_MAX); expect(turnRate(-0.3)).toBeCloseTo(-turnRate(0.3), 12);
	});
	test('起步、停手都是缓的:一帧里快慢差不到四度每秒;停手后半秒内停稳,多转不到四度', ()=>{
		const w = grabbed(), go = drag(w, 0, 0.5, 1000); expect(go.jerk).toBeLessThan(4);
		let was = go.top, coast = 0; for(let i = 0; i < 36; i += 1){ const v = w.go(hand(0.5, FIST)) * DEG / 0.014; expect(was - v).toBeLessThan(4); coast += v * 0.014; was = v; }
		expect(coast).toBeLessThan(4); expect(Math.abs(was)).toBeLessThan(1);
	});
	test('手的位置忽然跳开一大截(跟踪跳了):天不跟着飞', ()=>{
		const w = grabbed(); drag(w, 0, 0.05, 400); let sum = 0, top = 0; for(let i = 0; i < 30; i += 1){ const d = w.go(hand(0.6, FIST)) * DEG; sum += d; top = Math.max(top, d / 0.014); }
		expect(top).toBeLessThanOrEqual(TURN_MAX * DEG); expect(sum).toBeLessThan(7);
	});
	test('转面前的一颗球可以放快(brisk):上限跟着放', ()=>{
		const a = drag(grabbed(), 0, 0.4, 800), b = drag(grabbed(), 0, 0.4, 800, { brisk: 1.8 }); expect(b.sum / a.sum).toBeCloseTo(1.8, 1);
	});
	test('看着平面盘(look):只认攥没攥,抓不住天;攥着算收拢,张开就不算', ()=>{
		const w = world();
		expect(w.hold(hand(0, FIST), 600, { look: true })).toBe(0); expect(w.hold(hand(0.2, FIST), 400, { look: true })).toBe(0);
		expect([w.f.key, w.f.closed('r')]).toEqual([null, true]); w.go(hand(0.2, OPEN), 14, { look: true }); expect(w.f.closed('r')).toBe(false);
	});
	test('手抖一下、一晃而过的拳头都不转', ()=>{
		const w = world();
		w.go(hand(0, FIST)); w.go(hand(0.1, OPEN)); w.go(hand(0.2, FIST));
		expect(w.f.key).toBeNull();
		w.hold(hand(0.2, FIST), 120);
		expect(w.hold(hand(0.205, FIST), 200)).toBe(0);
	});
	test('一两根手指读错一瞬不松开;真张开了才放,张开时手掌带的那一下不转', ()=>{
		const w = world();
		w.hold(hand(0, FIST), 120); w.hold(hand(0.05, FIST), 200);
		w.hold(hand(0.05, [0.5, 1.3, 1.3, 0.5]), OPEN_MS - 40);
		expect(w.f.key).toBe('r');
		w.go(hand(0.05, FIST));
		expect(Math.abs(w.hold(hand(0.12, OPEN), OPEN_MS + 40))).toBeLessThan(0.004);
		expect(w.f.key).toBeNull();
	});
	test('跟丢一会儿还抓着,久了才放;回来时不跳', ()=>{
		const w = world(), gone = ()=>null;
		w.hold(hand(0, FIST), 120); w.hold(hand(0.05, FIST), 300);
		w.hold(gone, LOST_MS - 60);
		expect(w.f.key).toBe('r');
		expect(Math.abs(w.go(hand(0.05, FIST)))).toBeLessThan(0.02);
		w.hold(gone, LOST_MS + 60);
		expect(w.f.key).toBeNull();
	});
	test('手上拿着星不转;头显把攥拳报成捏合时,食指真收进掌心才算拳;另一只手抓着时这只不抢', ()=>{
		const w = world();
		w.hold(hand(0, FIST), 200, { free: false });
		expect(w.f.key).toBeNull();
		w.hold(hand(0, [0.75, 0.5, 0.5, 0.5]), 200, { pressed: true });
		expect(w.f.key).toBeNull();
		w.hold(hand(0, FIST), 120, { pressed: true });
		expect(w.f.key).toBe('r');
		for(let i = 0; i < 12; i += 1){ w.go(hand(0.3, FIST), 14, {}, 'l'); }
		expect(w.f.key).toBe('r');
		expect(w.f.closed('l')).toBe(true);
		w.f.reset();
		expect([w.f.key, w.f.closed('r')]).toEqual([null, false]);
	});
});

test('一格慢慢转过去:合起来正好一格,一秒上下;快慢不过上限、起停都缓;连点两下走两格;中途叫停就停;反着点先停再往回', ()=>{
	const g = createTurnGlide(), one = Math.PI / 6, dt = 1 / 72;
	const run = (n)=>{ let sum = 0, top = 0, jerk = 0, was = 0, i = 0; for(; i < n && g.left; i += 1){ const d = g.step(dt), v = d / dt; sum += d; top = Math.max(top, Math.abs(v)); if(g.left){ jerk = Math.max(jerk, Math.abs(v - was)); } was = v; } return { sum, top, jerk, s: i * dt }; };
	g.add(one); const a = run(400);
	expect(a.sum).toBeCloseTo(one, 12); expect(a.s).toBeGreaterThan(0.7); expect(a.s).toBeLessThan(1.2); expect(a.top).toBeLessThanOrEqual(GLIDE_MAX + 1e-9); expect(a.jerk * 180 / Math.PI).toBeLessThan(4);
	g.add(one); g.add(one); expect(run(600).sum).toBeCloseTo(one * 2, 12);
	g.add(one); for(let i = 0; i < 30; i += 1){ g.step(dt); } g.stop(); expect(g.step(dt)).toBe(0);
	g.add(one); let turned = 0; for(let i = 0; i < 30; i += 1){ turned += g.step(dt); } g.add(-one); expect(turned + run(600).sum).toBeCloseTo(0, 9);
});
