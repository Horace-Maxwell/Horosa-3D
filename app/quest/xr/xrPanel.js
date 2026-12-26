// 沉浸模式里的「菜单」面板:头显里看不到网页,面板画在一张画布上、贴成场景里的一块板,用手柄射线点选。
// 本文件只管版面 / 绘制 / 命中(与引擎无关):画布怎么贴到板上、射线落点怎么换成 uv 由会话那边管;开合、点了去哪一页由 panelController 管。
//
// 每个模块都是七个页签:首页、时间、(找星 / 天象 / 宇宙 / 解盘 / 命盘 / 推运 / 方法 里的三四个)、显示、更多。
//   「显示」底下另有几小页(搭配、天空、星座、圈与网格、字与刻度、细调),在最上面一排换;
//   从一张卡片点进去的(站在哪里看、拨到某一刻、打字找星……)不出页签,左上角同一个地方是「返回」,旁边写着这一页叫什么。
// 面板状态(由应用与会话拼好交过来,见 panelController 的 compose):
//   { module, title, summary, busy, tab, look(「显示」上回看的是哪一小页),
//     time: { current, own, steps: [{ id, label }], nowLabel, home } | null, run: { on, text }(正在走吗、多快 / 点了会以多快走),
//     sky: { place, zone, dark } | null, card: { name, when, place, houses, zodiac } | null, ball(3D 星盘用的是浑天仪), direction: { big, sub } | null(主限法正看着的那条),
//     profiles, saved(存着几盘), play, timeCards, casts, retry, touring,
//     toggles, toggleGroups: [{ page: 'show' | 'circles' | 'marks' | 'text' | 'looks', label, items }] | null, mag, presets, looks(画法、底色这类几选一的行),
//     view, places, placesLabel, viewNote, lens, labels, room, space, find, events, modules, langs,
//     chart: { rows } | null(命盘页自己排好的行,见 chartPage.js;不在这一页时 rows = null,只占位置), about: { rows } | null, read、style 同 chart,
//     over: { [页]: 行 } | null(某一页临时被一张小页占住) }
// 按钮长什么样只看它是什么:
//   金底 = 几选一里正用着的那个(active);淡金底、金字 = 正看着的那一类、那一小页(NAV);圆圈打勾、细金边 = 开着(kind 'toggle' + on,空圈 = 关着);米色 = 这一页的主要动作(primary,一页至多一个);
//   红边 = 删除与退出(kind 'danger');暗字(dim)= 在地平线下,照样点得动;更暗(off)= 这会儿点了没用,指上去也不亮
// 按钮还认:to(先换到那一页再办,见 panelController)、back(挪到左上角当「返回」,title = 这一小页叫什么)、icon、swatch(一颗色点)
// 按钮的 id 带前缀,点中后原样交回调用方;界面上的字按当前语言取(L),换语言后整板重排即可

import { toDisplayScript } from '../../utils/scriptMode';
import { uiFont } from './uiFont';
import { L } from '../questI18n';
import { homeRows, timeRows } from './homePage';

export const GRAB_ID = 'grab';
export const PANEL_W = 1600;
export const PANEL_H = 1000;
export const PANEL_M = { width: 1.04, height: 0.65 };   // 板在场景里的大小(米):画布一格 = 0.65 毫米
export const HANDLE_W = 360;
export const HANDLE_H = 112;
export const HANDLE_M = { width: 0.22, height: 0.0684 };

// 摆位(米,相对头部:正前方 dist、视线下方 drop)
//   面板:斜距约 1.2 米、中心俯角约 24°,板顶约在视线下 8°,地平线以上的天空不挡;按钮高 84 格约 55 毫米、视角约 2.6°,96 格约 3°
//   把手:斜距约 1.08 米、俯角约 23°,低头即见;面板打开时把手藏起来(面板里有「收起」),板落到身后了才又出来
//   提示:在把手上方,开场几秒
export const PANEL_POSE = { dist: 1.1, drop: 0.48 };
export const HANDLE_POSE = { dist: 1.0, drop: 0.42 };
export const HINT_POSE = { dist: 1.2, drop: 0.3 };
// 「退出沉浸」点第一下只是待确认(按钮变成「再点退出」),这么久之内再点一下才退出
export const EXIT_ARM_SECONDS = 3;

const PAD = 48;
const SHOWN_H = 968;       // 板子画到这么高:每一页都一样,切页时板不伸缩
const TITLE_Y = 46;
const NAV_Y = 78;
const NAV_H = 96;
export const BODY_Y = 204;
export const BODY_ROOM = SHOWN_H - PAD - BODY_Y;      // 一页的内容最多这么高
const ROW_LABEL_W = 190;
const BTN_H = 84;          // 录生日、解盘、细调这些排得满的老页
const TALL_H = 96;         // 首页、时间、显示、更多
const BTN_GAP = 20;
const ROW_GAP = 26;
const TALL_GAP = 24;
const CLOSE_W = 176;
const SEG_GAP = 12;
const SEG_ROOM = 40;       // 几选一:每格字的两边合起来至少留这么多
const GRID_GAP = 19;       // 约 12 毫米:手的射线落在两颗中间也不会一次碰着两颗
const STATUS_H = 124, STATUS_TALL = 156;      // 首页那一行底下的小字写得长(地名、宫制、黄道):一律留出两行的地方,放着走、停下来时底下的按钮不跟着挪
const NOTE_H = 80;         // 说明一行没带按钮:写得下折成的两行
const STEP_CAP = 46;       // 一对加减上头写「1 年」的地方
const TRACK_TEXT_W = 230;  // 拖杆右边写读数的地方
const TRACK_PAD = 26;      // 杆的两头各留这么多:拖到头时手不必正好停在边上
const LANE_H = 92;         // 时间带一条道
const TICK_H = 44;         // 时间带底下写年岁的一行
const BTN_MAX_W = 480;     // 一排里一颗按钮最宽
const REACH = 10;          // 没点正,离按钮这么近也算它的
const FONT = uiFont('"PingFang SC", "Noto Sans SC", "Noto Sans CJK SC", -apple-system');

const C = {
	bg: 'rgba(18, 16, 13, 0.94)',
	border: 'rgba(216, 171, 82, 0.55)',
	text: '#efe4d2',
	soft: '#b9ab94',
	low: '#a89d8b',      // 此刻不在天上的星:点得动,只是暗;它的第二行用 dim,仍比名字暗
	dim: '#8d8272',
	nav: 'rgba(216, 171, 82, 0.2)',         // 正看着的那一类(见 NAV)
	off: 'rgba(141, 130, 114, 0.5)',
	btn: 'rgba(255, 255, 255, 0.07)',
	well: 'rgba(255, 255, 255, 0.05)',      // 几选一的那一槽
	btnBorder: 'rgba(239, 228, 210, 0.22)',
	onBorder: 'rgba(216, 171, 82, 0.75)',
	hover: 'rgba(216, 171, 82, 0.22)',
	press: 'rgba(216, 171, 82, 0.5)',      // 正按着、刚点中:暗按钮压一层更深的金
	pressLit: '#f0cf86',                    // 同上:亮按钮提亮一档
	active: '#d8ab52',
	onActive: '#1a1712',
	main: '#d9ccb2',                        // 主要动作:不用近白,夜空底下一大块白太刺眼
	danger: '#e0857a',
};

// 估字宽(不依赖画布量字,jsdom 里也能排版):汉字一个字宽 = 字号,其余约 0.58 字号
export function textWidth(s, size){
	let w = 0;
	for(const ch of `${s}`){
		w += /[\u2E80-\uFFFF]/.test(ch) ? size : size * 0.58;
	}
	return w;
}

// 上板前把字理一理(只管画,编号与原文不动):
//   中文句子里的半角逗号、冒号、分号、问号画成全角 —— 半角的贴着前一个字,头显里看着粘在一起;
//   减号后面空一线:中文字体的减号与「一」差不多长,「−1 天」会读成「一1 天」
const FULL = { ',': '\uff0c', ':': '\uff1a', ';': '\uff1b', '?': '\uff1f', '!': '\uff01' };
export const tidy = (text)=>`${text === undefined || text === null ? '' : text}`
	.replace(/([\u3400-\u9fff\u300d\u300f\uff09\u201d])([,:;?!])/g, (m, a, p)=>a + FULL[p])
	.replace(/([,:;?!])(?=[\u3400-\u9fff\u300c\u300e])/g, (m, p)=>FULL[p])
	.replace(/\u2212(?=\d)/g, '\u2212\u200a');
// 一个字母实际多宽(估):m、w 宽,i、l、t 窄。只拿来分页签两边的空 —— 每个字母都当一般宽,「Home」会顶到边、「Directions」两边空一大截
const inkWidth = (s, size)=>Array.from(`${s}`).reduce((w, ch)=>w + size * (/[\u2E80-\uFFFF]/.test(ch) ? 1 : (/[mwMW]/.test(ch) ? 0.84 : (/[ijltfrI ]/.test(ch) ? 0.33 : (/[A-Z]/.test(ch) ? 0.68 : 0.57)))), 0);
// 每格至少 least[i] 宽,余下的先补给两边最挤的
function evenPads(ink, least, room){
	let lo = 0, hi = Math.max(0, room);
	for(let n = 0; n < 24; n += 1){ const mid = (lo + hi) / 2; if(ink.reduce((sum, w, i)=>sum + Math.max(least[i], w + mid), 0) > room){ hi = mid; }else{ lo = mid; } }
	return ink.map((w, i)=>Math.max(least[i], w + lo));
}

// ---------- 各页的行 ----------
const some = (items)=>!!(items && items.length);
const kinds = (items, kind)=>(items || []).map((it)=>({ kind, ...it }));
// 几选一的一排:一槽里并排放着,正用着的那格金底;after = 槽外头跟着的
const pickOne = (label, items, more)=>(some(items) ? { label, seg: true, items, ...(more || {}) } : null);
// 开关:一格格排齐,四个一行
const ticks = (label, items, cols = 4)=>(some(items) ? { label, grid: { cols }, items: kinds(items, 'toggle') } : null);
// 一格格排满整行的(找星、天象):列数与行数固定,没那么多就空着
const gridOf = (items, cols, rows, h)=>({ label: '', grid: { cols, rows, h }, items: kinds(items, 'card') });
// 说明一行:左边一句话,右边几个动作
const noteOf = (g)=>({ label: '', display: g.note || '', small: true, bad: !!g.bad, items: kinds(g.actions, 'plain'), alignRight: true });
// 分类那一排:带 lead 的(打字找)单独放在槽外最前头
const catRow = (cats)=>{ const lead = (cats || []).find((c)=>c.lead); return { seg: true, h: BTN_H, lead, items: (cats || []).filter((c)=>c !== lead) }; };
const groupRows = (s, page)=>(s.toggleGroups || []).filter((g)=>g.page === page).map((g)=>(g.pick ? pickOne(g.label, g.items, { after: g.after }) : ticks(g.label, g.items)));
const lone = (s)=>((s.toggleGroups || []).length ? [] : (s.toggles || []).filter((t)=>`${t.id}`.startsWith('toggle:')));
const TOOLS = /^ball:measure$/;      // 「找」上有它的位置
const extras = (s)=>(s.toggles || []).filter((t)=>!TOOLS.test(t.id) && !lone(s).includes(t));

const STAND = { 'view:inside': ()=>L('球心', 'Inside'), 'view:orb': ()=>L('捧在面前', 'Globe in front'), 'view:ground': ()=>L('地面上', 'On the ground'), 'view:outside': ()=>L('从外面看天球', 'Outside the globe') };
/** 左转、右转一格:握不好拳、划不好拇指的也转得动(原先是「菜单」两边常摆着的两颗箭头,碍眼,12-24 挪进来) */
export const TURN_ID = 'local:turn:';
export const turnRow = ()=>({ label: L('转身', 'Turn'), grid: { cols: 2 }, items: [{ id: `${TURN_ID}left`, label: L('‹ 左转', '‹ Left') }, { id: `${TURN_ID}right`, label: L('右转 ›', 'Right ›') }] });
const viewRows = (s)=>{
	const list = (s.view || []).map((v)=>(STAND[v.id] ? { ...v, label: STAND[v.id]() } : v)), reset = list.find((v)=>v.id === 'view:reset');
	return [
		pickOne(L('站在', 'Stand'), list.filter((v)=>v !== reset), { tight: true, after: reset ? [{ ...reset, label: L('摆正', 'Straighten') }] : [] }),
		turnRow(),
		some(s.places) ? { label: s.placesLabel || L('观测地', 'Place'), grid: s.places.some((p)=>p.sub) ? { cols: 3, h: 112 } : { cols: 6 }, items: kinds(s.places, 'card') } : null,
		s.viewNote ? { display: s.viewNote, small: true, items: [] } : null,
	];
};
const moreRows = (s)=>(s.about && s.about.rows ? s.about.rows : [
	pickOne(L('语言', 'Language'), s.langs),
	pickOne(L('放大镜', 'Magnifier'), s.lens),
	some(s.room) ? (s.room.length > 1 ? pickOne(L('看见房间', 'Room'), s.room.filter((r)=>r.kind !== 'toggle'), { after: s.room.filter((r)=>r.kind === 'toggle') }) : { label: L('看见房间', 'Room'), grid: { cols: 2 }, items: s.room }) : null,
	ticks(L('其他', 'Extras'), extras(s), Math.max(3, extras(s).length)),
	(()=>{
		const cards = [
			...(s.module === 'planetarium' && s.chart ? [{ id: 'tab:chart', label: L('生日与命盘', 'Birth charts'), sub: L('录入、保存、载入', 'Save and load') }] : []), ...(s.casts || []),
			...(s.help ? [{ id: 'local:help', label: L('怎么操作', 'How to use'), sub: L('把提示再看一遍', 'Replay the tips'), shut: true }] : []),
			...(s.about ? [{ id: 'about:open', label: L('关于', 'About'), sub: L('版本、许可、联系', 'Version, legal') }] : []),
		];
		return cards.length ? { grid: { cols: Math.max(3, cards.length), h: 112 }, items: kinds(cards, 'card') } : null;
	})(),
	// 退出只在这里:离常用的远,还要点两下。没有应用那一面(什么都没给)也得出得去
	{ display: s.exitArmed ? L('再点一下就退出', 'Tap once more to leave') : L('点两下才退出,免得误碰', 'Tap twice to leave VR'), small: true, alignRight: true,
		items: [{ id: 'exit', label: s.exitArmed ? L('再点退出', 'Tap again') : L('退出沉浸', 'Exit VR'), kind: 'danger', armed: !!s.exitArmed }] },
]);
const looksRows = (s)=>[
	...groupRows(s, 'looks'),
	some(s.presets) ? { grid: { cols: 3 }, items: kinds(s.presets, 'card') } : null,
	pickOne(L('画到几等', 'Faintest'), s.mag),
	some(s.mag) && s.module === 'planetarium' ? { display: L('数字越大,星越多。6 等差不多是肉眼的极限', 'A higher number shows more stars. About 6 is the naked-eye limit'), small: true, items: [] } : null,
];
const waiting = ()=>[{ display: L('还没准备好,稍等一下', 'Not ready yet. One moment'), small: true, items: [] }];

// 一页:label = 页签上的字;title = 点进去时写在「返回」旁边的(没给就用 label);rows = 内容;old = 照老页的尺寸排(八十四高)
const PAGES = {
	home: { label: ()=>L('首页', 'Home'), rows: homeRows },
	time: { label: ()=>L('时间', 'Time'), rows: timeRows },
	find: {
		old: true, label: (s)=>(s.find && s.find.tab) || L('找星', 'Find'),
		rows: (s)=>(s.find ? [catRow(s.find.cats), gridOf(s.find.items, s.find.cols || 5, 4, s.find.high ? 104 : BTN_H), noteOf(s.find)] : []),
	},
	events: {
		old: true, label: (s)=>(s.events && s.events.tab) || L('天象', 'Events'),
		rows: (s)=>(s.events ? [catRow(s.events.cats), gridOf(s.events.items, 2, 4, 104), noteOf(s.events)] : []),
	},
	space: {
		label: ()=>L('宇宙', 'Space'),
		rows: (s)=>(s.space ? [
			pickOne(L('面前摆', 'In front'), s.space.models), pickOne(L('星星', 'Stars'), s.space.stars), some(s.space.fly) ? { label: L('飞过去', 'Fly'), grid: { cols: 3 }, items: s.space.fly } : null, pickOne(L('年代', 'Era'), s.space.eras), noteOf(s.space),
		] : []),
	},
	read: { old: true, label: ()=>L('解盘', 'Read'), rows: (s)=>(s.read ? s.read.rows || [{ space: 0 }] : []) },
	chart: { label: ()=>L('命盘', 'Chart'), title: ()=>L('生日与命盘', 'Birth charts'), rows: (s)=>(s.chart ? s.chart.rows || [{ space: 0 }] : []) },
	view: { label: (s)=>(s.module === 'planetarium' ? L('站在哪里看', 'Where you stand') : (some(s.places) ? L('视角与中心', 'View and center') : L('视角', 'View'))), rows: viewRows },
	more: { label: ()=>L('更多', 'More'), rows: moreRows },
	// —— 「显示」底下的几小页 ——
	looks: { label: ()=>L('搭配', 'Presets'), rows: looksRows },
	show: { label: (s)=>(s.module === 'pdsphere' ? L('标注与动法', 'Labels, motion') : L('天空', 'Sky')), rows: (s)=>[...groupRows(s, 'show'), ticks(L('显示', 'Show'), lone(s))] },
	marks: { label: ()=>L('星座', 'Figures'), rows: (s)=>groupRows(s, 'marks') },
	circles: { label: (s)=>(s.module === 'pdsphere' ? L('参考圈', 'Circles') : L('圈与网格', 'Circles')), rows: (s)=>groupRows(s, 'circles') },
	text: { label: ()=>L('字与刻度', 'Text'), rows: (s)=>[pickOne(L('名牌大小', 'Label size'), s.labels), ...groupRows(s, 'text')] },
	style: { old: true, label: ()=>L('细调', 'Fine-tune'), rows: (s)=>(s.style ? s.style.rows || [{ space: 0 }] : []) },
};
const LOOKS = ['looks', 'show', 'marks', 'circles', 'text', 'style'];
export const isLook = (key)=>LOOKS.includes(key);
// 每个模块七个,头两个与末两个的位置都一样。没说是哪个模块的:有内容的才出
const TABS = {
	planetarium: ['home', 'time', 'find', 'events', 'space', 'look', 'more'],
	chart3d: ['home', 'time', 'find', 'read', 'chart', 'look', 'more'],
	pdsphere: ['home', 'time', 'events', 'find', 'chart', 'look', 'more'],
};
const ANY = ['home', 'time', 'find', 'events', 'space', 'read', 'chart', 'look', 'more'];

const rowsOf = (s, key)=>{ const p = PAGES[key], over = s.over && s.over[key]; return p ? (over || p.rows(s)).filter(Boolean) : []; };
const tabsOf = (s)=>TABS[s.module] || ANY.filter((k)=>(k === 'look' ? LOOKS.some((x)=>rowsOf(s, x).length) : rowsOf(s, k).length));
/** 这个模块的「显示」有哪几小页 */
export const looksOf = (s)=>LOOKS.filter((k)=>rowsOf(s, k).length);
/** 点进去的那种页(不在页签上):左上角要有「返回」 */
export const isPushed = (s, key)=>!!PAGES[key] && !LOOKS.includes(key) && !tabsOf(s || {}).includes(key);
/** 面板上走得到的全部页(测试与探针用) */
export const pagesOf = (s)=>[...tabsOf(s).filter((k)=>k !== 'look'), ...looksOf(s), ...['view', 'chart'].filter((k)=>isPushed(s, k) && rowsOf(s, k).length)];

// 一行里的「返回」拿出来放到左上角;拿走以后空了的那一行不留
const takeBack = (rows)=>{
	let back = null;
	const keep = (it)=>{ if(it && it.back){ back = back || it; return false; } return true; };
	const strip = (row)=>{
		if(row.split){ return { ...row, split: row.split.map((rs)=>rs.map(strip).filter(Boolean)) }; }
		if(row.keys){ const lines = row.keys.map((ln)=>ln.filter(keep)).filter((ln)=>ln.length); return lines.length ? { ...row, keys: lines } : null; }
		if(!row.items || !row.items.some((it)=>it && it.back)){ return row; }
		const items = row.items.filter(keep);
		return items.length || row.display || row.track || row.label || row.status ? { ...row, items } : null;
	};
	const left = rows.map(strip).filter(Boolean);
	return { back, rows: left };
};
/** 此刻画的是哪一页:{ key, tabs, looks, back(左上角那颗 | null), title, rows, old } */
export function panelPage(state){
	const s = state || {}, tabs = tabsOf(s), kids = tabs.includes('look') ? looksOf(s) : [];
	const want = s.tab === 'look' ? (kids.includes(s.look) ? s.look : kids[0] || 'looks') : s.tab;
	const known = want && (tabs.includes(want) || kids.includes(want) || (want === 'looks' && tabs.includes('look')) || (isPushed(s, want) && rowsOf(s, want).length));
	const key = known ? want : (tabs[0] === 'look' ? kids[0] : tabs[0]) || null;
	if(!key){ return { key: null, tabs, looks: kids, back: null, title: '', rows: [], old: false }; }
	const p = PAGES[key], found = takeBack(rowsOf(s, key)), pushed = isPushed(s, key), own = p.title || p.label;
	const back = found.back || (pushed ? { id: 'back', label: L('返回', 'Back') } : null);
	return { key, tabs, looks: kids, back, title: back ? (found.back && found.back.title) || own(s) : '', rows: found.rows.length ? found.rows : waiting(), old: !!p.old || !!found.back };
}

// ---------- 排版 ----------
const BTN_TEXT = 38;   // 按钮字号(与 drawPanel 一致)
const btnW = (it)=>Math.min(BTN_MAX_W, Math.max(116, Math.ceil(textWidth(it.label, BTN_TEXT)) + 56 + (it.swatch ? 40 : 0) + (it.kind === 'toggle' ? 44 : 0) + (it.icon ? 50 : 0)));
const KEEP = ['active', 'on', 'dim', 'off', 'armed', 'primary', 'sub', 'swatch', 'icon', 'to', 'shut'];

// 一页的行排到 y0 往下,左右不出 [edge, right];返回 { buttons, labels, wells, bottom }
//   行的写法:{ label, items } 一排按钮,再加 alignRight(靠右,左边写 display)、seg(几选一的一槽:lead 在前、after 在后、tight 不铺满)、grid: { cols, rows, h }(一格格);
//   status: { big, sub, tall(小字写不下就折成两行) }(大字一行、小字一行,右边放 items)、steppers: [{ label, minus, plus }] + tail(一对对加减)、keys(一行行的键,span = 占几格,units = 一行共几格,lines = 至少占几行)、
//   split(左右两栏,各是一组行)、text(折好的几行字)、space(空一截)、
//   track(一根能拖的杆:{ id, value 0–1, text 右边写的读数 };给了 lanes 就是时间带:
//     { id, value, h 一条道多高, lanes:[{ label, dots:[{ t, r, color, lit, dy 离中线多远(像素) }] }], ticks:[{ t, label }], marks:[{ t, color, label }] },t 都是 0–1)
function layoutRows(rows, y0, edge, right, unit, gap){
	const buttons = [], labels = [], wells = [];
	let y = y0;
	const put = (it, x, top, w, h, kind)=>{
		const b = { id: it.id, label: it.label, x: Math.round(x), y: Math.round(top), w: Math.floor(w), h, kind: it.kind || kind || 'plain' };
		KEEP.forEach((k)=>{ if(it[k]){ b[k] = it[k]; } });
		buttons.push(b);
	};
	const named = (row, h)=>{ if(row.label){ labels.push({ text: row.label, x: edge, y: y + h / 2, w: ROW_LABEL_W - 14, side: true }); } return row.label ? edge + ROW_LABEL_W : edge; };
	rows.forEach((row)=>{
		if(row.space !== undefined){ y += row.space + gap; return; }
		const h = row.h || unit;
		if(row.split){
			const n = row.split.length, w = Math.floor((right - edge - ROW_GAP * (n - 1)) / n);
			const parts = row.split.map((rs, i)=>layoutRows(rs, y, edge + i * (w + ROW_GAP), edge + i * (w + ROW_GAP) + w, unit, ROW_GAP));
			parts.forEach((p)=>{ buttons.push(...p.buttons); labels.push(...p.labels); wells.push(...p.wells); });
			y = Math.max(...parts.map((p)=>p.bottom)) + gap;
			return;
		}
		if(row.text){
			const line = Math.round(row.size * 1.4);
			row.text.forEach((t, i)=>{ if(t){ labels.push({ text: t, x: edge, y: y + line * (i + 0.5), size: row.size, w: right - edge, ...(row.strong ? { strong: true } : {}) }); } });
			y += Math.max(row.h || 0, row.text.length * line) + gap;
			return;
		}
		if(row.track){
			const t = row.track, strip = !!t.lanes, th = strip ? t.lanes.length * (t.h || LANE_H) + TICK_H : unit;
			const x = strip ? edge : edge + ROW_LABEL_W, w = right - x - (strip ? 0 : TRACK_TEXT_W);
			if(!strip){ named(row, th); }
			if(!strip && t.text){ labels.push({ text: t.text, x: x + w + 24, y: y + th / 2, size: 36, w: TRACK_TEXT_W - 24 }); }
			buttons.push({ id: t.id, label: '', x, y, w, h: th, kind: 'track', track: { ...t, lane: t.h || LANE_H, pad: TRACK_PAD } });
			y += th + gap;
			return;
		}
		if(row.status){
			let x = right;
			(row.items || []).slice().reverse().forEach((it)=>{ const w = btnW(it); x -= w; put(it, x, y + 14, w, TALL_H); x -= BTN_GAP; });
			labels.push({ text: row.status.big, x: edge, y: y + 38, w: x - edge, big: true }, { text: row.status.sub, x: edge, y: y + 98, size: 36, w: x - edge, soft: !row.status.bad, bad: !!row.status.bad, ...(row.status.tall ? { note: true, top: true } : {}) });
			y += (row.status.tall ? STATUS_TALL : STATUS_H) + gap;
			return;
		}
		if(row.steppers){
			const span = row.steppers.length + (row.tail ? row.tail.span : 0), w = (right - edge - BTN_GAP * (span - 1)) / span, half = (w - SEG_GAP) / 2;
			row.steppers.forEach((st, i)=>{
				const x = edge + i * (w + BTN_GAP);
				wells.push({ x: x - 5, y: y - 4, w: w + 10, h: STEP_CAP + unit + 9 });
				labels.push({ text: st.label, x: x + w / 2, y: y + STEP_CAP / 2, size: 34, w: w - 8, center: true });
				put({ ...st.minus, label: '−' }, x, y + STEP_CAP, half, unit, 'step'); put({ ...st.plus, label: '+' }, x + half + SEG_GAP, y + STEP_CAP, half, unit, 'step');
			});
			if(row.tail){ const x = edge + row.steppers.length * (w + BTN_GAP); put(row.tail, x, y + STEP_CAP, right - x, unit); }
			y += STEP_CAP + unit + gap;
			return;
		}
		if(row.keys){
			const x0 = named(row, h), spanOf = (it)=>it.span || 1, units = row.units || Math.max(...row.keys.map((ln)=>ln.reduce((n, it)=>n + spanOf(it), 0))), one = (right - x0 - GRID_GAP * (units - 1)) / units;
			row.keys.forEach((ln, i)=>{
				const top = y + i * (h + GRID_GAP);
				let at = 0, slot = null;
				ln.forEach((it)=>{
					const x = x0 + at * (one + GRID_GAP), w = spanOf(it) * (one + GRID_GAP) - GRID_GAP;
					put(it, x, top, w, h);
					if(it.kind === 'seg'){ slot = { x: slot ? slot.x : x, r: x + w }; }      // 挨着的几颗「几选一」:底下垫同一槽
					at += spanOf(it);
				});
				if(slot){ wells.push({ x: slot.x - 5, y: top - 5, w: slot.r - slot.x + 10, h: h + 10 }); }
			});
			y += Math.max(row.lines || 0, row.keys.length) * (h + GRID_GAP) - GRID_GAP + gap;
			return;
		}
		if(row.grid){
			const { cols } = row.grid, ch = row.grid.h || unit, items = row.items || [], lines = row.grid.rows || Math.ceil(items.length / cols), x0 = named(row, ch), w = Math.floor((right - x0 - GRID_GAP * (cols - 1)) / cols);
			items.slice(0, cols * lines).forEach((it, i)=>put(it, x0 + (i % cols) * (w + GRID_GAP), y + Math.floor(i / cols) * (ch + GRID_GAP), w, ch));
			y += lines * (ch + GRID_GAP) - GRID_GAP + gap;
			return;
		}
		if(row.seg || row.fill){
			const items = row.items || [], after = row.after || [], x0 = named(row, h), leadW = row.lead ? btnW(row.lead) : 0, from = x0 + (row.lead ? leadW + BTN_GAP + 6 : 0);
			const tail = after.reduce((n, it)=>n + btnW(it) + BTN_GAP, 0) + (after.length ? 6 : 0), room = right - from - tail - SEG_GAP * (items.length - 1);
			const need = items.map((it)=>Math.ceil(textWidth(it.label, BTN_TEXT)) + SEG_ROOM + (it.swatch ? 40 : 0)), sum = need.reduce((a, b)=>a + b, 0);
			// 装得下就把富余的平分(tight:各按自己的宽,不铺满);名字太长装不下(存着的命盘)就一起收窄,字由画的时候截
			const wide = need.map((w)=>(sum > room ? w * room / sum : w + (row.tight ? 24 : (room - sum) / items.length)));
			let x = from;
			if(row.lead){ put(row.lead, x0, y, leadW, h); }
			items.forEach((it, i)=>{ put(it, x, y, wide[i], h, 'seg'); x += wide[i] + SEG_GAP; });
			wells.push({ x: from - 5, y: y - 5, w: x - SEG_GAP - from + 10, h: h + 10 });
			x += BTN_GAP - SEG_GAP + 6;
			after.forEach((it)=>{ const w = btnW(it); put(it, x, y, w, h); x += w + BTN_GAP; });
			y += h + gap;
			return;
		}
		const items = row.items || [], rh = items.length ? h : (row.small ? NOTE_H : h), x0 = row.small ? edge : named(row, rh);
		const words = row.display === undefined ? null : { text: row.display, x: x0, y: y + rh / 2, w: right - x0, ...(row.small || row.hint ? { note: true } : { big: true, size: 46 }), ...(row.bad ? { bad: true } : {}) };
		if(words){ labels.push(words); }
		if(row.alignRight || words){
			let x = right;
			items.slice().reverse().forEach((it)=>{ const w = btnW(it); x -= w; put(it, x, y, w, h); x -= BTN_GAP; });
			if(words){ words.w = x - words.x; }   // 说明写到动作按钮跟前为止
		}else{
			let x = x0;
			items.forEach((it)=>{
				const w = btnW(it);
				if(x + w > right && x > x0){ x = x0; y += h + BTN_GAP; }
				put(it, x, y, w, h);
				x += w + BTN_GAP;
			});
		}
		y += rh + gap;
	});
	return { buttons, labels, wells, bottom: y - gap };
}

// 版面:返回 { buttons: [{ id, label, x, y, w, h, kind, active, on, … }], labels, wells, tab(画的是哪一页), tabs, back(「返回」那颗的 id | null), title, divider, height, overflow }。只排正开着的这一页
export function layoutPanel(state){
	const s = state || {}, page = panelPage(s), right = PANEL_W - PAD, buttons = [], labels = [];
	const head = `${s.title || ''}`, sum = `${s.summary || ''}${s.busy ? `${s.summary ? ' · ' : ''}${L('正在计算…', 'computing…')}` : ''}`;
	if(head){ labels.push({ text: head, x: PAD, y: TITLE_Y, size: 36, strong: true, head: true }); }
	if(s.notice || sum){ labels.push({ text: s.notice || sum, x: PAD, y: TITLE_Y, size: 34, soft: !s.notice, bad: !!s.notice, follow: true }); }      // notice = 刚出的岔子,占着这一行几秒
	buttons.push({ id: 'close', label: L('收起', 'Hide'), x: right - CLOSE_W, y: NAV_Y, w: CLOSE_W, h: NAV_H, kind: 'plain' });
	const navRight = right - CLOSE_W - 40;
	if(page.back){
		const w = Math.max(190, Math.ceil(textWidth(page.back.label, BTN_TEXT)) + 96);
		buttons.push({ id: page.back.id, label: page.back.label, x: PAD, y: NAV_Y, w, h: NAV_H, kind: 'back' });
		labels.push({ text: page.title, x: PAD + w + 32, y: NAV_Y + NAV_H / 2, size: 48, strong: true, w: navRight - PAD - w - 32, name: true });
	}else if(page.tabs.length > 1){
		const lit = isLook(page.key) ? 'look' : page.key, names = page.tabs.map((k)=>(k === 'look' ? L('显示', 'Display') : PAGES[k].label(s))), need = names.map((t)=>textWidth(t, 40));
		const room = navRight - PAD - BTN_GAP * (names.length - 1), spare = (room - need.reduce((a, b)=>a + b, 0)) / names.length, wide = evenPads(names.map((t)=>inkWidth(t, 40)), need.map((w)=>Math.ceil(w + Math.min(24, spare - 1))), room);
		let x = PAD;
		page.tabs.forEach((k, i)=>{ const w = Math.floor(wide[i]); buttons.push({ id: `tab:${k}`, label: names[i], x: Math.round(x), y: NAV_Y, w, h: NAV_H, kind: 'tab', active: k === lit }); x += w + BTN_GAP; });
	}
	// 「显示」的几小页在最上面一排换;又点进了更里头的一页(细调里的颜色……)就不出这一排
	const kids = isLook(page.key) && !page.back && page.looks.length > 1 ? layoutRows([{ seg: true, items: page.looks.map((k)=>({ id: `tab:${k}`, label: PAGES[k].label(s), active: k === page.key })) }], BODY_Y, PAD, right, TALL_H, TALL_GAP) : null;
	const body = layoutRows(page.rows, kids ? kids.bottom + TALL_GAP : BODY_Y, PAD, right, page.old ? BTN_H : TALL_H, page.old ? ROW_GAP : TALL_GAP);
	return {
		buttons: [...buttons, ...(kids ? kids.buttons : []), ...body.buttons], labels: [...labels, ...body.labels], wells: [...(kids ? kids.wells : []), ...body.wells],
		tab: page.key, tabs: page.tabs, back: page.back ? page.back.id : null, title: page.title, divider: NAV_Y + NAV_H + 14, height: SHOWN_H, bottom: body.bottom, overflow: body.bottom > BODY_Y + BODY_ROOM,
	};
}

// uv(0–1,原点在左下,与 three 的贴图坐标同向)→ 点中的按钮。正落在按钮里的先算;落在缝里、离得不到 REACH 的算最近的那颗 ——
// 拖杆(一碰就动)、删除与退出、等着「再点一下」的只认正中
const loose = (b)=>b.kind !== 'track' && b.kind !== 'danger' && !b.armed && !b.off;
export function hitPanel(layout, u, v){
	if(!layout || !Number.isFinite(u) || !Number.isFinite(v)){
		return null;
	}
	const x = u * PANEL_W, y = (1 - v) * PANEL_H;
	const hit = layout.buttons.find((b)=>x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
	if(hit){ return hit.off ? null : hit; }
	let best = null, near = REACH;
	layout.buttons.forEach((b)=>{ if(loose(b)){ const d = Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h)); if(d <= near){ near = d; best = b; } } });
	return best;
}

// 拖杆上的一处 → 0–1(出了两头就是两头)
export function trackValue(button, u){
	const x = u * PANEL_W - button.x - button.track.pad;
	return Math.max(0, Math.min(1, x / (button.w - button.track.pad * 2)));
}

// 板底下的横条:抓着它(或板上随便哪处空白)能把板挪走(见 panelDrag.js)
export const BAR = { w: 300, h: 14, y: 984 };
const BAR_REACH = 60;
export const onGrabBar = (u, v)=>Math.abs(u * PANEL_W - PANEL_W / 2) <= BAR.w / 2 + BAR_REACH && (1 - v) * PANEL_H >= SHOWN_H - 14;
// 板下部透明的那一截不算点中(射线穿过去,不截短、不吞点选);横条那一块算
export function onPanelBody(layout, v, u = null){
	return !layout || !Number.isFinite(v) || (1 - v) * PANEL_H <= (layout.height || PANEL_H) || (u !== null && onGrabBar(u, v));
}

// ---------- 画 ----------
function roundRect(g, x, y, w, h, r){
	g.beginPath();
	g.moveTo(x + r, y);
	g.arcTo(x + w, y, x + w, y + h, r);
	g.arcTo(x + w, y + h, x, y + h, r);
	g.arcTo(x, y + h, x, y, r);
	g.arcTo(x, y, x + w, y, r);
	g.closePath();
}
// 放不下就截成省略号。middle:省略号放中间、首尾都留(命盘名常是同一个前缀带不同的尾巴,只留开头几个就分不出谁是谁)
export function fitText(g, text, maxW, middle = false){
	if(!(maxW > 0)){
		return '';
	}
	let t = toDisplayScript(`${text}`);
	if(g.measureText(t).width <= maxW){
		return t;
	}
	if(middle){
		const chars = Array.from(t);
		let head = Math.ceil(chars.length / 2);
		let tail = chars.length - head;
		const join = ()=>`${chars.slice(0, head).join('')}…${tail > 0 ? chars.slice(chars.length - tail).join('') : ''}`;
		while(head + tail > 1 && g.measureText(join()).width > maxW){
			if(head > tail){ head -= 1; }else{ tail -= 1; }
		}
		return join();
	}
	while(t.length > 1 && g.measureText(`${t}…`).width > maxW){
		t = t.slice(0, -1);
	}
	return `${t}…`;
}

const NOTE_SMALL = 32;
const NOTE_LINE = 40;
// 说明折行:一行写得下就一行,否则两行(汉字随处可断,英文按词断),第二行还写不下才截断
export function noteLines(g, text, w){
	if(/\n/.test(text)){ return text.split('\n').slice(0, 2).map((x)=>fitText(g, x, w)); }      // 写的人定了在哪儿折
	const t = toDisplayScript(`${text}`);
	if(g.measureText(t).width <= w){ return [t]; }
	const bits = t.match(/[\u2E80-\uFFFF]|[^\s\u2E80-\uFFFF]+\s*|\s+/g) || [t];
	let line = '';
	let n = 0;
	while(n < bits.length && g.measureText((line + bits[n]).trimEnd()).width <= w){ line += bits[n]; n += 1; }
	// 逗号、分号这些不放到行首
	while(n > 1 && n < bits.length && /^[,。;:、,;:)】]/.test(bits[n])){ n -= 1; line = bits.slice(0, n).join(''); }
	if(!n){ return [fitText(g, text, w)]; }
	return [line.replace(/[\s·]+$/, ''), fitText(g, bits.slice(n).join('').replace(/^[\s·]+/, ''), w)];
}

function drawTrack(g, b, hot){
	const t = b.track, x0 = b.x + t.pad, w = b.w - t.pad * 2, at = (v)=>x0 + w * Math.max(0, Math.min(1, v));
	const disc = (x, y, r, color)=>{ g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = color; g.fill(); };
	roundRect(g, b.x, b.y, b.w, b.h, 18);
	g.fillStyle = hot ? C.hover : C.btn;
	g.fill();
	g.lineWidth = hot ? 5 : 2;
	g.strokeStyle = hot ? C.active : C.btnBorder;
	g.stroke();
	if(!t.lanes){
		const y = b.y + b.h / 2;
		roundRect(g, x0, y - 5, w, 10, 5); g.fillStyle = C.btnBorder; g.fill();
		if(at(t.value) - x0 > 10){ roundRect(g, x0, y - 5, at(t.value) - x0, 10, 5); g.fillStyle = C.active; g.fill(); }
		disc(at(t.value), y, hot ? 24 : 20, C.text);
		return;
	}
	const foot = b.y + t.lanes.length * t.lane;
	const upright = (v, color, width)=>{ g.strokeStyle = color; g.lineWidth = width; g.beginPath(); g.moveTo(at(v), b.y + 8); g.lineTo(at(v), foot); g.stroke(); };
	g.textAlign = 'center';
	g.font = `30px ${FONT}`;
	(t.ticks || []).forEach((k)=>{
		const s = toDisplayScript(k.label), half = g.measureText(s).width / 2 + 10;      // 头尾两个数字不贴着边框
		upright(k.t, C.btnBorder, 2);
		g.fillStyle = C.soft;
		g.fillText(s, Math.max(b.x + half, Math.min(b.x + b.w - half, at(k.t))), foot + TICK_H / 2 - 4);
	});
	g.textAlign = 'left';
	// 今天那条红线压在左上角「顺推 / 逆推」上时(刚起的盘,今天 = 0 岁):两行字让到线右边,「今」再接在头一行后面,不叠在一起
	g.font = `30px ${FONT}`;
	const wide = t.lanes.map((ln)=>(ln.label ? g.measureText(toDisplayScript(ln.label)).width : 0)), most = Math.max(0, ...wide);
	const cross = (t.marks || []).map((m)=>at(m.t)).find((x)=>x < b.x + 14 + most + 10), nameX = cross === undefined ? b.x + 14 : Math.max(b.x + 14, cross + 12);
	t.lanes.forEach((lane, i)=>{
		const y = b.y + (i + 0.5) * t.lane;
		if(i){ g.strokeStyle = C.btnBorder; g.lineWidth = 2; g.beginPath(); g.moveTo(b.x, y - t.lane / 2); g.lineTo(b.x + b.w, y - t.lane / 2); g.stroke(); }
		(lane.dots || []).filter((d)=>!d.lit).forEach((d)=>disc(at(d.t), y + (d.dy || 0), d.r, d.color || C.soft));
		(lane.dots || []).filter((d)=>d.lit).forEach((d)=>{ disc(at(d.t), y + (d.dy || 0), d.r + 7, C.text); disc(at(d.t), y + (d.dy || 0), d.r + 2, d.color || C.active); });
		if(lane.label){ g.font = `30px ${FONT}`; g.lineWidth = 8; g.lineJoin = 'round'; g.strokeStyle = C.btn; g.strokeText(toDisplayScript(lane.label), nameX, y - t.lane / 2 + 22); g.fillStyle = C.soft; g.fillText(toDisplayScript(lane.label), nameX, y - t.lane / 2 + 22); }      // 描一圈底色:要紧的点挪不开时压在字下头
	});
	(t.marks || []).forEach((m)=>{ const mx = at(m.t); upright(m.t, m.color || C.danger, 4); if(m.label){ g.font = `600 30px ${FONT}`; g.fillStyle = m.color || C.danger; g.fillText(toDisplayScript(m.label), Math.min(b.x + b.w - 70, mx === cross ? nameX + wide[0] + 16 : mx + 10), b.y + 22); } });
	if(Number.isFinite(t.value)){ upright(t.value, C.active, 5); }
}

// 小图形:播放 / 停 / 上一条 / 下一条 / 返回
function drawIcon(g, k, x, y, r, color){
	g.fillStyle = color; g.strokeStyle = color; g.lineWidth = 5; g.lineJoin = 'round';
	const shape = (pts)=>{ g.beginPath(); pts.forEach(([a, b], i)=>(i ? g.lineTo(x + a * r, y + b * r) : g.moveTo(x + a * r, y + b * r))); };
	if(k === 'play'){ shape([[-0.7, -1], [1, 0], [-0.7, 1]]); g.closePath(); g.fill(); }
	else if(k === 'pause'){ g.fillRect(x - r * 0.75, y - r, r * 0.5, r * 2); g.fillRect(x + r * 0.25, y - r, r * 0.5, r * 2); }
	else if(k === 'back'){ shape([[0.5, -0.9], [-0.5, 0], [0.5, 0.9]]); g.stroke(); }
	else if(k === 'ahead'){ shape([[-0.5, -0.9], [0.5, 0], [-0.5, 0.9]]); g.stroke(); }
	else if(k === 'next' || k === 'prev'){ const d = k === 'next' ? 1 : -1; shape([[-0.8 * d, -0.8], [0.4 * d, 0], [-0.8 * d, 0.8]]); g.closePath(); g.fill(); g.fillRect(x + d * r * 0.6 - 3, y - r * 0.8, 6, r * 1.6); }
}
// 开关的圆圈:开着 = 实心打勾,关着 = 空圈。swatch = 球上那一圈的颜色
function drawTick(g, x, y, on, swatch){
	g.beginPath(); g.arc(x, y, 18, 0, Math.PI * 2);
	if(!on){ g.strokeStyle = swatch || C.dim; g.lineWidth = 4; g.stroke(); return; }
	g.fillStyle = swatch || C.active; g.fill();
	g.strokeStyle = C.onActive; g.lineWidth = 5; g.lineCap = 'round';
	g.beginPath(); g.moveTo(x - 8, y + 1); g.lineTo(x - 2, y + 7); g.lineTo(x + 9, y - 7); g.stroke();
	g.lineCap = 'butt';
}

// 分类、小页:「在看哪一类」。描金字、淡金底;实心金底只留给「正用着的那一个」—— 两样上下挨着都涂实,分不清哪个才是设置
const NAV = /^(tab|findcat|evcat|ball:findcat|pd:cat|pd:list|read:cat|chart:zcat|style:group|style:part):/;
// cut(原文) = 有一处字写不下、截掉了(测试用)
export function drawPanel(g, state, layout, hoverId, pressedId = null, cut = null){
	const bold = (w)=>(w >= 600 ? `${w} ` : (w > 400 ? `${w} ` : ''));
	// 写一行:先收小到 min 号,还写不下才截
	const say = (text, x, y, w, size, weight, color, align = 'left', min = 30, middle = false)=>{
		const t = toDisplayScript(tidy(text || ''));
		if(!t){ return; }
		g.font = `${bold(weight)}${size}px ${FONT}`;
		const wide = g.measureText(t).width;
		if(wide > w){ g.font = `${bold(weight)}${Math.max(Math.min(min, size), Math.floor(size * w / wide))}px ${FONT}`; }
		const s = fitText(g, t, w, middle);
		if(cut && s !== t){ cut(text); }
		g.fillStyle = color; g.textAlign = align;
		g.fillText(s, x, y);
		g.textAlign = 'left';
	};
	// 一行写不下就小一号折成两行,第二行还写不下才截
	const wrap = (raw, x, y, w, sizes, line, weight, color, top = false)=>{
		const text = tidy(raw);
		g.font = `${bold(weight)}${sizes[0]}px ${FONT}`;
		let lines = noteLines(g, text, w), size = sizes[0];
		if(lines.length > 1){ [, size] = sizes; g.font = `${bold(weight)}${size}px ${FONT}`; lines = noteLines(g, text, w); }
		if(cut && lines[lines.length - 1].endsWith('…') && !text.trim().endsWith('…')){ cut(raw); }
		g.fillStyle = color;
		lines.forEach((t, i)=>g.fillText(t, x, y + (top ? i : i - (lines.length - 1) / 2) * line));
	};
	g.clearRect(0, 0, PANEL_W, PANEL_H);
	roundRect(g, 4, 4, PANEL_W - 8, (layout.height || PANEL_H) - 8, 36);
	g.fillStyle = C.bg; g.fill();
	g.lineWidth = 4; g.strokeStyle = C.border; g.stroke();
	{ const held = pressedId === GRAB_ID, lit = held || hoverId === GRAB_ID; roundRect(g, (PANEL_W - BAR.w) / 2, BAR.y - BAR.h / 2, BAR.w, BAR.h, BAR.h / 2); g.fillStyle = lit ? C.active : 'rgba(239, 228, 210, 0.5)'; g.fill(); }
	g.textBaseline = 'middle'; g.textAlign = 'left';
	if(layout.divider){
		g.strokeStyle = C.btnBorder; g.lineWidth = 2;
		g.beginPath(); g.moveTo(PAD, layout.divider); g.lineTo(PANEL_W - PAD, layout.divider); g.stroke();
	}
	(layout.wells || []).forEach((w)=>{ roundRect(g, w.x, w.y, w.w, w.h, 22); g.fillStyle = C.well; g.fill(); });
	// 字:big = 当前时刻、名字这类大字;side = 行名;note = 说明一句(折成至多两行;top = 头一行的位置不动,第二行往下接);bad = 出错,红字;size = 一段话里的一行;follow = 接在模块名后面
	let after = PAD;
	layout.labels.forEach((l)=>{
		const ink = l.bad ? C.danger : (l.side || l.soft ? C.soft : C.text);
		if(l.head){ say(l.text, l.x, l.y, 700, l.size, 600, C.text); after = l.x + g.measureText(toDisplayScript(l.text)).width + 24; return; }
		if(l.follow){ say(l.text, after, l.y, PANEL_W - PAD - after, l.size, l.bad ? 600 : 400, l.bad ? C.danger : C.soft); return; }
		if(l.note){ wrap(l.text, l.x, l.y, l.w, [36, NOTE_SMALL], NOTE_LINE, 400, ink, l.top); return; }
		if(l.side){ wrap(l.text, l.x, l.y, l.w, [34, 30], 36, 400, ink); return; }
		if(l.big){ say(l.text, l.x, l.y, l.w, l.size || 60, 600, ink, 'left', 40); return; }
		say(l.text, l.x, l.y, l.w || PANEL_W, l.size || 34, l.strong ? 600 : 400, ink, l.center ? 'center' : 'left');
	});
	layout.buttons.forEach((b)=>{
		const hot = b.id === hoverId, down = b.id === pressedId;
		if(b.kind === 'track'){ drawTrack(g, b, hot || down); return; }
		const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
		if(b.kind === 'tab'){
			// 页签没有底:正在这一页的写成金字、底下一道金杠
			if(hot || down){ roundRect(g, b.x, b.y, b.w, b.h, 20); g.fillStyle = down ? C.press : C.hover; g.fill(); }
			say(b.label, cx, cy + 1, b.w - 12, 40, b.active ? 600 : 500, b.active ? C.active : C.text, 'center');
			if(b.active){ roundRect(g, b.x + 14, b.y + b.h + 9, b.w - 28, 9, 4); g.fillStyle = C.active; g.fill(); }
			return;
		}
		// 待确认的「再点退出」整块填成警示色、字反白,与普通按钮一眼分开
		const nav = !!b.active && NAV.test(b.id), tick = b.kind === 'toggle', lit = !tick && !nav && (b.active || !!b.armed), full = lit || b.primary;
		const ink = nav ? C.active : (full ? C.onActive : (b.kind === 'danger' ? C.danger : (b.off ? C.off : (b.dim ? C.low : (tick && !b.on ? C.soft : C.text))))), strong = full || nav || b.kind === 'card' ? 600 : 500;
		roundRect(g, b.x, b.y, b.w, b.h, 18);
		g.fillStyle = down ? (full ? C.pressLit : C.press) : (b.armed ? C.danger : (b.primary && !lit ? C.main : (lit ? C.active : (hot ? C.hover : (nav ? C.nav : (b.kind === 'seg' ? 'rgba(0, 0, 0, 0)' : C.btn))))));
		g.fill();
		if(hot || b.kind !== 'seg' || lit || nav){
			// 指着:暗按钮描金边;亮着的按钮描浅色边(金底上再描金看不出来)
			g.lineWidth = hot ? 5 : 2;
			g.strokeStyle = hot ? (full ? C.text : C.active) : (b.kind === 'danger' ? C.danger : (nav || (tick && b.on) ? C.onBorder : C.btnBorder));
			g.stroke();
		}
		if(b.kind === 'back'){ drawIcon(g, 'back', b.x + 40, cy, 20, C.text); say(b.label, b.x + 70, cy + 1, b.w - 84, 38, 600, C.text); return; }
		// 加减号画出来,不用字:字体里减号比加号高一截
		if(b.kind === 'step'){
			g.fillStyle = ink; roundRect(g, cx - 17, cy - 3, 34, 6, 3); g.fill();
			if(b.label === '+'){ roundRect(g, cx - 3, cy - 17, 6, 34, 3); g.fill(); }
			return;
		}
		if(tick){ drawTick(g, b.x + 38, cy, b.on, b.swatch); wrap(b.label, b.x + 68, cy + 1, b.w - 80, [36, 31], 38, b.on ? 600 : 500, ink); return; }
		if(b.sub){
			// 两行:名字 + 一句,靠左排(一列上下对齐)
			const left = b.x + (b.icon ? 92 : 24), w = b.w - (left - b.x) - 16, tall = b.h > 120;
			if(b.icon){ drawIcon(g, b.icon, b.x + 50, cy, 24, ink); }
			say(b.label, left, cy - (tall ? 24 : 18), w, tall ? 42 : 38, 600, ink, 'left', 28);
			say(b.sub, left, cy + (tall ? 30 : 24), w, 32, 400, full ? ink : (b.off ? C.off : (b.dim ? C.dim : C.soft)), 'left', 28);
			return;
		}
		if(b.icon){
			g.font = `600 40px ${FONT}`;
			const w = Math.min(b.w - 80, g.measureText(toDisplayScript(b.label)).width), x = cx - (w + 56) / 2;
			drawIcon(g, b.icon, x + 20, cy, 20, ink); say(b.label, x + 56, cy + 1, b.w - 80, 40, 600, ink);
			return;
		}
		// 「‹ ›」:字体里的这两个又细又小,翻页与左右转的箭头画出来(原文、编号不动)
		const way = !b.sub && !b.swatch && /^(?:(‹)\s*)?(.*?)(?:\s*(›))?$/.exec(`${b.label}`);
		if(way && (way[1] || way[3])){
			g.font = `${bold(strong)}38px ${FONT}`;
			const word = way[2] ? toDisplayScript(tidy(way[2])) : '', tw = word ? Math.min(b.w - 90, g.measureText(word).width) : 0, gap = word ? 20 : 0, x = cx - (tw + gap + 18) / 2;
			if(way[1]){ drawIcon(g, 'back', x + 9, cy, 17, ink); }
			if(word){ say(way[2], x + (way[1] ? 18 + gap : 0), cy + 1, tw + 2, 38, strong, ink); }
			if(way[3]){ drawIcon(g, 'ahead', x + tw + gap + 9, cy, 17, ink); }
			return;
		}
		const dot = b.swatch ? 40 : 0;
		if(dot){ if(lit){ g.beginPath(); g.arc(b.x + 34, cy, 21, 0, Math.PI * 2); g.fillStyle = C.onActive; g.fill(); } g.beginPath(); g.arc(b.x + 34, cy, 15, 0, Math.PI * 2); g.fillStyle = b.swatch; g.fill(); g.lineWidth = 2; g.strokeStyle = lit ? C.onActive : C.btnBorder; g.stroke(); }
		say(b.label, cx + dot / 2, cy + 1, b.w - dot - (b.kind === 'seg' ? 10 : 24), 38, strong, ink, 'center', 30, `${b.id}`.startsWith('profile:'));
	});
}

// 常驻的小把手:平时只露这一块,点它打开面板;面板开着却落在身后时也露出来,点它把板挪回眼前
export function drawHandle(g, hover){
	g.clearRect(0, 0, HANDLE_W, HANDLE_H);
	roundRect(g, 4, 4, HANDLE_W - 8, HANDLE_H - 8, (HANDLE_H - 8) / 2);
	g.fillStyle = hover ? 'rgba(216, 171, 82, 0.9)' : 'rgba(18, 16, 13, 0.82)';
	g.fill();
	g.lineWidth = 4;
	g.strokeStyle = C.border;
	g.stroke();
	g.fillStyle = hover ? C.onActive : C.text;
	g.font = `600 46px ${FONT}`;
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	g.fillText(toDisplayScript(L('菜单', 'Menu')), HANDLE_W / 2, HANDLE_H / 2 + 1);
}

export const HINT_W = 1600;
export const HINT_H = 200;
export const HINT_M = { width: 1.2, height: 0.15 };

// 开场提示随输入方式与视角换:手势(没有按键与摇杆)/ 手柄;球心 / 捧在面前;天文馆(sticks:false 时摇杆另有用途,见 extra)。
export function hintText({ hands = false, sticks = true, inside = true, extra = '' } = {}){
	if(hands){
		return L('握拳抓住天、左右挪:转动 · 双手捏住拉开放大、合拢缩小 · 对着星一捏看详情、捏住往回拽摘到手上 · 捏下方「菜单」打开面板',
			'Make a fist, move it: turn · Pinch both hands, pull apart: zoom · Pinch a star: details, pull: hold it · Pinch "Menu": panel');
	}
	const base = L('指着星:扳机看详情、握把键摘到手上 · 连按两下扳机锁定 · B / Y 面板', 'Trigger: details · Grip: hold the star · Double-trigger: lock · B / Y: menu');
	if(extra){
		return `${base} · ${extra}`;
	}
	if(!sticks){
		return base;
	}
	return inside
		? `${base} · ${L('摇杆左右转身、上下放大镜 · A / X 捧到面前', 'Stick ←→ turn, ↑↓ magnifier · A / X: globe view')}`
		: `${base} · ${L('摇杆左右转、上下缩放 · A / X 或走进球里:站到球心', 'Stick ←→ rotate, ↑↓ resize · A / X: stand inside')}`;
}

// 拇指微手势的提示(手势提示之后接着显示一阵;头显支持微手势时才有)。tap = 点一下做什么(各模块不同)
export function microHintText(tap){
	const t = tap === 'play' ? L('播放 / 暂停', 'play / pause') : L('换视角', 'switch view');
	return L(`拇指搭在食指侧面:左右划转身 · 前后划放大缩小 · 点一下${t} · 点两下开关面板`,
		`Thumb on the side of your index finger: swipe ←→ turn · swipe ↑↓ zoom · tap: ${t} · double-tap: menu`);
}

// 「菜单」把手只在人看着它时才点得中:它浮在正前下方,捏远处的星 / 卡片时手的射线常从它跟前穿过,一捏就开了面板。
// 真要点它时人总会看它一眼 —— 视线离它不到 HANDLE_GAZE_DEG 才算数。gaze、头位、把手位置同一套坐标
export const HANDLE_GAZE_DEG = 28;
export function gazeNear(gaze, head, pos, deg = HANDLE_GAZE_DEG){
	if(!gaze || !head || !pos){
		return true;   // 量不出来:不拦
	}
	const v = { x: pos.x - head.x, y: pos.y - head.y, z: pos.z - head.z };
	const l = Math.hypot(v.x, v.y, v.z);
	const g = Math.hypot(gaze.x, gaze.y, gaze.z);
	if(!(l > 0) || !(g > 0)){
		return true;
	}
	return (v.x * gaze.x + v.y * gaze.y + v.z * gaze.z) / (l * g) >= Math.cos(deg * Math.PI / 180);
}

// 第三页提示:各模块的招牌动作(微手势那页之后、或没有微手势时捏合那页之后,每次沉浸一次)
export function moreHintText(module, hands = true){
	const page = module === 'planetarium' ? L('站在哪里看', 'Where you stand') : L('视角', 'View');
	const grab = hands ? L(`菜单「${page}」里也能左右转 · 摘下来的星往外一抛:放回`, `Menu, "${page}": turn · Toss a held star out: put back`)
		: L('手上的星:再按一下握把键放回 · 扣住扳机往回拉摇杆也能摘', 'Held star: Grip puts it back · Trigger + stick back also grabs');
	const sun = hands ? L('捏住太阳 / 月亮停一下再拖:改时刻', 'Hold and drag Sun / Moon: shift time') : L('扣住扳机拖太阳 / 月亮:改时刻', 'Drag Sun / Moon: shift time');
	const string = hands ? L('对着相位线一捏:拨响', 'Pinch an aspect line: hear it') : L('对着相位线扣一下扳机:拨响', 'Trigger an aspect line: hear it');
	if(module === 'planetarium'){
		return `${grab} · ${sun}${L(' · 面板「天象」看今晚,「宇宙」走进星空', ' · Menu: Events, Space')}`;
	}
	if(module === 'chart3d'){
		return `${grab} · ${sun} · ${string}`;
	}
	// 简洁画法的日月拖不动时刻
	if(module === 'plain'){ return `${grab} · ${string}`; }
	return grab;
}

// 按「 · 」分段、按估算字宽排成至多两行
// 一整句太长:在中间附近的标点处折成两行,没有标点就按词(汉字随处)折
function halve(text, size, maxW){
	const bits = `${text}`.match(/[\u2E80-\uFFFF]|[^\s\u2E80-\uFFFF]+\s*|\s+/g) || [];
	const total = textWidth(text, size);
	let best = null;
	let line = '';
	bits.forEach((b, i)=>{
		line += b;
		const w = textWidth(line.trimEnd(), size);
		if(i === bits.length - 1 || w > maxW || total - w > maxW){ return; }
		const stop = /[,。:;、,.:;]\s*$/.test(line);
		const cost = Math.abs(w - total / 2) + (stop ? 0 : size * 9) + (/^[,。:;、,.:;)】]/.test(bits[i + 1]) ? 1e6 : 0);
		if(!best || cost < best.cost){ best = { cost, at: line.length }; }
	});
	return best ? [text.slice(0, best.at).trimEnd(), text.slice(best.at).trimStart()] : [text];
}
export function hintLines(text, size, maxW){
	const parts = `${text || ''}`.split(' · ');
	if(parts.length === 1 && textWidth(parts[0], size) > maxW){ return halve(parts[0], size, maxW); }
	const lines = [''];
	parts.forEach((p)=>{
		const cur = lines[lines.length - 1];
		const next = cur ? `${cur} · ${p}` : p;
		if(!cur || textWidth(next, size) <= maxW || lines.length >= 2){
			lines[lines.length - 1] = next;
		}else{
			lines.push(p);
		}
	});
	return lines;
}

// 返回底板画了多宽(像素):一两句话时底板跟着字收窄,不挡旁边的东西
export function drawHint(g, text){
	g.clearRect(0, 0, HINT_W, HINT_H);
	const lines = hintLines(text || hintText(), 38, HINT_W - 80);
	const h = lines.length > 1 ? HINT_H : 120;
	g.font = `38px ${FONT}`;
	const w = Math.min(HINT_W - 8, Math.max(320, ...lines.map((ln)=>g.measureText(ln).width + 96)));
	roundRect(g, (HINT_W - w) / 2, (HINT_H - h) / 2 + 4, w, h - 8, 28);
	g.fillStyle = 'rgba(18, 16, 13, 0.8)';
	g.fill();
	g.fillStyle = C.text;
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	const y0 = HINT_H / 2 - (lines.length - 1) * 26;
	lines.forEach((ln, i)=>g.fillText(fitText(g, ln, HINT_W - 64), HINT_W / 2, y0 + i * 52 + 1));
	return w;
}

// 画出来的东西的指纹:变了才重画(每隔几帧比一次,不必订阅)。比的是排好的版面,不是状态:走着的时钟没写在这一页上,就不为它重画
export function panelSignature(layout){
	try{
		return JSON.stringify(layout);
	}catch(e){
		return `${Date.now()}`;
	}
}

// 面板摆位:使用者当前朝向正前方 dist 米、视线下方 drop 米(低于视线,不挡天空),板面朝向头部
export function panelPose(head, yaw, { dist = PANEL_POSE.dist, drop = PANEL_POSE.drop } = {}){
	return {
		x: head.x - Math.sin(yaw) * dist,
		y: head.y - drop,
		z: head.z - Math.cos(yaw) * dist,
	};
}

// 由头部朝向(视线方向向量)取水平偏航角:0 = 正前(−Z)
export function yawOfForward(fx, fz){
	return Math.atan2(-fx, -fz);
}
