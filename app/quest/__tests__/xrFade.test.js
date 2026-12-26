// 换模块的渐暗 / 新会话的渐亮(fade.js 计时;两种引擎各自套一个黑色小球)
import { createFade, DIP_IN, DIP_OUT, FADE_IN, FADE_OUT, HOLD_FRAMES, WARM_HOLD, WARM_IN, WARM_OUT, skipBlack } from '../xr/fade';

const timers = ()=>{
	const list = [];
	return { list, setTimer: (f, ms)=>{ const t = { f, ms }; list.push(t); return t; }, clearTimer: (t)=>{ const i = list.indexOf(t); if(i >= 0){ list.splice(i, 1); } } };
};

test('新会话先全黑,画满几帧(场景稳了)才在 FADE_IN 秒里渐亮到不挡', ()=>{
	const f = createFade();
	expect(f.alpha).toBe(1);
	for(let i = 0; i < HOLD_FRAMES; i++){ f.step(1 / 72); }
	expect(f.alpha).toBe(1);
	let t = 0;
	while(f.alpha > 0 && t < 5){ f.step(1 / 72); t += 1 / 72; }
	expect(f.alpha).toBe(0);
	expect(t).toBeGreaterThan(FADE_IN - 0.05);
	expect(t).toBeLessThan(FADE_IN + 0.1);
	expect(f.mode).toBe('idle');
});

test('加载画面上画的已经是同一片天:下一次不从全黑开始,只管一次', ()=>{
	skipBlack();
	expect(createFade().dark).toBe(false); expect(createFade().dark).toBe(true);
	skipBlack(); skipBlack(false);
	expect(createFade().dark).toBe(true);
});

test('换模块:FADE_OUT 秒里渐暗,暗透了才退出(只退一次);卡一下(dt 很大)也不跳过整段渐变', ()=>{
	const tm = timers();
	const f = createFade({ startBlack: false, ...tm });
	const done = jest.fn();
	f.out(done);
	f.step(1 / 72);
	expect(f.alpha).toBeCloseTo(1 / 72 / FADE_OUT, 6);
	expect(done).not.toHaveBeenCalled();
	const slow = createFade({ startBlack: false, fadeOut: 0.5, ...timers() });
	slow.out(()=>{}); slow.step(5);   // 卡了 5 秒:按 0.1 秒算
	expect(slow.alpha).toBeCloseTo(0.2, 6);
	for(let i = 0; i < 100 && f.alpha < 1; i++){ f.step(1 / 72); }
	expect(done).toHaveBeenCalledTimes(1);
	expect(tm.list.length).toBe(0);   // 兜底的定时器撤掉
	f.step(1 / 72);
	expect(done).toHaveBeenCalledTimes(1);
});

test('帧不走(系统菜单盖住):按墙钟兜底照样退出;渐暗中再点一次也只各退一次', ()=>{
	const tm = timers();
	const f = createFade({ startBlack: false, ...tm });
	const a = jest.fn();
	const b = jest.fn();
	f.out(a);
	f.out(b);
	expect(tm.list.length).toBe(1);
	expect(tm.list[0].ms).toBe(Math.round((FADE_OUT + 0.3) * 1000));
	tm.list[0].f();
	expect(a).toHaveBeenCalledTimes(1);
	expect(b).toHaveBeenCalledTimes(1);
	expect(f.alpha).toBe(1);
});

test('收尾时撤掉兜底定时器', ()=>{
	const tm = timers();
	const f = createFade({ startBlack: false, ...tm });
	const a = jest.fn();
	f.out(a);
	f.cancel();
	expect(tm.list.length).toBe(0);
});

test('暗透了却没退出去:reveal 立即渐亮回来(不再等那几帧),兜底定时器撤掉、不再退出', ()=>{
	const tm = timers();
	const f = createFade({ startBlack: false, ...tm });
	const done = jest.fn();
	f.out(done);
	for(let i = 0; i < 60 && f.alpha < 1; i++){ f.step(1 / 72); }
	expect(done).toHaveBeenCalledTimes(1);
	f.reveal();
	f.step(1 / 72);
	expect(f.alpha).toBeLessThan(1);
	for(let i = 0; i < 200 && f.alpha > 0; i++){ f.step(1 / 72); }
	expect(f.alpha).toBe(0);
	expect(tm.list.length).toBe(0);
	expect(done).toHaveBeenCalledTimes(1);
});

test('转之前暗一下:有人要就往下暗,没人再要马上往回亮;不挡着进出的渐变', ()=>{
	const tm = timers();
	const f = createFade({ startBlack: false, ...tm });
	const go = (want)=>{ let n = 0, a = 0; do{ a = f.step(1 / 72, want); n += 1; }while((want ? a < 1 : a > 0) && n < 500); return n / 72; };
	expect(f.dark).toBe(false);
	expect(Math.abs(go(true) - DIP_OUT)).toBeLessThan(0.02);
	expect([f.dark, f.alpha]).toEqual([true, 0]);
	expect(Math.abs(go(false) - DIP_IN)).toBeLessThan(0.02);
	expect(f.dark).toBe(false);
	f.step(0.05, true);
	const half = f.step(0.05, true);
	expect(half).toBeGreaterThan(0.5);
	expect(f.step(1 / 72)).toBeLessThan(half);      // 没再要:这一帧就开始亮
	const dim = f.step(1 / 72, true);
	const done = jest.fn();
	f.out(done);      // 正暗着就要退出:接着往下暗,还要不要暗都一样
	let was = dim;
	for(let i = 0; i < 60 && !done.mock.calls.length; i += 1){ const a = f.step(1 / 72, i % 2 === 0); expect(a).toBeGreaterThanOrEqual(was); was = a; }
	expect(done).toHaveBeenCalledTimes(1);
	f.reveal();
	for(let i = 0; i < 80; i += 1){ was = f.step(1 / 72); }
	expect(was).toBe(0);
});

test('开场还黑着:算已经全黑(趁黑转,不必再暗一次)', ()=>{
	const f = createFade();
	expect(f.dark).toBe(true);
	for(let i = 0; i < HOLD_FRAMES + 2; i += 1){ f.step(1 / 72); }
	expect(f.dark).toBe(false);
});

test('换去的那一页还留着:五帧暗透,头位一量到、再黑一帧就亮,不到一成二秒亮完', ()=>{
	const f = createFade({ startBlack: false, ...timers() }), done = jest.fn(); f.out(done, WARM_OUT);
	let n = 0; while(!done.mock.calls.length && n < 50){ f.step(1 / 72); n += 1; }
	expect(n).toBe(5);
	const g = createFade({ hold: WARM_HOLD, fadeIn: WARM_IN }); let k = 0;
	for(let i = 0; i < 3; i += 1){ g.step(1 / 72, false, false); } expect(g.alpha).toBe(1);      // 头位没量到:不算
	while(g.alpha > 0 && k < 60){ g.step(1 / 72, false, true); k += 1; } expect(k).toBe(WARM_HOLD + Math.ceil(WARM_IN * 72));
	const slow = timers(), h = createFade({ startBlack: false, ...slow }); h.out(()=>{}, WARM_OUT); expect(slow.list[0].ms).toBe(Math.round((WARM_OUT + 0.3) * 1000));
});
test('头位一直量不到:最多多黑十帧就照亮', ()=>{ const f = createFade({ hold: WARM_HOLD, fadeIn: WARM_IN }); let n = 0; while(f.alpha === 1 && n < 50){ f.step(1 / 72, false, false); n += 1; } expect(n).toBe(10 + WARM_HOLD + 1); });
