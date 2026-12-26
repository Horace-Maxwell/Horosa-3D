// 3D 星盘在头显里拨时间:「时间」页的拖杆(左右各一天、一格一分钟)、捏住太阳 / 月亮拖、把手下的时刻牌、拇指点一下停住;
// 站在球里时天不猛转;年份到头说一声;星表没取到自己再取、说清楚、可以重试;春分点有卡片。
import * as THREE from 'three';
import { loadCatalog } from './helpers/skyWorld';
import { ballEngine, paperPens, realStore, settle, madeBlock } from './helpers/ballWorld';
import { chartWorld } from './helpers/chartWorld';
import { STYLE_PLAIN } from '../../components/astro3d/astro3dMain/sceneConst';
import { StarField } from '../../components/astro3d/skyball/stars';
import { PLATE_M } from '../xr/skyball/clockPlate';
import { HANDLE_M, layoutPanel } from '../xr/xrPanel';
import { cuts, faults } from './helpers/panelInk';
import { apply } from '../../components/planetarium/sky/vec';
import { toObject } from '../xr/skyball/frames';
import { yearLimitText } from '../questProfile';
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
const still = { end(){}, begin(){} };
// 星历哪年哪月都有的一场
const world = async (o = {})=>{
	const e = ballEngine(catalog, { set: o.set, layers: o.layers });
	if(!o.short){ realStore({ e, drive: still }, o.fetcher); await settle(); e.moment(true); }
	const w = chartWorld(catalog, { ...o, engine: e }); open.push(w); return w;
};
const HZ = 72, TURN = 360.98564736629 / 24, val = (h, mid = 0)=>(h - mid + 24) / 48;
const run = async (w, n, each)=>{ for(let i = 0; i < n; i += 1){ w.step(1, 1 / HZ); if(i % 6 === 0){ await settle(); } if(each){ each(i); } } };      // eslint-disable-line no-await-in-loop
const rows = (w)=>w.panel.pages('time').over.time;
const track = (w)=>rows(w).find((r)=>r.track).track;

describe('「时间」页的拖杆', ()=>{
	test('从外面看:当场跟手,一格一分钟;靠近起盘那一刻就正好回到它;松手落定', async ()=>{
		const w = await world(), { panel, e } = w;
		expect(layoutPanel({ title: 'x', module: 'chart3d', ...panel.pages('time'), tab: 'time' }).buttons.map((b)=>b.id)).toContain('ball:drag'); expect(panel.pages('time').over && panel.pages('time').over.time).toBeFalsy();
		panel.act('ball:drag'); expect(track(w)).toEqual({ id: 'ball:track:time', value: 0.5, text: '起盘时刻' }); expect(panel.owns('ball:track:time')).toBe(true);
		panel.slide('ball:track:time', 0.5, 'start');
		[[3.5, 3.5], [3.507, 3.5], [3.512, 3 + 31 / 60], [-11.25, -11.25], [24, 24], [-24, -24], [0.03, 0]].forEach(([to, got])=>{ panel.slide('ball:track:time', val(to), 'move'); expect(e.offset).toBeCloseTo(got, 9); expect(track(w).value).toBeCloseTo(val(got), 9); });
		panel.slide('ball:track:time', val(2), 'end'); expect(e.offset).toBe(2); expect(w.chart.seeking()).toBe(null); expect(rows(w)[0].status.big).toMatch(/^2026-12-23 04:48/);
	});
	test('走出一天:拖杆的正中挪到最近的整天,接着还能左右各拖一天;回到起盘就归中', async ()=>{
		const w = await world(), { panel, e } = w; panel.act('ball:drag');
		e.setOffset(30); expect(track(w).value).toBeCloseTo(val(30, 24), 9);
		panel.slide('ball:track:time', val(47, 24), 'start'); expect(e.offset).toBe(47); panel.slide('ball:track:time', val(48, 24), 'end'); expect(e.offset).toBe(48);
		expect(track(w).value).toBe(1); e.setOffset(49); expect(track(w).value).toBeCloseTo(val(49, 48), 9);
		panel.act('ball:nudge:-60'); expect(e.offset).toBeCloseTo(48, 9); panel.act('ball:nudge:1'); expect(e.offset).toBeCloseTo(48 + 1 / 60, 9);
		panel.act('ball:play:origin'); expect(track(w).value).toBe(0.5);
	});
	test.each([[25, 0], [30, 0], [-25, 1], [-30, 1]])('离起盘 %s 小时,拖到杆头正好是起盘那一刻:拖着时杆头跟着手,松手停在起盘、归中,不跳一天', async (from, end)=>{
		const w = await world(), { panel, e } = w, go = (v, phase)=>{ panel.slide('ball:track:time', v, phase); return [e.offset, track(w).value]; }; panel.act('ball:drag');
		e.setOffset(from); go(track(w).value, 'start');
		expect([go(end, 'move'), go(end, 'move'), go(end, 'end')]).toEqual([[0, end], [0, end], [0, 0.5]]);      // 面板每拖一下就重排一回
		// 拖到头又往回拖:还是原来那一段
		e.setOffset(from); go(track(w).value, 'start'); go(end, 'move'); expect(go(0.5, 'move')[0]).toBe(from > 0 ? 24 : -24); go(end, 'move'); go(end, 'cancel'); expect([e.offset, track(w).value]).toEqual([0, 0.5]);
	});
	test('站在球里,刚拖回起盘、天还没走到就又捏住杆头:从要去的那一刻接着拖,不跳一天', async ()=>{
		const w = await world({ inside: true }), { panel, e } = w; panel.act('ball:drag'); e.setOffset(25);
		panel.slide('ball:track:time', track(w).value, 'start'); track(w); panel.slide('ball:track:time', 0, 'move'); track(w); panel.slide('ball:track:time', 0, 'end');
		expect(e.offset).toBe(25); expect(track(w).value).toBe(0.5);      // 天还没动,板上已经写着要去的那一刻
		panel.slide('ball:track:time', 0.5, 'start'); expect(w.chart.seeking()).toBe(0); expect(track(w).value).toBe(0.5); panel.slide('ball:track:time', 0.5, 'end');
		w.at.dark = true; await run(w, HZ); expect(e.offset).toBe(0);
	});
	test('没松手就丢了:停在最后拖到的那一刻;正播着时一碰拖杆就停', async ()=>{
		const w = await world(), { panel, e } = w; panel.act('ball:drag');
		panel.act('ball:play:two'); w.step(20); expect(e.playing).toBe(true);
		panel.slide('ball:track:time', val(5), 'start'); expect(e.playing).toBe(false); panel.slide('ball:track:time', val(6), 'move'); panel.slide('ball:track:time', val(9), 'cancel');
		expect(e.offset).toBe(6); expect(w.chart.seeking()).toBe(null);
	});
	test('站在球里,手慢:天跟着手走,一秒不过三十度,不暗;松手后走到那一分钟', async ()=>{
		const w = await world({ inside: true }), { panel, e } = w; panel.act('ball:drag');
		panel.slide('ball:track:time', 0.5, 'start'); let was = e.offset, most = 0;
		await run(w, HZ * 3, (i)=>{ if(i % 3 === 0){ panel.slide('ball:track:time', val(i / (HZ * 3) * 4), 'move'); } most = Math.max(most, Math.abs(e.offset - was) * TURN * HZ); was = e.offset; });
		panel.slide('ball:track:time', val(4), 'end'); await run(w, 40);
		expect(most).toBeLessThan(30.5); expect(w.services.dip).not.toHaveBeenCalled(); expect(e.offset).toBe(4); expect(w.chart.seeking()).toBe(null);
	});
	test('站在球里,手快:先暗下来、一步到位,没暗以前天一点不动;手停了才亮回来,整个过程只暗一次', async ()=>{
		const w = await world({ inside: true }), { panel, e } = w; panel.act('ball:drag');
		panel.slide('ball:track:time', 0.5, 'start'); panel.slide('ball:track:time', val(12), 'move');
		await run(w, 10); expect(w.services.dip).toHaveBeenCalled(); expect(e.offset).toBe(0);
		expect(track(w).value).toBeCloseTo(val(12), 9); expect(rows(w)[0].status.big).toMatch(/14:48/);      // 板上写的是要去的那一刻
		w.at.dark = true; await run(w, 1); expect(e.offset).toBe(12);
		const asked = ()=>w.services.dip.mock.calls.length; let gaps = 0, n = asked();
		for(let i = 0; i < 20; i += 1){ panel.slide('ball:track:time', val(12 - i), 'move'); await run(w, 2); if(asked() === n){ gaps += 1; } n = asked(); }      // eslint-disable-line no-await-in-loop
		expect(gaps).toBe(0); expect(e.offset).toBeCloseTo(-7, 9);
		panel.slide('ball:track:time', val(-7), 'end'); await run(w, 30); n = asked(); await run(w, 30); expect(asked()).toBe(n); expect(e.offset).toBe(-7);
	});
	test('画面一直暗不下来:等一秒就照走,不卡住', async ()=>{
		const w = await world({ inside: true }); w.panel.act('ball:drag'); w.panel.slide('ball:track:time', val(10), 'start'); w.panel.slide('ball:track:time', val(10), 'end'); await run(w, HZ + 10); expect(w.e.offset).toBe(10);
	});
	test('拖到一半走出球外:当场就到', async ()=>{
		const w = await world({ inside: true }); w.panel.act('ball:drag'); w.panel.slide('ball:track:time', val(12), 'start'); await run(w, 3); w.go(false); expect(w.e.offset).toBe(12);
	});
	test('年份到头:不去,说一声,三秒内不重复说;播放走到头也停下', async ()=>{
		const w = await world(), { panel, e } = w, years = (y)=>(Date.UTC(y, 0, 1) / 86400000 + 2440587.5 - e.sky.jd) * 24;
		e.setOffset(years(2999) + 24 * 364); const at = e.offset; expect(at).toBeGreaterThan(8e6);
		panel.act('ball:drag'); panel.slide('ball:track:time', 0.5, 'start'); panel.slide('ball:track:time', 1, 'move'); panel.slide('ball:track:time', 1, 'move');
		expect(w.services.said.filter((x)=>x === yearLimitText()).length).toBeLessThanOrEqual(1);
		e.setOffset(years(3000) + 24 * 40); expect(e.offset).toBeLessThan(years(3000) + 24); expect(w.services.said).toContain(yearLimitText());
		panel.slide('ball:track:time', 1, 'cancel');
		e.setOffset(years(2999) + 24 * 350); await settle(); e.set = { ...e.set, speed: 'month' }; e.play(true); await run(w, HZ * 3); expect(e.playing).toBe(false); expect(e.offset).toBeLessThan(years(3000) + 24);
		e.setOffset(years(1100)); expect(e.offset).toBeGreaterThan(0);
	});
	test('两种语言:这一页排得下、字不截、按得准;英文不夹汉字;返回、换页都收起来', async ()=>{
		const w = await world({ inside: true }), { panel, e } = w;
		['zh', 'en'].forEach((lang)=>[0, 47.98, -8765.43].forEach((h)=>{
			setLang(lang); panel.act('ball:drag'); e.setOffset(h);
			const lay = layoutPanel({ title: 'x', module: 'chart3d', ...panel.pages('time'), tab: 'time' });
			expect(lay.tab).toBe('time'); expect(faults(lay).concat(cuts(lay))).toEqual([]);
			if(lang === 'en'){ expect(JSON.stringify([lay.buttons.map((b)=>b.label), rows(w)])).not.toMatch(/[\u3400-\u9fff]/); }
		}));
		panel.act('ball:back'); expect((panel.pages('time').over || {}).time).toBeFalsy();
		panel.act('ball:drag'); panel.shown('time'); expect((panel.pages('time').over || {}).time).toBeFalsy();
	});
});

describe('捏住太阳、月亮拖', ()=>{
	const at = (w, id)=>{ const p = w.target.inspect().position({ key: `b:${id}`, ref: `b:${id}` }); return new THREE.Vector3(p.x, p.y, p.z); };
	const ray = (w, v)=>{ const h = w.ctx.head, d = new THREE.Vector3(v.x - h.x, v.y - h.y, v.z - h.z).normalize(); return { origin: { ...h }, direction: { x: d.x, y: d.y, z: d.z } }; };
	const press = (w, id, o = {})=>({ i: 0, src: {}, ray: ray(w, at(w, id)), obj: { key: `b:${id}`, ref: `b:${id}` }, hand: false, lens: false, late: false, point: null, ...o });
	// 太阳在 h 小时后会到哪:先拨过去看一眼、记下、拨回来
	const path = (w, id, hs)=>{ const out = hs.map((h)=>{ w.e.setOffset(h); w.step(1, 0); return at(w, id).clone(); }); w.e.setOffset(0); w.step(1, 0); return out; };
	// 把太阳转到正面;back = 转到球的背面(隔着球也捏得到)
	const face = (w, id, back = false)=>{ w.panel.act(`ball:find:b:${id}`); w.step(60); if(back){ w.chart.lean({ lon: (w.chart.pose().lon + 180) % 360 }, true); w.chart.lean({ pitch: -w.chart.pose().pitch }); w.step(30); } };
	test.each([['站在球心', true, false], ['从外面看', false, false], ['从外面看,太阳在背面', false, true]])('%s:沿天空拖太阳 = 改时刻;松手落定', async (_, inside, back)=>{
		const w = await world({ inside }); if(!inside){ face(w, 'Sun', back); }
		const hs = Array.from({ length: 13 }, (__, i)=>i / 4), pts = path(w, 'Sun', hs), take = w.target.skyDown(press(w, 'Sun'));
		w.services.unlock.mockClear();
		pts.forEach((p)=>{ take.move(ray(w, p)); w.step(); });
		expect(w.e.offset).toBeCloseTo(3, 1); expect(w.target.probe.chart().dragging).toBe(true); expect(w.services.unlock).toHaveBeenCalledTimes(1); expect(w.services.said.pop()).toMatch(/^太阳 \+3 时 .*→ 2026-12-23 05:4/);
		expect(take.up(false)).toBe(true); expect(w.e.offset).toBeCloseTo(3, 1); expect(w.target.probe.chart().dragging).toBe(false);
	});
	test('拖月亮 = 改日期,一天一天地跳', async ()=>{
		const w = await world(), { e } = w; face(w, 'Moon');
		const take = w.target.skyDown(press(w, 'Moon')), lon = e.now.byId.Moon.lon; expect(take).toBeTruthy();
		// 黄道上往东二十五度
		const m0 = e.now.eclToHor.slice(), spot = (k)=>{ const a = (lon + e.now.shift + k) * Math.PI / 180, p = toObject(apply(m0, [Math.cos(a), Math.sin(a), 0])); return w.arm.localToWorld(new THREE.Vector3(p[0], p[1], p[2])); };
		const dots = Array.from({ length: 26 }, (_, k)=>spot(k)); dots.forEach((p)=>{ take.move(ray(w, p)); });
		expect(e.offset / 24).toBeCloseTo(Math.round(e.offset / 24), 9); expect(e.offset / 24).toBeGreaterThanOrEqual(1); expect(e.offset / 24).toBeLessThanOrEqual(3); take.up(false);
	});
	test('点一下照旧是看详情;丢了 = 回到原来的时刻;量角、换中心、换画法途中不给拖;黄极朝上从外面看时太阳钉着,不给拖', async ()=>{
		const w = await world(), { e } = w; face(w, 'Sun');
		let take = w.target.skyDown(press(w, 'Sun')); take.move(ray(w, at(w, 'Sun'))); expect(take.up(false)).toBe(false); expect(e.offset).toBe(0);
		e.setOffset(5); w.step(); face(w, 'Sun'); const p = path(w, 'Sun', [6]); e.setOffset(5); w.step();
		take = w.target.skyDown(press(w, 'Sun')); take.move(ray(w, p[0])); expect(e.offset).not.toBe(5); expect(take.up(true)).toBe(true); expect(e.offset).toBe(5);
		expect(w.target.skyDown(press(w, 'Mars'))).toBe(null);
		e.setMeasure(true); expect(w.target.skyDown(press(w, 'Sun'))).toBe(null); e.setMeasure(false);
		e.setSettings({ ...e.set, up: 'ecliptic' }); w.step(); expect(w.target.skyDown(press(w, 'Sun'))).toBe(null); expect(w.target.skyDown(press(w, 'Moon'))).toBeTruthy(); w.target.onAway();
		w.go(true); expect(w.target.skyDown(press(w, 'Sun'))).toBeTruthy(); w.target.onAway();
		const last = press(w, 'Sun'); w.panel.act(`ball:look:${STYLE_PLAIN}`); expect(w.target.skyDown(last)).toBe(null);
	});
	test('菜单盖上来:正拖着的作废', async ()=>{
		const w = await world(); face(w, 'Sun'); const p = path(w, 'Sun', [1.5]), take = w.target.skyDown(press(w, 'Sun')); take.move(ray(w, p[0])); expect(w.e.offset).toBeGreaterThan(1); w.target.onAway(); expect(w.e.offset).toBe(0); expect(w.target.probe.chart().dragging).toBe(false);
	});
});

describe('时刻牌、拇指点一下', ()=>{
	const plate = (w)=>w.overlay.children.find((o)=>o.name === 'quest-clock');
	test('停在起盘那一刻:连建都不建;走着、或拨开了就出在把手正下方,写着此刻与离起盘多远', async ()=>{
		const w = await world(); await run(w, 30); expect(plate(w)).toBe(undefined); expect(w.target.probe.chart()).toEqual(expect.objectContaining({ plate: false, painted: 0 }));
		w.e.setOffset(5); w.step(2); const m = plate(w); expect(m.visible).toBe(true); expect(w.target.probe.chart().plateText).toBe('2026-12-23 07:48');
		const local = w.handle.worldToLocal(m.position.clone()); expect(local.x).toBeCloseTo(0, 6); expect(local.z).toBeCloseTo(0, 6); expect(local.y).toBeLessThan(-(HANDLE_M.height + PLATE_M.height) / 2); expect(m.quaternion.angleTo(w.handle.quaternion)).toBeLessThan(1e-6);
		w.handle.position.x += 0.3; w.step(); expect(m.position.x).toBeGreaterThan(0.35);
		w.e.setOffset(0); w.step(); expect(m.visible).toBe(false);
	});
	test('一秒最多重画四回;停着不重画;面板开着(把手收起来)就不出', async ()=>{
		const w = await world(); w.panel.act('ball:play:two'); w.step(); const a = w.target.probe.chart().painted; await run(w, HZ * 5); const b = w.target.probe.chart().painted; expect(b - a).toBeGreaterThan(5); expect(b - a).toBeLessThanOrEqual(21);
		w.panel.act('local:play'); await run(w, 40); const c = w.target.probe.chart().painted; await run(w, HZ * 2); expect(w.target.probe.chart().painted).toBe(c);
		w.target.repaintLabels(); w.step(); expect(w.target.probe.chart().painted).toBe(c + 1);      // 换了语言、简繁:停着也重写一遍
		w.handle.visible = false; w.step(); expect(plate(w).visible).toBe(false); w.handle.visible = true; w.step(); expect(plate(w).visible).toBe(true);
	});
	test('快放时只写日期与快慢;英文不夹汉字;退出、换画法都收走', async ()=>{
		const w = await world(), rec = []; setLang('en');
		const real = document.createElement('canvas').getContext('2d'); expect(real).toBeTruthy();
		w.e.set = { ...w.e.set, speed: 'month' }; w.panel.act('ball:play:month'); w.panel.act('ball:play:back'); await run(w, 60);
		expect(w.target.probe.chart().plateText).toMatch(/^\d{4}-\d\d-\d\d$/); rec.push(plate(w)); expect(rec[0]).toBeTruthy();
		w.panel.act(`ball:look:${STYLE_PLAIN}`); expect(plate(w)).toBe(undefined);
	});
	test('拇指点一下:走着就停住,不换视角;没在走照旧交给会话', async ()=>{
		const w = await world(); expect(w.target.tap()).toBe(false); expect(w.target.hints.micro).toBe('view');
		w.panel.act('ball:play:two'); w.step(10); expect(w.target.hints.micro).toBe('play'); w.services.refreshPanel.mockClear(); expect(w.target.tap()).toBe(true); expect(w.e.playing).toBe(false); expect(w.services.refreshPanel).toHaveBeenCalled(); expect(w.services.sounds.play).toHaveBeenCalledWith('pause'); expect(w.target.tap()).toBe(false);
	});
});

describe('没取到的', ()=>{
	const starless = async (load)=>{ const w = await world(), { e } = w, core = catalog.tiers[0]; e.field = null; e.catalog = Object.create(catalog, { tiers: { value: [], writable: true }, loadCore: { value: jest.fn(()=>load(()=>{ e.catalog.tiers = [core]; })) } }); e.starFailed = true; return w; };
	const star = (w)=>{ w.panel.act('ball:findcat:star'); return w.panel.pages('find').find; };
	test('星表没取到:自己隔几秒再取,三回不行说一声;「找」的恒星一类写明并给「重试」,点了再取,取到就好', async ()=>{
		let ok = false; const w = await starless((done)=>(ok ? Promise.resolve().then(done) : Promise.reject(new Error('x'))));
		expect(star(w).note).toBe('星表正在取…'); expect(star(w).actions.map((x)=>x.id)).toEqual(['ball:measure']);
		await run(w, HZ * 10); expect(w.e.catalog.loadCore.mock.calls.length).toBe(2);      // 连同开场那一回一共三回
		expect(w.services.said.filter((x)=>/星表没取到/.test(x))).toHaveLength(1);
		// 说的那一处真有:页签叫「找星」,里头那一类叫「亮星」
		expect(w.services.said.find((x)=>/星表没取到/.test(x))).toContain('菜单「找星」的「亮星」'); expect(layoutPanel({ module: 'chart3d', tab: 'find', ...w.panel.pages('find') }).buttons.map((b)=>b.label)).toEqual(expect.arrayContaining(['找星', '亮星']));
		const f = star(w); expect(f.items).toEqual([]); expect(f.note).toBe('星表没取到'); expect(f.actions.slice(0, 1).map((x)=>[x.id, x.label])).toEqual([['ball:retry', '重试']]);
		['zh', 'en'].forEach((l)=>{ setLang(l); const lay = layoutPanel({ title: 'x', module: 'chart3d', ...w.panel.pages('find'), tab: 'find' }); expect(lay.overflow).toBe(false); expect(lay.buttons.some((b)=>b.id === 'ball:retry')).toBe(true); }); setLang('zh');
		await run(w, HZ * 8); expect(w.e.catalog.loadCore.mock.calls.length).toBe(2);      // 不再一直问
		ok = true; w.panel.act('ball:retry'); await settle(); await run(w, 3);
		expect(w.e.field).toBeInstanceOf(StarField); expect(w.chart.lost()).toBe(null); expect(star(w).items.length).toBeGreaterThan(10); expect(star(w).actions.map((x)=>x.id)).toEqual(['ball:measure']);
	});
	test('自己再取就取到了:什么都不说', async ()=>{
		const w = await starless((done)=>Promise.resolve().then(done)); await run(w, HZ * 4); expect(w.e.field).toBeTruthy(); expect(w.services.said).toEqual([]);
	});
	test('行星位置没取到:别的几类里写明并给「重试」', async ()=>{
		let ok = true; const w = await world({ fetcher: (a, b, s)=>(ok ? Promise.resolve(madeBlock(a, b, s)) : Promise.reject(new Error('x'))) });
		ok = false; w.e.setOffset(24 * 400); await run(w, HZ * 14); expect(w.chart.lost()).toBe('sky');
		w.panel.act('ball:findcat:body'); const f = w.panel.pages('find').find; expect(f.note).toBe('行星位置没取到'); expect(f.actions[0].id).toBe('ball:retry');
		ok = true; w.panel.act('ball:retry'); await run(w, 20); expect(w.chart.lost()).toBe(null); expect(w.e.sample).toBeTruthy();
	});
});

test('春分点:「找」里总有,点了有卡片、写着名字与说明;两种语言;跟着天走', async ()=>{
	const w = await world(); w.panel.act('ball:findcat:point');
	['zh', 'en'].forEach((l)=>{
		setLang(l); const it = w.panel.pages('find').find.items; ['p:en', 'p:es', 'p:ve'].forEach((r)=>expect(it.some((x)=>x.id === `ball:find:${r}`)).toBe(true));
		w.panel.act('ball:find:p:ve'); w.step(60); const t = w.services.shown, ad = w.target.inspect(), d = ad.detail(t), name = l === 'zh' ? '春分点' : 'Vernal point';
		ad.select(t); expect([d.title, ad.label(t).title]).toEqual([name, name]); expect(d.rows.length).toBeGreaterThan(2); expect(w.panel.pages('find').find.items.find((x)=>x.id === 'ball:find:p:ve').active).toBe(true);
		if(l === 'en'){ expect(JSON.stringify([d, ad.label(t)])).not.toMatch(/[\u3400-\u9fff]/); }
	});
	const t = { key: 'p:ve', ref: 'p:ve' }, ad = w.target.inspect(), a = ad.position(t); w.e.setOffset(6); w.step(2); const b = ad.position(t); expect(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)).toBeGreaterThan(0.2);
});
