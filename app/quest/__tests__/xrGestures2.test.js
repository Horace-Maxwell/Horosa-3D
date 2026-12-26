// 手势第二批:摘星、拖太阳 / 月亮、描二十八宿、拨响相位线 —— 与引擎无关的判定部分
import CHINESE_ASTERISMS from '../../data/chineseAsterisms.json';
import { createPluck, createBallFlight, PULL_M, PUSH_M, FLY_IN_S, FLY_OUT_S, easeOut } from '../xr/pluck';
import { skyPointDir, createAngleDrag, sunHours, moonDays, shiftText, DRAG_START_DEG, SUN_DEG_PER_HOUR, MOON_DEG_PER_DAY } from '../xr/skyDrag';
import { mansionFigures, createTrace, pickFigure, startStar, SU28_ORDER } from '../xr/mansionTrace';
import { chartAspects, aspectBetween, nearestAspect, raySegmentDeg, pickAspect, wobble, wobbleSide, stringPoints, lineEnds, STRING_S, STRING_SEGS } from '../xr/aspectStrum';
import { aspectRatio, traceNote, pluckSamples, createSounds, TRACE_BASE_HZ, STRING_BASE_HZ, TONES } from '../xr/xrFx';
import { createHandGestures } from '../xr/handGestures';
import { createInspector } from '../xr/inspector';
import { moreHintText, hintLines, textWidth, HINT_W } from '../xr/xrPanel';

// —— 一个假会话:一只手的掌心位置可以挪,头在 (0, 1.6, 0) ——
function rig(){
	const on = {};
	const session = { visibilityState: 'visible', addEventListener(t, f){ on[t] = f; }, removeEventListener(t){ delete on[t]; } };
	const hand = { hand: {}, gripSpace: { p: { x: 0, y: 1.3, z: -0.4 } } };
	const frame = {
		getViewerPose: ()=>({ transform: { position: { x: 0, y: 1.6, z: 0 } } }),
		getPose: (sp)=>(sp && sp.p ? { transform: { position: sp.p } } : null),
	};
	return { on, session, hand, frame };
}

describe('把星星摘下来', ()=>{
	const star = { key: 'b:Mars' };
	test('指着星捏住、往怀里拉 10 厘米:摘下来;松手还留在手上;再捏一下放回去,那一捏也不当点选', ()=>{
		const r = rig();
		const p = createPluck({ session: r.session });
		p.begin(r.hand, star);
		expect(p.frame(r.frame, {}).length).toBe(0);
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.5 };   // 先往外伸:按伸得最远处起量
		p.frame(r.frame, {});
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.5 + PULL_M * 0.6 };
		expect(p.frame(r.frame, {}).length).toBe(0);
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.5 + PULL_M * 1.5 }   // 掌心到头的距离(带上下的落差)收近 12 厘米;
		const ev = p.frame(r.frame, {});
		expect(ev).toEqual([{ type: 'pluck', src: r.hand, target: star }]);
		expect(p.holding(r.hand)).toBe(true);
		expect(p.suppressed(r.hand)).toBe(true);
		r.on.selectend({ inputSource: r.hand });
		expect(p.frame(r.frame, {})).toEqual([]);   // 松开手指:星还在手上(不用一直捏着)
		expect(p.holding(r.hand)).toBe(true);
		expect(p.heldBy('b:Mars')).toBe(r.hand);
		expect(p.begin(r.hand, { key: 'b:Venus' })).toBe('return');   // 再捏一下:放回去,不去摘别的
		expect(p.suppressed(r.hand)).toBe(true);
		expect(p.frame(r.frame, {})).toEqual([{ type: 'drop', src: r.hand, target: star, reason: 'pinch' }]);
		expect(p.holding(r.hand)).toBe(false);
		expect(p.heldBy('b:Mars')).toBe(null);
		p.begin(r.hand, null);   // 下一捏重新算
		expect(p.suppressed(r.hand)).toBe(false);
		p.dispose();
		expect(r.on.selectend).toBeUndefined();
	});
	test('先成了两手缩放就不摘;另作他用(拖太阳)就不等;没指着星不等;系统菜单盖上把手上的放回去', ()=>{
		const r = rig();
		const p = createPluck({ session: r.session });
		p.begin(r.hand, star);
		p.frame(r.frame, {}, { busy: ()=>true });
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.2 };
		expect(p.frame(r.frame, {}).length).toBe(0);

		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.4 };
		p.begin(r.hand, star);
		p.frame(r.frame, {});
		p.forget(r.hand);
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.2 };
		expect(p.frame(r.frame, {}).length).toBe(0);

		p.begin(r.hand, null);
		expect(p.frame(r.frame, {}).length).toBe(0);

		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.4 };
		p.begin(r.hand, star);
		p.frame(r.frame, {});
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.25 };
		expect(p.frame(r.frame, {})[0].type).toBe('pluck');
		r.session.visibilityState = 'visible-blurred';
		expect(p.frame(r.frame, {})).toEqual([{ type: 'drop', src: r.hand, target: star, reason: 'lost' }]);
		expect(p.holding(r.hand)).toBe(false);
	});
	test('拿着时手往外一抛(很快推出去)就放回去;推得不够、慢慢伸直胳膊、往回收都不算', ()=>{
		const r = rig();
		const p = createPluck({ session: r.session });
		p.begin(r.hand, star);
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.45 };
		p.frame(r.frame, {});
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.3 };
		expect(p.frame(r.frame, {})[0].type).toBe('pluck');
		r.on.selectend({ inputSource: r.hand });
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.22 };   // 再往怀里收一点:按最近处起量
		expect(p.frame(r.frame, {}, { now: 10 })).toEqual([]);
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.22 - PUSH_M * 0.6 };
		expect(p.frame(r.frame, {}, { now: 10.1 })).toEqual([]);
		expect(p.holding(r.hand)).toBe(true);
		// 慢慢伸直胳膊端详它:几秒里伸出去一大截也不算
		for(let i = 1; i <= 20; i += 1){
			r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.22 - PUSH_M * 0.6 - 0.01 * i };
			expect(p.frame(r.frame, {}, { now: 10.1 + 0.25 * i })).toEqual([]);
		}
		expect(p.holding(r.hand)).toBe(true);
		// 一抛:0.2 秒里往外 1.4 × PUSH_M
		const z0 = -0.22 - PUSH_M * 0.6 - 0.2;
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: z0 - PUSH_M * 0.7 };
		expect(p.frame(r.frame, {}, { now: 15.2 })).toEqual([]);
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: z0 - PUSH_M * 1.4 };
		expect(p.frame(r.frame, {}, { now: 15.3 })).toEqual([{ type: 'drop', src: r.hand, target: star, reason: 'push' }]);
		expect(p.holding(r.hand)).toBe(false);
	});

	test('拿着星伸手去点信息卡(这只手的射线落在卡片 / 面板上):照平常的快慢伸过去不算往外抛;真的抛出去才算', ()=>{
		const r = rig();
		const p = createPluck({ session: r.session });
		const star = { key: 'b:Sun' };
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.5 };
		p.begin(r.hand, star);
		expect(p.frame(r.frame, {}, { now: 0.9 })).toEqual([]);
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.3 };
		expect(p.frame(r.frame, {}, { now: 1 }).map((e)=>e.type)).toEqual(['pluck']);
		r.on.selectend({ inputSource: r.hand });
		const onUi = ()=>true;
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.3 - PUSH_M * 2 };
		expect(p.frame(r.frame, {}, { now: 1.4, onUi })).toEqual([]);
		expect(p.holding(r.hand)).toBe(true);
		// 点完把手收回来,射线离开卡片:从这里重新量
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.3 - PUSH_M * 2.2 };
		expect(p.frame(r.frame, {}, { now: 1.5 })).toEqual([]);
		expect(p.holding(r.hand)).toBe(true);
		// 真的抛出去:射线扫过满是按钮的卡片也算
		for(let i = 1; i <= 8; i += 1){ r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.3 - PUSH_M * 2.2 - 0.03 * i }; p.frame(r.frame, {}, { now: 2 + i / 72, onUi }); }
		expect(p.holding(r.hand)).toBe(false);
	});
	test('卡片上的「放回天上」按 key 放回;没拿着的 key 不动', ()=>{
		const r = rig();
		const p = createPluck({ session: r.session });
		p.begin(r.hand, star);
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.45 };
		p.frame(r.frame, {});
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.3 };
		p.frame(r.frame, {});
		expect(p.release('b:Venus')).toBe(0);
		expect(p.release('b:Mars')).toBe(1);
		expect(p.frame(r.frame, {})).toEqual([{ type: 'drop', src: r.hand, target: star, reason: 'button' }]);
	});
	test('手走了(换输入源)也飞回去', ()=>{
		const r = rig();
		const p = createPluck({ session: r.session });
		p.begin(r.hand, star);
		p.frame(r.frame, {});
		r.hand.gripSpace.p = { x: 0, y: 1.3, z: -0.25 };
		p.frame(r.frame, {});
		r.on.inputsourceschange({ removed: [r.hand] });
		expect(p.frame(r.frame, {})[0]).toMatchObject({ type: 'drop', reason: 'lost' });
	});
	test('小球:飞进、拿着、飞回;没飞到手上就松了,从当时的进度往回飞,不跳', ()=>{
		const f = createBallFlight();
		expect(f.step(0)).toBe(0);
		expect(f.step(FLY_IN_S + 0.01)).toBe(1);
		expect(f.phase).toBe('hold');
		f.back();
		expect(f.step(FLY_OUT_S / 2)).toBeCloseTo(1 - easeOut(0.5), 6);
		expect(f.step(FLY_OUT_S)).toBe(0);
		expect(f.phase).toBe('done');

		const g = createBallFlight();
		const k0 = g.step(FLY_IN_S * 0.4);
		g.back();
		expect(g.step(0)).toBeCloseTo(k0, 6);
		const k1 = g.step(0.05);
		expect(k1).toBeLessThan(k0);
		expect(k1).toBeGreaterThan(0);
	});
});

describe('拖着太阳 / 月亮走', ()=>{
	test('射线落在天球上:球里取前方、球外取近侧、没碰到取最近点', ()=>{
		const inside = skyPointDir({ origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 2 } }, 100);
		expect(inside.z).toBeCloseTo(1, 6);
		const outside = skyPointDir({ origin: { x: 0, y: 0, z: -300 }, direction: { x: 0, y: 0, z: 1 } }, 100);
		expect(outside.z).toBeCloseTo(-1, 6);
		const miss = skyPointDir({ origin: { x: 0, y: 200, z: -300 }, direction: { x: 0, y: 0, z: 1 } }, 100);
		expect(miss.y).toBeCloseTo(1, 6);
		expect(skyPointDir({ origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } }, 100)).toBe(null);
	});
	test('挪过门槛才算拖;跨 0° / 360° 按最短弧累计;一帧跳太多(追踪跳了)不跟', ()=>{
		const d = createAngleDrag();
		d.reset(359);
		expect(d.move(359 + DRAG_START_DEG * 0.5).live).toBe(false);
		const r = d.move(1.5);
		expect(r.started).toBe(true);
		expect(r.total).toBeCloseTo(2.5, 6);
		expect(d.move(2).started).toBe(false);
		expect(d.move(90).total).toBeCloseTo(3, 6);   // 跳 88°:不跟
		expect(d.move(NaN).total).toBeCloseTo(3, 6);
	});
	test('角度 → 时间:太阳每 15° 一小时(到分钟),月亮每 12.19° 一天(整天);显示文字', ()=>{
		expect(sunHours(SUN_DEG_PER_HOUR * 3 + 5)).toBeCloseTo(3 + 20 / 60, 6);
		expect(moonDays(MOON_DEG_PER_DAY * 2.4)).toBe(2);
		expect(moonDays(-MOON_DEG_PER_DAY * 2.6)).toBe(-3);
		expect(shiftText('sun', 3 + 20 / 60)).toBe('+3 时 20 分');
		expect(shiftText('sun', -0.25)).toBe('−15 分');
		expect(shiftText('moon', -2)).toBe('−2 天');
		expect(shiftText('moon', 1, (zh, en)=>en)).toBe('+1 d');
	});
});

describe('描二十八宿', ()=>{
	const figs = mansionFigures(CHINESE_ASTERISMS);
	test('天文馆的星官数据里取出整整二十八宿,按角亢氐房…排好,每宿都有连线、星的坐标齐全', ()=>{
		expect(figs.map((f)=>f.name[0]).join('')).toBe(SU28_ORDER.join(''));
		figs.forEach((f)=>{
			expect(f.lines.length).toBeGreaterThan(0);
			f.lines.forEach(([a, b])=>{
				expect(Number.isFinite(f.stars[a].ra)).toBe(true);
				expect(Number.isFinite(f.stars[b].decl)).toBe(true);
			});
		});
		expect(mansionFigures(null)).toEqual([]);
	});
	test('一笔笔连:起笔、连段升音、走回连过的线不加分、跳到不相连的星另起、最后一段连完', ()=>{
		const fig = { name: 'X', stars: [{}, {}, {}, {}], lines: [[0, 1], [1, 2], [2, 3]] };
		const t = createTrace(fig);
		expect(t.next()).toBe(startStar(fig));
		expect(t.touch(0)).toEqual({ type: 'start', star: 0 });
		expect(t.touch(0)).toBe(null);
		expect(t.next()).toBe(1);
		expect(t.touch(1)).toEqual({ type: 'segment', line: 0, step: 1, star: 1 });
		expect(t.touch(0)).toEqual({ type: 'move', star: 0 });
		expect(t.touch(3)).toEqual({ type: 'start', star: 3 });
		expect(t.touch(2)).toEqual({ type: 'segment', line: 2, step: 2, star: 2 });
		expect(t.next()).toBe(1);
		expect(t.touch(1)).toEqual({ type: 'complete', line: 1, step: 3, star: 1 });
		expect(t.done).toBe(true);
		expect(t.touch(0)).toBe(null);
		expect(t.next()).toBe(null);
		expect(createTrace(fig).touch(9)).toBe(null);
	});
	test('每一宿照数据里的连线都能一笔笔描完', ()=>{
		figs.forEach((f)=>{
			const t = createTrace(f);
			let guard = 0;
			while(!t.done && guard < 200){
				const n = t.next();
				t.touch(n);
				guard += 1;
			}
			expect(t.done).toBe(true);
		});
	});
	test('挑下一宿:没描过、在地平线上、离视线最近;都在地平线下按次序', ()=>{
		const list = [{ name: 'a' }, { name: 'b' }, { name: 'c' }];
		expect(pickFigure(list, new Set(), { score: (i)=>[0.1, 0.9, 0.5][i] })).toBe(1);
		expect(pickFigure(list, new Set(['b']), { score: (i)=>[0.1, 0.9, 0.5][i] })).toBe(2);
		expect(pickFigure(list, new Set(), { above: ()=>false, after: 1 })).toBe(2);
		expect(pickFigure(list, new Set(['a', 'b', 'c']))).toBe(-1);
	});
	test('连线的音:五声音阶往上走,一轮升八度,最多两个八度', ()=>{
		expect(traceNote(0)).toBeCloseTo(TRACE_BASE_HZ, 6);
		expect(traceNote(5)).toBeCloseTo(TRACE_BASE_HZ * 2, 6);
		expect(traceNote(3) / traceNote(0)).toBeCloseTo(Math.pow(2, 7 / 12), 6);
		expect(traceNote(40)).toBeLessThan(TRACE_BASE_HZ * 8);
	});
});

describe('拨响相位线', ()=>{
	test('开普勒的弦长分法:对冲八度、三分纯五度、四分纯四度、六合小三度、合相同音', ()=>{
		expect(aspectRatio(180)).toBeCloseTo(2, 9);
		expect(aspectRatio(120)).toBeCloseTo(1.5, 9);
		expect(aspectRatio(90)).toBeCloseTo(4 / 3, 9);
		expect(aspectRatio(60)).toBeCloseTo(6 / 5, 9);
		expect(aspectRatio(0)).toBe(1);
		expect(aspectRatio(240)).toBeCloseTo(1.5, 9);
	});
	test('拨弦波形:长度对、归一、尾巴淡到 0', ()=>{
		let seed = 1;
		const rand = ()=>{ seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
		const s = pluckSamples(196, 8000, 0.5, rand);
		expect(s.length).toBe(4000);
		expect(Math.max(...s.map(Math.abs))).toBeCloseTo(1, 6);
		expect(Math.abs(s[s.length - 1])).toBeLessThan(0.01);
	});
	test('合成:拨弦用缓存的波形,同一条隔太近只响一次;钟音两个音;没有缓冲区接口不报错', ()=>{
		const made = { buf: 0, src: 0, osc: 0 };
		const param = ()=>({ setValueAtTime: jest.fn(), exponentialRampToValueAtTime: jest.fn() });
		const ctx = {
			currentTime: 0, state: 'running', destination: {}, sampleRate: 8000,
			createBuffer: (ch, n)=>{ made.buf += 1; return { getChannelData: ()=>new Float32Array(n) }; },
			createBufferSource: ()=>{ made.src += 1; return { connect: jest.fn(), start: jest.fn() }; },
			createOscillator(){ made.osc += 1; return { type: '', frequency: param(), connect: jest.fn(), start: jest.fn(), stop: jest.fn() }; },
			createGain: ()=>({ gain: param(), connect: jest.fn() }),
			close: jest.fn(()=>Promise.resolve()),
		};
		const s = createSounds({ makeContext: ()=>ctx });
		expect(s.strum([196, 294], 'a')).toBe(true);
		expect(made.src).toBe(2);
		expect(s.strum([196, 294], 'a')).toBe(false);
		expect(s.strum([196, 294], 'b')).toBe(true);
		expect(made.buf).toBe(2);   // 两根弦的波形各算一次
		expect(s.note(523)).toBe(true);
		expect(made.osc).toBe(2);
		expect(TONES.grab && TONES.drop && TONES.tick).toBeTruthy();
		const bare = createSounds({ makeContext: ()=>({ currentTime: 0, createGain: ()=>({}) }) });
		expect(bare.strum([196], 'x')).toBe(false);
	});
	test('射线与线段的角距:正对 0°;偏开按最近点算;在身后不算', ()=>{
		const ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } };
		expect(raySegmentDeg(ray, { x: -1, y: 0, z: -5 }, { x: 1, y: 0, z: -5 })).toBeCloseTo(0, 6);
		expect(raySegmentDeg(ray, { x: -1, y: 1, z: -5 }, { x: 1, y: 1, z: -5 })).toBeCloseTo(Math.atan(1 / 5) * 180 / Math.PI, 4);
		expect(raySegmentDeg(ray, { x: -1, y: 0, z: 5 }, { x: 1, y: 0, z: 5 })).toBe(Infinity);
		const list = [{ key: 'near', a: { x: -1, y: 0.05, z: -5 }, b: { x: 1, y: 0.05, z: -5 } }, { key: 'far', a: { x: -1, y: 2, z: -5 }, b: { x: 1, y: 2, z: -5 } }];
		expect(pickAspect(ray, list).key).toBe('near');
		expect(pickAspect({ ...ray, direction: { x: 0, y: -1, z: 0 } }, list)).toBe(null);
	});
	// 仿 Astro3D:相位线组 = 一条两点线 + 符号;两端就是两颗行星的位置;整组摆在场景里(有父节点的平移)
	function fakeChart(){
		const pt = (x, y, z)=>({ x, y, z });
		const posAttr = (a, b)=>({ count: 2, getX: (i)=>[a, b][i].x, getY: (i)=>[a, b][i].y, getZ: (i)=>[a, b][i].z });
		const ident = (tx = 0)=>({ elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, tx, 0, 0, 1] });
		const sun = pt(100, 0, 0);
		const moon = pt(-100, 0, 0);
		const mars = pt(0, 100, 0);
		const mk = (a, b)=>({ isLine: true, visible: true, geometry: { attributes: { position: posAttr(a, b) } }, matrixWorld: ident(5), material: { color: { getHex: ()=>0xff0000 } } });
		const l1 = mk(sun, moon);
		const l2 = mk(sun, mars);
		const l3 = mk(pt(1, 2, 3), moon);   // 一头对不上行星:不要
		const grp = { visible: true, children: [{ children: [l1, {}] }, { children: [l2] }, { children: [l3] }] };
		[l1, l2, l3].forEach((l, i)=>{ l.parent = grp.children[i]; grp.children[i].parent = grp; });
		return {
			radius: 100,
			aspectGroup: grp,
			planetMap: new Map([['Sun', { position: sun }], ['Moon', { position: moon }], ['Mars', { position: mars }]]),
			chartObj: {
				aspects: { normalAsp: { Sun: { Exact: [{ id: 'Moon', asp: 180 }], Applicative: [], Separative: [] } } },
				chart: { objects: [{ id: 'Sun', lon: 10 }, { id: 'Mars', lon: 101 }, { id: 'Moon', lon: 190 }] },
			},
			lines: [l1, l2, l3],
		};
	}
	test('读出星盘上的相位线:两端对回行星、查相位(表里没有就按黄经差折算),世界坐标带上父节点的变换', ()=>{
		const a = fakeChart();
		const list = chartAspects(a);
		expect(list.map((x)=>[x.ids.join('-'), x.asp])).toEqual([['Sun-Moon', 180], ['Sun-Mars', 90]]);
		expect(list[0].freqs).toEqual([STRING_BASE_HZ, STRING_BASE_HZ * 2]);
		expect(list[1].freqs[1]).toBeCloseTo(STRING_BASE_HZ * 4 / 3, 6);
		expect(list[0].a).toEqual({ x: 105, y: 0, z: 0 });
		expect(lineEnds(a.lines[0]).b).toEqual({ x: -95, y: 0, z: 0 });
		a.aspectGroup.visible = false;   // 相位线关着:不拨
		expect(chartAspects(a)).toEqual([]);
		expect(chartAspects(null)).toEqual([]);
		expect(aspectBetween(a.chartObj, 'Moon', 'Sun')).toBe(180);
		expect(nearestAspect(350, 52)).toBe(60);
	});
	test('粗线(Line2):两端在 instanceStart / instanceEnd 里,position 是画线用的小方片,不能拿它当端点;组上记着是哪两颗就照它', ()=>{
		const at = (list)=>({ count: list.length, getX: (i)=>list[i][0], getY: (i)=>list[i][1], getZ: (i)=>list[i][2] });
		const line = { isLine2: true, visible: true, geometry: { attributes: { position: at([[-1, 2, 0], [1, 2, 0]]), instanceStart: at([[100, 0, 0]]), instanceEnd: at([[0, 0, -100]]) } }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.6, 0, 1] } };
		const mark = { isSprite: true, visible: true };
		const g = { visible: true, children: [line, mark], userData: { pair: ['Venus', 'Mars'] } }, grp = { visible: true, children: [g] };
		line.parent = g; g.parent = grp;
		const a = { radius: 100, aspectGroup: grp, planetMap: new Map(), chartObj: { aspects: { normalAsp: { Mars: { Exact: [{ id: 'Venus', asp: 60 }] } } } } };
		const [s] = chartAspects(a);
		expect([s.ids, s.asp]).toEqual([['Venus', 'Mars'], 60]);
		expect(s.a).toEqual({ x: 100, y: 1.6, z: 0 }); expect(s.b).toEqual({ x: 0, y: 1.6, z: -100 });
		mark.visible = false; g.visible = false;
		expect(chartAspects(a)).toEqual([]);
	});
	test('换了中心:拨的是那一套相位线,相位从那一套里查', ()=>{
		const at = (list)=>({ count: list.length, getX: (i)=>list[i][0], getY: (i)=>list[i][1], getZ: (i)=>list[i][2] });
		const line = { isLine: true, visible: true, geometry: { attributes: { position: at([[10, 0, 0], [0, 0, 30]]) } }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } }, grp = { visible: true, children: [line] };
		line.parent = grp;
		const a = { radius: 100, chartMode: 'helio', aspectGroup: { visible: true, children: [{}] }, chartObj: {}, pctrMode: { aspectGroup: grp, bodyMap: new Map([['Earth', { position: { x: 10, y: 0, z: 0 } }], ['Mars', { position: { x: 0, y: 0, z: 30 } }]]), state: { bodies: [{ id: 'Earth', lon: 0 }, { id: 'Mars', lon: 91 }], aspects: [{ a: 'Mars', b: 'Earth', aspect: 90 }] } } };
		expect(chartAspects(a).map((s)=>[s.ids, s.asp])).toEqual([[['Earth', 'Mars'], 90]]);
	});
	test('弦的抖动:两端不动、中间抖得最多、随时间衰减;抖的方向垂直于线与视线', ()=>{
		const A = { x: 0, y: 0, z: -2 };
		const B = { x: 1, y: 0, z: -2 };
		const side = wobbleSide(A, B, { x: 0.5, y: 0, z: 0 });
		expect(Math.abs(side.y)).toBeCloseTo(1, 6);
		const out = stringPoints(A, B, side, 1, new Float32Array((STRING_SEGS + 1) * 3));
		expect(out[1]).toBeCloseTo(0, 6);
		expect(out[STRING_SEGS * 3 + 1]).toBeCloseTo(0, 6);
		expect(Math.abs(out[(STRING_SEGS / 2) * 3 + 1])).toBeCloseTo(0.045, 4);
		expect(wobble(0)).toBe(1);
		expect(Math.abs(wobble(1))).toBeLessThan(0.05);
		expect(wobble(STRING_S + 0.1)).toBe(0);
	});
});

describe('与已有手势的衔接', ()=>{
	test('别的动作接走这一捏:不再拿它缩放;claim(用掉)的松手不当点选;引擎的按下先到、系统的捏合后到也不再接', ()=>{
		const on = {};
		const session = { visibilityState: 'visible', addEventListener(t, f){ on[t] = f; }, removeEventListener(t){ delete on[t]; } };
		const L = { hand: {}, gripSpace: { p: { x: -0.1, y: 1.3, z: -0.4 } } };
		const R = { hand: {}, gripSpace: { p: { x: 0.1, y: 1.3, z: -0.4 } } };
		const frame = { getViewerPose: ()=>({ transform: { position: { x: 0, y: 1.6, z: 0 } } }), getPose: (sp)=>(sp.p ? { transform: { position: sp.p } } : null) };
		const g = createHandGestures({ session });
		const pull = ()=>{
			let zoom = 1;
			g.frame(frame, {}, 1 / 72);
			for(let i = 1; i <= 40; i += 1){
				R.gripSpace.p = { x: 0.1 + 0.4 * i / 40, y: 1.3, z: -0.4 };
				zoom *= g.frame(frame, {}, 1 / 72).zoom;
			}
			R.gripSpace.p = { x: 0.1, y: 1.3, z: -0.4 };
			return zoom;
		};
		g.claim(R, true);   // 先接走
		on.selectstart({ inputSource: R });   // 系统的捏合事件后到
		on.selectstart({ inputSource: L });
		expect(pull()).toBe(1);   // 另一只手也捏着,R 拉开也不缩放
		expect(g.suppressed(R)).toBe(true);
		on.selectend({ inputSource: R });
		on.selectstart({ inputSource: R });   // 下一捏照常
		expect(g.suppressed(R)).toBe(false);
		expect(pull()).toBeGreaterThan(1.5);
		expect(g.zooming(R)).toBe(true);
		g.dispose();
	});
	test('手柄被接走一下(摘星 / 拨弦)不会从此点不了星;两手缩放中的手算「忙着」(摘星 / 拖太阳让给它)', ()=>{
		const on = {};
		const session = { visibilityState: 'visible', addEventListener(t, f){ on[t] = f; }, removeEventListener(t){ delete on[t]; } };
		const g = createHandGestures({ session });
		const stick = { gripSpace: { p: { x: 0, y: 1, z: -0.4 } } };
		on.selectstart({ inputSource: stick });
		g.claim(stick, true);
		on.selectend({ inputSource: stick });
		on.selectstart({ inputSource: stick });
		expect(g.suppressed(stick)).toBe(false);

		const L = { hand: {}, gripSpace: { p: { x: -0.1, y: 1.3, z: -0.4 } } };
		const R = { hand: {}, gripSpace: { p: { x: 0.1, y: 1.3, z: -0.4 } } };
		const frame = { getViewerPose: ()=>({ transform: { position: { x: 0, y: 1.6, z: 0 } } }), getPose: (sp)=>(sp.p ? { transform: { position: sp.p } } : null) };
		on.selectstart({ inputSource: L });
		on.selectstart({ inputSource: R });
		g.frame(frame, {}, 1 / 72);
		g.frame(frame, {}, 1 / 72);
		expect(g.zooming(L)).toBe(true);
		on.selectend({ inputSource: L });
		on.selectstart({ inputSource: L });
		expect(g.zooming(L)).toBe(false);
		g.dispose();
	});
	test('拨过正抖着的相位线(原线暂时藏起)还在相位线表里:能再拨、扫回来也响', ()=>{
		const posAttr = { count: 2, getX: (i)=>[100, -100][i], getY: ()=>0, getZ: ()=>0 };
		const line = { isLine: true, visible: false, userData: { questStrum: true }, geometry: { attributes: { position: posAttr } }, matrixWorld: { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } };
		const grp = { visible: true, children: [line] };
		line.parent = grp;
		const a = {
			radius: 100, aspectGroup: grp,
			planetMap: new Map([['Sun', { position: { x: 100, y: 0, z: 0 } }], ['Moon', { position: { x: -100, y: 0, z: 0 } }]]),
			chartObj: { aspects: { normalAsp: { Sun: { Exact: [{ id: 'Moon', asp: 180 }] } } } },
		};
		expect(chartAspects(a).length).toBe(1);
		delete line.userData.questStrum;   // 真被关掉的线:不拨
		expect(chartAspects(a).length).toBe(0);
	});
	test('信息卡直接打开某一颗(摘星):不切换锁定;已经开着的同一颗不重开', ()=>{
		const ins = createInspector({ pick: ()=>null, label: (t)=>t.key, detail: ()=>[], position: ()=>({ x: 0, y: 0, z: -1 }) });
		expect(ins.show(null)).toBe('none');
		expect(ins.show({ key: 'b:Sun' })).toBe('select');
		expect(ins.show({ key: 'b:Sun' })).toBe('same');
		expect(ins.locked).toBe(false);
	});
	test('第三页提示:天文馆讲摘星、拖太阳与面板上的新去处;星盘讲摘星与拨相位线', ()=>{
		expect(moreHintText('planetarium')).toMatch(/太阳|Sun/);
		expect(moreHintText('chart3d')).toMatch(/相位|aspect/i);
		expect(moreHintText('').length).toBeGreaterThan(0);
		// 两种语言都排得下两行(提示板按估算字宽排,超了会被截掉)
		const { setLang } = require('../questI18n');   // eslint-disable-line global-require
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			['planetarium', 'chart3d', ''].forEach((m)=>{
				[true, false].forEach((hands)=>{
					hintLines(moreHintText(m, hands), 38, HINT_W - 80).forEach((ln)=>expect(textWidth(ln, 38)).toBeLessThanOrEqual(HINT_W - 64));
					expect(/捏|[Pp]inch/.test(moreHintText(m, hands)) && !hands).toBe(false);      // 手柄没有「捏」
				});
			});
		});
		setLang('en');
	});
});

describe('拽星:往哪边收都算', ()=>{
	const star = { key: 'b:Venus' };
	const UP = { x: 0, y: Math.SQRT1_2, z: -Math.SQRT1_2 };      // 星在四十五度高
	const start = (dir = null)=>{ const r = rig(), p = createPluck({ session: r.session }); r.hand.gripSpace.p = { x: 0, y: 1.65, z: -0.45 }; p.begin(r.hand, star, dir); p.frame(r.frame, {}); return { r, p, go(x, y, z){ r.hand.gripSpace.p = { x, y, z }; return p.frame(r.frame, {}).map((e)=>e.type); } }; };
	test('星在高处,手往胸口拽八厘米:离头几乎没近,也摘得下来', ()=>{
		const { go } = start();
		expect(go(0, 1.59, -0.4)).toEqual(['pluck']);
	});
	test('顺着射线往回收也算;横着划过去不算(那是在拖)', ()=>{
		expect(start(UP).go(0, 1.6, -0.4)).toEqual(['pluck']);
		expect(start(UP).go(0.2, 1.66, -0.44)).toEqual([]);
		expect(start().go(0.2, 1.66, -0.47)).toEqual([]);
	});
	test('快快一拽,拽到一半手指就松了:也算;捏着没动、往外送的不算', ()=>{
		const a = start(); expect(a.go(0, 1.61, -0.43)).toEqual([]); expect(a.p.armed(a.r.hand).k).toBeGreaterThan(0.5);
		a.r.on.selectend({ inputSource: a.r.hand }); expect(a.p.frame(a.r.frame, {}).map((e)=>e.type)).toEqual(['pluck']); expect(a.p.suppressed(a.r.hand)).toBe(true);
		const b = start(); b.go(0, 1.65, -0.47); b.r.on.selectend({ inputSource: b.r.hand }); expect(b.p.frame(b.r.frame, {})).toEqual([]); expect(b.p.armed(b.r.hand)).toBeNull();
		// 拽了一半又送回去:人不想要了
		const c = start(); c.go(0, 1.61, -0.43); c.go(0, 1.63, -0.44); c.r.on.selectend({ inputSource: c.r.hand }); expect(c.p.frame(c.r.frame, {})).toEqual([]);
	});
	test('手柄:握把键直接到手上;拿着别的先放回;同一颗不重来', ()=>{
		const { r, p } = start();
		expect(p.take(r.hand, star)).toBe(true);
		expect(p.frame(r.frame, {}).map((e)=>[e.type, e.target.key])).toEqual([['pluck', 'b:Venus']]);
		expect(p.take(r.hand, star)).toBe(false);
		expect(p.take(r.hand, { key: 'b:Mars' })).toBe(true);
		expect(p.frame(r.frame, {}).map((e)=>[e.type, e.target.key])).toEqual([['drop', 'b:Venus'], ['pluck', 'b:Mars']]);
		expect(p.begin(r.hand, null)).toBe('return');
		expect(p.take(null, star)).toBe(false);
	});
});
