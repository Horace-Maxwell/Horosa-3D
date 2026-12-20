// 把星星摘下来(两种引擎共用的判定;星在手上长什么样、信息卡怎么画各引擎自己做):
//   对着一颗星捏住(或扣住扳机),往怀里一拉 → 它飞到手上、旁边浮出信息卡;
//   松开手指它也留在手上(不用一直捏着 —— 捏着把手心转向自己是系统菜单的手势,会被系统抢走);
//   放回去:手往外一推(像把它抛回天上)、这只手再捏一下、或点信息卡上的「放回天上」。
// 判定:按下那一刻指着星的那只手,掌心离头的距离比按下以来最远时近了 PULL_M 就算「拉」;
// 拿着时 PUSH_S 秒内往外推了 PUSH_M 就算「推回去」(像把它抛回天上;慢慢伸直胳膊端详它不算)。
// 两只手一起捏住是在缩放:手势那边报这只手在缩放,就不再等它拉。
// 坐标一律在会话参考空间里算(右手系、米),引擎自己换算。
import { palmOf } from './handGestures';

export const PULL_M = 0.1;       // 往怀里收这么多(米)= 摘
export const PUSH_M = 0.16;      // 拿着时往外推这么多(米)……
export const PUSH_S = 0.4;       // ……在这么短的时间里 = 放回去
export const FLY_IN_S = 0.32;    // 从天上飞到手上
export const FLY_OUT_S = 0.42;   // 飞回去

export const easeOut = (t)=>1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

// session:XRSession(听 selectend / 换输入源)。返回 { begin, frame, suppressed, holding, heldBy, release, releaseAll, forget, dispose }
// 放回去的事件带 reason:'push'(往外推)/ 'pinch'(再捏一下)/ 'button'(卡片上的按钮)/ 'lost'(手不见了、系统菜单盖上来)
export function createPluck({ session }){
	const arms = new Map();        // 输入源 → { target, far, held, trail: [[秒, 掌心离头的距离], …](拿着时最近 PUSH_S 秒) }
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
	// 松开手指:还没摘下来的作罢;已经在手上的留着
	const onEnd = (ev)=>{
		const src = ev && ev.inputSource;
		const p = src ? arms.get(src) : null;
		if(p && !p.held){ arms.delete(src); }
	};
	const onSources = (ev)=>{ ((ev && ev.removed) || []).forEach((src)=>drop(src, 'lost')); };
	if(session && typeof session.addEventListener === 'function'){
		session.addEventListener('selectend', onEnd);
		session.addEventListener('inputsourceschange', onSources);
	}
	return {
		// 在天空里按下、指着 target(没指着星就给 null)。这只手已经拿着星:这一捏是「放回去」,返回 'return'
		begin(src, target){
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
				arms.set(src, { target, far: null, held: false, trail: [] });
				return 'armed';
			}
			return 'none';
		},
		// 这一捏另作他用了(拖太阳、描星宿):不再等它拉
		forget(src){
			const p = src ? arms.get(src) : null;
			if(p && !p.held){
				arms.delete(src);
			}
		},
		suppressed: (src)=>!!src && quiet.has(src),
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
					// 这只手的射线正指在信息卡 / 面板的按钮上:多半是伸手去点它,不算往外抛(从头量起)
					let ui = false;
					try{ ui = !!(onUi && onUi(src)); }catch(e){ ui = false; }
					if(ui){
						p.trail = [[t, d]];
						return;
					}
					p.trail.push([t, d]);
					while(p.trail.length && t - p.trail[0][0] > PUSH_S){ p.trail.shift(); }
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
				if(p.far === null || d > p.far){
					p.far = d;   // 先往外伸再往回拉也算:按伸得最远时起量
					return;
				}
				if(p.far - d >= PULL_M){
					p.held = true;
					p.trail = [[t, d]];
					quiet.add(src);
					out.push({ type: 'pluck', src, target: p.target });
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
