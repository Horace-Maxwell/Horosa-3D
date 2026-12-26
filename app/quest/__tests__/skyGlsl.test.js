// 沉浸天空的着色器是从主仓的那几段换了投影来的:主仓改了写法、替换对不上时这里先报出来(载入就会抛)
import * as HOST from '../../components/planetarium/sky/shaders';
import * as G from '../xr/sky/glsl';
import { ridges, RIDGE_WIDTH, RIDGE_ROWS } from '../../components/planetarium/sky/horizon';
import { ridgeStrips, lakeDisc, shoreDisc, reeds, domeGrid, milkyGrid, noiseTile } from '../xr/sky/shapes';

test('四段主仓着色器都换成了头显的投影,主仓那一段不留', ()=>{
	['STAR_VS', 'LINE_VS', 'PICTURE_VS'].forEach((k)=>{
		expect(HOST[k]).toContain('#version 300 es');
		expect(G[k]).not.toContain('#version');
		expect(G[k]).toContain('viewMatrix');
		expect(G[k]).toContain('g_depth');
	});
});

test('东北天 ↔ 房间坐标:东 = 右,天顶 = 上,北 = 正前方', ()=>{
	expect(G.enuToWorld([1, 0, 0])).toEqual([1, 0, -0]);
	expect(G.enuToWorld([0, 1, 0])).toEqual([0, 0, -1]);
	expect(G.enuToWorld([0, 0, 1])).toEqual([0, 1, -0]);
	const h = [0.2, -0.5, 0.7];
	expect(G.worldToEnu(G.enuToWorld(h))).toEqual(h);
});

test('地与水的网格没有坏点,山影四层都有高度', ()=>{
	const whole = (g)=>Object.values(g).forEach((a)=>{ if(a && a.length && a.BYTES_PER_ELEMENT){ for(let i = 0; i < a.length; i += 1){ if(!Number.isFinite(a[i])){ throw new Error(`第 ${i} 个是 ${a[i]}`); } } } });
	[lakeDisc(2.6), shoreDisc(1), reeds(1), domeGrid(), milkyGrid()].forEach(whole);
	const strips = ridgeStrips();
	strips.forEach(whole);
	// 一份里四层都在、近的在前;左右两份在接缝处同高,不露缝;三角形总数压在六万五以内(头显两眼各画一遍)
	const seam = (p, end)=>[3, 2, 1, 0].map((L)=>{ let best = null; for(let i = 0; i < p.position.length; i += 3){ const z = p.position[i + 2]; if(Math.floor(z / 2) !== L){ continue; } if(!best || (end ? p.position[i] > best[0] + 1e-9 : p.position[i] < best[0] - 1e-9) || (Math.abs(p.position[i] - best[0]) < 1e-9 && p.position[i + 1] > best[1])){ best = [p.position[i], p.position[i + 1]]; } } return best; });
	strips.forEach((p, i)=>{
		expect(Math.floor(p.position[p.index[0] * 3 + 2] / 2)).toBe(3);
		expect(Math.floor(p.position[p.index[p.near - 1] * 3 + 2] / 2)).toBe(2);
		expect(Math.floor(p.position[p.index[p.near] * 3 + 2] / 2)).toBe(1);
		const a = seam(p, true), b = seam(strips[(i + 1) % strips.length], false);
		a.forEach((x, k)=>expect(x[1]).toBeCloseTo(b[k][1], 6));
	});
	expect(strips.reduce((n, p)=>n + p.index.length / 3, 0)).toBeLessThan(65000);
	const r = ridges(), most = [0, 0, 0, 0];
	expect(r.length).toBe(RIDGE_WIDTH * RIDGE_ROWS * 4);
	for(let i = 0; i < r.length; i += 1){ most[i % 4] = Math.max(most[i % 4], r[i]); }
	most.forEach((m)=>expect(m).toBeGreaterThan(0.01));
	expect(noiseTile().length).toBe(256 * 256 * 4);
});
test('天体与光晕的方片带着各角自己的远近:光晕铺得再开,晕心也不离开日面', ()=>{
	expect(G.BODY_VS).toMatch(/vec4\(p\.xy, g_depth, 1\.0\) \* g_w;/); expect(G.BODY_VS).toMatch(/g_w = c\.w;/);
});
