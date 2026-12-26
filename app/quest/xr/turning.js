// 空手左右转动。拇指划(thumbSlide.js)要手摆得合适才认得出,这里另给两个稳当的:
//   握拳抓住天:四指收进掌心 = 抓住,手往哪边挪、天就跟着往哪边走,松开即停。
//   与捏合怎么分:捏合时拇指尖贴着食指尖;攥拳时拇指压在指节上,离食指尖有三四厘米,食指尖也更靠掌心。
//   菜单「站在哪里看 / 看法」里的左转、右转:点一下转一格。
// 转得慢是要紧事:整片天跟着手一起飞,人马上就晕。所以天比手慢得多,手再快天也只到 TURN_MAX,起步、停下都带缓(12-24 试戴)。
// 这里只有判定与换算,不碰引擎。坐标用米。
// 手背朝外攥拳时头显看不全手指,小指尤其常被当成没收拢:食指之外的三根里有两根收拢就算;放开要两根以上张开、并且过了 OPEN_MS
export const FIST_ON = 0.8;          // 指尖离掌心多远(除以手掌长)算收着
export const FIST_OFF = 1.0;         // 松到这么远才算张开
export const OPEN_MS = 100;
export const PINCH_GAP_M = 0.026;     // 拇指尖离食指尖比这还近 = 多半是捏着……
export const TIGHT = 0.6;            // ……除非食指尖已经贴到掌心里
export const FIST_MS = 70;           // 收拢了这么久才算抓住:手一晃过去不算
export const LOST_MS = 250;          // 抓着时手跟丢了,等这么久
export const PER_M = 1.5;            // 手慢慢横挪一米,天转多少弧度(十厘米约 8 度,眼里看着比手慢一截)
export const TURN_MAX = 28 * Math.PI / 180;      // 手再快,天每秒也只转这么多弧度:越快压得越狠
const EASE_S = 0.11;                 // 天的快慢追着手的快慢,慢这么一点:不会猛地一冲、猛地一停
export const START_M = 0.012;        // 抓住以后先挪过这么多才动:攥拳时手会带一下
const SMOOTH_S = 0.035;
const TIPS = ['index-finger-tip', 'middle-finger-tip', 'ring-finger-tip', 'pinky-finger-tip'];
const THUMB = 'thumb-tip';
const WRIST = 'wrist';
const KNUCKLE = 'middle-finger-phalanx-proximal';

/** 手每秒横挪几米 → 天每秒转多少弧度。k = 放快几倍(转面前一颗球时) */
export const turnRate = (v, k = 1)=>k * TURN_MAX * Math.tanh(PER_M * v / TURN_MAX);

const gap = (a, b)=>Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
// 手收得多紧:{ index 食指, shut 另外三根收拢了几根, open 四根里张开了几根, pinch 拇指尖离食指尖几米, fist 是不是攥着 }(指尖离掌心 ÷ 手掌长;握拳约 0.5,捏合时食指约 0.9,张开约 1.4)。at(关节名) → 位置,少一样 = null
export function curl(at, out = {}){
	const w = at(WRIST), k = at(KNUCKLE);
	if(!w || !k){ return null; }
	const size = gap(w, k);
	if(!(size > 0.04)){ return null; }
	const palm = { x: (w.x + k.x) / 2, y: (w.y + k.y) / 2, z: (w.z + k.z) / 2 };
	out.shut = 0; out.open = 0;
	for(let i = 0; i < TIPS.length; i += 1){
		const p = at(TIPS[i]);
		if(!p){ return null; }
		const c = gap(p, palm) / size;
		if(i === 0){ const t = at(THUMB); out.index = c; out.pinch = t ? gap(p, t) : Infinity; }else if(c <= FIST_ON){ out.shut += 1; }
		if(c > FIST_OFF){ out.open += 1; }
	}
	out.palm = palm;
	out.fist = out.index <= FIST_ON && out.shut >= 2 && (out.pinch > PINCH_GAP_M || out.index <= TIGHT);
	return out;
}

// 一次只认一只手。step 每帧每只手叫一次,返回这一帧天该跟着手横挪多少弧度(0 = 没有)
export function createFistTurn(){
	const hands = new Map();      // 哪只手 → { since 从何时起收拢着, open 从何时起张开了, lost }
	let grab = null;              // { key, right, x0, x, moved, w 天这会儿每秒转多少弧度 }
	let started = false, apart = null;
	const m = {};
	const across = (p, right)=>p.x * right.x + p.z * right.z;
	// 天的快慢往 want 靠,返回这一帧转多少
	const roll = (want, dt)=>{
		if(!(dt > 0)){ return 0; }
		grab.w += (want - grab.w) * (1 - Math.exp(-dt / EASE_S));
		return grab.w * dt;
	};
	return {
		// at(关节名);right = 人的右手边(水平单位向量);free = 这只手没拿着星、没按着按钮;look = 只认攥没攥,不抓(看着平面盘时);pressed = 头显正报它在天空里捏着(攥拳常被报成捏合:食指真收进掌心了才算拳)
		step(key, at, right, { free = true, pressed = false, now = 0, dt = 0, look = false, brisk = 1 } = {}){
			started = false;
			let h = hands.get(key);
			if(!h){ h = { since: null, open: null, lost: null }; hands.set(key, h); }
			const c = curl(at, m), mine = !!grab && grab.key === key;
			apart = c ? c.pinch : null;
			if(!c){
				h.since = null;
				if(!mine){ return 0; }
				if(h.lost === null){ h.lost = now; }
				if(now - h.lost > LOST_MS){ grab = null; return 0; }
				return roll(0, dt);
			}
			h.lost = null;
			// 才抓住、手还没挪,指尖就碰到一起了,食指又没进掌心:原来是要捏,当场放开,这一捏照常算。已经在转的不看这一条:松松攥着的拳指尖也会挨上
			if(mine && !grab.moved && c.pinch < PINCH_GAP_M && c.index > TIGHT){ grab = null; h.since = null; h.open = null; return 0; }
			if(mine){
				if(c.open < 2){ h.open = null; }else if(h.open === null){ h.open = now; }
				if(h.open !== null){ if(now - h.open >= OPEN_MS){ grab = null; h.since = null; h.open = null; return 0; } return roll(0, dt); }      // 正松开:手指一张手掌会晃,不跟,缓着停
				const to = across(c.palm, grab.right) - grab.x0;
				const x = grab.x + (to - grab.x) * (dt > 0 ? 1 - Math.exp(-dt / SMOOTH_S) : 1), d = x - grab.x;
				grab.x = x;
				if(!grab.moved){
					if(Math.abs(x) < START_M){ return 0; }
					grab.moved = true;      // 头上那一小段不补:不会一开始就跳一下
					return 0;
				}
				return roll(dt > 0 ? turnRate(d / dt, brisk) : 0, dt);
			}
			if(!c.fist || !free || (pressed && c.index > TIGHT)){ h.since = null; return 0; }
			if(h.since === null){ h.since = now; }
			if(!grab && !look && now - h.since >= FIST_MS){
				grab = { key, right: { x: right.x, z: right.z }, x0: across(c.palm, right), x: 0, moved: false, w: 0 };
				started = true;
			}
			return 0;
		},
		/** 这只手(刚 step 过的)拇指尖离食指尖几米;没看见 = null */
		get gap(){ return apart; },
		// 这一帧刚抓住
		get started(){ return started; },
		// 这只手攥着(正在收拢的也算):它的射线不指星、不点按钮
		closed: (key)=>{ const h = hands.get(key); return !!(grab && grab.key === key) || !!(h && h.since !== null); },
		get key(){ return grab ? grab.key : null; },
		drop(key){ hands.delete(key); if(grab && grab.key === key){ grab = null; } },
		reset(){ hands.clear(); grab = null; },
	};
}

// 一格一格转(拇指划、菜单里的左转右转):也是慢慢转过去,起步、停下都带缓;连着点就接着转。三十度约一秒
export const GLIDE_MAX = 45 * Math.PI / 180;       // 最快每秒转多少弧度
const GLIDE_ACC = 180 * Math.PI / 180;             // 每秒加、减多少
export function createTurnGlide(){
	let left = 0, w = 0;
	return {
		add(a){ left += a; },
		// 这一帧该转多少
		step(dt){
			if(!left || !(dt > 0)){ return 0; }
			const far = Math.abs(left), dir = Math.sign(left);
			// 剩下的路刚够慢下来就开始慢;中途改了方向,先慢到停再往回
			const want = dir * Math.min(GLIDE_MAX, Math.sqrt(2 * GLIDE_ACC * far)), room = GLIDE_ACC * dt;
			w += Math.max(-room, Math.min(room, want - w));
			let d = w * dt;
			if(d * dir >= far || far < 0.0005){ d = left; w = 0; }
			left -= d;
			return d;
		},
		stop(){ left = 0; w = 0; },
		get left(){ return left; },
	};
}
