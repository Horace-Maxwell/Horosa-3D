// 两只手(或手柄)真动作一遍:独立审查重现出来的那些毛病,一条一个 —— 摘过星再化盘、攥拳之后两手缩放、攥着拳换手柄、
// 两只手指着同一颗、连捏两下的第二下是在拽、慢慢攥拳、手快的点选、看完就放下手、「菜单」不压在卡片底下、握把键穿过卡片。
import * as THREE from 'three';
import { setLang } from '../questI18n';
import { fakeCtx } from './helpers/xrRoom';
import { deg, lab, useClock } from './helpers/handLab';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
const mockStage = { made: null };
jest.mock('../xr/flat/stage', ()=>({ createFlat: ()=>{
	const s = {
		on: false, landed: false, kind: null, bar: null, under: null, board: ()=>(s.on ? { P: { x: 0, y: 1.5, z: -1.2 }, out: { x: 0, y: 0, z: 1 }, right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, width: 1 } : null),
		step(){}, open: (k)=>{ s.on = true; s.landed = true; s.kind = k; return ''; }, back(){ s.on = false; s.landed = false; }, skip: ()=>false, zoom(){}, press: ()=>null, hoverBar: ()=>false, spot: ()=>null, recenter(){}, warm(){}, probe: ()=>({}), dispose(){},
		wrap: (a)=>Object.assign(Object.create(a), { pick: (r, w)=>(s.on ? s.under : a.pick(r, w)), label: ()=>({ title: 'x' }), detail: ()=>({ title: '盘上的', rows: [] }), position: (t)=>(t.flat ? { x: 0, y: 1.5, z: -1.2 } : a.position(t)) }),
	};
	mockStage.made = s; return s;
} }));

let real, clock;
beforeAll(()=>{ setLang('zh'); real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = fakeCtx; clock = useClock(); });
afterAll(()=>{ HTMLCanvasElement.prototype.getContext = real; clock.mockRestore(); });
afterEach(()=>{ delete window.__horosaXRProbe; });

const TWO = { A: deg(5, 25), B: deg(-14, 25) }, wait = ()=>new Promise((r)=>setTimeout(r, 0));
const sel = (x)=>x.read().selected;
const tap = (x, h, n = 10)=>{ x.down(h); x.run(n); x.up(h); x.run(3); };
const pull = (x, h, m = 0.12, n = 14)=>{ const from = h.pos.clone(), d = x.head.position.clone().add(new THREE.Vector3(0, -0.35, 0)).sub(from).normalize(); x.run(n, (k)=>h.pos.copy(from).addScaledVector(d, m * (k + 1) / n)); return d; };
// 两手一起捏住、拉开:回放大了多少倍、有没有误开卡片
const spread = (x)=>{
	const [h, l] = x.hands; h.pos.set(0.12, 1.35, -0.4); l.pos.set(-0.12, 1.35, -0.4); x.point(h, 'A'); x.point(l, 'B'); x.run(20); x.down(h); x.down(l); x.run(20, ()=>{ h.pos.x += 0.006; l.pos.x -= 0.006; });
	const out = [x.read().lens > 1.5, sel(x)]; x.up(h); x.up(l); x.run(5); x.svc.setLens(1); x.svc.close(); x.run(40); return out;
};
const sweep = (x, h)=>{ const a = x.yaw(), p = h.pos.x; x.run(30, (i)=>{ h.pos.x = p + 0.2 * (i + 1) / 30; }); x.run(20); const b = x.yaw(); h.pos.x = p; return Math.abs(b - a); };

describe('掌心朝着脸 = 系统菜单的手势(VRC.Quest.Input.8),应用一概不接', ()=>{
	test('掌心朝着脸捏住:不点星、不按菜单、不放大;手背朝着脸照常', async ()=>{
		const x = await lab({ stars: TWO }), [h, l] = x.hands;
		h.palm = 1; x.point(h, 'A'); x.run(20); x.down(h); x.run(40); x.up(h); x.run(10); expect(sel(x)).toBe(null);
		x.down(h); x.run(2); x.up(h); x.run(10); expect(sel(x)).toBe(null);      // 快快一捏也一样
		// 一只手朝着脸捏、另一只照常捏着拉开:不算两手缩放
		h.pos.set(0.12, 1.35, -0.4); l.pos.set(-0.12, 1.35, -0.4); x.point(l, deg(-60, 40)); x.run(10); x.down(h); x.down(l); x.run(20, ()=>{ h.pos.x += 0.006; l.pos.x -= 0.006; }); expect(x.read().lens).toBe(1); x.up(h); x.up(l); x.run(5);
		h.palm = -1; h.pos.set(0.2, 1.3, -0.35); x.point(h, 'A'); x.run(20); tap(x, h, 20); x.run(5); expect(sel(x)).toBe('A');
		h.palm = 0; x.svc.close(); x.run(5); x.point(h, 'B'); x.run(20); tap(x, h, 20); expect(sel(x)).toBe('B');
	});
	test('掌心朝着脸时手跟丢一帧、刚从手柄换回来就捏着:照样不接;躺在地上看天,正对着真的脸也算', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; h.palm = 1; x.point(h, 'A'); x.run(20);
		h.lost = true; x.run(1); h.lost = false; x.down(h); x.run(20); x.up(h); x.run(10); expect(sel(x)).toBe(null);
		x.unplug(h); x.run(5); const { joints } = x.r.xr.getHand(h.i); Object.keys(joints).forEach((n)=>{ joints[n].visible = false; }); x.plug(h, true); x.down(h); x.run(20); x.up(h); x.run(10); expect(sel(x)).toBe(null);      // 冒出来的同一帧就捏着:手指还没更新过
		x.head.look(0, 0.22, 0); h.pos.set(0.1, 0.2, -0.35); x.run(30); x.point(h, 'A'); x.run(10); x.down(h); x.run(20); x.up(h); x.run(10); expect(sel(x)).toBe(null);
		h.palm = -1; x.run(20); tap(x, h, 20); x.run(5); expect(sel(x)).toBe('A');
	});
	test('掌心朝着脸攥拳:天不转;正转着时把掌心翻过来,当场停住', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.point(h, deg(60, 60));
		h.palm = 1; h.shape = 'fist'; x.run(20); expect(sweep(x, h)).toBe(0);
		h.palm = -1; x.run(20); expect(sweep(x, h)).toBeGreaterThan(5);
		h.palm = 1; x.run(3); expect(sweep(x, h)).toBe(0);
	});
	test('朝脸以前就捏住的照算:往怀里拽时掌心转过来,星照样到手上', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.point(h, 'A'); x.run(20); h.shape = 'pinch'; x.down(h); x.run(2);
		const from = h.pos.clone(), d = x.head.position.clone().add(new THREE.Vector3(0, -0.35, 0)).sub(from).normalize();
		x.run(14, (k)=>{ if(k === 5){ h.palm = 1; } h.pos.copy(from).addScaledVector(d, 0.12 * (k + 1) / 14); }); expect(x.read().held.length).toBe(1);
	});
});

describe('摘星与别的动作前后脚', ()=>{
	test.each([[true, '空手'], [false, '手柄']])('摘过星、放回,再化成平面盘:同一只手点盘上的星照样开卡(%s %s)', async (bare)=>{
		const x = await lab({ stars: TWO, bare, target: { flat: { home: ()=>'' } } }), [h] = x.hands;
		x.point(h, 'A'); x.run(20); x.down(h); x.run(3); pull(x, h); expect(x.read().held).toBe('A'); x.up(h); x.run(10);
		h.aim.set(30, 60, 5); x.run(40); x.down(h); x.run(2); x.up(h); x.run(40); expect(x.read().held).toBe(null); x.svc.close();
		x.svc.flat.open('astro'); await wait(); await wait(); x.run(3);
		mockStage.made.under = { key: 'f:astro:Sun', id: 'Sun', kind: 'astro', flat: true, lockable: false }; h.aim.set(0, 1.5, -1.2); x.run(60); tap(x, h); expect(sel(x)).toBe('f:astro:Sun');
		x.session.end();
	});
	test('快快一拽(松手那一刻才成)再抛回去:接着两手拉开,头一回就放大', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; h.pos.set(0.12, 1.35, -0.5); x.point(h, 'A'); x.run(20); x.down(h); x.run(4);
		const d = pull(x, h, 0.045, 4); x.up(h); x.run(30); expect(x.read().held).toBe('A');
		const p = h.pos.clone(); x.run(10, (k)=>h.pos.copy(p).addScaledVector(d, -0.25 * (k + 1) / 10)); x.run(60); expect(x.read().held).toBe(null); x.svc.close(); expect(spread(x)).toEqual([true, null]);
		x.session.end();
	});
	test('刚捏过它看卡片,半秒内再捏住往回拽:星到手上,不锁定,天不转', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.point(h, 'A'); x.run(20); tap(x, h); x.run(13); const yaw = x.yaw();
		x.down(h); x.run(5); expect(x.read().locked).toBe(false); pull(x, h); x.up(h); x.run(30); expect([x.read().held, x.read().locked]).toEqual(['A', false]); expect(x.yaw()).toBeCloseTo(yaw, 3);
		x.session.end();
	});
	test('刚捏过它,再捏住短短一拽就松(松手那一刻才算摘):到手上,不锁定;没怎么拽的照旧是连捏两下', async ()=>{
		for(const [m, held, locked] of [[0.045, 'A', false], [0.06, 'A', false], [0.02, null, true]]){
			const x = await lab({ stars: TWO }), [h] = x.hands; h.pos.set(0.12, 1.35, -0.5); x.point(h, 'A'); x.run(20); tap(x, h, 8); x.run(10); x.down(h); x.run(3); pull(x, h, m, 5); x.up(h); x.run(30);      // eslint-disable-line no-await-in-loop
			expect([m, x.read().held, x.read().locked]).toEqual([m, held, locked]); x.session.end();
		}
	});
	test('头顶上的星:顺着射线笔直往下拽七厘米就到手上', async ()=>{
		const x = await lab({ stars: { Z: deg(0, 80) } }), [h] = x.hands; h.pos.set(0.12, 1.55, -0.3); x.point(h, 'Z'); x.run(20); x.down(h); x.run(3); const from = h.pos.clone(), d = x.at('Z').sub(from).normalize().negate(); x.run(14, (k)=>h.pos.copy(from).addScaledVector(d, 0.07 * (k + 1) / 14)); expect(x.read().held).toBe('Z'); x.session.end();
	});
	test('攥着天、捏着星的时候另一只手开了平面盘:都放开 —— 拳头再挪天不转,再往回拽也不摘;还亮着的说明收起', async ()=>{
		const x = await lab({ stars: TWO, target: { flat: { home: ()=>'' } } }), [h, l] = x.hands, open = async ()=>{ x.svc.flat.open('astro'); await wait(); await wait(); x.run(5); };
		x.svc.say('现在是白天', 9); h.shape = 'fist'; x.run(12); expect(x.probe.fist()).toBe('right'); await open(); expect([x.probe.fist(), x.read().banner]).toEqual([null, '']);
		const yaw = x.yaw(); expect(sweep(x, h)).toBeLessThan(0.01); expect(x.yaw()).toBeCloseTo(yaw, 6); h.shape = 'open'; x.svc.flat.back(); x.run(30);
		x.point(l, 'B'); x.run(20); x.down(l); x.run(3); await open(); pull(x, l); x.up(l); x.run(10); expect(x.read().held).toBe(null); x.session.end();
	});
	test('连捏两下(没拽没缩放):第二下松手时锁定', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.point(h, 'A'); x.run(20); tap(x, h); x.run(13); x.down(h); x.run(4); expect(x.read().locked).toBe(false); x.up(h); x.run(3); expect(x.read().locked).toBe(true); x.session.end();
	});
	test('锁着一颗时两手缩放,先捏下的那只正指着别的:选中的不换、锁不丢、天不转', async ()=>{
		const x = await lab({ stars: { A: deg(0, 20), B: deg(-25, 20) } }), [h, l] = x.hands; x.svc.show({ key: 'A' }); x.svc.ins.toggleLock(); x.run(60);
		x.head.look(0, 1.6, 0, 0.35, 0.3); x.run(60); h.pos.set(0.12, 1.35, -0.4); l.pos.set(-0.12, 1.35, -0.4); x.point(h, 'B'); l.aim.set(-60, 90, -20); x.run(20); const yaw = x.yaw();
		x.down(h); x.run(8); expect([sel(x), x.read().locked]).toEqual(['A', true]); x.down(l); x.run(60, (k)=>{ if(k < 20){ h.pos.x += 0.004; l.pos.x -= 0.004; } });
		expect([sel(x), x.read().locked, x.read().lens > 1.5]).toEqual(['A', true, true]); expect(x.yaw()).toBeCloseTo(yaw, 1); x.session.end();
	});
	test('看完就把手放下、头显晚报松手:星不会飞到手上', async ()=>{
		for(const [alt, v, late] of [[20, 0.8, 9], [20, 1.1, 13], [50, 0.5, 9], [50, 0.8, 9], [50, 1.1, 6]]){
			const x = await lab({ stars: { A: deg(8, alt) } }), [h] = x.hands; h.pos.set(0.18, alt > 30 ? 1.75 : 1.45, -0.42); x.point(h, 'A'); x.run(20); x.down(h); x.run(8);      // eslint-disable-line no-await-in-loop
			x.run(late, ()=>{ h.pos.y -= v / 72; h.pos.z += v / 72 * 0.3; h.aim.y -= 2; }); x.up(h); x.run(30, ()=>{ h.pos.y -= v / 72; }); expect([alt, v, x.read().held]).toEqual([alt, v, null]); x.session.end();
		}
	});
});

describe('攥拳', ()=>{
	test('攥拳转完天,头显没报捏合:两手拉开头一回就放大;捏空处头一回就收卡片', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands, turn = ()=>{ h.shape = 'fist'; x.run(12); expect(x.probe.fist()).toBe('right'); x.run(20, ()=>{ h.pos.x += 0.004; }); h.shape = 'open'; x.run(40); };
		turn(); expect(spread(x)).toEqual([true, null]);
		x.point(h, 'A'); x.run(20); tap(x, h); x.run(20); expect(sel(x)).toBe('A'); turn(); h.aim.set(30, 60, 5); x.run(60); tap(x, h, 8); expect(sel(x)).toBe(null); x.session.end();
	});
	test('攥着拳时换成手柄,再换回来:两只手照样攥得动天', async ()=>{
		const x = await lab({ stars: TWO }), [h, l] = x.hands; h.shape = 'fist'; x.run(12); expect(sweep(x, h)).toBeGreaterThan(6); x.unplug(h); x.run(100); x.plug(h, false); x.run(60); x.unplug(h); x.plug(h, true); h.shape = 'open'; x.run(40);
		h.shape = 'fist'; x.run(20); expect(sweep(x, h)).toBeGreaterThan(6); h.shape = 'open'; x.run(20); l.shape = 'fist'; x.run(20); expect(sweep(x, l)).toBeGreaterThan(6); x.session.end();
	});
	test('慢慢攥拳,拇指先碰着食指:点开的那张卡收回去,天跟着手', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.point(h, 'A'); x.run(20); x.down(h); x.run(6); expect(sel(x)).toBe('A'); h.shape = 'fist'; x.run(12); expect([x.probe.fist(), sel(x)]).toEqual(['right', null]); x.session.end();
	});
	test('头显在认出拳以前就报了松手:刚点开的卡片照样收回;早就开着的不动', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.point(h, 'A'); x.run(20); tap(x, h, 6); expect(sel(x)).toBe('A'); h.shape = 'fist'; x.run(12); expect([x.probe.fist(), sel(x)]).toEqual(['right', null]);
		h.shape = 'open'; x.point(h, 'A'); x.run(60); tap(x, h, 6); x.run(60); h.shape = 'fist'; x.run(12); expect([x.probe.fist(), sel(x)]).toEqual(['right', 'A']); x.session.end();
	});
	test('捏过以后手张开过,再攥拳:那张卡留着', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.point(h, 'A'); x.run(20); tap(x, h, 6); h.gap = 0.09; x.run(6); h.gap = undefined; h.shape = 'fist'; x.run(12); expect([x.probe.fist(), sel(x)]).toEqual(['right', 'A']); x.session.end();
	});
	test('松松攥着、指尖时不时挨上:转着转着不会断', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; h.curl = [0.76, 0.6, 0.6, 0.6]; h.gap = 0.035; x.run(12); expect(x.probe.fist()).toBe('right');
		const a = x.yaw(), p = h.pos.x; x.run(40, (i)=>{ h.pos.x = p + 0.2 * (i + 1) / 40; h.gap = i > 12 && i % 9 < 3 ? 0.018 : 0.035; }); expect(x.probe.fist()).toBe('right'); expect(Math.abs(x.yaw() - a)).toBeGreaterThan(7); x.session.end();
	});
	test('三指蜷着、食指弯着等一会儿再捏:是捏,不是攥拳;拽星时整只手攥紧:星照样到手上', async ()=>{
		for(const index of [0.9, 0.78, 0.7]){
			const x = await lab({ stars: TWO }), [h] = x.hands; x.point(h, 'A'); x.run(20); h.curl = [index, 0.6, 0.6, 0.6]; h.gap = 0.045; x.run(20);      // eslint-disable-line no-await-in-loop
			let down = false; for(let g = 0.045; g > 0.006; g -= 0.006){ h.gap = g; if(!down && g < 0.02){ x.down(h); down = true; } x.run(1); }
			x.run(12); expect([index, sel(x), x.probe.fist()]).toEqual([index, 'A', null]); x.up(h); x.session.end();
		}
		const x = await lab({ stars: TWO }), [h] = x.hands, yaw = x.yaw(); x.point(h, 'A'); x.run(20); h.shape = 'pinch'; x.down(h); x.run(4); pull(x, h, 0.03, 4); h.curl = [0.5, 0.5, 0.5, 0.5]; pull(x, h, 0.09, 10); x.run(6);
		expect([x.read().held, x.probe.fist()]).toEqual(['A', null]); expect(x.yaw()).toBeCloseTo(yaw, 3); x.session.end();
	});
});

describe('抓着菜单挪', ()=>{
	const board = (x)=>x.svc.overlay.children.find((m)=>m.isMesh && m.geometry.parameters && Math.abs((m.geometry.parameters.width || 0) - 1.04) < 1e-6);
	const lay = (x)=>{ const p = board(x).position; return { yaw: Math.atan2(p.x - x.head.position.x, -(p.z - x.head.position.z)) * 180 / Math.PI, far: p.distanceTo(x.head.position) }; };
	// 抓住横条,往右挪 0.5 米再松开
	const haul = (x, h, on, off, wait0 = 6)=>{ h.pos.set(0.15, 1.25, -0.35); h.aim.copy(x.probe.panelPoint('grab')); x.run(10); on(); x.run(wait0); const a = h.aim.clone(); x.run(40, (k)=>{ h.aim.set(a.x + 0.5 * (k + 1) / 40, a.y + 0.1 * (k + 1) / 40, a.z); }); x.run(20); off(); x.run(26); };
	test.each([[true, '空手捏住'], [false, '扣住扳机']])('横条抓得动:板跟着走、正对着人,松手停住;收起再打开还在那边(%s %s)', async (bare)=>{
		const x = await lab({ stars: TWO, bare }), [h] = x.hands; x.svc.openPanel(true); x.run(5); const a = lay(x), yaw = x.yaw();
		haul(x, h, ()=>x.down(h), ()=>x.up(h)); const b = lay(x); expect(b.yaw - a.yaw).toBeGreaterThan(15); expect(Math.abs(b.far - a.far)).toBeLessThan(0.3); expect([x.read().panel, x.yaw(), sel(x)]).toEqual([true, yaw, null]);
		const m = board(x), out = new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion), to = x.head.position.clone().sub(m.position).normalize(); expect(out.dot(to)).toBeGreaterThan(0.999);
		h.aim.set(-3, 3, -2); x.run(60); expect(lay(x)).toEqual(b);      // 松了手,射线再去哪儿它都不动
		x.svc.openPanel(false); x.run(5); x.svc.openPanel(true); x.run(5); expect(lay(x).yaw).toBeCloseTo(b.yaw, 1);
		x.probe.press('view:reset'); x.run(3); x.svc.openPanel(false); x.run(3); x.svc.openPanel(true); x.run(3); expect(lay(x).yaw).toBeCloseTo(a.yaw, 1); x.session.end();
	});
	test('手柄:握把键抓着板上哪儿都行(按钮上也行),不会点着它;摇杆前后只推远拉近,不转身', async ()=>{
		const x = await lab({ stars: TWO, bare: false }), [h] = x.hands; x.svc.openPanel(true); x.run(5); const a = lay(x), yaw = x.yaw(), page = x.probe.panel().tab, grip = h.src.gamepad.buttons[1];
		h.pos.set(0.15, 1.25, -0.35); h.aim.copy(x.probe.panelPoint('tab:time')); x.run(8); grip.pressed = true; x.run(4); const p = h.aim.clone(); x.run(30, (k)=>{ h.aim.set(p.x - 0.5 * (k + 1) / 30, p.y, p.z); }); x.run(20); expect(lay(x).yaw).toBeLessThan(a.yaw - 12);
		h.src.gamepad.axes = [0, 0, 0.9, -1]; x.run(30); expect(lay(x).far).toBeGreaterThan(a.far + 0.15); expect(x.yaw()).toBe(yaw); expect(x.read().lens).toBe(1);
		h.src.gamepad.axes = [0, 0, 0, 0]; grip.pressed = false; x.run(3); expect([x.probe.panel().tab, x.read().panel]).toEqual([page, true]); x.session.end();
	});
	// 独立审查提过的(12-24)
	const pads = async ()=>{ const x = await lab({ stars: TWO, bare: false }), [h] = x.hands, grip = h.src.gamepad.buttons[1]; x.svc.openPanel(true); x.run(5); h.pos.set(0.15, 1.25, -0.35); h.aim.copy(x.probe.panelPoint('grab')); x.run(8); return { x, h, hold: (on)=>{ grip.pressed = on; x.run(3); }, stick: (y, n)=>{ h.src.gamepad.axes = [0, 0, 0, y]; x.run(n); }, b: ()=>{ const k = h.src.gamepad.buttons[5]; k.pressed = true; x.run(3); k.pressed = false; x.run(40); } }; };
	test('推到最远的菜单不算「走开」:按 B 一下就收起,再按还开在那么远', async ()=>{
		const { x, hold, stick, b } = await pads(); hold(true); stick(-1, 120); stick(0, 5); hold(false); x.run(80); expect(lay(x).far).toBeGreaterThan(2.1); expect(x.probe.panel().away).toBe(false);
		b(); expect(x.read().panel).toBe(false); b(); expect(x.read().panel).toBe(true); expect(lay(x).far).toBeGreaterThan(2.1); x.session.end();
	});
	test('松开菜单时摇杆还推着:不冒放大镜;回中再推照常', async ()=>{
		for(const y of [-1, 1]){
			const { x, hold, stick } = await pads(); hold(true); stick(y, 20); hold(false); x.run(40); expect(x.read().lens).toBe(1);
			stick(0, 10); stick(y, 40); expect(x.read().lens > 1.1).toBe(y < 0); x.session.end();
		}
	});
	test('打开以后挪过身子再抓:板慢慢转正,不猛地一拧;手柄松开时不往回跳', async ()=>{
		const { x, h, hold } = await pads(), p = x.head.position, m = board(x); x.head.look(p.x + 0.3, p.y, p.z, 0); x.run(5); hold(true); const a = h.aim.clone(); let turn = 0, q = m.quaternion.clone();
		for(let k = 0; k < 40; k += 1){ h.aim.x = a.x + 0.02 * k; x.run(1); turn = Math.max(turn, q.angleTo(m.quaternion) * 180 / Math.PI); q = m.quaternion.clone(); } expect(turn).toBeLessThan(3.5);
		const at = m.position.clone(); hold(false); expect(m.position.distanceTo(at)).toBeLessThan(0.02); x.run(40); const out = new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion), to = x.head.position.clone().sub(m.position).normalize(); expect(out.dot(to)).toBeGreaterThan(0.9999); x.session.end();
	});
	test('空手捏在空白处、射线滑了两三度:板不动', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.svc.openPanel(true); x.run(5); const a = lay(x); h.pos.set(0.15, 1.25, -0.35); h.aim.copy(x.probe.panelPoint('grab')); x.run(8); x.down(h); const p = h.aim.clone(), far = p.distanceTo(h.pos); x.run(7, (k)=>{ h.aim.x = p.x + Math.tan(2.5 * Math.PI / 180) * far * (k + 1) / 7; }); x.run(14); x.up(h); x.run(30); expect(lay(x)).toEqual(a); x.session.end();
	});
	test('抓着的时候另一只手点「收起」:下回打开还在挪到的地方', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.svc.openPanel(true); x.run(5); const a = lay(x);
		h.pos.set(0.15, 1.25, -0.35); h.aim.copy(x.probe.panelPoint('grab')); x.run(8); x.down(h); const p = h.aim.clone(); x.run(40, (k)=>{ h.aim.x = p.x + 0.5 * (k + 1) / 40; }); x.run(20); const b = lay(x); expect(b.yaw - a.yaw).toBeGreaterThan(15);
		x.probe.press('close'); x.run(5); expect(x.read().panel).toBe(false); x.up(h); x.run(5); x.svc.openPanel(true); x.run(5); expect(lay(x).yaw).toBeCloseTo(b.yaw, 0); x.session.end();
	});
	test('攥拳时头显先报了捏合(拇指碰着食指):菜单上的按钮不办;三指收着的真捏,松手照办', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.svc.openPanel(true); x.run(5); h.pos.set(0.2, 1.25, -0.4); h.aim.copy(x.probe.panelPoint('close')); x.run(20);
		x.run(6, (k)=>{ const f = 1.3 - 0.1 * (k + 1); h.curl = [f, f, f, f]; }); h.curl = [0.78, 0.7, 0.7, 0.7]; h.gap = 0.01; x.run(1); x.down(h); x.run(5); h.curl = [0.5, 0.5, 0.5, 0.5]; h.gap = 0.05; x.run(20); expect(x.read().panel).toBe(true); x.up(h); x.run(5); expect(x.read().panel).toBe(true);
		h.curl = null; h.gap = undefined; h.shape = 'open'; x.run(40); h.aim.copy(x.probe.panelPoint('close')); x.run(20); h.curl = [0.95, 0.7, 0.7, 0.7]; h.gap = 0.008; x.run(2); x.down(h); x.run(10); expect(x.read().panel).toBe(true); x.up(h); x.run(5); expect(x.read().panel).toBe(false); x.session.end();
	});
	test('指着菜单握拳:抓住的是菜单,天不转;松开拳头停住。没指着菜单时握拳照旧转天', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.svc.openPanel(true); x.run(5); const a = lay(x), yaw = x.yaw(), tab = x.probe.panel().tab;
		h.pos.set(0.2, 1.25, -0.4); h.aim.copy(x.probe.panelPoint('tab:time')); x.run(20); h.shape = 'fist'; x.run(20); const p = h.pos.x; x.run(30, (k)=>{ h.pos.x = p + 0.18 * (k + 1) / 30; }); x.run(25);
		const b = lay(x); expect(b.yaw - a.yaw).toBeGreaterThan(12); expect(x.yaw()).toBeCloseTo(yaw, 6); h.shape = 'open'; x.run(25); const c = lay(x); expect(Math.abs(c.yaw - b.yaw)).toBeLessThan(2); x.run(30, (k)=>{ h.pos.x = p; }); expect(lay(x)).toEqual(c); expect([x.read().panel, x.probe.panel().tab]).toEqual([true, tab]);
		h.aim.set(0, 60, -5); x.run(40); expect(sweep(x, Object.assign(h, { shape: 'fist' }))).toBeGreaterThan(2); expect(lay(x)).toEqual(c); x.session.end();
	});
	test('捏在按钮上照旧是点它,板不动;抓着时手丢了、换成手柄:停在原处', async ()=>{
		const x = await lab({ stars: TWO }), [h] = x.hands; x.svc.openPanel(true); x.run(5); const a = lay(x); h.pos.set(0.15, 1.25, -0.35); h.aim.copy(x.probe.panelPoint('tab:time')); x.run(8); x.down(h); x.run(3); const p = h.aim.clone(); x.run(20, (k)=>{ h.aim.x = p.x + 0.4 * (k + 1) / 20; }); x.up(h); x.run(3);
		expect(x.probe.panel().tab).toBe('time'); expect(lay(x)).toEqual(a);
		h.aim.copy(x.probe.panelPoint('grab')); x.run(8); x.down(h); x.run(4); const q = h.aim.clone(); x.run(20, (k)=>{ h.aim.x = q.x + 0.3 * (k + 1) / 20; }); x.unplug(h); x.run(5); const b = lay(x); expect(b.yaw).toBeGreaterThan(a.yaw + 5); x.run(30); expect(lay(x)).toEqual(b); x.session.end();
	});
});

describe('卡片与按钮', ()=>{
	test('两只手都指着选中的那颗:卡片停在一边,不来回甩', async ()=>{
		const x = await lab({ stars: { A: deg(0, 12) }, rows: 8 }), [h, l] = x.hands; h.pos.set(0.18, 1.3, -0.4); l.pos.set(-0.18, 1.3, -0.4); x.point(h, 'A'); x.run(20); tap(x, h); x.run(40);
		const side = Math.sign(x.probe.cardAt().yaw); let flips = 0; x.run(200, ()=>{ x.point(h, 'A'); x.point(l, 'A'); const c = x.probe.cardAt(); if(c && Math.sign(c.yaw) !== side){ flips += 1; } }); expect(flips).toBe(0); x.session.end();
	});
	test.each([[true, 9], [false, 4.6]])('从一颗移到另一颗,停了 0.1 秒就捏:开的是眼前这颗(空手 %s)', async (bare, off)=>{
		const x = await lab({ stars: { A: deg(0, 12), B: deg(off, 12) }, bare }), [h] = x.hands; x.point(h, 'A'); x.run(40); const a = h.aim.clone(), b = x.at('B'); x.run(4, (k)=>h.aim.lerpVectors(a, b, (k + 1) / 4)); x.run(7); expect(x.read().hover).toBe('B'); tap(x, h, 8); expect(sel(x)).toBe('B'); x.session.end();
	});
	test('开着卡片,移到空处就捏:收起来,不是又点了它一下', async ()=>{
		const x = await lab({ stars: { A: deg(0, 12) } }), [h] = x.hands; x.point(h, 'A'); x.run(20); tap(x, h); x.run(60); const a = h.aim.clone(), b = deg(-9, 12).multiplyScalar(100); x.run(4, (k)=>h.aim.lerpVectors(a, b, (k + 1) / 4)); x.run(12); tap(x, h, 8); expect(sel(x)).toBe(null); x.session.end();
	});
	test('从外面看,点开靠下的星:「菜单」不压在卡片底下;它两边不再摆箭头', async ()=>{
		const D = 180 / Math.PI, x = await lab({ stars: { A: deg(90, -50) }, rows: 6, reach: 4 }), [h] = x.hands; x.svc.setView('outside'); x.run(30);
		const s = x.at('A').sub(x.head.position); x.head.look(0, 1.6, 0, Math.atan2(s.x, -s.z) * -0.6, Math.atan2(s.y, Math.hypot(s.x, s.z)) * 0.7 - 0.05); x.run(60); x.point(h, 'A'); x.run(20); tap(x, h); h.aim.set(0, 60, 5); x.run(60);
		const box = (m, w, hh)=>{ const p = [[-1, -1], [1, 1], [-1, 1], [1, -1]].map(([a, b])=>{ const q = m.localToWorld(new THREE.Vector3(a * w / 2, b * hh / 2, 0)).sub(x.head.position); return [Math.atan2(q.x, -q.z) * D, Math.atan2(q.y, Math.hypot(q.x, q.z)) * D]; }), r = (i)=>[Math.min(...p.map((q)=>q[i])), Math.max(...p.map((q)=>q[i]))]; return [r(0), r(1)]; };
		const os = x.svc.overlay.children.filter((m)=>m.isMesh && m.visible), card = os.find((m)=>m.geometry.parameters && Math.abs((m.geometry.parameters.width || 0) - 0.68) < 1e-6 && m.geometry.parameters.height > 1), keys = os.filter((m)=>m.geometry.parameters && Math.abs((m.geometry.parameters.width || 0) - 0.22) < 1e-6 && Math.abs(m.geometry.parameters.height - 0.0684) < 1e-6);
		expect([!!card, keys.length, os.filter((m)=>m.geometry.parameters && m.geometry.parameters.width === 0.0684).length]).toEqual([true, 1, 0]); const c = box(card, 0.68, card.geometry.parameters.height);
		keys.forEach((m)=>{ const k = box(m, 0.22, 0.0684), over = [0, 1].map((i)=>Math.min(c[i][1], k[i][1]) - Math.max(c[i][0], k[i][0])); expect(over[0] > 0.4 && over[1] > 0.4).toBe(false); }); x.session.end();
	});
	test('抓起手柄时正压着握把键:不锁定、不摘星;松开再按才算', async ()=>{
		const x = await lab({ stars: { A: deg(0, 12) } }), [h] = x.hands; x.point(h, 'A'); x.run(20); tap(x, h); x.run(20); x.unplug(h); x.run(3); h.aim.set(0, 60, 5); x.plug(h, false); const grip = h.src.gamepad.buttons[1]; grip.pressed = true; x.run(20); expect([x.read().locked, x.read().held]).toEqual([false, null]);
		grip.pressed = false; x.run(3); grip.pressed = true; x.run(3); expect(x.read().locked).toBe(true); x.session.end();
	});
});
