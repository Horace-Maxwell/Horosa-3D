// 头显版接线合同:四条接口经 request() 走本机引擎、不联网;服务层口径(入参整理 / 报错转码 / 后处理)在路上生效;
// 引擎客户端:启动阶段上报、按 id 配对、放弃的请求丢弃结果、启动失败时排队调用一律失败。
jest.mock('dva', ()=>({ fetch: jest.fn(()=>Promise.reject(new Error('network must not be touched'))) }));
jest.mock('../../utils/backendIdentity', ()=>({ renegotiateLocalServerRoot: jest.fn(async ()=>null) }));
jest.mock('../../utils/rsahelper', ()=>({
	encryptRSA: (s)=>s, decryptRSA: (s)=>s, responseCryptoCapability: ()=>null,
	decryptGcmResponse: (s)=>s, RESPONSE_CRYPTO_HEADER: 'X-Resp-Crypto',
}));

import request from '../../utils/request';
import { fetch as dvaFetch } from 'dva';
import { ServerRoot } from '../../utils/constants';
import { resetLocalCompute } from '../../utils/localCompute';
import { installQuestRoutes, QUEST_ROUTES } from '../engine/routes';
import { createEngineClient, RESULT_KEEP } from '../engine/engineClient';
import { PD_WIRE_REV } from '../engine/javaWire';

const BIRTH = { date: '1990/01/01', time: '12:00:00', zone: '+08:00', lat: '39n54', lon: '116e24', gpsLat: 39.9, gpsLon: 116.4 };
const post = (path, body)=>request(`${ServerRoot}${path}`, { body: JSON.stringify(body), silent: true });

let warn;
beforeEach(()=>{
	resetLocalCompute();
	dvaFetch.mockClear();
	warn = jest.spyOn(console, 'warn').mockImplementation(()=>{});
});
afterEach(()=>{
	resetLocalCompute();
	warn.mockRestore();
});

function fakeEngine(reply){
	const calls = [];
	return {
		calls,
		call: jest.fn(async (path, args)=>{
			calls.push({ path, args });
			return typeof reply === 'function' ? reply(path, args) : reply;
		}),
	};
}

describe('四条接口走本机引擎', ()=>{
	it('/chart:入参按服务层整理、经纬度小数不进引擎、结果补回显', async ()=>{
		const engine = fakeEngine({ params: { birth: '1990-01-01 12:00:00' }, chart: { objects: [] } });
		installQuestRoutes(engine);
		const res = await post('/chart', BIRTH);
		expect(dvaFetch).not.toHaveBeenCalled();
		expect(engine.calls[0].path).toBe('/');
		expect(engine.calls[0].args).toMatchObject({ predictive: true, includePrimaryDirection: false, hsys: 0 });
		expect(engine.calls[0].args.gpsLat).toBeUndefined();
		expect(res.Result.params).toMatchObject({ gpsLat: 39.9, gpsLon: 116.4, pdSyncRev: PD_WIRE_REV, showPdBounds: 1 });
	});
	it.each([
		['/chart3d/state', '/chart3d/state'],
		['/planetarium/state', '/planetarium/state'],
		['/predict/pd3d', '/predict/pd3d'],
		['/sky/events', '/sky/events'],
		['/sky/eclipse', '/sky/eclipse'],
		['/sky/path', '/sky/path'],
	])('%s → 引擎 %s', async (path, enginePath)=>{
		const engine = fakeEngine({ ok: path });
		installQuestRoutes(engine);
		const res = await post(path, BIRTH);
		expect(engine.calls[0].path).toBe(enginePath);
		expect(res.Result).toEqual({ ok: path });
		expect(dvaFetch).not.toHaveBeenCalled();
	});
	it('登记的就是桌面版那四条 + 头显版自己的天象预报与行星的路', ()=>{
		expect(Object.keys(QUEST_ROUTES).sort()).toEqual(['/chart', '/chart3d/state', '/planetarium/state', '/predict/pd3d', '/sky/eclipse', '/sky/events', '/sky/path']);
	});
	it('严格模式:未登记接口不联网,当场失败(silent 不弹)', async ()=>{
		installQuestRoutes(fakeEngine({}));
		const res = await post('/india/chart', BIRTH);
		expect(res).toBeUndefined();
		expect(dvaFetch).not.toHaveBeenCalled();
	});
	it('缺必填 → 服务层错误码,不调引擎', async ()=>{
		const engine = fakeEngine({});
		installQuestRoutes(engine);
		const res = await post('/chart', { ...BIRTH, zone: undefined });
		expect(res).toBeUndefined();
		expect(engine.call).not.toHaveBeenCalled();
		expect(warn).toHaveBeenCalled();
	});
	it('计算服务报 err → 与远端失败同口径', async ()=>{
		// request() 对同参请求有缓存:每例用不同的请求体
		installQuestRoutes(fakeEngine({ err: 'param error' }));
		expect(await post('/predict/pd3d', { ...BIRTH, time: '13:00:00' })).toBeUndefined();
	});
	it('卸载后回到桌面版行为(走网络)', async ()=>{
		const off = installQuestRoutes(fakeEngine({}));
		off();
		await post('/chart', { ...BIRTH, time: '14:00:00' });
		expect(dvaFetch).toHaveBeenCalled();
	});
});

class FakeWorker{
	constructor(url, opts){
		FakeWorker.last = this;
		this.url = `${url}`;
		this.opts = opts;
		this.sent = [];
	}
	postMessage(m){ this.sent.push(m); }
	emit(data){ this.onmessage({ data }); }
}

describe('引擎客户端', ()=>{
	const mk = ()=>createEngineClient({ Worker: FakeWorker, baseUrl: './engine/', location: 'https://x.test/app/index.html' });
	it('模块型 Worker、地址相对站点', ()=>{
		mk().start();
		expect(FakeWorker.last.url).toBe('https://x.test/app/engine/worker.mjs');
		expect(FakeWorker.last.opts).toEqual({ type: 'module' });
	});
	it('启动阶段上报 → ready', ()=>{
		const c = mk();
		const seen = [];
		c.subscribe((s)=>seen.push(s.stage));
		c.start();
		FakeWorker.last.emit({ type: 'stage', stage: 'packages', ms: 10 });
		FakeWorker.last.emit({ type: 'ready', timings: { ready: 30 }, version: '0.1.0' });
		expect(seen).toEqual(['idle', 'starting', 'packages', 'ready']);
		expect(c.getState()).toMatchObject({ ready: true, version: '0.1.0' });
	});
	it('按 id 配对结果;请求体以 JSON 文本下发', async ()=>{
		const c = mk();
		const p1 = c.call('/a', { x: 1 });
		const p2 = c.call('/b', { y: 2 });
		const { sent } = FakeWorker.last;
		expect(sent).toHaveLength(1);          // 一次只交给引擎一件
		expect(sent[0]).toMatchObject({ type: 'call', path: '/a', body: '{"x":1}' });
		FakeWorker.last.emit({ type: 'result', id: sent[0].id, ok: false, error: 'KeyError: x' });
		expect(sent.map((m)=>m.path)).toEqual(['/a', '/b']);
		FakeWorker.last.emit({ type: 'result', id: sent[1].id, ok: true, text: '{"b":2}' });
		await expect(p2).resolves.toEqual({ b: 2 });
		await expect(p1).rejects.toMatchObject({ message: 'KeyError: x', code: 'engine.call_failed' });
	});
	it('放弃的请求:立即 AbortError,迟到的结果丢弃', async ()=>{
		const c = mk();
		const ctl = new AbortController();
		const p = c.call('/a', {}, { signal: ctl.signal });
		ctl.abort();
		await expect(p).rejects.toMatchObject({ name: 'AbortError' });
		expect(()=>FakeWorker.last.emit({ type: 'result', id: FakeWorker.last.sent[0].id, ok: true, text: '{}' })).not.toThrow();
	});
	it('启动失败:排队中的与之后的调用一律失败', async ()=>{
		const c = createEngineClient({ Worker: FakeWorker, baseUrl: './engine/', location: 'https://x.test/app/index.html', retryMs: [] });
		const p = c.call('/a', {});
		FakeWorker.last.emit({ type: 'fatal', stage: 'packages', error: 'wheel 404' });
		await expect(p).rejects.toMatchObject({ code: 'engine.failed' });
		await expect(c.call('/b', {})).rejects.toMatchObject({ message: 'wheel 404' });
		expect(c.getState()).toMatchObject({ stage: 'failed', error: 'wheel 404' });
	});
	it('下载断了没起来:隔一会儿重来,排着的调用补发;都不行才报失败', async ()=>{
		const waits = [];
		const c = createEngineClient({ Worker: FakeWorker, baseUrl: './engine/', location: 'https://x.test/app/index.html', retryMs: [2000, 5000], setTimer: (f, ms)=>waits.push({ f, ms }) });
		const p = c.call('/a', { x: 1 });
		const w1 = FakeWorker.last;
		w1.terminate = jest.fn();
		w1.emit({ type: 'fatal', error: 'Failed to fetch' });
		expect(w1.terminate).toHaveBeenCalled();
		expect(c.getState().error).toBe(null);
		const late = c.call('/b', {});          // 重来之前又来的调用也排着
		expect(FakeWorker.last).toBe(w1);       // 没到时候不提前重来
		waits.shift().f();
		const w2 = FakeWorker.last;
		expect(w2).not.toBe(w1);
		w2.emit({ type: 'ready', timings: {} });
		for(let i = 0; i < 2; i += 1){ w2.emit({ type: 'result', id: w2.sent[i].id, ok: true, text: '{"ok":1}' }); }
		expect(w2.sent.map((m)=>m.path)).toEqual(['/a', '/b']);
		await expect(p).resolves.toEqual({ ok: 1 });
		await expect(late).resolves.toEqual({ ok: 1 });
	});
	it('同一个请求只算一次:正在算的共用、算过的直接给;每人拿到的是各自一份', async ()=>{
		const c = mk();
		const p1 = c.call('/a', { x: 1 });
		const p2 = c.call('/a', { x: 1 });
		const { sent } = FakeWorker.last;
		FakeWorker.last.emit({ type: 'result', id: sent[0].id, ok: true, text: '{"v":{"n":1}}' });
		const [a, b] = await Promise.all([p1, p2]);
		a.v.n = 99;                              // 拿到的人会往里写东西
		expect(b).toEqual({ v: { n: 1 } });
		expect(await c.call('/a', { x: 1 })).toEqual({ v: { n: 1 } });
		expect(sent).toHaveLength(1);
		c.call('/a', { x: 2 });
		expect(sent).toHaveLength(2);
	});
	it('算失败的不留:再问一次会重算', async ()=>{
		const c = mk();
		const p = c.call('/a', {});
		const { sent } = FakeWorker.last;
		FakeWorker.last.emit({ type: 'result', id: sent[0].id, ok: false, error: 'boom' });
		await expect(p).rejects.toMatchObject({ code: 'engine.call_failed' });
		c.call('/a', {});
		expect(sent).toHaveLength(2);
	});
	it('留着的结果有上限:份数满了先扔最久没用的', async ()=>{
		const c = mk();
		const { sent } = c.start() && FakeWorker.last;
		const ask = async (n)=>{
			const p = c.call('/a', { n });
			const m = sent[sent.length - 1];
			if(JSON.parse(m.body).n === n){ FakeWorker.last.emit({ type: 'result', id: m.id, ok: true, text: `{"n":${n}}` }); }
			return p;
		};
		for(let n = 0; n < RESULT_KEEP; n += 1){ await ask(n); }
		await ask(0);                            // 刚用过
		expect(sent).toHaveLength(RESULT_KEEP);
		await ask(RESULT_KEEP);                  // 挤掉的是 1,不是 0
		await ask(0);
		expect(sent).toHaveLength(RESULT_KEEP + 1);
		await ask(1);
		expect(sent).toHaveLength(RESULT_KEEP + 2);
	});
	it('还没轮到就放弃的不交给引擎;有别人还在等同一个就照算', async ()=>{
		const c = mk();
		c.call('/busy', {});
		const ctl = new AbortController();
		const dropped = c.call('/drop', {}, { signal: ctl.signal });
		const shared = c.call('/share', {}, { signal: ctl.signal });
		const other = c.call('/share', {});
		ctl.abort();
		await expect(dropped).rejects.toMatchObject({ name: 'AbortError' });
		await expect(shared).rejects.toMatchObject({ name: 'AbortError' });
		const { sent } = FakeWorker.last;
		FakeWorker.last.emit({ type: 'result', id: sent[0].id, ok: true, text: '{}' });
		expect(sent.map((m)=>m.path)).toEqual(['/busy', '/share']);
		FakeWorker.last.emit({ type: 'result', id: sent[1].id, ok: true, text: '{"s":1}' });
		await expect(other).resolves.toEqual({ s: 1 });
	});
	it('认领启动脚本提前起好的线程:先报的消息补听,不另起;它要是没起来就照常重来', ()=>{
		const early = { worker: new FakeWorker('early'), messages: [{ type: 'stage', stage: 'runtime', ms: 5 }, { type: 'ready', timings: {}, version: '9' }], error: null, taken: false };
		const c = createEngineClient({ Worker: FakeWorker, location: 'https://x.test/', early });
		c.start();
		expect(FakeWorker.last).toBe(early.worker);
		expect(c.getState()).toMatchObject({ ready: true, version: '9' });
		c.call('/a', {});
		expect(early.worker.sent.map((m)=>m.path)).toEqual(['/a']);

		const waits = [];
		const bad = { worker: Object.assign(new FakeWorker('bad'), { terminate: jest.fn() }), messages: [{ type: 'fatal', error: 'Failed to fetch' }], error: null, taken: false };
		const d = createEngineClient({ Worker: FakeWorker, location: 'https://x.test/', early: bad, retryMs: [1], setTimer: (f)=>waits.push(f) });
		const p = d.call('/a', {});
		expect(bad.worker.terminate).toHaveBeenCalled();
		waits.shift()();
		expect(FakeWorker.last).not.toBe(bad.worker);
		expect(FakeWorker.last.url).toBe('https://x.test/engine/worker.mjs');
		FakeWorker.last.emit({ type: 'result', id: FakeWorker.last.sent[0].id, ok: true, text: '{"ok":1}' });
		return expect(p).resolves.toEqual({ ok: 1 });
	});
	it('用着用着崩了:正在算的那件失败,换个线程,排着的补发;界面仍是就绪', async ()=>{
		const c = createEngineClient({ Worker: FakeWorker, location: 'https://x.test/', retryMs: [2000, 5000], setTimer: (f)=>f() });
		c.start();
		const w1 = FakeWorker.last;
		w1.terminate = jest.fn();
		w1.emit({ type: 'ready', timings: {} });
		const seen = [];
		c.subscribe((s)=>seen.push(s.ready));
		const a = c.call('/a', {});
		const b = c.call('/b', {});
		w1.emit({ type: 'fatal', error: 'memory access out of bounds' });
		await expect(a).rejects.toMatchObject({ code: 'engine.crashed' });
		const w2 = FakeWorker.last;
		expect(w1.terminate).toHaveBeenCalled();
		expect(w2).not.toBe(w1);
		expect(w2.sent.map((m)=>m.path)).toEqual(['/b']);
		w2.emit({ type: 'stage', stage: 'runtime', ms: 1 });
		w2.emit({ type: 'result', id: w2.sent[0].id, ok: true, text: '{"b":1}' });
		await expect(b).resolves.toEqual({ b: 1 });
		expect(seen.every(Boolean)).toBe(true);
		expect(c.getState()).toMatchObject({ stage: 'ready', error: null });
	});
	it('无 Worker 的环境给出明确错误', async ()=>{
		const c = createEngineClient({ Worker: null });
		await expect(c.call('/a', {})).rejects.toMatchObject({ code: 'engine.failed' });
	});
});

test('排盘没成时不去敲服务地址(线上那是外部域名;头显版承诺不联网)', ()=>{
	const { showChartServiceError } = require('../../models/astro/chartFlow');   // eslint-disable-line global-require
	const before = global.fetch;
	global.fetch = jest.fn(()=>Promise.resolve({ ok: true }));
	const off = installQuestRoutes({ call: jest.fn() }, { holdCharts: true });
	showChartServiceError();
	expect(global.fetch).not.toHaveBeenCalled();
	off();
	global.fetch = before;
});
