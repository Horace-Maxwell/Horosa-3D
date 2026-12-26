// 天文馆换走了留着不拆(见 xr/keep.js):停下的次序、叫醒的是同一片天、每回换一套「天空以外」的功能;停不住的照旧整个拆。
import { enterSkyXR } from '../xr/skyTarget';
import { createSkyRig } from '../xr/skyRig';
import { joinSky } from '../xr/skyOpen';
import { liveSky } from '../xr/sky/nextSky';

const mockOrder = [], mockEnter = { calls: [] }, mockSkies = [], mockRenderers = [];
jest.mock('three', ()=>({ PerspectiveCamera: function C(){}, WebGLRenderer: function R(){
	const on = new Set(); Object.assign(this, { setPixelRatio(){}, getContext: ()=>'gl', dispose: jest.fn(), setAnimationLoop: jest.fn(), resetState: ()=>mockOrder.push('复位'), xr: { addEventListener: (t, f)=>on.add(f), removeEventListener: (t, f)=>on.delete(f), over: ()=>Array.from(on).forEach((f)=>f()) } }); mockRenderers.push(this);
} }));
jest.mock('../xr/threeXR', ()=>({ enterThreeXR: (target, opts)=>{ mockEnter.calls.push({ target, opts }); return Promise.resolve('结束'); } }));
jest.mock('../xr/planetariumInspect', ()=>({ planetariumInspect: jest.fn() }));
jest.mock('../xr/releaseGl', ()=>({ releaseThreeRenderer: jest.fn() }));
jest.mock('../xr/warmUp', ()=>({ maxAniso: ()=>1, quietShaders: ()=>()=>{} }));
jest.mock('../xr/ambience', ()=>({ brew(){}, readAmbience: ()=>false }));
jest.mock('../xr/skyOpen', ()=>({ joinSky: jest.fn(()=>null) }));
jest.mock('../xr/skyRig', ()=>({ createSkyRig: jest.fn(()=>({ panel: {}, dispose: jest.fn(()=>mockOrder.push('功能收')) })) }));
jest.mock('../xr/sky/skyHost', ()=>({ SkyHost: function S({ engine }){
	Object.assign(this, { engine, boarded: false, scene: {}, labels: {}, board(){ this.boarded = true; }, warmUp: jest.fn(()=>Promise.resolve()), rest: jest.fn(()=>mockOrder.push('天放回')), rouse: jest.fn(()=>Promise.resolve()), dispose: jest.fn(()=>{ this.boarded = false; mockOrder.push('天拆'); }), room(){} }); mockSkies.push(this);
} }));

const pool = { fine: true, owns: ()=>true, sound: ()=>pool.fine, sleep: ()=>{ mockOrder.push('睡下'); return true; }, wake: ()=>{ mockOrder.push('叫醒'); return pool.wakes; } };
let bridge, engine, hold;
beforeEach(()=>{
	[mockOrder, mockEnter.calls, mockSkies, mockRenderers].forEach((x)=>{ x.length = 0; }); jest.clearAllMocks(); window.__horosaGlPool = pool; pool.fine = true; pool.wakes = true;
	engine = { alive: true, scene: {}, catalog: { tiers: [1] } }; bridge = { current: { engine }, sky: null, rest: jest.fn(()=>mockOrder.push('页面回家')) }; hold = { current: null };
});
afterEach(()=>{ delete window.__horosaGlPool; });
const last = ()=>mockEnter.calls[mockEnter.calls.length - 1];
// 收尾照真的次序:模块的收尾 → 应用的 onEnd → three 自己收完
const leave = (how = { ok: true, rt: null })=>{ const { target, opts } = last(); target.suspend()(how); opts.onEnd(); mockRenderers[0].xr.over(); };

test('停下:先收功能,再让页面回家,天放回,最后显卡上睡下;再进叫醒的是同一片天、同一个渲染器,功能换新的', async ()=>{
	const onEnd = jest.fn(); await enterSkyXR(bridge, { keep: ()=>true, onEnd }, hold); expect(liveSky()).toBe(engine); expect(last().target.staying()).toBe(true);
	leave(); expect(mockOrder).toEqual(['功能收', '页面回家', '天放回', '睡下']); expect(onEnd).toHaveBeenCalledTimes(1); expect(hold.current.stay.ok()).toBe(true); expect(liveSky()).toBe(null); expect(bridge.sky).toBe(mockSkies[0]);
	mockOrder.length = 0;
	for(let i = 0; i < 4; i += 1){ await hold.current.enter({ keep: ()=>true, onEnd, panel: i }); expect(liveSky()).toBe(engine); expect(mockOrder.slice(0, 2)).toEqual(['叫醒', '复位']); leave(); mockOrder.length = 0; }
	expect(mockSkies).toHaveLength(1); expect(mockRenderers).toHaveLength(1); expect(mockSkies[0].warmUp).toHaveBeenCalledTimes(1); expect(mockSkies[0].rouse).toHaveBeenCalledTimes(4); expect(createSkyRig).toHaveBeenCalledTimes(5); expect(createSkyRig.mock.calls[4][0].app).toBe(3);
	expect(joinSky).toHaveBeenCalledTimes(1); expect(onEnd).toHaveBeenCalledTimes(5);
	const { stay } = hold.current; stay.drop(); expect(mockSkies[0].dispose).toHaveBeenCalledTimes(1); expect(bridge.sky).toBe(null); expect(mockRenderers[0].dispose).toHaveBeenCalledTimes(1);
});

test.each([['应用不留', ()=>{}, ()=>false, { ok: true }], ['没好好收尾', ()=>{}, ()=>true, { ok: false }], ['页面正看着某一课', ()=>{ bridge.current.moment = {}; }, ()=>true, { ok: true }], ['引擎没了', ()=>{ engine.alive = false; }, ()=>true, { ok: true }], ['停下时出错', ()=>{ bridge.rest = ()=>{ throw new Error('x'); }; }, ()=>true, { ok: true }]])('%s:照旧整个拆', async (name, change, keep, how)=>{
	const quiet = jest.spyOn(console, 'error').mockImplementation(()=>{});
	await enterSkyXR(bridge, { keep }, hold); change(); leave(how);
	expect(mockSkies[0].dispose).toHaveBeenCalledTimes(1); expect(mockRenderers[0].dispose).toHaveBeenCalledTimes(1); expect(hold.current).toBe(null); expect(bridge.sky).toBe(null); expect(mockOrder).not.toContain('睡下'); quiet.mockRestore();
});

test('叫不醒、备到一半出错:整个拆掉并报错', async ()=>{
	await enterSkyXR(bridge, { keep: ()=>true }, hold); leave(); pool.wakes = false;
	await expect(hold.current.enter({})).rejects.toThrow('叫不醒'); expect(hold.current).toBe(null); expect(mockSkies[0].dispose).toHaveBeenCalledTimes(1);
	pool.wakes = true; await enterSkyXR(bridge, { keep: ()=>true }, hold); mockRenderers.shift(); leave(); mockSkies[1].rouse.mockImplementationOnce(()=>Promise.reject(new Error('坏了')));
	await expect(hold.current.enter({})).rejects.toThrow('坏了'); expect(mockSkies[1].dispose).toHaveBeenCalledTimes(1); expect(mockEnter.calls).toHaveLength(2);
});

test('没有回收池(进沉浸以前就开着的那种):不留', async ()=>{ delete window.__horosaGlPool; await enterSkyXR(bridge, { keep: ()=>true }, hold); expect(last().target.staying()).toBe(false); leave(); expect(mockSkies[0].dispose).toHaveBeenCalledTimes(1); });
