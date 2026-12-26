// 宫头线:每帧就地算的宫头与瑞士星历一致;没有式子的宫制照服务给的两回推过去;线过黄极不断头;快放时一帧一帧匀着走
import swiss from './helpers/cuspsSwiss.json';
import { cuspsOf, SYSTEMS, LiveCusps, meets, arc, spin } from '../xr/sky/liveCusps';
import { HOUSE_SYSTEM_OPTIONS } from '../../constants/AstroConst';
import { apply, fromSpherical, wrap180, norm360, angleBetween } from '../../components/planetarium/sky/vec';

const off = (a, b)=>Math.max(...a.map((x, i)=>Math.abs(wrap180(x - b[i]))));
test('二十一种宫制逐个与瑞士星历对过:三个纬度、四个恒星时', ()=>{
	const seen = new Set();
	swiss.forEach(([code, ramc, lat, eps, want])=>{ const got = cuspsOf(code, ramc, lat, eps); seen.add(code); expect([code, ramc, lat, got && off(got, want) < 0.001]).toEqual([code, ramc, lat, true]); });
	expect([...seen].sort((a, b)=>a - b)).toEqual(Object.keys(SYSTEMS).map(Number).sort((a, b)=>a - b));
	Object.keys(SYSTEMS).forEach((k)=>expect(HOUSE_SYSTEM_OPTIONS.some((o)=>o.value === Number(k))).toBe(true));
});
test('极圈里头、没有式子的宫制、不认得的号:不硬算', ()=>{
	expect(cuspsOf(3, 40, 70, 23.44)).toBe(null); expect(cuspsOf(4, 40, -68, 23.44)).toBe(null); expect(cuspsOf(12, 40, 70, 23.44)).toHaveLength(12);
	[17, 18, 23, 24, 99, -1].forEach((c)=>expect(cuspsOf(c, 40, 30, 23.44)).toBe(null));
});
const sceneAt = (sec, lat = 40.7)=>({ jd: 2461000 + sec / 86400, lst: norm360(100 + sec * 360 / 86164.09), eps: 23.44, observer: { lat, lon: -74 } });
test('一秒一小时地放:每帧挪得匀,没有哪一帧停住或猛跳(原先一秒跳一次十五度)', ()=>{
	const live = new LiveCusps(), steps = [];
	let was = null;
	for(let f = 0; f < 144; f += 1){ const list = live.at(sceneAt(f * 50), 1, null, 0, f * 14); if(was){ steps.push(wrap180(list[9] - was[9])); } was = list; }
	expect(Math.min(...steps)).toBeGreaterThan(0.1); expect(Math.max(...steps)).toBeLessThan(0.3);
});
test('服务给的宫制:两回之间推着走,新的来了不跳,并过去以后就是服务说的那个数', ()=>{
	const live = new LiveCusps(), truth = (sec)=>cuspsOf(1, sceneAt(sec).lst, 40.7, 23.44), jump = [], miss = [];
	let given = null, jd = 0, was = null;
	for(let f = 0; f < 360; f += 1){
		const sec = f * 8.4, s = sceneAt(sec);
		if(f % 72 === 0){ given = truth(sec); jd = s.jd; }
		const list = live.at(s, 23, given, jd, f * 14);
		if(was && f > 130){ jump.push(off(list, was)); miss.push(off(list, truth(sec))); }
		was = list;
	}
	expect(Math.max(...jump)).toBeLessThan(0.12); expect(Math.max(...miss)).toBeLessThan(0.6);
	expect(live.at(sceneAt(359 * 8.4), 23, null, 0, 6000)).toBe(null);           // 服务收回了:不留着旧的
});
test('按整座分宫的不推:座与座之间没有半路', ()=>{
	const live = new LiveCusps(), a = Array.from({ length: 12 }, (_, i)=>i * 30), b = a.map((x)=>norm360(x + 30));
	live.at(sceneAt(0), 24, a, sceneAt(0).jd, 0);
	expect(live.at(sceneAt(3600), 24, b, sceneAt(3600).jd, 1000)).toEqual(b); expect(live.at(sceneAt(5000), 24, b, sceneAt(3600).jd, 1300)).toEqual(b);
});
test('换了地点或宫制:从头来,不拿旧的去推', ()=>{
	const live = new LiveCusps(), a = cuspsOf(1, 100, 40.7, 23.44), b = cuspsOf(1, 100, 10, 23.44);
	live.at(sceneAt(0), 23, a, sceneAt(0).jd, 0);
	expect(live.at(sceneAt(1, 10), 23, b, sceneAt(1).jd, 100)).toEqual(b);
});
test('线两头接在黄极上,过宫头', ()=>{
	const half = arc(-90, 90), list = cuspsOf(3, 100, 40.7, 23.44);
	expect(meets(list)).toBe(true);
	list.forEach((lon)=>{
		const line = half.map((v)=>apply(spin(lon), v));
		expect(angleBetween(line[0], [0, 0, -1])).toBeLessThan(1e-9); expect(angleBetween(line[line.length - 1], [0, 0, 1])).toBeLessThan(1e-9);
		expect(angleBetween(line[9], fromSpherical(lon, 0))).toBeLessThan(1e-9);
	});
});
test('换地方、换宫制时手上还是原来那一份:不报错,先不画,等新的来;自己算得出的当场就有', ()=>{
	const at = (lat, lst = 100)=>({ jd: 2461396.5, lst, eps: 23.44, observer: { lat, lon: 10 } }), old = Array.from({ length: 12 }, (_, i)=>i * 30 + 3), neu = old.map((x)=>x + 5), L = new LiveCusps();
	expect(L.at(at(40), 1, old, 2461396.5, 0)).not.toBeNull(); expect(L.own).toBe(true);
	expect(L.at(at(69.6), 1, old, 2461396.5, 10)).toBeNull(); expect(L.own).toBe(false);                    // 进了极圈,要问服务
	expect(L.at(at(69.6, 101), 1, old, 2461396.5, 20)).toBeNull();
	expect(L.at(at(69.6, 101), 1, neu, 2461396.5, 30)).toEqual(neu);
	expect(L.at(at(69.6, 101), 17, neu, 2461396.5, 40)).toBeNull(); expect(L.at(at(69.6, 101), 17, old, 2461396.5, 50)).toEqual(old);
	expect(L.at(at(40, 101), 17, old, 2461396.5, 60)).toBeNull();
});
