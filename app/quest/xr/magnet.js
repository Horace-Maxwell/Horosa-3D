// 射线吸附(两种引擎共用):指到星附近就算指着它,稍微偏开一点也不丢 —— 手势射线比手柄抖,星又小。
//   进:模块自己的拾取角度(天文馆 2.2°、星盘 3°…);空手时放宽到 HAND_WIDEN 倍
//   出:已经指着一颗星时,只要它仍是放宽到 STICK_WIDEN 倍的范围里最近的那颗,就仍算它(滞回:边缘上不会一闪一闪);
//       放宽范围里有更近的(旁边的星、天文馆里先比的行星),就按进门角度重新拾 —— 让位给更近的,不硬吸
// pick(ray, widen) = 模块的拾取,widen 是角度门槛的倍数;key 区分两只手(各吸各的)
export const HAND_WIDEN = 1.3;
export const STICK_WIDEN = 1.8;

export function magnetPick(pick, { stick = STICK_WIDEN, hand = HAND_WIDEN } = {}){
	const last = new Map();
	const fn = (ray, key = '', isHand = false)=>{
		const w = isHand ? hand : 1;
		const prev = last.get(key);
		let res = null;
		// 吸着一颗时先按放宽的角度拾一次:放宽范围里最近的仍是它就留着(只扫一遍星表 —— 天文馆一遍约占一帧的一成);
		// 换成了别的(更近的一颗、或旁边的行星)再按进门角度正常拾
		if(prev && ray){
			const again = pick(ray, w * stick) || null;
			if(again && again.key === prev.key){
				res = again;
			}
		}
		if(!res){
			res = pick(ray, w) || null;
		}
		last.set(key, res);
		return res;
	};
	fn.forget = (key)=>{ if(key === undefined){ last.clear(); }else{ last.delete(key); } };
	return fn;
}
