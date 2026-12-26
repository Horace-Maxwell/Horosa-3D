// 把星星摘下来(两种引擎共用的判定;星在手上长什么样、信息卡怎么画各引擎自己做):
//   对着一颗星捏住(或扣住扳机),往怀里一拉 → 它飞到手上、旁边浮出信息卡;
//   松开手指它也留在手上(不用一直捏着 —— 捏着把手心转向自己是系统菜单的手势,会被系统抢走);
//   放回去:手往外一推(像把它抛回天上)、这只手再捏一下、或点信息卡上的「放回天上」。
// 判定:按下那一刻指着星的那只手往自己这边收了 PULL_M 就算「拉」。人收手有三种收法,哪种够了都算(见 pulledBy):
//   往脸前收、往胸口收、顺着射线往回收。只量「离头近了多少」的话,星在高处时把手往胸口拽,离头几乎不变,怎么拽都不过来。
//   拽到一半就松开手指的(快快一拽常这样)也算;拿着时 PUSH_S 秒内往外推了 PUSH_M 就算「推回去」(像把它抛回天上;慢慢伸直胳膊端详它不算)。
// 手柄另有直接的:握把键一按就到手上(take)。
// 两只手一起捏住是在缩放:手势那边报这只手在缩放,就不再等它拉。
// 坐标一律在会话参考空间里算(右手系、米),引擎自己换算。
import { palmOf } from './handGestures';

export const PULL_M = 0.065;     // 往怀里收这么多(米)= 摘
export const HALF_M = 0.035;     // 松手时已经收了这么多、手还在往回走 = 也算摘
export const DROP_M = 0.15;       // 手主要是在往下落(看完把手放下,头显还没报松开):要多收这么些才算,松手时不补判
export const STEEP = 0.92;       // 指着头顶(约六十七度以上)的星:往下就是往回拽
export const CHEST_M = 0.35;     // 胸口在头下面多少(米)
export const PUSH_M = 0.16;      // 拿着时往外推这么多(米)……
export const PUSH_S = 0.4;       // ……在这么短的时间里 = 放回去
export const TOSS_S = 0.15;      // 射线正扫过信息卡的按钮时:要在这么短的时间里推够才算抛(伸手去点按钮没这么快)
export const FLY_IN_S = 0.2;     // 从天上飞到手上
export const FLY_OUT_S = 0.26;   // 飞回去

export const easeOut = (t)=>1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

const far = (a, b, drop = 0)=>Math.hypot(a.x - b.x, a.y - b.y + drop, a.z - b.z);
// 手从按下以来往自己这边收了多少(米)。p = 这一捏 { eye 离头最远、chest 离胸口最远、from 按下时掌心在哪、dir 按下时射线朝哪 }
//   顺着射线往回:横着挪得比往回收还多的不算(那是在拖、在划)
export function pulledBy(p, palm, head){
	const a = far(palm, head), b = far(palm, head, CHEST_M);
	if(p.eye === null || a > p.eye){ p.eye = a; }
	if(p.chest === null || b > p.chest){ p.chest = b; }
	if(!p.from){ p.from = { x: palm.x, y: palm.y, z: palm.z }; }
	let back = 0;
	if(p.dir){
		const x = palm.x - p.from.x, y = palm.y - p.from.y, z = palm.z - p.from.z, along = -(x * p.dir.x + y * p.dir.y + z * p.dir.z);
		const side = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along));
		if(along > side * 0.8){ back = along; }
	}
	const most = Math.max(p.eye - a, p.chest - b, back), drop = p.from.y - palm.y;
	p.fell = drop > 0.02 && !(p.dir && p.dir.y > STEEP) && Math.hypot(p.from.x - head.x, p.from.z - head.z) - Math.hypot(palm.x - head.x, palm.z - head.z) < 0.4 * drop;
	return p.fell ? Math.max(p.eye - a, most * PULL_M / DROP_M) : most;
}

// session:XRSession(听 selectend / 换输入源)。返回 { begin, take, frame, suppressed, holding, armed, heldBy, release, releaseAll, forget, dispose }
// 放回去的事件带 reason:'push'(往外推)/ 'pinch'(再捏一下)/ 'button'(卡片上的按钮)/ 'lost'(手不见了、系统菜单盖上来)
export function createPluck({ session }){
	const arms = new Map();        // 输入源 → { target, eye、chest、from、dir(见 pulledBy), pull 收了多少, was 上一帧收了多少, held, trail: [[秒, 掌心离头的距离], …](拿着时最近 PUSH_S 秒) }
	const quiet = new WeakSet();   // 这一捏摘了星 / 放回了星:松手不再当点选
	const queue = [];
	const out = [];
	const drop = (src, reason)=>{
		const p = arms.get(src);
		if(!p){
			return;
		}
		arms.delete(src);
		if(p.held){
			queue.push({ type: 'drop', src, target: p.target, reason });
		}
	};
	const hold = (src, p)=>{
		p.held = true;
		p.trail = [];
		quiet.add(src);
		queue.push({ type: 'pluck', src, target: p.target });
	};
	const fresh = (target, dir = null)=>({ target, eye: null, chest: null, from: null, dir, pull: 0, was: 0, fell: false, held: false, trail: [] });
	const half = (p)=>p.pull >= HALF_M && p.pull >= p.was - 0.004 && !p.fell;
	// 松开手指:拽到一半的算摘下来,没怎么拽的作罢;已经在手上的留着
	const onEnd = (ev)=>{
		const src = ev && ev.inputSource;
		const p = src ? arms.get(src) : null;
		if(!p || p.held){ return; }
		if(half(p)){ hold(src, p); }else{ arms.delete(src); }
	};
	const onSources = (ev)=>{ ((ev && ev.removed) || []).forEach((src)=>drop(src, 'lost')); };
	if(session && typeof session.addEventListener === 'function'){
		session.addEventListener('selectend', onEnd);
		session.addEventListener('inputsourceschange', onSources);
	}
	return {
		// 在天空里按下、指着 target(没指着星就给 null);dir = 那一刻射线朝哪(单位向量)。这只手已经拿着星:这一捏是「放回去」,返回 'return'
		begin(src, target, dir = null){
			if(!src){
				return 'none';
			}
			const p = arms.get(src);
			if(p && p.held){
				drop(src, 'pinch');
				quiet.add(src);
				return 'return';
			}
			quiet.delete(src);
			arms.delete(src);
			if(target){
				arms.set(src, fresh(target, dir));
				return 'armed';
			}
			return 'none';
		},
		// 不用拽,直接到手上(手柄的握把键、扣着扳机往回拉摇杆)。已经拿着别的 = 先放回去
		take(src, target){
			if(!src || !target){ return false; }
			const p = arms.get(src);
			if(p && p.held){
				if(p.target.key === target.key){ return false; }
				drop(src, 'button');
			}
			const next = fresh(target);
			arms.set(src, next);
			hold(src, next);
			return true;
		},
		// 按住了、还没摘下来的那颗:{ target, k 拽了几成(0–1) };没有 = null
		armed(src){
			const p = src ? arms.get(src) : null;
			return p && !p.held ? { target: p.target, k: Math.max(0, Math.min(1, p.pull / PULL_M)) } : null;
		},
		// 这一捏另作他用了(拖太阳、描星宿):不再等它拉
		forget(src){
			const p = src ? arms.get(src) : null;
			if(p && !p.held){
				arms.delete(src);
			}
		},
		suppressed: (src)=>!!src && quiet.has(src),
		/** 这会儿松手算不算摘下来(select 比 selectend 早到:点选要先问一声) */
		going(src){ const p = src ? arms.get(src) : null; return !!p && !p.held && half(p); },
		/** 又是新的一捏了:上一捏摘过、放回过的记号作废 */
		anew(src){ if(src){ quiet.delete(src); } },
		holding: (src)=>{
			const p = src ? arms.get(src) : null;
			return !!(p && p.held);
		},
		// 拿着这颗(key)的那只手;没人拿着 = null
		heldBy(key){
			for(const [src, p] of arms){
				if(p.held && p.target && p.target.key === key){
					return src;
				}
			}
			return null;
		},
		// 放回 key 这颗(卡片上的按钮);返回放回了几颗
		release(key, reason = 'button'){
			let n = 0;
			[...arms.entries()].forEach(([src, p])=>{
				if(p.held && p.target && p.target.key === key){
					drop(src, reason);
					n += 1;
				}
			});
			return n;
		},
		releaseAll(reason = 'lost'){
			[...arms.keys()].forEach((src)=>drop(src, reason));
		},
		// 每帧一次;busy(src) = 这只手是不是已经另作他用(两手缩放)。返回这一帧的事件(数组逐帧复用):
		//   { type: 'pluck', src, target }          摘下来了
		//   { type: 'drop', src, target, reason }   放回去(该飞回去)
		frame(frame, space, { busy = null, now = null, onUi = null } = {}){
			out.length = 0;
			if(session && session.visibilityState && session.visibilityState !== 'visible'){
				[...arms.keys()].forEach((src)=>drop(src, 'lost'));   // 系统菜单盖上来:手上的星放回去
			}
			while(queue.length){ out.push(queue.shift()); }
			if(!arms.size){
				return out;
			}
			const viewer = frame && space && frame.getViewerPose ? frame.getViewerPose(space) : null;
			if(!viewer){
				return out;
			}
			const head = viewer.transform.position;
			const t = Number.isFinite(now) ? now : (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
			[...arms.entries()].forEach(([src, p])=>{
				const palm = palmOf(frame, src, space);
				if(!palm){
					return;
				}
				const d = Math.hypot(palm.x - head.x, palm.y - head.y, palm.z - head.z);
				if(p.held){
					// 这只手的射线正指在信息卡 / 面板的按钮上:多半是伸手去点它,推得慢不算往外抛(只留最近一小段,离开按钮以后也从这儿量起)
					let ui = false;
					try{ ui = !!(onUi && onUi(src)); }catch(e){ ui = false; }
					p.trail.push([t, d]);
					while(p.trail.length && t - p.trail[0][0] > (ui ? TOSS_S : PUSH_S)){ p.trail.shift(); }
					let near = d;
					for(let i = 0; i < p.trail.length; i += 1){ if(p.trail[i][1] < near){ near = p.trail[i][1]; } }
					if(d - near >= PUSH_M){
						arms.delete(src);
						out.push({ type: 'drop', src, target: p.target, reason: 'push' });
					}
					return;
				}
				if(busy && busy(src)){
					arms.delete(src);   // 成了两手缩放:不是摘星
					return;
				}
				p.was = p.pull;
				p.pull = pulledBy(p, palm, head);
				if(p.pull >= PULL_M){
					hold(src, p);
					p.trail.push([t, d]);
					out.push(queue.pop());
				}
			});
			return out;
		},
		dispose(){
			arms.clear();
			queue.length = 0;
			if(session && typeof session.removeEventListener === 'function'){
				session.removeEventListener('selectend', onEnd);
				session.removeEventListener('inputsourceschange', onSources);
			}
		},
	};
}

// 一颗摘下来的星的小球:飞进、拿着、飞回。位置都由调用方每帧给(星在天上的位置、手的位置都会动)
// 返回 { phase, step(dt) → k(0 ~ 1,已缓动;飞回时是 1 → 0), back() }
export function createBallFlight(){
	let phase = 'in';
	let t = 0;
	return {
		get phase(){ return phase; },
		back(){
			if(phase === 'out' || phase === 'done'){
				return;
			}
			// 还没飞到手上就松了:从当前进度往回飞,不跳
			// 飞回的进度 k = 1 − easeOut(t / FLY_OUT_S),要从飞进到的 k0 接着走:t = (1 − ∛k0) · FLY_OUT_S
			t = phase === 'in' ? (1 - Math.cbrt(easeOut(t / FLY_IN_S))) * FLY_OUT_S : 0;
			phase = 'out';
		},
		step(dt){
			const d = Math.max(0, Number(dt) || 0);
			if(phase === 'in'){
				t += d;
				if(t >= FLY_IN_S){
					phase = 'hold';
					return 1;
				}
				return easeOut(t / FLY_IN_S);
			}
			if(phase === 'hold'){
				return 1;
			}
			if(phase === 'out'){
				t += d;
				if(t >= FLY_OUT_S){
					phase = 'done';
					return 0;
				}
				return 1 - easeOut(t / FLY_OUT_S);
			}
			return 0;
		},
	};
}
