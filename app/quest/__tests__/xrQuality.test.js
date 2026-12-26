// 帧率保底:机型起步档、刷新率取不低于 72 的最低一档、赶不上就降、降了没用就放回、稳了再升;换模块档位接着用
import { deviceTier, renderScaleFor, createQualityGovernor, resetQualityMemory, LEVELS, FLOOR_WINDOWS, WINDOW_MS } from '../xr/quality';

beforeEach(()=>resetQualityMemory());

test('机型:Quest 3 最清楚,3S 低一点,Quest 2 / Pro 与认不出的 Quest 从省的起;不是 Quest 的照缺省', ()=>{
	const ua = (d)=>`Mozilla/5.0 (X11; Linux x86_64; ${d}) AppleWebKit/537.36 OculusBrowser/40.0 Chrome/138 VR Safari/537.36`;
	expect(deviceTier(ua('Quest 3')).scale).toBe(1.5);
	expect(deviceTier(ua('Quest 3S')).scale).toBe(1.25);
	['Quest 2', 'Quest Pro', 'Quest'].forEach((d)=>expect(deviceTier(ua(d))).toMatchObject({ scale: 1, level: 1 }));
	expect(deviceTier('Chrome').level).toBe(0);
	const native = ()=>1.7;
	expect(renderScaleFor({}, { tier: deviceTier(ua('Quest 3')), native })).toBe(1.7);
	expect(renderScaleFor({}, { tier: deviceTier(ua('Quest 2')), native })).toBe(1);
	expect(renderScaleFor({}, { tier: deviceTier(ua('Quest 3S')), native: ()=>1 })).toBe(1);
});

const run = (g, t0, ms, fps, frame = null)=>{ let t = t0; while(t < t0 + ms){ t += 1000 / fps; g.frame(t, frame, frame ? {} : null); } return t; };

test('刷新率设到 72;支持的里没有 72 就取更高的最低一档', ()=>{
	const s = { supportedFrameRates: new Float32Array([60, 72, 90, 120]), frameRate: 90, updateTargetFrameRate: jest.fn(()=>Promise.resolve()) };
	createQualityGovernor({ session: s, setFoveation: ()=>{}, tier: { level: 0 } });
	expect(s.updateTargetFrameRate).toHaveBeenCalledWith(72);
	const s2 = { supportedFrameRates: [60, 80, 90], updateTargetFrameRate: jest.fn(()=>Promise.reject(new Error('x'))) };
	createQualityGovernor({ session: s2, setFoveation: ()=>{}, tier: { level: 0 } });
	expect(s2.updateTargetFrameRate).toHaveBeenCalledWith(80);
	expect(()=>createQualityGovernor({ session: {}, setFoveation: ()=>{ throw new Error('x'); }, tier: { level: 0 } })).not.toThrow();
});

test('显卡赶不上:一档档降到稳住;稳了半分钟再升一档', ()=>{
	const fov = [];
	const g = createQualityGovernor({ session: { frameRate: 72 }, setFoveation: (v)=>fov.push(v), tier: { level: 0 } });
	const fpsAt = [50, 58, 72, 72];
	let t = 1000;
	for(let i = 0; i < 12; i += 1){ t = run(g, t, 1000, fpsAt[g.level]); }
	expect(g.level).toBe(2);
	expect(fov[0]).toBe(0);
	expect(fov[fov.length - 1]).toBe(LEVELS[2].foveation);
	t = run(g, t, 40000, 72);
	expect(g.level).toBeLessThan(2);
});

test('降了一档帧数没好转(慢在处理器):放回原档,一分钟内不再试', ()=>{
	const g = createQualityGovernor({ session: { frameRate: 72 }, setFoveation: ()=>{}, tier: { level: 0 } });
	let t = run(g, 1000, 7000, 55);
	const seen = new Set();
	for(let i = 0; i < 30; i += 1){ t = run(g, t, 1000, 55); seen.add(g.level); }
	expect(g.level).toBe(0);
	expect(seen.has(3)).toBe(true);   // 一路试到底才下结论
});

test('一次性的卡顿、系统菜单盖着时不算;换模块接着用上次的档', ()=>{
	const s = { frameRate: 72, visibilityState: 'visible' };
	const g = createQualityGovernor({ session: s, setFoveation: ()=>{}, tier: { level: 0 } });
	let t = 1000;
	for(let i = 0; i < 20; i += 1){ t = run(g, t, 900, 72) + 400; }
	expect(g.level).toBe(0);
	s.visibilityState = 'visible-blurred';
	t = run(g, t, 10000, 36);
	expect(g.level).toBe(0);
	s.visibilityState = 'visible';
	t = run(g, t, 6000, 45);
	const lv = g.level;
	expect(lv).toBe(1);
	g.dispose();
	expect(createQualityGovernor({ session: s, setFoveation: ()=>{}, tier: { level: 0 } }).level).toBe(lv);
});

test('最省两档每帧请求缩小渲染区域', ()=>{
	const v = { requestViewportScale: jest.fn() };
	const g = createQualityGovernor({ session: { frameRate: 72 }, setFoveation: ()=>{}, tier: { level: 2 } });
	g.frame(10, { getViewerPose: ()=>({ views: [v, v] }) }, {});
	expect(v.requestViewportScale).toHaveBeenCalledTimes(2);
	expect(v.requestViewportScale).toHaveBeenCalledWith(LEVELS[2].viewport);
});

test('外圈降分辨率省不了多少、缩小渲染区域才管用:不在第一档就放弃', ()=>{
	const g = createQualityGovernor({ session: { frameRate: 72 }, setFoveation: ()=>{}, tier: { level: 0 } });
	let t = 1000;
	for(let i = 0; i < 25; i += 1){ t = run(g, t, 1000, [45, 46, 62, 72][g.level]); }
	expect(g.level).toBe(3);
});

test('升了又掉:下次隔更久再升,十分钟里换档不到十五次', ()=>{
	const g = createQualityGovernor({ session: { frameRate: 72 }, setFoveation: ()=>{}, tier: { level: 0 } });
	let t = 1000, n = 0, low = 0, was = g.level;
	for(let i = 0; i < 6000; i += 1){
		const f = [50, 56, 72, 72][g.level];
		if(f < 60){ low += 1; }
		t = run(g, t, 100, f);
		if(g.level !== was){ n += 1; was = g.level; }
	}
	expect(n).toBeLessThan(15);
	expect(low / 10).toBeLessThan(35);
});

test('缩小过渲染区域再升回来:再说一次全幅(浏览器一直记着上次要的),说完就不再说', ()=>{
	const v = { requestViewportScale: jest.fn() };
	const f = { getViewerPose: ()=>({ views: [v] }) };
	createQualityGovernor({ session: { frameRate: 72 }, setFoveation: ()=>{}, tier: { level: 2 } }).frame(10, f, {});
	const memory = { level: 0, blockedUntil: 0, blockMs: 60000, goodNeed: 20, viewport: 0.85 };
	const g = createQualityGovernor({ session: { frameRate: 72 }, setFoveation: ()=>{}, tier: { level: 0 }, memory });
	v.requestViewportScale.mockClear();
	g.frame(20, f, {});
	g.frame(30, f, {});
	expect(v.requestViewportScale.mock.calls).toEqual([[1]]);
});

test('清晰度降到底还不到 60 帧:请画面换省的画法;到得了 60、或还有得降时不叫', ()=>{
	const at = (rates, ms)=>{
		resetQualityMemory();
		const ask = jest.fn();
		const g = createQualityGovernor({ session: { frameRate: 72 }, setFoveation: ()=>{}, onStruggle: ask, tier: { level: 0 } });
		let t = 1000;
		for(let i = 0; i < ms / 500; i += 1){ t = run(g, t, 500, rates[g.level]); }
		return ask.mock.calls.length;
	};
	expect(at([40, 44, 48, 52], 40000)).toBeGreaterThan(0);     // 降了有用但不够
	expect(at([50, 50, 50, 50], 20000)).toBe(0);                // 降了没用:头一回不算数(也许正在建场景)
	expect(at([50, 50, 50, 50], 60000)).toBeGreaterThan(0);     // 从头再降一遍还是没用
	expect(at([50, 55, 60, 64], 60000)).toBe(0);                // 降到底够了底线
	expect(at([64, 64, 64, 64], 60000)).toBe(0);                // 赶不上 72,但够底线
	expect(at([40, 44, 48, 52], FLOOR_WINDOWS * WINDOW_MS)).toBe(0);   // 刚开始:先降清晰度
});

// 跑到一路降到底、又放回原档为止
const fail = (g, fps)=>{ let t = 0; let deep = false; while(t < 60000 && !(deep && g.level === 0)){ t = run(g, t, 500, fps); deep = deep || g.level === LEVELS.length - 1; } return t; };
test('上一个模块「降了没用」不带到下一个:换了画面先降清晰度,够了就不换画法', ()=>{
	const session = { frameRate: 72 };
	const first = createQualityGovernor({ session, setFoveation: ()=>{}, tier: { level: 0 } });
	const start = fail(first, 60);                               // 慢在处理器:一路降到底没好转,放回原档
	expect(first.level).toBe(0);
	first.dispose();
	const ask = jest.fn();
	const g = createQualityGovernor({ session, setFoveation: ()=>{}, onStruggle: ask, tier: { level: 0 } });
	let t = start;
	const seen = new Set();
	for(let i = 0; i < 80; i += 1){ t = run(g, t, 500, g.level ? 72 : 56); seen.add(g.level); }
	expect([...seen].sort()).toEqual([0, 1]);      // 降一档就够;稳了半分钟再试着升,是平常的事
	expect(ask).not.toHaveBeenCalled();
});
test('建场景那一阵慢:降了没用、放回原档;之后只是略低于底线的,先再降一遍,够了就不换画法', ()=>{
	const ask = jest.fn();
	const g = createQualityGovernor({ session: { frameRate: 72 }, setFoveation: ()=>{}, onStruggle: ask, tier: { level: 0 } });
	let t = fail(g, 40);
	expect(g.level).toBe(0);
	const seen = new Set();
	for(let i = 0; i < 80; i += 1){ t = run(g, t, 500, g.level ? 72 : 56); seen.add(g.level); }
	expect([...seen].sort()).toEqual([0, 1]);      // 降一档就够;稳了半分钟再试着升,是平常的事
	expect(ask).not.toHaveBeenCalled();
});
