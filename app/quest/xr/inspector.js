// 「指向 → 名牌 → 点开信息卡 → 锁定到视野中央」的状态机(与引擎无关;三个模块共用)。
//
// 模块交进来一个 adapter:
//   pick(ray)         → target | null    ray = { origin:{x,y,z}, direction:{x,y,z} }(世界坐标)
//                        target = { key, ... }(key 唯一认这个对象;其余字段模块自用)
//   label(target, from) → { title, kicker }(名牌上写的;要便宜,每次换悬停对象调一次);from = 开着信息卡的那一个(没有 / 就是它自己 = null)
//   detail(target)    → { kicker, title, subtitle, rows: [[标签, 值]], list?: { title, items: [{ id, text, active }] } }
//   position(target)  → 此刻的世界坐标 {x,y,z} | null(播放时会动;准星、信息卡、锁定都跟它)
//   emptyPick?(ray)   → target | null    点空处时给个「这片天区」之类的读数对象(天文馆);没有就收起信息卡
//   hover?(target)    → 模块那边的悬停提亮(主限法天球的点放大)
//   select?(target)   → 模块那边的选中(天文馆选中天体;null = 取消)
//   act?(id, target)  → 信息卡列表项被点(主限法:播放那一条应期)
//   slide?(0–1, 'start' | 'move' | 'end' | 'cancel', target) → 在信息卡的高度曲线上捏住左右拖(天文馆:拨到那一刻;卡片给了 curve.drag 才有)
//   hands?()          → 此刻是不是空手(名牌、卡片上的操作说明按手势还是按手柄写;引擎给)
//   figure?(target)   → 摘到手上时长什么样(three:天上那一件 Object3D;天文馆:{ mesh } 或 { color, mag });引擎自己用
//
// 引擎每帧:aim(target) 报当前指着谁;扳机:trigger(target, ray);握把:grip();信息卡上的按钮:cardHoverAt / cardClick
import { L } from '../questI18n';
import { layoutCard, hitCard, holoSignature, cardPhoto, CARD_CURVE, CARD_W } from './holo';

export const DOUBLE_SECONDS = 0.45;   // 同一个对象两下扳机算「双击」(锁定 / 解锁)
export const PRESS_SECONDS = 0.16;
export const CARD_PAINT_S = 0.055;         // 在曲线上拖:时刻照样每帧拨,卡片一秒只重画十八次
export const CARD_REFRESH_SECONDS = 0.4;   // 信息卡内容(随时间变的读数)多久比一次指纹

const keyOf = (t)=>(t ? t.key : null);

export function createInspector(adapter, { clock } = {}){
	const a = adapter || {};
	const now = clock || (()=>(typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000);
	let hover = null;
	let selected = null;
	let locked = false;
	let lastClick = { key: null, t: -1e9 };
	let card = null;          // 当前信息卡内容(已带按钮文字)
	let layout = null;
	let sig = null;
	let cardHover = null;
	let pressed = null;
	let pressedLeft = 0;
	let refreshLeft = 0;
	let tag = null;
	let listPage = null;      // 信息卡名单看第几页(null = 正在播的那条所在页;换了选中重来)
	let held = false;         // 选中的这颗正摘在手上(卡片上出「放回天上」)
	const dirty = { tag: false, card: false, reticle: true };
	let sliding = null;       // 正在曲线上拖:0–1
	let paintLeft = 0;        // 拖着:离下一次准重画还有几秒
	let owed = false;         // 有一次重画欠着
	const bare = ()=>!!(a.hands && a.hands());

	const compose = ()=>{
		if(!selected){
			return null;
		}
		let d = null;
		try{
			d = a.detail ? a.detail(selected) : null;
		}catch(e){
			d = null;
		}
		const base = d || { title: selected.key, rows: [] };
		return {
			...base,
			list: base.list ? { ...base.list, page: listPage } : base.list,
			locked,
			held,
			lockable: selected.lockable !== false,
			actions: { lock: L('锁定到视野中央', 'Lock to center'), unlock: L('解除锁定', 'Unlock'), ret: bare() ? L('放回天上(或往外一抛)', 'Put it back (or toss it out)') : L('放回天上(或再按握把键)', 'Put it back (or press Grip again)') },
			footer: base.footer !== undefined ? base.footer : bare() ? L('捏住往回拽:摘到手上  ·  连捏两下:锁定 / 解锁', 'Pinch and pull: hold it  ·  Double-pinch: lock / unlock') : L('握把键:摘到手上 / 放回  ·  扳机连按两下:锁定 / 解锁  ·  B / Y:菜单', 'Grip: hold / put back  ·  Double-trigger: lock  ·  B / Y: menu'),
		};
	};

	const refresh = (force)=>{
		const next = compose();
		const nsig = holoSignature(next);
		if(force || nsig !== sig){
			sig = nsig;
			card = next;
			layout = next ? layoutCard(next) : null;
			if(next && next.photo && next.photo.url){ cardPhoto(next.photo.url, ()=>{ if(card && card.photo && card.photo.url === next.photo.url){ dirty.card = true; } }); }
			if(layout && layout.list){ listPage = layout.list.page; }   // 记住落在哪页:之后内容刷新不跳页
			if(layout && next && next.lockable === false){
				layout.buttons = layout.buttons.filter((b)=>b.id !== 'card:lock');
			}
			dirty.card = true;
		}
	};

	const setHover = (t)=>{
		if(keyOf(t) === keyOf(hover)){
			hover = t || null;   // 同一个对象:拿最新的(位置等)
			return false;
		}
		hover = t || null;
		if(a.hover){
			try{ a.hover(hover); }catch(e){ /* 模块提亮失败不影响指向 */ }
		}
		tag = null;
		if(hover){
			try{
				tag = a.label ? a.label(hover, selected && keyOf(selected) !== keyOf(hover) ? selected : null) : { title: hover.key };
			}catch(e){
				tag = { title: hover.key };
			}
			tag = { ...tag, hint: tag.plain ? (bare() ? L('一捏:详情', 'Pinch: details') : L('扳机:详情', 'Trigger: details')) : tag.marks ? (bare() ? L('一捏:记下这一点', 'Pinch: mark this point') : L('扳机:记下这一点', 'Trigger: mark this point')) : bare() ? L('一捏:详情  ·  捏住往回拽:摘下来', 'Pinch: details  ·  Pull: hold it') : L('扳机:详情  ·  握把键:摘下来', 'Trigger: details  ·  Grip: hold it') };
		}
		dirty.tag = true;
		return true;
	};

	const select = (t)=>{
		const changed = keyOf(t) !== keyOf(selected);
		selected = t || null;
		if(changed){
			locked = false;
			cardHover = null;
			listPage = null;
			held = false;
		}
		if(a.select){
			try{ a.select(selected); }catch(e){ /* 模块那边的选中只是附带 */ }
		}
		dirty.reticle = true;
		refresh(true);
	};

	const ins = {
		get hover(){ return hover; },
		get selected(){ return selected; },
		get locked(){ return locked; },
		get card(){ return card; },
		get layout(){ return layout; },
		get tag(){ return tag; },
		get cardHover(){ return cardHover; },
		get pressed(){ return pressed; },
		dirty,
		// 本帧指着谁(null = 谁也没指着);返回是否换了对象
		aim(target){
			return setHover(target);
		},
		// 扳机在天空里按下(没落在面板 / 卡片上)。target = 此刻指着的对象(可能为空);返回做了什么
		trigger(target, ray, sure = false){      // sure = 捏下那一刻已经认定是第二下(见 twice)
			const t = now();
			let tg = target || null;
			if(!tg && a.emptyPick && ray){
				try{ tg = a.emptyPick(ray); }catch(e){ tg = null; }
			}
			const k = keyOf(tg);
			const double = !!(k && (sure || (lastClick.key === k && t - lastClick.t <= DOUBLE_SECONDS)));
			lastClick = { key: k, t };
			if(double && selected && keyOf(selected) === k){
				lastClick = { key: null, t: -1e9 };   // 三连按不算两次双击
				return ins.toggleLock();
			}
			if(!tg){
				if(selected){
					ins.close();
					return 'close';
				}
				return 'none';
			}
			if(keyOf(selected) === k){
				return 'same';
			}
			select(tg);
			return 'select';
		},
		/** 这会儿按在它上面算不算「连按两下」 */
		twice(target){ const k = keyOf(target); return !!(k && lastClick.key === k && now() - lastClick.t <= DOUBLE_SECONDS && selected && keyOf(selected) === k); },
		// 直接选中并打开信息卡(摘星时用;已选中的不动、不切锁定)
		show(target){
			if(!target){
				return 'none';
			}
			if(keyOf(selected) === keyOf(target)){
				return 'same';
			}
			select(target);
			return 'select';
		},
		// 握把(没指着星时):有选中的就锁 / 解锁;没有选中但指着一个,就选中并锁定
		grip(){
			if(selected){
				return ins.toggleLock();
			}
			if(hover){
				select(hover);
				return ins.toggleLock();
			}
			return 'none';
		},
		toggleLock(){
			if(!selected || selected.lockable === false){
				return 'none';
			}
			locked = !locked;
			dirty.reticle = true;
			refresh(true);
			return locked ? 'lock' : 'unlock';
		},
		// 选中的这颗摘在手上没有(引擎在摘下 / 放回时报):卡片上「放回天上」按钮跟着出 / 收
		setHeld(on){
			const v = !!on && !!selected;
			if(v !== held){
				held = v;
				refresh(true);
			}
		},
		get held(){ return held; },
		unlock(){
			if(locked){
				locked = false;
				dirty.reticle = true;
				refresh(true);
				return true;
			}
			return false;
		},
		close(){
			if(selected){
				select(null);
			}
		},
		// 信息卡上的悬停(uv = 板上贴图坐标;null = 没指着卡片);返回是否换了按钮
		cardHoverAt(uv){
			const b = layout && uv ? hitCard(layout, uv.u, uv.v) : null;
			const id = b ? b.id : null;
			if(id !== cardHover){
				cardHover = id;
				dirty.card = true;
				return true;
			}
			return false;
		},
		// 捏在高度曲线上:从按下起就归它,松手不再当点选。claim() = 认准了要拖、还没起头时叫一声(另一只手正拖着太阳:先放开,时刻才空得出来)
		slideStart(uv, claim = null){
			const b = layout && uv && a.slide ? hitCard(layout, uv.u, uv.v) : null;
			if(!b || b.id !== CARD_CURVE){ return false; }
			if(claim){ claim(); }
			pressed = b.id; pressedLeft = Infinity;
			sliding = NaN;
			ins.slideMove(uv, 'start');
			return true;
		},
		slideMove(uv, phase = 'move'){
			const b = sliding !== null && layout && uv ? layout.buttons.find((x)=>x.id === CARD_CURVE) : null;
			if(!b){ return; }
			const v = Math.max(0, Math.min(1, (uv.u * CARD_W - b.x) / b.w));
			if(Math.abs(v - sliding) < 0.001){ return; }
			sliding = v;
			ins.slideTell(phase);
		},
		slideTell(phase){
			try{ a.slide(sliding, phase, selected); }catch(e){ /* 模块执行失败不影响卡片 */ }
			owed = phase === 'move' && paintLeft > 0;
			if(owed){ return; }
			paintLeft = CARD_PAINT_S;
			refresh(phase !== 'move');      // 拖着的时候只有内容变了才重画
		},
		slideEnd(lost = false){
			if(sliding === null){ return; }
			ins.slideTell(lost ? 'cancel' : 'end');
			sliding = null; pressed = null; owed = false;
			dirty.card = true;
		},
		get sliding(){ return sliding !== null; },
		// 信息卡上的点选;返回点中的按钮 id(没点中 = null)
		cardClick(uv){
			const b = layout && uv ? hitCard(layout, uv.u, uv.v) : null;
			if(!b || b.id === CARD_CURVE){
				return null;
			}
			pressed = b.id;
			pressedLeft = PRESS_SECONDS;
			if(b.id === 'card:close'){
				ins.close();
			}else if(b.id === 'card:lock'){
				ins.toggleLock();
			}else if(b.id === 'card:page:prev' || b.id === 'card:page:next'){
				const pg = layout.list ? layout.list.page : 0;
				listPage = Math.max(0, Math.min((layout.list ? layout.list.pages : 1) - 1, pg + (b.id === 'card:page:next' ? 1 : -1)));
				refresh(true);
			}else if(b.id.startsWith('card:item:') && a.act){
				try{ a.act(b.id.slice('card:item:'.length), selected); }catch(e){ /* 模块执行失败不影响卡片 */ }
				refresh(true);
			}
			dirty.card = true;
			return b.id;
		},
		// 此刻选中对象的世界坐标
		selectedPosition(){
			if(!selected || !a.position){
				return null;
			}
			try{
				return a.position(selected);
			}catch(e){
				return null;
			}
		},
		hoverPosition(){
			if(!hover || !a.position){
				return null;
			}
			try{
				return a.position(hover);
			}catch(e){
				return null;
			}
		},
		// 每帧推进;dt 秒
		tick(dt){
			if(paintLeft > 0){ paintLeft -= dt; }
			if(owed && paintLeft <= 0){ owed = false; paintLeft = CARD_PAINT_S; refresh(false); }
			if(pressed && (pressedLeft -= dt) <= 0){
				pressed = null;
				dirty.card = true;
			}
			if(selected && (refreshLeft -= dt) <= 0){
				refreshLeft = CARD_REFRESH_SECONDS;
				refresh(false);
			}
		},
		// 换了语言:名牌与卡片按新语言重拼
		relabel(){
			const h = hover;
			hover = null;
			setHover(h);
			refresh(true);
		},
		dispose(){
			if(a.hover && hover){
				try{ a.hover(null); }catch(e){ /* 已卸载 */ }
			}
			hover = null;
			selected = null;
		},
	};
	return ins;
}
