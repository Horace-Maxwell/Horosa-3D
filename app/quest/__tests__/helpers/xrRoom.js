// 假的头显:会话、两只眼的相机、两只手柄、渲染器。用它的测试要先把 three 换成真的(见 threeXRSky.test.js 开头),矩阵与场景树才算数。
import * as THREE from 'three';

const noop = ()=>{};
// 够画板用的假画布上下文:没列出的绘图方法一律空跑,渐变返回能 addColorStop 的对象
export const fakeCtx = ()=>new Proxy({ measureText: (t)=>({ width: `${t}`.length * 20 }) }, {
	get: (o, k)=>(k in o ? o[k] : ()=>({ addColorStop: noop })),
	set: (o, k, v)=>{ o[k] = v; return true; },
});

export function fakeSession(extra = {}){
	const ls = {};
	return {
		inputSources: [], ls, visibilityState: 'visible', ...extra,
		addEventListener(t, fn){ (ls[t] = ls[t] || []).push(fn); },
		removeEventListener(t, fn){ ls[t] = (ls[t] || []).filter((f)=>f !== fn); },
		fire(t, e = {}){ (ls[t] || []).slice().forEach((fn)=>fn(e)); },
		end(){ (ls.end || []).slice().forEach((fn)=>fn()); return Promise.resolve(); },
	};
}

// 两只眼各 1680×1760 的头显相机;头的位置与朝向(绕竖直轴 yaw、抬头 pitch)随测试改
export function fakeHead(){
	const cam = new THREE.ArrayCamera([0, 1].map((i)=>{
		const c = new THREE.PerspectiveCamera(90, 1680 / 1760, 0.05, 1000);
		c.viewport = new THREE.Vector4(i * 1680, 0, 1680, 1760);
		return c;
	}));
	cam.look = (x, y, z, yaw = 0, pitch = 0)=>{
		cam.position.set(x, y, z);
		cam.quaternion.setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ'));
		cam.updateMatrixWorld(true);
		cam.cameras.forEach((c, i)=>{ c.position.set((i ? 1 : -1) * 0.032, 0, 0).applyQuaternion(cam.quaternion).add(cam.position); });
	};
	cam.look(0, 1.6, 0);
	return cam;
}

// calls 按先后记下画了什么、清了什么
export function fakeRenderer(head){
	const controllers = [0, 1].map(()=>{ const g = new THREE.Group(); g.position.set(0.2, 1.3, -0.2); return g; });
	const calls = [];
	const r = {
		autoClear: true, loop: null, calls, target: null, controllers, clearColor: new THREE.Color(0), clearAlpha: 0,
		getRenderTarget(){ return r.target; },
		setRenderTarget(t){ r.target = t; },
		getClearColor(c){ return c.copy(r.clearColor); },
		getClearAlpha: ()=>r.clearAlpha,
		setClearColor(c, a){ r.clearColor.set(c); r.clearAlpha = a; },
		xr: {
			enabled: false, setReferenceSpaceType: noop, setSession: ()=>Promise.resolve(), setFramebufferScaleFactor: noop, setFoveation: noop,
			getController: (i)=>controllers[i], getReferenceSpace: ()=>null, getCamera: ()=>head,
		},
		setAnimationLoop(fn){ r.loop = fn; },
		render(scene, camera){ calls.push({ scene, camera, target: r.target, xr: r.xr.enabled, autoClear: r.autoClear }); },
		clearDepth(){ calls.push({ clearDepth: true, target: r.target }); },
	};
	return r;
}

// 右手柄:摇杆推到 axes,按着 pressed 这几号键
export const stick = (axes, pressed = [])=>[{ handedness: 'right', gamepad: { axes: [0, 0, ...axes], buttons: [0, 1, 2, 3, 4, 5].map((i)=>({ pressed: pressed.includes(i) })) } }];

// 手柄转过去,射线指着 at
export function aimRay(c, at){
	c.lookAt(at.x, at.y, at.z);
	c.rotateY(Math.PI);      // lookAt 让 +Z 朝过去,射线走 −Z
	c.updateMatrixWorld(true);
}
