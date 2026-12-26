// 录时刻、时区、地点、经纬度的几张小页:「命盘」页(chartPage.js)与天文馆的「拨到某一刻」「选地点」(momentPage.js)共用这一份。
// 这里只管怎么敲、怎么排;敲好的归谁(改命盘、拨天空)由那两页自己办。
//   p = 正在改的那一份 { date, time, zone, zoneAuto, place };edit(st, 改动) → 改过以后的状态,由那两页给
//   st = { view: 'when' | 'zone' | 'place' | 'coords' | 那两页自己的, field, typed, query, found, finding, page, geo, said }
import {
	QUEST_YEAR_MIN, QUEST_YEAR_MAX, validateProfile, nowProfile, placeName, zoneForPlace, areaSoon, shiftProfileMonths, shiftProfileTime,
} from '../questProfile';
import { parseDateParts, formatSignedDate } from '../../utils/dateStrSafe';
import { geoPairToRecordFields } from '../../utils/aiTools/normalize/geoCompass';
import { L } from '../questI18n';

const SEARCH_WAIT_MS = 150;
const NAME_MAX = 40;
export const PLACES = 6;      // 选地点一页排几个

export const freshEntry = ()=>({ field: 'year', typed: '', query: '', found: null, finding: false, page: 0, geo: null, said: null });
export const two = (n)=>`${n}`.padStart(2, '0');

// ---------- 日期与时间:一格一格敲 ----------
export const FIELDS = [
	{ key: 'year', size: 4, min: QUEST_YEAR_MIN, max: QUEST_YEAR_MAX, name: ()=>L('年', 'Year'), one: ()=>L('年', 'year') },
	{ key: 'month', size: 2, min: 1, max: 12, name: ()=>L('月', 'Month'), one: ()=>L('个月', 'month') },
	{ key: 'day', size: 2, min: 1, max: 31, name: ()=>L('日', 'Day'), one: ()=>L('天', 'day') },
	{ key: 'hour', size: 2, min: 0, max: 23, name: ()=>L('时', 'Hour'), one: ()=>L('小时', 'hour') },
	{ key: 'minute', size: 2, min: 0, max: 59, name: ()=>L('分', 'Minute'), one: ()=>L('分钟', 'min') },
	{ key: 'second', size: 2, min: 0, max: 59, name: ()=>L('秒', 'Second'), one: ()=>L('秒', 'sec') },
];
// 经纬度:几度几分(排盘就用到分)。free = 前面不用补零,敲 5 再点别处就是五度
export const GEO_FIELDS = [
	{ key: 'lat', size: 2, min: 0, max: 90, free: true, name: ()=>L('纬度 · 度', 'Latitude °') },
	{ key: 'latm', size: 2, min: 0, max: 59, free: true, name: ()=>L('纬度 · 分', 'Latitude ′') },
	{ key: 'lon', size: 3, min: 0, max: 180, free: true, name: ()=>L('经度 · 度', 'Longitude °') },
	{ key: 'lonm', size: 2, min: 0, max: 59, free: true, name: ()=>L('经度 · 分', 'Longitude ′') },
];
const fieldsOf = (st)=>(st.view === 'coords' ? GEO_FIELDS : FIELDS);
const fieldOf = (st, key = st.field)=>fieldsOf(st).find((f)=>f.key === key) || fieldsOf(st)[0];
// 敲一个数字:null = 敲了它无论如何都出界,不收;done = 这一格填好了(敲满了,或再敲一位必定出界:月份敲 4 就是四月)
export function typeDigit(text, digit, { size, min, max, free }){
	const t = `${text}${digit}`, left = size - t.length;
	if(left < 0){ return null; }
	if(free){ return Number(t) > max ? null : { text: t, done: !left || Number(t) * 10 > max }; }
	const low = Number(t) * 10 ** left, high = low + 10 ** left - 1;
	if(low <= max && high >= min){ return { text: t, done: left === 0 }; }
	return size === 2 && Number(t) >= min && Number(t) <= max ? { text: t, done: true } : null;
}
function partsOf(p){
	const d = parseDateParts(p.date) || { year: 2000, month: 1, day: 1 }, t = /^(\d\d):(\d\d)(?::(\d\d))?/.exec(p.time || '') || ['', 0, 0, 0];
	return { ...d, hour: Number(t[1]), minute: Number(t[2]), second: Number(t[3] || 0) };
}
// 敲「分」是在写一个新的时刻:秒先归零,接着就轮到敲它(多半只知道到分,不能留着原来那盘的秒)
function withPart(p, key, n){
	const x = { ...partsOf(p), ...(key === 'minute' ? { second: 0 } : {}), [key]: n };
	return ['hour', 'minute', 'second'].includes(key) ? { time: `${two(x.hour)}:${two(x.minute)}:${two(x.second)}` } : { date: formatSignedDate(x.year, x.month, x.day) };
}
const STEP_MS = { day: 86400000, hour: 3600000, minute: 60000, second: 1000 };
const stepped = (p, key, n)=>(key === 'year' || key === 'month' ? shiftProfileMonths(p, n * (key === 'year' ? 12 : 1)) : shiftProfileTime(p, n * STEP_MS[key]));
// 「1990-06-15 08:30」;秒不是整分才写出来
export const momentText = (p)=>{ const t = `${p.time || ''}`; return `${p.date} ${/:00$/.test(t) && t.length > 5 ? t.slice(0, 5) : t}`; };

// ---------- 经纬度 ----------
// 与排盘同一种写法(「39n54」)换算,这里看到的几度几分就是排盘用的
export function geoOf(place){
	const rec = place && geoPairToRecordFields(place.gpsLat, place.gpsLon), a = /^(\d+)([ns])(\d+)$/.exec(rec ? rec.lat : '') || ['', 0, 'n', 0], b = /^(\d+)([ew])(\d+)$/.exec(rec ? rec.lon : '') || ['', 0, 'e', 0];
	return { lat: Number(a[1]), latm: Number(a[3]), south: a[2] === 's', lon: Number(b[1]), lonm: Number(b[3]), west: b[2] === 'w' };
}
const degreeOf = (d, m, minus)=>Math.round((d + m / 60) * 1e6) / 1e6 * (minus && (d || m) ? -1 : 1);
export const spotOfGeo = (g)=>({ gpsLat: degreeOf(g.lat, g.latm, g.south), gpsLon: degreeOf(g.lon, g.lonm, g.west) });
const geoWrong = (g)=>(g.lat * 60 + g.latm > 5400 ? L('纬度最多 90 度', 'Latitude goes up to 90°') : (g.lon * 60 + g.lonm > 10800 ? L('经度最多 180 度', 'Longitude goes up to 180°') : ''));
export const coordText = (place)=>{ const g = geoOf(place); return `${g.lat}°${two(g.latm)}′${g.south ? 'S' : 'N'} ${g.lon}°${two(g.lonm)}′${g.west ? 'W' : 'E'}`; };
// 写好的经纬度;没写对 = null(那一页自己写着哪里不对);一个字没改 = same(地名还作数)
export function typedSpot(st, place){
	const g = st.geo;
	if(!g || geoWrong(g)){ return null; }
	const was = geoOf(place), same = !!place && Object.keys(was).every((k)=>was[k] === g[k]);
	return { ...spotOfGeo(g), same };
}

// ---------- 时区 ----------
const ZONE_HOURS = Array.from({ length: 27 }, (_, i)=>i - 12);
const zoneParts = (z)=>{ const m = /^([+-])(\d\d):(\d\d)/.exec(z || '') || ['', '+', 8, 0], west = m[1] === '-', hour = Number(m[2]), minute = Number(m[3]); return { west, hour: west ? -hour : hour, minute, all: (west ? -1 : 1) * (hour * 60 + minute) }; };
const zoneText = (hour, minute, west = hour < 0)=>`${hour < 0 || (!hour && west) ? '-' : '+'}${two(Math.abs(hour))}:${two(minute)}`;
const zoneOfMinutes = (all)=>{ const n = Math.max(-959, Math.min(959, all)), a = Math.abs(n); return `${n < 0 ? '-' : '+'}${two(Math.floor(a / 60))}:${two(a % 60)}`; };
// 时区按地点自动时,换了日期或地点就重推(夏令时随日期变);日期还没敲完整就先放着。连时区一起给的(此刻)照给的
export function followZone(next, patch){
	return !patch.zone && (patch.date || patch.place || patch.zoneAuto) && next.zoneAuto !== false && next.place && !validateProfile(next).errors.date
		? { ...next, zone: zoneForPlace(next.place, next.date) || next.zone } : next;
}

// ---------- 地点 ----------
export const spotOf = (c)=>`${c.gpsLat},${c.gpsLon}`;
export const samePlace = (a, b)=>!!a && !!b && Number(a.gpsLat) === Number(b.gpsLat) && Number(a.gpsLon) === Number(b.gpsLon);
// 还没敲字时列出来的:眼下这一处,与存过的盘用过的地方
export function knownPlaces(place, profiles){
	const seen = new Set();
	return [place, ...(profiles || []).map((x)=>x && x.place)].filter((x)=>{ const k = x && Number.isFinite(Number(x.gpsLat)) && Number.isFinite(Number(x.gpsLon)) ? spotOf(x) : ''; if(!k || seen.has(k)){ return false; } seen.add(k); return true; });
}
export const degrees = (c)=>`${Math.round(Math.abs(c.gpsLat))}°${c.gpsLat < 0 ? 'S' : 'N'} ${Math.round(Math.abs(c.gpsLon))}°${c.gpsLon < 0 ? 'W' : 'E'}`;
// 候选下面那行写在哪一带;同名又同在一带的(美国有好几个 Springfield)前面再写上经纬度,分得开。手写的坐标没有名字,就写坐标
const spotName = (c)=>L(c.name, c.en || placeName(c)) || coordText(c);
const areaText = (c)=>{ const a = c.area || areaSoon(c.region); return L(a.zh, a.en); };

// 键盘:选地点、起名字、打字找星共用。naming = 起名字:每个词头一个字母大写
const LETTER = /^[a-z]$/;
export function typeText(text, verb, arg, naming = false){
	if(verb === 'clear'){ return ''; }
	if(verb === 'del'){ return text.slice(0, -1); }
	const ch = arg === 'space' ? ' ' : (arg === 'dash' ? '-' : arg), c = naming && LETTER.test(ch) && /(^|[ -])$/.test(text) ? ch.toUpperCase() : ch;
	return `${text}${c}`.replace(/^ +/, '').replace(/ {2,}/g, ' ').slice(0, NAME_MAX);
}

// ---------- 点了一下 ----------
const put = (st, p, edit, key, n)=>(st.view === 'coords' ? { ...st, geo: { ...st.geo, [key]: n } } : edit(st, withPart(p, key, n)));
// 数字键与「删」:敲到一半的先记在 typed 里。不归这里管 = null
export function digitKey(was, verb, arg, p, edit){
	if((verb !== 'n' && verb !== 'del') || (was.view !== 'when' && was.view !== 'coords')){ return null; }
	const f = fieldOf(was);
	if(verb === 'del'){
		const text = was.typed || `${(was.view === 'coords' ? was.geo : partsOf(p))[f.key]}`.padStart(f.free ? 1 : f.size, '0');
		return { ...was, typed: text.slice(0, -1), said: null };
	}
	const hit = typeDigit(was.typed, arg, f);
	if(!hit){ return { ...was, said: { k: 'range', field: f.key } }; }
	if(!hit.done){ return { ...was, typed: hit.text, said: null }; }
	const all = fieldsOf(was), at = all.indexOf(f), last = at === all.length - 1, full = last || f.key === 'minute';      // 敲到分就算填好了:秒可以不写
	return { ...put(was, p, edit, f.key, Number(hit.text)), typed: '', field: last ? f.key : all[at + 1].key, said: full ? { k: 'filled' } : null };
}
// 两位的格子敲了一位就去点别的:那一位就是它的值(年份敲到一半的不算数)
export function settle(st, p, edit){
	if(!st.typed){ return st; }
	const f = fieldOf(st), n = Number(st.typed), done = f.size < 4 && n >= f.min && n <= f.max;
	return { ...(done ? put(st, p, edit, f.key, n) : st), typed: '' };
}
// 其余的键;不归这里管 = null。fx 里的 find = 去查这个词
export function entryKey(st, verb, arg, { p, edit, now }){
	const only = (next)=>({ st: next, fx: [] });
	switch(verb){
	case 'f': return only({ ...st, field: fieldOf(st, arg).key, said: null });
	case 'next': { const all = fieldsOf(st); return only({ ...st, field: all[(all.indexOf(fieldOf(st)) + 1) % all.length].key, said: null }); }
	case 'step': {
		// 日期敲成了不存在的一天(2 月 31 日):按日历挪不动,先退到那个月的最后一天
		const whole = validateProfile(p).errors.date ? shiftProfileMonths(p, 0) : p, moved = stepped(whole, fieldOf(st).key, Number(arg));
		if(moved === whole && whole === p){ return only({ ...st, said: { k: 'range', field: 'year' } }); }
		return only(edit(st, { date: moved.date, time: moved.time }));
	}
	case 'now': {
		const n = nowProfile(new Date(now), p.place || undefined, p.zoneAuto === false ? p.zone : null);
		return only(edit(st, { date: n.date, time: n.time, zone: n.zone, ...(p.place ? {} : { place: n.place }) }));
	}
	case 'half': return only(st.geo ? { ...st, geo: { ...st.geo, ...(arg === 'n' || arg === 's' ? { south: arg === 's' } : { west: arg === 'w' }) }, said: null } : st);
	case 'page': return only({ ...st, page: Number(arg) || 0, armed: null });
	case 'k': case 'del': case 'clear': {
		const q = typeText(st.query, verb, arg);
		return { st: { ...st, query: q, page: 0, finding: !!q, found: q ? st.found : null }, fx: [{ do: 'find', q }] };
	}
	case 'zauto': return only(edit(st, { zoneAuto: true }));
	case 'zhour': return only(edit(st, { zoneAuto: false, zone: zoneText(Number(arg), zoneParts(p.zone).minute) }));
	case 'zminute': { const z = zoneParts(p.zone); return only(edit(st, { zoneAuto: false, zone: zoneText(z.hour, Number(arg), z.west) })); }
	case 'zstep': return only(edit(st, { zoneAuto: false, zone: zoneOfMinutes(zoneParts(p.zone).all + Number(arg)) }));
	default: return null;
	}
}

// ---------- 排成行 ----------
const LINES = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const typing = (t)=>`${t.length > 26 ? `…${t.slice(-25)}` : t}_`;      // 正在敲的字:长了只露后半截,看得到刚敲的那几个
const rangeText = (f, sky)=>(f.key === 'year' ? L(`${sky ? '可看' : '可排'} ${f.min}–${f.max} 年`, `Years ${f.min}–${f.max} are supported`) : L(`「${f.name()}」只能是 ${f.min}–${f.max}`, `${f.name()} must be ${f.min}–${f.max}`));
export const cut = (list, page, size)=>{ const pages = Math.max(1, Math.ceil(list.length / size)), at = Math.min(page, pages - 1); return { at, pages, items: list.slice(at * size, at * size + size) }; };
export const pageText = ({ at, pages })=>(pages > 1 ? { text: L(`第 ${at + 1} 页,共 ${pages} 页`, `Page ${at + 1} of ${pages}`) } : null);
export const foot = (note, items)=>({ label: '', display: note ? note.text : '', bad: !!(note && note.bad), small: true, alignRight: true, items });

export function entryRows(prefix){
	const btn = (k, label, more)=>({ id: `${prefix}${k}`, label, kind: 'plain', ...more });
	const back = (title)=>btn('back', L('返回', 'Back'), { back: true, title });      // 挪到左上角,旁边写这一页叫什么(见 xrPanel.js)
	const pager = (page, pages)=>(pages > 1 ? [btn(`page:${Math.max(0, page - 1)}`, '‹', { off: page <= 0 }), btn(`page:${Math.min(pages - 1, page + 1)}`, '›', { off: page >= pages - 1 })] : []);
	const boxes = (st, values)=>fieldsOf(st).map((x)=>{ const at = x === fieldOf(st); return btn(`f:${x.key}`, at && st.typed ? st.typed.padEnd(x.size, '_') : `${values[x.key]}`.padStart(x.free ? 1 : x.size, '0'), { sub: x.name(), active: at }); });
	const pad = ()=>({ keys: [[1, 2, 3], [4, 5, 6], [7, 8, 9]].map((ln)=>ln.map((n)=>btn(`n:${n}`, `${n}`))).concat([[btn('del', L('删', 'Del')), btn('n:0', '0'), btn('next', L('下一格', 'Next'))]]) });
	const letters = ()=>[
		Array.from(LINES[0]).map((c)=>btn(`k:${c}`, c.toUpperCase())),
		[...Array.from(LINES[1]).map((c)=>btn(`k:${c}`, c.toUpperCase())), btn('del', L('删', 'Del'))],
		[...Array.from(LINES[2]).map((c)=>btn(`k:${c}`, c.toUpperCase())), btn('k:dash', '-'), btn('k:space', L('空格', 'Space'), { span: 2 })],
	];
	const typed = (label, text, hint, items)=>({ label, ...(text || !hint ? { display: typing(text) } : { display: hint, hint: true }), alignRight: true, items });
	const wrongDigit = (st, sky)=>(st.said && st.said.k === 'range' ? { text: rangeText(fieldOf(st, st.said.field), sky), bad: true } : null);
	const filled = (st)=>!!(st.said && st.said.k === 'filled');
	return {
		btn, back, pager, letters, typed, filled,
		// side = 右边一栏的行;done = 填好以后说什么;items = 最下面的键;sky = 拨天空(不是排盘)
		when(st, p, { side, done, items, sky = false, note = null }){
			const f = fieldOf(st), bad = validateProfile(p).errors.date;
			// 还在敲年月日的时候,日子暂时对不上不算错(先敲月份再敲日,中间会路过不存在的一天)
			const say = wrongDigit(st, sky) || note || (bad && !['year', 'month', 'day'].includes(f.key) ? { text: bad, bad: true } : (filled(st) ? { text: done } : null));
			return [
				{ label: '', grid: { cols: 6, rows: 1, h: 104 }, items: boxes(st, partsOf(p)) },
				{ split: [[pad()], [{ keys: [[btn('step:-1', `−1 ${f.one()}`), btn('step:1', `+1 ${f.one()}`)]] }, ...side]] },
				foot(say, items),
			];
		},
		zone(p, manual){
			const z = zoneParts(p.zone), auto = p.zoneAuto !== false;
			return [
				{ label: L('时区', 'Time zone'), display: `UTC${p.zone}`, alignRight: true, items: [btn('zauto', L('按地点自动', 'Set from place'), { kind: 'toggle', on: auto }), back(L('时区', 'Time zone'))] },
				{ label: '', grid: { cols: 9, rows: 3, h: 84 }, items: ZONE_HOURS.map((h)=>btn(`zhour:${h}`, h < 0 ? `−${-h}` : `+${h}`, { active: z.hour === h && !(h === 0 && z.west) })) },
				{ label: L('分钟', 'Minutes'), seg: true, tight: true, items: [0, 15, 30, 45].map((m)=>btn(`zminute:${m}`, `:${two(m)}`, { active: z.minute === m, kind: 'seg' })), after: [btn('zstep:-1', L('−1 分', '−1 min')), btn('zstep:1', L('+1 分', '+1 min'))] },
				{ text: [auto ? L('按地点和日期自动推算,含夏令时。', 'Set from the place and date, including daylight saving time.') : manual], size: 34 },
			];
		},
		place(st, known, here){
			const all = st.query ? st.found || [] : known, twin = (c, a)=>!a || all.some((o)=>o !== c && spotName(o) === spotName(c) && areaText(o) === a);
			const about = (c)=>{ const a = areaText(c); return c.name ? [twin(c, a) ? degrees(c) : '', a].filter(Boolean).join(' · ') : a; };
			const list = cut(all, st.page, PLACES), lost = !!st.query && !st.finding && !!st.found && !st.found.length;
			return [
				typed(L('地点', 'Place'), st.query, L('用拼音或英文敲城市名', 'Type a city name'), [...(!st.query || lost ? [btn('coords', L('写经纬度', 'Coordinates'))] : []), ...pager(list.at, list.pages), ...(st.query ? [btn('clear', L('清空', 'Clear'))] : []), back(L('选地点', 'Choose a place'))]),
				list.items.length ? { label: '', grid: { cols: 3, rows: 2, h: 104 }, items: list.items.map((c)=>btn(`hit:${spotOf(c)}`, spotName(c), { sub: about(c), active: samePlace(c, here) })) }
					: { text: [lost ? L('没找到。换个写法,选附近的大城市,或写经纬度', 'No match. Try another spelling, a larger city nearby, or enter coordinates') : (st.query ? L('正在找…', 'Searching…') : '')], size: 36, h: 222 },
				{ keys: letters() },
			];
		},
		coords(st, { hint, note = null }){
			const g = st.geo || geoOf(null), wrong = geoWrong(g);
			const pair = (a, b, on)=>[btn(`half:${a[0]}`, a[1], { active: !on }), btn(`half:${b[0]}`, b[1], { active: on })];
			return [
				{ label: '', grid: { cols: 4, rows: 1, h: 104 }, items: boxes(st, g) },
				{ split: [[pad()], [
					{ keys: [pair(['n', L('北纬', 'North')], ['s', L('南纬', 'South')], g.south), pair(['e', L('东经', 'East')], ['w', L('西经', 'West')], g.west)] },
					{ text: [L('点上面一格,再敲数字。1 度 = 60 分。', 'Tap a box above, then the digits.'), ...hint], size: 34 },
				]] },
				foot(wrongDigit(st) || note || (wrong ? { text: wrong, bad: true } : { text: coordText(spotOfGeo(g)) }), [...(wrong ? [] : [btn('coords-ok', L('用这里', 'Use this place'), { primary: true })]), back(L('写经纬度', 'Coordinates'))]),
			];
		},
	};
}

// 查城市:敲着敲着才查一次;换了词、离开了这一页,先前查的不作数
export function createFinder({ search, warm, put: give }){
	let seq = 0, timer = null;
	const stop = ()=>{ seq += 1; clearTimeout(timer); };
	return {
		stop,
		warm(){ warm().catch(()=>{}); },
		find(q, date){
			stop();
			if(!q.trim()){ return; }
			const mine = seq, gone = ()=>mine !== seq, done = (found)=>{ if(!gone()){ give(found); } };
			timer = setTimeout(()=>{ search(q, { date, limit: PLACES * 3, gone }).then(done, ()=>done([])); }, SEARCH_WAIT_MS);
		},
	};
}
