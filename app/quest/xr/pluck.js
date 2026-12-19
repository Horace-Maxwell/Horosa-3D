// 把星星摘下来(两种引擎共用的判定;小球、信息卡怎么画各引擎自己做):
//   对着一颗星捏住(或扣住扳机),往怀里一拉 → 它飞到手上变成发光小球、旁边浮出信息卡;
//   松开 → 小球飞回天上原位。
// 判定:按下那一刻指着星的那只手,掌心离头的距离比按下以来最远时近了 PULL_M 就算「拉」。
// 往旁边拖(转天)先成立的让给拖动:手势那边报这只手已在拖,就不再等它拉。
// 坐标一律在会话参考空间里算(右手系、米),引擎自己换算。
import { palmOf } from './handGestures';

export const PULL_M = 0.1;       // 往怀里收这么多(米)= 摘
export const FLY_IN_S = 0.32;    // 从天上飞到手上
export const FLY_OUT_S = 0.42;   // 松手飞回去

export const easeOut = (t)=>1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

// session:XRSession(听 selectend / 换输入源)。返回 { begin, frame, suppressed, holding, forget, dispose }
export function createPluck({ session }){
	const arms = new Map();        // 输入源 → { target, far, held }
	const quiet = new WeakSet();   // 这一捏摘了星:松手不再当点选
	const queue = [];
	const out = [];
	const drop = (src)=>{
		const p = arms.get(src);
		if(!p){
			return;
		}
		arms.delete(src);
		if(p.held){
			queue.push({ type: 'drop', src, target: p.target });
		}
	};
	const onEnd = (ev)=>{ if(ev && ev.inputSource){ drop(ev.inputSource); } };
	const onSources = (ev)=>{ ((ev && ev.removed) || []).forEach(drop); };
	if(session && typeof session.addEventListener === 'function'){
		session.addEventListener('selectend', onEnd);
		session.addEventListener('inputsourceschange', onSources);
	}
	return {
		// 在天空里按下、指着 target(没指着星就不用叫)
		begin(src, target){
			if(!src){
				return;
			}
			quiet.delete(src);
			arms.delete(src);
			if(target){
				arms.set(src, { target, far: null, held: false });
			}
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
		// 每帧一次;dragging(src) = 这只手是不是已经在拖着转天。返回这一帧的事件(数组逐帧复用):
		//   { type: 'pluck', src, target }  摘下来了
		//   { type: 'drop', src, target }   松手了(该飞回去)
		frame(frame, space, { dragging = null } = {}){
			out.length = 0;
			while(queue.length){ out.push(queue.shift()); }
			if(session && session.visibilityState && session.visibilityState !== 'visible'){
				arms.forEach((p, src)=>{ if(p.held){ out.push({ type: 'drop', src, target: p.target }); } });
				arms.clear();   // 系统菜单盖上来:手上的星放回去
				return out;
			}
			if(!arms.size){
				return out;
			}
			const viewer = frame && space && frame.getViewerPose ? frame.getViewerPose(space) : null;
			if(!viewer){
				return out;
			}
			const head = viewer.transform.position;
			arms.forEach((p, src)=>{
				if(p.held){
					return;
				}
				if(dragging && dragging(src)){
					arms.delete(src);   // 成了拖动:是在转天,不是摘星
					return;
				}
				const palm = palmOf(frame, src, space);
				if(!palm){
					return;
				}
				const d = Math.hypot(palm.x - head.x, palm.y - head.y, palm.z - head.z);
				if(p.far === null || d > p.far){
					p.far = d;   // 先往外伸再往回拉也算:按伸得最远时起量
					return;
				}
				if(p.far - d >= PULL_M){
					p.held = true;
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
