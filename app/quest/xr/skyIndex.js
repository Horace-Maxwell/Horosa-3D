// 打字找天上的东西:星、星云星系、星座、星官、日月行星与交点、月面与行星的地名。
// 收哪些名字、怎么排先后,都用桌面版的 sky/search.js(SkySearch):它一次建完一万七千条要十几毫秒、每敲一下再扫几毫秒,头显上就是连着掉帧,
// 所以把目录切成小份一份份交给它建,查也一段段扫(见 slices.js)。另外多认拼音:头显的键盘只有字母与数字,打不出汉字。
//   一份目录只建一次(再进沉浸接着用);页面收起来就停,打开接着建。扫到哪算哪:名字还没收齐时先给已经收到的,后面的来了接着并进去
import { SkySearch, queryKeys } from '../../components/planetarium/sky/search';
import { BODY_NAMES } from '../../components/planetarium/sky/text';
import SYLLABLES from '../../data/pinyinChars.json';
import { inSlices } from './slices';

export const MOST = 40;                    // 最多给多少条(桌面版只给九条;这里翻得了页)
const STARS = 100, OTHERS = 60, SCAN = 200, SYLS = 16;      // 一小份多少条:星、别的目录、扫一段、读音表
const BODIES = Object.keys(BODY_NAMES).length;
const ORDER = { body: 0, star: 1, dso: 2, constellation: 3, asterism: 4, feature: 5 };      // 分数一样时的先后:桌面版建目录的次序
const HAN = /[㐀-鿿]/;
const CODE = /^(hip|hd|hr)\d+$/;
const NONE = new Map();

// ---------- 拼音 ----------
// 规矩照 utils/pinyinMatch(skyIndex.test.js 逐个名字对过):每个字打全拼或只打声母,最后一个字可以只打一半。
// 不直接用它:它头一次用要一口气把近万个字的读音展开。这里分段展开,并先按首字母筛掉配不上的名字
const READ = new Map();
let syl = 0;
function readSome(){
	const all = Object.keys(SYLLABLES), end = Math.min(all.length, syl + SYLS);
	for(; syl < end; syl += 1){ Array.from(SYLLABLES[all[syl]]).forEach((c)=>{ const had = READ.get(c); if(had){ had.push(all[syl]); }else{ READ.set(c, [all[syl]]); } }); }
	return syl >= all.length;
}
const bit = (c)=>1 << (c.charCodeAt(0) - 97);
const maskOf = (chars)=>chars.reduce((m, c)=>(READ.get(c) || []).reduce((n, s)=>n | bit(s), m), 0);
let brief = false;                         // 刚配上的那一回里有字没打全
function eat(chars, i, q, pos){
	if(pos >= q.length){ return i; }
	if(i >= chars.length){ return -1; }
	const c = chars[i], list = READ.get(c);
	if(!list){ return /[a-z0-9]/.test(c) ? (q[pos] === c ? eat(chars, i + 1, q, pos + 1) : -1) : eat(chars, i + 1, q, pos); }
	const left = q.length - pos;
	for(let k = 0; k < list.length; k += 1){
		if(left <= list[k].length && list[k].startsWith(q.slice(pos))){ if(!list.includes(q.slice(pos))){ brief = true; } return i + 1; }
		if(q.startsWith(list[k], pos)){ const end = eat(chars, i + 1, q, pos + list[k].length); if(end >= 0){ return end; } }
	}
	for(let k = 0; k < list.length; k += 1){
		const n = /^[zcs]h/.test(list[k]) && q.startsWith(list[k].slice(0, 2), pos) ? 2 : 0;
		if(n){ const end = eat(chars, i + 1, q, pos + 2); if(end >= 0){ brief = true; return end; } }
		if(q[pos] === list[k][0]){ const end = eat(chars, i + 1, q, pos + 1); if(end >= 0){ brief = true; return end; } }
	}
	return -1;
}
// 名字(拆成字)里按拼音配 q(只有小写字母):[从第几个字, 到第几个字, 是不是个个打全];配不上 = null
export function spell(chars, q){
	for(let i = 0; i < chars.length; i += 1){
		if(!READ.has(chars[i])){ continue; }
		brief = false;
		const end = eat(chars, i, q, 0);
		if(end > i){ return [i, end, !brief]; }
	}
	return null;
}

// ---------- 建 ----------
const part = (list, from, to)=>{ const out = []; for(let i = from; i < to && i < list.length; i += 1){ out[i] = list[i]; } return out; };      // 序号不能变:前面空着
function createIndex(catalog){
	const rows = [];
	const take = (view, nth)=>{
		const made = new SkySearch({ names: NONE, hip: catalog.hip, dso: [], figures: [], asterisms: [], features: {}, starByHip: (h)=>catalog.starByHip(h), ...view }).build();
		made.slice(view.bodies ? 0 : BODIES).forEach((r, i)=>{      // 它每回都把日月行星排在最前
			const keys = [], codes = [], han = [];
			r.keys.forEach((k)=>{
				const to = r.kind === 'star' && CODE.test(k) ? codes : keys;
				if(to.includes(k)){ return; }
				to.push(k);
				if(HAN.test(k)){ const chars = Array.from(k); han.push({ chars, mask: maskOf(chars) }); }
			});
			rows.push({ kind: r.kind, id: r.id, weight: r.weight, keys, codes, han, ord: ORDER[r.kind] * 1e5 + (nth ? nth(r.id) : i) });
		});
	};
	// 一样样来,每份几十上百条
	const list = (all, view, nth = (i)=>i)=>{ let i = 0; return ()=>{ const a = all(); take(view(a, i, i + OTHERS), nth); i += OTHERS; return i >= a.length; }; };
	const late = new Map(), bare = new Map(), at = new Map();      // 暗一档的(还没取来)、只有编号没有名字的;at = 星表里第几颗
	const flush = (m)=>{ if(m.size){ take({ names: m }, (h)=>at.get(h)); m.clear(); } };
	const drain = (from)=>{ let it = null; return ()=>{ it = it || from.entries(); const some = new Map(); for(let k = 0; k < STARS; k += 1){ const n = it.next(); if(n.done){ flush(some); from.clear(); return true; } some.set(n.value[0], n.value[1]); } flush(some); return false; }; };
	const stars = ()=>{
		const it = catalog.names.entries(), some = new Map();
		return ()=>{
			for(let k = 0; k < STARS; k += 1){
				const n = it.next();
				if(n.done){ flush(some); return true; }
				const [hip, s] = n.value;
				at.set(hip, at.size);
				(s.names.length || s.zh.length || s.bayer.length || s.ja ? (catalog.hip.has(hip) ? some : late) : bare).set(hip, s);
			}
			flush(some);
			return false;
		};
	};
	const places = ()=>{
		const bodies = Object.keys(catalog.features), firsts = bodies.map((b, i)=>bodies.slice(0, i).reduce((n, x)=>n + catalog.features[x].length, 0)), todo = bodies.map((b, i)=>list(()=>catalog.features[b], (a, from, to)=>({ features: { [b]: part(a, from, to) } }), (id)=>firsts[i] + Number(id.split('.')[1])));
		return ()=>{ if(!todo.length || todo[0]()){ todo.shift(); } return !todo.length; };
	};
	// 先收人最常找的;need = 要先取来的那一份(见 createFinder);digits = 敲了数字才用得着
	const queue = [
		{ make: ()=>readSome },
		{ make: ()=>()=>{ take({ bodies: true }); return true; } },
		{ need: 'core', make: ()=>{ const nth = new Map(catalog.figures.map((f, i)=>[f.k, i])); return list(()=>catalog.figures, (a, from, to)=>({ figures: a.slice(from, to) }), (k)=>nth.get(k)); } },
		{ make: ()=>list(()=>catalog.asterisms, (a, from, to)=>({ asterisms: part(a, from, to) })) },
		{ need: 'core', make: stars },
		{ need: 'deep', make: ()=>list(()=>catalog.dso, (a, from, to)=>({ dso: a.slice(from, to) })) },
		{ need: 'features', make: places },
		{ need: 'faint', loose: true, make: ()=>drain(late) },
		{ need: 'faint', loose: true, digits: true, make: ()=>drain(bare) },
	];
	return { rows, queue, missed: [], got: {} };
}
const kept = new WeakMap();                // 目录 → 建好的(或建到一半的)那一份

// ---------- 查 ----------
//   faint() = 取暗一档的星(有名字的星里四百来颗在那一档),返回 Promise;别的几份目录自己会取
//   latinFirst() = 拼音配上的排在字母配上的后面(英文界面);onChange = 结果变了
export function createFinder(catalog, { faint = ()=>catalog.loadTier(1), latinFirst = ()=>false, onChange = ()=>{} } = {}){
	if(!kept.has(catalog)){ kept.set(catalog, createIndex(catalog)); }
	const ix = kept.get(catalog), { rows, queue, missed, got } = ix;
	const loading = {}, load = { core: ()=>catalog.loadCore(), deep: ()=>catalog.loadDeep(), features: ()=>catalog.loadFeatures(), faint };
	let live = false;
	let running = false;
	let again = false;
	let scan = null;                       // 正在查的:{ asked, at, top, … }
	let shown = [];                        // 查完了一遍的结果:新的没出来以前先留着旧的,不闪

	const due = (st)=>!st.digits || !!(scan && scan.digits);
	const fetchFor = (need)=>{
		if(loading[need]){ return; }
		loading[need] = Promise.resolve().then(load[need]).then(()=>true, ()=>false).then((ok)=>{
			loading[need] = null;
			got[need] = ok || queue.some((s)=>s.need === need && s.loose);      // 暗星没取来:那几颗照样收,只是不知道多亮
			if(!got[need]){ for(let i = queue.length - 1; i >= 0; i -= 1){ if(queue[i].need === need){ missed.push(queue.splice(i, 1)[0]); } } }      // 别的没取来:先不收,下回打开再试
			kick();
		});
	};
	const put = (score, r)=>{
		const { top } = scan;
		if(top.length === MOST && (score > top[MOST - 1].score || (score === top[MOST - 1].score && r.ord > top[MOST - 1].ord))){ return; }
		let i = top.length;
		while(i > 0 && (top[i - 1].score > score || (top[i - 1].score === score && top[i - 1].ord > r.ord))){ i -= 1; }
		top.splice(i, 0, { kind: r.kind, id: r.id, score, ord: r.ord });
		if(top.length > MOST){ top.pop(); }
	};
	// 整名对上 0、开头对上 1、中间有 2(与桌面版同);再按亮度大小这些分先后
	const look = (r)=>{
		let best = 9;
		const tryKeys = (keys)=>{ for(let i = 0; i < keys.length; i += 1){ for(let k = 0; k < scan.asked.length; k += 1){ const x = scan.asked[k], p = keys[i].indexOf(x); if(p >= 0){ best = Math.min(best, keys[i] === x ? 0 : (p === 0 ? 1 : 2)); } } } };
		tryKeys(r.keys);
		if(scan.digits){ tryKeys(r.codes); }      // 编号:没敲数字就不去比(不然敲个 h,满天的星都算)
		if(scan.sound && best > scan.after){
			for(let i = 0; i < r.han.length; i += 1){
				const hit = r.han[i].mask & scan.bit ? spell(r.han[i].chars, scan.sound) : null;
				if(hit){ best = Math.min(best, scan.after + (hit[0] ? 2 : (hit[2] && hit[1] === r.han[i].chars.length ? 0 : 1))); }
			}
		}
		if(best < 9){ put(best * 100 + r.weight, r); }
	};
	// 扫完一遍:桌面版还让 hip 加数字找到没有名字的星
	const settle = ()=>{
		const m = /^hip(\d+)$/.exec(scan.asked[0]), hip = m ? Number(m[1]) : 0;
		shown = scan.top.slice();
		if(hip && !shown.some((x)=>x.score < 100) && catalog.starByHip(hip)){ shown.unshift({ kind: 'star', id: hip, score: -1, ord: 0 }); }
		scan.fresh = false;
		onChange();
	};
	// 做一小份;返回 true = 手上没有能做的了(可能还在等文件)
	const step = ()=>{
		if(scan && scan.at < rows.length){
			for(const end = Math.min(rows.length, scan.at + SCAN); scan.at < end; scan.at += 1){ look(rows[scan.at]); }
			scan.fresh = true;
			return false;
		}
		if(scan && scan.fresh){ settle(); return false; }
		queue.forEach((s)=>{ if(s.need && !got[s.need]){ fetchFor(s.need); } });
		const st = queue.find((s)=>due(s) && (!s.need || got[s.need]));
		if(!st){ return true; }
		st.run = st.run || st.make();
		if(st.run()){ queue.splice(queue.indexOf(st), 1); if(!queue.some(due)){ onChange(); } }
		return false;
	};
	function kick(){
		if(running){ again = true; return; }
		if(!live){ return; }
		running = true;
		inSlices(step, { gone: ()=>!live }).then(()=>{ running = false; if(again){ again = false; kick(); } }, ()=>{ running = false; });
	}
	return {
		get rows(){ return rows.length; },
		// 还没查完(名字还没收齐也算):这时没有结果不等于没有这样东西
		get busy(){ return !!scan && (scan.at < rows.length || !!scan.fresh || queue.some(due)); },
		get hits(){ return scan ? shown : []; },
		open(){ if(!live){ live = true; queue.push(...missed.splice(0)); kick(); } },
		close(){ live = false; scan = null; shown = []; },
		find(text){
			const asked = queryKeys(text);
			if(!asked.length){ scan = null; shown = []; return; }
			const sound = /^[a-z]+$/.test(asked[0]) ? asked[0] : '';
			scan = { asked, at: 0, top: [], fresh: true, digits: /\d/.test(asked[0]), sound, bit: sound ? bit(sound) : 0, after: latinFirst() ? 3 : 0 };
			kick();
		},
	};
}
