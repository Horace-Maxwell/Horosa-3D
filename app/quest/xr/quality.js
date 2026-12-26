// 沉浸画面的清晰度与帧率:先保证每秒 60 帧以上(商店要求),再求清楚。
//
// 起步按机型:屏幕与显卡差得多,同一个渲染倍数在 Quest 3 上有富余,在 Quest 2 / Pro 上会掉帧。
// 刷新率定在 72(头显支持的最低一档):一帧 13.7 毫秒,比 90 的 11.1 宽裕,画面慢的时候也不容易跌到 60 以下。
// 开着的时候盯着实际帧数:连着几秒赶不上,就降一档(视野外圈降分辨率 → 再缩小渲染区域);降了帧数却没好转,
// 说明慢在处理器而不在显卡,放回原来那档,不白白变糊(先一路试到最省的一档才下结论:只加外圈降分辨率常常省不了多少)。
// 一阵子稳了再试着升回去;升了又掉下来,下次隔更久再试(免得清晰度来回变)。
// 档位整个应用共用:换模块不从头试。
import { nativeFramebufferScale, XR_RENDER_SCALE, sessionVisible } from './xrSupport';

export const TARGET_FPS = 72;
export const DEVICE_TIERS = [
	{ test: /Quest 3S/i, scale: 1.25, level: 0 },
	{ test: /Quest 3/i, scale: XR_RENDER_SCALE, level: 0 },
	{ test: /Quest 2|Quest Pro|Quest/i, scale: 1, level: 1 },
];
// foveation:视野外圈降分辨率的力度(0–1);viewport:每只眼只渲染这么大一块再放大
export const LEVELS = [
	{ foveation: 0, viewport: 1 },
	{ foveation: 0.5, viewport: 1 },
	{ foveation: 1, viewport: 0.85 },
	{ foveation: 1, viewport: 0.7 },
];
export const WINDOW_MS = 1500;        // 每隔这么久结算一次帧数
export const LOW_RATIO = 0.92;        // 低于目标的这个比例算赶不上
export const BAD_WINDOWS = 2;         // 连着几次赶不上才降
export const GOOD_WINDOWS = 20;       // 连着稳这么多次(约 30 秒)才试着升一档
export const GOOD_WINDOWS_MAX = 640;  // 升了又掉:下次要稳的次数乘四,封顶约 16 分钟
export const BLOCK_MS = 60000;        // 降了没用:隔这么久再试,再没用就加倍,封顶十分钟
export const BLOCK_MS_MAX = 600000;
export const GAIN = 1.04;             // 比降之前快出这么多才算有用
export const SETTLE_MS = 3000;        // 刚进去、刚换档的头几秒不算
export const FLOOR_FPS = 60;          // 商店要求的底线
export const FLOOR_WINDOWS = 5;       // 清晰度已经没得降,还连着这么多次不到底线:请画面换省的画法
export const HITCH_MS = 250;          // 两帧隔这么久 = 一次性的卡顿(建场景、系统菜单),这一段不算

export function deviceTier(ua = (typeof navigator !== 'undefined' ? navigator.userAgent : '')){
	return DEVICE_TIERS.find((t)=>t.test.test(ua || '')) || { scale: XR_RENDER_SCALE, level: 0 };
}

// 建渲染层时的倍数:机型那一档;不超过缺省算出来的(浏览器报的原生值更低、或取不到时)
export function renderScaleFor(session, { tier = deviceTier(), native = nativeFramebufferScale } = {}){
	return tier.scale >= XR_RENDER_SCALE ? native(session) : Math.min(native(session), tier.scale);
}

const fresh = ()=>({ level: null, blockedUntil: 0, blockMs: BLOCK_MS, goodNeed: GOOD_WINDOWS, viewport: 1 });
const shared = fresh();
export function resetQualityMemory(){ Object.assign(shared, fresh()); }

// onStruggle():清晰度降到底(或降了没用)仍不到 60 帧时叫,由画面自己决定省什么。
// setFoveation(v):引擎各自的设法。frame(t, xrFrame, refSpace) 每帧调一次
export function createQualityGovernor({ session, setFoveation, onStruggle = null, tier = deviceTier(), memory = shared } = {}){
	let target = TARGET_FPS;
	let disposed = false;
	if(memory.level === null){ memory.level = tier.level; }
	let last = null;
	let from = null;        // 这一段的起点
	let frames = 0;
	let quietUntil = null;  // 到这时为止不算
	let bad = 0;
	let good = 0;
	let trial = null;       // 正在一档档往下试:{ level(原来那档), fps(降之前) }
	let raised = false;     // 这一档是刚升上来的
	let under = 0;          // 清晰度没得降之后,连着几次不到底线
	let fails = 0;          // 这一次沉浸里,一路降到底也没好转了几回
	// 上一个模块「降了没用」是它自己的事(比如慢在算相位):换了画面重新试
	memory.blockedUntil = 0;
	memory.blockMs = BLOCK_MS;

	// 刷新率:支持的里取不低于 72 的最低一档;设不了就按会话现在的算
	const rates = session && session.supportedFrameRates ? Array.from(session.supportedFrameRates).filter((r)=>r >= TARGET_FPS).sort((a, b)=>a - b) : [];
	const settle = ()=>{
		const r = Number(session && session.frameRate);
		target = r > 0 ? r : TARGET_FPS;
	};
	settle();
	if(rates.length && typeof session.updateTargetFrameRate === 'function'){
		try{
			const p = session.updateTargetFrameRate(rates[0]);
			if(p && typeof p.then === 'function'){ p.then(settle, settle); }
		}catch(e){ /* 不支持:照会话原来的 */ }
	}
	const apply = ()=>{
		const l = LEVELS[memory.level];
		try{ setFoveation(l.foveation); }catch(e){ /* 不支持 */ }
	};
	const setLevel = (n, t)=>{
		memory.level = Math.max(0, Math.min(LEVELS.length - 1, n));
		apply();
		quietUntil = t + SETTLE_MS / 2;
		bad = 0;
		good = 0;
	};
	const judge = (fps, t)=>{
		settle();
		const low = fps < target * LOW_RATIO;
		if(trial){
			const was = trial;
			if(low && memory.level < LEVELS.length - 1){
				setLevel(memory.level + 1, t);   // 还不够:接着试下一档
				return;
			}
			trial = null;
			if(low && fps < was.fps * GAIN){
				// 一路降到底也没好转:慢在处理器,放回去,过一阵再说
				memory.blockedUntil = t + memory.blockMs;
				memory.blockMs = Math.min(BLOCK_MS_MAX, memory.blockMs * 2);
				fails += 1;
				setLevel(was.level, t);
				return;
			}
			memory.blockMs = BLOCK_MS;
			fails = 0;
		}
		const lowest = memory.level === LEVELS.length - 1;
		under = fps < FLOOR_FPS * 0.97 && (lowest || t < memory.blockedUntil) ? under + 1 : 0;
		if(under >= FLOOR_WINDOWS){
			under = 0;
			if(onStruggle && !lowest && fails < 2){
				// 头一回「降了没用」也许是正在建场景:换画法之前,再从头降一遍看看
				trial = { level: memory.level, fps };
				setLevel(memory.level + 1, t);
				return;
			}
			if(onStruggle){ try{ onStruggle(); }catch(e){ /* 省不了就照旧 */ } }
		}
		if(low){
			good = 0;
			bad += 1;
			if(bad >= BAD_WINDOWS && memory.level < LEVELS.length - 1 && t >= memory.blockedUntil){
				if(raised){ memory.goodNeed = Math.min(GOOD_WINDOWS_MAX, memory.goodNeed * 4); }
				raised = false;
				trial = { level: memory.level, fps };
				setLevel(memory.level + 1, t);
			}
			return;
		}
		bad = 0;
		good += 1;
		if(raised && good >= GOOD_WINDOWS){   // 升上来站稳了
			raised = false;
			memory.goodNeed = GOOD_WINDOWS;
		}
		if(good >= memory.goodNeed && memory.level > tier.level){
			setLevel(memory.level - 1, t);
			raised = true;
		}
	};
	apply();

	return {
		get level(){ return memory.level; },
		get target(){ return target; },
		frame(t, xrFrame, refSpace){
			if(disposed){
				return;
			}
			const vp = LEVELS[memory.level].viewport;
			if((vp < 1 || memory.viewport < 1) && xrFrame && refSpace && typeof xrFrame.getViewerPose === 'function'){
				// 缩小渲染区域按每只眼说(浏览器不认就照旧全幅);浏览器一直记着上次要的,升回来时要再说一次「全幅」
				const pose = xrFrame.getViewerPose(refSpace);
				const views = (pose && pose.views) || [];
				if(views.length){ memory.viewport = vp; }
				views.forEach((v)=>{ if(typeof v.requestViewportScale === 'function'){ v.requestViewportScale(vp); } });
			}
			if(quietUntil === null){ quietUntil = t + SETTLE_MS; }
			const gap = last === null ? 0 : t - last;
			last = t;
			if(t < quietUntil || gap > HITCH_MS || gap < 0 || !sessionVisible(session)){
				from = null;
				return;
			}
			if(from === null){
				from = t;
				frames = 0;
				return;
			}
			frames += 1;
			if(t - from >= WINDOW_MS){
				const fps = frames * 1000 / (t - from);
				from = t;
				frames = 0;
				judge(fps, t);
			}
		},
		dispose(){ disposed = true; },
	};
}
