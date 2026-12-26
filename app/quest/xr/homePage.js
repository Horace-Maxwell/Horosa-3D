// 「菜单」的头两页:首页(常做的几件事:看此刻是什么时候、放着走、几张卡片、换一盘、换模块)与时间。三个模块各一份,都从拼好的面板状态里取(见 xrPanel.js 开头),自己不记事。
// 只写各模块真有的:3D 星盘的「简洁」画法没有自己的时钟,那里的加减改的是出生时间,也就没有播放。
import { L } from '../questI18n';

const PLAY_ID = 'local:play';      // 走 / 停就这一颗:点了以多快走,写在它的第二行
const join = (list)=>list.filter(Boolean).join(' · ');

// ---------- 时间 ----------
// 步长的编号 → 怎么写。编号没列在这里的照原来的字
const STEP = {
	// 写成一段时间,不写成「1 月」「1 日」「1 时」—— 那读着是一月、一号、一点钟
	'1y': ['1 年', '1 year'], '1mo': ['1 个月', '1 month'], '1d': ['1 天', '1 day'], '1h': ['1 小时', '1 hour'], '10m': ['10 分钟', '10 min'],
	'ball:year': ['1 年', '1 year'], 'ball:month': ['1 个月', '1 month'], 'ball:day': ['1 天', '1 day'], 'ball:hour': ['1 小时', '1 hour'], 'ball:ten': ['10 分钟', '10 min'],
	'ball:week': ['1 周', '1 week'], 'ball:sidereal': ['1 恒星日', '1 star day'], 'ball:four': ['4 分钟', '4 min'],
};
const named = (key, it)=>(STEP[key] ? L(...STEP[key]) : `${(it && it.label) || key}`.replace(/^[−+-]/, ''));
const byId = (s, id)=>((s.time && s.time.steps) || []).find((x)=>x.id === id);
const pair = (s, key)=>{ const minus = byId(s, `time:-${key}`), plus = byId(s, `time:+${key}`); return minus && plus ? { label: named(key, plus), minus, plus } : null; };
const pairs = (s, keys)=>keys.map((k)=>pair(s, k)).filter(Boolean);
const step = (s, sign, key)=>{ const it = byId(s, `time:${sign}${key}`); return it ? { ...it, label: `${sign === '-' ? '−' : '+'}${named(key, it)}` } : null; };
const allPairs = (s)=>[...new Set(((s.time && s.time.steps) || []).map((x)=>x.id.replace(/^time:[+-]/, '')))].map((k)=>pair(s, k)).filter(Boolean);

/** 标题后面那半句:首页与「时间」页上大字写着的不再写一遍;走着的时候别的页写快慢,不写钟点(钟点一变就得整板重画) */
export function summaryOf(s){
	if(!s.module || s.tab === 'home' || s.tab === 'time'){ return ''; }
	const speed = s.run && s.run.on ? s.run.text : '';
	if(s.module === 'planetarium'){ return join([speed || (s.time && s.time.current), (s.sky || {}).place]); }
	return join([s.summary, speed]);
}
/** 正走着吗(走着时面板一秒至多重画两回) */
export const isRunning = (s)=>!!(s && (s.run ? s.run.on : (s.play || []).some((x)=>x.active && x.id === 'play:1' && s.module === 'pdsphere')));
/** 「每秒走 10 分钟」倒着走怎么写。英文压短:播放那一颗的第二行只写得下二十来个字母 */
export const backwards = (text)=>L(/走/.test(text) ? text.replace('走', '倒走') : `${text},倒着走`, `${text.replace(' per second', '/s')}, backwards`);
const playKey = (s, span)=>{ const { on, text } = s.run; return { id: PLAY_ID, label: on ? L('暂停', 'Pause') : L('播放', 'Play'), icon: on ? 'pause' : 'play', primary: true, span, sub: text }; };
const now = (s)=>({ id: 'now', label: (s.time && s.time.nowLabel) || L('此刻', 'Now') });
// 「每秒走」那一排:播放的几档里去掉停、倒退、一天一步,它们另有位置
const APART = /^(play:(0|back|430820)|ball:play:(stop|back|origin))$/;
const paceWord = (x)=>(/(^|:)play:(1|real)$/.test(x.id) ? L('实时', '1 s') : `${x.label}`.replace(/^(\d+)\s*(时|月|分|天|周|年)$/, (m, n, u)=>`${n} ${({ 时: '小时', 月: '个月' })[u] || u}`));
// 停着的时候也亮着一格:就是「播放」会走的那一档,与播放那一颗第二行写的是同一件事
const speeds = (s)=>{
	const cur = s.run && s.run.pick, list = (s.play || []).filter((x)=>!APART.test(x.id)).map((x)=>({ ...x, label: paceWord(x), ...(cur ? { active: x.id === cur } : {}) }));
	return list.length ? { label: L('每秒走', 'Per second'), seg: true, items: list } : null;
};
const pick = (s, id)=>(s.play || []).find((x)=>x.id === id);
const tick = (it)=>(it ? { id: it.id, label: it.label, kind: 'toggle', on: !!(it.active || it.on) } : null);

// ---------- 几个模块都有的 ----------
const modules = (s)=>(s.modules && s.modules.length ? { label: L('模块', 'Module'), seg: true, h: 108, items: s.modules } : null);
const charts = (s)=>(s.profiles && s.profiles.length ? { label: L('换一盘', 'Charts'), seg: true, tight: true, items: s.profiles, after: s.chart ? [{ id: 'chart:saved', label: s.saved ? L(`存过的 ${s.saved}`, `Saved ${s.saved}`) : L('存过的', 'Saved'), to: 'chart' }] : [] } : null);
const cards = (list)=>({ grid: { cols: 4, h: 140 }, items: list.filter(Boolean).map((x)=>({ kind: 'card', ...x })) });
// 把眼前这片天化成一张平面盘(见 flat/stage);菜单跟着收起,别挡着
const flats = (s)=>(s.flat && s.flat.length ? { label: L('化成盘', 'As a chart'), seg: true, items: s.flat.map((x)=>({ ...x, shut: true })), after: s.flat.some((x)=>x.active) ? [{ id: 'flat:back', label: L('回到星空', 'Back to sky'), shut: true }] : [] } : null);
const flatCard = (s)=>(!s.flat || !s.flat.length ? null : (s.flat.some((x)=>x.active) ? { id: 'flat:back', label: L('回到立体', 'Back to 3D'), sub: L('正开着平面盘', 'The flat chart is open'), shut: true } : { id: 'flat:open', label: L('化成平面盘', 'Flat chart'), sub: L('占星、七政、印度', 'Three chart styles'), shut: true }));
const newChart = (s)=>(s.chart ? { id: 'chart:new', label: L('录一张新盘', 'New chart'), sub: L('生日、时刻、地点', 'Date, time, place'), to: 'chart' } : null);
const stood = (s, id)=>(s.view || []).some((v)=>v.id === id && v.active);
const standing = (s)=>{ const v = (s.view || []).find((x)=>x.active); return v ? v.label : ''; };
const centreOf = (s)=>{ const c = (s.places || []).find((x)=>x.active); return c ? c.label : ''; };
// 换站法的卡片:在球心就给「捧在面前」,反过来也一样
const flip = (s)=>(stood(s, 'view:inside') ? { id: 'view:orb', label: L('捧在面前', 'Globe in front'), sub: L('现在站在球心', 'You are inside now') } : { id: 'view:inside', label: L('站到球心', 'Stand inside'), sub: L('现在捧在面前', 'In front of you now') });

// ---------- 首页 ----------
const HOME = {
	planetarium(s){
		const sky = s.sky || {}, on = !!(s.run && s.run.on), out = stood(s, 'view:outside'), shown = !!s.space && (s.space.models || []).some((x)=>x.active && x.id !== 'orrery:off');
		const place = sky.place || '';
		return [
			s.time ? { status: { tall: true, big: s.time.current, sub: s.retry ? L('没取到这一刻的星空', 'The sky for this moment did not load') : join([place, sky.zone, sky.dark, on ? s.run.text : L('时间停着', 'Time is stopped')]), bad: !!s.retry }, items: [...(s.retry ? [s.retry] : []), now(s)] } : null,
			s.time && s.run ? { keys: [[step(s, '-', '1d'), step(s, '-', '1h'), playKey(s, 2), step(s, '+', '1h'), step(s, '+', '1d')].filter(Boolean)], units: 6, h: 112 } : null,
			cards([
				s.events ? (s.touring ? { id: 'tour', label: L('停下', 'Stop'), sub: L('正带着看今晚', 'The tour is on') } : { id: 'tour', label: L('带我看今晚', 'Tour tonight'), sub: L('一样一样转过去看', 'One sight at a time') }) : null,
				s.find ? { id: 'findcat:search', label: L('打字找星', 'Search the sky'), sub: L('拼音、英文名、编号', 'By name or number'), to: 'find' } : null,
				s.space ? (shown ? { id: 'orrery:off', label: L('收起太阳系', 'Put model away'), sub: L('正摆在面前', 'It is in front of you') } : { id: 'orrery:all', label: L('太阳系模型', 'Solar system'), sub: L('摆在面前', 'Set in front of you'), shut: true }) : null,
				{ id: 'tab:view', label: L('站在哪里看', 'Where you stand'), sub: join([out ? L('从外面看', 'Outside') : L('地面', 'Ground'), place]) },
			]),
			flats(s),
			modules(s),
		];
	},
	chart3d(s){
		// 刚进来起的那一盘名字就叫「此刻」,可它的时刻是定住的:大字写日期钟点,不写「此刻」
		const c = s.card || {}, big = c.now ? c.when : c.name, about = join([c.now ? '' : c.when, c.place, c.houses, c.zodiac]), origin = pick(s, 'ball:play:origin'), view = { id: 'tab:view', label: L('视角与中心', 'View and center'), sub: join([stood(s, 'view:inside') ? L('球心', 'Inside') : L('面前', 'In front'), centreOf(s)]) };
		if(s.ball && s.run && s.time){
			// 天转到了别的时刻:大字写那一刻,名字让到底下
			const home = !!(origin && origin.active);
			return [
				{ status: home ? { tall: true, big, sub: about } : { tall: true, big: s.time.current, sub: join([c.now ? '' : c.name, s.run.on ? s.run.text : L('天转到了这一刻,命盘不动', 'The sky has moved; your chart stays')]) }, items: [origin, now(s)].filter(Boolean) },
				{ keys: [[step(s, '-', 'ball:day'), step(s, '-', 'ball:hour'), playKey(s, 2), step(s, '+', 'ball:hour'), step(s, '+', 'ball:day')].filter(Boolean)], units: 6, h: 112 },
				cards([flip(s), view, flatCard(s) || { id: 'ball:drag', label: L('拖动时间', 'Drag the time'), sub: L('前后各一天', 'A day either way'), to: 'time' }, newChart(s)]),
				charts(s), modules(s),
			];
		}
		return [
			s.time ? { status: { tall: true, big: c.when || s.time.current, sub: join([L('出生时间', 'Birth time'), c.now ? '' : c.name, c.place, c.houses, c.zodiac]) }, items: [now(s)] } : null,
			s.time ? { keys: [[step(s, '-', '1d'), step(s, '-', '1h'), s.chart ? { id: 'chart:when', label: L('改时间', 'Set time'), span: 2, to: 'chart' } : null, step(s, '+', '1h'), step(s, '+', '1d')].filter(Boolean)], units: 6, h: 112 } : null,
			cards([flip(s), view, flatCard(s), newChart(s)]), charts(s), modules(s),
		];
	},
	pdsphere(s){
		const d = s.direction || {}, c = s.card || {}, key = (id, more)=>{ const it = pick(s, id); return it ? { ...it, ...more } : null; }, go = pick(s, 'play:1'), again = pick(s, 'play:9'), reset = pick(s, 'play:2');
		return [
			{ status: { tall: true, big: d.big || (c.now ? c.when : c.name) || '', sub: d.sub || join(c.now ? [c.place] : [c.when, c.place]), bad: !!d.bad }, items: [again, reset].filter(Boolean) },
			go ? { units: 11, h: 112, keys: [[key('play:3', { icon: 'prev', span: 2 }), { ...go, active: false, primary: true, icon: go.active ? 'pause' : 'play', span: 3 }, key('play:4', { icon: 'next', span: 2 }), ...['play:50', 'play:100', 'play:200', 'play:400'].map((id)=>key(id, { kind: 'seg' }))].filter(Boolean)] } : null,
			cards([
				s.events ? { id: 'pd:today', label: L('今天前后', 'Around today'), sub: L('离今天最近的几条', 'Nearest to today'), to: 'events' } : null,
				{ id: 'tab:view', label: L('视角', 'View'), sub: standing(s) },
				s.chart ? { id: 'chart:when', label: L('修正出生时间', 'Adjust birth time'), sub: `${c.when || ''}`.split(' ')[1] || L('年月日时分', 'Date and time'), to: 'chart' } : null, newChart(s),
			]),
			charts(s), modules(s),
		];
	},
};
// 没说是哪个模块的(没有应用那一面):有什么写什么
const bare = (s)=>[
	s.time ? { status: { big: s.time.current, sub: '' }, items: [now(s)] } : null, s.time && allPairs(s).length ? { steppers: allPairs(s) } : null, charts(s), modules(s),
];
// 3D 星盘正换画法(s.swapping):新的还没装好,先留着原来那几颗、都点不着。两种画法的「加一小时」同一个位置,一个转天、一个改出生时间 —— 换到一半绝不能换成另一件事。
// 与时刻无关的(页签、换模块、换一盘、站法)照旧点得着
const LIVE = /^(tab:|module:|profile:|view:|chart:(new|saved)$)/;
const freeze = (it)=>(it && !LIVE.test(it.id) ? { ...it, off: true, primary: false } : it);
const held = (s, rows)=>(!s.swapping ? rows : rows.map((r)=>({
	...r, ...(r.items ? { items: r.items.map(freeze) } : {}), ...(r.after ? { after: r.after.map(freeze) } : {}), ...(r.keys ? { keys: r.keys.map((ln)=>ln.map(freeze)) } : {}),
	...(r.steppers ? { steppers: r.steppers.map((x)=>({ ...x, minus: freeze(x.minus), plus: freeze(x.plus) })) } : {}), ...(r.tail ? { tail: freeze(r.tail) } : {}),
})));
export const homeRows = (s)=>held(s, (HOME[s.module] ? HOME[s.module](s) : bare(s)).filter(Boolean).filter((r)=>!r.grid || r.items.length));

// ---------- 时间页 ----------
const birth = (s)=>{
	const c = s.card || {}, moves = s.module === 'pdsphere' ? L('一挪,推运全部重算', 'moving it recalculates every direction') : L('一挪,整张盘重算', 'moving it recasts the chart');
	return [
		{ status: { big: c.when || s.time.current, sub: join([L('出生时间', 'Birth time'), moves]) }, items: [now(s)] },
		{ steppers: allPairs(s) },
		s.chart ? { grid: { cols: 2, h: 112 }, items: [
			{ id: 'chart:when', label: L('输入时间', 'Type a time'), sub: L('精确到秒', 'To the second'), kind: 'card', to: 'chart' }, { id: 'chart:place', label: L('换出生地', 'Change birthplace'), sub: c.place || L('未选', 'Not set'), kind: 'card', to: 'chart' },
		] } : null,
	];
};
const TIME = {
	planetarium(s){
		const sky = s.sky || {}, back = tick(pick(s, 'play:back')), step1 = pick(s, 'play:430820'), day = step1 && s.run && s.run.pick ? { ...step1, active: s.run.pick === step1.id } : step1;
		return [
			{ status: { big: s.time.current, sub: s.retry ? L('没取到这一刻的星空', 'The sky for this moment did not load') : join([sky.place, sky.zone]), bad: !!s.retry }, items: [...(s.retry ? [s.retry] : []), ...(s.time.home ? [s.time.home] : []), now(s)] },
			{ steppers: allPairs(s) },
			s.run ? { keys: [[back, playKey(s, 2), day].filter(Boolean)], units: 4 } : null,
			speeds(s),
			s.timeCards && s.timeCards.length ? { grid: { cols: 3, h: 112 }, items: s.timeCards.map((x)=>({ kind: 'card', ...x })) } : null,
		];
	},
	chart3d(s){
		if(!s.ball || !s.run){ return birth(s); }
		const origin = pick(s, 'ball:play:origin'), first = ['ball:year', 'ball:month', 'ball:day', 'ball:hour', 'ball:ten'];
		return [
			{ status: { big: s.time.current, sub: join([origin && origin.active ? L('起盘时刻', 'Chart time') : L('只转天', 'Turns the sky only'), L('命盘不动', 'your chart stays as it is')]) }, items: [origin, now(s)].filter(Boolean) },
			{ steppers: pairs(s, first) },
			{ steppers: pairs(s, ['ball:week', 'ball:sidereal', 'ball:four']), tail: { id: 'ball:drag', label: L('拖动时间', 'Drag the time'), span: 2, to: 'time' } },
			{ keys: [[tick(pick(s, 'ball:play:back')), playKey(s, 2)].filter(Boolean)], units: 3 },
			speeds(s),
		];
	},
	pdsphere: birth,
};
export const timeRows = (s)=>held(s, (s.time ? (TIME[s.module] || ((x)=>[{ status: { big: x.time.current, sub: '' }, items: [...(x.time.home ? [x.time.home] : []), now(x)] }, allPairs(x).length ? { steppers: allPairs(x) } : null, speeds(x)]))(s) : []).filter(Boolean));
