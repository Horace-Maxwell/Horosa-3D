// 三维场景里画在画布上的字(天文馆的方位 / 星座 / 圈名、3D 星盘与主限法天球的点名 / 圈名):英文界面下换成英文。
// 这些字由各引擎画进 canvas 纹理(Three 的文字 sprite、Babylon 的名牌),不经 DOM,
// 所以在画布的 fillText / strokeText / measureText 这一层换:量宽与画字同一份字,版面自洽。
// 只换「整串能完全换成英文」的(术语表 / 二十八宿禽名 / 宫位写法);换完仍夹中文的原样画
// (星官名一类专名、用户起的档案名),不出半中半英,也不把人名拆着换。
// 换语言后广播一次「请重画」(与界面简繁切换同一条事件):各画布宿主自己重画、重新量宽。
import { getLang, onLangChange, trTerm, addTerms, englishName } from './questI18n';
import { SCRIPT_APPLIED_EVENT } from '../utils/scriptMode';
import { AstroMsgCN } from '../constants/AstroText';
import { STAR_PROPER_NAMES } from '../components/planetarium/planetariumStarNames';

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
			if(e && e.zh && e.proper){ map[e.zh] = e.proper; }
		});
	}catch(e){ /* 同上 */ }
	addTerms(map);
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
		out = trTerm(text, true) || text;   // 全有或全无:换不干净的原样返回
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

let installed = false;
export function installSceneLabelLang(win = (typeof window !== 'undefined' ? window : null)){
	if(installed || !win || !win.CanvasRenderingContext2D){
		return false;
	}
	// 场景术语一开始就并进总表:信息卡走的 trTerm 不经这里,不能等第一张名牌画了才有
	ensureSceneTerms();
	// 注:Quest 版不启用界面简繁切换(bootScriptMode)。若将来启用,它的画布补丁须先装、且不能被它的卸载摘掉本补丁
	// (否则先转繁再查英文表会查不到)
	const proto = win.CanvasRenderingContext2D.prototype;
	['fillText', 'strokeText', 'measureText'].forEach((k)=>{
		const orig = proto[k];
		if(typeof orig !== 'function'){
			return;
		}
		proto[k] = function questLang(text, ...rest){
			return orig.call(this, getLang() === 'en' ? sceneEnglish(text) : text, ...rest);
		};
	});
	installed = true;
	onLangChange(()=>{
		try{
			win.dispatchEvent(new win.CustomEvent(SCRIPT_APPLIED_EVENT, { detail: { repaint: true } }));
		}catch(e){ /* 老环境没有 CustomEvent:不重画,下次重建场景时就是新语言 */ }
	});
	return true;
}
