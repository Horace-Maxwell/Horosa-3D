// 给头显系统的手势让路:手掌抬到眼前、掌心朝着脸再捏住 = 打开系统菜单(左手是退出沉浸)。
// 商店必过的 VRC.Quest.Input.8:那时候应用不能处理任何手势 —— 会话还是 visible、指节照样报,系统不替我们拦。
// 所以掌心朝着脸的那只手,新起的捏、攥拳、拇指划一概不认;朝脸以前就开始的那一捏照算:往怀里拽星时掌心自己就转过来了
// (12-24 真手录过:平常捏下那一刻最高 0.40,攥拳转天都在 0.2 以下,拽星到手上时到 0.96)。
const WRIST = 'wrist', INDEX = 'index-finger-phalanx-proximal', PINKY = 'pinky-finger-phalanx-proximal', MIDDLE = 'middle-finger-phalanx-proximal';
export const FACE_ON = 0.6;       // 掌心的朝向与「手到眼睛」的夹角余弦,过了这么多算朝着脸(53 度以内)
export const FACE_OFF = 0.45;     // 转开到这么多才算不朝了
export const KEEP_MS = 250;       // 手跟丢了、少几处关节:这么久之内照刚才的算(丢一帧再捏下的那一下也要拦住)

/** 掌心多正地朝着脸:1 正对着、0 侧着、-1 手背对着;少一样关节 = null。at(关节名) → 位置,head = 两眼中点 */
export function palmFacing(at, side, head){
	const w = at(WRIST), i = at(INDEX), p = at(PINKY), m = at(MIDDLE);
	if(!w || !i || !p || !m || !head){ return null; }
	const ax = i.x - w.x, ay = i.y - w.y, az = i.z - w.z, bx = p.x - w.x, by = p.y - w.y, bz = p.z - w.z, s = side === 'left' ? -1 : 1;
	const nx = (ay * bz - az * by) * s, ny = (az * bx - ax * bz) * s, nz = (ax * by - ay * bx) * s;
	const ex = head.x - (w.x + m.x) / 2, ey = head.y - (w.y + m.y) / 2, ez = head.z - (w.z + m.z) / 2, l = Math.hypot(nx, ny, nz) * Math.hypot(ex, ey, ez);
	return l > 1e-7 ? (nx * ex + ny * ey + nz * ez) / l : null;
}

export function createPalmGuard(){
	const up = new Map();      // 掌心正朝着脸的那几只手(输入源)→ 最近哪一刻看清的
	const met = new Set();     // 冒出来以后逐帧看过的手
	return {
		// 刚冒出来(刚放下手柄、刚被追踪到)就已经捏着的:手指在哪还没更新过,看不出掌心朝哪 —— 那一下不接
		fresh: (src)=>!met.has(src),
		met: (src)=>{ met.add(src); },
		// 每帧、以及捏下的当场,每只手叫一次
		look(src, at, side, head, now){
			const k = palmFacing(at, side, head), had = up.get(src);
			if(k === null){ if(had !== undefined && now - had > KEEP_MS){ up.delete(src); } return up.has(src); }
			if(!(k > (had !== undefined ? FACE_OFF : FACE_ON))){ up.delete(src); return false; }
			up.set(src, now);
			return true;
		},
		facing: (src)=>up.has(src),
		drop: (src)=>{ up.delete(src); met.delete(src); },
		reset(){ up.clear(); met.clear(); },
	};
}
