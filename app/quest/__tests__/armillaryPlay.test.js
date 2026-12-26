// 浑天仪(立体)快放、换盘、断了星历:人就站在球里头 —— 整片天不许飞转,昼夜不许狂闪,行星没了要说一声、要会再取。
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballWorld, paperPens, realStore, madeBlock, settle, CHART, ORIGIN } from './helpers/ballWorld';
import { fetchPlanetariumState } from '../../services/planetarium';
import { SPEEDS, speedHours } from '../../components/astro3d/skyball/settings';
import { detailOf } from '../../components/astro3d/skyball/detail';
import { decodeBlock, sampleBlock } from '../../components/planetarium/sky/ephemeris';
import { FRAME } from '../xr/skyball/frames';
import { createBallPanel } from '../xr/skyball/panel';
import { STYLE_ARMILLARY } from '../../components/astro3d/astro3dMain/sceneConst';
import { setLang } from '../questI18n';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});
jest.mock('../../services/planetarium', ()=>({ fetchPlanetariumState: jest.fn(()=>new Promise(()=>{})), fetchPlanetariumEphemeris: jest.fn(()=>new Promise(()=>{})) }));

const DT = 1 / 72, STAR_DAY = 24 * 360 / 360.98564736629, R2D = 180 / Math.PI;
let catalog, pens;
beforeAll(async ()=>{ catalog = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); pens = paperPens(); fetchPlanetariumState.mockReset(); fetchPlanetariumState.mockImplementation(()=>new Promise(()=>{})); });
afterEach(()=>{ pens.mockRestore(); setLang('en'); });

// 真的星历仓库,数据下一拍就到
const world = async (o, fetcher)=>{ const w = ballWorld(THREE, catalog, o), asked = realStore(w, fetcher); await settle(); w.step(0); return { ...w, asked, go: async (n, dt = DT, each)=>{ for(let i = 0; i < n; i += 1){ w.step(dt); await settle(); if(each){ each(i); } } } }; };   // eslint-disable-line no-await-in-loop
// 星空(J2000)在世界里转了多少度
const skyOf = (arm)=>{ const a = arm.toWorld([0, 0, 0]); return [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v)=>arm.at(FRAME.sky, v).map((x, i)=>x - a[i])); };
const turnOf = (p, q)=>{ let most = 0; p.forEach((a, i)=>{ const b = q[i], c = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / Math.hypot(...a) / Math.hypot(...b); most = Math.max(most, Math.acos(Math.min(1, Math.max(-1, c))) * R2D); }); return most; };
const daylight = (arm)=>{ const v = arm.glass.d.u_day.value; return Math.max(v.x, v.z); };
const FAST = SPEEDS.filter((s)=>s.hours >= 24).map((s)=>s.key);

describe('快放(一天一秒以上)', ()=>{
	const VIEWS = [['站在球心', true, null], ['从外面看', false, null]];
	VIEWS.forEach(([name, inside])=>test.each(FAST)(`${name},%s:星空钉着不动,天光收起来就一直黑着;日月行星走得动,名牌跟着它们`, async (speed)=>{
		const w = await world({ inside }), { e, arm } = w;
		await w.go(3);
		const sky = skyOf(arm), sun = ()=>arm.toWorld(e.now.byId.Sun.hor), was = sun(), light = [];
		e.set = { ...e.set, speed }; e.play(true);
		let last = skyOf(arm), step = 0, seen = 0, named = 0, least = Infinity, far = 0;
		await w.go(144, DT, (i)=>{
			const now = skyOf(arm);
			step = Math.max(step, turnOf(now, last)); last = now;
			far = Math.max(far, Math.hypot(...sun().map((x, q)=>x - was[q])));
			if(i > 40){ light.push(daylight(arm)); }
			if(i > 30){ least = Math.min(least, arm.fixed.shown.size + arm.moving.shown.size); }
			// 写着的行星名牌:每一帧都贴在它此刻的位置上
			arm.moving.shown.forEach((v)=>{ const m = /^[bBq](.+)$/.exec(v.hit.g.id), b = m && e.now.byId[m[1]], g = arm.moved.get(v.hit.g.id); if(b && g && v.to === 1){ named += 1; if(Math.hypot(...g.at[0].map((x, q)=>x - b.hor[q])) < 1e-3){ seen += 1; } } });
		});
		expect(step).toBeLessThan(0.01);
		expect(turnOf(sky, last)).toBeLessThan(0.05);      // 两秒里只剩岁差、章动那一点
		expect(Math.max(...light)).toBe(0);
		expect(named).toBeGreaterThan(500); expect(seen).toBe(named);
		expect(least).toBeGreaterThan(20);
		expect(far).toBeGreaterThan(0.01);
		w.close();
	}));
	test.each(FAST)('%s:走得准 —— 两秒走的正好是说好的那么多,倒着也是;一帧只走一步', async (speed)=>{
		const w = await world(), { e } = w, hours = speedHours(speed);
		e.set = { ...e.set, speed }; e.play(true);
		for(const back of [1, -1]){
			let last = e.offset, steps = 0;
			const from = e.offset, most = hours * DT * 1.01;
			await w.go(144, DT, ()=>{ const d = Math.abs(e.offset - last); if(d){ steps += 1; } expect(d).toBeLessThanOrEqual(most); last = e.offset; });   // eslint-disable-line no-loop-func
			expect((e.offset - from) / 2 / hours * back).toBeCloseTo(1, 2);
			expect(steps).toBeGreaterThanOrEqual(10);
			e.reverse();
		}
		w.close();
	});
	test('日月行星摆在走到的那一刻:黄经与停在那一刻算出来的一样', async ()=>{
		const w = await world(), { e } = w;
		e.set = { ...e.set, speed: 'day' }; e.play(true);
		await w.go(100);
		const run = e.now, true_ = e.sky.moment(e.jd, e.store.at(e.jd), e.anchor(), null);
		['Sun', 'Moon', 'Mars', 'Saturn'].forEach((id)=>{ expect(run.byId[id].trop).toBeCloseTo(true_.byId[id].trop, 2); expect(run.byId[id].lat).toBeCloseTo(true_.byId[id].lat, 3); });
		w.close();
	});
	test('停下来 = 真的一刻:星空不动,十二宫、四轴、天光照那一刻的来;「起盘时刻」回到原样', async ()=>{
		const w = await world(), { e, arm } = w;
		await w.go(3);
		const sky = skyOf(arm), asc = e.now.axes.Asc, cusps = e.now.cusps.slice();
		e.set = { ...e.set, speed: 'day' }; e.play(true);
		await w.go(170);
		const near = e.offset;
		e.stop(); w.step();
		expect(turnOf(sky, skyOf(arm))).toBeLessThan(0.01);
		expect(Math.abs(e.offset - near)).toBeLessThanOrEqual(STAR_DAY / 2 + 0.01);
		expect(e.offset / STAR_DAY).toBeCloseTo(Math.round(e.offset / STAR_DAY), 6); expect(e.offset).toBeGreaterThan(24);
		expect(e.now.jd).toBeCloseTo(e.jd, 9);
		const fresh = e.sky.moment(e.jd, e.store.at(e.jd), e.anchor(), null);
		expect(e.now.byId.Moon.lon).toBeCloseTo(fresh.byId.Moon.lon, 9); expect(e.now.axes.Asc).toBeCloseTo(asc, 1);
		expect(e.now.cusps).toBeTruthy(); expect(arm.live.count).toBeGreaterThan(0);
		await w.go(60);
		e.stop(); e.setOffset(0); w.step();
		expect(e.offset).toBe(0); expect(e.now.still).toBe(true); expect(e.now.cusps).toEqual(cusps);
		w.close();
	});
	test('就地推不出来的宫制:停下来按停住的那一刻再问一遍,宫头回来', async ()=>{
		jest.useFakeTimers();
		const w = await world(), { e } = w, list = Array.from({ length: 12 }, (_, i)=>(11 + i * 29.5) % 360);
		e.sky.system = null; e.fields = { hsys: { value: 4 } };
		fetchPlanetariumState.mockImplementation(()=>Promise.resolve({ overlays: { houses: list.map((lon, i)=>({ id: `House${i + 1}`, lon })) } }));
		e.set = { ...e.set, speed: 'day' }; e.play(true); await w.go(100);
		expect(e.now.cusps).toBe(null);
		e.stop(); jest.advanceTimersByTime(400); await settle(); w.step();
		expect(e.now.cusps).toHaveLength(12); expect(e.exact.jd).toBeCloseTo(e.jd, 9);
		w.close(); jest.useRealTimers();
	});
	test('白天按下快放:天光慢慢暗下去,停下来再亮回来;来回都不跳', async ()=>{
		const w = await world(), { e, arm } = w, jumps = [];
		// 走到正午
		for(let h = 0; h < 24 && e.now.byId.Sun.alt < 20; h += 1){ e.setOffset(h); }
		await w.go(40);
		const noon = daylight(arm);
		expect(noon).toBeGreaterThan(0.5);
		let last = noon;
		const watch = ()=>{ const v = daylight(arm); jumps.push(Math.abs(v - last)); last = v; };
		e.set = { ...e.set, speed: 'week' }; e.play(true); await w.go(60, DT, watch); expect(last).toBe(0);
		e.stop(); await w.go(60, DT, watch); expect(last).toBeGreaterThan(0.5);
		expect(Math.max(...jumps)).toBeLessThan(0.15);
		expect(w.step()).toBe(false);
		w.close();
	});
	test('快放时把快慢调回慢的:从停着的那片天接着走,不甩过去', async ()=>{
		const w = await world(), { e, arm } = w;
		e.set = { ...e.set, speed: 'day' }; e.play(true); await w.go(90);
		const sky = skyOf(arm);
		e.setSettings({ ...e.set, speed: 'half' }); w.step();
		expect(turnOf(sky, skyOf(arm))).toBeLessThan(0.5);
		const at = e.offset; await w.go(72); expect(e.offset - at).toBeCloseTo(0.5, 3);
		w.close();
	});
	test('星星钉着的时候排字照旧:行星挪开了,名牌重新排', async ()=>{
		for(const back of [false, true]){
			const w = await world({ inside: true }), { e, arm } = w;      // eslint-disable-line no-await-in-loop
			if(back){ e.setOffset(STAR_DAY); w.step(0.3); const n = arm.stats.layout; await w.go(40); expect(arm.stats.layout).toBeGreaterThan(n); w.close(); continue; }      // 一恒星日一步:星空原处,月亮挪了十三度   // eslint-disable-line no-await-in-loop
			e.set = { ...e.set, speed: 'day' }; e.play(true); await w.go(20);      // eslint-disable-line no-await-in-loop
			const n = arm.stats.layout; await w.go(144); expect(arm.stats.layout - n).toBeGreaterThan(4);      // eslint-disable-line no-await-in-loop
			w.close();
		}
	});
	test('换中心看着快放:行星一帧一帧走,字跟着重排', async ()=>{
		const w = await world({ inside: false }), { e, arm } = w, ids = ['Mercury', 'Venus', 'Earth', 'Mars', 'Jupiter'];
		e.setCenterMode('helio', { center: 'helio', bodies: ids.map((id, i)=>({ id, lon: i * 60, lat: 0, dist: 0.4 + i, speed: 1 })), orbits: {}, aspects: [] });
		await w.go(40);
		e.set = { ...e.set, speed: 'week' }; e.play(true); await w.go(10);
		let last = arm.place.Mercury, still = 0;
		const n = arm.stats.layout;
		await w.go(72, DT, ()=>{ const p = arm.place.Mercury; if(Math.hypot(...p.map((x, i)=>x - last[i])) < 1e-6){ still += 1; } last = p; });
		expect(still).toBe(0); expect(arm.stats.layout - n).toBeGreaterThan(2);
		w.close();
	});
	test('一闪而过的相位线不画:月亮一秒绕好几圈时,它的线不在眼前忽有忽无', async ()=>{
		const w = await world(), { e, arm } = w, moon = ()=>arm.chords.filter((c)=>(c.a === 'Moon' || c.b === 'Moon') && c.a !== 'Pars Fortuna' && c.b !== 'Pars Fortuna').length;      // 福点跟着月亮走,它们之间的那条不闪
		e.set = { ...e.set, speed: 'day' }; e.play(true); let some = 0; await w.go(144, DT, ()=>{ some += moon(); }); expect(some).toBeGreaterThan(0);
		e.setSettings({ ...e.set, speed: 'month' }); some = 0; await w.go(72, DT, ()=>{ some += moon(); }); expect(some).toBe(0);
		w.close();
	});
	test('面板上快放时只写日期:星空停着,钟点没有意义', async ()=>{
		const w = await world(), { e } = w, panel = createBallPanel({ look: ()=>STYLE_ARMILLARY, engine: ()=>e, plain: ()=>null, centre: ()=>'geo', outside: ()=>false, measuring: ()=>false }), text = ()=>panel.pages('time').time.current;
		expect(text()).toMatch(/^2026-12-23 02:48/);
		e.set = { ...e.set, speed: 'day' }; e.play(true); await w.go(144); expect(text()).toMatch(/^2026-12-2\d$/);
		e.stop(); expect(text()).toMatch(/^2026-12-2\d \d\d:\d\d · \+/);
		w.close();
	});
	test('退出沉浸:引擎的时刻、星历仓库原样还回去', async ()=>{
		const w = await world(), { e, drive } = w, { store } = e;
		e.set = { ...e.set, speed: 'day' }; e.play(true); await w.go(60);
		drive.end();
		expect(e.store).toBe(store); expect(['moment', 'setOffset'].filter((k)=>Object.prototype.hasOwnProperty.call(e, k))).toEqual([]);
		expect(e.now.jd).toBeCloseTo(e.jd, 9);
		w.arm.dispose(); e.dispose();
	});
});

describe('换了命盘,天要转过去', ()=>{
	const later = (hours)=>({ ...CHART, params: { ...CHART.params, birth: 'x' }, chart: { ...CHART.chart, date: { ...(CHART.chart.date || {}), jd: ORIGIN.jd + hours / 24 } } });
	const swap = (e, hours)=>e.setChart({ chartObj: later(hours), planetDisp: e.disp, chartDisp: [], fields: {} });
	const watch = async (w, n = 60)=>{ let last = skyOf(w.arm), most = 0, frames = 0; await w.go(n, DT, ()=>{ const now = skyOf(w.arm), t = turnOf(now, last); if(t > 0.01){ frames += 1; } most = Math.max(most, t); last = now; }); return { most, frames }; };
	test.each([[-20], [5], [23.5]])('站在球里、差 %i 小时:不扫过去,一下就到', async (hours)=>{
		const w = await world(), { e } = w;
		w.arm.weave(); swap(e, hours);
		const { frames } = await watch(w);
		expect(frames).toBeLessThanOrEqual(1); expect(e.offset).toBe(0); expect(e.slide).toBe(null); expect(e.now.still).toBe(true);
		w.close();
	});
	test('能先暗一下就暗着换:没全黑以前不动,黑了那一帧才到;一直不说黑了也不会卡住', async ()=>{
		const w = await world(), { e, drive } = w;
		let dark = false, asked = 0;
		drive.dip = ()=>{ asked += 1; return dark; };
		swap(e, -20); w.step(0); const sky = skyOf(w.arm); await w.go(10);
		expect(asked).toBe(10); expect(turnOf(sky, skyOf(w.arm))).toBeLessThan(0.5);
		dark = true; w.step(DT); expect(e.offset).toBe(0); expect(e.slide).toBe(null);
		await w.go(5); expect(asked).toBe(11);
		dark = false; swap(e, 0); await w.go(150); expect(e.offset).toBe(0);
		w.close();
	});
	test('差得不多、或从外面看:照旧平着转过去', async ()=>{
		const a = await world(); swap(a.e, 1); expect((await watch(a)).frames).toBeGreaterThan(20); a.close();
		const b = await world({ inside: false }); swap(b.e, -20); expect((await watch(b)).frames).toBeGreaterThan(20); expect(b.e.offset).toBe(0); b.close();
	});
	test('正快放着换了盘:不接着转,直接到新盘那一刻', async ()=>{
		const w = await world({ inside: false }), { e } = w;
		e.set = { ...e.set, speed: 'day' }; e.play(true); await w.go(40);
		swap(e, 2); await w.go(2);
		expect(e.offset).toBe(0); expect(e.slide).toBe(null); expect(e.now.still).toBe(true); expect(e.playing).toBe(false);
		w.close();
	});
});

describe('停着时星历没取到', ()=>{
	const bad = (ok)=>jest.fn((from, to, step)=>(ok(from, to) ? Promise.resolve(madeBlock(from, to, step)) : Promise.reject(new Error('500'))));
	const near = (from)=>Math.abs(from - ORIGIN.jd) < 10;
	const planets = (w)=>w.e.now.bodies.filter((b)=>b.kind === 'planet').length;
	test('隔几秒再问,三回都不行说一声,不再问;换个时刻重新来过', async ()=>{
		const w = await world({}, bad(near)), { e, drive, asked } = w;
		drive.onFail = jest.fn();
		e.setOffset(60 * 24); await w.go(72 * 15);
		expect(asked).toHaveLength(4); expect(drive.onFail.mock.calls).toEqual([['still']]);
		expect(planets(w)).toBe(0);
		await w.go(72 * 10); expect(asked).toHaveLength(4);
		e.setOffset(90 * 24); await w.go(72 * 15); expect(asked).toHaveLength(7); expect(drive.onFail).toHaveBeenCalledTimes(2);
		e.setOffset(0); await w.go(72 * 5); expect(planets(w)).toBeGreaterThan(8); expect(asked).toHaveLength(7);
		w.close();
	});
	test('再问时取到了:行星回来,不出声', async ()=>{
		let down = true;
		const w = await world({}, bad((from)=>near(from) || !down)), { e, drive, asked } = w;
		drive.onFail = jest.fn();
		e.setOffset(60 * 24); await w.go(72); expect(planets(w)).toBe(0);
		down = false; await w.go(72 * 3); expect(planets(w)).toBeGreaterThan(8); expect(asked).toHaveLength(3); expect(drive.onFail).not.toHaveBeenCalled();
		w.close();
	});
	test('起盘那一刻的那段没取到(移动量要从它量起):补取,行星回来', async ()=>{
		let down = true;
		const w = await world({}, bad((from)=>!near(from) || !down)), { e } = w;
		e.setOffset(60 * 24); await w.go(10); down = false; await w.go(72 * 4);
		expect(planets(w)).toBeGreaterThan(8);
		e.set = { ...e.set, speed: 'half' }; e.play(true); await w.go(72); expect(e.offset).toBeCloseTo(60 * 24 + 0.5, 2);
		w.close();
	});
	test('命盘那一刻行星照画(用的是命盘自己的数):悄悄再问,不出声', async ()=>{
		const w = await world({}, bad(()=>false)), { drive, asked } = w;
		drive.onFail = jest.fn();
		await w.go(72 * 20); expect(asked.length).toBeLessThanOrEqual(4); expect(drive.onFail).not.toHaveBeenCalled(); expect(planets(w)).toBeGreaterThan(8);
		w.close();
	});
});

describe('走过的路与星云:另取的那几份', ()=>{
	const lazy = (w, reply)=>{ const { e } = w, asked = []; e.wantYear = ()=>{ if((e.year && Math.abs(e.year.mid - e.jd) < 6) || (e.yearFor !== undefined && (e.playing || Math.abs(e.yearFor - e.jd) < 6))){ return; } const mid = e.jd; asked.push(mid); e.yearFor = mid; reply(mid).then((at)=>{ e.year = { mid, at }; e.yearFor = undefined; }, ()=>{ e.yearFor = undefined; }); }; return asked; };
	const block = async (mid)=>{ const s = decodeBlock(madeBlock(mid - 200, mid + 200, 1)); return (jd)=>(jd < s.jd0 || jd > s.end ? null : sampleBlock(s, jd)); };
	test('取不到就隔几秒再要,不一秒问两三遍', async ()=>{
		const w = await world({ layers: { trail: true, dso: true } }), asked = lazy(w, ()=>Promise.reject(new Error('500'))), { catalog: c } = w.e, { dso, loadDeep } = c;
		w.e.pick = 'b:Mars'; c.dso = []; c.loadDeep = jest.fn(()=>Promise.reject(new Error('404')));
		await w.go(72 * 10);
		expect(asked.length).toBeGreaterThan(1); expect(asked.length).toBeLessThanOrEqual(4);
		expect(c.loadDeep.mock.calls.length).toBeGreaterThan(1); expect(c.loadDeep.mock.calls.length).toBeLessThanOrEqual(4);
		Object.assign(c, { dso, loadDeep }); w.close();
	});
	test('快放时选中那颗的路一直在,不忽有忽无;一年的星历不必反复取,停下来补到此刻', async ()=>{
		const w = await world({ layers: { trail: true } }), asked = lazy(w, block), { e, arm } = w, has = ()=>arm.still.chunks.has('trail');
		e.select('b:Mars'); await w.go(80); expect(has()).toBe(true); expect(asked).toHaveLength(1);
		e.set = { ...e.set, speed: 'month' }; e.play(true);
		let gone = 0;
		await w.go(72 * 6, DT, ()=>{ if(!has()){ gone += 1; } });
		expect(gone).toBe(0); expect(asked.length).toBeLessThanOrEqual(3);
		e.stop(); await w.go(120);
		expect(Math.abs(arm.paths.trail.jd - e.jd)).toBeLessThan(2); expect(Math.abs(e.year.mid - e.jd)).toBeLessThan(6);
		// 换选另一颗:旧的那条不留
		e.play(true); await w.go(72 * 2); e.select('b:Moon'); await w.go(60); expect(arm.paths.trail === undefined || arm.paths.trail.tag === 'Moon').toBe(true);
		w.close();
	});
});

describe('当天的升落:那一天有一半在手上这段星历外头', ()=>{
	const row = (e)=>JSON.stringify(detailOf(e, 'b:Moon', 'hans').groups[0].rows.find((r)=>r.label === '当日升落').value);
	const open = async (w, n)=>{ for(let i = 0; i < n && /…/.test(row(w.e)); i += 1){ await w.go(1); } };      // eslint-disable-line no-await-in-loop
	test.each([[-48], [143.5], [-24]])('推到 %i 小时:缺的那段补取一次,写得出来', async (h)=>{
		const w = await world(), { e, asked } = w;
		e.setOffset(h); await w.go(2);
		await open(w, 300);
		expect(row(e)).toMatch(/升起/); expect(asked.length).toBeLessThanOrEqual(2);
		expect(e.store.find(e.jd)).toBeTruthy(); expect(e.now.bodies.length).toBeGreaterThan(8);
		w.close();
	});
	test('补取不到:三回停住、说一声,不一帧问一遍', async ()=>{
		let n = 0;
		const w = await world({}, (from, to, step)=>{ n += 1; return n === 1 ? Promise.resolve(madeBlock(from, to, step)) : Promise.reject(new Error('500')); }), { e, drive, asked } = w;
		drive.onFail = jest.fn();
		e.setOffset(-48); await w.go(2); row(e); await w.go(72 * 15);
		expect(asked).toHaveLength(4); expect(drive.onFail.mock.calls).toEqual([['day']]);
		w.close();
	});
	test('卡片收了、人已经走到别的日子:不再为旧的那天去取', async ()=>{
		const w = await world(), { e, asked } = w;
		e.setOffset(-48); w.step(); row(e); const n = asked.length; e.setOffset(24); await w.go(300);
		expect(n).toBe(2);      // 主仓停着时前后各要一两天:推过去那一下它自己补了一段
		expect(asked).toHaveLength(n);
		w.close();
	});
});
