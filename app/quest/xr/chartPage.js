// 沉浸面板的「命盘」页:装好的应用一打开就在头显里,看不到平面上的命盘面板,所以录生日、选地点、宫制与黄道、存取命盘都在这里做。
// 规矩与平面那一份相同(校验、时区跟地点与日期走、离线查城市:questProfile.js;存盘:questStore.js)。
//   reduceChart(st, 键, env) → { st, fx }     点一下以后的状态,和要应用去办的事(纯函数)
//   chartRows(st, env)       → 面板的行(版面见 xrPanel.js 的 layoutRows)
//   createChartPage()        记着状态、替 reduceChart 办事(查城市隔一会儿才查)。整个应用一份:收起面板、换语言都还在;换模块、菜单回首页时小页收起,改过的草稿留着(fresh)
//                            退出应用再打开,改过的草稿也还在(shelf = questStore 的 draftShelf;系统手势一捏就退出,敲到一半的生日不能没了)
// env = { profile, profiles, options:{ hsys, zodiacal, siderealAyanamsa }, computing, failure, now(毫秒),
//         apply(命盘), save(命盘, 要不要重算, 正看着的改成什么样:不给就是存的那份) → 存进去没有, remove(id), setOptions(值) }
// 存着的日期、时刻、地点只有点「保存 / 覆盖原来的」才会变
// st.draft = 改到一半的命盘(null = 没改,照着正在看的那一盘显示):外头换了盘、挪了时刻,改到一半的不动
import {
	validateProfile, normalizeTime, placeRecord, placeName, searchPlaces, warmPlaces,
	autoProfileName, isAutoName, isSouthern, profileDisplayName, profileSummary, sameReading, withReading,
} from '../questProfile';
import { MAX_PROFILES, newProfileId } from '../questStore';
import { HOUSE_SYSTEM_OPTIONS, buildZodiacOptions, groupOptions, zodiacSelectValue, parseZodiacSelectValue } from '../../constants/AstroConst';
import { L, uiText } from '../questI18n';
import {
	freshEntry, digitKey, settle as settleKey, entryKey, typeText, followZone, geoOf, typedSpot, coordText, momentText, knownPlaces, samePlace, spotOf, entryRows, createFinder, foot, cut, pageText,
} from './entryPages';
import { textWidth } from './xrPanel';

export { FIELDS, typeDigit } from './entryPages';
export const CHART_ID = 'chart:';
const ARM_MS = 6000;                  // 「删除」点第一下后这么久之内再点才真删
const SAVED = 8, HOUSES = 15, ZODIACS = 8;     // 各单子一页排几个
const SAID_W = 860;                   // 名字底下那一行最多这么宽(右边是改名、存过的、新建)

// blank = 点「新建」时照抄正看着的那一份:还是它就是一格没动过
export const freshChart = ()=>({ view: 'main', draft: null, blank: null, ...freshEntry(), cat: null, text: '', armed: null });

const here = (st, env)=>st.draft || env.profile;
const storedOf = (p, env)=>(env.profiles || []).find((x)=>x.id === p.id) || null;
export const sameMoment = (a, b)=>a.date === b.date && normalizeTime(a.time) === normalizeTime(b.time) && a.zone === b.zone && samePlace(a.place, b.place);

// ---------- 改到一半的命盘 ----------
/** 真改过的草稿(刚点「新建」、一格没动的不算) */
export const isEdited = (st)=>!!st && !!st.draft && (!!st.held || st.draft !== st.blank);
// 退回来时草稿与正看着的是一回事:不留,不然一直挂着一张没起的盘。没存成的那一份(held)例外:本机上只有这一份草稿
const idle = (st, env)=>{
	const a = st.draft, b = env.profile;
	return !!a && !st.held && (!isEdited(st) || (sameMoment(a, b) && sameReading(a, b) && (a.zoneAuto !== false) === (b.zoneAuto !== false) && (!a.name || a.name === b.name)));
};
function edit(st, env, patch){
	const was = here(st, env), next = { ...was, ...patch };
	if(patch.name === undefined && isAutoName(was)){ next.name = ''; }      // 自动起的名字跟着日期地点走,存的时候再起
	if(next.id === 'now'){ next.id = null; }
	return { ...st, draft: followZone(patch.place ? withReading(next, next.southchart) : next, patch), said: null };
}
const seal = (p, asNew)=>{
	const fixed = { ...p, time: normalizeTime(p.time) }, kept = !asNew && p.id && p.id !== 'now';
	return { ...fixed, id: kept ? p.id : newProfileId(), name: isAutoName(p) ? autoProfileName(fixed) : `${p.name}`.trim() };
};
const go = (st, view, more)=>({ ...st, view, page: 0, typed: '', armed: null, said: null, ...more });
const CLEAN = { query: '', found: null, finding: false };

// 点了 id(去掉前缀)以后
export function reduceChart(was, key, env){
	const cut = key.indexOf(':'), verb = cut < 0 ? key : key.slice(0, cut), arg = cut < 0 ? '' : key.slice(cut + 1);
	const none = (st)=>({ st, fx: [] }), change = (st, patch)=>edit(st, env, patch);
	const digit = digitKey(was, verb, arg, here(was, env), change);
	if(digit){ return none(digit); }
	const st = settleKey(was, here(was, env), change), p = here(st, env);
	if(st.view === 'name' && ['k', 'n', 'del', 'clear'].includes(verb)){ return none({ ...st, text: typeText(st.text, verb, arg, true) }); }
	const shared = entryKey(st, verb, arg, { p, edit: change, now: env.now });
	if(shared){ return shared; }
	switch(verb){
	case 'back': return st.view === 'coords' ? { st: go(st, 'place', CLEAN), fx: [{ do: 'warm' }] } : none(go(idle(st, env) ? { ...st, draft: null } : st, 'main', CLEAN));
	// 换到哪一小页
	case 'new': { const draft = { ...p, id: null, name: '' }; return none(go({ ...st, draft, held: false, blank: isEdited(st) ? null : draft }, 'when', { field: 'year' })); }
	case 'when': return none(go(st, 'when', { field: 'year' }));
	case 'place': return { st: go(st, 'place', CLEAN), fx: [{ do: 'warm' }] };
	case 'coords': return none(go(st, 'coords', { ...CLEAN, field: 'lat', geo: geoOf(p.place) }));
	case 'rename': return none(go(st, 'name', { text: isAutoName(p) ? '' : p.name, was: isAutoName(p) ? '' : p.name }));
	case 'zodiac': return none(go(st, 'zodiac', { cat: null }));
	case 'zone': case 'houses': case 'saved': case 'south': return none(go(st, verb));
	// 地点:从单子里点一处,或写好了经纬度。坐标一个字没改的照旧(地名还作数)
	case 'hit': {
		const c = [...(st.found || []), ...knownPlaces(env.profile && env.profile.place, env.profiles)].find((x)=>spotOf(x) === arg);
		return none(c ? go(change(st, { place: placeRecord(c), zoneAuto: true }), 'main', CLEAN) : st);
	}
	case 'coords-ok': {
		const at = st.view === 'coords' ? typedSpot(st, p.place) : null;
		return none(!at ? st : go(at.same ? st : change(st, { place: placeRecord({ name: '', gpsLat: at.gpsLat, gpsLon: at.gpsLon }), zoneAuto: true }), 'main'));
	}
	// 宫制与黄道:同平面 3D 星盘页上的两个下拉框,选了当场生效
	case 'house': return { st, fx: [{ do: 'options', values: { hsys: Number(arg) } }] };
	case 'zcat': return none({ ...st, cat: Number(arg), page: 0 });
	case 'z': return { st, fx: [{ do: 'options', values: parseZodiacSelectValue(arg) }] };
	// 南半球星座:正看着的是南纬的盘就当场重算;改到一半的那份也记上(起盘时照它)
	case 's': {
		const on = arg === '1';
		return isSouthern(p.place) ? { st: st.draft ? { ...st, draft: withReading(st.draft, on) } : st, fx: isSouthern(env.profile.place) ? [{ do: 'options', values: { southchart: on ? 1 : 0 } }] : [] } : none(st);
	}
	// 名字:存过的盘只是改名,当场就存。存着的日期地点照旧 —— 正看着的可能挪过时刻,那不是要改它的生日;正看着的只跟着换名字
	case 'name-auto': case 'name-ok': {
		const name = verb === 'name-ok' ? st.text.trim() : '', kept = !st.draft && storedOf(p, env), named = (x)=>({ ...x, name: name || autoProfileName(x) });
		return kept ? { st: go(st, 'main'), fx: [{ do: 'save', p: named(kept), recalc: false, ...(sameMoment(kept, p) && sameReading(kept, p) ? {} : { shown: named(p) }) }] } : none(go(edit(st, env, { name }), 'main'));
	}
	// 存过的命盘
	case 'load': { const hit = (env.profiles || []).find((x)=>x.id === arg); return hit ? { st: go({ ...st, draft: null }, 'main'), fx: [{ do: 'apply', p: hit }] } : none(st); }
	case 'drop': return armedAt(st, env) === arg ? { st: { ...st, armed: null, draft: st.draft && st.draft.id === arg ? null : st.draft }, fx: [{ do: 'remove', id: arg }] } : none({ ...st, armed: { id: arg, at: env.now } });
	// 起盘 / 保存
	case 'undo': return none(go({ ...st, draft: null }, 'main'));
	case 'cast': case 'save': case 'save-new': {
		if(!validateProfile({ ...p, time: normalizeTime(p.time) }).ok){ return none(go(st, 'main')); }      // 哪里不对,那一页自己写着
		if(verb === 'cast'){
			const ready = st.draft ? seal(p) : p;
			return { st: go({ ...st, draft: null }, 'main', { said: { k: 'cast' } }), fx: [{ do: 'apply', p: ready }] };
		}
		// 另存一份:名字还是原来那盘的(没改过名)就不照搬,免得两张同名的分不出来
		const base = storedOf(p, env), copy = verb === 'save-new', made = seal(copy && base && base.name === p.name ? { ...p, name: '' } : p, copy);
		if((env.profiles || []).length >= MAX_PROFILES && !storedOf(made, env)){ return none({ ...st, said: { k: 'full' } }); }
		return { st: go({ ...st, draft: null }, 'main'), fx: [{ do: 'save', p: made, recalc: !!env.failure || !sameMoment(made, env.profile) || !sameReading(made, env.profile) }] };
	}
	default: return none(st);
	}
}
const armedAt = (st, env)=>(st.armed && env.now - st.armed.at < ARM_MS ? st.armed.id : null);

// ---------- 宫制与黄道 ----------
const HOUSE_EN = { 8: 'Equal, MC mid-10th', 24: 'Whole Sign (Fortune)' };
const plainEn = (s)=>uiText(s.replace(/（([^（）]*)）/g, (m, x)=>(/[㐀-鿿]/.test(x) ? '' : ` (${x})`)).replace(/\s*\/\s*[㐀-鿿]+$/, '').trim(), 'astrochart3D');
export const houseName = (v)=>{ const o = HOUSE_SYSTEM_OPTIONS.find((x)=>x.value === Number(v)); return o ? L(o.label, HOUSE_EN[o.value] || uiText(o.label, 'astrochart3D')) : ''; };
// 「自定义」一项要在桌面版的设置里先填数,头显版没有那一页:不列
const ZODIAC_GROUPS = groupOptions(buildZodiacOptions().filter((o)=>o.value !== 'sidereal:user'));
const GROUP_NAME = { '回归黄道': ['回归', 'Tropical'], '恒星·印度主流': ['印度', 'Indian'], '恒星·真星·古典': ['真星古典', 'Classical'], '恒星·西占恒星': ['西占', 'Western'], '恒星·银道/银心': ['银河', 'Galactic'], '恒星·历史/历元': ['历史', 'Historical'] };
const zodiacLabel = (o)=>(o.value === 'tropical' ? L('回归黄道', 'Tropical') : L(o.label, plainEn(o.label)));
export const zodiacName = (options)=>{ const v = zodiacSelectValue(options.zodiacal, options.siderealAyanamsa), o = [].concat(...ZODIAC_GROUPS.map((g)=>g.items)).find((x)=>x.value === v); return o ? zodiacLabel(o) : L('自定义', 'Custom'); };

// 南半球星座的两种读法:名字照桌面版
export const readingName = (on)=>uiText(on ? '涵义星座' : '天文星座', 'astrochart3D');

// ---------- 各小页的行 ----------
const PAGE = entryRows(CHART_ID), { btn, back: BACK, pager, letters, typed } = PAGE;
const busyNote = (env)=>(env.computing ? { text: L('正在计算…', 'Calculating…') } : (env.failure ? { text: `${L('没能算出来:', 'Couldn’t calculate: ')}${env.failure}`, bad: true } : null));

// 哪里不对,起不了盘:{ date…, any 头一样 }
const faultsOf = (p)=>{ const { errors } = validateProfile({ ...p, time: normalizeTime(p.time) }); return { ...errors, any: errors.date || errors.time || (errors.zone && L('这个时区算不了,点「时区」另选', 'This time zone can’t be used. Tap Time zone.')) || errors.place }; };

const VIEWS = {
	main(st, env){
		const p = here(st, env), kept = storedOf(p, env), wrong = faultsOf(p).any;
		const renamed = !!kept && (p.name || '') !== (kept.name || '') && !(isAutoName(p) && isAutoName(kept)), changed = !!kept && (renamed || !sameMoment(kept, p) || !sameReading(kept, p));
		const due = !!st.draft && !sameMoment(st.draft, env.profile), n = (env.profiles || []).length, south = isSouthern(p.place);
		const note = ()=>{
			if(wrong){ return { text: wrong, bad: true }; }
			if(st.said && st.said.k === 'full'){ return { text: L(`最多存 ${MAX_PROFILES} 个,先删掉几个`, `${MAX_PROFILES} charts is the limit. Delete some first.`), bad: true }; }
			if(st.said && st.said.k === 'nosave'){ return { text: L('没能存下来', 'Couldn’t save it'), bad: true }; }
			if(due){ return { text: L('点「起盘」就换成这一盘', 'Tap Cast to show this chart') }; }
			return busyNote(env) || { text: kept && !changed ? L('这一盘存着', 'This chart is saved') : (st.said && st.said.k === 'cast' ? L('起好了。想留着就存下来', 'Done. Save it if you want to keep it')
				: (p.id === 'now' ? L('看自己的盘:点「新建」', 'For your own chart, tap New') : L('这一盘还没保存', 'Not saved yet'))) };
		};
		const saves = !kept ? [btn('save', L('保存', 'Save'))] : (changed ? [btn('save-new', L('存成新的', 'Save as new')), btn('save', L('覆盖原来的', 'Replace saved'))] : []);
		// 出错的原因可长可短:名字底下一行写不下,就另起一行、写满整行
		const said = note(), long = !!said.bad && textWidth(said.text, 36) > SAID_W, card = (k, label, under)=>btn(k, label, { sub: under, kind: 'card' });
		return [
			{ status: { big: st.draft && isAutoName(p) ? autoProfileName(p) : profileDisplayName(p), sub: long ? '' : said.text, bad: !!said.bad }, items: [btn('rename', L('改名', 'Rename')), btn('saved', n ? L(`存过的 ${n}`, `Saved ${n}`) : L('存过的', 'Saved')), btn('new', L('新建', 'New'))] },
			...(long ? [{ display: said.text, small: true, bad: true, items: [] }] : []),
			{ grid: { cols: 3, rows: 1, h: 140 }, items: [card('when', momentText(p), L('时间', 'Date and time')), card('place', placeName(p.place) || (p.place ? coordText(p.place) : L('未选', 'Not set')), L('地点', 'Place')),
				card('zone', `UTC${p.zone}`, p.zoneAuto === false ? L('时区 · 手动', 'Time zone · set by hand') : L('时区 · 按地点自动', 'Time zone · set from place'))] },
			{ grid: { cols: south ? 3 : 2, rows: 1, h: 112 }, items: [card('houses', houseName(env.options.hsys), L('宫制', 'House system')), card('zodiac', zodiacName(env.options), L('黄道', 'Zodiac')),
				...(south ? [card('south', readingName(p.southchart), uiText('南半球星座', 'astrochart3D'))] : [])] },
			foot({ text: L('点一格就改', 'Tap a box to change it') }, [btn('now', L('填此刻', 'Use now')), ...(st.draft ? [btn('undo', L('不改了', 'Undo'))] : []), ...(wrong ? [] : [...saves, btn('cast', L('起盘', 'Cast'), due ? { primary: true } : {})])]),
		];
	},
	// 「起盘」就在这一页:从首页、「时间」页点进来改个时刻的,不用再找到「命盘」页去。两位的格子才敲了一位也算数(点下去先落定它)
	when(st, env){
		const p = here(settleKey(st, here(st, env), (x, patch)=>edit(x, env, patch)), env), wrong = faultsOf(p), due = !wrong.any && !sameMoment(p, env.profile);
		return PAGE.when(st, here(st, env), {
			side: [{ keys: [[btn('now', L('填此刻', 'Use current time'))]] }, { text: [L('点上面一格,再敲数字;填满自动到下一格。', 'Tap a box above, then the digits.'), L('时间用 24 小时制,写当地钟面时间。', 'Use 24-hour local clock time.')], size: 34 }],
			done: wrong.place ? L('填好了,接着选地点', 'All set. Now choose the place') : L('填好了。地点也对就点「起盘」', 'All set. If the place is right too, tap Cast'),
			items: [btn('place', L('选地点', 'Set place'), wrong.place && PAGE.filled(st) ? { primary: true } : {}), btn('cast', L('起盘', 'Cast'), due ? { primary: true } : { off: true }), BACK(L('改时间', 'Date and time'))],
		});
	},
	place: (st, env)=>PAGE.place(st, knownPlaces(env.profile && env.profile.place, env.profiles), here(st, env).place),
	coords: (st)=>PAGE.coords(st, { hint: [L('时区跟着这里走。', 'The time zone follows this place.')] }),
	zone: (st, env)=>PAGE.zone(here(st, env), L('按你填的时区计算。换了地点会改回自动。', 'Uses the zone you set. Choosing a place sets it automatically again.')),
	south(st, env){
		const on = !!here(st, env).southchart;
		return [
			{ label: '', grid: { cols: 2, rows: 1, h: 104 }, items: [0, 1].map((i)=>btn(`s:${i}`, readingName(i), { active: on === !!i })) },
			{ text: [L('天文星座:照天上的黄经写星座。', 'Astronomical: signs as they are in the sky.'), L('涵义星座:整张盘的黄经转 180°,白羊写成天秤,金牛写成天蝎。', 'Symbolic: every longitude turns 180°, so Aries reads as Libra.'), L('天上的位置不变,只换写在上面的星座。只对南纬的盘有用。', 'Positions in the sky stay the same. Southern latitudes only.')], size: 36 },
			foot(busyNote(env), [BACK(uiText('南半球星座', 'astrochart3D'))]),
		];
	},
	houses(st, env){
		const list = cut(HOUSE_SYSTEM_OPTIONS, st.page, HOUSES);
		return [
			{ label: '', grid: { cols: 3, rows: 5, h: 84 }, items: list.items.map((o)=>btn(`house:${o.value}`, houseName(o.value), { active: Number(env.options.hsys) === o.value })) },
			foot(busyNote(env) || pageText(list), [...pager(list.at, list.pages), BACK(L('宫制', 'House system'))]),
		];
	},
	zodiac(st, env){
		const now = zodiacSelectValue(env.options.zodiacal, env.options.siderealAyanamsa), mine = Math.max(0, ZODIAC_GROUPS.findIndex((g)=>g.items.some((o)=>o.value === now)));
		const cat = st.cat === null ? mine : Math.min(st.cat, ZODIAC_GROUPS.length - 1), list = cut(ZODIAC_GROUPS[cat].items, st.page, ZODIACS);
		return [
			{ seg: true, items: ZODIAC_GROUPS.map((g, i)=>btn(`zcat:${i}`, L(...(GROUP_NAME[g.group] || [g.group, uiText(g.group, 'astrochart3D')])), { active: i === cat, kind: 'seg' })) },
			{ label: '', grid: { cols: 2, rows: 4, h: 84 }, items: list.items.map((o)=>btn(`z:${o.value}`, zodiacLabel(o), { active: o.value === now })) },
			foot(busyNote(env) || pageText(list), [...pager(list.at, list.pages), BACK(L('黄道', 'Zodiac'))]),
		];
	},
	saved(st, env){
		const all = env.profiles || [], list = cut(all, st.page, SAVED), arm = armedAt(st, env);
		const cell = (p)=>[btn(`load:${p.id}`, profileDisplayName(p), { sub: profileSummary(p), span: 6, active: !st.draft && env.profile.id === p.id }), btn(`drop:${p.id}`, arm === p.id ? L('再点一下', 'Sure?') : L('删除', 'Delete'), { span: 2, kind: 'danger', armed: arm === p.id })];
		const lines = [];
		list.items.forEach((p, i)=>{ if(i % 2){ lines[lines.length - 1].push(...cell(p)); }else{ lines.push(cell(p)); } });
		return [
			all.length ? { keys: lines, h: 104, units: 16, lines: SAVED / 2 } : { text: [L('还没有存过的命盘。起好一盘,点「保存」就在这里。', 'No saved charts yet. Cast a chart and tap Save to keep it here.')], size: 36, h: 458 },
			foot(arm ? { text: L('删了就找不回来', 'This can’t be undone'), bad: true } : pageText(list), [...pager(list.at, list.pages), BACK(L('存过的命盘', 'Saved charts'))]),
		];
	},
	name(st, env){
		const p = here(st, env), auto = autoProfileName((!st.draft && storedOf(p, env)) || p);
		return [
			typed(L('名字', 'Name'), st.text, '', [...(st.text ? [btn('clear', L('清空', 'Clear'))] : []), BACK(L('改名', 'Rename'))]),
			{ keys: [Array.from('1234567890').map((c)=>btn(`n:${c}`, c)), ...letters()] },
			foot({ text: L(`不写就叫「${auto}」`, `Left empty: ${auto}`) }, [btn('name-ok', L('好', 'Done'), { primary: true })]),
		];
	},
};
export const chartRows = (st, env)=>(VIEWS[st.view] || VIEWS.main)(st, env);

export function createChartPage({ search = searchPlaces, warm = warmPlaces, shelf = null } = {}){
	let st = { ...freshChart(), draft: shelf ? shelf.read() : null }, kept = st.draft;
	const keep = (env)=>{ if(st.held && !st.draft){ st = { ...st, held: false }; } const d = !st.draft || (env && idle(st, env)) ? null : st.draft; if(shelf && d !== kept){ kept = d; shelf.write(d); } };      // 改了又改回去的不算
	const finder = createFinder({ search, warm, put: (found)=>{ st = { ...st, found, finding: false, page: 0 }; } });
	const run = (f, env, had)=>{
		if(f.do === 'find'){ finder.find(f.q, here(st, env).date); }
		else if(f.do === 'warm'){ finder.warm(); }
		else if(f.do === 'apply'){ env.apply(f.p); }
		else if(f.do === 'remove'){ env.remove(f.id); }
		else if(f.do === 'options'){ env.setOptions(f.values); }
		else if(f.do === 'save' && !env.save(f.p, f.recalc, f.shown)){ st = { ...st, draft: st.draft || had, held: !!(st.draft || had), said: { k: 'nosave' } }; }      // 没存成:改的那份还在手里,也还留在本机
	};
	return {
		get state(){ return st; },
		rows: (env)=>chartRows(st, env),
		// 菜单回了首页、换了模块:开着的小页收起来,没动过的草稿不留(真改过的回到「命盘」页还在)
		fresh(){ finder.stop(); st = { ...go(isEdited(st) ? st : { ...st, draft: null }, 'main', CLEAN), cat: null, text: '' }; },
		// 敲过字还没办:日期、地点敲到一半,名字改了还没点「好」
		typing: ()=>!!st.typed || (st.view === 'place' && !!st.query) || (st.view === 'name' && st.text !== st.was),
		act(key, env){
			const out = reduceChart(st, key, env), had = st.draft;
			st = out.st;      // 先记下,再让应用去办:办的当口面板可能就来读
			if(st.view !== 'place'){ finder.stop(); }
			out.fx.forEach((f)=>run(f, env, had));
			keep(env);
		},
		// 这一盘在别处删掉了:照着它改到一半的那份也不留
		forget(id){ if(st.draft && st.draft.id === id){ st = { ...st, draft: null }; keep(); } },
	};
}
