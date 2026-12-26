// 菜单「解盘」页:桌面版 3D 星盘右栏的「信息 / 相位 / 行星 / 希腊点」四页,在头显里翻着看。字从那四个组件自己的 render 取(见 readTree.js),
// 这里只管折行、分栏、翻页。信息与相位照桌面版的次序排成两栏;行星与希腊点先出名单,点一个看它的全部数据。提到星体的一块点得动:转过去看它。
//   createReading({ chart }):chart.reply() = 桌面版组件手里那张盘,chart.main() = 组件本身(取它收到的 props),chart.turn(ref) = 转过去看
//   rows() 面板每隔几帧来问一次:排好的留着。没排好的一段一段排,每段不超过 SLICE_MS,排好之前写「正在整理」
import AstroInfo from '../../../components/astro/AstroInfo';
import AstroAspect from '../../../components/astro/AstroAspect';
import AstroPlanet from '../../../components/astro/AstroPlanet';
import AstroLots from '../../../components/astro/AstroLots';
import * as AstroHelper from '../../../components/astro/AstroHelper';
import * as AstroConst from '../../../constants/AstroConst';
import * as AstroText from '../../../constants/AstroText';
import { currentScriptMode } from '../../../utils/scriptMode';
import { L, getLang } from '../../questI18n';
import { wrapText } from '../holo';
import { drawn, readSteps, nameOf, refOf } from './readTree';

export const READ_ID = 'read:';
export const SLICE_MS = 2;
const SIZE = 34, LINE = 48, TITLE = 36, TITLE_LINE = 50;
const GAP = 26;                 // 面板排完一行自己空的(xrPanel 的 ROW_GAP)
const BODY = 654, HEAD = 84 + GAP, NOTE = LINE + GAP;
const COL = 739;                // 两栏各宽
const PADDED = 18;              // 点得动的一块,字的上下各留这么多:只有一行字时正好 84 高
const INDENT = '\u2003';        // 左边让出圆角(板上的字都贴着栏边写)
const BETWEEN = 14;
const INDEX = { cols: 3, lines: 4, h: 104 };
const CATS = [['info', '信息', 'Info'], ['aspect', '相位', 'Aspects'], ['planet', '行星', 'Planets'], ['lots', '希腊点', 'Lots']];
const LISTS = { planet: [AstroPlanet, AstroConst.LIST_OBJECTS], lots: [AstroLots, AstroConst.LOTS] };
const FIELDS = ['lon', 'lat', 'zone', 'hsys', 'zodiacal'];      // 「信息」页读的那几项(整个 fields 对象宿主每次重画都可能换新的)
const clock = ()=>(typeof performance !== 'undefined' ? performance.now() : Date.now());

const usable = (value)=>!!(value && !value.err && value.chart && Array.isArray(value.chart.objects));
/** 桌面版给这四页的 props */
export const pageProps = (value, given = {})=>({ value, fields: given.fields, planetDisplay: given.planetDisplay, lotsDisplay: given.lotsDisplay, showPlanetHouseInfo: given.showPlanetHouseInfo, showAstroMeaning: given.showAstroMeaning, height: 800 });
/** 只有这一颗的盘:「行星」「希腊点」两页一次把几十颗全排出来,这样只排一颗 */
export function alone(value, id){
	AstroHelper.getStars(value, id);
	return { ...value, objectMap: { [id]: AstroHelper.getObject(value, id) } };
}
/** 这一颗在「行星」/「希腊点」页上的那张卡片;没有 = null */
export function* bodySteps(value, id, given){
	const Page = LISTS.lots[1].includes(id) ? AstroLots : AstroPlanet;
	return (yield* readSteps(drawn(Page, pageProps(alone(value, id), given)))).find((b)=>b.ref === id) || null;
}
export const finish = (steps)=>{ let r = steps.next(); while(!r.done){ r = steps.next(); } return r.value; };
export const listed = (value, kind)=>LISTS[kind][1].filter((id)=>AstroHelper.getObject(value, id));

// ---------- 块 → 面板上的一段段 ----------
const plain = (s)=>`${s || ''}`.replace(/[\s/／]/g, '');
const lineOf = (r)=>(r.label ? `${r.label}${L(':', ': ')}${r.text}` : r.text);
const wrap = (text, w = COL)=>{
	const lines = wrapText(text, SIZE, w, 99);
	return lines.map((x, i)=>(i ? x.replace(/^\s*·\s*/, '') : x)).filter((x)=>x || lines.length === 1);      // 折下来的一行不拿「·」打头:换了行,本来就隔开了
};
const inner = COL - 58;
// 一段:{ title }(标题一行)/ { lines, ref }(字;有 ref 的点得动)
const heightOf = (p)=>(p.title ? TITLE_LINE + 8 : p.lines.length * LINE + (p.ref ? PADDED * 2 : 0) + BETWEEN);

/** 一块 → 几段。一颗星名下的几行并成一段;别的一行一段,提到星体的转去看打头那颗 */
export function piecesOf(b, room = BODY - HEAD){
	const most = Math.floor((room - TITLE_LINE - 8 - PADDED * 2) / LINE);
	const rows = b.rows.filter((r)=>!(r.text && plain(r.raw) === plain(b.key) && !r.label));      // 卡片里又写了一遍标题
	if(b.level === 2 && b.ref){
		const lines = [b.title].concat(...(b.compact ? [wrap(rows.map(lineOf).join(' · '), inner)] : rows.map((r)=>wrap(lineOf(r), inner))));
		return cutLong(lines, refOf(b.ref), most).map((p)=>({ ...p, named: true }));      // 打头一行是它的名字
	}
	const out = [];
	if(b.title){ out.push({ title: b.title }); }
	if(b.key === '纬照' && rows.some((r)=>r.refs.length)){ out.push({ lines: [L('括号里是赤纬', 'Declinations in brackets')], head: true }); }
	rows.forEach((r)=>{
		if(r.refs.length){ out.push(...cutLong(wrap(lineOf(r), inner), refOf(r.refs[0]), most)); return; }
		const last = out[out.length - 1], lines = wrap(lineOf(r));
		if(last && last.lines && !last.ref && !r.head){ last.lines.push(...lines); }else{ out.push({ lines, ...(r.head ? { head: true } : {}) }); }
	});
	return out;
}
// 比一栏还高的(勾了很多星体时一颗星的相位)切开,后半截再写一遍名字
function cutLong(lines, ref, most){
	if(lines.length <= most){ return [{ lines, ref }]; }
	const out = [{ lines: lines.slice(0, most), ref }];
	for(let i = most; i < lines.length; i += most - 1){ out.push({ lines: [L(`${lines[0]}(接上)`, `${lines[0]} (continued)`), ...lines.slice(i, i + most - 1)], ref }); }
	return out;
}
// 标题、小标题后面跟着的那一段得一起放得下(标题后面又是标题的,连着往下算)
function tiedTo(pieces, i){
	const p = pieces[i], next = pieces[i + 1];
	if(!next || !(p.title || p.head)){ return 0; }
	return (next.lines && !next.ref ? LINE : heightOf(next) - BETWEEN) + (next.title || next.head ? BETWEEN + tiedTo(pieces, i + 1) : 0);
}
/** 几段依次填进一栏一栏,两栏一页。标题与小标题不单独留在栏底 */
export function flow(pieces, room){
	const cols = [[]];
	let used = 0;
	pieces.forEach((p, i)=>{
		const h = heightOf(p), tied = tiedTo(pieces, i);
		let rest = p;
		if(used && used + h + (tied || -BETWEEN) > room){      // 后面还跟着一段的,自己与它之间那道空也占地方
			// 一长段不能点的字:这一栏还写得下几行就先写几行
			const fit = p.lines && !p.ref && !p.head ? Math.floor((room - used) / LINE) : 0;
			if(fit >= 3 && p.lines.length > fit){ cols[cols.length - 1].push({ lines: p.lines.slice(0, fit) }); rest = { lines: p.lines.slice(fit) }; }
			cols.push([]); used = 0;
		}
		while(rest.lines && !rest.ref && heightOf(rest) - BETWEEN > room){ const n = Math.floor(room / LINE); cols[cols.length - 1].push({ lines: rest.lines.slice(0, n) }); rest = { lines: rest.lines.slice(n) }; cols.push([]); }
		cols[cols.length - 1].push(rest); used += heightOf(rest);
	});
	const pages = [];
	for(let i = 0; i < cols.length; i += 2){ pages.push([cols[i], cols[i + 1] || []]); }
	return pages;
}
// 一段后面空 g:面板每行之后都空 GAP,多退少补
const after = (g)=>({ space: g - GAP * 2 });
function columnRows(col, idOf){
	const rows = [];
	col.forEach((p)=>{
		if(p.title){ rows.push({ text: [p.title], size: TITLE, strong: true }, after(8)); return; }
		if(!p.ref){ rows.push({ text: p.lines, size: SIZE }, after(BETWEEN)); return; }
		// 字与底下那颗按钮叠在一起:按钮只有边框和一层淡底,字先写
		const lines = p.lines.map((x)=>INDENT + x), name = p.named && lines.length > 1 ? 1 : 0;
		rows.push({ space: PADDED - GAP }, ...(name ? [{ text: lines.slice(0, 1), size: SIZE, strong: true }, { space: -GAP * 2 }] : []), { text: lines.slice(name), size: SIZE }, { space: -(p.lines.length * LINE + PADDED + GAP * 2) }, { keys: [[{ id: idOf(p.ref), label: '', kind: 'plain' }]], h: p.lines.length * LINE + PADDED * 2 }, after(BETWEEN));
	});
	return rows;
}

export function createReading({ chart, slice = SLICE_MS, later = (f)=>setTimeout(f, 12) }){
	let cat = 'info', page = 0, open = null, stamp = [], jobs = new Map(), waiting = false, was = { key: '', rows: null }, missed = false;      // missed = 要转过去的这一颗,图上没画着
	const host = ()=>{ const main = chart.main ? chart.main() : null, given = (main && main.props) || {}, value = chart.reply ? chart.reply() : given.value; return { value: usable(value) ? value : null, given }; };
	const note = ()=>{
		const e = chart.engine ? chart.engine() : null;
		if(chart.centre && chart.centre() !== 'geo'){ return L('换了中心,这几页仍按地心盘写', 'These pages stay Earth-centered'); }
		return e && Math.abs(e.offset || 0) > 1e-6 ? L('这几页写的是起盘那一刻,不跟着拨动的时间走', 'These pages describe the chart time, not the time you moved to') : '';
	};

	// 一件活 = 排好某一页;换了盘、语言、勾选就作废
	const job = (key, make)=>{ if(!jobs.has(key)){ jobs.set(key, { run: make(), pages: null }); } return jobs.get(key); };
	const step = (j, ms)=>{
		const until = clock() + ms;
		try{ let r; do{ r = j.run.next(); }while(!r.done && clock() < until); if(r.done){ j.pages = r.value; j.run = null; } }
		catch(e){ console.error('[沉浸] 解盘', e); j.run = null; j.pages = [[[{ lines: [L('这一页没能整理出来', 'This page could not be prepared')] }], []]]; }
	};
	const pending = ()=>Array.from(jobs.values()).find((j)=>j.run);
	const again = ()=>{ if(waiting || !pending()){ return; } waiting = true; later(()=>{ waiting = false; const j = pending(); if(j){ step(j, slice); again(); } }); };

	function* laid(tree, room){
		const blocks = yield* readSteps(tree()), pieces = [];
		for(let i = 0; i < blocks.length; i += 1){
			const b = blocks[i], next = blocks[i + 1], own = piecesOf(b, room);
			// 桌面版有的一节只剩标题(比如映点都落在没画的星上):写明没有,不留一行光秃秃的标题
			if(own.length === 1 && own[0].title && (!next || next.level <= b.level)){ own.push({ lines: [L('暂无', 'None')] }); }
			pieces.push(...own);
			yield;
		}
		return flow(pieces, room);
	}
	function* body(value, given, id, room){
		const b = yield* bodySteps(value, id, given);
		yield;
		return flow([{ title: nameOf(id) }, { lines: [].concat(...(b ? b.rows : []).map((r)=>wrap(lineOf(r)))) }].filter((p)=>p.title || p.lines.length), room);
	}
	const pageJob = ({ value, given }, room)=>{
		if(open){ return job(`${open}|${room}`, ()=>body(value, given, open, room)); }
		const Page = cat === 'info' ? AstroInfo : AstroAspect;
		return job(`${cat}|${room}`, ()=>laid(()=>drawn(Page, pageProps(value, given)), room));
	};
	const fresh = ()=>{
		const h = host(), now = [h.value, getLang(), currentScriptMode(), FIELDS.map((k)=>(h.given.fields && h.given.fields[k] ? h.given.fields[k].value : '')).join('|'), h.given.planetDisplay, h.given.lotsDisplay, h.given.showPlanetHouseInfo];
		if(now.some((x, i)=>x !== stamp[i])){ if(stamp.length && h.value !== stamp[0] && open && h.value && !AstroHelper.getObject(h.value, open)){ open = null; page = 0; } stamp = now; jobs = new Map(); was = { key: '', rows: null }; missed = false; }
		return h;
	};

	const key = (id, label, more)=>({ id: `${READ_ID}${id}`, label, kind: 'plain', ...more });
	// 只有简洁画法会没画着:希腊点它从来不画,别的是没勾上
	const absent = ()=>(LISTS.lots[1].includes(open) ? L('希腊点只画在浑天仪上', 'Lots show only on the armillary') : L('图上没画它,先到「显示 · 细调」里点亮', 'Not drawn. Turn it on in Display, Fine-tune'));
	const head = (at, pages, ends)=>{
		const turnover = [key('page:-1', '‹', { off: ends ? ends[0] : at <= 0, span: 5 }), key('page:1', `${at + 1}/${pages} ›`, { off: ends ? ends[1] : at >= pages - 1, span: 8 })];      // 「‹」也要八十四以上宽
		return { keys: [open ? [key('back', L('返回', 'Back'), { back: true, title: nameOf(open) }), key(`turn:${refOf(open)}`, missed ? absent() : L(`转过去看${nameOf(open)}`, `Turn to ${nameOf(open)}`), { span: 48 }), ...turnover]
			: [...CATS.map(([k, zh, en])=>key(`cat:${k}`, L(zh, en), { active: k === cat, span: 12, kind: 'seg' })), ...turnover]], units: 61 };
	};
	const place = (value, id)=>{
		const o = AstroHelper.getObject(value, id), d = AstroHelper.splitDegree(o.signlon), n = Number(`${o.house || ''}`.replace('House', ''));
		return `${getLang() === 'zh' ? AstroText.AstroMsgCN[o.sign] || o.sign : o.sign} ${d[0]}º${d[1]}'${n ? L(` · ${n}宫`, `, H${n}`) : ''}`;
	};
	const short = (id)=>(cat === 'lots' ? nameOf(id).replace(/^Lot of (the )?/, '') : nameOf(id));      // 整页都是 Lot of …,格子里省掉
	const index = (value, said)=>{
		const ids = listed(value, cat), size = INDEX.cols * INDEX.lines, pages = Math.max(1, Math.ceil(ids.length / size)), lines = [];
		page = Math.min(page, pages - 1);
		ids.slice(page * size, page * size + size).forEach((id, i)=>{ if(i % INDEX.cols === 0){ lines.push([]); } lines[lines.length - 1].push(key(`open:${id}`, short(id), { sub: place(value, id), kind: 'card' })); });
		return [head(page, pages), ids.length ? { keys: lines, h: INDEX.h, units: INDEX.cols, lines: INDEX.lines } : { text: [L('这张盘里没有', 'None in this chart')], size: SIZE },
			{ text: wrap(said || L('点一个,看它的全部数据', 'Tap one to see all its data'), COL * 2).slice(0, 1), size: SIZE }];
	};
	const say = (text)=>[head(0, 1), { text: [text], size: SIZE }];
	const build = (h, said)=>{
		if(!h.value){ return say(L('盘还没有算好', 'The chart is not ready yet')); }
		if(!open && LISTS[cat]){ return index(h.value, said); }
		const j = pageJob(h, BODY - HEAD - (said ? NOTE : 0));
		if(!j.pages){ step(j, slice); again(); }
		if(!j.pages){ return null; }
		page = Math.min(page, j.pages.length - 1);
		const ids = open ? listed(h.value, cat) : null, at = ids ? ids.indexOf(open) : 0, seen = {};
		const idOf = (ref)=>{ seen[ref] = (seen[ref] || 0) + 1; return `${READ_ID}turn:${ref}${seen[ref] > 1 ? `#${seen[ref]}` : ''}`; };      // 同一页上提到两回:编号不同,亮的才是指着的那一块
		return [head(page, j.pages.length, ids ? [page <= 0 && at <= 0, page >= j.pages.length - 1 && at >= ids.length - 1] : null), ...(said ? [{ text: [said], size: SIZE }] : []), { split: j.pages[page].map((c)=>columnRows(c, idOf)) }];
	};
	return {
		get state(){ return { cat, page, open }; },
		rows(){
			const h = fresh(), said = note(), k = [cat, page, open, said, missed].join('|');
			if(was.rows && was.key === k){ return was.rows; }
			const rows = build(h, said);
			if(!rows){ return say(L('正在整理…', 'Preparing…')); }
			was = h.value ? { key: [cat, page, open, said, missed].join('|'), rows } : { key: '', rows: null };
			return rows;
		},
		act(id){
			const [, verb, rest] = /^read:([a-z]+):?(.*)$/.exec(id) || [];
			missed = false;
			if(verb === 'cat'){ if(CATS.some((c)=>c[0] === rest)){ cat = rest; page = 0; open = null; } }
			else if(verb === 'open'){ open = rest; page = 0; }
			else if(verb === 'back'){
				const { value } = fresh(), ids = value && LISTS[cat] ? listed(value, cat) : [];
				page = Math.max(0, Math.floor(ids.indexOf(open) / (INDEX.cols * INDEX.lines))); open = null;      // 回到有它的那一页名单
			}
			else if(verb === 'turn'){ missed = chart.turn(rest.replace(/#\d+$/, '')) === false; }      // 提示板给面板挡着:没画着就写在这颗按钮上
			else if(verb === 'page'){
				const h = fresh(), by = Number(rest) < 0 ? -1 : 1, to = page + by, many = ()=>{ const j = h.value ? pageJob(h, BODY - HEAD - (note() ? NOTE : 0)) : null; return j && j.pages ? j.pages.length : 1; };
				// 一颗星翻完了接着翻下一颗
				if(open && h.value && (to < 0 || to >= many())){ const ids = listed(h.value, cat), next = ids[ids.indexOf(open) + by]; if(next){ open = next; page = 0; } return; }
				page = Math.max(0, open || !LISTS[cat] ? Math.min(to, many() - 1) : to);
			}
		},
		// 菜单回了首页:看着的那一颗收起来,回到名单
		shut(){ open = null; page = 0; missed = false; },
		// 闲着时先备一段(信息、相位两页);返回还有没有剩的
		warm(){
			const h = fresh(), room = BODY - HEAD - (note() ? NOTE : 0);
			if(!h.value){ return false; }
			[['info', AstroInfo], ['aspect', AstroAspect]].forEach(([k, Page])=>job(`${k}|${room}`, ()=>laid(()=>drawn(Page, pageProps(h.value, h.given)), room)));
			const j = pending();
			if(j){ step(j, slice); }
			return !!pending();
		},
	};
}
