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
export function readSticks(session){
	const out = { x: 0, y: 0, a: false, b: false, squeeze: false, src: null };
	if(!session || !session.inputSources){
		return out;
	}
	let best = 0;
	for(const src of session.inputSources){
		const gp = src.gamepad;
		if(!gp){
			continue;
		}
		const ax = gp.axes || [];
		const x = Number(ax.length >= 4 ? ax[2] : ax[0]) || 0;
		const y = Number(ax.length >= 4 ? ax[3] : ax[1]) || 0;
		const m = Math.hypot(x, y);
		if(m > best){
			best = m;
			out.x = x;
			out.y = y;
			out.src = src;
		}
		const bt = gp.buttons || [];
		if(bt[4] && bt[4].pressed){ out.a = true; }   // A / X
		if(bt[5] && bt[5].pressed){ out.b = true; }   // B / Y
		if(bt[1] && bt[1].pressed){ out.squeeze = true; }
	}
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
