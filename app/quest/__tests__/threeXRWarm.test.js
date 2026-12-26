// 换模块进来的:手、面板、房间的黑底、加粗的线在换上图层之前先备好,加载画面还画着;最多备半秒。
// 从平面上点进来的不等;备到一半会话没了、模块关了,照「开场途中」的规矩收干净。
import * as THREE from 'three';
import { enterThreeXR } from '../xr/threeXR';
import { createSessionKeeper } from '../xr/sessionKeeper';
import { setLang } from '../questI18n';
import { fakeCtx, fakeHead, fakeRenderer, fakeSession } from './helpers/xrRoom';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return Object.assign({}, m.exports, jest.requireActual('./helpers/fatLines').fatLines(m.exports));      // 粗线那几个模块在测试里与 three 指着同一个空壳:一处给齐
});

let realContext;
beforeAll(()=>{ setLang('zh'); realContext = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = fakeCtx; });
afterAll(()=>{ HTMLCanvasElement.prototype.getContext = realContext; setLang('en'); });
afterEach(()=>{ delete window.__horosaXRProbe; });

const rest = (ms = 0)=>new Promise((r)=>{ setTimeout(r, ms); });
// ready = 显卡编好没有
function world({ relayed = true, ready = ()=>true, target = {}, onEnd, opts = {} } = {}){
	const session = Object.assign(fakeSession(), { renderState: {}, dispatchEvent(){}, updateRenderState(){}, requestAnimationFrame: ()=>1, cancelAnimationFrame(){} }), order = [];
	const renderer = fakeRenderer(fakeHead()), props = new Map(), draw = renderer.render, painter = { ready: Promise.resolve(), frames: 0, stopped: false, release(){ order.push('加载画面交出'); }, stop(){ painter.stopped = true; } };
	const ticking = setInterval(()=>{ painter.frames += 1; }, 5);
	Object.assign(renderer, {
		capabilities: { getMaxAnisotropy: ()=>16 }, outputColorSpace: THREE.SRGBColorSpace,
		properties: { get: (m)=>{ if(!props.has(m)){ props.set(m, {}); } return props.get(m); } },
		compile: jest.fn((o)=>{ order.push('编'); const s = new Set(); o.traverse((x)=>{ if(x.material){ s.add(x.material); renderer.properties.get(x.material).currentProgram = { isReady: ready }; } }); return s; }),
		initTexture: jest.fn(),
		render: jest.fn((...a)=>{ if(!renderer.xr.enabled){ order.push('试画'); } return draw(...a); }),
	});
	renderer.xr.setSession = jest.fn(()=>{ order.push('换上图层'); return Promise.resolve(); });
	const xr0 = { requestSession: ()=>Promise.resolve(session) }, keeper = createSessionKeeper({ xr: xr0, doc: null, setTimer: ()=>0, clearTimer(){} });
	if(relayed){ keeper.adopt(session, painter); }
	const scene = new THREE.Scene(), line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]), new THREE.LineBasicMaterial());
	scene.add(line);
	const t = { renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 1, legible: { widthPx: 2, opacityFloor: 0.5 }, ...target };
	const done = enterThreeXR(t, { xr: keeper.xr, onEnd, ...opts });
	done.catch(()=>{});
	return { session, order, renderer, painter, keeper, scene, line, done, off: ()=>clearInterval(ticking) };
}
const until = async (f, ms = 3000)=>{ const t0 = Date.now(); while(!f() && Date.now() - t0 < ms){ await rest(5); } expect(f()).toBeTruthy(); };      // eslint-disable-line no-await-in-loop

test('换模块交来的会话:先编、先试画,再换上图层;加粗的线也在里头;头一帧才开始画', async ()=>{
	const w = world();
	await until(()=>w.renderer.loop);
	expect(w.order.indexOf('试画')).toBeGreaterThan(w.order.indexOf('编'));
	expect(w.order.lastIndexOf('试画')).toBeLessThan(w.order.indexOf('换上图层'));
	expect(w.renderer.compile.mock.calls.length).toBeGreaterThan(3);
	expect(w.line.children).toHaveLength(1);      // 换成粗线了
	expect(w.renderer.getRenderTarget()).toBe(null); expect(w.renderer.xr.enabled).toBe(true);
	w.session.end(); expect(w.line.children).toHaveLength(0);
	w.off();
});
test('显卡一直不说编好:最多备半秒就往下走', async ()=>{
	const w = world({ ready: ()=>false }), t0 = Date.now();
	await until(()=>w.renderer.loop);
	expect(Date.now() - t0).toBeLessThan(1200); expect(w.order).toContain('换上图层');
	w.session.end(); w.off();
});
test('从平面上点进来的:只交代去编,不等、不试画', async ()=>{
	const w = world({ relayed: false, ready: ()=>false });
	await rest();
	expect(w.order).toEqual(['编', '换上图层']); expect(w.renderer.loop).toBeTruthy();
	w.session.end(); w.off();
});
test('备到一半会话没了:场景还原、只通知一次、不往死会话上换图层', async ()=>{
	const onEnd = jest.fn(), w = world({ ready: ()=>false, onEnd, target: { suspend: ()=>()=>{ w.order.push('放回'); } } });
	await until(()=>w.order.includes('编'));
	w.session.end();
	await w.done;
	expect(w.order).not.toContain('换上图层'); expect(w.renderer.loop).toBe(null); expect(w.renderer.xr.enabled).toBe(false);
	expect(w.order.filter((x)=>x === '放回')).toHaveLength(1); expect(onEnd).toHaveBeenCalledTimes(1); expect(w.scene.children).toEqual([w.line]);
	w.off();
});
test('备到一半模块关了:报错交还,会话关掉', async ()=>{
	let live = true;
	const w = world({ ready: ()=>false, target: { alive: ()=>live } }), ended = jest.spyOn(w.session, 'end');
	await until(()=>w.order.includes('编'));
	live = false;
	await expect(w.done).rejects.toThrow('模块已关闭');
	expect(w.order).not.toContain('换上图层'); expect(ended).toHaveBeenCalled(); expect(w.renderer.loop).toBe(null);
	w.off();
});
test('有探针时逐帧回调掐表:头一帧记下来', async ()=>{
	window.__horosaXRProbe = {};
	const w = world();
	await until(()=>w.renderer.loop);
	w.renderer.loop(1000, {}); w.renderer.loop(1014, {});
	expect(window.__horosaXRProbe.long().calls[0]).toMatchObject({ n: 1 });
	w.session.end(); w.off();
});

describe('刚叫醒的那一套(见 keep.js)', ()=>{
	test('贴图、着色器都在:只交代一声就换图层,不试画、不等加载画面的节拍;加粗的线照样先备好', async ()=>{
		const w = world({ ready: ()=>false, opts: { warm: true } }), t0 = Date.now(); await until(()=>w.renderer.loop);
		expect(Date.now() - t0).toBeLessThan(200); expect(w.order).not.toContain('试画'); expect(w.order).toContain('换上图层'); expect(w.line.children).toHaveLength(1); w.session.end(); expect(w.line.children).toHaveLength(0); w.off();
	});
	test('手里还是上一回的头位:位姿没来的那几帧不画;来了就照实采信,两三帧就开始亮', async ()=>{
		window.__horosaXRProbe = {}; const w = world({ opts: { warm: true } }); w.renderer.xr.getReferenceSpace = ()=>({ addEventListener(){}, removeEventListener(){} }); await until(()=>w.renderer.loop); w.renderer.render.mockClear();
		w.renderer.loop(1000, { getViewerPose: ()=>null }); w.renderer.loop(1014, { getViewerPose: ()=>null }); expect(w.renderer.render).not.toHaveBeenCalled();
		const dark = []; for(let i = 0; i < 12; i += 1){ w.renderer.loop(1028 + i * 14, { getViewerPose: ()=>({ views: [] }) }); dark.push(window.__horosaXRProbe.dark()); }
		expect(w.renderer.render).toHaveBeenCalled(); expect(dark.slice(0, 2)).toEqual([1, 1]); expect(dark[2]).toBeLessThan(1); expect(dark[11]).toBe(0); w.session.end(); w.off();
	});
	test('收尾时告诉模块:好好走完了没有、头显那张画布是哪一张;要留着就先占住着色器', async ()=>{
		const how = [], staying = jest.fn(()=>true), w = world({ target: { staying, suspend: ()=>(x)=>how.push(x) } }); await until(()=>w.renderer.loop); w.renderer.loop(1000, {}); w.session.end();
		expect(how).toHaveLength(1); expect(how[0].ok).toBe(true); expect(how[0]).toHaveProperty('rt'); expect(staying).toHaveBeenCalledTimes(1); w.off();
	});
});
