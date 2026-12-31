// 3D 星盘「简洁」画法在头显里:站在球心看,行星名牌不压四轴的字,也互不相压;捧在面前时只核对照球心排的那一遍(从外面看的远近不归它管)。真的 Astro3D、真盘;再把整圈行星一度一度转过去,让每颗都从四轴边上过一遍。
import * as THREE from 'three';
import * as AstroConst from '../../constants/AstroConst';
import { plainTarget, rowLabels } from '../xr/skyball/plainLook';
import { AXIS_GAP, hangOf, pushApart, spreadTags, tagLaps as lapsOf } from '../xr/skyball/plainTags';
import { applyLabelSides } from '../xr/threeXR';
import { CHARTS, plainEngine, setup, writtenPens } from './helpers/plainWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return Object.assign({}, m.exports, jest.requireActual('./helpers/fatLines').fatLines(m.exports));
});
let pens;
beforeEach(()=>{ localStorage.clear(); pens = writtenPens(); });
afterEach(()=>{ pens.mockRestore(); });

const BASE = AstroConst.DEFAULT_OBJECTS, ALL = AstroConst.LIST_POINTS, ANGLES = ['Asc', 'Desc', 'MC', 'IC'], RAD = Math.PI / 180;
/** 除了四轴,整圈行星往前转几度 */
const turned = (chart, deg)=>({ ...chart, chart: { ...chart.chart, objects: chart.chart.objects.map((o)=>{ if(ANGLES.includes(o.id)){ return o; } const lon = (o.lon + deg + 360) % 360; return { ...o, lon, signlon: lon % 30 }; }) } });
const lone = (chart, id, near, off)=>({ ...chart, chart: { ...chart.chart, objects: chart.chart.objects.map((o)=>{ if(o.id !== id){ return o; } const lon = (chart.chart.objects.find((x)=>x.id === near).lon + off + 360) % 360; return { ...o, lon, signlon: lon % 30 }; }) } });
/** 会话每帧替它做的:四轴的字按站在里面 / 捧在面前挂好,停稳了重排 */
const frame = (w)=>{ rowLabels(w.a, w.seen); w.light.step(); applyLabelSides(w.a.scene, w.inside, w.touched); };      // 先后与会话里一样:标记 → step → 清点时才挂上去
const sit = (w)=>{ for(let i = 0; i < 3; i += 1){ frame(w); } };
const tagLaps = (a)=>lapsOf(a, hangOf(a));
function world({ up = false, inside = true, ...o } = {}){
	const a = plainEngine(THREE, { ...o, opt: { '天顶朝上': up } }), t = plainTarget(a, ()=>true, ()=>{}), resume = t.suspend(), shell = new THREE.Group();
	shell.scale.setScalar(1 / a.radius); shell.add(a.scene); shell.updateMatrixWorld(true);
	const w = { a, t, light: t.light, shell, inside, seen: {}, touched: new Set(), close: ()=>{ shell.remove(a.scene); resume(); } };
	sit(w);
	return w;
}
const badge = (a, id)=>a.planetMap.get(id).userData.tag.badge;
const spots = (a)=>Object.fromEntries([...a.planetMap.keys()].sort().map((id)=>[id, badge(a, id).position.toArray().map((x)=>+x.toFixed(4))]));
/** 没让开以前的样子 */
const plainly = (a)=>{ a.planetMap.forEach((g)=>a.placeLabel(g, 0)); return tagLaps(a); };
const dir = (o)=>o.getWorldPosition(new THREE.Vector3()).normalize();

test('北交点正好在下降点边上、「天顶朝上」开着:原来度数压着 Dsc,现在让开了;放平也一样', ()=>{
	[true, false].forEach((up)=>[-3, -1, 0, 2, 4].forEach((off)=>{
		const w = world({ up, chart: lone(CHARTS.north, 'North Node', 'Desc', off) });
		expect(tagLaps(w.a)).toEqual([]);
		if(Math.abs(off) < 3){ expect(plainly(w.a).some((x)=>x.includes('axis') && x.includes('North Node'))).toBe(true); }
		w.close();
	}));
});
['north', 'south'].forEach((place)=>[false, true].forEach((up)=>[true, false].forEach((inside)=>test(`${place}${up ? ' · 天顶朝上' : ''} · ${inside ? '站在里面' : '捧在面前(照球心排的那一遍)'}:整圈行星转一遍,每颗都从四轴边上过,一处不叠;挪得不远`, ()=>{
	const w = world({ up, inside, chart: CHARTS[place] });
	let had = 0, most = 0;
	for(let k = 0; k < 90; k += 3){
		w.a.setParams(setup({ chart: turned(CHARTS[place], k) }));
		expect(w.light.stars.hang).toBe(inside ? -AXIS_GAP : 0.5); sit(w);
		expect([k, tagLaps(w.a)]).toEqual([k, []]);
		const now = [...w.a.planetMap.keys()].map((id)=>[id, dir(badge(w.a, id))]);
		had += plainly(w.a).length;
		now.forEach(([id, v])=>{ most = Math.max(most, v.angleTo(dir(badge(w.a, id))) / RAD); });
	}
	expect(had).toBeGreaterThan(10); expect(most).toBeLessThan(10.1);
	w.close();
}))));
test('站进去、捧出来:四轴的字换了挂法,停稳了重排,两头都不叠;来回一趟回到原样', ()=>{
	const w = world({ up: true, chart: lone(CHARTS.north, 'North Node', 'Desc', 1) }), first = spots(w.a);
	w.inside = false; sit(w); expect(tagLaps(w.a)).toEqual([]);
	w.inside = true; sit(w); expect(tagLaps(w.a)).toEqual([]); expect(spots(w.a)).toEqual(first);
	w.close();
});
test('全部星体都画上:四轴的字一个不被压', ()=>{
	['north', 'south'].forEach((place)=>[false, true].forEach((up)=>{ const w = world({ up, planets: ALL, chart: CHARTS[place] }); expect(tagLaps(w.a)).toEqual([]); w.close(); }));
});
test('四轴的字与没压着谁的名牌一动不动;重排几遍都一样;引线跟着名牌', ()=>{
	const w = world({ up: true, chart: lone(CHARTS.north, 'North Node', 'Desc', 1) }), axes = ()=>w.a.axesGroup.children.filter((o)=>o.isSprite).map((o)=>o.position.toArray()), was = axes(), now = spots(w.a);
	spreadTags(w.a, w.light.stars.hang); w.light.stars.names(); expect(spots(w.a)).toEqual(now); expect(axes()).toEqual(was);
	const t = w.a.planetMap.get('North Node').userData.tag, end = t.stem.geometry.getAttribute('position');
	expect([end.getX(1), end.getY(1), end.getZ(1)].map((x)=>x.toFixed(3))).toEqual([t.badge.position.x * 0.55, t.badge.position.y * 0.45, t.badge.position.z * 0.55].map((x)=>x.toFixed(3)));
	plainly(w.a); const home = spots(w.a), moved = Object.keys(now).filter((id)=>`${now[id]}` !== `${home[id]}`);
	expect(moved).toContain('North Node'); expect(moved.length).toBeLessThan(Object.keys(now).length / 2);
	w.close();
});
test('不开星名也让;开着「天顶朝上」、球在手里歪过去,停稳了重排;人左右转不重排', ()=>{
	const w = world({ chart: lone(CHARTS.north, 'North Node', 'Desc', 1) });
	expect(w.a.chartOpt['星名']).toBeFalsy(); w.light.step();
	w.a.applyOption('天顶朝上', true); sit(w); expect(tagLaps(w.a)).toEqual([]);
	w.shell.rotation.z = 1.1; w.shell.updateMatrixWorld(true); w.light.step(); w.light.step(); expect(tagLaps(w.a)).toEqual([]);
	const runs = jest.spyOn(w.light.stars, 'names'); w.light.step(); w.light.step(); expect(runs).not.toHaveBeenCalled();
	w.shell.rotation.set(0, 0, 0); w.shell.updateMatrixWorld(true); w.light.step(); w.light.step(); runs.mockClear();
	w.shell.rotation.y = 2; w.shell.updateMatrixWorld(true); w.light.step(); w.light.step(); expect(runs).not.toHaveBeenCalled(); expect(tagLaps(w.a)).toEqual([]);
	w.close();
});
test('算的四轴字牌位置与真挂上去的一致(隔开几倍字高同一个数)', ()=>{
	const w = world(); rowLabels(w.a, {});
	w.a.axesGroup.children.filter((o)=>o.isSprite).forEach((o)=>expect(o.userData.labelSide).toEqual({ side: 'above', gap: AXIS_GAP }));
	w.close();
});
test('正头顶、正脚下分不出横竖:照样推得开,不出 NaN;完全重合的两块也分得开', ()=>{
	[[0, 1, 0], [0, -1, 0], [0, 0, -1]].forEach((at)=>{
		const v = new THREE.Vector3(...at), list = [{ v: v.clone(), w: 2, h: 2.4, fixed: true }, { v: v.clone(), w: 3, h: 3.4 }, { v: v.clone(), w: 3, h: 3.4 }];
		pushApart(list);
		list.forEach((t)=>expect(t.v.length()).toBeCloseTo(1, 6)); expect(list[0].v.toArray()).toEqual(v.toArray());
		expect(list[1].v.angleTo(v) / RAD).toBeGreaterThan(4); expect(list[2].v.angleTo(v) / RAD).toBeGreaterThan(4); expect(list[1].v.angleTo(list[2].v) / RAD).toBeGreaterThan(5);
	});
});
test('四轴的字重建(开关四角连线、换文本颜色):没有一帧按错的挂法排', ()=>{
	const w = world({ up: true, chart: lone(CHARTS.north, 'North Node', 'Desc', 1) }), hangs = [], names = w.light.stars.names.bind(w.light.stars);
	w.light.stars.names = ()=>{ names(); hangs.push(w.light.stars.hang); };
	w.a.applyOption('文本颜色', '#88ff00'); for(let i = 0; i < 40; i += 1){ frame(w); }
	expect(hangs.length).toBeGreaterThan(0); expect(hangs.every((x)=>x === -AXIS_GAP)).toBe(true); expect(tagLaps(w.a)).toEqual([]);
	w.close();
});
test('没挪动的引线不重写;重排了就叫会话当帧重清点', ()=>{
	const w = world({ up: true, chart: lone(CHARTS.north, 'North Node', 'Desc', 1) }), stems = ()=>[...w.a.planetMap.values()].map((g)=>g.userData.tag.stem.geometry.getAttribute('position').version), was = stems();
	w.light.stars.names(); w.light.stars.names(); expect(stems()).toEqual(was);
	const { mark } = w.light; w.inside = false; sit(w); expect(w.light.mark).not.toBe(mark);
	w.close();
});
test('极区里两条轴的字只隔八度、一颗星夹在中间:改往上下让,推得开', ()=>{
	const at = (x, y = 0)=>new THREE.Vector3(Math.sin(x * RAD), Math.sin(y * RAD), -Math.cos(x * RAD)).normalize();
	[7, 8, 9, 10].forEach((gap)=>[1, gap / 2, gap - 1].forEach((x)=>{
		const list = [{ v: at(0), w: 2.3, h: 2.4, fixed: true }, { v: at(gap), w: 2.3, h: 2.4, fixed: true }, { v: at(x, 0.5), w: 2.9, h: 3.4 }];
		pushApart(list);
		const [p, q, t] = list.map((o)=>[Math.asin(o.v.x) / RAD, Math.asin(o.v.y) / RAD]);
		[p, q].forEach((f)=>expect(Math.abs(f[0] - t[0]) > 5.1 || Math.abs(f[1] - t[1]) > 5.7).toBe(true));
	}));
});
