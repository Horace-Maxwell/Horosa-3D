// 装配站点时把天空里照固定种子算的两样(山脊轮廓、水纹噪声)算好,写成一个压过的文件;头显打开时取来解开就用(app/quest/xr/sky/premade.js)。
//   node scripts/make_sky_shapes.mjs <前端源码目录 …/astrostudyui> <写到哪个文件>
// 山脊压成 14 位一格(差不到万分之二度,屏幕上一个像素是十分之一度);噪声一个数不差。写完当场解开核对。
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

const [ui, out] = process.argv.slice(2);
if(!ui || !out){ console.error('用法:node scripts/make_sky_shapes.mjs <前端源码目录> <写到哪个文件>'); process.exit(2); }
// 源码里的 import 不写扩展名、包里也没标是 ES 模块:这里替它补上
registerHooks({
	resolve(spec, ctx, next){ return next(/^\.\.?\//.test(spec) && !/\.\w+$/.test(spec) ? `${spec}.js` : spec, ctx); },
	load(url, ctx, next){ return url.startsWith('file:') && url.endsWith('.js') ? { format: 'module', shortCircuit: true, source: fs.readFileSync(new URL(url)) } : next(url, ctx); },
});
const from = (rel)=>import(pathToFileURL(path.resolve(ui, 'src', rel)).href);
const { buildRidges } = await from('components/planetarium/sky/horizon.js'), { makeNoise } = await from('quest/xr/sky/shapes.js'), { unpackShapes, PACKED_BYTES, NOISE_SIZE } = await from('quest/xr/sky/premade.js');

const ridge = buildRidges(), noise = makeNoise(), n = ridge.length;
let low = Infinity, high = -Infinity;
ridge.forEach((x)=>{ low = Math.min(low, x); high = Math.max(high, x); });
const raw = new Uint8Array(PACKED_BYTES), head = new DataView(raw.buffer), b = raw.subarray(12);
head.setFloat32(0, 1, true); head.setFloat32(4, (high - low) / 16383, true); head.setFloat32(8, low, true);
const step = head.getFloat32(4, true), base = head.getFloat32(8, true);
for(let c = 0, k = 0; c < 4; c += 1){
	for(let i = c, was = 0; i < n; i += 4, k += 1){ const v = Math.max(0, Math.round((ridge[i] - base) / step)), d = (v - was) & 65535; was = v; b[k] = d & 255; b[n + k] = d >> 8; }
}
const S = NOISE_SIZE * 4;
for(let c = 0, k = n * 2; c < 3; c += 1){
	for(let y = 0, i = c; y < NOISE_SIZE; y += 1){
		for(let x = 0; x < NOISE_SIZE; x += 1, i += 4, k += 1){ b[k] = noise[i] - (x ? noise[i - 4] : 0) - (y ? noise[i - S] : 0) + (x && y ? noise[i - S - 4] : 0); }
	}
}
const back = unpackShapes(raw.buffer.slice(0));
let off = 0;
ridge.forEach((x, i)=>{ off = Math.max(off, Math.abs(x - back.ridge[i])); });
if(!(off < 1e-5) || Buffer.compare(Buffer.from(noise), Buffer.from(back.noise))){ console.error(`解开的和算的对不上(山脊差到 ${off} 弧度)`); process.exit(1); }
const packed = zlib.gzipSync(raw, { level: 9 });
packed[9] = 255;      // 压缩头里那一格写着是哪种系统压的:抹掉,同一份源在哪儿做都一样
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, packed);
console.log(`${out}:${packed.length} 字节,山脊最多差 ${off.toExponential(1)} 弧度`);
