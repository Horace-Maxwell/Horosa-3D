// 天空自己要说的几句话(桌面版写在画面底下那一行,这里借提示那块板):正在取星历、没取到、地面或天光为什么不见了。
// 桌面版上「再试一次」是一颗按钮;头显里先自己再要两回,还不行才说,按钮放在菜单的首页与「时间」页。
import { L } from '../questI18n';
import { LENS_OPEN, lensReach } from './sky/lensReach';

const SLOW_S = 1;           // 取星历多半一眨眼就到:超过这么久才说
const AGAIN_S = 1.5;        // 没取到,隔这么久再要
const RETRY_MAX = 2;
export const RETRY_ID = 'sky-retry';

export const loadingText = ()=>L('正在取这一刻的星空…', 'Loading the sky for this moment…');
export const failedText = ()=>L('没取到这一刻的星空。打开菜单,点「再试一次」', 'The sky for this moment did not load. Open the menu, tap Try again');
export const heldText = ()=>L('星空先按住不动,只看太阳、月亮和行星走', 'The stars are held still so you can watch the Sun, Moon and planets move');
const WHY = {
	ground: ()=>L('它在地平线下,地面已变透明', 'It is below the horizon, so the ground is see-through for now'),
	both: ()=>L('它在地平线下,地面和天光已暂时隐去', 'It is below the horizon, so the ground and daylight are hidden for now'),
	air: ()=>L('白天的天光会盖住它,已暂时隐去', 'Daylight would hide it, so the daylight is off for now'),
};

//   rig = 见 skyRig.js
export function createNotices(rig){
	const told = new Set();       // 哪一个天体的哪一种说过了:来回看同一个不必再说
	let slow = 0, wait = 0, tries = 0, jd = null, mine = '', gaveUp = false;
	const free = ()=>!rig.banner() || rig.banner() === mine;
	const say = (text, seconds)=>{ mine = text; rig.say(text, seconds); };
	const hush = ()=>{ if(mine && rig.banner() === mine){ rig.say(null); } mine = ''; };

	const retry = ()=>{ tries = 0; wait = 0; slow = 0; gaveUp = false; rig.sky.engine.retry(); };
	const watch = (dt)=>{
		const e = rig.sky.engine;
		if(e.jd !== jd && !e.rate){ jd = e.jd; if(gaveUp){ tries = 0; gaveUp = false; } }      // 换到别的时刻:重新算
		if(e.state === 'ready' || !e.state){
			if(slow || tries || gaveUp){ hush(); }
			slow = 0; wait = 0; tries = 0; gaveUp = false;
			return;
		}
		slow += dt;
		if(e.state === 'failed'){
			wait += dt;
			if(tries < RETRY_MAX){ if(wait >= AGAIN_S){ tries += 1; wait = 0; e.retry(); } }
			else if(!gaveUp){ gaveUp = true; if(!rig.panelOpen()){ say(failedText(), 8); } }
		}
		if(!gaveUp && slow >= SLOW_S && !rig.panelOpen() && free() && rig.banner() !== loadingText()){ say(loadingText(), 3); }
	};
	const explain = ()=>{
		const { why } = rig.sky, sel = rig.sky.engine.selected;
		if(!why || !sel || !WHY[why] || rig.panelOpen() || rig.banner() || rig.deepActive()){ return; }
		const key = `${sel.key}|${why}`;
		if(told.has(key)){ return; }
		told.add(key);
		say(WHY[why](), 4);
	};
	// 放大镜推到了平常的头、正对着的又是一颗有圆面的:锁住才能再近
	let hinted = false;
	const further = (lens)=>{
		const ins = rig.svc && rig.svc.ins, t = ins && !ins.locked && lens > LENS_OPEN * 0.99 ? ins.hover || ins.selected : null;
		if(hinted || !t || rig.panelOpen() || rig.banner() || !(lensReach(rig.host(t), rig.sky.scn) > LENS_OPEN * 1.2)){ return; }
		hinted = true;
		say(L('锁住它,还能再放大', 'Lock it to zoom in further'), 5);
	};
	// 头一次快放:星空是按住的,不说的话会以为星星坏了
	let still = 0;
	const held = (dt)=>{
		if(still < 0){ return; }
		still = rig.sky.leaping && rig.sky.leaping() ? still + dt : 0;
		if(still < 0.6 || rig.panelOpen() || rig.banner()){ return; }
		still = -1;
		say(heldText(), 5);
	};
	return {
		// lens = 放大镜此刻几倍
		step(dt, lens = 1){ if(dt){ watch(dt); explain(); held(dt); if(!hinted){ further(lens); } } },
		retry,
		get failed(){ return gaveUp; },
		// 面板开着时提示板不显:小页上写这一句
		text: ()=>(gaveUp ? L('没取到这一刻的星空', 'The sky for this moment did not load') : (slow >= SLOW_S ? loadingText() : '')),
	};
}
