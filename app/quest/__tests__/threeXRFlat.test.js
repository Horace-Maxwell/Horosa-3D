// 会话里开着平面盘时,手与手柄各归谁管;以及捏下就办里容易出岔子的几处:卡片挡在手与星之间、先点开再看出是要缩放、扣着扳机往回拉摇杆。
import * as THREE from 'three';
import { setLang } from '../questI18n';
import { aimRay, fakeCtx, stick } from './helpers/xrRoom';
import { openSky } from './helpers/skySession';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
// 总控换成记账的:叫了什么、眼下演到哪一步由测试说
const mockStage = { made: null };
jest.mock('../xr/flat/stage', ()=>({ createFlat: (o)=>{
	const T = jest.requireMock('three'), bar = { mesh: null }, s = {
		o, calls: [], on: false, landed: false, kind: null, phase: 'off', bar: null, board: ()=>(s.on ? { P: { x: 0, y: 1.5, z: -1.2 }, out: { x: 0, y: 0, z: 1 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, width: 1 } : null),
		step: (x)=>{ s.last = x; }, open: (k)=>{ s.on = true; s.landed = true; s.kind = k; s.calls.push(`open:${k}`); return ''; }, back: ()=>{ s.on = false; s.landed = false; s.calls.push('back'); }, skip: ()=>(s.landed ? false : (s.calls.push('skip'), true)),
		zoom: (k)=>s.calls.push(k > 1 ? 'zoom+' : 'zoom-'), press: ()=>{ s.calls.push('press'); return 'flat:back'; }, hoverBar: (uv)=>{ s.hovered = uv; return false; }, spot: ()=>null, recenter: ()=>s.calls.push('recenter'), warm: ()=>{}, probe: ()=>({ phase: s.phase }), dispose: ()=>s.calls.push('dispose'),
		wrap: (a)=>Object.assign(Object.create(a), { pick: (r, w)=>(s.on ? s.under || null : a.pick(r, w)), label: ()=>({ title: '盘上的' }), detail: ()=>({ title: '盘上的', rows: [] }), position: (t)=>(t.flat ? { x: 0, y: 1.5, z: -1.2 } : a.position(t)) }),
		showBar(){ const m = new T.Mesh(new T.PlaneGeometry(0.93, 0.12), new T.MeshBasicMaterial()); m.position.set(0, 0.9, -1.2); m.userData.flat = true; o.overlay.add(m); m.updateMatrixWorld(true); s.bar = m; bar.mesh = m; },
	};
	mockStage.made = s; return s;
} }));

let real;
beforeAll(()=>{ setLang('zh'); real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = fakeCtx; });
afterAll(()=>{ HTMLCanvasElement.prototype.getContext = real; });
beforeEach(()=>{ window.__horosaXRProbe = {}; mockStage.made = null; });
afterEach(()=>{ delete window.__horosaXRProbe; });
const wait = ()=>new Promise((r)=>setTimeout(r, 0));
const aimAt = (x, i, p)=>aimRay(x.renderer.controllers[i], p), sky = { x: 40, y: 60, z: -70 }, STAR = { key: 's:1' };
const flatOf = async (more = {})=>{
	const x = await openSky({ target: { flat: { home: ()=>'回到星空' }, ...more } });
	x.services.flat.open('astro'); await wait(); await wait(); x.run(2);
	return { x, s: mockStage.made };
};

describe('开着平面盘', ()=>{
	test('开之前先松开锁定、收起镜子;门在、会话结束时收掉', async ()=>{
		const x = await openSky({ target: { flat: { home: ()=>'' } } });
		x.adapter.pick.mockReturnValue(STAR); x.services.show(STAR); x.services.ins.toggleLock(); x.services.setLens(4); x.run(3); expect(x.probe.read().lens).toBeGreaterThan(1);
		x.services.flat.open('astro'); await wait(); await wait(); x.run(); expect([x.probe.read().locked, x.probe.read().lens, mockStage.made.calls[0]]).toEqual([false, 1, 'open:astro']);
		x.session.end(); await x.done; expect(mockStage.made.calls).toContain('dispose');
	});
	test('没有给天空来源的模块:没有这扇门', async ()=>{ const x = await openSky(); expect(x.services.flat).toBe(null); x.session.end(); });
	test('摇杆左右不转身、前后是放大缩小;A 键回去,不换站法;握把不摘星', async ()=>{
		const { x, s } = await flatOf(), yaw = x.pose.yaw;
		x.session.inputSources = stick([1, 0]); x.run(3); expect(x.pose.yaw).toBe(yaw);
		x.session.inputSources = stick([0, -1]); x.run(2); expect(s.calls).toContain('zoom+'); x.session.inputSources = stick([0, 1]); x.run(2); expect(s.calls).toContain('zoom-'); expect(x.probe.read().lens).toBe(1);
		x.adapter.pick.mockReturnValue(STAR); x.sources[0].gamepad = { axes: [0, 0, 0, 0], buttons: [{}, { pressed: false }] }; x.run(2); x.sources[0].gamepad.buttons[1].pressed = true; x.run(2); expect(x.probe.read().held).toBe(null);
		x.session.inputSources = stick([0, 0], [4]); x.run(2); expect(s.calls).toContain('back'); expect(x.pose.view).toBe('ground');
		x.session.inputSources = []; x.run(); x.session.inputSources = stick([0, 0], [4]); x.run(2); expect(x.pose.view).toBe('outside');      // 回来以后 A 键照旧
		x.session.end();
	});
	test('按在天上:不交给模块(拖太阳、描星宿);盘上的星一按就开卡;正演着 = 直接到头', async ()=>{
		const skyDown = jest.fn(()=>null), { x, s } = await flatOf({ skyDown });
		s.under = { key: 'f:astro:Sun', id: 'Sun', kind: 'astro', flat: true, lockable: false }; aimAt(x, 0, sky); x.run(12); x.fire(0, 'selectstart'); expect(x.probe.read().selected).toBe('f:astro:Sun'); x.fire(0, 'select'); x.fire(0, 'selectend'); expect(x.probe.read().selected).toBe('f:astro:Sun');
		s.under = null; x.run(12); aimAt(x, 0, { x: -40, y: 60, z: -70 }); x.run(12); x.fire(0, 'selectstart'); x.fire(0, 'select'); expect(x.probe.read().selected).toBe(null);      // 点空处收起
		s.landed = false; x.fire(0, 'selectstart'); x.fire(0, 'select'); expect(s.calls.filter((k)=>k === 'skip').length).toBe(1);
		expect(skyDown).not.toHaveBeenCalled(); x.session.end();
	});
	test('按钮带:指着就亮,一按就办、只办一回;板在它前头时先算板', async ()=>{
		const { x, s } = await flatOf(); s.showBar(); aimAt(x, 0, { x: 0.1, y: 0.9, z: -1.2 }); x.run(2); expect(s.hovered.u).toBeCloseTo(0.6, 1);
		x.fire(0, 'selectstart'); x.fire(0, 'select'); x.fire(0, 'selectend'); expect(s.calls.filter((k)=>k === 'press').length).toBe(1);
		aimAt(x, 0, sky); x.run(2); expect(s.hovered).toBe(null); x.session.end();
	});
	test('看着盘换成手柄 / 手:操作提示不弹出来压住按钮,回到天空再放;「更多」里点「怎么操作」从头放一遍', async ()=>{
		const { x, s } = await flatOf(); expect(x.services.hintUp()).toBe(false);
		x.session.inputSources = [{ handedness: 'right', hand: new Map(), targetRayMode: 'tracked-pointer' }]; x.session.fire('inputsourceschange', { added: [], removed: [] }); x.run(20); expect(x.services.hintUp()).toBe(false);
		s.on = false; s.landed = false; x.run(2); expect(x.services.hintUp()).toBe(true); expect(x.probe.read().hintPage).toBe(0);
		x.services.openPanel(true); x.run(2); expect(x.services.hintUp()).toBe(false); aimAt(x, 0, x.probe.panelPoint('tab:more')); x.run(); x.fire(0, 'selectstart'); x.fire(0, 'select'); x.run(2);
		aimAt(x, 0, x.probe.panelPoint('local:help')); x.run(); x.fire(0, 'selectstart'); x.fire(0, 'select'); x.run(2); expect([x.probe.read().panel, x.services.hintUp()]).toEqual([false, true]); x.session.end();
	});
	test('重新居中告诉它;菜单开着说一声(盘让暗)', async ()=>{
		const { x, s } = await flatOf(); expect(s.last.busy).toBe(false); x.services.openPanel(true); x.run(); expect(s.last.busy).toBe(true); x.session.end();
	});
});

describe('捏下就办', ()=>{
	// 卡片正好摆在手与星之间
	const between = async ()=>{
		const x = await openSky({ detail: (t)=>({ kicker: '', title: t.key, rows: [['高度', '30°'], ['方位', '120°']] }) });
		aimAt(x, 0, x.starAt()); x.run(3); x.adapter.pick.mockReturnValue(STAR); x.run(14); x.fire(0, 'selectstart'); x.fire(0, 'select'); x.fire(0, 'selectend'); x.run(4); expect(x.probe.read().selected).toBe('s:1');
		const mid = x.probe.cardPoint('card:close'); expect(mid).toBeTruthy(); return x;
	};
	test('手的射线穿过自己那张卡、正对着选中的星:算指着星,卡片换到另一边', async ()=>{
		const x = await between(), c = x.renderer.controllers[0], star = x.starAt(), card = x.probe.cardPoint('card:close');
		// 把手挪到「卡片上一点」与星的连线的这一头
		const d = new THREE.Vector3(star.x - card.x, star.y - card.y, star.z - card.z).normalize(); c.position.set(card.x - d.x * 0.5, card.y - d.y * 0.5, card.z - d.z * 0.5); aimAt(x, 0, star);
		const yaw = x.probe.cardAt().yaw; x.run(1); expect(x.probe.onCard()).toBe(false); x.run(30);
		expect(Math.abs(x.probe.cardAt().yaw - yaw)).toBeGreaterThan(5); expect(x.probe.read().selected).toBe('s:1'); x.session.end();
	});
	test('射线偏开选中的星、落在卡片的按钮上:还是按钮', async ()=>{
		const x = await between(), p = x.probe.cardPoint('card:close'); aimAt(x, 0, p); x.run(2); expect(x.probe.onCard()).toBe(true); x.fire(0, 'selectstart'); expect(x.probe.read().selected).toBe(null); x.session.end();
	});
	test('扣着扳机指着星、把摇杆往回拉:摘到手上;那一推不拿来缩放;回中以后才又算数', async ()=>{
		const x = await openSky(), pad = { axes: [0, 0, 0, 0], buttons: [{ pressed: true }, { pressed: false }] }; aimAt(x, 0, x.starAt()); x.adapter.pick.mockReturnValue(STAR); x.sources[0].gamepad = pad; x.session.inputSources = [x.sources[0]]; x.run(14);
		x.fire(0, 'selectstart'); x.run(2); pad.axes = [0, 0, 0, 1]; x.run(6); expect(x.probe.read().held).toBe('s:1'); expect(x.probe.read().lens).toBe(1);
		x.fire(0, 'selectend'); x.run(2); expect(x.probe.read().held).toBe('s:1'); x.session.end();
	});
});
