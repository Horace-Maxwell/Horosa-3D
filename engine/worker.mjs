// 头显版计算引擎(Web Worker,模块型):Pyodide + 桌面版计算服务源码,全程本机、不联网。
//
// 主线程 → 本线程
//   { type: 'call', id, path, body }   body = 请求体 JSON 文本;path = 计算服务接口路径
//   { type: 'warm', paths: [...] }     空闲时预先 import(不计算)
// 本线程 → 主线程
//   { type: 'stage', stage, ms }       启动进度:runtime / packages / source / ready
//   { type: 'ready', timings }
//   { type: 'result', id, ok, text?, error?, ms }
//   { type: 'fatal', error, stage }
//
// 目录(相对本文件):pyodide/ 运行时、wheels/ 依赖、horosa.zip 源码与数据、manifest.json 清单。
import { loadPyodide } from './pyodide/pyodide.mjs';

const base = new URL('./', import.meta.url);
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

// 取文件:服务器给的是错误页(404 / 503)也算没取到
async function get(name){
	const res = await fetch(new URL(name, base));
	if(!res.ok){
		throw new Error(`${name}: HTTP ${res.status}`);
	}
	return res;
}

async function boot(){
	const manifest = await (await get('manifest.json')).json();
	const py = await loadPyodide({
		indexURL: new URL('pyodide/', base).href,
		env: { HOROSA_DESKTOP_MONGO_OPTIONAL: '1', HOME: '/home/pyodide' },
		stdout: () => {},
		stderr: (s) => console.debug('[engine]', s),
	});
	mark('runtime');
	stage = 'packages';
	// 某个依赖包没下载下来时 loadPackage 只报一声、不抛错:数一数,少了就算没起来(由主线程重来),不带着缺件往下走
	const failed = [];
	await py.loadPackage(manifest.wheels.map((w)=>new URL(`wheels/${w}`, base).href), { messageCallback: () => {}, errorCallback: (m)=>failed.push(`${m}`) });
	if(Object.keys(py.loadedPackages).length < manifest.wheels.length){
		throw new Error(failed[0] || '依赖没有下载完整');
	}
	mark('packages');
	stage = 'source';
	const zip = await (await get(manifest.source)).arrayBuffer();
	py.unpackArchive(zip, 'zip', { extractDir: '/horosa' });
	py.runPython(`
import sys, os
sys.path[:0] = ['/horosa/engine', '/horosa/astropy', '/horosa/flatlib-ctrad2']
os.chdir('/horosa/astropy')
`);
	engine = py.pyimport('horosa_engine');
	mark('source');
	stage = 'ready';
	mark('ready');
	self.postMessage({ type: 'ready', timings, version: manifest.version });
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
}).catch((e)=>{
	console.error('[engine] boot failed', e);
	self.postMessage({ type: 'fatal', stage, error: errorText(e) });
	// 排队中的调用一律失败返回,别让调用方干等
	while(queue.length){
		const m = queue.shift();
		if(m.type === 'call'){
			self.postMessage({ type: 'result', id: m.id, ok: false, error: '计算引擎没能启动' });
		}
	}
});
