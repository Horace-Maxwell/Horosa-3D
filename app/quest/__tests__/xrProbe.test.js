// 测试探针:平时(没有探针对象)什么都不挂、不改音效;模拟头显放了探针才挂读数、瞄准与音效记录,退出时撤掉
import { xrProbe, attachProbe } from '../xr/xrProbe';

const sounds = ()=>{
	const played = [];
	return { played, play(k){ played.push(k); return true; }, note(f){ played.push(f); }, strum(fs, key){ played.push(key); } };
};

afterEach(()=>{ delete window.__horosaXRProbe; });

test('没有探针对象:不挂、音效原样', ()=>{
	expect(xrProbe()).toBe(null);
	const s = sounds();
	const play = s.play;
	const detach = attachProbe(xrProbe(), { engine: 'three', sounds: s });
	expect(s.play).toBe(play);
	expect(()=>detach()).not.toThrow();
});

test('有探针:读数、pick / posOf / dirOf、音效记一笔(照样放),退出撤掉', ()=>{
	window.__horosaXRProbe = {};
	const p = xrProbe();
	const s = sounds();
	const target = { key: 'b:Sun', item: {} };
	const adapter = {
		pick: (ray)=>(ray.direction.z < -0.9 ? target : null),
		label: ()=>({ title: '太阳' }),
		position: ()=>({ x: 0, y: 1.6, z: -10 }),
	};
	const detach = attachProbe(p, {
		engine: 'three', adapter, sounds: s,
		toWorldRay: (d)=>({ origin: { x: 0, y: 1.6, z: 0 }, direction: d }),
		toRefPos: (w)=>w,
		head: ()=>({ x: 0, y: 1.6, z: 0 }),
		read: ()=>({ held: null }),
		extra: { hello: ()=>1 },
	});
	expect(p.engine).toBe('three');
	expect(p.read()).toEqual({ held: null });
	expect(p.hello()).toBe(1);
	expect(p.pick({ x: 0, y: 0, z: -1 })).toEqual({ key: 'b:Sun', title: '太阳', kicker: '' });
	expect(p.pick({ x: 1, y: 0, z: 0 })).toBe(null);
	expect(p.posOf('b:Sun')).toEqual({ x: 0, y: 1.6, z: -10 });
	expect(p.dirOf('b:Sun')).toEqual({ x: 0, y: 0, z: -1 });
	expect(p.dirOf('b:Moon')).toBe(null);   // 没 pick 见过的不知道
	s.play('grab');
	s.note(523.25);
	s.strum([196, 392], 'Sun-Moon-0');
	expect(p.sounds).toEqual(['grab', 'note:523', 'strum:Sun-Moon-0']);
	expect(s.played).toEqual(['grab', 523.25, 'Sun-Moon-0']);
	detach();
	expect(p.engine).toBe(null);
	expect(p.read).toBeUndefined();
	expect(p.hello).toBeUndefined();
	expect(p.pick).toBeUndefined();
});
