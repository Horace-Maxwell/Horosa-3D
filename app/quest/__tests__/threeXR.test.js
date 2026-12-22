// 沉浸模式(three.js / Babylon):进入时把场景摆好、按手柄转动缩放;面板的开合 / 点选;退出后场景变换与渲染器状态原样还原。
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
		constructor(){ this.position = new Vector3(); this.quaternion = new Quaternion(); this.scale = new Vector3(1, 1, 1); this.rotation = { x: 0, y: 0, z: 0 }; this.matrixAutoUpdate = true; this.children = []; this.visible = true; this.userData = {}; this.parent = null; this._ls = {}; this.matrixWorld = {}; }
		add(o){ this.children.push(o); o.parent = this; return this; }
		remove(o){ this.children = this.children.filter((c)=>c !== o); o.parent = null; return this; }
		lookAt(){}
		addEventListener(t, fn){ (this._ls[t] = this._ls[t] || []).push(fn); }
		removeEventListener(t, fn){ this._ls[t] = (this._ls[t] || []).filter((f)=>f !== fn); }
		dispatchEvent(ev){ (this._ls[ev.type] || []).forEach((fn)=>fn({ ...ev, target: this })); }
	}
	class Geo{ constructor(...args){ this.args = args; this.dispose = jest.fn(); } setFromPoints(){ return this; } }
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
		PlaneGeometry: Geo, CircleGeometry: Geo, RingGeometry: Geo, BufferGeometry: Geo, SphereGeometry: Geo,
		MeshBasicMaterial: Mat, LineBasicMaterial: Mat, CanvasTexture, Raycaster,
		SRGBColorSpace: 'srgb', DoubleSide: 2,
	};
});
const THREE = require('three');
import { readSticks, dz } from '../xr/xrSupport';
import { layoutPanel, PANEL_W, PANEL_H } from '../xr/xrPanel';

const noop = ()=>{};
const XR_FRAME = {};   // 头显帧(内容测试里用不到,只要不是空)
// jsdom 没有 2D 画布:给一份够画板用的假上下文(没列出的绘图方法一律空跑;渐变返回能 addColorStop 的对象)
const fakeCtx = ()=>new Proxy({ measureText: (t)=>({ width: `${t}`.length * 30 }) }, {
	get: (o, k)=>(k in o ? o[k] : ()=>({ addColorStop: noop })),
	set: (o, k, v)=>{ o[k] = v; return true; },
});
let origGetContext;
beforeAll(()=>{ origGetContext = HTMLCanvasElement.prototype.getContext; });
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
	await expect(enterThreeXR({ renderer: fakeRenderer(), scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), radius: 400, alive: ()=>false }, { xr: { requestSession } })).rejects.toThrow('模块已关闭');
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

describe('天文馆沉浸(Babylon)', ()=>{
	const { enterBabylonXR } = require('../xr/babylonXR');
	const observable = ()=>{ const fns = []; return { fns, add(fn){ fns.push(fn); return fn; }, remove(fn){ const i = fns.indexOf(fn); if(i >= 0){ fns.splice(i, 1); } }, fire(v){ fns.slice().forEach((f)=>f(v)); } }; };
	const T = { POINTERDOWN: 1, POINTERUP: 2, POINTERMOVE: 4, POINTERTAP: 32, POINTERDOUBLETAP: 64 };
	let meshes = [];
	const installBabylon = ({ ctx = fakeCtx } = {})=>{
		meshes = [];
		window.BABYLON = {
			Mesh: { DOUBLESIDE: 2 },
			MeshBuilder: { CreatePlane: (name, opts)=>{
				let on = true;
				// 双面板:正反各四个顶点,贴图坐标 (0,0)(1,0)(1,1)(0,1)
				let uvs = [0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1];
				const m = { name, opts, position: { set: jest.fn() }, scaling: { y: 1 }, lookAt: jest.fn(), dispose: jest.fn(), setEnabled: (v)=>{ on = v; }, isEnabled: ()=>on,
					getVerticesData: ()=>uvs.slice(), updateVerticesData: jest.fn((k, d)=>{ uvs = d; }) };
				meshes.push(m);
				return m;
			} },
			DynamicTexture: function DT(){ this.getContext = ctx; this.update = noop; this.dispose = jest.fn(); },
			StandardMaterial: function SM(){ this.dispose = jest.fn(); },
			Vector3: function V3(x, y, z){ this.x = x; this.y = y; this.z = z; },
			VertexBuffer: { UVKind: 'uv' },
			RenderingManager: { MAX_RENDERINGGROUPS: 4 },
			PointerEventTypes: T,
			Axis: { Z: {} },
		};
	};
	afterEach(()=>{ delete window.BABYLON; });
	// 控制器拼出来的面板状态:应用给的 + 本地视角三键(站在地面 / 从外面看 / 复位)+ 语言一行
	const { L, LANGS, getLang } = require('../questI18n');
	const { lensItems } = require('../xr/lensPref');
	const { labelItems, readLabelSize } = require('../xr/labelPref');   // eslint-disable-line global-require
	const withLocal = (st)=>({
		toggles: [],
		lens: lensItems('m'),
		labels: labelItems(readLabelSize()),   // 天文馆多一行名牌大小
		...st,
		view: [{ id: 'view:ground', label: L('站在地面', 'On the ground'), active: true }, { id: 'view:outside', label: L('从外面看', 'From outside'), active: false }, { id: 'view:reset', label: L('复位', 'Reset'), active: false }],
		langs: LANGS.map((l)=>({ id: `lang:${l.id}`, label: l.label, active: getLang() === l.id })),
		exitArmed: false,
	});
	const fakeScene = (enterImpl)=>{
		// state:2 = 已在沉浸(第一帧已到);退出后 Babylon 还原完才把状态改成 3
		const endNow = ()=>Promise.resolve().then(()=>{ exp.state = 3; exp.onStateChangedObservable.fire(3); });
		const exp = {
			state: 2,
			camera: { position: { set: jest.fn() } },
			sessionManager: { session: { inputSources: [] }, onXRFrameObservable: observable(), exitXRAsync: jest.fn(endNow) },
			onStateChangedObservable: observable(),
			enterXRAsync: jest.fn(enterImpl),
			exitXRAsync: jest.fn(endNow),
		};
		const xr = { baseExperience: exp, dispose: jest.fn(), renderTarget: { name: 'default-xr-render-target' } };
		// 与 Babylon 一样:默认体验按传入的 outputCanvasOptions 建好渲染目标
		const create = jest.fn((opts)=>{ xr.renderTarget.options = opts && opts.outputCanvasOptions; return Promise.resolve(xr); });
		return { scene: { createDefaultXRExperienceAsync: create, setRenderingAutoClearDepthStencil: jest.fn(), getEngine: ()=>({}) }, exp, xr };
	};

	test('不联网;面板 / 射线放在天文馆用满的 0–3 组之上(沉浸期间放宽组数、退出放回);站在球心;B 键开合面板(不退出);退出后释放并通知', async ()=>{
		installBabylon();
		const RM = window.BABYLON.RenderingManager;
		const { scene, exp, xr } = fakeScene(()=>Promise.resolve());
		const onEnd = jest.fn();
		const done = enterBabylonXR(scene, { onEnd });
		await new Promise((r)=>setTimeout(r, 0));
		expect(scene.createDefaultXRExperienceAsync).toHaveBeenCalledWith(expect.objectContaining({
			inputOptions: { disableOnlineControllerRepository: true, doNotLoadControllerMeshes: true },
			renderingGroupId: 5,
			// 两只手都能点(手势追踪时 Babylon 不换手);射线只跟我们的板求交,从外面看时人被放大、射线要够长
			pointerSelectionOptions: { enablePointerSelectionOnAllControllers: true, maxPointerDistance: 1e7 },
		}));
		expect(RM.MAX_RENDERINGGROUPS).toBe(7);   // 面板 4、射线 5、渐暗黑幕 6
		expect(scene.setRenderingAutoClearDepthStencil).toHaveBeenCalledWith(4, true, true, true);
		expect(scene.setRenderingAutoClearDepthStencil).toHaveBeenCalledWith(6, true, true, true);
		expect(exp.camera.position.set).toHaveBeenCalledWith(0, 0, 0);
		const panel = meshes.find((m)=>m.name === 'quest-xr-panel');
		const handle = meshes.find((m)=>m.name === 'quest-xr-handle');
		expect(panel.renderingGroupId).toBe(4);
		expect(panel.billboardMode).toBeUndefined();   // 不用公告板:摆位时定一次朝向,低头扫按钮时板不晃
		exp.sessionManager.session.inputSources = [{ gamepad: { axes: [], buttons: [0, 1, 2, 3, 4, 5].map((i)=>({ pressed: i === 5 })) } }];
		exp.sessionManager.onXRFrameObservable.fire();
		exp.sessionManager.onXRFrameObservable.fire();
		expect(panel.isEnabled()).toBe(true);
		expect(handle.isEnabled()).toBe(false);   // 面板开着时把手藏起来
		expect(exp.exitXRAsync).not.toHaveBeenCalled();
		exp.onStateChangedObservable.fire(3);
		// 状态 3 是在会话 end 处理里同步发的,那段处理接着要还原引擎(重启桌面渲染循环):当场不释放,等它做完
		expect(xr.dispose).not.toHaveBeenCalled();
		expect(onEnd).not.toHaveBeenCalled();
		await done;
		expect(xr.dispose).toHaveBeenCalledTimes(1);
		expect(onEnd).toHaveBeenCalledTimes(1);
		expect(panel.dispose).toHaveBeenCalled();
		expect(RM.MAX_RENDERINGGROUPS).toBe(4);
	});

	test('面板打开:摆到正前方、正面对着眼睛;板高只留有内容的那一截(贴图坐标同步改,透明部分不挡天文馆的射线)', async ()=>{
		installBabylon();
		const { scene, exp } = fakeScene(()=>Promise.resolve());
		exp.camera.position = { set: jest.fn(), x: 0, y: 1.6, z: 0 };
		exp.camera.getDirection = ()=>({ x: 0, y: 0, z: -1 });
		const app = { getState: ()=>({ title: '天文馆', modules: [{ id: 'module:chart3d', label: '3D 星盘' }] }), act: jest.fn(), bindExit: noop };
		enterBabylonXR(scene, { panel: app });
		await new Promise((r)=>setTimeout(r, 0));
		const panel = meshes.find((m)=>m.name === 'quest-xr-panel');
		exp.sessionManager.session.inputSources = [{ gamepad: { axes: [], buttons: [0, 1, 2, 3, 4, 5].map((i)=>({ pressed: i === 5 })) } }];
		exp.sessionManager.onXRFrameObservable.fire();
		const lay = layoutPanel(withLocal({ title: '天文馆', modules: [{ id: 'module:chart3d', label: '3D 星盘' }] }));
		const r = lay.height / PANEL_H;
		expect(r).toBeLessThan(0.75);
		expect(panel.scaling.y).toBeCloseTo(r, 6);
		const uv = panel.updateVerticesData.mock.calls.pop()[1];
		expect(uv.filter((v, i)=>i % 2).map((v)=>Number(v.toFixed(6)))).toEqual([1 - r, 1 - r, 1, 1, 1 - r, 1 - r, 1, 1].map((v)=>Number(v.toFixed(6))));
		// 板顶仍在视线下方原来的位置:板心比完整板高时往上挪了 (1 − r) / 2 个板高
		const [, y, z] = panel.position.set.mock.calls.pop();
		expect(z).toBeCloseTo(-1.1, 6);
		expect(y).toBeCloseTo(1.6 - (0.48 - (1 - r) * 0.65 / 2), 6);
		// 正面朝眼睛:+Z 指向「眼睛 → 板心」的延长线上
		const t = panel.lookAt.mock.calls.pop()[0];
		expect(t.z).toBeCloseTo(-2.2, 6);
		expect(t.y).toBeCloseTo(2 * y - 1.6, 6);
	});

	test('拿不到画布:刚建的板当场释放;进去后立刻退出(等退干净)再释放,错误抛给调用方', async ()=>{
		installBabylon({ ctx: ()=>null });
		const { scene, exp, xr } = fakeScene(()=>Promise.resolve());
		let exited = false;
		exp.exitXRAsync = jest.fn(()=>new Promise((r)=>setTimeout(()=>{ exited = true; r(); exp.state = 3; exp.onStateChangedObservable.fire(3); }, 5)));
		xr.dispose = jest.fn(()=>{ expect(exited).toBe(true); });
		await expect(enterBabylonXR(scene)).rejects.toThrow('沉浸面板画不出来');
		expect(meshes[0].dispose).toHaveBeenCalled();
		expect(xr.dispose).toHaveBeenCalledTimes(1);
		expect(window.BABYLON.RenderingManager.MAX_RENDERINGGROUPS).toBe(4);
	});

	test('第一帧还没到就要退(状态仍是「进入中」):改由会话管理器结束会话(Babylon 的退出此时什么都不做);等还原完(状态 3)才释放', async ()=>{
		installBabylon({ ctx: ()=>null });
		const { scene, exp, xr } = fakeScene(()=>Promise.resolve());
		exp.state = 0;
		exp.sessionManager.exitXRAsync = jest.fn(()=>{
			setTimeout(()=>{ exp.state = 3; exp.onStateChangedObservable.fire(3); }, 5);   // 会话结束晚于 end() 兑现派发
			return Promise.resolve();
		});
		xr.dispose = jest.fn(()=>{ expect(exp.state).toBe(3); });
		await expect(enterBabylonXR(scene)).rejects.toThrow('沉浸面板画不出来');
		expect(exp.exitXRAsync).not.toHaveBeenCalled();
		expect(exp.sessionManager.exitXRAsync).toHaveBeenCalledTimes(1);
		expect(xr.dispose).toHaveBeenCalledTimes(1);
	});

	test('手势关节点:只作可选特性开(enableFeature 的「必需」缺省为是,会让关了手势追踪的头显整个进不去)', async ()=>{
		installBabylon();
		Object.assign(window.BABYLON, {
			WebXRFeatureName: { HAND_TRACKING: 'xr-hand-tracking' },
			Color3: function C3(){},
		});
		window.BABYLON.MeshBuilder.CreateIcoSphere = ()=>({ dispose: jest.fn() });
		const { scene, exp } = fakeScene(()=>Promise.resolve());
		exp.featuresManager = { enableFeature: jest.fn() };
		enterBabylonXR(scene);
		await new Promise((r)=>setTimeout(r, 0));
		expect(exp.featuresManager.enableFeature).toHaveBeenCalledTimes(1);
		const args = exp.featuresManager.enableFeature.mock.calls[0];
		expect(args[0]).toBe('xr-hand-tracking');
		expect(args.slice(3)).toEqual([true, false]);
		exp.onStateChangedObservable.fire(3);
	});

	test('天文馆在等授权时就关了:不往下进,释放并报错;沉浸途中场景被释放:照样收尾通知', async ()=>{
		installBabylon();
		const a = fakeScene(()=>Promise.resolve());
		a.scene.isDisposed = true;
		await expect(enterBabylonXR(a.scene)).rejects.toThrow('天文馆已关闭');
		expect(a.xr.dispose).toHaveBeenCalledTimes(1);
		expect(a.exp.enterXRAsync).not.toHaveBeenCalled();
		expect(window.BABYLON.RenderingManager.MAX_RENDERINGGROUPS).toBe(4);
		const b = fakeScene(()=>Promise.resolve());
		const gone = { fns: [], addOnce(fn){ this.fns.push(fn); return fn; }, remove(fn){ this.fns = this.fns.filter((f)=>f !== fn); } };
		b.scene.onDisposeObservable = gone;
		const onEnd = jest.fn();
		const done = enterBabylonXR(b.scene, { onEnd });
		await new Promise((r)=>setTimeout(r, 0));
		gone.fns.forEach((f)=>f());   // 场景释放时 Babylon 清空了状态观察者:等不到 3
		await done;
		expect(onEnd).toHaveBeenCalledTimes(1);
		expect(b.xr.dispose).toHaveBeenCalledTimes(1);
	});

	test('进入途中场景被释放:不白等 3 秒,当即收尾报错', async ()=>{
		installBabylon();
		const box = {};
		const f = fakeScene(()=>{ box.scene.isDisposed = true; return Promise.resolve(); });
		box.scene = f.scene;
		f.exp.state = 0;
		f.exp.sessionManager.exitXRAsync = jest.fn(()=>Promise.resolve());   // 场景释放时状态观察者已被清空:永远等不到 3
		const t0 = Date.now();
		await expect(enterBabylonXR(f.scene)).rejects.toThrow('天文馆已关闭');
		expect(Date.now() - t0).toBeLessThan(1000);
		expect(f.exp.sessionManager.exitXRAsync).toHaveBeenCalledTimes(1);
		expect(f.xr.dispose).toHaveBeenCalledTimes(1);
	});

	test('退出后:按引擎缩放重算画布(找回设备像素比),「移动时拾取指针下网格」放回进入前', async ()=>{
		installBabylon();
		const { scene, exp } = fakeScene(()=>Promise.resolve());
		const engine = { resize: jest.fn() };
		scene.getEngine = ()=>engine;
		scene.constantlyUpdateMeshUnderPointer = false;
		const done = enterBabylonXR(scene);
		await new Promise((r)=>setTimeout(r, 0));
		scene.constantlyUpdateMeshUnderPointer = true;   // Babylon 的指针选择特性挂上时打开、卸下时不关
		exp.onStateChangedObservable.fire(3);
		expect(engine.resize).not.toHaveBeenCalled();   // 推迟一拍:会话 end 处理还要先还原引擎
		await done;
		expect(engine.resize).toHaveBeenCalledTimes(1);
		expect(scene.constantlyUpdateMeshUnderPointer).toBe(false);
	});

	test('会话结束得太早(Babylon 还没挂上结束回调,状态停在进入中):看会话标志照样收尾', async ()=>{
		installBabylon();
		const { scene, exp, xr } = fakeScene(()=>Promise.resolve());
		exp.state = 0;
		exp.sessionManager.inXRSession = false;
		const onEnd = jest.fn();
		await enterBabylonXR(scene, { onEnd });
		expect(xr.dispose).toHaveBeenCalledTimes(1);
		expect(onEnd).toHaveBeenCalledTimes(1);
	});

	test('会话在进入途中就结束了:不挂起,照样释放并通知', async ()=>{
		installBabylon();
		const { scene, exp, xr } = fakeScene(()=>Promise.resolve());
		exp.state = 3;
		const onEnd = jest.fn();
		await enterBabylonXR(scene, { onEnd });
		expect(xr.dispose).toHaveBeenCalledTimes(1);
		expect(onEnd).toHaveBeenCalledTimes(1);
	});

	test('画不出面板:进去后立刻退出、释放,错误抛给调用方', async ()=>{
		const { scene, exp, xr } = fakeScene(()=>Promise.resolve());
		await expect(enterBabylonXR(scene)).rejects.toThrow('沉浸面板画不出来');
		expect(exp.exitXRAsync).toHaveBeenCalledTimes(1);
		expect(xr.dispose).toHaveBeenCalledTimes(1);
	});

	test('会话建好后才调 onEntered(天文馆此时才换带子连线);进不去就不调', async ()=>{
		installBabylon();
		const order = [];
		const { scene } = fakeScene(()=>{ order.push('enter'); return Promise.resolve(); });
		const app = { getState: ()=>({ title: '天文馆' }), act: jest.fn(), bindExit: noop };
		enterBabylonXR(scene, { panel: app, onEntered: ()=>order.push('entered') });
		await new Promise((r)=>setTimeout(r, 0));
		expect(order).toEqual(['enter', 'entered']);
		installBabylon();
		const failed = fakeScene(()=>Promise.reject(new Error('denied')));
		const onEntered = jest.fn();
		await expect(enterBabylonXR(failed.scene, { panel: app, onEntered })).rejects.toThrow('denied');
		expect(onEntered).not.toHaveBeenCalled();
	});

	test('按头显原生分辨率出图:进沉浸用的就是带原生比例取值器的那个渲染目标(不让 Babylon 按缺省另建一个),比例在建层那一刻按会话取', async ()=>{
		installBabylon();
		window.BABYLON.WebXRManagedOutputCanvasOptions = { GetDefaults: ()=>({ canvasOptions: { antialias: true, framebufferScaleFactor: 1 } }) };
		const { scene, exp, xr: xrOf } = fakeScene(()=>Promise.resolve());
		const app = { getState: ()=>({ title: '天文馆' }), act: jest.fn(), bindExit: noop };
		const prev = global.XRWebGLLayer;
		global.XRWebGLLayer = { getNativeFramebufferScaleFactor: (session)=>(session === exp.sessionManager.session ? 1.8 : 1) };
		try{
			enterBabylonXR(scene, { panel: app });
			await new Promise((r)=>setTimeout(r, 0));
			const target = exp.enterXRAsync.mock.calls[0][2];
			expect(target).toBe(xrOf.renderTarget);
			expect(target.options.canvasOptions.antialias).toBe(true);
			expect(target.options.canvasOptions.framebufferScaleFactor).toBe(1.8);   // 原生 1.8(浏览器自己封顶在原生值)
		}finally{
			global.XRWebGLLayer = prev;
			delete window.BABYLON.WebXRManagedOutputCanvasOptions;
		}
	});

	test('换模块:会话经应用给的 xr(管家)申请(Babylon 的 _xrNavigator);管家交来的会话进去后补发一次输入源变化(手柄早连上了)', async ()=>{
		installBabylon();
		const { createSessionKeeper } = require('../xr/sessionKeeper');
		const src = { handedness: 'right' };
		const held = { inputSources: [src], addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn(), end: jest.fn() };
		const keeper = createSessionKeeper({ xr: { requestSession: ()=>Promise.resolve(held) }, doc: null, setTimer: ()=>0, clearTimer: ()=>{} });
		await keeper.xr.requestSession('immersive-vr', {});   // 上一个模块开的
		keeper.park();
		await held.end();                                     // 上一个模块撒手:会话停在管家手里
		let viaNav = null;
		const { scene, exp } = fakeScene(()=>exp.sessionManager._xrNavigator.xr.requestSession('immersive-vr', {}).then((s)=>{ viaNav = s; exp.sessionManager.session = s; }));
		exp.sessionManager._xrNavigator = { xr: { requestSession: ()=>Promise.reject(new Error('不该走真的')) } };
		const app = { getState: ()=>({ title: '天文馆' }), act: jest.fn(), bindExit: noop };
		enterBabylonXR(scene, { panel: app, xr: keeper.xr });
		await new Promise((r)=>setTimeout(r, 0));
		await new Promise((r)=>setTimeout(r, 0));
		expect(viaNav).toBe(held);
		const ev = held.dispatchEvent.mock.calls.map((c)=>c[0]).find((e)=>e.type === 'inputsourceschange');
		expect(ev).toBeTruthy();
		expect(ev.added).toEqual([src]);
		expect(ev.removed).toEqual([]);
	});

	test('面板:点把手打开;面板上的按下 / 抬起 / 轻点截下;收起后松手不漏成点天空;两只手的悬停不互相抹掉', async ()=>{
		installBabylon();
		const { scene, exp, xr: xrOf } = fakeScene(()=>Promise.resolve());
		const pre = observable();
		scene.onPrePointerObservable = pre;
		const app = { getState: ()=>({ title: '天文馆', modules: [{ id: 'module:chart3d', label: '3D 星盘' }] }), act: jest.fn(), bindExit: noop };
		enterBabylonXR(scene, { panel: app });
		await new Promise((r)=>setTimeout(r, 0));
		expect(exp.enterXRAsync).toHaveBeenCalledWith('immersive-vr', 'local-floor', xrOf.renderTarget, { optionalFeatures: ['hand-tracking'] });
		const panel = meshes.find((m)=>m.name === 'quest-xr-panel');
		const handle = meshes.find((m)=>m.name === 'quest-xr-handle');
		const ev = (type, mesh, uv, pointerId = 1)=>{ const pi = { type, event: { pointerId }, originalPickingInfo: mesh ? { hit: true, pickedMesh: mesh, getTextureCoordinates: ()=>uv || { x: 0.5, y: 0.5 } } : { hit: false } }; pre.fire(pi); return pi; };
		expect(panel.isEnabled()).toBe(false);
		expect(ev(T.POINTERDOWN, handle).skipOnPointerObservable).toBe(true);
		expect(panel.isEnabled()).toBe(true);
		expect(ev(T.POINTERUP, handle).skipOnPointerObservable).toBe(true);
		// 模块在「更多」页:先用另一只(9 号)点过去,再放开它的悬停
		const tabUv = (()=>{ const b = layoutPanel(withLocal({ title: '天文馆', modules: [{ id: 'module:chart3d', label: '3D 星盘' }] })).buttons.find((x)=>x.id === 'tab:more'); return { x: (b.x + b.w / 2) / PANEL_W, y: 1 - (b.y + b.h / 2) / PANEL_H }; })();
		ev(T.POINTERDOWN, panel, tabUv, 9);
		ev(T.POINTERUP, panel, tabUv, 9);
		ev(T.POINTERMOVE, null, null, 9);
		const lay = layoutPanel(withLocal({ title: '天文馆', modules: [{ id: 'module:chart3d', label: '3D 星盘' }], tab: 'more' }));
		const uvOf = (id)=>{ const b = lay.buttons.find((x)=>x.id === id); return { x: (b.x + b.w / 2) / PANEL_W, y: 1 - (b.y + b.h / 2) / PANEL_H }; };
		// 两只手:1 号指着按钮、2 号指着天空 —— 悬停留在按钮上;悬停轻震只给 1 号手
		const act1 = { pulse: jest.fn() };
		const act2 = { pulse: jest.fn() };
		xrOf.pointerSelection = { getXRControllerByPointerId: (id)=>({ inputSource: { gamepad: { hapticActuators: [id === 1 ? act1 : act2] } } }) };
		ev(T.POINTERMOVE, panel, uvOf('close'), 2);            // 2 号先指「收起」
		ev(T.POINTERMOVE, panel, uvOf('module:chart3d'), 1);   // 1 号指模块:悬停仍是先到的「收起」
		const n2 = act2.pulse.mock.calls.length;
		ev(T.POINTERMOVE, null, null, 2);   // 2 号移开:悬停改由 1 号定 —— 震 1 号,不震这次报移动的 2 号
		expect(act1.pulse).toHaveBeenCalledTimes(1);
		expect(act2.pulse.mock.calls.length).toBe(n2);
		ev(T.POINTERMOVE, null, null, 2);
		ev(T.POINTERDOWN, panel, uvOf('module:chart3d'), 1);
		expect(app.act).toHaveBeenCalledWith('module:chart3d');
		ev(T.POINTERUP, panel, uvOf('module:chart3d'), 1);
		// 点「收起」:按下时面板就收了,松手时射线下面已是天空 —— 这次抬起照样截下,不当成点了天空
		ev(T.POINTERDOWN, panel, uvOf('close'), 1);
		expect(panel.isEnabled()).toBe(false);
		expect(ev(T.POINTERUP, null, null, 1).skipOnPointerObservable).toBe(true);
		// 之后正常点天空:照常交给天文馆
		expect(ev(T.POINTERDOWN, null, null, 1).skipOnPointerObservable).toBeUndefined();
		expect(ev(T.POINTERUP, null, null, 1).skipOnPointerObservable).toBeUndefined();
		expect(ev(T.POINTERTAP, null, null, 1).skipOnPointerObservable).toBeUndefined();
	});

	test('画不出面板、退出时场景又被释放(等不到状态 3):不白等 3 秒', async ()=>{
		const { scene, exp, xr } = fakeScene(()=>Promise.resolve());
		exp.exitXRAsync = jest.fn(()=>{ scene.isDisposed = true; return Promise.resolve(); });
		const t0 = Date.now();
		await expect(enterBabylonXR(scene)).rejects.toThrow('沉浸面板画不出来');
		expect(Date.now() - t0).toBeLessThan(1000);
		expect(xr.dispose).toHaveBeenCalledTimes(1);
	});

	test('画不出面板:退出后照样找回设备像素比', async ()=>{
		const { scene } = fakeScene(()=>Promise.resolve());
		const engine = { resize: jest.fn() };
		scene.getEngine = ()=>engine;
		await expect(enterBabylonXR(scene)).rejects.toThrow('沉浸面板画不出来');
		expect(engine.resize).toHaveBeenCalledTimes(1);
	});

	test('两只手各按各的:抬起前把「按下网格」对到这只手自己的;没有对应按下的抬起(失去一只手时补发的保险抬起)截下', async ()=>{
		installBabylon();
		const { scene } = fakeScene(()=>Promise.resolve());
		const pre = observable();
		scene.onPrePointerObservable = pre;
		scene._inputManager = {};   // 真 Babylon 新场景里这个字段起初不存在(见 xrPressRealBabylon.test.js)
		enterBabylonXR(scene, { panel: { getState: ()=>({ title: '天文馆', modules: [] }), act: jest.fn(), bindExit: noop } });
		await new Promise((r)=>setTimeout(r, 0));
		const sun = { name: 'sun' };
		const moon = { name: 'moon' };
		const ev = (type, mesh, pointerId)=>{ const pi = { type, event: { pointerId, pointerType: 'xr' }, originalPickingInfo: mesh ? { hit: true, pickedMesh: mesh } : { hit: false } }; pre.fire(pi); return pi; };
		const im = scene._inputManager;
		ev(T.POINTERDOWN, sun, 1); im._pickedDownMesh = sun;     // Babylon 全局只记最后一次按下(这里模拟它的写入)
		ev(T.POINTERDOWN, moon, 2); im._pickedDownMesh = moon;
		const up1 = ev(T.POINTERUP, sun, 1);
		expect(up1.skipOnPointerObservable).toBeUndefined();
		expect(im._pickedDownMesh).toBe(sun);   // 左手按太阳松太阳:照常算点中太阳
		ev(T.POINTERUP, moon, 2);
		expect(im._pickedDownMesh).toBe(moon);
		// 按在空天区(XR 模拟的按下不清全局),扫过太阳松手:不算点中太阳
		im._pickedDownMesh = sun;
		ev(T.POINTERDOWN, null, 1);
		ev(T.POINTERUP, sun, 1);
		expect(im._pickedDownMesh).toBeNull();
		// 这只手早已松开,Babylon 失去它时按最后的射线补发抬起:截下
		expect(ev(T.POINTERUP, moon, 1).skipOnPointerObservable).toBe(true);
	});

	test('一只手走了:只剔除它的悬停,另一只手照旧', async ()=>{
		installBabylon();
		const { scene, exp, xr: xrOf } = fakeScene(()=>Promise.resolve());
		const pre = observable();
		scene.onPrePointerObservable = pre;
		const app = { getState: ()=>({ title: '天文馆', modules: [{ id: 'module:chart3d', label: '3D 星盘' }] }), act: jest.fn(), bindExit: noop };
		enterBabylonXR(scene, { panel: app });
		await new Promise((r)=>setTimeout(r, 0));
		const panel = meshes.find((m)=>m.name === 'quest-xr-panel');
		const handle = meshes.find((m)=>m.name === 'quest-xr-handle');
		const ev = (type, mesh, uv, pointerId)=>{ const pi = { type, event: { pointerId }, originalPickingInfo: mesh ? { hit: true, pickedMesh: mesh, getTextureCoordinates: ()=>uv || { x: 0.5, y: 0.5 } } : { hit: false } }; pre.fire(pi); return pi; };
		ev(T.POINTERDOWN, handle, null, 1);
		ev(T.POINTERUP, handle, null, 1);
		const tb = layoutPanel(withLocal({ title: '天文馆', modules: [{ id: 'module:chart3d', label: '3D 星盘' }] })).buttons.find((x)=>x.id === 'tab:more');
		const tuv = { x: (tb.x + tb.w / 2) / PANEL_W, y: 1 - (tb.y + tb.h / 2) / PANEL_H };
		ev(T.POINTERDOWN, panel, tuv, 9);
		ev(T.POINTERUP, panel, tuv, 9);
		ev(T.POINTERMOVE, null, null, 9);
		const lay = layoutPanel(withLocal({ title: '天文馆', modules: [{ id: 'module:chart3d', label: '3D 星盘' }], tab: 'more' }));
		const b = lay.buttons.find((x)=>x.id === 'module:chart3d');
		const uv = { x: (b.x + b.w / 2) / PANEL_W, y: 1 - (b.y + b.h / 2) / PANEL_H };
		const act1 = { pulse: jest.fn() };
		const live = new Set([1, 2]);
		xrOf.pointerSelection = { getXRControllerByPointerId: (id)=>(live.has(id) ? { inputSource: { gamepad: { hapticActuators: [id === 1 ? act1 : { pulse: noop }] } } } : null) };
		ev(T.POINTERMOVE, panel, uv, 2);   // 2 号先指着模块键
		live.delete(2);                    // 2 号手走了(不再报移动)
		exp.sessionManager.onXRFrameObservable.fire();
		ev(T.POINTERMOVE, panel, uv, 1);   // 1 号指上同一个键:悬停是新到的 —— 震 1 号
		expect(act1.pulse).toHaveBeenCalledTimes(1);
	});

	test('把手等位姿到了、第一次摆好才显示(不在脚底原点闪一下)', async ()=>{
		installBabylon();
		const { scene, exp } = fakeScene(()=>Promise.resolve());
		Object.assign(exp.camera.position, { x: 0, y: 0, z: 0 });
		enterBabylonXR(scene);
		await new Promise((r)=>setTimeout(r, 0));
		const handle = meshes.find((m)=>m.name === 'quest-xr-handle');
		exp.sessionManager.onXRFrameObservable.fire();
		expect(handle.isEnabled()).toBe(false);
		Object.assign(exp.camera.position, { x: 0, y: 1.6, z: 0 });
		exp.sessionManager.onXRFrameObservable.fire();
		expect(handle.isEnabled()).toBe(true);
	});

	test('进去头一两帧(位姿还没到)就开面板:先按默认眼高摆,真头位到了重摆', async ()=>{
		installBabylon();
		const { scene, exp } = fakeScene(()=>Promise.resolve());
		Object.assign(exp.camera.position, { x: 0, y: 0, z: 0 });
		enterBabylonXR(scene);
		await new Promise((r)=>setTimeout(r, 0));
		const panel = meshes.find((m)=>m.name === 'quest-xr-panel');
		exp.sessionManager.session.inputSources = [{ gamepad: { axes: [], buttons: [0, 1, 2, 3, 4, 5].map((i)=>({ pressed: i === 5 })) } }];
		exp.sessionManager.onXRFrameObservable.fire();
		expect(panel.isEnabled()).toBe(true);
		const y0 = panel.position.set.mock.calls[panel.position.set.mock.calls.length - 1][1];
		expect(y0).toBeGreaterThan(0.5);   // 没摆进地里
		const n0 = panel.position.set.mock.calls.length;
		Object.assign(exp.camera.position, { x: 0, y: 1.7, z: 0 });
		exp.camera.getDirection = ()=>({ x: 1, y: 0, z: 0 });   // 真位姿到了:人其实侧着身(朝 +x)
		exp.sessionManager.session.inputSources = [];
		exp.sessionManager.onXRFrameObservable.fire();
		expect(panel.position.set.mock.calls.length).toBe(n0 + 1);
		expect(panel.position.set.mock.calls[n0][1]).toBeGreaterThan(y0);
		expect(panel.position.set.mock.calls[n0][0]).toBeGreaterThan(0.3);   // 连朝向一起重摆:板到了人的正前方(+x),不是进入时以为的 −z
		exp.sessionManager.onXRFrameObservable.fire();
		expect(panel.position.set.mock.calls.length).toBe(n0 + 1);   // 只重摆一次
	});

	test('从外面看(A):人被放大、天球摆到正前方 1.35 米;前推放大球、球面不贴脸;走进球里回到地面;天文馆场景跟着切', async ()=>{
		installBabylon();
		const nodes = {};
		const node = (name)=>({ name, position: { set: jest.fn(function(x, y, z){ Object.assign(this, { x, y, z }); }) }, scaling: { x: 1, set: jest.fn(function(x, y, z){ Object.assign(this, { x, y, z }); }) }, rotationQuaternion: null, computeWorldMatrix: noop, dispose: jest.fn() });
		Object.assign(window.BABYLON, {
			TransformNode: function TN(name){ nodes[name] = node(name); return nodes[name]; },
			Quaternion: function Q(){ this.set = function(x, y, z, w){ Object.assign(this, { x, y, z, w }); }; },
		});
		const { scene, exp } = fakeScene(()=>Promise.resolve());
		const scaleBy = function(k){ this.x *= k; this.y *= k; this.z *= k; return this; };
		exp.camera.position = { set: jest.fn(), x: 0, y: 1.6, z: 0, scaleInPlace: scaleBy };
		exp.sessionManager.worldScalingFactor = 1;   // Babylon 的缺省
		exp.camera._referencedPosition = { x: 0, y: 1.6, z: 0, scaleInPlace: scaleBy };
		exp.camera.getDirection = ()=>({ x: 0, y: 0, z: 1 });
		const modes = [];
		const done = enterBabylonXR(scene, { sceneMode: (m)=>modes.push(m) });
		await new Promise((r)=>setTimeout(r, 0));
		const rig = nodes['quest-xr-rig'];
		const ui = nodes['quest-xr-ui'];
		expect(exp.camera.parent).toBe(rig);   // 头显相机挂在人节点下
		expect(ui.parent).toBe(rig);
		const meshOf = (n)=>meshes.find((m)=>m.name === n);
		expect(meshOf('quest-xr-panel').parent).toBe(ui);   // 面板挂在 ui 节点(带人的缩放)
		const btn = (i)=>[0, 1, 2, 3, 4, 5].map((k)=>({ pressed: k === i }));
		const frame = (axes = [], i = -1)=>{ exp.sessionManager.session.inputSources = [{ gamepad: { axes, buttons: btn(i) } }]; exp.sessionManager.onXRFrameObservable.fire(); };
		frame();
		expect(exp.sessionManager.worldScalingFactor).toBe(1);
		frame([], 4);
		expect(modes).toEqual(['orbit']);
		// 人变大走会话的 worldScalingFactor(rig 本身不缩放:相机矩阵不带缩放,公告板名牌不会跟着放大);ui 节点同倍数
		const S = exp.sessionManager.worldScalingFactor;
		expect(S).toBeCloseTo(820 / 0.6, 6);
		expect(rig.scaling.set).not.toHaveBeenCalled();
		expect(ui.scaling.x).toBe(S);
		// 这一帧里相机位置先按新缩放折算(Babylon 下一帧才按位姿 × 缩放重设)
		expect(exp.camera.position.y).toBeCloseTo(1.6 * S, 6);
		expect(exp.camera._referencedPosition.y).toBeCloseTo(1.6 * S, 6);   // 连同参考位置一起折算(否则 Babylon 当成人挪了,头高加两次)
		expect(exp.camera.minZ).toBeCloseTo(0.05 * S, 6);   // 近裁剪面同比放大(Babylon 只放大远裁剪面)
		// 天球中心(世界原点)在人本地坐标里 = 头前 1.35 米、低 0.2 米:T + S·P = 0(还没转)
		const P = { x: -rig.position.x / S, y: -rig.position.y / S, z: -rig.position.z / S };
		expect(P.x).toBeCloseTo(0, 9);
		expect(P.y).toBeCloseTo(1.4, 9);
		expect(P.z).toBeCloseTo(1.35, 9);
		// 前推一阵:球放大,但球面离脸至少留 0.3 米
		let t = 0;
		const now = jest.spyOn(performance, 'now').mockImplementation(()=>t);
		for(let i = 0; i < 60; i += 1){ t += 50; frame([0, 0, 0, -1]); }
		const radius = 820 / exp.sessionManager.worldScalingFactor;
		expect(radius).toBeGreaterThan(0.6);
		expect(Math.hypot(1.35, 0.2) - radius).toBeGreaterThanOrEqual(0.3 - 1e-6);
		// 人走进球里:回到地面(人不再放大),天文馆切回地面场景(相机位置是 位姿 × 缩放)
		const k = exp.sessionManager.worldScalingFactor;
		Object.assign(exp.camera.position, { x: 0, y: 1.4 * k, z: 1.3 * k });
		t += 16;
		frame();
		expect(modes).toEqual(['orbit', 'ground']);
		expect(exp.sessionManager.worldScalingFactor).toBe(1);
		expect(exp.camera.minZ).toBeCloseTo(0.05, 9);
		expect(ui.scaling.x).toBe(1);
		expect(rig.position.x).toBeCloseTo(0, 9);
		expect(rig.position.z).toBeCloseTo(0, 9);
		now.mockRestore();
		exp.onStateChangedObservable.fire(3);
		await done;
		expect(exp.camera.parent).toBe(null);   // 退出:相机摘下来
		expect(rig.dispose).toHaveBeenCalled();
		expect(ui.dispose).toHaveBeenCalled();
	});

	test('指向星体:握把锁定 / 再按解锁;地面上锁定后人转过去让它停在锁定那一刻的正前方方位', async ()=>{
		installBabylon();
		const node = ()=>({ position: { set: jest.fn() }, scaling: { set: jest.fn() }, rotationQuaternion: null, computeWorldMatrix: noop, dispose: jest.fn() });
		let q = null;
		Object.assign(window.BABYLON, {
			TransformNode: function TN(){ return node(); },
			Quaternion: function Q(){ q = this; this.set = function(x, y, z, w){ Object.assign(this, { x, y, z, w }); }; },
		});
		const { scene, exp } = fakeScene(()=>Promise.resolve());
		exp.camera.position = { set: jest.fn(), x: 0, y: 1.6, z: 0 };
		exp.camera.getDirection = ()=>({ x: 0, y: 0, z: 1 });
		const ctrl = { inputSource: {} };
		exp.sessionManager.session.inputSources = [];
		const xrInput = { controllers: [ctrl] };
		scene.createDefaultXRExperienceAsync = jest.fn(()=>Promise.resolve({ baseExperience: exp, dispose: jest.fn(), input: xrInput, pointerSelection: null }));
		// 星在正右方(+x,远处);射线怎么指都拾取到它
		const starPos = { x: 500, y: 1.6, z: 0 };
		const inspect = ()=>({ pick: ()=>({ key: 's:1' }), label: ()=>({ title: 'Sirius' }), detail: ()=>({ title: 'Sirius', rows: [] }), position: ()=>starPos });
		ctrl.getWorldPointerRayToRef = (r)=>{ r.origin = { x: 0, y: 1.6, z: 0 }; r.direction = { x: 1, y: 0, z: 0 }; };
		window.BABYLON.Ray = function R(){ this.origin = {}; this.direction = {}; };
		const done = enterBabylonXR(scene, { inspect });
		await new Promise((r)=>setTimeout(r, 0));
		const btn = (i)=>[0, 1, 2, 3, 4, 5].map((k)=>({ pressed: k === i }));
		const frame = (i = -1)=>{ exp.sessionManager.session.inputSources = [{ gamepad: { axes: [], buttons: btn(i) } }]; exp.sessionManager.onXRFrameObservable.fire(); };
		let t = 0;
		const now = jest.spyOn(performance, 'now').mockImplementation(()=>t);
		frame();
		frame(1);   // 握把:选中指着的星并锁定
		frame();
		// 锁定那一刻正前方 = +z;星在 +x:人节点绕竖轴转,把星转到 +z 方位(本地)
		for(let i = 0; i < 80; i += 1){ t += 50; frame(); }
		const yaw = 2 * Math.atan2(q.y, q.w);
		expect(Math.abs(Math.abs(yaw) - Math.PI / 2)).toBeLessThan(0.02);
		expect(Math.abs(q.x) + Math.abs(q.z)).toBeLessThan(1e-9);   // 地面不歪
		frame(1);   // 再按:解锁
		frame();
		now.mockRestore();
		exp.onStateChangedObservable.fire(3);
		await done;
	});

	test('拇指微手势:左右划转一步;点一下播放 / 暂停(交给应用,再点回到上次那一档);点两下开合面板', async ()=>{
		installBabylon();
		const node = ()=>({ position: { set: jest.fn() }, scaling: { set: jest.fn() }, rotationQuaternion: null, computeWorldMatrix: noop, dispose: jest.fn() });
		let q = null;
		Object.assign(window.BABYLON, {
			TransformNode: function TN(){ return node(); },
			Quaternion: function Q(){ q = this; this.set = function(x, y, z, w){ Object.assign(this, { x, y, z, w }); }; },
		});
		const { scene, exp } = fakeScene(()=>Promise.resolve());
		exp.camera.position = { set: jest.fn(), x: 0, y: 1.6, z: 0 };
		exp.camera.getDirection = ()=>({ x: 0, y: 0, z: 1 });
		let speed = 0;
		const app = {
			getState: ()=>({ title: '天文馆', play: [0, 1, 60, 3600].map((v)=>({ id: `play:${v}`, label: `${v}`, active: v === speed })) }),
			act: jest.fn((id)=>{ if(id.startsWith('play:')){ speed = Number(id.slice(5)); } }),
		};
		const done = enterBabylonXR(scene, { panel: app });
		await new Promise((r)=>setTimeout(r, 0));
		const hand = { hand: {}, handedness: 'left', profiles: ['oculus-hand'], gamepad: { axes: [], buttons: Array.from({ length: 10 }, ()=>({ pressed: false })) } };
		let t = 1000;
		const nowSpy = jest.spyOn(performance, 'now').mockImplementation(()=>t);
		const go = (pressed = [], ms = 16)=>{
			hand.gamepad.buttons.forEach((b, i)=>{ b.pressed = pressed.includes(i); });
			exp.sessionManager.session.inputSources = [hand];
			t += ms;
			exp.sessionManager.onXRFrameObservable.fire();
		};
		const yaw = ()=>2 * Math.atan2(q.y, q.w);
		go(); go(); go();
		const y0 = yaw();
		go([6]);
		expect(Math.abs(yaw() - y0)).toBeCloseTo(Math.PI / 6, 6);
		go(); go([5]);
		expect(yaw() - y0).toBeCloseTo(0, 6);
		const panel = meshes.find((m)=>m.name === 'quest-xr-panel');
		expect(panel.isEnabled()).toBe(false);   // 左手 5 号键(左划)不当成 Y 开面板
		go([4]);   // 左手 4 号(系统菜单)不当成 X 换视角
		go();
		const tap = ()=>{ go([9]); go(); for(let i = 0; i < 30; i += 1){ go(); } };
		tap();
		expect(app.act).toHaveBeenLastCalledWith('play:60');
		speed = 3600;   // 面板上换成 3600 倍
		tap();
		expect(app.act).toHaveBeenLastCalledWith('play:0');
		tap();
		expect(app.act).toHaveBeenLastCalledWith('play:3600');
		go([9]); go(); go([9], 100);
		expect(panel.isEnabled()).toBe(false);   // 点两下要等 150 毫秒、确认没跟着一捏才算(连捏两下常被头显顺带报成点两下)
		go(); go([], 200);
		expect(panel.isEnabled()).toBe(true);
		nowSpy.mockRestore();
		exp.onStateChangedObservable.fire(3);
		await done;
	});

	test('天文馆交了天空几何与星官数据:有手在场、逐帧跑摘星 / 拖太阳 / 描星宿的判定不出错;退出照常', async ()=>{
		installBabylon();
		const node = ()=>({ position: { set: jest.fn() }, scaling: { set: jest.fn() }, rotationQuaternion: null, computeWorldMatrix: noop, dispose: jest.fn() });
		Object.assign(window.BABYLON, {
			TransformNode: function TN(){ return node(); },
			Quaternion: function Q(){ this.set = function(x, y, z, w){ Object.assign(this, { x, y, z, w }); }; },
		});
		const { scene, exp } = fakeScene(()=>Promise.resolve());
		exp.camera.position = { set: jest.fn(), x: 0, y: 1.6, z: 0 };
		exp.camera.getDirection = ()=>({ x: 0, y: 0, z: 1 });
		const sky = { frame: jest.fn(()=>null), project: jest.fn(()=>null), angles: jest.fn(()=>null), clock: { begin: jest.fn(), preview: jest.fn(), commit: jest.fn(), cancel: jest.fn() } };
		const asterisms = require('../../data/chineseAsterisms.json');
		const done = enterBabylonXR(scene, { sky: ()=>sky, asterisms });
		await new Promise((r)=>setTimeout(r, 0));
		const hand = { hand: {}, handedness: 'right', profiles: ['oculus-hand'], gamepad: { axes: [], buttons: Array.from({ length: 10 }, ()=>({ pressed: false })) } };
		for(let i = 0; i < 5; i += 1){
			exp.sessionManager.session.inputSources = [hand];
			exp.sessionManager.onXRFrameObservable.fire();
		}
		exp.onStateChangedObservable.fire(3);
		await done;
		expect(sky.clock.cancel).not.toHaveBeenCalled();   // 没拖过:退出不动天文馆的时刻
	});

	test('进不去:当场释放这一套沉浸体验并把错误抛给调用方', async ()=>{
		const { scene, xr } = fakeScene(()=>Promise.reject(new Error('被拒')));
		await expect(enterBabylonXR(scene)).rejects.toThrow('被拒');
		expect(xr.dispose).toHaveBeenCalledTimes(1);
	});
});

describe('调整面板(three.js)', ()=>{
	const uvOf = (state, id)=>{
		const b = layoutPanel(state).buttons.find((x)=>x.id === id);
		return { x: (b.x + b.w / 2) / PANEL_W, y: 1 - (b.y + b.h / 2) / PANEL_H };
	};
	const appState = { title: '主限法天球', summary: '示例 · 2024-04-08 21:30', time: { steps: [{ id: 'time:-1d', label: '−1日' }, { id: 'time:+1d', label: '+1日' }] }, profiles: [{ id: 'profile:a', label: '示例', active: true }], modules: [{ id: 'module:planetarium', label: '天文馆' }] };
	// 与控制器拼出来的面板状态一致(本地的地面开关、视角三键、退出待确认)
	const composed = (st)=>({
		...appState,
		toggles: [{ id: 'local:ground', label: '脚下地面', on: st.ground }],
		view: [{ id: 'view:inside', label: '站在球心', active: st.view === 'inside' }, { id: 'view:orb', label: '捧在面前', active: st.view === 'orb' }, { id: 'view:reset', label: '复位', active: false }],
		lens: require('../xr/lensPref').lensItems('m'),
		langs: [{ id: 'lang:en', label: 'English', active: false }, { id: 'lang:zh', label: '中文', active: true }],
		exitArmed: !!st.exitArmed,
		tab: st.tab || 'time',
	});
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
		const groundOf = ()=>overlayOf().children[0];
		return { scene, renderer, session, done, onEnd, click, panelMesh, handleMesh, groundOf, c0, c1 };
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
		go([6]);   // 右划
		expect(yawOf(x.scene.quaternion) - y0).toBeCloseTo(Math.PI / 6, 6);   // 与摇杆往右推同向
		go([6]);
		expect(yawOf(x.scene.quaternion) - y0).toBeCloseTo(Math.PI / 6, 6);
		go();
		go([5]);   // 左划(左手系统菜单 / 手的 5 号键不当成 B 开面板)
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
		expect(x.groundOf().position.toArray()).toEqual([0, 0, 0]);   // 真实地板上、人脚下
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
		const st = composed({ ground: true, view: 'inside' });
		x.click('panel', uvOf(st, 'time:-1d'));
		expect(app.act).toHaveBeenCalledWith('time:-1d');
		// 捏合时射线往下一滑,松开时落在「+1日」上:仍按按下时的「−1日」算
		x.click('panel', uvOf(st, 'time:-1d'), { which: 'panel', uv: uvOf(st, 'time:+1d') });
		expect(app.act.mock.calls.map((c)=>c[0])).toEqual(['time:-1d', 'time:-1d']);
		x.click('panel', uvOf(st, 'tab:show'));   // 地面开关在「显示」页、视角在「视角」页
		x.click('panel', uvOf(composed({ ground: true, view: 'inside', tab: 'show' }), 'local:ground'));
		x.renderer.loop(1016);
		expect(x.groundOf().visible).toBe(false);
		x.click('panel', uvOf(composed({ ground: false, view: 'inside', tab: 'show' }), 'tab:view'));
		x.click('panel', uvOf(composed({ ground: false, view: 'inside', tab: 'view' }), 'view:orb'));
		x.renderer.loop(1032);
		expect(x.scene.scale.x).toBeCloseTo(0.55 / 400, 9);
		expect(app.act).toHaveBeenCalledTimes(2);   // 本地项、页签都不打扰应用
		const st2 = composed({ ground: false, view: 'orb', tab: 'view' });
		x.click('panel', uvOf(st2, 'exit'));
		await new Promise((r)=>setTimeout(r, 0));
		expect(x.session.ends).toBe(0);   // 第一下只是待确认
		x.click('panel', uvOf({ ...st2, exitArmed: true }, 'exit'));
		await x.done;
		expect(x.session.ends).toBe(1);
		expect(x.onEnd).toHaveBeenCalledTimes(1);
		expect(x.scene.scale.toArray()).toEqual([1, 1, 1]);
	});

	test('扣着扳机指着把手时按 B 打开面板:松手不会再按一次把手把面板关上;松手没成点选(被打断)时按下记的作废', async ()=>{
		const app = { getState: ()=>appState, act: jest.fn() };
		const x = await enter(app);
		x.renderer.loop(1000);
		global.__xrHit = 'handle';
		x.c0.dispatchEvent({ type: 'selectstart' });
		step(x.renderer, x.session, 1016, pad([0, 0, 0, 0], [5]));
		expect(x.panelMesh().visible).toBe(true);
		x.c0.dispatchEvent({ type: 'select' });
		global.__xrHit = null;
		expect(x.panelMesh().visible).toBe(true);
		// 按下在「−1日」上、随后 selectend 没跟 select(系统打断):下一次单独的 select 不该再点「−1日」
		global.__xrHit = 'panel'; global.__xrUv = uvOf(composed({ ground: true, view: 'inside' }), 'time:-1d');
		x.c0.dispatchEvent({ type: 'selectstart' });
		x.c0.dispatchEvent({ type: 'selectend' });
		global.__xrHit = null;
		x.c0.dispatchEvent({ type: 'select' });
		expect(app.act).not.toHaveBeenCalled();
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
		const st = composed({ ground: true, view: 'inside' });
		const h0 = { pulse: jest.fn() };
		const h1 = { pulse: jest.fn() };
		x.c0.dispatchEvent({ type: 'connected', data: { gamepad: { hapticActuators: [h0] } } });
		x.c1.dispatchEvent({ type: 'connected', data: { gamepad: { hapticActuators: [h1] } } });
		const blank = { x: 0.02, y: 1 - 300 / PANEL_H };   // 行标签那一列:板上但不是按钮
		global.__xrHitFor = (c)=>(c === x.c0 ? { which: 'panel', uv: blank } : (c === x.c1 ? { which: 'panel', uv: uvOf(st, 'time:+1d') } : null));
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
		x.click('panel', uvOf(composed({ ground: true, view: 'inside' }), 'tab:view'));
		x.click('panel', uvOf(composed({ ground: true, view: 'inside', tab: 'view' }), 'view:reset'));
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
