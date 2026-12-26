// 3D 星盘 · 「显示」里的「细调」:画哪些星体与希腊点、盘面选项、容许度、恒星、大小、颜色、恢复默认、慢慢转。
// 桌面版散在三处(页头「显示星体」、星盘设置、显示设置),头显里合成一页;范围、档位、缺省都照桌面版,改的也是同一份设置,退出后平面跟着变。
//   createStylePage({ chart, save, looks }) → { rows(), act(id), slide(id, 0–1, 'start' | 'move' | 'end' | 'cancel') }
// chart、save 见 panel.js;looks() = 细调头一页上的底色、竖轴 / 摆法两行(也在 panel.js 里管)。点进里头的一页,左上角是「返回」(back,见 xrPanel.js)。
// 拖着杆只试看,松手才存;放弃(没松手就丢了)就回到拖之前。面板一秒重排几次:单子只排一回,记着。
import * as AstroConst from '../../../constants/AstroConst';
import * as AstroText from '../../../constants/AstroText';
import { buildLotGroups, buildPlanetGroups } from '../../../components/astro/PlanetSelector';
import { BODY_COLORS, LAYER_DEFAULTS, SLIDERS, SKYBALL_PAGE_SETTINGS } from '../../../components/astro3d/skyball/settings';
import { AMBIENT_INTENSITY_DEFAULT } from '../../../components/astro3d/astro3dMain/sceneConst';
import { shortNameOf } from '../../../components/astro3d/skyball/chartSky';
import { L, getLang } from '../../questI18n';
import { CHART_PREFS_DEFAULT, chartPrefs } from '../../chartPrefs';
import { bodyEnglish } from './words';

export const STYLE_ID = 'style:';
const ARM_MS = 6000, DRAFT_MS = 50, LINES = 4;
const id = (x)=>`${STYLE_ID}${x}`;
const NAMES = { bodies: ['星体', 'Bodies'], lots: ['希腊点', 'Greek lots'], chart: ['盘面', 'Chart lines'], orbs: ['容许度', 'Orbs'], stars: ['恒星', 'Stars'], sizes: ['大小', 'Sizes'], colors: ['颜色', 'Colors'] };
const backTo = (view)=>({ id: id('back'), label: L('返回', 'Back'), back: true, title: L(...NAMES[view]) });
const foot = (note, items)=>({ label: '', display: note, small: true, alignRight: true, items: items.map((x)=>({ kind: 'plain', ...x })) });
const { CHART_ASP_LINES: LINES_ON, CHART_ANGLELINE: AXES, CHART_PLANETCOLORWITHSIGN: BY_SIGN, CHART_THREEPLANETASP: OUTER, CHART_GLYPH_ONLY: GLYPH } = AstroConst;

// ---------- 星体与希腊点:分组照桌面版 PlanetSelector ----------
const GROUP_EN = { seven: 'Sun to Saturn', outer: 'Outer', nodes: 'Nodes', angles: 'Angles', asteroids: 'Asteroids', midpoints: 'Midpoints', rest: 'Other', hermetic: 'Hermetic', planet: 'Planetary', arabic: 'Arabic' };
const BODY_EN = { 'North Node': 'North Node', [AstroConst.MOONSUN]: 'Sun / Moon', [AstroConst.SATURNMARS]: 'Mars / Saturn', [AstroConst.JUPITERVENUS]: 'Venus / Jupiter', [AstroConst.PARS_FORTUNA]: 'Fortune' };
const LOT_EN = { [AstroConst.PARS_SONS]: 'Children', [AstroConst.PARS_SONS_VALENS]: 'Sons', [AstroConst.PARS_WEDDING_MALE]: 'Wedding, men', [AstroConst.PARS_WEDDING_FEMALE]: 'Wedding, women', [AstroConst.PARS_WEDDING_DOROTHEAN]: 'Wedding, any' };
const nameOf = (key, kind)=>{
	if(getLang() === 'zh'){ return kind === 'lots' ? AstroText.AstroTxtMsg[key] || key : shortNameOf(key); }
	return kind === 'lots' ? LOT_EN[key] || key.replace(/^Pars /, '') : BODY_EN[key] || bodyEnglish(key);
};
const KIND = {
	bodies: { prefs: 'planets', verb: 'b', cols: ()=>(getLang() === 'zh' ? 6 : 4), groups: ()=>buildPlanetGroups().filter((g)=>!g.locked) },
	lots: { prefs: 'lots', verb: 'l', cols: ()=>4, groups: buildLotGroups },
};
const lists = {};      // 分好的组与名字:换了语言才重排
function groupsOf(view){
	const lang = getLang(), key = `${view}|${lang}`;
	if(!lists[key]){ lists[key] = KIND[view].groups().map((g)=>({ key: g.key, label: lang === 'zh' ? g.title : GROUP_EN[g.key] || g.key, items: g.items.map((k)=>({ k, label: nameOf(k, view) })) })); }
	return lists[key];
}
const chosen = (view)=>{ const on = new Set(chartPrefs.get()[KIND[view].prefs]); return groupsOf(view).reduce((n, g)=>n + g.items.filter((x)=>on.has(x.k)).length, 0); };
const FOUR = [AstroConst.CERES, AstroConst.PALLAS, AstroConst.JUNO, AstroConst.VESTA];
const flag = (x)=>chartPrefs.get().display.includes(x);

// ---------- 容许度:与桌面版 AstroOrbSetting 同一张表(那个文件带着整套请求代码,不引;单测对着它比) ----------
export const ORBS = [['Sun', 15], ['Moon', 12], ['Mercury', 7], ['Venus', 8], ['Mars', 8], ['Jupiter', 9], ['Saturn', 9], ['Uranus', 5], ['Neptune', 5], ['Pluto', 5], ['North Node', 12]];
export const CLASSICAL = { Sun: 15, Moon: 12, Mercury: 7, Venus: 7, Mars: 8, Jupiter: 9, Saturn: 9 };
const ORB_OF = new Map(ORBS);
const orbName = (k)=>(getLang() === 'zh' ? shortNameOf(k) : (k === 'North Node' ? 'N. Node' : k));

// ---------- 颜色 ----------
export const SWATCHES = [
	['白', 'White', '#ffffff'], ['米白', 'Cream', '#f3e7cf'], ['冰蓝', 'Ice', '#cfe6f5'], ['银', 'Silver', '#c3c8cf'], ['灰', 'Gray', '#8b8f96'], ['褐', 'Umber', '#8a6a4a'],
	['麦黄', 'Straw', '#f2dc8c'], ['金', 'Gold', '#d8ab52'], ['铜', 'Copper', '#c47a45'], ['橙', 'Orange', '#f0923c'], ['珊瑚', 'Coral', '#ef7f6d'], ['红', 'Red', '#d64541'],
	['粉', 'Pink', '#f0a6c0'], ['紫', 'Violet', '#a48be0'], ['蓝', 'Blue', '#5a8dee'], ['天蓝', 'Sky', '#7cc4f0'], ['青', 'Teal', '#4fb9ae'], ['绿', 'Green', '#7fbf6b'],
	['黑', 'Black', '#000000'], ['夜蓝', 'Night', '#0b1226'], ['松绿', 'Pine', '#0f2620'], ['深紫', 'Plum', '#21142f'], ['暖黑', 'Soot', '#17120d'], ['纸', 'Paper', '#efe6d4'],
];
// 桌面版颜色那几格:浑天仪五样,简洁画法四样(它不画日晕)
const PARTS = {
	ball: [['back', '背景', 'Backdrop'], ['line', '线条', 'Lines'], ['text', '文字', 'Text'], ['glow', '日晕', 'Sun glow'], ['star', '恒星', 'Stars']],
	plain: [['星盘背景', '背景', 'Backdrop'], ['天球线条颜色', '线条', 'Lines'], ['文本颜色', '文字', 'Text'], ['环境光颜色', '恒星', 'Stars']],
};
/** 色点只认六位的写法 */
export const hex6 = (v)=>{
	const t = `${typeof v === 'number' ? `#${v.toString(16).padStart(6, '0')}` : v || ''}`, m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(t);
	if(m){ return `#${m.slice(1, 4).map((x)=>Math.min(255, Number(x)).toString(16).padStart(2, '0')).join('')}`; }
	return /^#[0-9a-f]{6}/i.test(t) ? t.slice(0, 7).toLowerCase() : null;
};

// ---------- 拖杆 ----------
const pct = (max)=>(v)=>`${Math.round(v / max * 100)}%`;
const BALL_NAMES = { textSize: ['字的大小', 'Text'], bodySize: ['行星大小', 'Planets'], starLimit: ['画到几等', 'Faintest'], starSize: ['恒星大小', 'Size'], starLight: ['恒星亮度', 'Light'], starShell: ['恒星远近', 'Distance'], glow: ['日晕亮度', 'Sun glow'] };
const PLAIN_SLIDERS = {      // 桌面版 Astro3DSettingsPanel 的那三根;镜头的四根转的是平面上的镜头,头显里人自己走动、转头
	'环境光强度': { name: ['恒星亮度', 'Light'], min: 0, max: 0.3, step: 0.01, def: AMBIENT_INTENSITY_DEFAULT, fmt: pct(0.3) },
	'恒星半径': { name: ['恒星大小', 'Size'], min: 0.5, max: 8, step: 0.1, def: 1.5, fmt: pct(1.5) },
	'恒星距离行星圈': { name: ['恒星远近', 'Distance'], min: 0, max: 500, step: 5, def: 50, fmt: (v)=>`${Math.round(v)}` },
};
const snap = (d, t)=>+(Math.min(d.max, d.min + Math.round(Math.max(0, Math.min(1, t)) * (d.max - d.min) / d.step) * d.step)).toFixed(4);

export function createStylePage({ chart, save, looks = ()=>[], now = ()=>performance.now() }){
	const st = { view: 'home', group: {}, page: 0, part: {}, body: 'Sun', armed: null, drag: null };
	const ball = ()=>(chart.engine ? chart.engine() : null), plain = ()=>{ const a = chart.plain ? chart.plain() : null; return a && a.chartOpt ? a : null; };
	const main = ()=>{ const m = chart.main ? chart.main() : null; return m && m.props && m.props.onChange ? m : null; };
	const armed = (what)=>!!st.armed && st.armed.what === what && now() - st.armed.at < ARM_MS;
	const go = (view)=>{ st.view = view; st.page = 0; st.armed = null; };
	const changed = ()=>{ if(chart.check){ chart.check(); } };      // 开着的卡片说的那样东西没了:收起来
	// 浑天仪上「选中的那颗」总会画(一开场就算选中了太阳,桌面版右栏要先说它):去掉的正是它,就先放开,不然点了没有动静
	const put = (prefs, next)=>{
		const e = ball(), k = e && `${e.pick || ''}`.indexOf('b:') === 0 ? e.pick.slice(2) : null;
		if(k && chartPrefs.get()[prefs].includes(k) && !next.includes(k)){ e.focus = false; e.pick = null; }
		chartPrefs.set({ [prefs]: next }); changed();
	};

	// ---------- 容许度 ----------
	const field = (k)=>{ const m = main(), f = m && m.props.fields && m.props.fields[k]; return f ? f.value : undefined; };
	const ownOrbs = ()=>{ const v = field('orbs'); return v && typeof v === 'object' ? v : {}; };
	const orbOf = (k)=>{ const v = ownOrbs()[k]; return v === undefined || v === null ? ORB_OF.get(k) : Number(v); };
	const scaleNow = ()=>Number(field('orbScale')) || 1;
	// 只交与缺省不同的几颗;一颗都没改、倍数是 1 就都不交(引擎照旧用自己的表)
	const sendOrbs = (orbs, scale)=>{
		const m = main(), out = {};
		ORBS.forEach(([k, def])=>{ if(orbs[k] !== undefined && orbs[k] !== null && Number(orbs[k]) !== def){ out[k] = Number(orbs[k]); } });
		if(m){ m.props.onChange({ orbs: Object.keys(out).length ? out : null, orbScale: scale === 1 ? null : scale }); }
	};

	// ---------- 每根杆:怎么读、怎么试看、怎么定下 ----------
	const ballSet = (k, v)=>{ const e = ball(); if(e){ e.setSettings({ ...e.set, [k]: v }); } };
	const sliderOf = (key)=>{
		const def = SLIDERS.find((s)=>s.key === key);
		if(def){ return { ...def, label: null, name: BALL_NAMES[key], get: ()=>(ball() ? Number(ball().set[key]) : null), draft: (v)=>ballSet(key, v), commit: (v)=>save({ [key]: v }) }; }
		if(PLAIN_SLIDERS[key]){
			return { ...PLAIN_SLIDERS[key], get: ()=>{ const a = plain(), v = a && Number(a.chartOpt[key]); return a ? (Number.isFinite(v) ? v : PLAIN_SLIDERS[key].def) : null; },
				draft: (v)=>{ const a = plain(); if(a){ (a.tryOption || a.applyOption).call(a, key, v); } }, commit: (v)=>{ const a = plain(); if(a){ a.applyOption(key, v); } } };
		}
		if(key === 'orb'){ return { name: ['容许度', 'Orb'], min: 1, max: 10, step: 0.5, fmt: (v)=>`${v}°`, get: ()=>(ball() ? Number(ball().set.orb) : null), draft: (v)=>ballSet('orb', v), commit: (v)=>save({ orb: v }) }; }
		// 这两根要重新排盘:松手才算
		if(key === 'orbScale'){ return { name: ['整体缩放', 'All'], min: 0.5, max: 2.5, step: 0.1, fmt: (v)=>`${v}×`, get: ()=>(main() ? scaleNow() : null), commit: (v)=>sendOrbs(ownOrbs(), v) }; }
		if(key === 'orbBody'){ return { label: orbName(st.body), min: 0, max: 30, step: 0.5, fmt: (v)=>`${v}°`, get: ()=>(main() ? orbOf(st.body) : null), commit: (v)=>sendOrbs({ ...ownOrbs(), [st.body]: v }, scaleNow()) }; }
		return null;
	};
	const track = (key)=>{
		const d = sliderOf(key), { drag } = st, v = drag && drag.key === key ? drag.v : d.get();
		return v === null ? null : { label: d.label || L(...d.name), track: { id: id(`s:${key}`), value: Math.max(0, Math.min(1, (v - d.min) / (d.max - d.min))), text: d.fmt(v) } };
	};
	// 拖着时隔一小会儿才试一回(浑天仪要重排字);手停住了,最后那一下由下一回重排面板补上
	const tryOut = (force)=>{
		const { drag } = st, t = now();
		if(!drag || !drag.d.draft || drag.shown === drag.v || (!force && t - drag.at < DRAFT_MS)){ return; }
		drag.at = t; drag.shown = drag.v; drag.d.draft(drag.v);
	};

	// ---------- 各小页 ----------
	const home = (e)=>{
		const card = (view, sub)=>({ id: id(`go:${view}`), label: L(...NAMES[view]), sub, kind: 'card' }), many = (view)=>L(`选了 ${chosen(view)} 个`, `${chosen(view)} chosen`), sure = armed('reset');
		const cards = [
			card('bodies', many('bodies')), card('lots', many('lots')), card('chart', L('相位线、度数', 'Aspects, degrees')), card('orbs', L('多近才连线', 'How close counts')),
			card('stars', L('亮度、大小、远近', 'Light and size')), e ? card('sizes', L('字、行星、日晕', 'Text and planets')) : null, card('colors', L('背景、线条、文字', 'Lines, text, stars')),
		].filter(Boolean);
		const spins = chart.outside() && (!e || chart.centre() === 'geo'), spin = { id: id('spin'), label: L('慢慢转', 'Turn slowly'), kind: 'toggle', on: e ? !!e.set.spin : !!plain().chartOpt['摄像机旋转'] }, own = looks();
		// 「慢慢转」跟在最后一行(竖轴)后头;没有那几行的(简洁画法)自己占一行
		if(spins && own.length){ own[own.length - 1] = { ...own[own.length - 1], after: [spin] }; }
		return [
			{ grid: { cols: 4, rows: 2, h: 104 }, items: cards }, ...own,
			spins && !own.length ? { label: L('转动', 'Turning'), items: [spin] } : null,
			foot(sure ? L('大小、颜色、开关都回到默认;选了哪些星不动', 'Resets sizes, colors and switches. Chosen bodies stay.') : '', [{ id: id('reset'), label: sure ? L('再点一下', 'Sure?') : L('全部恢复默认', 'Restore defaults'), ...(sure ? { armed: true } : {}) }]),
		];
	};
	const pick = (view, e)=>{
		const { prefs, verb, cols } = KIND[view], groups = groupsOf(view), g = groups.find((x)=>x.key === st.group[view]) || groups[0], n = cols(), size = n * LINES, pages = Math.ceil(g.items.length / size), at = Math.max(0, Math.min(st.page, pages - 1)), on = new Set(chartPrefs.get()[prefs]);
		const away = chart.centre() !== 'geo', has = (list)=>g.items.some((x)=>list.includes(x.k)), { layers } = e ? e.set : {}, more = [];
		let note = '';
		if(away){ note = L('换了中心,只画行星', 'Seen from elsewhere, only planets are drawn'); }
		else if(view === 'lots' && !e){ note = L('希腊点只画在浑天仪上', 'Lots are drawn on the armillary sphere only'); }
		else if(e && !layers.points && (view === 'lots' || g.key === 'nodes' || g.key === 'midpoints')){ note = L('「交点与虚点」关着', 'Nodes and points are off'); more.push({ id: id('layer:points'), label: L('打开', 'Turn on') }); }
		else if(e && layers.minor && has(FOUR)){ note = L('「小行星」开着:谷神、智神、婚神、灶神总会画', 'Asteroids are on: the main four always show'); }
		else if(g.key === 'angles' && (e || flag(AXES))){ note = L('四轴总会画出来', 'The four angles always show'); }
		else if(g.key === 'hermetic'){ note = L('福点在「星体」的「四轴与敏感点」里', 'Fortune is under Bodies, Angles'); }
		return [
			{ seg: true, items: groups.map((x)=>({ id: id(`group:${view}:${x.key}`), label: x.label, active: x === g })) },
			{ grid: { cols: n, rows: LINES, h: 84 }, items: g.items.slice(at * size, at * size + size).map((x)=>({ id: id(`${verb}:${x.k}`), label: x.label, kind: 'toggle', on: on.has(x.k) })) },
			foot(note, [...more, { id: id(`all:${view}`), label: L('全选', 'All') }, { id: id(`none:${view}`), label: L('清空', 'None') }, { id: id(`def:${view}`), label: L('默认', 'Default') },
				...(pages > 1 ? [{ id: id('page:-1'), label: '‹', off: at === 0 }, { id: id('page:1'), label: L(`下一页 ${at + 1}/${pages}`, `Next ${at + 1}/${pages}`), off: at >= pages - 1 }] : []), backTo(view)]),
		];
	};
	const chartRows = (e)=>{
		const tog = (key, label, on)=>({ id: id(key), label, kind: 'toggle', on }), layer = (k)=>!!(e && e.set.layers[k]), three = chartPrefs.get().planets.some((k)=>AstroConst.THREE_PLANETS.has(k));
		return [
			{ label: L('画什么', 'Draw'), items: e
				? [tog('layer:aspects', L('相位线', 'Aspect lines'), layer('aspects')), tog('layer:aspectMarks', L('相位符号', 'Aspect signs'), layer('aspectMarks')), tog('layer:degrees', L('行星度数', 'Degrees'), layer('degrees'))]
				: [tog(`flag:${LINES_ON}`, L('相位线', 'Aspect lines'), flag(LINES_ON)), tog(`flag:${AXES}`, L('四角连线', 'Angle lines'), flag(AXES)), tog(`flag:${GLYPH}`, L('行星度数', 'Degrees'), !flag(GLYPH))] },
			e ? { label: L('星体颜色', 'Planets'), seg: true, items: BODY_COLORS.map((x)=>({ id: id(`color:${x.value}`), label: L(x.label, { element: 'By element', own: 'Own colors', sign: 'By sign' }[x.value] || x.label), active: e.set.bodyColor === x.value })) }
				: { label: L('星体颜色', 'Planets'), items: [tog(`flag:${BY_SIGN}`, L('与落座同色', 'Color of their sign'), flag(BY_SIGN))] },
			{ label: L('三王星', 'Outer'), items: [tog(`flag:${OUTER}`, L('三王星之间也连线', 'Outer planet aspects'), flag(OUTER))] },
			foot(flag(OUTER) && !three ? L('天王、海王、冥王要先在「星体」里选上', 'Choose Uranus, Neptune or Pluto under Bodies first') : '', [{ id: id('def:chart'), label: L('默认', 'Default') }, backTo('chart')]),
		];
	};
	const orbRows = (e)=>{
		const own = e && !e.set.chartOrbs, back = backTo('orbs'), top = e ? { label: L('容许度', 'Orbs'), seg: true, items: [{ id: id('orbs:chart'), label: L('照命盘', 'As in the chart'), active: !own }, { id: id('orbs:own'), label: L('统一一个数', 'One for all'), active: !!own }] } : null;
		if(own){ return [top, track('orb'), foot(L('相差在这么多度以内就连线', 'Lines join bodies within this many degrees'), [back])]; }
		if(!main()){ return [top, foot(L('这会儿改不了命盘的容许度', 'The chart’s orbs can’t be changed now'), [back])]; }
		return [top, track('orbScale'),
			{ grid: { cols: 6, rows: 2, h: 96 }, items: ORBS.map(([k])=>({ id: id(`orb:${k}`), label: orbName(k), sub: `${st.drag && st.drag.key === 'orbBody' && st.body === k ? st.drag.v : orbOf(k)}°`, kind: 'choice', active: st.body === k })) },
			track('orbBody'),
			foot(e && Math.abs(e.offset) > 1e-6 ? L('天转到了别的时刻:连线按默认的容许度', 'Away from the chart’s time, default orbs apply') : L('松手后重新排盘', 'The chart is recast when you let go'), [{ id: id('classical'), label: L('古典半径', 'Classical') }, { id: id('def:orbs'), label: L('默认', 'Default') }, back])];
	};
	const starRows = (e)=>{
		const a = plain(), dark = e ? !e.set.layers.stars : a.chartOpt['隐藏其它恒星'] && a.chartOpt['隐藏28宿距星'] && a.chartOpt['隐藏北极和北斗'];
		return [...(e ? ['starLimit', 'starSize', 'starLight', 'starShell'] : ['环境光强度', '恒星半径', '恒星距离行星圈']).map(track),
			foot(dark ? L('恒星这会儿没有画', 'Stars are hidden now') : (chart.outside() ? '' : L('远近要从外面看才看得出', 'Distance only shows from outside')), [...(dark ? [{ id: id('layer:stars'), label: L('画出来', 'Show them') }] : []), backTo('stars')])];
	};
	const colorRows = (e)=>{
		const a = plain(), kind = e ? 'ball' : 'plain', parts = PARTS[kind], part = parts.find((p)=>p[0] === st.part[kind]) || parts[0];
		const auto = a ? { '星盘背景': (a.pal || {}).bgPlain, '天球线条颜色': (a.pal || {}).line, '文本颜色': (a.pal || {}).text, '环境光颜色': '#ffffff' } : {};
		const mine = (k)=>(e ? hex6((e.set.colors || {})[k]) : hex6(k === '环境光颜色' && hex6(a.chartOpt[k]) === '#ffffff' ? null : a.chartOpt[k])), shown = (k)=>mine(k) || hex6(e ? e.colorNow(k) : auto[k]), cur = mine(part[0]);
		return [
			{ label: L('哪一样', 'Which'), seg: true, items: parts.map(([k, zh, en])=>({ id: id(`part:${k}`), label: L(zh, en), active: k === part[0], ...(shown(k) ? { swatch: shown(k) } : {}) })) },
			{ grid: { cols: 6, rows: 4, h: 84 }, items: SWATCHES.map(([zh, en, hex])=>({ id: id(`hue:${hex}`), label: L(zh, en), swatch: hex, kind: 'choice', active: cur === hex })) },
			foot(cur ? (SWATCHES.some((s)=>s[2] === cur) ? '' : L(`现在是 ${cur}`, `Now ${cur}`)) : L('现在是默认的颜色', 'Using the default color'), [{ id: id('hue:'), label: L('默认', 'Default') }, backTo('colors')]),
		];
	};

	return {
		rows(){
			const e = ball();
			if(!e && !plain()){ return [{ text: [L('正在换画法…', 'Switching the look…')], size: 36, h: 84 }]; }
			tryOut(false);
			const view = st.view === 'sizes' && !e ? 'home' : st.view;
			const made = view === 'bodies' || view === 'lots' ? pick(view, e) : view === 'chart' ? chartRows(e) : view === 'orbs' ? orbRows(e) : view === 'stars' ? starRows(e) : view === 'colors' ? colorRows(e)
				: view === 'sizes' ? [...['textSize', 'bodySize', 'glow'].map(track), foot('', [backTo('sizes')])] : home(e);
			return made.filter(Boolean);
		},
		shut(){ go('home'); },      // 菜单回了首页:回到头一张
		act(full){
			const key = `${full}`.startsWith(STYLE_ID) ? `${full}`.slice(STYLE_ID.length) : `${full}`, cut = key.indexOf(':'), verb = cut < 0 ? key : key.slice(0, cut), arg = cut < 0 ? '' : key.slice(cut + 1), e = ball(), a = plain();
			if(verb === 'go'){ go(arg); }
			else if(verb === 'back'){ go('home'); }
			else if(verb === 'group'){ const [view, g] = arg.split(':'); st.group[view] = g; st.page = 0; }
			else if(verb === 'page'){ st.page = Math.max(0, st.page + Number(arg)); }
			else if(verb === 'part'){ st.part[e ? 'ball' : 'plain'] = arg; }
			else if(verb === 'orb'){ if(ORB_OF.has(arg)){ st.body = arg; } }
			else if(verb === 'b' || verb === 'l'){ const prefs = verb === 'b' ? 'planets' : 'lots', was = chartPrefs.get()[prefs]; put(prefs, was.includes(arg) ? was.filter((k)=>k !== arg) : was.concat([arg])); }
			else if((verb === 'all' || verb === 'none' || verb === 'def') && KIND[arg]){
				// 只管眼前这一组,别的组不动
				const { prefs } = KIND[arg], groups = groupsOf(arg), g = groups.find((x)=>x.key === st.group[arg]) || groups[0], mine = g.items.map((x)=>x.k), rest = chartPrefs.get()[prefs].filter((k)=>!mine.includes(k));
				put(prefs, rest.concat(verb === 'all' ? mine : verb === 'none' ? [] : mine.filter((k)=>CHART_PREFS_DEFAULT[prefs].includes(k))));
			}
			else if(verb === 'flag'){ chartPrefs.flip('display', Number(arg)); changed(); }      // 正开着的相位卡没了那条线就收起来
			else if(verb === 'def' && arg === 'chart'){
				chartPrefs.set({ display: CHART_PREFS_DEFAULT.display });
				if(e){ save({ bodyColor: SKYBALL_PAGE_SETTINGS.defaults().bodyColor, layers: { ...e.set.layers, ...['aspects', 'aspectMarks', 'degrees'].reduce((m, k)=>{ m[k] = LAYER_DEFAULTS[k]; return m; }, {}) } }); }
				changed();
			}
			else if(verb === 'def' && arg === 'orbs'){ sendOrbs({}, 1); }
			else if(verb === 'classical'){ sendOrbs({ ...ownOrbs(), ...CLASSICAL }, scaleNow()); }
			else if(verb === 'orbs'){ save({ chartOrbs: arg !== 'own' }); }
			else if(verb === 'color'){ save({ bodyColor: arg }); }
			else if(verb === 'layer'){
				if(e){ save({ layers: { ...e.set.layers, [arg]: !e.set.layers[arg] } }); }
				else if(a && arg === 'stars'){ ['隐藏28宿距星', '隐藏北极和北斗'].forEach((k)=>a.applyOption(k, false)); }      // 简洁画法缺省露着的就是这两样
			}
			else if(verb === 'hue'){
				const kind = e ? 'ball' : 'plain', part = (PARTS[kind].find((p)=>p[0] === st.part[kind]) || PARTS[kind][0])[0];
				if(e){ save({ colors: { ...e.set.colors, [part]: arg } }); }
				else if(a){ a.applyOption(part, arg || (part === '环境光颜色' ? '#ffffff' : null)); }
			}
			else if(verb === 'spin'){ if(e){ save({ spin: !e.set.spin }); } else if(a){ a.applyOption('摄像机旋转', !a.chartOpt['摄像机旋转']); } }
			else if(verb === 'reset'){
				if(!armed('reset')){ st.armed = { what: 'reset', at: now() }; return; }
				st.armed = null;
				if(e){ e.setSettings(SKYBALL_PAGE_SETTINGS.reset()); } else if(a){ a.resetOptions(); }
				if(e || a){ chartPrefs.set({ display: CHART_PREFS_DEFAULT.display }); }      // 「盘面」那几个开关不在画法自己的设置里
				changed();
			}
			if(verb !== 'reset'){ st.armed = null; }
		},
		slide(full, value, phase){
			const key = `${full}`.replace(STYLE_ID, '').replace(/^s:/, '');
			if(phase === 'start' || !st.drag || st.drag.key !== key){
				const d = sliderOf(key), was = d ? d.get() : null;
				if(was === null || phase === 'cancel'){ st.drag = null; return; }
				st.drag = { key, d, was, v: was, shown: was, at: -1e9 };
			}
			const { drag } = st;
			if(phase === 'cancel'){ st.drag = null; if(drag.d.draft && drag.shown !== drag.was && drag.d.get() !== null){ drag.d.draft(drag.was); } return; }
			drag.v = snap(drag.d, value);
			if(phase !== 'end'){ tryOut(false); return; }
			st.drag = null;
			if(drag.v !== drag.was){ drag.d.commit(drag.v); } else if(drag.shown !== drag.was){ drag.d.draft(drag.was); }
		},
	};
}
