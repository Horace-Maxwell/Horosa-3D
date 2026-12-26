// 沉浸模式(两个星盘模块;天文馆那一路见 threeXRSky.test.js):进入时把场景摆好、按手柄转动缩放;面板的开合 / 点选;退出后场景变换与渲染器状态原样还原。
import { enterThreeXR, handDots } from '../xr/threeXR';

// jest 里 three 走全局万能 stub(真 three 进不了 jest,见 jest.config.js);本测试只用到向量 / 四元数 / 场景,给一份够用的最小实现
jest.mock('three', ()=>{
	class Vector3{
		constructor(x = 0, y = 0, z = 0){ this.x = x; this.y = y; this.z = z; }
		set(x, y, z){ this.x = x; this.y = y; this.z = z; return this; }
		setScalar(v){ return this.set(v, v, v); }
		copy(v){ return this.set(v.x, v.y, v.z); }
		add(v){ return this.set(this.x + v.x, this.y + v.y, this.z + v.z); }
		clone(){ return new Vector3(this.x, this.y, this.z); }
		toArray(){ return [this.x, this.y, this.z]; }
	}
	class Quaternion{
		constructor(x = 0, y = 0, z = 0, w = 1){ this.x = x; this.y = y; this.z = z; this.w = w; }
		set(x, y, z, w){ this.x = x; this.y = y; this.z = z; this.w = w; return this; }
		setFromAxisAngle(a, t){ const s = Math.sin(t / 2); this.x = a.x * s; this.y = a.y * s; this.z = a.z * s; this.w = Math.cos(t / 2); return this; }
		copy(q){ this.x = q.x; this.y = q.y; this.z = q.z; this.w = q.w; return this; }
		clone(){ return new Quaternion(this.x, this.y, this.z, this.w); }
		toArray(){ return [this.x, this.y, this.z, this.w]; }
	}
	class Object3D{
		constructor(){ this.position = new Vector3(); this.quaternion = new Quaternion(); this.scale = new Vector3(1, 1, 1); this.rotation = { x: 0, y: 0, z: 0 }; this.matrixAutoUpdate = true; this.children = []; this.visible = true; this.userData = {}; this.parent = null; this._ls = {}; this.matrixWorld = { setPosition(){} }; }
		add(o){ this.children.push(o); o.parent = this; return this; }
		remove(o){ this.children = this.children.filter((c)=>c !== o); o.parent = null; return this; }
		lookAt(){}
		worldToLocal(v){ return v; }
		addEventListener(t, fn){ (this._ls[t] = this._ls[t] || []).push(fn); }
		removeEventListener(t, fn){ this._ls[t] = (this._ls[t] || []).filter((f)=>f !== fn); }
		dispatchEvent(ev){ (this._ls[ev.type] || []).forEach((fn)=>fn({ ...ev, target: this })); }
	}
	class BufferAttribute{ constructor(array, n){ this.array = array; this.n = n; } setXYZ(i, x, y, z){ this.array.set([x, y, z], i * this.n); } setW(i, w){ this.array[i * this.n + 3] = w; } }
	class Geo{ constructor(...args){ this.args = args; this.attributes = {}; this.dispose = jest.fn(); } setFromPoints(){ return this; } setAttribute(k, v){ this.attributes[k] = v; return this; } }
	class Mat{ constructor(o){ Object.assign(this, o || {}); this.dispose = jest.fn(); } }
	class Mesh extends Object3D{ constructor(geometry, material){ super(); this.geometry = geometry; this.material = material; } }
	class CanvasTexture{ constructor(c){ this.image = c; this.dispose = jest.fn(); } }
	// 射线命中由测试指定:global.__xrHitFor(controller) → { which: 'panel' | 'handle', uv } | null
	// (或旧式 global.__xrHit / __xrUv:所有手柄同一个命中)。板按宽度认:面板 1.04 米、把手 0.22 米
	class Raycaster{
		setFromXRController(c){ this.c = c; }
		intersectObjects(objs){
			const spec = global.__xrHitFor ? global.__xrHitFor(this.c) : (global.__xrHit ? { which: global.__xrHit, uv: global.__xrUv } : null);
			if(!spec){ return []; }
			const o = objs.find((m)=>m.geometry && m.geometry.args[0] === (spec.which === 'panel' ? 1.04 : 0.22));
			return o ? [{ object: o, uv: spec.uv || { x: 0.5, y: 0.5 }, distance: 1.1, point: new Vector3(0, 1, -1) }] : [];
		}
	}
	// 只记平移与缩放:关节点的矩阵用得到的就这两样
	class Matrix4{
		constructor(){ this.at = [0, 0, 0]; this.s = 1; }
		copy(o){ this.at = [...o.at]; this.s = o.s; return this; }
		scale(v){ this.s *= v.x; return this; }
	}
	class InstancedMesh extends Object3D{
		constructor(geometry, material, count){ super(); this.geometry = geometry; this.material = material; this.count = count; this.set = []; this.instanceMatrix = { setUsage(){} }; }
		setMatrixAt(i, m){ this.set[i] = { at: [...m.at], s: m.s }; }
		dispose(){ this.disposed = true; }
	}
	return {
		Matrix4, InstancedMesh,
		Vector3, Quaternion, Scene: Object3D, Group: Object3D, PerspectiveCamera: Object3D, Mesh, Line: Mesh,
		BufferAttribute, PlaneGeometry: Geo, CircleGeometry: Geo, RingGeometry: Geo, BufferGeometry: Geo, SphereGeometry: Geo,
		MeshBasicMaterial: Mat, LineBasicMaterial: Mat, CanvasTexture, Raycaster,
		SRGBColorSpace: 'srgb', DoubleSide: 2,
	};
});
const THREE = require('three');
import { readSticks, dz } from '../xr/xrSupport';
import { PANEL_W, PANEL_H } from '../xr/xrPanel';
import { setLang } from '../questI18n';

const noop = ()=>{};
const XR_FRAME = {};   // 头显帧(内容测试里用不到,只要不是空)
// jsdom 没有 2D 画布:给一份够画板用的假上下文(没列出的绘图方法一律空跑;渐变返回能 addColorStop 的对象)
const fakeCtx = ()=>new Proxy({ measureText: (t)=>({ width: `${t}`.length * 30 }) }, {
	get: (o, k)=>(k in o ? o[k] : ()=>({ addColorStop: noop })),
	set: (o, k, v)=>{ o[k] = v; return true; },
});
let origGetContext;
beforeAll(()=>{ setLang('zh'); origGetContext = HTMLCanvasElement.prototype.getContext; });
beforeEach(()=>{
	HTMLCanvasElement.prototype.getContext = fakeCtx;   // jsdom 没有 2D 画布:给一份够画板用的假上下文
	global.__xrHit = null; global.__xrUv = null; global.__xrHitFor = null;
});
afterAll(()=>{ HTMLCanvasElement.prototype.getContext = origGetContext; });

function fakeSession(){
	const ls = {};
	return {
		inputSources: [],
		ls,
		addEventListener(t, fn){ (ls[t] = ls[t] || []).push(fn); },
		removeEventListener(t, fn){ ls[t] = (ls[t] || []).filter((f)=>f !== fn); },
		ends: 0,
		end(){ this.ends += 1; if(this.ends > 1){ return Promise.reject(new Error('InvalidStateError')); } (ls.end || []).forEach((fn)=>fn()); return Promise.resolve(); },
	};
}
function fakeRefSpace(){
	const ls = {};
	return { ls, addEventListener(t, fn){ (ls[t] = ls[t] || []).push(fn); }, removeEventListener(t, fn){ ls[t] = (ls[t] || []).filter((f)=>f !== fn); }, fire(t){ (ls[t] || []).forEach((fn)=>fn()); } };
}
function fakeRenderer(){
	const refSpace = fakeRefSpace();
	return {
		autoClear: true,
		loop: null,
		renders: 0,
		refSpace,
		xr: {
			enabled: false, setReferenceSpaceType: jest.fn(), setSession: jest.fn(()=>Promise.resolve()),
			setFramebufferScaleFactor: jest.fn(), setFoveation: jest.fn(),
			controllers: [],
			getController(i){ if(!this.controllers[i]){ this.controllers[i] = new THREE.Group(); } return this.controllers[i]; },
			getReferenceSpace: ()=>refSpace,
		},
		// 头显的帧带 XRFrame(three 的 XR 循环交第二个参数);测试里默认交一个空帧,raw 是原样的回调
		setAnimationLoop(fn){ this.raw = fn; this.loop = fn ? (t, f = XR_FRAME)=>fn(t, f) : null; },
		render(){ this.renders += 1; },
	};
}

const step = (renderer, session, t, pad)=>{ session.inputSources = pad ? [{ gamepad: pad }] : []; renderer.loop(t); };
const pad = (axes = [0, 0, 0, 0], pressed = [])=>({ axes, buttons: [0, 1, 2, 3, 4, 5].map((i)=>({ pressed: pressed.includes(i) })) });
const yawOf = (q)=>2 * Math.atan2(q.y, q.w);

test('进入:默认站在球心(半径 4 米、球心对准头);摇杆分段转、缩放;A 切到捧在面前(摆在当前正前方);退出后全部还原', async ()=>{
	const scene = new THREE.Scene();
	scene.position.set(1, 2, 3);
	const camera = new THREE.PerspectiveCamera();
	const renderer = fakeRenderer();
	const session = fakeSession();
	const xr = { requestSession: jest.fn(()=>Promise.resolve(session)) };
	const wake = jest.fn();
	const onEnd = jest.fn();
	const done = enterThreeXR({ renderer, scene, camera, radius: 400, wake }, { xr, onEnd });
	await new Promise((r)=>setTimeout(r, 0));
	expect(xr.requestSession).toHaveBeenCalledWith('immersive-vr', expect.objectContaining({ optionalFeatures: expect.arrayContaining(['local-floor', 'hand-tracking']) }));
	// 清晰度:分辨率比例与注视点要在 setSession 之前设(three 在会话中改分辨率只报警告、不生效);注视点压到轻档
	expect(renderer.xr.setFramebufferScaleFactor).toHaveBeenCalledWith(1);   // 测试环境取不到原生比例 = 1
	expect(renderer.xr.setFramebufferScaleFactor.mock.invocationCallOrder[0]).toBeLessThan(renderer.xr.setSession.mock.invocationCallOrder[0]);
	expect(renderer.xr.setFoveation.mock.calls[0][0]).toBeLessThan(0.5);
	expect(renderer.xr.setFoveation.mock.invocationCallOrder[0]).toBeLessThan(renderer.xr.setSession.mock.invocationCallOrder[0]);
	expect(renderer.xr.enabled).toBe(true);
	expect(scene.scale.x).toBeCloseTo(0.01, 6);        // 4 米 / 400
	expect(scene.position.toArray()).toEqual([0, 1.5, 0]);   // 球心 = 默认头位

	// 第三帧起取实测头位(坐姿 1.2 米),球心跟过去一次
	renderer.xr.getCamera = ()=>({ position: { x: 0.1, y: 1.2, z: -0.05 } });
	step(renderer, session, 1000, pad());
	step(renderer, session, 1016, pad());
	step(renderer, session, 1032, pad());
	expect(scene.position.toArray()).toEqual([0.1, 1.2, -0.05]);
	renderer.xr.getCamera = ()=>({ position: { x: 9, y: 9, z: 9 } });   // 之后头怎么动,球不跟
	step(renderer, session, 1048, pad());
	expect(scene.position.toArray()).toEqual([0.1, 1.2, -0.05]);

	// 站在球心:摇杆向右推满 = 人往右转一步 30°(天球绕竖轴 +30°,正前方的星挪到左边);按住不连转;
	// 向上推 = 放大镜(站在球心时缩放整个天球角度不变、看不出变化,所以不再缩放天球)
	step(renderer, session, 1148, pad([0, 0, 1, -1]));
	expect(yawOf(scene.quaternion)).toBeCloseTo(Math.PI / 6, 6);
	expect(scene.scale.x).toBeCloseTo(0.01, 9);
	step(renderer, session, 1164, pad([0, 0, 1, 0]));
	expect(yawOf(scene.quaternion)).toBeCloseTo(Math.PI / 6, 6);
	step(renderer, session, 1180, pad());
	step(renderer, session, 1196, pad([0, 0, 1, 0]));
	expect(yawOf(scene.quaternion)).toBeCloseTo(Math.PI / 3, 6);
	expect(renderer.renders).toBeGreaterThan(0);

	// A:切到捧在面前 —— 大小复位,球摆在此刻头位的正前方 1.25 米、低 0.2 米(不是开场时的世界 −Z)
	step(renderer, session, 1212, pad([0, 0, 0, 0], [4]));
	expect(scene.scale.x).toBeCloseTo(0.55 / 400, 8);
	expect(scene.position.toArray().map((v)=>Number(v.toFixed(6)))).toEqual([9, 8.8, 9 - 1.25]);
	// 按住不放不会来回切
	step(renderer, session, 1228, pad([0, 0, 0, 0], [4]));
	expect(scene.scale.x).toBeCloseTo(0.55 / 400, 8);
	// 松开再按:切回球心 —— 球心挪到人现在的头上(走动过之后再站到球心,不会站在旧位置旁边)
	step(renderer, session, 1244, pad());
	step(renderer, session, 1260, pad([0, 0, 0, 0], [4]));
	expect(scene.scale.x).toBeCloseTo(0.01, 6);
	expect(scene.position.toArray()).toEqual([9, 9, 9]);

	session.end();
	await done;
	expect(onEnd).toHaveBeenCalledTimes(1);
	expect(wake).toHaveBeenCalled();
	expect(renderer.loop).toBe(null);
	expect(renderer.xr.enabled).toBe(false);
	expect(renderer.autoClear).toBe(true);
	expect(scene.position.toArray()).toEqual([1, 2, 3]);
	expect(scene.scale.toArray()).toEqual([1, 1, 1]);
	expect(scene.quaternion.toArray()).toEqual([0, 0, 0, 1]);
	expect(session.ls.inputsourceschange).toEqual([]);
	expect(renderer.refSpace.ls.reset).toEqual([]);
});

test('头不动时按 A 换到捧在面前:不会当帧被判成「走进球里」又弹回站在球心', async ()=>{
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	const session = fakeSession();
	const xr = { requestSession: jest.fn(()=>Promise.resolve(session)) };
	const done = enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr });
	await new Promise((r)=>setTimeout(r, 0));
	renderer.xr.getCamera = ()=>({ position: { x: 0, y: 1.6, z: 0 } });   // 头一直在原地(真机上就是这样)
	for(let i = 0; i < 4; i += 1){ step(renderer, session, 1000 + i * 16, pad()); }
	expect(scene.position.toArray()).toEqual([0, 1.6, 0]);
	step(renderer, session, 1100, pad([0, 0, 0, 0], [4]));
	step(renderer, session, 1116, pad());
	step(renderer, session, 1132, pad());
	expect(scene.scale.x).toBeCloseTo(0.55 / 400, 8);
	expect(scene.position.z).toBeCloseTo(-1.25, 6);
	session.end();
	await done;
});

test('捧在面前:放大时球心往外推,球面离脸始终留出余地;摇杆在这一档平滑转', async ()=>{
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	const session = fakeSession();
	enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 550 }, { xr: { requestSession: ()=>Promise.resolve(session) }, view: 'orb' });
	await new Promise((r)=>setTimeout(r, 0));
	expect(scene.scale.x).toBeCloseTo(0.001, 6);
	expect(scene.position.toArray().map((v)=>Number(v.toFixed(6)))).toEqual([0, 1.3, -1.25]);
	let t = 1000;
	for(let i = 0; i < 80; i += 1){
		step(renderer, session, t += 50, pad([0, 0, 0.5, -1]));   // 一路放大到上限,同时向右慢转
	}
	const r = 0.55 * (scene.scale.x * 550 / 0.55);   // 当前球半径(米)
	const dist = Math.abs(scene.position.z);
	expect(r).toBeGreaterThan(1.5);
	expect(dist - r).toBeGreaterThanOrEqual(0.45 - 1e-9);
	const yaw = yawOf(scene.quaternion);
	expect(yaw).toBeLessThan(-0.5);
	expect(Math.abs(yaw / (Math.PI / 6) - Math.round(yaw / (Math.PI / 6)))).toBeGreaterThan(1e-3);   // 不是 30° 的整步
	session.end();
});

test('开场失败(参考空间不支持):场景与渲染器原样还原、会话关掉、错误抛给调用方;之后会话真结束也不再通知', async ()=>{
	const scene = new THREE.Scene();
	scene.position.set(1, 2, 3);
	const renderer = fakeRenderer();
	renderer.autoClear = false;
	renderer.xr.setSession = jest.fn(()=>Promise.reject(new Error('local-floor 不支持')));
	const session = fakeSession();
	const onEnd = jest.fn();
	const wake = jest.fn();
	await expect(enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400, wake }, { xr: { requestSession: ()=>Promise.resolve(session) }, onEnd })).rejects.toThrow('local-floor 不支持');
	await new Promise((r)=>setTimeout(r, 0));
	expect(session.ends).toBe(1);
	expect(renderer.xr.enabled).toBe(false);
	expect(renderer.autoClear).toBe(false);
	expect(renderer.loop).toBe(null);
	expect(scene.position.toArray()).toEqual([1, 2, 3]);
	expect(scene.scale.toArray()).toEqual([1, 1, 1]);
	expect(wake).toHaveBeenCalledTimes(1);   // 会话收完尾、画布尺寸放回后补画一次(还原时不先补:那时画布还会被 three 的收尾改掉)
	expect(onEnd).not.toHaveBeenCalled();   // 已以报错交还:不再「结束」一次,免得把调用方随后新开的会话也当成结束
});

test('等授权时模块已被卸掉:拿到会话立刻关掉,不碰渲染器', async ()=>{
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	renderer.xr.setSession = jest.fn();
	const session = fakeSession();
	let live = true;
	await expect(enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400, alive: ()=>live }, { xr: { requestSession: ()=>{ live = false; return Promise.resolve(session); } } })).rejects.toThrow('模块已关闭');
	expect(session.ends).toBe(1);
	expect(renderer.xr.setSession).not.toHaveBeenCalled();
	expect(renderer.xr.enabled).toBe(false);
});

test('画不出面板(拿不到画布):不进,还原并报错(用手时进去了也没法退出)', async ()=>{
	HTMLCanvasElement.prototype.getContext = ()=>null;
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	const session = fakeSession();
	const onEnd = jest.fn();
	await expect(enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(session) }, onEnd })).rejects.toThrow('沉浸面板画不出来');
	await new Promise((r)=>setTimeout(r, 0));
	expect(renderer.xr.setSession).not.toHaveBeenCalled();
	expect(session.ends).toBe(1);
	expect(onEnd).not.toHaveBeenCalled();
	expect(scene.scale.toArray()).toEqual([1, 1, 1]);
});

test('开场途中会话被系统结束:还原一次,不再把场景摆出去', async ()=>{
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	const session = fakeSession();
	renderer.xr.setSession = jest.fn(()=>{ session.end(); return Promise.resolve(); });
	const onEnd = jest.fn();
	await enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(session) }, onEnd });
	expect(onEnd).toHaveBeenCalledTimes(1);
	expect(renderer.loop).toBe(null);
	expect(scene.scale.toArray()).toEqual([1, 1, 1]);
});

test('开场途中会话结束、开场又报错:只以报错交还,不再另发「结束」', async ()=>{
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	const session = fakeSession();
	renderer.xr.setSession = jest.fn(()=>{ session.end(); return Promise.reject(new Error('参考空间拿不到')); });
	const onEnd = jest.fn();
	await expect(enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(session) }, onEnd })).rejects.toThrow('参考空间拿不到');
	await new Promise((r)=>setTimeout(r, 0));
	expect(onEnd).not.toHaveBeenCalled();
});

test('开场途中模块被卸掉:不挂帧循环,还原并关会话', async ()=>{
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	const session = fakeSession();
	let live = true;
	renderer.xr.setSession = jest.fn(()=>{ live = false; return Promise.resolve(); });
	const onEnd = jest.fn();
	await expect(enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400, alive: ()=>live }, { xr: { requestSession: ()=>Promise.resolve(session) }, onEnd })).rejects.toThrow('模块已关闭');
	await new Promise((r)=>setTimeout(r, 0));
	expect(session.ends).toBe(1);
	expect(renderer.loop).toBe(null);
	expect(scene.scale.toArray()).toEqual([1, 1, 1]);
	expect(onEnd).not.toHaveBeenCalled();
});

test('开场失败:等旧会话真关掉再报错交还(调用方立刻再进时不撞上还没结束的旧会话)', async ()=>{
	const renderer = fakeRenderer();
	renderer.xr.setSession = jest.fn(()=>Promise.reject(new Error('上下文切不过去')));
	const session = fakeSession();
	let closed = false;
	session.end = ()=>new Promise((r)=>setTimeout(()=>{ closed = true; r(); }, 30));
	await expect(enterThreeXR({ renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(session) } })).rejects.toThrow('上下文切不过去');
	expect(closed).toBe(true);
});

test('开场在 three 记下画布尺寸之前失败(它收尾会 setPixelRatio(null)、setSize(0,0)):收完尾后画布尺寸放回进入前', async ()=>{
	const renderer = fakeRenderer();
	let ratio = 2;
	let size = { x: 800, y: 600 };
	renderer.getPixelRatio = ()=>ratio;
	renderer.getSize = (v)=>v.set(size.x, size.y);
	renderer.setPixelRatio = jest.fn((r)=>{ ratio = r; });
	renderer.setSize = jest.fn((w, h)=>{ size = { x: w, y: h }; });
	const session = fakeSession();
	renderer.xr.setSession = jest.fn(()=>{
		// 照 three 0.185:先挂上自己的结束处理,makeXRCompatible 失败就抛
		session.addEventListener('end', ()=>{ renderer.setPixelRatio(null); renderer.setSize(0, 0, false); });
		return Promise.reject(new Error('makeXRCompatible 失败'));
	});
	await expect(enterThreeXR({ renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(session) } })).rejects.toThrow('makeXRCompatible 失败');
	expect(ratio).toBe(2);
	expect(size).toEqual({ x: 800, y: 600 });
});

// 照浏览器原生派发:每个监听返回后清一遍微任务(HTML 标准「执行脚本后的清理」),所以微任务会插在两个监听之间
async function dispatchNative(list){
	for(const fn of list){
		fn();
		for(let i = 0; i < 30; i += 1){ await Promise.resolve(); }   // eslint-disable-line no-await-in-loop
	}
}
// 会话的 end() 先兑现、结束事件后到(真浏览器里两者先后不定);three 的结束处理排在我们的监听之后
function lateEndRig(delayMs){
	const renderer = fakeRenderer();
	let ratio = 2;
	let size = { x: 800, y: 600 };
	renderer.getPixelRatio = ()=>ratio;
	renderer.getSize = (v)=>v.set(size.x, size.y);
	renderer.setPixelRatio = jest.fn((r)=>{ ratio = r; });
	renderer.setSize = jest.fn((w, h)=>{ size = { x: w, y: h }; });
	const session = fakeSession();
	session.end = function end(){ setTimeout(()=>dispatchNative((this.ls.end || []).slice()), delayMs); return Promise.resolve(); };
	renderer.xr.setSession = jest.fn(()=>{
		session.addEventListener('end', ()=>{ renderer.setPixelRatio(null); renderer.setSize(0, 0, false); });
		return Promise.reject(new Error('makeXRCompatible 失败'));
	});
	const wake = jest.fn();
	const target = { renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), radius: 400, wake };
	return { target, session, wake, get ratio(){ return ratio; }, get size(){ return size; } };
}

test('end() 先兑现、结束事件后到:等结束事件(连同 three 的收尾)跑完再放回画布,并补画', async ()=>{
	const rig = lateEndRig(30);
	let settled = false;
	const p = enterThreeXR(rig.target, { xr: { requestSession: ()=>Promise.resolve(rig.session) } }).catch((e)=>{ settled = true; throw e; });
	await new Promise((r)=>setTimeout(r, 10));
	expect(settled).toBe(false);   // end() 已兑现,结束事件还没到:还在等
	await expect(p).rejects.toThrow('makeXRCompatible 失败');
	await new Promise((r)=>setTimeout(r, 60));   // 结束事件(连同 three 的收尾)早已跑完
	expect(rig.ratio).toBe(2);
	expect(rig.size).toEqual({ x: 800, y: 600 });
	expect(rig.wake).toHaveBeenCalled();   // 放回画布后补画
});

test('结束事件晚过 1 秒(已先报错交还):事件到时 three 收尾跑完再放回画布', async ()=>{
	const rig = lateEndRig(1150);
	await expect(enterThreeXR(rig.target, { xr: { requestSession: ()=>Promise.resolve(rig.session) } })).rejects.toThrow('makeXRCompatible 失败');
	await new Promise((r)=>setTimeout(r, 300));
	expect(rig.size).toEqual({ x: 800, y: 600 });
	expect(rig.ratio).toBe(2);
});

test('开始前模块就已卸掉:不请求会话', async ()=>{
	const requestSession = jest.fn();
	const go = ()=>enterThreeXR({ renderer: fakeRenderer(), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), radius: 400, alive: ()=>false }, { xr: { requestSession } });
	await expect(go()).rejects.toThrow('模块已关闭');
	setLang('en');
	await expect(go()).rejects.toThrow('this page was closed');      // 跟着界面语言说
	setLang('zh');
	expect(requestSession).not.toHaveBeenCalled();
});

test('重新居中(长按系统键):头位重测,球心回到人头上', async ()=>{
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	const session = fakeSession();
	enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(session) } });
	await new Promise((r)=>setTimeout(r, 0));
	renderer.xr.getCamera = ()=>({ position: { x: 0, y: 1.6, z: 0 } });
	[1000, 1016, 1032].forEach((t)=>step(renderer, session, t, pad()));
	expect(scene.position.toArray()).toEqual([0, 1.6, 0]);
	renderer.xr.getCamera = ()=>({ position: { x: 0.4, y: 1.55, z: 0.3 } });
	step(renderer, session, 1048, pad());
	expect(scene.position.toArray()).toEqual([0, 1.6, 0]);   // 平时球不跟头
	renderer.refSpace.fire('reset');
	[1064, 1080, 1096].forEach((t)=>step(renderer, session, t, pad()));
	expect(scene.position.toArray()).toEqual([0.4, 1.55, 0.3]);
	// 坐在地上重新居中:位姿早已在更新,低头位当即采信(不等开场那套约 1 秒的兜底,面板不会先按旧位置摆)
	renderer.xr.getCamera = ()=>({ position: { x: 0.1, y: 0.4, z: 0 } });
	renderer.refSpace.fire('reset');
	[1112, 1128, 1144].forEach((t)=>step(renderer, session, t, pad()));
	expect(scene.position.toArray()).toEqual([0.1, 0.4, 0]);
	session.end();
});

test('头位太低(还没戴好、位姿没更新)不采信', async ()=>{
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	const session = fakeSession();
	enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(session) } });
	await new Promise((r)=>setTimeout(r, 0));
	renderer.xr.getCamera = ()=>({ position: { x: 0, y: 0.35, z: 0 } });
	[1000, 1016, 1032, 1048].forEach((t)=>step(renderer, session, t, pad()));
	expect(scene.position.toArray()).toEqual([0, 1.5, 0]);
	renderer.xr.getCamera = ()=>({ position: { x: 0, y: 1.7, z: 0 } });
	step(renderer, session, 1064, pad());
	expect(scene.position.toArray()).toEqual([0, 1.7, 0]);
	session.end();
});

test('头位测到得晚(位姿迟几帧才就绪):天球正面照样转到人面前;一直很低(席地而坐)约 1 秒后照实采信', async ()=>{
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	const session = fakeSession();
	enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(session) } });
	await new Promise((r)=>setTimeout(r, 0));
	const facingWest = (v)=>{ v.x = -1; v.y = 0; v.z = 0; return v; };   // 人面朝 −X
	renderer.xr.getCamera = ()=>({ position: { x: 0, y: 0, z: 0 }, getWorldDirection: facingWest });
	let t = 1000;
	for(let i = 0; i < 8; i += 1){ step(renderer, session, t += 16, pad()); }
	renderer.xr.getCamera = ()=>({ position: { x: 0, y: 1.6, z: 0 }, getWorldDirection: facingWest });
	step(renderer, session, t += 16, pad());
	expect(scene.position.toArray()).toEqual([0, 1.6, 0]);
	expect(yawOf(scene.quaternion)).toBeCloseTo(Math.PI / 2, 6);
	session.end();

	const scene2 = new THREE.Scene();
	const r2 = fakeRenderer();
	const s2 = fakeSession();
	enterThreeXR({ renderer: r2, scene: scene2, camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(s2) } });
	await new Promise((r)=>setTimeout(r, 0));
	r2.xr.getCamera = ()=>({ position: { x: 0, y: 0.42, z: 0 } });
	for(let i = 0; i < 40; i += 1){ step(r2, s2, t += 11, pad()); }
	expect(scene2.position.toArray()).toEqual([0, 1.5, 0]);   // 先不采信
	for(let i = 0; i < 60; i += 1){ step(r2, s2, t += 11, pad()); }
	expect(scene2.position.toArray()).toEqual([0, 0.42, 0]);  // 等够了:照实
	s2.end();
});

test('摇杆:取推得最远的那只手整根(不把左手 x 与右手 y 拼起来);死区', ()=>{
	expect(dz(0.1)).toBe(0);
	expect(dz(1)).toBeCloseTo(1, 6);
	const right = { gamepad: { axes: [0, 0, -0.8, 0.5], buttons: [{}, {}, {}, {}, { pressed: true }] } };
	const s = readSticks({ inputSources: [{ gamepad: { axes: [0, 0, 0.3, 0], buttons: [] } }, right] });
	expect([s.x, s.y, s.a, s.src]).toEqual([-0.8, 0.5, true, right]);
	// 左手微漂 x = 0.2、右手推 y = 0.8 缩放:只取右手那根,天球不跟着转
	const m = readSticks({ inputSources: [{ gamepad: { axes: [0, 0, 0.2, 0], buttons: [] } }, { gamepad: { axes: [0, 0, 0, 0.8], buttons: [] } }] });
	expect([m.x, m.y]).toEqual([0, 0.8]);
	expect(readSticks(null)).toEqual({ x: 0, y: 0, a: false, b: false, squeeze: false, src: null });
	// 只按键(摇杆没推):src 是按键的那只手(A / B / 握把的震动给它)
	const grip = { gamepad: { axes: [0, 0, 0, 0], buttons: [{}, { pressed: true }] } };
	const g = readSticks({ inputSources: [{ gamepad: { axes: [0, 0, 0, 0], buttons: [] } }, grip] });
	expect([g.squeeze, g.src]).toEqual([true, grip]);
});

test('系统菜单盖在上面时(visibilityState 不是 visible)不读手柄', async ()=>{
	const scene = new THREE.Scene();
	const renderer = fakeRenderer();
	const session = fakeSession();
	enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(session) } });
	await new Promise((r)=>setTimeout(r, 0));
	session.visibilityState = 'visible-blurred';
	step(renderer, session, 1000, pad([0, 0, 1, 0], [4]));
	step(renderer, session, 1016, pad([0, 0, 1, 0], [4]));
	expect(scene.quaternion.toArray()).toEqual([0, 0, 0, 1]);
	expect(scene.scale.x).toBeCloseTo(0.01, 6);
	session.end();
});

describe('菜单(three.js)', ()=>{
	// 开着的那块板上这颗按钮的正中(不在这一页上的,要先翻到那一页)
	const uvOf = (id)=>{
		const { buttons } = window.__horosaXRProbe.panel(), b = buttons.find((x)=>x.id === id);
		if(!b){ throw new Error(`这一页没有 ${id}:${buttons.map((x)=>x.id).join(' ')}`); }
		return { x: (b.box[0] + b.box[2] / 2) / PANEL_W, y: 1 - (b.box[1] + b.box[3] / 2) / PANEL_H };
	};
	const appState = { module: 'pdsphere', title: '主限法天球', summary: '示例 · 2024-04-08 21:30', time: { steps: [{ id: 'time:-1d', label: '−1日' }, { id: 'time:+1d', label: '+1日' }] }, profiles: [{ id: 'profile:a', label: '示例', active: true }], modules: [{ id: 'module:planetarium', label: '天文馆' }] };
	beforeEach(()=>{ window.__horosaXRProbe = {}; });
	afterEach(()=>{ delete window.__horosaXRProbe; });
	// 这一组按中文界面断言字样
	beforeAll(()=>{ require('../questI18n').setLang('zh'); });
	afterAll(()=>{ require('../questI18n').setLang('en'); });

	async function enter(app){
		const scene = new THREE.Scene();
		const renderer = fakeRenderer();
		const session = fakeSession();
		const onEnd = jest.fn();
		const done = enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(session) }, onEnd, panel: app });
		await new Promise((r)=>setTimeout(r, 0));
		const c0 = renderer.xr.getController(0);
		const c1 = renderer.xr.getController(1);
		// 扳机:按下(selectstart)→ 松开(select);按下与松开时射线可以落在不同处
		const click = (which, uv, release)=>{
			global.__xrHit = which; global.__xrUv = uv;
			c0.dispatchEvent({ type: 'selectstart' });
			if(release !== undefined){ global.__xrHit = release ? release.which : null; global.__xrUv = release ? release.uv : null; }
			c0.dispatchEvent({ type: 'select' });
			global.__xrHit = null;
		};
		const overlayOf = ()=>c0.parent;
		const panelMesh = ()=>overlayOf().children.find((m)=>m.geometry && m.geometry.args[0] === 1.04);
		const handleMesh = ()=>overlayOf().children.find((m)=>m.geometry && m.geometry.args[0] === 0.22);
		const groundOf = ()=>scene.children[0];      // 与星盘同一个场景(摆在哪见 threeXRWander.test.js)
		const tap = (id)=>click('panel', uvOf(id));
		return { scene, renderer, session, done, onEnd, click, tap, panelMesh, handleMesh, groundOf, c0, c1 };
	}

	test('换模块管家交来的会话:setSession 之后补发一次输入源变化(带上已连着的手柄),自己申请的会话不补', async ()=>{
		const { createSessionKeeper } = require('../xr/sessionKeeper');
		const mk = ()=>{ const s = fakeSession(); s.inputSources = [{ handedness: 'right' }]; s.dispatchEvent = jest.fn(); return s; };
		const held = mk();
		const keeper = createSessionKeeper({ xr: { requestSession: ()=>Promise.resolve(held) }, doc: null, setTimer: ()=>0, clearTimer: ()=>{} });
		await keeper.xr.requestSession('immersive-vr', {});
		keeper.park();
		await held.end();
		const renderer = fakeRenderer();
		let replayedAfterSetSession = null;
		held.dispatchEvent = jest.fn((e)=>{ if(e.type === 'inputsourceschange'){ replayedAfterSetSession = renderer.xr.setSession.mock.calls.length > 0; } });
		enterThreeXR({ renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: keeper.xr, panel: { getState: ()=>appState, act: jest.fn() } });
		await new Promise((r)=>setTimeout(r, 0));
		expect(replayedAfterSetSession).toBe(true);
		expect(held.dispatchEvent.mock.calls[0][0].added).toEqual(held.inputSources);
		held.end();
		const own = mk();
		const r2 = fakeRenderer();
		enterThreeXR({ renderer: r2, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), radius: 400 }, { xr: { requestSession: ()=>Promise.resolve(own) }, panel: { getState: ()=>appState, act: jest.fn() } });
		await new Promise((r)=>setTimeout(r, 0));
		expect(own.dispatchEvent).not.toHaveBeenCalled();
		own.end();
	});

	test('开场先黑、稳了渐亮;换模块(退出带 fade)先渐暗,暗透了才结束会话', async ()=>{
		let exitFn = null;
		const app = { getState: ()=>appState, act: jest.fn(), bindExit: (fn)=>{ exitFn = fn; } };
		const x = await enter(app);
		const fadeOf = ()=>x.panelMesh().parent.children.find((m)=>m.renderOrder === 1e9);
		x.renderer.loop(1000);
		expect(fadeOf().visible).toBe(true);
		expect(fadeOf().material.opacity).toBe(1);
		let t = 1000;
		for(let i = 0; i < 90; i++){ t += 16; x.renderer.loop(t); }
		expect(fadeOf().visible).toBe(false);   // 渐亮完:不挡
		exitFn({ fade: true });
		t += 16; x.renderer.loop(t);
		t += 16; x.renderer.loop(t);
		expect(x.session.ends).toBe(0);         // 还在渐暗
		expect(fadeOf().material.opacity).toBeGreaterThan(0);
		for(let i = 0; i < 40 && x.session.ends === 0; i++){ t += 16; x.renderer.loop(t); }
		await Promise.resolve();
		expect(x.session.ends).toBe(1);
	});

	test('拇指微手势:右划转一步(按着不连转)、左划转回;点两下开合面板;点一下换视角;手的按钮不当成 B / A', async ()=>{
		const x = await enter({ getState: ()=>appState, act: jest.fn() });
		const hand = { hand: {}, handedness: 'right', profiles: ['oculus-hand'], gamepad: { axes: [], buttons: Array.from({ length: 10 }, ()=>({ pressed: false })) } };
		let t = 1000;
		const go = (pressed = [], ms = 16)=>{
			hand.gamepad.buttons.forEach((b, i)=>{ b.pressed = pressed.includes(i); });
			x.session.inputSources = [hand];
			t += ms;
			x.renderer.loop(t);
		};
		go(); go(); go();
		const y0 = yawOf(x.scene.quaternion);
		go([6]);   // 右划:慢慢转过去,约一秒
		for(let i = 0; i < 90; i += 1){ go([6]); }
		expect(yawOf(x.scene.quaternion) - y0).toBeCloseTo(Math.PI / 6, 6);   // 与摇杆往右推同向
		go([6]);
		expect(yawOf(x.scene.quaternion) - y0).toBeCloseTo(Math.PI / 6, 6);
		go();
		go([5]);   // 左划(左手系统菜单 / 手的 5 号键不当成 B 开面板)
		for(let i = 0; i < 90; i += 1){ go([5]); }
		expect(yawOf(x.scene.quaternion) - y0).toBeCloseTo(0, 6);
		expect(x.panelMesh().visible).toBe(false);
		go([4]);   // 手的 4 号键不当成 A 换视角
		expect(x.scene.scale.x).toBeCloseTo(0.01, 6);
		go();
		// 点两下:开面板
		go([9]); go(); go([9], 100);
		expect(x.panelMesh().visible).toBe(false);   // 先等 150 毫秒确认没跟着一捏
		go(); go([], 200);
		expect(x.panelMesh().visible).toBe(true);
		go(); go([9]); go(); go([9], 100);
		go(); go([], 200);
		expect(x.panelMesh().visible).toBe(false);
		// 点一下:等过双击窗口才换到捧在面前
		go(); go([9]); go();
		expect(x.scene.scale.x).toBeCloseTo(0.01, 6);
		for(let i = 0; i < 30; i += 1){ go(); }
		expect(x.scene.scale.x).toBeCloseTo(0.55 / 400, 8);
		x.session.end();
		await x.done;
	});

	test('拨响相位线:没指着星、指着相位线按下 = 拨(不点星、不转天,读的是此刻的相位线);没指着线照常摘星 / 点选;退出把正抖着的线放回来', async ()=>{
		const scene = new THREE.Scene();
		const renderer = fakeRenderer();
		const session = fakeSession();
		const line = { visible: true };
		const strings = jest.fn(()=>[{ key: 'Sun-Moon-0', line, ids: ['Sun', 'Moon'], asp: 180, freqs: [196, 392], a: { x: -1, y: 1.5, z: -3 }, b: { x: 1, y: 1.5, z: -3 } }]);
		const select = jest.fn();
		const inspect = ()=>({ pick: ()=>null, label: (t)=>t.key, detail: ()=>[], position: ()=>({ x: 0, y: 1.5, z: -3 }), select });
		const proto = THREE.Raycaster.prototype;
		const orig = proto.setFromXRController;
		let aim = { x: 0, y: 1.5, z: -3 };
		proto.setFromXRController = function set(c){ this.c = c; this.ray = { origin: { x: 0, y: 1.5, z: 0 }, direction: { x: aim.x, y: aim.y - 1.5, z: aim.z } }; };
		try{
			const done = enterThreeXR({ renderer, scene, camera: new THREE.PerspectiveCamera(), radius: 400, inspect, strings }, { xr: { requestSession: ()=>Promise.resolve(session) }, onEnd: jest.fn() });
			await new Promise((r)=>setTimeout(r, 0));
			const c0 = renderer.xr.getController(0);
			c0.dispatchEvent({ type: 'connected', data: { handedness: 'right', gamepad: { axes: [], buttons: [] } } });
			let t = 1000;
			const go = ()=>{ t += 16; renderer.loop(t); };
			go(); go();
			c0.dispatchEvent({ type: 'selectstart' });
			expect(strings).toHaveBeenCalled();
			aim = { x: 0, y: 3, z: -3 };   // 捏着扫开
			go(); go();
			c0.dispatchEvent({ type: 'select' });
			c0.dispatchEvent({ type: 'selectend' });
			go();
			expect(select).not.toHaveBeenCalled();
			// 指着别处按下:不是拨弦
			const calls = strings.mock.calls.length;
			c0.dispatchEvent({ type: 'selectstart' });
			expect(strings.mock.calls.length).toBe(calls + 1);   // 现读一次,没指着线
			c0.dispatchEvent({ type: 'select' });
			c0.dispatchEvent({ type: 'selectend' });
			go();
			session.end();
			await done;
			expect(line.visible).toBe(true);
		}finally{
			proto.setFromXRController = orig;
		}
	});

	test('开场:地面在脚下、面板收着;B 打开 / 再按收起,不退出;面板开着时把手藏起来', async ()=>{
		const app = { getState: ()=>appState, act: jest.fn() };
		const x = await enter(app);
		x.renderer.loop(1000);
		expect(x.groundOf().visible).toBe(true);
		expect(x.panelMesh().visible).toBe(false);
		expect(x.handleMesh().visible).toBe(true);
		step(x.renderer, x.session, 1016, pad([0, 0, 0, 0], [5]));
		expect(x.panelMesh().visible).toBe(true);
		expect(x.handleMesh().visible).toBe(false);
		step(x.renderer, x.session, 1032, pad([0, 0, 0, 0], [5]));   // 按住不放:不反复开合
		expect(x.panelMesh().visible).toBe(true);
		step(x.renderer, x.session, 1048, pad());
		step(x.renderer, x.session, 1064, pad([0, 0, 0, 0], [5]));
		expect(x.panelMesh().visible).toBe(false);
		expect(x.handleMesh().visible).toBe(true);
		expect(x.session.ends).toBe(0);
		x.session.end();
	});

	test('点把手打开;「−1日」交给应用;「脚下地面」「捧在面前」本地生效;按下时指的按钮说了算;「退出沉浸」点两下才退', async ()=>{
		const app = { getState: ()=>appState, act: jest.fn() };
		const x = await enter(app);
		x.renderer.loop(1000);
		x.click('handle');
		expect(x.panelMesh().visible).toBe(true);
		expect(window.__horosaXRProbe.panel().tab).toBe('home');
		x.tap('tab:time');
		x.tap('time:-1d');
		expect(app.act).toHaveBeenCalledWith('time:-1d');
		// 捏合时射线往下一滑,松开时落在「+1日」上:仍按按下时的「−1日」算
		x.click('panel', uvOf('time:-1d'), { which: 'panel', uv: uvOf('time:+1d') });
		expect(app.act.mock.calls.map((c)=>c[0])).toEqual(['time:-1d', 'time:-1d']);
		x.tap('tab:more'); x.tap('local:ground');   // 地面开关在「更多」页、站在哪里从首页点进去
		x.renderer.loop(1016);
		expect(x.groundOf().visible).toBe(false);
		x.tap('tab:home'); x.tap('tab:view'); x.tap('view:orb');
		x.renderer.loop(1032);
		expect(x.scene.scale.x).toBeCloseTo(0.55 / 400, 9);
		expect(app.act).toHaveBeenCalledTimes(2);   // 本地项、页签都不打扰应用
		expect(window.__horosaXRProbe.panel().buttons.some((b)=>b.id === 'exit')).toBe(false);   // 退出只在「更多」页:首页上碰不着
		x.tap('back'); x.tap('tab:more'); x.tap('exit');
		await new Promise((r)=>setTimeout(r, 0));
		expect(x.session.ends).toBe(0);   // 第一下只是待确认
		x.tap('exit');
		await x.done;
		expect(x.session.ends).toBe(1);
		expect(x.onEnd).toHaveBeenCalledTimes(1);
		expect(x.scene.scale.toArray()).toEqual([1, 1, 1]);
	});

	test('指着把手扣下就开,松手不会再按一次把它关上;板上的按钮扣下就办、只办一回,松手与单独来的 select 都不再办', async ()=>{
		const app = { getState: ()=>appState, act: jest.fn() };
		const x = await enter(app);
		x.renderer.loop(1000);
		global.__xrHit = 'handle';
		x.c0.dispatchEvent({ type: 'selectstart' });
		expect(x.panelMesh().visible).toBe(true);
		x.c0.dispatchEvent({ type: 'select' }); x.c0.dispatchEvent({ type: 'selectend' });
		global.__xrHit = null;
		expect(x.panelMesh().visible).toBe(true);
		x.tap('tab:time'); global.__xrHit = 'panel'; global.__xrUv = uvOf('time:-1d');
		x.c0.dispatchEvent({ type: 'selectstart' });
		x.c0.dispatchEvent({ type: 'selectend' });
		global.__xrHit = null;
		x.c0.dispatchEvent({ type: 'select' });
		expect(app.act.mock.calls).toEqual([['time:-1d']]);
		x.session.end();
	});

	test('取射线前先更新手柄的世界矩阵(手柄节点不自动更新,不然拾取慢一帧);一只手按着把手、另一只手开了面板,先那只松手不再把板关掉', async ()=>{
		const app = { getState: ()=>appState, act: jest.fn() };
		const x = await enter(app);
		x.renderer.loop(1000);
		x.c0.updateWorldMatrix = jest.fn();
		x.c1.updateWorldMatrix = jest.fn();
		x.renderer.loop(1016);
		expect(x.c0.updateWorldMatrix).toHaveBeenCalledWith(true, false);
		expect(x.c1.updateWorldMatrix).toHaveBeenCalledWith(true, false);
		// c1 按住把手不放;c0 点把手打开面板;c1 再松手:面板仍开着
		global.__xrHit = 'handle';
		x.c1.dispatchEvent({ type: 'selectstart' });
		x.c0.dispatchEvent({ type: 'selectstart' });
		x.c0.dispatchEvent({ type: 'select' });
		expect(x.panelMesh().visible).toBe(true);
		x.c1.dispatchEvent({ type: 'select' });
		global.__xrHit = null;
		expect(x.panelMesh().visible).toBe(true);
		x.session.end();
	});

	test('两只手都指着面板:指在按钮上的那只说了算(另一只指着空白处不抹掉悬停)', async ()=>{
		const app = { getState: ()=>appState, act: jest.fn() };
		const x = await enter(app);
		x.renderer.loop(1000);
		x.click('handle');
		x.tap('tab:time');
		const h0 = { pulse: jest.fn() };
		const h1 = { pulse: jest.fn() };
		x.c0.dispatchEvent({ type: 'connected', data: { gamepad: { hapticActuators: [h0] } } });
		x.c1.dispatchEvent({ type: 'connected', data: { gamepad: { hapticActuators: [h1] } } });
		const blank = { x: 0.02, y: 1 - 300 / PANEL_H };   // 行标签那一列:板上但不是按钮
		global.__xrHitFor = (c)=>(c === x.c0 ? { which: 'panel', uv: blank } : (c === x.c1 ? { which: 'panel', uv: uvOf('time:+1d') } : null));
		x.renderer.loop(1016);
		global.__xrHitFor = null;
		// 悬停落在 1 号手指着的按钮上:只给 1 号手轻震(0 号指着空白,没有抢走悬停)
		expect(h1.pulse).toHaveBeenCalledWith(0.12, 10);
		expect(h0.pulse).not.toHaveBeenCalled();
		const reticles = x.c0.parent.children.filter((m)=>m.geometry && m.geometry.args[0] === 0.0055);
		expect(reticles.filter((r)=>r.visible).length).toBe(2);   // 两只手的落点圈都亮
		x.session.end();
	});

	test('复位:大小复原、天球正面对着人', async ()=>{
		const app = { getState: ()=>appState, act: jest.fn() };
		const x = await enter(app);
		[1000, 1016, 1032].forEach((t)=>step(x.renderer, x.session, t, pad()));
		step(x.renderer, x.session, 1048, pad([0, 0, 1, 0]));   // 转一步
		expect(Math.abs(yawOf(x.scene.quaternion))).toBeGreaterThan(0.1);
		x.click('handle');
		x.tap(window.__horosaXRProbe.route('view:reset')); x.tap('view:reset');
		step(x.renderer, x.session, 1064, pad());
		expect(x.scene.scale.x).toBeCloseTo(0.01, 6);
		expect(x.scene.quaternion.toArray()).toEqual([0, 0, 0, 1]);
		x.session.end();
	});
});

test('沉浸期间:近裁剪面改到 0.05、模块自己的循环停下;退出后相机位姿 / 视场 / 宽高比 / 裁剪面原样还原并重算投影,循环恢复', async ()=>{
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera();
	camera.position.set(10, 20, 30);
	camera.fov = 45; camera.zoom = 1.3; camera.near = 6; camera.far = 2000; camera.aspect = 1.6;
	camera.updateProjectionMatrix = jest.fn();
	const renderer = fakeRenderer();
	const session = fakeSession();
	const resume = jest.fn();
	const suspend = jest.fn(()=>resume);
	const done = enterThreeXR({ renderer, scene, camera, radius: 400, suspend }, { xr: { requestSession: ()=>Promise.resolve(session) } });
	await new Promise((r)=>setTimeout(r, 0));
	expect(suspend).toHaveBeenCalledTimes(1);
	expect([camera.near, camera.far]).toEqual([0.05, 1000]);
	// XR 每帧改写模块相机(模拟 three 的 updateUserCamera)
	camera.position.set(0, 1.6, 0); camera.fov = 90; camera.zoom = 1; camera.aspect = 1;
	renderer.loop(1000);
	session.end();
	await done;
	expect(camera.position.toArray()).toEqual([10, 20, 30]);
	expect([camera.fov, camera.zoom, camera.aspect, camera.near, camera.far]).toEqual([45, 1.3, 1.6, 6, 2000]);
	expect(camera.updateProjectionMatrix).toHaveBeenCalled();
	expect(resume).toHaveBeenCalledTimes(1);
});

test('收尾:交还给模块的话里带着收得干不干净、头显那张画布;中途抛了错,模块与应用照样各听到一次,窗口的逐帧回调也放回去', async ()=>{
	const quiet = jest.spyOn(console, 'error').mockImplementation(()=>{}), raf = window.requestAnimationFrame;
	try{
		for(const broken of [false, true]){
			const renderer = fakeRenderer(), session = fakeSession(), resume = jest.fn(()=>{ if(broken){ throw new Error('模块也收不动'); } }), onEnd = jest.fn(), rt = { isXRRenderTarget: true };
			renderer.getRenderTarget = ()=>rt; renderer.setRenderTarget = noop;
			const done = enterThreeXR({ renderer, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), radius: 400, suspend: ()=>resume }, { xr: { requestSession: ()=>Promise.resolve(session) }, onEnd });
			await new Promise((r)=>setTimeout(r, 0));      // eslint-disable-line no-await-in-loop
			renderer.loop(1000);
			renderer.getRenderTarget = ()=>null;      // 状态复位过:最后那一帧用的还记着
			if(broken){ session.removeEventListener = ()=>{ throw new Error('撤不掉'); }; }
			session.end(); await done;      // eslint-disable-line no-await-in-loop
			expect(resume.mock.calls.map(([x])=>[x.ok, x.rt === rt])).toEqual([[!broken, true]]); expect(onEnd).toHaveBeenCalledTimes(1); expect(window.requestAnimationFrame).toBe(raf);
		}
		expect(quiet).toHaveBeenCalled();
	}finally{ quiet.mockRestore(); }
});

test('shadowMethods:盖住原型方法、退出时删掉;本来就是实例自己的属性则放回原值', ()=>{
	const { shadowMethods } = require('../xr/xrSupport');
	class E{ render(){ return 'proto'; } }
	const e = new E();
	const own = ()=>'own';
	e.canMorph = own;
	const back = shadowMethods(e, { render: ()=>'noop', canMorph: ()=>false });
	expect([e.render(), e.canMorph()]).toEqual(['noop', false]);
	back();
	expect(e.render()).toBe('proto');
	expect(Object.prototype.hasOwnProperty.call(e, 'render')).toBe(false);
	expect(e.canMorph).toBe(own);
});

test('触觉:有震动器才震;手势(没有 gamepad)静默', ()=>{
	const { pulse } = require('../xr/xrSupport');
	const act = { pulse: jest.fn() };
	expect(pulse({ gamepad: { hapticActuators: [act] } }, 0.3, 20)).toBe(true);
	expect(act.pulse).toHaveBeenCalledWith(0.3, 20);
	expect(pulse({ hand: {} })).toBe(false);
	expect(pulse(null)).toBe(false);
	expect(pulse({ gamepad: { hapticActuators: [{ pulse: ()=>{ throw new Error('busy'); } }] } })).toBe(false);
});

test('只跑头显的帧:没带 XRFrame 的调用(three 挂在窗口上的那份循环,被代为推进的窗口逐帧回调带起来)什么都不做', async ()=>{
	const scene = new THREE.Scene();
	const camera = new THREE.PerspectiveCamera();
	const renderer = fakeRenderer();
	const session = fakeSession();
	const xr = { requestSession: jest.fn(()=>Promise.resolve(session)) };
	enterThreeXR({ renderer, scene, camera, radius: 400 }, { xr });
	await new Promise((r)=>setTimeout(r, 0));
	session.inputSources = [];
	renderer.loop(1000);
	const n = renderer.renders;
	expect(n).toBeGreaterThan(0);
	renderer.raw(1016);              // 窗口那份:不画、不推进
	renderer.raw(1016, undefined);
	expect(renderer.renders).toBe(n);
	renderer.loop(1032);
	expect(renderer.renders).toBeGreaterThan(n);
	// 窗口逐帧回调照样由头显帧推进(模块的补间靠它)
	const cb = jest.fn();
	window.requestAnimationFrame(cb);
	renderer.loop(1048);
	expect(cb).toHaveBeenCalled();
});

test('用手时的关节点:一只手只画一次,没追到的关节不画,收尾时从手上拿掉', ()=>{
	const joint = (x, visible = true, r)=>{ const m = new THREE.Matrix4(); m.at = [x, 0, 0]; return { matrix: m, visible, jointRadius: r }; };
	const hand = new THREE.Group();
	hand.joints = { wrist: joint(1, true, 0.02), 'thumb-tip': joint(2, false, 0.01), 'index-finger-tip': joint(3, true, 0.001) };
	const dots = handDots();
	dots.update(null);
	dots.update({});                                  // 还没有关节:什么都不建
	dots.update(hand);
	dots.update(hand);
	expect(hand.children).toHaveLength(1);            // 不管几帧、几个关节,只有一个网格
	const mesh = hand.children[0];
	expect(mesh.count).toBe(2);
	expect(mesh.set[0].at).toEqual([1, 0, 0]);
	expect(mesh.set[0].s).toBeCloseTo(0.015);
	expect(mesh.set[1].at).toEqual([3, 0, 0]);
	expect(mesh.set[1].s).toBeCloseTo(0.0035);        // 太细的给个看得见的下限
	Object.values(hand.joints).forEach((j)=>{ j.visible = false; });
	dots.update(hand);
	expect(mesh.count).toBe(0);                       // 手离开视野:一个点也不留
	dots.dispose();
	expect(hand.children).toHaveLength(0);
	expect(mesh.disposed).toBe(true);
});
