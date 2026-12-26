// 3D 星盘捧在面前时的几个固定看法与俯角、经度:转到位以后人看到的那一面,与桌面版镜头转到位时看到的同一面、同一头朝上(两种画法、南北半球);
// 斜着的时候指星、名牌、相位线照旧跟画的一致;锁着时整颗当一块转;走进球里、复位就摆平;平面那一页的镜头不动。
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballEngine, paperPens, CHART } from './helpers/ballWorld';
import { CHARTS } from './helpers/plainWorld';
import { chartWorld } from './helpers/chartWorld';
import { STYLE_PLAIN } from '../../components/astro3d/astro3dMain/sceneConst';
import { SkyBallEngine } from '../../components/astro3d/skyball/SkyBallEngine';
import { VIEW_KEYS, viewName, FLY_MS } from '../xr/skyball/viewpoints';
import { fromObject } from '../xr/skyball/frames';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return Object.assign({}, m.exports, jest.requireActual('./helpers/fatLines').fatLines(m.exports));
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

let catalog, pens, open;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); open = []; });
afterEach(()=>{ open.forEach((w)=>w.close()); pens.mockRestore(); setLang('en'); });
const world = (o)=>{ const w = chartWorld(catalog, o); open.push(w); return w; };

const V = (x, y, z)=>new THREE.Vector3(x, y, z), angle = (a, b)=>Math.acos(Math.max(-1, Math.min(1, a.dot(b)))) * 180 / Math.PI;
const LAND = Math.ceil(FLY_MS / 1000 * 72) + 2;
// 人看过去:朝向人的那一头、画面的上方。换到物体自己的坐标里
const seen = (w, object)=>{
	const c = V().setFromMatrixPosition(w.scene.matrixWorld), to = V(w.ctx.head.x, w.ctx.head.y, w.ctx.head.z).sub(c).normalize(), up = V(0, 1, 0).addScaledVector(to, -to.y).normalize(), q = object.getWorldQuaternion(new THREE.Quaternion()).invert();
	return { to: to.applyQuaternion(q), up: up.applyQuaternion(q) };
};
const root = (w)=>w.scene.children.find((o)=>o.name === 'quest-skyball');
const ballSeen = (w)=>{ const s = seen(w, root(w)); return { to: V(...fromObject(s.to.toArray())), up: V(...fromObject(s.up.toArray())) }; };
// 桌面版真的飞一次,镜头落定后看到的
const desktop = (e, key)=>{
	const p = SkyBallEngine.presets().find((x)=>x.key === key);
	if(p.up !== e.set.up){ e.setSettings({ ...e.set, up: p.up }); }
	e.flyPreset(key); e.anim = null; e.cam.pose = null; e.cam.refresh();
	return { to: V(...e.cam.m.slice(6)), up: V(...e.cam.m.slice(3, 6)) };
};
const tell = (w)=>w.target.probe.chart();

describe('浑天仪', ()=>{
	const PLACES = [['北纬 26°', null], ['南纬 34°', { ...CHART, params: { ...CHART.params, lat: '33s52', lon: '151e12' } }]];
	PLACES.forEach(([where, chartObj])=>VIEW_KEYS.forEach((key)=>test(`${where} · ${key}:转到位后与桌面版看到的同一面、同一头朝上;连竖轴一起换并存下`, ()=>{
		const set = (e)=>{ if(chartObj){ e.setChart({ chartObj, planetDisp: e.sky.planetDisp || new Set(['Sun', 'Moon', 'Mars', 'Asc', 'MC']), chartDisp: [], fields: {} }); e.slide = null; e.offset = 0; e.moment(true); } return e; };
		const w = world({ engine: set(ballEngine(catalog)) }), want = desktop(set(ballEngine(catalog)), key), flat = [w.e.cam.yaw, w.e.cam.pitch, w.e.cam.pose];
		expect(w.chart.views()).toContain(key);
		w.panel.act(`ball:view:${key}`); w.step(LAND);
		const got = ballSeen(w);
		expect(angle(got.to, want.to)).toBeLessThan(0.15);
		expect(angle(got.up, want.up)).toBeLessThan(0.15);
		expect(w.e.set.up).toBe(SkyBallEngine.presets().find((x)=>x.key === key).up);
		expect([w.e.cam.yaw, w.e.cam.pitch, w.e.cam.pose]).toEqual(flat);      // 平面那一页正看着的样子不动
	})));
	test('平滑转过去,不跳;半路换一个也接得上', ()=>{
		const w = world(); let was = root(w).getWorldQuaternion(new THREE.Quaternion()), most = 0;
		const each = ()=>{ const q = root(w).getWorldQuaternion(new THREE.Quaternion()); most = Math.max(most, 2 * Math.acos(Math.min(1, Math.abs(q.dot(was)))) * 180 / Math.PI); was = q; };
		w.panel.act('ball:view:asc'); w.step(20, 1 / 72, each); w.panel.act('ball:view:pole'); w.step(25, 1 / 72, each); w.panel.act('ball:view:vernal'); w.step(LAND, 1 / 72, each);
		expect(most).toBeLessThan(9); expect(most).toBeGreaterThan(1);
	});
	test('斜着的时候:指得到、名牌与相位线都在画着的地方', ()=>{
		const w = world();
		['side', 'tilt', 'asc', 'vernal'].forEach((key)=>{
			w.panel.act(`ball:view:${key}`); w.step(LAND + 40);
			const ad = w.target.inspect(), h = w.ctx.head, c = V().setFromMatrixPosition(w.scene.matrixWorld);
			let hit = 0, near = 0;
			w.e.bodies.forEach((b)=>{
				const t = { key: `b:${b.id}`, ref: `b:${b.id}` }, p = ad.position(t), v = V(p.x, p.y, p.z), out = v.clone().sub(c), eye = V(h.x, h.y, h.z);
				// 画的位置 = 引擎的地平方向经这一层转出去的
				const drawn = root(w).localToWorld(V(w.e.now.byId[b.id].hor[0], w.e.now.byId[b.id].hor[2], -w.e.now.byId[b.id].hor[1]));
				expect(drawn.distanceTo(v)).toBeLessThan(1e-6);
				if(out.dot(eye.clone().sub(v)) <= 0.1){ return; }      // 背面的
				near += 1;
				const d = v.clone().sub(eye).normalize(), got = ad.pick({ origin: { ...h }, direction: { x: d.x, y: d.y, z: d.z } }, 1);
				if(got && got.ref === t.ref){ hit += 1; }
			});
			expect(near).toBeGreaterThan(1); expect(hit / near).toBeGreaterThan(0.7);      // 挨得近的两颗只能指中一颗
			w.target.strings().forEach((s)=>{ [s.a, s.b].filter((x)=>x && x.isVector3).forEach((p)=>expect(p.distanceTo(c)).toBeLessThan(0.6)); });
		});
	});
	test('俯角与经度两根杆:跟手,人看到的角度就是杆上的数;来回对得上;出了范围夹住', ()=>{
		const w = world(), { panel } = w;
		panel.act('ball:lean');
		[-90, -45, 0, 30, 60, 90].forEach((deg)=>{
			panel.slide('ball:track:pitch', (deg + 90) / 180, 'start'); panel.slide('ball:track:pitch', (deg + 90) / 180, 'move'); w.step(20);
			expect(tell(w).pose.pitch).toBeCloseTo(deg, 3); expect(Math.asin(ballSeen(w).to.z) * 180 / Math.PI).toBeCloseTo(deg, 1);
			panel.slide('ball:track:pitch', (deg + 90) / 180, 'end');
		});
		panel.slide('ball:track:pitch', (20 + 90) / 180, 'move'); panel.slide('ball:track:pitch', (20 + 90) / 180, 'end');
		['zenith', 'pole', 'ecliptic'].forEach((up)=>{
			w.e.setSettings({ ...w.e.set, up }); w.step(3);
			[0, 90, 200, 359].forEach((deg)=>{
				panel.slide('ball:track:lon', deg / 360, 'start'); panel.slide('ball:track:lon', deg / 360, 'move'); w.step(LAND);
				expect(Math.abs(((tell(w).pose.lon - deg + 540) % 360) - 180)).toBeLessThan(0.01);
				expect(tell(w).pose.pitch).toBeCloseTo(20, 2);
				// 与桌面版同一个「经度」:照它把桌面镜头转过去,看到的是同一面
				const d = ballEngine(catalog, { set: { up } }); d.turn(deg); d.anim = null; d.cam.pose = null; d.cam.pitch = 20; d.cam.base = d.baseOf(up); d.cam.refresh();
				expect(angle(ballSeen(w).to, V(...d.cam.m.slice(6)))).toBeLessThan(0.2);
				d.dispose(); panel.slide('ball:track:lon', deg / 360, 'end');
			});
		});
	});
	test('走进球里就摆平,头顶朝天顶;出来、复位都回到开场那一面', ()=>{
		const w = world(), first = root(w).getWorldQuaternion(new THREE.Quaternion());
		w.panel.act('ball:view:asc'); w.step(LAND); expect(Math.abs(tell(w).pose.pitch)).toBeLessThan(1);
		w.go(true);
		expect(V(0, 1, 0).applyQuaternion(root(w).getWorldQuaternion(new THREE.Quaternion())).y).toBeCloseTo(1, 9);
		w.go(false); expect(root(w).getWorldQuaternion(new THREE.Quaternion()).angleTo(first)).toBeLessThan(1e-6);
		w.panel.act('ball:view:side'); w.step(LAND); expect(root(w).getWorldQuaternion(new THREE.Quaternion()).angleTo(first)).toBeGreaterThan(0.1);
		w.e.setSettings({ ...w.e.set, up: 'zenith' });
		w.services.state.orbHead = { ...w.ctx.head }; w.step(2);      // 复位
		expect(V(0, 1, 0).applyQuaternion(root(w).getWorldQuaternion(new THREE.Quaternion())).y).toBeCloseTo(1, 9);
		// 站在球里点不动这些
		w.go(true); const q = root(w).quaternion.clone(); w.chart.view('pole'); w.chart.lean({ pitch: 80 }, true); w.step(LAND); expect(root(w).quaternion.angleTo(q)).toBeLessThan(1e-9);
	});
	test('摆正:竖轴立直,朝着人的那一面不变', ()=>{
		const w = world();
		w.panel.act('ball:view:asc'); w.step(LAND); const lon = tell(w).pose.lon;
		w.panel.act('ball:level'); w.step(LAND);
		expect(V(0, 1, 0).applyQuaternion(root(w).getWorldQuaternion(new THREE.Quaternion())).y).toBeCloseTo(1, 6); expect(Math.abs(((tell(w).pose.lon - lon + 540) % 360) - 180)).toBeLessThan(0.1);
	});
	test('锁着一颗时整颗当一块硬的转;松开慢慢回正,不跳;换看法先松开', ()=>{
		const w = world();
		w.panel.act('ball:view:side'); w.step(LAND);
		const local = root(w).quaternion.clone(); w.at.locked = true;
		for(let i = 0; i < 40; i += 1){ w.scene.quaternion.setFromEuler(new THREE.Euler(i * 0.01, i * 0.02, 0)); w.step(); expect(root(w).quaternion.angleTo(local)).toBeLessThan(1e-6); }
		w.at.locked = false; let was = null, most = 0;
		for(let i = 0; i < 300; i += 1){ w.scene.quaternion.slerp(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), 0.8), 0.06); if(i > 200){ w.scene.quaternion.setFromAxisAngle(V(0, 1, 0), 0.8); } w.step(); const q = root(w).getWorldQuaternion(new THREE.Quaternion()); if(was){ most = Math.max(most, q.angleTo(was)); } was = q; }
		expect(most * 180 / Math.PI).toBeLessThan(6); expect(tell(w).pose.pitch).toBeCloseTo(4, 0);
		w.at.locked = true; w.panel.act('ball:view:tilt'); expect(w.services.unlock).toHaveBeenCalled(); expect(w.at.locked).toBe(false);
	});
	test('「找」里点一颗:从外面看俯仰一起转到正对着人;站在里头只左右转', ()=>{
		const w = world();
		['b:Mars', 'p:pn', 'p:en', 'p:es', 'p:ve', 'w:90'].forEach((ref)=>{
			w.panel.act(`ball:find:${ref}`); w.step(LAND);
			const p = w.target.inspect().position({ key: ref, ref }), c = V().setFromMatrixPosition(w.scene.matrixWorld), v = V(p.x, p.y, p.z).sub(c).normalize(), eye = V(w.ctx.head.x, w.ctx.head.y, w.ctx.head.z).sub(c).normalize();
			expect([ref, angle(v, eye) < 10.2]).toEqual([ref, true]);      // 太靠两头的留十度斜(同桌面版)
			expect(w.services.shown.ref).toBe(ref);
		});
		expect(w.services.lookAt).not.toHaveBeenCalled();
		w.go(true); const q = root(w).quaternion.clone();
		w.panel.act('ball:find:b:Mars'); w.step(LAND);
		expect(w.services.lookAt).toHaveBeenCalledTimes(1); expect(root(w).quaternion.angleTo(q)).toBeLessThan(1e-9);
	});
	test('慢慢转:斜着也绕自己的竖轴转,俯角不变', ()=>{
		const w = world(); w.panel.act('ball:view:tilt'); w.step(LAND); const was = tell(w).pose;
		w.e.setSettings({ ...w.e.set, spin: true }); w.step(144);
		expect(tell(w).pose.pitch).toBeCloseTo(was.pitch, 2); expect(Math.abs(((tell(w).pose.lon - was.lon + 540) % 360) - 180)).toBeGreaterThan(10);
	});
	test('播放着、竖轴是天极:看法跟着那一头走,天一转不散架', ()=>{
		const w = world(); w.panel.act('ball:view:pole'); w.step(LAND);
		w.e.set = { ...w.e.set, speed: 'two' }; w.e.play(true); w.step(72);
		expect(tell(w).pose.pitch).toBeGreaterThan(89);
	});
	test('稳着的时候不分配、不重写:摆法一样就一直是那一个', ()=>{
		const w = world(); w.panel.act('ball:view:side'); w.step(LAND + 200); const q = root(w).quaternion.clone(); w.step(50); expect(root(w).quaternion.angleTo(q)).toBeLessThan(1e-7);
	});
});

describe('简洁画法', ()=>{
	const plain = (o = {})=>world({ look: STYLE_PLAIN, plain: o });
	const shell = (w)=>w.a.scene.parent;
	// 桌面版镜头落定的地方:sph(经, 纬) 朝球心看,上方是场景的 +y
	const want = (a, key)=>{ const p = a.getCameraPresets()[{ horizon: 'horizonAsc', pole: 'northPole', ecliptic: 'eclipticPole' }[key] || key], lon = p.lon * Math.PI / 180, lat = p.lat * Math.PI / 180, to = V(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)); return { to, up: V(0, 1, 0).addScaledVector(to, -to.y).normalize() }; };
	['north', 'south'].forEach((place)=>VIEW_KEYS.forEach((key)=>test(`${place} · ${key}:与桌面版看到的同一面`, ()=>{
		const w = plain({ chart: CHARTS[place] }), eye = w.a.camera.position.toArray();
		w.panel.act(`ball:view:${key}`); w.step(LAND);
		const got = seen(w, shell(w)), d = want(w.a, key);
		expect(angle(got.to, d.to)).toBeLessThan(0.15); expect(angle(got.up, d.up)).toBeLessThan(0.3);
		expect(w.a.camera.position.toArray()).toEqual(eye);
	})));
	test('两根杆、摆正、走进球里、复位', ()=>{
		const w = plain();
		w.panel.act('ball:lean');
		w.panel.slide('ball:track:pitch', 0.75, 'start'); w.step(LAND); expect(tell(w).pose.pitch).toBeCloseTo(45, 3); w.panel.slide('ball:track:pitch', 0.75, 'end');
		w.panel.slide('ball:track:lon', 0.5, 'start'); w.step(LAND); expect(tell(w).pose.lon).toBeCloseTo(180, 3); expect(tell(w).pose.pitch).toBeCloseTo(45, 3);
		// 杆上的经度 = 黄经:黄经 180° 那一点朝着人
		const p = w.a.worldLonLat(180, 45), lon = p.lon * Math.PI / 180, lat = p.lat * Math.PI / 180;
		expect(angle(seen(w, shell(w)).to, V(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon)))).toBeLessThan(0.1);
		w.panel.act('ball:level'); w.step(LAND); expect(V(0, 1, 0).applyQuaternion(shell(w).quaternion).y).toBeCloseTo(1, 6);
		w.panel.act('ball:view:side'); w.step(LAND); w.go(true); expect(shell(w).quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-9);
		w.go(false); expect(shell(w).quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-9);
	});
	test('斜着也指得到、相位线与合成一次画的名牌跟着走', ()=>{
		const w = plain(); w.panel.act('ball:view:asc'); w.step(LAND);
		const ad = w.target.inspect(), eye = V(w.ctx.head.x, w.ctx.head.y, w.ctx.head.z); let hit = 0, all = 0;
		w.a.planetMap.forEach((g, id)=>{
			g.updateWorldMatrix(true, false); const v = g.getWorldPosition(V()), p = ad.position({ key: `p:${id}`, id });
			expect(V(p.x, p.y, p.z).distanceTo(v)).toBeLessThan(1e-3);
			all += 1; const d = v.clone().sub(eye).normalize(), t = ad.pick({ origin: w.ctx.head, direction: { x: d.x, y: d.y, z: d.z } }, 1); if(t){ hit += 1; }
		});
		expect(all).toBeGreaterThan(8); expect(hit).toBeGreaterThan(all * 0.7);
	});
	test('「找」:星体、四轴点了开卡片并转到面前;极与春分点只转过去;没画的说一声', ()=>{
		const w = plain(), s = w.chart.spots();
		expect(s.body.map((x)=>x.ref)).toEqual(expect.arrayContaining(['b:Sun', 'b:Moon', 'b:Mars'])); expect(s.point.map((x)=>x.ref)).toEqual(['p:pn', 'p:en', 'p:ve']); expect(w.chart.spots()).toBe(s);
		const facing = (v)=>{ const c = V().setFromMatrixPosition(w.scene.matrixWorld); return angle(v.sub(c).normalize(), V(w.ctx.head.x, w.ctx.head.y, w.ctx.head.z).sub(c).normalize()); };
		[...s.body, ...s.angle].forEach((x)=>{ w.panel.act(`ball:find:${x.ref}`); w.step(LAND); const p = w.target.inspect().position(w.services.shown); expect([x.ref, w.services.shown.id]).toEqual([x.ref, x.ref.slice(2)]); expect([x.ref, facing(V(p.x, p.y, p.z)) < 0.2]).toEqual([x.ref, true]); });
		w.services.show.mockClear();
		w.panel.act('ball:find:p:ve'); w.step(LAND); expect(w.services.show).not.toHaveBeenCalled(); expect(angle(seen(w, shell(w)).to, want(w.a, 'vernal').to)).toBeLessThan(0.2);
		w.chart.turn('b:Nothing'); expect(w.services.said.pop()).toBe('这张图上没有画它');
		w.go(true); w.panel.act('ball:find:p:pn'); expect(w.services.lookAt).toHaveBeenCalledTimes(1); expect(w.services.at.y).toBeGreaterThan(1.7);
	});
	test('慢慢转:只在从外面看时转,锁着不转;看法照旧接得上', ()=>{
		const w = plain({ opt: { '摄像机旋转': true } }), a0 = tell(w).pose.lon; w.step(72);
		expect(Math.abs(((tell(w).pose.lon - a0 + 540) % 360) - 180)).toBeCloseTo(9, 0);
		w.at.locked = true; const q = shell(w).quaternion.clone(); w.step(72); expect(shell(w).quaternion.angleTo(q)).toBeLessThan(1e-6); w.at.locked = false;
		w.go(true); w.step(20); expect(shell(w).quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-9);
	});
});
test('名字两种语言都有;中文照桌面版', ()=>{
	expect(VIEW_KEYS.map(viewName)).toEqual(SkyBallEngine.presets().map((p)=>p.label)); expect(VIEW_KEYS).toEqual(SkyBallEngine.presets().map((p)=>p.key));
	setLang('en'); VIEW_KEYS.forEach((k)=>expect(viewName(k)).toMatch(/^[A-Z][a-z ]+$/));
});
