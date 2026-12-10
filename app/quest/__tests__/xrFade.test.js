// 换模块的渐暗 / 新会话的渐亮(fade.js 计时;两种引擎各自套一个黑色小球)
import { createFade, FADE_IN, FADE_OUT, HOLD_FRAMES } from '../xr/fade';

const timers = ()=>{
	const list = [];
	return { list, setTimer: (f, ms)=>{ const t = { f, ms }; list.push(t); return t; }, clearTimer: (t)=>{ const i = list.indexOf(t); if(i >= 0){ list.splice(i, 1); } } };
};

test('新会话先全黑,画满几帧(场景稳了)才在 FADE_IN 秒里渐亮到不挡', ()=>{
	const f = createFade();
	expect(f.alpha).toBe(1);
	for(let i = 0; i < HOLD_FRAMES; i++){ f.step(1 / 72); }
	expect(f.alpha).toBe(1);
	let t = 0;
	while(f.alpha > 0 && t < 5){ f.step(1 / 72); t += 1 / 72; }
	expect(f.alpha).toBe(0);
	expect(t).toBeGreaterThan(FADE_IN - 0.05);
	expect(t).toBeLessThan(FADE_IN + 0.1);
	expect(f.mode).toBe('idle');
});

test('换模块:FADE_OUT 秒里渐暗,暗透了才退出(只退一次);卡一下(dt 很大)也不跳过整段渐变', ()=>{
	const tm = timers();
	const f = createFade({ startBlack: false, ...tm });
	const done = jest.fn();
	f.out(done);
	f.step(5);   // 卡了 5 秒:按 0.1 秒算
	expect(f.alpha).toBeCloseTo(0.1 / FADE_OUT, 6);
	expect(done).not.toHaveBeenCalled();
	for(let i = 0; i < 100 && f.alpha < 1; i++){ f.step(1 / 72); }
	expect(done).toHaveBeenCalledTimes(1);
	expect(tm.list.length).toBe(0);   // 兜底的定时器撤掉
	f.step(1 / 72);
	expect(done).toHaveBeenCalledTimes(1);
});

test('帧不走(系统菜单盖住):按墙钟兜底照样退出;渐暗中再点一次也只各退一次', ()=>{
	const tm = timers();
	const f = createFade({ startBlack: false, ...tm });
	const a = jest.fn();
	const b = jest.fn();
	f.out(a);
	f.out(b);
	expect(tm.list.length).toBe(1);
	expect(tm.list[0].ms).toBe(Math.round((FADE_OUT + 0.3) * 1000));
	tm.list[0].f();
	expect(a).toHaveBeenCalledTimes(1);
	expect(b).toHaveBeenCalledTimes(1);
	expect(f.alpha).toBe(1);
});

test('收尾时撤掉兜底定时器', ()=>{
	const tm = timers();
	const f = createFade({ startBlack: false, ...tm });
	const a = jest.fn();
	f.out(a);
	f.cancel();
	expect(tm.list.length).toBe(0);
});

test('暗透了却没退出去:reveal 立即渐亮回来(不再等那几帧),兜底定时器撤掉、不再退出', ()=>{
	const tm = timers();
	const f = createFade({ startBlack: false, ...tm });
	const done = jest.fn();
	f.out(done);
	for(let i = 0; i < 60 && f.alpha < 1; i++){ f.step(1 / 72); }
	expect(done).toHaveBeenCalledTimes(1);
	f.reveal();
	f.step(1 / 72);
	expect(f.alpha).toBeLessThan(1);
	for(let i = 0; i < 200 && f.alpha > 0; i++){ f.step(1 / 72); }
	expect(f.alpha).toBe(0);
	expect(tm.list.length).toBe(0);
	expect(done).toHaveBeenCalledTimes(1);
});

test('Babylon 黑幕(真 Babylon 7.54.3):挂在头显相机下、单独最后一组(射线那组之后)、深度测试恒通过、按透明件画、不可拾取、放大镜不画', ()=>{
	// eslint-disable-next-line global-require
	const path = require('path');
	// eslint-disable-next-line global-require
	const B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));
	global.window.BABYLON = B;
	// eslint-disable-next-line global-require
	const { createFadeMesh } = require('../xr/babylonXR');
	const scene = new B.Scene(new B.NullEngine());
	const cam = new B.FreeCamera('xr-cam', new B.Vector3(0, 1.6, 0), scene);
	const m = createFadeMesh(B, scene, cam, 1);
	expect(m.parent).toBe(cam);
	expect(m.renderingGroupId).toBe(6);
	expect(m.material.depthFunction).toBe(B.Constants.ALWAYS);
	expect(m.material.transparencyMode).toBe(B.Material.MATERIAL_ALPHABLEND);
	expect(m.isPickable).toBe(false);
	expect(m.metadata.questXR).toBe(true);
	expect(createFadeMesh(B, scene, null)).toBeNull();
	delete global.window.BABYLON;
});
