// 备料的节拍:做一会儿就等加载画面走一帧;它一帧也不画(系统菜单盖着、摘了头显)时不等死;不要了的一小步之内停手。
import { WAIT_MS, WORK_MS, createPace } from '../xr/pace';
import { setLang } from '../questI18n';

// 自己走的钟:sleep 一次就过那么久;加载画面每 14 毫秒画一帧(paused 时不画)
function room({ picture = true, held = true } = {}){
	const w = { t: 0, sleeps: 0, paused: false, session: held ? {} : null, on: picture, gone: false, base: 0 };
	const frames = ()=>(w.paused ? w.base : Math.floor(w.t / 14));
	w.xr = { picture: ()=>(w.on ? frames() : null), holding: ()=>w.session };
	w.pause = ()=>{ w.base = frames(); w.paused = true; };
	w.pace = createPace({ xr: w.xr, gone: ()=>w.gone, clock: ()=>w.t, sleep: (ms)=>{ w.sleeps += 1; w.t += Math.max(ms, 1); return Promise.resolve(); } });
	return w;
}
afterEach(()=>setLang('en'));

test('连着做的活不超过一小会儿;每停一回,加载画面都真画了新的一帧', async ()=>{
	const w = room(), at = [];
	let n = 0;
	await w.pace.until(()=>{ at.push([w.t, w.xr.picture()]); w.t += 3; n += 1; return n >= 40; });
	expect(n).toBe(40);
	// 同一帧里开工的几步,头尾相隔不超过 WORK_MS
	const by = {};
	at.forEach(([t, f])=>{ (by[f] = by[f] || []).push(t); });
	Object.values(by).forEach((list)=>expect(list[list.length - 1] - list[0]).toBeLessThanOrEqual(WORK_MS + 1));
	expect(Object.keys(by).length).toBeGreaterThan(8);
});
test('加载画面停着(系统菜单盖着):最多等一小会儿就接着做,做得完', async ()=>{
	const w = room(); w.pause();
	let n = 0;
	expect(await w.pace.until(()=>{ w.t += WORK_MS + 1; n += 1; return n >= 5; })).toBe(true);
	expect(n).toBe(5);
	expect(w.t).toBeLessThan(5 * (WORK_MS + 1) + 4 * (WAIT_MS + 8));
	expect(w.t).toBeGreaterThan(5 * (WORK_MS + 1) + 4 * (WAIT_MS - 1));
});
test('没有加载画面(从平面上点进来):只让一拍,不等', async ()=>{
	const w = room({ picture: false, held: false });
	expect(w.pace.shown).toBe(false);
	let n = 0;
	await w.pace.until(()=>{ w.t += WORK_MS + 1; n += 1; return n >= 5; });
	expect(w.sleeps).toBe(4); expect(w.t).toBeLessThan(5 * (WORK_MS + 1) + 10);
});
test('模块关了、会话没了:一小步之内停手,说得清是哪一种', async ()=>{
	setLang('zh');
	const a = room(); let n = 0;
	expect(await a.pace.until(()=>{ n += 1; if(n === 3){ a.gone = true; } return false; })).toBe(false);
	expect(n).toBe(3); expect(a.pace.gone()).toBe(true);
	expect(()=>a.pace.check()).toThrow('模块已关闭');
	const b = room(); n = 0;
	expect(await b.pace.until(()=>{ n += 1; if(n === 2){ b.session = null; } return false; })).toBe(false);
	expect(n).toBe(2);
	let e = null; try{ b.pace.check(); }catch(x){ e = x; }
	expect(e.name).toBe('AbortError');      // 人自己退出去的:应用不再提示
	// 正等着下一帧的时候没了:也不等满
	const c = room(); c.pause(); c.session = null;
	const t0 = c.t; await c.pace.turn(); expect(c.t - t0).toBeLessThan(WAIT_MS / 2);
	// 本来就没有会话(平面上点进来的):不算「没了」
	expect(room({ held: false }).pace.gone()).toBe(false);
	expect(()=>room().pace.check()).not.toThrow();
});
test('等一件别处的事:到了就走,不到最多等那么久,取不到也算到了', async ()=>{
	const w = room();
	expect(await w.pace.hold(Promise.resolve(1), 300)).toBe(true);
	expect(await w.pace.hold(Promise.reject(new Error('断网')), 300)).toBe(true);
	const t0 = w.t; expect(await w.pace.hold(new Promise(()=>{}), 300)).toBe(false);
	expect(w.t - t0).toBeGreaterThanOrEqual(300); expect(w.t - t0).toBeLessThan(320);
});
