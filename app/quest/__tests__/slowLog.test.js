// 慢回调的流水账:没有探针时原样还回去、什么都不挂;有探针时头一帧与超过 11 毫秒的都记,加载画面记最长隔了多久
import { notePicture, slowLog, timed } from '../xr/slowLog';

afterEach(()=>{ delete window.__horosaXRProbe; jest.restoreAllMocks(); });

test('平时:回调还是原来那一个,不多算', ()=>{
	const f = ()=>1;
	expect(timed('chart3d', f)).toBe(f); expect(slowLog()).toBe(null);
	expect(()=>notePicture({ frames: 0 })).not.toThrow();
});
test('有探针:头一帧不论快慢都记,之后只记慢的,最多留 64 条;出错照样抛', ()=>{
	window.__horosaXRProbe = {};
	let t = 0, cost = 2;
	jest.spyOn(performance, 'now').mockImplementation(()=>t);
	const f0 = timed('chart3d', (x)=>{ t += cost; if(x === '错'){ throw new Error('画不出来'); } return x; });
	const f = (x)=>f0(x, {});
	expect(f0(1)).toBe(1); expect(window.__horosaXRProbe.long().calls).toEqual([]);      // 窗口上那一份
	expect(f(5)).toBe(5); f(); cost = 20; f(); cost = 3; f(); cost = 12.34;
	expect(()=>f('错')).toThrow('画不出来');
	expect(window.__horosaXRProbe.long().calls.map((c)=>[c.name, c.n, c.ms])).toEqual([['chart3d', 1, 2], ['chart3d', 3, 20], ['chart3d', 5, 12.3]]);
	for(let i = 0; i < 100; i += 1){ f(); }
	const all = window.__horosaXRProbe.long(true).calls; expect(all).toHaveLength(64); expect([all[0].n, all[1].n, all[63].n]).toEqual([1, 43, 105]);      // 头一帧不会被后头的挤掉
	expect(window.__horosaXRProbe.long().calls).toHaveLength(0);
});
test('加载画面:读的是画着的那一份此刻的数;清空时还在画的留着', ()=>{
	window.__horosaXRProbe = {};
	const a = { frames: 3, gap: 41.7, stopped: true }, b = { frames: 0, gap: 0, stopped: false };
	notePicture(a); notePicture(a); notePicture(b); b.frames = 7; b.gap = 15;
	expect(window.__horosaXRProbe.long(true).pictures).toEqual([{ frames: 3, gap: 42, on: false }, { frames: 7, gap: 15, on: true }]);
	expect(window.__horosaXRProbe.long().pictures).toEqual([{ frames: 7, gap: 15, on: true }]);
});
