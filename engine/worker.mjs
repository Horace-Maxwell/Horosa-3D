// 头显版计算引擎(Web Worker,模块型):Pyodide + 桌面版计算服务源码,全程本机、不联网。
//
// 主线程 → 本线程
//   { type: 'call', id, path, body }   body = 请求体 JSON 文本;path = 计算服务接口路径
//   { type: 'warm', paths: [...] }     空闲时预先 import(不计算)
// 本线程 → 主线程
//   { type: 'stage', stage, ms }       启动进度:runtime / packages / source / ready
//   { type: 'ready', timings, mode }   mode = 起法(snapshot / plain,见 boot.mjs)
//   { type: 'result', id, ok, text?, error?, ms }
//   { type: 'fatal', error, stage }
//
// 目录(相对本文件)见 boot.mjs。
import { loadPyodide } from './pyodide/pyodide.mjs';
import { bootEngine, gunzip } from './boot.mjs';

const base = new URL('./', import.meta.url);
const WASM = 'pyodide/pyodide.asm.wasm';
const t0 = performance.now();
const timings = {};
let stage = 'runtime';
let engine = null;
const queue = [];

function mark(name){
	timings[name] = Math.round(performance.now() - t0);
	self.postMessage({ type: 'stage', stage: name, ms: timings[name] });
}

function errorText(e){
	if(!e){
		return 'unknown error';
	}
	const msg = e.message || `${e}`;
	// Python 异常带整段回溯:只留最后一行(异常类型 + 信息),回溯进控制台
	const lines = msg.trim().split('\n');
	return lines[lines.length - 1] || msg;
}

// 取文件:服务器给的是错误页(404 / 503)也算没取到。gz 由本线程自己解(有的服务器会先替你解开:看头两个字节认)
async function get(name){
	const res = await fetch(new URL(name, base));
	if(!res.ok){
		throw new Error(`${name}: HTTP ${res.status}`);
	}
	return res;
}
async function getPacked(name){
	const raw = await (await get(name)).arrayBuffer();
	const head = new Uint8Array(raw, 0, 2);
	return head[0] === 0x1f && head[1] === 0x8b ? gunzip(raw) : raw;
}

// 快照只在本机已经存着时用:第一次打开时它还没下载,多下几兆换不来时间 —— 那一次逐个导入,快照随离线缓存在后台取
const kept = async (name)=>{ try{ return !!name && !!(await self.caches.match(new URL(name, base).href)); }catch(e){ return false; } };

async function boot(){
	const pack = getPacked('horosa.pack.gz');
	pack.catch(()=>{});   // 在 bootEngine 里等它、报它;这里只为不留「没人接的失败」
	// 运行时已经存着的:一上来就编,不等别的。没存着(第一次打开)就不抢,免得同一个文件下两遍
	const wasm = kept(WASM).then((yes)=>(yes ? WebAssembly.compileStreaming(get(WASM)) : Promise.reject(new Error('没存着'))));
	wasm.catch(()=>{});
	const manifest = await (await get('manifest.json')).json(), image = manifest.snapshot && `${manifest.snapshot}.gz`;
	const started = await bootEngine({
		loadPyodide,
		indexURL: new URL('pyodide/', base).href,
		pack,
		snapshot: await kept(image) ? getPacked(image).then((b)=>new Uint8Array(b)) : null,
		wasm,
		mark: (name)=>{ mark(name); stage = name === 'runtime' ? 'packages' : 'source'; },
		options: { stderr: (s)=>console.debug('[engine]', s) },
		onFallback: (e)=>console.warn('[engine] snapshot not usable, starting the long way', e),
	});
	engine = started.engine;
	stage = 'ready';
	mark('ready');
	self.postMessage({ type: 'ready', timings, version: manifest.version, mode: started.mode });
}

// 逐个导入起的(第一次打开):各接口的模块还没载全,趁空一条一条先载好,头一次换模块就不用等
function warmRest(paths){
	const next = ()=>{
		const p = paths.shift();
		if(!p){ return; }
		try{ engine.warm(p); }catch(e){ console.debug('[engine] warm failed', p, e); }
		setTimeout(next, 200);
	};
	setTimeout(next, 1500);
}

function run(msg){
	if(msg.type === 'warm'){
		(msg.paths || []).forEach((p)=>{
			try{ engine.warm(p); }catch(e){ console.debug('[engine] warm failed', p, e); }
		});
		return;
	}
	if(msg.type !== 'call'){
		return;
	}
	const started = performance.now();
	try{
		const text = engine.call(msg.path, msg.body || '{}');
		self.postMessage({ type: 'result', id: msg.id, ok: true, text, ms: Math.round(performance.now() - started) });
	}catch(e){
		console.debug('[engine] call failed', msg.path, e && e.message);
		if(e && e.pyodide_fatal_error){   // 解释器本身崩了,这个线程再也算不了:由主线程换一个
			self.postMessage({ type: 'fatal', stage, error: errorText(e) });
			return;
		}
		self.postMessage({ type: 'result', id: msg.id, ok: false, error: errorText(e), ms: Math.round(performance.now() - started) });
	}
}

self.onmessage = (ev)=>{
	const msg = ev.data || {};
	if(engine){
		run(msg);
	}else{
		queue.push(msg);
	}
};

boot().then(()=>{
	while(queue.length){
		run(queue.shift());
	}
	warmRest(engine.paths().toJs());
}).catch((e)=>{
	console.error('[engine] boot failed', e);
	self.postMessage({ type: 'fatal', stage, error: errorText(e) });
	// 排队中的调用一律失败返回,别让调用方干等
	while(queue.length){
		const m = queue.shift();
		if(m.type === 'call'){
			self.postMessage({ type: 'result', id: m.id, ok: false });      // 为什么没起来另有一条消息说;这里不写死一种语言
		}
	}
});
