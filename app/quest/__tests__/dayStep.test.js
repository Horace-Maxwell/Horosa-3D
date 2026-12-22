// 「一天一步」:每步恰好一个恒星日,画的正好是那一刻;没到时候不跑;中途改了时刻从新的起;天色一律按夜里,停下就恢复。
import { createDayStep, DAY_STEP_SPEED, SIDEREAL_S, STEP_MS } from '../xr/dayStep';

const T = (s)=>({ s, clone(){ return T(this.s); }, addSecond(n){ this.s += n; } });
// 天文馆的那一下:已过几秒 = 现在 − 起播墙钟,不小于 0
const frame = (inst, now)=>{ const t = inst.playbackAnchorTime.clone(); t.addSecond(inst.state.speed * Math.max(0, (now - inst.playbackAnchorMs) / 1000)); return t.s; };

test('每 200 毫秒一步、一步一个恒星日;其余各帧不跑;一秒写一次页面时刻', ()=>{
	const inst = { state: { speed: DAY_STEP_SPEED }, playbackAnchorTime: T(1000), playbackAnchorMs: 50 };
	const d = createDayStep(inst);
	expect(d.on()).toBe(true);
	const drawn = [];
	const wrote = [];
	for(let now = 50; now < 50 + 13 * 180; now += 13){
		if(d.due(now)){
			drawn.push(frame(inst, now + 0.4));       // 天文馆自己再取一次钟,晚了零点几毫秒也不许差出去
			if(inst.playbackLastStateMs === 0){ wrote.push(now); }
		}
	}
	expect(drawn.length).toBeGreaterThanOrEqual(11);
	expect(drawn.length).toBeLessThanOrEqual(Math.ceil(13 * 180 / STEP_MS) + 1);
	drawn.forEach((s, i)=>expect(s).toBeCloseTo(1000 + i * SIDEREAL_S, 3));
	expect(wrote.length).toBe(2);
});

test('播着时改了时刻(拖太阳、跳到某天):从新的时刻接着一步步走', ()=>{
	const inst = { state: { speed: DAY_STEP_SPEED }, playbackAnchorTime: T(0), playbackAnchorMs: 0 };
	const d = createDayStep(inst);
	d.due(0); d.due(STEP_MS);
	inst.playbackAnchorTime = T(5e6);
	expect(d.due(STEP_MS + 5)).toBe(true);
	expect(frame(inst, STEP_MS + 5)).toBe(5e6);
	expect(d.due(STEP_MS * 2 + 5)).toBe(true);
	expect(frame(inst, STEP_MS * 2 + 5)).toBeCloseTo(5e6 + SIDEREAL_S, 3);
	inst.state.speed = 3600;
	expect(d.on()).toBe(false);
});

test('天色:这一档里一律按夜里画,别的档照原样;换渲染器重装,收起后不留', ()=>{
	const inst = { state: { speed: DAY_STEP_SPEED } };
	const seen = [];
	class R { updateSky(data){ seen.push([this, data && data.sky ? data.sky.mode : undefined]); } }
	const a = new R();
	const d = createDayStep(inst);
	d.sky(a); d.sky(a);
	a.updateSky({ sky: { mode: 'day', moonPhase: 3 } });
	a.updateSky(null);
	inst.state.speed = 0;
	a.updateSky({ sky: { mode: 'day' } });
	expect(seen).toEqual([[a, 'night'], [a, 'night'], [a, 'day']]);
	const b = new R();
	d.sky(b);
	expect(Object.keys(a)).toEqual([]);
	expect(Object.keys(b)).toEqual(['updateSky']);
	d.dispose();
	expect(Object.keys(b)).toEqual([]);
});
