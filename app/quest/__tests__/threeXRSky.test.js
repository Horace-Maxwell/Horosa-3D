// 沉浸模式里的天空(target.kind 'sky'):摆位交给模块、转身绕着头、锁定只转身、望远镜跟着锁定的星、
// 按下的先后(描星宿 → 放回手里的 → 拖太阳与摘星一起候着)、临时说明、系统菜单盖上来、看房间
import * as THREE from 'three';
import { DIP_IN, DIP_OUT } from '../xr/fade';
import { layoutPanel, PANEL_H, PANEL_W } from '../xr/xrPanel';
import { setLang } from '../questI18n';
import { lensTexture } from '../xr/three/lens';
import { resolveViews, pivotOrigin, headingOf, otherView, outsideRadius } from '../xr/three/views';
import { readEyes } from '../xr/three/eyes';
import { heldFigures } from '../xr/three/heldFigures';
import { CARD_M } from '../xr/holo';
import { roomAct } from '../xr/roomView';
import { qmul, qyaw } from '../xr/vecMath';
import { aimRay, fakeCtx, fakeSession, stick } from './helpers/xrRoom';
import { openSky as open } from './helpers/skySession';

// 测试环境把 three 换成了万能空壳;这里要真的向量、矩阵与场景树
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const noop = ()=>{};
let realContext;
beforeAll(()=>{ setLang('zh'); realContext = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = fakeCtx; });
afterAll(()=>{ HTMLCanvasElement.prototype.getContext = realContext; });
beforeEach(()=>{ window.__horosaXRProbe = {}; });
afterEach(()=>{ delete window.__horosaXRProbe; });

const near = (a, b, d = 1e-6)=>expect(Math.abs(a - b)).toBeLessThan(d);

const A = 4;
const azOf = (p, c)=>Math.atan2(p.x - c.x, p.z - c.z);

describe('摆位', ()=>{
	test('模块自己摆:场景的变换一动不动,进来不把正面转到人面前;退出后场景仍是原样', async ()=>{
		const x = await open();
		x.head.look(0, 1.6, 0, 1);
		x.run(5);
		expect(x.pose).toMatchObject({ view: 'ground', mode: 'ground', yaw: 0, ball: null });
		expect(x.target.scene.position.toArray()).toEqual([0, 0, 0]);
		expect(x.target.scene.scale.toArray()).toEqual([1, 1, 1]);
		x.session.end();
		await x.done;
		expect(x.renderer.loop).toBeNull();
	});
	test('头位取两眼正中', async ()=>{
		const x = await open();
		x.head.look(0.4, 1.7, 0.2, 0.7);
		x.run();
		near(x.pose.head.x, 0.4); near(x.pose.head.y, 1.7); near(x.pose.head.z, 0.2);
		x.session.end();
	});
	test('脚边那块地钉在房间里:走动不跟着走;转身时绕着头转(离头的远近与相对方位不变)', async ()=>{
		const x = await open();
		x.head.look(1, 1.6, -0.5);
		x.run();
		expect(x.pose.origin).toEqual({ x: 0, z: 0 });
		x.session.inputSources = stick([1, 0]);
		x.run();
		const { origin, yaw, head } = x.pose;
		near(yaw, Math.PI / 6);
		near(Math.hypot(origin.x - head.x, origin.z - head.z), Math.hypot(1, 0.5));
		near(Math.atan2(origin.x - head.x, origin.z - head.z), Math.atan2(-1, 0.5) + Math.PI / 6);
		x.run(4);
		near(x.pose.yaw, Math.PI / 6);      // 按着不连转
		x.session.end();
	});
	test('A 键换到外面:球在正前方 1.35 米、低 0.2 米;人走动球不动;走进去就回到地面', async ()=>{
		const onView = jest.fn();
		const x = await open({ target: { onView } });
		x.head.look(0, 1.6, 0, -Math.PI / 2);      // 朝 +X
		x.session.inputSources = stick([0, 0], [A]);
		x.run();
		x.session.inputSources = [];
		x.run();
		expect(onView).toHaveBeenLastCalledWith('outside', 'ground');
		const { ball } = x.pose;
		near(ball.x, 1.35); near(ball.y, 1.4); near(ball.z, 0); near(ball.r, 0.6);
		x.head.look(0.3, 1.6, 0.2, -Math.PI / 2);
		x.run();
		near(x.pose.ball.x, 1.35);
		x.head.look(1.2, 1.5, 0, -Math.PI / 2);
		x.run();
		expect(x.pose.view).toBe('ground');
		expect(x.pose.ball).toBeNull();
		x.session.end();
	});
	test('从外面看:前推放大到快贴着脸为止、后拉缩小;换回地面再出来又是原来大小', async ()=>{
		const x = await open({ view: 'outside' });
		expect(x.pose.view).toBe('outside');
		x.session.inputSources = stick([0, -1]);
		x.run(300);
		near(x.pose.ball.r, Math.hypot(1.35, 0.2) - 0.3, 1e-4);
		x.session.inputSources = stick([0, 1]);
		x.run(400);
		near(x.pose.ball.r, 0.25, 1e-6);
		x.session.inputSources = [];
		x.services.setView('ground');
		x.services.setView('outside');
		x.run();
		near(x.pose.ball.r, 0.6);
		x.session.end();
	});
	test('面板上三个视角按钮;没有「脚下地面」;复位:转回正北、倍数收起、脚边的地回到脚下', async ()=>{
		const x = await open();
		x.services.openPanel(true);
		x.run();
		expect(x.probe.panel().buttons.map((b)=>b.id)).not.toContain('local:ground');
		press(x, 'tab:view');
		const ids = x.probe.panel().buttons.map((b)=>b.id);
		expect(ids).toEqual(expect.arrayContaining(['view:ground', 'view:outside', 'view:reset', 'back']));
		x.head.look(1, 1.6, 0);
		x.services.turn(2);
		x.services.setLens(6);
		x.run();
		press(x, 'view:reset');
		x.run();
		expect(x.pose.yaw).toBe(0);
		expect(x.pose.origin).toEqual({ x: 1, z: 0 });
		expect(x.probe.read().lens).toBe(1);
		x.session.end();
	});
	test('一格还没转完就点「正过来」、换视角:剩下的作罢,不接着转', async ()=>{
		const x = await open(); x.run(5); [0, 3].forEach((n)=>{ x.run(n); expect(x.probe.press('local:turn:left')).toBeTruthy(); }); x.run(20); expect(Math.abs(x.pose.yaw)).toBeGreaterThan(0.03);
		x.probe.press('view:reset'); x.run(150); expect(x.pose.yaw).toBe(0);
		x.probe.press('local:turn:right'); x.run(10); x.services.setView('outside'); x.run(); const { yaw } = x.pose; x.run(150); near(x.pose.yaw, yaw); x.session.end();
	});
	test('重新居中:朝向留着,脚边的地与面前的球按新位置重摆', async ()=>{
		const reset = {};
		const space = { addEventListener: (t, f)=>{ reset[t] = f; }, removeEventListener: noop };
		const x = await open({ space });
		x.services.turn(1);
		x.run();
		x.head.look(2, 1.6, 3);
		reset.reset();
		x.run(3);
		near(x.pose.yaw, Math.PI / 6);
		expect(x.pose.origin).toEqual({ x: 2, z: 3 });
		x.services.setView('outside');
		x.head.look(0, 1.6, 0);
		reset.reset();
		x.run(3);
		near(x.pose.ball.x, 0); near(x.pose.ball.z, -1.35);
		x.session.end();
	});
});
// 把第 0 只手的射线对准面板上一颗按钮,按下再松开
function tap(x, id){
	aimAt(x, 0, x.probe.panelPoint(id));
	x.fire(0, 'selectstart');
	x.fire(0, 'select');
	x.fire(0, 'selectend');
}
// 不在这一页上的,照人那样一步步翻过去再点
function press(x, id){
	for(let i = 0; i < 8; i += 1){
		const at = x.probe.route(id);
		if(!at){ throw new Error(`走不到 ${id}`); }
		tap(x, at);
		if(at === id){ return; }
	}
	throw new Error(`绕不到 ${id}`);
}
const aimAt = (x, i, at)=>aimRay(x.renderer.controllers[i], at);

describe('锁定、替人转过去', ()=>{
	test('站在地上锁定:只绕竖直轴转,把它的方位转到锁定那一刻的正前方;天动就跟着;解锁不歪', async ()=>{
		const x = await open();
		x.services.show({ key: 's:1' });
		x.head.look(0, 1.6, 0, 0.4, 0.3);
		x.services.ins.toggleLock();
		x.run(200);
		expect(x.services.locked()).toBe(true);
		near(azOf(x.starAt(), x.pose.head), Math.atan2(-Math.sin(0.4), -Math.cos(0.4)), 1e-3);
		expect(Math.abs(x.pose.q.x) + Math.abs(x.pose.q.z)).toBe(0);
		x.head.look(0, 1.6, 0, -1);      // 锁定中人转头:天不跟着头跑
		x.run(50);
		near(azOf(x.starAt(), x.pose.head), Math.atan2(-Math.sin(0.4), -Math.cos(0.4)), 1e-3);
		x.services.unlock();
		const { yaw } = x.pose;
		x.run(100);
		near(x.pose.yaw, yaw, 1e-9);
		x.session.end();
	});
	test('从外面看锁定:把它转到朝着人的那一面(可以歪着球);解锁后慢慢摆正、留着朝向;换回地面当场摆正', async ()=>{
		const x = await open({ view: 'outside' });
		x.services.show({ key: 's:1' });
		x.services.ins.toggleLock();
		x.run(300);
		const c = x.pose.ball;
		const v = x.starAt();
		const toHead = new THREE.Vector3(x.pose.head.x - c.x, x.pose.head.y - c.y, x.pose.head.z - c.z).normalize();
		near(new THREE.Vector3(v.x - c.x, v.y - c.y, v.z - c.z).normalize().dot(toHead), 1, 1e-4);
		expect(Math.abs(x.pose.q.x) + Math.abs(x.pose.q.z)).toBeGreaterThan(0.05);
		x.services.setView('ground');
		x.run();
		near(Math.abs(x.pose.q.x) + Math.abs(x.pose.q.z), 0, 1e-9);
		x.session.end();
	});
	test('lookAt:转到正前方就停、告诉一声;还没算出来就等;人自己转 = 作罢', async ()=>{
		const x = await open();
		const done = jest.fn();
		let ready = false;
		x.head.look(0, 1.6, 0, 1);
		x.services.lookAt(()=>(ready ? x.starAt() : undefined), done);
		x.run(10);
		expect(done).not.toHaveBeenCalled();
		expect(x.pose.yaw).toBe(0);
		expect(x.probe.face()).toBe(true);
		ready = true;
		x.run(300);
		expect(done.mock.calls).toEqual([[true]]);
		expect(x.probe.face()).toBe(false);
		near(azOf(x.starAt(), x.pose.head), Math.atan2(-Math.sin(1), -Math.cos(1)), 0.006);
		const again = jest.fn();
		x.services.lookAt(()=>({ x: 50, y: 1, z: 80 }), again);
		x.run(2);
		x.session.inputSources = stick([1, 0]);
		x.run();
		expect(again.mock.calls).toEqual([[false]]);
		const gone = jest.fn();
		x.services.lookAt(()=>null, gone);
		x.run();
		expect(gone.mock.calls).toEqual([[false]]);
		x.session.end();
	});
	test('lookAt 从外面看:转球,让它朝着人', async ()=>{
		const x = await open({ view: 'outside' });
		x.services.lookAt(x.starAt);
		x.run(300);
		const c = x.pose.ball;
		near(azOf(x.starAt(), c), azOf(x.pose.head, c), 0.006);
		x.session.end();
	});
});

// 替人转的角度大:整片天地从身边扫过去会晕。暗一下、暗透那一拍当场转到、再亮回来
describe('要转很多:暗一下再转;退不成时亮回来', ()=>{
	// 开场的渐亮走完再看;dark = 罩着的黑有多浓,cover = 罩在谁上面
	const settled = async (o)=>{
		const x = await open(o);
		x.run(80);
		const ball = x.services.overlay.children.find((m)=>m.geometry && m.geometry.type === 'SphereGeometry' && m.geometry.parameters.radius === 20);
		return { ...x, x, ball, dark: ()=>(ball.visible ? ball.material.opacity : 0), cover: ()=>ball.renderOrder, done: jest.fn() };
	};
	// 跟着天转的一点(没转之前在方位 yaw)
	const star = (x, yaw)=>()=>{ const a = yaw + x.pose.yaw; return { x: x.pose.head.x - Math.sin(a) * 90, y: 20, z: x.pose.head.z - Math.cos(a) * 90 }; };
	const track = (w, n)=>{ const out = []; for(let i = 0; i < n; i += 1){ const was = w.x.pose.yaw; w.x.run(); out.push({ dark: w.dark(), turned: Math.abs(Math.atan2(Math.sin(w.x.pose.yaw - was), Math.cos(w.x.pose.yaw - was))), cover: w.cover() }); } return out; };

	test('差得多:变暗时天不动,全黑那一帧一次转到,随后亮回来;全程四分之一秒;手与面板不罩住', async ()=>{
		const w = await settled();
		expect(w.dark()).toBe(0);
		w.x.services.lookAt(star(w.x, 2.5), w.done);
		const seen = track(w, 40);
		const moved = seen.filter((s)=>s.turned > 0.001);
		expect(moved).toHaveLength(1);
		near(moved[0].turned, 2.5, 1e-6);
		expect(moved[0].dark).toBe(1);
		expect(w.done.mock.calls).toEqual([[true]]);
		expect(w.x.probe.face()).toBe(false);
		const lit = seen.filter((s)=>s.dark > 0);
		expect(lit.length / 72).toBeLessThan(DIP_OUT + DIP_IN + 0.05);
		expect(lit.length / 72).toBeGreaterThan(DIP_OUT + DIP_IN - 0.05);
		expect(seen[seen.length - 1].dark).toBe(0);
		lit.forEach((s)=>expect(s.cover).toBeLessThan(9998));
		w.x.session.end();
	});
	test('差得少:照旧平滑转,不变暗;从外面看转的是面前那颗球,转多少都不变暗', async ()=>{
		const w = await settled();
		w.x.services.lookAt(star(w.x, 0.5), w.done);
		const seen = track(w, 200);
		expect(Math.max(...seen.map((s)=>s.dark))).toBe(0);
		expect(Math.max(...seen.map((s)=>s.turned))).toBeLessThan(0.07);
		expect(w.done.mock.calls).toEqual([[true]]);
		w.x.services.setView('outside');
		w.x.run(3);
		w.x.services.lookAt(()=>{ const b = w.x.pose.ball, a = 0.3 + w.x.pose.yaw; return { x: b.x - Math.sin(a) * b.r, y: b.y, z: b.z - Math.cos(a) * b.r }; });
		const out = track(w, 300);
		expect(Math.max(...out.map((s)=>s.dark))).toBe(0);
		expect(out.reduce((a, s)=>a + s.turned, 0)).toBeGreaterThan(2);
		w.x.session.end();
	});
	test('暗到一半人自己转、换视角、位置没了、算位置出错:作罢一次,马上亮回来', async ()=>{
		const w = await settled();
		const cuts = [
			()=>w.x.services.turn(1),
			()=>{ w.x.services.setView('outside'); },
			()=>{ w.lost = true; },
			()=>{ w.broken = true; },
			()=>w.x.services.lookAt(null),
		];
		cuts.forEach((cut)=>{
			w.x.services.setView('ground');
			w.lost = false; w.broken = false;
			const done = jest.fn();
			w.x.services.lookAt(()=>{ if(w.broken){ throw new Error('坏了'); } return w.lost ? null : star(w.x, 2.2)(); }, done);
			w.x.run(6);
			expect(w.dark()).toBeGreaterThan(0.3);
			expect(w.dark()).toBeLessThan(1);
			cut();
			w.x.run(30);
			expect(w.dark()).toBe(0);
			expect(done.mock.calls).toEqual([[false]]);
			expect(w.x.probe.face()).toBe(false);
		});
		w.x.session.end();
	});
	test('暗着时又点了另一个:头一个作罢、接着暗到底转向后一个;位置还没算出来就先亮着等', async ()=>{
		const w = await settled();
		const first = jest.fn();
		w.x.services.lookAt(star(w.x, 2.5), first);
		w.x.run(6);
		const dim = w.dark();
		w.x.services.lookAt(star(w.x, -2), w.done);
		w.x.run();
		expect(w.dark()).toBeGreaterThan(dim);
		w.x.run(40);
		expect([first.mock.calls, w.done.mock.calls]).toEqual([[[false]], [[true]]]);
		near(Math.atan2(Math.sin(w.x.pose.yaw), Math.cos(w.x.pose.yaw)), 2, 1e-6);
		expect(w.dark()).toBe(0);
		let ready = false;
		const late = jest.fn();
		w.x.services.lookAt(()=>(ready ? star(w.x, 1)() : undefined), late);
		w.x.run(30);
		expect(w.dark()).toBe(0);
		ready = true;
		w.x.run(40);
		expect(late.mock.calls).toEqual([[true]]);
		w.x.session.end();
	});
	test('暗着时系统菜单盖上来:亮回来等着,收掉以后再转', async ()=>{
		const w = await settled();
		w.x.services.lookAt(star(w.x, 3), w.done);
		w.x.run(6);
		w.x.session.visibilityState = 'visible-blurred';
		w.x.run(40);
		expect(w.dark()).toBe(0);
		expect(w.done).not.toHaveBeenCalled();
		w.x.session.visibilityState = 'visible';
		w.x.run(40);
		expect(w.done.mock.calls).toEqual([[true]]);
		expect(w.dark()).toBe(0);
		w.x.session.end();
	});
	test('暗着时转过头去:转到人此刻面对的方向;会话结束也回一次话', async ()=>{
		const w = await settled();
		w.x.services.lookAt(star(w.x, 2.5), w.done);
		w.x.run(4);
		w.x.head.look(0, 1.6, 0, 1.2);
		w.x.run(20);
		expect(w.done.mock.calls).toEqual([[true]]);
		near(azOf(star(w.x, 2.5)(), w.x.pose.head), Math.atan2(-Math.sin(1.2), -Math.cos(1.2)), 1e-6);
		const left = jest.fn();
		w.x.services.lookAt(star(w.x, -1), left);
		w.x.run(3);
		w.x.session.end();
		expect(left.mock.calls).toEqual([[false]]);
	});
	test('开场还黑着就要转:趁黑当场转到,不多暗一次;换模块的渐暗照样压过它', async ()=>{
		const x = await open({ frames: 3 });
		const done = jest.fn();
		x.services.lookAt(star(x, 2), done);
		x.run(2);
		expect(done.mock.calls).toEqual([[true]]);
		x.session.end();
		let exit = null;
		const w = await settled({ panel: { getState: ()=>({}), act: noop, bindExit: (f)=>{ exit = f; } } });
		const end = jest.spyOn(w.x.session, 'end');
		w.x.services.lookAt(star(w.x, 2.5), w.done);
		w.x.run(8);
		const dim = w.dark();
		expect(dim).toBeGreaterThan(0.4);
		exit({ fade: true });
		let low = 1;
		for(let i = 0; i < 40 && !end.mock.calls.length; i += 1){ w.x.run(); await Promise.resolve(); low = Math.min(low, w.dark()); }
		expect(low).toBeGreaterThanOrEqual(dim);      // 不会先亮一下再暗
		expect(end).toHaveBeenCalledTimes(1);
		expect(w.cover()).toBe(1e9);
	});
	test('要退出却没退成(会话还在):两秒后画面接着走、亮回来,不停在黑里;再退一次照样退', async ()=>{
		let exit = null;
		const w = await settled({ panel: { getState: ()=>({}), act: noop, bindExit: (f)=>{ exit = f; } } });
		const { end } = w.x.session;
		w.x.session.end = jest.fn(()=>Promise.resolve());
		const late = [];
		const timer = jest.spyOn(global, 'setTimeout').mockImplementation((f, ms)=>{ late.push([ms, f]); return late.length; });
		for(const opts of [{ fade: true }, undefined]){
			late.length = 0;
			w.x.session.end.mockClear();
			exit(opts);
			for(let i = 0; i < 40; i += 1){ w.x.run(); await Promise.resolve(); }
			expect(w.x.session.end).toHaveBeenCalledTimes(1);
			const drawn = w.x.renderer.calls.length;
			w.x.run(3);
			expect(w.x.renderer.calls).toHaveLength(drawn);      // 正在退:不再画
			late.filter(([ms])=>ms === 2000).forEach(([, f])=>f());
			w.x.run(60);
			expect(w.x.renderer.calls.length).toBeGreaterThan(drawn);
			expect(w.dark()).toBe(0);
		}
		timer.mockRestore();
		w.x.session.end = end;
		exit();
		await w.x.done;
		expect(w.x.renderer.loop).toBeNull();
	});
	test('看得见自己的房间:不把房间弄黑,当场转到', async ()=>{
		roomAct('room:dim');
		try{
			const w = await settled({ session: fakeSession({ environmentBlendMode: 'alpha-blend' }) });
			w.x.services.lookAt(star(w.x, 2.5), w.done);
			const seen = track(w, 10);
			expect(Math.max(...seen.map((s)=>s.dark))).toBe(0);
			expect(seen.filter((s)=>s.turned > 0.001)).toHaveLength(1);
			expect(w.done.mock.calls).toEqual([[true]]);
			w.x.session.end();
		}finally{ roomAct('room:off'); }
	});
	test('锁定一颗在身后的星:也是暗一下就到;锁住以后跟着走、天转得再快也不一闪一闪', async ()=>{
		const w = await settled();
		w.x.services.show({ key: 's:1' });
		w.x.head.look(0, 1.6, 0, 2.6);
		w.x.run();
		w.x.services.ins.toggleLock();
		const seen = track(w, 40);
		expect(seen.filter((s)=>s.turned > 0.02)).toHaveLength(1);
		near(azOf(w.x.starAt(), w.x.pose.head), Math.atan2(-Math.sin(2.6), -Math.cos(2.6)), 1e-3);
		expect(w.dark()).toBe(0);
		w.x.run(100);
		// 天飞快地转(高倍速播放):最多暗一次
		let spin = 0;
		w.x.adapter.position = ()=>{ const p = w.x.starAt(), h = w.x.pose.head, c = Math.cos(spin), s = Math.sin(spin); return { x: h.x + (p.x - h.x) * c + (p.z - h.z) * s, y: p.y, z: h.z - (p.x - h.x) * s + (p.z - h.z) * c }; };
		let dips = 0;
		let was = 0;
		for(let i = 0; i < 400; i += 1){ spin += 0.12; w.x.run(); const d = w.dark(); if(d > 0 && was === 0){ dips += 1; } was = d; }
		expect(dips).toBeLessThanOrEqual(1);
		w.x.session.end();
	});
	test('模块要整片换天时先问一声:暗着的那一帧才答应;从外面看、看得见房间时当场答应', async ()=>{
		let want = false, at = null;
		const w = await settled({ target: { beforeFrame: ()=>{ if(want && w0.x.services.dip()){ want = false; at = w0.dark(); } } } }), w0 = w;
		want = true;
		let peak = 0, n = 0;
		for(; want && n < 60; n += 1){ w.x.run(); peak = Math.max(peak, w.dark()); }
		expect([want, at !== null, peak > 0.95]).toEqual([false, true, true]);
		w.x.run(60);
		expect(w.dark()).toBe(0);
		w.x.services.setView('outside');
		w.x.run(3);
		expect(w.x.services.dip()).toBe(true);
		w.x.run(3);
		expect(w.dark()).toBe(0);
		w.x.session.end();
	});
	test('锁着月亮快放(一步十三度):天不跟着甩、一次也不暗;停下来才转回去,最多暗一次', async ()=>{
		const w = await settled();
		w.x.services.show({ key: 's:1' });
		w.x.services.ins.toggleLock();
		w.x.run(200);
		let still = true;
		w.x.target.still = ()=>still;
		let az = 0;
		w.x.adapter.position = ()=>{ const p = w.x.starAt(), h = w.x.pose.head, c = Math.cos(az), s = Math.sin(az); return { x: h.x + (p.x - h.x) * c + (p.z - h.z) * s, y: p.y, z: h.z - (p.x - h.x) * s + (p.z - h.z) * c }; };
		const q = { ...w.x.probe.read().q };
		let dark = 0;
		for(let i = 0; i < 900; i += 1){ if(i % 14 === 0){ az += 0.23; } w.x.run(); dark = Math.max(dark, w.dark()); }
		expect(dark).toBe(0);
		expect(w.x.probe.read().q).toEqual(q);
		still = false;
		let dips = 0, was = 0;
		for(let i = 0; i < 300; i += 1){ w.x.run(); const d = w.dark(); if(d > 0 && was === 0){ dips += 1; } was = d; }
		expect(dips).toBeLessThanOrEqual(1);
		const p = w.x.adapter.position(), h = w.x.pose.head;
		expect(Math.abs(Math.atan2(p.x - h.x, -(p.z - h.z)))).toBeLessThan(0.02);
		w.x.session.end();
	});
});

describe('放大镜', ()=>{
	test('开着放大镜换到外面:镜子当帧收起,不出错;换回来是一倍', async ()=>{
		for(const go of [(x)=>{ x.session.inputSources = stick([0, 0], [A]); x.run(); x.session.inputSources = []; }, (x)=>{ x.services.openPanel(true); x.run(); press(x, 'view:outside'); }, (x)=>x.services.setView('outside')]){
			const x = await open();
			x.services.setLens(6);
			x.run(5);
			expect(x.services.lensOn()).toBe(true);
			go(x);
			expect(x.services.lensOn()).toBe(false);
			x.run(5);
			expect(x.pose.view).toBe('outside');
			expect(x.services.lensOn()).toBe(false);
			x.services.setView('ground');
			x.run(5);
			expect([x.services.lensOn(), x.probe.read().lens]).toEqual([false, 1]);
			x.session.end();
		}
	});
	test('推到 30 倍为止;镜子与眼睛各报自己的画布与视场;锁定着就对准锁定的星;先画镜子再画眼睛', async ()=>{
		const passes = [];
		const x = await open({ target: { beforeRender: (p)=>{ passes.push({ ...p, dir: { ...p.dir }, up: { ...p.up } }); }, afterRender: (p)=>passes.push(`after:${p.pass}`) } });
		expect(passes.filter((p)=>p.pass === 'lens')).toHaveLength(0);
		const eyes = passes.find((p)=>p.pass === 'eyes');
		expect([eyes.width, eyes.height]).toEqual([1680, 1760]);
		near(eyes.pxPerRad, 880, 1e-6);      // 竖直视场 90°:半高 / tan 45°
		expect(eyes.fovDeg).toBeGreaterThan(90);
		x.services.setLens(100);
		x.services.show({ key: 's:1' });
		x.services.ins.toggleLock();
		x.run(100);
		expect(x.probe.read().lens).toBe(30);
		expect(x.services.lensOn()).toBe(true);
		passes.length = 0;
		x.renderer.calls.length = 0;
		x.run();
		expect(passes.map((p)=>p.pass || p)).toEqual(['lens', 'after:lens', 'eyes', 'after:eyes']);
		const lens = passes[0];
		expect(lens.width).toBe(768);      // 镜面在眼睛里约 374 像素:画两倍
		near(lens.pxPerRad, 384 / Math.tan(lens.fovDeg * Math.PI / 360), 1e-6);
		near(lens.fovDeg, 2 * Math.atan(0.17 / 0.8) * 180 / Math.PI / 30, 1e-9);
		const s = x.starAt();
		const to = new THREE.Vector3(s.x - x.pose.head.x, s.y - x.pose.head.y, s.z - x.pose.head.z).normalize();
		near(to.x * lens.dir.x + to.y * lens.dir.y + to.z * lens.dir.z, 1, 1e-7);
		const [first, second] = x.renderer.calls;
		expect(first.target && first.target.isXRRenderTarget).toBe(true);
		expect(first.target.texture.colorSpace).toBe(THREE.SRGBColorSpace);
		expect(first.xr).toBe(false);
		expect([second.scene === x.target.scene, second.target, second.xr]).toEqual([true, null, true]);
		x.session.end();
	});
	test('锁着一颗星、眼睛却看着别处:镜子里正中是它,挑、量、摘也都认它', async ()=>{
		const x = await open();
		x.services.show({ key: 's:1' });
		x.services.ins.toggleLock();
		x.run(150);
		x.services.setLens(12);
		x.head.look(0, 1.6, 0, 0, 0.25);
		x.run(60);
		const ray = x.services.lensRay(), s = x.starAt(), to = new THREE.Vector3(s.x - x.pose.head.x, s.y - x.pose.head.y, s.z - x.pose.head.z).normalize();
		near(to.x * ray.direction.x + to.y * ray.direction.y + to.z * ray.direction.z, 1, 1e-9);
		x.adapter.pick.mockClear();
		x.services.pick(null, true);
		const asked = x.adapter.pick.mock.calls[0];
		near(asked[0].direction.x, ray.direction.x, 1e-9);
		expect(asked[2]).toEqual({ lens: true });
		x.services.ins.unlock();
		x.run(60);
		const g = x.services.gazeNow(), free = x.services.lensRay().direction;
		near(free.x * g.x + free.y * g.y + free.z * g.z, 1, 1e-4);
		x.services.setLens(1);
		x.run(2);
		expect(x.services.lensRay()).toBeNull();
		x.session.end();
	});
	test('镜心停一会儿就选中;挑的时候带着 lens 记号;不锁定时镜头顺着镜面', async ()=>{
		const x = await open();
		x.adapter.pick.mockImplementation((ray, w, o)=>(o && o.lens ? { key: 's:9' } : null));
		x.services.setLens(5);
		x.run(10);
		expect(x.services.selected()).toBeNull();
		x.run(40);
		expect(x.services.selected().key).toBe('s:9');
		const seen = x.adapter.pick.mock.calls.filter((c)=>c[2] && c[2].lens);
		near(seen[0][1], 0.3, 1e-9);      // 5 倍:1.5 / 5
		x.services.setLens(1);
		x.run(2);
		expect(x.services.lensOn()).toBe(false);
		x.session.end();
	});
	test('贴图画多大:眼睛里占多少就画两倍;不知道时按大小档;有上下限', ()=>{
		expect(lensTexture(1, 0)).toEqual({ px: 1024, seen: 512 });
		expect(lensTexture(1.75, 2000).px).toBe(1792);
		expect(lensTexture(0.75, 300).px).toBe(512);
		const t = lensTexture(1, 900);
		near(t.seen, 382.5);
		expect(t.px).toBe(768);
	});
	test('从外面看没有放大镜', async ()=>{
		const x = await open({ view: 'outside' });
		x.services.setLens(5);
		x.run(3);
		expect(x.services.lensOn()).toBe(false);
		x.session.end();
	});
});

describe('按下的先后', ()=>{
	const take = (o = {})=>({ move: jest.fn(), up: jest.fn(()=>true), ...o });
	const sky = { x: 0, y: 30, z: -30 };
	test('模块接下这一捏(claim):逐帧交射线,松手不当点选', async ()=>{
		const t = take({ claim: true });
		const skyDown = jest.fn(()=>t);
		const x = await open({ target: { skyDown } });
		x.adapter.pick.mockReturnValue({ key: 's:1' });
		aimAt(x, 0, sky);
		x.fire(0, 'selectstart');
		expect(skyDown.mock.calls[0][0]).toMatchObject({ i: 0, src: x.sources[0], obj: { key: 's:1' }, hand: false, lens: false, late: false, holding: false });
		x.run(3);
		expect(t.move).toHaveBeenCalledTimes(3);
		expect(t.move.mock.calls[0][0].direction.y).toBeGreaterThan(0.5);
		x.fire(0, 'select');
		x.fire(0, 'selectend');
		expect(t.up.mock.calls).toEqual([[false]]);
		expect(x.services.selected()).toBeNull();
		x.run(2);
		expect(t.move).toHaveBeenCalledTimes(3);
		x.session.end();
	});
	test('只是候着(没 claim):up 说没用掉,松手照样点选;说用掉了就不点', async ()=>{
		let t = take({ up: jest.fn(()=>false) });
		const x = await open({ target: { skyDown: ()=>t } });
		x.adapter.pick.mockReturnValue({ key: 's:1' });
		aimAt(x, 0, sky);
		const click = ()=>{ x.fire(0, 'selectstart'); x.fire(0, 'select'); x.fire(0, 'selectend'); };
		click();
		expect(x.services.selected().key).toBe('s:1');
		x.services.close();
		t = take();
		click();
		expect(x.services.selected()).toBeNull();
		x.session.end();
	});
	test('点在面板上不交给模块;按下时指着哪颗就点哪颗(松手时滑开也算它)', async ()=>{
		const skyDown = jest.fn(()=>null);
		const x = await open({ target: { skyDown } });
		x.services.openPanel(true);
		x.run();
		press(x, 'tab:view');
		aimAt(x, 0, x.probe.panelPoint('view:outside'));
		x.fire(0, 'selectstart');
		aimAt(x, 0, sky);
		x.fire(0, 'select');
		expect(skyDown).not.toHaveBeenCalled();
		x.run();
		expect(x.pose.view).toBe('outside');
		x.session.end();
	});
	test('放大镜开着时按下:交给模块的是手此刻指着的方向,不是开镜子以前记着的那条', async ()=>{
		const skyDown = jest.fn(()=>null), x = await open({ target: { skyDown } });
		aimAt(x, 0, sky);
		x.run(3);
		x.services.setLens(5);
		x.run(5);
		aimAt(x, 0, { x: sky.x - 60, y: sky.y, z: sky.z });
		x.run();
		x.fire(0, 'selectstart');
		const got = skyDown.mock.calls[0][0], now = x.services.rayFor(0);
		expect(got.lens).toBe(true);
		near(got.ray.direction.x * now.direction.x + got.ray.direction.y * now.direction.y + got.ray.direction.z * now.direction.z, 1, 1e-6);
		x.session.end();
	});
	test('没收到松手的几种:松手被打断、手柄断开、系统菜单盖上、会话结束,都按作废了结一次', async ()=>{
		const all = [];
		const x = await open({ target: { skyDown: ()=>{ const t = take({ claim: true }); all.push(t); return t; } } });
		aimAt(x, 0, sky);
		const down = ()=>{ x.fire(0, 'selectstart'); x.run(); };
		down();
		x.fire(0, 'selectend');
		down();
		x.renderer.controllers[0].dispatchEvent({ type: 'disconnected' });
		x.renderer.controllers[0].dispatchEvent({ type: 'connected', data: x.sources[0] });
		down();
		x.session.visibilityState = 'visible-blurred';
		x.session.fire('visibilitychange', { session: x.session });
		x.run();
		x.session.visibilityState = 'visible';
		x.run();
		down();
		x.session.end();
		await x.done;
		expect(all.map((t)=>t.up.mock.calls)).toEqual([[[true]], [[true]], [[true]], [[true]]]);
	});
	test('手跟丢了:先给空射线等一等,久了作废;模块自己抛错也不影响会话', async ()=>{
		const log = jest.spyOn(console, 'error').mockImplementation(noop);
		let t = take({ claim: true });
		const x = await open({ target: { skyDown: ()=>t } });
		aimAt(x, 0, sky);
		x.fire(0, 'selectstart');
		x.renderer.controllers[0].visible = false;
		x.run(5);
		expect(t.move).toHaveBeenLastCalledWith(null, expect.any(Number), null);
		expect(t.up).not.toHaveBeenCalled();
		x.run(10);
		expect(t.up.mock.calls).toEqual([[true]]);
		x.renderer.controllers[0].visible = true;
		t = take({ claim: true, move: ()=>{ throw new Error('坏了'); } });
		x.fire(0, 'selectstart');
		expect(()=>x.run(2)).not.toThrow();
		expect(t.up.mock.calls).toEqual([[true]]);
		log.mockRestore();
		x.session.end();
	});
});

describe('摘在手上的', ()=>{
	const grab = async (figure)=>{
		const x = await open();
		x.adapter.figure = figure;
		x.adapter.pick.mockReturnValue({ key: 'b:Mars' });
		const c = x.renderer.controllers[0];
		c.position.set(0.1, 1.4, -0.6);
		aimAt(x, 0, { x: 0.1, y: 1.4, z: -30 });
		x.fire(0, 'selectstart');
		return { x, c };
	};
	test('手势往怀里拉 = 摘:星的样子由模块给 —— 现成的物件自己慢慢转;给颜色与亮度就画小光球', ()=>{
		const root = new THREE.Scene();
		const f = heldFigures(root);
		const globe = new THREE.Mesh(new THREE.SphereGeometry(2, 48, 32), new THREE.MeshBasicMaterial());
		const at = { x: 0, y: 1, z: -0.4 };
		expect(f.show(0, 'b:Mars', ()=>({ object: globe, radius: 0.035, spin: true }), at, 0.1)).toBe(true);
		const shell = f.info()[0];
		expect(shell).toMatchObject({ slot: 0, key: 'b:Mars' });
		near(shell.size, 0.07, 0.004);      // 外框量的:球已经自转了一点,框比球大百分之几
		const was = root.children[0].rotation.y;
		f.show(0, 'b:Mars', null, at, 1);
		near(root.children[0].rotation.y - was, 0.5, 1e-6);
		expect(f.show(1, 's:3', ()=>({ color: [1, 0.5, 0.2], mag: 0.4 }), at, 0.1)).toBe(false);
		expect(f.tint(1)).toEqual({ color: [1, 0.5, 0.2], mag: 0.4 });
		f.show(0, null, null, null);
		expect(f.info()).toHaveLength(0);
		f.dispose();
		expect(root.children).toHaveLength(0);
	});
	test('按在天上的星、手柄不动:不算摘(没有掌心位置也不出错)', async ()=>{
		const { x } = await grab(()=>null);
		expect(()=>x.run(3)).not.toThrow();
		expect(x.probe.read().held).toBeNull();
		x.session.end();
	});
});

describe('说明、提示、把手', ()=>{
	test('say:提示板写上这一行,到时收起;拖动中连着变的不逐帧重画', async ()=>{
		const x = await open();
		const text = ()=>x.probe.read().banner;
		x.services.say('月相 · 满月', 1);
		x.run();
		expect(text()).toBe('月相 · 满月');
		x.run(80);
		expect(text()).toBe('');
		const plane = x.services.overlay.children.find((m)=>m.geometry && m.geometry.parameters && m.geometry.parameters.width === 1.2);
		const paint = jest.spyOn(plane.userData, 'repaint');
		for(let i = 0; i < 72; i += 1){ x.services.say(`${i}`, 2, true); x.run(); }
		expect(paint.mock.calls.length).toBeLessThan(14);
		expect(paint.mock.calls.length).toBeGreaterThan(6);
		x.run(8);
		expect(text()).toBe('71');
		x.session.end();
	});
	test('提示写上模块给的那句;微手势、招牌动作两页用模块自己的说法', async ()=>{
		const x = await open({ target: { hints: { extra: ()=>'摇杆上下放大', micro: 'play', more: 'planetarium' } } });
		expect(x.probe.read()).toMatchObject({ hintPage: 0 });
		expect(x.probe.read().hint).toMatch(/摇杆上下放大/);
		expect(x.services.hintUp()).toBe(true);
		x.run(72 * 13);
		expect(x.probe.read()).toMatchObject({ hintPage: 2 });
		expect(x.probe.read().hint).toMatch(/太阳/);
		x.session.end();
	});
	test('面前摆着模型:把手让到下面', async ()=>{
		let on = false;
		const x = await open({ target: { orreryOpen: ()=>on } });
		const high = x.probe.handlePoint().y;
		on = true;
		x.run();
		near(high - x.probe.handlePoint().y, 0.3, 1e-6);
		x.session.end();
	});
	test('头位还没到:把手与提示先不出', async ()=>{
		const x = await open({ frames: 0 });
		x.head.look(0, 0, 0);
		x.run(2);
		expect(x.probe.handlePoint()).toBeNull();
		x.head.look(0, 1.6, 0);
		x.run(2);
		expect(x.probe.handlePoint()).not.toBeNull();
		x.session.end();
	});
});

describe('拖杆', ()=>{
	const slider = (id, v)=>({ label: id, track: { id, value: v, text: '' } });
	const setup = async (more = {})=>{
		const heard = [];
		const x = await open({ panel: { getState: ()=>({ module: 'planetarium', title: 't', modules: [{ id: 'module:a', label: 'a' }] }), act: noop }, target: { ...more, panel: { owns: (id)=>id.startsWith('x:'), act: noop, slide: (id, v, p)=>heard.push([id, +v.toFixed(2), p]), pages: ()=>({ over: { time: [slider('x:a', 0.5), slider('x:b', 0.5)] } }) } } });
		x.renderer.controllers[0].position.set(0.2, 1.3, -0.1); x.renderer.controllers[1].position.set(-0.2, 1.3, -0.1);
		x.services.openPanel(true); x.run(2); tap(x, 'tab:time'); x.run();
		return { x, heard, take: ()=>heard.splice(0) };
	};
	test('两只手都来捏:只认先捏的那只,另一只捏什么都不算;先捏的松了才轮到它', async ()=>{
		const { x, take } = await setup(), at = (i, id, f)=>aimAt(x, i, x.probe.panelPoint(id, f));
		at(0, 'x:a', 0.2); at(1, 'x:b', 0.9);
		x.fire(0, 'selectstart'); x.run(); x.fire(1, 'selectstart'); x.run(5);
		expect(take()).toEqual([['x:a', 0.2, 'start']]);
		at(0, 'x:a', 0.4); x.run(3); x.fire(1, 'select'); x.fire(1, 'selectend'); x.run(2);
		expect(take()).toEqual([['x:a', 0.4, 'move']]);
		x.fire(0, 'select'); x.fire(0, 'selectend'); x.run();
		expect(take()).toEqual([['x:a', 0.4, 'end']]);
		x.fire(1, 'selectstart'); x.fire(1, 'select'); x.fire(1, 'selectend');
		expect(take()).toEqual([['x:b', 0.9, 'start'], ['x:b', 0.9, 'end']]);
		x.session.end();
	});
	test('拖到一半手柄没了 / 系统菜单盖上来:当场作废,不留着半截', async ()=>{
		const { x, take } = await setup();
		aimAt(x, 0, x.probe.panelPoint('x:a', 0.2));
		x.fire(0, 'selectstart'); x.renderer.controllers[0].dispatchEvent({ type: 'disconnected', data: x.sources[0] });
		expect(take().map((v)=>v[2])).toEqual(['start', 'cancel']);
		x.renderer.controllers[0].dispatchEvent({ type: 'connected', data: x.sources[0] }); x.fire(0, 'select'); x.fire(0, 'selectend');
		expect(take()).toEqual([]);
		x.fire(0, 'selectstart'); x.session.visibilityState = 'visible-blurred'; x.session.fire('visibilitychange', {}); x.run(2);
		expect(take().map((v)=>v[2])).toEqual(['start', 'cancel']);
		x.session.end();
	});
	test('另一只手正捏着天上的东西:一拖杆它就作废,松手也不当点选', async ()=>{
		const order = [], hold = { move: jest.fn(), up: jest.fn(()=>{ order.push(take().length); return true; }) }, { x, take } = await setup({ skyDown: ()=>hold });
		aimAt(x, 0, x.probe.panelPoint('x:a', 0.2));
		x.adapter.pick.mockReturnValue({ key: 'b:Sun' });
		aimAt(x, 1, { x: 0, y: 60, z: -5 });
		x.fire(1, 'selectstart'); x.run(); expect(hold.up).not.toHaveBeenCalled();
		x.fire(0, 'selectstart'); x.run();
		expect(order).toEqual([0]);      // 先放开那一捏,杆才起头:时刻空出来了才拖得动
		expect(hold.up.mock.calls).toEqual([[true]]); expect(take().map((v)=>v[2])).toEqual(['start']);
		x.fire(1, 'select'); x.fire(1, 'selectend');
		expect(x.services.ins.selected).toBeNull(); expect(hold.up).toHaveBeenCalledTimes(1);
		x.session.end();
	});
});

describe('信息卡长短变了', ()=>{
	const setup = async ()=>{
		let rows = 4;
		const x = await open({ detail: (t)=>({ kicker: '', title: t.key, rows: Array.from({ length: rows }, (_, i)=>[`第 ${i} 行`, '30°']) }) });
		x.services.show({ key: 's:1' });
		x.run(2);
		const card = x.services.overlay.children.find((m)=>m.renderOrder === 9999.5 && m.geometry.parameters.width === CARD_M.width);
		const top = ()=>new THREE.Vector3(0, CARD_M.height / 2, 0).applyMatrix4(card.matrixWorld);
		const drawn = ()=>card.scale.y / (card.scale.x * card.material.map.repeat.y);      // 1 = 字没被压扁拉长
		return { x, card, top, drawn, rows: (n)=>{ rows = n; x.run(40); } };
	};
	test('手指着卡片时内容变长变短:字不压扁,上沿不动,按钮还在射线下', async ()=>{
		const w = await setup();
		aimAt(w.x, 0, w.x.probe.cardPoint('card:lock'));
		w.x.run(2);
		const top = w.top();
		const lock = w.x.probe.cardPoint('card:lock');
		const pos = w.card.position.clone();
		[9, 14, 3, 11].forEach((n)=>{
			w.rows(n);
			near(w.drawn(), 1, 1e-9);
			near(w.x.probe.cardFit(), 1, 1e-9);
			near(w.top().distanceTo(top), 0, 1e-9);
			near(new THREE.Vector3().copy(w.x.probe.cardPoint('card:lock')).distanceTo(lock), 0, 1e-9);
			expect(w.x.services.ins.cardHover).toBe('card:lock');
		});
		expect(w.card.position.distanceTo(pos)).toBeGreaterThan(0.01);
		w.x.session.end();
	});
	test('星在头顶附近、在脚下深处:卡片对着看星的人是正的,不歪', async ()=>{
		for(const y of [0.2, 6, -6, 40, -40]){
			const w = await setup(), { x, card } = w, at = { x: 0.6, y: 1.6 + y, z: -0.8 };      // eslint-disable-line no-await-in-loop
			x.adapter.position = ()=>at;
			x.run(3);
			const eye = new THREE.Vector3().copy(x.pose.head), to = new THREE.Vector3().copy(at).sub(eye).normalize(), right = new THREE.Vector3().crossVectors(to, new THREE.Vector3(0, 1, 0)).normalize();
			const side = new THREE.Vector3(1, 0, 0).applyQuaternion(card.quaternion), up = new THREE.Vector3(0, 1, 0).applyQuaternion(card.quaternion);
			expect([y, side.dot(right) > 0.8, Math.abs(up.dot(right)) < 0.2]).toEqual([y, true, true]);
			x.session.end();
		}
	});
	test('手没指着:照旧整张重摆,字也不变形', async ()=>{
		const w = await setup();
		[9, 3, 14].forEach((n)=>{ w.rows(n); near(w.drawn(), 1, 1e-9); });
		w.x.session.end();
	});
});

describe('一帧里先画谁', ()=>{
	const order = (x)=>{ x.renderer.calls.length = 0; x.run(); return x.renderer.calls.map((c)=>(c.clearDepth ? '清深度' : (c.scene === x.target.scene ? '天空' : (c.scene === x.services.overlay ? '手与面板' : '垫底')))); };
	test('手与面板画之前清一次深度:头显上 three 会在两遍之间把深度扔掉,不能指望上一遍的', async ()=>{
		const x = await open();
		expect(order(x)).toEqual(['天空', '清深度', '手与面板']);
		expect(x.renderer.autoClear).toBe(true);
		x.session.end();
	});
	test('看得见房间的会话:垫了一层黑再画天空,天空之前也清一次;颜色不清', async ()=>{
		const x = await open({ session: fakeSession({ environmentBlendMode: 'alpha-blend' }) });
		expect(order(x)).toEqual(['垫底', '清深度', '天空', '清深度', '手与面板']);
		expect(x.renderer.calls.filter((c)=>c.scene).map((c)=>c.autoClear)).toEqual([true, false, false]);
		x.session.end();
	});
});

describe('模块的钩子', ()=>{
	test('一帧里的次序:走时刻 → 摆位 → 摆好以后 → 画之前;交的是同一个对象', async ()=>{
		const log = [];
		const seen = new Set();
		const x = await open({ target: {
			place: ()=>log.push('place'),
			beforeFrame: (c)=>{ seen.add(c); log.push('before'); },
			afterPlace: (c)=>{ seen.add(c); log.push(`after ${c.view} ${c.mode} ${c.lens}`); },
			beforeRender: (p)=>log.push(p.pass),
		} });
		log.length = 0;
		x.run();
		expect(log).toEqual(['before', 'place', 'after ground ground 1', 'eyes']);
		expect(seen.size).toBe(1);
		const c = [...seen][0];
		near(c.real, 1 / 72, 1e-6);
		near(c.head.y, 1.6);
		near(c.gaze.z, -1);
		near(c.headUp.y, 1);
		x.session.end();
	});
	test('钩子抛错:只记一次,帧照走', async ()=>{
		const log = jest.spyOn(console, 'error').mockImplementation(noop);
		const x = await open({ target: { afterPlace: ()=>{ throw new Error('坏了'); } } });
		expect(()=>x.run(20)).not.toThrow();
		expect(log).toHaveBeenCalledTimes(1);
		log.mockRestore();
		x.session.end();
	});
	test('摇杆上下模块先要;它不要的才归放大镜', async ()=>{
		const stickHook = jest.fn(()=>true);
		const x = await open({ target: { stick: stickHook } });
		x.session.inputSources = stick([0, -1]);
		x.run(20);
		expect(stickHook).toHaveBeenCalled();
		expect(stickHook.mock.calls[0][0]).toMatchObject({ x: 0, dt: expect.any(Number) });
		expect(x.probe.read().lens).toBe(1);
		stickHook.mockReturnValue(false);
		x.run(20);
		expect(x.probe.read().lens).toBeGreaterThan(1.2);
		x.session.end();
	});
	// 拇指微手势:手的手柄上 5–9 号键(左右前后划、点一下)
	const thumb = async (target)=>{
		const x = await open({ target });
		const hand = { hand: new Map(), handedness: 'right', profiles: ['oculus-hand'], gamepad: { axes: [], buttons: Array.from({ length: 10 }, ()=>({ pressed: false })) } };
		x.session.inputSources = [hand];
		x.run(3);
		const press = (i)=>{ hand.gamepad.buttons[i].pressed = true; x.run(); hand.gamepad.buttons[i].pressed = false; x.run(3); };
		return { x, press };
	};
	test('拇指点一下:模块要了就不换视角;不要才换', async ()=>{
		const tap = jest.fn(()=>true);
		const { x, press } = await thumb({ tap });
		press(9);
		x.run(40);      // 等过双击窗口
		expect(tap).toHaveBeenCalledTimes(1);
		expect(x.pose.view).toBe('ground');
		tap.mockReturnValue(false);
		press(9);
		x.run(40);
		expect(tap).toHaveBeenCalledTimes(2);
		expect(x.pose.view).toBe('outside');
		x.session.end();
	});
	test('拇指前后划先问模块:要了就不动放大镜;左右划模块不要,照常转一步', async ()=>{
		const micro = jest.fn((e)=>e.type === 'forward');
		const { x, press } = await thumb({ micro });
		press(7);
		x.run(20);
		expect(micro.mock.calls.map((c)=>c[0].type)).toEqual(['forward']);
		expect(x.probe.read().lens).toBe(1);
		press(6);
		x.run(90);
		near(x.pose.yaw, Math.PI / 6);
		micro.mockReturnValue(false);
		press(7);
		x.run(20);
		expect(x.probe.read().lens).toBeGreaterThan(1.2);
		x.session.end();
	});
	test('一进来就盖着系统菜单:开始之后告诉模块一次,收掉再告诉一次', async ()=>{
		const calls = [];
		const x = await open({ session: fakeSession({ visibilityState: 'visible-blurred' }), target: { onStart: ()=>calls.push('start'), onAway: ()=>calls.push('away'), onBack: ()=>calls.push('back') } });
		x.run(3);
		expect(calls).toEqual(['start', 'away']);
		x.session.visibilityState = 'visible';
		x.run(2);
		expect(calls).toEqual(['start', 'away', 'back']);
		x.session.end();
	});
	test('模块半路换站法:锁定办法跟着换;原来站的那种没有了就站到里头,并告诉模块', async ()=>{
		const both = { ground: { label: ()=>'地面', mode: 'ground' }, outside: { label: ()=>'外面', mode: 'outside' } };
		let views = both;
		const onView = jest.fn();
		const x = await open({ target: { get views(){ return views; }, onView }, view: 'outside' });
		expect(x.pose.view).toBe('outside');
		x.run(5);
		expect(onView).not.toHaveBeenCalled();
		views = { inside: { label: ()=>'里头', mode: 'inside', lock: 'yaw', lens: { max: 5 } } };
		x.run(2);
		expect(onView.mock.calls).toEqual([['inside', 'outside']]);
		expect(x.pose).toMatchObject({ view: 'inside', mode: 'inside', ball: null });
		x.services.setLens(30);
		expect(x.probe.read().lens).toBe(5);
		x.session.end();
	});
	test('系统菜单盖上来:告诉模块一次、时间停住;收掉再告诉一次', async ()=>{
		const calls = [];
		const dts = [];
		const x = await open({ target: { onAway: ()=>calls.push('away'), onBack: ()=>calls.push('back'), beforeFrame: (c)=>dts.push([c.dt, c.away]) } });
		x.session.visibilityState = 'visible-blurred';
		x.session.fire('visibilitychange');
		x.run(3);
		expect(calls).toEqual(['away']);
		expect(dts[dts.length - 1]).toEqual([0, true]);
		x.session.visibilityState = 'visible';
		x.session.fire('visibilitychange');
		x.run(2);
		expect(calls).toEqual(['away', 'back']);
		expect(dts[dts.length - 1][0]).toBeGreaterThan(0);
		x.session.end();
	});
	test('开始、结束各叫一次:开始时服务都能用,结束时渲染器还在', async ()=>{
		const order = [];
		const x = await open({ target: { onStart: (s)=>order.push(typeof s.lookAt), onEnd: ()=>order.push(x0().renderer.loop === null ? 'loop off' : 'loop on') } });
		function x0(){ return x; }
		x.session.end();
		await x.done;
		expect(order).toEqual(['function', 'loop off']);
	});
	test('看房间:开场说一次,换了才再说', async ()=>{
		const room = jest.fn();
		const x = await open({ target: { room } });
		x.run(10);
		expect(room.mock.calls.map((c)=>c[0])).toEqual([null]);
		x.session.end();
	});
	test('面板:模块自己的开关、几页、「宇宙」、名牌大小都并进来,点了交给它', async ()=>{
		const act = jest.fn();
		const shown = jest.fn(), fresh = jest.fn();
		const x = await open({ target: { panel: {
			toggles: ()=>[{ id: 'local:air', label: '环境声', on: true }],
			labels: ()=>[{ id: 'label:m', label: '标准', active: true }],
			space: ()=>({ models: [{ id: 'orrery:all', label: '太阳系' }], note: '说明' }),
			pages: (tab)=>({ find: tab === 'find' ? { cats: [{ id: 'findcat:stars', label: '亮星' }], items: [], note: '' } : { cats: [{ id: 'findcat:stars', label: '亮星' }], items: [] } }),
			session: ()=>null, shown, fresh,
			owns: (id)=>/^(local:air|label:|orrery:|findcat:)/.test(id), act,
		} } });
		x.services.openPanel(true);
		x.run();
		const go = (id)=>{ press(x, id); x.run(2); };
		go('label:m');
		go('tab:space');
		expect(shown.mock.calls.map((c)=>c[0])).toEqual(['home', 'text', 'space']); expect(fresh).toHaveBeenCalledTimes(1);      // 打开就停在的那一页也算;「显示」里只有这一小页。回首页时叫模块把小页收起
		expect(x.probe.panel().notes).toEqual(['说明']);
		go('orrery:all');
		go('local:air');
		expect(act.mock.calls.map((c)=>c[0])).toEqual(['label:m', 'orrery:all', 'local:air']);
		x.session.end();
	});
	test('探针:模块的读数并进来;板上每颗按钮的位置点得中它自己', async ()=>{
		const x = await open({ target: { probe: { read: ()=>({ clock: '21:00', view2: 1 }), trace: ()=>7 } } });
		expect(x.probe.read()).toMatchObject({ view: 'ground', clock: '21:00', view2: 1, panel: false });
		expect(x.probe.trace()).toBe(7);
		expect(x.probe.panel()).toBeNull();
		x.services.openPanel(true);
		x.run();
		expect(x.probe.panelPoint('lens:l')).toBeNull();      // 不在这一页
		tap(x, 'tab:more');
		aimAt(x, 0, x.probe.panelPoint('lens:l'));
		x.run();
		x.fire(0, 'selectstart'); x.fire(0, 'select');
		x.run();
		expect(x.probe.panel().buttons.find((b)=>b.id === 'lens:l').active).toBe(true);
		x.session.end();
	});
});

describe('菜单叫得回来', ()=>{
	const B = 5, D = Math.PI / 180;
	const tapB = (x)=>{ x.session.inputSources = stick([0, 0], [B]); x.run(2); x.session.inputSources = []; x.run(2); };
	const spot = (x)=>x.probe.panelPoint('close');
	// 板的正中在头的哪个方向(水平,度):零 = 正前方
	const off = (x)=>{ const a = x.probe.panelPoint('tab:home'), b = spot(x), h = x.head.position, f = new THREE.Vector3(0, 0, -1).applyQuaternion(x.head.quaternion), d = Math.atan2((a.x + b.x) / 2 - h.x, -((a.z + b.z) / 2 - h.z)) - Math.atan2(f.x, -f.z); return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) / D; };
	test.each([0, 25, 60, 85])('板就在面前、抬头 %s 度:按 B 是收起(抬头看星不算走开)', async (up)=>{
		const x = await open(); tapB(x); expect(x.probe.panel()).not.toBeNull();
		x.head.look(0, 1.6, 0, 0, up * D); x.run(72); expect(x.probe.panel().away).toBe(false); expect(x.probe.handlePoint()).toBeNull();
		tapB(x); expect(x.probe.panel()).toBeNull();
		x.session.end();
	});
	test('转开六十度:按 B 把板叫到眼前、还是那一页,再按一下才收起', async ()=>{
		const x = await open(); tapB(x); tap(x, 'tab:more'); x.run(2);
		x.head.look(0, 1.6, 0, 60 * D); x.run(3); expect(x.probe.panel().away).toBe(true); expect(off(x)).toBeGreaterThan(40);
		const was = spot(x); x.run(60); expect(spot(x)).toEqual(was);      // 人不叫,板不自己动
		tapB(x); expect(x.probe.panel()).toMatchObject({ away: false, tab: 'more' }); expect(off(x)).toBeLessThan(12);
		tapB(x); expect(x.probe.panel()).toBeNull();
		x.session.end();
	});
	test('板落在身后、走远了:过半秒露出「菜单」把手,点它板就回到眼前;没走开时把手收着', async ()=>{
		for(const go of [(x)=>x.head.look(0, 1.6, 0, 90 * D), (x)=>x.head.look(0, 1.6, 2.5)]){      // eslint-disable-line no-restricted-syntax
			const x = await open(); tapB(x); x.run(72); expect(x.probe.handlePoint()).toBeNull();      // eslint-disable-line no-await-in-loop
			go(x); x.run(20); expect(x.probe.handlePoint()).toBeNull(); x.run(40);
			const at = x.probe.handlePoint(); expect(at).not.toBeNull();
			x.head.look(x.head.position.x, 1.6, x.head.position.z, Math.atan2(-(at.x - x.head.position.x), -(at.z - x.head.position.z)), Math.atan2(at.y - 1.6, Math.hypot(at.x - x.head.position.x, at.z - x.head.position.z))); x.run(2);
			x.renderer.controllers[0].position.set(x.head.position.x, 1.3, x.head.position.z);      // 手跟着人走
			aimAt(x, 0, at); x.run(); x.fire(0, 'selectstart'); x.fire(0, 'select'); x.fire(0, 'selectend'); x.run(2);
			expect(x.probe.panel()).toMatchObject({ away: false }); expect(off(x)).toBeLessThan(12); expect(x.probe.handlePoint()).toBeNull();
			x.session.end();
		}
	});
	test('捏下就亮、当场就办,只办一回:松手、被打断、手柄断开都不再办', async ()=>{
		const act = jest.fn(), x = await open({ panel: { getState: ()=>({ module: 'planetarium', title: 't', modules: [{ id: 'module:a', label: 'a' }] }), act } });
		x.services.openPanel(true); x.run(2);
		const aim = ()=>{ aimAt(x, 0, x.probe.panelPoint('module:a')); x.run(); }, lit = ()=>x.probe.panel().lit;
		aim(); x.fire(0, 'selectstart'); expect([lit(), act.mock.calls.length]).toEqual(['module:a', 1]); x.run(100); expect(lit()).toBeNull();
		x.fire(0, 'select'); x.fire(0, 'selectend'); expect(act.mock.calls.length).toBe(1);
		x.fire(0, 'selectstart'); x.renderer.controllers[0].dispatchEvent({ type: 'disconnected', data: x.sources[0] }); expect(act.mock.calls.length).toBe(2);
		x.renderer.controllers[0].dispatchEvent({ type: 'connected', data: x.sources[0] });
		aim(); x.fire(0, 'selectstart'); x.fire(0, 'select'); x.fire(0, 'selectend'); expect(act.mock.calls).toEqual([['module:a'], ['module:a'], ['module:a']]);
		x.session.end();
	});
	test('天在走、菜单开着:一秒至多重画两回;按下、换页当场就画', async ()=>{
		let n = 0;
		const x = await open({ panel: { getState: ()=>{ n += 1; return { module: 'planetarium', title: 't', time: { current: `2026-12-22 20:${n}`, steps: [], own: true }, modules: [] }; }, act: noop }, target: { panel: { owns: ()=>false, act: noop, pages: ()=>({ run: { on: true, text: '每秒走 10 分钟' } }) } } });
		x.services.openPanel(true); x.run(72); const was = x.probe.panel().draws; x.run(72 * 5); const more = x.probe.panel().draws - was;
		expect(more).toBeGreaterThan(5); expect(more).toBeLessThanOrEqual(11);
		const before = x.probe.panel().draws; tap(x, 'tab:time'); x.run(1); expect(x.probe.panel().draws).toBeGreaterThan(before);
		x.session.end();
	});
});

describe('视角与摆位的算法', ()=>{
	test('没给的补齐缺省;换到另一种;放大到贴脸为止', ()=>{
		const v = resolveViews({ ground: { mode: 'ground' }, outside: { mode: 'outside', lens: { max: 3 } } });
		expect(v.ground.lens).toMatchObject({ max: 30, stickRate: 2, followLocked: true });
		expect(v.outside.lens).toBeNull();
		expect(otherView(v, 'ground')).toBe('outside');
		expect(otherView(v, 'outside')).toBe('ground');
		expect(outsideRadius(v.outside, 9, 1)).toBeCloseTo(0.7, 9);
		expect(outsideRadius(v.outside, 0.01, 1)).toBeCloseTo(0.25, 9);
		const ball = resolveViews();
		expect(Object.keys(ball)).toEqual(['inside', 'orb']);
		expect(ball.inside.lens.max).toBe(8);
	});
	test('绕着头转:转一圈回到原处;朝向量得出、歪着也量得出', ()=>{
		const o = { x: 1, z: 2 };
		for(let i = 0; i < 12; i += 1){ pivotOrigin(o, { x: 0.3, z: -0.4 }, Math.PI / 6); }
		near(o.x, 1); near(o.z, 2);
		near(headingOf(qyaw(1.2)), 1.2);
		const tilt = { x: Math.sin(0.1), y: 0, z: 0, w: Math.cos(0.1) };
		near(headingOf(qmul(qyaw(0.7), tilt)), 0.7, 1e-6);
	});
	test('两眼视锥左右不一样宽:取最宽的那边算视场;还读不到就不动', ()=>{
		const out = { width: 5, height: 5, pxPerRad: 1, fovDeg: 100 };
		expect(readEyes(null, out)).toBe(false);
		expect(readEyes({ cameras: [] }, out)).toBe(false);
		expect(out.width).toBe(5);
		const m = new THREE.Matrix4().makePerspective(-1.4, 1, 1, -1.2, 1, 100);
		readEyes({ cameras: [{ viewport: { z: 1680, w: 1760 }, projectionMatrix: m }] }, out);
		near(out.fovDeg, 2 * Math.atan(Math.hypot(1.4, 1.2)) * 180 / Math.PI + 6, 1e-4);
		near(out.pxPerRad, 880 * m.elements[5], 1e-9);
	});
	test('面板最高的那页放得进画布', ()=>{
		const lay = layoutPanel({ title: 't', view: [{ id: 'view:ground', label: '站在地面' }] });
		expect(lay.height).toBeLessThanOrEqual(PANEL_H);
		expect(PANEL_W).toBe(1600);
	});
});
