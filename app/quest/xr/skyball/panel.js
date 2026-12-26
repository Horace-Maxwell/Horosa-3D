// 3D 星盘 · 菜单上的几页:时刻与播放、找、图层、画法与中心、量角。桌面版有的开关这里都有,改的是同一份设置(退出沉浸后平面那边也跟着变)。
// 面板只认得这几样(见 xrPanel.js):ball / run / time / play / find / places / toggleGroups(「显示」底下几小页)/ mag / presets / labels / read / style / over。
// over = 临时占住一页的小页:「时间」里拖时间;从外面看时的「看法与中心」(多几个固定看法),再进去是俯角与经度两根杆。
import { LAYER_GROUPS, LAYER_SETS, SPEEDS, STEPS, UPS, SPREADS, BACKDROPS, SKYBALL_PAGE_SETTINGS, layersOfSet, setOfLayers } from '../../../components/astro3d/skyball/settings';
import { STYLE_ARMILLARY, STYLE_PLAIN } from '../../../components/astro3d/astro3dMain/sceneConst';
import { ZODIAC } from '../../../components/planetarium/sky/lines';
import { PALACES } from '../../../components/astro3d/skyball/circles';
import { offsetText } from '../../../components/astro3d/skyball/SkyBall';
import { centreName } from '../../../components/astro3d/skyball/center';
import { mansionPinyin } from '../../../components/astro3d/skyball/names';
import { cardinals } from '../../../components/planetarium/sky/text';
import { timeAt } from '../../../components/planetarium/sky/observer';
import { L, getLang } from '../../questI18n';
import { backwards } from '../homePage';
import { turnRow } from '../xrPanel';
import { leaping } from './clock';
import { bodyName, poleList } from './writing';
import { say, modeOf } from './words';
import { viewName } from './viewpoints';
import { READ_ID, createReading } from './reading';
import { STYLE_ID, createStylePage } from './stylePage';
import { flatAct, flatItems, isFlatId } from '../flatDoor';

// 面板的格子窄:英文用短写法
const EN = {
	group: { '星与点': 'Sky', '圈与带': 'Circles', '中国星官': 'Chinese', '西方星座': 'Western', '名字与刻度': 'Names', '经纬网': 'Grids', '轨迹': 'Paths', '抬头看': 'Inside' },
	layer: {
		stars: 'Stars', milky: 'Milky Way', points: 'Nodes, points', aspects: 'Aspects', earth: 'Earth', subPoints: 'Ground points', minor: 'Asteroids', dso: 'Deep sky',
		zodiac: 'Zodiac', houses: 'Houses', horizon: 'Horizon', equator: 'Equator', meridian: 'Meridian', vertical: 'Prime vertical', poles: 'Poles', axis: 'Axis', galactic: 'Galactic', precession: 'Precession',
		mansions: 'Mansions', mansionLines: 'Mansion lines', virtualMansions: 'From Alkaid', dipper: 'Big Dipper', walls: 'Enclosures', asterisms: 'All figures',
		figures: 'Lines', bounds: 'Boundaries', starNames: 'Star names', ringNames: 'Circle names', degrees: 'Degrees', aspectMarks: 'Aspect signs', ticks: 'Ticks', numbers: 'Numbers',
		gridEcliptic: 'Ecliptic', gridEquator: 'Equatorial', gridHorizon: 'Alt-az', gridMansion: 'Mansion', gridGalactic: 'Galactic', trail: 'Picked body', analemma: 'Analemma', air: 'Daylight', land: 'Hills',
	},
	set: { full: 'Everything', chart: 'Chart only', naked: 'Naked eye', chinese: 'Chinese', western: 'Western', atlas: 'Coordinates' },
	speed: { real: '1×', minute: '1 min/s', six: '6 min/s', half: '30 min/s', two: '2 h/s', day: '1 d/s', week: '1 wk/s', month: '1 mo/s', year: '1 yr/s' },
	pace: { real: '1 s', minute: '1 min', six: '6 min', half: '30 min', two: '2 h', day: '1 day', week: '1 wk', month: '1 mo', year: '1 yr' },
	up: { zenith: 'Zenith up', pole: 'Pole up', ecliptic: 'Ecliptic pole up' }, spread: { far: 'True spacing', even: 'Even spacing' },
	bodyColor: { element: 'By element', own: 'Own colors', sign: 'By sign' }, backdrop: { night: 'Night blue', warm: 'Warm black', theme: 'App theme' },
};
const ZH = {
	speed: { real: '实时', minute: '1分/秒', six: '6分/秒', half: '半时/秒', two: '2时/秒', day: '1天/秒', week: '1周/秒', month: '1月/秒', year: '1年/秒' },
	pace: { real: '实时', minute: '1分', six: '6分', half: '30分', two: '2时', day: '1天', week: '1周', month: '1月', year: '1年' },
	up: { zenith: '头顶朝上', pole: '天极朝上', ecliptic: '黄极朝上' },
};
// 「每秒走」多少,写成一句话(首页播放那一颗的第二行)
const WORDS = {
	real: ['和真实时间一样快', 'Real time'], minute: ['每秒走 1 分钟', '1 minute per second'], six: ['每秒走 6 分钟', '6 minutes per second'], half: ['每秒走 30 分钟', '30 minutes per second'], two: ['每秒走 2 小时', '2 hours per second'],
	day: ['每秒走 1 天', '1 day per second'], week: ['每秒走 1 周', '1 week per second'], month: ['每秒走 1 个月', '1 month per second'], year: ['每秒走 1 年', '1 year per second'],
};
const PAGE = { '星与点': 'show', '轨迹': 'show', '抬头看': 'show', '西方星座': 'marks', '中国星官': 'marks', '圈与带': 'circles', '经纬网': 'circles', '名字与刻度': 'text' };
const ORDER = Object.keys(PAGE);
const SCALES = ['ticks', 'numbers'];      // 「名字与刻度」分两行:名字、刻度
const text = (kind, key, zh)=>L((ZH[kind] && ZH[kind][key]) || zh, (EN[kind] && EN[kind][key]) || zh);
/** 把手下的时刻牌上,播放的快慢怎么写 */
export const speedText = (key)=>text('speed', key, (SPEEDS.find((x)=>x.key === key) || {}).label || '');
export const CENTRES = ['geo', 'helio', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto'];
const CENTRE_BODY = { geo: 'Earth', helio: 'Sun', moon: 'Moon', mercury: 'Mercury', venus: 'Venus', mars: 'Mars', jupiter: 'Jupiter', saturn: 'Saturn', uranus: 'Uranus', neptune: 'Neptune', pluto: 'Pluto' };
export const MAGS = [3, 4, 5.2, 6.5];
const TEXT_SIZES = [[0.85, '小', 'Small'], [1, '标准', 'Standard'], [1.25, '大', 'Large'], [1.5, '特大', 'Extra large']];
const FIND = [['body', '星体', 'Bodies'], ['star', '亮星', 'Stars'], ['angle', '四轴与宫', 'Houses'], ['sign', '星座', 'Signs'], ['mansion', '宿', 'Mansions'], ['point', '极与方位', 'Compass']];
const ID = 'ball:';
const DAY = 24, NEAR = 0.04;      // 小时。拖时间的杆:左右各一天;离起盘不到两分半就算回到起盘(同桌面版 TimeBar)
const TRACK = `${ID}track:`;
// 「简洁」画法的显示开关:键与桌面版「显示设置」(Astro3DSettingsPanel)同一批,not = 存的是「隐藏…」。
// 「自动旋转」不出:它转的是平面上的镜头。outside = 只有从外面看得到的(站在球心时地球收起来了)
export const PLAIN_ROWS = [
	{ page: 'show', label: ['恒星', 'Stars'], items: [['星名', '恒星名称', 'Star names'], ['隐藏28宿距星', '二十八宿', 'Mansions', true], ['使用虚拟28宿', '虚拟距星', 'From Alkaid'], ['隐藏北极和北斗', '北极与北斗', 'Pole, Dipper', true], ['显示斗柄连线', '斗柄连线', 'Dipper handle'], ['隐藏其它恒星', '其他恒星', 'Other stars', true]] },
	{ page: 'show', label: ['地球', 'Earth'], outside: true, items: [['隐藏地球', '地球', 'Earth', true], ['地球自转轴', '自转轴', 'Axis'], ['隐藏地球附近星体', '星下点', 'Ground points', true]] },
	{ page: 'circles', label: ['盘面', 'Chart'], items: [['黄道盘', '黄道盘', 'Zodiac'], ['宫位线', '宫位', 'Houses'], ['经纬网', '经纬网', 'Grid'], ['天顶朝上', '天顶朝上', 'Zenith up']] },
	{ page: 'circles', label: ['圈', 'Circles'], items: [['地平圈', '地平圈', 'Horizon'], ['赤道圈', '赤道圈', 'Equator'], ['子午圈', '子午圈', 'Meridian'], ['卯酉圈', '卯酉圈', 'Prime vertical']] },
];
const JD_1970 = 2440587.5;
const BAYER = /^[α-ω][¹²³\d]* [A-Z]/i;      // 只有编号、没有名字的(α2 Cen = 南门二的伴星,同一处):不占「亮星」的格子

/** chart = 这一场沉浸里正在看的(见 chartTarget.js):{ look, engine(), plain(), centre(), setLook(), setCentre(), turn(ref), measuring(), setMeasure(on), outside(), say() } */
export function createBallPanel(chart){
	let cat = 'body', page = 0, sub = null, mid = 0, dragging = false, tilted = null;      // sub = 正占着一页的小页:'drag' / 'lean';mid = 拖杆正中是离起盘几小时;dragging = 正拖着时间;tilted = 正拖着的俯角 / 经度
	const save = (patch)=>{ const e = chart.engine(); if(e){ e.setSettings({ ...e.set, ...patch }); } SKYBALL_PAGE_SETTINGS.save(patch); };
	const looks = ()=>({ page: 'looks', pick: true, label: L('画法', 'Drawing'), items: [
		{ id: `${ID}look:${STYLE_ARMILLARY}`, label: L('浑天仪', 'Armillary sphere'), active: chart.look() === STYLE_ARMILLARY }, { id: `${ID}look:${STYLE_PLAIN}`, label: L('简洁', 'Plain'), active: chart.look() === STYLE_PLAIN },
	] });
	const places = ()=>CENTRES.map((k)=>({ id: `${ID}centre:${k}`, label: say(centreName(CENTRE_BODY[k])), active: chart.centre() === k }));

	const plainOf = ()=>(chart.look() === STYLE_PLAIN && chart.plain ? chart.plain() : null);
	const plainRows = ()=>{
		const a = plainOf();
		return !a || !a.chartOpt ? [] : PLAIN_ROWS.filter((r)=>!r.outside || chart.outside()).map((r)=>({ page: r.page, label: L(...r.label), items: r.items.map(([k, zh, en, not])=>({ id: `${ID}opt:${k}`, label: L(zh, en), on: not ? !a.chartOpt[k] : !!a.chartOpt[k] })) }));
	};

	// 正拖着时写要去的那一刻:人站在球里时天是慢慢跟上来的
	const offsetNow = (e)=>{ const h = chart.seeking ? chart.seeking() : null; return h === null || h === undefined ? e.offset : h; };
	const clockText = (e)=>{ const h = offsetNow(e), t = h === e.offset ? e.clock() : timeAt(e.sky.jd + h / 24, e.sky.base); if(leaping(e)){ return t.format(['month', 'year'].includes(e.set.speed) ? 'YYYY-MM' : 'YYYY-MM-DD'); }      // 快放:钟点与离起盘多远都跳得看不清,不写
		return `${t.format('YYYY-MM-DD HH:mm')}${h ? ` · ${offsetText(h)}` : ''}`; };
	const time = (e)=>({
		current: clockText(e), own: true, nowLabel: L('回到此刻', 'Go to now'),
		steps: [].concat(...['-', '+'].map((s)=>STEPS.map((x)=>({ id: `time:${s}ball:${x.key}`, label: x.label })))),      // 写成什么字由 homePage.js 管
	});
	const play = (e)=>[
		...SPEEDS.map((s)=>({ id: `${ID}play:${s.key}`, label: text('pace', s.key, s.label), active: e.playing && e.set.speed === s.key })),
		{ id: `${ID}play:back`, label: L('倒着走', 'Backwards'), active: e.back < 0 }, { id: `${ID}play:origin`, label: L('起盘时刻', 'Chart time'), active: !e.playing && Math.abs(e.offset) < 1e-6 },
	];
	const run = (e)=>{ const w = L(...(WORDS[e.set.speed] || [e.set.speed, e.set.speed])); return { on: !!e.playing, text: e.back < 0 ? backwards(w) : w, pick: `${ID}play:${e.set.speed}` }; };
	const choices = (e, key, list)=>list.map((x)=>({ id: `${ID}pick:${key}:${x.value}`, label: text(key, x.value, x.label), active: e.set[key] === x.value }));
	const groups = (e)=>{
		const away = chart.centre() !== 'geo', outside = chart.outside(), named = e.set.houseLabel !== 'number';
		const one = (r)=>({ id: `${ID}layer:${r.key}`, label: L(r.label, EN.layer[r.key] || r.label), on: !!e.set.layers[r.key] });
		return [looks(),
			// 「抬头看」那几样只在站在球心时有用,只在用得上时出
			...LAYER_GROUPS.filter((g)=>g.title !== '抬头看' || (!outside && !away)).slice().sort((x, y)=>ORDER.indexOf(x.title) - ORDER.indexOf(y.title)).map((g)=>(PAGE[g.title] !== 'text' ? [{ page: PAGE[g.title] || 'show', label: L(g.title, EN.group[g.title] || g.title), items: g.rows.map(one) }] : [
				{ page: 'text', label: L('名字', 'Names'), items: [...g.rows.filter((r)=>!SCALES.includes(r.key)).map(one), { id: `${ID}pick:houseLabel:${named ? 'number' : 'name'}`, label: L('宫写名字', 'House names'), on: named }] },
				{ page: 'text', label: L('刻度', 'Scales'), items: g.rows.filter((r)=>SCALES.includes(r.key)).map(one) },
			])),
		].flat();
	};
	// 「细调」头一页上的两行:底色,与竖轴(从外面看时)/ 星体的摆法(换了中心时)
	const fine = ()=>{
		const e = chart.look() === STYLE_ARMILLARY ? chart.engine() : null, away = chart.centre() !== 'geo';
		return !e ? [] : [{ label: L('底色', 'Backdrop'), seg: true, items: choices(e, 'backdrop', BACKDROPS) }, ...(away ? [{ label: L('摆法', 'Spacing'), seg: true, items: choices(e, 'spread', SPREADS) }] : (chart.outside() ? [{ label: L('竖轴', 'Axis'), seg: true, items: choices(e, 'up', UPS) }] : []))];
	};

	// ---------- 找 ----------
	let bright = null;      // 最亮的二十颗有名字的星:星表不变就不重挑
	const brightest = (e)=>{
		const d = e.catalog.tiers[0], lang = getLang();
		if(!d){ return []; }
		if(!bright || bright.d !== d || bright.lang !== lang){
			const order = Array.from({ length: d.count }, (_, i)=>i).sort((a, b)=>d.mag[a] - d.mag[b]).slice(0, 60), list = [];
			order.forEach((i)=>{ const ref = `s:0.${i}`, name = e.nameOf(ref, modeOf()); if(name && !BAYER.test(name) && list.length < 20){ list.push({ ref, name }); } });
			bright = { d, lang, list };
		}
		return bright.list;
	};
	const low = (e, ref)=>{ const v = e.where(ref); return !!v && v[2] < 0; };
	const items = (e, kind)=>{
		const one = (ref, label)=>({ id: `${ID}find:${ref}`, label, active: e.pick === ref, dim: chart.centre() === 'geo' && low(e, ref) }), mode = modeOf();
		if(chart.centre() !== 'geo'){ return e.around ? e.around.bodies.map((x)=>one(`b:${x.id}`, say(centreName(x.id)))) : []; }
		if(kind === 'star'){ return brightest(e).map((x)=>one(x.ref, x.name)); }
		if(kind === 'angle'){ return [['Asc', '上升', 'Ascendant'], ['Desc', '下降', 'Descendant'], ['MC', '中天', 'Midheaven'], ['IC', '天底', 'IC']].map(([id, zh, en])=>one(`x:${id}`, L(zh, en))).concat(e.now.cusps ? PALACES.map((p, i)=>one(`h:${i + 1}`, L(p, `${i + 1} ${say(p)}`))) : []); }
		if(kind === 'sign'){ return ZODIAC.map((z, i)=>one(`z:${i}`, say(z))); }
		if(kind === 'mansion'){ return (e.mansions || []).map((m)=>one(`m:${m.name}`, L(`${m.name}宿`, mansionPinyin(m.name)))); }
		if(kind === 'point'){
			// 黄极不管画没画都给;春分点桌面版也只有一个看法、没有记号
			const list = poleList(e).map(([id, name])=>[id, name]);
			[['en', '北黄极'], ['es', '南黄极']].forEach((x)=>{ if(!list.some((p)=>p[0] === x[0])){ list.push(x); } });
			const v = { id: `${ID}find:p:ve`, label: viewName('vernal'), active: !!chart.picked && chart.picked() === 'p:ve', dim: !!e.now && e.now.eclToHor[6] < 0 };
			return list.map(([id, name])=>one(`p:${id}`, say(name))).concat([v], cardinals(mode).map((w, i)=>one(`w:${i * 45}`, w)));
		}
		return (e.bodies || []).map((x)=>one(`b:${x.id}`, bodyName(x)));
	};
	const COLS = { zh: { body: 6, star: 5, angle: 4, sign: 4, mansion: 7, point: 5 }, en: { body: 4, star: 4, angle: 4, sign: 4, mansion: 7, point: 3 } };
	const pager = (at, pages)=>(pages > 1 ? [{ id: `${ID}findpage:-1`, label: '‹', off: at === 0 }, { id: `${ID}findpage:1`, label: L(`下一页 ${at + 1}/${pages}`, `Next ${at + 1}/${pages}`), off: at >= pages - 1 }] : []);
	const find = (e, shown)=>{
		const away = chart.centre() !== 'geo', cats = away ? FIND.slice(0, 1) : FIND, kind = away ? 'body' : cat, list = shown ? items(e, kind) : [];
		// 星体勾选得多(小行星、希腊点全开)时一页排不下:翻页
		const cols = (COLS[getLang()] || COLS.en)[kind], size = cols * 4, lost = chart.lost ? chart.lost() : null, pages = Math.max(1, Math.ceil(list.length / size)), at = Math.min(page, pages - 1);
		const lack = kind === 'star' && !e.catalog.tiers[0] ? (lost === 'stars' ? L('星表没取到', 'The star catalog did not load') : L('星表正在取…', 'Loading the star catalog…')) : (lost === 'sky' ? L('行星位置没取到', 'Planet positions did not load') : '');
		return {
			cats: cats.map(([k, zh, en])=>({ id: `${ID}findcat:${k}`, label: L(zh, en), active: k === kind })), items: list.slice(at * size, at * size + size), cols,
			bad: !!(lack && lost), note: lack || (chart.measuring() ? L('量角开着:再点两处,量它们相距多少度', 'Measuring: pick two points') : L('点一个就转过去看;暗的此刻在地平线下', 'Tap one to turn to it; dim ones are below the horizon')),
			actions: [...(lack && lost ? [{ id: `${ID}retry`, label: L('重试', 'Retry') }] : []), ...(away ? [] : [{ id: `${ID}measure`, label: L('量角度', 'Measure'), kind: 'toggle', on: chart.measuring() }]), ...pager(at, pages)],
		};
	};
	// 简洁画法:画着的星体、四轴,与几个看得出方向的点
	const plainFind = (shown)=>{
		const s = shown && chart.spots ? chart.spots() : null, has = chart.spots ? (s || { body: [], angle: [], point: [] }) : null;
		if(!has || (shown && !has.body.length)){ return undefined; }
		const cats = [['body', '星体', 'Bodies'], ['angle', '四轴', 'Angles'], ['point', '极与分点', 'Poles']].filter(([k])=>!shown || has[k].length), kind = cats.some((x)=>x[0] === cat) ? cat : 'body', cols = getLang() === 'zh' ? 5 : 4, size = cols * 4, list = has[kind], pages = Math.max(1, Math.ceil(list.length / size)), at = Math.min(page, pages - 1), now = chart.picked ? chart.picked() : null;
		return {
			cats: cats.map(([k, zh, en])=>({ id: `${ID}findcat:${k}`, label: L(zh, en), active: k === kind })), cols,
			items: list.slice(at * size, at * size + size).map((x)=>({ id: `${ID}find:${x.ref}`, label: x.name, active: now === `p:${x.ref.slice(2)}` })),
			note: L('点一个就转过去看', 'Tap one to turn to it'),
			actions: pager(at, pages),
		};
	};

	// ---------- 拖时间(同桌面版的时间滑杆:左右各一天,一格一分钟) ----------
	// 回到起盘就归中,可手还捏着时不归:面板每拖一下重排一回,正中一换,杆头上同一个位置就差出一天
	const centre = (h)=>{ if(Math.abs(h - mid) > DAY + 1e-6){ mid = Math.round(h / DAY) * DAY; } if(h === 0 && !dragging){ mid = 0; } return mid; };
	const pickHour = (v)=>{ const h = Math.round((mid - DAY + v * DAY * 2) * 60) / 60; return Math.abs(h) < NEAR ? 0 : h; };
	const slideTime = (v, phase)=>{
		const e = chart.engine(), done = phase === 'end' || phase === 'cancel';      // 没松手就丢了:停在最后拖到的那一刻
		dragging = false;
		if(!e || !e.sky){ return; }
		if(phase === 'start' && e.playing){ e.stop(); }      // 正中不重挑:捏住的是板上画着的那一段
		dragging = !done;
		const h = phase === 'cancel' ? offsetNow(e) : pickHour(v);
		if(chart.seek){ chart.seek(h, done); } else if(done){ e.setOffset(h); } else { e.scrub(h); }
	};
	const dragRows = (e)=>{
		const h = offsetNow(e), c = centre(h), nudge = (m)=>({ id: `${ID}nudge:${m}`, label: L(`${m < 0 ? '−' : '+'}${Math.abs(m) % 60 ? `${Math.abs(m)}分` : `${Math.abs(m) / 60}时`}`, `${m < 0 ? '−' : '+'}${Math.abs(m) % 60 ? `${Math.abs(m)}m` : `${Math.abs(m) / 60}h`}`), kind: 'plain' });
		const origin = play(e).find((x)=>x.id === `${ID}play:origin`), r = run(e);
		return [
			{ status: { big: clockText(e), sub: L('只转天,命盘不动', 'Turns the sky only; your chart stays as it is') }, items: [{ id: `${ID}back`, label: L('返回', 'Back'), back: true, title: L('拖动时间', 'Drag the time') }, origin, { id: 'now', label: L('回到此刻', 'Go to now') }] },
			{ label: L('拖动', 'Drag'), track: { id: `${TRACK}time`, value: (h - c + DAY) / (DAY * 2), text: h ? offsetText(h) : L('起盘时刻', 'Chart time') } },
			{ keys: [[-60, -10, -1, 1, 10, 60].map(nudge)] },
			{ keys: [[{ id: 'local:play', label: r.on ? L('暂停', 'Pause') : L('播放', 'Play'), icon: r.on ? 'pause' : 'play', sub: r.text, primary: true, span: 2 }]], units: 6, h: 112 },
			{ small: true, display: L('也可以在天上捏住太阳拖时刻、捏住月亮拖日期', 'Or hold the Sun in the sky to drag the time, the Moon for the date'), items: [] },
		];
	};

	// ---------- 从外面看时的「看法与中心」 ----------
	const degree = (v)=>`${v < 0 && Math.round(v) ? '−' : ''}${Math.abs(Math.round(v))}°`;
	const viewRows = ()=>{
		const p = sub === 'lean' && chart.pose ? chart.pose() : null, from = chart.views().map((k)=>({ id: `${ID}view:${k}`, label: viewName(k), kind: 'plain' })), presets = from.length ? { label: L('从哪看', 'From'), grid: { cols: 4 }, items: from } : null;
		if(p){
			const pitch = tilted && tilted.key === 'pitch' ? tilted.v : p.pitch, lon = tilted && tilted.key === 'lon' ? tilted.v : p.lon;
			return [
				{ label: L('俯角', 'Tilt'), track: { id: `${TRACK}pitch`, value: (pitch + 90) / 180, text: degree(pitch) } },
				{ label: L('经度', 'Longitude'), track: { id: `${TRACK}lon`, value: lon / 360, text: degree(lon) } }, presets,
				{ small: true, alignRight: true, display: L('只转面前这颗球;走进球里就摆平', 'This turns the globe only; it levels when you step inside'), items: [{ id: `${ID}level`, label: L('摆正', 'Level'), kind: 'plain' }, { id: `${ID}back`, label: L('返回', 'Back'), back: true, title: L('俯角与经度', 'Tilt and turn') }] }].filter(Boolean);
		}
		return [
			{ label: L('站在', 'Stand'), seg: true, tight: true, items: [{ id: 'view:inside', label: L('球心', 'Inside') }, { id: 'view:orb', label: L('捧在面前', 'Globe in front'), active: true }], after: [{ id: 'view:reset', label: L('摆正', 'Straighten') }, { id: `${ID}lean`, label: L('俯角', 'Tilt') }] },
			turnRow(), presets, { label: L('中心', 'Center'), grid: { cols: 6 }, items: places().map((x)=>({ ...x, kind: 'choice' })) },
		].filter(Boolean);
	};
	const slideView = (key, v, phase)=>{
		const to = Math.round(key === 'pitch' ? v * 180 - 90 : v * 360);
		tilted = phase === 'end' || phase === 'cancel' ? null : { key, v: to };
		if(phase !== 'cancel' && chart.lean){ chart.lean({ [key]: to }, phase === 'start'); }
	};
	const over = (tab, e)=>{
		const out = {};
		if(e && sub === 'drag'){ out.time = dragRows(e); }
		if(tab === 'view' && chart.outside() && chart.views && chart.pose){ out.view = viewRows(); }
		return Object.keys(out).length ? out : null;
	};

	// 换画法(或刚进来、第一种画法还没装好)那几拍:手里没有引擎,可原来那几页要照旧摆着、都点不着 —— 照「简洁」那样排的话,「加一小时」原地变成改出生时间。
	// 取不到行星位置的不算(lost):那时要能换个时刻再试
	let kept = null;      // 换之前那几页
	const busy = ()=>{ const e = chart.engine(); return !!(chart.swapping && chart.swapping()) || (chart.look() === STYLE_ARMILLARY && (!e || !e.now) && !(chart.lost && chart.lost())); };
	const stiff = (list)=>(list || []).map((x)=>({ ...x, off: true }));
	const waiting = (tab)=>{
		const { toggleGroups = [], find: f, ...was } = kept || {};
		return {
			...was, ...shared(tab), swapping: true, over: null, places: stiff(places()), placesLabel: L('中心', 'Center'), toggleGroups: [looks(), ...toggleGroups.filter((g)=>g.page !== 'looks').map((g)=>({ ...g, items: stiff(g.items) }))],
			...(was.mag ? { mag: stiff(was.mag), presets: stiff(was.presets) } : {}), ...(f ? { find: { ...f, items: [], actions: [], bad: false, note: L('正在换画法…', 'Switching the look…') } } : {}),
		};
	};
	const reading = createReading({ chart }), stylePage = createStylePage({ chart, save, looks: fine });
	const shared = (tab)=>({ flat: chart.services && (chart.services() || {}).flat ? flatItems(chart.services().flat) : null, read: { rows: tab === 'read' ? reading.rows() : null }, style: { rows: tab === 'style' ? stylePage.rows() : null } });
	const full = (tab)=>{
		const e = chart.engine();
		if(chart.look() !== STYLE_ARMILLARY || !e || !e.now){
			const list = plainOf() ? plainFind(tab === 'find') : undefined;
			return { ...shared(tab), toggleGroups: [looks(), ...plainRows()], places: places(), placesLabel: L('中心', 'Center'), ...(list ? { find: list } : {}), over: over(tab, null) };
		}
		const now = setOfLayers(e.set.layers);
		return {
			...shared(tab), over: over(tab, e), ball: true, run: run(e),
			time: time(e), play: play(e), find: find(e, tab === 'find'), places: places(), placesLabel: L('中心', 'Center'), toggleGroups: groups(e),
			mag: MAGS.map((m)=>({ id: `${ID}mag:${m}`, label: `${m}`, active: Math.abs(e.set.starLimit - m) < 0.05 })),
			presets: LAYER_SETS.map((s)=>({ id: `${ID}set:${s.key}`, label: L(s.label, EN.set[s.key] || s.label), active: now === s.key })),
		};
	};
	// 「名牌」一行:字的大小(简洁画法的名牌自己定大小,没有这一行)
	const labels = ()=>{ const e = chart.engine(); return chart.look() === STYLE_ARMILLARY && e ? TEXT_SIZES.map(([v, zh, en])=>({ id: `${ID}text:${v}`, label: L(zh, en), active: Math.abs(e.set.textSize - v) < 0.03 })) : []; };
	return {
		save,
		// 浑天仪有自己的时刻:「此刻」只把天转到现在,命盘不动(同天文馆);简洁画法没有,照旧交给应用另起一盘
		owns: (id)=>id.startsWith(ID) || isFlatId(id) || id.startsWith(READ_ID) || id.startsWith(STYLE_ID) || /^time:[+-]ball:/.test(id) || id === 'local:play' || (id === 'now' && !!chart.engine()),
		// 应用那边照 swapping 把首页与「时间」页上的几颗按住(见 homePage.js)
		pages(tab){
			if(busy()){ return waiting(tab); }
			kept = full(tab);
			return kept;
		},
		labels,
		shown(tab, again){ const s = chart.services && chart.services(); if(tab === 'home' && s && s.flat){ s.flat.warm(); } if(again){ return; } if(tab === 'find'){ page = 0; } sub = null; tilted = null; },      // again = 收一下又打开:还在原来那一张小页
		fresh(){ sub = null; tilted = null; reading.shut(); stylePage.shut(); },      // 菜单回了首页:小页都收起
		slide(id, value, phase){
			if(id.startsWith(STYLE_ID)){ stylePage.slide(id, value, phase); return; }
			if(!id.startsWith(TRACK)){ return; }
			const key = id.slice(TRACK.length);
			if(key === 'time'){ slideTime(value, phase); } else { slideView(key, value, phase); }
		},
		act(id){
			if(isFlatId(id)){ flatAct((chart.services() || {}).flat, id); return; }
			if(id.startsWith(READ_ID)){ reading.act(id); return; }
			if(id.startsWith(STYLE_ID)){ stylePage.act(id); return; }
			const e = chart.engine(), m = /^time:([+-])ball:(.+)$/.exec(id);
			if(id === 'now'){
				if(e && e.sky){ e.stop(); e.setOffset((Date.now() / 86400000 + JD_1970 - e.sky.jd) * 24); }
				return;
			}
			if(m){
				if(!e){ return; }
				const was = e.set.step;
				// 桌面版的一步走多少记在设置里:借来走一步,不改它记着的那一档
				e.set = { ...e.set, step: m[2] };
				try{ e.step(m[1] === '-' ? -1 : 1); }finally{ e.set = { ...e.set, step: was }; }
				if(m[2] === 'sidereal'){ chart.say(L('一恒星日:星星回到原处,太阳挪一度', 'One star day: the stars come back, the Sun moves 1°')); }
				return;
			}
			if(id === 'local:play'){ if(e){ if(e.playing){ e.stop(); }else{ e.play(true); } } return; }      // 照记着的快慢、方向接着走
			const [, kind, rest] = /^ball:([a-zA-Z]+):?(.*)$/.exec(id) || [];
			if(kind === 'look'){ chart.setLook(rest); return; }
			if(kind === 'centre'){ chart.setCentre(rest); return; }
			if(kind === 'opt'){
				const a = plainOf(), key = `${id}`.slice(`${ID}opt:`.length);
				if(a){ a.applyOption(key, !a.chartOpt[key]); }      // 存的是「隐藏…」的也一样:点一下就反过来
				return;
			}
			if(kind === 'lean'){ sub = 'lean'; return; }
			if(kind === 'back'){ sub = null; tilted = null; return; }
			if(kind === 'view'){ if(chart.view){ chart.view(rest); } return; }
			if(kind === 'level'){ if(chart.level){ chart.level(); } return; }
			if(kind === 'findcat'){ cat = rest; page = 0; return; }
			if(kind === 'findpage'){ page = Math.max(0, page + Number(rest)); return; }
			if(kind === 'find'){ chart.turn(rest); return; }
			if(!e){ return; }
			if(kind === 'drag'){ sub = 'drag'; return; }
			if(kind === 'nudge'){ e.stop(); e.setOffset(Math.round((offsetNow(e) * 60) + Number(rest)) / 60); return; }
			if(kind === 'retry'){ if(chart.retry){ chart.retry(); } return; }
			if(kind === 'layer'){ SKYBALL_PAGE_SETTINGS.saveMapEntry('layers', rest, !e.set.layers[rest]); e.setSettings({ ...e.set, layers: { ...e.set.layers, [rest]: !e.set.layers[rest] } }); }
			else if(kind === 'set'){ save({ layers: layersOfSet(rest) }); }
			else if(kind === 'mag'){ save({ starLimit: Number(rest) }); if(!e.set.layers.stars){ save({ layers: { ...e.set.layers, stars: true } }); } }
			else if(kind === 'text'){ save({ textSize: Number(rest) }); }
			else if(kind === 'pick'){ const [k, v] = rest.split(':'); save({ [k]: v }); }
			else if(kind === 'measure'){ chart.setMeasure(!chart.measuring()); }
			else if(kind === 'play'){
				if(rest === 'back'){ e.reverse(); }
				else if(rest === 'origin'){ e.stop(); e.setOffset(0); }
				else { save({ speed: rest }); if(!e.playing){ e.play(true); } }
			}
		},
	};
}
