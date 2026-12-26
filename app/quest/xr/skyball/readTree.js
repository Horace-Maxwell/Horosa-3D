// 桌面版右栏「信息 / 相位 / 行星 / 希腊点」画出来的东西 → 一块一块的字(给头显面板与信息卡)。
// 这几页的字、哪一行出不出,多半只写在组件的 render 里。不另抄一份(桌面版一改就对不上),也不真的挂到页面上(挂一遍要几十毫秒,沉浸里等不起):
// 把组件建出来、只叫一次 render,得到一棵还没画的元素树,照着走一遍取字。桌面版添一张卡、改一个条件,这里跟着变。
//   块 = { key 中文标题, title, level(0 分节 1 卡片 2 一颗星名下), ref 星体编号, compact, rows }
//   行 = { label, text, raw 中文, refs 提到的星体, lead 打头的那颗, rest 去掉打头那颗, parts 一截一截的字, head 小标题, dim 「暂无」 }
import { createElement } from 'react';
import { Row, Col, Popover } from 'antd';
import * as AstroConst from '../../../constants/AstroConst';
import * as AstroText from '../../../constants/AstroText';
import { mansionPinyin } from '../../../components/astro3d/skyball/names';
import { shortNameOf } from '../../../components/astro3d/skyball/chartSky';
import { EN_KEEP_CLASS } from '../../../utils/scriptMode';
import { getLang, trTerm } from '../../questI18n';
import { toEn } from '../../uiEnglish';
import { bodyEnglish } from './words';

const PAGE = 'astrochart3D';
const CJK = /[㐀-鿿]/;
const SPACE = /[\s\u00a0\u2002\u2003]+/g;
const english = ()=>getLang() !== 'zh';
const LOTS = new Set(AstroConst.LOTS);
const own = (o, k)=>Object.prototype.hasOwnProperty.call(o, k);
// 印度二十七宿旁边注的那个汉字(「Ashwini(娄)」):英文界面写拼音
const MANSIONS = Object.fromEntries(Array.from('角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸').map((x)=>[x, mansionPinyin(x)]));

/** 星体、四轴、希腊点的名字。希腊点照桌面版的译名(Lot of …),别的同名牌 */
export function nameOf(id){
	if(!english()){ return shortNameOf(id); }
	return LOTS.has(id) && AstroText.AstroTxtMsg[id] ? toEn(AstroText.AstroTxtMsg[id], PAGE) : bodyEnglish(id);
}
/** 天上的记号:四轴是 x:,别的都是 b: */
export const refOf = (id)=>(['Asc', 'Desc', 'MC', 'IC'].includes(id) ? `x:${id}` : `b:${id}`);

// 星盘字体里一个字母就是一个符号(A = 太阳):面板的字体里没有,写成名字
let glyphs = null;
export function glyphTable(){
	if(!glyphs){
		glyphs = new Map();
		Object.keys(AstroText.AstroMsg).forEach((id)=>{ const g = AstroText.AstroMsg[id]; if(typeof g === 'string' && g.length === 1 && g !== '{'){ glyphs.set(g, id); } });
	}
	return glyphs;
}
const glyphName = (g)=>{
	const id = glyphTable().get(g), asp = /^Asp(\d+)$/.exec(id || '');
	if(!id){ return g; }
	if(asp){ return `${asp[1]}°`; }
	return AstroConst.LIST_SIGNS.includes(id) ? (english() ? id : AstroText.AstroMsgCN[id]) : nameOf(id);
};

// 计算服务给的短语(二十八月站的吉凶与宜忌、围攻的性质),桌面版三维页的对照表里没有;用词照桌面版自己的英文界面,译串了的几条改正
const DATA = {
	吉: 'Favorable', 凶: 'Unfavorable', 平: 'Neutral', 参半: 'Mixed', 贵: 'Honor', 富: 'Wealth',
	'出行·开端': 'Travel, beginnings', '不宜动土': 'Not for breaking ground', '炼金·种植': 'Alchemy, planting', '破败·冲突': 'Ruin, conflict', '建造·和合': 'Building, harmony', '狩猎·围攻': 'Hunting, siege', '增益·收获': 'Increase, harvest',
	'远行·释囚': 'Long journeys, release of prisoners', '损耗·疾病': 'Attrition, disease', '建造·恩宠': 'Building, favor', '荣升·丰收': 'Promotion, good harvest', '宜破·不宜立': 'Good for breaking, bad for founding', '婚姻·旅行': 'Marriage, travel',
	'掘井·和睦/亦主分离': 'Digging wells, harmony, also separation', '掘井·亦主败': 'Digging wells, also ruin', '赎金·离散': 'Ransom, dispersal', '婚姻·修好': 'Marriage, reconciliation', '攻伐·复仇': 'Attack, revenge', '围攻·毒害': 'Siege, poisoning',
	'驯兽·亦主险': 'Taming beasts, also danger', '耕作·建造': 'Farming, building', '医疗·脱困': 'Healing, escape from trouble', '和解·亦主散': 'Reconciliation, also dispersal', '婚姻·商旅': 'Marriage, trade and travel', '围攻·囚禁': 'Siege, captivity',
	落: 'Fall',      // 「太阳 (界+落)」:桌面版对照表里单独一个「落」译成了冒号
	'不宜立约': 'Not for contracts', '增益·得利': 'Increase, gain', '行船·商贸·和合': 'Sailing, commerce, harmony',
};
// 桌面版个别连接词写成了箭头(面板的字体未必有):换成它自己在别处用的那个词
const WORD_SCOPE = { asprec: 'aspinfo', aspmut: 'aspinfo' };
// 计算那一头有两颗恒星的名字是繁体(五車五、參宿二),别的都是简体
export function textOf(raw, scope = ''){
	if(!english()){ return raw.replace(/五車五/g, '五车五').replace(/參宿二/g, '参宿二'); }
	if(own(DATA, raw)){ return DATA[raw]; }
	const at = `${WORD_SCOPE[scope] || scope} ${PAGE}`;
	// 「(擢升+夜三分+十度)」:括号留着,加号连着的几个词各译各的
	const bits = raw.split('+').map((x)=>/^([(（]*)(.*?)([)）]*)$/.exec(x));
	if(bits.every(Boolean) && (bits.length > 1 || own(DATA, bits[0][2]))){ const each = bits.map(([, l, w, r])=>`${l}${own(DATA, w) ? DATA[w] : toEn(w, at)}${r}`).join(' + '); if(!CJK.test(each)){ return each; } }
	const s = toEn(raw, at);
	if(!CJK.test(s)){ return s; }
	return own(MANSIONS, raw) ? MANSIONS[raw] : trTerm(raw, true, PAGE);
}

const Mark = ()=>null;
// 组件里画名字的那几个方法:照旧叫它,外面套一层记号,好知道画的是谁
const NAMING = { planetLabel: 'body', renderTitle: 'body', aspectNode: 'asp' };
/** 建出组件、叫一次 render,不挂到页面上 */
export function drawn(Page, props){
	const it = new Page(props);
	Object.keys(NAMING).forEach((k)=>{ const was = it[k]; if(typeof was === 'function'){ it[k] = (id, ...a)=>createElement(Mark, { kind: NAMING[k], id, info: k === 'planetLabel' }, was.call(it, id, ...a)); } });
	return it.render();
}

const isEl = (x)=>!!x && typeof x === 'object' && !Array.isArray(x) && !!x.props && x.type !== undefined;
const kids = (x, out = [])=>{ if(Array.isArray(x)){ x.forEach((k)=>kids(k, out)); }else if(x !== null && x !== undefined && typeof x !== 'boolean' && x !== ''){ out.push(x); } return out; };
const classes = (p)=>`${(p && p.className) || ''}`;
const TITLE = /(^|\s)(horosa-classical-section|horosa-info-card-title|horosa-classical-card-title|horosa-aspect-section-title|horosa-aspect-group-title)(\s|$)/;
const LEVEL = { 'horosa-classical-section': 0, 'horosa-aspect-group-title': 2 };

// 几段字接起来:名字两边、英文的词与词之间留一格,标点前不留
const WORDY = /[A-Za-z0-9)°'%]$/, WORDY_START = /^[A-Za-z0-9(+−-]/;
export function knit(parts, key = 'text'){
	let out = '', last = null;
	parts.forEach((p)=>{
		const t = `${p[key]}`.replace(SPACE, ' ');
		if(!t){ return; }
		if(out && !p.glue && !/\s$/.test(out) && !/^\s/.test(t) && (p.name || (last && last.name) || (key === 'text' && english() && (WORDY.test(out) || /[;,:]$/.test(out)) && WORDY_START.test(t)))){ out += ' '; }
		out += t;
		last = p;
	});
	// 面板字体里没有的警示符号去掉;「明 光明」译成了 Bright Bright,只留一个
	return out.replace(/⚠\s*/g, '').replace(/ {2,}/g, ' ').replace(/\)(?=[A-Za-z])/g, ') ').replace(/\b([A-Za-z]{4,}) \1\b/gi, '$1')
		.replace(/ +([，。；：、）),.;:](?!\d))/g, '$1').replace(/([（(，；：、]) +/g, '$1').trim();
}

class Reader{
	constructor(){ this.blocks = []; this.at = null; this.parts = []; this.refs = []; this.flag = {}; }

	open(title, level, ref){ this.end(); this.at = { key: title.raw, title: title.text, level, ref: ref || null, compact: false, rows: [] }; this.blocks.push(this.at); }

	push(row){ if(!this.at){ this.at = { key: '', title: '', level: 1, ref: null, compact: false, rows: [] }; this.blocks.push(this.at); } this.at.rows.push(row); }

	// 一行写完
	end(){
		const { parts, refs, flag } = this;
		this.parts = []; this.refs = []; this.flag = {};
		const text = knit(parts);
		if(!text){ return; }
		const lead = parts.find((p)=>`${p.text}`.trim()), raw = knit(parts, 'raw');
		if(flag.compact){ if(!this.at){ this.push({ label: '', text: '', raw: '', refs: [] }); } this.at.compact = true; }
		this.push({ label: '', text, raw, refs, parts, lead: lead.name && lead.id ? lead.id : null, rest: lead.id ? knit(parts.slice(parts.indexOf(lead) + 1)) : text, ...(/[：:]$/.test(raw) ? { head: true } : {}), ...(flag.dim ? { dim: true } : {}) });
	}

	ctx(p, c){
		const font = p.style && p.style.fontFamily, scope = p['data-horosa-i18n'], keep = classes(p).split(/\s+/).includes(EN_KEEP_CLASS);
		return font || scope || keep ? { astro: font ? font === AstroConst.AstroFont : c.astro, scope: scope || c.scope, keep: keep || c.keep } : c;
	}

	// 一段字的几截:连起来译不通的,一截一截译
	piece(bits, c){
		const raw = bits.join('');
		if(!c.astro && !c.keep && bits.length > 1 && CJK.test(textOf(raw, c.scope)) && english()){ bits.forEach((b, i)=>this.say(b, c, i > 0 && !CJK.test(b) && !CJK.test(bits[i - 1]))); }
		else{ this.say(raw, c); }
	}

	// glue = 与前一截本来就连着(「P」「3」),中间不留空
	say(raw, c, glue = false){
		if(c.astro){
			raw.split(/([A-Za-z0-9$]+)/).forEach((s, i)=>{
				if(!s){ return; }
				if(i % 2 && s.length <= 2){ Array.from(s).forEach((g)=>{ const t = glyphName(g); this.parts.push({ raw: t, text: t, name: true }); }); }
				else{ this.say(s, { ...c, astro: false }); }
			});
			return;
		}
		this.parts.push({ raw, text: c.keep ? raw : textOf(raw, c.scope), glue });
	}

	// 挨着的几段字先连成一段再译(页面上也是这样连着译的)。apart = 几个小块并排,块与块之间空一格
	run(children, c, apart = false){
		let bits = [];
		const flush = ()=>{ if(bits.length){ this.piece(bits, c); bits = []; } };
		kids(children).forEach((k)=>{ if(isEl(k)){ flush(); if(apart){ this.space(); } this.el(k, c); }else{ bits.push(`${k}`); } });
		flush();
	}

	space(){ this.parts.push({ raw: ' ', text: ' ' }); }

	// 另取一处的字,不进这一页的行:标题、行名、行里的值
	grab(children, c){
		const r = new Reader();
		r.run(children, c); r.end();
		const rows = [].concat(...r.blocks.map((b)=>b.rows));
		return { text: rows.map((x)=>x.text).join(' · '), raw: rows.map((x)=>x.raw).join(' · '), refs: [].concat(...rows.map((x)=>x.refs)) };
	}

	pair(a, b, c){
		this.end();
		const l = this.grab(a, c), v = this.grab(b, c);
		// 「相对 太阳 星体」:桌面版拆成两截译成了 Relative … Body,接起来不成话
		// 纬照一行里几颗星挨着,各带赤纬:中间点开
		// 汇合恒星那几行把度与分写在星座两边(中间本来是个符号),写成了名字就读不通:双子 22°14'
		const text = (v.refs.length > 1 ? v.text.replace(/\) (?=[^(\s])/g, english() ? '), ' : ')、') : v.text).replace(/(\d{1,2}) ([^\s\d]+) (\d{1,2}')(?= ?[(（])/g, '$2 $1°$3');
		this.push({ label: l.text.replace(/[：:]$/, '').replace(/^Relative (.+) Body$/, 'Contra-parallel to $1'), key: l.raw, text: text.replace(/[，,]$/, '') || '—', raw: v.raw, refs: l.refs.concat(v.refs) });
	}

	mark(p, c){
		if(p.kind === 'asp'){ this.parts.push({ raw: `${p.id}°`, text: `${p.id}°`, name: true }); return; }
		const t = nameOf(p.id);
		this.parts.push({ raw: p.id, text: t, name: true, id: p.id });
		this.refs.push(p.id);
		// 名字后面跟着的「(8th; 2R9R)」:设置里打开了才有
		if(p.info){ const r = new Reader(); r.run(p.children, c); r.parts.filter((x)=>!x.name && `${x.raw}`.trim()).forEach((x)=>this.parts.push(x)); }
	}

	// 悬停才看得到的那句(误差、赤纬):头显里没有悬停,写在后面
	aside(content, c){
		const said = kids(content).every((x)=>!isEl(x)) ? kids(content).join('').replace(/\d+\.\d{4,}/g, (x)=>`${Math.round(Number(x) * 1000) / 1000}`).replace(/^赤纬[：:]\s*(-?[\d.]+)度$/, '$1°') : content;
		const { text, raw } = this.grab([said], { ...c, astro: false }), last = this.parts[this.parts.length - 1];
		if(!raw){ return; }
		if(last && /\)\s*$/.test(last.raw)){ last.raw = last.raw.replace(/\)\s*$/, `, ${raw})`); last.text = last.text.replace(/\)\s*$/, `${english() ? ', ' : ','}${text})`); return; }
		this.parts.push({ raw: ` (${raw}) `, text: ` (${text}) ` });
	}

	el(k, c0){
		const { type, props: p } = k, cls = classes(p), c = this.ctx(p, c0), title = TITLE.exec(cls);
		if(type === Mark){ this.mark(p, c); return; }
		if(/(^|\s)horosa-en-gloss(\s|$)/.test(cls)){ return; }      // 中文标题旁的英文小字:换成英文界面就是标题本身
		if(title){ const t = this.grab(p.children, c); this.open(t, title[2] in LEVEL ? LEVEL[title[2]] : 1, t.refs[0]); return; }
		if(/(^|\s)horosa-info-row(\s|$)/.test(cls)){ const [a, ...b] = kids(p.children); this.pair([a], b, c); return; }
		if(type === Row){
			const cols = kids(p.children).filter(isEl);
			if(cols.length === 2 && cols.every((x)=>x.type === Col && Number(x.props.span) > 0) && Number(cols[0].props.span) + Number(cols[1].props.span) <= 24){ this.pair([cols[0]], [cols[1]], c); return; }
		}
		const apart = p.style || {};      // 靠外边距隔开的两小段,接成一行时空一格
		if(Number(apart.marginLeft) > 1){ this.space(); }
		if(type === Popover){ this.run(p.children, c); this.aside(p.content, c); return; }
		// 带标题的卡片(Card):标题一行,下面是它的内容
		if(typeof type !== 'string' && p.title){ const t = this.grab([p.title], c); this.open(t, 1, t.refs[0]); }
		const pill = /(^|\s)horosa-aspect-pill(\s|$)/.test(cls), block = pill || type === 'div' || type === 'p' || type === 'br' || (typeof type !== 'string' && typeof type !== 'symbol');
		if(block){ this.end(); }
		if(/-empty(-line)?(\s|$)/.test(cls)){ this.flag.dim = true; }
		if(pill || /(^|\s)horosa-aspect-row--sign(\s|$)/.test(cls)){ this.flag.compact = true; }
		this.run(p.children, c, /(^|\s)horosa-aspect-(row|pill)(\s|$)/.test(cls));
		if(Number(apart.marginRight) > 1){ this.space(); }
		if(block){ this.end(); }
	}
}

const START = { astro: false, scope: '', keep: false };
/** 元素树 → 块。一次取最外层的一项(一张卡片、一颗星),取完一项歇一下 */
export function* readSteps(tree){
	const r = new Reader();
	yield;
	for(const k of isEl(tree) && typeof tree.type === 'string' ? kids(tree.props.children) : [tree]){ r.run([k], START); yield; }
	r.end();
	return r.blocks;
}
export function readTree(tree){ const it = readSteps(tree); let x = it.next(); while(!x.done){ x = it.next(); } return x.value; }
