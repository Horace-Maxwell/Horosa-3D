// 主限法天球沉浸时的接线:进出一趟宿主原样;「正在播哪一条」的说明牌放哪、什么时候在、写什么;拇指一点 = 播 / 停在此刻。
// 用的是真引擎与实测应期表(见 helpers/pdBench)。
import * as THREE from 'three';
import { storySpot, drawStory, createPdRig } from '../xr/pdRig';
import { createPdPlayer } from '../xr/pdInspect';
import { setLang } from '../questI18n';
import { pdBench, fakeCanvas, fakeTime, twoEyes, texts } from './helpers/pdBench';

// 测试环境把 three 换成了万能空壳;这里要真的
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

const RAD = Math.PI / 180;
const HEAD = { x: 0, y: 1.6, z: 0 };
const look = (yaw, pitch = 0)=>({ x: Math.sin(yaw * RAD) * Math.cos(pitch * RAD), y: Math.sin(pitch * RAD), z: -Math.cos(yaw * RAD) * Math.cos(pitch * RAD) });
const seen = (p)=>({ yaw: Math.atan2(p.x - HEAD.x, -(p.z - HEAD.z)) / RAD, pitch: Math.atan2(p.y - HEAD.y, Math.hypot(p.x - HEAD.x, p.z - HEAD.z)) / RAD, far: Math.hypot(p.x - HEAD.x, p.y - HEAD.y, p.z - HEAD.z) });
const far = (yaw, pitch)=>{ const d = look(yaw, pitch); return { x: HEAD.x + d.x * 4, y: HEAD.y + d.y * 4, z: HEAD.z + d.z * 4 }; };
const BALL = { x: 0, y: 1.4, z: -1.25, r: 0.55 };

describe('说明牌放哪', ()=>{
	const inside = (st, o = {})=>storySpot(st, { inside: true, head: HEAD, gaze: look(0), dt: 0.014, ...o });
	test('捧在面前:停在球顶上方,不挨着球,跟头转不动', ()=>{
		const st = {};
		const a = storySpot(st, { inside: false, head: HEAD, gaze: look(0), ball: BALL });
		const b = storySpot(st, { inside: false, head: HEAD, gaze: look(50, 20), ball: BALL });
		expect(a.pos).toEqual(b.pos);
		const c = seen({ x: BALL.x, y: BALL.y, z: BALL.z });
		const top = c.pitch + Math.asin(BALL.r / c.far) / RAD;
		const half = Math.atan(a.w * (248 / 1440) / 2 / seen(a.pos).far) / RAD;
		expect(seen(a.pos).pitch - half).toBeGreaterThan(top);
		expect(seen(a.pos).pitch).toBeLessThanOrEqual(30.001);
	});
	test('站在球心:在视线上方,小动不跟;转开了慢慢跟过去,一帧不跳', ()=>{
		const st = {};
		const p0 = seen(inside(st).pos);
		expect([Math.round(p0.yaw), Math.round(p0.pitch)]).toEqual([0, 17]);
		for(let i = 0; i < 60; i += 1){ expect(seen(inside(st, { gaze: look(8, 4) }).pos).yaw).toBeCloseTo(0, 6); }
		let last = p0.yaw;
		for(let i = 0; i < 200; i += 1){ const y = seen(inside(st, { gaze: look(60) }).pos).yaw; expect(y).toBeGreaterThanOrEqual(last - 1e-6); expect(y - last).toBeLessThan(5); last = y; }
		expect(last).toBeGreaterThan(55);
	});
	test('看着开着的信息卡、头微微来回晃:牌子挪到一边就待在那边,不来回横扫', ()=>{
		for(const low of [-6, -12, -18, -24]){
			const st = {}, at = far(18, low - 4), card = { pos: { x: at.x, y: at.y, z: at.z }, w: 2 * 4 * Math.tan(15 * RAD), h: 2 * 4 * Math.tan(20 * RAD) };
			let last = null, way = 0;
			for(let i = 0; i < 72 * 12; i += 1){
				const y = seen(inside(st, { card, gaze: look(18 + 2 * Math.sin(i / 25), low + 1.5 * Math.sin(i / 40)) }).pos).yaw;
				if(i > 144){ way += Math.abs(y - last); }
				last = y;
			}
			expect([low, way < 40]).toEqual([low, true]);
		}
	});
	test('抬头去看它:它待在原处,不往上躲;低下头、抬过了头才跟', ()=>{
		const st = {};
		inside(st);
		for(let i = 0; i <= 60; i += 1){ expect(seen(inside(st, { gaze: look(0, Math.min(17, i / 2)) }).pos).pitch).toBeCloseTo(17, 6); }
		const settle = (pitch)=>{ let p = null; for(let i = 0; i < 300; i += 1){ p = inside(st, { gaze: look(0, pitch) }).pos; } return seen(p).pitch; };
		expect(Math.abs(settle(-12) - 5)).toBeLessThan(1.01);
		expect(Math.abs(settle(30) - 47)).toBeLessThan(1.01);
	});
	test('压着正在走的点:等一小会儿换个高低(告诉调用方要淡一下);一上来就压着的直接放别处', ()=>{
		const st = {};
		inside(st);
		const avoid = [far(3, 16)];
		let jumps = 0, at = null;
		for(let i = 0; i < 60; i += 1){ at = inside(st, { avoid }); jumps += at.jump ? 1 : 0; }
		expect(jumps).toBe(1);
		expect(Math.abs(seen(at.pos).pitch - 16)).toBeGreaterThan(8);
		expect(Math.abs(seen(inside({}, { avoid }).pos).pitch - 16)).toBeGreaterThan(8);
	});
	// 信息卡画在说明牌前头:停在此刻时要看的那几行数不能被它盖住(模拟头显里看见过)
	test('信息卡开着:高低错不开时横着让到卡片另一边,慢慢挪、一帧不跳;卡收了回到视线正中', ()=>{
		const boxOf = (yaw, pitch, w = 0.5, h = 0.75)=>({ pos: (()=>{ const d = look(yaw, pitch); return { x: HEAD.x + d.x * 1.45, y: HEAD.y + d.y * 1.45, z: HEAD.z + d.z * 1.45 }; })(), w, h });
		const gap = (at, card)=>{ const p = seen(at.pos), c = seen(card.pos), half = Math.atan(card.w / 2 / 1.45) / RAD; return Math.abs(p.yaw - c.yaw) * Math.cos(p.pitch * RAD) - half - 17; };
		const both = [far(0, 17), far(0, 26)];      // 上面两档都占着:只剩下面那一档,正好碰上卡片
		[14, -14].forEach((yaw)=>{
			const card = boxOf(yaw, -14), at = inside({}, { avoid: both, card });
			expect(seen(at.pos).pitch).toBeLessThan(-10);
			expect(gap(at, card)).toBeGreaterThan(1);
			expect(Math.sign(seen(at.pos).yaw)).toBe(-Math.sign(yaw));
		});
		expect(seen(inside({}, { card: boxOf(14, -14) }).pos).yaw).toBeCloseTo(0, 6);      // 高低本来就错得开:不动
		const st = {}, card = boxOf(14, 14);
		let last = seen(inside(st).pos).yaw, at = null;
		for(let i = 0; i < 200; i += 1){ at = inside(st, { card }); const y = seen(at.pos).yaw; expect(Math.abs(y - last)).toBeLessThan(5); expect(at.jump).toBe(false); last = y; }
		expect(gap(at, card)).toBeGreaterThan(0);
		const rest = at.pos;
		for(let i = 0; i < 50; i += 1){ expect(inside(st, { card }).pos).toEqual(rest); }      // 让开以后停住,不来回晃
	});
	test('面板开着:不放到下面去,低头看面板也不压在面板上沿', ()=>{
		const both = [far(0, 17), far(0, 26)];
		expect(seen(inside({}, { avoid: both }).pos).pitch).toBeLessThan(-10);
		expect(seen(inside({}, { avoid: both, panel: true }).pos).pitch).toBeGreaterThan(0);
		expect(seen(inside({}, { gaze: look(0, -28), panel: true }).pos).pitch).toBeCloseTo(-3, 6);      // 面板上沿在 −8° 左右,牌半高 3°
		const st = {};
		inside(st, { avoid: both });
		let at = null;
		for(let i = 0; i < 60; i += 1){ at = inside(st, { panel: true }); }
		expect(seen(at.pos).pitch).toBeGreaterThan(0);
	});
});

describe('接在真的天球上', ()=>{
	let undo = null, time = null, all = [];
	beforeAll(()=>{ undo = fakeCanvas(); });
	afterAll(()=>undo());
	beforeEach(()=>{ localStorage.clear(); setLang('zh'); time = fakeTime(); });
	afterEach(()=>{ all.forEach((b)=>{ b.end(); b.engine.dispose(); }); all = []; time.restore(); setLang('zh'); });
	const mk = ({ view = 'inside' } = {})=>{
		const b = pdBench();
		b.player = createPdPlayer(b.inst);
		b.onEnd = jest.fn();
		b.rig = createPdRig(b.inst, b.player, { onEnd: b.onEnd });
		const { hooks } = b.rig;
		const back = b.rig.begin();
		let over = false;
		b.end = ()=>{ if(!over){ over = true; back(); } };
		b.svc = { overlay: new THREE.Group(), refreshPanel: jest.fn(), sounds: { play: jest.fn() }, panelOpen: ()=>!!b.panelOpen };
		hooks.onStart(b.svc);
		b.engine.root.scale.setScalar((view === 'inside' ? 4 : 0.55) / b.engine.radius);
		b.engine.root.position.set(0, view === 'inside' ? 1.6 : 1.4, view === 'inside' ? 0 : -1.25);
		b.gaze = look(0);
		b.frames = (n)=>{ for(let i = 0; i < n; i += 1){
			time.run(14);
			b.engine.scene.updateMatrixWorld(true);
			hooks.beforeFrame({});
			hooks.afterPlace({ dt: 0.014, head: HEAD, gaze: b.gaze, view, mode: view === 'inside' ? 'inside' : 'orb', ball: view === 'inside' ? null : BALL, lens: 1 });
			b.engine.scene.onBeforeRender(b.renderer, b.engine.scene, twoEyes([HEAD.x, HEAD.y, HEAD.z], [b.gaze.x, b.gaze.y, b.gaze.z]), null);
		} };
		b.card = ()=>b.svc.overlay.children[0];
		b.story = ()=>hooks.probe.read().pd.story;
		b.op = ()=>b.card().material.uniforms.u_op.value;
		all.push(b);
		return b;
	};

	test('进去:天球自己的窗口循环停画、尾迹不记;出来:都还原,说明牌拆掉,补量一次画布', ()=>{
		const b = mk();
		const own = (k)=>Object.prototype.hasOwnProperty.call(b.engine, k);
		expect([own('render'), own('_trailAppend')]).toEqual([true, true]);
		const drawn = jest.spyOn(b.renderer, 'render');
		b.engine.render();
		expect(drawn).not.toHaveBeenCalled();
		b.player.setSpeed(200);
		b.frames(5);
		b.engine.setHoverPoint('N_Mars_0');
		b.end();
		expect([own('render'), own('_trailAppend')]).toEqual([false, false]);
		expect(b.svc.overlay.children).toHaveLength(0);
		expect(b.engine.playRate).toBe(undefined);
		expect(b.engine._hoverPid).toBeFalsy();
		expect(b.onEnd).toHaveBeenCalledTimes(1);
		expect(b.engine._starfield.parent).toBe(b.engine.root);
	});
	// 换走了留着不拆:放回刚打开时的样子,停着的时候什么也不许再动;来回多少趟都不多出东西
	test('停下:正播到一半、停在此刻、转到位的都回到没选过的样子;之后再走多久也不动;再进来照旧能播', ()=>{
		const count = (o)=>{ let n = 0; o.traverse(()=>{ n += 1; }); return n; };
		[(b)=>{ b.player.play(3); b.frames(40); }, (b)=>{ b.player.play(3); b.frames(40); b.player.toggle(); b.frames(5); }, (b)=>{ b.player.turnTo(5); b.frames(80); }, (b)=>{ b.player.play(3); b.frames(4000); }, (b)=>{ b.player.play(3); b.frames(30); b.player.reset(); b.frames(3); }].forEach((use, k)=>{
			const b = mk(), { inst, engine } = b, n0 = (()=>{ const c = mk(); c.end(); return count(c.engine.scene); })();
			use(b); expect([k, b.rig.canRest()]).toEqual([k, true]); b.rig.rest(); b.end();
			expect(b.onEnd).not.toHaveBeenCalled(); expect(b.svc.overlay.children).toHaveLength(0); expect(inst.state).toMatchObject({ playing: false, selIdx: -1, trueInfo: null }); expect(engine.poseFraction()).toBe(0); expect(engine._selection).toBe(null); expect(engine.dirGroup.rotation.y).toBe(0); expect(engine.playRate).toBe(undefined);
			const n = count(engine.scene); time.run(5000); expect(count(engine.scene)).toBe(n); expect(n).toBe(n0); expect(inst.state).toMatchObject({ playing: false, selIdx: -1, trueInfo: null }); expect(engine._tweenActive).toBe(false);
			for(let i = 0; i < 6; i += 1){ const again = createPdRig(inst, createPdPlayer(inst), {}); again.begin(); again.hooks.onStart(b.svc); expect(b.svc.overlay.children).toHaveLength(1); again.rest(); expect(b.svc.overlay.children).toHaveLength(0); expect(count(engine.scene)).toBe(n); }
			const player = createPdPlayer(inst), rig = createPdRig(inst, player, {}), back = rig.begin(); player.play(3); time.run(2000); expect(engine.poseFraction()).toBeGreaterThan(0); back();
		});
	});
	test('停下时本来就没选过什么:平面那一页一遍也不重画;报真实位置的那条线停完还接着', ()=>{
		const b = mk(), set = jest.fn(), was = b.inst.setState, tell = b.engine.onTrueMotionInfo = jest.fn(); b.inst.setState = set; b.rig.rest(); expect(set).not.toHaveBeenCalled(); expect(tell).not.toHaveBeenCalled(); expect(b.engine.onTrueMotionInfo).toBe(tell); b.inst.setState = was;
	});
	test('停得住吗:在取数、出了错、刚改的设置还没存回来、没进去过 —— 都不留', ()=>{
		const b = mk(), was = b.inst.state; expect(b.rig.canRest()).toBe(true);
		[{ loading: true }, { err: '取不到' }, { pdDraft: { pdtype: 1 } }].forEach((x)=>{ b.inst.state = { ...was, ...x }; expect([x, b.rig.canRest()]).toEqual([x, false]); }); b.inst.state = was;
		b.inst.pendingRes = {}; expect(b.rig.canRest()).toBe(false); b.inst.pendingRes = null; b.end(); expect(b.rig.canRest()).toBe(false); expect(b.onEnd).toHaveBeenCalledTimes(1);
	});
	test('没在播就没有牌;播起来就在,写着这一条,细条跟着走;播完留一会儿再收', ()=>{
		const b = mk();
		b.frames(30);
		expect(b.story()).toBe(null);
		expect(b.card().visible).toBe(false);
		b.inst.selectAndPlay(b.rowAt(/^[DSN]_Mars_90/));
		b.frames(40);
		expect(b.card().visible).toBe(true);
		expect(b.op()).toBe(1);
		expect(b.story().main).toMatch(/火星 推到/);
		expect(b.story().more).toBe('');
		expect(b.card().material.uniforms.u_f.value).toBeCloseTo(b.engine.poseFraction(), 9);
		while(b.inst.state.playing){ b.frames(20); }
		b.frames(20);
		expect(b.story().more).toMatch(/这段时间里星自己又走了/);
		b.frames(400);
		expect(b.card().visible).toBe(true);
		b.frames(300);
		expect(b.card().visible).toBe(false);
		expect(b.story()).toBe(null);
	});
	test('停在此刻一直在;盯着它看不收', ()=>{
		const b = mk();
		expect(b.rig.hooks.tap()).toBe(true);
		b.frames(30);
		b.rig.hooks.tap();
		b.frames(1500);
		expect(b.story().sub).toMatch(/停在此刻$/);
		b.rig.hooks.tap();
		while(b.inst.state.playing){ b.frames(20); }
		b.frames(10);
		const c = b.card().position;
		const l = Math.hypot(c.x - HEAD.x, c.y - HEAD.y, c.z - HEAD.z);
		b.gaze = { x: (c.x - HEAD.x) / l, y: (c.y - HEAD.y) / l, z: (c.z - HEAD.z) / l };
		b.frames(900);
		expect(b.card().visible).toBe(true);
	});
	test('拇指一点:播 / 停,有声,面板跟着换字;没有推运可播时不接(留给别的手势)', ()=>{
		const b = mk();
		expect(b.rig.hooks.hints.micro).toBe('play');
		expect(b.rig.hooks.tap()).toBe(true);
		expect(b.player.playing).toBe(true);
		expect(b.svc.sounds.play).toHaveBeenCalledWith('toggle');
		expect(b.svc.refreshPanel).toHaveBeenCalled();
		b.rig.hooks.tap();
		expect(b.player.held).toBe(true);
		b.inst.setState({ rows: [], playing: false });
		expect(b.rig.hooks.tap()).toBe(false);
	});
	test('换语言当场换字;同一句话不重画、不重传', ()=>{
		const b = mk();
		b.inst.selectAndPlay(b.rowAt(/^[DSN]_Mars_90/));
		b.frames(30);
		const map = b.card().material.uniforms.u_map.value;
		const v = map.version;
		b.frames(60);
		expect(map.version).toBe(v);
		texts.length = 0;
		setLang('en');
		b.frames(1);
		expect(map.version).toBe(v + 1);
		expect(b.story().main).toMatch(/^Age .* Mars → /);
		expect(texts.join('')).not.toMatch(/[㐀-鿿]/);
	});
	test('在算:算得久了才说;出错说一会儿就收,不一直挡着', ()=>{
		const b = mk({ view: 'orb' });
		b.inst.setState({ loading: true });
		b.frames(10);
		expect(b.story()).toBe(null);
		b.frames(40);
		expect(b.story().main).toBe('正在按新设置重算');
		expect(b.card().material.uniforms.u_on.value).toBe(0);
		b.inst.setState({ loading: false, err: '主限天球数据获取失败：本地排盘服务未就绪。' });
		b.frames(20);
		expect(b.story().main).toMatch(/未就绪/);
		b.frames(700);
		expect(b.card().visible).toBe(false);
	});
	test('牌让开正在走的点、它要去的地方和这条推运自己的名牌', ()=>{
		const b = mk();
		b.inst.selectOnly(b.rowAt(/^[DSN]_Mars_90/));
		time.run(3000);
		b.frames(1);      // 站在球里先按地平摆正,点的位置才算数
		b.engine.scene.updateMatrixWorld(true);
		const m = new THREE.Vector3().setFromMatrixPosition(b.engine._selection.marker.matrixWorld);
		const at = seen(m);
		b.gaze = look(at.yaw, at.pitch - 17);      // 牌平时的位置正好压在走着的点上
		b.frames(120);
		const c = seen(b.card().position);
		expect(b.card().visible).toBe(true);
		expect(Math.abs(c.pitch - at.pitch)).toBeGreaterThan(5);
	});
	test('停在半路:说明牌写出历时与各星自己又走了多远;接着走就收起那一行', ()=>{
		const b = mk();
		b.inst.selectAndPlay(b.rowAt(/^[DSN]_Mars_90/));
		b.frames(80);
		expect(b.story().more).toBe('');
		b.rig.hooks.tap();
		b.frames(2);
		expect(b.story().sub).toMatch(/出生[前后].* · 停在此刻$/);
		expect(b.story().more).toMatch(/这段时间里星自己又走了/);
		b.rig.hooks.tap();
		b.frames(2);
		expect([b.story().more, /停在此刻/.test(b.story().sub)]).toEqual(['', false]);
	});
	test('拖着时间带找:说明牌当场写手底下那条(不画进度),换得勤也不帧帧重画,最后停在哪条就写哪条;松手写选中的;丢了就收', ()=>{
		const b = mk(), panel = b.rig.hooks.panel, map = ()=>b.card().material.uniforms.u_map.value;
		b.panelOpen = true;
		b.frames(5);
		panel.slide('pd:strip', 0.1, 'start');
		b.frames(20);
		const row = ()=>b.inst.shownRows()[b.player.preview];
		expect(b.story().main).toContain(row().date.slice(0, 10));
		expect([b.op(), b.card().material.uniforms.u_on.value]).toEqual([1, 0]);
		const v = map().version;
		for(let i = 0; i < 72; i += 1){ panel.slide('pd:strip', 0.1 + i * 0.01, 'move'); b.frames(1); }
		expect(map().version - v).toBeLessThanOrEqual(14);
		b.frames(10);
		expect(b.story().main).toContain(row().date.slice(0, 10));
		expect(b.inst.state.selIdx).toBe(-1);
		const { date } = row();
		panel.slide('pd:strip', 0.81, 'end');
		b.frames(3);
		expect(b.inst.shownRows()[b.inst.state.selIdx].date).toBe(date);
		expect([b.story().main.includes(date.slice(0, 10)), b.card().material.uniforms.u_on.value]).toEqual([true, 1]);
		b.player.reset(); b.frames(60); b.player.reset(); b.frames(700);
		expect(b.story()).toBe(null);
		panel.slide('pd:strip', 0.3, 'start'); b.frames(20); panel.slide('pd:strip', 0.3, 'cancel'); b.frames(60);
		expect(b.story()).toBe(null);
	});
	test('三种看法交给会话;探针读得到此刻的看法、天顶朝向、正拖到哪条', ()=>{
		const b = mk();
		expect(Object.keys(b.rig.hooks.views)).toEqual(['inside', 'orb', 'observer']);
		b.frames(2);
		expect(b.rig.hooks.probe.read().pd).toMatchObject({ view: 'inside', zenith: [0, 1, 0], preview: -1 });
		expect(()=>b.rig.hooks.onView('observer')).not.toThrow();
		b.end();
		expect(b.engine.root.quaternion.toArray()).toEqual([0, 0, 0, 1]);
	});
	test('探针:读得到播放、快慢、说明牌、名牌大小', ()=>{
		const b = mk();
		b.player.setSpeed(200);
		b.rig.hooks.tap();
		b.frames(60);
		const { pd } = b.rig.hooks.probe.read();
		expect(pd).toMatchObject({ playing: true, held: false, speed: 200, selected: b.inst.state.selIdx });
		expect(pd.labels.labels).toBeGreaterThan(80);
		expect(b.rig.hooks.probe.pdLabel('N_Mars_0').h).toBeGreaterThan(0);
		expect(b.rig.hooks.probe.pdLabel('没有这个点')).toBe(null);
	});
});

test('说明牌上的字:太长先缩字号,再长才截;三行都在牌里', ()=>{
	const undo = fakeCanvas();
	const g = document.createElement('canvas').getContext('2d');
	const ys = [];
	g.fillText = undefined;
	const rec = new Proxy(g, { get: (t, k)=>(k === 'fillText' ? (s, x, y)=>ys.push([s, y, t.font]) : t[k]), set: (t, k, v)=>{ t[k] = v; return true; } });
	const at = drawStory(rec, { main: 'x'.repeat(50), sub: 'b', more: 'c', converse: true });
	expect(ys.map((q)=>q[0].slice(0, 1))).toEqual(['x', 'b', 'c']);
	expect(ys[0][0]).toBe('x'.repeat(50));
	expect(Number(/(\d+)px/.exec(ys[0][2])[1])).toBeLessThan(54);
	ys.forEach((q)=>{ expect(q[1]).toBeGreaterThan(20); expect(q[1]).toBeLessThan(228); });
	expect(at.bar).toBeGreaterThan(0);
	expect(at.bar).toBeLessThan(0.3);
	undo();
});
