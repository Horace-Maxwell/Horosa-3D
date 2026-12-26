// 播放的记性:拇指点一下(或面板上的播放)停、再点一下按上次的快慢接着播;系统菜单盖上来、面前开着平面盘时停住,都收掉以后按原来的接着播。
import { playToggle } from './microGestures';

export function createPlayMemory(rig){
	let last = 0;            // 上次在播的那一档
	let held = 0;            // 替人停住的那一档
	const holds = new Set();      // 谁让停的:系统菜单、平面盘。都放开了才接着播
	let calm = false;        // 停住以后:再看见它在走 = 人自己按的,那一档不再替人接上
	const now = ()=>{
		const { app } = rig;
		try{ const s = app && typeof app.getState === 'function' && typeof app.act === 'function' ? app.getState() || {} : null; return s ? playToggle(s.play, last, s.speed) : null; }catch(e){ return null; }
	};
	const act = (id)=>{ rig.app.act(id); rig.refresh(); };
	return {
		// 看一眼「播放」那一排:正走着吗、这会儿多快(停着 = 点了会以多快走)。看见哪一档在走就记下 —— 从别处停的(回到此刻、挪时刻),再点也接着原来的快慢
		// speed = 此刻真的多快(见 questXrBridge)
		look(items, speed){
			const p = playToggle(items, last, speed);
			if(!p){ return null; }
			if(p.from){ last = p.from; if(calm && p.from !== 1){ held = 0; } }
			return { on: !!p.from, speed: p.from || p.speed, back: (items || []).some((x)=>x.id === 'play:back' && x.active) };
		},
		tap(){
			const p = now();
			if(!p){ return false; }
			if(p.from){ last = p.from; }
			act(p.id);
			rig.sound(p.speed ? 'play' : 'pause');
			return true;
		},
		// 实时(1 倍)不停:看不出在动,停了反而与此刻错开
		away(who = 'menu'){
			holds.add(who);
			const p = now();
			if(p && p.from && p.from !== 1){ calm = false; held = p.from; act(p.id); }
			calm = true;
		},
		back(who = 'menu'){
			holds.delete(who);
			if(holds.size){ return; }
			const p = now();
			const want = held;
			held = 0; calm = false;
			if(want && p && !p.from){ act(`play:${want}`); }      // 这中间没人动过才接着播
		},
	};
}
