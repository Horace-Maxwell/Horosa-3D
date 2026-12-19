// 拇指微手势:按钮 5–9 按下的那一拍算一次;点一下等一阵看有没有第二下;手柄的按钮不当成手势,手的按钮也不当成手柄键
import { createMicroGestures, countMicro, hasMicro, playToggle, MICRO_BUTTONS, DOUBLE_MS } from '../xr/microGestures';
import { readSticks } from '../xr/xrSupport';

const handSrc = (handedness = 'right')=>({
	hand: {},
	handedness,
	profiles: ['oculus-hand', 'generic-hand'],
	gamepad: { axes: [0, 0, 0, 0], buttons: Array.from({ length: 10 }, ()=>({ pressed: false, value: 0 })) },
});
const press = (src, kind, on = true)=>{ src.gamepad.buttons[MICRO_BUTTONS[kind]].pressed = on; };

function rig(srcs){
	const session = { visibilityState: 'visible', inputSources: srcs };
	const m = createMicroGestures();
	let t = 1000;
	const tick = (ms = 14)=>{ t += ms; return m.frame(session, t); };
	return { session, m, tick };
}

test('划一下:按下那一拍出一次事件,按着不重复;松开再划再出', ()=>{
	const R = handSrc();
	const r = rig([R]);
	expect(r.tick()).toEqual([]);   // 第一帧只记状态
	press(R, 'right');
	expect(r.tick().map((e)=>e.type)).toEqual(['right']);
	expect(r.tick()).toEqual([]);
	press(R, 'right', false);
	r.tick();
	press(R, 'forward');
	const ev = r.tick();
	expect(ev).toEqual([{ type: 'forward', src: R }]);
});

test('点一下要等过双击窗口才算;窗口里再点一下 = 点两下(不再另算点一下)', ()=>{
	const R = handSrc();
	const r = rig([R]);
	r.tick();
	press(R, 'tap');
	expect(r.tick()).toEqual([]);
	press(R, 'tap', false);
	let got = [];
	for(let i = 0; i < 40 && !got.length; i += 1){ got = r.tick(); }
	expect(got.map((e)=>e.type)).toEqual(['tap']);
	// 两下
	press(R, 'tap');
	r.tick();
	press(R, 'tap', false);
	r.tick(100);
	press(R, 'tap');
	expect(r.tick().map((e)=>e.type)).toEqual(['double']);
	press(R, 'tap', false);
	for(let i = 0; i < 40; i += 1){ expect(r.tick()).toEqual([]); }
});

test('两下隔得太久:各算一下', ()=>{
	const R = handSrc();
	const r = rig([R]);
	r.tick();
	press(R, 'tap');
	r.tick();
	press(R, 'tap', false);
	const first = r.tick(DOUBLE_MS + 10);
	expect(first.map((e)=>e.type)).toEqual(['tap']);
	press(R, 'tap');
	r.tick();
	press(R, 'tap', false);
	expect(r.tick(DOUBLE_MS + 10).map((e)=>e.type)).toEqual(['tap']);
});

test('系统菜单盖着时不发;回来时按着的不补发', ()=>{
	const R = handSrc();
	const r = rig([R]);
	r.tick();
	r.session.visibilityState = 'visible-blurred';
	press(R, 'left');
	expect(r.tick()).toEqual([]);
	r.session.visibilityState = 'visible';
	expect(r.tick()).toEqual([]);   // 还按着:不算新的一下
	press(R, 'left', false);
	r.tick();
	press(R, 'left');
	expect(r.tick().map((e)=>e.type)).toEqual(['left']);
});

test('手柄、按钮不够的手不算微手势', ()=>{
	const pad = { handedness: 'right', gamepad: { axes: [], buttons: Array.from({ length: 10 }, ()=>({ pressed: false })) } };
	const oldHand = { hand: {}, gamepad: { axes: [], buttons: [{ pressed: false }] } };
	expect(hasMicro(pad)).toBe(false);
	expect(hasMicro(oldHand)).toBe(false);
	expect(hasMicro(handSrc())).toBe(true);
	const r = rig([pad]);
	r.tick();
	pad.gamepad.buttons[5].pressed = true;
	expect(r.tick()).toEqual([]);
});

test('countMicro 按种类计数', ()=>{
	expect(countMicro([{ type: 'left' }, { type: 'left' }, { type: 'double' }, { type: 'bogus' }])).toEqual({ left: 2, right: 0, forward: 0, backward: 0, tap: 0, double: 1 });
	expect(countMicro(null).tap).toBe(0);
});

test('读手柄键跳过手:手的 4 号(左手系统菜单)/ 5 号(拇指左划)不当成 A / X、B / Y', ()=>{
	const L = handSrc('left');
	L.gamepad.buttons[4].pressed = true;
	L.gamepad.buttons[5].pressed = true;
	const s = readSticks({ inputSources: [L] });
	expect(s.a).toBe(false);
	expect(s.b).toBe(false);
	// 没授手势追踪(hand 为空)时按输入配置认手
	const bare = { handedness: 'left', profiles: ['oculus-hand', 'generic-hand'], gamepad: { axes: [], buttons: Array.from({ length: 10 }, (x, i)=>({ pressed: i === 4 || i === 5 })) } };
	expect(readSticks({ inputSources: [bare] }).b).toBe(false);
	// 手柄照旧
	const pad = { handedness: 'right', gamepad: { axes: [0, 0, 0.9, 0], buttons: Array.from({ length: 7 }, (x, i)=>({ pressed: i === 5 })) } };
	const s2 = readSticks({ inputSources: [L, pad] });
	expect(s2.b).toBe(true);
	expect(s2.x).toBeCloseTo(0.9);
});

describe('点一下 = 播放 / 暂停', ()=>{
	const items = (active)=>[0, 1, 60, 3600].map((v)=>({ id: `play:${v}`, label: `${v}`, active: v === active }));
	test('在播 → 停,并记下从哪一档停的', ()=>{
		expect(playToggle(items(3600), 0)).toEqual({ id: 'play:0', speed: 0, from: 3600 });
	});
	test('停着 → 回到上次那一档;没播过 → 60 倍', ()=>{
		expect(playToggle(items(0), 3600)).toEqual({ id: 'play:3600', speed: 3600 });
		expect(playToggle(items(0), 0)).toEqual({ id: 'play:60', speed: 60 });
		expect(playToggle(items(0), 12345)).toEqual({ id: 'play:60', speed: 60 });
	});
	test('不能播的模块:null', ()=>{
		expect(playToggle([], 0)).toBe(null);
		expect(playToggle(undefined, 0)).toBe(null);
	});
});
