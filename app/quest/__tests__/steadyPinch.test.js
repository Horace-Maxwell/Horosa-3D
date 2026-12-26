// 捏合防抖:头显误报的「松开又捏上」不往下传;真松开照传,晚不了几帧;手柄原样过
import { steadySession, WAIT_MS } from '../xr/steadyPinch';

class FakeEvent extends Event{ constructor(type, o){ super(type); Object.assign(this, o); } }
const world = ()=>{
	const s = new EventTarget(), heard = [], hand = { hand: new Map([['thumb-tip', 'T'], ['index-finger-tip', 'I']]) }, pad = { hand: null }, w = { now: 0, gap: 0.012, s, heard, hand, pad };
	s.visibilityState = 'visible';
	w.steady = steadySession(s, { add: (t, f)=>s.addEventListener(t, f), remove: (t, f)=>s.removeEventListener(t, f), clock: ()=>w.now, Event: FakeEvent });
	['selectstart', 'select', 'selectend'].forEach((t)=>s.addEventListener(t, (e)=>heard.push(`${t}${e.inputSource === pad ? '(柄)' : ''}`)));
	const frame = { getJointPose: ()=>(w.gap === null ? null : { transform: { position: { x: w.gap, y: 0, z: 0 } } }) };
	w.raw = (type, src = hand)=>s.dispatchEvent(new FakeEvent(type, { inputSource: src, frame }));
	w.run = (ms, gap)=>{ if(gap !== undefined){ w.gap = gap; } const end = w.now + ms; while(w.now < end){ w.now += 14; w.steady.frame(frame); } };
	w.down = ()=>w.raw('selectstart'); w.up = ()=>{ w.raw('select'); w.raw('selectend'); };
	return w;
};
test('一直捏着、中间误报几回松开(真机录下来的间隔):只当捏了一下', ()=>{
	const w = world();
	w.down(); w.run(300);
	[72, 42, 14, 28, 91, 65, 43, 60, 99, 123].forEach((ms)=>{ w.up(); w.run(ms - 14, 0.018); w.down(); w.run(200); });
	expect(w.heard).toEqual(['selectstart']);
	w.up(); w.run(42, 0.05);
	expect(w.heard).toEqual(['selectstart', 'select', 'selectend']);
});
test('手指真的分开:下一帧就放行', ()=>{
	const w = world(); w.down(); w.run(100); w.up(); expect(w.heard).toHaveLength(1); w.run(14, 0.04);
	expect(w.heard).toEqual(['selectstart', 'select', 'selectend']);
});
test('松了但手指没怎么分开、看不见指尖:最多等一小会儿', ()=>{
	[0.018, null].forEach((g)=>{ const w = world(); w.down(); w.run(100); w.up(); w.run(WAIT_MS - 28, g); expect(w.heard).toHaveLength(1); w.run(42, g); expect(w.heard).toHaveLength(3); });
});
test('真的连捏两下(手指分开过):两下都算', ()=>{
	const w = world(); w.down(); w.run(90); w.up(); w.run(60, 0.04); w.down(); w.run(80, 0.011); w.up(); w.run(40, 0.05);
	expect(w.heard).toEqual(['selectstart', 'select', 'selectend', 'selectstart', 'select', 'selectend']);
});
test('手柄不等;系统收走的那一捏(没有 select)立刻照传', ()=>{
	const w = world(); w.raw('selectstart', w.pad); w.raw('select', w.pad); w.raw('selectend', w.pad);
	expect(w.heard).toEqual(['selectstart(柄)', 'select(柄)', 'selectend(柄)']);
	w.down(); w.raw('selectend'); expect(w.heard.slice(3)).toEqual(['selectstart', 'selectend']);
});
test('系统菜单盖上来:压着的那一下马上放行;手不见了就丢掉', ()=>{
	const w = world(); w.down(); w.run(50); w.up(); w.s.visibilityState = 'visible-blurred'; w.run(14, 0.012); expect(w.heard).toHaveLength(3);
	const u = world(); u.down(); u.run(50); u.up(); u.s.dispatchEvent(new FakeEvent('inputsourceschange', { removed: [u.hand] })); u.run(400); expect(u.heard).toEqual(['selectstart']);
});
test('不支持的环境不装', ()=>{ expect(steadySession({}, { add(){}, remove(){}, Event: FakeEvent })).toBe(null); expect(steadySession(new EventTarget(), { add(){}, remove(){}, Event: null })).toBe(null); });
