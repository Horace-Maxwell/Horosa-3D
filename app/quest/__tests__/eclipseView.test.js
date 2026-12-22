// 日月食照真的画:盘面单子怎么取、日面贴在哪、哪边被咬、天多暗、画完复原(天空几何用天文馆自己的换算)。
import path from 'path';

let B;
let view;
let planetariumSky;
let toSkyVector;
let projectedEquatorialItem;
beforeAll(()=>{
	window.BABYLON = window.BABYLON || require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));   // eslint-disable-line global-require
	B = window.BABYLON;
	view = require('../xr/eclipseView');   // eslint-disable-line global-require
	({ planetariumSky } = require('../xr/planetariumSky'));   // eslint-disable-line global-require
	({ toSkyVector } = require('../../components/planetarium/babylon/skyMath'));   // eslint-disable-line global-require
	({ projectedEquatorialItem } = require('../../components/planetarium/planetariumProjection'));   // eslint-disable-line global-require
});

const JD = 2461619.9203;                      // 2027-08-02 10:05 世界时
const LUXOR = { lat: 25.69, lon: 32.64 };
const SUN = { ra: 132.2, decl: 17.75 };       // 当日历元
const flush = async ()=>{ for(let i = 0; i < 6; i += 1){ await Promise.resolve(); } };   // eslint-disable-line no-await-in-loop

function stage({ moonOff = [0.1, 0], obs = LUXOR, jd = JD } = {}){
	const engine = new B.NullEngine();
	const scene = new B.Scene(engine);
	const group = new B.TransformNode('body-layer', scene);
	const place = (eq)=>toSkyVector(projectedEquatorialItem(eq, jd, obs, true), 820);
	const ball = (id, eq, diameter)=>{
		const m = B.MeshBuilder.CreateSphere(`body-${id}`, { diameter, segments: 6 }, scene);
		m.position = place(eq);
		m.parent = group;
		const alt = projectedEquatorialItem(eq, jd, obs, true).altitudeAppa;
		m.metadata = { body: { id, name: id, altitudeAppa: alt } };
		const halo = B.MeshBuilder.CreateSphere(`body-halo-${id}`, { diameter: diameter * 2, segments: 6 }, scene);
		halo.parent = group;
		return m;
	};
	const Sun = ball('Sun', SUN, 28);
	const Moon = ball('Moon', { ra: SUN.ra + moonOff[0], decl: SUN.decl + moonOff[1] }, 20);
	const disc = B.MeshBuilder.CreatePlane('moon-phase-disc', { size: 22 }, scene);
	disc.parent = group;
	const name = B.MeshBuilder.CreatePlane('label-Moon', { size: 10 }, scene);
	name.parent = group;
	name.metadata = { labelKind: 'body', bodyMesh: Moon };
	const mars = ball('Mars', { ra: 180, decl: 0 }, 15);
	const inst = {
		props: { fields: {} }, state: {},
		renderer: {
			scene, bodyMeshes: { Sun, Moon, Mars: mars }, _readoutJd: jd, _readoutObserver: obs, refractionActive: ()=>true,
			lastData: { sky: { mode: 'day' } }, _lastSyncedSkyMode: 'day', viewMode: 'ground',
			skyModeFromSunAlt: (a)=>(a > 0 ? 'day' : (a > -6 ? 'civilTwilight' : 'night')),
			updateSky: jest.fn(function sky(d){ this._lastSyncedSkyMode = d.sky.mode; }),
		},
	};
	const frame = ()=>scene.onBeforeRenderObservable.notifyObservers(scene);
	return { engine, scene, inst, frame, disc, r: inst.renderer };
}
// 月亮自西往东从日面南边一点穿过去,两小时;日面半径 0.2627°,月面半径按需给
const pass = (moonR, y = 0)=>({
	kind: 'solar', around: JD, start: JD - 1 / 24, step: 1 / 720,
	rows: Array.from({ length: 61 }, (_, i)=>[(i - 30) * 0.02, y, 0.2627, moonR]),
});
const install = (s, track)=>{
	const ask = jest.fn(async ()=>track);
	const v = view.installEclipseView(B, s.inst, planetariumSky(s.inst), { ask });
	return { v, ask };
};
const quad = (s)=>s.scene.meshes.find((m)=>m.metadata && m.metadata.questEclipse);

describe('盘面', ()=>{
	test('两格之间按比例;时段外没有', ()=>{
		const t = { start: 10, step: 0.5, rows: [[0, 2], [1, 4], [3, 0]] };
		expect(view.trackAt(t, 10)).toEqual([0, 2]);
		expect(view.trackAt(t, 10.25)).toEqual([0.5, 3]);
		expect(view.trackAt(t, 11)).toEqual([3, 0]);
		expect(view.trackAt(t, 11.01)).toBeNull();
		expect(view.trackAt(t, 9.99)).toBeNull();
		expect(view.trackAt({ rows: null }, 10)).toBeNull();
	});
	test('遮住的面积:没碰上 0、全食 1、环食按面积比、碰一半的与逐点数出来的一致', ()=>{
		expect(view.covered(1, 1, 2)).toBe(0);
		expect(view.covered(1, 1.05, 0.02)).toBe(1);
		expect(view.covered(1, 0.9, 0.05)).toBeCloseTo(0.81, 6);
		let hit = 0;
		let all = 0;
		for(let x = -1; x <= 1; x += 0.004){
			for(let y = -1; y <= 1; y += 0.004){
				if(x * x + y * y <= 1){ all += 1; if((x - 0.7) ** 2 + (y - 0.3) ** 2 <= 0.95 * 0.95){ hit += 1; } }
			}
		}
		expect(view.covered(1, 0.95, Math.hypot(0.7, 0.3))).toBeCloseTo(hit / all, 3);
	});
	test('天色只会更暗:偏食不动,差一点食既像刚日落,食既再暗一档;本来就黑的不变亮', ()=>{
		expect([0.5, 0.96, 1].map((c)=>view.skyUnder('day', c))).toEqual(['day', 'civilTwilight', 'nauticalTwilight']);
		expect(view.skyUnder('night', 1)).toBe('night');
	});
});

describe('画面', ()=>{
	test('食既:日面换上去、太阳与月亮的球收起(别的星不动)、天暗下来;挪出食的时段全部复原', async ()=>{
		const s = stage();
		const { v, ask } = install(s, pass(0.28));
		s.frame();
		expect(ask).not.toHaveBeenCalled();   // 头一帧还不知道在不在快放
		s.frame();
		expect(ask).toHaveBeenCalledWith({ jd: JD, lat: LUXOR.lat, lon: LUXOR.lon });
		await flush();
		s.frame();
		expect(v.state).toMatchObject({ kind: 'solar', cover: 1, total: true });
		const masks = ()=>['body-Sun', 'body-halo-Sun', 'body-Moon', 'body-halo-Moon', 'moon-phase-disc', 'body-Mars'].map((n)=>s.scene.getMeshByName(n).layerMask !== 0);
		expect(masks()).toEqual([false, false, false, false, false, true]);
		expect(s.scene.getMeshByName('label-Moon').visibility).toBe(0);     // 不跟太阳的名牌叠着
		expect(s.scene.getMeshByName('body-Sun').isEnabled()).toBe(true);   // 照样指得到
		expect(s.r._lastSyncedSkyMode).toBe('nauticalTwilight');
		expect(quad(s).material.getClassName()).toBe('ShaderMaterial');
		// 贴片中心就在太阳那里
		const pos = quad(s).getVerticesData(B.VertexBuffer.PositionKind);
		const mid = [0, 1, 2].map((i)=>(pos[i] + pos[6 + i]) / 2);
		const sun = s.r.bodyMeshes.Sun.position;
		expect(Math.hypot(mid[0] - sun.x, mid[1] - sun.y, mid[2] - sun.z)).toBeLessThan(0.01);
		// 出了单子的时段
		s.r._readoutJd = JD + 0.2;
		s.frame();
		expect(v.state).toBeNull();
		expect(quad(s)).toBeUndefined();
		expect(masks()).toEqual([true, true, true, true, true, true]);
		expect(s.scene.getMeshByName('label-Moon').visibility).toBe(1);
		expect(s.r._lastSyncedSkyMode).toBe('day');
		expect(ask).toHaveBeenCalledTimes(1);
		v.dispose(); s.engine.dispose();
	});
	test('食既后从外面看着把时间拨过去:遮了多少也归零(不然回到地面天一直暗着);「真实大小」时日面跟着缩', async ()=>{
		const s = stage();
		const { v } = install(s, pass(0.28));
		s.frame(); s.frame();
		await flush();
		s.frame();
		expect(s.r._questEclipseCover).toBe(1);
		const wide = ()=>{ const p = quad(s).getVerticesData(B.VertexBuffer.PositionKind); return Math.hypot(p[0] - p[3], p[1] - p[4], p[2] - p[5]); };
		const was = wide();
		s.r.bodyMeshes.Sun.scaling.setAll(0.25);
		s.frame();
		expect(wide() / was).toBeCloseTo(0.25, 2);
		s.r.viewMode = 'orbit';
		s.r._readoutJd = JD + 0.2;
		s.frame();
		expect(s.r._questEclipseCover).toBe(0);
		v.dispose(); s.engine.dispose();
	});
	test('咬进去的方向:日面贴片的东、北对得上天上真的东、北', async ()=>{
		const s = stage();
		const { v } = install(s, pass(0.26));
		s.frame(); s.frame(); await flush(); s.frame();
		const pos = quad(s).getVerticesData(B.VertexBuffer.PositionKind);
		const uv = quad(s).getVerticesData(B.VertexBuffer.UVKind);
		const at = (i)=>new B.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
		const east = at(1).subtract(at(0)).normalize();
		const north = at(3).subtract(at(0)).normalize();
		expect(uv[2] - uv[0]).toBeGreaterThan(0);
		expect(uv[7] - uv[1]).toBeGreaterThan(0);
		// 真把一颗星放在太阳东边半度、北边半度
		const dir = (ra, decl)=>toSkyVector(projectedEquatorialItem({ ra, decl }, JD, LUXOR, true), 820);
		const sun = s.r.bodyMeshes.Sun.position;
		const toE = dir(SUN.ra + 0.5, SUN.decl).subtract(sun).normalize();
		const toN = dir(SUN.ra, SUN.decl + 0.5).subtract(sun).normalize();
		expect(B.Vector3.Dot(east, toE)).toBeGreaterThan(0.999);
		expect(B.Vector3.Dot(north, toN)).toBeGreaterThan(0.999);
		v.dispose(); s.engine.dispose();
	});
	test('离得远不问;快放时不问;此地没有食就什么都不画,也不反复问', async ()=>{
		const far = stage({ moonOff: [20, 0] });
		const a = install(far, pass(0.28));
		far.frame(); far.frame(); await flush(); far.frame();
		expect(a.ask).not.toHaveBeenCalled();
		a.v.dispose(); far.engine.dispose();
		const s = stage();
		const b = install(s, { kind: 'solar', around: JD, rows: null });
		for(let i = 0; i < 4; i += 1){ s.r._readoutJd = JD - 1 + i; s.frame(); }   // 一帧一天
		expect(b.ask).not.toHaveBeenCalled();
		s.r._readoutJd = JD;
		for(let i = 0; i < 5; i += 1){ s.frame(); await flush(); }   // eslint-disable-line no-await-in-loop
		expect(b.ask).toHaveBeenCalledTimes(1);
		expect(quad(s)).toBeUndefined();
		expect(b.v.state).toBeNull();
		// 换个地方要重新问
		s.r._readoutObserver = { lat: 40, lon: 0 };
		s.frame(); s.frame(); await flush();
		expect(b.ask).toHaveBeenCalledTimes(2);
		b.v.dispose(); s.engine.dispose();
	});
	test('太阳在地平线下(天文馆把它收起了):不画;宿主把天色改回白天时下一帧再压暗', async ()=>{
		const s = stage();
		const { v } = install(s, pass(0.28));
		s.frame(); s.frame(); await flush(); s.frame();
		s.r.lastData = { sky: { mode: 'day' } };
		s.r._lastSyncedSkyMode = 'day';
		s.r._readoutJd = JD + 1e-5;
		s.frame();
		expect(s.r._lastSyncedSkyMode).toBe('nauticalTwilight');
		s.r.bodyMeshes.Sun.setEnabled(false);
		s.frame();
		expect(v.state).toBeNull();
		expect(quad(s)).toBeUndefined();
		v.dispose(); s.engine.dispose();
	});
	test('食既时宿主自己重投影也取到暗下来的天色(不来回重画);画完取法还原', async ()=>{
		const s = stage();
		const raw = s.r.skyModeFromSunAlt;
		const { v } = install(s, pass(0.28));
		s.frame(); s.frame(); await flush(); s.frame();
		expect(s.r.skyModeFromSunAlt(30)).toBe('nauticalTwilight');
		const n = s.r.updateSky.mock.calls.length;
		for(let i = 1; i < 20; i += 1){ s.r._readoutJd = JD + i * 1e-6; s.frame(); }
		expect(s.r.updateSky.mock.calls.length).toBe(n);
		v.dispose();
		expect(s.r.skyModeFromSunAlt).toBe(raw);
		expect(s.r._lastSyncedSkyMode).toBe('day');
		s.engine.dispose();
	});
	test('两次重投影之间天整个转过去:日面跟着太阳走,不留在原处', async ()=>{
		const s = stage();
		const { v } = install(s, pass(0.28));
		s.frame(); s.frame(); await flush(); s.frame();
		s.r.bodyMeshes.Sun.parent.rotation.y = 0.05;      // 快放时挂着日月的那层先转
		s.r._readoutJd = JD + 1e-5;
		s.frame();
		const pos = quad(s).getVerticesData(B.VertexBuffer.PositionKind);
		const mid = [0, 1, 2].map((i)=>(pos[i] + pos[6 + i]) / 2);
		const sun = s.r.bodyMeshes.Sun.getAbsolutePosition();
		expect(Math.hypot(sun.x - s.r.bodyMeshes.Sun.position.x, sun.z - s.r.bodyMeshes.Sun.position.z)).toBeGreaterThan(5);
		expect(Math.hypot(mid[0] - sun.x, mid[1] - sun.y, mid[2] - sun.z)).toBeLessThan(0.01);
		v.dispose(); s.engine.dispose();
	});
	test('月食:月亮留着,前面罩一层影子;进了本影才是全食', async ()=>{
		const s = stage({ moonOff: [180, -2 * SUN.decl] });
		const track = { kind: 'lunar', around: JD, start: JD - 1 / 24, step: 1 / 720, rows: Array.from({ length: 61 }, (_, i)=>[(i - 30) * 0.02, 0.1, 0.26, 0.72, 1.25]) };
		const { v, ask } = install(s, track);
		s.frame(); s.frame(); await flush(); s.frame();
		expect(ask).toHaveBeenCalledTimes(1);
		expect(v.state).toMatchObject({ kind: 'lunar', total: true, cover: 0 });
		expect(s.scene.getMeshByName('body-Moon').layerMask).not.toBe(0);
		expect(s.r.updateSky).not.toHaveBeenCalled();
		const pos = quad(s).getVerticesData(B.VertexBuffer.PositionKind);
		const mid = new B.Vector3((pos[0] + pos[6]) / 2, (pos[1] + pos[7]) / 2, (pos[2] + pos[8]) / 2);
		expect(mid.length()).toBeLessThan(810);   // 在月球(半径 10)朝人这一面的前头
		s.r._readoutJd = JD + 0.039;
		s.frame();
		expect(v.state.total).toBe(false);
		v.dispose();
		expect(quad(s)).toBeUndefined();
		s.engine.dispose();
	});
});
