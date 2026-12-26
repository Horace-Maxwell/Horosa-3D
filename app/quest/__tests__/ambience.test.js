// 环境声:波形不爆音、首尾接得上;夜里有虫、白天只有风、走进星空换底音;关掉就静下来;上下文没准备好先不建。
import { LEVEL, brew, createAmbience, insectWave, windWave } from '../xr/ambience';

const node = ()=>({ gain: { value: 0 }, frequency: { value: 0 }, connect: jest.fn(), disconnect: jest.fn(), start: jest.fn(), stop: jest.fn() });
const ctx = (state = 'running')=>({ state, sampleRate: 8000, destination: {}, createGain: jest.fn(node), createOscillator: jest.fn(node), createBufferSource: jest.fn(node), createBuffer: (c, n)=>({ d: new Float32Array(n), getChannelData(){ return this.d; } }) });
const run = (a, sec, o)=>{ for(let i = 0; i < sec * 20; i += 1){ a.tick(0.05, o); } };

test('波形:幅度不过一;风的首尾接得上', ()=>{
	[windWave(8000), insectWave(8000)].forEach((w)=>{ const top = w.reduce((m, v)=>Math.max(m, Math.abs(v)), 0); expect(top).toBeLessThan(1); expect(top).toBeGreaterThan(0.1); });
	const w = windWave(8000);
	expect(Math.abs(w[0] - w[w.length - 1])).toBeLessThan(0.05);
});

test('夜里风和虫、白天只有风、走进星空换底音;关掉、画面没人看时静下来;收尾停干净', async ()=>{
	await brew(8000).ready;
	const c = ctx();
	let on = true;
	const a = createAmbience({ context: ()=>c, enabled: ()=>on });
	run(a, 10, { night: 1, ground: true });
	expect(a.levels.wind).toBeCloseTo(LEVEL.wind, 3);
	expect(a.levels.insects).toBeCloseTo(LEVEL.insects, 3);
	run(a, 10, { night: 0, ground: true });
	expect(a.levels.insects).toBeLessThan(1e-3);
	run(a, 10, { night: 1, ground: true, space: 1 });
	expect(a.levels.space).toBeCloseTo(LEVEL.space, 3);
	expect(a.levels.wind).toBeLessThan(1e-3);
	run(a, 10, { night: 1, ground: true, on: false });
	expect(a.levels.space).toBeLessThan(1e-3);
	on = false;
	run(a, 5, { night: 1, ground: true });
	expect(a.levels.wind).toBeLessThan(1e-3);
	const srcs = c.createBufferSource.mock.results.map((r)=>r.value);
	a.dispose();
	expect(srcs.every((s)=>s.stop.mock.calls.length === 1)).toBe(true);
	expect(a.levels).toBeNull();
});

test('上下文还没放行、或根本没有:不建,也不报错', async ()=>{
	await brew(8000).ready;
	const c = ctx('suspended');
	const a = createAmbience({ context: ()=>c });
	run(a, 1, { night: 1, ground: true });
	expect(c.createBufferSource).not.toHaveBeenCalled();
	c.state = 'running';
	run(a, 1, { night: 1, ground: true });
	expect(c.createBufferSource).toHaveBeenCalledTimes(2);
	run(createAmbience({ context: ()=>null }), 1, { night: 1, ground: true });
});

// 改成分段算以前的写法,原样留在这里当对照
const seq = (seed)=>{ let s = seed >>> 0; return ()=>{ s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; };
const level = (w)=>{ const top = w.reduce((m, v)=>Math.max(m, Math.abs(v)), 1e-6); return w.map((v)=>v * 0.8 / top); };
function oldWind(rate, sec){
	const n = Math.floor(rate * sec), lap = Math.floor(rate * 0.8), raw = new Float32Array(n + lap), rnd = seq(11);
	let a = 0, b = 0;
	for(let i = 0; i < raw.length; i += 1){ a += ((rnd() * 2 - 1) - a) * 0.045; b += (a - b) * 0.09; raw[i] = b * 5; }
	const out = raw.slice(0, n);
	for(let i = 0; i < lap; i += 1){ const t = i / lap; out[i] = raw[i] * Math.sqrt(t) + raw[n + i] * Math.sqrt(1 - t); }
	return level(out);
}
function oldInsects(rate, sec){
	const n = Math.floor(rate * sec), out = new Float32Array(n), rnd = seq(29);
	[[4350, 0.62, 0.0], [3920, 0.81, 0.27]].forEach(([hz, every, from])=>{
		for(let t = from; t < sec - 0.2; t += every * (0.92 + rnd() * 0.16)){
			const loud = 0.55 + rnd() * 0.45;
			for(let k = 0; k < 3; k += 1){
				const at = Math.floor((t + k * 0.034) * rate), len = Math.floor(0.02 * rate);
				for(let i = 0; i < len && at + i < n; i += 1){ out[at + i] += Math.sin(2 * Math.PI * hz * i / rate) * Math.sin(Math.PI * i / len) ** 2 * loud * 0.5; }
			}
		}
	});
	return level(out);
}
test('分段算出来的与一口气算的一个采样都不差;整页只算一回', async ()=>{
	const same = (a, b)=>{ let bad = a.length === b.length ? 0 : 1; for(let i = 0; i < a.length; i += 1){ if(a[i] !== b[i]){ bad += 1; } } return bad; };
	const pot = brew(16000);
	expect(pot.done).toBe(false); expect(brew(16000)).toBe(pot);
	await pot.ready;
	expect(pot.done).toBe(true);
	expect([same(pot.wind, oldWind(16000, 7)), same(pot.insects, oldInsects(16000, 6))]).toEqual([0, 0]);
	expect([same(windWave(16000), pot.wind), same(insectWave(16000), pot.insects)]).toEqual([0, 0]);
});
test('还没算好时先静着、不报错;算好了自己响起来', async ()=>{
	const c = { ...ctx(), sampleRate: 12000 }, a = createAmbience({ context: ()=>c });
	run(a, 1, { night: 1, ground: true });
	expect(c.createBufferSource).not.toHaveBeenCalled(); expect(a.levels).toBeNull();
	await brew(12000).ready;
	run(a, 1, { night: 1, ground: true });
	expect(c.createBufferSource).toHaveBeenCalledTimes(2); expect(a.levels.wind).toBeGreaterThan(0);
});
