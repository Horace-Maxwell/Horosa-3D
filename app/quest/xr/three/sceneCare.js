// 模块自己的场景(3D 星盘、主限法天球)原是给一块屏幕、一台相机画的。沉浸期间照看它几样,退出时原样放回:
//   底色与雾 —— 每次重建都会重设:底色盖住房间、雾按平面的远近把几米外的球吃掉;
//   字牌的绘制钩子 —— 按「这台相机」就地改世界矩阵,头显里每只眼各叠一次,两只眼看到的大小不一样;
//   粗线的像素尺寸(见 fatLines)、压在点上的名牌(见 applyLabelSides)、透明平片白白画两遍。
// 东西会被整组重建:平时每隔一阵清点一次,最上面两层换过人就当帧清点,不逐帧走整棵树。
import { fitFatLine, isFatLine } from './fatLines';

// 标点的名牌沿径向往外放:从球外看与点错开,站在球心看(视线与径向重合)却正压在点上,
// 两个都标同一个点的(如主限法天球的「东点」与「东 · 升 ↑」)还叠成一团。站在球心时按名牌自带的
// userData.labelSide({ side:'above'|'below', gap:字高倍数 },见 labelSprite)把它挪到点的上 / 下方。
// 只改 sprite.center(位置不动:模块每帧写位置也互不干扰);touched 记这一轮改过的,
// 换回「捧在面前」(从球外看)或退出时放回 (0.5, 0.5)
export function applyLabelSides(root, inside, touched){
	if(!inside){
		touched.forEach((o)=>{ if(o.center){ o.center.set(0.5, 0.5); } });
		touched.clear();
		return;
	}
	touched.clear();
	if(!root || typeof root.traverse !== 'function'){
		return;
	}
	root.traverse((o)=>{
		const ls = o.isSprite && o.center && o.userData ? o.userData.labelSide : null;
		if(!ls){
			return;
		}
		const gap = Math.max(0, Number(ls.gap) || 0);
		const y = ls.side === 'below' ? 1 + gap : -gap;
		if(o.center.x !== 0.5 || o.center.y !== y){
			o.center.set(0.5, y);
		}
		touched.add(o);
	});
}

const FLAT = /^(Ring|Circle|Plane|Shape)(Buffer)?Geometry$/;
const DOUBLE = 2;          // three 的 DoubleSide
const own = (o, k)=>Object.prototype.hasOwnProperty.call(o, k);

// scene 最上面两层是哪几个:重建、增删都会变。不走整棵树,每帧问也不费
export function sceneStamp(scene){
	const list = (scene && scene.children) || [];
	let h = list.length;
	for(let i = 0; i < list.length; i += 1){
		const c = list[i];
		h = (Math.imul(h, 31) + (c.id || 0)) | 0;
		const sub = c.children || [];
		for(let j = 0; j < sub.length; j += 1){ h = (Math.imul(h, 31) + (sub[j].id || 0)) | 0; }
	}
	return h;
}

// 字牌自己挂的钩子先不让它跑:沉浸期间(live.on)什么都不做,退出后照旧。东西早不在场景里了也一样,不必一一记着放回
function hush(fn, live){
	const quiet = function quiet(...a){ if(!live.on){ fn.apply(this, a); } };
	quiet.was = fn;
	quiet.xr = true;
	return quiet;
}
const HOOKS = ['onBeforeRender', 'onAfterRender'];

// every:平时隔多少帧清点一次。onBackground(底色, 雾) —— 模块刚换了底色(Color / 贴图)
export function createSceneCare(scene, { every = 20, onBackground = null } = {}){
	const live = { on: true };
	const sided = new Set();
	const kept = { background: null, fog: null };
	const lists = { lines: [], fats: [], sprites: [] };
	const signs = { traverse: (fn)=>lists.sprites.forEach(fn) };
	const walks = !!scene && typeof scene.traverse === 'function';
	let stamp = null;
	let left = 0;
	const visit = (o)=>{
		if(o.isSprite){
			lists.sprites.push(o);
			// 专为头显写的钩子带 fn.xr 标记,留着
			for(let i = 0; i < HOOKS.length; i += 1){
				const k = HOOKS[i];
				if(own(o, k) && o[k] && !o[k].xr){ o[k] = hush(o[k], live); }
			}
			return;
		}
		if(isFatLine(o)){
			fitFatLine(o);
			if(!(o.userData && o.userData.questFat)){ lists.fats.push(o); }
			return;
		}
		if(o.isLine){ lists.lines.push(o); return; }
		const m = o.isMesh ? o.material : null;
		if(m && m.transparent && m.side === DOUBLE && m.forceSinglePass === false && o.geometry && FLAT.test(o.geometry.type)){
			m.forceSinglePass = true;       // 平片没有前后可分,画两遍只是费事(平面画面上也一样,不必放回)
		}
	};
	return {
		lists,
		sided,
		// 这一帧要不要清点(平时隔 every 帧;场景换过人立刻)
		due(){
			const s = sceneStamp(scene);
			left -= 1;
			if(left > 0 && s === stamp){ return false; }
			stamp = s;
			left = every;
			return true;
		},
		// 清点一遍;inside = 正站在球心
		scan(inside){
			lists.lines.length = 0; lists.fats.length = 0; lists.sprites.length = 0;
			if(!walks){ return lists; }
			scene.traverse(visit);
			applyLabelSides(signs, inside, sided);
			return lists;
		},
		sides(inside){ applyLabelSides(signs, inside, sided); },
		// 每帧画之前:底色与雾拿下来(记着模块要的,退出放回)
		clear(){
			if(!scene){ return; }
			const b = scene.background;
			const f = scene.fog;
			if(b || f){ kept.fog = f || null; }      // 底色与雾是一起设的:换了底色却没有雾 = 模块不要雾
			if(f){ scene.fog = null; }
			if(b){
				if(kept.background && kept.background !== b && kept.background.isTexture){ kept.background.dispose(); }      // 模块换新的时看不见旧的,不会来放它
				kept.background = b;
				scene.background = null;
				if(onBackground){ onBackground(b, kept.fog); }
			}
		},
		restore(){
			live.on = false;
			applyLabelSides(signs, false, sided);
			if(!scene){ return; }
			if(kept.background && !scene.background){ scene.background = kept.background; }
			if(kept.fog && !scene.fog){ scene.fog = kept.fog; }
			kept.background = null; kept.fog = null;
			if(walks){ scene.traverse((o)=>{ if(o.isSprite){ HOOKS.forEach((k)=>{ if(own(o, k) && o[k] && o[k].was){ o[k] = o[k].was; } }); } }); }
		},
	};
}
