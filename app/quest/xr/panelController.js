// 「调整」面板的开合 / 悬停 / 点选逻辑(与引擎无关;three.js 与 Babylon 两边的沉浸模式共用)。
//   app:应用给的 { getState(): 面板状态, act(id): 执行 }(时间、命盘、模块、各模块自己的显示项)
//   local:引擎这边自己管的 { view(): 视角按钮, toggles(): 本地开关, lens(): 放大镜大小, labels(): 名牌大小(天文馆), space?(): 「宇宙」页, session?(): 当前会话(「房间」那一行看它能不能透视), owns(id), act(id), exit(),
//     pages?(tab): 天文馆自己的几页 { find, events, places },shown?(tab): 换到了某一页 }
// 分页(时间 / 显示 / 视角 / 更多)的当前页由这里记着,点页签只换页、不交给应用
import { layoutPanel, hitPanel, panelSignature, EXIT_ARM_SECONDS } from './xrPanel';
import { LANGS, getLang, setLang } from '../questI18n';
import { roomAct, roomItems } from './roomView';

export const PRESS_SECONDS = 0.16;

export function createPanelController({ app, local = {} }){
	let open = false;
	let hover = null;      // 'handle' 或面板按钮 id
	let layout = null;
	let sig = null;
	let state = null;
	let pressed = null;    // 刚点中的按钮 id:亮一下(约 0.16 秒)再恢复,点了有回应
	let pressedLeft = 0;
	let exitArmedLeft = 0; // 「退出沉浸」点了第一下后的待确认倒计时(秒);0 = 未待确认
	let tab = 'time';      // 当前页;收起再打开仍停在上次那页
	const dirty = { panel: true, handle: true };
	// 应用要能从面板外结束沉浸(面板里点「换模块」:先退出当前会话、换好再进)
	if(app && typeof app.bindExit === 'function' && local.exit){
		app.bindExit(local.exit);
	}

	const compose = ()=>{
		const base = (app && app.getState && app.getState()) || {};
		const localToggles = local.toggles ? local.toggles() : [];
		return {
			...base,
			toggles: [...(base.toggles || []), ...localToggles],
			view: local.view ? local.view() : (base.view || []),
			lens: local.lens ? local.lens() : (base.lens || []),
			labels: local.labels ? local.labels() : (base.labels || []),
			space: local.space ? local.space() : null,
			room: local.session ? roomItems(local.session()) : [],
			...(local.pages ? local.pages(tab) : {}),
			tab,
			// 语言一行:两种引擎、三个模块都有(换了之后整个头显版的字跟着换)
			langs: LANGS.map((l)=>({ id: `lang:${l.id}`, label: l.label, active: getLang() === l.id })),
			exitArmed: exitArmedLeft > 0,
		};
	};

	const ctl = {
		get open(){ return open; },
		get hover(){ return hover; },
		get layout(){ return layout; },
		get state(){ return state; },
		get pressed(){ return pressed; },
		get tab(){ return layout ? layout.tab : tab; },
		dirty,
		// 每帧推进按下反馈;dt 秒
		tick(dt){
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
		// 状态变了才重排重画;返回是否要重画面板
		refresh(){
			const next = compose();
			const nsig = panelSignature(next);
			if(nsig !== sig){
				sig = nsig;
				state = next;
				layout = layoutPanel(next);
				dirty.panel = true;
			}
			return dirty.panel;
		},
		setOpen(v){
			const nv = !!v;
			if(nv !== open){
				open = nv;
				dirty.handle = true;
				if(!open && hover && hover !== 'handle'){
					hover = null;
				}
				if(!open){
					exitArmedLeft = 0;
				}
				if(open){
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
			if(target === 'handle'){
				next = 'handle';
			}else if(target === 'panel' && open && layout && uv){
				const b = hitPanel(layout, uv.u, uv.v);
				next = b ? b.id : null;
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
		// 点选;返回点中的 id(没点中 = null)
		click(target, uv){
			if(target === 'handle'){
				ctl.toggle();
				return 'handle';
			}
			if(target !== 'panel' || !open || !layout || !uv){
				return null;
			}
			const b = hitPanel(layout, uv.u, uv.v);
			if(!b){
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
			}else if(id.startsWith('tab:')){
				tab = id.slice('tab:'.length);
				if(local.shown){ local.shown(tab); }
			}else if(id.startsWith('lang:')){
				setLang(id.slice('lang:'.length));   // 订阅了语言变化的各处(面板 / 名牌 / 信息卡 / 平面画面)自己重画
			}else if(id.startsWith('room:')){
				roomAct(id);
			}else if(local.owns && local.owns(id)){
				local.act(id);
			}else if(app && app.act){
				app.act(id);
			}
			sig = null;   // 点完立刻按新状态重画(按钮的亮灭)
			ctl.refresh();
			return id;
		},
	};
	return ctl;
}
