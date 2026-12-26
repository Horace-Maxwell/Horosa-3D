// 进沉浸之前的备料:藏着的也编、也画,借来的显隐与图层原样放回;编不成的说出来;小画布与头显那张同一个样子。
import * as THREE from 'three';
import { createPace } from '../xr/pace';
import { maxAniso, quietShaders, warmUp } from '../xr/warmUp';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});

const LINK = 35714;
// 假显卡:compile 照 three 的走法(只编交来的那一样);每份材质一份着色器,ready 说了算;render 记下这一回画得到哪些
function card({ ready = ()=>true, broken = [] } = {}){
	const props = new Map(), seen = { compiled: [], fog: [], draws: [], targets: [], sent: [], asked: [] };
	let target = null;
	const r = {
		seen, outputColorSpace: THREE.SRGBColorSpace, debug: { checkShaderErrors: true }, xr: { isPresenting: false },
		properties: { get: (m)=>{ if(!props.has(m)){ props.set(m, {}); } return props.get(m); } },
		getContext: ()=>({ LINK_STATUS: LINK, getProgramParameter: (p, k)=>{ seen.asked.push([p, k]); return broken.indexOf(p) < 0; }, getProgramInfoLog: ()=>'少了个分号' }),
		compile: jest.fn((object, camera, scene)=>{
			const mats = new Set();
			seen.fog.push(!!scene.fog);
			object.traverse((o)=>{ if(o.material){ seen.compiled.push(o.name); mats.add(o.material); const p = { program: o.name, isReady: ()=>ready(o.name), getUniforms: jest.fn(), getAttributes: jest.fn() }; r.properties.get(o.material).currentProgram = p; } });
			return mats;
		}),
		initTexture: jest.fn((t)=>seen.sent.push(t.name)),
		getRenderTarget: ()=>target, setRenderTarget: jest.fn((t)=>{ target = t; if(t){ seen.targets.push(t); } }),
		render: jest.fn((scene, camera)=>{
			if(typeof scene.onBeforeRender === 'function'){ scene.onBeforeRender(r, scene, camera); }
			const on = [];
			(function walk(o){ if(!o.visible){ return; } if(o.material && o.layers.test(camera.layers)){ on.push(o.name); } o.children.forEach(walk); })(scene);
			seen.draws.push(on);
		}),
	};
	return r;
}
const mesh = (name, extra = {})=>Object.assign(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial()), { name }, extra);
const tex = (name, w, h)=>{ const t = new THREE.Texture({ width: w, height: h }); t.name = name; return t; };
function world(){
	const scene = new THREE.Scene(), closed = new THREE.Group(), a = mesh('露着的'), b = mesh('藏着的', { visible: false }), c = mesh('藏在关着的组里'), d = mesh('被顶替的');
	closed.visible = false; closed.add(c); d.layers.set(31);
	scene.add(a, b, closed, d);
	return { scene, closed, a, b, c, d, state: ()=>[a, b, closed, c, d].map((o)=>[o.visible, o.layers.mask, o.frustumCulled]) };
}
const quick = ()=>createPace({ sleep: ()=>Promise.resolve() });
// 加载画面开着
const shown = (more = {})=>{ let n = 0; return createPace({ xr: { picture: ()=>(n += 1), holding: ()=>({}) }, sleep: (ms)=>new Promise((ok)=>{ setTimeout(ok, ms > 10 ? 1 : 0); }), ...more }); };

test('藏着的、藏在关着的组里的都编、都画;被别的画法顶替掉的不碰;完了显隐、图层、剔除原样', async ()=>{
	const w = world(), r = card(), was = w.state();
	const out = await warmUp(r, w.scene, { pace: quick() });
	expect(out).toEqual({ programs: 3, late: 0, done: true });
	expect(r.seen.compiled.sort()).toEqual(['藏在关着的组里', '藏着的', '露着的'].sort());
	expect(r.compile).toHaveBeenCalledTimes(3);      // 一步一样
	expect([].concat(...r.seen.draws).sort()).toEqual(['藏在关着的组里', '藏着的', '露着的'].sort());      // 每样只画一回
	expect(w.state()).toEqual(was); expect(r.getRenderTarget()).toBe(null);
});
test('画的时候出错:照样原样放回;要紧的(strict)抛出来,不要紧的只记一笔', async ()=>{
	const w = world(), r = card(), was = w.state(), err = jest.spyOn(console, 'error').mockImplementation(()=>{});
	r.render.mockImplementation(()=>{ throw new Error('显存不够'); });
	await expect(warmUp(r, w.scene, { pace: quick(), strict: true })).rejects.toThrow('显存不够');
	expect(w.state()).toEqual(was); expect(r.getRenderTarget()).toBe(null);
	expect((await warmUp(r, w.scene, { pace: quick() })).done).toBe(false);
	expect(w.state()).toEqual(was); expect(err).toHaveBeenCalledTimes(1);
	err.mockRestore();
});
test('着色器编不成:strict 抛错、带上是哪一个与日志;不然记一笔接着备别的', async ()=>{
	const w = world(), err = jest.spyOn(console, 'error').mockImplementation(()=>{});
	await expect(warmUp(card({ broken: ['藏着的'] }), w.scene, { pace: quick(), strict: true })).rejects.toThrow('少了个分号');
	const out = await warmUp(card({ broken: ['藏着的'] }), w.scene, { pace: quick() });
	expect(out.done).toBe(true); expect(err).toHaveBeenCalledTimes(1);
	err.mockRestore();
});
test('小画布与头显那张一个样:四次采样、带深度、三维库认它当头显的、颜色空间同渲染器', async ()=>{
	const w = world(), r = card();
	await warmUp(r, w.scene, { pace: quick() });
	const t = r.seen.targets[0];
	expect([t.width, t.height, t.samples, t.depthBuffer, t.isXRRenderTarget, t.texture.colorSpace, t.texture.internalFormat]).toEqual([32, 32, 4, true, true, THREE.SRGBColorSpace, 'RGBA8']);
});
test('着色器在后台连:没连好不去问(一问主线程就停着等);等到头:有加载画面的接着备,从平面上点进来的收手', async ()=>{
	const w = world(); let n = 0;
	const r = card({ ready: ()=>(n += 1) > 9 }), out = await warmUp(r, w.scene, { pace: shown() });
	expect(out).toMatchObject({ late: 0, done: true });
	const slow = card({ ready: ()=>false }), a = await warmUp(slow, w.scene, { pace: quick(), linkMs: 20 });
	expect(a).toMatchObject({ late: 3, done: false }); expect(slow.seen.asked).toHaveLength(0); expect(slow.render).not.toHaveBeenCalled();
	const b = await warmUp(card({ ready: ()=>false }), w.scene, { pace: shown(), linkMs: 20 });
	expect(b).toMatchObject({ late: 3, done: true });
});
test('备着的工夫里着色器被删了(材质换掉了):不再问它、不白等到时限,别的照样备完', async ()=>{
	const w = world(), dead = new Set(); let n = 0; const r = card({ ready: (name)=>{ if(dead.has(name)){ throw new Error(`又去问删掉的「${name}」`); } n += 1; return n > 4; } });
	const progs = []; const { compile } = r; r.compile = jest.fn((...a)=>{ const mats = compile(...a); mats.forEach((m)=>progs.push(r.properties.get(m).currentProgram)); return mats; });
	const pace = shown(), { nap } = pace; pace.nap = (ms)=>{ if(!dead.size && progs.length){ dead.add(progs[0].program); progs[0].program = undefined; } return nap(ms); };
	const out = await warmUp(r, w.scene, { pace, linkMs: 60000 });
	expect(dead.size).toBe(1); expect(out).toMatchObject({ late: 0, done: true }); expect(progs[0].getUniforms).not.toHaveBeenCalled(); expect(progs[1].getUniforms).toHaveBeenCalled();
	expect(r.seen.asked.every(([p])=>!!p)).toBe(true);
});
test('到点就收手;半路不要了也收手', async ()=>{
	const w = world(), r = card();
	expect((await warmUp(r, w.scene, { pace: quick(), limit: 0 })).done).toBe(false);
	expect(r.compile).not.toHaveBeenCalled();
	let gone = false;
	r.compile.mockImplementationOnce(()=>{ gone = true; return new Set(); });
	expect((await warmUp(r, w.scene, { pace: createPace({ gone: ()=>gone }) })).done).toBe(false);
	expect(r.compile).toHaveBeenCalledTimes(1); expect(r.render).not.toHaveBeenCalled();
});
test('沉浸里不要的底色与雾:照没有雾的编,完了放回', async ()=>{
	const w = world(), r = card(), fog = w.scene.fog = new THREE.Fog(0, 1, 2), bg = w.scene.background = new THREE.Color(1, 1, 1);
	await warmUp(r, w.scene, { pace: quick(), bare: true });
	expect(r.seen.fog).toEqual([false, false, false]);
	expect(w.scene.fog).toBe(fog); expect(w.scene.background).toBe(bg);
	await warmUp(r, w.scene, { pace: quick() }); expect(r.seen.fog.slice(3)).toEqual([true, true, true]);
});
test('贴图一张一张传;藏着的带着大贴图:只编,不传不画(显存);hidden:false = 藏着的都不传不画', async ()=>{
	const w = world(); w.a.material.map = tex('小', 64, 64); w.b.material.map = tex('大', 1600, 1000); w.c.material.map = tex('中', 512, 512);
	const r = card(); await warmUp(r, w.scene, { pace: quick() });
	expect(r.seen.sent.sort()).toEqual(['中', '小'].sort()); expect([].concat(...r.seen.draws)).not.toContain('藏着的'); expect(r.seen.compiled).toContain('藏着的');
	const s = card(); await warmUp(s, w.scene, { pace: quick(), hidden: false });
	expect(s.seen.sent).toEqual(['小']); expect([].concat(...s.seen.draws)).toEqual(['露着的']); expect(s.seen.compiled).toHaveLength(3);
	const o = card(); await warmUp(o, w.scene, { pace: quick(), draw: false }); expect(o.render).not.toHaveBeenCalled(); expect(o.initTexture).not.toHaveBeenCalled();
});
// 主限法天球:宿主的字牌在场景的「开画之前」里被换成自己的一批,并记下原来的图层,退出时照它放回
test('场景自己挂了「开画之前」的活:先空画一遍让它做完再清点;真画时不再跑,记下的图层是真的', async ()=>{
	const w = world(), r = card(), masks = new Map(), late = mesh('换上来的一批');
	const adopt = w.scene.onBeforeRender = jest.fn(()=>{ if(!masks.has(w.a)){ masks.set(w.a, w.a.layers.mask); w.a.layers.set(31); w.scene.add(late); } });
	await warmUp(r, w.scene, { pace: quick() });
	expect(adopt).toHaveBeenCalledTimes(1);
	expect(masks.get(w.a)).toBe(1); expect(w.a.layers.mask).toBe(new THREE.Layers().set(31) || w.d.layers.mask);
	expect(r.seen.compiled).toContain('换上来的一批'); expect(r.seen.compiled).not.toContain('露着的');
	expect(w.scene.onBeforeRender).toBe(adopt);
});
test('没有编译这一步的渲染器(替身):什么都不做', async ()=>{
	expect(await warmUp({}, new THREE.Scene())).toEqual({ programs: 0, late: 0, done: false });
	expect(await warmUp(null, new THREE.Scene())).toEqual({ programs: 0, late: 0, done: false });
});
test('整页只问一次各向异性;着色器日志关了能放回,地址带 shaderlog 时照旧全问', ()=>{
	const mk = ()=>({ capabilities: { getMaxAnisotropy: jest.fn(()=>16) }, debug: { checkShaderErrors: true } }), a = mk(), b = mk(), ask = b.capabilities.getMaxAnisotropy;
	expect([maxAniso(a), maxAniso(b), b.capabilities.getMaxAnisotropy()]).toEqual([16, 16, 16]);
	expect(ask).not.toHaveBeenCalled(); expect(maxAniso({})).toBe(1);
	const loud = quietShaders(a); expect(a.debug.checkShaderErrors).toBe(false); loud(); expect(a.debug.checkShaderErrors).toBe(true);
	window.history.replaceState(null, '', '?shaderlog=1');
	quietShaders(b); expect(b.debug.checkShaderErrors).toBe(true);
	window.history.replaceState(null, '', '/');
	expect(()=>quietShaders({})()).not.toThrow();
});
