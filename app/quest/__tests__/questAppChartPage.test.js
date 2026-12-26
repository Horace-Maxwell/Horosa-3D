// 人在头显里从头到尾做一遍(真的应用,只把计算引擎与三个画面换成替身):敲生日、敲城市名、起盘、存、从单子里载入、删;
// 途中换模块、换语言、收起面板都不丢;宫制挪一步时间不退回出厂值;算不出来在这一页说清楚。会话从头到尾不断。
import React from 'react';
import ReactDOM from 'react-dom';
import { act } from 'react-dom/test-utils';
import { __resetNewChartSeedsForTest } from '../../utils/newChartSeeds';
import { CHART_PREFS_KEY, chartPrefs } from '../chartPrefs';
import { setLang } from '../questI18n';

const mockAsked = [];
const mockAnswer = { fail: null, code: undefined };
jest.mock('../engine/engineClient', ()=>({
	getEngine: ()=>({ getState: ()=>({ ready: true, stage: 'ready', timings: {} }), subscribe: ()=>()=>{}, start: ()=>{}, release: ()=>{} }),
}));
jest.mock('../engine/routes', ()=>({ ...jest.requireActual('../engine/routes'), lastQuestComputeError: ()=>(mockAnswer.fail ? { message: mockAnswer.fail, code: mockAnswer.code } : null) }));
jest.mock('../../services/astro', ()=>({ fetchChart: (p)=>{ mockAsked.push(p); return Promise.resolve(mockAnswer.fail ? null : { Result: { params: {}, objects: [] } }); } }));
jest.mock('../xr/xrSupport', ()=>({ immersiveSupported: ()=>Promise.resolve(true) }));
jest.mock('../questXrBridge', ()=>({ ...jest.requireActual('../questXrBridge'), launchedAsApp: ()=>true }));

const mockPanes = {};
function mockFakePane(key){
	// eslint-disable-next-line global-require
	const { forwardRef, useImperativeHandle } = require('react');
	const C = forwardRef((props, ref)=>{
		mockPanes[key].props = props;
		useImperativeHandle(ref, ()=>({
			isReady: ()=>true, loadFailed: ()=>false, xrSurface: ()=>mockPanes[key].surface || null,
			enterXR: (opts)=>opts.xr.requestSession('immersive-vr', {}).then((s)=>{ mockPanes[key].opts = opts; opts.panel.bindExit(()=>Promise.resolve(s.end()).then(()=>opts.onEnd())); }),
		}), []);
		return <div className={`fake-${key}`} />;
	});
	return { __esModule: true, default: C, preload: ()=>Promise.resolve() };
}
jest.mock('../panes/PlanetariumPane', ()=>mockFakePane('planetarium'));
jest.mock('../panes/Chart3DPane', ()=>mockFakePane('chart3d'));
jest.mock('../panes/PdSpherePane', ()=>mockFakePane('pdsphere'));

const session = ()=>{
	const s = { ended: 0, renderState: {}, addEventListener(){}, removeEventListener(){}, end: ()=>{ s.ended += 1; return Promise.resolve(); }, updateRenderState(){}, requestReferenceSpace: ()=>Promise.resolve({}), requestAnimationFrame: ()=>1, cancelAnimationFrame(){} };
	return s;
};
const wait = (ms = 0)=>act(async ()=>{ await new Promise((r)=>setTimeout(r, ms)); });
const until = async (ok, what)=>{ for(let i = 0; i < 100 && !ok(); i += 1){ await wait(60); } if(!ok()){ throw new Error(`等不到:${what}`); } };

const HOME = { id: 'home', name: '家', date: '2001-02-03', time: '04:05:00', zone: '+08:00', zoneAuto: true, place: { name: '北京', en: 'Beijing', region: '中国', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 } };
let host, height, live;
const stored = ()=>JSON.parse(localStorage.getItem('horosa.quest.profiles.v1') || '[]');
beforeEach(async ()=>{
	height = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientHeight');
	Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get(){ return 800; } });
	localStorage.clear(); chartPrefs.forget(); __resetNewChartSeedsForTest(); setLang('zh'); mockAsked.length = 0; mockAnswer.fail = null; mockAnswer.code = undefined;
	['planetarium', 'chart3d', 'pdsphere'].forEach((k)=>{ mockPanes[k] = {}; });
	localStorage.setItem('horosa.quest.profiles.v1', JSON.stringify([HOME]));
	localStorage.setItem('horosa.quest.session.v1', JSON.stringify({ profileId: 'home', module: 'chart3d' }));
	live = session();
	Object.defineProperty(navigator, 'xr', { value: { requestSession: jest.fn(()=>Promise.resolve(live)), isSessionSupported: ()=>Promise.resolve(true) }, configurable: true });
	host = document.createElement('div'); document.body.appendChild(host);
	const QuestApp = require('../QuestApp').default;      // eslint-disable-line global-require
	await act(async ()=>{ ReactDOM.render(<QuestApp />, host); });
	await until(()=>mockPanes.chart3d.opts, '进天球');
	await wait();
});
afterEach(()=>{
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	host.remove(); delete navigator.xr; setLang('en');
	if(height){ Object.defineProperty(HTMLElement.prototype, 'clientHeight', height); }
});

const panel = (key = 'chart3d')=>mockPanes[key].opts.panel;
const flat = (rows)=>[].concat(...rows.map((r)=>(r.keys ? [].concat(...r.keys) : (r.split ? [].concat(...r.split.map(flat)) : r.items || []))));
const chart = (key)=>panel(key).getState('chart').chart.rows;
const ids = (key)=>flat(chart(key)).map((b)=>b.id);
// 只点得着面板上真有的键
const tap = async (id, key)=>{ expect(ids(key)).toContain(id); await act(async ()=>{ panel(key).act(id); }); };
const type = async (text, key)=>{ for(const c of text){ await tap(/\d/.test(c) ? `chart:n:${c}` : `chart:k:${c === ' ' ? 'space' : c}`, key); } };
// 这一页写着的全部字:说明、名字那两行,和按钮上的(时间、地点、时区都写在格子上)
const words = (key)=>chart(key).flatMap((r)=>[r.display, ...(r.status ? [r.status.big, r.status.sub] : []), ...flat([r]).flatMap((b)=>[b.label, b.sub])]).filter(Boolean);

test('敲生日、敲城市名、起盘、保存、换到别的盘、从单子里载入、删除;会话不断', async ()=>{
	expect(words()).toEqual(expect.arrayContaining(['家', '2001-02-03 04:05', '北京', '这一盘存着']));
	await tap('chart:new'); await type('199007040905');
	await tap('chart:place'); await type('new york');
	await until(()=>ids().some((x)=>x.startsWith('chart:hit:40.')), '找到纽约');
	const hit = flat(chart()).find((b)=>b.id.startsWith('chart:hit:40.'));
	expect([hit.label, hit.sub]).toEqual(['纽约', '美国']);
	await tap(hit.id);
	expect(words()).toEqual(expect.arrayContaining(['1990-07-04 纽约', '1990-07-04 09:05', '纽约', 'UTC-04:00']));
	expect(mockPanes.chart3d.props.desk ? mockPanes.chart3d.props.desk.profile.id : 'home').toBe('home');      // 还没起盘:正在看的不动
	const before = mockAsked.length;
	await tap('chart:cast'); await wait();
	expect(mockAsked).toHaveLength(before + 1);
	expect(mockAsked[before]).toEqual(expect.objectContaining({ date: '1990/07/04', time: '09:05:00', zone: '-04:00', gpsLat: 40.7128 }));
	expect(stored().map((p)=>p.id)).toEqual(['home']);      // 起盘不等于保存
	expect(words()).toContain('起好了。想留着就存下来');
	await tap('chart:save'); await wait();
	expect(mockAsked).toHaveLength(before + 1);      // 日期地点没变:不重算
	expect(stored()[0]).toEqual(expect.objectContaining({ name: '1990-07-04 纽约', date: '1990-07-04', time: '09:05:00', zone: '-04:00', zoneAuto: true, place: expect.objectContaining({ name: '纽约', en: 'New York' }) }));
	expect(Object.keys(stored()[0].place).sort()).toEqual(['en', 'gpsLat', 'gpsLon', 'lat', 'lon', 'name', 'region']);
	const made = stored()[0].id;
	await tap('chart:saved'); await tap('chart:load:home'); await wait();
	expect(mockAsked[mockAsked.length - 1]).toEqual(expect.objectContaining({ date: '2001/02/03' })); expect(words()).toContain('家');
	await tap('chart:saved'); await tap(`chart:load:${made}`); await wait();
	expect(mockAsked[mockAsked.length - 1]).toEqual(expect.objectContaining({ date: '1990/07/04', zone: '-04:00' }));
	await tap('chart:saved'); await tap(`chart:drop:${made}`);
	expect(stored()).toHaveLength(2);
	await tap(`chart:drop:${made}`);
	expect(stored().map((p)=>p.id)).toEqual(['home']); expect(ids()).not.toContain(`chart:load:${made}`);
	await tap('chart:back'); expect(words()).toContain('这一盘还没保存');      // 正看着的那一盘还在,只是不在单子里了
	expect(live.ended).toBe(0); expect(navigator.xr.requestSession).toHaveBeenCalledTimes(1);
});
test('在 3D 页里敲了排不了的年代:不动、说一声;引擎内部的错换成人话', async ()=>{
	const t = mockPanes.chart3d.props.fields.date.value, far = t.clone();
	far.year = 3500;
	await act(async ()=>{ mockPanes.chart3d.props.onChange({ tm: far }); });
	await wait(30);
	expect(document.body.textContent).toContain('头显版可看 1200–2999 年');
	expect(mockAsked.every((p)=>p.date === '2001/02/03')).toBe(true);
	expect(words()).toContain('2001-02-03 04:05');
	mockAnswer.fail = 'param error';
	const next = t.clone(); next.year = 2002;
	await act(async ()=>{ mockPanes.chart3d.props.onChange({ tm: next }); });
	await wait(30);
	expect(document.body.textContent).toContain('这个日期或地点算不了');
	expect(document.body.textContent).not.toContain('param error');
});
test('改到一半换语言:敲过的都在;换模块:改过的生日还在、小页收起(关于也收起),在新模块里接着起盘', async ()=>{
	await tap('chart:when'); await type('1988'); await tap('chart:place'); await type('lon');
	act(()=>{ setLang('en'); }); await wait(300);
	expect(words()).toContain('lon_');
	await until(()=>ids().some((x)=>x.startsWith('chart:hit:51.')), '找到伦敦');
	expect(flat(chart()).find((b)=>b.id.startsWith('chart:hit:51.')).label).toBe('London');
	await act(async ()=>{ panel().act('about:open'); }); expect(panel().getState('more').about.rows).toBeTruthy();
	await act(async ()=>{ panel().act('module:pdsphere'); });
	await until(()=>mockPanes.pdsphere.opts, '换到主限法天球');
	expect(words('pdsphere')).toContain('1988-02-03 04:05'); expect(ids('pdsphere')).toEqual(expect.arrayContaining(['chart:undo', 'chart:cast'])); expect(panel('pdsphere').getState('more').about.rows).toBeNull();
	await tap('chart:place', 'pdsphere'); await type('lon', 'pdsphere'); await until(()=>ids('pdsphere').some((x)=>x.startsWith('chart:hit:51.')), '再找到伦敦');
	// 菜单收起久了回首页:也是这样收(见 panelController)
	act(()=>{ panel('pdsphere').fresh(); }); expect(words('pdsphere')).toContain('1988-02-03 04:05'); await tap('chart:place', 'pdsphere'); await type('lon', 'pdsphere'); await until(()=>ids('pdsphere').some((x)=>x.startsWith('chart:hit:51.')), '再找到伦敦');
	await tap(ids('pdsphere').find((x)=>x.startsWith('chart:hit:51.')), 'pdsphere');
	expect(words('pdsphere')).toEqual(expect.arrayContaining(['1988-02-03 04:05', 'London', 'UTC+00:00']));
	await tap('chart:cast', 'pdsphere'); await wait();
	expect(mockAsked[mockAsked.length - 1]).toEqual(expect.objectContaining({ date: '1988/02/03', zone: '+00:00' }));
	expect(live.ended).toBe(0);
});
test('宫制与黄道选了当场重算;挪一步时间、换一盘、重开应用都不退回出厂值', async ()=>{
	const last = ()=>mockAsked[mockAsked.length - 1];
	expect(last().hsys).toBe(1);
	await tap('chart:houses'); await tap('chart:house:3'); await wait(); expect(last().hsys).toBe(3);
	expect(flat(chart()).find((b)=>b.id === 'chart:house:3').active).toBe(true);
	await tap('chart:back'); await tap('chart:zodiac'); await tap('chart:zcat:1'); await tap('chart:z:sidereal:raman'); await wait();
	expect(last()).toEqual(expect.objectContaining({ hsys: 3, zodiacal: 1, siderealAyanamsa: 'raman' }));
	await act(async ()=>{ panel().act('time:+1h'); }); await wait();
	expect(last()).toEqual(expect.objectContaining({ time: '05:05:00', hsys: 3, zodiacal: 1, siderealAyanamsa: 'raman' }));
	await tap('chart:back'); await tap('chart:saved'); await tap('chart:load:home'); await wait();
	expect(last()).toEqual(expect.objectContaining({ time: '04:05:00', hsys: 3, siderealAyanamsa: 'raman' }));
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	const QuestApp = require('../QuestApp').default, n = mockAsked.length;      // eslint-disable-line global-require
	await act(async ()=>{ ReactDOM.render(<QuestApp />, host); });
	await until(()=>mockAsked.length > n, '重开后算盘');
	expect(last()).toEqual(expect.objectContaining({ hsys: 3, siderealAyanamsa: 'raman' }));
});
test('「样子」页改的容许度:挪时间、换一盘、重开应用都还在;回到默认也记着;存着的盘里不写它', async ()=>{
	const last = ()=>{ const { orbs, orbScale } = mockAsked[mockAsked.length - 1]; return [orbs, orbScale]; }, send = async (v)=>{ await act(async ()=>{ mockPanes.chart3d.props.onChange(v); }); await wait(); };
	const reopen = async ()=>{
		act(()=>{ ReactDOM.unmountComponentAtNode(host); }); chartPrefs.forget();      // 真的重开时内存里的那份也没了
		const QuestApp = require('../QuestApp').default, n = mockAsked.length;      // eslint-disable-line global-require
		await act(async ()=>{ ReactDOM.render(<QuestApp />, host); });
		await until(()=>mockAsked.length > n, '重开后算盘');
	};
	expect(last()).toEqual([undefined, undefined]);
	await send({ orbs: { Sun: 5 }, orbScale: 2 }); expect(last()).toEqual([{ Sun: 5 }, 2]);
	await act(async ()=>{ panel().act('time:+1h'); }); await wait(); expect(last()).toEqual([{ Sun: 5 }, 2]);
	await tap('chart:save'); await wait(); expect(stored()[0]).toEqual(expect.objectContaining({ id: 'home', time: '05:05:00' })); expect(stored()[0]).not.toHaveProperty('orbs');
	await tap('chart:saved'); await tap('chart:load:home'); await wait(); expect(last()).toEqual([{ Sun: 5 }, 2]);
	await reopen(); expect(last()).toEqual([{ Sun: 5 }, 2]);
	await send({ hsys: 3 }); expect(last()).toEqual([{ Sun: 5 }, 2]); await send({ orbs: { Sun: 5 }, orbScale: null }); expect(last()).toEqual([{ Sun: 5 }, undefined]);
	await reopen(); expect(last()).toEqual([{ Sun: 5 }, undefined]);
	await send({ orbs: null, orbScale: null }); expect(last()).toEqual([undefined, undefined]);
	await reopen(); expect(last()).toEqual([undefined, undefined]);
	localStorage.setItem(CHART_PREFS_KEY, '{"orbs":{"Sun":"x","Moon":3},"orbScale":"大"}'); await reopen(); expect(last()).toEqual([{ Moon: 3 }, undefined]);
});
test('算不出来:在这一页说清楚,改了再起就好;存不进去也说', async ()=>{
	mockAnswer.fail = '星历缺这一段';
	await tap('chart:when'); await type('1300'); await tap('chart:back'); await tap('chart:cast'); await wait();
	expect(words()).toContain('没能算出来:星历缺这一段');
	mockAnswer.fail = null;
	await tap('chart:cast'); await wait();
	expect(words()).toContain('起好了。想留着就存下来');
	const set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(()=>{ throw new Error('QuotaExceededError'); });
	await tap('chart:save-new'); await wait();
	expect(words()).toContain('没能存下来'); expect(stored().map((p)=>[p.id, p.date])).toEqual([['home', '2001-02-03']]);
	set.mockRestore();
});
test('挪过时刻再改名:存着的生日不动,正看着的停在挪到的那一刻;要改存着的,得点「覆盖原来的」', async ()=>{
	const born = ()=>stored().map((p)=>[p.id, p.name, p.date, p.time, p.zone]);
	for(let i = 0; i < 3; i += 1){ await act(async ()=>{ panel().act('time:-1y'); }); }
	expect(born()).toEqual([['home', '家', '2001-02-03', '04:05:00', '+08:00']]);
	const n = mockAsked.length;
	await tap('chart:rename'); await tap('chart:k:a'); await tap('chart:name-ok'); await wait();
	expect(born()).toEqual([['home', '家a', '2001-02-03', '04:05:00', '+08:00']]);
	expect(mockAsked).toHaveLength(n);
	expect(words()).toEqual(expect.arrayContaining(['家a', '1998-02-03 04:05']));      // 画面、面板都还在挪到的那一刻
	expect(mockPanes.chart3d.props.fields.date.value.format('YYYY-MM-DD')).toBe('1998-02-03');
	expect(ids()).toEqual(expect.arrayContaining(['chart:save-new', 'chart:save']));
	await tap('chart:save'); await wait();
	expect(born()).toEqual([['home', '家a', '1998-02-03', '04:05:00', '+08:00']]);
});
test('自动起名的盘挪了时刻:名字跟着换,存进去、换语言都对', async ()=>{
	await tap('chart:new'); await type('199007040905'); await tap('chart:back'); await tap('chart:cast'); await wait();
	await act(async ()=>{ panel().act('time:+1y'); }); await wait();
	expect(words()).toEqual(expect.arrayContaining(['1991-07-04 北京']));
	act(()=>{ setLang('en'); }); expect(words()).toContain('1991-07-04 Beijing'); act(()=>{ setLang('zh'); });
	await tap('chart:save'); await wait();
	expect([stored()[0].name, stored()[0].date]).toEqual(['1991-07-04 北京', '1991-07-04']);
});
test('点了「此刻」紧接着载入一盘:迟到的「此刻」不把它换掉;只点「此刻」照常换', async ()=>{
	localStorage.removeItem('horosa.quest.home.v1');
	await tap('chart:saved');
	await act(async ()=>{ panel().act('now'); panel().act('chart:load:home'); }); await wait(1500);
	expect(words()).toEqual(expect.arrayContaining(['家', '2001-02-03 04:05']));
	await act(async ()=>{ panel().act('now'); }); await wait(1500);
	expect(words()).toContain('此刻');
});
test('存储写不进:选过的宫制、黄道、容许度挪时刻、换盘都接着用', async ()=>{
	const last = ()=>mockAsked[mockAsked.length - 1], set = jest.spyOn(Storage.prototype, 'setItem').mockImplementation(()=>{ throw new Error('QuotaExceededError'); });
	await tap('chart:houses'); await tap('chart:house:3'); await tap('chart:back'); await tap('chart:zodiac'); await tap('chart:zcat:1'); await tap('chart:z:sidereal:raman'); await wait();
	await act(async ()=>{ mockPanes.chart3d.props.onChange({ orbs: { Moon: 3 }, orbScale: 0.5 }); });
	await act(async ()=>{ panel().act('time:+1h'); }); await wait();
	expect(last()).toEqual(expect.objectContaining({ time: '05:05:00', hsys: 3, zodiacal: 1, siderealAyanamsa: 'raman', orbs: { Moon: 3 }, orbScale: 0.5 }));
	await tap('chart:back'); await tap('chart:saved'); await tap('chart:load:home'); await wait();
	expect(last()).toEqual(expect.objectContaining({ time: '04:05:00', hsys: 3, zodiacal: 1, siderealAyanamsa: 'raman', orbs: { Moon: 3 }, orbScale: 0.5 }));
	set.mockRestore();
});
test('计算引擎自己出了事:用现在的界面语言说人话,换语言跟着换', async ()=>{
	mockAnswer.fail = 'Uncaught RuntimeError: memory access out of bounds'; mockAnswer.code = 'engine.crashed';
	await tap('chart:cast'); await wait();
	expect(words()).toContain('没能算出来:计算引擎停了,过一会儿再试');
	act(()=>{ setLang('en'); });
	expect(words()).toContain('Couldn’t calculate: The calculation engine stopped. Try again in a moment.');
});
test('精确到秒、手写经纬度:排盘服务收到的就是写的那些;存了再开还是', async ()=>{
	await tap('chart:new'); await type('19900704090507'); await tap('chart:place'); await tap('chart:coords');
	await type('335215112'); await tap('chart:f:lonm'); await type('30'); await tap('chart:half:s');
	expect(words()).toContain('33°52′S 151°30′E');
	await tap('chart:f:lon'); await type('151'); await type('12'); await tap('chart:coords-ok');
	expect(words()).toEqual(expect.arrayContaining(['1990-07-04 09:05:07', '33°52′S 151°12′E', 'UTC+10:00']));
	await tap('chart:cast'); await wait();
	expect(mockAsked[mockAsked.length - 1]).toEqual(expect.objectContaining({ date: '1990/07/04', time: '09:05:07', zone: '+10:00', lat: '33s52', lon: '151e12', gpsLat: -33.866667, gpsLon: 151.2 }));
	await tap('chart:save'); await wait();
	expect(stored()[0]).toEqual(expect.objectContaining({ time: '09:05:07', place: expect.objectContaining({ name: '', lat: '33s52', lon: '151e12' }) }));
	await tap('chart:saved'); await tap('chart:load:home'); await tap('chart:saved'); await tap(`chart:load:${stored()[0].id}`); await wait();
	expect(words()).toEqual(expect.arrayContaining(['1990-07-04 09:05:07', '33°52′S 151°12′E']));
});
// 桌面版 3D 页自己的「选地点」「改时间」(平面上点的),交给应用的就是它们拼出来的那一份
test('在平面 3D 页里选地点、改日期:新盘还没算好也不把上一盘的生日写进来;边境上的城市用自己国家的时区,亲手写的时区不动', async ()=>{
	/* eslint-disable global-require */
	const Main = require('../../components/astro3d/AstroChartMain3D').default, { followZoneForNewDate } = require('../../components/comp/SpaceTimePanel'), { searchPlaces, noteSpot } = require('../questProfile');
	/* eslint-enable global-require */
	const last = ()=>mockAsked[mockAsked.length - 1], props = ()=>mockPanes.chart3d.props, old = { params: { birth: '1990-03-13 12:30:00', zone: '+08:00' } };
	const pickPlace = async (rec)=>{ await act(async ()=>{ Main.prototype.changeGeo.call({ props: { value: old, fields: props().fields, onChange: props().onChange } }, rec); }); await wait(); };
	const setDay = async (year, month)=>{ const t = props().fields.date.value.clone(); t.year = year; t.month = month; const v = followZoneForNewDate(props().fields, { time: t, ad: 1 }); await act(async ()=>{ props().onChange({ tm: v.time, ad: v.ad, zone: v.time.zone }); }); await wait(); };
	const c = (await searchPlaces('Ushuaia', { date: '2001-02-03' })).find((x)=>x.region === 'AR'), rec = { lat: c.gpsLat, lng: c.gpsLon, gpsLat: c.gpsLat, gpsLng: c.gpsLon, name: 'Ushuaia' };
	noteSpot(c);      // 选地点那个小窗选中时记的
	await pickPlace(rec);
	expect(last()).toEqual(expect.objectContaining({ date: '2001/02/03', time: '04:05:00', zone: '-03:00', gpsLat: c.gpsLat }));
	await setDay(2001, 6); expect(last()).toEqual(expect.objectContaining({ date: '2001/06/03', zone: '-03:00' }));      // 对岸智利这时是 −04:00
	await setDay(1990, 1); expect(last()).toEqual(expect.objectContaining({ date: '1990/01/03', zone: '-02:00' }));      // 阿根廷那年的夏令时
	await tap('chart:save'); await wait(); expect(stored()[0]).toEqual(expect.objectContaining({ date: '1990-01-03', time: '04:05:00', zone: '-02:00', place: expect.objectContaining({ name: 'Ushuaia', region: 'AR' }) }));
	await pickPlace({ ...rec, zone: '-04:00' }); expect(last().zone).toBe('-04:00');
	await setDay(2001, 6); expect(last()).toEqual(expect.objectContaining({ date: '2001/06/03', zone: '-04:00' }));
	// 不在边境上的照旧跟着夏令时
	await pickPlace({ lat: 40.7128, lng: -74.006, gpsLat: 40.7128, gpsLng: -74.006, name: 'New York' }); expect(last().zone).toBe('-04:00');
	await setDay(2001, 1); expect(last().zone).toBe('-05:00');
});
test('南半球星座:选了当场重算;挪时刻、存、换盘再回来都还在;换到北半球就没有了', async ()=>{
	const last = ()=>mockAsked[mockAsked.length - 1], base = { ...HOME, id: 'sue', name: '小苏', zone: '+11:00', place: { name: '悉尼', en: 'Sydney', region: '澳大利亚', lat: '33s52', lon: '151e12', gpsLat: -33.8688, gpsLon: 151.2093 } };
	expect(ids()).not.toContain('chart:south');
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	localStorage.setItem('horosa.quest.profiles.v1', JSON.stringify([HOME, base]));
	const App = require('../QuestApp').default;      // eslint-disable-line global-require
	mockPanes.chart3d.opts = null;
	await act(async ()=>{ ReactDOM.render(<App />, host); });
	await until(()=>mockPanes.chart3d.opts, '进天球'); await wait();
	await tap('chart:saved'); await tap('chart:load:sue'); await wait();
	expect(last().southchart).toBeFalsy();
	await tap('chart:south'); await tap('chart:s:1'); await wait();
	expect(last().southchart).toBe(1); expect(last().gpsLat).toBe(-33.8688);
	expect(flat(chart()).filter((b)=>/^chart:s:/.test(b.id)).map((b)=>!!b.active)).toEqual([false, true]);
	await tap('chart:back'); expect(flat(chart()).find((b)=>b.id === 'chart:south').label).toBe('涵义星座');
	await act(async ()=>{ panel().act('time:+1h'); }); await wait(); expect(last()).toEqual(expect.objectContaining({ time: '05:05:00', southchart: 1 }));
	await tap('chart:save'); await wait(); expect(stored()[0]).toEqual(expect.objectContaining({ id: 'sue', southchart: 1 }));
	await tap('chart:saved'); await tap('chart:load:home'); await wait(); expect(last().southchart).toBeFalsy();
	await tap('chart:saved'); await tap('chart:load:sue'); await wait(); expect(last().southchart).toBe(1);
	await act(async ()=>{ panel().act('profile:home'); }); await wait(); await act(async ()=>{ panel().act('profile:sue'); }); await wait(); expect(last().southchart).toBe(1);
	await tap('chart:place'); await tap(`chart:hit:${HOME.place.gpsLat},${HOME.place.gpsLon}`); expect(ids()).not.toContain('chart:south');
	await tap('chart:cast'); await wait(); expect(last().southchart).toBeFalsy(); expect(last().gpsLat).toBe(39.9042);
	// 重开应用:照存着的那份
	await tap('chart:saved'); await tap('chart:load:sue'); await wait();
	act(()=>{ ReactDOM.unmountComponentAtNode(host); });
	const n = mockAsked.length;
	await act(async ()=>{ ReactDOM.render(<App />, host); });
	await until(()=>mockAsked.length > n, '重开后算盘');
	expect(last().southchart).toBe(1);
});
test('人在天文馆里起 3D 星盘:起的是那片天,会话不断;新盘没存、没名字,原来那盘还在', async ()=>{
	await act(async ()=>{ panel().act('module:planetarium'); });
	await until(()=>mockPanes.planetarium.opts, '换到天文馆'); await wait();
	const { fieldsAtMoment } = require('../stubs/skyMoment');      // eslint-disable-line global-require
	const { fields } = mockPanes.planetarium.props, t = fields.time.value.clone();
	t.addDate(3);
	mockPanes.planetarium.surface = { cast: ()=>fieldsAtMoment(fields, { time: t, lat: 51.4779, lon: 0, place: '格林尼治' }) };
	mockPanes.chart3d.opts = null;
	const n = mockAsked.length;
	await act(async ()=>{ panel('planetarium').act('cast:chart3d'); });
	await until(()=>mockPanes.chart3d.opts, '进 3D 星盘');
	expect(mockAsked.slice(n)).toEqual([expect.objectContaining({ date: '2001/02/06', time: '04:05:00', gpsLat: 51.4779 })]);      // 只算一回
	expect(mockPanes.chart3d.props.fields.gpsLat.value).toBe(51.4779);
	expect(words()).toEqual(expect.arrayContaining(['2001-02-06 04:05', '格林尼治', '这一盘还没保存']));
	expect(stored().map((p)=>p.id)).toEqual(['home']); expect(live.ended).toBe(0); expect(navigator.xr.requestSession).toHaveBeenCalledTimes(1);
});
