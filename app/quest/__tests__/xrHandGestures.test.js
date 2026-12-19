// 空手的动作:双手拉开 / 合拢 = 缩放;单手捏住不转天(转向交给拇指左右划),一捏挪得不远仍是点选
import { createHandGestures, lensZoom, MOVE_SPENT_RAD } from '../xr/handGestures';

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
		let mode = null;
		for(let i = 0; i < n; i += 1){
			const o = g.frame(frame, {}, 1 / 72);
			expect(o.turn).toBeUndefined();   // 再也不出转天的量
			zoom *= o.zoom;
			mode = o.mode || mode;
		}
		return { zoom, mode };
	};
	const move = (src, to, n = 40)=>{
		const from = { ...src.gripSpace.p };
		let zoom = 1;
		let mode = null;
		for(let i = 1; i <= n; i += 1){
			src.gripSpace.p = {
				x: from.x + ((to.x ?? from.x) - from.x) * i / n,
				y: from.y + ((to.y ?? from.y) - from.y) * i / n,
				z: from.z + ((to.z ?? from.z) - from.z) * i / n,
			};
			const o = step();
			zoom *= o.zoom;
			mode = o.mode || mode;
		}
		const o = step(60);
		return { zoom: zoom * o.zoom, mode: o.mode || mode };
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
	expect(out.mode).toBe('zoom');
	expect(r.g.zooming(r.R)).toBe(true);
	const back = r.move(r.R, { x: 0.1 });
	expect(back.zoom).toBeCloseTo(0.5, 1);
	r.up(r.R);
	r.up(r.L);
	expect(r.g.suppressed(r.L)).toBe(true);
	expect(r.g.suppressed(r.R)).toBe(true);
});

test('单手捏住往旁边拖:天不转、不算任何动作;挪得少仍是点选,挪远了才作废这一捏', ()=>{
	const r = rig();
	r.down(r.R);
	r.step(2);
	const small = r.move(r.R, { x: 0.115 });
	expect(small).toEqual({ zoom: 1, mode: null });
	expect(r.g.suppressed(r.R)).toBe(false);
	expect(r.g.zooming(r.R)).toBe(false);
	const far = r.move(r.R, { x: 0.35 });   // 绕头转过远超 9°
	expect(far).toEqual({ zoom: 1, mode: null });
	expect(r.g.active).toBe(false);
	expect(r.g.suppressed(r.R)).toBe(true);
	r.up(r.R);
	r.down(r.R);   // 下一捏重新算
	expect(r.g.suppressed(r.R)).toBe(false);
});

test('往怀里拉着摘星、手顺带往旁边偏几厘米:不出任何手势(真机上原先会被当成转天)', ()=>{
	const r = rig();
	r.down(r.R);
	r.step(2);
	// 掌心从 (0.1, 1.3, −0.4) 拉到 (0.16, 1.33, −0.27):往怀里 13 厘米、往右 6 厘米
	const o = r.move(r.R, { x: 0.16, y: 1.33, z: -0.27 }, 20);
	expect(o).toEqual({ zoom: 1, mode: null });
	expect(r.g.zooming(r.R)).toBe(false);
});

test('门槛是 9°', ()=>{
	expect(MOVE_SPENT_RAD).toBeCloseTo(9 * Math.PI / 180, 10);
});

test('双手松开一只:剩下那只不缩放、不转', ()=>{
	const r = rig();
	r.down(r.L);
	r.down(r.R);
	r.step(2);
	r.move(r.R, { x: 0.3 });
	r.up(r.L);
	expect(r.step(20)).toEqual({ zoom: 1, mode: null });
	expect(r.g.zooming(r.R)).toBe(true);   // 这一捏缩放过:摘星 / 拖太阳照旧让开
});

test('按在面板上的那只手不参与;手柄不参与;追踪断了再回来不跳;系统菜单盖上就作废', ()=>{
	let sky = null;
	const r = rig({ onSky: (s)=>s === sky });
	sky = r.R;
	r.down(r.L);
	r.down(r.R);
	r.step(2);
	const o = r.move(r.L, { x: -0.5 });
	expect(o).toEqual({ zoom: 1, mode: null });
	expect(r.g.suppressed(r.L)).toBe(false);

	const c = rig();
	const stick = { gripSpace: { p: { x: 0, y: 1, z: -0.4 } } };
	c.down(stick);
	expect(c.move(stick, { x: 0.5 })).toEqual({ zoom: 1, mode: null });
	expect(c.g.suppressed(stick)).toBe(false);

	const d = rig();
	d.down(d.R);
	d.step(2);
	const keep = d.R.gripSpace.p;
	d.R.gripSpace.p = null;
	d.step(5);
	d.R.gripSpace.p = { ...keep, x: 0.5 };
	d.step(5);
	expect(d.g.suppressed(d.R)).toBe(false);   // 跟丢期间挪的不算:回来时从新位置起算
	d.session.visibilityState = 'visible-blurred';
	expect(d.step(1).mode).toBe(null);
	expect(d.g.suppressed(d.R)).toBe(true);
});

test('一次拉开够到放大镜上限', ()=>{
	expect(lensZoom(0.6 / 0.15)).toBeGreaterThan(8);
});

test('捏的时候手往下沉几厘米:仍算点选;沉得多了才作废', ()=>{
	const r = rig();
	r.down(r.R);
	r.step(3);
	expect(r.move(r.R, { y: 1.27 }).mode).toBe(null);
	expect(r.g.suppressed(r.R)).toBe(false);
	expect(r.move(r.R, { y: 1.1 }).mode).toBe(null);
	expect(r.g.suppressed(r.R)).toBe(true);
});

test('接走的一捏(摘星、抓太阳):不再参加缩放;用掉的松手不当点选', ()=>{
	const r = rig();
	r.down(r.R);
	r.g.claim(r.R, true);
	r.down(r.L);
	expect(r.move(r.L, { x: -0.4 })).toEqual({ zoom: 1, mode: null });
	expect(r.g.suppressed(r.R)).toBe(true);
	r.up(r.R);
	r.down(r.R);
	expect(r.g.suppressed(r.R)).toBe(false);
});
