// 用打好的引擎目录(不挂桌面版源码目录)在 Node 里起 Pyodide 跑验收用例 —— 证明引擎包自给自足。
// 与头显浏览器是同一个 wasm 运行时、同一份 horosa.zip。
//
// 用法:node run_wasm.mjs <引擎目录> <cases.json> <out.ndjson>
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [engineDir, casesPath, outPath] = process.argv.slice(2).map((p)=>path.resolve(p));
const here = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(path.join(engineDir, 'manifest.json'), 'utf8'));

const t0 = performance.now();
const { loadPyodide } = await import(pathToFileURL(path.join(engineDir, 'pyodide', 'pyodide.mjs')).href);
const py = await loadPyodide({
  indexURL: path.join(engineDir, 'pyodide') + '/',
  packageCacheDir: path.join(os.tmpdir(), 'horosa-quest-pyodide-cache'),
  env: { HOROSA_DESKTOP_MONGO_OPTIONAL: '1', HOME: '/home/pyodide' },
  stdout: () => {},
});
await py.loadPackage(manifest.wheels.map((w)=>path.join(engineDir, 'wheels', w)), { messageCallback: () => {} });
py.unpackArchive(new Uint8Array(fs.readFileSync(path.join(engineDir, manifest.source))), 'zip', { extractDir: '/horosa' });
const tReady = performance.now();

const mount = (host, at) => {
  py.FS.mkdirTree(at);
  py.FS.mount(py.FS.filesystems.NODEFS, { root: host }, at);
};
mount(here, '/verify');
mount(path.dirname(casesPath), '/cases');
mount(path.dirname(outPath), '/out');
py.runPython(`
import sys, os, runpy
sys.path[:0] = ['/horosa/engine', '/horosa/astropy', '/horosa/flatlib-ctrad2', '/verify']
os.chdir('/horosa/astropy')
sys.argv = ['run_cases.py', '/cases/${path.basename(casesPath)}', '/out/${path.basename(outPath)}', 'pyodide']
runpy.run_path('/verify/run_cases.py', run_name='__main__')
`);
console.log(JSON.stringify({ boot_ms: Math.round(tReady - t0), total_ms: Math.round(performance.now() - t0) }));
