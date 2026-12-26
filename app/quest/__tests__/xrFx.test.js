// 手势的声光反馈:音效合成(不带文件、不联网、可关)、捏合闪光、指尖星尘、防晕暗角;射线吸附
import { createSounds, createFlash, createDust, dustRate, TONES, FLASH_S, DUST_MIN_SPEED, readSoundPref, writeSoundPref, SOUND_KEY } from '../xr/xrFx';
import { magnetPick, HAND_WIDEN, STICK_WIDEN } from '../xr/magnet';
import { QUEST_STORAGE_KEYS } from '../questStorageKeys';

function fakeAudio(){
	const made = { osc: 0, started: [] };
	const param = ()=>({ setValueAtTime: jest.fn(), exponentialRampToValueAtTime: jest.fn() });
	const ctx = {
		currentTime: 0,
		state: 'running',
		destination: {},
		createOscillator(){ made.osc += 1; return { type: '', frequency: param(), connect: jest.fn(), start: (t)=>made.started.push(t), stop: jest.fn() }; },
		createGain(){ return { gain: param(), connect: jest.fn() }; },
		close: jest.fn(()=>Promise.resolve()),
		resume: jest.fn(()=>Promise.resolve()),
	};
	return { ctx, made };
}

describe('音效', ()=>{
	test('当场合成:每声的音数照表;关掉就不响;同一声隔太近只响一次', ()=>{
		const { ctx, made } = fakeAudio();
		let on = true;
		const s = createSounds({ enabled: ()=>on, makeContext: ()=>ctx });
		expect(s.play('select')).toBe(true);
		expect(made.osc).toBe(TONES.select.length);
		expect(s.play('select')).toBe(false);   // 同一刻再来一次
		ctx.currentTime = 1;
		expect(s.play('select')).toBe(true);
		on = false;
		ctx.currentTime = 2;
		expect(s.play('pinch')).toBe(false);
		expect(s.play('nope')).toBe(false);
		s.dispose();
		expect(ctx.close).toHaveBeenCalled();
		on = true;
		expect(s.play('pinch')).toBe(false);   // 释放后不再建
	});
	test('没有 WebAudio:不报错,也不再试', ()=>{
		const make = jest.fn(()=>null);
		const s = createSounds({ makeContext: make });
		expect(s.play('pinch')).toBe(false);
		expect(s.play('snap')).toBe(false);
		expect(make).toHaveBeenCalledTimes(1);
	});
	test('进沉浸时先建好、挂起的唤醒', ()=>{
		const { ctx } = fakeAudio();
		ctx.state = 'suspended';
		createSounds({ makeContext: ()=>ctx }).prime();
		expect(ctx.resume).toHaveBeenCalled();
	});
	test('头显摘下:整个停住,回来再接着;还没建过上下文的不建', ()=>{
		const { ctx } = fakeAudio();
		ctx.suspend = jest.fn(()=>Promise.resolve());
		const make = jest.fn(()=>ctx);
		const s = createSounds({ makeContext: make });
		s.hush(true);
		expect(make).not.toHaveBeenCalled();
		s.prime();
		s.hush(true);
		expect(ctx.suspend).toHaveBeenCalledTimes(1);
		s.hush(false);
		expect(ctx.resume).toHaveBeenCalled();
	});
	test('开关存在头显本机、缺省开;键登记在头显版存储键表里', ()=>{
		window.localStorage.removeItem(SOUND_KEY);
		expect(readSoundPref()).toBe(true);
		writeSoundPref(false);
		expect(readSoundPref()).toBe(false);
		writeSoundPref(true);
		expect(readSoundPref()).toBe(true);
		expect(QUEST_STORAGE_KEYS.some((k)=>k.key === SOUND_KEY && k.backup === false)).toBe(true);
	});
});

test('捏合闪光:扩开、淡掉,到时就灭;没起过不亮', ()=>{
	const f = createFlash();
	expect(f.step(0.016).on).toBe(false);
	f.start();
	const a = { ...f.step(0.02) };
	const b = { ...f.step(0.1) };
	expect(a.on && b.on).toBe(true);
	expect(b.scale).toBeGreaterThan(a.scale);
	expect(b.alpha).toBeLessThan(a.alpha);
	expect(f.step(FLASH_S).on).toBe(false);
	expect(f.step(0.016).on).toBe(false);
});

describe('指尖星尘', ()=>{
	test('手慢不撒;挥起来才撒,沿走过的线段撒开;停下后很快淡完', ()=>{
		expect(dustRate(DUST_MIN_SPEED * 0.9)).toBe(0);
		expect(dustRate(2)).toBeGreaterThan(0);
		let seed = 1;
		const rand = ()=>{ seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
		const d = createDust(36, rand);
		const dt = 1 / 72;
		let x = 0;
		for(let i = 0; i < 20; i += 1){ d.step(dt, { x, y: 1.2, z: -0.3 }); }   // 不动
		expect(Array.from(d.life).every((l)=>l === 0)).toBe(true);
		for(let i = 0; i < 40; i += 1){ x += 1.5 * dt; d.step(dt, { x, y: 1.2, z: -0.3 }); }   // 1.5 米 / 秒
		const lit = Array.from(d.life).filter((l)=>l > 0).length;
		expect(lit).toBeGreaterThan(5);
		for(let i = 0; i < 36; i += 1){
			if(d.life[i] > 0){
				expect(d.pos[i * 3]).toBeGreaterThan(-0.01);
				expect(d.pos[i * 3]).toBeLessThan(x + 0.01);
			}
		}
		let alive = true;
		for(let i = 0; i < 72 && alive; i += 1){ alive = d.step(dt, null); }
		expect(alive).toBe(false);
	});
	test('追踪断了再回来:不按跳过去的距离算速度', ()=>{
		const d = createDust(10, ()=>0.5);
		d.step(0.014, { x: 0, y: 0, z: 0 });
		d.step(0.014, null);
		d.step(0.014, { x: 1, y: 0, z: 0 });
		expect(d.speed).toBe(0);
		expect(Array.from(d.life).every((l)=>l === 0)).toBe(true);
	});
});

describe('射线吸附', ()=>{
	// 一颗星在正前方偏 a 度;pick 按 门槛 × widen 判
	const rayAt = (deg)=>({ origin: { x: 0, y: 0, z: 0 }, direction: { x: Math.sin(deg * Math.PI / 180), y: 0, z: -Math.cos(deg * Math.PI / 180) } });
	const makePick = (base = 3)=>jest.fn((ray, w = 1)=>{
		const off = Math.abs(Math.asin(ray.direction.x)) * 180 / Math.PI;
		return off <= base * w ? { key: 'star' } : null;
	});
	test('手柄:进门按原角度;已指着时偏到 1.8 倍以内不丢,再远才丢', ()=>{
		const pick = makePick();
		const m = magnetPick(pick);
		expect(m(rayAt(3.5), 'R')).toBe(null);
		expect(m(rayAt(2.5), 'R')).toEqual({ key: 'star' });
		expect(m(rayAt(3 * STICK_WIDEN - 0.2), 'R')).toEqual({ key: 'star' });
		expect(m(rayAt(3 * STICK_WIDEN + 0.2), 'R')).toBe(null);
		expect(m(rayAt(3.5), 'R')).toBe(null);   // 丢了以后回到原门槛
	});
	test('空手:进门放宽;两只手各吸各的', ()=>{
		const m = magnetPick(makePick());
		expect(m(rayAt(3 * HAND_WIDEN - 0.1), 'L', true)).toEqual({ key: 'star' });
		expect(m(rayAt(3 * HAND_WIDEN - 0.1), 'R', false)).toBe(null);
		expect(m(rayAt(3 * HAND_WIDEN * STICK_WIDEN - 0.2), 'L', true)).toEqual({ key: 'star' });
	});
	test('吸着时只扫一遍:放宽范围里最近的仍是它就不再按原角度拾', ()=>{
		const pick = makePick();
		const m = magnetPick(pick);
		m(rayAt(1), 'R');
		pick.mockClear();
		expect(m(rayAt(4), 'R')).toEqual({ key: 'star' });
		expect(pick).toHaveBeenCalledTimes(1);
	});
	test('放宽后拾到的是另一颗:不算吸住', ()=>{
		let n = 0;
		const m = magnetPick((ray, w)=>{ n += 1; return w > 1.5 ? { key: 'other' } : (n === 1 ? { key: 'star' } : null); });
		expect(m(rayAt(0), 'R')).toEqual({ key: 'star' });
		expect(m(rayAt(0), 'R')).toBe(null);
	});
});
