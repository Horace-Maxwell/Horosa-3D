// 头显版计算引擎的主线程客户端:起 Worker、跟踪启动阶段、按 id 收发调用。
// 引擎是单线程 Python:调用依次执行;被调用方放弃(abort)的请求结果到了不再交付。
// 一次只交给引擎一件:还没轮到就被放弃的(拖时间时一连串请求只有最后一个有用)直接划掉,不让引擎白算。
// 同一个请求(接口 + 请求体一字不差)只算一次:正在算的共用那一发,算过的最近几份直接给(计算只由请求体决定)。
// 要的人自己会留着、又大又不会再问第二遍的(播放时的星历)带 once:算完就给,不占这里的位置。
// 让路:头显里有存货、第一片天空用不着引擎时(site/xr-boot.js 的 boot.hold),引擎先不起 —— 它一起就占住处理器一秒多,画面跟着慢。
// 天空出来以后由应用放行(release);有人要算新东西当场放行;最晚打开后 HOLD_MS 也放行。
import { L, onLangChange } from '../questI18n';

// 首次打开要下载几十兆,头显无线网一时断开很常见:没起来就隔一会儿重来(下好的部分浏览器有缓存),都不行才报失败
export const ENGINE_RETRY_MS = [2000, 5000];
// 用着用着崩了、连着几次也没换成:歇这么久,之后谁再来要东西就从头再起一轮
export const ENGINE_REST_MS = 30000;

// 让路最多让到打开后这么久;这几样是天空出来以后才补上去的(宫头),排着队等,不为它们提前叫起引擎
export const HOLD_MS = 4000;
const PATIENT = ['/planetarium/cusps'];

// 留着的结果:最多这么多份、这么多字符
export const RESULT_KEEP = 24;
export const RESULT_KEEP_CHARS = 24e6;

// 引擎没说原因时用的几句话(引擎自己报的原因照原样交出去)。启动失败的那句界面一直显示着,换语言要跟着换:存的是取字的函数
const SAYS = {
	files: ()=>L('引擎的文件没能载入', 'The engine files couldn’t be loaded'),
	thread: ()=>L('计算引擎线程出错', 'The calculation engine stopped unexpectedly'),
	boot: ()=>L('计算引擎没能启动', 'The calculation engine didn’t start'),
	none: ()=>L('这个浏览器不支持后台计算', 'This browser can’t run the calculation engine'),
	json: ()=>L('计算结果读不出来', 'The result couldn’t be read'),
	call: ()=>L('计算失败', 'The calculation failed'),
};
const said = (m)=>(typeof m === 'function' ? m() : m);

const STAGES = ['starting', 'runtime', 'packages', 'source', 'ready'];

function aborted(){
	const err = new Error('aborted');
	err.name = 'AbortError';
	return err;
}

const bootScript = ()=>(typeof window !== 'undefined' && window.HorosaXrBoot) || null;
const earlyEngine = ()=>(bootScript() || {}).engine || null;
const sinceOpen = ()=>(typeof performance !== 'undefined' && performance.now ? performance.now() : 0);

export function createEngineClient(options = {}){
	const baseUrl = options.baseUrl || './engine/';
	const WorkerCtor = 'Worker' in options ? options.Worker : (typeof Worker !== 'undefined' ? Worker : null);
	const listeners = new Set();
	const pending = new Map();   // id → { msg, key, once, waiters: [{ resolve, reject }] }
	const inflight = new Map();  // 请求 → id
	const results = new Map();   // 请求 → 结果文本(新的在后)
	let kept = 0;
	let running = null;          // 正在引擎里算的那一件
	const retryMs = options.retryMs || ENGINE_RETRY_MS;
	const setTimer = options.setTimer || ((f, ms)=>setTimeout(f, ms));
	const now = options.now || Date.now;
	let seq = 0;
	let worker = null;
	let tries = 0;
	let restarting = false;
	let up = false;              // 眼下这个线程起好了没有
	let rest = null;             // 歇着:{ until, message }
	let held = options.hold !== undefined ? !!options.hold : !!(bootScript() || {}).hold;      // 让着路:先不起
	let wanted = false;          // 让路期间有人叫过起
	const state = { stage: 'idle', ready: false, error: null, timings: {}, version: null, startedAt: 0 };

	const snapshot = ()=>({ ...state, error: said(state.error), timings: { ...state.timings } });
	function emit(){
		const snap = snapshot();
		listeners.forEach((fn)=>{
			try{ fn(snap); }catch(e){ console.error('[engine] listener failed', e); }
		});
	}

	onLangChange(()=>{ if(typeof state.error === 'function'){ emit(); } });

	function failAll(message){
		pending.forEach((p)=>p.waiters.forEach((w)=>w.reject(Object.assign(new Error(said(message)), { code: 'engine.failed' }))));
		pending.clear();
		inflight.clear();
	}

	// 引擎闲着就把排在最前的一件交给它
	function pump(){
		if(!worker || running !== null){ return; }
		const next = pending.entries().next();
		if(next.done){ return; }
		running = next.value[0];
		worker.postMessage(next.value[1].msg);
	}

	function keep(key, text){
		results.set(key, text);
		kept += text.length;
		results.forEach((t, k)=>{
			if(k !== key && (results.size > RESULT_KEEP || kept > RESULT_KEEP_CHARS)){ results.delete(k); kept -= t.length; }
		});
	}

	// 结果文本 → 对象:每个等的人各解一份(拿到的人会往里写东西,不能共用一个对象)
	function settle(waiters, text){
		waiters.forEach((w)=>{
			let value;
			try{
				value = JSON.parse(text);
			}catch(e){
				w.reject(Object.assign(new Error(SAYS.json()), { code: 'engine.bad_json' }));
				return;
			}
			w.resolve(value);
		});
	}

	function onMessage(ev){
		const msg = ev.data || {};
		if(msg.type === 'stage'){
			if(state.ready){ return; }
			state.stage = msg.stage;
			state.timings[msg.stage] = msg.ms;
			emit();
			return;
		}
		if(msg.type === 'ready'){
			up = true;
			state.ready = true;
			state.stage = 'ready';
			state.version = msg.version || null;
			state.timings = { ...state.timings, ...(msg.timings || {}) };
			emit();
			return;
		}
		if(msg.type === 'fatal'){
			bootFailed(msg.error || SAYS.boot);
			return;
		}
		if(msg.type === 'result'){
			if(running === msg.id){ running = null; }
			const p = pending.get(msg.id);
			if(!p){
				pump();
				return;
			}
			pending.delete(msg.id);
			inflight.delete(p.key);
			if(msg.ok){
				tries = 0;
				if(!p.once){ keep(p.key, msg.text); }
				settle(p.waiters, msg.text);
			}else{
				p.waiters.forEach((w)=>w.reject(Object.assign(new Error(msg.error || SAYS.call()), { code: 'engine.call_failed' })));
			}
			pump();
		}
	}

	function dropWorker(){
		const old = worker;
		worker = null;
		running = null;
		up = false;
		if(old){
			old.onmessage = null;
			old.onerror = null;
			if(typeof old.terminate === 'function'){ old.terminate(); }
		}
	}

	// 没起来、或用着用着崩了(内存不够之类):换一个新线程。崩的时候正在算的那一件多半就是起因,只让它失败;其余的补发。
	// 还没起好就没了的,手上那件没有算过,不怪它
	function bootFailed(message){
		if(tries < retryMs.length){
			const crashed = up;
			const culprit = crashed && running !== null ? pending.get(running) : null;
			if(culprit){
				pending.delete(running);
				inflight.delete(culprit.key);
				culprit.waiters.forEach((w)=>w.reject(Object.assign(new Error(said(message)), { code: 'engine.crashed' })));
			}
			dropWorker();
			restarting = true;
			setTimer(()=>{ restarting = false; start(); }, crashed ? 0 : retryMs[tries]);
			tries += 1;
			return;
		}
		if(state.ready){      // 界面已经在用:不判它死。歇着的时候要什么都当场失败,过后再来要就重新起
			dropWorker();
			rest = { until: now() + ENGINE_REST_MS, message };
			failAll(message);
			return;
		}
		state.error = message;
		state.stage = 'failed';
		emit();
		failAll(state.error);
	}

	function onWorkerError(ev){
		bootFailed((ev && ev.message) || (up ? SAYS.thread : SAYS.files));
	}

	// 放行(ms 之后;不给 = 现在)
	function release(ms = 0){
		if(!held){ return; }
		if(ms > 0){ setTimer(()=>release(), ms); return; }
		held = false;
		if(wanted || pending.size){ start(); }
	}
	if(held){ setTimer(()=>release(), Math.max(0, HOLD_MS - sinceOpen())); }

	function start(){
		if(held){
			wanted = true;
			return api;
		}
		if(worker || restarting || (rest && now() < rest.until)){
			return api;
		}
		if(rest){
			rest = null;
			tries = 0;
		}
		if(!WorkerCtor){
			state.error = SAYS.none;
			state.stage = 'failed';
			emit();
			return api;
		}
		if(!state.ready){   // 用着用着换线程的不算重新启动:界面照旧,结果晚一点到
			state.startedAt = Date.now();
			state.stage = 'starting';   // 之后 Worker 上报的每个 stage 都是「已完成」的阶段
			emit();
		}
		// 启动脚本一解析到网页就把引擎线程起好了(见 site/xr-boot.js):接过来用,它先报的消息补听一遍。只接一次,重来时另起
		const early = options.early !== undefined ? options.early : earlyEngine();
		if(early && !early.taken){
			early.taken = true;
			worker = early.worker;
			worker.onmessage = onMessage;
			worker.onerror = onWorkerError;
			early.messages.splice(0).forEach((data)=>{ if(worker === early.worker){ onMessage({ data }); } });
			if(early.error && worker === early.worker){ onWorkerError(early.error); }
			pump();
			return api;
		}
		try{
			worker = new WorkerCtor(new URL('worker.mjs', new URL(baseUrl, options.location || globalThis.location.href)), { type: 'module' });
		}catch(e){
			state.error = (e && e.message) || SAYS.boot;
			state.stage = 'failed';
			emit();
			return api;
		}
		worker.onmessage = onMessage;
		worker.onerror = onWorkerError;
		pump();   // 重来之前排着的调用从头补发给新的线程
		return api;
	}

	function call(path, body, { signal, once = false } = {}){
		if(state.error){
			return Promise.reject(Object.assign(new Error(said(state.error)), { code: 'engine.failed' }));
		}
		if(!PATIENT.includes(path)){ release(); }
		start();
		if(state.error || (!worker && !restarting && !held)){
			return Promise.reject(Object.assign(new Error(said(state.error || (rest && rest.message) || SAYS.boot)), { code: 'engine.failed' }));
		}
		const text = JSON.stringify(body || {});
		const key = `${path}\n${text}`;
		return new Promise((resolve, reject)=>{
			if(signal && signal.aborted){
				reject(aborted());
				return;
			}
			const waiter = { resolve, reject };
			if(results.has(key)){
				const hit = results.get(key);
				results.delete(key);
				results.set(key, hit);   // 刚用过的往后排,最后才扔
				settle([waiter], hit);
				return;
			}
			let id = inflight.get(key);
			if(id === undefined){
				id = ++seq;
				const msg = { type: 'call', id, path, body: text };
				pending.set(id, { msg, key, once, waiters: [waiter] });
				inflight.set(key, id);
				pump();
			}else{
				pending.get(id).waiters.push(waiter);
				pending.get(id).once = pending.get(id).once && once;
			}
			if(signal){
				signal.addEventListener('abort', ()=>{
					const p = pending.get(id);
					const at = p ? p.waiters.indexOf(waiter) : -1;
					if(at < 0){ return; }
					p.waiters.splice(at, 1);
					reject(aborted());
					// 没人等了:还没交给引擎的划掉;已经在算的撤不回来,让它算完、结果留着,回头再问就有
					if(!p.waiters.length && running !== id){ pending.delete(id); inflight.delete(key); }
				}, { once: true });
			}
		});
	}

	function warm(paths){
		start();
		if(worker){
			worker.postMessage({ type: 'warm', paths });
		}
	}

	function subscribe(fn){
		listeners.add(fn);
		fn(snapshot());
		return ()=>listeners.delete(fn);
	}

	const api = { start, release, call, warm, subscribe, getState: snapshot, STAGES };
	return api;
}

let shared = null;
export function getEngine(options){
	if(!shared){
		shared = createEngineClient(options);
	}
	return shared;
}

// 仅测试用
export function __resetEngineForTest(){
	shared = null;
}
