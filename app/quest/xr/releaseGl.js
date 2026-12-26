// 换模块时旧模块的显卡上下文当场交还。
// 三个模块是三张各自的 WebGL 画布;宿主组件卸载时释放了场景、渲染器,但上下文要等垃圾回收才真正交还 ——
// 头显的内存本来就紧,换一次模块两边的显存、贴图同时占着,来回换几次浏览器就可能把页面杀掉。
// 宿主卸载完(画布已离开页面)再主动丢掉上下文;画布还在页面上就不动(还在用)。
export const RELEASE_POLL_MS = 100;
export const RELEASE_MAX_TRIES = 50;   // 最多等 5 秒

export function loseContextOf(gl){
	try{
		const ext = gl && typeof gl.getExtension === 'function' ? gl.getExtension('WEBGL_lose_context') : null;
		if(ext && !(typeof gl.isContextLost === 'function' && gl.isContextLost())){
			ext.loseContext();
			return true;
		}
	}catch(e){ /* 不支持 */ }
	return false;
}

// 这张画布手里的显卡上下文;从没要过 = null。不能直接 getContext('webgl2') 去问:没有的话那一问就给它现建一个 ——
// 一打开就在头显里的天文馆,平面画布一次都没画过,换模块时这一问白花九十毫秒(头显实测),还多占一套上下文到会话结束
export function contextOf(canvas, type = 'webgl2'){
	if(!canvas || typeof canvas.getContext !== 'function'){ return null; }
	const pool = typeof window !== 'undefined' ? window.__horosaGlPool : null;
	return pool && typeof pool.has === 'function' && !pool.has(canvas) ? null : canvas.getContext(type);
}

// canvas 离开页面后调 lose();返回撤销函数
export function releaseWhenDetached(canvas, lose, { setTimer = (f, ms)=>setTimeout(f, ms), clearTimer = (t)=>clearTimeout(t), poll = RELEASE_POLL_MS, maxTries = RELEASE_MAX_TRIES } = {}){
	if(!canvas || typeof lose !== 'function'){
		return ()=>{};
	}
	const pool = typeof window !== 'undefined' ? window.__horosaGlPool : null;
	if(pool){ pool.leaving(canvas); }
	let tries = 0;
	let t = null;
	const tick = ()=>{
		t = null;
		if(!canvas.isConnected){
			try{ lose(); }catch(e){ /* 已释放 */ }
			return;
		}
		tries += 1;
		if(tries < maxTries){
			t = setTimer(tick, poll);
		}
	};
	t = setTimer(tick, 0);
	return ()=>{ if(t !== null){ clearTimer(t); t = null; } };
}

// three.js 渲染器
export function releaseThreeRenderer(renderer, opts){
	if(!renderer || !renderer.domElement){
		return ()=>{};
	}
	return releaseWhenDetached(renderer.domElement, ()=>{
		if(typeof renderer.forceContextLoss === 'function'){ renderer.forceContextLoss(); }else{ loseContextOf(renderer.getContext && renderer.getContext()); }
	}, opts);
}
