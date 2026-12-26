// 拇指微手势:手放松、拇指搭在食指侧面,拇指往左 / 右 / 前 / 后划一下,或在食指侧面点一下。
// 识别是头显系统做的(Meta 的 XR_META_hand_tracking_microgestures),Quest 浏览器 38.1 起经手部输入源的 gamepad 交给网页:
// 输入配置 oculus-hand(xr-standard 映射)的按钮 5 左划、6 右划、7 前划、8 后划、9 点一下(按钮 0 是捏合,左手 4 是系统菜单)。
// 出处:webxr-input-profiles 的 profiles/oculus/oculus-hand.json;
// three 没封装,这里直接读按钮。手势结束那一刻按钮只亮很短一下:每帧比上一帧,按下的那一拍算一次。
// 点一下与点两下共用按钮 9:点了先等 DOUBLE_MS,等不到第二下才算「点一下」(所以单点有这么一点延迟)。
export const MICRO_BUTTONS = { left: 5, right: 6, forward: 7, backward: 8, tap: 9 };
export const DOUBLE_MS = 350;
// 捏合(拇指尖碰食指尖)前后这么久内来的「点」一律不算:头显常把一捏也报成「点一下」,
// 连捏两下(锁定)就成了「点两下」→ 开面板。「点两下」也先等 CONFIRM_MS 看有没有捏合跟着来(捏合常晚一两拍才报)。
// 「划」只在捏着(或刚松开 SWIPE_GUARD_MS 内)时不算:捏住往怀里拉星时手一挪也可能报成「划」
export const PINCH_GUARD_MS = 400;
export const SWIPE_GUARD_MS = 150;
export const CONFIRM_MS = 150;
const PINCH_BUTTON = 0;
const KINDS = ['left', 'right', 'forward', 'backward', 'tap'];

// 这个输入源有没有微手势按钮(手、带 gamepad、按钮够 10 个)
export function hasMicro(src){
	const bt = src && src.hand && src.gamepad && src.gamepad.buttons;
	return !!(bt && bt.length > MICRO_BUTTONS.tap);
}

// 返回 { frame(session, nowMs) → 事件数组, reset() };事件 { type: 'left'|'right'|'forward'|'backward'|'tap'|'double', src }
export function createMicroGestures({ doubleMs = DOUBLE_MS } = {}){
	const prev = new WeakMap();   // 输入源 → 上一帧各按钮按着没有(位掩码,逐帧不新建数组)
	const pinchAt = new WeakMap();   // 输入源 → 最近一次捏着(按钮 0 按下)的时刻
	let pending = null;           // 点了一下、还在等第二下:{ src, t }
	let twice = null;             // 点了两下、再等一小会儿看有没有捏合跟来:{ src, t0(第一下), t }
	const out = [];               // 每帧复用
	// 这只手在 from − guard 之后捏过没有(正捏着也算)
	const pinchedSince = (src, from, guard = PINCH_GUARD_MS)=>{
		const p = pinchAt.get(src);
		return p !== undefined && p >= from - guard;
	};
	const read = (src)=>{
		const bt = src.gamepad.buttons;
		let m = 0;
		for(let i = 0; i < KINDS.length; i += 1){
			const b = bt[MICRO_BUTTONS[KINDS[i]]];
			if(b && b.pressed){ m |= 1 << i; }
		}
		return m;
	};
	return {
		// muted(src):这只手让给系统了(见 palmGuard.js),它的不发,等着的也作废
		frame(session, nowMs, muted = null){
			out.length = 0;
			const t = Number(nowMs) || 0;
			const visible = !session || !session.visibilityState || session.visibilityState === 'visible';
			for(const src of (session && session.inputSources) || []){
				if(!hasMicro(src)){
					continue;
				}
				const now = read(src);
				const was = prev.get(src);
				prev.set(src, now);
				const pb = src.gamepad.buttons[PINCH_BUTTON];
				if(pb && pb.pressed){ pinchAt.set(src, t); }
				// 系统菜单盖着时不发;回来时按「已按着」记下,不会把盖着时按的补发出来
				if(muted && muted(src)){
					if(pending && pending.src === src){ pending = null; }
					if(twice && twice.src === src){ twice = null; }
					continue;
				}
				if(!visible || was === undefined){
					continue;
				}
				const rose = now & ~was;
				if(!rose){
					continue;
				}
				KINDS.forEach((k, i)=>{
					if(!(rose & (1 << i))){
						return;
					}
					if(k !== 'tap'){
						if(!pinchedSince(src, t, SWIPE_GUARD_MS)){ out.push({ type: k, src }); }   // 捏着时的「划」不算
						return;
					}
					if(pinchedSince(src, t)){
						return;   // 正捏着、刚捏过:这一下「点」是捏合带出来的
					}
					if(pending && pending.src === src && t - pending.t <= doubleMs){
						twice = { src, t0: pending.t, t };
						pending = null;
					}else{
						if(pending){ out.push({ type: 'tap', src: pending.src }); }   // 另一只手先点过:那一下照算
						pending = { src, t };
					}
				});
			}
			if(!visible){
				pending = null;
				twice = null;
				return out;
			}
			// 等着的那一下 / 两下:这段时间里跟来了捏合 = 是捏不是点,作罢;等够了才发
			if(pending && pinchedSince(pending.src, pending.t)){
				pending = null;
			}else if(pending && t - pending.t > doubleMs){
				out.push({ type: 'tap', src: pending.src });
				pending = null;
			}
			if(twice && pinchedSince(twice.src, twice.t0)){
				twice = null;
			}else if(twice && t - twice.t > CONFIRM_MS){
				out.push({ type: 'double', src: twice.src });
				twice = null;
			}
			return out;
		},
		reset(){
			pending = null;
			twice = null;
		},
	};
}

// 一组事件里各种各几次(帧循环里按次执行)
export function countMicro(events){
	const n = { left: 0, right: 0, forward: 0, backward: 0, tap: 0, double: 0 };
	(events || []).forEach((e)=>{ if(e && n[e.type] !== undefined){ n[e.type] += 1; } });
	return n;
}

// 「点一下 = 播放 / 暂停」:面板「播放」一行的按钮(play:<倍速>,active 为当前档)→ 该点哪个。
// 在播 → 停(play:0);停着 → 回到上次播的那一档(没播过 = resume 档)。返回 { id, speed } 或 null(这个模块不能播)
export const RESUME_SPEED = 600;      // 一秒十分钟:天一秒转两度半,看得出在走又跟得上
// speed = 此刻真的多快(知道才给):平面上选的 360、1000 倍不在这一排里,哪一颗都不亮,可天在走 —— 照样是「停」;停下以后也按那个快慢接着播
export function playToggle(items, lastSpeed, speed){
	const list = (items || []).map((it)=>({ id: it.id, v: Number(String(it.id).split(':')[1]), active: !!it.active })).filter((x)=>Number.isFinite(x.v));
	if(!list.length){
		return null;
	}
	const cur = list.find((x)=>x.active), going = cur && cur.v !== 0 ? cur.v : Math.abs(Number(speed) || 0);
	if(going){
		const stop = list.find((x)=>x.v === 0);
		return stop ? { id: stop.id, speed: 0, from: going } : null;
	}
	if(speed !== undefined && lastSpeed && !list.some((x)=>x.v === lastSpeed)){ return { id: `play:${lastSpeed}`, speed: lastSpeed }; }
	const want = list.find((x)=>x.v === lastSpeed && x.v !== 0) || list.find((x)=>x.v === RESUME_SPEED) || list.find((x)=>x.v !== 0);
	return want ? { id: want.id, speed: want.v } : null;
}
