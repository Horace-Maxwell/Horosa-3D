// 流星雨:每颗都从辐射点往外、整段在地平线上;快慢随速度与远近;天黑、辐射点在天上才划;收起不留。
import * as THREE from 'three';
import { createMeteors, makeMeteor, meteorGap, speedUp, METEOR_TAGS, POOL } from '../xr/meteorView';
import { radecAt, smallSky } from './helpers/smallSky';

// 测试环境把 three 换成了万能空壳;这里要真的
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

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
	const sky = smallSky();
	const jd = sky.scn.jd;
	const s = dirOf(sunAlt, 270);
	sky.scn = { ...sky.scn, bodies: { ...sky.scn.bodies, Sun: { ...sky.scn.bodies.Sun, seen: [s.x, s.z, s.y] } } };
	const m = createMeteors(sky, { label: (ev)=>`${ev.shower} 从这里来`, rnd: seeded(11) });
	const run = (n, dt = 0.05)=>{ for(let i = 0; i < n; i += 1){ m.tick(dt); } };
	const [ra, decl] = radecAt(sky, 120, alt);
	const gem = { kind: 'meteors', shower: 'GEM', jd, ra, decl, speed: 35, zhr: 150 };
	return { sky, m, run, gem, mesh: ()=>sky.root.children.find((x)=>x.name === 'quest-meteors') };
}

test('点了一场:辐射点有记号有名,流星一颗颗划、路线交在辐射点上;面板读得到疏密;收起不留', ()=>{
	const s = setup();
	s.run(40);
	expect(s.m.check()).toMatchObject({ made: 0, marked: false });
	expect(s.sky.mine().length).toBe(0);                 // 没点就什么也不建
	s.m.show(s.gem);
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
	expect(s.sky.mine().length).toBe(2);                 // 流星一次画完,记号一次
	expect(s.sky.tagged[METEOR_TAGS].map((x)=>x.text)).toEqual(['GEM 从这里来']);
	expect(s.m.rate()).toEqual({ perHour: 130, times: speedUp(130) });
	s.m.clear();
	expect(s.sky.drawing().length).toBe(0);
	expect(s.sky.tagged).toEqual({});
	expect(s.m.check()).toMatchObject({ shower: null, live: 0, on: false, marked: false });
	s.m.dispose();
	expect(s.sky.mine().length).toBe(0);
});

test('交给显卡的一颗:方向是地平坐标(东、北、天顶),从辐射点沿它自己的路走;一颗只传一次', ()=>{
	const s = setup();
	s.m.show(s.gem);
	while(!s.m.check().live){ s.run(1); }
	const { a_from, a_way, a_go } = s.mesh().geometry.attributes;
	const from = [a_from.getX(0), a_from.getY(0), a_from.getZ(0)];
	const want = [Math.cos(60 * RAD) * Math.sin(120 * RAD), Math.cos(60 * RAD) * Math.cos(120 * RAD), Math.sin(60 * RAD)];
	from.forEach((x, k)=>expect(x).toBeCloseTo(want[k], 4));
	const end = from.map((x, k)=>x * Math.cos(a_go.getY(0)) + a_way.array[k] * Math.sin(a_go.getY(0)));
	expect(end[2]).toBeGreaterThan(Math.sin(5.9 * RAD));      // 整段在地平线上
	const was = a_go.version;
	const made = s.m.check().made;
	for(let k = 0; k < 5; k += 1){ s.run(1, 0.01); }
	expect(s.m.check().made).toBe(made);
	expect(a_go.version).toBe(was);
	expect(s.mesh().material.uniforms.u_now.value).toBeGreaterThan(0);
	// 系统菜单盖着:停在半空
	const at = s.mesh().material.uniforms.u_now.value;
	s.m.hold(true); s.run(100);
	expect(s.mesh().material.uniforms.u_now.value).toBe(at);
	s.m.hold(false); s.run(1);
	expect(s.mesh().material.uniforms.u_now.value).toBeGreaterThan(at);
	expect(s.mesh()).toBeInstanceOf(THREE.Mesh);
});

test('显卡画出来的正好是此刻在划的那几颗:天上空过一阵、换了一场,旧的不会原样再划一遍', ()=>{
	const s = setup();
	const shown = ()=>{      // 着色器里的那条门槛,逐个位子算
		const m = s.mesh();
		if(!m || !m.visible){ return 0; }
		const { a_go, a_look } = m.geometry.attributes, now = m.material.uniforms.u_now.value;
		let n = 0;
		for(let i = 0; i < POOL; i += 1){ const age = now - a_go.getW(i); if(a_look.getX(i) > 0 && age >= 0 && age < a_look.getX(i) + 0.58 + (a_look.getZ(i) > 0.01 ? 1.3 : 0)){ n += 1; } }
		return n;
	};
	let empty = 0, ghosts = 0;
	[['GEM', 35, 150], ['PER', 59, 100]].forEach(([shower, speed, zhr])=>{
		s.m.show({ ...s.gem, shower, speed, zhr });
		for(let k = 0; k < 6000; k += 1){
			s.run(1);
			const { live } = s.m.check();
			empty += live ? 0 : 1;
			ghosts += Math.max(0, shown() - live);
		}
	});
	expect(s.m.check().made).toBeGreaterThan(100);
	expect(empty).toBeGreaterThan(200);      // 中间确实空过
	expect(ghosts).toBe(0);
	const look = s.mesh().geometry.attributes.a_look;
	s.sky.deep = { active: true }; s.run(200);
	const was = look.version;
	s.run(50);
	expect(look.version).toBe(was);          // 空着的时候不一直重传
});

test('天亮着、辐射点在地平线下、离极大一天以上、走进星空时:都不划', ()=>{
	const day = setup({ sunAlt: 20 });
	day.m.show(day.gem); day.run(600);
	expect(day.m.check()).toMatchObject({ made: 0, marked: true });
	expect(day.m.rate()).toBe(null);
	const low = setup({ alt: -10 });
	low.m.show(low.gem); low.run(600);
	expect(low.m.check().made).toBe(0);
	expect(low.sky.tagged).toEqual({});                  // 地面挡着:名字也不写
	low.sky.blocked = false; low.run(20);
	expect(low.sky.tagged[METEOR_TAGS].length).toBe(1);   // 地面变透明:写上
	const later = setup();
	const { scn } = later.sky;
	later.m.show(later.gem); later.sky.scn = { ...scn, jd: scn.jd + 1.2 }; later.run(600);
	expect(later.m.check()).toMatchObject({ made: 0, marked: false });
	later.sky.scn = { ...scn, jd: scn.jd + 0.2 }; later.run(300);           // 拨回来接着划
	expect(later.m.check().made).toBeGreaterThan(0);
	const { made } = later.m.check();
	later.sky.deep = { active: true }; later.run(600);
	expect(later.m.check()).toMatchObject({ made, marked: false, live: 0 });
});

test('换一场只留新的;换了语言名字重给', ()=>{
	const s = setup();
	s.m.show(s.gem); s.run(3);
	s.m.show({ ...s.gem, shower: 'URS', speed: 33, zhr: 10 }); s.run(3);
	expect(s.m.check().shower).toBe('URS');
	expect(s.sky.tagged[METEOR_TAGS].map((x)=>x.text)).toEqual(['URS 从这里来']);
	expect(s.sky.mine().length).toBe(1);
	delete s.sky.tagged[METEOR_TAGS];
	s.m.repaint();
	expect(s.sky.tagged[METEOR_TAGS].length).toBe(1);
	s.m.dispose();
	expect(s.sky.mine().length).toBe(0);
});
