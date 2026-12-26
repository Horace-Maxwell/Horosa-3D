// 沉浸里的「菜单」面板:版面不越界、按钮不重叠、uv 命中对得上按钮;面板 ↔ 应用的桥接按 id 执行对应动作。
import { layoutPanel, noteLines, onPanelBody, pagesOf, hitPanel, textWidth, PANEL_W, PANEL_H, panelPose, yawOfForward, EXIT_ARM_SECONDS, gazeNear, HANDLE_GAZE_DEG } from '../xr/xrPanel';
import { cuts } from './helpers/panelInk';
import { createPanelController } from '../xr/panelController';
import { buildXrPanelState, runXrAction, launchedAsApp } from '../questXrBridge';
import { setLang } from '../questI18n';
import { roomItems } from '../xr/roomView';
import { createChartPage } from '../xr/chartPage';
import { createAboutPage } from '../xr/aboutPage';

// 这一组断言的是中文界面的字(版面 / 行为与语言无关;英文另见 questI18nApp 与下面「提示」一条)
beforeAll(()=>{ setLang('zh'); });

const profiles = [
	{ id: 'a', name: '示例甲', date: '1990-06-15', time: '08:30:00', zone: '+08:00', zoneAuto: true, place: { name: '北京', gpsLat: 39.9, gpsLon: 116.4 } },
	{ id: 'b', name: '示例乙', date: '1985-01-02', time: '12:00:00', zone: '+08:00', zoneAuto: false, place: { name: '上海', gpsLat: 31.2, gpsLon: 121.5 } },
	{ id: 'c', name: '示例丙', date: '2000-01-01', time: '00:00:00', zone: '+00:00', zoneAuto: false, place: null },
	{ id: 'd', name: '示例丁', date: '2001-01-01', time: '00:00:00', zone: '+00:00', zoneAuto: false, place: null },
	{ id: 'e', name: '示例戊', date: '2002-01-01', time: '00:00:00', zone: '+00:00', zoneAuto: false, place: null },
];
const planetSurface = (log)=>({
	time: { label: ()=>'2026-12-09 21:00', step: (a, u)=>log.push(['step', a, u]), home: (whole)=>log.push(['home', !!whole]) },
	play: { options: ()=>[{ id: 'play:0', label: '暂停', active: true }, { id: 'play:60', label: '60 倍', active: false }], set: (v)=>log.push(['speed', v]) },
	toggles: { list: ()=>[['stars', '恒星'], ['constellationLines', '星座连线'], ['starNames', '星名'], ['milkyWay', '银河'], ['ground', '地面'], ['atmosphere', '大气'], ['horizon', '地平'], ['ecliptic', '黄道'], ['equator', '赤道'], ['su28', '二十八宿']].map(([k, l])=>({ id: `toggle:${k}`, label: l, on: true })), toggle: (k)=>log.push(['toggle', k]) },
});
// 天文馆的全部图层(按组、分三页)+ 星等 + 预设:面板最满的一版
const { XR_LAYER_GROUPS, layerGroups, magItems, playItems, presetItems, speedWords } = require('../panes/skyPanel');   // eslint-disable-line global-require
const { L } = require('../questI18n');   // eslint-disable-line global-require
const { EVENT_CATS } = require('../xr/skyEvents');   // eslint-disable-line global-require
let FIND_CATS;
let GUIDE_STARS;
let GUIDE_PLACES;
beforeAll(()=>{ ({ FIND_CATS, GUIDE_STARS, GUIDE_PLACES } = require('../xr/skyGuide')); });   // eslint-disable-line global-require
const fullSurface = (log)=>({
	...planetSurface(log),
	toggles: {
		...planetSurface(log).toggles,
		groups: ()=>layerGroups(([k, zh, en])=>({ id: `toggle:${k}`, label: L(zh, en), on: k.length % 2 === 0 }), false),
	},
	mag: { options: ()=>magItems(4), set: (v)=>log.push(['mag', v]) },
	play: { options: ()=>playItems(0), set: (v)=>log.push(['speed', v]) },
	presets: { options: ()=>presetItems(), apply: (k)=>log.push(['preset', k]) },
});
const fullState = (surface, tab)=>({
	...buildXrPanelState({ profile: profiles[0], profiles, module: 'planetarium', computing: false, surface, chartPage: createChartPage(), aboutPage: createAboutPage(), options: { hsys: 1, zodiacal: 0 } }, tab),
	view: [{ id: 'view:inside', label: '站在球心', active: true }, { id: 'view:orb', label: '捧在面前' }],
});

describe('版面', ()=>{
	const lensRow = [{ id: 'lens:s', label: '小' }, { id: 'lens:m', label: '中', active: true }, { id: 'lens:l', label: '大' }, { id: 'lens:xl', label: '特大' }];
	const langRow = [{ id: 'lang:en', label: 'English' }, { id: 'lang:zh', label: '中文', active: true }];
	const labelRow = [{ id: 'label:m', label: '标准' }, { id: 'label:l', label: '大', active: true }, { id: 'label:xl', label: '特大' }, { id: 'label:xxl', label: '超大' }];
	// 天文馆自己的两页与观测地:字最多的写法
	const guidePages = ()=>({
		find: {
			cats: FIND_CATS.map(([id, zh, en])=>({ id: `findcat:${id}`, label: L(zh, en), active: id === 'stars' })),
			items: GUIDE_STARS.map(([n, zh, en], i)=>({ id: `find:star:${n}`, label: L(zh, en), dim: i % 2 === 0 })),
			note: L('海王星:在地平线下 45°,约 22:31 升起 · 1月10日 转逆行', 'Neptune: 45° below the horizon, rises ~22:31 · Jan 10 · retrograde'),
			actions: [{ id: 'find-path', label: L('收起它的路', 'Hide path'), active: true }, { id: 'play:430820453', label: L('一天一步', 'Day by day') }, { id: 'find-top', label: L('跳到它最高时', 'When highest') }],
		},
		events: {
			cats: [{ id: 'evcat:tonight', label: L('今晚', 'Tonight') }, ...EVENT_CATS.map((c)=>({ id: `evcat:${c.id}`, label: c.label(), active: c.id === 'eclipse' }))],
			items: Array.from({ length: 8 }, (_, i)=>({ id: `event:${i}`, label: L('日全食', 'Total solar eclipse'), sub: `2027-08-02 18:06 · ${L('此地看不到', 'not visible here')}`, active: i === 3 })),
			note: L('食甚处在 25.5°N 133.2°W', 'Best seen from 25.5°N 133.2°W'),
			actions: [{ id: 'event-place', label: L('去那里看', 'Go there') }, { id: 'place:home', label: L('回命盘地点', 'Back home') }, { id: 'event-back', label: '‹', dim: true }, { id: 'event-ahead', label: '›' }],
		},
		places: [{ id: 'place:home', label: L('命盘地点', 'Chart place'), sub: '北京', active: true }, ...GUIDE_PLACES.map(([id, zh, en])=>({ id: `place:${id}`, label: L(zh, en), sub: '39°54′N' }))],
	});
	const spacePage = ()=>({
		models: [{ id: 'orrery:all', label: L('太阳系', 'Solar system') }, { id: 'orrery:inner', label: L('内圈与视线', 'Inner planets') }, { id: 'orrery:off', label: L('收起', 'Put away'), active: true }],
		stars: [{ id: 'deep:dome', label: L('贴在天上', 'On the sky') }, { id: 'deep:open', label: L('真实远近', 'True distances'), active: true }],
		fly: [{ id: 'deep:fwd', label: L('往前飞', 'Forward') }, { id: 'deep:back', label: L('往后退', 'Back') }, { id: 'deep:home', label: L('回到太阳', 'Back to the Sun') }],
		eras: [-100000, -50000, 0, 50000, 100000].map((y)=>({ id: `era:${y}`, label: L(`${y / 10000} 万年`, `${y / 1000}k yr`) })),
		note: L('一米是八光年,现在离太阳 128 光年。朝着看的方向飞;走两步也算', 'One meter is 8 light-years. You are 128 light-years from the Sun. You fly where you look'),
	});
	const cards = ()=>({
		run: { on: false, text: speedWords(600) }, sky: { place: L('呼和浩特市', 'Buenos Aires'), zone: 'UTC+08:00', dark: L('天文昏影', 'Astronomical twilight') },
		timeCards: [{ id: 'sky-at:when', label: L('拨到某一刻', 'Go to a date'), sub: L('敲年月日时分', 'Type date and time') }, { id: 'tab:view', label: L('换个地方看', 'Change place'), sub: L('现在:呼和浩特市', 'Now: Buenos Aires') }, { id: 'sky-read', label: L('天空读数', 'Sky readings'), sub: L('月相、恒星时、儒略日', 'Moon phase, sidereal time') }],
		casts: [{ id: 'cast:chart3d', label: L('起 3D 星盘', 'Cast 3D chart'), sub: L('用正看着的这片天', 'From the sky you see') }, { id: 'cast:pdsphere', label: L('起主限天球', 'Cast directions'), sub: L('用正看着的这片天', 'From the sky you see') }],
	});
	const fullest = (tab)=>({ ...fullState(fullSurface([]), tab), ...guidePages(), ...cards(), space: spacePage(), room: roomItems(null),
		toggles: [{ id: 'local:sound', label: L('手势音效', 'Sounds'), on: true }, { id: 'local:air', label: L('环境声', 'Ambience'), on: true }, { id: 'local:trace', label: L('描二十八宿', 'Trace mansions') }],
	 lens: lensRow, labels: labelRow, langs: langRow, tab });
	const insideAndApart = (lay)=>{
		lay.buttons.forEach((b)=>{
			expect(b.x).toBeGreaterThanOrEqual(0);
			expect(b.y).toBeGreaterThanOrEqual(0);
			expect(b.x + b.w).toBeLessThanOrEqual(PANEL_W);
			expect(b.y + b.h).toBeLessThanOrEqual(lay.height);
		});
		for(let i = 0; i < lay.buttons.length; i++){
			for(let j = i + 1; j < lay.buttons.length; j++){
				const a = lay.buttons[i];
				const b = lay.buttons[j];
				const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
				expect(overlap ? `${a.id} × ${b.id}` : null).toBeNull();
			}
		}
	};
	test('最满的一版(天文馆:七个页签、「显示」底下五小页、两张点进去的):每页全在板内、互不重叠;各页板高一样(切页不跳);中英文都不越界', ()=>{
		const TABS = ['home', 'time', 'find', 'events', 'space', 'look', 'more'], ALL = ['home', 'time', 'find', 'events', 'space', 'more', 'looks', 'show', 'marks', 'circles', 'text', 'view', 'chart'];
		expect(pagesOf(fullest('home'))).toEqual(ALL);
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const heights = new Set();
			const seen = new Set();
			ALL.forEach((tab)=>{
				const lay = layoutPanel(fullest(tab));
				lay.buttons.forEach((b)=>seen.add(b.id));
				expect(lay.tab).toBe(tab);
				expect(lay.tabs).toEqual(TABS);
				expect(lay.overflow).toBe(false);
				insideAndApart(lay);
				// 照真的画一遍:一处字都不截
				expect([lang, tab, cuts(lay)]).toEqual([lang, tab, []]);
				heights.add(lay.height);
			});
			expect(heights.size).toBe(1);
			// 每个图层开关都在某一页上(一个不落)
			XR_LAYER_GROUPS.forEach((g)=>g.chips.forEach(([k])=>expect(seen.has(`toggle:${k}`)).toBe(true)));
			['mag:2', 'mag:8', 'preset:astro', 'preset:plain', 'play:430820', 'play:31536000', 'play:back', 'local:play', 'label:xxl', 'find:star:14576', 'findcat:south', 'event:7', 'event-ahead', 'toggle:trueSize', 'local:trace', 'room:ask', 'deep:open', 'era:100000', 'place:sp', 'time:home', 'chart:cast', 'chart:when', 'about:open'].forEach((id)=>expect(seen.has(id)).toBe(true));
		});
		setLang('zh');
	});
	test('页签一排:七个,铺满到「收起」跟前,中英文都写得全;头两个与末两个三个模块一样', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			[fullest('time'), { ...buildXrPanelState({ profile: profiles[0], module: 'pdsphere', chartPage: createChartPage() }), view: [{ id: 'view:a', label: 'x' }], tab: 'time' }].forEach((s, i)=>{
				const tabs = layoutPanel(s).buttons.filter((b)=>b.kind === 'tab');
				expect(tabs.map((b)=>b.id.slice(4))).toEqual(i ? ['home', 'time', 'events', 'find', 'chart', 'look', 'more'] : ['home', 'time', 'find', 'events', 'space', 'look', 'more']);
				tabs.forEach((b)=>expect([b.label, textWidth(b.label, 40) <= b.w - 24]).toEqual([b.label, true]));      // 画的时候两边共留 24
				expect(tabs[0].x).toBe(48); expect(Math.abs(tabs[6].x + tabs[6].w - (layoutPanel(s).buttons.find((b)=>b.id === 'close').x - 40))).toBeLessThan(8);
				tabs.slice(1).forEach((b, k)=>expect(b.x - tabs[k].x - tabs[k].w).toBeGreaterThanOrEqual(12));
			});
		});
		setLang('zh');
	});
	test('分类一排:铺满整行、各按字宽,中英文都不截字;说明写不下折成两行,三颗动作按钮都在时也写得全', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			const wide = (t)=>textWidth(t, 32) * (lang === 'en' ? 0.9 : 1);   // 0.58 字号是往宽里估的
			const g = { measureText: (t)=>({ width: wide(t) }) };
			['find', 'events'].forEach((tab)=>{
				const lay = layoutPanel(fullest(tab));
				const cats = lay.buttons.filter((b)=>/^(findcat|evcat):/.test(b.id));
				cats.forEach((b)=>expect(b.w - 24).toBeGreaterThanOrEqual(textWidth(b.label, 38)));
				expect(cats[cats.length - 1].x + cats[cats.length - 1].w).toBeGreaterThan(PANEL_W - 60);
				const note = lay.labels.find((l)=>l.note);
				const lines = noteLines(g, note.text, note.w);
				expect(lines.length).toBeLessThanOrEqual(2);
				expect(lines.join('')).not.toContain('…');
				lines.forEach((t)=>expect(wide(t)).toBeLessThanOrEqual(note.w));
			});
		});
		setLang('zh');
		const g = { measureText: (t)=>({ width: textWidth(t, 32) }) };
		expect(noteLines(g, '短', 400)).toEqual(['短']);
		expect(noteLines(g, 'rises about 22:31 · Jan 10', 330)).toEqual(['rises about 22:31', 'Jan 10']);
		expect(noteLines(g, '一二三四五六七八九十'.repeat(3), 320)[1]).toMatch(/…$/);
	});
	test('每页只出自己的行:时间页有当前时刻与「此刻」,一个单位一对加减;模块在首页,语言与放大镜在「更多」', ()=>{
		const t = layoutPanel(fullest('time'));
		const ids = t.buttons.map((b)=>b.id);
		expect(ids).toEqual(expect.arrayContaining(['now', 'time:-1y', 'time:+10m', 'local:play', 'play:60', 'tab:look']));
		expect(ids.some((id)=>id.startsWith('toggle:') || id.startsWith('module:') || id.startsWith('lang:'))).toBe(false);
		expect(t.labels.find((l)=>l.big).text).toBe('2026-12-09 21:00');
		const at = (id)=>t.buttons.find((b)=>b.id === id);
		[['time:-1y', 'time:+1y'], ['time:-1mo', 'time:+1mo'], ['time:-1d', 'time:+1d'], ['time:-1h', 'time:+1h'], ['time:-10m', 'time:+10m']].forEach(([a, b])=>{
			expect([at(a).y, at(a).w, at(a).label, at(b).label]).toEqual([at(b).y, at(b).w, '−', '+']);
			expect(at(b).x - at(a).x - at(a).w).toBeGreaterThan(0); expect(at(b).x - at(a).x - at(a).w).toBeLessThan(20);
		});
		expect(at('now').y).toBeLessThan(at('time:-1y').y);
		const more = layoutPanel(fullest('more')).buttons.map((b)=>b.id);
		expect(more).toEqual(expect.arrayContaining(['lang:en', 'lens:xl', 'exit']));
		const idsOf = (tab)=>layoutPanel(fullest(tab)).buttons.map((b)=>b.id);
		expect(idsOf('home')).toEqual(expect.arrayContaining(['module:planetarium', 'module:pdsphere', 'tour', 'findcat:search', 'orrery:all', 'tab:view'])); expect(idsOf('home')).not.toContain('exit');
		expect(idsOf('view')).toEqual(expect.arrayContaining(['view:inside', 'place:home', 'back']));
		// 长英文模块名整名放得下(不截成「Primary direc…」)
		setLang('en');
		const pd = layoutPanel({ ...fullest('home'), modules: [{ id: 'module:planetarium', label: 'Planetarium' }, { id: 'module:chart3d', label: '3D Chart' }, { id: 'module:pdsphere', label: 'Primary directions' }] }).buttons.find((b)=>b.id === 'module:pdsphere');
		expect(pd.w - 24).toBeGreaterThanOrEqual(require('../xr/xrPanel').textWidth('Primary directions', 38));
		setLang('zh');
	});
	test('找星 / 天象两页:说明写到动作按钮跟前为止;单子还没来也占着位置,板高不变;字都写得下', ()=>{
		['zh', 'en'].forEach((lang)=>{
			setLang(lang);
			['find', 'events'].forEach((tab)=>{
				const lay = layoutPanel(fullest(tab));
				const note = lay.labels.find((l)=>l.note);
				const first = Math.min(...lay.buttons.filter((b)=>Math.abs(b.y + b.h / 2 - note.y) < 1).map((b)=>b.x));
				expect(note.x + note.w).toBeLessThanOrEqual(first);
				lay.buttons.filter((b)=>b.sub).forEach((b)=>expect(textWidth(b.sub, 32)).toBeLessThanOrEqual(b.w - 48));
				const s = fullest(tab);
				expect(layoutPanel({ ...s, [tab]: { ...s[tab], items: [], actions: [] } }).height).toBe(lay.height);
			});
		});
		setLang('zh');
	});
	test('没内容的页不出;只有一页时不画页签', ()=>{
		const lay = layoutPanel({ title: 't', modules: [{ id: 'module:x', label: 'x' }] });
		expect(lay.tabs).toEqual(['home', 'more']);
		expect(lay.buttons.find((b)=>b.id === 'module:x')).toBeTruthy();
		// 应用那一面什么都没给:「更多」总在,出得去
		const bare = layoutPanel({ title: 't' });
		expect([bare.tabs, bare.buttons.map((b)=>b.id)]).toEqual([['more'], ['close', 'exit']]);
	});
	test('uv 命中:按钮中心点得中,板边空白点不中;uv 原点在左下', ()=>{
		const lay = layoutPanel(fullState(planetSurface([])));
		lay.buttons.forEach((b)=>{
			const u = (b.x + b.w / 2) / PANEL_W;
			const v = 1 - (b.y + b.h / 2) / PANEL_H;
			expect(hitPanel(lay, u, v).id).toBe(b.id);
		});
		expect(hitPanel(lay, 0.005, 0.005)).toBeNull();
		expect(hitPanel(lay, NaN, 0.5)).toBeNull();
	});
	test('摆位:正前方 = −Z,面板在视线下方', ()=>{
		expect(yawOfForward(0, -1)).toBeCloseTo(0, 9);
		const p = panelPose({ x: 0, y: 1.5, z: 0 }, 0, { dist: 0.85, drop: 0.38 });
		expect([p.x, p.y, p.z].map((n)=>Math.round(n * 100) / 100)).toEqual([0, 1.12, -0.85]);
		const q = panelPose({ x: 0, y: 1.5, z: 0 }, yawOfForward(1, 0), { dist: 1, drop: 0 });   // 朝 +X 看
		expect(q.x).toBeCloseTo(1, 9);
		expect(q.z).toBeCloseTo(0, 9);
	});
});

describe('面板状态 / 动作(questXrBridge)', ()=>{
	test('命盘最多四个、当前的排第一;天文馆摘要写观测时刻', ()=>{
		const s = buildXrPanelState({ profile: profiles[2], profiles, module: 'planetarium', surface: planetSurface([]) });
		expect(s.profiles.map((p)=>p.id)).toEqual(['profile:c', 'profile:a', 'profile:b', 'profile:d']);
		expect(s.profiles[0].active).toBe(true);
		expect(s.summary).toBe('观测 2026-12-09 21:00 · 示例丙')      // 时刻在前:名字长了截的是名字;
		expect(s.title).toBe('天文馆');
		expect(s.modules.find((m)=>m.active).id).toBe('module:planetarium');
	});
	test('标题那一行:自动起的名字(日期 地点)不再写两遍;手写的经纬度没有地名,写度数', ()=>{
		const p = { id: 'q', name: '2027-02-23 纽约', date: '2027-02-23', time: '04:12:45', place: { name: '纽约', en: 'New York', gpsLat: 40.7, gpsLon: -74 } }, of = (x)=>buildXrPanelState({ profile: x, profiles: [], module: 'chart3d' }).summary;
		expect(of(p)).toBe('2027-02-23 04:12 · 纽约');
		expect(of({ ...p, name: '小明' })).toBe('小明 · 2027-02-23 04:12 · 纽约');
		expect(of({ ...p, name: '' })).toBe('未命名 · 2027-02-23 04:12 · 纽约');
		expect(of({ ...p, name: '2027-02-23', place: { name: '', gpsLat: -(33 + 52 / 60), gpsLon: 151.2, lat: '33s52', lon: '151e12' } })).toBe('2027-02-23 04:12 · 33°52′S 151°12′E');
	});
	test('天文馆:时间按钮走它自己的 stepTime,播放 / 图层交给它', ()=>{
		const log = [];
		const surface = planetSurface(log);
		const applyProfile = jest.fn();
		const ctx = { profile: profiles[0], profiles, module: 'planetarium', surface, applyProfile };
		['time:-1d', 'time:+1h', 'time:-10m', 'time:+1mo', 'time:-1y', 'play:60', 'toggle:su28'].forEach((id)=>expect(runXrAction(id, ctx)).toBe(true));
		// 天文馆 DateTime.add 的 'm' 是「月」:分钟换成小时的小数,不能落成 'm'(以前 −10 分会挪 10 个月)
		expect(log).toEqual([['step', -1, 'd'], ['step', 1, 'h'], ['step', -10 / 60, 'h'], ['step', 1, 'm'], ['step', -1, 'y'], ['speed', 60], ['toggle', 'su28']]);
		expect(applyProfile).not.toHaveBeenCalled();
	});
	test('天文馆的「此刻」:只把观测时刻拨回此刻(天文馆自己的方法),不换掉当前命盘', ()=>{
		const now = jest.fn();
		const setNow = jest.fn();
		const ctx = { profile: profiles[0], profiles, module: 'planetarium', surface: { time: { label: ()=>'', step: jest.fn(), now } }, setNow };
		expect(runXrAction('now', ctx)).toBe(true);
		expect(now).toHaveBeenCalledTimes(1);
		expect(setNow).not.toHaveBeenCalled();
	});
	test('3D 星盘 / 天球:时间按钮挪命盘钟面时间;换命盘、此刻、换模块', ()=>{
		const applyProfile = jest.fn();
		const setNow = jest.fn();
		const switchModule = jest.fn();
		const ctx = { profile: profiles[1], profiles, module: 'chart3d', surface: null, applyProfile, setNow, switchModule };
		runXrAction('time:+1h', ctx);
		expect(applyProfile.mock.calls[0][0]).toMatchObject({ id: 'b', date: '1985-01-02', time: '13:00:00' });
		// 年 / 月按日历挪(钟面时刻不动)
		runXrAction('time:-1y', ctx);
		expect(applyProfile.mock.calls[1][0]).toMatchObject({ id: 'b', date: '1984-01-02', time: '12:00:00' });
		runXrAction('time:+1mo', ctx);
		expect(applyProfile.mock.calls[2][0]).toMatchObject({ id: 'b', date: '1985-02-02', time: '12:00:00' });
		runXrAction('profile:a', ctx);
		expect(applyProfile.mock.calls[3][0].id).toBe('a');
		runXrAction('profile:b', ctx);   // 点当前的:不动(画面自己没有时刻的,本来就在那一刻)
		expect(applyProfile).toHaveBeenCalledTimes(4);
		runXrAction('now', ctx);
		expect(setNow).toHaveBeenCalledTimes(1);
		runXrAction('module:chart3d', ctx);   // 同一个模块:不换
		runXrAction('module:nope', ctx);
		runXrAction('module:pdsphere', ctx);
		expect(switchModule.mock.calls).toEqual([['pdsphere']]);
		expect(runXrAction('whatever', ctx)).toBe(false);
	});
	test('命盘页 / 关于:键交给那一页;正开着才排它的行;起的就是正看着的这一盘,天文馆也回到那一刻', ()=>{
		const log = [], chartPage = createChartPage({ search: ()=>Promise.resolve([]) }), aboutPage = createAboutPage(), applyProfile = jest.fn();
		const ctx = { profile: profiles[0], profiles, module: 'planetarium', surface: planetSurface(log), applyProfile, chartPage, aboutPage };
		expect(buildXrPanelState(ctx, 'time').chart).toEqual({ rows: null, draft: false });
		expect(buildXrPanelState(ctx, 'chart').chart.rows.length).toBeGreaterThan(3);
		expect(buildXrPanelState({ ...ctx, profile: null }).chart).toBe(null);
		expect(runXrAction('chart:when', ctx)).toBe(true); expect(chartPage.state.view).toBe('when');
		runXrAction('chart:step:1', ctx); runXrAction('chart:back', ctx); runXrAction('chart:cast', ctx);
		expect(applyProfile.mock.calls[0][0]).toMatchObject({ id: 'a', date: '1991-06-15' }); expect(log).toEqual([]);
		runXrAction('chart:cast', ctx);
		expect(applyProfile.mock.calls[1][0]).toMatchObject({ id: 'a', date: '1990-06-15' }); expect(log).toEqual([['home', true]]);
		runXrAction('time:home', ctx); runXrAction('profile:a', ctx);
		expect(log).toEqual([['home', true], ['home', false], ['home', true]]);
		expect(runXrAction('about:open', ctx)).toBe(true); expect(buildXrPanelState(ctx).about.rows).toHaveLength(3);
		expect(runXrAction('chart:when', { surface: null })).toBe(true);      // 应用没给这一页:不出错
		// 3D 星盘、主限法天球没有自己的时刻:不出「命盘时刻」
		expect(buildXrPanelState({ ...ctx, surface: null }).time.home).toBe(null);
	});
	test('装好的应用 / ?xr 算「应用方式打开」;普通网页不算', ()=>{
		const mk = (search, standalone)=>({ location: { search }, matchMedia: (q)=>({ matches: standalone && q.includes('standalone') }) });
		expect(launchedAsApp(mk('', true))).toBe(true);
		expect(launchedAsApp(mk('?xr=1', false))).toBe(true);
		expect(launchedAsApp(mk('', false))).toBe(false);
		expect(launchedAsApp(null)).toBe(false);
	});
});

describe('面板控制器', ()=>{
	test('点把手开合;开着时悬停按钮;点「收起」合上;本地项不交给应用;bindExit 拿到退出', ()=>{
		const app = { getState: ()=>({ title: 't', module: 'chart3d', modules: [{ id: 'module:x', label: 'x' }] }), act: jest.fn(), bindExit: jest.fn() };
		const local = { view: ()=>[{ id: 'view:inside', label: '站在球心', active: true }], owns: (id)=>id.startsWith('view:'), act: jest.fn(), exit: jest.fn() };
		const ctl = createPanelController({ app, local });
		expect(app.bindExit).toHaveBeenCalledWith(local.exit);
		expect(ctl.open).toBe(false);
		expect(ctl.click('panel', { u: 0.5, v: 0.5 })).toBeNull();   // 合着时板点不中
		ctl.click('handle');
		expect(ctl.open).toBe(true);
		const at = (id)=>{
			const b = ctl.layout.buttons.find((x)=>x.id === id);
			return { u: (b.x + b.w / 2) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H };
		};
		// 开在首页;点页签换页,页签不交给应用、也不交给本地
		expect(ctl.tab).toBe('home');
		ctl.click('panel', at('tab:more'));
		expect(ctl.tab).toBe('more');
		expect(ctl.layout.buttons.find((x)=>x.id === 'module:x')).toBeUndefined();
		ctl.click('panel', at('tab:home'));
		expect(ctl.hoverAt('panel', at('module:x'))).toBe('module:x');
		ctl.click('panel', at('module:x'));
		expect(app.act).toHaveBeenCalledWith('module:x');
		ctl.click('panel', at('tab:view'));
		ctl.click('panel', at('view:inside'));
		expect(local.act).toHaveBeenCalledWith('view:inside');
		expect(local.act).toHaveBeenCalledTimes(1);
		expect(app.act).toHaveBeenCalledTimes(1);
		// 点进去的那一页没有页签:先「返回」
		expect(ctl.layout.buttons.some((x)=>x.kind === 'tab')).toBe(false);
		ctl.click('panel', at('back')); expect(ctl.tab).toBe('home');
		ctl.click('panel', at('tab:more'));
		// 「退出沉浸」点两下才退:第一下变成「再点退出」(同一位置),第二下才退
		ctl.click('panel', at('exit'));
		expect(local.exit).not.toHaveBeenCalled();
		expect(ctl.state.exitArmed).toBe(true);
		expect(ctl.layout.buttons.find((x)=>x.id === 'exit').label).toBe('再点退出');
		ctl.click('panel', at('exit'));
		expect(local.exit).toHaveBeenCalledTimes(1);
		ctl.click('panel', at('close'));
		expect(ctl.open).toBe(false);
		expect(ctl.hover).toBeNull();
	});

	test('「再点退出」几秒没再点就复原;收起面板也复原', ()=>{
		const local = { exit: jest.fn() };
		const ctl = createPanelController({ app: { getState: ()=>({ title: 't' }), act: jest.fn() }, local });
		ctl.setOpen(true);
		const at = (id)=>{
			const b = ctl.layout.buttons.find((x)=>x.id === id);
			return { u: (b.x + b.w / 2) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H };
		};
		ctl.click('panel', at('exit'));
		expect(ctl.state.exitArmed).toBe(true);
		ctl.tick(EXIT_ARM_SECONDS + 0.1);
		expect(ctl.state.exitArmed).toBe(false);
		expect(ctl.layout.buttons.find((x)=>x.id === 'exit').label).toBe('退出沉浸');
		ctl.click('panel', at('exit'));   // 复原后再点一下:又只是待确认
		expect(local.exit).not.toHaveBeenCalled();
		ctl.setOpen(false);
		ctl.setOpen(true);
		expect(ctl.state.exitArmed).toBe(false);
	});

	test('按下反馈:点中的按钮亮一下(约 0.16 秒)再恢复', ()=>{
		const ctl = createPanelController({ app: { getState: ()=>({ title: 't', modules: [{ id: 'module:x', label: 'x' }] }), act: jest.fn() }, local: {} });
		ctl.setOpen(true);
		const b = ctl.layout.buttons.find((x)=>x.id === 'module:x');
		ctl.click('panel', { u: (b.x + b.w / 2) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H });
		expect(ctl.pressed).toBe('module:x');
		ctl.dirty.panel = false;
		ctl.tick(0.1);
		expect(ctl.pressed).toBe('module:x');
		ctl.tick(0.1);
		expect(ctl.pressed).toBeNull();
		expect(ctl.dirty.panel).toBe(true);
	});

	test('射线在把手与天空之间进出不重画面板;面板按钮换悬停才重画', ()=>{
		const ctl = createPanelController({ app: { getState: ()=>({ title: 't', modules: [{ id: 'module:x', label: 'x' }] }), act: jest.fn() }, local: {} });
		ctl.setOpen(true);
		ctl.dirty.panel = false;
		ctl.hoverAt('handle', null);
		ctl.hoverAt(null, null);
		expect(ctl.dirty.panel).toBe(false);
		const b = ctl.layout.buttons.find((x)=>x.id === 'module:x');
		ctl.hoverAt('panel', { u: (b.x + b.w / 2) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H });
		expect(ctl.dirty.panel).toBe(true);
	});
});

describe('面板文字与提示', ()=>{
	test('汉字按一个字号宽估(含 CJK 扩展区与全角标点),拉丁字母约 0.58', ()=>{
		const { textWidth } = require('../xr/xrPanel');
		expect(textWidth('星座连线', 38)).toBe(152);
		expect(textWidth('；（）', 10)).toBe(30);
		expect(textWidth('ab', 10)).toBeCloseTo(11.6, 6);
	});
	test('上板前把字理一理:中文句子里的半角标点画成全角,减号后面空一线;时刻、经纬度、英文不动', ()=>{
		const { tidy } = require('../xr/xrPanel');
		expect(tidy('时刻不变,换个地方看同一片天')).toBe('时刻不变，换个地方看同一片天');
		expect(tidy('昼夜:夜生盘;在哪?')).toBe('昼夜：夜生盘；在哪？');
		expect(tidy('−1 天')).toBe('−\u200a1 天');
		['2026-12-17 20:30 · 纽约', '40°43′N, 74°00′W', 'Tap twice, then wait: done', '1:30', '10 分钟'].forEach((t)=>expect(tidy(t)).toBe(t));
		expect([tidy(null), tidy(undefined), tidy(5)]).toEqual(['', '', '5']);
	});
	test('分类亮成淡金,正用着的那一个才是实心金;暗着的星名字仍比第二行亮', ()=>{
		const { drawPanel, layoutPanel } = require('../xr/xrPanel');
		const fills = (st)=>{ const out = []; let now = ''; const g = new Proxy({ measureText: (t)=>({ width: t.length * 20 }), fill(){ out.push(now); }, fillText: (t)=>out.push([t, now]) }, { get: (o, k)=>(k in o ? o[k] : ()=>{}), set: (o, k, v)=>{ if(k === 'fillStyle'){ now = v; } return true; } }); drawPanel(g, st, layoutPanel(st), null); return out; };
		const out = fills({ module: 'planetarium', tab: 'find', find: { cats: [{ id: 'findcat:a', label: '甲', active: true }, { id: 'findcat:b', label: '乙' }], items: [{ id: 'find:x', label: '丙', sub: '丁', dim: true }] } });
		const ink = (t)=>(out.find((x)=>Array.isArray(x) && x[0] === t) || [])[1];
		expect(ink('甲')).toBe('#d8ab52'); expect(out).toContain('rgba(216, 171, 82, 0.2)'); expect([ink('丙'), ink('丁')]).toEqual(['#a89d8b', '#8d8272']);
	});
	test('时间页「每秒走」:停着也亮着播放会走的那一档;一倍写成「实时」,单位写成一段时间', ()=>{
		const { layoutPanel } = require('../xr/xrPanel');
		const st = (run)=>({ module: 'planetarium', tab: 'time', time: { current: '2026-12-17 20:30', steps: [{ id: 'time:-1mo', label: '−1月' }, { id: 'time:+1mo', label: '+1月' }] }, run, play: [{ id: 'play:1', label: '1×' }, { id: 'play:600', label: '10分' }, { id: 'play:3600', label: '1时' }, { id: 'play:430820', label: '一天一步' }] });
		const of = (run)=>{ const l = layoutPanel(st(run)), at = (id)=>l.buttons.find((b)=>b.id === id); return { a: ['play:1', 'play:600', 'play:3600'].map((id)=>[at(id).label, !!at(id).active]), l }; };
		expect(of({ on: false, text: 'x', pick: 'play:600' }).a).toEqual([['实时', false], ['10 分', true], ['1 小时', false]]);
		expect(of({ on: true, text: 'x', pick: 'play:1' }).a[0]).toEqual(['实时', true]);
		expect(JSON.stringify(of({ on: true, text: 'x', pick: 'play:1' }).l.labels.concat(of({ on: true, text: 'x', pick: 'play:1' }).l.buttons))).toMatch(/1 个月/);
	});
	test('刚进来的那一盘叫「此刻」,时刻却是定住的:首页大字写日期钟点,不写「此刻」', ()=>{
		const { layoutPanel } = require('../xr/xrPanel');
		const big = (module, now, more = {})=>layoutPanel({ module, tab: 'home', card: { name: '此刻', now, when: '2026-12-17 20:30', place: '纽约' }, time: { current: '2026-12-17 20:30', steps: [] }, play: [{ id: 'ball:play:origin', label: '起盘时刻', active: true }], ...more }).labels.find((l)=>l.big).text;
		expect(big('chart3d', true, { ball: true, run: { on: false, text: '' } })).toBe('2026-12-17 20:30'); expect(big('chart3d', false, { ball: true, run: { on: false, text: '' } })).toBe('此刻');
		expect(big('pdsphere', true)).toBe('2026-12-17 20:30');
	});
	test('主限法时间带:今天就在最左边时,「顺推」「今」让到红线右边,不叠在一起', ()=>{
		const { drawPanel } = require('../xr/xrPanel');
		const texts = []; const g = new Proxy({ measureText: (t)=>({ width: t.length * 30 }), fillText: (t, x)=>texts.push([t, x, t.length * 30]) }, { get: (o, k)=>(k in o ? o[k] : ()=>{}), set: ()=>true });
		const draw = (now)=>{ texts.length = 0; const track = { lane: 68, lanes: [{ label: '顺推', dots: [] }, { label: '逆推', dots: [] }], marks: [{ t: now, label: '今' }], pad: 0 }; drawPanel(g, {}, { buttons: [{ id: 'track:x', kind: 'track', x: 48, y: 300, w: 1504, h: 136, track }], labels: [], wells: [], height: 968 }, null); const at = (t)=>texts.find((x)=>x[0] === t); return [at('顺推'), at('今')]; };
		const [a, b] = draw(0.002); expect(b[1]).toBeGreaterThan(a[1] + a[2]); expect(a[1]).toBeGreaterThan(48 + 0.002 * 1504 + 8);
		const [c, d] = draw(0.5); expect(c[1]).toBe(48 + 14); expect(d[1]).toBeGreaterThan(48 + 700);
	});
	test('提示随输入方式换:手势 / 手柄(天文馆不提摇杆)', ()=>{
		const { hintText, hintLines } = require('../xr/xrPanel');
		// 手势:说「捏」;手柄:扳机看详情、连按两下 / 握把锁定、B / Y 面板
		expect(hintText({ hands: true })).toMatch(/捏/);
		const inside = hintText({ hands: false, sticks: true, inside: true });
		const orb = hintText({ hands: false, sticks: true, inside: false });
		[inside, orb].forEach((t)=>expect(t).toMatch(/扳机.*详情.*握把键.*摘.*连按两下.*锁定.*B \/ Y/));
		expect(inside).toMatch(/放大镜/);
		expect(orb).toMatch(/走进球里/);
		// 模块另给摇杆说法(天文馆):接在通用说法后面
		expect(hintText({ hands: false, sticks: true, extra: '某某' })).toMatch(/ · 某某$/);
		// 两行以内
		expect(hintLines(inside, 38, 1520).length).toBeLessThanOrEqual(2);
		// 空手的提示:两种语言都整句放得下,不截尾
		const { textWidth } = require('../xr/xrPanel');
		const fits = ()=>[{ hands: true }, { inside: true }, { inside: false }].forEach((o)=>hintLines(hintText(o), 38, 1520).forEach((ln)=>expect(textWidth(ln, 38)).toBeLessThanOrEqual(1520)));
		// 空手转动先教最灵的那个:握拳抓住天;拇指划留给第二页
		expect(hintText({ hands: true })).toMatch(/握拳.*转动.*双手.*放大.*往回拽/);
		expect(hintText({ hands: true })).not.toMatch(/拇指/);
		fits();
		// 英文界面
		setLang('en');
		fits();
		expect(hintText({ hands: false, sticks: true, inside: true })).toMatch(/Trigger.*details.*Grip.*hold.*lock.*B \/ Y: menu/);
		setLang('zh');
	});
	test('四个很长的命盘名:一起收窄、仍排在一行,后面的「模块」一行不被挤出板外', ()=>{
		const long = (k)=>({ id: `profile:${k}`, label: `一个特别特别特别长的命盘名字${k}`, active: k === 'a' });
		const st = {
			title: '天文馆', summary: 's', time: { steps: [{ id: 'time:-1d', label: '−1日' }, { id: 'time:+1d', label: '+1日' }] },
			play: [{ id: 'play:0', label: '暂停', active: true }, { id: 'play:1', label: '实时' }, { id: 'play:60', label: '60 倍' }, { id: 'play:3600', label: '3600 倍' }],
			profiles: ['a', 'b', 'c', 'd'].map(long),
			toggles: ['恒星', '星座连线', '星名', '银河', '地面', '大气', '地平', '黄道', '赤道', '二十八宿'].map((l, i)=>({ id: `toggle:${i}`, label: l, on: true })),
			modules: [{ id: 'module:planetarium', label: '天文馆', active: true }, { id: 'module:chart3d', label: '3D 星盘' }, { id: 'module:pdsphere', label: '主限法天球' }],
		};
		const lay = layoutPanel(st);
		expect(lay.overflow).toBe(false);
		const ps = lay.buttons.filter((b)=>b.id.startsWith('profile:'));
		expect(new Set(ps.map((b)=>b.y)).size).toBe(1);
		ps.forEach((b)=>{ expect(b.w).toBeLessThanOrEqual(480); expect(b.x + b.w).toBeLessThanOrEqual(PANEL_W - 40); });
		const mod = lay.buttons.find((b)=>b.id === 'module:pdsphere');
		expect(mod.y + mod.h).toBeLessThanOrEqual(lay.height);
	});
	test('命盘名放不下时省略号放中间、首尾都留(同一前缀的几个名字分得出来);其余按钮截尾', ()=>{
		const { fitText } = require('../xr/xrPanel');
		const g = { measureText: (t)=>({ width: Array.from(`${t}`).length * 10 }) };
		expect(fitText(g, '一个特别特别特别长的命盘名字乙', 90, true)).toBe('一个特别…盘名字乙');
		expect(fitText(g, '一个特别特别特别长的命盘名字丙', 90, true)).toBe('一个特别…盘名字丙');
		expect(fitText(g, '一个特别特别特别长的命盘名字乙', 90)).toBe('一个特别特别特别…');
		expect(fitText(g, '短名', 90, true)).toBe('短名');
	});
	test('应用那边异步改状态(组件 setState):按下亮完再读一次,开关不必等下一轮定时比对才变', ()=>{
		let on = false;
		const app = { getState: ()=>({ title: 't', toggles: [{ id: 'toggle:x', label: 'x', on }] }), act: ()=>{ setTimeout(()=>{ on = true; }, 0); } };
		const ctl = createPanelController({ app, local: {} });
		ctl.setOpen(true);
		const b = ctl.layout.buttons.find((x)=>x.id === 'toggle:x');
		ctl.click('panel', { u: (b.x + b.w / 2) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H });
		on = true;   // 异步提交落地
		ctl.tick(0.2);
		expect(ctl.state.toggles[0].on).toBe(true);
	});
	test('退出只在「更多」最底下:离收起、离别的按钮都远(防手抖误点)', ()=>{
		const st = { title: 't', module: 'chart3d', modules: [{ id: 'module:x', label: 'x' }], langs: [{ id: 'lang:zh', label: '中文' }], about: { rows: null } };
		expect(layoutPanel(st).buttons.some((x)=>x.id === 'exit')).toBe(false);
		const lay = layoutPanel({ ...st, tab: 'more' }), exit = lay.buttons.find((x)=>x.id === 'exit');
		lay.buttons.filter((b)=>b !== exit).forEach((b)=>expect([b.id, exit.y - (b.y + b.h) >= 20]).toEqual([b.id, true]));
		expect(exit.y - lay.buttons.find((x)=>x.id === 'close').y).toBeGreaterThan(200);
	});
	test('摆位:面板在视线下方、不挡地平线以上;把手在面板范围内(面板打开时把手藏起来)', ()=>{
		const { PANEL_POSE, HANDLE_POSE, PANEL_M } = require('../xr/xrPanel');
		const deg = (r)=>r * 180 / Math.PI;
		const top = deg(Math.atan2(PANEL_POSE.drop - PANEL_M.height / 2, PANEL_POSE.dist));
		expect(top).toBeGreaterThan(5);     // 板顶在视线下方 5° 以外
		const center = deg(Math.atan2(PANEL_POSE.drop, PANEL_POSE.dist));
		expect(center).toBeGreaterThan(15);
		expect(center).toBeLessThan(35);
		const handle = deg(Math.atan2(HANDLE_POSE.drop, HANDLE_POSE.dist));
		expect(handle).toBeGreaterThan(15);
		expect(handle).toBeLessThan(30);
	});
});

test('板高一样:内容少的页也不缩(换页时板边不跳),最底下透明的一截点不中', ()=>{
	const lay = layoutPanel({ title: '3D 星盘', modules: [{ id: 'module:chart3d', label: '3D 星盘', active: true }] });
	expect(lay.height).toBe(layoutPanel({ title: 't' }).height); expect(lay.height).toBeLessThan(PANEL_H);
	expect(onPanelBody(lay, 0.99)).toBe(true); expect(onPanelBody(lay, 0.05)).toBe(true);
	expect(onPanelBody(lay, 0.01)).toBe(false);
	expect(lay.overflow).toBe(false);
});

test('「菜单」把手只在人看着它时点得中:视线离它不到 HANDLE_GAZE_DEG 才算;量不出来不拦', ()=>{
	const head = { x: 0, y: 1.6, z: 0 };
	const handle = { x: 0, y: 1.0, z: -0.6 };   // 正前下方约 45°
	const toward = { x: 0, y: -0.6, z: -0.6 };
	expect(gazeNear(toward, head, handle)).toBe(true);
	expect(gazeNear({ x: 0, y: 0, z: -1 }, head, handle)).toBe(false);   // 平视前方:差 45°
	expect(gazeNear({ x: 0, y: 0.6, z: -0.8 }, head, handle)).toBe(false);   // 抬头看天
	const below = (deg)=>({ x: 0, y: -Math.sin(deg * Math.PI / 180), z: -Math.cos(deg * Math.PI / 180) });   // 平视往下 deg°
	expect(gazeNear(below(45 - (HANDLE_GAZE_DEG - 3)), head, handle)).toBe(true);    // 离把手差一点点
	expect(gazeNear(below(45 - (HANDLE_GAZE_DEG + 3)), head, handle)).toBe(false);
	expect(gazeNear(null, head, handle)).toBe(true);
	expect(gazeNear(toward, null, handle)).toBe(true);
	expect(gazeNear(toward, head, head)).toBe(true);
});
