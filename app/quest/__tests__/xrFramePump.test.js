// 沉浸时窗口的逐帧回调由头显帧循环代为推进;退出后还原,排着的仍由窗口那边跑掉、不重复
import { pumpWindowFrames } from '../xr/xrSupport';

function fakeWin(){
	const native = new Map();
	let n = 0;
	const win = {
		requestAnimationFrame: (cb)=>{ n += 1; native.set(n, cb); return n; },
		cancelAnimationFrame: (id)=>{ native.delete(id); },
	};
	const flushNative = (t)=>{ const run = [...native.entries()]; native.clear(); run.forEach(([, cb])=>cb(t)); };
	return { win, native, flushNative };
}

test('窗口不跑时,头显每帧 tick 推进补间;回调里再登记的留到下一拍', ()=>{
	const { win, native } = fakeWin();
	const origR = win.requestAnimationFrame;
	const pump = pumpWindowFrames(win);
	const seen = [];
	let k = 0;
	const step = (t)=>{ seen.push(t); k += 1; if(k < 3){ win.requestAnimationFrame(step); } };
	win.requestAnimationFrame(step);
	pump.tick(10);
	expect(seen).toEqual([10]);
	pump.tick(20);
	pump.tick(30);
	pump.tick(40);
	expect(seen).toEqual([10, 20, 30]);
	expect(native.size).toBe(0);   // 跑过的那份窗口登记已撤掉
	pump.restore();
	expect(win.requestAnimationFrame).toBe(origR);
});

test('窗口那边先跑了:头显不再重复跑;取消对两边都生效;还原后排着的由窗口跑', ()=>{
	const { win, flushNative } = fakeWin();
	const pump = pumpWindowFrames(win);
	const a = jest.fn();
	win.requestAnimationFrame(a);
	flushNative(5);
	pump.tick(6);
	expect(a).toHaveBeenCalledTimes(1);
	const b = jest.fn();
	const id = win.cancelAnimationFrame(win.requestAnimationFrame(b)) || null;
	pump.tick(7);
	flushNative(8);
	expect(b).not.toHaveBeenCalled();
	expect(id).toBe(null);
	const c = jest.fn();
	win.requestAnimationFrame(c);
	pump.restore();
	flushNative(9);
	expect(c).toHaveBeenCalledWith(9);
});

test('盖住的那段时间不算进补间:收掉以后从停住的地方接着走;别处看到的时钟不变,新起的补间不受影响', ()=>{
	const { win } = fakeWin();
	let real = 1000;
	win.performance = { now: ()=>real };
	const own = win.performance.now;
	const pump = pumpWindowFrames(win);
	const play = ()=>{      // 天球播放一条方向的写法:拿此刻减起播时刻
		const t0 = win.performance.now();
		const log = [];
		const step = ()=>{ const k = win.performance.now() - t0; log.push(k); if(k < 500){ win.requestAnimationFrame(step); } };
		win.requestAnimationFrame(step);
		return log;
	};
	const a = play();
	real += 100; pump.tick(real);
	pump.hold(true);
	real += 9000; pump.tick(real);
	pump.hold(false);
	const b = play();
	real += 100; pump.tick(real);
	expect(a).toEqual([100, 200]);
	expect(b).toEqual([100]);
	expect(win.performance.now()).toBe(real);
	real += 100; pump.tick(real);
	expect(a).toEqual([100, 200, 300]);
	expect(b).toEqual([100, 200]);
	expect(win.performance.now).toBe(own);
	pump.restore();
});

test('系统菜单盖着(hold):排着的一个不跑、一个不丢;收掉以后接着跑;盖着时退出也交还窗口', ()=>{
	const { win, flushNative } = fakeWin();
	const pump = pumpWindowFrames(win);
	const seen = [];
	const step = (t)=>{ seen.push(t); win.requestAnimationFrame(step); };
	win.requestAnimationFrame(step);
	pump.tick(1);
	pump.hold(true);
	pump.tick(2);
	flushNative(3);      // 窗口那边也不许推着走
	pump.tick(4);
	expect(seen).toEqual([1]);
	pump.hold(false);
	pump.tick(5);
	pump.tick(6);
	expect(seen).toEqual([1, 5, 6]);
	pump.hold(true);
	flushNative(7);
	pump.restore();
	flushNative(8);
	expect(seen).toEqual([1, 5, 6, 8]);
});
