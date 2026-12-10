// 合成层(WebXR Layers 的 quad 层):信息卡、名牌、面板这些写字的板,画布直接交给头显的合成器按屏幕原生分辨率采样,
// 不再先画进投影层(整幅画面一张贴图,再被镜片畸变校正重采样一遍)—— 字少一次重采样,边缘清楚得多。
//
// 叠法(头显实测,Quest 3 浏览器):图层顺序 [板..., 投影层],板在下、投影层在上。
// 投影层在板的位置「挖洞」:引擎照常画那块板,只是换成挖洞的混合 —— 颜色 dst×(1−板的 α)、α 清零,
// 合成器按预乘 α 叠上去时洞里透出下面的板;射线、准星、手部关节点在板之后画,照样盖在板上。
// 洞的 α 清零(而不是乘 1−α):板上半透明的地方(圆角、底色)不会被板自己的 α 再乘一遍变暗。
//
// 引擎无关:引擎给 GL 上下文、会话、参考空间、取投影层的函数;每块板 add(画布) 拿一个句柄,
// 每帧 show(位姿) / hide(),画布重画后 mark();frame(xrFrame) 在同一帧回调里把位姿、可见集合、贴图交给会话。
// 句柄的 live = 这一帧合成器真在显示它(图层已在会话的 renderState 里):引擎据此把板换成挖洞的画法,
// 不 live 时照旧把板画进投影层(新建图层要到下一帧才生效,中间这一帧不会出现黑洞)。
// 出任何错就整体退回:只留投影层,所有句柄不再 live,引擎照旧画板。

// quad 层的 width / height 按「半宽 / 半高」解释:头显实测(Quest 3 浏览器)按整宽交给它,显示出来是两倍大
// (1.04 米宽的面板只在洞里露出中间一半;改交 0.52 后与挖的洞严丝合缝)
export const QUAD_EXTENT = 0.5;

// 会话要在建立时请求这项功能(会话管家统一要上,见 sessionKeeper.KEEP_SESSION_INIT)
export const LAYERS_FEATURE = 'layers';

export function compLayersSupported(session, Binding = (typeof XRWebGLBinding !== 'undefined' ? XRWebGLBinding : null)){
	if(!session || !Binding || !Binding.prototype || typeof Binding.prototype.createQuadLayer !== 'function'){
		return false;
	}
	const f = session.enabledFeatures;
	// 浏览器不报 enabledFeatures 时只能试:建层失败会整体退回
	return !f || (typeof f.indexOf === 'function' && f.indexOf(LAYERS_FEATURE) >= 0);
}

// 列主序 4×4(three 的 elements;Babylon 的 m 数组按同样的下标存平移)拆成 quad 层的位姿。
// 板的几何体宽 geoW、高 geoH(本地单位),朝本地 +Z;crop = 板只显示画布上面那一截的比例(1 = 整张):
// quad 层按整张画布建(不能只取贴图的一截),中心下移到整张画布的中心,下面多出的那截在投影层的洞外,看不见
export function quadPoseFromMatrix(e, geoW, geoH, crop = 1){
	const c = crop > 0 && crop <= 1 ? crop : 1;
	const sx = Math.hypot(e[0], e[1], e[2]);
	const sy = Math.hypot(e[4], e[5], e[6]);
	const sz = Math.hypot(e[8], e[9], e[10]) || 1;
	if(!(sx > 1e-9) || !(sy > 1e-9)){
		return null;
	}
	const ly = (geoH / 2) * (1 - 1 / c);
	const position = { x: e[4] * ly + e[12], y: e[5] * ly + e[13], z: e[6] * ly + e[14] };
	const orientation = quatFromBasis(
		e[0] / sx, e[1] / sx, e[2] / sx,
		e[4] / sy, e[5] / sy, e[6] / sy,
		e[8] / sz, e[9] / sz, e[10] / sz,
	);
	return { position, orientation, width: geoW * sx, height: (geoH * sy) / c };
}

// 三根正交单位轴(列)→ 四元数
export function quatFromBasis(m00, m10, m20, m01, m11, m21, m02, m12, m22){
	const tr = m00 + m11 + m22;
	let x, y, z, w;
	if(tr > 0){
		const s = 0.5 / Math.sqrt(tr + 1);
		w = 0.25 / s;
		x = (m21 - m12) * s;
		y = (m02 - m20) * s;
		z = (m10 - m01) * s;
	}else if(m00 > m11 && m00 > m22){
		const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
		w = (m21 - m12) / s;
		x = 0.25 * s;
		y = (m01 + m10) / s;
		z = (m02 + m20) / s;
	}else if(m11 > m22){
		const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
		w = (m02 - m20) / s;
		x = (m01 + m10) / s;
		y = 0.25 * s;
		z = (m12 + m21) / s;
	}else{
		const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
		w = (m10 - m01) / s;
		x = (m02 + m20) / s;
		y = (m12 + m21) / s;
		z = 0.25 * s;
	}
	const n = Math.hypot(x, y, z, w) || 1;
	return { x: x / n, y: y / n, z: z / n, w: w / n };
}

// Babylon(左手系、人可被放大 k 倍、头显相机可挂在人节点下)的世界矩阵 → 参考空间(右手系、米)里的列主序矩阵。
// 世界点先回到相机父节点里,再翻 Z、除以 k(与 WebXRCamera 把位姿换进场景的做法相反)
export function babylonToRef(world, parentInv, k = 1){
	const a = parentInv ? mul4(parentInv, world) : world.slice(0, 16);
	const out = new Array(16);
	for(let col = 0; col < 4; col++){
		for(let row = 0; row < 4; row++){
			const i = col * 4 + row;
			const flip = (row === 2) !== (col === 2) ? -1 : 1;
			out[i] = a[i] * flip;
		}
	}
	const s = k > 0 ? 1 / k : 1;
	for(let col = 0; col < 4; col++){
		for(let row = 0; row < 3; row++){
			out[col * 4 + row] *= s;
		}
	}
	return out;
}

// 列主序 a × b
export function mul4(a, b){
	const o = new Array(16);
	for(let col = 0; col < 4; col++){
		for(let row = 0; row < 4; row++){
			let s = 0;
			for(let k = 0; k < 4; k++){
				s += a[k * 4 + row] * b[col * 4 + k];
			}
			o[col * 4 + row] = s;
		}
	}
	return o;
}

const near = (a, b)=>Math.abs(a - b) < 1e-6;

// createCompLayers({ session, gl, space, getProjection, Binding?, Transform?, onError? }) →
//   add(canvas)   一块板:返回句柄 { live, show(pose), hide(), mark(), remove() }
//   setSpace(s)   参考空间换了(Babylon 挪人时换偏移空间):图层按新空间重建
//   frame(xrFrame) 每帧一次(引擎画之前):位姿、可见集合、需要时传贴图
//   ok            false = 已退回(出过错 / 不支持)
//   dispose()     释放所有板的图层(不改会话的图层表)
// 合成器按图层表的先后叠(先交的在下):按离人远近排,远的在下 —— 平面画法里近的板盖住远的,这里也一样。
// 两块离得差不多远(1 cm 内)时保留上一帧的先后,免得来回换序
export function sortFarFirst(hs, xrFrame, space){
	let vp = null;
	try{ vp = xrFrame && typeof xrFrame.getViewerPose === 'function' ? xrFrame.getViewerPose(space) : null; }catch(e){ vp = null; }
	if(!vp || !vp.transform){
		return hs;
	}
	const o = vp.transform.position;
	hs.forEach((h, i)=>{
		const p = h.pose.position;
		h.dist = Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z);
		if(typeof h.order !== 'number'){ h.order = i; }
	});
	hs.sort((a, b)=>(Math.abs(a.dist - b.dist) < 0.01 ? a.order - b.order : b.dist - a.dist));
	hs.forEach((h, i)=>{ h.order = i; });
	return hs;
}

export function createCompLayers({
	session,
	gl,
	space,
	getProjection,
	Binding = (typeof XRWebGLBinding !== 'undefined' ? XRWebGLBinding : null),
	Transform = (typeof XRRigidTransform !== 'undefined' ? XRRigidTransform : null),
	onError = null,
} = {}){
	const handles = [];
	let binding = null;
	let ok = !!(gl && Transform && compLayersSupported(session, Binding) && typeof getProjection === 'function');
	let lastSet = null;      // 上次交给 updateRenderState 的图层表
	let setAt = -9;          // 交那次是第几帧(下一帧才生效)
	let frameNo = 0;
	let curSpace = space;
	const retired = [];      // 换空间 / 换尺寸换下的旧图层:等它不在会话的图层表里了再销毁

	const destroyLayer = (h)=>{
		if(h.layer){
			try{ if(typeof h.layer.destroy === 'function'){ h.layer.destroy(); } }catch(e){ /* 已失效 */ }
			h.layer = null;
		}
		h.live = false;
	};
	const same = (a, b)=>!!(a && b && a.length === b.length && Array.prototype.every.call(a, (l, i)=>l === b[i]));
	const appliedLayers = ()=>(session.renderState && session.renderState.layers) || [];
	const inList = (list, l)=>!!list && Array.prototype.indexOf.call(list, l) >= 0;
	// 已在会话里的不再交;刚交的(下一帧才生效)不重交;别处改过会话的图层表而我们这份没变,则重交
	const setLayers = (list)=>{
		if(same(list, appliedLayers())){
			lastSet = list;
			return;
		}
		if(same(list, lastSet) && frameNo - setAt <= 1){
			return;
		}
		session.updateRenderState({ layers: list });
		lastSet = list;
		setAt = frameNo;
	};
	// 换下图层但不马上销毁:它可能还在这一帧要交的图层表里
	const retire = (h)=>{
		if(h.layer){ retired.push(h.layer); }
		h.layer = null;
		h.live = false;
	};
	const reap = ()=>{
		const applied = appliedLayers();
		for(let i = retired.length - 1; i >= 0; i -= 1){
			const l = retired[i];
			if(!inList(applied, l) && !inList(lastSet, l)){
				try{ if(typeof l.destroy === 'function'){ l.destroy(); } }catch(e){ /* 已失效 */ }
				retired.splice(i, 1);
			}
		}
	};
	const reapAll = ()=>{
		retired.splice(0).forEach((l)=>{ try{ if(typeof l.destroy === 'function'){ l.destroy(); } }catch(e){ /* 已失效 */ } });
	};
	const fail = (e)=>{
		if(!ok){
			return;
		}
		ok = false;
		handles.forEach(destroyLayer);
		reapAll();
		try{
			const proj = getProjection();
			if(proj){ setLayers([proj]); }
		}catch(err){ /* 会话已结束 */ }
		if(typeof onError === 'function'){ try{ onError(e); }catch(err){ /* 不影响 */ } }
	};
	const transformOf = (pose)=>new Transform(
		{ x: pose.position.x, y: pose.position.y, z: pose.position.z },
		{ x: pose.orientation.x, y: pose.orientation.y, z: pose.orientation.z, w: pose.orientation.w },
	);
	const createLayer = (h)=>{
		if(!binding){
			binding = new Binding(session, gl);
		}
		h.layer = binding.createQuadLayer({
			space: curSpace,
			viewPixelWidth: h.canvas.width,
			viewPixelHeight: h.canvas.height,
			layout: 'mono',
			transform: transformOf(h.pose),
			width: h.pose.width * QUAD_EXTENT,
			height: h.pose.height * QUAD_EXTENT,
		});
		h.px = [h.canvas.width, h.canvas.height];
		h.placed = h.pose;
		h.dirty = true;
	};
	const place = (h)=>{
		const a = h.placed;
		const b = h.pose;
		if(a && near(a.position.x, b.position.x) && near(a.position.y, b.position.y) && near(a.position.z, b.position.z)
			&& near(a.orientation.x, b.orientation.x) && near(a.orientation.y, b.orientation.y) && near(a.orientation.z, b.orientation.z) && near(a.orientation.w, b.orientation.w)
			&& near(a.width, b.width) && near(a.height, b.height)){
			return;
		}
		h.layer.transform = transformOf(b);
		h.layer.width = b.width * QUAD_EXTENT;
		h.layer.height = b.height * QUAD_EXTENT;
		h.placed = b;
	};
	// 画布 → 图层贴图。上传前后把解包状态与贴图绑定放回原样(两个引擎都缓存这些 GL 状态)
	const upload = (h, xrFrame)=>{
		const sub = binding.getSubImage(h.layer, xrFrame);
		const T2D = gl.TEXTURE_2D;
		const gl2 = typeof gl.UNPACK_ROW_LENGTH === 'number';
		const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D);
		const prevFlip = gl.getParameter(gl.UNPACK_FLIP_Y_WEBGL);
		const prevPre = gl.getParameter(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL);
		const prev2 = gl2 ? [gl.UNPACK_ROW_LENGTH, gl.UNPACK_SKIP_PIXELS, gl.UNPACK_SKIP_ROWS].map((p)=>[p, gl.getParameter(p)]) : [];
		const prevBuf = gl2 ? gl.getParameter(gl.PIXEL_UNPACK_BUFFER_BINDING) : null;
		try{
			if(prevBuf){ gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null); }
			prev2.forEach(([p])=>gl.pixelStorei(p, 0));
			gl.bindTexture(T2D, sub.colorTexture);
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);            // 画布第一行在上,贴图第一行在下
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);  // 合成器按预乘 α 叠图层
			gl.texSubImage2D(T2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, h.canvas);
		}finally{
			gl.bindTexture(T2D, prevTex);
			gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, prevFlip);
			gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, prevPre);
			prev2.forEach(([p, v])=>gl.pixelStorei(p, v));
			if(prevBuf){ gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, prevBuf); }
		}
		h.dirty = false;
	};

	const api = {
		get ok(){ return ok; },
		add(canvas){
			const h = {
				canvas,
				layer: null,
				pose: null,
				placed: null,
				px: null,
				dirty: true,
				live: false,
				removed: false,
				show(pose){ h.pose = pose && pose.width > 0 && pose.height > 0 ? pose : null; },
				hide(){ h.pose = null; },
				mark(){ h.dirty = true; },
				remove(){
					h.removed = true;
					destroyLayer(h);
					const i = handles.indexOf(h);
					if(i >= 0){ handles.splice(i, 1); }
				},
			};
			if(canvas){ handles.push(h); }
			return h;
		},
		setSpace(s){
			if(s && s !== curSpace){
				curSpace = s;
				handles.forEach(retire);
			}
		},
		frame(xrFrame){
			if(!ok){
				return false;
			}
			frameNo += 1;
			try{
				const proj = getProjection();
				const applied = appliedLayers();
				// 会话的图层表里没有本引擎的投影层 = 图层表不归我们管(换模块时会话管家换上了加载画面):不挖洞、不交表
				if(!proj || !curSpace || !inList(applied, proj)){
					handles.forEach((h)=>{ h.live = false; });
					return false;
				}
				const list = [];
				const shown = handles.filter((h)=>{
					if(!h.pose){
						h.live = false;
					}
					return !!h.pose;
				});
				sortFarFirst(shown, xrFrame, curSpace);
				shown.forEach((h)=>{
					if(h.layer && (h.px[0] !== h.canvas.width || h.px[1] !== h.canvas.height)){
						retire(h);
					}
					if(!h.layer){
						createLayer(h);
					}else{
						place(h);
					}
					// 图层要等交上去的那一帧之后才在会话里生效:生效前不传贴图、引擎也不挖洞
					h.live = Array.prototype.indexOf.call(applied, h.layer) >= 0;
					if(h.live && (h.dirty || h.layer.needsRedraw)){
						upload(h, xrFrame);
					}
					list.push(h.layer);
				});
				list.push(proj);
				setLayers(list);
				reap();
				return true;
			}catch(e){
				fail(e);
				return false;
			}
		},
		// 引擎退出时:只释放图层,不碰会话的图层表 —— 换模块时会话管家已经换上了自己的加载画面图层,
		// 这里再交一次旧引擎的投影层会把加载画面顶掉
		dispose(){
			ok = false;
			handles.slice().forEach((h)=>h.remove());
			reapAll();
		},
	};
	return api;
}
