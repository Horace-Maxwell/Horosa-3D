// 桌面版三个 3D 页面上的中文 → 英文。对照表 uiEnglish.json 由 scripts/make_ui_en.mjs 从桌面版自己的英文界面
// (utils/scriptConvert/enConverter,十几兆)里只挑这三页用得到的,译法与桌面版相同;改了桌面版源码要重做(单测会报)。
// 查法:整段 → 带变量的整句 → 按标点切开逐段。一段里有一处译不出就整段原样,不出半中半英。
//   words          整段对照
//   pages[分区]    同一个词在这一页另有译法的(「天顶」在天文馆是 Zenith,在星盘里是 Midheaven);分区 = 最近的 data-horosa-i18n
//   lines          [中文句式, 英文, 只用于哪几个分区('' = 不在任何一页里)]。英文按变量是数(n)还是字(w)、是不是 1 可以分开写
import TABLE from './uiEnglish.json';

const CJK = /[㐀-鿿豈-﫿]/;
const has = (o, k)=>Object.prototype.hasOwnProperty.call(o, k);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// 三页的分区;页面里嵌的小分区(相位连接词、身体部位……)不在内。星盘页的卡片有的标着占星页的分区,译法同 3D 星盘
const PAGES = ['planetarium', 'astrochart3D', 'direction'];
const scopesOf = (scope)=>`${scope || ''}`.split(/\s+/).filter(Boolean).map((x)=>(x === 'astrochart' ? 'astrochart3D' : x));
const pad = (n)=>`${n}`.padStart(2, '0');

const SEP = /(\s*[：:、，,；;／/|·•．（）()【】[\]「」《》〈〉。！？]\s*|\s+)/;
const PUNCT = { '：': ': ', '、': ', ', '，': ', ', '；': '; ', '／': ' / ', '·': ' · ', '•': ' • ', '．': ' · ', '（': ' (', '）': ')', '【': '[', '】': ']', '「': '"', '」': '"', '《': '“', '》': '”', '〈': '‹', '〉': '›', '。': '. ', '！': '! ', '？': '? ' };
const WIDE = /[：、，；（）。]/g;
const JOIN = 12;   // 切开以后,一条对照最多由这么多段拼回来

const cache = new Map();
const CACHE_MAX = 4000;
const added = new Map();

function exact(s, scopes){
	for(let i = 0; i < scopes.length; i += 1){
		const t = TABLE.pages[scopes[i]];
		if(t && has(t, s)){ return t[s]; }
	}
	return has(TABLE.words, s) ? TABLE.words[s] : added.get(s);
}
// 数据里的专名(亮星……)由各自的名字表并进来;已有的不覆盖
export function addWords(map){
	Object.keys(map || {}).forEach((k)=>{ if(CJK.test(k) && map[k] && !CJK.test(map[k])){ added.set(k, map[k]); } });
	cache.clear();
}

// 写法固定、取值太多列不完的
function byRule(s){
	let m = /^([东西])(\d{1,2})(?::(\d{2}))?区?$/.exec(s);
	if(m){ return `UTC${m[1] === '西' ? '-' : '+'}${m[2]}${m[3] ? `:${m[3]}` : ''}`; }
	m = /^(?:(\d+)年)?(\d{1,2})月(\d{1,2})日$/.exec(s);
	if(m && MONTHS[m[2] - 1]){ return m[1] ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : `${MONTHS[m[2] - 1]} ${m[3]}`; }
	return undefined;
}

let lines = null;
function compile(){
	return TABLE.lines.map(([zh, en, only])=>{
		const parts = zh.split(/\{\d+\}/);
		const n = parts.length - 1;
		const esc = (x)=>x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*');
		return { en, only, parts: parts.map((x)=>x.trim()).filter(Boolean), n, size: zh.replace(/\{\d+\}|\s/g, '').length, re: new RegExp(`^${parts.map(esc).join(n > 1 ? '(.*?)' : '(.+?)')}$`) };
	}).sort((a, b)=>b.size - a.size);   // 写死的字越多越先试
}
const inOrder = (s, parts)=>{
	let at = 0;
	return parts.every((p)=>{ const k = s.indexOf(p, at); at = k + p.length; return k >= 0; });
};
function byLine(s, scopes){
	if(!lines){ lines = compile(); }
	for(let i = 0; i < lines.length; i += 1){
		const l = lines[i];
		if((l.only && !l.only.some((x)=>(x ? scopes.indexOf(x) >= 0 : !scopes.some((y)=>PAGES.indexOf(y) >= 0)))) || !inOrder(s, l.parts)){ continue; }
		const m = l.re.exec(s);
		if(!m || !m.slice(1).some(Boolean)){ continue; }
		let kind = '';
		const vals = m.slice(1).map((v)=>{
			const e = CJK.test(v) ? english(v.trim(), scopes) : v;
			kind += /[A-Za-z]/.test(e || '') ? 'w' : 'n';
			return e;
		});
		if(vals.some((v)=>v === undefined)){ continue; }
		const en = typeof l.en === 'string' ? l.en : (vals[0] === '1' && l.en[1]) || l.en[kind] || l.en[/[\uE000-\uE0FF]/.test(s) ? kind.replace(/n/g, 'w') : ''];
		if(en){ return en.replace(/\{(\d)\}/g, (x, k)=>vals[k]).replace(/ {2,}/g, ' ').trim(); }
	}
	return undefined;
}

function whole(s, scopes){
	const e = exact(s, scopes);
	if(e !== undefined){ return e; }
	if(/^[★☆]./.test(s)){ const r = english(s.slice(1), scopes); return r === undefined ? r : s[0] + r; }   // 恒星名前的星号
	const r = byRule(s);
	return r !== undefined ? r : byLine(s, scopes);
}

function bySegments(s, scopes){
	const p = s.split(SEP);
	if(p.length < 2){ return undefined; }
	let out = '';
	for(let i = 0; i < p.length; i += 1){
		if(i % 2){
			const t = p[i].trim();
			const before = CJK.test(p[i - 1] || '');
			const after = CJK.test(p[i + 1] || '');
			// 全角标点换半角;半角的照旧,只在原来紧挨着汉字的一侧补上空格
			if(!t){ out += p[i]; }else if(has(PUNCT, t)){ out += PUNCT[t]; }else if(t === '('){ out += before && !/^\s/.test(p[i]) ? ` ${p[i]}` : p[i]; }else{ out += /^[,;:)]$/.test(t) && after && !/\s$/.test(p[i]) ? `${p[i]} ` : p[i]; }
			continue;
		}
		if(!p[i]){ continue; }
		// 从这一段起,先找能整条对上的最长连续几段(「倒退，」这样连着后面的标点收的也算)
		let hit;
		let end = i;
		for(let j = Math.min(p.length - 1, i + JOIN); j > i && hit === undefined; j -= 1){
			const span = p.slice(i, j + 1).join('').trim();
			if(p[j].trim() && CJK.test(span)){ hit = exact(span, scopes); end = j; }
		}
		if(hit !== undefined && end % 2){ hit += ' '; }
		if(hit === undefined){ end = i; hit = CJK.test(p[i]) ? whole(p[i], scopes) : p[i]; }
		if(hit === undefined){ return undefined; }
		out += hit;
		i = end;
	}
	return out.replace(/ {2,}/g, ' ').trim();
}

function english(s, scopes){
	const e = whole(s, scopes);
	return e !== undefined ? e : bySegments(s, scopes);
}

// 没说是哪一页的(页面外框上没标,弹层又挂在 body 下、够不着页面):就是眼下开着的那一页,头显版同一时刻只有一页看得见(藏着的不算)。
// 不这样的话「天顶」成了 Midheaven、时间里的「日」成了 Sun
const PANES = { 'quest-pane-planetarium': 'planetarium', 'quest-pane-chart3d': 'astrochart3D', 'quest-pane-pdsphere': 'direction' };
function withPage(scopes){
	if(typeof document === 'undefined' || scopes.some((x)=>PAGES.indexOf(x) >= 0)){ return scopes; }
	const pane = document.querySelector('.quest-slot:not(.is-parked) .quest-pane') || document.querySelector('.quest-pane');
	const page = pane && Object.keys(PANES).find((c)=>pane.classList.contains(c));
	return page ? scopes.concat(PANES[page]) : scopes;
}

// 桌面版显示层要的那个函数(utils/scriptMode.js 的英文档):一段字 → 英文;没有对照的原样
export function toEn(text, scope){
	const s = text === undefined || text === null ? '' : `${text}`;
	if(!CJK.test(s)){ return s.replace(WIDE, (c)=>PUNCT[c]); }
	const scopes = withPage(scopesOf(scope));
	const key = `${scopes.join(' ')}\n${s}`;
	if(cache.has(key)){ return cache.get(key); }
	const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
	const core = m[2].replace(/\s+/g, ' ').replace(/^([㐀-鿿]) ([㐀-鿿])$/, '$1$2');   // 按钮上的两个字中间会自动加空格
	// 几行连在一个提示里的(推运方法小表的悬停提示):一行一行译,行还是那几行;有一行译不出再按整段查
	let e = m[2].includes('\n') ? m[2].split('\n').map((x)=>toEn(x, scope)).join('\n') : undefined;
	if(e === undefined || CJK.test(e)){ e = english(core, scopes); }
	const out = e === undefined || CJK.test(e) ? s : `${m[1]}${e}${m[3]}`;
	if(cache.size >= CACHE_MAX){ cache.clear(); }
	cache.set(key, out);
	return out;
}

export default toEn;
