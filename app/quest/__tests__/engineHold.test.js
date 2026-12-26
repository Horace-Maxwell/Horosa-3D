// 引擎让路:第一片天空用不着引擎时先不起它;应用放行、有人要算新东西、到点,三样里先来的那样放它起来。
import { createEngineClient, HOLD_MS } from '../engine/engineClient';

function rig(opts = {}){
	const workers = [], timers = [];
	class W{ constructor(){ this.sent = []; workers.push(this); } postMessage(m){ this.sent.push(m); } terminate(){} say(data){ this.onmessage({ data }); } }
	const c = createEngineClient({ Worker: W, location: 'http://localhost/', early: null, hold: true, setTimer: (f, ms)=>{ timers.push({ f, ms }); }, ...opts });
	return { c, workers, timers };
}

test('让着路:叫了起也不起;放行时才起,放行可以隔一会儿', ()=>{
	const { c, workers, timers } = rig();
	c.start();
	expect(workers).toHaveLength(0); expect(c.getState()).toMatchObject({ stage: 'idle', ready: false, error: null });
	c.release(500);
	expect(workers).toHaveLength(0);
	timers.find((t)=>t.ms === 500).f();
	expect(workers).toHaveLength(1);
	c.release(); c.release(500); expect(workers).toHaveLength(1);
});
test('没人放行:打开后四秒自己起', ()=>{
	const { c, workers, timers } = rig();
	c.start();
	expect(timers).toHaveLength(1); expect(timers[0].ms).toBeLessThanOrEqual(HOLD_MS);
	timers[0].f();
	expect(workers).toHaveLength(1);
});
test('还没人叫过起就到点了:照样等人叫', ()=>{
	const { c, workers, timers } = rig();
	timers[0].f();
	expect(workers).toHaveLength(0);
	c.start(); expect(workers).toHaveLength(1);
});
test('要算新东西当场放行;宫头排着队等,起来以后按次序给', async ()=>{
	const { c, workers } = rig();
	c.start();
	const cusps = c.call('/planetarium/cusps', { a: 1 });
	expect(workers).toHaveLength(0);
	const chart = c.call('/', { b: 2 });
	expect(workers).toHaveLength(1);
	expect(workers[0].sent.map((m)=>m.path)).toEqual(['/planetarium/cusps']);
	workers[0].say({ type: 'ready', version: '1' });
	workers[0].say({ type: 'result', id: 1, ok: true, text: '{"x":1}' });
	workers[0].say({ type: 'result', id: 2, ok: true, text: '{"x":2}' });
	expect(await Promise.all([cusps, chart])).toEqual([{ x: 1 }, { x: 2 }]);
});
test('只排着宫头、没人叫过起,放行时也起;让路期间放弃的不留', async ()=>{
	const { c, workers } = rig(), stop = new AbortController();
	const p = c.call('/planetarium/cusps', { a: 1 }, { signal: stop.signal });
	stop.abort();
	await expect(p).rejects.toMatchObject({ name: 'AbortError' });
	c.release();
	expect(workers).toHaveLength(1); expect(workers[0].sent).toEqual([]);
});
test('不让路的(平面窗口、首次打开):一叫就起', ()=>{
	const { c, workers, timers } = rig({ hold: false });
	c.start(); expect(workers).toHaveLength(1); expect(timers).toHaveLength(0);
});
test('缺省照启动脚本说的办', ()=>{
	window.HorosaXrBoot = { hold: true, engine: null };
	try{ const { c, workers } = rig({ hold: undefined, early: undefined }); c.start(); expect(workers).toHaveLength(0); c.release(); expect(workers).toHaveLength(1); }finally{ delete window.HorosaXrBoot; }
});
