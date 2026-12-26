// 留着模块不拆(keep.js):睡下的次序、叫醒、只拆一次;进进出出多少回,手与面板那些着色器只编头一回
import * as THREE from 'three';
import { createKeep, pinPrograms } from '../xr/keep';
import { paperGl } from './helpers/paperGl';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});

function world({ pooled = true, sleeps = true, wakes = true } = {}){
	const order = [], gl = { id: 'gl' }, on = { sessionend: [] }, pool = { owns: ()=>pooled, sound: ()=>pool.fine, fine: true, sleep: ()=>{ order.push('睡下'); return sleeps; }, wake: ()=>{ order.push('叫醒'); return wakes; } };
	const renderer = { getContext: ()=>gl, setAnimationLoop: (f)=>order.push(f ? '循环' : '停循环'), resetState: ()=>order.push('复位'), xr: { addEventListener: (t, f)=>on[t].push(f), removeEventListener: (t, f)=>{ on[t] = on[t].filter((x)=>x !== f); } } };
	const close = jest.fn(()=>order.push('拆')), keep = createKeep({ renderer, close, pool }), end = ()=>{ order.push('three 收尾'); on.sessionend.slice().forEach((f)=>f()); };
	return { order, pool, renderer, close, keep, end, on, rt: { dispose: ()=>order.push('画布') } };
}

test('等 three 自己收完,才停循环、释放头显那张画布、睡下;叫醒先拿回上下文,再让 three 忘掉旧状态', ()=>{
	const w = world();
	expect(w.keep.can()).toBe(true); expect(w.keep.park(w.rt)).toBe(true);
	expect(w.order).toEqual([]); expect(w.keep.ok()).toBe(false); expect(w.keep.can()).toBe(false);
	w.end();
	expect(w.order).toEqual(['three 收尾', '停循环', '画布', '睡下']); expect(w.keep.ok()).toBe(true); expect(w.on.sessionend).toHaveLength(0);
	expect(w.keep.wake()).toBe(true); expect(w.order.slice(4)).toEqual(['叫醒', '复位']);
	expect(w.keep.wake()).toBe(false); expect(w.keep.can()).toBe(true); expect(w.close).not.toHaveBeenCalled();
	for(let i = 0; i < 45; i += 1){ w.keep.park(null); w.end(); expect(w.keep.wake()).toBe(true); }
	expect(w.on.sessionend).toHaveLength(0);
});

test('留不住的:不是池里的上下文、没有池子、上下文丢了 —— 不留;睡不下、叫不醒、被写脏了 —— 不算好好的', ()=>{
	expect(world({ pooled: false }).keep.can()).toBe(false); expect(createKeep({ renderer: world().renderer, close(){}, pool: null }).can()).toBe(false);
	const lost = world(); lost.pool.fine = false; expect(lost.keep.can()).toBe(false); expect(lost.keep.park()).toBe(false);
	const bad = world({ sleeps: false }); bad.keep.park(bad.rt); bad.end(); expect(bad.keep.ok()).toBe(false); expect(bad.keep.wake()).toBe(false);
	const dirty = world(); dirty.keep.park(); dirty.end(); dirty.pool.fine = false; expect(dirty.keep.ok()).toBe(false);
	const deaf = world({ wakes: false }); deaf.keep.park(); deaf.end(); expect(deaf.keep.wake()).toBe(false); expect(deaf.order).not.toContain('复位');
});

test('收到一半抛错:不算留住了;three 一直没收完的也不算', ()=>{
	const quiet = jest.spyOn(console, 'error').mockImplementation(()=>{}), w = world();
	w.keep.park({ dispose(){ throw new Error('x'); } }); w.end(); expect(w.keep.ok()).toBe(false); expect(w.order).not.toContain('睡下'); quiet.mockRestore();
	const never = world(); never.keep.park(); expect(never.keep.ok()).toBe(false); expect(never.keep.wake()).toBe(false);
});

test('不留了:真拆只拆一次;拆了以后 three 才收完,也不再睡下', ()=>{
	const w = world(); w.keep.park(w.rt); w.keep.drop(); w.keep.drop(); w.end();
	expect(w.close).toHaveBeenCalledTimes(1); expect(w.order).not.toContain('睡下'); expect(w.keep.ok()).toBe(false); expect(w.keep.wake()).toBe(false);
});

// 真的 three,纸上的显卡:每来一回都新做一套、走时全拆
describe('手与面板那些着色器', ()=>{
	const visit = (renderer, pin)=>{
		const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(), box = new THREE.PlaneGeometry(1, 1), map = new THREE.CanvasTexture(document.createElement('canvas'));
		const add = (m, more = {})=>{ const o = new THREE.Mesh(box, m); Object.assign(o.userData, more); scene.add(o); return o; };
		const panel = add(new THREE.MeshBasicMaterial({ map, transparent: true }));
		add(new THREE.MeshBasicMaterial({ color: 0xff0000 })); add(new THREE.MeshBasicMaterial({ color: 0x00ff00 }));
		add(new THREE.ShaderMaterial({ vertexShader: 'void main(){ gl_Position = vec4(0.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }' }));
		add(new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: 'void main(){ gl_Position = vec4(1.0); }', fragmentShader: 'out vec4 o; void main(){ o = vec4(1.0); }' }));
		camera.position.z = 2; renderer.compile(scene, camera); renderer.render(scene, camera);
		const count = pin ? pinPrograms(renderer, [scene, null]) : 0;
		scene.children.forEach((o)=>{ if(o.material.map){ o.material.map.dispose(); } o.material.dispose(); }); box.dispose();
		return { count, map: panel.material.map };
	};
	const make = ()=>{ const canvas = document.createElement('canvas'), gl = paperGl(canvas), renderer = new THREE.WebGLRenderer({ canvas, context: gl }); return { renderer, gl }; };

	test('不占着:每来一回全部重编;占着:四十五回只编头一回,份数、显卡资源都不涨,贴图照样撒手', ()=>{
		const a = make(); visit(a.renderer, false); const first = a.gl.log.linked; visit(a.renderer, false);
		expect(first).toBeGreaterThanOrEqual(4); expect(a.gl.log.linked).toBe(first * 2);
		const b = make(), one = visit(b.renderer, true), held = b.gl.log.live.size; expect(one.map).toBe(null); expect(one.count).toBe(first);
		for(let i = 0; i < 45; i += 1){ expect(visit(b.renderer, true).count).toBe(first); }
		expect(b.gl.log.linked).toBe(first); expect(b.gl.log.live.size).toBe(held); expect(b.renderer.info.programs).toHaveLength(first);
	});
	test('只占挑中的那几样;没编过的不占', ()=>{
		const { renderer } = make(), scene = new THREE.Scene(), mine = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial()), theirs = new THREE.Mesh(mine.geometry, new THREE.MeshBasicMaterial({ transparent: true, alphaTest: 0.5 })), never = new THREE.MeshNormalMaterial();
		mine.userData = { questFat: true, holeMat: never }; scene.add(mine, theirs); renderer.compile(scene, new THREE.PerspectiveCamera());
		const was = theirs.material.dispose; expect(pinPrograms(renderer, [scene], (o)=>!!o.userData.questFat)).toBe(1);
		expect(theirs.material.dispose).toBe(was); expect(Object.prototype.hasOwnProperty.call(never, 'dispose')).toBe(false); expect(pinPrograms({}, [scene])).toBe(0);
	});
});
