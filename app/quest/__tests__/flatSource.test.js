// 平面盘看着天的时候,怎么知道人改了时刻、地点、命盘(skySource / ballSource 的 hold 与 moved)
import { ballSource, skySource } from '../xr/flat/source';

test('天文馆:从化盘那一刻起记着;过场里拨了时刻、换了地方都看得出,只报一回;天自己走的一点点不算', ()=>{
	let at = { gpsLat: 40.4, gpsLon: -80 }; const engine = { jd: 2461397.5 }, held = [], sky = { engine, scn: {}, bridge: { placeOf: ()=>at } };
	const s = skySource(sky, { bridge: {}, play: { away: (w)=>held.push(`away:${w}`), back: (w)=>held.push(`back:${w}`) }, before: ()=>held.push('before') });
	expect(s.moved()).toBe(false);      // 没开着盘
	s.hold(false); held.length = 0; s.hold(true); expect(held).toEqual(['before', 'away:flat']);
	engine.jd += 1; expect(s.moved()).toBe(true); expect(s.moved()).toBe(false);      // 还没落定就拨了一天
	engine.jd += 0.3 / 86400; expect(s.moved()).toBe(false);
	at = { gpsLat: 31.2, gpsLon: 121.5 }; expect(s.moved()).toBe(true); expect(s.moved()).toBe(false);
	s.hold(false); expect(held[2]).toBe('back:flat'); engine.jd += 3; s.hold(true); expect(s.moved()).toBe(false);      // 下一回重新起算
});
test('3D 星盘:停在命盘那一刻;换了命盘才算动过', ()=>{
	let f = { a: 1 }; const did = [], e = { playing: true, offset: 3, stop: ()=>did.push('stop'), setOffset: (n)=>did.push(n) };
	const s = ballSource({ main: ()=>({ props: { fields: f } }), engine: ()=>e }, ()=>null);
	s.hold(true); expect(did).toEqual(['stop', 0]); expect(s.moved()).toBe(false); f = { a: 2 }; expect(s.moved()).toBe(true); expect(s.moved()).toBe(false); s.hold(false); expect(s.moved()).toBe(false);
	// 拨球上的时刻、放着走:要先放回立体;停下、回到命盘那一刻、翻方向不用
	expect(['local:play', 'time:+ball:day', 'time:-ball:hour', 'ball:track:time', 'ball:nudge:10', 'ball:play:day'].map(s.needsSky)).toEqual([true, true, true, true, true, true]);
	expect(['ball:play:stop', 'ball:play:origin', 'ball:play:back', 'ball:track:tilt', 'flat:guolao', 'tab:time'].map(s.needsSky)).toEqual([false, false, false, false, false, false]);
});
