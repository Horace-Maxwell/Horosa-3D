// Babylon 走投影层(WebXR Layers)时,每一帧每只眼都新建一个渲染目标、旧的从不释放:
// 它拿子图像的 textureWidth / textureHeight 判断「尺寸变了没有」,而规范与浏览器里这两个字段叫
// colorTextureWidth / colorTextureHeight —— 前者恒为空,判断恒为「变了」。帧率被拖低,帧缓冲一路堆积。
// 这里按眼留住渲染目标。规范另有一条:贴图在每帧回调结束时从帧缓冲上摘下(也可能换成另一张),
// 所以留住之后每帧都要把这一帧的贴图重新挂上,不能只是「不重建」。

function keepTargets(provider){
	if(!provider || typeof provider._getRenderTargetForSubImage !== 'function'
		|| Object.prototype.hasOwnProperty.call(provider, '_getRenderTargetForSubImage')){
		return false;   // 不是投影层的那种(baseLayer),或已经换过
	}
	const create = provider._getRenderTargetForSubImage;
	const kept = new Map();   // 眼 → { rtt, width, height }
	provider._getRenderTargetForSubImage = function reuse(sub, eye = 'none'){
		const width = sub.colorTextureWidth === undefined ? sub.textureWidth : sub.colorTextureWidth;
		const height = sub.colorTextureHeight === undefined ? sub.textureHeight : sub.colorTextureHeight;
		const k = kept.get(eye);
		const w = k && k.rtt.renderTarget;
		const color = k && k.rtt._texture;
		const depth = w && w._depthStencilTexture;
		if(w && color && color._hardwareTexture && k.width === width && k.height === height
			&& (!depth || (depth._hardwareTexture && sub.depthStencilTexture))){
			color._hardwareTexture.set(sub.colorTexture);
			w._bindTextureRenderTarget(color, 0);
			if(depth){ depth._hardwareTexture.set(sub.depthStencilTexture); }   // 深度由引擎每次绑定帧缓冲时挂
			this._lastSubImages.set(eye, sub);
			return k.rtt;
		}
		const rtt = create.call(this, sub, eye);
		// 多视图的渲染目标没有单张颜色贴图,照引擎原来的办法走
		if(rtt && rtt._texture && rtt.renderTarget && typeof rtt.renderTarget._bindTextureRenderTarget === 'function'){
			kept.set(eye, { rtt, width, height });
		}
		return rtt;
	};
	return true;
}

// 会话管理器每换一次底层都会新建一个取渲染目标的对象:在换的那一刻接上,第一帧就生效
export function reuseLayerTargets(sessionManager){
	const sm = sessionManager;
	if(!sm || typeof sm._setBaseLayerWrapper !== 'function'){
		return false;
	}
	const set = sm._setBaseLayerWrapper;
	sm._setBaseLayerWrapper = function setBase(...args){
		const r = set.apply(this, args);
		keepTargets(this._baseLayerRTTProvider);
		return r;
	};
	keepTargets(sm._baseLayerRTTProvider);
	return true;
}
