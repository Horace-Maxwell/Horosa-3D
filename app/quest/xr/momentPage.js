// 天文馆的两张小页:「拨到某一刻」(年月日时分秒与时区都能敲)与「选地点」(查城市,或写经纬度)。只动正看着的天,不动命盘。
// 怎么敲、怎么排与「命盘」页共用一份(entryPages.js)。选好地点、点了「拨过去」当场就去办,这一页自己收起。
//   page = createMomentPage()
//   page.open('when' | 'place', env);page.rows(env) → 面板的行(收着 = null);page.act(去掉前缀的 id, env);page.close();page.view(收着 = null)
// env = { now(毫秒), date, time, zone, place: { name, en, gpsLat, gpsLon }(都是正看着的这片天的), profiles,
//         goWhen({ date, time, zone }), goPlace({ name, en, gpsLat, gpsLon, zone }):返回 false = 没去成(出了可看的年代),这一页就还开着、敲过的都在 }
import { validateProfile, normalizeTime, noteSpot, searchPlaces, warmPlaces, yearLimitText, zoneAcross, zoneForPlace } from '../questProfile';
import { ianaTimezoneAt } from '../../utils/timezone';
import { L } from '../questI18n';
import { freshEntry, digitKey, settle, entryKey, followZone, geoOf, typedSpot, knownPlaces, samePlace, spotOf, entryRows, createFinder } from './entryPages';

export const MOMENT_ID = 'sky-at:';
const PAGE = entryRows(MOMENT_ID), { btn, back } = PAGE;
const CLEAN = { query: '', found: null, finding: false };
const go = (st, view, more)=>({ ...st, view, page: 0, typed: '', said: null, ...more });
const change = (st, patch)=>({ ...st, draft: followZone({ ...st.draft, ...patch }, patch), said: null });
const toPlaces = (st)=>({ st: go(st, 'place', CLEAN), fx: [{ do: 'warm' }] });

// 打开时照正看着的那一刻填好;往后天空接着走,敲到一半的不跟着变
export function openMoment(kind, env){
	const time = normalizeTime(env.time), draft = { date: env.date, time, zone: env.zone, place: env.place || null };
	draft.zoneAuto = !env.place || zoneForPlace(env.place, env.date) === env.zone;      // 正用着的时区就是此地此日的:改了日期跟着换夏令时
	const st = { ...freshEntry(), view: 'when', draft };
	return kind === 'place' ? toPlaces(st) : { st, fx: [] };
}

// 点了一下:st = null 就是收起了;fx 里的 when / place = 交出去的
export function reduceMoment(was, key, env){
	const at = key.indexOf(':'), verb = at < 0 ? key : key.slice(0, at), arg = at < 0 ? '' : key.slice(at + 1);
	const only = (st)=>({ st, fx: [] });
	const digit = digitKey(was, verb, arg, was.draft, change);
	if(digit){ return only(digit); }
	const st = settle(was, was.draft, change), p = st.draft;
	// 换个地方看的还是这一刻:钟面换成那里的(见 skyBridge.js 的 goPlace),时区照那里这一刻用的。
	// 查不出时区的(正好写成 0°、0°)留着正用的:zoneAcross 查不到时给的是北京的
	const leave = (place)=>{
		const gpsLat = Number(place.gpsLat), gpsLon = Number(place.gpsLon), zone = ianaTimezoneAt(gpsLat, gpsLon) ? zoneAcross(env, place) : '';
		return { st: null, fx: [{ do: 'place', place: { name: place.name || '', en: place.en || '', gpsLat, gpsLon, zone: zone || env.zone } }] };
	};
	const shared = entryKey(st, verb, arg, { p, edit: change, now: env.now });
	if(shared){ return shared; }
	switch(verb){
	case 'back': return st.view === 'zone' ? only(go(st, 'when')) : (st.view === 'coords' ? toPlaces(st) : only(null));
	case 'zone': return only(go(st, 'zone'));
	case 'coords': return only(go(st, 'coords', { ...CLEAN, field: 'lat', geo: geoOf(env.place) }));
	case 'hit': {
		const c = [...(st.found || []), ...knownPlaces(env.place, env.profiles)].find((x)=>spotOf(x) === arg);
		return !c ? only(st) : (samePlace(c, env.place) ? only(null) : leave(c));
	}
	case 'coords-ok': {
		const spot = st.view === 'coords' ? typedSpot(st, env.place) : null;
		return !spot ? only(st) : (spot.same ? only(null) : leave(spot));
	}
	case 'go': {
		if(st.view !== 'when'){ return only(st); }
		const { errors } = validateProfile(p), wrong = errors.date || errors.time || errors.zone;
		return wrong ? only({ ...st, said: { k: 'bad', text: wrong } }) : { st: null, fx: [{ do: 'when', at: { date: p.date, time: p.time, zone: p.zone } }] };
	}
	default: return only(st);
	}
}

const refusal = (st)=>(st.said && st.said.k === 'bad' ? { text: st.said.text, bad: true } : null);
const VIEWS = {
	when(st){
		const p = st.draft;
		return PAGE.when(st, p, {
			sky: true, note: refusal(st),
			side: [{ keys: [[btn('now', L('填此刻', 'Use now')), btn('zone', `UTC${p.zone}`)]] }, { text: [L('点上面一格,再敲数字;填满自动到下一格。', 'Tap a box above, then the digits.'), L('写那里钟面上的时间,24 小时制。', 'Use local 24-hour clock time.'), L('只拨天空,命盘不动。', 'Your chart stays as it is.')], size: 34 }],
			done: L('填好了,点「拨过去」', 'All set. Tap Go there'),
			items: [btn('go', L('拨过去', 'Go there'), { primary: true }), back(L('拨到某一刻', 'Go to a date and time'))],
		});
	},
	zone: (st)=>PAGE.zone(st.draft, L('按你填的时区。钟面上的时间不变,换的是哪一刻。', 'Uses the zone you set. The clock reading stays; the moment changes.')),
	place: (st, env)=>PAGE.place(st, knownPlaces(env.place, env.profiles), env.place),
	coords: (st)=>PAGE.coords(st, { note: refusal(st), hint: [L('还是这一刻,换个地方看。', 'Same moment, seen from there.'), L('命盘不动。', 'Your chart stays as it is.')] }),
};
export const momentRows = (st, env)=>(VIEWS[st.view] || VIEWS.when)(st, env);

export function createMomentPage({ search = searchPlaces, warm = warmPlaces } = {}){
	let st = null;
	let first = null;           // 打开时填好的那一份:草稿不再是它 = 动过了
	const finder = createFinder({ search, warm, put: (found)=>{ if(st){ st = { ...st, found, finding: false, page: 0 }; } } });
	const settleTo = (out, env)=>{
		const was = st;
		st = out.st;      // 先记下(多半是收起),再叫天空去办:办的当口面板可能就来读
		if(!st || st.view !== 'place'){ finder.stop(); }
		const gone = (ok)=>{ if(ok === false){ st = { ...was, said: { k: 'bad', text: yearLimitText() } }; } };
		out.fx.forEach((f)=>{
			if(f.do === 'find'){ finder.find(f.q, env.date); }
			else if(f.do === 'warm'){ finder.warm(); }
			else if(f.do === 'when'){ gone(env.goWhen(f.at)); }
			else if(f.do === 'place'){ noteSpot(f.place); gone(env.goPlace(f.place)); }
		});
	};
	return {
		get view(){ return st ? st.view : null; },
		get state(){ return st; },
		open(kind, env){ settleTo(openMoment(kind, env), env); first = st && st.draft; },
		typing: ()=>!!st && (!!st.typed || !!st.query || st.draft !== first),
		close(){ st = null; finder.stop(); },
		rows: (env)=>(st ? momentRows(st, env) : null),
		act(key, env){ if(st){ settleTo(reduceMoment(st, key, env), env); } },
	};
}
