// 天文馆进沉浸前的准备与还原:「天球外观」先无动画切回地表观测、退出后切回;播放改由渲染前观察者驱动、退出后换回
import { prepareForXR, observationNow } from '../panes/PlanetariumPane';

const observable = ()=>{
	const fns = [];
	return {
		fns,
		add(fn){ fns.push(fn); return fn; },
		remove(fn){ const i = fns.indexOf(fn); if(i >= 0){ fns.splice(i, 1); } },
		// 同 Babylon:遍历活数组,通知途中新加的观察者在同一轮里也会被调到
		fire(){ for(let i = 0; i < fns.length; i += 1){ fns[i](); } },
	};
};

const vec = (x, y, z)=>({ x, y, z, clone(){ return vec(this.x, this.y, this.z); }, copyFrom(v){ this.x = v.x; this.y = v.y; this.z = v.z; } });
const fakeInst = (viewMode)=>({
	state: { viewMode },
	renderer: { setViewMode: jest.fn(), groundCamera: { position: vec(0, 5, 0) } },
	setState: jest.fn(function set(p){ Object.assign(this.state, p); }),
	setPlaybackFrameSource: jest.fn(),
});

test('「天球外观」:先无动画切到地表观测(存的偏好不动),还原时切回;只还原一次', ()=>{
	const inst = fakeInst('orbit');
	const scene = { onBeforeRenderObservable: observable() };
	const undo = prepareForXR(inst, scene);
	expect(inst.renderer.setViewMode).toHaveBeenCalledWith('ground', false);
	expect(inst.state.viewMode).toBe('ground');
	undo();
	undo();
	expect(inst.renderer.setViewMode).toHaveBeenLastCalledWith('orbit', false);
	expect(inst.renderer.setViewMode).toHaveBeenCalledTimes(2);
	expect(inst.state.viewMode).toBe('orbit');
});

test('本就在地表观测:不动视角', ()=>{
	const inst = fakeInst('ground');
	prepareForXR(inst, { onBeforeRenderObservable: observable() })();
	expect(inst.renderer.setViewMode).not.toHaveBeenCalled();
});

test('播放来源:每次渲染前取排着的那一帧;帧里再排下一帧不会在同一轮里被调(不死循环);可取消;还原时撤观察者、换回浏览器逐帧', ()=>{
	const inst = fakeInst('ground');
	const obs = observable();
	const undo = prepareForXR(inst, { onBeforeRenderObservable: obs });
	const src = inst.setPlaybackFrameSource.mock.calls[0][0];
	let n = 0;
	const frame = ()=>{ n += 1; src.request(frame); };
	src.request(frame);
	obs.fire();
	expect(n).toBe(1);
	obs.fire();
	expect(n).toBe(2);
	const id = src.request(()=>{ n += 100; });
	src.cancel(id);
	obs.fire();
	expect(n).toBe(2);
	undo();
	expect(obs.fns.length).toBe(0);
	expect(inst.setPlaybackFrameSource).toHaveBeenLastCalledWith(null);
});

test('地表相机:退出时 Babylon 写进来的头显位置被放回进入前的眼高', ()=>{
	const inst = fakeInst('ground');
	const undo = prepareForXR(inst, { onBeforeRenderObservable: observable() });
	inst.renderer.groundCamera.position.copyFrom({ x: 0.2, y: 1.5, z: -0.1 });   // 退出时的补偿
	undo();
	const p = inst.renderer.groundCamera.position;
	expect([p.x, p.y, p.z]).toEqual([0, 5, 0]);
});

test('平面正在切视角的过渡动画(往地表):当场切完,不留一个跑完会抢相机的动画', ()=>{
	const inst = fakeInst('ground');
	const tc = {};
	inst.renderer.transitionCamera = tc;
	inst.renderer.camera = tc;
	prepareForXR(inst, { onBeforeRenderObservable: observable() });
	expect(inst.renderer.setViewMode).toHaveBeenCalledWith('ground', false);
});

test('「此刻」:现在这一时刻,按命盘时区记钟面(不是回到命盘时间)', ()=>{
	const now = new Date(Date.UTC(2026, 11, 9, 4, 5, 6));
	const t = observationNow({ zone: { value: '+08:00' } }, now);
	expect(t.format('YYYY-MM-DD HH:mm:ss')).toBe('2026-12-09 12:05:06');
	expect(t.zone).toBe('+08:00');
	const ny = observationNow({ zone: { value: '-05:00' } }, now);
	expect(ny.format('YYYY-MM-DD HH:mm:ss')).toBe('2026-12-08 23:05:06');
	// 平面上改过观测地点(时区跟着换了):按那里的时区
	const ld = observationNow({ zone: { value: '+08:00' } }, now, '+00:00');
	expect(ld.format('YYYY-MM-DD HH:mm:ss')).toBe('2026-12-09 04:05:06');
});

describe('沉浸里播放按花费隔帧跑(图层开满时一下十几毫秒)', ()=>{
	// eslint-disable-next-line global-require
	const { playbackPump, PLAY_BUDGET_MS, PLAY_MAX_EVERY } = require('../panes/PlanetariumPane');
	const rig = (costMs)=>{
		let t = 0;
		const pump = playbackPump({ clock: ()=>t });
		let runs = 0;
		const step = ()=>{ runs += 1; t += costMs; pump.request(step); };   // 天文馆的播放:跑完排下一帧
		pump.request(step);
		return { pump, runs: ()=>runs };
	};
	test('便宜的照旧每帧跑;贵的隔帧跑,最多每 PLAY_MAX_EVERY 帧一次', ()=>{
		const cheap = rig(1);
		for(let i = 0; i < 30; i += 1){ cheap.pump.tick(); }
		expect(cheap.runs()).toBe(30);
		const mid = rig(PLAY_BUDGET_MS * 2);
		for(let i = 0; i < 30; i += 1){ mid.pump.tick(); }
		expect(mid.pump.every).toBe(2);
		expect(mid.runs()).toBeGreaterThanOrEqual(15);
		expect(mid.runs()).toBeLessThanOrEqual(16);
		const heavy = rig(40);
		for(let i = 0; i < 30; i += 1){ heavy.pump.tick(); }
		expect(heavy.pump.every).toBe(PLAY_MAX_EVERY);
		expect(heavy.runs()).toBeGreaterThanOrEqual(30 / PLAY_MAX_EVERY);
		expect(heavy.runs()).toBeLessThanOrEqual(30 / PLAY_MAX_EVERY + 1);
		expect(PLAY_MAX_EVERY).toBeLessThanOrEqual(3);   // 90 帧的头显上每秒至少 30 次(远不到天文馆判卡顿的 100 毫秒)
	});
	test('暂停(没排下一帧)/ 取消:不跑;取消别人的不碍事', ()=>{
		const pump = playbackPump({ clock: ()=>0 });
		const cb = jest.fn();
		expect(pump.tick()).toBe(false);
		const id = pump.request(cb);
		pump.cancel(()=>{});
		pump.cancel(id);
		expect(pump.tick()).toBe(false);
		expect(cb).not.toHaveBeenCalled();
		pump.request(cb);
		expect(pump.tick()).toBe(true);
		expect(cb).toHaveBeenCalledTimes(1);
	});
});
