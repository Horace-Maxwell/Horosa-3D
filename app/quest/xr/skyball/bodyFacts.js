// 信息卡上「桌面版右栏才有」的几行:一颗星落哪宫、走多快、禀赋与分值、古典那几项、与谁成相位。字从桌面版的「行星 / 希腊点 / 相位 / 古典」四处取(见 readTree.js),哪一行出不出跟它们一样。
// 卡片开着时一秒来问好几次:每张盘、每种语言、每颗星只排一回。只给组件看这一颗的数据,排一回是一两毫秒。
//   createFacts() → { of(盘, 编号) → { base 落宫与速度, worth 禀赋与分值, classical 古典那几项 } 各是几行 [标签, 值],aspects(盘, 编号, 显示着的) → [{ id 天上的记号, text, sub }] }
import AstroInfo from '../../../components/astro/AstroInfo';
import AstroAspect from '../../../components/astro/AstroAspect';
import * as AstroHelper from '../../../components/astro/AstroHelper';
import * as AstroConst from '../../../constants/AstroConst';
import { currentScriptMode } from '../../../utils/scriptMode';
import { getLang } from '../../questI18n';
import { drawn, readTree, refOf, knit } from './readTree';
import { alone, bodySteps, finish } from './reading';

const BASE = ['落宫', '当前速度'], WORTH = ['禀赋', '分值'];
const SUN = ['偕日相', '太阳关系', '月限'], STATE = ['宗派', '喜乐', '野逸', '出界'];
const DEGREE = ['远地点', '度数性质', '特殊度数', '度数主星', '身体部位'];
const MANSION = { Moon: '月亮宿', Asc: '上升宿' };
const NONE = { base: [], worth: [], classical: [] };
const usable = (value)=>!!(value && !value.err && value.chart && Array.isArray(value.chart.objects));

function build(value, id){
	const card = finish(bodySteps(value, id, {})), rows = card ? card.rows : [], row = (k)=>rows.find((r)=>`${r.key || ''}` === k), pick = (keys)=>keys.map(row).filter((r)=>r && r.text && r.text !== '—');
	// 几项并成一行:头一项的名字写在左边,后面的各带自己的名字
	const joined = (list)=>(list.length ? [[list[0].label, list.map((r, i)=>(i ? `${r.label} ${r.text}` : r.text)).join(' · ')]] : []);
	const classical = [...joined(pick(SUN)), ...joined(pick(STATE))];
	// 逐星的几张古典卡:只把这一颗交给它
	const o = AstroHelper.getObject(value, id), one = { ...alone(value, id), chart: { ...value.chart, objects: [o] }, receptions: undefined, mutuals: undefined, surround: undefined, declParallel: undefined };
	const blocks = readTree(drawn(AstroInfo, { value: one, mode: 'classical' })), of = (k)=>blocks.find((b)=>b.level === 1 && b.key === k);
	DEGREE.forEach((k)=>{ const b = of(k), r = b && b.rows.find((x)=>x.lead === id); if(r){ classical.push([b.title, r.rest]); } });
	const m = MANSION[id] && of('月站'), at = m && m.rows.find((x)=>x.raw.startsWith(MANSION[id]));
	if(at){ classical.push([m.title, at.label ? at.text : at.text.replace(/^[^:：]*[:：]\s*/, '')]); }
	return { base: pick(BASE).map((r)=>[r.label, r.text]), worth: joined(pick(WORTH)), classical };
}

export function createFacts(){
	let kept = new WeakMap(), lang = '';
	const shelf = (value)=>{ const now = `${getLang()}|${currentScriptMode()}`; if(lang !== now){ lang = now; kept = new WeakMap(); } if(!kept.has(value)){ kept.set(value, new Map()); } return kept.get(value); };
	const once = (value, key, make, none)=>{
		const at = shelf(value);
		if(!at.has(key)){ let got = none; try{ got = make(); }catch(e){ console.error('[沉浸] 信息卡', e); } at.set(key, got); }
		return at.get(key);
	};
	return {
		of: (value, id)=>(usable(value) && AstroHelper.getObject(value, id) ? once(value, id, ()=>build(value, id), NONE) : NONE),
		aspects(value, id, shown){
			const all = usable(value) && value.aspects && value.aspects.normalAsp;
			if(!all || !all[id]){ return []; }
			const list = Array.from(shown || AstroConst.LIST_POINTS);
			return once(value, `${id}|${list.join()}`, ()=>{
				const page = drawn(AstroAspect, { value: { chart: { objects: value.chart.objects }, objectMap: value.objectMap, aspects: { normalAsp: { [id]: all[id] } } }, planetDisplay: list, lotsDisplay: list });
				const b = readTree(page).find((x)=>x.level === 2 && x.ref === id);
				return (b ? b.rows : []).filter((r)=>r.refs.length).map((r)=>{ const n = r.parts.reduce((m, x, i)=>(x.name ? i + 1 : m), 0); return { id: refOf(r.refs[0]), text: knit(r.parts.slice(0, n)), sub: knit(r.parts.slice(n)) }; });
			}, []);
		},
	};
}
