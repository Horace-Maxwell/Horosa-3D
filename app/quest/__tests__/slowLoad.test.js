// 大东西分帧交给显卡:每帧只交一小段、顺序对、没交完不拿出来用、半路换掉不漏内存
import { SlowTextures, SlowTier } from '../xr/sky/slowLoad';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
const fakeGl = ()=>{
	const calls = [], gl = new Proxy({ calls }, { get: (t, k)=>{ if(k in t){ return t[k]; } if(k === k.toUpperCase()){ return k; } return (...a)=>{ calls.push([k, ...a]); return /^create/.test(k) ? { id: calls.length } : undefined; }; } });
	return gl;
};
const of = (gl, name)=>gl.calls.filter((c)=>c[0] === name);
const tick = ()=>new Promise((ok)=>setTimeout(ok, 0));
let made;
beforeEach(()=>{ made = []; global.fetch = jest.fn((url)=>(global.offline ? Promise.reject(new Error('断网')) : Promise.resolve({ ok: !/missing/.test(url), status: /missing/.test(url) ? 404 : 200, blob: ()=>Promise.resolve(url) }))); global.createImageBitmap = jest.fn((url)=>{ const b = { url, width: /fine/.test(url) ? 1024 : 512, height: /fine/.test(url) ? 1024 : 256, close: jest.fn() }; made.push(b); return Promise.resolve(b); }); });
afterEach(()=>{ delete global.offline; delete global.fetch; delete global.createImageBitmap; });

test('高清表面图:八块,每块四条,交完最后一条才换上', async ()=>{
	const gl = fakeGl(), t = new SlowTextures(gl, ()=>{});
	expect(t.fine('fine/mars', 4096, 2048)).toBeNull();
	await tick(); await tick(); await tick();
	expect(t.line.length).toBe(8);
	for(let i = 0; i < 31; i += 1){ t.pump(); expect(t.fine('fine/mars', 4096, 2048)).toBeNull(); }
	t.pump();
	expect(t.fine('fine/mars', 4096, 2048)).toMatchObject({ ready: true });
	const up = of(gl, 'texSubImage2D');
	expect(up.length).toBe(32);
	up.forEach((c)=>expect(c[5] * c[6] * 4).toBeLessThanOrEqual(1024 * 1024));       // 一帧最多一兆
	expect(new Set(up.map((c)=>`${c[3]},${c[4]}`)).size).toBe(32);                        // 每一条都落在不同的地方
	expect(of(gl, 'generateMipmap').length).toBe(1);
	made.forEach((b)=>expect(b.close).toHaveBeenCalledTimes(1));
	const n = gl.calls.length; t.pump(); expect(gl.calls.length).toBe(n);                 // 没活时什么都不碰
});

test('看第四颗行星时丢掉最早那颗,还在排队的一起丢', async ()=>{
	const gl = fakeGl(), t = new SlowTextures(gl, ()=>{});
	['a', 'b', 'c'].forEach((k)=>t.fine(`fine/${k}`, 1024, 1024));
	t.sheets.get('fine/a').used = -1;
	await tick(); await tick(); await tick();
	t.fine('fine/d', 1024, 1024);
	expect(t.sheets.has('fine/a')).toBe(false);
	expect(t.line.some((j)=>j.rec.url === 'fine/a')).toBe(false);
	expect(made.find((b)=>/fine\/a/.test(b.url)).close).toHaveBeenCalled();
});

test('小图:同时只取六张(钉住的也排队);站上没有的不再反复要', async ()=>{
	const gl = fakeGl(), t = new SlowTextures(gl, ()=>{});
	for(let i = 0; i < 9; i += 1){ t.get(`p${i}.webp`, { pinned: true }); }
	expect(global.fetch).toHaveBeenCalledTimes(6);
	await tick(); await tick(); await tick();
	for(let i = 0; i < 6; i += 1){ t.pump(); }
	expect(t.get('p0.webp')).toMatchObject({ ready: true, aspect: 2 });
	expect(t.loading).toBe(0);
	t.get('missing.webp'); await tick(); await tick();
	t.get('missing.webp');
	expect(global.fetch).toHaveBeenCalledTimes(7);
	expect(t.loading).toBe(0);
});

test('断网时没取到的:隔几秒再要一回,越隔越久;网回来就补上。大图只补没到的那几块', async ()=>{
	const gl = fakeGl(), t = new SlowTextures(gl, ()=>{}), clock = jest.spyOn(performance, 'now');
	const at = async (ms)=>{ clock.mockReturnValue(ms); t.get('m31.webp'); t.fine('fine/moon', 2048, 1024); await tick(); await tick(); await tick(); };
	try{
		global.offline = true;
		await at(1000);
		expect(global.fetch).toHaveBeenCalledTimes(3);
		for(let ms = 1100; ms < 5900; ms += 400){ await at(ms); }
		expect(global.fetch).toHaveBeenCalledTimes(3);      // 逐帧来问,不逐帧去取
		await at(6100);
		expect(global.fetch).toHaveBeenCalledTimes(6);
		await at(12000);
		expect(global.fetch).toHaveBeenCalledTimes(6);
		global.offline = false;
		global.fetch.mockImplementationOnce((url)=>Promise.resolve({ ok: true, status: 200, blob: ()=>Promise.resolve(url) })).mockImplementationOnce(()=>Promise.reject(new Error('又断一下')));
		await at(16200);
		expect(global.fetch).toHaveBeenCalledTimes(9);
		for(let i = 0; i < 20; i += 1){ t.pump(); }
		expect(t.get('m31.webp')).toMatchObject({ ready: true });
		await at(80000);
		expect(global.fetch).toHaveBeenCalledTimes(10);      // 只补那一块
		for(let i = 0; i < 20; i += 1){ t.pump(); }
		expect(t.fine('fine/moon', 2048, 1024)).toMatchObject({ ready: true });
		expect(t.loading).toBe(0);
	}finally{ clock.mockRestore(); }
});

test('暗星:每帧只交一段,交齐才给出几何体,一颗不少', ()=>{
	const gl = fakeGl(), n = 122447, d = { count: n, pos: new Float32Array(n * 3), move: new Float32Array(n * 3), mag: new Float32Array(n) };
	const t = new SlowTier(gl, d, (i, out, k)=>{ out[k] = 1; out[k + 1] = 2; out[k + 2] = 3; });
	let frames = 0;
	while(!t.step()){ frames += 1; if(frames > 200){ throw new Error('一直没备齐'); } }
	expect(frames).toBeGreaterThan(4);
	const sent = of(gl, 'bufferSubData');
	sent.forEach((c)=>expect(c[5] * c[3].BYTES_PER_ELEMENT).toBeLessThanOrEqual(768 * 1024));
	expect(sent.reduce((s, c)=>s + c[5] * c[3].BYTES_PER_ELEMENT, 0)).toBe(n * (12 + 12 + 4 + 4));
	expect(Array.from(t.color.slice(-4))).toEqual([1, 2, 3, 255]);
	expect(t.geometry.attributes.a_color.normalized).toBe(true);
	expect(t.geometry.attributes.a_pos.count).toBe(n);
	t.dispose();
	expect(of(gl, 'deleteBuffer').length).toBe(4);
});
