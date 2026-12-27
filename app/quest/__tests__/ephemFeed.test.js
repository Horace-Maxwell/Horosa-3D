// 天文馆的星历从引擎到画面:长段切得准、接得回、中间让得开;桌面版取数的那一处走本机通道、不联网;播得再快也不断粮、不空转。
// 引擎真算出来的那一份是否逐字节接得回,另由 engine/verify/slices.mjs 拿引擎包实跑。
jest.mock('dva', ()=>({ fetch: jest.fn(()=>Promise.reject(new Error('network must not be touched'))) }));
import { ephemSlices, joinEphem, SLICE_OVER } from '../engine/ephemSlices';
import { installQuestRoutes, lastQuestComputeError } from '../engine/routes';
import { resetLocalCompute } from '../../utils/localCompute';
import { blockPlan, decodeBlock, EphemerisStore, fetchEphemeris, fetchSkyEvents, sampleBlock } from '../../components/planetarium/sky/ephemeris';

const ORDER = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto', 'Ceres', 'Pallas', 'Juno', 'Vesta', 'Node'];
const b64 = (a)=>Buffer.from(Float64Array.from(a).buffer).toString('base64');
// 与 sky_ephemeris.ephem_block 同样的格子,数是编的(由时刻算出,同一时刻同一个数)
function fakeBlock({ from, to, step }, lacks = ()=>false){
	const n = Math.max(2, Math.ceil((to - from) / step - 1e-9) + 1), span = (n - 1) * step;
	const m = span > 3 ? Math.max(2, Math.ceil(span / 5) + 1) : Math.max(2, Math.ceil(span) + 1), at = span / (m - 1);
	const pos = [], node = (f, w = 1)=>{ const a = []; for(let k = 0; k < m; k += 1){ for(let j = 0; j < w; j += 1){ a.push(f(from + k * at, j)); } } return b64(a); };
	for(let i = 0; i < n; i += 1){ for(let j = 0; j < 15; j += 1){ const jd = from + i * step; for(let c = 0; c < 6; c += 1){ pos.push(lacks(jd, j) ? NaN : Math.sin(jd * (j + 1) + c)); } } }
	return { jd0: from, step, n, order: ORDER, pos: b64(pos), nodes: { jd0: from, step: at, n: m, rot: node((t, j)=>Math.cos(t + j), 9), gst: node((t)=>t / 7), dt: node((t)=>t / 9), eps: node((t)=>t / 11), mag: node((t, j)=>(j === 14 ? NaN : t / (j + 3)), 15) }, sidereal: [280.46061837, 360.98564736629] };
}

let fetchWas;
beforeEach(()=>{ resetLocalCompute(); fetchWas = global.fetch; global.fetch = jest.fn(()=>Promise.reject(new Error('network must not be touched'))); });
afterEach(()=>{ resetLocalCompute(); global.fetch = fetchWas; });

describe('长段分截', ()=>{
	const FAST = { from: 2459000.123456789, to: 2461800.123456789, step: 2 };       // 每秒一年时取的那一段:1401 点
	it('接起来与一口气取的一字不差', ()=>{
		const parts = ephemSlices(FAST);
		expect(parts).toHaveLength(4);
		expect(joinEphem(parts.map((p)=>fakeBlock(p)))).toEqual(fakeBlock(FAST));
		expect(JSON.stringify(joinEphem(parts.map((p)=>fakeBlock(p))))).toBe(JSON.stringify(fakeBlock(FAST)));
		parts.forEach((p)=>expect((p.to - p.from) / p.step).toBeLessThanOrEqual(400));
	});
	it.each([[1500, 2], [1000, 1], [760, 1], [2790, 2], [400, 0.5]])('别的长短:%i 天、每 %d 天一点', (days, step)=>{
		const ask = { from: 2299000.7, to: 2299000.7 + days, step }, parts = ephemSlices(ask);
		expect(parts.length).toBeGreaterThan(1);
		expect(joinEphem(parts.map((p)=>fakeBlock(p)))).toEqual(fakeBlock(ask));
	});
	it('短的、切不准的、写坏的不切', ()=>{
		const at = 2459000.5;
		[{ from: at, to: at + 8, step: 0.25 }, { from: at, to: at + 400, step: 1 }, { from: at, to: at + (SLICE_OVER - 1), step: 1 },
			{ from: at, to: at + 2801, step: 2 }, { from: at, to: at + 800, step: 0.1 }, { from: 2097000, to: 2099800, step: 2 }, { from: 4193000, to: 4195800, step: 2 },
			{ from: at + 2800, to: at, step: 2 }, { from: at, to: at + 2800, step: 0 }, { from: NaN, to: at, step: 2 }, { from: `${at}`, to: at + 2800, step: 2 }, {}, undefined]
			.forEach((ask)=>expect(ephemSlices(ask)).toBe(null));
	});
	it('有哪颗缺数(小行星星历有起讫)就不接', ()=>{
		const parts = ephemSlices(FAST);
		expect(joinEphem(parts.map((p)=>fakeBlock(p, (jd, j)=>j === 10 && jd < FAST.from + 900)))).toBe(null);
		expect(joinEphem(parts.map((p)=>fakeBlock(p, (jd, j)=>j === 13 && jd > FAST.to - 1)))).toBe(null);
	});
	it('一截一截地问引擎,截与截之间别的请求排得进来;接不得就改回一口气', async ()=>{
		const calls = [];
		const engine = { call: jest.fn(async (path, args)=>{ calls.push(path === '/planetarium/ephem' ? args.to - args.from : path); return path === '/planetarium/ephem' ? fakeBlock(args) : { ok: 1 }; }) };
		installQuestRoutes(engine);
		const sky = fetchEphemeris(FAST.from, FAST.to, FAST.step);
		await Promise.resolve();
		const other = fetchSkyEvents({ jd: 2461000, lat: 1, lon: 2, days: 400 });
		await other;
		expect(calls.length).toBeLessThan(5);                      // 天象回来时长段还没取完
		expect(await sky).toEqual(fakeBlock(FAST));
		expect(calls.filter((c)=>typeof c === 'number')).toEqual([720, 720, 720, 640]);
		expect(engine.call.mock.calls[0][2]).toMatchObject({ once: true });

		calls.length = 0;
		const lacks = (jd, j)=>j === 11 && jd < FAST.from + 30;
		engine.call.mockImplementation(async (path, args)=>{ calls.push(args.to - args.from); return fakeBlock(args, lacks); });
		expect((await fetchEphemeris(FAST.from, FAST.to, FAST.step)).pos).toBe(fakeBlock(FAST, lacks).pos);
		expect(calls).toEqual([720, 720, 720, 640, 2800]);
	});
	it('放弃了就不再问下一截', async ()=>{
		const ctl = new AbortController();
		const engine = { call: jest.fn((path, args, { signal })=>new Promise((ok, no)=>{
			if(signal.aborted){ no(Object.assign(new Error('aborted'), { name: 'AbortError' })); return; }
			signal.addEventListener('abort', ()=>no(Object.assign(new Error('aborted'), { name: 'AbortError' })));
			if(engine.call.mock.calls.length < 2){ ok(fakeBlock(args)); } else { ctl.abort(); }       // 第二截正取着时放弃
		})) };
		installQuestRoutes(engine);
		await expect(fetchEphemeris(FAST.from, FAST.to, FAST.step, ctl.signal)).rejects.toMatchObject({ name: 'AbortError' });
		expect(engine.call).toHaveBeenCalledTimes(2);
		expect(global.fetch).not.toHaveBeenCalled();
	});
});

describe('桌面版取数的那一处', ()=>{
	it('登记了本机计算就不联网;解开、插值照常;引擎报错原样到界面', async ()=>{
		const engine = { call: jest.fn(async (path, args)=>(path === '/planetarium/ephem' ? fakeBlock(args) : { events: [{ kind: 'season', jd: 1 }] })) };
		installQuestRoutes(engine);
		const block = decodeBlock(await fetchEphemeris(2461000, 2461008, 0.25));
		expect(block.n).toBe(33);
		expect(sampleBlock(block, 2461002.5).bodies.Moon.pos[0]).toBeCloseTo(Math.sin(2461002.5 * 2), 9);
		expect(await fetchSkyEvents({ jd: 2461000, lat: 1, lon: 2, days: 400 })).toEqual({ events: [{ kind: 'season', jd: 1 }] });
		expect(engine.call.mock.calls.map((c)=>c[0])).toEqual(['/planetarium/ephem', '/planetarium/events']);
		expect(global.fetch).not.toHaveBeenCalled();
		engine.call.mockImplementation(async ()=>({ err: 'planetarium.ephem.too_long' }));
		await expect(fetchEphemeris(2461000, 2469000, 1)).rejects.toThrow('planetarium.ephem.too_long');
		expect(lastQuestComputeError()).toMatchObject({ path: '/planetarium/ephem', message: 'planetarium.ephem.too_long' });
	});
	it('没登记(桌面版)照旧发给计算服务', async ()=>{
		global.fetch = jest.fn(async ()=>({ json: async ()=>({ events: [] }) }));
		expect(await fetchSkyEvents({ jd: 1 })).toEqual({ events: [] });
		expect(global.fetch.mock.calls[0][0]).toMatch(/\/planetarium\/events$/);
		expect(global.fetch.mock.calls[0][1]).toMatchObject({ method: 'POST', body: '{"jd":1}' });
	});
	it('浏览器自带的 base64 解法与逐字解的相同', ()=>{
		const raw = fakeBlock({ from: 2461000, to: 2461008, step: 0.25 }), had = Object.getOwnPropertyDescriptor(Uint8Array, 'fromBase64');
		delete Uint8Array.fromBase64;
		const old = decodeBlock(raw);
		Uint8Array.fromBase64 = (t)=>Uint8Array.from(Buffer.from(t, 'base64'));
		const now = decodeBlock(raw);
		if(had){ Object.defineProperty(Uint8Array, 'fromBase64', had); } else { delete Uint8Array.fromBase64; }
		expect(Array.from(now.pos)).toEqual(Array.from(old.pos));
		expect(Array.from(now.nodes.mag)).toEqual(Array.from(old.nodes.mag));
	});
});

// 只看格子、数全是零的一段(播放那几条要走上千帧)
const blank = ({ from, to, step })=>{
	const n = Math.ceil((to - from) / step - 1e-9) + 1, zeros = (k)=>b64(new Array(k).fill(0));
	return { jd0: from, step, n, order: ORDER, pos: 'A'.repeat(n * 960), nodes: { jd0: from, step: (n - 1) * step, n: 2, rot: zeros(18), gst: zeros(2), dt: zeros(2), eps: zeros(2), mag: zeros(30) }, sidereal: [0, 0] };
};

// 每秒 72 帧、取一段要 wait 秒,播 seconds 秒:数一数要了几段、断了几帧
async function play(rate, { wait, seconds, back = 1 }){
	let now = 0, stalled = 0;
	const queue = [], asked = [];
	const store = new EphemerisStore((from, to, step, signal)=>new Promise((ok, no)=>{
		asked.push({ from, to, step });
		const job = { due: now + wait, ok: ()=>ok(blank({ from, to, step })) };
		queue.push(job);
		signal.addEventListener('abort', ()=>{ queue.splice(queue.indexOf(job), 1); no(Object.assign(new Error('aborted'), { name: 'AbortError' })); });
	}));
	let jd = 2461000;
	store.ensure(jd, 0);
	const settle = async ()=>{ queue.filter((q)=>q.due <= now).forEach((q)=>{ queue.splice(queue.indexOf(q), 1); q.ok(); }); for(let i = 0; i < 4; i += 1){ await Promise.resolve(); } };   // eslint-disable-line no-await-in-loop
	now += wait; await settle();
	const dt = 1 / 72, start = asked.length;
	for(let f = 0; f < seconds * 72; f += 1){
		now += dt;
		const next = jd + rate * back * dt;
		store.ensure(next, rate * back);
		if(store.find(next)){ jd = next; } else { stalled += 1; }
		await settle();                                          // eslint-disable-line no-await-in-loop
	}
	return { moved: Math.abs(jd - 2461000), stalled, asked: asked.length - start };
}

describe('播放时续取', ()=>{
	it.each([365, -365, 365.25, 30, -30, 7, 1])('一段总盖得住此刻、点数不过线、来了就够用:每秒 %d 天', (rate)=>{
		const jd = 2461000, p = blockPlan(jd, rate), ahead = rate > 0 ? p.to - jd : jd - p.from, behind = p.to - p.from - ahead;
		expect((p.to - p.from) / p.step).toBeLessThanOrEqual(1400);
		expect(ahead).toBeGreaterThan(Math.min(Math.abs(rate) * 6, 1200) + Math.abs(rate) * 2);
		expect(behind).toBeGreaterThan(0);
	});
	it.each([[365, 1], [365, -1], [30, 1], [30, -1], [7, 1]])('每秒 %d 天、方向 %d:取一段要一秒半也播得下去,不反复重取', async (rate, back)=>{
		const seconds = 20, r = await play(rate, { wait: 1.5, seconds, back });
		expect(r.stalled).toBeLessThanOrEqual(1.6 * 72);         // 只在刚提速时等头一段
		expect(r.moved).toBeGreaterThan(rate * (seconds - 1.7));
		expect(r.asked).toBeLessThanOrEqual(Math.ceil(seconds * rate / 1200) + 3);
	});
	it.each([[7, 1], [7, -1], [30, 1]])('来得快时也不把到手的长段再取几遍:每秒 %d 天、方向 %d', async (rate, back)=>{
		const r = await play(rate, { wait: 0.1, seconds: 20, back });
		expect(r.asked).toBeLessThanOrEqual(3); expect(r.stalled).toBeLessThanOrEqual(10);
	});
	it('从飞快直接慢下来(没停过):只剩粗格子的长段不算数,另取一段细的', ()=>{
		const asks = [], store = new EphemerisStore((from, to, step)=>{ asks.push(step); return new Promise(()=>{}); });
		store.blocks = [decodeBlock(fakeBlock({ from: 2461000, to: 2463800, step: 2 }))];
		store.ensure(2461500, 365); expect(asks).toEqual([]);
		store.ensure(2461500, 1 / 24); expect(asks).toHaveLength(1); expect(asks[0]).toBeLessThanOrEqual(0.25);
	});
	it('取不成(引擎正歇着,当场退回来):隔一小会儿再要一次,不是每一帧;好了接着播', async ()=>{
		let now = 1000, down = true, asked = 0;
		const clock = jest.spyOn(performance, 'now').mockImplementation(()=>now);
		try{
			const store = new EphemerisStore((from, to, step)=>{ asked += 1; return down ? Promise.reject(new Error('resting')) : Promise.resolve(fakeBlock({ from, to, step })); });
			const frames = async (n)=>{ for(let i = 0; i < n; i += 1){ now += 1000 / 72; store.ensure(2461000, 365); await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); } };      // eslint-disable-line no-await-in-loop
			await frames(432); expect(asked).toBeGreaterThanOrEqual(3); expect(asked).toBeLessThanOrEqual(5);      // 六秒
			down = false; await frames(110); expect(store.failed).toBe(null); expect(store.find(2461000)).toBeTruthy();
		}finally{ clock.mockRestore(); }
	});
	it('停着不续取', async ()=>{ expect((await play(0, { wait: 0.1, seconds: 2 })).asked).toBe(0); });
});
