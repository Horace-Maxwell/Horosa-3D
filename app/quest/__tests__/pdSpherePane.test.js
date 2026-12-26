// 主限法天球这一栏:桌面版组件原样挂着,头显要的那几样从它身上取(准备好没有、面板、进沉浸);进沉浸时交出去的东西一件不缺,
// 退出后补量一次画布;卸载时把渲染器交还。桌面版组件与沉浸会话都用替身,只看这一栏自己接对了没有。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import PdSpherePane from '../panes/PdSpherePane';
import PDSphereEngine from '../../components/astro3d/PDSphereEngine';
import { releaseThreeRenderer } from '../xr/releaseGl';
import { setLang } from '../questI18n';
import { placeRecord, profileToFields, profileFromFields } from '../questProfile';

global.React = React;     // 页面按新写法写 JSX,测试环境按旧写法编译
const mockSphere = { inst: null, props: null };
const mockEnter = jest.fn(()=>Promise.resolve('结束'));
const mockRig = { begin: jest.fn(()=>()=>{}), canRest: jest.fn(()=>true), rest: jest.fn(), hooks: { onStart(){}, afterPlace(){}, tap(){}, panel: { pages(){} }, hints: { micro: 'play' }, probe: {} } };
const mockCreateRig = jest.fn(()=>mockRig);
jest.mock('../../components/astro3d/AstroPDSphere', ()=>{
	const { Component } = jest.requireActual('react');
	return class Sphere extends Component {
		constructor(p){
			super(p);
			this.state = { selIdx: -1, frameLayers: {}, playing: false, err: '', loading: false };
			this.engine = { renderer: { r: 1 }, scene: { s: 1 }, camera: { c: 1 }, radius: 50, wake: jest.fn(), frameLayers: {}, pointMeshMap: new Map() };
			this.measureAndEnsureEngine = jest.fn();
			mockSphere.inst = this;
		}
		shownRows(){ return []; }
		getBirthMs(){ return 0; }
		getAxisYears(){ return 100; }
		pointDetail(){ return null; }
		render(){ mockSphere.props = this.props; return null; }
	};
});
const mockDrawn = jest.fn(), mockWarmed = jest.fn();
jest.mock('../../components/astro3d/PDSphereEngine', ()=>class Engine{ render(){ mockDrawn(this); } _warmPlayback(){ mockWarmed(this); } });
jest.mock('../xr/threeXR', ()=>({ enterThreeXR: (...a)=>mockEnter(...a) }));
jest.mock('../xr/pdRig', ()=>({ createPdRig: (...a)=>mockCreateRig(...a) }));
jest.mock('../xr/releaseGl', ()=>({ releaseThreeRenderer: jest.fn() }));
const mockWarm = jest.fn(()=>Promise.resolve({ done: true }));
jest.mock('../xr/opening', ()=>({ ...jest.requireActual('../xr/opening'), warmUp: (...a)=>mockWarm(...a) }));

const chart = { params: { birth: '1990-03-13 12:30:00', zone: '+08:00', lat: '39n54', lon: '116e24' }, chart: { objects: [] } };
let box = null;
let ref = null;
const mount = (props = {})=>{
	box = document.createElement('div');
	document.body.appendChild(box);
	ref = React.createRef();
	act(()=>{ ReactDOM.render(<PdSpherePane ref={ref} height={600} chartObj={chart} fields={{}} onReplaceFields={()=>{}} {...props} />, box); });
};
const unmount = ()=>{ if(box){ act(()=>{ ReactDOM.unmountComponentAtNode(box); }); box.remove(); box = null; } };
beforeEach(()=>{ jest.clearAllMocks(); mockSphere.inst = null; });
afterEach(unmount);

test('画好了才算准备好;没画好时进沉浸说清楚', async ()=>{
	mount();
	expect(ref.current.isReady()).toBe(true);
	mockSphere.inst.engine.renderer = null;
	expect(ref.current.isReady()).toBe(false);
	await expect(ref.current.enterXR({})).rejects.toThrow('the primary-direction sphere isn’t ready yet');
	setLang('zh');
	await expect(ref.current.enterXR({})).rejects.toThrow('主限法天球还没画好');
	setLang('en');
	expect(mockEnter).not.toHaveBeenCalled();
});

test('沉浸会话开着时网页上那张画布不画(没人看得见,一画就白编一遍着色器);会话没了照画', ()=>{
	const e = new PDSphereEngine();
	e.render(); expect(mockDrawn).toHaveBeenCalledTimes(1); expect(mockDrawn).toHaveBeenLastCalledWith(e);
	let on = true; window.__horosaGlPool = { live: ()=>on };
	try{
		e.render(); expect(mockDrawn).toHaveBeenCalledTimes(1);
		e._warmPlayback(); expect(mockWarmed).not.toHaveBeenCalled();      // 平面播放用的着色器也不先编
		on = false; e.render(); expect(mockDrawn).toHaveBeenCalledTimes(2);
		e._warmPlayback(); expect(mockWarmed).toHaveBeenCalledTimes(1);
	}finally{ delete window.__horosaGlPool; }
});

test('面板:播放与显示开关取自这个组件;反复取用的是同一个播放器(快慢、停在此刻不丢)', ()=>{
	mount();
	const s = ref.current.xrSurface();
	expect(s.toggles.groups().map((g)=>g.page)).toEqual(expect.arrayContaining(['show', 'circles']));
	mockSphere.inst.shownRows = ()=>[{ arc: 1, prom: 'N_Mars_0', sig: 'N_Sun_0', date: '1991-02-05 05:35:38' }];
	s.play.set(200);
	expect(ref.current.xrSurface().play.options().find((o)=>o.id === 'play:200').active).toBe(true);
	expect(mockSphere.inst.engine.playRate).toBe(2);
});

test('进沉浸:场景、停画、查看、名牌不再放大、换语言重画、播放与面板接口都交过去', async ()=>{
	mount();
	const { inst } = mockSphere;
	const opts = { view: 'orb' };
	await expect(ref.current.enterXR(opts)).resolves.toBe('结束');
	const [target, given] = mockEnter.mock.calls[0];
	expect(given).toMatchObject({ view: 'orb', warm: false });
	expect(target).toMatchObject({ renderer: inst.engine.renderer, scene: inst.engine.scene, camera: inst.engine.camera, radius: 50, legible: { minDeg: 0 } });
	['alive', 'inspect', 'repaintLabels', 'wake', 'onStart', 'afterPlace', 'tap'].forEach((k)=>expect([k, typeof target[k]]).toEqual([k, 'function']));
	['panel', 'hints', 'probe'].forEach((k)=>expect(target[k]).toBe(mockRig.hooks[k]));
	expect(mockCreateRig.mock.calls[0][0]).toBe(inst);
	target.wake(3);
	expect(inst.engine.wake).toHaveBeenCalledWith(3);
	expect(typeof target.inspect().pick).toBe('function');
});

test('换模块进来的:先换成头显里的画法、备齐,再去接会话;停画那一步只走一回;着色器日志途中关着,出来放回', async ()=>{
	mount();
	const { inst } = mockSphere, back = jest.fn(), order = [], debug = inst.engine.renderer.debug = { checkShaderErrors: true }, held = {};
	mockRig.begin.mockImplementation(()=>{ order.push('停画'); return back; });
	mockWarm.mockImplementation(()=>{ order.push('备料'); return Promise.resolve(); });
	mockEnter.mockImplementationOnce((target)=>{ order.push('接会话'); const undo = target.suspend(); expect(back).not.toHaveBeenCalled(); undo({ ok: true }); expect(back).toHaveBeenCalledTimes(1); back.mockClear(); expect(debug.checkShaderErrors).toBe(false); return Promise.resolve('结束'); });
	const xr = { picture: ()=>1, holding: ()=>held };
	await expect(ref.current.enterXR({ xr })).resolves.toBe('结束');
	expect(order).toEqual(['停画', '备料', '接会话']); expect(mockRig.begin).toHaveBeenCalledTimes(1); expect(back).not.toHaveBeenCalled();
	expect(mockWarm.mock.calls[0].slice(0, 2)).toEqual([inst.engine.renderer, inst.engine.scene]); expect(mockWarm.mock.calls[0][2]).toMatchObject({ bare: true });
	mockCreateRig.mock.calls[0][2].onEnd(); expect(debug.checkShaderErrors).toBe(true);
	// 从平面上点进来的:不备,照旧由会话去停画
	mockWarm.mockClear(); mockRig.begin.mockClear(); await ref.current.enterXR({});
	expect(mockWarm).not.toHaveBeenCalled(); expect(mockRig.begin).not.toHaveBeenCalled(); mockEnter.mock.calls[1][0].suspend(); expect(mockRig.begin).toHaveBeenCalledTimes(1);
	mockRig.begin.mockReset(); mockRig.begin.mockImplementation(()=>()=>{}); mockWarm.mockReset();
});
test('备到一半会话没了、或没接上:停下的画面放回去,日志放回,错误交出去', async ()=>{
	mount();
	const { inst } = mockSphere, back = jest.fn(), debug = inst.engine.renderer.debug = { checkShaderErrors: true };
	let held = {};
	const xr = { picture: ()=>1, holding: ()=>held };
	mockRig.begin.mockImplementation(()=>back);
	mockWarm.mockImplementation(()=>{ held = null; return Promise.resolve(); });
	await expect(ref.current.enterXR({ xr })).rejects.toMatchObject({ name: 'AbortError' });
	expect(mockEnter).not.toHaveBeenCalled(); expect(back).toHaveBeenCalledTimes(1); expect(debug.checkShaderErrors).toBe(true);
	held = {}; mockWarm.mockImplementation(()=>Promise.resolve()); mockEnter.mockImplementationOnce(()=>Promise.reject(new Error('没有会话')));
	await expect(ref.current.enterXR({ xr })).rejects.toThrow('没有会话');
	expect(back).toHaveBeenCalledTimes(2); expect(debug.checkShaderErrors).toBe(true);
	mockRig.begin.mockReset(); mockRig.begin.mockImplementation(()=>()=>{}); mockWarm.mockReset();
});

test('还在不在:引擎换了、释放了、模块卸了都算不在', async ()=>{
	mount();
	const { inst } = mockSphere;
	await ref.current.enterXR({});
	const { alive } = mockEnter.mock.calls[0][0];
	expect(alive()).toBe(true);
	inst.engine.disposed = true;
	expect(alive()).toBe(false);
	inst.engine.disposed = false;
	const was = inst.engine;
	inst.engine = { renderer: {} };
	expect(alive()).toBe(false);
	inst.engine = was;
	expect(alive()).toBe(true);
	unmount();
	expect(alive()).toBe(false);
});

test('退出后补量一次画布(会话开着时 three 不许改大小);模块已经卸掉就不量', async ()=>{
	mount();
	const { inst } = mockSphere;
	await ref.current.enterXR({});
	const { onEnd } = mockCreateRig.mock.calls[0][2];
	jest.useFakeTimers();
	onEnd();
	expect(inst.measureAndEnsureEngine).not.toHaveBeenCalled();
	jest.runAllTimers();
	expect(inst.measureAndEnsureEngine).toHaveBeenCalledTimes(1);
	onEnd();
	unmount();
	jest.runAllTimers();
	expect(inst.measureAndEnsureEngine).toHaveBeenCalledTimes(1);
	jest.useRealTimers();
});

test('卸载时把渲染器交还;改口径走外面给的那条路写回', ()=>{
	const onReplaceFields = jest.fn();
	mount({ onReplaceFields });
	const p = mockSphere.props;
	expect(typeof p.buildRequest).toBe('function');
	['pdMethod', 'pdTimeKey', 'pdYears', 'pdFrame', 'pdSignificators', 'pdPromissorTypes', 'pdExtra', 'termsVariant'].forEach((k)=>expect(p[k]).not.toBe(undefined));
	p.onPdConfigApply(p.pdMethod, 'Naibod', undefined, {});
	expect(onReplaceFields).toHaveBeenCalledTimes(1);
	expect(JSON.stringify(onReplaceFields.mock.calls[0][0])).toContain('Naibod');
	const r = mockSphere.inst.engine.renderer;
	unmount();
	expect(releaseThreeRenderer).toHaveBeenCalledWith(r);
});

// 换盘、挪时刻以后新盘要算一会儿(也可能算不出来),这期间手里的 chartObj 还是上一盘的
test('新盘还没算好时改推运方法:只动推运那几项,出生、地点、宫制都是现在这一盘的;存下去不会成了上一盘的生日', ()=>{
	const mom = { id: 'mom', name: '妈妈', date: '1960-05-06', time: '07:08:00', zone: '+10:00', southchart: 1, place: placeRecord({ name: '悉尼', en: 'Sydney', region: 'AU', gpsLat: -33.8688, gpsLon: 151.2093 }) };
	const now = profileToFields(mom), set = (k, value)=>{ now[k] = { ...now[k], value }; }, onReplaceFields = jest.fn();
	set('hsys', 3); set('zodiacal', 1); set('siderealAyanamsa', 'lahiri'); set('tradition', 1); set('pdaspects', [0, 90, 180]);
	const old = { params: { ...chart.params, name: '家', pos: '北京', gpsLat: 39.9, gpsLon: 116.4, hsys: 1, zodiacal: 0, tradition: 0, southchart: 0, pdaspects: [0, 60, 90, 120, 180] }, chart: { objects: [] } };
	mount({ fields: now, chartObj: old, onReplaceFields });
	const p = mockSphere.props;
	p.onPdConfigApply('placidus', 'Naibod', undefined, { pdtype: 1, direct: true, converse: false, terms: true, frame: 'placidus', extra: { ...p.pdExtra, pdAspectSide: 2 }, termsVariant: 2 });
	const [next] = onReplaceFields.mock.calls[0], v = (k)=>next[k] && next[k].value;
	expect(profileFromFields(next, mom)).toEqual(profileFromFields(now, mom));
	expect([v('date').format('YYYY-MM-DD HH:mm:ss'), v('zone'), v('name'), v('pos'), v('gpsLat')]).toEqual(['1960-05-06 07:08:00', '+10:00', '妈妈', '悉尼', -33.8688]);
	expect(['hsys', 'zodiacal', 'siderealAyanamsa', 'tradition', 'southchart', 'pdaspects'].map(v)).toEqual([3, 1, 'lahiri', 1, 1, [0, 90, 180]]);
	// 推运自己的几项照常写回
	expect(['pdMethod', 'pdTimeKey', 'pdtype', 'pdDirect', 'pdConverse', 'pdTerms', 'pdFrame', 'pdAspectSide', 'termsVariant', 'predictive'].map(v)).toEqual(['placidus', 'Naibod', 1, 1, 0, 1, 'placidus', 2, 2, 1]);
});

describe('换走了留着不拆(见 xr/keep.js)', ()=>{
	const gl = {}, pool = { fine: true, wakes: true, owns: ()=>true, sound: ()=>pool.fine, sleep: jest.fn(()=>true), wake: jest.fn(()=>pool.wakes) };
	let on = null, back = null;
	beforeEach(()=>{
		window.__horosaGlPool = pool; pool.fine = true; pool.wakes = true; mockRig.canRest.mockImplementation(()=>true); mockRig.rest.mockImplementation(()=>{}); back = jest.fn(); mockRig.begin.mockImplementation(()=>back);
		mount(); on = new Set();
		Object.assign(mockSphere.inst.engine.renderer, { getContext: ()=>gl, setAnimationLoop: jest.fn(), resetState: jest.fn(), xr: { addEventListener: (t, f)=>on.add(f), removeEventListener: (t, f)=>on.delete(f) } });
	});
	afterEach(()=>{ delete window.__horosaGlPool; mockRig.begin.mockImplementation(()=>()=>{}); });
	const end = (how = { ok: true, rt: null })=>{ const [target, o] = mockEnter.mock.calls[mockEnter.mock.calls.length - 1], undo = target.suspend(); const s = target.staying(); undo(how); o.onEnd(); Array.from(on).forEach((f)=>f()); return s; };
	const visit = async (keep = ()=>true, how)=>{ await ref.current.enterXR({ keep }); return end(how); };

	test('应用说留就停着,这一页不重新挂;叫醒以后照从平面进来那样再换一遍画法、备一遍料,新的一只播放器', async ()=>{
		ref.current.xrSurface().play.set(200);
		expect(await visit()).toBe(true); expect(ref.current.kept()).toBe(true); expect(mockRig.rest).toHaveBeenCalledTimes(1); expect(back).not.toHaveBeenCalled(); expect(ref.current.isReady()).toBe(true); expect(mockWarm).not.toHaveBeenCalled();
		for(let i = 0; i < 5; i += 1){ await visit(); expect(ref.current.kept()).toBe(true); }
		expect(mockEnter.mock.calls.map((c)=>c[1].warm)).toEqual([false, true, true, true, true, true]); expect(mockWarm).toHaveBeenCalledTimes(5); expect(mockSphere.inst.engine.renderer.resetState).toHaveBeenCalledTimes(5); expect(mockCreateRig).toHaveBeenCalledTimes(6);
		mockSphere.inst.shownRows = ()=>[{ arc: 1 }]; expect(ref.current.xrSurface().play.options().find((o)=>o.id === 'play:100').active).toBe(true);
	});
	test('应用不留、还在取数、没好好收完:照旧还原;下回照旧进', async ()=>{
		expect(await visit(()=>false)).toBe(false); expect(ref.current.kept()).toBe(false); expect(back).toHaveBeenCalledTimes(1);
		mockRig.canRest.mockImplementation(()=>false); await visit(); expect(ref.current.kept()).toBe(false); expect(back).toHaveBeenCalledTimes(2);
		mockRig.canRest.mockImplementation(()=>true); await visit(()=>true, { ok: false }); expect(back).toHaveBeenCalledTimes(3); expect(mockRig.rest).not.toHaveBeenCalled();
		const err = jest.spyOn(console, 'error').mockImplementation(()=>{}); mockRig.rest.mockImplementation(()=>{ throw new Error('x'); }); await visit(); expect(ref.current.kept()).toBe(false); expect(back).toHaveBeenCalledTimes(4); err.mockRestore();
		await visit(); expect(mockEnter.mock.calls.every((c)=>c[1].warm === false)).toBe(true);
	});
	test('叫不醒:报错、不留,应用会把这一页重新挂', async ()=>{
		await visit(); pool.wakes = false; await expect(ref.current.enterXR({ keep: ()=>true })).rejects.toThrow('叫不醒'); expect(ref.current.kept()).toBe(false); expect(mockEnter).toHaveBeenCalledTimes(1);
	});
	test('停着时上下文丢了、不要了、卸掉了:都不算留着', async ()=>{
		await visit(); pool.fine = false; expect(ref.current.kept()).toBe(false); pool.fine = true; expect(ref.current.kept()).toBe(true);
		ref.current.dropKept(); ref.current.dropKept(); expect(ref.current.kept()).toBe(false); await visit(); const r = mockSphere.inst.engine.renderer; unmount(); expect(releaseThreeRenderer).toHaveBeenCalledWith(r);
	});
	test('进去以后没进成:不留', async ()=>{ await visit(); mockEnter.mockImplementationOnce(()=>Promise.reject(new Error('没有会话'))); await expect(ref.current.enterXR({ keep: ()=>true })).rejects.toThrow('没有会话'); expect(ref.current.kept()).toBe(false); expect(back).toHaveBeenCalledTimes(1); });
});
