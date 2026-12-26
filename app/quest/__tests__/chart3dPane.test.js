// 3D 星盘这一栏:桌面版组件原样挂着;进沉浸用当前那种画法,它没准备好 / 装不起来就换另一种(存着的选择不动);用自己的一份渲染器,完了交还。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import Chart3DPane from '../panes/Chart3DPane';
import { releaseThreeRenderer } from '../xr/releaseGl';
import { setLang } from '../questI18n';

global.React = React;
const mockMain = { inst: null, props: null };
const mockEnter = jest.fn(()=>Promise.resolve('结束'));
const mockSession = { open: jest.fn(()=>Promise.resolve()), close: jest.fn(), target: { t: 1, room: jest.fn() } };
const mockRemember = jest.fn();
const mockRenderers = [], mockGear = { add: null };      // add = 给渲染器添上回收池那一套
jest.mock('three', ()=>({ WebGLRenderer: function R(o){ this.o = o; this.setPixelRatio = jest.fn(); this.dispose = jest.fn(); if(mockGear.add){ mockGear.add(this); } mockRenderers.push(this); } }));
jest.mock('../../components/astro3d/astro3dMain/sceneConst', ()=>({ STYLE_ARMILLARY: 'armillary', STYLE_PLAIN: 'plain' }));
jest.mock('../../components/astro3d/AstroChartMain3D', ()=>{
	const { Component } = jest.requireActual('react');
	return class Main extends Component {
		constructor(p){
			super(p);
			this.state = { look: 'armillary', ball: {}, centerMode: 'geo' }; this._ballAsked = true;
			this.chart3dRef = { astro3d: { sky: {}, now: {}, alive: true } };
			this.changeLook = jest.fn((look)=>{ this.state.look = look; this.chart3dRef.astro3d = look === 'armillary' ? { sky: {}, now: {} } : { renderer: { domElement: {} } }; });
			mockMain.inst = this;
		}
		render(){ mockMain.props = this.props; return null; }
	};
});
jest.mock('../xr/threeXR', ()=>({ enterThreeXR: (...a)=>mockEnter(...a) }));
jest.mock('../xr/releaseGl', ()=>({ releaseThreeRenderer: jest.fn() }));
jest.mock('../xr/skyball/chartTarget', ()=>({
	createChartTarget: jest.fn(()=>mockSession), rememberLook: (...a)=>mockRemember(...a), otherLook: (l)=>(l === 'armillary' ? 'plain' : 'armillary'),
	lookReady: (main, look)=>{ const x = main.chart3dRef.astro3d; return main.state.look === look && !main.slow && !!(look === 'armillary' ? x && x.sky : x && x.renderer); },
}));

let box = null, ref = null;
const mount = ()=>{ box = document.createElement('div'); document.body.appendChild(box); ref = React.createRef(); act(()=>{ ReactDOM.render(<Chart3DPane ref={ref} height={600} chartObj={{}} fields={{}} onChange={()=>{}} />, box); }); };
const unmount = ()=>{ if(box){ act(()=>{ ReactDOM.unmountComponentAtNode(box); }); box.remove(); box = null; } };
beforeEach(()=>{ jest.clearAllMocks(); mockRenderers.length = 0; mockEnter.mockImplementation(()=>Promise.resolve('结束')); mockSession.open.mockReset(); mount(); });
afterEach(unmount);

test('桌面版组件拿到的是命盘、改时间的出口与缺省显示项;浑天仪画好了才算准备好', ()=>{
	expect(mockMain.props).toMatchObject({ height: 600, currentTab: 'astrochart3D' });
	expect(mockMain.props.planetDisplay.length).toBeGreaterThan(5);
	expect(ref.current.isReady()).toBe(true);
	mockMain.inst.chart3dRef.astro3d.now = null; expect(ref.current.isReady()).toBe(false);
	mockMain.inst.chart3dRef.astro3d = null; expect(ref.current.isReady()).toBe(false);
	// 浑天仪那一包没下载成:让人进得去(进去用简洁画法),而不是一直转圈
	mockMain.inst.state.ball = null; mockMain.inst._ballAsked = false; expect(ref.current.isReady()).toBe(true);
	expect(ref.current.xrSurface()).toBe(null);
});
test('进沉浸:用选着的那种;结束时关掉这一场、交还渲染器,应用自己的收尾照样叫到', async ()=>{
	const onEnd = jest.fn();
	await expect(ref.current.enterXR({ xr: { x: 1 }, onEnd })).resolves.toBe('结束');
	expect(mockSession.open).toHaveBeenCalledWith('armillary', expect.objectContaining({ until: expect.any(Function) }));
	const [target, opts] = mockEnter.mock.calls[0];
	expect(target).toBe(mockSession.target); expect(opts.xr).toEqual({ x: 1 });
	expect(mockRenderers).toHaveLength(1); expect(mockRenderers[0].setPixelRatio).toHaveBeenCalledWith(1);
	opts.onEnd(); opts.onEnd();
	expect(onEnd).toHaveBeenCalledTimes(2);
	expect(mockSession.close).toHaveBeenCalledTimes(1); expect(mockRenderers[0].dispose).toHaveBeenCalledTimes(1);
	expect(releaseThreeRenderer).toHaveBeenCalledWith(mockRenderers[0]);
	expect(mockRemember).not.toHaveBeenCalled();
});
test('这种画法在头显里装不起来:换另一种进去,存着的选择不动', async ()=>{
	const err = jest.spyOn(console, 'error').mockImplementation(()=>{});
	mockSession.open.mockImplementationOnce(()=>Promise.reject(new Error('编不过')));
	await ref.current.enterXR({});
	expect(mockMain.inst.changeLook).toHaveBeenCalledWith('plain');
	expect(mockRemember).toHaveBeenCalledWith('armillary');
	expect(mockSession.open.mock.calls.map((x)=>x[0])).toEqual(['armillary', 'plain']);
	expect(mockEnter).toHaveBeenCalledTimes(1);
	err.mockRestore();
});
test('浑天仪没下载成:直接用简洁画法进', async ()=>{
	Object.assign(mockMain.inst, { _ballAsked: false }); mockMain.inst.state.ball = null; mockMain.inst.chart3dRef.astro3d = null;
	await ref.current.enterXR({});
	expect(mockSession.open.mock.calls.map((x)=>x[0])).toEqual(['plain']);
	expect(mockRemember).toHaveBeenCalledWith('armillary');
});
test('两种都装不起来 / 会话开不成:渲染器照样交还,错误交给应用说', async ()=>{
	const err = jest.spyOn(console, 'error').mockImplementation(()=>{});
	mockSession.open.mockImplementation(()=>Promise.reject(new Error('编不过')));
	await expect(ref.current.enterXR({})).rejects.toThrow('编不过');
	expect(mockEnter).not.toHaveBeenCalled(); expect(releaseThreeRenderer).toHaveBeenCalledTimes(1);
	mockSession.open.mockReset(); mockEnter.mockImplementationOnce(()=>Promise.reject(new Error('没有会话')));
	await expect(ref.current.enterXR({})).rejects.toThrow('没有会话');
	expect(releaseThreeRenderer).toHaveBeenCalledTimes(2);
	err.mockRestore();
});
test('备到一半会话没了、模块关了:不是装不起来 —— 不换画法,收干净就走', async ()=>{
	const err = jest.spyOn(console, 'error').mockImplementation(()=>{});
	let held = {};
	const xr = { picture: ()=>1, holding: ()=>held };
	mockSession.open.mockImplementationOnce((look, pace)=>{ held = null; return Promise.resolve().then(()=>pace.check()); });
	await expect(ref.current.enterXR({ xr })).rejects.toMatchObject({ name: 'AbortError' });
	mockSession.open.mockImplementationOnce((look, pace)=>{ unmount(); return Promise.resolve().then(()=>pace.check()); });
	await expect(ref.current.enterXR({})).rejects.toThrow('this page was closed');
	expect(mockMain.inst.changeLook).not.toHaveBeenCalled(); expect(mockEnter).not.toHaveBeenCalled(); expect(err).not.toHaveBeenCalled();
	expect(mockSession.close).toHaveBeenCalled(); expect(mockRenderers.every((r)=>r.dispose.mock.calls.length === 1)).toBe(true);
	err.mockRestore();
});
test('换模块进来、正看着房间:备料之前先告诉它(不然头一帧整座仪器要重排)', async ()=>{
	await ref.current.enterXR({ xr: { picture: ()=>1, holding: ()=>({ environmentBlendMode: 'opaque' }) } });
	expect(mockSession.target.room).toHaveBeenCalledWith(null);
	expect(mockSession.target.room.mock.invocationCallOrder[0]).toBeLessThan(mockSession.open.mock.invocationCallOrder[0]);
	mockSession.target.room.mockClear(); await ref.current.enterXR({}); expect(mockSession.target.room).not.toHaveBeenCalled();
});
test('没画好就进:说清楚;卸载时把简洁画法那份上下文也交还', async ()=>{
	mockMain.inst.chart3dRef.astro3d = null;
	await expect(ref.current.enterXR({})).rejects.toThrow('the 3D chart isn’t ready yet');
	setLang('zh');
	await expect(ref.current.enterXR({})).rejects.toThrow('3D 星盘还没画好');
	setLang('en');
	const r = { domElement: {} };
	mockMain.inst.state.look = 'plain'; mockMain.inst.chart3dRef.astro3d = { renderer: r };
	unmount();
	expect(releaseThreeRenderer).toHaveBeenCalledWith(r);
});

describe('换走了留着不拆(见 xr/keep.js)', ()=>{
	const gl = {}, pool = { fine: true, wakes: true, owns: ()=>true, sound: ()=>pool.fine, sleep: jest.fn(()=>true), wake: jest.fn(()=>pool.wakes) };
	let stay = null;
	beforeEach(()=>{
		window.__horosaGlPool = pool; pool.fine = true; pool.wakes = true;
		Object.assign(mockSession, { canRest: jest.fn(()=>true), rest: jest.fn(), rouse: jest.fn(()=>Promise.resolve()), stayBy: (s)=>{ stay = s; } });
		mockGear.add = (r)=>{ const on = new Set(); Object.assign(r, { getContext: ()=>gl, setAnimationLoop: jest.fn(), resetState: jest.fn(), xr: { addEventListener: (t, f)=>on.add(f), removeEventListener: (t, f)=>on.delete(f), over: ()=>Array.from(on).forEach((f)=>f()) } }); };
	});
	afterEach(()=>{ mockGear.add = null; delete window.__horosaGlPool; ['canRest', 'rest', 'rouse', 'stayBy'].forEach((k)=>delete mockSession[k]); });
	// 进一场、再照真的次序收尾:模块的收尾 → 应用的 onEnd → three 自己收完
	const visit = async (keep = ()=>true, how = { ok: true, rt: null })=>{ await ref.current.enterXR({ keep }); const o = mockEnter.mock.calls[mockEnter.mock.calls.length - 1][1]; stay.leave(how); o.onEnd(); mockRenderers[0].xr.over(); };

	test('应用说留就停着;再进叫醒的是同一套,不重新装;可以来回很多趟', async ()=>{
		await visit(); expect(ref.current.kept()).toBe(true); expect(mockSession.close).not.toHaveBeenCalled(); expect(mockRenderers[0].dispose).not.toHaveBeenCalled();
		for(let i = 0; i < 5; i += 1){ await visit(); expect(ref.current.kept()).toBe(true); }
		expect(mockRenderers).toHaveLength(1); expect(mockSession.open).toHaveBeenCalledTimes(1); expect(mockSession.rouse).toHaveBeenCalledTimes(5); expect(mockRenderers[0].resetState).toHaveBeenCalledTimes(5); expect(mockEnter).toHaveBeenCalledTimes(6);
		ref.current.dropKept(); ref.current.dropKept(); expect(ref.current.kept()).toBe(false); expect(mockSession.close).toHaveBeenCalledTimes(1); expect(mockRenderers[0].dispose).toHaveBeenCalledTimes(1);
	});
	test('应用不留、没进成、停不住:照旧拆;下回从头装', async ()=>{
		await visit(()=>false); expect(ref.current.kept()).toBe(false); expect(mockSession.close).toHaveBeenCalledTimes(1);
		await ref.current.enterXR({}); expect(mockRenderers).toHaveLength(2); expect(mockSession.open).toHaveBeenCalledTimes(2);
		stay.leave({ ok: true }); mockEnter.mock.calls[1][1].onEnd(); expect(mockSession.close).toHaveBeenCalledTimes(2);
	});
	test('停下时出错、换过画法才进得来的:不留', async ()=>{
		const err = jest.spyOn(console, 'error').mockImplementation(()=>{});
		mockSession.rest.mockImplementationOnce(()=>{ throw new Error('x'); }); await visit(); expect(ref.current.kept()).toBe(false); expect(mockSession.close).toHaveBeenCalledTimes(1);
		mockSession.open.mockImplementationOnce(()=>Promise.reject(new Error('编不过'))); await ref.current.enterXR({ keep: ()=>true }); expect(stay.staying()).toBe(false); err.mockRestore();
	});
	test('叫不醒、备到一半不行:整个拆掉、报错,应用好从头搭', async ()=>{
		await visit(); pool.wakes = false; await expect(ref.current.enterXR({ keep: ()=>true })).rejects.toThrow('叫不醒');
		expect(mockSession.close).toHaveBeenCalledTimes(1); expect(ref.current.kept()).toBe(false); expect(mockEnter).toHaveBeenCalledTimes(1);
	});
	test('停着时上下文丢了:不算留住,再进就从头装', async ()=>{
		await visit(); pool.fine = false; expect(ref.current.kept()).toBe(false); await ref.current.enterXR({}); expect(mockSession.close).toHaveBeenCalledTimes(1); expect(mockRenderers).toHaveLength(2);
	});
	test('停着时这一页被卸掉:先拆这一套', async ()=>{ await visit(); unmount(); expect(mockSession.close).toHaveBeenCalledTimes(1); expect(mockRenderers[0].dispose).toHaveBeenCalledTimes(1); });
});
