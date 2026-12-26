// 用打好的引擎目录(不挂桌面版源码目录)在 Node 里起 Pyodide 跑验收用例 —— 证明引擎包自给自足。
// 与头显浏览器是同一个 wasm 运行时、同一份引擎包。
//
// 用法:node run_wasm.mjs <引擎目录> <cases.json> <out.ndjson> [snapshot|plain] [脚本.py]
//   给了脚本就不跑用例、改在引擎包里跑它(与本文件同目录;退出码照它的)。
//   两条启动路都要验(见 engine/boot.mjs):snapshot = 内存快照铺回来(平时走这条);plain = 逐个导入(第一次打开、快照用不了时)
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [engineDir, casesPath, outPath] = process.argv.slice(2, 5).map((p)=>path.resolve(p));
const want = process.argv[5] || 'snapshot';
const script = process.argv[6] || 'run_cases.py';
const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(engineDir, 'manifest.json'), 'utf8'));

const { loadPyodide } = await import(pathToFileURL(path.join(engineDir, 'pyodide', 'pyodide.mjs')).href);
// 用引擎包里带的那份 boot.mjs(头显上跑的就是它)
const { bootEngine, gunzip } = await import(pathToFileURL(path.join(engineDir, 'boot.mjs')).href);
const pack = await gunzip(fs.readFileSync(path.join(engineDir, manifest.source)));
const image = want === 'snapshot' ? new Uint8Array(await gunzip(fs.readFileSync(path.join(engineDir, `${manifest.snapshot}.gz`)))) : null;
const t0 = performance.now();
const { py, mode } = await bootEngine({ loadPyodide, indexURL: path.join(engineDir, 'pyodide') + '/', pack, snapshot: image, options: script === 'run_cases.py' ? {} : { stdout: (t)=>console.log(t) }, onFallback: (e)=>console.error('快照没铺成:', e.message) });
if(mode !== want){
  console.error(`要走 ${want},实际走了 ${mode}`);
  process.exit(1);
}
const tReady = performance.now();

const mount = (host, at) => {
  py.FS.mkdirTree(at);
  py.FS.mount(py.FS.filesystems.NODEFS, { root: host }, at);
};
mount(here, '/verify');
mount(path.dirname(casesPath), '/cases');
mount(path.dirname(outPath), '/out');
const code = py.runPython(`
import sys, os, runpy, importlib
sys.path.append('/verify')
importlib.invalidate_caches()
os.chdir('/horosa/astropy')
sys.argv = [${JSON.stringify(script)}, '/cases/${path.basename(casesPath)}', '/out/${path.basename(outPath)}', 'pyodide']
_code = 0
try:
    runpy.run_path('/verify/' + sys.argv[0], run_name='__main__')
except SystemExit as e:
    _code = e.code if isinstance(e.code, int) else int(e.code is not None)
_code
`);
console.log(JSON.stringify({ mode, boot_ms: Math.round(tReady - t0), total_ms: Math.round(performance.now() - t0) }));
process.exit(code);
