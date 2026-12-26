// 主限法天球的测试台:桌面版组件的真实例 + 真的天球引擎(真 three、假渲染器)+ 实测的应期表;不挂进页面,时间与逐帧由测试推。
// 用到它的测试要先把 three 换成真的(见各文件开头的 jest.mock)。
import * as THREE from 'three';
import AstroPDSphere from '../../../components/astro3d/AstroPDSphere';
import PDSphereEngine from '../../../components/astro3d/PDSphereEngine';
import FIXTURE from '../../../components/astro3d/__tests__/__fixtures__/pd3d.alcabitius.json';
import { natalSourceKey } from '../../../utils/derivedChartSource';

export const BIRTH = '1990-03-13 12:30:00';
export { FIXTURE };

// 假画布:量字宽按字数算,画什么都吞掉;texts 记下写过的每一行字
export const texts = [];
export function fakeCanvas(){
	const make = ()=>{
		const state = { font: '' };
		return new Proxy(state, {
			get: (t, k)=>{
				if(k === 'measureText'){ return (s)=>({ width: `${s}`.length * (Number((/(\d+(?:\.\d+)?)px/.exec(t.font) || [])[1]) || 10) * 0.6 }); }
				if(k === 'fillText'){ return (s)=>{ texts.push(`${s}`); }; }
				if(k === 'getImageData'){ return ()=>({ data: new Uint8ClampedArray(4) }); }
				if(k === 'createRadialGradient' || k === 'createLinearGradient'){ return ()=>({ addColorStop(){} }); }
				return k in t ? t[k] : ()=>{};
			},
		});
	};
	const was = window.HTMLCanvasElement.prototype.getContext;
	window.HTMLCanvasElement.prototype.getContext = function getContext(){ if(!this.fakeCtx){ this.fakeCtx = make(); } return this.fakeCtx; };
	return ()=>{ window.HTMLCanvasElement.prototype.getContext = was; };
}

// 假时钟:performance.now 与 requestAnimationFrame 由 run(毫秒) 推着走
export function fakeTime(){
	const was = { raf: window.requestAnimationFrame, caf: window.cancelAnimationFrame, now: performance.now };
	let t = 1000;
	let queue = [];
	window.requestAnimationFrame = (fn)=>{ queue.push(fn); return queue.length; };
	window.cancelAnimationFrame = ()=>{};
	performance.now = ()=>t;
	return {
		get now(){ return t; },
		run(ms, step = 14){
			for(let left = ms; left > 0; left -= step){
				t += Math.min(step, left);
				const now = queue;
				queue = [];
				now.forEach((fn)=>fn(t));
			}
		},
		restore(){ window.requestAnimationFrame = was.raf; window.cancelAnimationFrame = was.caf; performance.now = was.now; },
	};
}

export function pdBench({ rows = FIXTURE.rows, props = {} } = {}){
	const applied = [];
	const value = { params: { birth: BIRTH }, chart: { objects: [] } };
	const inst = new AstroPDSphere({ value, pdYears: 100, buildRequest: ()=>null, onPdConfigApply: (...a)=>applied.push(a), ...props });
	inst.setState = (p, cb)=>{
		const next = typeof p === 'function' ? p(inst.state, inst.props) : p;
		if(next){ inst.state = { ...inst.state, ...next }; }
		if(cb){ cb(); }
	};
	const renderer = {
		domElement: document.createElement('canvas'), copies: [],
		setPixelRatio(){}, setSize(){}, setClearColor(){}, render(){}, dispose(){}, forceContextLoss(){},
		capabilities: { getMaxAnisotropy: ()=>16 },
		copyTextureToTexture(src, dst, region, at){ renderer.copies.push({ src, dst, x: at.x, y: at.y }); },
	};
	const engine = new PDSphereEngine({ dom: document.createElement('div'), width: 800, height: 600, createRenderer: ()=>renderer, createControls: ()=>({ addEventListener(){}, update(){}, dispose(){}, target: new THREE.Vector3() }) });
	engine.init();
	engine.onTrueMotionInfo = (info)=>inst.setState({ trueInfo: info });
	const res = { ...FIXTURE, rows };
	engine.setData(res);
	engine.scene.updateMatrixWorld(true);
	inst.engine = engine;
	inst.res = res;
	inst.setState({ rows, rowsSig: natalSourceKey(value), frameLayers: { ...engine.frameLayers }, virtualToggles: { ...engine.virtualToggles }, focusMode: engine.focusMode !== false });
	return { inst, engine, renderer, applied, rowAt: (re, far = 30)=>rows.findIndex((r)=>re.test(r.prom) && Math.abs(r.arc) > far) };
}

// 头显那样的一对眼睛:从 head 朝 gaze 看(都是世界坐标),两眼相距 6.3 厘米
export function twoEyes(head, gaze, roll = 0){
	const cam = new THREE.PerspectiveCamera(90, 1, 0.05, 100);
	cam.position.set(head[0], head[1], head[2]);
	cam.lookAt(head[0] + gaze[0], head[1] + gaze[1], head[2] + gaze[2]);
	cam.rotateZ(roll);
	cam.updateMatrixWorld(true);
	const side = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0);
	const eyes = [-1, 1].map((s)=>{ const c = cam.clone(); c.position.addScaledVector(side, s * 0.0315); c.updateMatrixWorld(true); return c; });
	const both = new THREE.ArrayCamera(eyes);
	both.matrixWorld.copy(cam.matrixWorld);
	return both;
}
