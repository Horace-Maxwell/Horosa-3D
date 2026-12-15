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

describe('沉浸里播放的逐帧来源', ()=>{
	// eslint-disable-next-line global-require
	const { playbackPump, holdPlaybackState, PLAY_STATE_MS } = require('../panes/PlanetariumPane');
	test('每帧跑一次;暂停(没排下一帧)/ 取消:不跑;取消别人的不碍事', ()=>{
		const pump = playbackPump();
		let n = 0;
		const step = ()=>{ n += 1; if(n < 5){ pump.request(step); } };
		pump.request(step);
		for(let i = 0; i < 10; i += 1){ pump.tick(); }
		expect(n).toBe(5);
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
	test('页面状态(整个平面页面跟着重画):天文馆本来每 120 毫秒写一次,沉浸里每 PLAY_STATE_MS 一次', ()=>{
		const inst = { playbackAnchorMs: 5, playbackAnchorTime: {}, playbackLastStateMs: 5 };
		const memo = {};
		let writes = 0;
		for(let t = 5; t < 5 + PLAY_STATE_MS * 3 + 50; t += 10){
			holdPlaybackState(inst, memo, t);
			if(t - inst.playbackLastStateMs >= 120){ writes += 1; inst.playbackLastStateMs = t; }   // 天文馆那一帧的判断
		}
		expect(writes).toBe(3);
	});
});
