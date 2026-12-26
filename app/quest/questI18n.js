// 头显版的界面语言:英文(缺省)/ 中文,随头显本机存着;任何地方都能切(平面画面顶栏、沉浸面板「语言」一行)。
//   L(中文, English)        就地给两种写法,按当前语言取一个(界面上的字一律这样写,不另建键表)
//   getLang / setLang / onLangChange
//   trTerm(text, 强制, 分区) 数据里的中文术语 → 英文(星体、星座、宿、坐标名、详情行标签……);当前是中文时原样返回。
//                           先用这里的术语表,拼不出的再查桌面版页面的英文对照(uiEnglish);还没有就保留原文,不臆造译名
//   uiText(中文, 分区)      桌面版页面自己的字(资料卡、图层名……)在头显面板里用时取当前语言的写法
import './questStorageKeys';
import { safeLocalStorageSet } from '../utils/safeStorage';
import { toEn } from './uiEnglish';

export const LANG_KEY = 'horosa.quest.lang.v1';
export const LANGS = [
	{ id: 'en', label: 'English' },
	{ id: 'zh', label: '中文' },
];
// 没选过语言的跟着头显走(VRC.Quest.Functional.13):中文头显用中文,别的都用英文。site/xr-boot.js 与 assemble_site.py 里各有同样一句
const systemLang = ()=>(typeof navigator !== 'undefined' && /^zh/i.test(navigator.language || '') ? 'zh' : 'en');

function readLang(){
	try{
		const v = typeof localStorage !== 'undefined' ? localStorage.getItem(LANG_KEY) : null;
		return LANGS.some((l)=>l.id === v) ? v : systemLang();
	}catch(e){
		return systemLang();
	}
}

let lang = readLang();
const subs = new Set();

export function getLang(){
	return lang;
}

export function setLang(next){
	if(!LANGS.some((l)=>l.id === next) || next === lang){
		return false;
	}
	lang = next;
	try{
		safeLocalStorageSet(LANG_KEY, next);
	}catch(e){ /* 存不下:这次照样切,下次打开回到缺省 */ }
	subs.forEach((fn)=>{ try{ fn(next); }catch(e){ /* 订阅方自己的错不影响别的 */ } });
	return true;
}

export function onLangChange(fn){
	subs.add(fn);
	return ()=>subs.delete(fn);
}

// 测试用:按存储重读一次
export function reloadLang(){
	lang = readLang();
	return lang;
}

export function L(zh, en){
	return lang === 'zh' ? zh : en;
}

// —— 数据术语 ——
// 长词在前(先换「天王星」再换「王」之类不会发生:逐条按长度从长到短替换)
const TERMS = {
	// 详情行标签
	'具体名称': 'Name', '类型': 'Type', '图层': 'Layer', '编号/别名': 'ID / alias', '可见性': 'Visibility',
	'地平坐标': 'Horizontal', '赤道坐标': 'Equatorial', '黄道坐标': 'Ecliptic', '星盘位置': 'Chart position',
	'星等': 'Magnitude', '光谱/色温': 'Spectrum / temp.', '黄经速度': 'Speed in longitude', '月相': 'Moon phase',
	'所属宿': 'Lunar mansion', '距星': 'Determinative star', '占星星座': 'Sign', '说明': 'Notes',
	'时角': 'Hour angle', '本地恒星时': 'Local sidereal time', '真/视高度': 'True / apparent alt.',
	'升/中天/落(估算)': 'Rise / transit / set (est.)', '升起时刻': 'Rises at', '过中天时刻': 'Highest at', '落下时刻': 'Sets at', '升': 'Rise', '中天': 'Transit', '落': 'Set',
	'赤经 / 赤纬': 'RA / Dec', '黄经 / 黄纬': 'Ecl. lon / lat', '方位 / 高度': 'Azimuth / altitude',
	'真地平纬度': 'True altitude', '视地平纬度': 'Apparent altitude', '地平经度': 'Azimuth', '距离': 'Distance',
	'黄经': 'Ecl. lon', '黄纬': 'Ecl. lat', '赤经': 'RA', '赤纬': 'Dec', '高度': 'Alt', '方位': 'Az',
	'光谱': 'Spectrum', '色温': 'Temp.', '照明': 'Illumination', '月龄': 'Age', '相位角': 'Phase angle',
	'拜耳': 'Bayer', '弗兰斯蒂德': 'Flamsteed',
	// 值
	'不升': 'never rises', '不落': 'never sets', '恒显': 'circumpolar', '恒隐': 'never rises',
	'可见': 'visible', '不可见': 'not visible', '地平线下': 'below horizon', '条件不佳': 'poor conditions',
	'°/日': '°/day',
	'太阳系天体': 'Solar system', '裸眼恒星': 'Naked-eye star', '二十八宿星点': 'Lunar mansion star', '二十八宿': '28 Lunar Mansions',
	'北斗星点': 'Big Dipper star', '北斗': 'Big Dipper', '地球/观测点': 'Earth / observer', '七政行星': 'Classical planet',
	'现代外行星': 'Modern outer planet', '月交点': 'Lunar node', '天体': 'Body', '恒星': 'Star', '行星': 'Planet',
	'北极星': 'Polaris',
	'北天极': 'North celestial pole', '南天极': 'South celestial pole', '北黄极': 'North ecliptic pole', '南黄极': 'South ecliptic pole',
	'北银极': 'North galactic pole', '南银极': 'South galactic pole',
	// 星体
	'太阳': 'Sun', '月亮': 'Moon', '水星': 'Mercury', '金星': 'Venus', '火星': 'Mars', '木星': 'Jupiter', '土星': 'Saturn',
	'天王星': 'Uranus', '海王星': 'Neptune', '冥王星': 'Pluto', '地球': 'Earth',
	'北交点': 'North Node', '南交点': 'South Node', '罗睺': 'Rahu', '计都': 'Ketu', '紫气': 'Ziqi', '月孛': 'Yuebei',
	'凯龙星': 'Chiron', '凯龙': 'Chiron', '谷神星': 'Ceres', '智神星': 'Pallas', '婚神星': 'Juno', '灶神星': 'Vesta',
	'上升': 'Ascendant', '下降': 'Descendant', '天顶': 'MC', '天底': 'IC',
	'福点': 'Part of Fortune', '精神点': 'Part of Spirit', '产前朔望': 'Prenatal syzygy', '宿命点': 'Vertex',
	// 星座(带「座」的先换)
	'白羊座': 'Aries', '金牛座': 'Taurus', '双子座': 'Gemini', '巨蟹座': 'Cancer', '狮子座': 'Leo', '处女座': 'Virgo',
	'天秤座': 'Libra', '天蝎座': 'Scorpio', '射手座': 'Sagittarius', '人马座': 'Sagittarius', '摩羯座': 'Capricorn',
	'水瓶座': 'Aquarius', '双鱼座': 'Pisces',
	'白羊': 'Aries', '金牛': 'Taurus', '双子': 'Gemini', '巨蟹': 'Cancer', '狮子': 'Leo', '处女': 'Virgo',
	'天秤': 'Libra', '天蝎': 'Scorpio', '射手': 'Sagittarius', '人马': 'Sagittarius', '摩羯': 'Capricorn',
	'水瓶': 'Aquarius', '双鱼': 'Pisces',
	// 主限法
	'顺向': 'Direct', '逆向': 'Converse', '宫头': 'cusp', '反映点': 'contra-antiscion', '映点': 'antiscion',
	'反平行点': 'contra-parallel', '平行点': 'parallel', '世平行': 'mundane parallel', '急平行': 'rapt parallel',
	// 二十八宿(拼音通名)
	'角宿': 'Jiao', '亢宿': 'Kang', '氐宿': 'Di', '房宿': 'Fang', '心宿': 'Xin', '尾宿': 'Wei', '箕宿': 'Ji',
	'斗宿': 'Dou', '牛宿': 'Niu', '女宿': 'Nü', '虚宿': 'Xu', '危宿': 'Wei (Rooftop)', '室宿': 'Shi', '壁宿': 'Bi',
	'奎宿': 'Kui', '娄宿': 'Lou', '胃宿': 'Wei (Stomach)', '昴宿': 'Mao', '毕宿': 'Bi (Net)', '觜宿': 'Zi', '参宿': 'Shen',
	'井宿': 'Jing', '鬼宿': 'Gui', '柳宿': 'Liu', '星宿': 'Xing', '张宿': 'Zhang', '翼宿': 'Yi', '轸宿': 'Zhen',
	// 三维场景里的圈名 / 方位 / 点名(画在画布上的标签)
	'天赤道': 'Celestial equator', '春分点': 'Vernal equinox', '秋分点': 'Autumnal equinox', '黄道经圈': 'Ecliptic meridian',
	'黄道': 'Ecliptic', '赤道网格': 'Equatorial grid', '赤道': 'Equator', '银河': 'Milky Way',
	'黄道圈': 'Ecliptic', '东点': 'East point', '西点': 'West point', '南点': 'South point', '北点': 'North point',
	'卯酉圈': 'Prime vertical', '地平圈': 'Horizon', '子午圈': 'Meridian', '地平线': 'Horizon', '地平': 'Horizon',
	'半弧位置圈': 'Semi-arc position circle', '位置圈': 'Position circle', '赤经圈': 'Hour circle', '时圈': 'Hour circle',
	'迫星相位点': 'Promissor aspect point', '迫星': 'Promissor', '应星': 'Significator',
	'世俗相位': 'Mundane aspect', '黄道取相位': 'Zodiacal aspect', '半弧比例': 'semi-arc proportion', '相遇': ' crossing',
	'反映': 'contra-antiscion', '映': 'antiscion', '界': 'term', '合': 'conjunction', '朔望': 'Syzygy',
	'宫首': 'cusp', '区间': ' range',
	'东北': 'NE', '东南': 'SE', '西北': 'NW', '西南': 'SW', '东': 'E', '西': 'W', '南': 'S', '北': 'N',
};
let TERM_KEYS = Object.keys(TERMS).sort((a, b)=>b.length - a.length);

// 别处的中英对照表(星体中文名、亮星专名……)并进术语表;已有的不覆盖。返回新加了几条
export function addTerms(map){
	let n = 0;
	Object.keys(map || {}).forEach((k)=>{
		const v = map[k];
		if(k && typeof v === 'string' && v && !(k in TERMS) && CJK.test(k) && !CJK.test(v)){
			TERMS[k] = v;
			n += 1;
		}
	});
	if(n){ TERM_KEYS = Object.keys(TERMS).sort((a, b)=>b.length - a.length); }
	return n;
}
const CJK = /[㐀-鿿]/;

// 「第3宫」「3宫」→「House 3」;「第3宫头」→「House 3 cusp」
function houses(s){
	return s
		.replace(/(\d+(?:\.\d+)?)天/g, '$1 d')
		.replace(/第\s*(\d+)\s*宫头/g, 'House $1 cusp')
		.replace(/第\s*(\d+)\s*宫/g, 'House $1')
		.replace(/(\d+)\s*宫/g, 'House $1');
}

// 平面版详情里的整句说明:逐词替换会剩半句中文,整句对照(星体名部分仍按术语表换)
const SENTENCES = [
	[/^裸眼恒星星表中的恒星，位置按当前时间与观测地投影到地平坐标。$/, ()=>'A star from the naked-eye catalog, projected to horizontal coordinates for the current time and place.'],
	[/^二十八宿图层星点，随当前时间与观测地投影到真实可见天空。$/, ()=>'A lunar mansion star, projected onto the real visible sky for the current time and place.'],
	[/^北斗图层星点，连线与星点共同随天球旋转更新。$/, ()=>'A Big Dipper star; its lines and stars turn with the celestial sphere.'],
	[/^(.+)的位置来自瑞士星历，并结合当前经纬度换算为地平坐标。$/, (m)=>`${trTerm(m[1], true)}: position from the Swiss Ephemeris, converted to horizontal coordinates for the current location.`],
	[/^(.+)为月球轨道与黄道的交点，按当前星盘时间显示其黄道位置。$/, (m)=>`${trTerm(m[1], true)} is where the Moon's orbit crosses the ecliptic, shown at its ecliptic position for the chart time.`],
];

// 二十八宿的禽星全名(角木蛟、尾火虎……):宿名拼音 + 七曜 + 禽名
const MANSION_ROOT = { 角: 'Jiao', 亢: 'Kang', 氐: 'Di', 房: 'Fang', 心: 'Xin', 尾: 'Wei', 箕: 'Ji', 斗: 'Dou', 牛: 'Niu', 女: 'Nü', 虚: 'Xu', 危: 'Wei', 室: 'Shi', 壁: 'Bi',
	奎: 'Kui', 娄: 'Lou', 胃: 'Wei', 昴: 'Mao', 毕: 'Bi', 觜: 'Zi', 参: 'Shen', 井: 'Jing', 鬼: 'Gui', 柳: 'Liu', 星: 'Xing', 张: 'Zhang', 翼: 'Yi', 轸: 'Zhen' };
const MANSION_LUMINARY = { 木: 'Wood', 金: 'Metal', 土: 'Earth', 日: 'Sun', 月: 'Moon', 火: 'Fire', 水: 'Water' };
const MANSION_BEAST = { 蛟: 'Jiao-dragon', 龙: 'Dragon', 貉: 'Badger', 兔: 'Hare', 狐: 'Fox', 虎: 'Tiger', 豹: 'Leopard', 獬: 'Xiezhi', 牛: 'Ox', 蝠: 'Bat', 鼠: 'Rat',
	燕: 'Swallow', 猪: 'Boar', 貐: 'Yayu', 狼: 'Wolf', 狗: 'Dog', 雉: 'Pheasant', 鸡: 'Rooster', 乌: 'Crow', 猴: 'Monkey', 猿: 'Ape', 犴: 'Hound', 羊: 'Goat',
	獐: 'River deer', 马: 'Horse', 鹿: 'Deer', 蛇: 'Snake', 蚓: 'Earthworm' };
function mansionBeast(s){
	const m = /^([角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸])([木金土日月火水])([蛟龙貉兔狐虎豹獬牛蝠鼠燕猪貐狼狗雉鸡乌猴猿犴羊獐马鹿蛇蚓])$/.exec(s);
	return m ? `${MANSION_ROOT[m[1]]} ${MANSION_LUMINARY[m[2]]} ${MANSION_BEAST[m[3]]}` : null;
}

// 桌面版页面自己的字(同一份对照,也是平面页上看到的那个写法)
export function uiText(zh, scope = 'planetarium'){
	return lang === 'zh' ? `${zh === undefined || zh === null ? '' : zh}` : toEn(zh, scope);
}

export function trTerm(text, force = false, scope = ''){
	const s = text === undefined || text === null ? '' : `${text}`;
	if((lang === 'zh' && !force) || !CJK.test(s)){
		return s;
	}
	const t = s.trim();
	if(Object.prototype.hasOwnProperty.call(TERMS, t)){
		return TERMS[t].trim();
	}
	const beast = mansionBeast(t);
	if(beast){
		return beast;
	}
	for(let i = 0; i < SENTENCES.length; i += 1){
		const m = s.match(SENTENCES[i][0]);
		if(m){
			return SENTENCES[i][1](m);
		}
	}
	// 换上去的词两头记个号:两个词紧挨着(「方位」「高度」)是硬拼出来的,桌面版有整句的译法就用整句的
	let out = houses(s);
	TERM_KEYS.forEach((k)=>{
		if(out.indexOf(k) >= 0){
			out = out.split(k).join(`\u0001${TERMS[k]}\u0002`);
		}
	});
	if(CJK.test(out) || /\S\u0002\u0001\S/.test(out)){
		const e = toEn(s, scope);
		if(!CJK.test(e)){
			return e;
		}
	}
	out = out.replace(/(\S)\u0002\u0001(?=\S)/g, '$1 ').replace(/[\u0001\u0002]/g, '')
		.replace(/（/g, '(').replace(/）/g, ')').replace(/，/g, ', ').replace(/：/g, ': ')
		.replace(/\s*·\s*/g, ' · ')
		.replace(/([^\s(])\(/g, '$1 (')
		.replace(/\s{2,}/g, ' ').replace(/\s+([,)])/g, '$1')
		.trim();
	// 全有或全无:换完仍夹着中文(专名、没收进术语表的词)就原样返回,不出「S门二」这种半中半英
	return CJK.test(out) ? s : out;
}

// 天体 / 点位的英文名:id 本身就是英文(Sun、North Node、Pars Fortuna……)的直接用,否则按术语表换
const ID_NAMES = {
	'Pars Fortuna': 'Part of Fortune', 'Pars Spirit': 'Part of Spirit', 'Asc': 'Ascendant', 'Desc': 'Descendant',
	'MC': 'Midheaven', 'IC': 'Imum Coeli', 'Syzygy': 'Prenatal syzygy', 'Spirit': 'Part of Spirit',
};
export function englishName(id, zhName){
	const raw = `${id || ''}`;
	if(raw && /^[A-Za-z][A-Za-z0-9 _.'-]*$/.test(raw)){
		return ID_NAMES[raw] || raw.replace(/_/g, ' ');
	}
	if(/^,/.test(raw)){
		return starCode(raw);   // 没有专名的恒星:写通行的拜耳 / 佛氏编号
	}
	return trTerm(zhName || raw, true);
}

// 二十八宿的英文名:拼音 + 通行译名(「Kang · Neck」)。单有拼音不知何意(危 / 尾 / 胃都是 Wei),单有译名又和天上「Kang range」对不上
const MANSION_EN = {
	角: 'Horn', 亢: 'Neck', 氐: 'Root', 房: 'Room', 心: 'Heart', 尾: 'Tail', 箕: 'Basket', 斗: 'Dipper', 牛: 'Ox', 女: 'Girl', 虚: 'Void', 危: 'Rooftop', 室: 'House', 壁: 'Wall',
	奎: 'Legs', 娄: 'Bond', 胃: 'Stomach', 昴: 'Hairy Head', 毕: 'Net', 觜: 'Beak', 参: 'Three Stars', 井: 'Well', 鬼: 'Ghosts', 柳: 'Willow', 星: 'Star', 张: 'Bow', 翼: 'Wings', 轸: 'Chariot',
};
export function mansionName(zh){
	const ch = `${zh || ''}`.slice(0, 1);
	return lang === 'zh' || !MANSION_EN[ch] ? `${zh || ''}` : `${TERMS[`${ch}宿`].replace(/ \(.*$/, '')} · ${MANSION_EN[ch]}`;
}

// 星表里的内部写法 → 通行写法:「,kaVir」→「κ Vir」、「,41Ari」→「41 Ari」、「bsc5-424」→「HR 424」;别的原样
const GREEK = {
	al: 'α', be: 'β', ga: 'γ', de: 'δ', ep: 'ε', ze: 'ζ', et: 'η', th: 'θ', io: 'ι', ka: 'κ', la: 'λ', mu: 'μ',
	nu: 'ν', xi: 'ξ', omi: 'ο', pi: 'π', rh: 'ρ', si: 'σ', ta: 'τ', up: 'υ', ph: 'φ', ch: 'χ', ps: 'ψ', ome: 'ω',
};
const RAISED = '⁰¹²³⁴⁵⁶⁷⁸⁹';
export function starCode(text){
	const t = `${text === undefined || text === null ? '' : text}`;
	const m = t.match(/^,?(?:(\d+)|([a-z]{2,3})(?:-(\d))?)([A-Z][A-Za-z]{2})$/);
	if(m && m[1]){ return `${m[1]} ${m[4]}`; }
	if(m && GREEK[m[2]]){ return `${GREEK[m[2]]}${m[3] ? RAISED[m[3]] : ''} ${m[4]}`; }
	return t.replace(/\bbsc5-(\d+)/g, 'HR $1').replace(/^,(M|NGC)(\d+)$/, '$1 $2').replace(/^,(?=\S)/, '');
}

// 一组 [标签, 值] 行按当前语言换写法
// 英文界面:值换完仍夹着中文的行(没有对照的说明句之类)不出半中半英,整行略去;名称类的行留着(专名本就是中文)
const NAME_LABELS = new Set(['Name', 'ID / alias', 'Lunar mansion', 'Determinative star']);
export function trRows(rows){
	const out = (rows || []).map((r)=>[trTerm(r[0]), trTerm(r[1])]);
	if(lang === 'zh'){
		return out;
	}
	return out.filter(([label, value])=>!CJK.test(`${value}`) || NAME_LABELS.has(label));
}
