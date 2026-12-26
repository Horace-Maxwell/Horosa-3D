// 加载画面上的真星空(site/xr-boot.js)与进去以后的天空(xr/sky)画的必须是同一片天:方位、星等、大小、颜色一处一处对。
// 两边各写了一份(启动脚本要赶在应用前头,用不了应用的代码),哪边改了数,这里报。
import fs from 'fs';
import path from 'path';
import golden from '../../components/planetarium/sky/__tests__/fixtures/skyGolden.json';
import { decodeBlock, sampleBlock } from '../../components/planetarium/sky/ephemeris';
import { computeScene, starDirection } from '../../components/planetarium/sky/scene';
import { apply } from '../../components/planetarium/sky/vec';
import { airTint } from '../../components/planetarium/sky/SkyRenderer';
import * as HOST from '../../components/planetarium/sky/shaders';
import * as G from '../xr/sky/glsl';
import { bodyColor, MAG_CODE, packSky } from '../xr/sky/nextSky';
import { sameSky } from '../xr/skyOpen';

const read = (p)=>fs.readFileSync(path.resolve(process.cwd(), p), 'utf8');
const BOOT = read('../../../../site/xr-boot.js'), STAGE = read('src/quest/xr/sky/SkyStage.js');
const win = { location: { search: '' }, navigator: {}, document: { addEventListener(){} }, addEventListener(){}, atob: (s)=>atob(s) };
new Function('window', BOOT)(win);      // eslint-disable-line no-new-func
const boot = win.HorosaXrBoot.sky;

const block = decodeBlock(golden.cases[0].block), D = Math.PI / 180;
const stars = [[0.1, 0.2, 0.97, -1.4, 0], [-0.6, 0.7, -0.38, 2, 1.5], [0.99, 0.05, 0.1, 5.9, 0.6], [0.3, -0.9, 0.3, 6.4, 0.2]];
const catalog = {
	meta: { tiers: [{ from: -3 }, { from: 6.5 }] },
	tiers: [{ count: stars.length, pos: Float32Array.from(stars.flatMap((s)=>{ const l = Math.hypot(...s.slice(0, 3)); return s.slice(0, 3).map((x)=>x / l); })), move: new Float32Array(12).fill(1e-6), mag: Float32Array.from(stars, (s)=>s[3]), bv: Float32Array.from(stars, (s)=>s[4]) }],
};
const engine = (more = {})=>({ catalog, baseLimit: 6, big: true, layers: { atmosphere: true, stars: true, bodies: true }, ...more });
const known = (place, jd, now, e = engine())=>packSky({ engine: e, place, block, jd, now, settings: null });
const opened = (k)=>({ ...k, table: new Float32Array(Uint8Array.from(Buffer.from(k.eph, 'base64')).buffer) });
const off = (a, b)=>Math.acos(Math.min(1, (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b))) / D;

test('记下以后过几个钟头、几天再打开:星与日月行星的方位都在千分之几度以内,星等不差', ()=>{
	[{ lat: 39.9, lon: 116.4 }, { lat: -33.9, lon: 151.2 }, { lat: 71, lon: -8 }].forEach((place)=>{
		const now = block.jd0 + 0.6, k = opened(known(place, null, now));
		[now, now + 0.013, now + 0.71, block.end - 0.4].filter((t)=>t < block.end).forEach((t)=>{
			const real = computeScene(sampleBlock(block, t), { ...place, height: 0, refraction: true }), got = boot.at(k, t);
			[[1, 0, 0], [0, 1, 0], [0.3, -0.4, 0.86]].forEach((v)=>expect(off(apply(got.hor, v), apply(real.toHor, v))).toBeLessThan(0.003));
			expect(got.bodies.map((b)=>b.id)).toEqual(expect.arrayContaining(['Sun', 'Moon', 'Venus', 'Jupiter']));
			got.bodies.forEach((b)=>{
				const r = real.bodies[b.id];
				expect(off(b.seen, r.seen)).toBeLessThan(t > block.end - 0.5 ? 0.02 : 0.005);      // 那段日子的最后几个钟头,月亮差半格像素
				if(Number.isFinite(r.mag) && r.mag !== null){ expect(Math.abs(b.mag - r.mag)).toBeLessThan(0.05); }
				const tint = boot.tint(k, b.seen[2]);
				airTint(Math.asin(r.seen[2]) / D).forEach((x, i)=>expect(tint[i]).toBeCloseTo(x, 3));
			});
		});
	});
});
test('看某一刻的盘:画的就是那一刻', ()=>{
	const place = { lat: 39.9, lon: 116.4 }, jd = block.jd0 + 1.23, k = opened(known(place, jd, 0));
	const real = computeScene(sampleBlock(block, jd), { ...place, height: 0, refraction: true });
	expect(k.count).toBe(1);
	boot.at(k, jd).bodies.forEach((b)=>expect(off(b.seen, real.bodies[b.id].seen)).toBeLessThan(0.002));
});
test('星:只记画得到的几等,方向连自行、光行差;调得太暗、数据没到齐的不记', ()=>{
	const place = { lat: 39.9, lon: 116.4 }, k = known(place, null, block.jd0 + 0.6), b = Buffer.from(k.stars, 'base64');
	expect(k.n).toBe(3); expect(b.length).toBe(36);
	const scene = computeScene(sampleBlock(block, block.jd0 + 0.6), { ...place, height: 0, refraction: true });
	for(let i = 0; i < 3; i += 1){
		const { pos, move, mag } = catalog.tiers[0], at = (a)=>Array.from(a.slice(i * 3, i * 3 + 3)), dir = [0, 2, 4].map((o)=>b.readInt16LE(i * 12 + o));
		expect(off(dir, starDirection(at(pos), at(move), scene))).toBeLessThan(0.004);
		expect(b.readInt16LE(i * 12 + 6) / 32767 * MAG_CODE).toBeCloseTo(mag[i], 2);
	}
	expect(known(place, null, block.jd0 + 0.6, engine({ baseLimit: 7 }))).toBe(null);
	expect(known(place, null, block.jd0 + 0.6, engine({ layers: { stars: false } }))).toBe(null);
});
test('画法与进去以后的同式同数', ()=>{
	const flat = (s)=>s.replace(/\s+/g, '').replace(/v_core/g, 'v_r').replace(/v_alpha/g, 'v_a').replace(/v_color/g, 'v_c');
	const both = (parts, a, b)=>parts.forEach((p)=>{ expect(flat(a)).toContain(p); expect(flat(b)).toContain(p); });
	both(['min(0.78+0.42*pow(d,1.03),8.0)', 'smoothstep(0.0,0.35,d)*clamp(0.34+d*0.42,0.0,1.0)', ',14.0)-1.0)'], G.STAR_VS, boot.star);
	both(['length(gl_PointCoord-0.5)*2.0', 'max(3.0,v_r*6.4)*0.5', '1.0-smoothstep(v_r*0.55,v_r*1.05+0.35,px)', 'exp(-pow(px/(v_r*1.15+0.2),1.25))*0.55*smoothstep(1.0,0.55,d)', 'mix(v_c,vec3(1.0),core*0.55)', '(core+glow*(1.0-core))*v_a'], G.STAR_FS, boot.star);
	both(['vec3(0.020,0.016,0.011)*exp(-max('], G.DOME_VS, boot.dome);
	both(['/(1.0+pow(r*'], HOST.GLOW_FS, boot.body);
	['r=1.02/tan((a+10.3/(a+5.11))', '(283.0/288.0)', 'clamp((h+6.0)/5.0,0.0,1.0)'].forEach((p)=>expect(flat(boot.star)).toContain(p));
	// 日月放大到多大、光晕多大多亮、夜色与行星的颜色:SkyStage 里的数
	const stage = flat(STAGE), mine = flat(BOOT);
	expect(stage).toContain('UNDER=-0.052;'); expect(mine).toContain('k.ground&&b.seen[2]<-0.052');
	expect(stage).toContain('DISC_FLOOR=0.0085'); expect(mine).toContain('wide?0.0085:0');
	['0.9986', '?260:130)/px)', '?0.62:0.42)*'].forEach((p)=>{ expect(stage).toContain(p); expect(mine).toContain(p); });
	['0.16*b.lit*', '0.85,[0.86,0.88,0.92]', 'Math.max(7,70/px)', 'clamp(26/px,0.22,1.6),[1,0.93,0.8]'].forEach((p)=>expect(stage).toContain(p));
	const night = /NIGHT=\[([\d.,]+)\]/.exec(stage);
	expect(mine).toContain(`'night'),${night[1]},`);
	const colors = new Function(`return ${/POINT_COLOR = (\{[^}]+\})/.exec(STAGE)[1]}`)();      // eslint-disable-line no-new-func
	Object.keys(colors).forEach((id)=>expect(bodyColor(id)).toEqual(colors[id]));
});
test('交接:同一刻、同一处、同样的设置才接;差一样就照旧渐亮', ()=>{
	const jd = 2461000.5, at = { lat: 39.9, lon: 116.4, lim: 6, air: 1, big: 1, ground: 1 };
	const sky = (e = {}, s = {}, more = {})=>({ engine: { jd: jd - 2 / 86400, baseLimit: 6, big: true, rate: 0, layers: {}, observer: { lat: 39.9, lon: 116.4 }, scene: { solarEclipse: 0, lunarEclipse: 0, shadow: {} }, ...e }, stage: { plain: false, room: false, ...s }, view: 'ground', ...more });
	expect(sameSky(sky(), at, jd)).toBe(true);
	[sky({ jd: jd - 60 / 86400 }), sky({ baseLimit: 5 }), sky({ big: false }), sky({ observer: { lat: 39.9, lon: 117 } }), sky({ layers: { atmosphere: false } }), sky({ layers: { ground: false } }), sky({ layers: { stars: false } }), sky({ rate: 1 }), sky({ scene: { lunarEclipse: 0.4, shadow: {} } }), sky({ scene: null }), sky({}, { room: true }), sky({}, { plain: true }), sky({}, {}, { view: 'outside' })]
		.forEach((s)=>expect(sameSky(s, at, jd)).toBe(false));
	expect(sameSky(sky(), null, jd)).toBe(false);
});
