// 构建时用头显上那一个 Pyodide 把引擎预先备好(build_engine.py 调用):
//   node precompile.mjs <引擎目录> <素材目录> <用例 json>
// 用例 = verify/cases.py 的输出:每条接口取头一例真算一遍,看计算途中才导入的模块有哪些,一并放进快照。
// 素材目录 = 待打包的文件树(engine/ astropy/ flatlib-ctrad2/ site/,.py 源码 + 数据 + 星历库)。
//
//   1. 标准库 python_stdlib.zip 与素材里的 .py 编成 .pyc。原先每次开机都从源码现编三百多个模块,占开机的一大半
//   2. 打成一个包 horosa.pack.gz(整包一起压比逐个压小,解开时不再经 Python 逐个文件抄)
//   3. 星表 stars.json(前端自己读,见 py/horosa_engine.py 的 export_stars)
//   4. 做内存快照 snapshot-<摘要>.bin.gz:解释器起好、计算模块全导入完的那一刻(见 boot.mjs、py/swe_late.py)
// 同样的输入两次构建要逐字节相同(离线缓存按内容判更新):时间戳写死、文件名排序、散列种子固定。
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';
import { bootEngine, PY_ENV } from './boot.mjs';

const [engineDir, treeDir, casesFile] = process.argv.slice(2).map((p)=>path.resolve(p));
const { loadPyodide } = await import(pathToFileURL(path.join(engineDir, 'pyodide', 'pyodide.mjs')).href);
const indexURL = path.join(engineDir, 'pyodide') + '/';
const quiet = { stdout: ()=>{}, stderr: ()=>{} };

// ---- 1. 编译
const py = await loadPyodide({ indexURL, ...quiet });
py.runPython(`
import importlib.util, importlib._bootstrap_external as _be, io, warnings, zipfile
warnings.simplefilter('ignore')
def read(p):
    with open(p, 'rb') as fh:
        return fh.read()
def to_pyc(src, name):
    # 未勾选校验的散列型 .pyc:不看时间戳也不找源码,同一份源码永远编出同样的字节
    code = compile(src, name, 'exec', dont_inherit=True, optimize=0)
    return bytes(_be._code_to_hash_pyc(code, importlib.util.source_hash(src), False))
def convert_zip(data):
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(data)) as src, zipfile.ZipFile(out, 'w') as dst:
        for i in sorted(src.infolist(), key=lambda x: x.filename):
            if i.is_dir():
                continue
            body, name = src.read(i), i.filename
            if name.endswith('.py'):
                body, name = to_pyc(body, name), name + 'c'
            info = zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0))
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            dst.writestr(info, body, compresslevel=9)
    return out.getvalue()
`);
// 素材经虚拟文件系统交给 Python(空文件直接传会出错)
const run = (code, body)=>{
	py.FS.writeFile('/in', new Uint8Array(body));
	const proxy = py.runPython(code);
	const out = Buffer.from(proxy.toJs());
	proxy.destroy();
	return out;
};
const stdlib = path.join(engineDir, 'pyodide', 'python_stdlib.zip');
const compiledStdlib = run("convert_zip(read('/in'))", fs.readFileSync(stdlib));

const walk = (dir, rel = '')=>fs.readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e)=>{
	const r = rel ? `${rel}/${e.name}` : e.name;
	return e.isDirectory() ? walk(dir, r) : [r];
});
const files = walk(treeDir).sort().map((rel)=>{
	const body = fs.readFileSync(path.join(treeDir, rel));
	return rel.endsWith('.py') ? [`${rel}c`, run(`to_pyc(read('/in'), ${JSON.stringify(`/horosa/${rel}`)})`, body)] : [rel, body];
});

// ---- 2. 打包
let at = 0;
const index = files.map(([name, body])=>{ const row = [name, at, body.length]; at += body.length; return row; });
const indexBytes = Buffer.from(JSON.stringify(index));
const head = Buffer.alloc(4);
head.writeUInt32LE(indexBytes.length);
const pack = Buffer.concat([head, indexBytes, ...files.map((f)=>f[1])]);
const gzip = (b)=>{ const z = zlib.gzipSync(b, { level: 9 }); z[9] = 255; return z; };   // 第 10 字节是「在哪种系统上压的」:写死
fs.writeFileSync(path.join(engineDir, 'horosa.pack.gz'), gzip(pack));
fs.writeFileSync(stdlib, compiledStdlib);

// ---- 3. 星表 · 4. 快照
const view = ()=>{ const u = new Uint8Array(pack.length); u.set(pack); return u.buffer; };
const plain = await bootEngine({ loadPyodide, indexURL, pack: view(), options: quiet });
const names = JSON.parse(plain.py.runPython(`
import json, swisseph, types
c, f, t = {}, [], []
for k, v in sorted(vars(swisseph).items()):
    if k.startswith('__'): continue
    if isinstance(v, (int, float, str)): c[k] = v
    elif isinstance(v, type): t.append(k)
    elif callable(v): f.append(k)
json.dumps([c, f, t])`));
fs.writeFileSync(path.join(engineDir, 'stars.json'), plain.py.runPython('import horosa_engine; horosa_engine.export_stars()'));
// 做快照的这一刻不许带进「这台机器、这一秒」:时钟走固定的假钟、随机源给固定的字节、程序名写死 ——
// 否则每次构建的快照都不同(装好的头显会以为有更新、整包重下),本机目录名还会跟着上公开站
const { getRandomValues } = globalThis.crypto;
const cryptoProto = Object.getPrototypeOf(globalThis.crypto);
const realDate = globalThis.Date;
const EPOCH = realDate.UTC(2026, 0, 1);
let tick = 0;
const clock = ()=>{ tick += 1; return tick / 1000; };
class FixedDate extends realDate {
	constructor(...a){ if(a.length){ super(...a); }else{ super(EPOCH + clock()); } }
	static now(){ return Math.floor(EPOCH + clock()); }
}
const realNow = performance.now.bind(performance);
const realRandom = Math.random;
const realArgv = process.argv.slice();
let seed = 1;
const nextByte = ()=>{ seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 16) & 255; };
const fixedFill = (view)=>{ new Uint8Array(view.buffer, view.byteOffset, view.byteLength).forEach((_, i, b)=>{ b[i] = nextByte(); }); return view; };
const realFill = crypto.randomFillSync;
cryptoProto.getRandomValues = fixedFill;
crypto.randomFillSync = fixedFill;
syncBuiltinESMExports();
Math.random = ()=>nextByte() / 256;
globalThis.Date = FixedDate;
performance.now = clock;
process.argv = ['node', 'horosa'];
plain.py.globals.set('sample_cases', fs.readFileSync(casesFile, 'utf8'));
const modules = JSON.parse(plain.py.runPython(`
import sys, horosa_engine
_seen = set()
for _c in json.loads(sample_cases):
    if _c['path'] not in _seen:
        _seen.add(_c['path'])
        horosa_engine.call(_c['path'], json.dumps(_c['body']))
_missing = set(horosa_engine.paths()) - _seen
if _missing:
    raise RuntimeError('no sample case for %r' % (_missing,))
json.dumps([n for n, m in sys.modules.items() if m is not None and getattr(m, '__spec__', None)])`));
const maker = await loadPyodide({ indexURL, ...quiet, env: { ...PY_ENV, PYTHONHASHSEED: '0' }, _makeSnapshot: true });
const { unpack } = await import('./boot.mjs');
unpack(maker.FS, view());
maker.runPython(`
import sys, os
for _p in ('/horosa/site', '/horosa/flatlib-ctrad2', '/horosa/astropy', '/horosa/engine'):
    sys.path.insert(0, _p)
os.chdir('/horosa/astropy')
import json, swe_late
swe_late.install(*json.loads(${JSON.stringify(JSON.stringify(names))}))
import horosa_engine
for _path in horosa_engine.paths():
    horosa_engine.warm(_path)
import importlib
for _name in json.loads(${JSON.stringify(JSON.stringify(modules))}):
    if _name not in sys.modules and not _name.startswith('_'):
        try:
            importlib.import_module(_name)
        except ImportError:
            pass
if not all(horosa_engine.load_tables()):
    raise RuntimeError('snapshot: a data table came out empty')
_bad = swe_late.held()
if _bad:
    raise RuntimeError('snapshot: placeholder classes captured at import: %r' % (_bad,))
_native = [n for n, m in sys.modules.items() if str(getattr(m, '__file__', '') or '').endswith('.so')]
if _native:
    raise RuntimeError('snapshot: native modules loaded: %r' % (_native,))
del _bad, _native, _path, _p, _name
import gc
gc.collect()
`);
const image = Buffer.from(maker.makeMemorySnapshot());
globalThis.Date = realDate;
performance.now = realNow;
Math.random = realRandom;
cryptoProto.getRandomValues = getRandomValues;
crypto.randomFillSync = realFill;
syncBuiltinESMExports();
process.argv = realArgv;
const leak = [process.env.HOME, process.env.USER, engineDir, treeDir].filter(Boolean).find((w)=>image.includes(w));
if(leak){
	console.error('快照里带进了本机的路径 / 用户名,不能上公开站');
	process.exit(1);
}
const tag = crypto.createHash('sha256').update(image).digest('hex').slice(0, 12);
const snapName = `snapshot-${tag}.bin`;
fs.writeFileSync(path.join(engineDir, `${snapName}.gz`), gzip(image));

// ---- 自检:快照这条路真起得来
let fell = null;
const u = new Uint8Array(image.length); u.set(image);
const t0 = performance.now();
const check = await bootEngine({ loadPyodide, indexURL, pack: view(), snapshot: u, options: quiet, onFallback: (e)=>{ fell = e; } });
if(check.mode !== 'snapshot'){
	console.error('快照铺不回来:', fell && fell.message);
	process.exit(1);
}
console.log(JSON.stringify({ snapshot: snapName, files: files.length, packBytes: pack.length, snapshotBytes: image.length, thawMs: Math.round(performance.now() - t0) }));
process.exit(0);
