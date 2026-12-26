// 拇指在食指侧面左右划:划一下转一步;挪回去、捏合、慢慢蹭、追踪跳一下都不算
import { createThumbSlide, along, BACK_MS } from '../xr/thumbSlide';

const V = (x, y, z)=>({ x, y, z }), RIGHT = V(1, 0, 0);
// 右手自然半握:食指从右往左横在面前,四个关节各隔三厘米;左手反过来
const finger = (way)=>[0, 1, 2, 3].map((i)=>V(-0.03 * i * way, 0, 0));
const run = (T, side, path, { key = side, way = side === 'left' ? -1 : 1, off = 0.018, line = finger(way), pinch = ()=>false, t0 = 0 } = {})=>{
	const got = []; let t = t0;
	path.forEach(([ms, from, to, d = off])=>{ const n = Math.max(1, Math.round(ms / 14)); for(let i = 1; i <= n; i += 1){ t += 14; const s = (from + (to - from) * i / n) / 100, dir = T.step(key, side, V(-s * way, d, 0), line, RIGHT, pinch(t), t); if(dir){ got.push([dir, t]); } } });
	return Object.assign(got.map((g)=>g[0]), { at: got.map((g)=>g[1]), t });
};
test('右手往指尖划 = 往左,往指根划 = 往右;左手镜像', ()=>{
	expect([...run(createThumbSlide(), 'right', [[200, 2, 2], [160, 2, 5], [300, 5, 5]])]).toEqual([-1]);
	expect([...run(createThumbSlide(), 'right', [[200, 6, 6], [160, 6, 3], [300, 3, 3]])]).toEqual([1]);
	expect([...run(createThumbSlide(), 'left', [[200, 2, 2], [160, 2, 5], [300, 5, 5]])]).toEqual([1]);
	expect([...run(createThumbSlide(), 'left', [[200, 6, 6], [160, 6, 3], [300, 3, 3]])]).toEqual([-1]);
});
test('连划十下、每下划完贴着手指挪回去:正好十步,方向都对', ()=>{
	const path = [[200, 2, 2]]; for(let i = 0; i < 10; i += 1){ path.push([150, 2, 5], [120, 5, 5], [250, 5, 2], [480, 2, 2]); }
	expect([...run(createThumbSlide(), 'right', path)]).toEqual(Array(10).fill(-1));
});
test('食指正对前方,分不出左右:照手来', ()=>{
	const line = [0, 1, 2, 3].map((i)=>V(0, 0, -0.03 * i)), T = createThumbSlide(), got = [];
	for(let i = 0; i <= 14; i += 1){ const d = T.step('r', 'right', V(0, 0.018, -(0.02 + 0.03 * Math.min(1, i / 11))), line, RIGHT, false, i * 14); if(d){ got.push(d); } }
	expect(got).toEqual([-1]);
});
test('没搭着、慢慢蹭、只动一点、追踪跳一下:不算', ()=>{
	expect([...run(createThumbSlide(), 'right', [[200, 2, 2], [160, 2, 5]], { off: 0.04 })]).toEqual([]);
	expect([...run(createThumbSlide(), 'right', [[200, 2, 2], [1800, 2, 5]])]).toEqual([]);
	expect([...run(createThumbSlide(), 'right', [[200, 2, 2], [150, 2, 3], [400, 3, 3]])]).toEqual([]);
	expect([...run(createThumbSlide(), 'right', [[200, 2, 2], [14, 2, 6], [400, 6, 6]])]).toEqual([]);
});
test('要去捏:滑到指尖就捏上了,不算划;捏完松开那一程也不算', ()=>{
	expect([...run(createThumbSlide(), 'right', [[200, 4, 4], [150, 4, 8.4], [300, 8.4, 8.4]], { pinch: (t)=>t > 380 })]).toEqual([]);
	expect([...run(createThumbSlide(), 'right', [[200, 8, 8], [160, 8, 4], [300, 4, 4]], { pinch: (t)=>t < 200 })]).toEqual([]);
});
test('滑到指尖附近没捏:等一小会儿照算', ()=>{ const g = run(createThumbSlide(), 'right', [[200, 4, 4], [150, 4, 8.2], [400, 8.2, 8.2]]); expect([...g]).toEqual([-1]); expect(g.at[0]).toBeLessThan(500); });
test('系统先报了同一下:不重复算', ()=>{ const T = createThumbSlide(); T.heard('right', -1, 200); expect([...run(T, 'right', [[140, 2, 2], [160, 2, 5], [200, 5, 5]])]).toEqual([]); expect(T.recent('right', 200 + BACK_MS + 1)).toBe(false); });
test('点到折线:走到第几厘米、离它几厘米;关节叠在一起(没追踪到)= null', ()=>{ const a = along(V(-0.045, 0.02, 0), finger(1)); expect(a.s).toBeCloseTo(4.5, 5); expect(a.d).toBeCloseTo(2, 5); expect(a.len).toBeCloseTo(9, 5); expect(along(V(0, 0, 0), [V(0, 0, 0), V(0, 0, 0)])).toBe(null); });
test('一趟划得长(四五厘米):只算一次;停一停再整根手指挪回去,那一程也不算;掉过头来再划才算新的', ()=>{
	[180, 300, 420].forEach((ms)=>{
		expect([...run(createThumbSlide(), 'right', [[200, 1, 1], [ms, 1, 6], [240, 6, 6], [260, 6, 1], [500, 1, 1]])]).toEqual([-1]);
		expect([...run(createThumbSlide(), 'right', [[200, 1, 1], [ms, 1, 6], [240, 6, 6], [260, 6, 1], [500, 1, 1], [ms, 1, 6], [300, 6, 6]])]).toEqual([-1, -1]);
	});
	// 抬起来隔一阵,反着划:算
	expect([...run(createThumbSlide(), 'right', [[200, 1, 1], [200, 1, 5], [700, 5, 5, 0.05], [100, 7, 7], [200, 7, 3], [300, 3, 3]])]).toEqual([-1, 1]);
});
test('划完拇指一直搭着歇了一阵才挪回去:不算;真的快快反着划一下:算', ()=>{
	[600, 900, 1500].forEach((rest)=>{
		expect([...run(createThumbSlide(), 'right', [[200, 2, 2], [160, 2, 5], [rest, 5, 5], [420, 5, 2], [400, 2, 2]])]).toEqual([-1]);
		expect([...run(createThumbSlide(), 'right', [[200, 2, 2], [160, 2, 5], [rest + 300, 5, 5], [130, 5, 2], [400, 2, 2]])]).toEqual([-1, 1]);
	});
});
