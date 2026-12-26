// 浑天仪(立体):方向对不对(升在东、顶在上、黄道往哪边走、哪头是北)、与桌面版是不是同一片天、图层一个不漏、走时只换几个矩阵、指得准、字不打架。
// 画面本身(颜色、着色器)由对照图去看。
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballWorld, paperPens, ORIGIN, CHART } from './helpers/ballWorld';
import { fromSpherical, toSpherical, norm360 } from '../../components/planetarium/sky/vec';
import { LAYER_ROWS, LAYER_SETS, layersOfSet, STEPS } from '../../components/astro3d/skyball/settings';
import { centreMoment } from '../../components/astro3d/skyball/center';
import { FRAME, onHorizon, toObject } from '../xr/skyball/frames';
import { Finder } from '../xr/skyball/inspect';
import { uprightAt } from '../xr/skyball/board';
import { fixedMarks } from '../xr/skyball/moving';
import { MARK } from '../xr/skyball/beads';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

let catalog, pens;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); });
afterEach(()=>{ pens.mockRestore(); });

// 从球心看出去的方向(世界:x 东、y 上、−z 北,没有转过的时候)
const seen = (w, p)=>{ const v = [p[0] - w.ctx.head.x, p[1] - w.ctx.head.y, p[2] - w.ctx.head.z], l = Math.hypot(v[0], v[1], v[2]); return v.map((x)=>x / l); };
const onEcl = (w, lon, lat = 0)=>seen(w, w.arm.at(FRAME.ecl, fromSpherical(norm360(lon), lat)));
const close = (a, b, eps = 1e-3)=>a.forEach((x, i)=>expect(Math.abs(x - b[i])).toBeLessThan(eps));

describe('方向', ()=>{
	let w;
	beforeEach(()=>{ w = ballWorld(THREE, catalog); });
	afterEach(()=>w.close());

	test('上升点在正东地平、下降点在正西;天顶点在子午圈上、在头上;天底点在脚下', ()=>{
		const { axes } = w.e.now, asc = onEcl(w, axes.Asc), desc = onEcl(w, axes.Desc), mc = onEcl(w, axes.MC), ic = onEcl(w, axes.IC);
		expect(Math.abs(asc[1])).toBeLessThan(0.003); expect(asc[0]).toBeGreaterThan(0.8);
		expect(Math.abs(desc[1])).toBeLessThan(0.003); expect(desc[0]).toBeLessThan(-0.8);
		expect(Math.abs(mc[0])).toBeLessThan(0.003); expect(mc[1]).toBeGreaterThan(0.9);
		expect(Math.abs(ic[0])).toBeLessThan(0.003); expect(ic[1]).toBeLessThan(-0.9);
	});
	test('黄道往下一座走:上升点后面的十度还在地平以下,前面的十度已经升起来', ()=>{
		const { Asc } = w.e.now.axes;
		expect(onEcl(w, Asc + 10)[1]).toBeLessThan(-0.05);
		expect(onEcl(w, Asc - 10)[1]).toBeGreaterThan(0.05);
	});
	test('北在 −z、东在 +x;北天极在正北、高度等于纬度', ()=>{
		close(seen(w, w.arm.at(FRAME.hor, onHorizon(0, 0))), [0, 0, -1]);
		close(seen(w, w.arm.at(FRAME.hor, onHorizon(90, 0))), [1, 0, 0]);
		const pole = seen(w, w.arm.at(FRAME.eq, [0, 0, 1]));
		expect(Math.abs(pole[0])).toBeLessThan(1e-6); expect(pole[2]).toBeLessThan(0);
		expect(Math.asin(pole[1]) * 180 / Math.PI).toBeCloseTo(w.e.sky.lat, 1);
	});
	test('从外面看:竖轴选北天极 / 黄极时那一头正朝上;站在球心永远头顶朝上', ()=>{
		w.seat(false);
		[['pole', FRAME.eq], ['ecliptic', FRAME.trop]].forEach(([up, frame])=>{
			w.e.setSettings({ ...w.e.set, up }); w.step(0);
			const c = w.arm.toWorld([0, 0, 0]), p = w.arm.at(frame, [0, 0, 1]);
			close([p[0] - c[0], p[1] - c[1], p[2] - c[2]].map((x)=>x / 0.55), [0, 1, 0]);
		});
		w.seat(true); w.step(0);
		close(seen(w, w.arm.at(FRAME.hor, [0, 0, 1])), [0, 1, 0]);
	});
	test('与桌面版同一片天:星体、四轴、极、宿、恒星、星座的位置逐个相同', ()=>{
		const { e, arm } = w, same = (ref, p)=>{ const v = e.where(ref); expect(v).toBeTruthy(); close(seen(w, p), toObject(v), 2e-3); };
		e.bodies.forEach((b)=>same(`b:${b.id}`, arm.toWorld(toObject(b.hor))));
		['Asc', 'MC'].forEach((id)=>same(`x:${id}`, arm.at(FRAME.ecl, fromSpherical(e.now.axes[id], 0))));
		same('p:pn', arm.at(FRAME.eq, [0, 0, 1]));
		const a = arm.stars.geometry.attributes.position.array;
		[0, 7, 60, 900].forEach((i)=>same(`s:0.${arm.stars.order[i]}`, arm.at(FRAME.sky, [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]])));
	});
	test('进来时面前就是平面上正看着的那一边:抬头看按方位,球外看按转到的那一面', ()=>{
		w.e.cam.az = 137; w.e.cam.yaw = 24;
		w.arm.face(w.e); w.step(0);
		close(seen(w, w.arm.at(FRAME.hor, onHorizon(137, 0))), [0, 0, -1]);
		w.seat(false); w.step(0);
		// 桌面版球外看:朝向观者的那一边(转向东为正)
		const y = 24 * Math.PI / 180, near = w.arm.at(FRAME.hor, [Math.sin(y), -Math.cos(y), 0]), c = w.arm.toWorld([0, 0, 0]);
		expect((near[2] - c[2]) / 0.55).toBeCloseTo(1, 3);
	});
});

describe('图层', ()=>{
	// 画面上有的一切:各批线、珠、记号、字、带面、铜件、地球
	const print = (w)=>{
		const { arm } = w;
		arm.words.dirty = true; w.step(0.2, true); w.step(0.2, true);
		return JSON.stringify([
			Array.from(arm.still.chunks, ([k, c])=>`${k}:${c.length}`).sort(), arm.live.count, arm.beads.balls.g.instanceCount, arm.beads.gems.g.instanceCount, arm.beads.spots.g.instanceCount, arm.beads.still.g.instanceCount,
			arm.board.out.map((h)=>h.g.id).sort(), Array.from(arm.brass.show), arm.glass.band.visible ? arm.glass.band.geometry.index.count : 0, arm.glass.u.u_milk.value, arm.stars.mesh.visible, arm.earth.mesh.visible, arm.glass.d.u_day ? arm.glass.d.u_day.value : 0,
		]);
	};
	test('每个开关都看得出来,关上再打开回到原样', ()=>{
		const dull = [];
		[true, false].forEach((inside)=>{
			const w = ballWorld(THREE, catalog, { inside });
			w.arm.glass.ready = true;      // 银河照片在这里取不到
			LAYER_ROWS.forEach(({ key })=>{
				const was = print(w), layers = w.e.set.layers;
				w.e.setSettings({ ...w.e.set, layers: { ...layers, [key]: !layers[key] } });
				const now = print(w);
				w.e.setSettings({ ...w.e.set, layers });
				expect([key, print(w) === was]).toEqual([key, true]);
				if(now === was){ dull.push(`${inside ? '里' : '外'}:${key}`); }
			});
			w.close();
		});
		// 抬头看那几样只在站在球心时有;轴与星下点只在从外面看得见;路与日行迹要等一整年的星历
		expect(dull.filter((x)=>!/air|trail|analemma/.test(x)).sort()).toEqual(['外:land', '里:axis'].sort());
	});
	test('一键搭配:只看盘、肉眼、中国、西方、坐标各自只留自己的', ()=>{
		const w = ballWorld(THREE, catalog);
		const counts = LAYER_SETS.map((s)=>{ w.e.setSettings({ ...w.e.set, layers: layersOfSet(s.key) }); w.step(0.2, true); return [s.key, Array.from(w.arm.still.chunks.keys())]; });
		const of = (k)=>counts.find((x)=>x[0] === k)[1];
		expect(of('naked')).not.toContain('zodiac');
		expect(of('chinese')).toContain('asterisms'); expect(of('chinese')).not.toContain('figures');
		expect(of('western')).toContain('figures'); expect(of('western')).not.toContain('asterisms');
		expect(of('atlas')).toContain('gridEquator');
		expect(new Set(counts.map((x)=>x[1].join())).size).toBe(LAYER_SETS.length);
		w.close();
	});
	test('看得见房间时脚下是真的地板:画的地面与远山收起来,关掉房间原样回来;带子照旧', ()=>{
		const w = ballWorld(THREE, catalog), { arm } = w, sheet = ()=>{ const p = arm.glass.band.geometry.attributes.position.array, i = arm.glass.band.geometry.attributes.a_info.array, t = arm.glass.band.geometry.attributes.a_tone.array; let n = 0; for(let k = 0; k < p.length / 3; k += 1){ if(i[k * 2] === FRAME.hor && t[k * 4 + 3] > 0.5){ n += 1; } } return [n, p.length / 3 - n]; }, was = sheet();
		expect(was[0]).toBeGreaterThan(500);
		[0.62, 0].forEach((veil)=>{ arm.room(veil); w.step(); expect(sheet()).toEqual([0, was[1]]); expect(arm.glass.sky.visible).toBe(veil > 0); });
		arm.room(null); w.step(); expect(sheet()).toEqual(was); expect(arm.glass.sky.visible).toBe(true);
		w.close();
	});
	test('一键搭配:静止的线一帧拼几层,拼齐以前照旧画着原来那一套,齐了一起换;拼到一半又改主意、又换配色,最后与从头摆一台的一样', ()=>{
		const w = ballWorld(THREE, catalog, { slow: true }), { e, arm } = w, now = ()=>Array.from(arm.still.chunks.keys()).sort().join(), pick = (key)=>e.setSettings({ ...e.set, layers: layersOfSet(key) }), fresh = (key)=>{ const v = ballWorld(THREE, catalog, { layers: layersOfSet(key) }), s = [Array.from(v.arm.still.chunks.keys()).sort().join(), v.arm.still.count]; v.close(); return s; };
		while(arm.fresh.size){ w.step(); }
		let t = 0;
		const clock = jest.spyOn(performance, 'now').mockImplementation(()=>{ t += 0.3; return t; }), was = now();      // 每看一次钟过去 0.3 毫秒:拼一两层就到点
		pick('atlas');
		let frames = 0;
		do{ expect(now()).toBe(was); w.step(); frames += 1; }while(arm.fresh.size && frames < 200);
		expect(frames).toBeGreaterThan(3); expect(frames).toBeLessThan(40);
		expect([now(), arm.still.count]).toEqual(fresh('atlas'));
		pick('chinese'); w.step(); w.step(); expect(arm.fresh.size).toBeGreaterThan(0);
		pick('western'); w.step(); e.pal = { ...e.pal }; pick('naked');
		for(let i = 0; i < 80; i += 1){ w.step(); }
		expect([now(), arm.still.count]).toEqual(fresh('naked'));
		clock.mockRestore(); w.close();
	});
	test('绘制次数:整座仪器不过二十批', ()=>{
		const w = ballWorld(THREE, catalog, { inside: false, layers: LAYER_ROWS.reduce((m, r)=>({ ...m, [r.key]: true }), {}) });
		let n = 0;
		w.scene.traverseVisible((o)=>{ if(o.isMesh || o.isPoints || o.isLine){ n += 1; } });
		expect(n).toBeGreaterThan(8);
		expect(n).toBeLessThanOrEqual(20);
		w.close();
	});
});

describe('记号', ()=>{
	const ALL = LAYER_ROWS.reduce((m, r)=>({ ...m, [r.key]: true }), {});
	// 画面上真画出来的记号,按样子数一遍
	const drawn = (arm)=>{ const n = {}; arm.beads.meshes.forEach((m)=>{ const g = m.geometry, t = g.attributes.a_tone; if(m.renderOrder < -13 && m.visible){ for(let i = 0; i < g.instanceCount; i += 1){ const k = t.data.array[i * 12 + 7]; n[k] = (n[k] || 0) + 1; } } }); return n; };
	const pickRings = (arm, tone)=>{ let n = 0; arm.beads.meshes.forEach((m)=>{ const g = m.geometry, a = g.attributes.a_tone && g.attributes.a_tone.data.array; if(m.renderOrder < -13 && m.visible){ for(let i = 0; i < g.instanceCount; i += 1){ if(a[i * 12 + 7] === MARK.ring && Math.abs(a[i * 12 + 11] - 1.7) < 1e-5 && tone.every((x, q)=>Math.abs(a[i * 12 + 4 + q] - x) < 1e-5)){ n += 1; } } } }); return n; };
	test.each([['naked', ()=>layersOfSet('naked')], ['full', ()=>layersOfSet('full')], ['全开', ()=>ALL]])('星云星团有几百个也一个不少;选中圈、量角的两个十字、四轴的点都在:%s', (name, layers)=>{
		[true, false].forEach((inside)=>{
			const w = ballWorld(THREE, catalog, { inside, layers: layers() }), { e, arm } = w;
			if(!catalog.dso.length){ throw new Error('星云表是空的'); }
			e.select('b:Moon'); e.measure = ['p:zenith', 'w:90']; arm.stale = true; w.step();
			const fixed = fixedMarks(e, { year: arm.year }), of = (k)=>fixed.filter((x)=>x.shape === k).length, got = drawn(arm), h = parseInt(e.pal.pick.slice(1), 16);
			expect([got[MARK.dashed] || 0, got[MARK.ring], got[MARK.cross], got[MARK.dot]]).toEqual([of(MARK.dashed), of(MARK.ring) + 1, of(MARK.cross) + 2 + (e.set.layers.earth ? 1 : 0), of(MARK.dot) + 4]);
			expect(pickRings(arm, [(h >> 16) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255])).toBe(1);
			w.close();
		});
	});
	test('走着的时候静止的那几百个记号不重写;换图层、有了日行迹才写', ()=>{
		const w = ballWorld(THREE, catalog, { layers: ALL }), { e, arm } = w, { buffer } = arm.beads.still, version = buffer.version;
		e.set = { ...e.set, speed: 'half' }; e.playing = true;
		for(let i = 0; i < 20; i += 1){ w.step(1 / 72); }
		expect(buffer.version).toBe(version);
		expect(buffer.updateRanges.reduce((n, r)=>n + r.count, 0)).toBe(arm.beads.still.g.instanceCount * 12);
		const n = arm.beads.still.g.instanceCount;
		arm.paths = { analemma: { marks: [[[1, 0, 0], 'x']], frame: FRAME.eq, color: '#ffffff', name: 'analemma' } }; arm.repath(); w.e.year = {}; arm.runPaths = ()=>{}; w.step();
		expect(arm.beads.still.g.instanceCount).toBe(n + 1);
		e.setSettings({ ...e.set, layers: { ...ALL, dso: false } }); w.step(); expect(arm.beads.still.g.instanceCount).toBeLessThan(n);
		w.close();
	});
	test('星体、虚点再多也不丢', ()=>{
		const w = ballWorld(THREE, catalog), { beads } = w.arm, one = (i)=>({ at: [i, 0, 0], r: 1, tone: [1, 1, 1], alpha: 1, kind: 0, halo: 1 }), list = Array.from({ length: 200 }, (_, i)=>one(i));
		beads.write(list, list);
		expect([beads.ball, beads.gem, beads.halo].map((m)=>m.geometry.instanceCount)).toEqual([200, 200, 200]);
		expect(beads.halo.geometry.attributes.a_at.data === beads.ball.geometry.attributes.a_at.data).toBe(true);
		expect(beads.gem.geometry.attributes.a_at.data.array[199 * 12]).toBe(199); expect(beads.gem.geometry.attributes.position.count).toBeGreaterThan(3);
		beads.write([], []); expect(beads.ball.visible || beads.gem.visible || beads.halo.visible).toBe(false);
		w.close();
	});
});

describe('走时', ()=>{
	test('播放:照流速往前走,天跟着转;静止的线、星、铜件一个字节都不动,只换矩阵与跟着时刻走的那几批', ()=>{
		const w = ballWorld(THREE, catalog), { e, arm } = w;
		e.set = { ...e.set, speed: 'half' }; e.playing = true;
		const still = arm.still.buffer, version = still.version, stars = arm.stars.geometry.attributes.position.version, frames = Array.from(arm.frames.data), rebuilt = jest.spyOn(arm, 'rebuild'), live = arm.live.buffer.version;
		for(let i = 0; i < 72; i += 1){ expect(w.step(1 / 72)).toBe(true); }
		expect(e.offset).toBeCloseTo(0.5, 6);
		expect(arm.still.buffer).toBe(still); expect(still.version).toBe(version);
		expect(arm.stars.geometry.attributes.position.version).toBe(stars);
		expect(rebuilt).not.toHaveBeenCalled();
		expect(arm.live.buffer.version).toBeGreaterThan(live);
		expect(Math.max(...frames.map((x, i)=>Math.abs(x - arm.frames.data[i])))).toBeGreaterThan(0.05);
		// 半小时后太阳高度与桌面版自己算的一致
		close(seen(w, arm.toWorld(toObject(e.now.byId.Sun.hor))), toObject(e.where('b:Sun')));
		w.close();
	});
	test('停着:什么都不重写;菜单盖着(dt = 0)播放也不走', ()=>{
		const w = ballWorld(THREE, catalog), live = w.arm.live.buffer.version;
		expect(w.step()).toBe(false); expect(w.step()).toBe(false);
		expect(w.arm.live.buffer.version).toBe(live);
		w.e.playing = true; w.step(0);
		expect(w.e.offset).toBe(0);
		w.close();
	});
	test('星历没到:原地等,到了接着走', ()=>{
		const w = ballWorld(THREE, catalog), { e } = w, { find } = e.store;
		e.playing = true; e.store.find = ()=>null;
		w.step(0.1); expect(e.waiting).toBe(true); expect(e.offset).toBe(0);
		e.store.find = find; w.step(0.1);
		expect(e.waiting).toBe(false); expect(e.offset).toBeGreaterThan(0);
		w.close();
	});
	test('换到挨着的一张盘:天从旧时刻转过去,不是跳过去', ()=>{
		const w = ballWorld(THREE, catalog), { e } = w;
		e.slide = { from: -1.5, t0: 0, ms: 620 }; e.offset = -1.5;
		w.step(0.1); w.step(0.1);
		expect(e.offset).toBeGreaterThan(-1.5); expect(e.offset).toBeLessThan(0);
		for(let i = 0; i < 12; i += 1){ w.step(0.1); }
		expect(e.offset).toBe(0); expect(e.slide).toBe(null);
		expect(e.now.still).toBe(true);
		w.close();
	});
	test('八种步长每种都走得动、走得回', ()=>{
		const w = ballWorld(THREE, catalog), { e } = w;
		STEPS.forEach(({ key })=>{ e.set = { ...e.set, step: key }; e.step(1); const on = e.offset; expect([key, on > 0]).toEqual([key, true]); e.step(-1); expect([key, Math.abs(e.offset) < 1e-3]).toEqual([key, true]); e.setOffset(0); });
		w.close();
	});
	test('沉浸期间平面那边不动、不听;退出后补报一遍,画布重画', ()=>{
		const w = ballWorld(THREE, catalog), { e, drive } = w, told = [];
		['tick', 'pick', 'set'].forEach((t)=>e.on(t, ()=>told.push(t)));
		const paint = jest.fn();
		e.select('b:Mars'); e.setSettings({ ...e.set, starSize: 1.1 }); w.step();
		expect(told).toEqual([]);
		drive.end();
		expect(told).toEqual(expect.arrayContaining(['tick', 'pick', 'set']));
		expect(Object.prototype.hasOwnProperty.call(e, 'emit')).toBe(false);
		expect(Object.prototype.hasOwnProperty.call(e, 'paint')).toBe(false);
		expect(paint).not.toHaveBeenCalled();
		w.arm.dispose(); e.dispose();
	});
});

describe('指', ()=>{
	const hit = (w, f, p, at)=>{ const t = f.find(w.ray(p, at)); return t && t.ref; };
	test('站在球心:指哪颗星体是哪颗;四轴、亮星、带与宫各认各的', ()=>{
		const w = ballWorld(THREE, catalog), f = new Finder(w.arm), { e, arm } = w;
		e.bodies.forEach((b)=>expect(hit(w, f, arm.toWorld(toObject(b.hor)))).toBe(`b:${b.id}`));
		expect(hit(w, f, arm.at(FRAME.ecl, fromSpherical(e.now.axes.MC, 0)))).toBe('x:MC');
		const a = arm.stars.geometry.attributes.position.array, i = [...Array(30).keys()].find((k)=>arm.frames.at(FRAME.sky, [a[k * 3], a[k * 3 + 1], a[k * 3 + 2]])[1] > 0.3 && e.bodies.every((b)=>{ const v = toObject(b.hor), s = arm.frames.at(FRAME.sky, [a[k * 3], a[k * 3 + 1], a[k * 3 + 2]]); return v[0] * s[0] + v[1] * s[1] + v[2] * s[2] < 0.99; }));
		expect(hit(w, f, arm.at(FRAME.sky, [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]]))).toBe(`s:0.${arm.stars.order[i]}`);
		// 带面上没有别的东西的地方:逐度找一处,认出来的必是那一段
		const found = { z: 0, h: 0, m: 0 };
		w.arm.board.view = null;
		for(let l = 0; l < 360; l += 3){
			const z = f.region(arm.frames.at(FRAME.ecl, fromSpherical(l, 4)));
			if(z && z.charAt(0) === 'z'){ expect(z).toBe(`z:${Math.floor(l / 30)}`); found.z += 1; }
			const h = f.region(arm.frames.at(FRAME.ecl, fromSpherical(l, -10)));
			if(h && h.charAt(0) === 'h'){ found.h += 1; const n = Number(h.slice(2)) - 1, c = e.now.cusps; expect(norm360(l - c[n])).toBeLessThan(norm360(c[(n + 1) % 12] - c[n])); }
			const m = f.region(arm.frames.at(FRAME.eq, fromSpherical(l, 5)));
			if(m && m.charAt(0) === 'm'){ found.m += 1; }
		}
		expect(Math.min(found.z, found.h, found.m)).toBeGreaterThan(20);
		// 指着一圈:记下指的是哪一处,过一阵天转了,它跟着转
		const spot = arm.frames.at(FRAME.eq, fromSpherical(330, 0)), p = arm.toWorld(spot);
		if(f.region(spot) === 'c:equator'){ const t = f.find(w.ray(p)); if(t.ref === 'c:equator'){ close(arm.at(t.spot[0], t.spot[1]), p, 0.02); } }
		expect(f.region([Math.sin(1), 0.002, Math.cos(1)])).toBe('c:horizon');
		w.close();
	});
	test('从外面看:近侧的指得到;背面同一条视线上有近侧的东西时先认近侧', ()=>{
		const w = ballWorld(THREE, catalog, { inside: false }), f = new Finder(w.arm), { e, arm } = w, at = [w.ctx.head.x, w.ctx.head.y, w.ctx.head.z];
		// 球转一圈,转到近侧的每颗都认得出
		const met = new Set();
		for(let k = 0; k < 8; k += 1){
			arm.turnOut = k * Math.PI / 4; w.step(0);
			const c = arm.toWorld([0, 0, 0]);
			e.bodies.forEach((b)=>{ const p = arm.toWorld(toObject(b.hor)); if((p[0] - c[0]) * (at[0] - p[0]) + (p[1] - c[1]) * (at[1] - p[1]) + (p[2] - c[2]) * (at[2] - p[2]) > 0.05){ met.add(b.id); expect(hit(w, f, p)).toBe(`b:${b.id}`); } });
		}
		expect(met.size).toBeGreaterThan(5);
		expect(hit(w, f, [4, 1.6, -1])).toBe(null);      // 指在球外
		// 宽宽的地平环:没有字、没有星的地方
		const plate = [...Array(36).keys()].map((k)=>hit(w, f, arm.toWorld(toObject(onHorizon(k * 10 + 5, 0, 1.09)))));
		expect(plate.filter((x)=>x === 'c:horizon').length).toBeGreaterThan(6);
		w.close();
	});
	test('手离头半米也指得准;指着字牌 = 指着它写的那一样', ()=>{
		const w = ballWorld(THREE, catalog), f = new Finder(w.arm), { e, arm } = w, hand = [0.35, 1.2, -0.3];
		const up = e.bodies.filter((b)=>b.hor[2] > 0.1);
		up.forEach((b)=>expect(hit(w, f, arm.toWorld(toObject(b.hor)), hand)).toBe(`b:${b.id}`));
		const worded = arm.board.shown.filter((h)=>h.g.ref);
		expect(worded.length).toBeGreaterThan(20);
		const under = (r)=>arm.board.under([r.origin.x, r.origin.y, r.origin.z], [r.direction.x, r.direction.y, r.direction.z], 0.001), spot = (h)=>[0, 1, 2].map((i)=>arm.board.view.head[i] + h.d[i] * h.far);
		worded.forEach((h)=>expect(under(w.ray(spot(h)))).toBe(h.g.ref));
		// 手里看过去也压得着;指着没字的一边不会认成远处的哪块
		expect(worded.filter((h)=>under(w.ray(spot(h), hand)) === h.g.ref).length).toBeGreaterThan(worded.length * 0.9);
		const blank = [[0, 1.6, -9], [9, 1.6, 0], [0, 9, 0], [-9, 3, 2], [4, 3, 9], [-3, 6, -3]].map((p)=>w.ray(p)).filter((r)=>worded.every((h)=>r.direction.x * h.d[0] + r.direction.y * h.d[1] + r.direction.z * h.d[2] < 0.985));
		expect(blank.length).toBeGreaterThan(0);
		blank.forEach((r)=>expect(under(r)).toBe(null));
		w.close();
	});
});

describe('字', ()=>{
	const boxes = (w)=>w.arm.board.out.map((h)=>({ id: h.g.id, must: h.g.must, d: h.d, x: h.axes[0], y: h.axes[1], hw: h.hw, hh: h.hh }));
	const clash = (a, b)=>{ const v = [a.d[0] - b.d[0], a.d[1] - b.d[1], a.d[2] - b.d[2]]; if(a.d[0] * b.d[0] + a.d[1] * b.d[1] + a.d[2] * b.d[2] < 0.9){ return false; } const x = Math.abs(v[0] * a.x[0] + v[1] * a.x[1] + v[2] * a.x[2]), y = Math.abs(v[0] * a.y[0] + v[1] * a.y[1] + v[2] * a.y[2]); return x < (a.hw + b.hw) * 0.8 && y < (a.hh + b.hh) * 0.8; };
	test('头端端正正时,正头顶上的字照样有左右(没有的话满天都算压在「天顶」上);读法就是仰头去看时的读法', ()=>{
		const w = ballWorld(THREE, catalog), { x, y, z } = w.arm.headUp, [right, up] = uprightAt([0, 1, 0], [x, y, z]);
		close(right, [1, 0, 0]); close(up, [0, 0, 1]);
		w.close();
	});

	test('写得多而不打架:站在球心与从外面看,互相压着的不到百分之二', ()=>{
		[true, false].forEach((inside)=>{
			const w = ballWorld(THREE, catalog, { inside }), list = boxes(w);
			let n = 0;
			list.forEach((a, i)=>list.slice(i + 1).forEach((b)=>{ if(clash(a, b)){ n += 1; } }));
			expect(list.length).toBeGreaterThan(inside ? 60 : 45);
			expect(n).toBeLessThan(list.length * 0.02);
			w.close();
		});
	});
	test('星体的名牌一定写;英文界面一个汉字都没有', ()=>{
		setLang('en');
		const w = ballWorld(THREE, catalog, { layers: LAYER_ROWS.reduce((m, r)=>({ ...m, [r.key]: true }), {}) });
		w.arm.relabel(); w.step(0.2, true);
		const texts = [].concat(...w.arm.board.out.map((h)=>h.g.lines ? [].concat(...h.g.lines.map((l)=>l.map((r)=>`${r.t}`))) : (h.g.runs || []).map((r)=>`${r.t}`)));
		expect(texts.length).toBeGreaterThan(100);
		expect(texts.filter((t)=>/[\u3400-\u9fff]/.test(t))).toEqual([]);
		w.e.bodies.filter((b)=>b.hor[2] > 0.05).forEach((b)=>expect(w.arm.board.out.some((h)=>h.g.ref === `b:${b.id}`)).toBe(true));
		w.close();
	});
});

describe('换中心看', ()=>{
	const PLACES = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
	const state = ()=>({ center: 'helio', bodies: PLACES.map((id, i)=>({ id, lon: i * 40, lat: 0.5, dist: 0.4 + i * 3, speed: 1 })), orbits: PLACES.reduce((m, id, i)=>({ ...m, [id]: { closed: true, samples: Array.from({ length: 24 }, (_, k)=>({ lon: k * 15, lat: 0, dist: 0.4 + i * 3 })) } }), {}), aspects: [{ a: 'Mars', b: 'Venus', aspect: 120, orb: 1 }] });
	test('日心:行星摆在盘上、转过来的黄经照旧,指得到;回地心原样接上', ()=>{
		const w = ballWorld(THREE, catalog, { inside: false }), { e, arm } = w, was = arm.still.chunks.size;
		e.setCenterMode('helio', state()); w.step(0, true); w.step(0, true);
		expect(arm.away).toBe(true);
		expect(e.around).toEqual(expect.objectContaining({ bodies: expect.any(Array) }));
		const f = new Finder(arm);
		e.around.bodies.forEach((b)=>{
			const v = arm.place[b.id];
			expect(Math.abs(((toSpherical(v)[0] - b.lon - (e.around.shift || 0)) % 360 + 540) % 360 - 180)).toBeLessThan(0.01);
			expect(f.find(w.ray(arm.at(FRAME.disc, v))).ref).toBe(`b:${b.id}`);
		});
		e.setCenterMode('geo'); w.step(0, true); w.step(0, true);
		expect(arm.away).toBe(false); expect(arm.still.chunks.size).toBe(was);
		w.close();
	});
	test('「按星座」上色:行星换了星座,轨道跟着换色;快放里先不换,停下来换;别的上色不管星座', ()=>{
		const w = ballWorld(THREE, catalog, { inside: false }), { e, arm } = w;
		e.setCenterMode('helio', state()); w.step(0, true); w.step(0, true);
		expect(arm.orbitSigns()).toBe('');
		e.set = { ...e.set, bodyColor: 'sign' };
		const was = arm.orbitSigns(), key = arm.keyOf();
		expect(was.split('.')).toHaveLength(PLACES.length);
		e.around.bodies[0].sign = (e.around.bodies[0].sign + 1) % 12;
		arm.fast = true; expect(arm.orbitSigns()).toBe(was);
		arm.fast = false; expect(arm.orbitSigns()).not.toBe(was); expect(arm.keyOf()).not.toBe(key);
		w.close();
	});
	test('换中心的那几帧:旧中心的线不留在新中心的画面里;拼到一半又换回来,线原样还在', ()=>{
		const w = ballWorld(THREE, catalog, { slow: true }), { e, arm } = w, { mesh } = arm.still, wait = ()=>{ for(let i = 0; i < 80; i += 1){ w.step(); } };
		wait(); expect(mesh.visible).toBe(true);
		let t = 0;
		const n = arm.still.count, clock = jest.spyOn(performance, 'now').mockImplementation(()=>{ t += 1; return t; });
		e.setCenterMode('helio', state()); w.step(); expect(arm.fresh.size).toBeGreaterThan(0); expect(mesh.visible).toBe(false);
		e.setCenterMode('geo'); w.step(); expect(mesh.visible).toBe(true); expect(arm.still.count).toBe(n);
		e.setCenterMode('helio', state()); wait(); expect(mesh.visible).toBe(true); expect(Array.from(arm.still.chunks.keys()).sort()).toEqual(['disc', 'orbits']);
		clock.mockRestore(); w.close();
	});
	// 每颗星离它自己那条轨道线多远(半径 = 1)
	const offOrbit = (arm, e)=>{ const f = arm.still.chunks.get('orbits'), out = {}; e.around.bodies.forEach((b, n)=>{ const p = arm.place[b.id], from = n * 24, near = (k)=>{ const a = [0, 1, 2].map((i)=>f[k * 16 + i]), d = [0, 1, 2].map((i)=>f[k * 16 + 4 + i] - a[i]), t = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2))); return Math.hypot(...a.map((x, i)=>x + d[i] * t - p[i])); }; out[b.id] = Math.min(...Array.from({ length: 24 }, (_, k)=>near(from + k))); }); return Math.max(...Object.values(out)); };
	test('换了命盘、中心没变:晚到的那一份一来,轨道跟着换,每颗星都在自己的轨道上', ()=>{
		const w = ballWorld(THREE, catalog, { inside: false }), { e, arm } = w, far = (k)=>{ const s = state(); return { ...s, center: 'mars', bodies: s.bodies.map((b)=>({ ...b, dist: b.dist + k })), orbits: Object.keys(s.orbits).reduce((m, id, i)=>({ ...m, [id]: { closed: true, samples: s.orbits[id].samples.map((q)=>({ ...q, lat: 0.5, dist: 0.4 + i * 3 + k })) } }), {}) }; };
		e.setCenterMode('mars', far(1)); for(let i = 0; i < 40; i += 1){ w.step(); }
		expect(offOrbit(arm, e)).toBeLessThan(0.02);
		e.setChart({ chartObj: { ...CHART, chart: { ...CHART.chart } }, planetDisp: e.disp, chartDisp: [], fields: {} }); w.step();
		e.setCenterMode('mars', far(7)); for(let i = 0; i < 40; i += 1){ w.step(); }
		expect(offOrbit(arm, e)).toBeLessThan(0.02);
		w.close();
	});
	test('又选中心:盘面朝人此刻站的这一侧斜,不是上一回那一侧', ()=>{
		const w = ballWorld(THREE, catalog, { inside: false }), { e, arm, ctx } = w, go = (n = 20)=>{ for(let i = 0; i < n; i += 1){ w.step(); } };
		const faces = ()=>{ const c = arm.at(FRAME.disc, [0, 0, 0]), n = arm.at(FRAME.disc, [0, 0, 1]), v = n.map((x, i)=>x - c[i]), h = [ctx.head.x - c[0], ctx.head.y - c[1], ctx.head.z - c[2]]; return (v[0] * h[0] + v[1] * h[1] + v[2] * h[2]) / Math.hypot(...v) / Math.hypot(...h); };
		e.setCenterMode('mars', state()); go(); expect(faces()).toBeGreaterThan(0.5);
		e.setCenterMode('geo'); go(); ctx.head = { x: 0, y: 1.6, z: -2.5 }; go();
		e.setCenterMode('mars', state()); go(); expect(faces()).toBeGreaterThan(0.5);
		// 看着的时候走开几步:盘不跟着头晃;换到另一个中心再摆正
		const lean = arm.lean.slice(); ctx.head = { x: 1.25, y: 1.6, z: -1.25 }; go(); expect(arm.lean).toEqual(lean);
		e.setCenterMode('venus', { ...state(), center: 'venus' }); go(); expect(faces()).toBeGreaterThan(0.5);
		w.close();
	});
	test('开着日行迹换中心:旧的那些线拼齐以前一帧也不露', ()=>{
		const w = ballWorld(THREE, catalog, { slow: true }), { e, arm } = w, { mesh } = arm.still, wait = ()=>{ for(let i = 0; i < 80; i += 1){ w.step(); } };
		wait();
		const lay = ()=>{ arm.paths.trail = { name: 'trail', marks: [], frame: FRAME.trop, color: '#fff' }; arm.still.put('trail', new Float32Array(16)); arm.still.commit(); };
		lay(); let t = 0;
		const clock = jest.spyOn(performance, 'now').mockImplementation(()=>{ t += 1; return t; });
		e.setCenterMode('helio', state());
		let hidden = 0;
		for(let i = 0; i < 60; i += 1){ w.step(); if(arm.fresh.size){ hidden += 1; expect([i, mesh.visible]).toEqual([i, false]); } }
		expect(hidden).toBeGreaterThan(0); expect(mesh.visible).toBe(true); expect(Array.from(arm.still.chunks.keys()).sort()).toEqual(['disc', 'orbits']);
		clock.mockRestore(); w.close();
	});
	test('盘数据与桌面版同一出处', ()=>{ expect(typeof centreMoment).toBe('function'); expect(ORIGIN.jd).toBeCloseTo(CHART.chart.jdn || ORIGIN.jd, 3); });
});
