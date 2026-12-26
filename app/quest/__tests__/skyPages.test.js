// 天文馆面板上的小页(拨到某一刻、选地点、天空读数)与「时间」页最下面一排,还有天空自己要说的几句话。
// 天空是真的(星表、星历、天象),小页本身见 momentPage;这里核对几边接得上:从按钮的编号到天空真的去了那一刻、那一地。
import * as THREE from 'three';
import { phaseName, skyState } from '../../components/planetarium/sky/tonight';
import { timeAt } from '../../components/planetarium/sky/observer';
import { clockTime } from '../clockTime';
import { L, setLang } from '../questI18n';
import { TIME_STEPS } from '../questProfile';
import { layerGroups, magItems, playItems, presetItems } from '../panes/skyPanel';
import { createSkyPages, readings } from '../xr/skyPages';
import { createNotices } from '../xr/skyNotice';
import { layoutPanel } from '../xr/xrPanel';
import { cuts, faults } from './helpers/panelInk';
import { loadCatalog, skyWorld } from './helpers/skyWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});
const HAN = /[㐀-鿿]/;
let cat;
beforeAll(async ()=>{ cat = await loadCatalog(); });
beforeEach(()=>{ localStorage.clear(); setLang('zh'); });
afterAll(()=>setLang('en'));

function setup({ place = { name: '北京', en: 'Beijing', gpsLat: 39.9, gpsLon: 116.4 }, sky: skyOpts = {}, moment } = {}){
	const w = skyWorld(THREE, cat, { place: { lat: place.gpsLat, lon: place.gpsLon, height: 0 }, ...skyOpts }), { page, engine, sky } = w;
	sky.stage.drawnStars = 5123;
	Object.assign(engine, { state: 'ready', retry: jest.fn(()=>{ engine.state = 'loading'; }) });
	let spot = place;
	Object.assign(page, {
		placeOf: ()=>spot, goPlace: jest.fn((p)=>{ spot = p; return true; }),
		goWhen: jest.fn(({ date, time, zone })=>{ if(date > '2999-12-31' || date < '1200-01-02'){ return false; } engine.jd = clockTime(`${date} ${time}`, zone).jdn; page.base = timeAt(engine.jd, clockTime(`${date} ${time}`, zone)); return true; }),
	});
	const rig = { sky, open: true, note: '', said: [], panelOpen: ()=>rig.open, banner: ()=>rig.note, say: (t)=>{ rig.note = t || ''; rig.said.push(t); }, deepActive: ()=>false, stopTour: jest.fn(), comeBack: jest.fn(), sound: jest.fn() };
	const notices = createNotices(rig), subs = createSkyPages(rig, { moment: moment === undefined ? fakeMoment() : moment, notices });
	return { ...w, rig, notices, subs };
}
// 照约定的接口:办完自己收起
function fakeMoment(){
	const m = {
		view: null, seen: null,
		open: jest.fn((kind, env)=>{ m.view = kind; m.seen = env; }), close: jest.fn(()=>{ m.view = null; }),
		rows: jest.fn((env)=>[{ text: [`${m.view} ${env.date} ${env.time} ${env.zone}`], size: 36 }, { label: '', display: '', small: true, alignRight: true, items: [] }]),
		act: jest.fn((key, env)=>{ if(key === 'back'){ m.view = null; }else if(key === 'zone'){ m.view = 'zone'; }else if(key.startsWith('go:')){ m.view = null; env.goWhen({ date: key.slice(3), time: '01:02:03', zone: '+08:00' }); }else if(key === 'hit'){ m.view = null; env.goPlace({ name: '悉尼', en: 'Sydney', gpsLat: -33.9, gpsLon: 151.2, zone: '+11:00' }); } }),
	};
	return m;
}
const timePage = (subs, more = {})=>({ module: 'planetarium', tab: 'time', time: { current: '2026-12-22 20:00', own: true, steps: TIME_STEPS.map((s)=>({ id: s.id, label: s.label })), home: { id: 'time:home', label: 'Chart time' } }, play: playItems(0), profiles: [1, 2, 3, 4].map((i)=>({ id: `profile:${i}`, label: '一个比较长的命盘名字' })), ...subs.cards(), sky: subs.sky(), ...more });
const fits = (lay)=>expect(faults(lay).concat(cuts(lay))).toEqual([]);
const idsOf = (list)=>list.map((x)=>x.id);

describe('「时间」页最下面三张卡片、「更多」页上起盘的两张', ()=>{
	test.each(['zh', 'en'])('%s:都在、字写得下、整页不出板;没取到星空时大字旁边是「再试一次」,也不给起盘', (lang)=>{
		setLang(lang);
		const w = setup();
		const { retry, timeCards, casts } = w.subs.cards();
		expect([retry, idsOf(timeCards), idsOf(casts)]).toEqual([null, ['sky-at:when', 'tab:view', 'sky-read'], ['cast:chart3d', 'cast:pdsphere']]);
		[...timeCards, ...casts, ...w.subs.placeItem()].forEach((x)=>expect(HAN.test(x.label + x.sub)).toBe(lang === 'zh'));
		['home', 'time', 'more'].forEach((tab)=>fits(layoutPanel(timePage(w.subs, { tab }))));
		w.rig.open = false;
		w.engine.state = 'failed'; w.engine.retry = jest.fn();
		for(let i = 0; i < 400; i += 1){ w.notices.step(1 / 72); }
		expect([w.subs.cards().retry.id, w.subs.cards().casts]).toEqual(['sky-retry', []]);
		['home', 'time', 'more'].forEach((tab)=>{ const lay = layoutPanel(timePage(w.subs, { tab })); fits(lay); expect(idsOf(lay.buttons).includes('sky-retry')).toBe(tab !== 'more'); });
	});
	test('起盘那两颗不归天文馆自己管,交给应用', ()=>{
		const { subs } = setup();
		expect(['cast:chart3d', 'cast:pdsphere'].some((id)=>subs.owns(id))).toBe(false);
		['sky-at:when', 'sky-at:n:3', 'sky-read', 'sky-read:back', 'sky-retry'].forEach((id)=>expect(subs.owns(id)).toBe(true));
		expect(subs.owns('sky-ready')).toBe(false);
	});
});

describe('拨到某一刻、选地点', ()=>{
	test('「拨到某一刻」占住「时间」页:交给它的是正看着的钟面、时区与地点;拨过去就收起,天空到了那一刻', ()=>{
		const m = fakeMoment(), w = setup({ moment: m, sky: { at: '2026-12-21 21:30:00' } });
		expect(w.subs.over('time')).toBeNull();
		w.subs.act('sky-at:when');
		expect(m.seen).toMatchObject({ date: '2026-12-21', time: '21:30:00', zone: '+08:00', place: { name: '北京', en: 'Beijing', gpsLat: 39.9, gpsLon: 116.4 } });
		expect(m.seen.now).toBeGreaterThan(1.7e12);
		expect(Array.isArray(m.seen.profiles)).toBe(true);
		expect(w.subs.over('time').time[0].text[0]).toBe('when 2026-12-21 21:30:00 +08:00');
		expect(w.subs.over('view')).toBeNull();      // 只占自己那一页
		w.subs.over('time');
		w.subs.act('sky-at:zone');
		expect(m.view).toBe('zone');
		w.subs.act('sky-at:go:2026-12-22');
		expect(w.page.goWhen).toHaveBeenCalledWith({ date: '2026-12-22', time: '01:02:03', zone: '+08:00' });
		expect(timeAt(w.engine.jd, w.page.base).format('YYYY-MM-DD HH:mm:ss')).toBe('2026-12-22 01:02:03');
		expect([w.subs.over('time'), w.subs.open]).toEqual([null, null]);
		expect(w.rig.stopTour).toHaveBeenCalled(); expect(w.rig.comeBack).toHaveBeenCalled();
	});
	test('出了可看的年代:天空不动,小页不收起,说明那一行写着可看哪些年', ()=>{
		const m = fakeMoment(), w = setup({ moment: m }), jd = w.engine.jd;
		w.subs.over('time'); w.subs.act('sky-at:when'); w.subs.over('time');
		w.subs.act('sky-at:go:3000-01-01');
		expect(w.engine.jd).toBe(jd);
		const rows = w.subs.over('time').time;
		expect(rows[rows.length - 1]).toMatchObject({ bad: true, small: true });
		expect(rows[rows.length - 1].display).toContain('1200–2999');
		w.subs.act('sky-at:zone');      // 接着点别的:那句话收起
		expect(w.subs.over('time').time.pop().display).toBe('');
	});
	test('「选地点」占住「视角」页;正开着它时去「时间」页点「拨到某一刻」,换成那一张', ()=>{
		const m = fakeMoment(), w = setup({ moment: m });
		w.subs.over('view');
		w.subs.act('sky-at:place');
		expect(Object.keys(w.subs.over('view'))).toEqual(['view']);
		expect(w.subs.over('time')).toBeNull();
		w.subs.act('sky-at:when');
		expect([m.view, w.subs.over('time') !== null, w.subs.over('view')]).toEqual(['when', true, null]);
		w.subs.over('view');
		w.subs.act('sky-at:place'); w.subs.over('view');
		w.subs.act('sky-at:hit');
		expect(w.page.goPlace).toHaveBeenCalledWith({ name: '悉尼', en: 'Sydney', gpsLat: -33.9, gpsLon: 151.2, zone: '+11:00' });
		expect(w.subs.over('view')).toBeNull();
	});
	test('「观测地」那一排最后一颗:人在自己选的地方时写着那里的名字、亮着;前面几颗亮着就还是「别的地方」', ()=>{
		const w = setup();
		expect(w.subs.placeItem()).toMatchObject([{ id: 'sky-at:place', label: '别的地方' }]);
		w.page.goPlace({ name: '悉尼', en: 'Sydney', gpsLat: -33.9, gpsLon: 151.2 });
		expect(w.subs.placeItem(false)).toMatchObject([{ id: 'sky-at:place', label: '别的地方' }]);
		expect(w.subs.placeItem(true)).toMatchObject([{ id: 'sky-at:place', label: '悉尼', active: true }]);
		setLang('en');
		expect(w.subs.placeItem(true)[0].label).toBe('Sydney');
		w.page.goPlace({ name: '', en: '', gpsLat: -1, gpsLon: 1 });
		expect(w.subs.placeItem(true)[0].label).toBe('Chosen place');
	});
	test('板收一下:小页还开着(敲到一半的数字不丢);菜单回了首页、沉浸结束才收起', ()=>{
		const m = fakeMoment(), w = setup({ moment: m });
		w.subs.over('time'); w.subs.act('sky-at:when');
		w.rig.open = false; w.subs.over('time');
		expect([w.subs.open, m.view]).toEqual(['when', 'when']);
		w.subs.drop();
		expect([w.subs.open, m.view, m.close.mock.calls.length > 0]).toEqual([null, null, true]);
		w.subs.act('sky-read'); w.subs.drop();
		expect(w.subs.open).toBeNull();
	});
});

describe('天空读数', ()=>{
	test('桌面版左上角那几行都在,数与它同一个算法', ()=>{
		const w = setup({ sky: { at: '2026-12-21 21:00:00' } }), s = w.sky.scn, of = Object.fromEntries(readings(w.sky));
		expect(Object.keys(of)).toEqual(['天色', '太阳高度', '月相', '月龄', '儒略日', '本地恒星时', '黄赤交角', '画出的恒星']);
		expect(of['天色']).toBe(skyState(s.sunAlt)); expect(of['天色']).toBe('夜');
		expect(of['月相']).toBe(phaseName(s.moonAge));
		expect(of['儒略日']).toBe('2461396.042');
		expect(of['本地恒星时']).toMatch(/^\d\dh \d\dm \d\ds$/);
		expect(of['黄赤交角']).toMatch(/^23°26′\d\d″$/);
		expect(of['太阳高度']).toMatch(/^−\d+°\d\d′$/);
		expect(of['画出的恒星']).toBe('5,123');
		w.engine.layers = { ...w.engine.layers, stars: false };
		expect(readings(w.sky)).toHaveLength(7);      // 关着恒星:不写画了几颗
		w.engine.scene = null;
		expect(readings(w.sky)).toEqual([]);
	});
	test.each(['zh', 'en'])('%s:排得下、写得全;南半球西经写 S、W;没有名字的地点也说得出', (lang)=>{
		setLang(lang);
		[{ name: '里约热内卢', en: 'Rio de Janeiro', gpsLat: -22.9068, gpsLon: -43.1729 }, { name: '', en: '', gpsLat: 78.2, gpsLon: 15.6 }].forEach((place, i)=>{
			['2026-12-21 21:00:00', '2026-12-21 17:10:00', '2026-12-22 12:00:00', '2026-12-23 07:20:00'].forEach((at)=>{
				const w = setup({ place, sky: { at } });
				w.subs.act('sky-read');
				const over = w.subs.over('time'), lay = layoutPanel(timePage(w.subs, { over }));
				fits(lay);
				const text = lay.labels.map((l)=>l.text).join('\n');
				expect(text).toContain(i ? 'N 78°12′  E 15°36′' : 'S 22°54′  W 43°10′');
				expect(text).toContain(`${at} · UTC+08:00`);
				expect(text).toContain(i ? { zh: '未命名地点', en: 'Unnamed place' }[lang] : place[lang === 'zh' ? 'name' : 'en']);
				if(lang === 'en'){ expect(text).not.toMatch(HAN); }
				expect(lay.buttons.some((b)=>b.id === 'sky-read:back')).toBe(true);
			});
		});
	});
	test.each(['zh', 'en'])('%s:拨到的那一刻没取到:写的是要看的那一刻,不把上一刻的数写在它名下;取到了照常', (lang)=>{
		setLang(lang);
		const w = setup({ sky: { at: '2026-12-21 21:00:00' } }), was = w.engine.jd, text = ()=>{ w.subs.act('sky-read'); const lay = layoutPanel(timePage(w.subs, { over: w.subs.over('time') })); fits(lay); return lay.labels.map((l)=>l.text).join('\n'); };
		const t = clockTime('1650-03-04 05:00:00', '+08:00');
		w.engine.jd = t.jdn; w.page.base = t; w.engine.state = 'failed'; w.engine.retry = jest.fn();
		for(let i = 0; i < 400; i += 1){ w.notices.step(1 / 72); }
		const off = text();
		expect(off).toContain('1650-03-04 05:00:00');
		expect(off).not.toMatch(/2026|2461396/);
		expect(off).toContain(lang === 'zh' ? '没取到这一刻的星空' : 'did not load');
		w.engine.jd = was; w.page.base = clockTime('2026-12-21 21:00:00', '+08:00'); w.engine.state = 'ready'; w.notices.step(1 / 72);
		expect(text()).toContain('2461396.042');
	});
	test('一秒换一回:面板一秒来问好几次也不重排;返回就收起', ()=>{
		const w = setup();
		let ms = 5000;
		const clock = jest.spyOn(performance, 'now').mockImplementation(()=>ms);
		w.subs.act('sky-read');
		const a = w.subs.over('time').time;
		w.engine.jd += 0.01;
		ms += 400;
		expect(w.subs.over('time').time).toBe(a);
		ms += 700;
		expect(w.subs.over('time').time).not.toBe(a);
		w.subs.act('sky-read:back');
		expect(w.subs.over('time')).toBeNull();
		clock.mockRestore();
	});
});

describe('天空自己要说的话', ()=>{
	const run = (w, s)=>{ for(let i = 0; i < s * 72; i += 1){ w.notices.step(1 / 72); } };
	test('取星历超过一秒才说;到了就收起;系统菜单盖着时不算时间', ()=>{
		const w = setup(); w.rig.open = false;
		w.engine.state = 'loading';
		run(w, 0.8);
		expect(w.rig.said).toEqual([]);
		for(let i = 0; i < 200; i += 1){ w.notices.step(0); }
		expect(w.rig.said).toEqual([]);
		run(w, 0.4);
		expect(w.rig.note).toBe('正在取这一刻的星空…');
		w.engine.state = 'ready';
		run(w, 0.1);
		expect(w.rig.note).toBe('');
	});
	test('没取到:自己再要两回,还不行才说,并给「再试一次」;点了接着要;取到了什么都不剩', ()=>{
		const w = setup(); w.rig.open = false;
		w.engine.state = 'failed'; w.engine.retry = jest.fn();
		run(w, 1.6); expect(w.engine.retry).toHaveBeenCalledTimes(1);
		run(w, 1.6); expect(w.engine.retry).toHaveBeenCalledTimes(2);
		run(w, 0.2);
		expect(w.notices.failed).toBe(true);
		expect(w.rig.note).toContain('没取到这一刻的星空');
		run(w, 30); expect(w.engine.retry).toHaveBeenCalledTimes(2);      // 不没完没了地要
		w.rig.open = true;
		w.subs.act('sky-read');
		expect(w.subs.over('time').time.pop().items.map((x)=>x.id)).toEqual(['sky-retry', 'sky-read:back']);
		w.subs.act('sky-retry');
		expect(w.engine.retry).toHaveBeenCalledTimes(3);
		w.engine.state = 'ready'; run(w, 0.1);
		expect([w.notices.failed, w.notices.text(), w.subs.cards().retry]).toEqual([false, '', null]);
	});
	test('换到别的时刻:重新数起', ()=>{
		const w = setup(); w.rig.open = false;
		w.engine.state = 'failed'; w.engine.retry = jest.fn();
		run(w, 5);
		expect(w.notices.failed).toBe(true);
		w.engine.jd += 400; w.engine.state = 'loading';
		run(w, 0.1);
		expect(w.notices.failed).toBe(false);
	});
	test('地面、天光为了看得见它才隐去:说一声是为什么;同一个只说一回;正说着别的、开着面板时不插话', ()=>{
		const w = setup(); w.rig.open = false;
		w.engine.selected = { kind: 'body', id: 'Sun', key: 'b:Sun' };
		w.sky.why = 'ground'; run(w, 0.1);
		expect(w.rig.said).toEqual(['它在地平线下,地面已变透明']);
		w.rig.note = ''; run(w, 1); expect(w.rig.said).toHaveLength(1);
		w.engine.selected = { kind: 'body', id: 'Venus', key: 'b:Venus' };
		w.sky.why = 'air'; w.rig.note = '别的话'; run(w, 0.5); expect(w.rig.said).toHaveLength(1);
		w.rig.note = ''; w.rig.open = true; run(w, 0.5); expect(w.rig.said).toHaveLength(1);
		w.rig.open = false; run(w, 0.1);
		expect(w.rig.said[1]).toBe('白天的天光会盖住它,已暂时隐去');
		setLang('en');
		w.rig.note = ''; w.sky.why = 'both'; run(w, 0.1);
		expect(w.rig.said[2]).toBe('It is below the horizon, so the ground and daylight are hidden for now');
		w.rig.note = ''; w.engine.selected = null; w.sky.why = ''; run(w, 1); expect(w.rig.said).toHaveLength(3);
	});
});

test('真的那两张小页接上来:每一张都排得进面板(两种语言),「选地点」在观测地那一排', ()=>{
	const { createMomentPage } = require('../xr/momentPage');      // eslint-disable-line global-require
	['zh', 'en'].forEach((lang)=>{
		setLang(lang);
		const w = setup({ moment: createMomentPage({ search: ()=>Promise.resolve([]), warm: ()=>Promise.resolve() }) });
		const rows = (tab)=>{ const over = w.subs.over(tab); expect(over).toBeTruthy(); const lay = layoutPanel({ module: 'planetarium', tab, modules: [{ id: 'module:x', label: 'x' }], over }); fits(lay); expect(lay.tab).toBe(tab); return lay; };
		w.subs.over('time'); w.subs.act('sky-at:when');
		expect(rows('time').buttons.some((b)=>b.id === 'sky-at:go')).toBe(true);
		w.subs.act('sky-at:zone'); rows('time');
		w.subs.act('sky-at:back'); rows('time');
		w.subs.act('sky-at:go');
		expect(w.page.goWhen).toHaveBeenCalledTimes(1);
		expect(w.subs.over('time')).toBeNull();
		w.subs.over('view'); w.subs.act('sky-at:place'); rows('view');
		w.subs.act('sky-at:coords'); rows('view');
		w.subs.act('sky-at:back'); w.subs.over('view'); w.subs.act('sky-at:back');
		expect(w.subs.over('view')).toBeNull();
	});
});
test('天文馆整块面板:每一页都不出板、不截字;快慢排成一行', ()=>{
	['zh', 'en'].forEach((lang)=>{
		setLang(lang);
		const { subs } = setup(), item = ([k, zh, en])=>({ id: `toggle:${k}`, label: L(zh, en), on: true }), base = timePage(subs, { toggleGroups: layerGroups(item, true), presets: presetItems(), mag: magItems(6.5), view: [{ id: 'view:ground', label: 'x' }], places: subs.placeItem(), modules: [{ id: 'module:x', label: 'x' }] });
		['home', 'time', 'looks', 'show', 'marks', 'circles', 'view', 'more'].forEach((tab)=>{
			const lay = layoutPanel({ ...base, tab }), rows = (re)=>new Set(lay.buttons.filter((b)=>re.test(b.id)).map((b)=>b.y)).size;
			fits(lay); expect(lay.tab).toBe(tab);
			if(tab === 'looks'){ expect(rows(/^mag:/)).toBe(1); }
			if(tab === 'time'){ expect(rows(/^play:\d/)).toBe(1); }
		});
	});
});
