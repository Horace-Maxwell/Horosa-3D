// 渐暗 / 渐亮(计时;画法见 threeXR:套在头上的一个黑色半透明小球)。
// 换模块:先在 FADE_OUT 秒里渐暗再撒手;新模块接手后先全黑,画了 HOLD_FRAMES 帧(头位第三帧才量到,早亮了球会跳一下)再在 FADE_IN 秒里渐亮。
// 这几段时间里什么也没在备,纯是等:只留到眼睛不觉得「啪」地一切为止(原来 0.35 / 0.6 / 8,一趟白等一秒)
export const FADE_OUT = 0.1;
export const FADE_IN = 0.18;
export const HOLD_FRAMES = 4;
// 换去的那一页还留着没拆(见 keep.js):人只觉得眼前一暗,两头都再短一点。0.069 = 五帧整(0.07 要走六帧)
export const WARM_OUT = 0.069;
export const WARM_IN = 0.11;
export const WARM_HOLD = 1;
const HEAD_FRAMES = 10;                  // 头位迟迟量不到:最多多黑这么多帧
// 替人转很多之前暗的那一下(见 threeXR 的 turnShare):这么快暗下去、这么快亮回来
export const DIP_OUT = 0.08;
export const DIP_IN = 0.14;

// 下一次进来不从全黑开始:加载画面上画的已经是同一片天,交接的那几帧由它盖着(见 skyOpen.js)。只管一次
let clear = false;
export const skipBlack = (on = true)=>{ clear = on; };
const takeClear = ()=>{ const was = clear; clear = false; return was; };

// 返回 { alpha, dark, step(dt, dip, ready), out(done, 秒), cancel() }:
//   alpha 进出时黑的程度(0 = 不挡,1 = 全黑);step 每帧调一次(dt 秒),返回这一帧该多黑;
//   dip = 这一帧有人要暗着。要每帧重新说:没人再要(作罢了、出错了)就自己亮回来,不会停在黑里。进出的渐变照样压过它;
//   ready = 头位量到了(缺省 true):没量到的那几帧不算在 hold 里,亮早了球会跳一下;
//   dark 已经全黑(哪一样弄黑的都算);
//   out(done, 秒) 开始渐暗,暗透了调 done(只调一次);帧不走(系统菜单盖住等)时按墙钟兜底,最多晚 0.3 秒也调;
//   reveal() 立即开始渐亮(退出没生效时用);cancel() 撤掉兜底定时器
export function createFade({ fadeIn = FADE_IN, fadeOut = FADE_OUT, hold = HOLD_FRAMES, startBlack = !takeClear(), setTimer = (f, ms)=>setTimeout(f, ms), clearTimer = (t)=>clearTimeout(t) } = {}){
	let alpha = startBlack ? 1 : 0;
	let dipped = 0;
	let frames = 0;
	let late = 0;
	let outs = fadeOut;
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
		get dark(){ return alpha >= 1 || dipped >= 1; },
		step(dt, dip = false, ready = true){
			const d = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;   // 卡了一下也不跳过整段渐变
			if(mode === 'in'){
				if(ready || late >= HEAD_FRAMES){ frames += 1; } else { late += 1; }
				if(frames > hold){
					alpha = Math.max(0, alpha - d / fadeIn);
					if(alpha === 0){ mode = 'idle'; }
				}
			}else if(mode === 'out'){
				alpha = Math.min(1, alpha + d / outs);
				if(alpha === 1){ finish(); }
			}
			dipped = dip && mode !== 'out' ? Math.min(1, dipped + d / DIP_OUT) : Math.max(0, dipped - d / DIP_IN);
			return Math.max(alpha, dipped);
		},
		out(cb, seconds = fadeOut){
			if(mode === 'out'){
				const prev = done;
				done = ()=>{ if(prev){ prev(); } if(cb){ cb(); } };
				return;
			}
			mode = 'out';
			outs = seconds;
			alpha = Math.max(alpha, dipped);      // 正暗着的接着往下暗,不先亮一下
			done = cb || null;
			timer = setTimer(()=>{ timer = null; alpha = 1; finish(); }, Math.round((outs + 0.3) * 1000));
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
