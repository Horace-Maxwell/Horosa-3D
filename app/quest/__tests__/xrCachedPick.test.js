// 每帧瞄准的拾取按射线留着用(天文馆每帧比整张星表):射线几乎不动、时间没过就用上次的;两只手各留各的
import { cachedPick } from '../xr/paneInspect';

const ray = (dx, dy, dz, o = { x: 0, y: 1.5, z: 0 })=>({ origin: o, direction: { x: dx, y: dy, z: dz } });

test('射线不动:不重算;偏过 0.1° / 起点挪过 2 毫米 / 过了 0.1 秒:重算', ()=>{
	let t = 0;
	const pick = jest.fn((r)=>({ key: `k${pick.mock.calls.length}`, dir: r.direction }));
	const p = cachedPick(pick, { clock: ()=>t });
	const a = p(ray(0, 0, -1), 'L');
	expect(p(ray(0, 0, -1), 'L')).toBe(a);
	expect(p(ray(Math.tan(0.05 * Math.PI / 180), 0, -1), 'L')).toBe(a);       // 0.05°:还算没动
	expect(pick).toHaveBeenCalledTimes(1);
	p(ray(Math.tan(0.2 * Math.PI / 180), 0, -1), 'L');                          // 0.2°
	expect(pick).toHaveBeenCalledTimes(2);
	p(ray(Math.tan(0.2 * Math.PI / 180), 0, -1, { x: 0.003, y: 1.5, z: 0 }), 'L');   // 起点挪了 3 毫米
	expect(pick).toHaveBeenCalledTimes(3);
	t = 0.05;
	p(ray(Math.tan(0.2 * Math.PI / 180), 0, -1, { x: 0.003, y: 1.5, z: 0 }), 'L');
	expect(pick).toHaveBeenCalledTimes(3);
	t = 0.15;
	p(ray(Math.tan(0.2 * Math.PI / 180), 0, -1, { x: 0.003, y: 1.5, z: 0 }), 'L');
	expect(pick).toHaveBeenCalledTimes(4);
});

test('两只手各留各的;没有射线 / 方向为零照实算;forget 清掉', ()=>{
	const pick = jest.fn(()=>({}));
	const p = cachedPick(pick, { clock: ()=>0 });
	p(ray(0, 0, -1), 'L');
	p(ray(1, 0, 0), 'R');
	p(ray(0, 0, -1), 'L');
	p(ray(1, 0, 0), 'R');
	expect(pick).toHaveBeenCalledTimes(2);
	p(null);
	p(ray(0, 0, 0), 'Z');
	p(ray(0, 0, 0), 'Z');
	expect(pick).toHaveBeenCalledTimes(5);
	p.forget();
	p(ray(0, 0, -1), 'L');
	expect(pick).toHaveBeenCalledTimes(6);
});

test('没找到(null)也留着用(指着空天区不每帧重扫星表)', ()=>{
	const pick = jest.fn(()=>null);
	const p = cachedPick(pick, { clock: ()=>0 });
	expect(p(ray(0, 0, -1), 'L')).toBeNull();
	expect(p(ray(0, 0, -1), 'L')).toBeNull();
	expect(pick).toHaveBeenCalledTimes(1);
});

test('吸附放宽的倍数原样交给拾取,不同倍数各留各的结果', ()=>{
	const { cachedPick: cp } = require('../xr/paneInspect');
	const pick = jest.fn((ray, w = 1)=>({ key: `w${w}` }));
	const f = cp(pick, { clock: ()=>0 });
	const ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } };
	expect(f(ray, 'R', 1)).toEqual({ key: 'w1' });
	expect(f(ray, 'R', 1.8)).toEqual({ key: 'w1.8' });
	expect(f(ray, 'R', 1)).toEqual({ key: 'w1' });
	expect(pick).toHaveBeenCalledTimes(2);
});
