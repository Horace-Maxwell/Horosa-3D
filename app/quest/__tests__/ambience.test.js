// 环境声:波形不爆音、首尾接得上;夜里有虫、白天只有风、走进星空换底音;关掉就静下来;上下文没准备好先不建。
import { LEVEL, createAmbience, insectWave, windWave } from '../xr/ambience';

const node = ()=>({ gain: { value: 0 }, frequency: { value: 0 }, connect: jest.fn(), disconnect: jest.fn(), start: jest.fn(), stop: jest.fn() });
const ctx = (state = 'running')=>({ state, sampleRate: 8000, destination: {}, createGain: jest.fn(node), createOscillator: jest.fn(node), createBufferSource: jest.fn(node), createBuffer: (c, n)=>({ d: new Float32Array(n), getChannelData(){ return this.d; } }) });
const run = (a, sec, o)=>{ for(let i = 0; i < sec * 20; i += 1){ a.tick(0.05, o); } };

test('波形:幅度不过一;风的首尾接得上', ()=>{
	[windWave(8000), insectWave(8000)].forEach((w)=>{ const top = w.reduce((m, v)=>Math.max(m, Math.abs(v)), 0); expect(top).toBeLessThan(1); expect(top).toBeGreaterThan(0.1); });
	const w = windWave(8000);
	expect(Math.abs(w[0] - w[w.length - 1])).toBeLessThan(0.05);
});

test('夜里风和虫、白天只有风、走进星空换底音;关掉、画面没人看时静下来;收尾停干净', ()=>{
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

test('上下文还没放行、或根本没有:不建,也不报错', ()=>{
	const c = ctx('suspended');
	const a = createAmbience({ context: ()=>c });
	run(a, 1, { night: 1, ground: true });
	expect(c.createBufferSource).not.toHaveBeenCalled();
	c.state = 'running';
	run(a, 1, { night: 1, ground: true });
	expect(c.createBufferSource).toHaveBeenCalledTimes(2);
	run(createAmbience({ context: ()=>null }), 1, { night: 1, ground: true });
});
