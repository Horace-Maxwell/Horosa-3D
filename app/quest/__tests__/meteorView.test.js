// 流星雨:每颗都从辐射点往外、整段在地平线上;快慢随速度与远近;天黑、辐射点在天上才划;收起不留。
import path from 'path';
import { createMeteors, makeMeteor, meteorGap, speedUp, METEOR_GROUP, POOL } from '../xr/meteorView';

const B = require(path.resolve(__dirname, '../../../node_modules/babylonjs/babylon.max.js'));   // eslint-disable-line global-require

const RAD = Math.PI / 180;
// 可重来的随机数
const seeded = (seed)=>{ let s = seed; return ()=>{ s = (s * 16807) % 2147483647; return s / 2147483647; }; };
const dirOf = (alt, az)=>({ x: Math.cos(alt * RAD) * Math.sin(az * RAD), y: Math.sin(alt * RAD), z: Math.cos(alt * RAD) * Math.cos(az * RAD) });
const along = (m, a)=>({ x: m.R.x * Math.cos(a) + m.U.x * Math.sin(a), y: m.R.y * Math.cos(a) + m.U.y * Math.sin(a), z: m.R.z * Math.cos(a) + m.U.z * Math.sin(a) });

test('一颗流星:从辐射点往外、U 与辐射点垂直、起止都高出地平线六度;入大气越快划得越快', ()=>{
	[[82, 180], [35, 90], [12, 300]].forEach(([alt, az])=>{
		const rnd = seeded(alt * 7 + 1);
		const R = dirOf(alt, az);
		let n = 0;
		for(let i = 0; i < 300; i += 1){
			const m = makeMeteor(R, 35, rnd);
			if(!m){ continue; }
			n += 1;
			expect(Math.abs(m.U.x * R.x + m.U.y * R.y + m.U.z * R.z)).toBeLessThan(1e-9);
			expect(m.to).toBeGreaterThan(m.from);
			expect(along(m, m.from).y).toBeGreaterThanOrEqual(Math.sin(6 * RAD) - 1e-9);
			expect(along(m, m.to).y).toBeGreaterThanOrEqual(Math.sin(6 * RAD) - 1e-9);
			expect(m.life).toBeGreaterThanOrEqual(0.35);
			expect(m.life).toBeLessThanOrEqual(1);
		}
		expect(n).toBeGreaterThan(250);
	});
	const slow = makeMeteor(dirOf(60, 0), 23, seeded(5));
	const fast = makeMeteor(dirOf(60, 0), 66, seeded(5));
	expect(fast.rate / slow.rate).toBeCloseTo(66 / 23, 6);
});

test('疏密:多的划得密,少的疏,都不到十二秒以上;放快的倍数如实算', ()=>{
	expect(meteorGap(150)).toBeLessThan(meteorGap(20));
	expect(meteorGap(5)).toBe(12);
	expect(meteorGap(1000)).toBe(2.5);
	expect(speedUp(148)).toBe(Math.round(3600 / 148 / meteorGap(148)));
	expect(speedUp(5)).toBe(60);
	expect(speedUp(5000)).toBe(1);
});

function setup({ sunAlt = -40, alt = 60 } = {}){
	const engine = new B.NullEngine();
	engine.getDeltaTime = ()=>50;
	const scene = new B.Scene(engine);
	const now = { jd: 1000, alt };
	const sun = new B.Mesh('body-Sun', scene);
	const s = dirOf(sunAlt, 270);
	sun.position = new B.Vector3(s.x * 820, s.y * 820, s.z * 820);
	sun.computeWorldMatrix(true);
	const renderer = {
		scene, groups: [], projectableLines: [], projectableMeshes: [], bodyMeshes: { Sun: sun },
		makeGroup(name){ const g = new B.TransformNode(name, scene); this.groups.push(g); return g; },
		registerProjectableLine(mesh, sources, radius){ this.projectableLines.push({ mesh, sources, radius }); },
		registerProjectableMesh(mesh, source, radius){ this.projectableMeshes.push({ mesh, source, radius }); },
		createTextPlane(text){ return new B.Mesh(`label-${text()}`, scene); },
	};
	const sky = { bodyRadius: 820, frame: ()=>({ jd: now.jd }), project: (src, f, r = 820)=>{ const d = dirOf(now.alt + (src.decl - 33), 120 + (src.ra - 112)); return { x: d.x * r, y: d.y * r, z: d.z * r }; } };
	const m = createMeteors(B, { renderer }, sky, { label: (ev)=>`${ev.shower} 从这里来`, rnd: seeded(11) });
	const run = (n)=>{ for(let i = 0; i < n; i += 1){ scene.onBeforeRenderObservable.notifyObservers(scene); } };
	const groups = ()=>scene.transformNodes.filter((n)=>n.name === METEOR_GROUP && !n.isDisposed()).length;
	return { engine, scene, renderer, m, run, now, groups };
}
const GEM = { kind: 'meteors', shower: 'GEM', jd: 1000, ra: 112, decl: 33, speed: 35, zhr: 150 };

test('点了一场:辐射点有圈有名,流星一颗颗划、路线交在辐射点上;面板读得到疏密', ()=>{
	const s = setup();
	s.run(40);
	expect(s.m.check()).toMatchObject({ made: 0, marked: false });
	s.m.show(GEM);
	let seen = 0;
	let off = 0;
	for(let i = 0; i < 1200; i += 1){   // 一分钟
		s.run(1);
		const c = s.m.check();
		if(c.live){ seen += 1; off = Math.max(off, c.off); expect(c.on).toBe(true); }else{ expect(c.on).toBe(false); }
		expect(c.live).toBeLessThanOrEqual(POOL);
	}
	const c = s.m.check();
	expect(c.made).toBeGreaterThan(10);
	expect(c.made).toBeLessThan(40);
	expect(seen).toBeGreaterThan(50);
	expect(off).toBeLessThan(0.05);
	expect(s.groups()).toBe(1);
	expect(s.renderer.projectableLines.length).toBe(1);
	expect(s.m.rate()).toEqual({ perHour: 130, times: speedUp(130) });
	s.m.clear();
	expect(s.groups()).toBe(0);
	expect(s.renderer.projectableLines.length + s.renderer.projectableMeshes.length + s.renderer.groups.length).toBe(0);
	expect(s.m.check()).toMatchObject({ shower: null, live: 0, on: false, marked: false });
	s.m.dispose();
	expect(s.scene.meshes.length).toBe(1);   // 只剩太阳
	s.engine.dispose();
});

test('天亮着、辐射点在地平线下、离极大一天以上:都不划', ()=>{
	const day = setup({ sunAlt: 20 });
	day.m.show(GEM); day.run(600);
	expect(day.m.check()).toMatchObject({ made: 0, marked: true });
	expect(day.m.rate()).toBe(null);
	const low = setup({ alt: -10 });
	low.m.show(GEM); low.run(600);
	expect(low.m.check().made).toBe(0);
	const later = setup();
	later.m.show(GEM); later.now.jd += 1.2; later.run(600);
	expect(later.m.check()).toMatchObject({ made: 0, marked: false });
	later.now.jd -= 1; later.run(300);           // 拨回来接着划
	expect(later.m.check().made).toBeGreaterThan(0);
	expect(later.groups()).toBe(1);
	[day, low, later].forEach((s)=>s.engine.dispose());
});

test('换一场只留新的;天文馆清掉图层后补画', ()=>{
	const s = setup();
	s.m.show(GEM); s.run(3);
	s.m.show({ ...GEM, shower: 'URS', speed: 33, zhr: 10 }); s.run(3);
	expect(s.groups()).toBe(1);
	expect(s.m.check().shower).toBe('URS');
	s.renderer.groups.forEach((g)=>g.dispose(false, true));
	s.renderer.groups = [];
	s.renderer.projectableLines = [];
	s.renderer.projectableMeshes = [];
	s.run(1);
	expect(s.groups()).toBe(1);
	expect(s.renderer.projectableLines.length).toBe(1);
	s.engine.dispose();
});
