// 三维场景里画在画布上的字(天文馆的方位 / 星座 / 圈名、3D 星盘与主限法天球的点名 / 圈名):英文界面下换成英文。
// 这些字由各引擎画进 canvas 纹理(three 的文字 sprite、天文馆与浑天仪的字图),不经 DOM,
// 所以在画布的 fillText / strokeText / measureText 这一层换:量宽与画字同一份字,版面自洽。
// 只换「整串能完全换成英文」的(术语表 / 二十八宿禽名 / 宫位写法);换完仍夹中文的原样画
// (星官名一类专名、用户起的档案名),不出半中半英,也不把人名拆着换。
// 换语言后广播一次「请重画」(与界面简繁切换同一条事件):各画布宿主自己重画、重新量宽。
//
// 桌面版页面自己的字(天文馆、浑天仪、主限天球的按钮、资料、设置)走桌面版的英文档:installUiLang 让 currentScriptMode()
// 在英文界面下答 'en' —— 页面上的字由它换(对照表是头显版自己那份,见 uiEnglish.js),星名、星座、星云这些数据名各取英文那一列。
import { getLang, onLangChange, trTerm, addTerms, englishName } from './questI18n';
import { addWords } from './uiEnglish';
import { applyScriptMode, SCRIPT_APPLIED_EVENT, SCRIPT_HANS, UI_EN } from '../utils/scriptMode';
// 静态引一次:桌面版切到英文档时按需去取的就是这个模块,已经在手里就不必再等一次下载(不然头几个字先画成中文)
import './stubs/uiConverter';
import { AstroMsgCN } from '../constants/AstroText';
import { STAR_PROPER_NAMES } from './starNames';

// 引擎画名牌用的两张中英表并进术语表(第一次用到时):星体 / 点的中文名(AstroMsgCN,宫位条目除外)、亮星专名(天狼 → Sirius)
let extraTerms = false;
export function ensureSceneTerms(){
	if(extraTerms){
		return;
	}
	extraTerms = true;
	const map = {};
	try{
		Object.keys(AstroMsgCN || {}).forEach((id)=>{
			const cn = AstroMsgCN[id];
			if(typeof cn === 'string' && cn.length >= 2 && /^[A-Za-z][A-Za-z0-9 _.'-]*$/.test(id) && !/^House/.test(id)){
				map[cn] = englishName(id, cn);
			}
		});
	}catch(e){ /* 表缺了:少换几个名字,不影响画 */ }
	try{
		Object.keys(STAR_PROPER_NAMES || {}).forEach((k)=>{
			const e = STAR_PROPER_NAMES[k];
			// 单个字的星名(候、宋、策、蜀)不进术语表:会把别的词里的同一个字也换掉;只在整串就是它时换
			if(e && e.zh && e.proper){ if(e.zh.length > 1){ map[e.zh] = e.proper; }else{ registerSceneText(e.zh, e.proper); } }
		});
	}catch(e){ /* 同上 */ }
	addTerms(map);
	addWords(map);   // 平面页上的恒星名(主限天球的「★天狼右60°」)也用这一份
}

const CJK = /[㐀-鿿]/;
// 宿主登记的整串对照(拼好的中文句子翻不干净、但宿主手里有结构化数据能直接拼英文的,如主限法播放卡)
const registered = new Map();
export function registerSceneText(zh, en){
	if(typeof zh !== 'string' || typeof en !== 'string' || !zh || !en){
		return;
	}
	if(registered.size > 500){ registered.delete(registered.keys().next().value); }
	registered.set(zh, en);
}
// 画在场景里的整串、与数据里同字不同义的:主限法天球的地平「天顶」标记是 Zenith(数据行里的「天顶」是 MC)
const SCENE_EXACT = { 天顶: 'Zenith' };
// 名牌挤在一圈点里:长名换星盘上通行的短写(信息卡里仍是全名)
const SCENE_SHORT = [[/\bPart of Fortune\b/g, 'Fortune'], [/\bPart of Spirit\b/g, 'Spirit'], [/\bPrenatal syzygy\b/g, 'Syzygy']];
const cache = new Map();
const CACHE_MAX = 4000;

export function sceneEnglish(text){
	if(typeof text !== 'string' || !CJK.test(text)){
		return text;
	}
	// 画布上被截短的串(「金星人…」截成「金星…」):只剩半个词,照字面翻会翻错意思,原样画
	if(/…$/.test(text)){
		return text;
	}
	if(cache.has(text)){
		return cache.get(text);
	}
	ensureSceneTerms();
	if(registered.has(text)){
		return registered.get(text);
	}
	if(SCENE_EXACT[text]){
		return SCENE_EXACT[text];
	}
	let out = text;
	try{
		out = trTerm(text, true, 'astrochart3D') || text;   // 全有或全无:换不干净的原样返回
		if(out !== text){
			SCENE_SHORT.forEach(([re, to])=>{ out = out.replace(re, to); });
		}
	}catch(e){
		out = text;
	}
	if(cache.size >= CACHE_MAX){ cache.clear(); }
	cache.set(text, out);
	return out;
}

// 画布上的字先问场景自己的写法(短名、地平「天顶」= Zenith),问不到的再落到桌面版的英文档。
// 桌面版换档时把自己那层包在最外面、撤档时连同外面的一起摘掉,所以每次换完都看一眼,不在最外面就再包一层
function hookCanvas(win){
	const proto = win.CanvasRenderingContext2D.prototype;
	['fillText', 'strokeText', 'measureText'].forEach((k)=>{
		const orig = proto[k];
		if(typeof orig !== 'function' || orig.questLang){
			return;
		}
		proto[k] = function questLang(text, ...rest){
			return orig.call(this, getLang() === 'en' ? sceneEnglish(text) : text, ...rest);
		};
		proto[k].questLang = true;
	});
}

let installed = false;
let uiLang = false;
// 只换这次显示的档,不写桌面版的语言设置(它的键是桌面版的;头显版的语言记在 horosa.quest.lang.v1)
function applyUiLang(win){
	const done = applyScriptMode(getLang() === 'en' ? UI_EN : SCRIPT_HANS);
	hookCanvas(win);
	return done.then(()=>hookCanvas(win));
}

export function installSceneLabelLang(win = (typeof window !== 'undefined' ? window : null)){
	if(installed || !win || !win.CanvasRenderingContext2D){
		return false;
	}
	// 场景术语一开始就并进总表:信息卡走的 trTerm 不经这里,不能等第一张名牌画了才有
	ensureSceneTerms();
	hookCanvas(win);
	installed = true;
	onLangChange(()=>{
		if(uiLang){ applyUiLang(win); }   // 先换档再请重画:重画时取到的就是新语言
		try{
			win.dispatchEvent(new win.CustomEvent(SCRIPT_APPLIED_EVENT, { detail: { repaint: true } }));
		}catch(e){ /* 老环境没有 CustomEvent:不重画,下次重建场景时就是新语言 */ }
	});
	return true;
}

// 启动时叫一次(questBoot,先于页面)。中文界面也把英文对照先备好:之后在头显里切语言当场就换,不隔一拍
export function installUiLang(win = (typeof window !== 'undefined' ? window : null)){
	installSceneLabelLang(win);
	if(uiLang || !installed){
		return Promise.resolve(false);
	}
	uiLang = true;
	const ready = applyScriptMode(UI_EN);
	return (getLang() === 'en' ? ready : Promise.all([ready, applyScriptMode(SCRIPT_HANS)])).then(()=>{ hookCanvas(win); return true; });
}
