// 头显版计算引擎的主线程客户端:起 Worker、跟踪启动阶段、按 id 收发调用。
// 引擎是单线程 Python:调用在 Worker 里排队依次执行;被调用方放弃(abort)的请求结果到了直接丢弃。

// 首次打开要下载几十兆,头显无线网一时断开很常见:没起来就隔一会儿重来(下好的部分浏览器有缓存),都不行才报失败
export const ENGINE_RETRY_MS = [2000, 5000];

const STAGES = ['starting', 'runtime', 'packages', 'source', 'ready'];

export function createEngineClient(options = {}){
	const baseUrl = options.baseUrl || './engine/';
	const WorkerCtor = 'Worker' in options ? options.Worker : (typeof Worker !== 'undefined' ? Worker : null);
	const listeners = new Set();
	const pending = new Map();
	const retryMs = options.retryMs || ENGINE_RETRY_MS;
	const setTimer = options.setTimer || ((f, ms)=>setTimeout(f, ms));
	let seq = 0;
	let worker = null;
	let tries = 0;
	let restarting = false;
	const state = { stage: 'idle', ready: false, error: null, timings: {}, version: null, startedAt: 0 };

	function emit(){
		const snap = { ...state, timings: { ...state.timings } };
		listeners.forEach((fn)=>{
			try{ fn(snap); }catch(e){ console.error('[engine] listener failed', e); }
		});
	}

	function failAll(message){
		pending.forEach((p)=>p.reject(Object.assign(new Error(message), { code: 'engine.failed' })));
		pending.clear();
	}

	function onMessage(ev){
		const msg = ev.data || {};
		if(msg.type === 'stage'){
			state.stage = msg.stage;
			state.timings[msg.stage] = msg.ms;
			emit();
			return;
		}
		if(msg.type === 'ready'){
			state.ready = true;
			state.stage = 'ready';
			state.version = msg.version || null;
			state.timings = { ...state.timings, ...(msg.timings || {}) };
			emit();
			return;
		}
		if(msg.type === 'fatal'){
			bootFailed(msg.error || '计算引擎没能启动');
			return;
		}
		if(msg.type === 'result'){
			const p = pending.get(msg.id);
			if(!p){
				return;
			}
			pending.delete(msg.id);
			if(msg.ok){
				try{
					p.resolve(JSON.parse(msg.text));
				}catch(e){
					p.reject(Object.assign(new Error('计算结果无法解析'), { code: 'engine.bad_json' }));
				}
			}else{
				p.reject(Object.assign(new Error(msg.error || '计算失败'), { code: 'engine.call_failed' }));
			}
		}
	}

	function bootFailed(message){
		if(!state.ready && tries < retryMs.length){
			const old = worker;
			worker = null;
			restarting = true;
			if(old){
				old.onmessage = null;
				old.onerror = null;
				if(typeof old.terminate === 'function'){ old.terminate(); }
			}
			setTimer(()=>{ restarting = false; start(); }, retryMs[tries]);
			tries += 1;
			return;
		}
		state.error = message;
		state.stage = 'failed';
		emit();
		failAll(state.error);
	}

	function start(){
		if(worker || restarting){
			return api;
		}
		if(!WorkerCtor){
			state.error = '当前浏览器不支持后台计算线程';
			state.stage = 'failed';
			emit();
			return api;
		}
		state.startedAt = Date.now();
		state.stage = 'starting';   // 之后 Worker 上报的每个 stage 都是「已完成」的阶段
		emit();
		try{
			worker = new WorkerCtor(new URL('worker.mjs', new URL(baseUrl, options.location || globalThis.location.href)), { type: 'module' });
		}catch(e){
			state.error = `计算引擎没能启动:${e && e.message}`;
			state.stage = 'failed';
			emit();
			return api;
		}
		worker.onmessage = onMessage;
		worker.onerror = (ev)=>{
			bootFailed((ev && ev.message) || '计算引擎线程出错');
		};
		pending.forEach((p)=>worker.postMessage(p.msg));   // 重来之前排着的调用补发给新的线程
		return api;
	}

	function call(path, body, { signal } = {}){
		if(state.error){
			return Promise.reject(Object.assign(new Error(state.error), { code: 'engine.failed' }));
		}
		start();
		if(state.error || (!worker && !restarting)){
			return Promise.reject(Object.assign(new Error(state.error || '计算引擎没能启动'), { code: 'engine.failed' }));
		}
		const id = ++seq;
		return new Promise((resolve, reject)=>{
			const msg = { type: 'call', id, path, body: JSON.stringify(body || {}) };
			pending.set(id, { resolve, reject, msg });
			if(signal){
				const onAbort = ()=>{
					if(pending.delete(id)){
						const err = new Error('aborted');
						err.name = 'AbortError';
						reject(err);
					}
				};
				if(signal.aborted){
					onAbort();
					return;
				}
				signal.addEventListener('abort', onAbort, { once: true });
			}
			if(worker){ worker.postMessage(msg); }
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
		fn({ ...state, timings: { ...state.timings } });
		return ()=>listeners.delete(fn);
	}

	const api = { start, call, warm, subscribe, getState: ()=>({ ...state }), STAGES };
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
