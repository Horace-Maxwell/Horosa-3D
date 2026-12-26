// 两只有骨架的手(或两只手柄)在天文馆里真动作:手在哪、射线指哪、手形(张开 / 攥拳 / 捏合)、跟丢、拔掉换手柄,逐帧交给沉浸会话。
// 时钟由测试拨(performance.now 换成假的),用它的测试要先把 three 换成真的(见 threeXRSky.test.js 开头)。
import * as THREE from 'three';
import { enterThreeXR } from '../../xr/threeXR';
import { JOINTS } from '../../xr/handShape';
import { aimRay, fakeHead, fakeRenderer, fakeSession } from './xrRoom';

const DT = 1000 / 72, clock = { t: 1000 }, V = (x, y, z)=>new THREE.Vector3(x, y, z);
export const useClock = ()=>jest.spyOn(performance, 'now').mockImplementation(()=>clock.t);
export const deg = (yaw, alt)=>{ const a = yaw * Math.PI / 180, b = alt * Math.PI / 180; return V(Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)); };
// stars = { 名字: 单位方向(没转以前) };reach 拾取几度
export async function lab({ stars, reach = 2.2, bare = true, target = {}, rows = 6 }){
	const head = fakeHead(), session = fakeSession(), r = fakeRenderer(head);
	let pose = null, svc = null, now = 0;
	const at = (k)=>{ const v = stars[k].clone().applyQuaternion(new THREE.Quaternion(pose.q.x, pose.q.y, pose.q.z, pose.q.w)); const c = pose.ball || pose.head; return v.multiplyScalar(pose.ball ? pose.ball.r : 100).add(V(c.x, c.y, c.z)); };
	const adapter = {
		pick({ origin: o, direction: d }, w = 1){ const dir = V(d.x, d.y, d.z).normalize(); let best = null, bd = reach * w; Object.keys(stars).forEach((k)=>{ const p = at(k), g = dir.angleTo(V(p.x - o.x, p.y - o.y, p.z - o.z)) * 180 / Math.PI; if(g < bd){ bd = g; best = { key: k }; } }); return best; },
		label: (t)=>({ title: t.key, kicker: '' }), position: (t)=>(stars[t.key] ? at(t.key) : null),
		detail: (t)=>({ kicker: '星', title: t.key, subtitle: '', rows: Array.from({ length: rows }, (_, i)=>[`第${i}行`, '30°']) }),
	};
	const fingers = [0, 1].map(()=>{ const g = new THREE.Group(); g.joints = {}; JOINTS.forEach((n)=>{ g.joints[n] = new THREE.Group(); g.joints[n].jointRadius = 0.01; g.add(g.joints[n]); }); return g; });
	r.xr.getHand = (i)=>fingers[i]; const ls = {}; r.xr.getReferenceSpace = ()=>({ addEventListener: (t, f)=>{ ls[t] = f; }, removeEventListener(){} });
	const hands = [0, 1].map((i)=>({ i, pos: V(i ? -0.2 : 0.2, 1.3, -0.35), aim: V(0, -50, -5), lost: false, shape: 'open', src: null }));
	const plug = (h, b)=>{ h.src = { handedness: h.i ? 'left' : 'right', gripSpace: h, gamepad: { axes: [0, 0, 0, 0], buttons: Array.from({ length: 6 }, ()=>({ pressed: false })) }, ...(b ? { hand: new Map(), profiles: ['oculus-hand'] } : { profiles: ['oculus-touch-v3'] }) }; };
	hands.forEach((h)=>plug(h, bare));
	const sources = ()=>{ session.inputSources = hands.filter((h)=>h.src).map((h)=>h.src); };
	sources();
	const t = { kind: 'sky', renderer: r, scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), views: { ground: { mode: 'ground', label: ()=>'地面' }, outside: { mode: 'outside', label: ()=>'外面' } }, firstView: 'ground', place(p){ pose = p; }, inspect: ()=>adapter, ...target, onStart(s){ svc = s; } };
	window.__horosaXRProbe = {};
	const done = enterThreeXR(t, { xr: { requestSession: ()=>Promise.resolve(session) }, panel: { getState: ()=>({ module: 'planetarium' }), act(){} } });
	done.catch(()=>{});
	await new Promise((f)=>setTimeout(f, 0)); await new Promise((f)=>setTimeout(f, 0));
	hands.forEach((h)=>r.controllers[h.i].dispatchEvent({ type: 'connected', data: h.src }));
	const FAR = { open: [1.4, 1.4, 1.4, 1.4], fist: [0.5, 0.5, 0.5, 0.5], pinch: [0.9, 1.3, 1.3, 1.3] };
	const setJoints = (h)=>{
		const g = fingers[h.i], L = 0.095, w = h.pos.clone(), k = w.clone().add(h.palm ? V(0, L, 0) : V(0, 0, -L)), mid = w.clone().add(k).multiplyScalar(0.5), f = h.curl || FAR[h.shape];
		JOINTS.forEach((n)=>{ g.joints[n].visible = !h.lost; g.joints[n].position.copy(mid); });
		g.joints.wrist.position.copy(w); g.joints['middle-finger-phalanx-proximal'].position.copy(k);
		['index', 'middle', 'ring', 'pinky'].forEach((n, i)=>{ g.joints[`${n}-finger-tip`].position.set(mid.x, mid.y - f[i] * L, mid.z); });
		// 掌心朝着脸:手竖起来,食指根、小指根分在两边(不给 palm 时两处叠着 = 分不出掌心朝哪)
		if(h.palm){
			const e = head.position.clone().sub(w).setY(0).normalize().multiplyScalar(h.palm), t = V(0, 1, 0).cross(e).multiplyScalar(h.i ? -0.03 : 0.03);
			g.joints['index-finger-phalanx-proximal'].position.copy(k).add(t); g.joints['pinky-finger-phalanx-proximal'].position.copy(k).sub(t);
		}
		const it = g.joints['index-finger-tip'].position; g.joints['thumb-tip'].position.copy(it).add(V(h.gap !== undefined ? h.gap : h.shape === 'pinch' ? 0.008 : 0.05, 0, 0));
		g.visible = !!(h.src && h.src.hand) && !h.lost; g.updateMatrixWorld(true);
	};
	const xrFrame = { getViewerPose: ()=>({ transform: { position: head.position } }), getPose: (h)=>(h.lost ? null : { transform: { position: h.pos } }) };
	const x = {
		scene: t.scene,
		r, hands, session, done, at, adapter, head, stars, get svc(){ return svc; }, probe: window.__horosaXRProbe,
		run(n = 1, each = null){ for(let k = 0; k < n; k += 1){ clock.t += DT; now = clock.t; if(each){ each(k); } hands.forEach((h)=>{ const c = r.controllers[h.i]; c.position.copy(h.pos); c.visible = !h.lost && !!h.src; aimRay(c, h.aim); setJoints(h); }); r.loop(now, xrFrame); } return x; },
		fire(h, type){ session.fire(type, { inputSource: h.src }); r.controllers[h.i].dispatchEvent({ type, data: h.src }); },
		down(h){ x.fire(h, 'selectstart'); }, up(h){ x.fire(h, 'select'); x.fire(h, 'selectend'); },
		point(h, k){ h.aim.copy(typeof k === 'string' ? at(k) : k); },
		unplug(h){ const was = h.src; h.src = null; r.controllers[h.i].dispatchEvent({ type: 'disconnected', data: was }); sources(); session.fire('inputsourceschange', { added: [], removed: [was] }); },
		plug(h, b){ plug(h, b); sources(); session.fire('inputsourceschange', { added: [h.src], removed: [] }); r.controllers[h.i].dispatchEvent({ type: 'connected', data: h.src }); },
		yaw(){ const { q } = svc.state; return 2 * Math.atan2(q.y, q.w) * 180 / Math.PI; }, read: ()=>x.probe.read(),
	};
	x.run(80);
	return x;
}
