// 播放的「一天一步」:每步恰好过一个恒星日。星空纹丝不动,只有月亮、行星、太阳在群星间挪位 ——
// 逆行的圈、行星靠近又分开,站着看就看得出来(天不转,也不晕)。
// 仍走天文馆自己的播放(校准、面板时刻、暂停都照旧):只在该走下一步时让它跑一帧,跑之前把起播时刻设成那一步的时刻、
// 起播墙钟设到将来 —— 它算「已过几秒」得 0,画的正好是那一刻。
// 恒星日比太阳日短四分钟,走上两三个月就从半夜走到白天:这一档里天色一律按夜里画,停下来立刻恢复当时的天色。
import { shadowMethods } from './xrSupport';

export const SIDEREAL_S = 86164.0905;
export const STEP_MS = 200;
export const DAY_STEP_SPEED = Math.round(SIDEREAL_S * 1000 / STEP_MS);   // 天文馆那边只当它是个很快的倍速(决定多久向引擎校准一次)
const FAR_MS = 1e9;
const STATE_MS = 1000;       // 多久让天文馆把时刻写进页面状态一次(写一次整个平面页面跟着重画)

export function createDayStep(inst){
	let base = null;
	let mine = null;      // 上一步设的起播时刻(变了 = 刚开播或中途改过时刻,从新的起)
	let steps = 0;
	let at = 0;
	let stateAt = 0;
	const on = ()=>!!(inst && inst.state && Number(inst.state.speed) === DAY_STEP_SPEED);
	let restore = null;
	let skyOf = null;
	return {
		on,
		// 渲染器换了重装
		sky(r){
			if(r === skyOf){ return; }
			if(restore){ restore(); restore = null; }
			skyOf = r;
			if(!r || typeof r.updateSky !== 'function'){ return; }
			const own = r.updateSky;
			restore = shadowMethods(r, {
				updateSky(data){ return own.call(r, on() ? { ...(data || {}), sky: { ...((data && data.sky) || {}), mode: 'night' } } : data); },
			});
		},
		// 这一帧轮到走一步吗;轮到就把时刻摆好,返回 true = 让天文馆跑这一帧
		due(now){
			if(!inst.playbackAnchorTime){ return true; }
			if(inst.playbackAnchorTime !== mine){
				base = inst.playbackAnchorTime.clone();
				steps = 0;
				stateAt = now;
			}else if(now - at < STEP_MS){
				return false;
			}else{
				steps += 1;
			}
			at = now;
			mine = base.clone();
			mine.addSecond(steps * SIDEREAL_S);
			inst.playbackAnchorTime = mine;
			inst.playbackAnchorMs = now + FAR_MS;
			inst.playbackLastMetricMs = now;
			if(now - stateAt >= STATE_MS){
				stateAt = now;
				inst.playbackLastStateMs = 0;
			}else{
				inst.playbackLastStateMs = now;
			}
			return true;
		},
		dispose(){
			if(restore){ restore(); restore = null; }
			skyOf = null;
		},
	};
}
