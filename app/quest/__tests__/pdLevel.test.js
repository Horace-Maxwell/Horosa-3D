// 主限法天球的三种看法:天顶朝上、站在球里面朝正东、观测者面朝正南东在左 —— 与桌面版相机摆的逐点对上;北半球、南半球、赤道、两极都算。
// 再放进真的沉浸会话里走一遍:换看法、走进球里(暗着换 / 接着不跳)、换盘、退出复原;指向与锁定读的位置跟着一起转。
import * as THREE from 'three';
import { levelQuat, createPdLevel, PD_VIEWS, VIEW_OBSERVER } from '../xr/pdLevel';
import { createPdRig } from '../xr/pdRig';
import { createPdPlayer, pdSphereInspect } from '../xr/pdInspect';
import { enterThreeXR } from '../xr/threeXR';
import { otherView, resolveViews } from '../xr/three/views';
import { layoutPanel, textWidth } from '../xr/xrPanel';
import { qmul, qrot, qyaw } from '../xr/vecMath';
import { setLang } from '../questI18n';
import { zenithOf, eastPointOf, northPointOf, unitOf } from '../../components/astro3d/pdSphereMath';
import { pdBench, fakeCanvas, fakeTime } from './helpers/pdBench';
import { fakeHead, fakeRenderer, fakeSession } from './helpers/xrRoom';

// 测试环境把 three 换成了万能空壳;这里要真的
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const HAN = /[㐀-鿿]/;
const FRAMES = [[356.49, 39.9], [120, 1.29], [200, -33.87], [10, 0], [77, 89.9], [300, -89.9], [45, 66.5]].map(([armc, phi])=>({ armc, phi, eps: 23.44 }));
const same = (a, b, d = 1e-6)=>['x', 'y', 'z'].forEach((k)=>expect(Math.abs(a[k] - b[k])).toBeLessThan(d));
const compass = (f)=>{ const z = zenithOf(f), e = eastPointOf(f); return { up: unitOf(z.ra, z.decl), east: unitOf(e.ra, e.decl), north: northPointOf(f) }; };

describe('该怎么转', ()=>{
	test('站在球里:天顶在头顶,面前是正东,右手是正南', ()=>{
		FRAMES.forEach((f)=>{
			const q = levelQuat(f, 'inside'), c = compass(f);
			expect(Math.hypot(q.x, q.y, q.z, q.w)).toBeCloseTo(1, 9);
			same(qrot(q, c.up), { x: 0, y: 1, z: 0 }); same(qrot(q, c.east), { x: 0, y: 0, z: -1 }); same(qrot(q, c.north), { x: -1, y: 0, z: 0 });
		});
	});
	test('观测者:人在球的北边,面朝正南,东在左、天顶朝上', ()=>{
		FRAMES.forEach((f)=>{
			const q = levelQuat(f, VIEW_OBSERVER), c = compass(f);
			same(qrot(q, c.up), { x: 0, y: 1, z: 0 }); same(qrot(q, c.north), { x: 0, y: 0, z: 1 }); same(qrot(q, c.east), { x: -1, y: 0, z: 0 });
		});
	});
	test('捧在面前照桌面版的天球仪(天北极朝上);还没有盘时不转', ()=>{
		expect(levelQuat(FRAMES[0], 'orb')).toEqual({ x: 0, y: 0, z: 0, w: 1 });
		['inside', VIEW_OBSERVER].forEach((v)=>expect(levelQuat(null, v)).toEqual({ x: 0, y: 0, z: 0, w: 1 }));
	});
	test('两种天顶朝上的只差绕竖直轴四分之一圈(走进球里时补给朝向,看着不动)', ()=>{
		FRAMES.forEach((f)=>{ const v = { x: 0.3, y: 0.5, z: -0.8 }; same(qrot(levelQuat(f, VIEW_OBSERVER), v), qrot(qmul(qyaw(Math.PI / 2), levelQuat(f, 'inside')), v)); });
	});
	test('看到的与桌面版逐点一样:桌面版那台相机摆好以后,每颗星在画面里的方向与头显里的相同', ()=>{
		const undo = fakeCanvas(), b = pdBench();
		FRAMES.forEach((f)=>{
			b.engine.res = { ...b.engine.res, frame: { ...b.engine.res.frame, ...f } };
			const desk = new THREE.PerspectiveCamera(), at = b.engine._viewCamTarget('observer');
			desk.up.set(at.up.x, at.up.y, at.up.z); desk.position.set(at.pos.x, at.pos.y, at.pos.z); desk.lookAt(0, 0, 0); desk.updateMatrixWorld(true);
			const v = PD_VIEWS[VIEW_OBSERVER], mine = new THREE.PerspectiveCamera();
			mine.position.set(0, v.drop, v.dist); mine.lookAt(0, 0, 0); mine.updateMatrixWorld(true);
			const c = compass(f), q = levelQuat(f, VIEW_OBSERVER), dir = (cam, p)=>new THREE.Vector3(p.x, p.y, p.z).transformDirection(cam.matrixWorldInverse);
			[c.up, c.east, c.north, { x: 1, y: 0, z: 0 }, { x: 0, y: 1, z: 0 }, unitOf(77, -20)].forEach((p)=>same(dir(desk, p), dir(mine, qrot(q, p)), 1e-5));
			b.engine._enterCenterView();
			b.engine.camera.updateMatrixWorld(true);
			const inside = levelQuat(f, 'inside');
			[c.up, c.east, c.north, unitOf(140, 35)].forEach((p)=>same(dir(b.engine.camera, p), qrot(inside, p), 0.021));      // 桌面版的相机从球心往上抬了半径的 2% 再看正东:低头约 1°
		});
		b.engine.dispose(); undo();
	});
});

describe('三种看法摆在会话里', ()=>{
	test('次序:A / X 键在球心与捧在面前之间换;观测者在面板上点。两种语言都写得下', ()=>{
		const v = resolveViews(PD_VIEWS);
		expect(Object.keys(v)).toEqual(['inside', 'orb', 'observer']);
		expect([otherView(v, 'inside'), otherView(v, 'orb'), otherView(v, 'observer')]).toEqual(['orb', 'inside', 'inside']);
		expect([v.observer.near, v.observer.mode, v.observer.lock]).toEqual([false, 'orb', 'arc']);
		expect(Math.atan(v.observer.drop / v.observer.dist) * 180 / Math.PI).toBeCloseTo(20, 6);
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const items = [...Object.keys(v).map((k)=>({ id: `view:${k}`, label: v[k].label(), active: k === 'inside' })), { id: 'view:reset', label: 'Reset' }];
			const l = layoutPanel({ title: 'x', tab: 'view', view: items, lens: [{ id: 'lens:m', label: 'M' }], modules: [{ id: 'module:x', label: 'x' }] });
			expect(l.overflow).toBe(false);
			const row = l.buttons.filter((b)=>b.id.startsWith('view:'));
			expect(new Set(row.map((b)=>b.y)).size).toBe(1);
			row.forEach((b)=>expect(textWidth(b.label, 38)).toBeLessThanOrEqual(b.w - 24));
			if(lang === 'en'){ row.forEach((b)=>expect(b.label).not.toMatch(HAN)); }
		});
		setLang('zh');
	});
	// 一台只管姿态的假会话
	const seat = (view = 'inside')=>{
		const root = new THREE.Group(), scene = new THREE.Scene();
		scene.add(root);
		const engine = { root, scene, res: { frame: { ...FRAMES[0] } } };
		const svc = { state: { view, blend: null, q: { x: 0, y: 0, z: 0, w: 1 } }, dark: false, dip: jest.fn(()=>svc.dark), say: jest.fn(), panelOpen: ()=>!!svc.open };
		root.quaternion.set(0.1, 0, 0, Math.sqrt(0.99));
		const level = createPdLevel(engine);
		level.start(svc);
		return { engine, svc, level, root, scene, world: (v)=>{ scene.updateMatrixWorld(true); return new THREE.Vector3(v.x, v.y, v.z).transformDirection(root.matrixWorld); } };
	};
	const GAZE = { x: 0, y: 0, z: -1 };
	test('开场就摆好;没变时一帧也不多做;退出还原成进来前的样子', ()=>{
		const s = seat(), c = compass(FRAMES[0]);
		same(s.world(c.up), { x: 0, y: 1, z: 0 }, 1e-9);
		expect(s.level.zenith()).toEqual([0, 1, 0]);
		const set = jest.spyOn(s.root.quaternion, 'set'), walk = jest.spyOn(s.root, 'updateWorldMatrix');
		for(let i = 0; i < 100; i += 1){ s.level.step('inside', GAZE); }
		expect(set).not.toHaveBeenCalled(); expect(walk).not.toHaveBeenCalled();
		s.level.dispose();
		expect(s.root.quaternion.x).toBeCloseTo(0.1, 9);
	});
	test('换看法:点了当场换,不暗', ()=>{
		const s = seat(), c = compass(FRAMES[0]);
		s.level.step('orb', GAZE);
		same(s.world({ x: 0, y: 1, z: 0 }), { x: 0, y: 1, z: 0 }, 1e-9);
		s.level.step('observer', GAZE);
		same(s.world(c.north), { x: 0, y: 0, z: 1 }, 1e-9);
		expect(s.svc.dip).not.toHaveBeenCalled();
	});
	test('从捧在面前走进去:先暗,暗透那一帧才换,正东摆到正看着的那边;换好就不再要暗', ()=>{
		const s = seat('orb'), c = compass(FRAMES[0]), was = s.root.quaternion.clone();
		s.svc.state.blend = { t: 0 };
		for(let i = 0; i < 8; i += 1){ s.level.step('inside', { x: 1, y: 0, z: 0 }); expect(s.root.quaternion.equals(was)).toBe(true); }
		expect(s.svc.dip).toHaveBeenCalledTimes(8);
		s.svc.dark = true;
		s.level.step('inside', { x: 1, y: 0, z: 0 });
		same(s.world(c.up), { x: 0, y: 1, z: 0 }, 1e-9); same(s.world(c.east), { x: 1, y: 0, z: 0 }, 1e-9);
		s.level.step('inside', { x: 1, y: 0, z: 0 });
		expect(s.svc.dip).toHaveBeenCalledTimes(9);
	});
	test('暗到一半人又退出去了:不换,原样留着', ()=>{
		const s = seat('orb'), was = s.root.quaternion.clone();
		s.svc.state.blend = { t: 0 };
		s.level.step('inside', GAZE);
		s.svc.state.blend = null;
		s.level.step('orb', GAZE);
		expect(s.root.quaternion.equals(was)).toBe(true);
	});
	test('从观测者走进去:本来就是平的,不暗、画面一点不跳;之后按「复位」面前是正东', ()=>{
		const s = seat('observer');
		s.svc.state.q = qyaw(0.7);
		s.scene.quaternion.set(s.svc.state.q.x, s.svc.state.q.y, s.svc.state.q.z, s.svc.state.q.w);
		const pts = [{ x: 1, y: 0, z: 0 }, { x: 0.3, y: 0.9, z: -0.2 }].map((v)=>new THREE.Vector3(v.x, v.y, v.z).normalize()), was = pts.map(s.world);
		s.svc.state.blend = { t: 0 };
		s.level.step('inside', GAZE);
		pts.map(s.world).forEach((v, i)=>same(v, was[i], 1e-9));
		expect(s.svc.dip).not.toHaveBeenCalled();
		s.scene.quaternion.set(0, 0, 0, 1);
		same(s.world(compass(FRAMES[0]).east), { x: 0, y: 0, z: -1 }, 1e-9);
	});
	test('换了命盘 / 出生地:当场按新的扶正;没有盘时按天球仪摆,有了再扶', ()=>{
		const s = seat();
		FRAMES.forEach((f)=>{ s.engine.res = { frame: { ...f } }; s.level.step('inside', GAZE); same(s.world(compass(f).up), { x: 0, y: 1, z: 0 }, 1e-6); });
		s.engine.res = null;
		s.level.step('inside', GAZE);
		same(s.world({ x: 0, y: 1, z: 0 }), { x: 0, y: 1, z: 0 }, 1e-9);
		expect(s.level.zenith()).toBe(null);
		s.engine.res = { frame: FRAMES[2] };
		s.level.step('inside', GAZE);
		same(s.world(compass(FRAMES[2]).up), { x: 0, y: 1, z: 0 }, 1e-6);
	});
	test('在面板上点的看法:提示板在面板后面看不见,收起面板那一帧才说;又换了就只说最后那种', ()=>{
		const s = seat();
		s.svc.open = true;
		s.level.say('orb'); s.level.say('observer');
		s.level.step('observer', GAZE); s.level.step('observer', GAZE);
		expect(s.svc.say).not.toHaveBeenCalled();
		s.svc.open = false;
		for(let i = 0; i < 5; i += 1){ s.level.step('observer', GAZE); }
		expect(s.svc.say.mock.calls.map((c)=>c[0])).toEqual(['观测者:面朝正南看,东在左,天顶朝上']);
	});
	test('换看法时说一句,一种只说一回;面板开着不说(看不见),收起再说', ()=>{
		const s = seat();
		s.svc.open = true;
		s.level.say('observer');
		expect(s.svc.say).not.toHaveBeenCalled();
		s.svc.open = false;
		['observer', 'observer', 'orb', 'inside'].forEach((v)=>s.level.say(v));
		expect(s.svc.say.mock.calls.map((c)=>c[0])).toEqual(['观测者:面朝正南看,东在左,天顶朝上', '天球仪:从外面看,天北极朝上', '站在球心:面前是正东,头顶是天顶']);
		setLang('en');
		const e = seat();
		['observer', 'orb', 'inside'].forEach((v)=>e.level.say(v));
		e.svc.say.mock.calls.forEach((c)=>expect(c[0]).not.toMatch(HAN));
		setLang('zh');
	});
});

describe('真的沉浸会话里', ()=>{
	let undo = null, time = null;
	beforeEach(()=>{ localStorage.clear(); setLang('zh'); undo = fakeCanvas(); time = fakeTime(); window.__horosaXRProbe = {}; });
	afterEach(()=>{ time.restore(); undo(); delete window.__horosaXRProbe; });
	const open = async (view)=>{
		const b = pdBench(), player = createPdPlayer(b.inst), rig = createPdRig(b.inst, player), head = fakeHead(), renderer = fakeRenderer(head), session = fakeSession();
		let services = null;
		const inspect = pdSphereInspect(b.inst, player), given = rig.hooks.onStart;
		const done = enterThreeXR({ renderer, scene: b.engine.scene, camera: b.engine.camera, radius: b.engine.radius, wake(){}, suspend: rig.begin, inspect: ()=>inspect, ...rig.hooks, onStart(s){ services = s; given(s); } }, { xr: { requestSession: ()=>Promise.resolve(session) }, view });
		await new Promise((r)=>setTimeout(r, 0));
		let now = 1000;
		const run = (n = 1)=>{ for(let i = 0; i < n; i += 1){ now += 1000 / 72; time.run(1000 / 72); renderer.loop(now, {}); } };
		run(20);
		const at = (pid)=>{ const p = inspect.position({ pid }), c = new THREE.Vector3().setFromMatrixPosition(b.engine.root.matrixWorld); return new THREE.Vector3(p.x, p.y, p.z).sub(c).normalize(); };
		return { ...b, player, rig, head, renderer, session, done, run, at, inspect, get services(){ return services; }, probe: window.__horosaXRProbe };
	};
	// 本命的一个点该在哪:按它的赤经赤纬自己转一遍
	const want = (x, pid, view, yaw = 0)=>{ const p = x.engine.res.points[pid], u = unitOf(p.ra, p.decl); return qrot(qyaw(yaw), qrot(levelQuat(x.engine.res.frame, view), u)); };
	test('站在球里:天顶在头顶;每颗星的位置(名牌、指向、锁定都读它)与地平对得上;射线照着它指得中', async ()=>{
		const x = await open('inside');
		expect(x.probe.read().pd).toMatchObject({ view: 'inside', zenith: [0, 1, 0] });
		['N_Sun_0', 'N_Moon_0', 'N_Mars_0', 'N_Saturn_0'].filter((p)=>x.engine.res.points[p]).forEach((pid)=>{
			same(x.at(pid), want(x, pid, 'inside'), 1e-3);
			const p = x.inspect.position({ pid }), o = { x: 0, y: 1.6, z: 0 }, hit = x.inspect.pick({ origin: o, direction: { x: p.x - o.x, y: p.y - o.y, z: p.z - o.z } });
			expect(x.engine.res.points[hit.pid].kind).toBeTruthy();
		});
		x.session.end();
		await x.done;
		expect(x.engine.root.quaternion.toArray()).toEqual([0, 0, 0, 1]);
		x.engine.dispose();
	});
	test('点「观测者」:球在面前低一些,北边朝人、东在左;按 A 回球心,一进来面前又是正东', async ()=>{
		const x = await open('inside');
		x.services.setView('observer');
		x.run(3);
		const c = new THREE.Vector3().setFromMatrixPosition(x.engine.root.matrixWorld);
		expect(c.z).toBeCloseTo(-1.25, 3); expect(c.y).toBeCloseTo(1.6 - PD_VIEWS.observer.drop, 3);
		same(x.at('N_Sun_0'), want(x, 'N_Sun_0', 'observer'), 1e-3);
		x.services.setView('orb');
		x.run(3);
		same(x.at('N_Sun_0'), want(x, 'N_Sun_0', 'orb'), 1e-3);
		x.services.setView('inside');
		x.run(3);
		same(x.at('N_Sun_0'), want(x, 'N_Sun_0', 'inside'), 1e-3);
		x.session.end(); await x.done; x.engine.dispose();
	});
	test('走进捧着的球里:四周变样那一刻全黑,换好再亮;亮着的时候没有一帧转过一大截', async ()=>{
		const x = await open('orb');
		x.run(60);      // 等开场渐亮走完
		const dark = ()=>{ const m = x.services.overlay.children.find((o)=>o.isMesh && o.material && o.material.transparent && o.geometry.type === 'SphereGeometry'); return m && m.visible ? m.material.opacity : 0; };
		let q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(x.engine.root.matrixWorld)), biggest = 0, turned = 0;
		x.head.look(0, 1.5, -1.0);
		for(let i = 0; i < 90; i += 1){
			x.run();
			const n = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(x.engine.root.matrixWorld)), a = n.angleTo(q) * 180 / Math.PI;
			if(a > 1){ turned += 1; expect(dark()).toBeGreaterThan(0.98); }else{ biggest = Math.max(biggest, a); }
			q = n;
		}
		expect(turned).toBe(1);
		expect(biggest).toBeLessThan(1);
		expect(dark()).toBeLessThan(0.02);
		expect(x.probe.read().pd).toMatchObject({ view: 'inside', zenith: [0, 1, 0] });
		x.session.end(); await x.done; x.engine.dispose();
	});
	test('从观测者走进去:一路不黑、不跳,走进去还是面朝正南', async ()=>{
		const x = await open('observer');
		x.run(60);
		const turn = ()=>new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(x.engine.root.matrixWorld)), first = turn(), dark = ()=>x.services.overlay.children.some((o)=>o.isMesh && o.geometry.type === 'SphereGeometry' && o.visible && o.material.transparent && o.material.opacity > 0.01);
		x.head.look(0, 1.3, -1.0);
		for(let i = 0; i < 90; i += 1){ x.run(); expect(turn().angleTo(first)).toBeLessThan(1e-3); expect(dark()).toBe(false); }
		expect(x.probe.read()).toMatchObject({ view: 'inside', pd: { view: 'inside', zenith: [0, 1, 0] } });
		x.session.end(); await x.done; x.engine.dispose();
	});
	test('锁定一颗星:把它转到面前,探针与指向仍对得上;解锁后又放平', async ()=>{
		const x = await open('inside');
		x.services.show({ key: 'pd:N_Sun_0', pid: 'N_Sun_0' });
		x.services.ins.toggleLock();
		x.run(240);
		const d = x.at('N_Sun_0');
		expect(d.z).toBeLessThan(-0.97);
		x.services.unlock();
		x.run(300);
		expect(x.probe.read().pd.zenith[1]).toBeGreaterThan(0.9999);
		x.session.end(); await x.done; x.engine.dispose();
	});
});
