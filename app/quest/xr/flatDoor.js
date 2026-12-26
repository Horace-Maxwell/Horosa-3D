// 平面盘(flat/)的门:那一套单独一个异步分包,头一回用到才取。没取来以前这里什么都不做,模块原来的指向与查看照旧。
//   source 见 flat/source.js;其余见 flat/stage.js 的 createFlat。say(一句话) = 化不成时说为什么
import { L } from '../questI18n';

/** 人在系统里关掉了动画:过场只淡入淡出 */
export const calmMotion = ()=>!!(typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
// 菜单上的三颗:化成哪一种
export const flatItems = (flat)=>[['astro', '占星盘', 'Western wheel'], ['guolao', '七政四余', 'Qi Zheng Si Yu'], ['india', '印度盘', 'Indian chart']].map(([k, zh, en])=>({ id: `flat:${k}`, label: L(zh, en), active: !!flat && flat.on && flat.kind === k }));
export const isFlatId = (id)=>`${id}`.startsWith('flat:');
/** 菜单上点了一颗(flat:open = 上回看的那一种,头一回是占星盘) */
export const flatAct = (flat, id)=>{ if(!flat){ return; } const k = id.slice(5); if(k === 'back'){ flat.back(); }else{ flat.open(k === 'open' ? flat.kind || 'astro' : k); } };

// 菜单上要用天空的那些:盘还开着就先放回天空再办 —— 不然模型叠在盘上,量角度、描星宿收不到捏,找星转的是盘后头暗着的天
const SKY_BOUND = /^(view:(?!reset$)|orrery:(?!off$)|deep:|era:|find:|event:|ball:(find|measure|look|view|level|centre)(:|$)|local:(trace|measure|help|turn:(left|right))$|(tour|find-top|find-path|find-zoom|event-place)$)/;

const OFF = Object.freeze({ phase: 'off', kind: null, t: 0, width: 0, textures: 0, bodies: [], bar: [] });

export function createFlatDoor({ head, look, say = ()=>{}, before = ()=>{}, load = ()=>import(/* webpackChunkName: "quest-xr-flat" */ './flat/stage'), ...rest }){
	let stage = null, loading = null, gone = false, asked = null, warming = false;
	const get = ()=>{
		if(!loading){
			loading = load().then((m)=>{ if(gone){ return null; } stage = m.createFlat({ ...rest, say }); stage.step({ head: head(), look: look() }); return stage; }, (e)=>{ loading = null; throw e; });
		}
		return loading;
	};
	const run = (kind)=>{ if(!stage.on){ before(); } const why = stage.open(kind); if(why){ say(why); } };
	return {
		get on(){ return !!stage && stage.on; },
		get landed(){ return !!stage && stage.landed; },
		get kind(){ return stage ? stage.kind : null; },
		get stage(){ return stage; },
		// 菜单首页开着时悄悄备好:代码、画法、着色器。隔半秒再动手,别与菜单头一回画挤在一起
		warm(){
			if(warming || gone){ return; }
			warming = true;
			setTimeout(()=>{ if(!gone){ get().then((s)=>(s ? s.warm() : null)).catch(()=>{ warming = false; /* 没取到:点的时候再取 */ }); } }, 500);
		},
		open(kind){
			if(stage){ run(kind); return; }
			const first = asked === null;
			asked = kind;
			if(!first){ return; }
			get().then((s)=>{ const k = asked; asked = null; if(s){ run(k); } }).catch((e)=>{ asked = null; console.error('[沉浸] 平面盘', e); say(L('平面盘没取到,请再点一次', 'The flat chart did not load. Please try again')); });
		},
		back(){ if(stage){ stage.back(); } },
		/** 菜单上点了 id:要先放回天空的,放完再办(go),返回 true */
		yields(id, go){ const { source } = rest; if(!stage || !stage.on || !(SKY_BOUND.test(id) || (source && source.needsSky && source.needsSky(id)))){ return false; } stage.back(go); return true; },
		note(text, s){ if(stage){ stage.note(text, s); } },
		get covers(){ return !!stage && stage.covers; },
		skip: ()=>!!stage && stage.skip(),
		press: (uv)=>(stage ? stage.press(uv) : null),
		hoverBar: (uv)=>!!stage && stage.hoverBar(uv),
		get bar(){ return stage ? stage.bar : null; },
		zoom(k){ if(stage){ stage.zoom(k); } },
		spot: (ray)=>(stage ? stage.spot(ray) : null),
		board: ()=>(stage ? stage.board() : null),
		recenter(){ if(stage){ stage.recenter(); } },
		step(o){ if(stage){ stage.step(o); } },
		// 套在模块的「指向与查看」外面。取来以前就是原来那个
		wrap(a){
			if(!a){ return a; }
			let mine = null;
			const now = ()=>{ if(!stage){ return a; } if(!mine){ mine = stage.wrap(a); } return mine; }, out = {};
			// 引擎会把它拆开重拼一份,所以每一项都是「叫到时再问是谁的」
			[...new Set([...Object.keys(a), 'act', 'hover', 'select'])].forEach((k)=>{
				if(typeof a[k] === 'function' || a[k] === undefined){ out[k] = (...args)=>{ const n = now(); return typeof n[k] === 'function' ? n[k](...args) : undefined; }; }
				else { Object.defineProperty(out, k, { enumerable: true, configurable: true, get: ()=>a[k] }); }
			});
			return out;
		},
		pointOf: (id)=>(stage ? stage.pointOf(id) : null),
		barPoint: (id)=>(stage ? stage.barPoint(id) : null),
		probe: ()=>(stage ? stage.probe() : OFF),
		dispose(){ gone = true; if(stage){ stage.dispose(); stage = null; } },
	};
}
