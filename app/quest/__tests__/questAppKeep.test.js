// 换走的模块留着不拆(应用这一层,见 paneShelf.js):什么时候留、藏着时不跟着重画、回来接着用;
// 命盘、语言换过了,叫不醒,会话没了,超出上限 —— 都老老实实拆掉重来。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { setLang } from '../questI18n';
import { chartPrefs } from '../chartPrefs';
import { KEEP_KEY, heapFull, keepDefault, keepMax, sameStamp, stampOf } from '../paneShelf';

jest.mock('../engine/engineClient', ()=>({ getEngine: ()=>({ getState: ()=>({ ready: true, stage: 'ready', timings: {} }), subscribe: ()=>()=>{}, start: ()=>{}, release: ()=>{} }) }));
jest.mock('../../services/astro', ()=>({ fetchChart: ()=>Promise.resolve({ Result: { params: {}, objects: [] } }) }));
jest.mock('../xr/xrSupport', ()=>({ immersiveSupported: ()=>Promise.resolve(true) }));
jest.mock('../questXrBridge', ()=>({ ...jest.requireActual('../questXrBridge'), launchedAsApp: ()=>true }));
jest.mock('../xrLoading', ()=>({ ...jest.requireActual('../xrLoading'), XR_FAIL_READ_MS: 600 }));
jest.mock('../paneShelf', ()=>({ ...jest.requireActual('../paneShelf'), KEEP_TRIM_MS: 120 }));

// 三个模块的替身。kept:引擎那一套此刻正停着没有
const mockPanes = {};
function mockFakePane(key){
	const { forwardRef, useEffect, useImperativeHandle, useState } = require('react');      // eslint-disable-line global-require
	const C = forwardRef((props, ref)=>{
		const me = mockPanes[key], [, again] = useState(0);
		me.redraw = ()=>again((n)=>n + 1); me.renders += 1; me.props = props;
		useEffect(()=>{ me.mounts += 1; if(me.slow && me.mounts > 1){ me.ready = false; setTimeout(()=>{ me.ready = true; }, me.slow); } return ()=>{ me.gone += 1; me.kept = false; }; }, [me]);
		if(me.throws){ throw new Error('画不出来'); }
		useImperativeHandle(ref, ()=>({
			isReady: ()=>me.ready && !me.failed, loadFailed: ()=>me.failed, xrSurface: ()=>null,
			kept: ()=>me.kept, dropKept: ()=>{ me.kept = false; me.failed = false; me.drops += 1; },
			enterXR: (opts)=>{
				me.entered.push(opts); me.warm.push(me.kept);
				if(me.kept && me.deaf){ me.kept = false; return Promise.reject(new Error('叫不醒')); }
				if(me.slow && !me.ready){ return Promise.reject(new Error('还没画好')); }
				me.kept = false;
				return opts.xr.requestSession('immersive-vr', {}).then((s)=>{
					opts.panel.bindExit(()=>Promise.resolve(s.end()).then(()=>{ me.kept = !!opts.keep && opts.keep() && !me.weak; if(me.after){ me.after(); } opts.onEnd(); if(me.later){ me.later(); } }));
					opts.onStarted();
					return new Promise((res)=>{ s.addEventListener('end', ()=>res()); });
				});
			},
		}), [me]);
		return <div className={`fake-${key}`}><div className="sky-page" /></div>;
	});
	return { __esModule: true, default: C, preload: ()=>Promise.resolve() };
}
jest.mock('../panes/PlanetariumPane', ()=>mockFakePane('planetarium'));
jest.mock('../panes/Chart3DPane', ()=>mockFakePane('chart3d'));
jest.mock('../panes/PdSpherePane', ()=>mockFakePane('pdsphere'));

function fakeSession(){
	const ls = {}, s = {
		ended: 0, renderState: {}, updateRenderState: ()=>{}, requestReferenceSpace: ()=>Promise.resolve({}), requestAnimationFrame: ()=>1, cancelAnimationFrame: ()=>{},
		addEventListener: (t, f)=>{ (ls[t] = ls[t] || []).push(f); }, removeEventListener: (t, f)=>{ ls[t] = (ls[t] || []).filter((x)=>x !== f); },
		end: ()=>{ s.ended += 1; (ls.end || []).slice().forEach((f)=>f()); return Promise.resolve(); },
	};
	return s;
}

let host, session, xr, QuestApp, heightDesc;
const wait = (ms = 0)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); for(let i = 0; i < 5; i += 1){ await new Promise((r)=>setTimeout(r, 0)); } });
const root = (key)=>host.querySelector(`.fake-${key} .sky-page`);
const slotOf = (key)=>{ const el = host.querySelector(`.fake-${key}`); return el && el.closest('.quest-slot'); };
const at = (key)=>{ const s = slotOf(key); return !s ? '拆了' : s.classList.contains('is-parked') ? '藏着' : '看得见'; };
const last = (key)=>mockPanes[key].entered[mockPanes[key].entered.length - 1];
beforeAll(()=>{
	heightDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(){ return 800; } });
	QuestApp = require('../QuestApp').default;
});
afterAll(()=>{ if(heightDesc){ Object.defineProperty(HTMLElement.prototype, 'clientHeight', heightDesc); } });
beforeEach(()=>{
	setLang('zh'); window.localStorage.setItem(KEEP_KEY, '2');
	['planetarium', 'chart3d', 'pdsphere'].forEach((k)=>{ mockPanes[k] = { ready: true, failed: false, kept: false, entered: [], warm: [], mounts: 0, gone: 0, drops: 0, renders: 0 }; });
	host = document.createElement('div'); document.body.appendChild(host);
});
afterEach(()=>{ act(()=>{ ReactDOM.unmountComponentAtNode(host); }); host.remove(); delete navigator.xr; window.localStorage.removeItem(KEEP_KEY); });

async function start(module = 'chart3d'){
	window.localStorage.setItem('horosa.quest.session.v1', JSON.stringify({ profileId: 'now', module }));
	session = fakeSession(); xr = { requestSession: jest.fn(()=>Promise.resolve(session)), isSessionSupported: ()=>Promise.resolve(true) };
	Object.defineProperty(navigator, 'xr', { value: xr, configurable: true });
	await act(async ()=>{ ReactDOM.render(<QuestApp />, host); });
	for(let i = 0; i < 30 && !mockPanes[module].entered.length; i += 1){ await wait(300); }
	expect(mockPanes[module].entered).toHaveLength(1);
}
// 在头显里从 a 换到 b,等 b 进来
async function go(a, b){
	const n = mockPanes[b].entered.length;
	await act(async ()=>{ last(a).panel.act(`module:${b}`); });
	for(let i = 0; i < 20 && mockPanes[b].entered.length === n; i += 1){ await wait(60); }
	expect(mockPanes[b].entered.length).toBeGreaterThan(n);
	await wait();
}

test('没量过的机型不留:换走就拆,回来重新挂', async ()=>{
	window.localStorage.removeItem(KEEP_KEY); expect(keepDefault()).toBe(0);
	await start(); await go('chart3d', 'planetarium');
	expect([at('chart3d'), at('planetarium')]).toEqual(['拆了', '看得见']);
	await go('planetarium', 'chart3d');
	expect(mockPanes.chart3d).toMatchObject({ mounts: 2, gone: 1, warm: [false, false] }); expect(xr.requestSession).toHaveBeenCalledTimes(1);
});

test('留着:藏在页面上、不跟着重画;三个来回换,每个只挂过一次,同一个会话', async ()=>{
	await start(); await go('chart3d', 'planetarium');
	expect([at('chart3d'), at('planetarium')]).toEqual(['藏着', '看得见']); expect(slotOf('chart3d').getAttribute('aria-hidden')).toBe('true'); expect(slotOf('planetarium').hasAttribute('aria-hidden')).toBe(false);
	const n = mockPanes.chart3d.renders;
	await go('planetarium', 'pdsphere'); expect([at('chart3d'), at('planetarium'), at('pdsphere')]).toEqual(['藏着', '藏着', '看得见']); expect(mockPanes.chart3d.renders).toBe(n);
	await go('pdsphere', 'chart3d'); await go('chart3d', 'pdsphere'); await go('pdsphere', 'planetarium'); await go('planetarium', 'chart3d');
	Object.keys(mockPanes).forEach((k)=>expect(mockPanes[k]).toMatchObject({ mounts: 1, gone: 0, drops: 0 }));
	expect(mockPanes.chart3d.warm).toEqual([false, true, true]); expect(xr.requestSession).toHaveBeenCalledTimes(1); expect(session.ended).toBe(0);
});

test('走开的工夫起了新盘:星盘那一页不用停着的那份,重新挂;天文馆自己会跟,照旧接着用', async ()=>{
	await start(); await go('chart3d', 'planetarium');
	const { props } = mockPanes.planetarium; await act(async ()=>{ props.onCast({ ...props.fields }); }); await wait(50);
	await go('planetarium', 'chart3d');
	expect(mockPanes.chart3d).toMatchObject({ mounts: 2, gone: 1, drops: 1, warm: [false, false] });
	await go('chart3d', 'planetarium'); expect(mockPanes.planetarium).toMatchObject({ mounts: 1, warm: [false, true] });
});

test('走开的工夫改了显示哪些星体:也重新挂', async ()=>{
	await start(); await go('chart3d', 'planetarium'); chartPrefs.set({ planets: chartPrefs.get().planets.slice(1) });
	await go('planetarium', 'chart3d'); expect(mockPanes.chart3d).toMatchObject({ mounts: 2, drops: 1 }); chartPrefs.reset();
});

test('换了语言:停着的全拆', async ()=>{
	await start(); await go('chart3d', 'planetarium'); await go('planetarium', 'pdsphere');
	await act(async ()=>{ setLang('en'); }); await wait();
	expect([at('chart3d'), at('planetarium'), at('pdsphere')]).toEqual(['拆了', '拆了', '看得见']);
	await go('pdsphere', 'chart3d'); expect(mockPanes.chart3d.warm).toEqual([false, false]);
});

test('叫不醒:从头搭一遍再进,会话不结束、不换去别的页', async ()=>{
	const quiet = jest.spyOn(console, 'error').mockImplementation(()=>{});
	await start(); await go('chart3d', 'planetarium'); mockPanes.chart3d.deaf = true; await go('planetarium', 'chart3d');
	for(let i = 0; i < 20 && mockPanes.chart3d.entered.length < 3; i += 1){ await wait(60); }
	expect(mockPanes.chart3d).toMatchObject({ mounts: 2, warm: [false, true, false] }); expect(at('chart3d')).toBe('看得见');
	expect(session.ended).toBe(0); expect(xr.requestSession).toHaveBeenCalledTimes(1); expect(mockPanes.planetarium.entered).toHaveLength(1); quiet.mockRestore();
});

test('叫不醒、重搭又要一会儿才画好:等新的那一份画好再进,不拿旧的「画好了」充数;会话不断、不换去别的页', async ()=>{
	await start(); await go('chart3d', 'planetarium'); Object.assign(mockPanes.chart3d, { deaf: true, slow: 400 }); const quiet = jest.spyOn(console, 'error').mockImplementation(()=>{}), n = mockPanes.planetarium.entered.length;
	await act(async ()=>{ last('planetarium').panel.act('module:chart3d'); });
	for(let i = 0; i < 30 && mockPanes.chart3d.entered.length < 3; i += 1){ await wait(60); }
	expect(mockPanes.chart3d).toMatchObject({ mounts: 2, gone: 1, warm: [false, true, false], ready: true }); expect(at('chart3d')).toBe('看得见'); expect(session.ended).toBe(0); expect(mockPanes.planetarium.entered).toHaveLength(n); quiet.mockRestore();
});

test('藏着的一页不接键盘(它靠根节点有没有版面认自己看不看得见),回来了再接', async ()=>{
	await start(); await go('chart3d', 'planetarium');
	expect([root('chart3d'), root('planetarium')].map((x)=>Object.prototype.hasOwnProperty.call(x, 'getClientRects'))).toEqual([true, false]); expect(root('chart3d').getClientRects()).toHaveLength(0);
	await go('planetarium', 'chart3d'); expect([root('chart3d'), root('planetarium')].map((x)=>Object.prototype.hasOwnProperty.call(x, 'getClientRects'))).toEqual([false, true]);
});

test('回来时停着的那一页说画不出来了:先从头搭一遍', async ()=>{
	await start(); await go('chart3d', 'planetarium'); mockPanes.chart3d.failed = true;
	await go('planetarium', 'chart3d');
	expect(mockPanes.chart3d).toMatchObject({ mounts: 2, drops: 1, warm: [false, false] }); expect(session.ended).toBe(0);
});

test('没睡好的不留;坏了才走的不留', async ()=>{
	await start(); mockPanes.chart3d.weak = true; await go('chart3d', 'planetarium'); expect(at('chart3d')).toBe('拆了');
	const quiet = jest.spyOn(console, 'error').mockImplementation(()=>{});
	await go('planetarium', 'pdsphere'); const { keep } = last('pdsphere');
	mockPanes.pdsphere.throws = true; await act(async ()=>{ mockPanes.pdsphere.redraw(); });
	expect(keep()).toBe(false); await wait(200); expect(at('pdsphere')).toBe('拆了'); expect(at('planetarium')).toBe('看得见'); expect(session.ended).toBe(0); quiet.mockRestore();
});

test('藏着的一页自己坏了:只扔它,正看着的与会话照旧', async ()=>{
	const quiet = jest.spyOn(console, 'error').mockImplementation(()=>{});
	await start(); await go('chart3d', 'planetarium');
	mockPanes.chart3d.throws = true; await act(async ()=>{ mockPanes.chart3d.redraw(); }); mockPanes.chart3d.throws = false; await wait();
	expect([at('chart3d'), at('planetarium')]).toEqual(['拆了', '看得见']); expect(session.ended).toBe(0); expect(mockPanes.planetarium.entered).toHaveLength(1);
	await go('planetarium', 'chart3d'); expect(mockPanes.chart3d.warm).toEqual([false, false]); quiet.mockRestore();
});

test('人退出了:停着的全拆,看得见的重新挂一次(它的画布在平面窗口里是空的)', async ()=>{
	await start(); await go('chart3d', 'planetarium'); await go('planetarium', 'chart3d');
	expect(at('planetarium')).toBe('藏着'); await act(async ()=>{ await session.end(); last('chart3d').onEnd(); }); await wait(50);
	expect([at('planetarium'), at('chart3d')]).toEqual(['拆了', '看得见']); expect(mockPanes.planetarium.drops).toBe(1); expect(mockPanes.chart3d.mounts).toBe(2);
});

test('刚停好会话就没了:那一份也拆,不留在页面上', async ()=>{
	await start(); mockPanes.chart3d.after = ()=>{ session.end(); };
	await act(async ()=>{ last('chart3d').panel.act('module:planetarium'); }); await wait(100);
	expect(mockPanes.chart3d.kept).toBe(false); expect(mockPanes.chart3d.drops + mockPanes.chart3d.gone).toBeGreaterThan(0); expect(host.querySelectorAll('.quest-slot')).toHaveLength(1);
});

test('旧的刚收完尾、新的还没换上,就在这一拍里人退出了:不另开一个会话把人拉回来;自己点「进入天球」照样进得去', async ()=>{
	await start(); await go('chart3d', 'planetarium'); mockPanes.planetarium.later = ()=>{ session.end(); }; const n = mockPanes.chart3d.entered.length;
	await act(async ()=>{ last('planetarium').panel.act('module:chart3d'); }); await wait(300);
	expect(session.ended).toBe(1); expect(xr.requestSession).toHaveBeenCalledTimes(1); expect(mockPanes.chart3d.entered).toHaveLength(n);
	expect(host.querySelectorAll('.quest-slot')).toHaveLength(1); expect(host.querySelectorAll('.is-parked')).toHaveLength(0);
	mockPanes.planetarium.later = null; session = fakeSession(); xr.requestSession.mockImplementation(()=>Promise.resolve(session));
	const enter = Array.from(host.querySelectorAll('button')).find((b)=>/进入天球/.test(b.textContent)); expect(enter.disabled).toBe(false);
	await act(async ()=>{ enter.click(); }); await wait(100); expect(xr.requestSession).toHaveBeenCalledTimes(2); expect(session.ended).toBe(0);
});

test('只许留一个:进来一阵子拆掉最早停下的', async ()=>{
	window.localStorage.setItem(KEEP_KEY, '1');
	await start(); await go('chart3d', 'planetarium'); await wait(200); expect(at('chart3d')).toBe('藏着');
	await go('planetarium', 'pdsphere'); await wait(250);
	expect([at('chart3d'), at('planetarium')]).toEqual(['拆了', '藏着']); expect(mockPanes.chart3d.drops).toBe(1);
});

test('上限怎么认、戳怎么比、内存吃紧', ()=>{
	const of = (v)=>{ window.localStorage.setItem(KEEP_KEY, v); return keepMax(); };
	expect(['0', '1', '2', '3', '-1', '', 'x', '02'].map(of)).toEqual([0, 1, 2, 0, 0, 0, 0, 0]);
	const ua = (m)=>`Mozilla/5.0 (X11; Linux x86_64; ${m}) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/40.0 Chrome/138 VR Safari/537.36`;
	expect(['Quest 3', 'Quest 3S', 'Quest 2', 'Quest Pro', 'Pico 4'].map((m)=>keepDefault(ua(m)))).toEqual([2, 2, 0, 0, 0]); expect(keepDefault('')).toBe(0);
	const f = {}, c = {};
	expect(sameStamp(stampOf(true, { fields: f, chartObj: c, lang: 'zh' }), stampOf(true, { fields: f, chartObj: c, lang: 'zh' }))).toBe(true);
	expect(sameStamp(stampOf(true, { fields: f, chartObj: c, lang: 'zh' }), stampOf(true, { fields: f, chartObj: {}, lang: 'zh' }))).toBe(false);
	expect(sameStamp(stampOf(false, { fields: f, lang: 'zh' }), stampOf(false, { fields: {}, lang: 'zh' }))).toBe(true); expect(sameStamp(null, [])).toBe(false);
	expect([heapFull(null), heapFull({ usedJSHeapSize: 71, jsHeapSizeLimit: 100 }), heapFull({ usedJSHeapSize: 60, jsHeapSizeLimit: 100 })]).toEqual([false, true, false]);
});

describe('换过去要不要先画加载画面', ()=>{
	// 会话管家的 park:这一趟说没说「马上接得上」(不带话的 park 是进场那一下的,不算)
	const watch = ()=>{ const keeper = require('../xr/sessionKeeper'), make = keeper.createSessionKeeper, said = []; const spy = jest.spyOn(keeper, 'createSessionKeeper').mockImplementation((o)=>{ const k = make(o), { park } = k; k.park = (x)=>{ if(x){ said.push(!!x.relay); } return park(x); }; return k; }); return { said, off: ()=>spy.mockRestore() }; };
	test('头一回去的、留着但盘换过的:画;留着又对得上的:不画', async ()=>{
		const w = watch(); await start(); await go('chart3d', 'planetarium'); expect(w.said).toEqual([false]);
		await go('planetarium', 'chart3d'); expect(w.said).toEqual([false, true]); await go('chart3d', 'planetarium'); expect(w.said).toEqual([false, true, true]);
		// 「化成盘」:同一下里先换盘、再换页
		const { props } = mockPanes.planetarium, n = mockPanes.chart3d.entered.length; await act(async ()=>{ ReactDOM.unstable_batchedUpdates(()=>{ props.onCast({ ...props.fields }); last('planetarium').panel.act('module:chart3d'); }); });
		for(let i = 0; i < 20 && mockPanes.chart3d.entered.length === n; i += 1){ await wait(60); }
		expect(w.said).toEqual([false, true, true, false]); expect(mockPanes.chart3d.mounts).toBe(2); w.off();
	});
	test('缺省不留:从来都画', async ()=>{ window.localStorage.removeItem(KEEP_KEY); const w = watch(); await start(); await go('chart3d', 'planetarium'); await go('planetarium', 'chart3d'); expect(w.said).toEqual([false, false]); w.off(); });
});
