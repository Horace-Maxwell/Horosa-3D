// 3D 星盘进沉浸的那一场:两种画法各自装得上、场内互换不结束会话、换不成就换回来并说清楚;换中心算不出来仍看地心;量角;
// 「简洁」画法沉浸期间停了哪几样、退出后原样放回。
import { moreHintText } from '../xr/xrPanel';
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballEngine, paperPens, CHART } from './helpers/ballWorld';
import { STYLE_ARMILLARY, STYLE_PLAIN } from '../../components/astro3d/astro3dMain/sceneConst';
import { createChartTarget, lookReady, otherLook } from '../xr/skyball/chartTarget';
import { suspendPlain, rowLabels } from '../xr/skyball/plainLook';
import { createInspector } from '../xr/inspector';
import { Armillary } from '../xr/skyball/armillary';
import { setLang } from '../questI18n';
import { WORK_MS, createPace } from '../xr/pace';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

const LANGS = ['zh', 'en'];
let catalog, pens;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); });
afterEach(()=>{ pens.mockRestore(); setLang('en'); });

// 桌面版「简洁」引擎的样子:自己的场景、底色与雾、逐帧画、名牌的绘制钩子
const plainEngine = (bg = '#fffdf6')=>{
	const scene = new THREE.Scene(), group = new THREE.Group(), badge = new THREE.Sprite(new THREE.SpriteMaterial({ opacity: 0.3, transparent: true })), steadyHook = ()=>{};
	badge.onBeforeRender = steadyHook; group.add(badge); scene.add(group);
	scene.background = new THREE.Color(bg); scene.fog = new THREE.Fog(new THREE.Color(bg), 1, 10);
	const a = {
		radius: 100, scene, camera: new THREE.PerspectiveCamera(), renderer: {}, chartObj: { chart: { objects: [] } }, chartMode: 'geo', disposed: false, planetMap: new Map(), aspectGroup: null, houseGroup: group, axesGroup: null, wake: jest.fn(),
		getPlanetsAry: ()=>[], getCenterMode: undefined, steadyHook, badge,
		steady: jest.fn((s)=>{ s.onBeforeRender = steadyHook; return s; }),
	};
	Object.setPrototypeOf(a, { render(){ this.drawn = (this.drawn || 0) + 1; }, canMorph: ()=>true, layoutLabels(){ this.laid = true; }, applyBackground(){ this.scene.background = new THREE.Color(bg); this.scene.fog = new THREE.Fog(new THREE.Color(bg), 1, 10); }, applyFocus(){} });
	return a;
};
function world({ look = STYLE_ARMILLARY, later = 3 } = {}){
	const made = { [STYLE_ARMILLARY]: ()=>ballEngine(catalog), [STYLE_PLAIN]: ()=>plainEngine() };
	const main = { state: { look, centerMode: 'geo' }, chart3dRef: { astro3d: made[look]() }, wait: 0, stuck: false };
	main.changeLook = jest.fn((to)=>{ const old = main.chart3dRef.astro3d; main.state.look = to; if(old && old.dispose){ old.dispose(); } else if(old){ old.disposed = true; } main.chart3dRef.astro3d = null; main.wait = later; });
	main.changeCenterMode = jest.fn((k)=>{ main.state.centerMode = k; });
	const renderer = { compile: jest.fn(), initTexture: jest.fn(), copyTextureToTexture: jest.fn() }, session = createChartTarget({ main, renderer });
	const services = { state: {}, said: [], shown: null, say: (s)=>{ if(s){ services.said.push(s); } }, close: jest.fn(()=>{ services.shown = null; }), show: jest.fn((t)=>{ services.shown = t; }), lookAt: jest.fn((f)=>{ services.at = f(); }), refreshPanel: jest.fn() };
	const { target } = session, ctx = { now: 1000, dt: 0, real: 0, head: { x: 0, y: 1.6, z: 0 }, gaze: { x: 0, y: 0, z: -1 }, headUp: { x: 0, y: 1, z: 0 }, lens: 1, frames: 0, mode: 'inside' };
	const step = (n = 1, dt = 0.05)=>{ for(let i = 0; i < n; i += 1){ if(main.wait > 0 && (main.wait -= 1) === 0 && !main.stuck){ main.chart3dRef.astro3d = made[main.state.look](); } Object.assign(ctx, { now: ctx.now + dt * 1000, dt, real: dt, frames: ctx.frames + 1 }); target.beforeFrame(ctx); target.scene.updateMatrixWorld(true); target.afterPlace(ctx); } };
	const start = ()=>{ session.mount(main.state.look); const resume = target.suspend(); target.onStart(services); step(); return resume; };
	// 换画法要备几十帧:走到换完为止,返回走了几帧
	const settle = (each)=>{ let n = 0; do{ step(1, 1 / 72); n += 1; if(each){ each(n); } }while(target.probe.chart().swapping && n < 1500); return n; };
	return { main, session, target, services, ctx, step, settle, start, renderer };
}

describe('两种画法装进同一场', ()=>{
	test('浑天仪:可以装了才装;自己有地面,锁星时地不歪;场景里只有它', ()=>{
		const w = world();
		expect(lookReady(w.main, STYLE_ARMILLARY)).toBe(true); expect(lookReady(w.main, STYLE_PLAIN)).toBe(false);
		w.start();
		expect(w.target.radius).toBe(1);
		expect(w.target.scene.children.map((o)=>o.name)).toEqual(['quest-skyball']);
		expect(w.services.state.ground).toBe(false);
		expect(w.target.views.inside.lock).toBe('yaw');
		expect(w.renderer.compile).toHaveBeenCalled();      // 开场前先编译好,进来不顿
		w.session.close();
		expect(w.target.scene.children).toHaveLength(0);
	});
	test('简洁:整套场景搬进来、缩成半径 1;要的底色交给会话(浅色主题的字是深的);地面照旧', ()=>{
		const w = world({ look: STYLE_PLAIN }), a = w.main.chart3dRef.astro3d;
		w.start();
		expect(a.scene.parent.scale.x).toBeCloseTo(0.01, 9);
		expect(a.scene.background).toBe(null); expect(a.scene.fog).toBe(null);
		expect(`#${w.target.scene.background.getHexString()}`).toBe(`#${new THREE.Color('#fffdf6').getHexString()}`);
		expect(w.services.state.ground).toBe(true);
		expect(w.target.views).toBe(null);
		w.session.close();
		expect(a.scene.parent).toBe(null); expect(a.scene.background).toBeTruthy();
	});
	test('场内换画法:不结束会话,等新的好了装进来,拿走旧的;再换回来也行', ()=>{
		const w = world();
		w.start();
		w.target.panel.pages('home'); w.target.panel.act(`ball:look:${STYLE_PLAIN}`);
		expect(w.target.panel.pages('home')).toMatchObject({ swapping: true, ball: true, run: { on: false } });      // 没换完:面板照旧是浑天仪那几颗,由首页按住
		expect(w.main.changeLook).toHaveBeenCalledWith(STYLE_PLAIN);
		expect(w.target.alive()).toBe(true);      // 换到一半没有内容也不算没了
		expect(w.services.said.pop()).toBe('正在换成简洁画法…');
		w.settle();
		expect(w.target.probe.chart()).toEqual(expect.objectContaining({ look: STYLE_PLAIN, swapping: false }));
		expect(w.services.state.ground).toBe(true); expect(w.services.refreshPanel).toHaveBeenCalled(); expect(w.target.panel.pages('home').swapping).toBeUndefined();
		w.target.panel.act(`ball:look:${STYLE_ARMILLARY}`); w.settle();
		expect(w.target.probe.chart()).toEqual(expect.objectContaining({ look: STYLE_ARMILLARY, swapping: false }));
		expect(w.target.scene.children.map((o)=>o.name)).toEqual(['quest-skyball']);
		expect(w.target.scene.background.getHex()).toBe(0);
		w.session.close();
	});
	test('会话开着时换成浑天仪:一帧备一小段,备齐以前不露面、不写半截,露面那一帧字都写好了', ()=>{
		const w = world({ look: STYLE_PLAIN }), seen = [], built = [];
		w.start();
		// 真的渲染器:编译交给后台,过几帧才说编好
		const asked = new Map();
		w.renderer.properties = { get: (m)=>({ currentProgram: { isReady: ()=>{ asked.set(m, (asked.get(m) || 0) + 1); return asked.get(m) > 5; } } }) };
		w.renderer.compile.mockReset(); w.renderer.compile.mockImplementation((o)=>{ const set = new Set(); o.traverse((x)=>{ if(x.material){ set.add(x.material); } }); built.push(set.size); return set; });
		w.target.panel.act(`ball:look:${STYLE_ARMILLARY}`);
		const frames = w.settle(()=>{ const root = w.target.scene.children.find((o)=>o.name === 'quest-skyball'); seen.push(!!root && root.visible); });
		expect(frames).toBeGreaterThan(20); expect(frames).toBeLessThan(600);
		expect(seen.indexOf(true)).toBe(seen.length - 1);
		expect(built.every((n)=>n === 1)).toBe(true); expect(built.length).toBe(asked.size);
		const x = w.target.probe.chart();
		expect(x).toEqual(expect.objectContaining({ look: STYLE_ARMILLARY, swapping: false })); expect(x.words).toBeGreaterThan(50); expect(x.lines).toBeGreaterThan(500);
		expect(w.services.said.length).toBe(1);
		w.session.close();
	});
	test('备到一半就退出、或宿主又换了引擎:半成品收干净,不留在场景里', ()=>{
		const half = ()=>{ const w = world({ look: STYLE_PLAIN }); w.start(); w.target.panel.act(`ball:look:${STYLE_ARMILLARY}`); w.step(9, 1 / 72); expect(w.target.probe.chart().swapping).toBe(true); return w; };
		const a = half(); a.session.close(); expect(a.target.scene.children).toHaveLength(0);
		const b = half(), e = b.main.chart3dRef.astro3d;
		e.dispose(); b.main.chart3dRef.astro3d = ballEngine(catalog); b.settle();
		expect(b.target.probe.chart()).toEqual(expect.objectContaining({ look: STYLE_ARMILLARY, swapping: false }));
		expect(b.target.scene.children.map((o)=>o.name)).toEqual(['quest-skyball']);
		b.session.close();
	});
	test('宿主换了引擎、重新装时浑天仪的着色器编不成:换成简洁画法,说一声,不留一片空的', ()=>{
		const w = world(), gl = { LINK_STATUS: 1, getProgramParameter: jest.fn(()=>false) }, log = jest.spyOn(console, 'error').mockImplementation(()=>{});
		w.start(); w.renderer.getContext = ()=>gl; w.renderer.properties = { get: ()=>({ currentProgram: { program: {}, isReady: ()=>true } }) };
		w.renderer.compile.mockReset(); w.renderer.compile.mockImplementation((o)=>{ const set = new Set(); o.traverse((x)=>{ if(x.material){ set.add(x.material); } }); return set; });
		w.main.chart3dRef.astro3d.dispose(); w.main.chart3dRef.astro3d = ballEngine(catalog); w.settle();
		expect(w.main.changeLook).toHaveBeenCalledWith(STYLE_PLAIN); expect(w.target.probe.chart()).toMatchObject({ look: STYLE_PLAIN, swapping: false }); expect(w.services.said.join()).toMatch(/没能打开|could not open/);
		log.mockRestore(); w.session.close();
	});
	test('换不成、退回原来那种:原因留着,不跟着「换好了」一起擦掉', ()=>{
		const w = world(), told = [], log = jest.spyOn(console, 'error').mockImplementation(()=>{}); w.start(); w.services.tell = (t, s)=>told.push([t, s]); w.services.say = jest.fn();
		w.renderer.compile.mockImplementation(()=>{ if(w.main.state.look === STYLE_PLAIN){ throw new Error('编不成'); } return null; });
		w.target.panel.act(`ball:look:${STYLE_PLAIN}`); w.settle();
		expect(w.target.probe.chart()).toMatchObject({ look: STYLE_ARMILLARY, swapping: false }); expect(told).toHaveLength(1); expect(told[0][0]).toMatch(/简洁画法没能打开|plain look could not open/); expect(told[0][1]).toBeGreaterThan(8);
		expect(w.services.say).not.toHaveBeenCalledWith('', 0); log.mockRestore(); w.session.close();
	});
	test('两种都画不出来:说清楚,再点一次照样能重来', ()=>{
		const w = world({ look: STYLE_PLAIN }), told = [], log = jest.spyOn(console, 'error').mockImplementation(()=>{}); w.start(); w.services.tell = (t)=>told.push(t);
		w.renderer.compile.mockImplementation(()=>{ throw new Error('没内存了'); }); w.target.panel.act(`ball:look:${STYLE_ARMILLARY}`); w.settle();
		expect(w.target.scene.children).toHaveLength(0); expect(told[told.length - 1]).toMatch(/画不出来|will not draw/);
		w.renderer.compile.mockImplementation(()=>null); w.target.panel.act(`ball:look:${STYLE_ARMILLARY}`); w.settle();
		expect(w.target.probe.chart()).toMatchObject({ look: STYLE_ARMILLARY, swapping: false }); expect(w.target.scene.children.length).toBeGreaterThan(0); log.mockRestore(); w.session.close();
	});
	test('提示第三页照画法说:简洁画法拖不动日月,就不提', ()=>{
		const a = world(); a.start(); expect(moreHintText(a.target.hints.more)).toMatch(/太阳|Sun/); a.session.close();
		const b = world({ look: STYLE_PLAIN }); b.start(); expect(moreHintText(b.target.hints.more)).not.toMatch(/太阳|Sun/); expect(moreHintText(b.target.hints.more)).toMatch(/相位线|aspect line/); b.session.close();
	});
	test('等不到新画法:八秒后换回原来那种,说清楚', ()=>{
		const w = world();
		w.start(); w.main.stuck = true;
		w.target.panel.act(`ball:look:${STYLE_PLAIN}`);
		w.step(170); w.main.stuck = false;
		expect(w.services.said).toContain('简洁画法没能打开,换回浑天仪');
		expect(w.main.changeLook).toHaveBeenLastCalledWith(STYLE_ARMILLARY);
		w.main.wait = 1; w.settle();
		expect(w.target.probe.chart().look).toBe(STYLE_ARMILLARY); expect(w.target.probe.chart().swapping).toBe(false);
		w.session.close();
	});
	test('新画法装不起来(着色器编不过):同样换回去', ()=>{
		const w = world({ look: STYLE_PLAIN }), err = jest.spyOn(console, 'error').mockImplementation(()=>{});
		w.start();
		w.renderer.compile.mockImplementationOnce(()=>{ throw new Error('shader'); });
		w.target.panel.act(`ball:look:${STYLE_ARMILLARY}`); w.settle();
		expect(w.services.said).toContain('浑天仪没能打开,换回简洁画法');
		expect(w.target.probe.chart().look).toBe(STYLE_PLAIN);
		err.mockRestore(); w.session.close();
	});
	test('宿主自己换掉了引擎(出错重挂):当场重新装上', ()=>{
		const w = world();
		w.start();
		w.main.chart3dRef.astro3d.dispose(); w.main.chart3dRef.astro3d = ballEngine(catalog);
		w.settle();
		expect(w.target.probe.chart()).toEqual(expect.objectContaining({ look: STYLE_ARMILLARY, swapping: false }));
		w.session.close();
	});
	test('退出:交还的那一下把平面引擎原样放回', ()=>{
		const w = world(), resume = w.start(), e = w.main.chart3dRef.astro3d;
		expect(Object.prototype.hasOwnProperty.call(e, 'paint')).toBe(true);
		resume();
		expect(Object.prototype.hasOwnProperty.call(e, 'paint')).toBe(false);
		expect(w.target.scene.children).toHaveLength(0);
		expect(otherLook(STYLE_PLAIN)).toBe(STYLE_ARMILLARY);
	});
});

// 换模块进来:在加载画面后面一小步一小步备好(见 pace、warmUp),头一帧就画得出来
describe('开场分步备', ()=>{
	const quick = (more = {})=>createPace({ sleep: ()=>Promise.resolve(), ...more });
	const enter = (w)=>{ const { target, services } = w, { scene } = target, resume = target.suspend(); target.onStart(services); scene.position.set(0, 1.6, 0); scene.scale.setScalar(4); return resume; };
	const armOf = (w)=>w.target.scene.children.find((o)=>o.name === 'quest-skyball');
	test('浑天仪:分成好多小步,没有一步是整座造完;不要头位;备完了才露面,字都写好', async ()=>{
		const w = world(), poses = jest.spyOn(Armillary.prototype, 'pose'), warm = jest.spyOn(Armillary.prototype, 'warm'), build = jest.spyOn(Armillary.prototype, 'build');
		let turns = 0, t = 0;
		const pace = createPace({ clock: ()=>(t += WORK_MS * 0.7), sleep: ()=>{ turns += 1; const a = armOf(w); if(a){ expect([turns, a.visible && !w.target.probe.chart().words]).toEqual([turns, false]); } return Promise.resolve(); } });
		await w.session.open(STYLE_ARMILLARY, pace);
		expect(turns).toBeGreaterThan(10); expect(build.mock.calls.length).toBeGreaterThan(9);
		expect(poses).not.toHaveBeenCalled(); expect(warm).not.toHaveBeenCalled();
		expect(armOf(w).visible).toBe(true); expect(w.target.probe.chart()).toMatchObject({ look: STYLE_ARMILLARY, inside: true, swapping: false }); expect(w.target.probe.chart().words).toBeGreaterThan(50);
		expect(w.renderer.compile).toHaveBeenCalled();
		w.session.close(); expect(w.target.scene.children).toHaveLength(0);
		[poses, warm, build].forEach((x)=>x.mockRestore());
	});
	test.each(['zh', 'en'])('进来以后名字不挪(%s):头一秒里排出来的与备好的是同一份;告诉它房间没露着也不重排', async (lang)=>{
		setLang(lang);
		const w = world(), rebuild = jest.spyOn(Armillary.prototype, 'rebuild');
		let arm = null; const spy = jest.spyOn(Armillary.prototype, 'begin').mockImplementation(function(now){ arm = this; spy.mockRestore(); this.begin(now); });
		await w.session.open(STYLE_ARMILLARY, quick());
		const built = rebuild.mock.calls.length, { words, layout } = w.target.probe.chart(), resume = enter(w);
		// 头一帧球还摆在缺省的高度,第二帧才挪到量出来的头那里(人坐着、站着差不少):不许照头一帧排
		w.target.room(null); w.target.scene.position.y = 1.25; w.step(1, 1 / 72); w.target.scene.position.y = 1.6; w.step(1, 1 / 72);
		const at = ()=>arm.placed.map((h)=>`${h.g.id}|${h.a}|${h.s}`).sort(), first = at();
		expect(first.length).toBeGreaterThan(50); expect(w.target.probe.chart().words).toBe(words);
		w.step(100, 1 / 72);
		const then = new Set(at()), moved = first.filter((k)=>!then.has(k));
		expect(moved).toEqual([]);
		expect(w.target.probe.chart().layout).toBeLessThanOrEqual(layout + 1);      // 照头一帧那个高度没排过(排了就是三回)
		expect(rebuild.mock.calls.length).toBe(built);
		resume(); w.session.close(); rebuild.mockRestore();
	});
	test('半路不要了(会话没了、模块关了):抛出来,备到一半的收干净,平面引擎原样放回', async ()=>{
		for(const stop of [1, 6, 14]){
			const w = world(), e = w.main.chart3dRef.astro3d, had = Object.prototype.hasOwnProperty.call(e, 'emit');
			let n = 0, held = {}, t = 0;
			const pace = createPace({ xr: { holding: ()=>held }, clock: ()=>(t += WORK_MS * 0.7), sleep: ()=>{ n += 1; if(n === stop){ held = null; } return Promise.resolve(); } });
			await expect(w.session.open(STYLE_ARMILLARY, pace)).rejects.toMatchObject({ name: 'AbortError' });      // eslint-disable-line no-await-in-loop
			w.session.close();
			expect([stop, w.target.scene.children.length, Object.prototype.hasOwnProperty.call(e, 'emit')]).toEqual([stop, 0, had]);
		}
	});
	test('着色器编不成:抛出来;关掉这一场,换另一种照样装得上', async ()=>{
		const w = world(), gl = { LINK_STATUS: 1, getProgramParameter: ()=>false, getProgramInfoLog: ()=>'编不过' }, props = new Map();
		Object.assign(w.renderer, { getContext: ()=>gl, properties: { get: (m)=>{ if(!props.has(m)){ props.set(m, { currentProgram: { program: {}, isReady: ()=>true } }); } return props.get(m); } }, compile: jest.fn((o)=>{ const s2 = new Set(); o.traverse((x)=>{ if(x.material){ s2.add(x.material); } }); return s2; }) });
		await expect(w.session.open(STYLE_ARMILLARY, quick())).rejects.toThrow('编不过');
		w.session.close(); expect(w.target.scene.children).toHaveLength(0);
		gl.getProgramParameter = ()=>true;
		w.main.changeLook(STYLE_PLAIN); w.main.wait = 1; w.main.chart3dRef.astro3d = plainEngine();
		await w.session.open(STYLE_PLAIN, quick());
		expect(w.target.probe.chart().look).toBe(STYLE_PLAIN); expect(w.target.scene.children).toHaveLength(1);
		w.session.close();
	});
	test('简洁:照没有雾、没有底色的编,完了底色还在(会话来取)', async ()=>{
		const w = world({ look: STYLE_PLAIN }), fog = [];
		w.renderer.compile.mockImplementation((o, c, scene)=>{ fog.push(!!scene.fog); });
		await w.session.open(STYLE_PLAIN, quick());
		expect(fog.length).toBeGreaterThan(0); expect(fog.some(Boolean)).toBe(false);
		expect(w.target.scene.background).toBeTruthy(); expect(w.target.scene.fog).toBeTruthy();
		w.session.close();
	});
	test('两张照片来得及就等一下,一直不来最多等零点几秒', async ()=>{
		const w = world(), pics = jest.spyOn(Armillary.prototype, 'pictures').mockImplementation(()=>new Promise(()=>{}));
		let f = 0, t = 0;
		const pace = createPace({ xr: { picture: ()=>(f += 1), holding: ()=>({}) }, clock: ()=>(t += 1), sleep: (ms)=>{ t += ms; return Promise.resolve(); } });
		await w.session.open(STYLE_ARMILLARY, pace);
		expect(pics).toHaveBeenCalledTimes(1); expect(w.target.probe.chart().words).toBeGreaterThan(50);
		w.session.close();
		pics.mockClear(); const v = world(); await v.session.open(STYLE_ARMILLARY, quick()); expect(pics).not.toHaveBeenCalled(); v.session.close();      // 从平面上点进来:不等
		pics.mockRestore();
	});
});

describe('这一场里能做的', ()=>{
	test('换中心:交给宿主去算;算好了刷新面板,退回地心时说一声', ()=>{
		const w = world(), e = w.main.chart3dRef.astro3d;
		w.start();
		w.target.panel.act('ball:centre:mars');
		expect(w.main.changeCenterMode).toHaveBeenCalledWith('mars');
		w.step(3); expect(w.services.said).toEqual([]);      // 还在算
		w.main.state.centerMode = 'geo'; w.step(10);      // 宿主没算出来,自己退回了
		expect(w.services.said).toEqual(['这个中心没算出来,仍看地心']);
		w.target.panel.act('ball:centre:helio');
		e.getCenterMode = ()=>'helio'; w.services.refreshPanel.mockClear(); w.step(2);
		expect(w.services.refreshPanel).toHaveBeenCalled();
		w.session.close();
	});
	test('量角:点两处报出相距几度,再点一处重新量;关掉就清掉', ()=>{
		const w = world(), e = w.main.chart3dRef.astro3d;
		w.start();
		const ad = w.target.inspect(), pick = (ref)=>ad.select({ key: ref, ref });
		w.target.panel.act('ball:measure');
		pick('p:zenith'); pick('w:90');
		expect(w.services.said.pop()).toBe('相距 90°00′');
		expect(e.measure).toHaveLength(2);
		pick('b:Sun'); expect(e.measure).toEqual(['b:Sun']);
		w.target.panel.act('ball:measure'); expect(e.measure).toBe(null);
		w.session.close();
	});
	test('量角:指着圈、带、地平环、圈名也量得到(记指着的那一处),没有一下是白点的', ()=>{
		const w = world(), e = w.main.chart3dRef.astro3d;
		w.target.scene.position.set(0, 1.6, 0); w.target.scene.scale.setScalar(4); e.cam.az = 0; w.start();
		const ad = w.target.inspect(), D = Math.PI / 180, missed = [], kinds = new Set();
		w.target.panel.act('ball:measure');
		for(let alt = 3; alt < 88; alt += 4){
			for(let az = 0; az < 360; az += 6){
				const d = { x: Math.cos(alt * D) * Math.sin(az * D), y: Math.sin(alt * D), z: -Math.cos(alt * D) * Math.cos(az * D) }, ray = { origin: { ...w.ctx.head }, direction: d }, t = ad.pick(ray, 1) || ad.emptyPick(ray);
				e.measure = []; ad.select(t);
				if(e.measure.length !== 1){ missed.push(t.ref); continue; }
				kinds.add(t.ref.slice(0, 2));
				// 记下的就是指着的那个方向(星体、字牌认它自己,可能偏开几度)
				if(t.ref.charAt(0) === 'c'){ const v = e.where(e.measure[0]); expect(v[0] * d.x + v[2] * d.y - v[1] * d.z).toBeGreaterThan(Math.cos(0.5 * D)); }
			}
		}
		expect(missed).toEqual([]); expect(kinds.has('c:')).toBe(true);
		w.session.close();
	});
	test('量角:量完接着从刚才那颗量起也行;同一下扳机抖成两下不算两处', ()=>{
		const w = world(), e = w.main.chart3dRef.astro3d;
		w.start();
		// 与真的一样走信息卡那一套:点过的还选中着,再点它就不再报给这边
		const ins = createInspector(w.target.inspect(), { clock: ()=>w.ctx.now / 1000 }), click = (ref)=>ins.trigger({ key: ref, ref }, null);
		w.services.close = ()=>ins.close(); w.services.selected = ()=>ins.selected;
		w.target.panel.act('ball:measure');
		click('b:Sun'); expect(e.measure).toEqual(['b:Sun']); expect(ins.selected).toBe(null);
		click('b:Sun'); expect(e.measure).toEqual(['b:Sun']);
		w.step(20); click('b:Moon'); expect(e.measure).toEqual(['b:Sun', 'b:Moon']);
		click('b:Moon'); expect(e.measure).toEqual(['b:Sun', 'b:Moon']);
		w.step(20); click('b:Moon'); expect(e.measure).toEqual(['b:Moon']);
		w.session.close();
	});
	test('开着的卡片:相位走出容许度、宫暂时不画、点不在了,都说清楚,不露内部编号', ()=>{
		LANGS.forEach((lang)=>{
			setLang(lang);
			const w = world(), e = w.main.chart3dRef.astro3d;
			w.start();
			const ad = w.target.inspect(), refs = e.aspects.map((a)=>`r:${a.a}|${a.b}|${a.asp}`).concat(['h:5', 'b:Moon']);
			const before = refs.map((ref)=>ad.detail({ key: ref, ref }));
			before.forEach((d)=>expect(d.rows.length + (d.list ? 1 : 0)).toBeGreaterThan(0));
			e.setOffset(24); e.now.cusps = null; delete e.now.byId.Moon;
			let gone = 0;
			refs.forEach((ref, i)=>{
				const d = ad.detail({ key: ref, ref });
				expect(d.title).toBe(before[i].title); expect(d.title).not.toMatch(/[|:]/);
				if(!d.rows.length && !d.list){ gone += 1; expect(d.subtitle).toBeTruthy(); expect(d.kicker).toBeTruthy(); if(lang === 'en'){ expect(`${d.subtitle}${d.kicker}`).not.toMatch(/[\u3400-\u9fff]/); } }
			});
			expect(gone).toBeGreaterThan(5);
			w.session.close();
		});
	});
	test('换了命盘:新盘里没有的那个相位,卡片收起来;还在的留着', ()=>{
		const w = world(), e = w.main.chart3dRef.astro3d;
		w.start();
		const [gone, kept] = e.aspects.map((a)=>`r:${a.a}|${a.b}|${a.asp}`), next = (drop)=>{ const table = { ...CHART.aspects.normalAsp }; Object.keys(table).forEach((k)=>{ table[k] = ['Exact', 'Applicative', 'Separative'].reduce((m, p)=>({ ...m, [p]: (table[k][p] || []).filter((x)=>![`r:${k}|${x.id}|${x.asp}`, `r:${x.id}|${k}|${x.asp}`].includes(drop)) }), {}); }); return { ...CHART, aspects: { normalAsp: table } }; };
		w.services.selected = ()=>w.services.shown;
		const swap = (drop)=>{ e.setChart({ chartObj: next(drop), planetDisp: e.disp, chartDisp: [], fields: {} }); w.step(3); };
		w.services.show({ key: kept, ref: kept }); w.services.close.mockClear(); swap(gone);
		expect(w.services.close).not.toHaveBeenCalled();
		w.services.show({ key: gone, ref: gone }); swap(gone);
		expect(w.services.close).toHaveBeenCalled(); expect(w.services.shown).toBe(null);
		w.session.close();
	});
	test('站在球里换成差二十小时的一张盘:先请画面暗一下,全黑那一帧才换;会话给不出这一项就当场换;从外面看平着转', ()=>{
		const next = (h)=>({ ...CHART, chart: { ...CHART.chart, date: { ...(CHART.chart.date || {}), jd: 2461397.283576389 + h / 24 } } });
		[[true, 'inside'], [false, 'inside'], [true, 'orb']].forEach(([can, mode])=>{
			const w = world(), e = w.main.chart3dRef.astro3d;
			w.start(); w.ctx.mode = mode; w.step();
			let dark = false;
			if(can){ w.services.dip = jest.fn(()=>dark); }
			e.setChart({ chartObj: next(-20), planetDisp: e.disp, chartDisp: [], fields: {} });
			const was = e.offset; expect(was).toBeCloseTo(20, 3);
			w.step(4, 1 / 72);
			if(mode === 'orb'){ expect(w.services.dip).not.toHaveBeenCalled(); expect(e.offset).toBeLessThan(was); expect(e.offset).toBeGreaterThan(0); }
			else if(can){ expect(w.services.dip).toHaveBeenCalledTimes(4); expect(e.offset).toBe(was); dark = true; w.step(1, 1 / 72); expect(e.offset).toBe(0); w.step(3); expect(w.services.dip).toHaveBeenCalledTimes(5); }
			else { expect(e.offset).toBe(0); }
			w.session.close();
		});
	});
	test('快放时告诉会话天是钉着的:锁定着的先不跟;停下来、慢放、换成简洁画法都不算', ()=>{
		const w = world();
		w.start(); expect(w.target.still()).toBe(false);
		w.target.panel.act('ball:play:two'); expect(w.target.still()).toBe(false);
		w.target.panel.act('ball:play:week'); expect(w.target.still()).toBe(true);
		w.target.panel.act('ball:play:stop'); expect(w.target.still()).toBe(false);
		w.target.panel.act(`ball:look:${STYLE_PLAIN}`); expect(w.target.still()).toBe(false); w.settle(); expect(w.target.still()).toBe(false);
		w.session.close();
	});
	test('星历没取到的三种情形各说各的,两种语言', ()=>{
		LANGS.forEach((lang)=>{
			setLang(lang);
			const w = world(), e = w.main.chart3dRef.astro3d;
			w.start(); e.store.find = ()=>null; e.store.ensure = ()=>{ e.store.failed = { message: 'x' }; };
			e.setOffset(24 * 60); w.step(400);
			expect(w.services.said).toEqual([lang === 'zh' ? '行星位置没取到,换个时刻再试' : 'Could not load the planets; try another time']);
			w.session.close();
		});
	});
	test('星历一直取不到:停下来,说一声', ()=>{
		const w = world(), e = w.main.chart3dRef.astro3d;
		w.start();
		e.store.find = ()=>null; e.store.ensure = ()=>{ e.store.failed = { message: 'x' }; };
		w.target.panel.act('ball:play:day'); w.step(400);
		expect(e.playing).toBe(false); expect(w.services.said).toEqual(['星历没取到,停在这一刻']);
		w.session.close();
	});
	test('找:打开那一样的卡片,把它转到面前', ()=>{
		const w = world();
		w.start();
		w.target.panel.act('ball:find:b:Venus');
		expect(w.services.shown).toEqual({ key: 'b:Venus', ref: 'b:Venus' });
		expect(Number.isFinite(w.services.at.x)).toBe(true);
		w.session.close();
	});
	test('相位线两种画法都拨得响:浑天仪的线随拨随藏,停了放回', ()=>{
		const w = world();
		w.start();
		const list = w.target.strings();
		expect(list.length).toBeGreaterThan(3);
		list.forEach((s)=>{ expect(s.ids).toHaveLength(2); expect(s.freqs.every((f)=>f > 0)).toBe(true); expect(Math.hypot(s.a.x - s.b.x, s.a.y - s.b.y, s.a.z - s.b.z)).toBeGreaterThan(0); });
		const info = ()=>w.target.probe.chart().lines, was = info();
		list[0].hide(true); w.step(); expect(info()).toBeLessThan(was);
		list[0].hide(false); w.step(); expect(info()).toBe(was);
		w.session.close();
	});
});

describe('换走了留着不拆(见 keep.js)', ()=>{
	// 真的换走:收尾时停下;同一套再开一场
	const stayOf = (w, over = {})=>{ const s = { asked: 0, staying: ()=>true, leave: jest.fn((how)=>{ if(!how.ok || !w.session.canRest()){ return false; } w.session.rest(); return true; }), ...over }; w.session.stayBy(s); return s; };
	const snap = (w)=>{ const e = w.main.chart3dRef.astro3d, x = w.target.probe.chart(), arm = w.arm(); return { offset: e.offset, playing: e.playing, back: e.back, pick: e.pick, focus: e.focus, measure: e.measure, look: x.look, inside: x.inside, lines: x.lines, marks: x.marks, turn: [arm.turnIn, arm.turnOut, arm.spin].map((v)=>Math.round(v * 1e6)), sky: Array.from(arm.frames.data).map((v)=>Math.round(v * 1e4)), text: arm.placed.map((h)=>`${h.g.id}|${h.g.t || ''}`).sort() }; };
	const make = ()=>{ const w = world(); w.arm = ()=>w.target.scene.children.find((o)=>o.name === 'quest-skyball') && w.armNow; const real = Armillary.prototype.begin, spy = jest.spyOn(Armillary.prototype, 'begin').mockImplementation(function begin(now){ w.armNow = this; real.call(this, now); }); w.done = ()=>{ spy.mockRestore(); w.session.close(); }; return w; };

	test('走开前拨过时间、点过星、量过角、站到外面看:停下就全放回;叫醒后头几帧画的与头一回进来一模一样', async ()=>{
		const w = make(), s = stayOf(w); w.session.mount(STYLE_ARMILLARY); const seat = ()=>{ w.target.scene.position.set(0, 1.6, 0); w.target.scene.scale.setScalar(4); };      // 平时由 threeXR 摆:球心在头上
		let resume = w.target.suspend(); w.target.onStart(w.services); seat(); w.step(30);
		const cold = snap(w), { panel } = w.target, e = w.main.chart3dRef.astro3d, arm = w.armNow;
		w.ctx.mode = 'orb'; w.target.onView('orb'); w.step(3); e.setOffset(31); e.back = -1; e.play(true); w.step(4); e.select('b:Moon'); w.session.chart.setMeasure(true); arm.spin = 1; w.step(2);
		expect(snap(w)).not.toEqual(cold);
		resume({ ok: true, rt: null }); expect(s.leave).toHaveBeenCalledWith({ ok: true, rt: null });
		expect(w.target.scene.children).toHaveLength(1); expect([e.offset, e.playing, e.measure, e.pick, e.back]).toEqual([0, false, null, 'b:Sun', 1]); expect(w.target.panel).not.toBe(panel);
		// 停着的时候平面那边一笔不画
		const drawn = jest.spyOn(Object.getPrototypeOf(e), 'paint'); e.invalidate(); e.frame(5); expect(drawn).not.toHaveBeenCalled(); drawn.mockRestore();
		await w.session.rouse(); resume = w.target.suspend(); w.ctx.mode = 'inside'; w.target.onStart(w.services); seat(); w.step(30);
		expect(w.armNow).toBe(arm); expect(snap(w)).toEqual(cold);
		resume({ ok: false }); expect(w.target.scene.children).toHaveLength(0); w.done();
	});
	test('待了很久才走:后来才出现的名字,换回来照样看得见 —— 每块字几时出现照的是同一只钟,不往回拨', async ()=>{
		const w = make(); stayOf(w); w.session.mount(STYLE_ARMILLARY); const seat = ()=>{ w.target.scene.position.set(0, 1.6, 0); w.target.scene.scale.setScalar(4); };
		let resume = w.target.suspend(); w.target.onStart(w.services); seat(); w.step(30);
		w.ctx.now += 180000; w.step(2);      // 三分钟过去,字全当此刻才出现
		const arm = w.armNow, both = [arm.fixed, arm.moving], clock = (s)=>s.u.u_time.value, dim = ()=>both.reduce((n, s)=>n + Array.from(s.shown.values()).filter((v)=>v.to === 1 && s.level(v, clock(s)) < 1).length, 0);
		both.forEach((s)=>{ const all = Array.from(s.shown.values()).map((v)=>v.hit); s.shown.clear(); s.show(all, clock(s)); });
		expect(arm.fixed.shown.size + arm.moving.shown.size).toBeGreaterThan(5); expect(dim()).toBeGreaterThan(5); w.step(30); expect(dim()).toBe(0);
		const at = clock(arm.fixed); resume({ ok: true, rt: null });
		w.ctx.now += 20000; await w.session.rouse(); resume = w.target.suspend(); w.target.onStart(w.services); seat(); w.step(30);
		expect(w.armNow).toBe(arm); expect(clock(arm.fixed)).toBeGreaterThan(at + 20); expect(dim()).toBe(0);
		resume({ ok: false }); w.done();
	});
	test('停不住的:简洁画法、正换画法、换了中心、手里那张盘还没画上、没进成 —— 照旧整个拆', ()=>{
		const plain = world({ look: STYLE_PLAIN }); plain.start(); expect(plain.session.canRest()).toBe(false); plain.session.close();
		const w = make(); stayOf(w); w.start(); expect(w.session.canRest()).toBe(true);
		w.main.props = { value: { chart: {} } }; expect(w.session.canRest()).toBe(false); w.main.props = undefined;
		w.main.state.centerMode = 'Sun'; expect(w.session.canRest()).toBe(false); w.main.state.centerMode = 'geo';
		w.target.panel.act(`ball:look:${STYLE_PLAIN}`); expect(w.session.canRest()).toBe(false); w.done();
		const b = make(); stayOf(b); const resume = b.start(); resume({ ok: false }); expect(b.target.scene.children).toHaveLength(0); b.done();
		const c = make(), none = c.start(); expect(c.target.staying()).toBe(false); none({ ok: true }); expect(c.target.scene.children).toHaveLength(0); c.done();
	});
	test('停着的工夫宿主把引擎拆了:叫醒时报错,不拿一台死的去画', async ()=>{
		const w = make(); stayOf(w); w.start()({ ok: true }); w.main.chart3dRef.astro3d.dispose();
		await expect(w.session.rouse()).rejects.toThrow(/还没画好/); w.done();
	});
});

describe('「简洁」画法:沉浸期间停哪几样', ()=>{
	test('不画、不走补间、不按平面镜头排名牌;名牌的绘制钩子撤掉;退出后逐样放回', ()=>{
		const a = plainEngine(), hook = a.steadyHook, resume = suspendPlain(a);
		a.render(); expect(a.drawn).toBeUndefined();
		expect(a.canMorph()).toBe(false);
		a.layoutLabels(); expect(a.laid).toBeUndefined();
		expect(Object.prototype.hasOwnProperty.call(a.badge, 'onBeforeRender')).toBe(false);
		expect(a.badge.material.opacity).toBe(1);      // 平面排版退淡过的放回原浓淡
		a.applyBackground(); expect(a.scene.background).toBe(null);      // 重建时又设一遍也不盖住房间
		resume();
		a.render(); expect(a.drawn).toBe(1);
		expect(a.canMorph()).toBe(true);
		expect(a.badge.onBeforeRender).toBe(hook);
		expect(a.scene.background).toBeTruthy(); expect(a.scene.fog).toBeTruthy();
	});
	test('站在球心:度数、星座、宫号各排一行挂在黄道线下面,四轴在上面;盘重建后重标,没换就不再走一遍', ()=>{
		const g = (...names)=>{ const o = new THREE.Group(); names.forEach((n)=>{ const s = new THREE.Sprite(); s.name = n; o.add(s); }); return o; };
		const a = { wheelGroup: g('ringNumber', ''), houseGroup: g(''), axesGroup: g('') }, seen = {}, side = (o)=>o.children.map((s)=>s.userData.labelSide);
		rowLabels(a, seen);
		const [number, sign] = side(a.wheelGroup), [house] = side(a.houseGroup), [axis] = side(a.axesGroup);
		expect([number.side, sign.side, house.side, axis.side]).toEqual(['below', 'below', 'below', 'above']);
		expect(number.gap).toBeLessThan(sign.gap); expect(sign.gap).toBeLessThan(house.gap);
		const walk = jest.spyOn(a.wheelGroup, 'traverse'); rowLabels(a, seen); expect(walk).not.toHaveBeenCalled();
		a.houseGroup = g(''); rowLabels(a, seen); expect(side(a.houseGroup)[0].side).toBe('below');
	});
	test('换中心时星体飞去的位置按这套场景自己的坐标算:装在缩小、挪开的壳里也不会挤到中心;算完照旧装在壳里', ()=>{
		const a = plainEngine(), mesh = new THREE.Group(), shell = new THREE.Group(), got = [];
		mesh.position.set(80, 0, -60); a.scene.add(mesh); shell.scale.setScalar(0.01); shell.position.set(0, 1.4, -1.25); shell.add(a.scene); shell.updateMatrixWorld(true);
		Object.getPrototypeOf(a).startCenterTransition = function go(c, st){ got.push([this === a, c, st, mesh.getWorldPosition(new THREE.Vector3()).toArray()]); };
		const resume = suspendPlain(a);
		a.startCenterTransition('geo', null);
		expect(got).toEqual([[true, 'geo', null, [80, 0, -60]]]);
		expect(a.scene.parent).toBe(shell);
		expect(mesh.getWorldPosition(new THREE.Vector3()).x).toBeCloseTo(0.8, 9);
		resume(); expect(Object.prototype.hasOwnProperty.call(a, 'startCenterTransition')).toBe(false);
	});
	test('已经释放的不去碰', ()=>{ const a = plainEngine(), resume = suspendPlain(a); a.disposed = true; resume(); expect(a.scene.background).toBe(null); });
});
