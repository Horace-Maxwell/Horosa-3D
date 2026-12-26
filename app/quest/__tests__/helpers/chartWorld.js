// 一整场不画图的 3D 星盘:createChartTarget 是真的,两种画法的引擎也是真的(浑天仪见 ballWorld、简洁画法见 plainWorld),会话那一头用假的(说了什么、开着哪张卡、锁没锁)。
// 用它的测试文件要先把 three 换成真的,并带上 fatLines(见 plainStyle.test.js)。
import * as THREE from 'three';
import { ballEngine } from './ballWorld';
import { plainEngine } from './plainWorld';
import { STYLE_ARMILLARY, STYLE_PLAIN } from '../../../components/astro3d/astro3dMain/sceneConst';
import { SKYBALL_PAGE_SETTINGS } from '../../../components/astro3d/skyball/settings';
import { createChartTarget } from '../../xr/skyball/chartTarget';
import { HANDLE_M } from '../../xr/xrPanel';

export function chartWorld(catalog, { look = STYLE_ARMILLARY, inside = false, engine = null, plain = {}, set = {}, layers = {} } = {}){
	if(look === STYLE_ARMILLARY){ SKYBALL_PAGE_SETTINGS.save({ ...SKYBALL_PAGE_SETTINGS.defaults(), ...set }); }
	const make = { [STYLE_ARMILLARY]: ()=>engine || ballEngine(catalog, { set, layers }), [STYLE_PLAIN]: ()=>plainEngine(THREE, plain) };
	const main = { state: { look, centerMode: 'geo' }, props: { value: null, fields: {}, onChange: jest.fn() }, chart3dRef: { astro3d: make[look]() }, changeLook: jest.fn(), changeCenterMode: jest.fn((k)=>{ main.state.centerMode = k; }) };
	const renderer = { compile: jest.fn(), initTexture: jest.fn(), copyTextureToTexture: jest.fn() }, session = createChartTarget({ main, renderer }), { target } = session;
	const overlay = new THREE.Group(), handle = new THREE.Mesh(new THREE.PlaneGeometry(HANDLE_M.width, HANDLE_M.height), new THREE.MeshBasicMaterial());
	handle.position.set(0.1, 0.9, -0.6); handle.rotation.set(-0.3, 0.4, 0); overlay.add(handle);
	const at = { locked: false, dark: false }, flat = { on: false, kind: null, asked: [], warmed: 0, warm(){ flat.warmed += 1; }, open(k){ flat.on = true; flat.kind = k; flat.asked.push(k); }, back(){ flat.on = false; flat.asked.push('back'); } }, services = {
		flat,
		state: { orbHead: { x: 0, y: 1.6, z: 0 } }, overlay, handle: ()=>handle, said: [], shown: null, sounds: { play: jest.fn() },
		say: (s)=>{ if(s){ services.said.push(s); } }, close: jest.fn(()=>{ services.shown = null; }), show: jest.fn((t)=>{ services.shown = t; }), selected: ()=>services.shown,
		lookAt: jest.fn((f)=>{ services.at = f(); }), refreshPanel: jest.fn(), unlock: jest.fn(()=>{ at.locked = false; }), locked: ()=>at.locked, dip: jest.fn(()=>at.dark),
	};
	const scene = new THREE.Scene(), ctx = { now: 1000, dt: 0, real: 0, head: { x: 0, y: 1.6, z: 0 }, gaze: { x: 0, y: 0, z: -1 }, headUp: { x: 0, y: 1, z: 0 }, lens: 1, frames: 0, mode: inside ? 'inside' : 'orb' }, s = target.scene;
	scene.add(s);
	const seat = (on)=>{
		ctx.mode = on ? 'inside' : 'orb'; s.quaternion.identity();
		if(on){ s.position.set(0, 1.6, 0); s.scale.setScalar(4); } else { s.position.set(0, 1.4, -1.25); s.scale.setScalar(0.55); }
	};
	const step = (n = 1, dt = 1 / 72, each = null)=>{
		for(let i = 0; i < n; i += 1){
			Object.assign(ctx, { now: ctx.now + dt * 1000, dt, real: dt, frames: ctx.frames + 1 });
			target.beforeFrame(ctx); s.updateMatrixWorld(true); target.afterPlace(ctx); s.updateMatrixWorld(true); target.beforeRender({ pass: 'eyes' });
			if(each){ each(i); }
		}
	};
	seat(inside);
	session.mount(look); const resume = target.suspend(); target.onStart(services); step(2);
	const e = main.chart3dRef.astro3d;
	return {
		main, session, target, services, ctx, at, step, handle, overlay, scene: s, e, a: e, chart: session.chart, panel: target.panel,
		arm: s.children.find((o)=>o.name === 'quest-skyball') || null,
		/** 换站法,与会话同一个次序 */
		go(on){ seat(on); target.onView(on ? 'inside' : 'orb'); services.state.orbHead = { ...ctx.head }; step(2); },
		close(){ resume(); if(e.dispose && !e.disposed && look === STYLE_ARMILLARY){ e.dispose(); } },
	};
}
