// 拇指在食指侧面左右划,自己认。头显系统也认(microGestures.js),但要手摆得合它的意才报:真机上两分半钟一次没报过,人觉得「怎么划都不动」。
// 这里看关节:拇指尖贴着食指(指节连成的折线),沿着它一口气滑过 SLIDE_CM = 划了一下。
// 往哪边:按人看过去指尖是往左还是往右走;食指正对前方、分不出左右时照手来 —— 右手往指尖划 = 左,左手往指尖划 = 右(与系统的说法一致)。
// 一下只算一次:划完把拇指挪回原处那一程不算(BACK_MS);捏合的前后不算(拇指本来就要往食指尖上走)。
export const TOUCH_CM = 2.4;         // 拇指尖离食指骨头这么近 = 搭着(两根手指的肉加起来差不多就是这么厚)
export const LIFT_CM = 3.0;          // 离开这么远 = 抬起来了
export const SLIDE_CM = 1.4;         // 滑过这么长算一下
export const SLIDE_MS = 420;         // 要在这么短的时间里滑完:慢慢蹭不算
export const BACK_MS = 600;          // 刚划过:反方向的在这段时间里都当是挪回去
export const REST_MS = 2500;         // 划完拇指一直搭着、歇了一会儿才挪回去:慢慢挪的也不算……
export const FLICK_MS = 120;         // ……这么短时间里划完的才当是真的反着划了一下
export const AGAIN_MS = 260;         // 同方向的隔这么久才再算一下
export const TURN_CM = 0.5;          // 掉头这么多 = 换了方向
export const PINCH_MS = 260;         // 捏合前后这么久不算
export const HOLD_MS = 110;          // 往指尖那头滑过了半截:等这么久看是不是要捏
const JOINTS = ['index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip'];

// 点到折线:走到第几厘米、离它几厘米、那一段的方向(单位向量)。p、line 用米
export function along(p, line, out = {}){
	let run = 0, best = Infinity;
	for(let i = 1; i < line.length; i += 1){
		const a = line[i - 1], b = line[i], x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, len = Math.hypot(x, y, z);
		if(len < 1e-4){ return null; }
		const t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y + (p.z - a.z) * z) / (len * len))), d = Math.hypot(p.x - a.x - x * t, p.y - a.y - y * t, p.z - a.z - z * t);
		if(d < best){ best = d; out.s = (run + t * len) * 100; out.d = d * 100; out.x = x / len; out.y = y / len; out.z = z / len; }
		run += len;
	}
	out.len = run * 100;
	return out;
}

// 从那一头真正动身是什么时候(先前搭着不动的那一阵不算在划里)
const began = (trail, s)=>{ let t = 0; trail.forEach((q)=>{ if(Math.abs(q.s - s) < 0.15){ t = q.t; } }); return t; };

export function createThumbSlide(){
	const hands = new Map();
	const fresh = ()=>({ on: false, trail: [], was: 0, wasAt: -1e9, own: false, pinchAt: -1e9, wait: null, spent: 0, end: 0, way: 0, kept: false });
	const at = {};
	// 一只手一帧。thumb、line(四个关节)用同一套坐标(米),right = 人的右手边(单位向量,水平);pinching = 正捏着。返回 1 往右、-1 往左、0 没有
	const step = (key, side, thumb, line, right, pinching, now)=>{
		let h = hands.get(key);
		if(!h){ h = fresh(); hands.set(key, h); }
		if(pinching){ h.pinchAt = now; h.trail.length = 0; h.wait = null; return 0; }
		const a = thumb && line ? along(thumb, line, at) : null;
		if(h.wait && a && a.s > h.wait.s + 0.15){ h.wait.s = a.s; h.wait.at = now; }      // 还在往指尖走:停下来再数
		if(h.wait && now - h.wait.at >= HOLD_MS){ const { dir } = h.wait; h.wait = null; h.was = dir; h.wasAt = now; h.own = true; return dir; }
		if(!a || a.d > (h.on ? LIFT_CM : TOUCH_CM)){ h.on = false; h.spent = 0; h.kept = false; h.trail.length = 0; return 0; }
		h.on = true;
		// 一趟只算一次(算过的、当成挪回去不算的都一样):抬起来或掉过头来,才算新的一趟。还在往前走就一直算「刚划过」
		if(h.spent){ if((a.s - h.end) * h.spent > 0){ if(Math.abs(a.s - h.end) > 0.02 && h.spent === h.way){ h.wasAt = now; } h.end = a.s; }else if(Math.abs(a.s - h.end) > TURN_CM){ h.spent = 0; } }
		if(now - h.pinchAt < PINCH_MS){ h.trail.length = 0; return 0; }
		const { trail } = h, last = trail[trail.length - 1];
		// 追踪抖一下能跳好几厘米:那种不是划
		if(last && Math.abs(a.s - last.s) > 2.5){ trail.length = 0; }
		trail.push({ t: now, s: a.s });
		while(trail.length && now - trail[0].t > SLIDE_MS){ trail.shift(); }
		if(h.wait || trail.length < 4){ return 0; }
		let lo = trail[0], hi = trail[0];
		trail.forEach((q)=>{ if(q.s < lo.s){ lo = q; } if(q.s > hi.s){ hi = q; } });
		const out = a.s - lo.s >= SLIDE_CM && hi.s - a.s < 0.3, back = hi.s - a.s >= SLIDE_CM && a.s - lo.s < 0.3;
		if(!out && !back){ return 0; }
		const way = out ? 1 : -1, across = right ? a.x * right.x + a.y * right.y + a.z * right.z : 0, tip = Math.abs(across) > 0.45 ? Math.sign(across) : (side === 'left' ? 1 : -1), dir = way * tip;
		const took = now - began(trail, out ? lo.s : hi.s);
		trail.length = 0;
		if(h.spent === way){ return 0; }
		h.spent = way; h.end = a.s;
		if((dir !== h.was && (now - h.wasAt < BACK_MS || (h.kept && now - h.wasAt < REST_MS && took > FLICK_MS))) || (dir === h.was && now - h.wasAt < AGAIN_MS)){ return 0; }
		if(out && a.s > a.len * 0.55){ h.wait = { dir, at: now, s: a.s }; h.way = way; h.kept = true; return 0; }      // 往指尖去:也许是要捏
		h.was = dir; h.wasAt = now; h.own = true; h.way = way; h.kept = true;
		return dir;
	};
	return {
		step,
		// three 的手(hand.joints[名字])直接喂进来
		hand(key, side, hand, right, pinching, now){
			const j = hand && hand.joints, thumb = j && j['thumb-tip'], line = j && JOINTS.map((n)=>j[n]);
			const ok = !!thumb && thumb.visible !== false && line.every((x)=>x && x.visible !== false);
			return step(key, side, ok ? thumb.position : null, ok ? line.map((x)=>x.position) : null, right, pinching, now);
		},
		// 系统自己报了一下:这边接着的那一下不重复算
		heard(key, dir, now){ const h = hands.get(key) || fresh(); hands.set(key, h); h.was = dir; h.wasAt = now; h.own = false; h.trail.length = 0; h.wait = null; },
		// 这只手刚由这边认出过一下(系统晚一步又报的就是它)
		recent: (key, now)=>{ const h = hands.get(key); return !!h && h.own && now - h.wasAt < BACK_MS; },
		reset(){ hands.clear(); },
	};
}
