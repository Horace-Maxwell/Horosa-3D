// 起计算引擎:头显里的 worker.mjs、构建时的 precompile.mjs、验收的 verify/run_wasm.mjs 共用这一份,
// 验收跑的就是头显上走的那条路。
//
// 两条路,结果逐字节相同(verify_engine.sh 两条都跑):
//   · 快照:把「解释器起好 + 计算模块全部导入完」那一刻的内存直接铺回来(precompile.mjs 生成)。
//     星历库是原生扩展,进不了快照:快照里是占位模块,铺回来后接上真的(py/swe_late.py)。
//   · 普通:起解释器、逐个导入(没有快照、快照与运行时对不上、铺的时候出错都走这条)。
//
// 引擎目录:pyodide/ 运行时(标准库已编成字节码)· horosa.pack.gz 源码字节码 + 纯 Python 依赖 + 星历库 + 数据 · snapshot-*.bin.gz

export const PY_ENV = { HOROSA_DESKTOP_MONGO_OPTIONAL: '1', HOME: '/home/pyodide' };
const ROOT = '/horosa';
const SETUP = `
import sys, os, importlib
for _p in ('/horosa/site', '/horosa/flatlib-ctrad2', '/horosa/astropy', '/horosa/engine'):
    if _p not in sys.path: sys.path.insert(0, _p)
os.chdir('/horosa/astropy')
importlib.invalidate_caches()
`;

// 解 gzip:浏览器与 Node 都有的 DecompressionStream(原生实现,不占脚本)
export async function gunzip(data){
	return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

// 包 = 4 字节索引长度(小端)+ 索引 JSON [[路径, 起点, 长度]…] + 各文件内容首尾相接
export function unpack(FS, buffer){
	const all = new Uint8Array(buffer);
	const indexLen = new DataView(buffer).getUint32(0, true);
	const index = JSON.parse(new TextDecoder().decode(all.subarray(4, 4 + indexLen)));
	const body = 4 + indexLen;
	const made = new Set();
	index.forEach(([name, at, len])=>{
		const full = `${ROOT}/${name}`;
		const dir = full.slice(0, full.lastIndexOf('/'));
		if(!made.has(dir)){ FS.mkdirTree(dir); made.add(dir); }
		// canOwn:文件内容直接指到这块内存,不再抄一份
		FS.writeFile(full, all.subarray(body + at, body + at + len), { canOwn: true });
	});
	return index.length;
}

// 运行时(九兆多的 wasm)先编好再用:pyodide.mjs 自己是取一段编一段、编完才接着往下走,先编的话与取快照、取脚本同时进行。
// 它只认 WebAssembly.instantiateStreaming 这一个入口:换掉它,只管接下来这一次,用完、没用上都换回去
export function handOver(wasm){
	const real = WebAssembly.instantiateStreaming;
	if(!wasm || typeof real !== 'function'){ return ()=>{}; }
	const back = ()=>{ if(WebAssembly.instantiateStreaming === mine){ WebAssembly.instantiateStreaming = real; } };
	async function mine(source, imports){
		back();
		let module;
		try{ module = await wasm; }catch(e){ return real.call(WebAssembly, source, imports); }      // 先编的那份没成:照它原来的办法
		Promise.resolve(source).then((r)=>r && r.body && r.body.cancel()).catch(()=>{});      // 它自己另取的那份用不着了
		return { module, instance: await WebAssembly.instantiate(module, imports) };
	}
	WebAssembly.instantiateStreaming = mine;
	return back;
}

/**
 * @param o.loadPyodide  pyodide.mjs 的 loadPyodide
 * @param o.indexURL     运行时目录
 * @param o.pack         horosa.pack 的内容(已解压)的 Promise
 * @param o.snapshot     快照内容(已解压),或它的 Promise;没有快照给 null(别给「结果是空的 Promise」:运行时一边等它一边先起,拿到空的就起坏了,只能从头再来)
 * @param o.wasm         先编好的运行时(WebAssembly.Module 的 Promise),可不给
 * @param o.mark(stage)  进度:runtime / packages / source
 */
export async function bootEngine({ loadPyodide, indexURL, pack, snapshot = null, wasm = null, mark = ()=>{}, options = {}, onFallback = ()=>{} }){
	const base = { indexURL, env: { ...PY_ENV }, stdout: ()=>{}, ...options };
	if(snapshot){
		// 不等快照到手就让运行时先起:取脚本、编 wasm 与取快照、解快照同时进行
		const image = Promise.resolve(snapshot).then((x)=>{ if(!x || !x.length){ throw new Error('快照没取到'); } return x; });
		image.catch(()=>{});
		const back = handOver(wasm);
		try{
			const py = await loadPyodide({ ...base, _loadSnapshot: image });
			mark('runtime');
			unpack(py.FS, await pack);
			mark('packages');
			py.runPython(`${SETUP}\nimport swe_late\nswe_late.thaw()`);
			const engine = py.pyimport('horosa_engine');
			mark('source');
			return { py, engine, mode: 'snapshot' };
		}catch(e){
			onFallback(e);   // 铺不回来:照普通办法起,慢一点但一定能用
		}finally{
			back();
		}
	}
	const py = await loadPyodide(base);
	mark('runtime');
	unpack(py.FS, await pack);
	mark('packages');
	py.runPython(SETUP);
	const engine = py.pyimport('horosa_engine');
	mark('source');
	return { py, engine, mode: 'plain' };
}
