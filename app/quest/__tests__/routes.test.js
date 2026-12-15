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
import { createEngineClient } from '../engine/engineClient';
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
	])('%s → 引擎 %s', async (path, enginePath)=>{
		const engine = fakeEngine({ ok: path });
		installQuestRoutes(engine);
		const res = await post(path, BIRTH);
		expect(engine.calls[0].path).toBe(enginePath);
		expect(res.Result).toEqual({ ok: path });
		expect(dvaFetch).not.toHaveBeenCalled();
	});
	it('登记的就是这四条', ()=>{
		expect(Object.keys(QUEST_ROUTES).sort()).toEqual(['/chart', '/chart3d/state', '/planetarium/state', '/predict/pd3d']);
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
		const [m1, m2] = FakeWorker.last.sent;
		expect(m1).toMatchObject({ type: 'call', path: '/a', body: '{"x":1}' });
		FakeWorker.last.emit({ type: 'result', id: m2.id, ok: true, text: '{"b":2}' });
		FakeWorker.last.emit({ type: 'result', id: m1.id, ok: false, error: 'KeyError: x' });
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
		expect(w2.sent.map((m)=>m.path)).toEqual(['/a', '/b']);
		w2.emit({ type: 'ready', timings: {} });
		w2.sent.forEach((m)=>w2.emit({ type: 'result', id: m.id, ok: true, text: '{"ok":1}' }));
		await expect(p).resolves.toEqual({ ok: 1 });
		await expect(late).resolves.toEqual({ ok: 1 });
	});
	it('无 Worker 的环境给出明确错误', async ()=>{
		const c = createEngineClient({ Worker: null });
		await expect(c.call('/a', {})).rejects.toMatchObject({ code: 'engine.failed' });
	});
});
