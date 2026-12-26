// 天文馆页与沉浸部分之间的桥:挂的是桌面版真的天文馆页与真的引擎(只把显卡画法换成空的),
// 沉浸面板的时间 / 播放 / 图层、换观测地、年代范围、换语言都在它上面试。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { message } from 'antd';
import { registerLocalComputeRoute } from '../../utils/localCompute';
import { profileToFields, skyProfile } from '../questProfile';
import { runXrAction, buildXrPanelState } from '../questXrBridge';
import { setLang } from '../questI18n';
import { DAY_STEP_SPEED } from '../panes/skyPanel';
import { timeAt } from '../../components/planetarium/sky/observer';
import { fieldsAtMoment } from '../stubs/skyMoment';
import { BlankRenderer, ephemerisOf, skyFiles } from './helpers/skyPage';

jest.mock('../../components/planetarium/sky/SkyRenderer', ()=>({ ...jest.requireActual('../../components/planetarium/sky/SkyRenderer'), SkyRenderer: jest.requireActual('./helpers/skyPage').BlankRenderer }));
jest.mock('../../components/planetarium/sky/overlay', ()=>({ Overlay: jest.requireActual('./helpers/skyPage').BlankOverlay }));
jest.mock('../../components/planetarium/SkySubject', ()=>jest.requireActual('../stubs/skySubject'));
jest.mock('../../components/projection', ()=>jest.requireActual('../stubs/projection'));
jest.mock('../../components/projection/FlattenMenu', ()=>jest.requireActual('../stubs/flattenMenu'));
jest.mock('../../utils/skyMoment', ()=>jest.requireActual('../stubs/skyMoment'));
jest.mock('../../utils/pageScreenshot', ()=>jest.requireActual('../stubs/pageScreenshot'));
jest.mock('../../components/amap/GeoCoordModal', ()=>jest.requireActual('../stubs/geoCoordModal'));
const mockEnter = { calls: [], run: null };
jest.mock('../xr/skyTarget', ()=>({ enterSkyXR: (bridge, opts, hold)=>{ mockEnter.calls.push([bridge, opts, hold]); return mockEnter.run ? mockEnter.run(bridge, opts, hold) : Promise.resolve('live'); } }), { virtual: true });

global.React = React;     // 桌面版页面按新写法写 JSX,测试环境按旧写法编译
const Pane = require('../panes/PlanetariumPane');

const BEIJING = { name: '北京', en: 'Beijing', region: '中国', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 };
const P = { id: 'a', name: '示例甲', date: '2026-12-10', time: '13:31:00', zone: '+08:00', place: BEIJING };
const wait = (ms = 0)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); });
const until = async (ok)=>{ for(let i = 0; i < 60 && !ok(); i += 1){ await wait(30); } expect(ok()).toBe(true); };

let host, asked, offs, ephem, info;
beforeEach(()=>{
	setLang('zh');
	localStorage.removeItem('horosa.planetarium.settings.v1');
	asked = [];
	ephem = ephemerisOf;
	offs = [
		registerLocalComputeRoute('/planetarium/ephem', async (b)=>{ asked.push(b); return ephem(b); }),
		registerLocalComputeRoute('/planetarium/events', async ()=>({ events: [] })),
	];
	global.fetch = jest.fn(skyFiles);
	jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(()=>null);
	info = jest.spyOn(message, 'info').mockImplementation(()=>{});
	mockEnter.calls = [];
	mockEnter.run = null;
	host = document.createElement('div');
	document.body.appendChild(host);
});
afterEach(async ()=>{
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	host.remove();
	offs.forEach((f)=>f());
	await wait(120);      // 收回画布、菜单抢焦点都排在几帧之后
	jest.restoreAllMocks();
	setLang('en');
});

const ref = React.createRef();
const draw = (p = P, props = {})=>act(()=>{
	const profile = props.profile || p;
	ReactDOM.render(<Pane.default ref={ref} height={800} fields={props.fields || profileToFields(p)} desk={{ module: 'planetarium', profile, profiles: [profile], pick: ()=>{}, manage: ()=>{}, ...(props.desk || {}) }} onCast={props.onCast} />, host);
});
const mount = async (p, props)=>{
	await act(async ()=>{ await Pane.preload(profileToFields(p || P)); });
	draw(p, props);
	await until(()=>ref.current.isReady());
	await wait(60);
};
const surface = ()=>ref.current.xrSurface();
const press = (id)=>act(()=>{ runXrAction(id, { surface: surface() }); });
const enter = async ()=>{ await act(async ()=>{ await ref.current.enterXR({ panel: 1 }); }); return mockEnter.calls[mockEnter.calls.length - 1][0]; };

describe('备好与挂载', ()=>{
	test('挂载之前页面、星表、这一盘那几天的星历都备好:挂上去不再要一次;整页只有一张显卡画布,不为试探另开一张', async ()=>{
		const made = BlankRenderer.made, probes = [];
		await mount();
		HTMLCanvasElement.prototype.getContext.mock.calls.forEach((c)=>{ if(/webgl/.test(c[0])){ probes.push(c[0]); } });
		expect(asked).toHaveLength(1);
		expect(probes).toEqual([]);
		expect(BlankRenderer.made).toBe(made + 1);
		expect(surface().time.label()).toBe('2026-12-10 13:31');
		expect(ref.current.loadFailed()).toBe(false);
	});
	test('星历没取到:自己再要两回;还不行才算画不出来;补到了就又能进', async ()=>{
		let left = 99;
		ephem = (b)=>{ if(left > 0){ left -= 1; throw new Error('x'); } return ephemerisOf(b); };
		const p = { ...P, date: '1700-02-03' };
		await act(async ()=>{ await Pane.preload(profileToFields(p)); });
		draw(p);
		await until(()=>/没有回应/.test(host.textContent));
		const poll = async ()=>{ let r; await act(async ()=>{ r = ref.current.loadFailed(); }); await wait(30); return r; };
		// 应用五十毫秒问一回:两回重取之间至少隔三百毫秒,不会一眨眼就算失败
		expect(await poll()).toBe(false); expect(await poll()).toBe(false); expect(await poll()).toBe(false);
		await wait(320); expect(await poll()).toBe(false); expect(await poll()).toBe(false);
		await wait(320); expect(await poll()).toBe(true);
		expect(ref.current.isReady()).toBe(false);
		left = 0;
		const again = Array.from(host.querySelectorAll('button')).find((b)=>b.textContent === '再试一次');
		act(()=>{ again.click(); });
		await until(()=>ref.current.isReady());
		expect(ref.current.loadFailed()).toBe(false);
	});
});

describe('时间', ()=>{
	test('面板的步长:日 / 时照走,月 / 年按日历;挪出 1200–2999 年不动并说一声', async ()=>{
		await mount({ ...P, date: '2026-01-31' });
		const at = ()=>surface().time.label();
		await press('time:+1mo'); expect(at()).toBe('2026-02-28 13:31');
		await press('time:+1h'); expect(at()).toBe('2026-02-28 14:31');
		await press('time:-10m'); expect(at()).toBe('2026-02-28 14:21');
		await press('time:-1y'); expect(at()).toBe('2025-02-28 14:21');
		draw({ ...P, id: 'b', date: '2999-12-10' });
		await wait(60);
		expect(at()).toBe('2999-12-10 13:31');
		expect(info).not.toHaveBeenCalled();
		await press('time:+1y');
		expect(at()).toBe('2999-12-10 13:31');
		expect(info.mock.calls[0][0].content).toMatch(/1200–2999/);
	});
	test('「命盘时刻」回到命盘那一刻、停播,看天的地方不动;点正看着的那一盘则连地点一起回', async ()=>{
		await mount();
		const e = (await enter()).current.engine, home = e.jd, ctx = ()=>({ profile: P, profiles: [P], module: 'planetarium', surface: surface(), applyProfile: jest.fn() });
		const button = ()=>buildXrPanelState(ctx()).time.home, go = (id)=>act(()=>{ runXrAction(id, ctx()); });
		expect(button()).toEqual({ id: 'time:home', label: '命盘时刻', active: true });
		await press('time:+1y'); await press('play:3600'); await wait(40);
		expect(button().active).toBe(false);
		await go('time:home');
		expect(e.jd).toBeCloseTo(home, 6); expect(button().active).toBe(true);
		expect(surface().play.options().find((x)=>x.active).id).toBe('play:0');
		await act(async ()=>{ mockEnter.calls[0][0].current.observe({ lat: -33.9, lon: 151.2, name: '悉尼', zone: '+11:00' }); });
		await press('time:-1mo');
		await go('time:home');
		expect(e.jd).toBeCloseTo(home, 6); expect(e.observer.lat).toBeCloseTo(-33.9, 3);
		expect(surface().time.label()).toBe('2026-12-10 16:31');      // 还在悉尼看:写悉尼的钟面
		await press('time:-1mo');
		await go('profile:a');
		expect(e.jd).toBeCloseTo(home, 6); expect(surface().time.label()).toBe('2026-12-10 13:31');
		expect(mockEnter.calls[0][0].current.away).toBe(null);
	});
	test('平面上键入范围外的年份:不动、说一声,格子里还是原来的年份;范围内照常', async ()=>{
		await mount();
		await enter();
		const page = mockEnter.calls[0][0].current, bridge = mockEnter.calls[0][0];
		const to = (y)=>{ const t = page.now.clone(); t.year = y; act(()=>{ bridge.current.setClock(t); }); };
		to(900); expect(surface().time.label()).toBe('2026-12-10 13:31');
		to(3001); expect(surface().time.label()).toBe('2026-12-10 13:31');
		expect(info).toHaveBeenCalledTimes(2);
		to(1200); expect(surface().time.label()).toBe('1200-12-10 13:31');
	});
	test('播到年代边界:停在边界上,不冲过去', async ()=>{
		await mount({ ...P, date: '2999-12-31', time: '23:59:58' });
		await press('play:1');
		await until(()=>info.mock.calls.length > 0);
		expect(surface().time.label()).toBe('2999-12-31 23:59');
		expect(surface().play.options().find((x)=>x.active).id).toBe('play:0');
		await press('play:back');
		await press('play:1');
		await wait(300);
		expect(surface().play.options().filter((x)=>x.active).map((x)=>x.id)).toEqual(['play:1', 'play:back']);      // 往回走不受上边界管
	});
});

describe('播放', ()=>{
	const active = ()=>surface().play.options().filter((x)=>x.active).map((x)=>x.id);
	test('倍数原样给引擎,页面记最近的一档;倒退是一个开关,停着时只记方向', async ()=>{
		await mount();
		const bridge = await enter(), e = bridge.current.engine;
		expect(active()).toEqual(['play:0']);
		await press('play:600');
		expect(e.rate * 86400).toBeCloseTo(600, 6);
		expect(bridge.current.level).toBe(3);            // 桌面版没有 600 倍:取慢的一档(360 倍)
		expect(bridge.current.playValue()).toBe(600);
		await press('play:back');
		expect(e.rate * 86400).toBeCloseTo(-600, 6);
		expect(active()).toEqual(['play:600', 'play:back']);
		await press('play:31536000');
		expect(e.rate).toBeCloseTo(-365, 6);
		expect(bridge.current.level).toBe(-10);
		await press('play:0');
		expect(e.rate).toBe(0);
		expect(active()).toEqual(['play:0', 'play:back']);
		await press('play:back');
		expect(e.rate).toBe(0);
		expect(active()).toEqual(['play:0']);
		await press('play:60');
		await press('time:+1h');                          // 挪一步就停,与桌面版同
		expect(e.rate).toBe(0);
	});
	test('一天一步:交给天空去走,引擎自己不走;停、挪时刻、退出沉浸都让它停', async ()=>{
		await mount();
		const bridge = await enter(), steps = [], sky = { dayStep: (v)=>steps.push(v) };
		act(()=>{ bridge.sky = sky; });
		await press(`play:${DAY_STEP_SPEED}`);
		expect(steps).toEqual([1]);
		expect(bridge.current.engine.rate).toBe(0);
		expect(bridge.current.playValue()).toBe(DAY_STEP_SPEED);
		await press('play:back');
		expect(steps).toEqual([1, -1]);
		await press('time:+1d');
		expect(steps).toEqual([1, -1, 0]);
		expect(bridge.current.playValue()).toBe(0);
		await press('play:back');
		await press(`play:${DAY_STEP_SPEED}`);
		await press('play:3600');
		expect(steps).toEqual([1, -1, 0, 1, 0]);
		expect(bridge.current.engine.rate * 24).toBeCloseTo(1, 9);
		await press(`play:${DAY_STEP_SPEED}`);
		act(()=>{ bridge.sky = null; });
		expect(bridge.current.level).toBe(0);
	});
	test('退出沉浸:平面页面没有的倍数换成它写着的那一档', async ()=>{
		await mount();
		const bridge = await enter();
		act(()=>{ bridge.sky = { dayStep(){} }; });
		await press('play:600');
		act(()=>{ bridge.sky = null; });
		expect(bridge.current.level).toBe(3);
		expect(bridge.current.engine.rate * 86400).toBeCloseTo(360, 6);
		expect(bridge.current.playValue()).toBe(360);
	});
});

describe('沉浸中', ()=>{
	test('进之前先把这一刻的天象算好;给沉浸部分的是同一个引擎;退出时桥上的天空清掉、应用给的 onEnd 照叫', async ()=>{
		await mount();
		const onEnd = jest.fn();
		await act(async ()=>{ expect(await ref.current.enterXR({ panel: 1, onEnd })).toBe('live'); });
		const [bridge, opts] = mockEnter.calls[0];
		expect(bridge.current.engine.scene.jd).toBe(bridge.current.engine.jd);
		expect(opts.panel).toBe(1);
		bridge.sky = { dayStep(){} };
		act(()=>opts.onEnd());
		expect(bridge.sky).toBeNull();
		expect(onEnd).toHaveBeenCalledTimes(1);
		mockEnter.run = (b)=>{ b.sky = {}; return Promise.reject(new Error('no')); };
		await expect(ref.current.enterXR({})).rejects.toThrow('no');
		expect(bridge.sky).toBeNull();
	});
	test('时刻一秒最多告诉平面页面一次,而且不在头显那一帧里做;提示交给沉浸那边说', async ()=>{
		await mount();
		const bridge = await enter(), e = bridge.current.engine, said = [];
		act(()=>{ bridge.sky = { dayStep(){} }; bridge.note = (t)=>said.push(t); });
		const jd0 = e.jd, seen = ()=>bridge.current.sky.jd;
		const go = (k)=>{ e.jd = jd0 + k; e.lookUp(); e.on.onTick(e.jd, e.scene); };
		act(()=>go(0.1));
		expect(seen()).toBe(jd0);                    // 当场不报
		await until(()=>seen() !== jd0);
		const first = performance.now();
		expect(seen()).toBe(jd0 + 0.1);
		act(()=>{ go(0.2); go(0.3); });
		expect(seen()).toBe(jd0 + 0.1);
		await until(()=>seen() !== jd0 + 0.1);
		expect(seen()).toBe(jd0 + 0.3);              // 中间那一刻没报,直接到最新
		expect(performance.now() - first).toBeGreaterThan(700);
		draw({ ...P, id: 'z', date: '1200-01-01', time: '00:00:00' });
		await wait(30);
		await press('time:-1d');
		expect(said).toHaveLength(1);
		expect(info).not.toHaveBeenCalled();
	});
	test('沉浸里放得快:宫头只照报来的时刻问,不一份接一份(网页藏着,白占引擎);退出来才接着问', async ()=>{
		let n = 0;
		offs.push(registerLocalComputeRoute('/planetarium/state', async ()=>{ n += 1; return { overlays: { houses: Array.from({ length: 12 }, (x, i)=>({ lon: i * 30 })) } }; }));
		await mount();
		const bridge = await enter();
		act(()=>{ bridge.sky = { dayStep(){} }; });
		await press('play:3600'); await wait(300); n = 0;
		await wait(900); expect(n).toBeLessThanOrEqual(2);
		act(()=>{ bridge.sky = null; }); n = 0;
		await wait(2200); expect(n).toBeGreaterThan(3);
		await press('play:0');
	});
	test('换个地方看:还是同一刻,播放接着走;回命盘地点也不动时刻', async ()=>{
		await mount();
		const bridge = await enter(), e = bridge.current.engine;
		expect(bridge.current.homeObserver()).toEqual({ lat: 39.9042, lon: 116.4074, name: '北京' });
		await press('time:+1d');
		await press('play:60');
		const jd = e.jd;
		act(()=>{ bridge.current.observe({ lat: -90, lon: 0, name: '南极点' }); });
		expect(Math.abs(e.jd - jd)).toBeLessThan(1e-9);
		expect([e.observer.lat, e.observer.lon]).toEqual([-90, 0]);
		expect(bridge.current.place.name).toBe('南极点');
		expect(bridge.current.away).toBeTruthy();
		expect(e.rate * 86400).toBeCloseTo(60, 6);
		await press('play:0');
		const at = e.jd;
		act(()=>{ bridge.current.observe(null); });
		expect(e.observer.lat).toBeCloseTo(39.9042, 6);
		expect(bridge.current.away).toBeNull();
		expect(Math.abs(e.jd - at)).toBeLessThan(1e-9);
		expect(e.rate).toBe(0);
	});
	test('拨到某一刻:钟面与时区都照给的,停播;出了可看的年代不去、说一声;写不成日期的不理', async ()=>{
		await mount();
		const bridge = await enter(), e = bridge.current.engine, at = ()=>timeAt(e.jd, bridge.current.base).format('YYYY-MM-DD HH:mm:ss');
		await press('play:600');
		let ok;
		act(()=>{ ok = bridge.current.goWhen({ date: '1905-07-08', time: '03:04:05', zone: '-05:00' }); });
		expect([ok, at(), bridge.current.base.zone, e.rate]).toEqual([true, '1905-07-08 03:04:05', '-05:00', 0]);
		expect(e.zoneDays).toBeCloseTo(-5 / 24, 9);
		// 同一个钟面换个时区就是另一刻
		const jd = e.jd;
		act(()=>{ bridge.current.goWhen({ date: '1905-07-08', time: '03:04:05', zone: '+08:00' }); });
		expect(jd - e.jd).toBeCloseTo(13 / 24, 6);
		const kept = e.jd;
		bridge.sky = { dayStep(){} };
		const said = [];
		bridge.note = (t)=>said.push(t);
		['1199-12-31', '3000-01-01', '1200-01-01'].forEach((date)=>{ act(()=>{ ok = bridge.current.goWhen({ date, time: '12:00:00', zone: '+08:00' }); }); expect([ok, e.jd]).toEqual([false, kept]); });
		expect(said).toHaveLength(3);
		expect(said[0]).toContain('1200–2999');
		['1200-01-02', '2999-12-31'].forEach((date)=>{ act(()=>{ ok = bridge.current.goWhen({ date, time: '12:00:00', zone: '+08:00' }); }); expect([ok, at().slice(0, 10)]).toEqual([true, date]); });
		act(()=>{ ok = bridge.current.goWhen({}); });
		expect(ok).toBe(false);
	});
	test('换到某地:还是这一刻,钟面换成那里的时区;正播着的接着播;换语言时地名跟着换写法', async ()=>{
		await mount();
		const bridge = await enter(), e = bridge.current.engine, SYD = { name: '悉尼', en: 'Sydney', gpsLat: -33.8688, gpsLon: 151.2093 };
		expect(bridge.current.placeOf()).toEqual({ name: '北京', en: '', gpsLat: 39.9042, gpsLon: 116.4074 });
		const jd = e.jd;
		act(()=>{ bridge.current.goPlace({ ...SYD, zone: '+11:00' }); });
		expect([e.observer.lat, bridge.current.place.name, surface().time.label(), bridge.current.base.zone]).toEqual([-33.8688, '悉尼', '2026-12-10 16:31', '+11:00']);
		expect(Math.abs(jd - e.jd)).toBeLessThan(1e-9);
		expect(bridge.current.away).toBeTruthy();
		expect(bridge.current.placeOf()).toEqual(SYD);
		// 没给时区:页面自己按坐标与日期推
		act(()=>{ bridge.current.goPlace({ name: '伦敦', en: 'London', gpsLat: 51.5, gpsLon: -0.12 }); });
		expect([bridge.current.base.zone, surface().time.label()]).toEqual(['+00:00', '2026-12-10 05:31']);
		await press('play:60');
		act(()=>{ bridge.current.goPlace(SYD); });
		expect([Math.round(e.rate * 86400), bridge.current.base.zone]).toEqual([60, '+11:00']);
		await press('play:0');
		const at = e.jd;
		setLang('en');
		draw();
		await wait(60);
		expect([bridge.current.place.name, e.observer.lat]).toEqual(['Sydney', -33.8688]);
		expect(Math.abs(e.jd - at)).toBeLessThan(1e-9);
		expect(bridge.current.placeOf()).toEqual(SYD);
		// 只写了坐标的没有名字;坐标不成数的不理
		act(()=>{ bridge.current.goPlace({ name: '', en: '', gpsLat: 10, gpsLon: 20, zone: '+01:00' }); });
		expect(bridge.current.placeOf()).toEqual({ name: '', en: '', gpsLat: 10, gpsLon: 20 });
		expect(bridge.current.goPlace({ name: 'x', gpsLat: null, gpsLon: 3 })).toBe(false);
		expect(e.observer.lat).toBe(10);
		act(()=>{ bridge.current.observe(null); });
		expect(bridge.current.placeOf().name).toBe('Beijing');
	});
	test('引导里的去处(北极、食甚处)两种写法都记着:换语言跟着换,起成盘也还在;只给了一种写法的照旧', async ()=>{
		await mount();
		const bridge = await enter(), e = bridge.current.engine, spot = { lat: 89.9, lon: 116.4074, name: '北极', en: 'North Pole' }, both = { name: '北极', en: 'North Pole', gpsLat: 89.9, gpsLon: 116.4074 };
		act(()=>{ bridge.current.observe(spot); });
		expect([bridge.current.place.name, bridge.current.placeOf()]).toEqual(['北极', both]);
		setLang('en');
		draw();
		await wait(60);
		expect([bridge.current.place.name, bridge.current.placeOf(), e.observer.lat]).toEqual(['North Pole', both, 89.9]);
		const cast = skyProfile(fieldsAtMoment(profileToFields(P), { time: bridge.current.now, lat: 89.9, lon: 116.4074, place: 'North Pole' }), 'new', null);
		expect(cast.place).toEqual(expect.objectContaining({ name: '北极', en: 'North Pole', gpsLat: 89.9 }));
		act(()=>{ bridge.current.observe({ ...spot, lat: -89.9, name: '南极', en: 'South Pole' }); });      // 英文界面里点的,换回中文也对
		expect(bridge.current.place.name).toBe('South Pole');
		setLang('zh');
		draw();
		await wait(60);
		expect(bridge.current.place.name).toBe('南极');
		act(()=>{ bridge.current.observe({ lat: 1, lon: 2, name: 'Q' }); });
		expect(bridge.current.placeOf()).toEqual({ name: 'Q', en: '', gpsLat: 1, gpsLon: 2 });
	});
	test('可看年代的边上换地方:到了那里的钟面就出界的不去 —— 时刻、地点、时区、播放都不动,说一声;回命盘地点也一样', async ()=>{
		await mount();
		const bridge = await enter(), e = bridge.current.engine, said = [], AKL = { name: '奥克兰', en: 'Auckland', gpsLat: -36.85, gpsLon: 174.76, zone: '+13:00' }, NY = { name: '纽约', en: 'New York', gpsLat: 40.7128, gpsLon: -74.006 };
		const now = ()=>[e.jd.toFixed(5), timeAt(e.jd, bridge.current.base).format('YYYY-MM-DD HH:mm:ss'), bridge.current.base.zone, e.observer.lat], go = (f)=>{ let r; act(()=>{ r = f(bridge.current); }); return r; };
		act(()=>{ bridge.sky = { dayStep(){} }; bridge.note = (t)=>said.push(t); });
		// 拨过去紧接着换地方:页面手上的时刻还是旧的
		[[{ date: '2999-12-31', time: '20:00:00', zone: '+08:00' }, AKL], [{ date: '1200-01-02', time: '03:00:00', zone: '+08:05' }, NY]].forEach(([when, place], i)=>{
			go((p)=>p.goWhen(when));
			const was = now();
			expect(go((p)=>p.goPlace(place))).toBe(false);
			expect([now(), said.length]).toEqual([was, i + 1]);
		});
		expect(said[0]).toContain('1200–2999');
		// 差一点没出界的照去,还是同一刻
		go((p)=>p.goWhen({ date: '2999-12-31', time: '18:00:00', zone: '+08:00' }));
		const jd = e.jd;
		expect(go((p)=>p.goPlace(AKL))).toBe(true);
		expect([Math.abs(e.jd - jd) < 1e-6, now()[1], now()[3]]).toEqual([true, '2999-12-31 23:00:00', -36.85]);
		// 人在纽约,回北京就跨进 3000 年
		go((p)=>p.goPlace(NY)); go((p)=>p.goWhen({ date: '2999-12-31', time: '20:00:00', zone: '-05:00' }));
		const far = now(), n = said.length;
		go((p)=>p.observe(null));
		expect([now(), said.length]).toEqual([far, n + 1]);
		go((p)=>p.goWhen({ date: '2999-12-31', time: '08:00:00', zone: '-05:00' }));
		go((p)=>p.observe(null));
		expect(now().slice(1)).toEqual(['2999-12-31 21:00:00', '+08:00', 39.9042]);
	});
	test('图层 / 星等 / 预设 / 真实大小:改的就是平面页面那一份,也照它的键存', async ()=>{
		await mount();
		const bridge = await enter();
		const on = (id)=>surface().toggles.groups().flatMap((g)=>g.items).find((x)=>x.id === id).on;
		expect(on('toggle:figures')).toBe(false);
		await press('toggle:figures');
		expect(on('toggle:figures')).toBe(true);
		expect(bridge.current.engine.layers.figures).toBe(true);
		expect(on('toggle:trueSize')).toBe(false);
		await press('toggle:trueSize');
		expect(bridge.current.bigDiscs).toBe(false);
		expect(bridge.current.engine.big).toBe(false);
		await press('toggle:stars');
		expect(surface().mag.options().some((x)=>x.active)).toBe(false);
		await press('mag:4');
		expect(on('toggle:stars')).toBe(true);
		expect(bridge.current.engine.baseLimit).toBe(4);
		await press('preset:plain');
		expect(surface().presets.options().filter((x)=>x.active).map((x)=>x.id)).toEqual(['preset:plain']);
		expect(on('toggle:figures')).toBe(false);
		await wait(300);
		const saved = JSON.parse(localStorage.getItem('horosa.planetarium.settings.v1')).values;
		expect(saved).toMatchObject({ starLimit: 4, bigDiscs: false });
		expect(saved.on.figures).toBe(false);
	});
});

describe('平面页面上换成头显版的几处', ()=>{
	const button = (re)=>Array.from(document.querySelectorAll('button')).find((b)=>re.test(b.textContent));
	const frames = (n)=>new Promise((ok)=>{ const f = ()=>{ n -= 1; if(n < 0){ ok(); } else { requestAnimationFrame(f); } }; f(); });
	const menu = ()=>Array.from(document.querySelectorAll('.quest-menu .ant-dropdown-menu-item'));
	const pop = async (el, n)=>{ act(()=>{ el.click(); }); await until(()=>menu().length === n); await act(()=>frames(8)); };      // 菜单弹出后隔几帧才抢焦点:没轮到就把它关掉会报错
	test('谁的天空:当前命盘的名字;菜单里换存过的、开命盘面板', async ()=>{
		const picked = [], managed = jest.fn(), other = { ...P, id: 'b', name: '示例乙', date: '1990-01-01' };
		await mount(P, { desk: { profiles: [P, other], pick: (p)=>picked.push(p.id), manage: managed } });
		const who = host.querySelector('.sky-whose');
		expect(who.textContent).toBe('示例甲');
		await pop(who, 2);
		const rows = menu();
		expect(rows.map((x)=>x.textContent)).toEqual(['示例乙1990-01-01 13:31 · 北京', '全部命盘…']);
		act(()=>{ rows[0].click(); });
		expect(picked).toEqual(['b']);
		await pop(who, 2);
		act(()=>{ menu()[1].click(); });
		expect(managed).toHaveBeenCalledTimes(1);
	});
	test('起盘:两个要命盘的模块;起的是此刻看着的时间地点,名字清空,别的设置沿用;看的就是当前命盘那一刻则只换页', async ()=>{
		const cast = [], pages = [], go = (e)=>pages.push(e.detail.key);
		window.addEventListener('horosa:navigate', go);
		const fields = profileToFields(P);
		await mount(P, { fields, onCast: (f)=>cast.push(f) });
		const choose = async (i)=>{ const n = pages.length; await until(()=>!!button(/^起盘$/)); await pop(button(/^起盘$/), 2); act(()=>{ menu()[i].click(); }); await until(()=>pages.length > n); await wait(400); };
		await choose(0);
		expect(pages).toEqual(['chart3d']);
		expect(cast).toHaveLength(0);
		await press('time:+1d');
		await choose(1);
		expect(pages).toEqual(['chart3d', 'pdsphere']);
		expect(cast[0].date.value.format('YYYY-MM-DD HH:mm:ss')).toBe('2026-12-11 13:31:00');
		expect(cast[0].name.value).toBeNull();
		expect([cast[0].gpsLat.value, cast[0].gpsLon.value, cast[0].zone.value, cast[0].pos.value]).toEqual([39.9042, 116.4074, '+08:00', '北京']);
		expect(cast[0].hsys).toEqual(fields.hsys);
		window.removeEventListener('horosa:navigate', go);
	});
	test('换界面语言:地名跟着换写法,看着的时刻、换过的地点、选中的天体都不动', async ()=>{
		await mount();
		const bridge = await enter(), e = bridge.current.engine;
		expect(host.querySelector('.sky-where').textContent).toContain('北京');
		await press('time:+1d');
		act(()=>{ e.select(e.bodyTarget('Moon')); });
		const jd = e.jd;
		setLang('en');
		draw();
		await wait(60);
		expect(host.querySelector('.sky-where').textContent).toContain('Beijing');
		expect(Math.abs(e.jd - jd)).toBeLessThan(1e-9);
		expect(e.selected.id).toBe('Moon');
		act(()=>{ bridge.current.observe({ lat: 0, lon: 10, name: 'Q' }); });
		setLang('zh');
		draw();
		await wait(60);
		expect([e.observer.lat, bridge.current.place.name]).toEqual([0, 'Q']);
		expect(Math.abs(e.jd - jd)).toBeLessThan(1e-9);
		// 沉浸里的选中不经页面(不出声):换语言后还是它,平面上选过的那个不会冒出来
		bridge.sky = { dayStep(){} };
		act(()=>{ e.select(e.bodyTarget('Mars'), true); });
		setLang('en');
		draw();
		await wait(60);
		expect(e.selected.id).toBe('Mars');
	});
});

describe('换走了留着不拆(见 xr/keep.js)', ()=>{
	const parked = { ok: true, resting: true, drops: 0 }, stay = { ok: ()=>parked.ok, get resting(){ return parked.resting; }, drop: ()=>{ parked.drops += 1; } }, enters = [];
	beforeEach(()=>{ Object.assign(parked, { ok: true, resting: true, drops: 0 }); enters.length = 0; mockEnter.run = (b, o, hold)=>{ b.sky = {}; hold.current = { stay, enter: (x)=>{ enters.push(x); return Promise.resolve('醒了'); } }; return Promise.resolve('live'); }; });

	test('停下时页面回到命盘那一刻那一处、停播、不选;叫醒走同一套,不再从头进', async ()=>{
		await mount(); const b = await enter(), e = b.current.engine, home = e.jd;
		await press('time:+1y'); await press('play:3600'); await act(async ()=>{ b.current.observe({ lat: -33.9, lon: 151.2, name: '悉尼', zone: '+11:00' }); e.select(e.bodyTarget('Moon')); });
		expect(b.current.atHome()).toBe(false); act(()=>{ b.rest(); });
		expect(b.current.atHome()).toBe(true); expect(e.jd).toBeCloseTo(home, 6); expect([e.rate, e.selected, b.current.away, b.current.level, b.note]).toEqual([0, null, null, 0, null]); expect(e.observer.lat).toBeCloseTo(39.9042, 3); expect(surface().time.label()).toBe('2026-12-10 13:31');
		mockEnter.calls[0][1].onEnd(); expect(b.sky).toBeTruthy();      // 停着:桥还认得那片天,页面照旧少重画
		expect(ref.current.kept()).toBe(true); await until(()=>ref.current.isReady());
		await act(async ()=>{ expect(await ref.current.enterXR({ panel: 2 })).toBe('醒了'); }); expect(enters).toHaveLength(1); expect(enters[0].panel).toBe(2); expect(mockEnter.calls).toHaveLength(1);
	});
	test('停着的工夫换了命盘:等页面跟过去、那一刻的星历到手了才说好', async ()=>{
		let hang = null; await mount(); const b = await enter(); act(()=>{ b.rest(); }); expect(ref.current.isReady()).toBe(true);
		ephem = (x)=>new Promise((r)=>{ hang = ()=>r(ephemerisOf(x)); }); draw({ ...P, id: 'b', date: '1990-03-04' });
		expect(ref.current.isReady()).toBe(false); await wait(30); expect(ref.current.isReady()).toBe(false); expect(hang).toBeTruthy(); hang();
		await until(()=>ref.current.isReady()); expect(surface().time.label()).toBe('1990-03-04 13:31');
	});
	test('那一套坏了:先拆,再从头进;真退出、被卸掉、应用说不留了,都拆', async ()=>{
		await mount(); const b = await enter(); parked.ok = false; expect(ref.current.kept()).toBe(false); await enter(); expect(parked.drops).toBe(1); expect(mockEnter.calls).toHaveLength(2); expect(enters).toHaveLength(0);
		parked.resting = false; mockEnter.calls[1][1].onEnd(); expect(b.sky).toBe(null);
		ref.current.dropKept(); ref.current.dropKept(); expect(parked.drops).toBe(2); await enter(); act(()=>{ ReactDOM.unmountComponentAtNode(host); }); expect(parked.drops).toBe(3);
	});
});
