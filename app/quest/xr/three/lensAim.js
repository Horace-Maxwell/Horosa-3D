// 放大镜开着:手不点星(镜里的星放大了,手的射线反倒指不准),镜心(视线正前方)对着哪颗停 LENS_DWELL_S 就选中哪颗。
// 对准的门槛随倍数收紧(倍数越大镜里越细)
export const LENS_DWELL_S = 0.35;
const LOST_S = 0.2;

//   pick(widen) → 镜心对着的那颗;ins = 查看状态机;onShow() = 刚选中了一颗;every = 隔这么久才重挑一次(秒,0 = 每帧)
export function createLensAim({ pick, ins, onShow, every = 0 }){
	const st = { key: null, t: 0, target: null, lost: 0 };
	let since = Infinity;
	let last = null;
	return {
		get key(){ return st.key; },
		get target(){ return st.target; },
		// 镜子收了:下次打开从头计,不拿上回镜心那颗
		drop(){
			if(st.key !== null || st.target){ st.key = null; st.t = 0; st.target = null; }
			since = Infinity;
		},
		step(dt, widen){
			since += dt;
			if(since >= every){
				since = 0;
				try{ last = pick(widen) || null; }catch(e){ last = null; }
			}
			const t = last;
			const key = t ? t.key : null;
			// 镜心在门槛边上一两帧拾不到:0.2 秒内当作还对着刚才那颗(不然计时从头来,关掉的卡片过 0.35 秒又弹回来)
			if(!key && st.key){
				st.lost += dt;
				if(st.lost < LOST_S){
					st.target = null;
					return null;
				}
			}
			st.lost = 0;
			if(key !== st.key){
				st.key = key;
				st.t = 0;
			}else{
				st.t += dt;
			}
			// 镜心这颗已经是选中的(手先选的 / 别处选的):不再计时 —— 不然关掉卡片的下一帧它马上又被选上;视线移开再回来才重新计
			const on = ins.selected && ins.selected.key === key;
			if(on){
				st.t = -Infinity;
			}else if(ins.locked){
				st.t = Math.min(st.t, 0);   // 锁定着不计时:解锁后从头停够 0.35 秒才选
			}
			st.target = t;
			if(t && st.t >= LENS_DWELL_S && !on && !ins.locked){
				ins.show(t);
				onShow();
				st.t = -Infinity;   // 这颗选过一次就够:人关了卡片不再自己弹回来,视线移开再回来才重新计时
			}
			return t;
		},
	};
}
