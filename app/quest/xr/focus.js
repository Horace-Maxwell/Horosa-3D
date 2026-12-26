// 系统菜单 / 系统提示盖上来时(会话还在、但不是 visible):藏手、藏射线,会自己走的停下;收掉以后原样接着走。
// 商店必过两条:VRC.Quest.Input.4(失去焦点时照常画、藏手、不收输入)、VRC.Quest.Functional.2(系统要求时暂停)。
// 输入在各手势模块里已按 sessionVisible 拦下;这里管「看得见的」与「在动的」。
import { sessionVisible } from './xrSupport';

export function watchFocus(session, { onAway = null, onBack = null } = {}){
	const has = !!session && typeof session.addEventListener === 'function' && typeof session.removeEventListener === 'function';
	let away = false;
	const look = ()=>{
		const now = !sessionVisible(session);
		if(now === away){ return; }
		away = now;
		const fn = now ? onAway : onBack;
		if(typeof fn === 'function'){ try{ fn(); }catch(e){ /* 停不下来就照旧画,不影响会话 */ } }
	};
	if(has){ session.addEventListener('visibilitychange', look); }
	return {
		get away(){ return away; },
		look,      // 每帧也看一眼:有的浏览器改了状态不报事件
		// 盖着的时候会话就结束了:停住的照样放开(回到平面画面接着走)
		dispose(){
			if(has){ session.removeEventListener('visibilitychange', look); }
			if(away){ away = false; if(typeof onBack === 'function'){ try{ onBack(); }catch(e){ /* 正在收尾 */ } } }
		},
	};
}
