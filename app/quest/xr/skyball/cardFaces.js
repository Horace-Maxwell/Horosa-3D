// 3D 星盘的信息卡一面写不下时分几面:头一面写此刻在哪里、与谁成相位,别的(古典、物理数据、观测状态)在后面几面,「更多资料」翻过去。
// 版面按 holo.js 真的量,量的时候把「放回天上」、页脚、名单都算上;写得下就只有一面,没有「更多资料」。同天文馆的卡片(skyCard.js)一样翻。
import { L } from '../../questI18n';
import { CARD_H, layoutCard } from '../holo';

export const MORE = 'more';
const SHOWN = 5;             // 名单至少露得出这么多项(不够这么多就全露)
const PAGER = 110;           // 名单一页放不下时底下翻页的那一条
const tallOf = new Map();    // 一行多高:卡片开着时一秒问好几次,量过的记着
const tall = ([label, value])=>{
	const k = `${label}\n${value}`;
	if(!tallOf.has(k)){ if(tallOf.size > 600){ tallOf.clear(); } tallOf.set(k, layoutCard({ rows: [[label, value]] }).rows[0].h); }
	return tallOf.get(k);
};
const sum = (rows)=>rows.reduce((s, r)=>s + tall(r), 0);
const greedy = (rows, room)=>{
	const out = [[]];
	let used = 0;
	rows.forEach((r)=>{ const h = tall(r); if(used && used + h > room){ out.push([]); used = 0; } out[out.length - 1].push(r); used += h; });
	return out;
};
// 几面摊匀:不让最后一面只剩一两行
function pack(rows, room){
	const first = greedy(rows, room);
	if(first.length < 2){ return first; }
	const even = greedy(rows, Math.min(room, sum(rows) / first.length + 90));
	return even.length === first.length ? even : first;
}

/** main = 头一面的行,rest = 其余的;at = 看第几面。返回 { ...card, rows, list, pages } */
export function faces(card, main, rest, at = 0){
	const items = card.list ? card.list.items : [], probe = { ...card, rows: [], held: true, footer: 'x' };
	const spare = (list, more = 0)=>CARD_H - layoutCard({ ...probe, list: list.length ? { title: 'x', items: list } : null }).height - more;
	const all = [...main, ...rest];
	if(sum(all) <= spare(items.slice(0, SHOWN), items.length > SHOWN ? PAGER : 0)){ return { ...card, rows: all, pages: 1 }; }
	const go = { id: MORE, text: 'x' }, first = greedy(main, spare([go, ...items.slice(0, SHOWN - 1)], items.length >= SHOWN ? PAGER : 0));
	const pages = [first[0], ...pack([...[].concat(...first.slice(1)), ...rest], spare([go]))].filter((p)=>p.length), n = pages.length, k = ((at % n) + n) % n;
	const more = { id: MORE, text: k + 1 < n ? L(`更多资料(${k + 1} / ${n})`, `More facts (${k + 1} / ${n})`) : L('回到第一面', 'Back to the first page') };
	return { ...card, rows: pages[k], list: { title: k ? L('资料', 'Facts') : (card.list ? card.list.title : L('资料', 'Facts')), items: k ? [more] : [more, ...items] }, pages: n };
}

/** 记着哪张卡片翻到第几面:换了一样东西从头一面起 */
export function createFaces(){
	let key = null, at = 0;
	return { at: (k)=>(k === key ? at : 0), next(k){ at = k === key ? at + 1 : 1; key = k; }, back(){ key = null; at = 0; } };
}
