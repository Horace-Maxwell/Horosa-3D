// 3D 星盘「简洁」画法捧在面前:照眼睛此刻看到的样子,行星名牌、四轴的字一处不叠,盖住的圈上的字退淡;转着的时候一点点滑,不跳;走进球里、退出都放回原样。真的 Astro3D、真盘,字的放大也是真的那一套。
import * as THREE from 'three';
import * as AstroConst from '../../constants/AstroConst';
import { plainTarget, rowLabels } from '../xr/skyball/plainLook';
import { hangOf, tagLaps } from '../xr/skyball/plainTags';
import { applyLabelSides } from '../xr/threeXR';
import { createLegibility } from '../xr/legible3';
import { CHARTS, plainEngine, setup, writtenPens } from './helpers/plainWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return Object.assign({}, m.exports, jest.requireActual('./helpers/fatLines').fatLines(m.exports));
});
let pens;
beforeEach(()=>{ localStorage.clear(); pens = writtenPens(); });
afterEach(()=>{ pens.mockRestore(); });

const ALL = AstroConst.LIST_POINTS, RAD = Math.PI / 180, DT = 1 / 72, BALL = [0, 1.4, -1.25], R = 0.55;
/** 一帧:与会话里一样的先后(标记 → step → 隔几帧清点一回:挂法、粗线、放大) */
function frame(w, n = 1){
	for(let i = 0; i < n; i += 1){
		rowLabels(w.a, w.seen); w.t.step(w.ctx); w.shell.updateMatrixWorld(true);
		if(w.k % 20 === 0){ applyLabelSides(w.a.scene, w.ctx.mode === 'inside', w.touched); w.care.syncLines(); w.care.syncSprites(w.head); }
		w.k += 1;
	}
}
function place(w, { yaw = 0, pitch = 0, head = [0, 1.6, 0], up = [0, 1, 0] } = {}){
	const inside = w.ctx.mode === 'inside';
	w.head.set(...head); Object.assign(w.ctx.head, { x: head[0], y: head[1], z: head[2] }); Object.assign(w.ctx.headUp, { x: up[0], y: up[1], z: up[2] });
	w.shell.scale.setScalar((inside ? 4 : R) / w.a.radius); w.shell.position.set(...(inside ? head : BALL)); w.shell.rotation.set(inside ? 0 : pitch * RAD, inside ? 0 : yaw * RAD, 0, 'XYZ'); w.shell.updateMatrixWorld(true);
}
function world({ mode = 'orb', opt = {}, ...o } = {}){
	const a = plainEngine(THREE, { ...o, opt }), t = plainTarget(a, ()=>true, ()=>{}), resume = t.suspend(), shell = new THREE.Group();
	shell.add(a.scene);
	const w = { a, t, light: t.light, held: t.light.held, shell, seen: {}, touched: new Set(), k: 0, head: new THREE.Vector3(), ctx: { mode, dt: DT, head: {}, headUp: {} }, care: createLegibility(a.scene, { widthPx: 2.6 }) };
	w.close = ()=>{ w.care.restore(); shell.remove(a.scene); resume(); };
	place(w); frame(w, 90);
	return w;
}
const laps = (w)=>w.light.info().laps;
const badge = (w, id)=>w.a.planetMap.get(id).userData.tag.badge;
const spots = (w)=>Object.fromEntries([...w.a.planetMap.keys()].sort().map((id)=>[id, badge(w, id).position.toArray().map((x)=>+x.toFixed(3))]));
const homes = (w)=>Object.fromEntries([...w.a.planetMap.keys()].sort().map((id)=>[id, w.a.planetMap.get(id).userData.tag.home.toArray().map((x)=>+x.toFixed(3))]));
const axes = (w)=>w.a.axesGroup.children.filter((o)=>o.isSprite);
const ring = (w)=>{ const out = []; [w.a.wheelGroup, w.a.houseGroup, w.a.realGroup, w.a.horizonGroup].forEach((g)=>g && g.traverse((o)=>{ if(o.isSprite){ out.push(o.material.opacity); } })); return out; };
const seenAt = (w, o)=>o.getWorldPosition(new THREE.Vector3()).sub(w.head).normalize();

['north', 'south'].forEach((chart)=>[false, true].forEach((up)=>test(`${chart}${up ? ' · 天顶朝上' : ''}:四面八方、高低俯仰地看,停稳了一处不叠;挪得不远`, ()=>{
	const w = world({ chart: CHARTS[chart], opt: { '天顶朝上': up } });
	let had = 0, most = 0;
	[0, 20, 45, 80, -30].forEach((pitch)=>{ for(let yaw = 0; yaw < 360; yaw += 30){
		place(w, { yaw, pitch }); frame(w, 90);
		expect([pitch, yaw, laps(w)]).toEqual([pitch, yaw, []]);
		const now = [...w.a.planetMap.keys()].map((id)=>[id, seenAt(w, badge(w, id))]);
		w.held.home(); w.shell.updateMatrixWorld(true); had += laps(w).length;
		now.forEach(([id, v])=>{ most = Math.max(most, v.angleTo(seenAt(w, badge(w, id))) / RAD); });
	} });
	expect(had).toBeGreaterThan(60); expect(most).toBeLessThan(10.1);
	w.close();
})));
test('上下让时往上走:名牌不会因为别的名牌被推下来、压住自己那颗星', ()=>{
	const w = world(); let down = 0, up = 0;
	axes(w).forEach((o)=>{ o.visible = false; });      // 只看行星之间的
	for(let yaw = 0; yaw < 360; yaw += 15){
		place(w, { yaw, pitch: 20 }); frame(w, 120); expect([yaw, laps(w)]).toEqual([yaw, []]);
		w.a.planetMap.forEach((g)=>{ const t = g.userData.tag, at = (p)=>{ const v = g.localToWorld(p.clone()).sub(w.head).normalize(); return Math.asin(v.y) / RAD; }, d = at(t.badge.position) - at(t.home); if(d < -0.6){ down += 1; } if(d > 0.3){ up += 1; } });
	}
	expect(up).toBeGreaterThan(20); expect(down).toBe(0);
	w.close();
});
test('走近、踮脚、歪头、放大以后照样不叠', ()=>{
	const w = world();
	[{ head: [0.5, 1.7, -0.5] }, { head: [-0.6, 1.2, -0.3], yaw: 70 }, { head: [0, 2.3, -0.9], yaw: 200 }, { up: [0.5, 0.85, 0], yaw: 120 }, { head: [0, 1.6, 1.5], yaw: 40 }].forEach((p)=>{ place(w, p); frame(w, 90); expect([p, laps(w)]).toEqual([p, []]); });
	w.close();
});
test('全部星体都画上:停稳了一处不叠', ()=>{
	const w = world({ planets: ALL });
	[0, 60, 120, 180, 240, 300].forEach((yaw)=>{ place(w, { yaw, pitch: 15 }); frame(w, 120); expect([yaw, laps(w)]).toEqual([yaw, []]); });
	w.close();
});
test('前后两头的轴字撞在一处:近的那块不动,远的让开', ()=>{
	const w = world({ planets: [] });
	const [p, q] = axes(w).slice(0, 2), turn = Math.atan2(p.getWorldPosition(new THREE.Vector3()).x - BALL[0], p.getWorldPosition(new THREE.Vector3()).z - BALL[2]) / RAD;
	place(w, { yaw: -turn, head: [0, 1.4, 0] }); frame(w, 90);
	expect(laps(w)).toEqual([]);
	const off = [p, q].map((o)=>o.position.distanceTo(o.userData.questHome)), far = [p, q].map((o)=>o.getWorldPosition(new THREE.Vector3()).distanceTo(w.head));
	expect(off[far[0] < far[1] ? 0 : 1]).toBe(0); expect(off[far[0] < far[1] ? 1 : 0]).toBeGreaterThan(1);
	w.close();
});
test('远处的轴字让开以后:四轴照样指得中、找得到,转过去对着的是轴的那一头', ()=>{
	const w = world({ planets: [] }), ad = w.t.inspect(), at = (o)=>o.getWorldPosition(new THREE.Vector3());
	let moved = 0;
	axes(w).forEach((o)=>{
		place(w); const v = at(o), turn = Math.atan2(v.x - BALL[0], v.z - BALL[2]) / RAD;
		place(w, { yaw: -turn, head: [0, 1.4, 0] }); frame(w, 90);
		['Asc', 'MC', 'Desc', 'IC'].forEach((id)=>{
			const p = ad.position({ key: `p:${id}`, id }); expect([id, !!p]).toEqual([id, true]);
			const obj = axes(w).find((x)=>x.parent.localToWorld(x.userData.questHome.clone()).distanceTo(new THREE.Vector3(p.x, p.y, p.z)) < 1e-6), dir = at(obj).sub(w.head).normalize();
			if(obj.position.distanceTo(obj.userData.questHome) > 4){ moved += 1; expect(ad.pick({ origin: { x: w.head.x, y: w.head.y, z: w.head.z }, direction: { x: dir.x, y: dir.y, z: dir.z } }).key).toBe(`p:${id}`); }
		});
	});
	expect(moved).toBeGreaterThan(1);
	w.close();
});
test('放到最大、一根轴正朝着人:糊在眼前的那块不参与,别的照样排好、不叠', ()=>{
	const w = world(), o = axes(w)[0], v = o.getWorldPosition(new THREE.Vector3()), yaw = -Math.atan2(v.x - BALL[0], v.z - BALL[2]) / RAD;
	place(w, { yaw, head: [0.01, 1.4, BALL[2] + R * 1.23] }); frame(w, 120);
	expect(laps(w)).toEqual([]); expect(o.position.toArray()).toEqual(o.userData.questHome.toArray()); expect(ring(w).filter((x)=>x < 1).length).toBeLessThan(ring(w).length / 2);
	w.close();
});
test('改颜色、换写法、撤添星体、开关四角连线:还在的名牌接着原来的地方滑,一帧挪不到一度', ()=>{
	const w = world(); place(w, { yaw: 135, pitch: 10 }); frame(w, 120);
	const at = ()=>Object.fromEntries([...w.a.planetMap.keys()].map((id)=>[id, seenAt(w, badge(w, id))]));
	[()=>w.a.applyOption('文本颜色', '#88ff00'), ()=>w.a.setParams(setup({ planets: ALL })), ()=>w.a.setParams(setup()), ()=>w.a.setParams(setup({ display: [] })), ()=>w.a.setParams(setup())].forEach((act, i)=>{
		let last = at(), most = 0; act();
		for(let k = 0; k < 90; k += 1){ frame(w); const now = at(); Object.keys(now).forEach((id)=>{ if(last[id]){ most = Math.max(most, now[id].angleTo(last[id]) / RAD); } }); last = now; }
		expect([i, most < 1 || most]).toEqual([i, true]); expect([i, laps(w)]).toEqual([i, []]);
	});
	w.close();
});
test('换了中心、这一套收起来:不排;放回来接着排', ()=>{
	const w = world(), runs = jest.spyOn(w.held, 'layout'); w.a.group.visible = false;
	for(let i = 0; i < 60; i += 1){ place(w, { yaw: i * 3 }); frame(w); } expect(runs).not.toHaveBeenCalled(); expect(laps(w)).toEqual([]);
	w.a.group.visible = true; frame(w, 90); expect(runs).toHaveBeenCalled(); expect(laps(w)).toEqual([]);
	w.close();
});
test('慢慢转着看:名牌一点点滑,一帧挪不到一度;引线(含画出来的粗线)逐帧跟着;停下就不再写', ()=>{
	const w = world();
	let most = 0, last = null;
	for(let i = 0; i < 300; i += 1){
		place(w, { yaw: i * 0.4, pitch: 10 }); frame(w);
		const now = [...w.a.planetMap.values()].map((g)=>g.userData.tag.badge.position.clone());
		if(last){ now.forEach((v, j)=>{ most = Math.max(most, v.distanceTo(last[j]) / w.a.radius / RAD); }); }
		last = now;
		const t = w.a.planetMap.get('Sun').userData.tag, fat = t.stem.children.find((o)=>o.userData.questFat).geometry.getAttribute('instanceEnd');
		expect([fat.getX(0), fat.getY(0), fat.getZ(0)].map((x)=>x.toFixed(2))).toEqual([t.badge.position.x * 0.55, t.badge.position.y * 0.45, t.badge.position.z * 0.55].map((x)=>x.toFixed(2)));
	}
	expect(most).toBeGreaterThan(0); expect(most).toBeLessThan(1);
	frame(w, 200);
	const was = spots(w), runs = jest.spyOn(w.held, 'layout'), stems = jest.spyOn(w.held, 'stem'); frame(w, 40);
	expect(runs).not.toHaveBeenCalled(); expect(stems).not.toHaveBeenCalled(); expect(spots(w)).toEqual(was);
	w.close();
});
test('头轻轻晃:名牌至多让开一回,之后一动不动,不来回换边', ()=>{
	const w = world(), sway = (yaw, i)=>{ place(w, { yaw, head: [Math.sin(i / 9) * 0.012, 1.6 + Math.cos(i / 7) * 0.006, 0] }); frame(w); };
	for(let yaw = 0; yaw < 360; yaw += 45){
		place(w, { yaw }); frame(w, 120); for(let i = 0; i < 120; i += 1){ sway(yaw, i); }
		const was = spots(w), runs = jest.spyOn(w.held, 'layout'); for(let i = 120; i < 360; i += 1){ sway(yaw, i); }
		expect([yaw, runs.mock.calls.length, spots(w)]).toEqual([yaw, 0, was]); runs.mockRestore();
	}
	w.close();
});
test('盖在名牌底下的圈上的字退淡,让开了亮回来;走进球里全亮、名牌照球心排;捧出来又照眼睛排', ()=>{
	const w = world(); let dimmed = 0;
	for(let yaw = 0; yaw < 360; yaw += 40){ place(w, { yaw }); frame(w, 200); const o = ring(w); dimmed += o.filter((x)=>x < 0.2).length; expect(o.every((x)=>x === 1 || x === 0.14)).toBe(true); }
	expect(dimmed).toBeGreaterThan(5);
	w.ctx.mode = 'inside'; place(w); frame(w, 40);
	expect(ring(w).every((x)=>x === 1)).toBe(true); expect(w.light.info().held).toBe(false); expect(tagLaps(w.a, hangOf(w.a))).toEqual([]);
	axes(w).forEach((o)=>expect(o.position.toArray()).toEqual(o.userData.questHome.toArray()));
	const fresh = world({ mode: 'inside' }); expect(spots(w)).toEqual(spots(fresh)); fresh.close();
	w.ctx.mode = 'orb'; place(w, { yaw: 100 }); frame(w, 120); expect(laps(w)).toEqual([]);
	w.close();
});
test('捧着时换盘、换文本颜色、撤添星体、换符号写法:下一遍就排好,不叠', ()=>{
	const w = world({ opt: { '天顶朝上': true } }), ok = (what)=>{ frame(w, 150); expect(w.light.info().waiting).toBe(0); expect([what, laps(w)]).toEqual([what, []]); };
	w.a.setParams(setup({ chart: CHARTS.south })); ok('换盘');
	w.a.applyOption('文本颜色', '#88ff00'); ok('文本颜色');
	w.a.setParams(setup({ chart: CHARTS.south, planets: ALL })); ok('添星体');
	w.a.setParams(setup({ chart: CHARTS.south, planets: ['Sun', 'Moon', 'Mercury'] })); ok('撤星体');
	w.a.applyOption('天顶朝上', false); ok('放平');
	w.close();
});
test('开着星名:停稳了,写着的星名从眼睛看互不相压,也不压名牌;转着的时候不换', ()=>{
	const w = world({ opt: { '星名': true, '隐藏其它恒星': false } }), s = w.light.stars;
	[0, 90, 200].forEach((yaw)=>{
		place(w, { yaw, pitch: 10 }); frame(w, 150);
		const unit = w.held.unit(), on = s.items.filter((x)=>x.tag && x.tag.visible && x.grp.parent.visible).map((x)=>w.held.box(x.tag, x.tag.getWorldPosition(new THREE.Vector3()), unit)), all = on.concat(w.held.tags());
		expect(on.length).toBeGreaterThan(10);
		const bad = []; on.forEach((p, i)=>all.slice(i + 1).forEach((q)=>{ if(w.held.touch(p, q)){ bad.push([p, q].map((t)=>[t.id || s.items.find((x)=>x.tag === t.sprite).grp.planet.name, +t.w.toFixed(2), +t.h.toFixed(2)])); } })); expect([yaw, bad]).toEqual([yaw, []]);
	});
	const picks = jest.spyOn(s, 'pick'); for(let i = 0; i < 60; i += 1){ place(w, { yaw: 200 + i, pitch: 10 }); frame(w); } expect(picks).not.toHaveBeenCalled();
	// 站着轻轻晃:写着哪几个不来回变;「慢慢转」停不下来:隔几秒重挑一回
	const names = ()=>s.items.filter((x)=>x.tag && x.tag.visible).length, seen = [], sway = (i)=>{ place(w, { yaw: 200, pitch: 10, head: [Math.sin(i / 60) * 0.012, 1.6, 0] }); frame(w); };
	for(let i = 0; i < 900; i += 1){ sway(i); }
	for(let i = 900, was = s.items.map((x)=>x.tag && x.tag.visible); i < 2000; i += 1){ sway(i); const now = s.items.map((x)=>x.tag && x.tag.visible); seen.push(now.filter((x, k)=>x !== was[k]).length); was = now; }
	expect(names()).toBeGreaterThan(10); expect(seen.reduce((n, x)=>n + x, 0)).toBeLessThan(5);
	picks.mockClear(); for(let i = 0; i < 72 * 9; i += 1){ place(w, { yaw: i / 8, pitch: 10 }); frame(w); } expect(picks.mock.calls.length).toBeGreaterThanOrEqual(2); expect(picks.mock.calls.length).toBeLessThan(5);
	w.close();
});
test('脸快贴到球上、换视角的那一下:先不排,不出 NaN;退出沉浸:轴字、名牌、浓淡都放回', ()=>{
	const w = world(); place(w, { yaw: 30 }); frame(w, 100);
	const was = homes(w), tags = axes(w), home = tags.map((o)=>o.userData.questHome.toArray()), runs = jest.spyOn(w.held, 'layout');
	place(w, { yaw: 30, head: [0, 1.4, -0.7] }); frame(w, 60); expect(runs).not.toHaveBeenCalled();
	[...w.a.planetMap.values()].forEach((g)=>expect(g.userData.tag.badge.position.toArray().every(Number.isFinite)).toBe(true));
	w.close();
	expect(spots(w)).toEqual(was); expect(tags.map((o)=>o.position.toArray())).toEqual(home); expect(ring(w).every((x)=>x === 1)).toBe(true);
});
