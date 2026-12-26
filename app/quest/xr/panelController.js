// 「菜单」面板的开合 / 悬停 / 点选 / 换页逻辑(与引擎无关)。
//   app:应用给的 { getState(tab): 面板状态(tab = 正开着哪一页), act(id): 执行, fresh?(): 回首页了,开着的小页都收起 }(时间、命盘、模块、各模块自己的显示项)
//   local:沉浸会话自己管的 { view(): 视角按钮, toggles(): 本地开关, lens(): 放大镜大小, labels(): 名牌大小(天文馆), space?(): 「宇宙」页, session?(): 当前会话(「看见房间」那一行看它能不能透视), owns(id), act(id), exit(),
//   两边都可以有 typing?():敲过字还没办(收起再久也不回首页)
//     pages?(tab, 应用给的那份状态): 模块自己的几页 { find, events, places, read, style, run, over … },shown?(tab, 再打开): 换到了某一页(再打开 = 收起一会儿又打开,还是那一页),fresh?(): 同 app 那边的,
//     slide?(id, 0–1, 'start' | 'move' | 'end' | 'cancel'): 拖杆 / 时间带(owns 认的归它,其余给 app.slide);end = 松手定下,cancel = 没松手就丢了 }
// 当前页由这里记着,点页签只换页、不交给应用。
//   按钮带 to:先换到那一页、叫模块备着,再办它自己的事(反过来的话,换页时模块会把刚打开的小页收掉)。
//   左上角的「返回」:小页自己收起来以后,若是从别的页点进来的,回到那一页;小页里头再退一层(时区回到日期)还留在里头。
import { GRAB_ID, layoutPanel, hitPanel, onGrabBar, trackValue, panelSignature, panelPage, pagesOf, isLook, isPushed, EXIT_ARM_SECONDS } from './xrPanel';
import { isRunning, summaryOf } from './homePage';
import { WIPE_ID } from './aboutPage';
import { isErased, whenErased } from '../eraseAll';
import { L, LANGS, getLang, setLang } from '../questI18n';
import { roomAct, roomItems, roomWanted, canSeeRoom } from './roomView';

export const PRESS_SECONDS = 0.16;
export const STAY_SECONDS = 60;          // 收起以后这么久之内再打开,还在原来那一页;更久就回首页
export const SLIDE_PAINT_S = 0.055;      // 拖着的时候值照样每帧交给模块,板子一秒只重画十八次:整张重排、重画再传给显卡,每帧来一遍赶不上头显的帧

// 「看见房间」一行:怎么看是几选一,「下次打开也用」是开关(写法不跟着开关变,免得看不出按下去会怎样)
const roomRow = (session)=>roomItems(session).map((it)=>(it.id === 'room:ask' ? { id: it.id, kind: 'toggle', on: roomWanted(), label: canSeeRoom(session) ? L('下次打开也用', 'Keep next time') : L('下次打开时看见房间', 'Show room next time') } : it));

export function createPanelController({ app, local = {} }){
	let open = false;
	let hover = null;      // 'handle' 或面板按钮 id
	let layout = null;
	let sig = null;
	let state = null;
	let held = null;       // 正按着的按钮 id:一按下就亮(会话那边随即就叫 click)
	let pressed = null;    // 刚点中的按钮 id:亮一下(约 0.16 秒)再恢复,点了有回应
	let pressedLeft = 0;
	let exitArmedLeft = 0; // 「退出沉浸」点了第一下后的待确认倒计时(秒);0 = 未待确认
	let tab = 'home';      // 当前页
	let look = '';         // 「显示」上回看的是哪一小页
	let from = null;       // 从哪一页点进来的:{ page, small(进来就开着一张小页), door(点的是哪一颗) }
	let shutFor = Infinity;      // 收起多久了(秒);还没打开过 = 很久
	const dirty = { panel: true, handle: true };
	let sliding = null;    // 正拖着的那根杆:{ id, value }
	let paintLeft = 0;     // 拖着:离下一次准重画还有几秒
	let owed = false;      // 有一次重画欠着
	let notice = '', noticeLeft = 0;      // 最上面那一行暂时写着的一句(见 ctl.tell)
	// 应用要能从面板外结束沉浸(面板里点「换模块」:先退出当前会话、换好再进)
	if(app && typeof app.bindExit === 'function' && local.exit){
		app.bindExit(local.exit);
	}
	if(app && typeof app.bindRefresh === 'function'){ app.bindRefresh(()=>{ if(open){ ctl.refresh(); } }); }

	const compose = (at = tab)=>{
		const base = (app && app.getState && app.getState(at)) || {};
		const localToggles = local.toggles ? local.toggles() : [];
		const out = {
			...base,
			toggles: [...(base.toggles || []), ...localToggles],
			view: local.view ? local.view() : (base.view || []),
			lens: local.lens ? local.lens() : (base.lens || []),
			labels: local.labels ? local.labels() : (base.labels || []),
			space: local.space ? local.space() : null,
			room: local.session ? roomRow(local.session()) : [],
			...(local.pages ? local.pages(at, base) : {}),
			tab: at, look,
			// 语言一行:三个模块都有(换了之后整个头显版的字跟着换)
			langs: LANGS.map((l)=>({ id: `lang:${l.id}`, label: l.label, active: getLang() === l.id })),
			exitArmed: exitArmedLeft > 0,
			help: !!local.help,
		};
		if(out.module){ out.summary = summaryOf(out); }
		if(notice){ out.notice = notice; }
		return out;
	};
	const show = (key)=>{ tab = key; if(isLook(key)){ look = key; } if(local.shown){ local.shown(key); } };
	// 点了页签 / 「显示」的小页 / 进一张卡片页
	const goTab = (key)=>{
		const next = key === 'look' ? panelPage(compose('look')).key : key;
		from = isPushed(state, next) && next !== tab ? { page: tab, small: false } : (isPushed(state, next) ? from : null);
		show(next);
	};
	// 回首页 = 从头来:开着的小页(关于、存过的命盘、细调里的颜色、键盘……)也都收起来,不然点到那一页还停在里头,连「退出」都看不见
	const afresh = ()=>{ tab = 'home'; from = null; [app, local].forEach((x)=>{ if(x && x.fresh){ x.fresh(); } }); };
	const drafted = ()=>!!((compose().chart || {}).draft);      // 命盘改到一半、还没起
	const typing = ()=>[app, local].some((x)=>!!(x && x.typing && x.typing()));      // 名字、日期敲过、还没办(找星敲的几个字母不算:那是随手的)
	const run = (id)=>{
		if(id.startsWith('lang:')){
			setLang(id.slice('lang:'.length));   // 订阅了语言变化的各处(面板 / 名牌 / 信息卡 / 平面画面)自己重画
		}else if(id.startsWith('room:')){
			roomAct(id);
		}else if(local.owns && local.owns(id)){
			local.act(id);
		}else if(app && app.act){
			app.act(id);
		}
	};
	const smallOpen = ()=>{ const { back } = panelPage(compose()); return !!back && back.id !== 'back'; };

	const deliver = (phase)=>{
		const { id, value } = sliding, to = local.owns && local.owns(id) ? local.slide : (app && app.slide);
		if(to){ to(id, value, phase); }
		if(phase !== 'move'){ paintLeft = 0; }
		sig = null;
		ctl.refresh();
	};
	const ctl = {
		get open(){ return open; },
		get hover(){ return hover; },
		get layout(){ return layout; },
		get state(){ return state; },
		get pressed(){ return held || pressed; },
		get tab(){ return layout ? layout.tab : tab; },
		// 时间正走着:面板一秒至多重画两回(会话那边隔几帧来比一次)
		get running(){ return isRunning(state); },
		dirty,
		// 每帧推进按下反馈;dt 秒
		tick(dt){
			if(!open && shutFor < STAY_SECONDS){ shutFor += dt; }
			if(noticeLeft > 0 && (noticeLeft -= dt) <= 0){ notice = ''; ctl.refresh(); }
			if(paintLeft > 0){ paintLeft -= dt; }
			if(owed && paintLeft <= 0){ ctl.refresh(); }
			if(pressed && (pressedLeft -= dt) <= 0){
				pressed = null;
				dirty.panel = true;
				// 按下亮完再读一次状态:应用那边可能是异步改的(组件 setState),点完当拍读到的还是旧值,
				// 不在这里补一次的话,开关要等下一轮定时比对才亮 / 灭
				ctl.refresh();
			}
			if(exitArmedLeft > 0 && (exitArmedLeft -= dt) <= 0){
				exitArmedLeft = 0;
				ctl.refresh();   // 「再点退出」到时没再点:变回「退出沉浸」
			}
		},
		// 出了岔子:菜单最上面那一行写几秒(提示板在菜单开着时不出)
		tell(text, seconds){ notice = text || ''; noticeLeft = notice ? seconds : 0; ctl.refresh(); },
		// 版面变了才重画;返回是否要重画面板
		refresh(){
			owed = !!sliding && paintLeft > 0;
			if(owed){ return dirty.panel; }
			if(sliding){ paintLeft = SLIDE_PAINT_S; }
			state = compose();
			const next = layoutPanel(state), nsig = panelSignature(next);
			if(nsig !== sig){
				sig = nsig;
				layout = next;
				dirty.panel = true;
			}
			return dirty.panel;
		},
		// keep = 不管收起多久都回原来那一页(手里的星放回去了、板自己摆回来)
		setOpen(v, keep = false){
			const nv = !!v;
			if(nv !== open){
				open = nv;
				dirty.handle = true;
				held = null;
				if(!open){
					if(hover !== 'handle'){ hover = null; }
					exitArmedLeft = 0; shutFor = 0;
				}else{
					// 正录着生日(真敲过了)就留在那一页,不然人会以为没了
					const old = !keep && shutFor >= STAY_SECONDS && !(tab === 'chart' && drafted()) && !typing();
					if(old){ afresh(); }
					if(local.shown){ local.shown(tab, !old); }      // 重新打开就在这一页上:同点了这一页,先备着
					sig = null;
					ctl.refresh();
				}
			}
			return open;
		},
		toggle(){
			return ctl.setOpen(!open);
		},
		// target:'panel' | 'handle' | null;uv 为板上的贴图坐标
		hoverAt(target, uv){
			let next = null;
			if(sliding){
				next = sliding.id;      // 拖着的时候射线扫过别的按钮不算
			}else if(target === 'handle'){
				next = 'handle';
			}else if(target === 'panel' && open && layout && uv){
				const b = hitPanel(layout, uv.u, uv.v);
				next = b ? b.id : (onGrabBar(uv.u, uv.v) ? GRAB_ID : null);
			}
			if(next !== hover){
				const was = hover;
				hover = next;
				if(was === 'handle' || next === 'handle'){
					dirty.handle = true;
				}
				// 只有面板上的按钮换了悬停才重画面板(射线在把手与天空之间进出不必重画)
				const onPanel = (h)=>h && h !== 'handle';
				if(open && (onPanel(was) || onPanel(next))){
					dirty.panel = true;
				}
			}
			return hover;
		},
		// 捏下 / 扣下的那一刻:落在按钮上就先亮起来(空手的松手要等指尖分开才算,不先亮人会以为没点着),事情等松手再办。返回按在哪一颗上(null = 没按着),松手时连着它交给 click
		pressDown(uv){
			const b = open && layout && uv ? hitPanel(layout, uv.u, uv.v) : null, id = b && b.kind !== 'track' ? b.id : null;
			if(id !== held){ held = id; dirty.panel = true; }
			return id;
		},
		/** 射线落在板的空白处(不挨着哪颗按钮):抓得动 */
		blank: (uv)=>!!(open && layout && uv && !hitPanel(layout, uv.u, uv.v)),
		/** 板正被抓着挪:底下的横条亮着 */
		grab(on){ const id = on ? GRAB_ID : null; if((held === GRAB_ID) !== !!on){ held = id; dirty.panel = true; } },
		// 没成点选(被打断、手丢了、手滑开了):灭掉,什么也不办
		pressCancel(id = held){ if(held && held === id){ held = null; dirty.panel = true; } },
		// 捏在拖杆上:从按下起就归它,松手不再当点选。返回是不是落在杆上。claim() 同信息卡那边(见 inspector)
		slideStart(uv, claim = null){
			const b = open && layout && uv ? hitPanel(layout, uv.u, uv.v) : null;
			if(!b || b.kind !== 'track'){ return false; }
			if(claim){ claim(); }
			if(sliding){ ctl.slideEnd(true); }
			sliding = { id: b.id, value: trackValue(b, uv.u) };
			deliver('start');
			return true;
		},
		// 手拖到了哪儿(射线出了板就不来叫,停在最后那一处)
		slideMove(uv){
			const b = sliding && layout && uv ? layout.buttons.find((x)=>x.id === sliding.id) : null;
			const v = b && b.kind === 'track' ? trackValue(b, uv.u) : null;
			if(v === null || Math.abs(v - sliding.value) < 0.0015){ return; }
			sliding.value = v;
			deliver('move');
		},
		slideEnd(lost = false){
			if(!sliding){ return; }
			deliver(lost ? 'cancel' : 'end');
			sliding = null;
		},
		get sliding(){ return sliding ? sliding.id : null; },
		// 点选;返回点中的 id(没点中 = null)。on = 按下时亮着的那一颗:捏着的工夫板上重排过(数据到了),也还是点它
		click(target, uv, on = null){
			held = null;
			if(target === 'handle'){
				ctl.toggle();
				return 'handle';
			}
			if(target !== 'panel' || !open || !layout || !uv){
				return null;
			}
			const b = on ? layout.buttons.find((x)=>x.id === on && !x.off) : hitPanel(layout, uv.u, uv.v);
			if(!b || b.kind === 'track'){
				dirty.panel = true;
				return null;
			}
			const id = b.id;
			pressed = id;
			pressedLeft = PRESS_SECONDS;
			if(id === 'close'){
				ctl.setOpen(false);
			}else if(id === 'exit'){
				// 点两下才退出:第一下变成「再点退出」,几秒内再点一下才真的退出
				if(exitArmedLeft > 0){
					exitArmedLeft = 0;
					if(local.exit){ local.exit(); }
				}else{
					exitArmedLeft = EXIT_ARM_SECONDS;
				}
			}else if(id === WIPE_ID){
				run(id);
				if(isErased() && local.exit){ whenErased().then(()=>local.exit()); }      // 资料清掉了,眼前这些还是清掉以前的:退出去,下次打开就是全新的
			}else if(id === 'back'){
				const to = from ? from.page : 'home';
				from = null;
				show(to);
			}else if(id.startsWith('tab:')){
				goTab(id.slice('tab:'.length));
			}else if(b.to){
				const was = tab;
				if(b.to !== tab){ show(b.to); }
				run(id);
				from = open && smallOpen() ? { page: was, small: true, door: id } : (isPushed(state, tab) && was !== tab ? { page: was, small: false } : from);
			}else{
				run(id);
				if(open && from && from.small && !smallOpen()){
					// 时刻、地点改过了还没起盘:「返回」停在「命盘」页上,「起盘」亮着等人点 —— 退回来的地方去,人会以为已经换过去了
					const to = from.page, due = b.kind === 'back' && tab === 'chart' && from.door !== 'chart:saved' && drafted();
					from = isPushed(state, tab) ? { page: to, small: false } : null;
					if(b.kind === 'back' && to !== tab && !due){ from = null; show(to); }
				}
			}
			if(b.shut){ ctl.setOpen(false); }
			sig = null;   // 点完立刻按新状态重画(按钮的亮灭)
			ctl.refresh();
			return id;
		},
		// 要点到某一颗,下一步该点哪一颗(模拟头显与测试用):就在这一页上 = 它自己;哪一页都没有 = null
		route(id){
			if(!layout){ return null; }
			const has = (lay, x)=>lay.buttons.some((b)=>b.id === x && !b.off), here = layout;
			if(has(here, id)){ return id; }
			if(here.back){ return here.back; }
			const page = pagesOf(state).find((k)=>k !== here.tab && has(layoutPanel(compose(k)), id));
			compose();      // 刚才各页都问了一遍:模块记着的「正开着哪一页」摆回来
			if(!page){ return null; }
			const direct = has(here, `tab:${page}`) ? `tab:${page}` : null;
			if(direct){ return direct; }
			if(isLook(page)){ return 'tab:look'; }
			const door = pagesOf(state).find((k)=>!isPushed(state, k) && k !== here.tab && has(layoutPanel(compose(k)), `tab:${page}`));
			compose();
			return door ? (has(here, `tab:${door}`) ? `tab:${door}` : 'tab:look') : null;
		},
	};
	return ctl;
}
