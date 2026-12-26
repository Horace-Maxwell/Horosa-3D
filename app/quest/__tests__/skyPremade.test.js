// 装配时算好的山脊与噪声(scripts/make_sky_shapes.mjs 写,xr/sky/premade.js 读):解开来与现算的一样;取不到、解不开就照旧现算。
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { execFileSync } from 'child_process';

const UI = process.cwd(), file = path.join(os.tmpdir(), `horosa-shapes-${process.pid}.bin`);
let packed;
beforeAll(()=>{
	execFileSync('node', [path.resolve(UI, '../../../../scripts/make_sky_shapes.mjs'), UI, file]);
	packed = fs.readFileSync(file);
	fs.unlinkSync(file);
}, 60000);
const fresh = ()=>{ const m = {}; jest.isolateModules(()=>{ m.premade = require('../xr/sky/premade'); m.shapes = require('../xr/sky/shapes'); m.horizon = require('../../components/planetarium/sky/horizon'); }); return m; };      // eslint-disable-line global-require

// jsdom 里没有解压流:给一份够用的
const was = {};
beforeEach(()=>{
	['fetch', 'Response', 'DecompressionStream'].forEach((k)=>{ was[k] = global[k]; });
	global.DecompressionStream = class{};
	global.Response = class{ constructor(b){ this.b = b; } async arrayBuffer(){ return this.b; } };
	const raw = zlib.gunzipSync(packed);
	global.fetch = jest.fn(async ()=>({ ok: true, body: { pipeThrough: ()=>raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) } }));
});
afterEach(()=>{ Object.keys(was).forEach((k)=>{ if(was[k] === undefined){ delete global[k]; }else{ global[k] = was[k]; } }); });

test('文件不大;解开来噪声一个数不差,山脊差不到万分之六度;不再现算', async ()=>{
	expect(packed.length).toBeLessThan(120000);
	const { premade, shapes, horizon } = fresh();
	const live = horizon.buildRidges(), noise = shapes.makeNoise();
	expect(await premade.loadShapes()).toBe(true);
	expect(global.fetch).toHaveBeenCalledWith('./sky/shapes.bin');
	expect(Buffer.compare(Buffer.from(shapes.noiseTile()), Buffer.from(noise))).toBe(0);
	const got = horizon.ridges();
	expect(got).toHaveLength(live.length);
	expect(live.reduce((m, x, i)=>Math.max(m, Math.abs(x - got[i])), 0)).toBeLessThan(1e-5);
	await premade.loadShapes(); expect(global.fetch).toHaveBeenCalledTimes(1);
});
test('断网、没有这个文件、内容不对、浏览器解不了压:都不报错,照旧现算', async ()=>{
	const cases = [async ()=>{ throw new Error('断网'); }, async ()=>({ ok: false }), async ()=>({ ok: true, body: { pipeThrough: ()=>new ArrayBuffer(20) } }), null];
	for(const f of cases){
		if(f){ global.fetch = jest.fn(f); }else{ delete global.DecompressionStream; }
		const { premade, shapes, horizon } = fresh();
		expect(await premade.loadShapes()).toBe(false);      // eslint-disable-line no-await-in-loop
		expect(shapes.noiseTile()).toHaveLength(256 * 256 * 4); expect(horizon.ridges()).toHaveLength(4096 * 8 * 4);
	}
});
