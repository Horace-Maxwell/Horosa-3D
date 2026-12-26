// 快放用的星历格子:首尾相接、一次一格、不重叠,没取到的隔一阵再要
import { FarAhead, SPAN, STEP, cellOf } from '../xr/sky/farAhead';

jest.mock('../../components/planetarium/sky/ephemeris', ()=>({ decodeBlock: (d)=>({ ...d, end: d.jd0 + 720 }) }));

const JD = 2461392.5;
const make = ()=>{ const w = { t: 0, asked: [], wait: [] }; const store = { onChange: jest.fn(), fetcher: (from, to, step)=>{ w.asked.push([from, to, step]); return new Promise((ok, no)=>w.wait.push([ok, no])); } }; w.far = new FarAhead(store, ()=>w.t); w.store = store; w.land = async ()=>{ const [from] = w.asked[w.asked.length - 1]; w.wait.pop()[0]({ jd0: from, step: STEP }); await Promise.resolve(); await Promise.resolve(); }; return w; };

test('往前四秒要用到的格子一格一格取;往回放取前头的', async ()=>{
	const w = make(); w.far.ensure(JD, 365.25); expect(w.asked).toHaveLength(1); w.far.ensure(JD, 365.25); expect(w.asked).toHaveLength(1);      // 一次只有一笔在路上
	await w.land(); w.far.ensure(JD, 365.25); expect(w.asked).toHaveLength(2); expect(w.asked[1][0]).toBe(w.asked[0][1]); expect(w.asked[0][1] - w.asked[0][0]).toBe(SPAN);
	await w.land(); expect(w.far.find(JD)).not.toBeNull(); expect(w.far.find(JD + SPAN).jd0).toBe(w.asked[1][0]);
	const b = make(); b.far.ensure(JD, -365.25); await b.land(); b.far.ensure(JD, -365.25); expect(b.asked[1][1]).toBe(b.asked[0][0]);
	expect(cellOf(JD)).toBe(cellOf(w.asked[0][0]));
});
test('慢的几档一格够用好久;停着时备好眼前这格和近的邻居,再没有别的', async ()=>{
	const w = make(); w.far.ensure(JD, 1); await w.land(); w.far.ensure(JD + 1, 1); expect(w.asked).toHaveLength(1);
	const s = make(); s.far.warm(JD); await s.land(); s.far.warm(JD); await s.land(); expect(s.far.warm(JD)).toBeNull(); expect(s.asked).toHaveLength(2);
});
test('没取到:五秒后才再要,一次比一次久;取到了就忘掉', async ()=>{
	const w = make(); w.far.ensure(JD, 30); w.wait.pop()[1](new Error('x')); await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
	expect(w.far.failed.message).toBe('x'); w.far.ensure(JD, 30); expect(w.asked).toHaveLength(1); w.t = 5001; w.far.ensure(JD, 30); expect(w.asked).toHaveLength(2); await w.land(); expect(w.far.failed).toBeNull();
});
test('最多留六格,丢离得最远的;退出以后来的不收', async ()=>{
	const w = make(); for(let i = 0; i < 8; i += 1){ w.far.ensure(JD + i * SPAN, 1); await w.land(); }      // eslint-disable-line no-await-in-loop
	expect(w.far.cells.size).toBe(6); expect(w.far.find(JD)).toBeNull(); expect(w.far.find(JD + 7 * SPAN)).not.toBeNull();
	w.far.ensure(JD, 1); w.far.dispose(); await w.land(); expect(w.far.cells.size).toBe(0);
});
