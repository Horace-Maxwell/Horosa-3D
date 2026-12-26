// 沉浸里乱走一通:星盘与天文馆两种内容,放大镜、换视角、看房间、摘星、锁定、开着的卡片与面板、系统菜单、重新居中、换语言、换模块混着来,
// 看有没有出错、有没有哪样卡住退不出来。动作由种子定死:哪一轮红了,照种子能原样重来。前头几条是走出来的、单独钉住的情形。
import * as THREE from 'three';
import { enterThreeXR } from '../xr/threeXR';
import { createSessionKeeper } from '../xr/sessionKeeper';
import { JOINTS } from '../xr/handShape';
import { roomAct } from '../xr/roomView';
import { qangle } from '../xr/vecMath';
import { setLang } from '../questI18n';
import { aimRay, fakeCtx, fakeHead, fakeRenderer, fakeSession } from './helpers/xrRoom';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	const T = m.exports;
	// 粗线那三样只有 ESM 的,读不进来(测试环境里它们与 three 指着同一个替身):按用到的几样各搭一个
	class LineSegments2 extends T.Mesh{ constructor(g, mat){ super(g, mat); this.isLineSegments2 = true; } }
	class LineSegmentsGeometry extends T.BufferGeometry{ setPositions(a){ this.setAttribute('position', new T.BufferAttribute(new Float32Array(a), 3)); return this; } }
	class LineMaterial extends T.Material{
		constructor(o){ super(); this.color = new T.Color(o.color); this.linewidth = o.linewidth; this.opacity = o.opacity; this.resolution = new T.Vector2(); this.uniforms = { resolution: { value: this.resolution } }; this.vertexShader = ''; }
	}
	return { ...T, LineSegments2, LineSegmentsGeometry, LineMaterial };
});

const noop = ()=>{};
const DT = 1000 / 72;
const near = (a, b, d = 1e-6)=>expect(Math.abs(a - b)).toBeLessThan(d);
const A = 4;
const B = 5;
const GRIP = 1;
let realContext;
let clock = 0;
beforeAll(()=>{ realContext = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = fakeCtx; });
afterAll(()=>{ HTMLCanvasElement.prototype.getContext = realContext; setLang('zh'); });
beforeEach(()=>{
	setLang('zh');
	window.__horosaXRProbe = {};
	clock = 1000;
	jest.spyOn(performance, 'now').mockImplementation(()=>clock);      // 连按两下、往外抛都看时钟:跟着帧走,不跟着这台机器的快慢
});
afterEach(()=>{ delete window.__horosaXRProbe; roomAct('room:off'); jest.restoreAllMocks(); });

const mulberry = (seed)=>{ let a = seed >>> 0; return ()=>{ a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const STARS = Array.from({ length: 14 }, (_, i)=>{ const z = 1 - (i + 0.5) / 7, a = i * 2.4, r = Math.sqrt(1 - z * z); return new THREE.Vector3(Math.cos(a) * r, z, Math.sin(a) * r); });
const angle = (a, b)=>Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * 180 / Math.PI;

// 天上十几颗星;where(单位方向) → 此刻在房间里的位置。pick 照真的办:离射线最近、又在几度以内
function starsAt(where, figure){
	const at = (i)=>where(STARS[i]);
	return {
		at,
		adapter: {
			pick: ({ origin: o, direction: d }, widen = 1)=>{
				const dir = new THREE.Vector3(d.x, d.y, d.z).normalize();
				let best = null;
				let bd = 4 * widen;
				STARS.forEach((s, i)=>{ const p = at(i), g = angle(dir, new THREE.Vector3(p.x - o.x, p.y - o.y, p.z - o.z).normalize()); if(g < bd){ bd = g; best = { key: `s:${i}`, i }; } });
				return best;
			},
			label: (t)=>({ title: t.key, kicker: '' }),
			detail: (t)=>({ kicker: '', title: t.key, rows: Array.from({ length: 2 + Math.floor(clock / 700 + t.i) % 9 }, (_, k)=>[`第 ${k} 行`, '30°']), list: { title: '名单', items: Array.from({ length: 9 }, (_, k)=>({ id: `${k}`, text: `第 ${k} 条`, active: k === 1 })) } }),
			position: (t)=>at(t.i),
			act: noop, figure,
		},
	};
}
function skyTarget(){
	let pose = null;
	const where = (s)=>{
		const v = s.clone().applyQuaternion(new THREE.Quaternion(pose.q.x, pose.q.y, pose.q.z, pose.q.w));
		const c = pose.ball || pose.head;
		return v.multiplyScalar(pose.ball ? pose.ball.r : 100).add(new THREE.Vector3(c.x, c.y, c.z));
	};
	const stars = starsAt(where, ()=>({ color: [1, 0.8, 0.5], mag: 1 }));
	return {
		stars, finite: ()=>[pose.yaw, pose.q.x, pose.q.y, pose.q.z, pose.q.w, pose.origin.x, pose.origin.z, pose.head.y, ...(pose.ball ? [pose.ball.x, pose.ball.y, pose.ball.z, pose.ball.r] : [])],
		target: {
			kind: 'sky', scene: new THREE.Scene(), views: { ground: { mode: 'ground', label: ()=>'站在地面' }, outside: { mode: 'outside', label: ()=>'从外面看' } }, firstView: 'ground',
			place(p){ pose = p; },
		},
	};
}
function ballTarget(){
	const scene = new THREE.Scene(), root = new THREE.Group();
	const glyphs = STARS.map((s)=>{ const o = new THREE.Sprite(new THREE.SpriteMaterial()); o.position.copy(s).multiplyScalar(100); o.scale.setScalar(4); o.userData.labelSide = { side: 'above', gap: 0.4 }; root.add(o); return o; });
	const lines = [0, 1, 2, 3].map((i)=>{ const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([glyphs[i * 2].position, glyphs[i * 2 + 5].position]), new THREE.LineBasicMaterial({ color: 0x88aaff })); root.add(l); return l; });
	const earth = new THREE.Mesh(new THREE.SphereGeometry(3, 12, 8), new THREE.MeshBasicMaterial());
	root.add(earth);
	scene.add(root);
	const where = (s)=>s.clone().multiplyScalar(100).applyMatrix4(scene.matrix.compose(scene.position, scene.quaternion, scene.scale));
	return {
		stars: starsAt(where, (t)=>glyphs[t.i]), scene, lines, earth,
		finite: ()=>[...scene.position.toArray(), ...scene.quaternion.toArray(), scene.scale.x],
		target: {
			scene, radius: 100, legible: { widthPx: 2.6, opacityFloor: 0.5 }, insideHide: ()=>[earth],
			strings: ()=>lines.map((line, i)=>({ key: `l${i}`, line, ids: ['a', 'b'], asp: 120, freqs: [196, 392], a: where(STARS[i * 2]), b: where(STARS[i * 2 + 5]) })),
		},
	};
}

// 一间摆着头显的屋子:两只手(空手或手柄)、头、会话。进哪种内容由 enter 定,同一场会话可以接着进下一种
function room({ blend } = {}){
	const head = fakeHead();
	const ls = {};
	const space = { addEventListener: (t, f)=>{ ls[t] = f; }, removeEventListener: (t)=>{ delete ls[t]; } };
	const session = fakeSession(blend ? { environmentBlendMode: 'alpha-blend' } : {});
	const buttons = ()=>Array.from({ length: 10 }, ()=>({ pressed: false }));
	const hands = [0, 1].map((i)=>({ i, pos: new THREE.Vector3(i ? -0.2 : 0.2, 1.3, -0.35), aim: new THREE.Vector3(0, 0, -30), lost: false, down: false, src: null }));
	const plug = (h, bare)=>{
		h.src = { handedness: h.i ? 'left' : 'right', gripSpace: h, gamepad: { axes: [0, 0, 0, 0], buttons: buttons() }, ...(bare ? { hand: new Map(), profiles: ['oculus-hand'] } : { profiles: ['oculus-touch-v3'] }) };
	};
	hands.forEach((h)=>plug(h, false));
	const xrFrame = { getViewerPose: ()=>({ transform: { position: head.position } }), getPose: (h)=>(h.lost ? null : { transform: { position: h.pos } }) };
	const x = { head, session, hands, space, x: null, reset: ()=>ls.reset && ls.reset(), held: ()=>Object.keys(ls), keeper: createSessionKeeper({ xr: { requestSession: ()=>Promise.resolve(session) }, makePainter: ()=>({ ready: Promise.resolve(), stop: noop, release: noop }) }) };
	const sources = ()=>{ session.inputSources = hands.filter((h)=>h.src).map((h)=>h.src); };
	sources();
	const fire = (h, type)=>{ if(!h.src){ return; } session.fire(type, { inputSource: h.src }); x.r.controllers[h.i].dispatchEvent({ type, data: h.src }); };
	Object.assign(x, {
		fire,
		down(h){
			if(x.probe.panel() && x.probe.panel().buttons.some((b)=>b.id === 'exit' && /^(再点退出|Tap again)$/.test(b.label))){ x.svc.openPanel(false); }      // 退出由测试自己安排,别碰巧点了两下
			if(!h.down && h.src){ h.down = true; if(h.src.hand){ h.src.gamepad.buttons[0].pressed = true; } fire(h, 'selectstart'); }
		},
		up(h, clean = true){ if(h.down){ h.down = false; if(h.src){ h.src.gamepad.buttons[0].pressed = false; } if(clean){ fire(h, 'select'); } fire(h, 'selectend'); } },
		swap(h, bare){
			const was = h.src;
			h.down = false;
			x.r.controllers[h.i].dispatchEvent({ type: 'disconnected', data: was });
			plug(h, bare);
			sources();
			session.fire('inputsourceschange', { added: [h.src], removed: was ? [was] : [] });
			x.r.controllers[h.i].dispatchEvent({ type: 'connected', data: h.src });
		},
		async enter(make, extra = {}){
			const world = make();
			const r = fakeRenderer(head);
			r.xr.getReferenceSpace = ()=>space;
			const fingers = [0, 1].map(()=>{ const g = new THREE.Group(); g.joints = {}; JOINTS.forEach((n)=>{ g.joints[n] = new THREE.Group(); g.joints[n].jointRadius = 0.01; g.add(g.joints[n]); }); return g; });
			r.xr.getHand = (i)=>fingers[i];
			const app = { getState: ()=>({ module: 'chart3d', profiles: [], modules: [] }), act: noop, bindExit: (f)=>{ x.exit = f; } };
			let services = null;
			const onEnd = jest.fn();
			const before = world.target.scene.children.length;
			const took = [];
			const t = { renderer: r, camera: new THREE.PerspectiveCamera(), inspect: ()=>world.stars.adapter, ...world.target, ...extra, onStart(s){ services = s; } };
			if(extra.skyDown){ t.skyDown = (p)=>{ const h = extra.skyDown(p); if(h){ took.push(h); } return h; }; }
			Object.assign(x, { r, world, onEnd, took, before, fingers, probe: window.__horosaXRProbe });
			const done = enterThreeXR(t, { xr: x.keeper.xr, onEnd, panel: app });
			await new Promise((f)=>setTimeout(f, 0));
			x.svc = services;
			x.done = done;
			x.target = t;
			hands.forEach((h)=>{ if(h.src){ r.controllers[h.i].dispatchEvent({ type: 'connected', data: h.src }); } });
			x.black = 0;
			x.leaving = false;
			return x;
		},
		// 走几帧;每一帧都要站得住
		run(n = 1){
			for(let k = 0; k < n && x.r.loop; k += 1){
				clock += DT;
				hands.forEach((h)=>{
					const c = x.r.controllers[h.i], side = (h.i ? 1 : -1) * (h.palm ? -1 : 1);      // palm:掌心朝着脸(那只手让给系统)
					c.position.copy(h.pos);
					c.visible = !h.lost && !!h.src;
					aimRay(c, h.aim);
					JOINTS.forEach((j, m)=>{ const o = x.fingers[h.i].joints[j]; o.visible = !h.lost; o.position.set(h.pos.x + side * (m % 5) * 0.012, h.pos.y + Math.floor(m / 5) * 0.012, h.pos.z); });
					x.fingers[h.i].visible = !!(h.src && h.src.hand) && !h.lost;
					x.fingers[h.i].updateMatrixWorld(true);
				});
				x.r.calls.length = 0;
				x.r.loop(clock, xrFrame);
				if(!x.world.finite().every(Number.isFinite)){ throw new Error('摆位出了不是数的数'); }
				const st = x.svc.state;
				if(x.svc.lensOn() && !(st.lens > 1.04 && /ground|inside/.test(st.view))){ throw new Error('不该开着放大镜'); }
				if(x.r.target !== null || x.r.autoClear !== true || x.r.xr.enabled !== true){ throw new Error('渲染器没放回原样'); }
				x.black = x.probe.dark() > 0.98 ? x.black + 1 : 0;
				if(x.black > 20 && !x.leaving){ throw new Error('一直黑着'); }
			}
			return x;
		},
	});
	return x;
}
const face = (x, i, at)=>{ x.hands[i].aim.set(at.x, at.y, at.z); };
// 按一下手柄上的键
const tapKey = (x, b)=>{ const { buttons } = x.hands[0].src.gamepad; buttons[b].pressed = true; x.run(2); buttons[b].pressed = false; x.run(2); };

describe('走出来的几种', ()=>{
	test('星盘:开着放大镜按 A 捧到面前,画面照走、镜子收起', async ()=>{
		const x = await room().enter(ballTarget);
		x.run(5);
		x.svc.setLens(3);
		x.run(5);
		expect(x.svc.lensOn()).toBe(true);
		tapKey(x, A);
		expect(x.svc.state.view).toBe('orb');
		expect(x.svc.lensOn()).toBe(false);
		x.run(10);
		x.session.end();
	});
	test('锁着一颗星按「复位」:锁解开、星盘摆正,不会下一帧又被转回去', async ()=>{
		const x = await room().enter(ballTarget);
		x.run(80);
		x.svc.setLens(2);
		x.svc.show({ key: 's:3', i: 3 });
		x.svc.ins.toggleLock();
		x.run(120);
		const { q } = x.svc.state;
		expect(Math.abs(q.x) + Math.abs(q.z)).toBeGreaterThan(0.05);
		x.svc.openPanel(true);
		x.run(2);
		const press = (id)=>{ face(x, 0, x.probe.panelPoint(id)); x.run(); x.down(x.hands[0]); x.up(x.hands[0]); x.run(2); };
		press(x.probe.route('view:reset'));      // 从首页点进「看法」
		press('view:reset');
		x.run(60);
		expect(x.svc.locked()).toBe(false);
		expect(x.svc.state.lens).toBe(1);
		near(Math.abs(x.svc.state.q.x) + Math.abs(x.svc.state.q.z), 0, 1e-9);
		near(x.svc.state.q.y, 0, 1e-9);
		x.session.end();
	});
	test('站在球心锁一颗高处的星、再解开:星盘俯仰转很多,都是全黑那一帧转到', async ()=>{
		const x = await room().enter(ballTarget);
		x.run(80);
		const track = (n)=>{ let bright = 0, dark = 0; for(let i = 0; i < n; i += 1){ const a = { ...x.svc.state.q }; x.run(); const t = qangle(a, x.svc.state.q); if(x.probe.dark() === 1){ dark = Math.max(dark, t); }else{ bright = Math.max(bright, t); } } return [bright, dark]; };
		x.svc.show({ key: 's:0', i: 0 });
		x.svc.ins.toggleLock();
		const [bright, dark] = track(60);
		expect(bright).toBeLessThan(0.02);
		expect(dark).toBeGreaterThan(0.6);
		expect(x.probe.dark()).toBe(0);
		x.run(5);
		x.svc.unlock();
		const back = track(60);
		expect(back[0]).toBeLessThan(0.02);
		expect(back[1]).toBeGreaterThan(0.6);
		near(Math.abs(x.svc.state.q.x) + Math.abs(x.svc.state.q.z), 0, 1e-3);
		x.session.end();
	});
	test('锁着一颗星重新居中:它跟到新的正前方,不留在旧朝向那边', async ()=>{
		for(const make of [skyTarget, ballTarget]){
			const x = await room().enter(make);
			x.run(80);
			x.head.look(0, 1.6, 0, 1.5);
			x.run(2);
			x.svc.show({ key: 's:6', i: 6 });
			x.svc.ins.toggleLock();
			x.run(100);
			x.reset();
			x.head.look(0, 1.6, 0, 0);      // 参考空间转过来了:人面对的就是 −Z
			x.run(100);
			const p = x.world.stars.at(6), h = x.head.position;
			near(Math.atan2(p.x - h.x, -(p.z - h.z)), 0, 0.01);
			expect(x.svc.locked()).toBe(true);
			x.session.end();
		}
	});
	test('脚下的地面在星盘那一遍里最后画:在真实地板上、不随星盘缩放转动;镜子里不画;退出拿走', async ()=>{
		const x = await room().enter(ballTarget);
		x.head.look(0.4, 1.7, -0.3);
		x.run(5);
		const { scene } = x.world;
		const floor = scene.children[scene.children.length - 1];
		x.svc.turn(1);
		x.run(2);
		scene.updateMatrixWorld();
		const el = floor.children[0].matrixWorld.elements;
		[1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.4, 0, -0.3, 1].forEach((v, i)=>near(el[i], v));
		expect(floor.renderOrder).toBeGreaterThan(10003);
		expect(x.svc.overlay.children).not.toContain(floor);
		const seen = [];
		const { render } = x.r;
		x.r.render = (s, c)=>{ if(s === scene){ seen.push([c === x.target.camera, floor.visible]); } render(s, c); };
		x.svc.setLens(3);
		x.run(2);
		expect(seen.slice(-2)).toEqual([[false, false], [true, true]]);
		x.session.end();
		expect(scene.children).not.toContain(floor);
		expect(scene.children).toHaveLength(x.before);
	});
});

// 一轮乱走。每个动作挑一样来做,再走几帧
function wander(x, rnd, faces){
	const any = (list)=>list[Math.floor(rnd() * list.length)];
	const span = (a, b)=>a + (b - a) * rnd();
	const some = ()=>x.hands[rnd() < 0.7 ? 0 : 1];
	const { svc, probe } = x;
	const star = ()=>x.world.stars.at(Math.floor(rnd() * STARS.length));
	const { position: h } = x.head;
	const pull = (hand, by, n)=>{ for(let i = 0; i < n; i += 1){ hand.pos.add(new THREE.Vector3().subVectors(h, hand.pos).setLength(by / n)); x.run(); } };
	const lookAt = ()=>{      // 替人转过去:有的一直算得出来,有的不
		const kind = Math.floor(rnd() * 5), i = Math.floor(rnd() * STARS.length), from = clock, done = jest.fn();
		faces.push(done);
		svc.lookAt(()=>{
			if(kind === 1 && clock - from < 400){ return undefined; }      // 过一阵才算得出来
			if(kind === 2 && clock - from > 120){ return null; }            // 半路没了
			if(kind === 3 && clock - from > 90){ throw new Error('坏了'); }
			return x.world.stars.at(i);
		}, done);
	};
	const acts = [
		[4, ()=>x.head.look(span(-0.5, 0.5), span(0.9, 1.8), span(-0.5, 0.5), span(-3.1, 3.1), span(-1.4, 1.4))],
		[5, ()=>{ const s = star(), k = some(); k.aim.set(s.x, s.y, s.z); k.pos.set(h.x + span(-0.3, 0.3), h.y - 0.25, h.z + span(-0.5, 0.2)); }],
		[2, ()=>some().aim.set(span(-9, 9), span(-9, 9), span(-9, 9))],
		[4, ()=>{ const p = probe.panel(); const at = p ? probe.panelPoint(any(p.buttons.filter((b)=>!/^(exit|lang)/.test(b.id))).id) : probe.handlePoint(); if(at){ face(x, 0, at); } }],
		[4, ()=>{ const l = svc.ins.layout; const at = l ? probe.cardPoint(any(l.buttons).id) : null; if(at){ face(x, 0, at); } }],
		[9, ()=>x.down(some())],
		[9, ()=>x.up(some())],
		[1, ()=>x.up(some(), false)],
		[5, ()=>{ const k = some(); x.down(k); x.run(); x.up(k); if(rnd() < 0.5){ x.run(3); x.down(k); x.run(); x.up(k); } }],
		[3, ()=>{ const k = some(); x.down(k); pull(k, 0.16, 8); if(rnd() < 0.6){ x.up(k); } }],
		[2, ()=>pull(some(), -0.2, 5)],
		// 瞄着一颗星往怀里拉:摘下来
		[3, ()=>{ const k = some(), s = star(); x.up(k); k.lost = false; k.pos.set(h.x + 0.1, h.y - 0.2, h.z - 0.55); k.aim.copy(s); x.run(2); x.down(k); pull(k, 0.2, 8); if(rnd() < 0.7){ x.up(k); } }],
		// 两手都捏住再拉开 / 合拢;拉到一半有时会按到别的
		[3, ()=>{
			x.hands.forEach((k)=>{ x.up(k); k.lost = false; if(!k.src.hand){ x.swap(k, true); } k.pos.set(h.x + (k.i ? -0.12 : 0.12), h.y - 0.25, h.z - 0.35); k.aim.set(h.x + (k.i ? -9 : 9), 60, h.z); });
			x.run(2);
			x.hands.forEach((k)=>x.down(k));
			const by = any([0.02, -0.006]);
			for(let i = 0; i < 12; i += 1){ x.hands.forEach((k)=>{ k.pos.x += k.i ? -by : by; }); if(i === 6 && rnd() < 0.3){ any([()=>svc.setView(Object.keys(x.target.views || { inside: 1, orb: 1 })[1]), ()=>svc.openPanel(true), lookAt])(); } x.run(); }
			if(rnd() < 0.7){ x.hands.forEach((k)=>x.up(k)); }
		}],
		// 捏着在相位线上扫
		[3, ()=>{ const list = x.target.strings ? x.target.strings() : []; const k = some(); if(!list.length){ return; } x.up(k); k.lost = false; list.forEach((l, i)=>{ k.aim.addVectors(l.a, l.b).multiplyScalar(0.5); x.run(2); if(!i){ x.down(k); } }); if(rnd() < 0.7){ x.up(k); } }],
		[4, ()=>{ x.hands[0].src.gamepad.axes = [0, 0, any([0, 0, 1, -1, 0.4]), any([0, 0, 1, -1, -0.6])]; }],
		[3, ()=>{ x.hands.forEach((k)=>{ k.src.gamepad.axes = [0, 0, 0, 0]; }); }],
		[3, ()=>tapKey(x, A)],
		[2, ()=>tapKey(x, B)],
		[3, ()=>tapKey(x, GRIP)],
		[3, ()=>{ if(x.hands[0].src.hand){ tapKey(x, 5 + Math.floor(rnd() * 5)); } }],
		[2, ()=>x.swap(some(), rnd() < 0.6)],
		[5, ()=>{ some().lost = rnd() < 0.3; }],
		[2, ()=>{ some().palm = rnd() < 0.4; }],
		[5, ()=>{ x.session.visibilityState = rnd() < 0.25 ? 'visible-blurred' : 'visible'; if(rnd() < 0.7){ x.session.fire('visibilitychange'); } }],
		[1, ()=>x.reset()],
		[3, ()=>svc.setLens(any([1, 2, 6, 40]))],
		[2, ()=>svc.setView(any(Object.keys(x.target.views || { inside: 1, orb: 1 })))],
		[5, lookAt],
		[1, ()=>svc.lookAt(null)],
		[2, ()=>{ if(svc.ins.selected){ svc.ins.toggleLock(); } }],
		[1, ()=>svc.close()],
		[1, ()=>roomAct(any(['room:off', 'room:dim', 'room:clear']))],
		[1, ()=>setLang(any(['zh', 'en']))],
		[1, ()=>svc.say(any(['', '说一句']), 1)],
		[1, ()=>{ x.model = !x.model; }],
	];
	const total = acts.reduce((a, [w])=>a + w, 0);
	let k = rnd() * total;
	const act = acts.find(([w])=>{ k -= w; return k < 0; }) || acts[0];
	act[1]();
	x.run(1 + Math.floor(rnd() * 5));
}
// 都放手、菜单收掉,过几秒:没有一样还悬着,每样照常能用
function calmDown(x, faces){
	expect(x.r.loop).not.toBeNull();
	x.calm = true;
	x.session.visibilityState = 'visible';
	x.session.fire('visibilitychange');
	x.hands.forEach((h)=>{ h.lost = false; h.palm = false; x.up(h); x.swap(h, false); h.aim.set(0, 60, 1); h.pos.set(h.i ? -0.2 : 0.2, 1.3, -0.35); });
	x.head.look(0, 1.6, 0);
	x.run(72 * 8);
	const seen = x.probe.read();
	expect([x.probe.face(), x.probe.dark(), seen.strumming, seen.zoom, seen.held]).toEqual([false, 0, 0, false, null]);
	faces.forEach((f)=>expect(f).toHaveBeenCalledTimes(1));
	x.took.forEach((t)=>expect(t.up).toHaveBeenCalledTimes(1));
	// 换视角、转身、开合面板、放大镜、点星、锁定照常
	x.svc.close();
	x.svc.openPanel(false);
	const first = Object.keys(x.target.views || { inside: 1, orb: 1 })[0];
	x.svc.setView(first);
	x.run(80);
	const { yaw } = { yaw: Math.atan2(2 * x.svc.state.q.y * x.svc.state.q.w, 1 - 2 * x.svc.state.q.y ** 2) };
	x.hands[0].src.gamepad.axes = [0, 0, 1, 0];
	x.run(2);
	x.hands[0].src.gamepad.axes = [0, 0, 0, 0];
	x.run(2);
	const { q } = x.svc.state;
	const turned = Math.atan2(2 * q.y * q.w, 1 - 2 * q.y ** 2) - yaw;
	near(Math.atan2(Math.sin(turned), Math.cos(turned)), Math.PI / 6, 1e-4);
	x.svc.setLens(4);
	x.run(3);
	expect(x.svc.lensOn()).toBe(true);
	tapKey(x, A);
	expect([x.svc.state.view === first, x.svc.lensOn()]).toEqual([false, false]);
	tapKey(x, A);
	expect(x.svc.state.view).toBe(first);
	tapKey(x, B);
	expect(x.probe.panel()).not.toBeNull();
	tapKey(x, B);
	expect(x.probe.panel()).toBeNull();
	const i = STARS.map((s, k)=>[k, x.world.stars.at(k)]).sort((a, b)=>b[1].y - a[1].y)[0][0];
	face(x, 0, x.world.stars.at(i));
	x.run(2);
	x.down(x.hands[0]);
	x.run();
	x.up(x.hands[0]);
	x.run(3);
	expect(x.svc.selected()).toMatchObject({ key: `s:${i}` });
	// 握把键:指着它 = 摘到手上,再按 = 放回;不指着星时 = 锁定 / 解锁开着卡片的那颗
	tapKey(x, GRIP);
	expect(x.svc.pluck.held(0)).toBe(true);
	tapKey(x, GRIP);
	expect(x.svc.pluck.held(0)).toBe(false);
	x.run(60);
	const { pick } = x.world.stars.adapter;
	x.world.stars.adapter.pick = ()=>null;
	x.svc.unlock();
	x.hands[0].aim.set(-x.hands[0].aim.x, 25, -x.hands[0].aim.z);      // 指到对面去:射线穿着信息卡时,握把键不办事
	x.run(40);
	tapKey(x, GRIP);
	const on = x.svc.locked();
	tapKey(x, GRIP);
	x.world.stars.adapter.pick = pick;
	expect([on, x.svc.locked()]).toEqual([true, false]);
	x.calm = false;
}
// 收场之后什么也没留下
function left(x){
	expect(x.onEnd).toHaveBeenCalledTimes(1);
	expect(x.r.loop).toBeNull();
	expect(x.world.target.scene.children).toHaveLength(x.before);
	expect(x.held()).toEqual([]);
	expect(Object.keys(x.session.ls).filter((k)=>x.session.ls[k].length && k !== 'end')).toEqual([]);
	if(x.world.earth){
		expect([x.world.earth.visible, x.world.lines.every((l)=>l.visible && !l.children.length)]).toEqual([true, true]);
		expect([x.world.scene.position.toArray(), x.world.scene.scale.toArray()]).toEqual([[0, 0, 0], [1, 1, 1]]);
	}
}

describe('乱走', ()=>{
	const ROUNDS = Number(process.env.WANDER) || 6;      // 想多走几轮:WANDER=200
	const ACTS = 240;
	const extras = (x, rnd)=>({
		// 模块时不时把这一捏、这一推接走;看「照常能用」的时候(x.calm)不接
		skyDown: ()=>{ const k = x.calm ? 1 : rnd(); return k < 0.25 ? { claim: k < 0.12, move: noop, up: jest.fn(()=>k < 0.18) } : null; },
		tap: ()=>!x.calm && rnd() < 0.3, micro: ()=>!x.calm && rnd() < 0.2, stick: ()=>!x.calm && rnd() < 0.1, orreryOpen: ()=>!!x.model,
	});
	for(let seed = 1; seed <= ROUNDS; seed += 1){
		test(`第 ${seed} 轮:同一场会话里进两种内容各走 ${ACTS} 步,放手以后样样照常,换模块与退出都收得干净`, async ()=>{
			const errors = jest.spyOn(console, 'error').mockImplementation(noop);
			const rnd = mulberry(seed * 7919);
			const x = room({ blend: seed % 2 === 0 });
			const kinds = seed % 2 ? [skyTarget, ballTarget, skyTarget] : [ballTarget, skyTarget, ballTarget];
			const raf = window.requestAnimationFrame;
			for(let k = 0; k < kinds.length; k += 1){
				const faces = [];
				let step = 0;
				await x.enter(kinds[k], extras(x, rnd));
				try{
					for(; step < ACTS; step += 1){ wander(x, rnd, faces); }
					calmDown(x, faces);
				}catch(e){
					e.message = `种子 ${seed}、第 ${k + 1} 种、第 ${step} 步:${e.message}`;
					throw e;
				}
				// 乱着的时候就走:换模块(先渐暗,会话交给下一种)、最后一种由系统收走
				for(let i = 0; i < 12; i += 1){ wander(x, rnd, faces); }
				faces.push(jest.fn());
				x.svc.lookAt(()=>undefined, faces[faces.length - 1]);      // 天还等着转、手还捏着
				x.hands.forEach((h)=>x.down(h));
				x.run(2);
				x.leaving = true;
				if(k < kinds.length - 1){
					x.session.visibilityState = 'visible';
					x.keeper.park();
					x.exit({ fade: true });
					for(let i = 0; i < 60 && x.r.loop; i += 1){ x.run(); await Promise.resolve(); await Promise.resolve(); }
				}else{
					x.session.end();
				}
				await x.done;
				left(x);
				faces.forEach((f)=>expect(f).toHaveBeenCalledTimes(1));
				x.took.forEach((t)=>expect(t.up).toHaveBeenCalledTimes(1));
				x.hands.forEach((h)=>{ h.down = false; });
			}
			expect(window.requestAnimationFrame).toBe(raf);
			expect(errors).not.toHaveBeenCalled();
		});
	}
});
