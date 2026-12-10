// 沉浸画面的渐暗 / 渐亮(两种引擎共用的计时;画法各引擎自己做:套在头上的一个黑色半透明小球)。
// 为什么:换模块要先结束当前会话、换好再开新会话(两个模块是两套渲染引擎,WebXR 没法把会话交给另一套),
// 中间那段黑屏省不掉 —— 原来是一下子切黑、新会话第一帧又一下子亮(天文馆头几帧还在铺天空),很突兀。
// 现在:换模块先在 FADE_OUT 秒里渐暗再结束;新会话先全黑,画了 HOLD_FRAMES 帧(场景稳了)再在 FADE_IN 秒里渐亮。
export const FADE_OUT = 0.35;
export const FADE_IN = 0.6;
export const HOLD_FRAMES = 8;

// 返回 { alpha, step(dt), out(done), cancel() }:
//   alpha 当前黑的程度(0 = 不挡,1 = 全黑);step 每帧调一次(dt 秒);
//   out(done) 开始渐暗,暗透了调 done(只调一次);帧不走(系统菜单盖住等)时按墙钟兜底,最多晚 0.3 秒也调;
//   reveal() 立即开始渐亮(退出没生效时用);cancel() 撤掉兜底定时器
export function createFade({ fadeIn = FADE_IN, fadeOut = FADE_OUT, hold = HOLD_FRAMES, startBlack = true, setTimer = (f, ms)=>setTimeout(f, ms), clearTimer = (t)=>clearTimeout(t) } = {}){
	let alpha = startBlack ? 1 : 0;
	let frames = 0;
	let mode = startBlack ? 'in' : 'idle';   // in = 等着渐亮 / 渐亮中;out = 渐暗中;idle
	let done = null;
	let timer = null;
	const finish = ()=>{
		if(timer !== null){ clearTimer(timer); timer = null; }
		const cb = done;
		done = null;
		if(cb){ cb(); }
	};
	return {
		get alpha(){ return alpha; },
		get mode(){ return mode; },
		step(dt){
			const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;   // 卡了一下也不跳过整段渐变
			if(mode === 'in'){
				frames += 1;
				if(frames > hold){
					alpha = Math.max(0, alpha - d / fadeIn);
					if(alpha === 0){ mode = 'idle'; }
				}
			}else if(mode === 'out'){
				alpha = Math.min(1, alpha + d / fadeOut);
				if(alpha === 1){ finish(); }
			}
			return alpha;
		},
		out(cb){
			if(mode === 'out'){
				const prev = done;
				done = ()=>{ if(prev){ prev(); } if(cb){ cb(); } };
				return;
			}
			mode = 'out';
			done = cb || null;
			timer = setTimer(()=>{ timer = null; alpha = 1; finish(); }, Math.round((fadeOut + 0.3) * 1000));
		},
		// 暗透了却没退出去(退出没生效):马上渐亮回来,不把人困在黑屏里
		reveal(){
			if(timer !== null){ clearTimer(timer); timer = null; }
			done = null;
			mode = 'in';
			frames = hold;
		},
		cancel(){
			if(timer !== null){ clearTimer(timer); timer = null; }
			done = null;
		},
	};
}
