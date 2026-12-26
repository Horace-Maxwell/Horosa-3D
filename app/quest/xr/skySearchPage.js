// 「找星」里的「查找」:左边一块键盘,右边是找到的,敲一下就换一批。认拼音(全拼、声母)、英文名、拜耳名、各星表的编号(见 skyIndex.js)。
// 点一条就收起键盘转过去,找过的留在「查找」那一页上;还没敲字时右边列的也是它们(一样都没找过:几个怎么敲的例子)。
//   键的编号都是 findcat:search:<键>,结果是 find:<编号>(写法见 skyTargets.js,另有 feature:moon.5 = 月面上的一处,见 surfaceSpot.js)
import { L, getLang } from '../questI18n';
import { describeEntry } from '../../components/planetarium/sky/search';
import { starName } from '../../components/planetarium/sky/catalog';
import { createFinder } from './skyIndex';
import { asterismName, speech } from './skyTargets';
import { bodyLabel, cardKind, hasChinese } from './skyWords';
import { textWidth } from './xrPanel';

export const SEARCH = 'search';
const ID = `findcat:${SEARCH}:`;
const PER = 5, KEEP = 20, LONGEST = 24;
const UNITS = 29, KEY = 2, WORD = 4, FOUND = 9;      // 一行分二十九格:一个字母占两格(八十六像素宽,再窄就点不准),右边九格写结果
const ROOM = 412;                          // 结果那一格里一行字能写多宽(见 xrPanel 的 drawPanel)
const KEY_H = 97;                          // 五行键加标题那一行,正好是面板一页放得下的高度
const LETTERS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
const BOOKS = ['NGC', 'IC', 'HIP', 'HD', 'HR'];      // 星表的字头:一下敲进去,后面接着敲号码(梅西耶的是字母 M)
// 一样都没找过:右边列几个怎么敲的例子(拼音、编号、英文名、月面地名各一),点一下就替人敲上
export const TRIES = [
	['beijixing', '北极星', 'polaris', 'Polaris'], ['m42', '猎户座大星云', 'm42', 'Orion Nebula'], ['xianhou', '仙后座', 'cas', 'Cassiopeia'], ['vega', '织女星', 'alpha lyr', 'Vega'], ['digu', '第谷 · 月面环形山', 'tycho', 'Tycho, on the Moon'],
];
const PLACES = { 月面: 'On the Moon', 火星表面: 'On Mars', 水星表面: 'On Mercury', 金星表面: 'On Venus', 太阳系: 'Solar system' };

// 查到的一条 → 单子上的编号。星表里有十几件同号的(NGC 4676 是两个星系):换一个只有它自己有的号
export function entryId(entry, catalog, dso){
	switch(entry.kind){
	case 'dso': { const o = catalog.dso[entry.id]; return `deep:${o.ids.find((k)=>dso(k) === o) || o.ids[0]}`; }
	case 'constellation': return `con:${entry.id}`;
	case 'asterism': { const a = catalog.asterisms[entry.id]; return a.mansion === a.name ? `mansion:${a.name.slice(0, 1)}` : `ast:${entry.id}`; }
	default: return `${entry.kind}:${entry.id}`;
	}
}
// 一条写成 { name, about }。名字与旁注的取法同桌面版;暗一档的星还没取来时,名字从星名表里来
export function entryText(entry, catalog){
	const mode = speech(), zh = getLang() === 'zh';
	const nameOf = (e)=>{
		if(e.kind === 'dso'){ const o = catalog.dso[e.id]; return (zh && o.tr && o.tr[0]) || o.names[0] || o.ids[0]; }
		const n = starName({ hip: e.id, info: catalog.names.get(e.id) || null }, mode);
		return !zh && hasChinese(n) ? `HIP ${e.id}` : n;
	};
	const d = describeEntry(entry, catalog, mode, nameOf), info = entry.kind === 'star' ? catalog.names.get(entry.id) : null;
	const name = entry.kind === 'body' ? bodyLabel(entry.id) : (entry.kind === 'asterism' ? asterismName(catalog.asterisms[entry.id]) : d.name);
	// 旁边再写一个别的叫法:星写西名(中文界面)或拜耳名,别的照桌面版
	const other = info ? (zh && info.names[0]) || info.bayer[0] || `HIP ${entry.id}` : d.also;
	const also = cardKind(other || ''), kind = L(d.note, PLACES[d.note] || cardKind(d.note));
	return { name, about: [kind, also && also !== name && (zh || !hasChinese(also)) ? also : ''].filter(Boolean).join(' · ') };
}

// 类名与编号都写会截掉一截的(英文的类名长):只留编号
export const briefly = (about)=>(textWidth(about, 28) * 0.9 > ROOM ? about.split(' · ').slice(1).join(' · ') || about : about);

const key = (k, label, more)=>({ id: `${ID}${k}`, label, kind: 'plain', span: KEY, ...more });
const board = ()=>[
	Array.from('1234567890').map((c)=>key(`k:${c}`, c)),
	Array.from(LETTERS[0]).map((c)=>key(`k:${c}`, c.toUpperCase())),
	[...Array.from(LETTERS[1]).map((c)=>key(`k:${c}`, c.toUpperCase())), key('del', L('删', 'Del'))],
	[...Array.from(LETTERS[2]).map((c)=>key(`k:${c}`, c.toUpperCase())), key('k:space', L('空格', 'Space'), { span: KEY * 3 })],
	BOOKS.map((c)=>key(`k:${c}`, c, { span: WORD })),
];
const typing = (t)=>`${t.length > 14 ? `…${t.slice(-13)}` : t}_`;

//   catalog() = 星表;dso(编号) → 星云星系;dim(编号) = 此刻不在天上;labelOf(编号) = 找过的那些叫什么;faint() 见 skyIndex.js
export function createSearchPage({ catalog, dso, dim = ()=>false, labelOf, faint, onChange = ()=>{} }){
	let finder = null;
	let open = false;
	let typed = '';
	let at = 0;
	let been = [];              // 找过的,新的在前
	let made = { key: '', list: [] };      // 这一页的几条:面板一秒重排几回,字只写一回

	const change = (text)=>{ typed = text.replace(/^ +/, '').replace(/ {2,}/g, ' ').slice(0, LONGEST); at = 0; finder.find(typed); };
	const found = ()=>{
		const { hits } = finder, sig = `${getLang()}|${at}|${hits.slice(at * PER, at * PER + PER).map((x)=>`${x.kind}:${x.id}`).join()}`;
		if(made.key !== sig){ made = { key: sig, list: hits.slice(at * PER, at * PER + PER).map((x)=>{ const t = entryText(x, catalog()); return { id: entryId(x, catalog(), dso), label: t.name, sub: briefly(t.about) }; }) }; }
		return made.list;
	};
	return {
		get open(){ return open; },
		get been(){ return been; },
		show(){
			finder = finder || createFinder(catalog(), { faint, latinFirst: ()=>getLang() !== 'zh', onChange });
			open = true;
			finder.open();
			change('');
		},
		close(){ if(open){ open = false; finder.close(); } },
		// 从键盘上点了一条:收起来,记下它
		picked(id){ if(!open){ return; } been = [id, ...been.filter((x)=>x !== id)].slice(0, KEEP); this.close(); },
		act(id){
			const [verb, arg] = [id.split(':')[0], id.slice(id.indexOf(':') + 1)];
			if(verb === 'k'){ change(`${typed}${arg === 'space' ? ' ' : arg}`); }
			else if(verb === 'del'){ change(typed.slice(0, -1)); }
			else if(verb === 'clear'){ change(''); }
			else if(verb === 'try'){ change(arg); }
			else if(verb === 'page'){ at = Math.max(0, Number(arg) || 0); }
		},
		rows(last = null){
			const none = !typed.trim(), n = none ? Math.ceil(been.length / PER) : Math.ceil(finder.hits.length / PER);
			if(at >= n){ at = Math.max(0, n - 1); }
			const list = none ? been.slice(at * PER, at * PER + PER).map((id)=>({ id, ...labelOf(id) })) : found(), lost = !none && !list.length && !finder.busy;
			const turn = n > 1 ? [key(`page:${Math.max(0, at - 1)}`, '‹', { off: at <= 0 }), key(`page:${Math.min(n - 1, at + 1)}`, '›', { off: at >= n - 1 })] : [];
			const lines = board();
			if(none && !been.length){ TRIES.forEach(([zq, zh, eq, en], i)=>{ const q = L(zq, eq); lines[i].push(key(`try:${q}`, L(zh, en), { sub: L(`敲 ${q}`, `Type ${q}`), kind: 'choice', span: FOUND })); }); }
			list.forEach((x, i)=>lines[i].push({ id: `find:${x.id}`, label: x.label, sub: x.sub, kind: 'choice', span: FOUND, active: x.id === last, dim: dim(x.id) }));
			return [
				{ label: L('查找', 'Search'), ...(none ? { display: L('敲拼音、英文名或编号', 'Name or number: Vega, M42'), hint: true } : { display: `${typing(typed)}${lost ? L(' 没找到', ' no match') : ''}`, bad: lost }), alignRight: true, items: [...turn, ...(none ? [] : [key('clear', L('清空', 'Clear'))]), key('back', L('返回', 'Back'), { back: true, title: L('打字找星', 'Search the sky') })] },
				{ keys: lines, units: UNITS, h: KEY_H },
			];
		},
	};
}
