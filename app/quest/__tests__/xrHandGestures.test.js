// 空手的动作:双手拉开 / 合拢 = 缩放,单手捏住拖动 = 转;一捏不动仍是点选
import { createHandGestures, lensZoom, insideTurn, orbTurn } from '../xr/handGestures';
import { qyaw, qrot, v3 } from '../xr/vecMath';

function rig({ onSky } = {}){
	const on = {};
	const session = { visibilityState: 'visible', addEventListener(t, f){ on[t] = f; }, removeEventListener(t){ delete on[t]; } };
	const hand = (x)=>({ hand: {}, gripSpace: { p: { x, y: 1.3, z: -0.4 } } });
	const L = hand(-0.1);
	const R = hand(0.1);
	const frame = {
		getViewerPose: ()=>({ transform: { position: { x: 0, y: 1.6, z: 0 } } }),
		getPose: (sp)=>(sp.p ? { transform: { position: sp.p } } : null),
	};
	const g = createHandGestures({ session, onSky });
	const step = (n = 1)=>{
		let zoom = 1;
		let turn = 0;
		let mode = null;
		for(let i = 0; i < n; i += 1){
			const o = g.frame(frame, {}, 1 / 72);
			zoom *= o.zoom;
			turn += o.turn;
			mode = o.mode || mode;
		}
		return { zoom, turn, mode };
	};
	const move = (src, to, n = 40)=>{
		const from = { ...src.gripSpace.p };
		let zoom = 1;
		let turn = 0;
		for(let i = 1; i <= n; i += 1){
			src.gripSpace.p = { x: from.x + ((to.x ?? from.x) - from.x) * i / n, y: from.y + ((to.y ?? from.y) - from.y) * i / n, z: from.z };
			const o = step();
			zoom *= o.zoom;
			turn += o.turn;
		}
		const o = step(60);
		return { zoom: zoom * o.zoom, turn: turn + o.turn };
	};
	return { on, session, L, R, g, step, move, down: (s)=>on.selectstart({ inputSource: s }), up: (s)=>on.selectend({ inputSource: s }) };
}

test('双手捏住拉开:放大;合拢:缩回;松手都不算点星', ()=>{
	const r = rig();
	r.down(r.L);
	r.down(r.R);
	expect(r.step(3).zoom).toBe(1);
	const out = r.move(r.R, { x: 0.3 });
	expect(out.zoom).toBeGreaterThan(1.7);
	expect(out.zoom).toBeLessThan(2.01);
	expect(out.turn).toBe(0);
	const back = r.move(r.R, { x: 0.1 });
	expect(back.zoom).toBeCloseTo(0.5, 1);
	r.up(r.R);
	r.up(r.L);
	expect(r.g.suppressed(r.L)).toBe(true);
	expect(r.g.suppressed(r.R)).toBe(true);
});

test('单手:手抖一两厘米仍是点选;拖开了才转,往右拖天空跟着往右', ()=>{
	const r = rig();
	r.down(r.R);
	r.step(2);
	expect(r.move(r.R, { x: 0.115 }).turn).toBe(0);
	expect(r.g.suppressed(r.R)).toBe(false);
	const t = r.move(r.R, { x: 0.35 }).turn;
	// 右手系绕 +Y:正前方(−Z)的东西往右(+X)挪 = 负角
	expect(t).toBeLessThan(-0.3);
	expect(r.g.suppressed(r.R)).toBe(true);
	r.up(r.R);
	r.down(r.R);   // 下一捏重新算
	expect(r.g.suppressed(r.R)).toBe(false);
});

test('双手松开一只:剩下那只从原地重新起算,天空不跳', ()=>{
	const r = rig();
	r.down(r.L);
	r.down(r.R);
	r.step(2);
	r.move(r.R, { x: 0.3 });
	r.up(r.L);
	expect(r.step(20).turn).toBe(0);
});

test('按在面板上的那只手不参与;手柄不参与;追踪断了再回来不跳;系统菜单盖上就作废', ()=>{
	let sky = null;
	const r = rig({ onSky: (s)=>s === sky });
	sky = r.R;
	r.down(r.L);
	r.down(r.R);
	r.step(2);
	const o = r.move(r.L, { x: -0.5 });
	expect(o).toEqual({ zoom: 1, turn: 0 });
	expect(r.g.suppressed(r.L)).toBe(false);

	const c = rig();
	const stick = { gripSpace: { p: { x: 0, y: 1, z: -0.4 } } };
	c.down(stick);
	expect(c.move(stick, { x: 0.5 })).toEqual({ zoom: 1, turn: 0 });

	const d = rig();
	d.down(d.R);
	d.step(2);
	const keep = d.R.gripSpace.p;
	d.R.gripSpace.p = null;
	d.step(5);
	d.R.gripSpace.p = { ...keep, x: 0.5 };
	expect(Math.abs(d.step(5).turn)).toBeLessThan(0.35);
	d.session.visibilityState = 'visible-blurred';
	expect(d.step(1).mode).toBe(null);
	expect(d.g.suppressed(d.R)).toBe(true);
});

test('一次拉开够到放大镜上限;放大镜开着时转得慢', ()=>{
	expect(lensZoom(0.6 / 0.15)).toBeGreaterThan(8);
	expect(insideTurn(0.1, 8)).toBeLessThan(insideTurn(0.1, 1) / 4);
});

test('手往右拖,眼前的东西就往右走:站在球心看的是球的远侧,从外面看的是近侧', ()=>{
	const r = rig();
	r.down(r.R);
	r.step(2);
	const turn = r.move(r.R, { x: 0.35 }).turn;
	expect(qrot(qyaw(insideTurn(turn)), v3(0, 0, -1)).x).toBeGreaterThan(0);   // 球心:正前方那一点
	expect(qrot(qyaw(orbTurn(turn)), v3(0, 0, 1)).x).toBeGreaterThan(0);       // 球外:球面朝人的那一点
});

test('捏的时候手往下沉几厘米:天不转,仍算点选;沉得多了才作废', ()=>{
	const r = rig();
	r.down(r.R);
	r.step(3);
	expect(r.move(r.R, { y: 1.27 }).turn).toBe(0);
	expect(r.g.suppressed(r.R)).toBe(false);
	expect(r.move(r.R, { y: 1.1 }).turn).toBe(0);
	expect(r.g.suppressed(r.R)).toBe(true);
});
