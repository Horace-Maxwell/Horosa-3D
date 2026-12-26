// 系统菜单盖上来 / 收掉各报一次;状态没变不重复报;回调出错不影响;释放后不再报
import { watchFocus } from '../xr/focus';

const fake = ()=>{
	const s = new EventTarget();
	s.visibilityState = 'visible';
	s.go = (v, tell = true)=>{ s.visibilityState = v; if(tell){ s.dispatchEvent(new Event('visibilitychange')); } };
	return s;
};

test('盖上来报一次、收掉报一次;盖着时再变成 hidden 不重复报', ()=>{
	const s = fake();
	const log = [];
	const f = watchFocus(s, { onAway: ()=>log.push('away'), onBack: ()=>log.push('back') });
	expect(f.away).toBe(false);
	s.go('visible-blurred');
	s.go('hidden');
	expect(f.away).toBe(true);
	s.go('visible');
	expect(log).toEqual(['away', 'back']);
	s.go('visible-blurred', false);      // 改了状态没报事件:每帧看一眼也认得
	f.look();
	expect(log).toEqual(['away', 'back', 'away']);
	f.dispose();                         // 还盖着就释放:停住的放开,补报一次
	expect(log).toEqual(['away', 'back', 'away', 'back']);
	s.go('visible');
	s.go('visible-blurred');
	expect(log.length).toBe(4);          // 释放后不再报
});

test('盖着的时候会话就结束了:释放时照样放开停住的,只放一次', ()=>{
	const s = fake();
	const log = [];
	const f = watchFocus(s, { onAway: ()=>log.push('away'), onBack: ()=>log.push('back') });
	s.go('visible-blurred');
	f.dispose();
	f.dispose();
	expect(log).toEqual(['away', 'back']);
});

test('回调抛错、会话没有监听接口:都不抛', ()=>{
	const s = fake();
	const f = watchFocus(s, { onAway: ()=>{ throw new Error('x'); } });
	expect(()=>s.go('visible-blurred')).not.toThrow();
	expect(f.away).toBe(true);
	const g = watchFocus({ visibilityState: 'visible-blurred' });
	g.look();
	expect(g.away).toBe(true);
	expect(()=>g.dispose()).not.toThrow();
	expect(watchFocus(null).away).toBe(false);
});
