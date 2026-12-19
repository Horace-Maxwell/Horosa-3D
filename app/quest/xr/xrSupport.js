// 沉浸模式是否可用:浏览器有 WebXR 且支持 immersive-vr(Quest 浏览器 / 安装后的应用都支持;桌面浏览器多半不支持)。
export async function immersiveSupported(nav = typeof navigator !== 'undefined' ? navigator : null){
	try{
		return !!(nav && nav.xr && await nav.xr.isSessionSupported('immersive-vr'));
	}catch(e){
		return false;
	}
}

// 手柄输入:取 xr-standard 映射的拇指摇杆(axes[2], axes[3])与按键;两只手合并成一份。
// 摇杆整根取推得最远的那只手(不把左手的 x 与右手的 y 拼成一根:一手微漂、一手缩放时天球不会跟着转);
// src = 那只手的输入源(分段转向时给它震一下)
// 手的输入源:有 hand;没授手势追踪时 hand 是空的,按输入配置认(Quest 的手是 oculus-hand / generic-hand)
const HAND_PROFILES = ['oculus-hand', 'generic-hand', 'generic-hand-select'];
function isHandSource(src){
	const ps = src && src.profiles;
	if(!ps || typeof ps.length !== 'number'){
		return false;
	}
	for(let i = 0; i < ps.length; i += 1){
		if(HAND_PROFILES.indexOf(ps[i]) >= 0){ return true; }
	}
	return false;
}

export function readSticks(session){
	const out = { x: 0, y: 0, a: false, b: false, squeeze: false, src: null };
	if(!session || !session.inputSources){
		return out;
	}
	let best = 0;
	let pressSrc = null;
	for(const src of session.inputSources){
		const gp = src.gamepad;
		// 手也带 gamepad(Quest 的 oculus-hand):它的 4 号是左手系统菜单、5 号是拇指左划,不是 A / B 键;微手势另读(microGestures.js)
		if(!gp || src.hand || isHandSource(src)){
			continue;
		}
		const ax = gp.axes || [];
		const x = Number(ax.length >= 4 ? ax[2] : ax[0]) || 0;
		const y = Number(ax.length >= 4 ? ax[3] : ax[1]) || 0;
		const m = Math.hypot(x, y);
		// 摇杆静止时也有零点几的漂移:过了死区才算「这只手在推」(不然另一只手按键的震动会给到漂移的这只)
		if(m > best && Math.max(Math.abs(x), Math.abs(y)) >= DEADZONE){
			best = m;
			out.x = x;
			out.y = y;
			out.src = src;
		}
		const bt = gp.buttons || [];
		const on = (i)=>!!(bt[i] && bt[i].pressed);
		if(on(4)){ out.a = true; }   // A / X
		if(on(5)){ out.b = true; }   // B / Y
		if(on(1)){ out.squeeze = true; }
		if(!pressSrc && (on(4) || on(5) || on(1))){ pressSrc = src; }
	}
	// 只按了键、摇杆没推:震按键的那只手(不然 A / B / 握把的反馈震不出来)
	if(!out.src){ out.src = pressSrc; }
	return out;
}

// 触觉:轻震一下(悬停到新按钮、点中按钮时)。手势、没有震动器的手柄静默跳过;返回是否震了
export function pulse(src, intensity = 0.3, ms = 18){
	const gp = src && src.gamepad;
	if(!gp){
		return false;
	}
	try{
		const ha = gp.hapticActuators && gp.hapticActuators[0];
		if(ha && typeof ha.pulse === 'function'){
			ha.pulse(intensity, ms);
			return true;
		}
		const va = gp.vibrationActuator;
		if(va && typeof va.playEffect === 'function'){
			va.playEffect('dual-rumble', { duration: ms, strongMagnitude: intensity, weakMagnitude: intensity });
			return true;
		}
	}catch(e){
		// 震动器忙或已断开:不影响点选
	}
	return false;
}

// 头显的系统菜单 / 提示盖在上面时(visibilityState 不是 visible)不读手柄,免得在系统界面里按的键漏进来
export function sessionVisible(session){
	return !session || !session.visibilityState || session.visibilityState === 'visible';
}

export const DEADZONE = 0.15;
export function dz(v){
	return Math.abs(v) < DEADZONE ? 0 : (v - Math.sign(v) * DEADZONE) / (1 - DEADZONE);
}

// 沉浸时临时盖住实例上的方法(own 属性遮住原型上的),退出时原样放回;返回放回函数
export function shadowMethods(obj, overrides){
	const saved = Object.keys(overrides).map((k)=>[k, Object.prototype.hasOwnProperty.call(obj, k), obj[k]]);
	Object.keys(overrides).forEach((k)=>{ obj[k] = overrides[k]; });
	return ()=>{
		saved.forEach(([k, own, prev])=>{
			if(own){ obj[k] = prev; }else{ delete obj[k]; }
		});
	};
}

// 沉浸时代为推进窗口的逐帧回调:Quest 浏览器沉浸时不跑 window.requestAnimationFrame,
// 模块自己的补间(主限法天球播放、锁定转动)、换语言 / 简繁后的名牌重画都挂在它上面,会卡住。
// 期间把它换成「排队 + 同时照常向窗口登记」:头显每帧 tick 一次跑掉排着的;窗口那边若也跑了(平面页面还可见时),谁先到谁跑,不重复
export function pumpWindowFrames(win = (typeof window !== 'undefined' ? window : null)){
	if(!win || typeof win.requestAnimationFrame !== 'function'){
		return null;
	}
	const origR = win.requestAnimationFrame;
	const origC = win.cancelAnimationFrame;
	const pending = new Map();   // 我们的编号 → { cb, native }
	let seq = 0;
	const run = (id, t)=>{
		const job = pending.get(id);
		if(!job){
			return;
		}
		pending.delete(id);
		job.cb(t);
	};
	const raf = (cb)=>{
		seq += 1;
		const id = -seq;   // 负号:与窗口自己的编号分开
		const job = { cb, native: null };
		pending.set(id, job);
		job.native = origR.call(win, (t)=>run(id, t));
		return id;
	};
	const caf = (id)=>{
		const job = pending.get(id);
		if(job){
			pending.delete(id);
			if(job.native != null && typeof origC === 'function'){ origC.call(win, job.native); }
			return;
		}
		if(typeof origC === 'function'){ origC.call(win, id); }
	};
	win.requestAnimationFrame = raf;
	win.cancelAnimationFrame = caf;
	return {
		tick(t){
			if(!pending.size){
				return;
			}
			const ids = [...pending.keys()];   // 这一拍只跑此刻排着的;回调里再登记的留到下一拍
			ids.forEach((id)=>{
				const job = pending.get(id);
				if(job && job.native != null && typeof origC === 'function'){ origC.call(win, job.native); }
				try{ run(id, t); }catch(e){ /* 单个回调出错不连累其余 */ }
			});
		},
		// 还原:还排着的照样会由窗口那边的登记跑掉
		restore(){
			if(win.requestAnimationFrame === raf){ win.requestAnimationFrame = origR; }
			if(win.cancelAnimationFrame === caf){ win.cancelAnimationFrame = origC; }
		},
	};
}

// 渲染清晰度:沉浸画面按头显屏幕的原生分辨率渲染(WebXR 缺省的「推荐」分辨率比屏幕低一截,
// 再经镜片畸变重采样,细线断成虚线、小字发糊)。浏览器本身把比例封顶在原生值(Chromium 按
// getNativeFramebufferScaleFactor 夹住),这里的上限只防个别设备报出离谱的值。
// 注视点渲染:关掉(0)。three.js 缺省 1.0、Quest 上即便 0.25 也会把视野外圈降分辨率 —— 指着远处星星时
// 名牌、信息卡正好落在视线侧边那一圈,发糊最明显;这几个场景都不重,原生分辨率全幅渲染跑得动。
// 取不到原生比例(旧浏览器、测试替身)= 1,不改。
// 超采样:Quest 浏览器报的原生比例就是 1(每眼 1680×1760),而 Quest 3 屏幕每眼 2064×2208,
// 镜片中央的像素密度还要再高 —— 按 1 渲染等于放大着看,远处的星名、黄道赤道的刻度字糊。
// 至少按 XR_RENDER_SCALE 渲染(浏览器再封顶:头显实测 1.5 → 每眼 2520×2640,三个模块都稳 90 帧、显卡占用 52–65%)
export const XR_RENDER_SCALE = 1.5;
export const XR_FB_SCALE_MAX = 2;
export const XR_FOVEATION = 0;
export function nativeFramebufferScale(session, Layer = (typeof XRWebGLLayer !== 'undefined' ? XRWebGLLayer : null)){
	try{
		const n = Layer && typeof Layer.getNativeFramebufferScaleFactor === 'function' ? Number(Layer.getNativeFramebufferScaleFactor(session)) : NaN;
		return Number.isFinite(n) && n > 0 ? Math.min(XR_FB_SCALE_MAX, Math.max(XR_RENDER_SCALE, n)) : 1;
	}catch(e){
		return 1;
	}
}
