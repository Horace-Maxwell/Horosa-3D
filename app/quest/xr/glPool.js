// 显卡上下文与画面图层的回收池(只在沉浸会话里用)。
// 头显浏览器每建一张合成图层就占住一份显存,图层销毁、上下文丢掉、垃圾回收都不归还,直到会话结束(头显实测:
// 一张 1.5 倍投影层约 150 MB,换一次模块连引擎带加载画面约丢 180 MB,换十来次系统就把浏览器杀掉)。
// 整个应用只开一个会话,所以图层只能循环用;图层认上下文,上下文也得一起循环用。
// 做法:会话期间申请 WebGL 上下文的,拿到的是一份「租约」—— 用起来和真的上下文一样;还的时候(丢上下文)把这份租约
// 建过的显卡资源删净、状态复位,上下文留给下一个。还掉之后旧引擎再调什么都不起作用,弄不脏后来的。
const CREATES = ['Buffer', 'Texture', 'Framebuffer', 'Renderbuffer', 'Program', 'Shader', 'VertexArray', 'Sampler', 'Query', 'TransformFeedback'];
const LAYER_PLACE = ['space', 'transform', 'width', 'height'];   // 摆在哪、多大:建好之后还能改,不算图层的规格

// WebGL 2 的状态回到刚建好的样子
export function resetGlState(gl){
	const n = (p)=>Number(gl.getParameter(p)) || 0;
	gl.bindVertexArray(null);
	gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
	gl.useProgram(null);
	[gl.FRAMEBUFFER, gl.READ_FRAMEBUFFER, gl.DRAW_FRAMEBUFFER].forEach((t)=>gl.bindFramebuffer(t, null));
	gl.bindRenderbuffer(gl.RENDERBUFFER, null);
	const units = n(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS);
	for(let i = 0; i < units; i += 1){
		gl.activeTexture(gl.TEXTURE0 + i);
		[gl.TEXTURE_2D, gl.TEXTURE_CUBE_MAP, gl.TEXTURE_3D, gl.TEXTURE_2D_ARRAY].forEach((t)=>gl.bindTexture(t, null));
		gl.bindSampler(i, null);
	}
	gl.activeTexture(gl.TEXTURE0);
	const attribs = n(gl.MAX_VERTEX_ATTRIBS);
	gl.bindBuffer(gl.ARRAY_BUFFER, null);
	for(let i = 0; i < attribs; i += 1){
		gl.disableVertexAttribArray(i);
		gl.vertexAttribDivisor(i, 0);
		gl.vertexAttrib4f(i, 0, 0, 0, 1);
	}
	const ubo = n(gl.MAX_UNIFORM_BUFFER_BINDINGS);
	for(let i = 0; i < ubo; i += 1){ gl.bindBufferBase(gl.UNIFORM_BUFFER, i, null); }
	const tf = n(gl.MAX_TRANSFORM_FEEDBACK_SEPARATE_ATTRIBS);
	for(let i = 0; i < tf; i += 1){ gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, i, null); }
	[gl.ARRAY_BUFFER, gl.ELEMENT_ARRAY_BUFFER, gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, gl.PIXEL_PACK_BUFFER, gl.PIXEL_UNPACK_BUFFER, gl.UNIFORM_BUFFER, gl.TRANSFORM_FEEDBACK_BUFFER]
		.forEach((t)=>gl.bindBuffer(t, null));
	[gl.BLEND, gl.CULL_FACE, gl.DEPTH_TEST, gl.POLYGON_OFFSET_FILL, gl.SAMPLE_ALPHA_TO_COVERAGE, gl.SAMPLE_COVERAGE, gl.SCISSOR_TEST, gl.STENCIL_TEST, gl.RASTERIZER_DISCARD].forEach((c)=>gl.disable(c));
	gl.enable(gl.DITHER);
	gl.blendColor(0, 0, 0, 0);
	gl.blendEquation(gl.FUNC_ADD);
	gl.blendFunc(gl.ONE, gl.ZERO);
	gl.colorMask(true, true, true, true);
	gl.clearColor(0, 0, 0, 0);
	gl.clearDepth(1);
	gl.clearStencil(0);
	gl.depthFunc(gl.LESS);
	gl.depthMask(true);
	gl.depthRange(0, 1);
	gl.cullFace(gl.BACK);
	gl.frontFace(gl.CCW);
	gl.stencilFunc(gl.ALWAYS, 0, 0xffffffff);
	gl.stencilMask(0xffffffff);
	gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
	gl.polygonOffset(0, 0);
	gl.sampleCoverage(1, false);
	gl.lineWidth(1);
	gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
	gl.scissor(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
	gl.drawBuffers([gl.BACK]);
	gl.readBuffer(gl.BACK);
	[[gl.PACK_ALIGNMENT, 4], [gl.UNPACK_ALIGNMENT, 4], [gl.UNPACK_FLIP_Y_WEBGL, false], [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false],
		[gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.BROWSER_DEFAULT_WEBGL], [gl.PACK_ROW_LENGTH, 0], [gl.PACK_SKIP_PIXELS, 0], [gl.PACK_SKIP_ROWS, 0],
		[gl.UNPACK_ROW_LENGTH, 0], [gl.UNPACK_IMAGE_HEIGHT, 0], [gl.UNPACK_SKIP_PIXELS, 0], [gl.UNPACK_SKIP_ROWS, 0], [gl.UNPACK_SKIP_IMAGES, 0]]
		.forEach(([k, v])=>gl.pixelStorei(k, v));
	gl.hint(gl.GENERATE_MIPMAP_HINT, gl.DONT_CARE);
	gl.hint(gl.FRAGMENT_SHADER_DERIVATIVE_HINT, gl.DONT_CARE);
	for(let i = 0; i < 16 && gl.getError(); i += 1){ /* 把旧租约留下的错误取走 */ }
}

function memberOf(proto, name){
	for(let p = proto; p; p = Object.getPrototypeOf(p)){
		const d = Object.getOwnPropertyDescriptor(p, name);
		if(d){ return d; }
	}
	return null;
}

function allNames(proto){
	const out = new Set();
	for(let p = proto; p && p !== Object.prototype; p = Object.getPrototypeOf(p)){
		Object.getOwnPropertyNames(p).forEach((k)=>{ if(k !== 'constructor'){ out.add(k); } });
	}
	return out;
}

// 已还掉的租约:什么都不做。返回值照「上下文已丢失」的口径
function deadValue(name, gl){
	if(name === 'isContextLost' || name === 'getProgramParameter' || name === 'getShaderParameter'){ return true; }
	if(name === 'checkFramebufferStatus'){ return gl.FRAMEBUFFER_UNSUPPORTED; }
	if(name === 'clientWaitSync'){ return gl.WAIT_FAILED; }
	if(name === 'getError'){ return 0; }
	if(name === 'getAttribLocation'){ return -1; }
	if(/^is[A-Z]/.test(name)){ return false; }
	if(name === 'getShaderInfoLog' || name === 'getProgramInfoLog'){ return ''; }
	if(/^(get|create|fence)/.test(name)){ return null; }
	return undefined;
}

const isLoseExt = (name)=>String(name).toUpperCase() === 'WEBGL_LOSE_CONTEXT';

function makeLease(entry, canvas, onRelease){
	const gl = entry.gl;
	const proto = Object.getPrototypeOf(gl);
	const lease = Object.create(proto);   // instanceof 照样成立;常量从原型上取
	const made = new Map();               // 建过还没删的显卡资源 → 用什么删
	const layersBusy = new Set();
	const methods = [];
	let dead = false;
	const set = (name, fn)=>Object.defineProperty(lease, name, { value: fn, writable: true, configurable: true, enumerable: false });
	allNames(proto).forEach((name)=>{
		const d = memberOf(proto, name);
		if(d && typeof d.value === 'function'){
			methods.push(name);
			set(name, gl[name].bind(gl));
		}else if(d && d.get){
			Object.defineProperty(lease, name, {
				configurable: true,
				get: ()=>gl[name],
				set: (v)=>{ if(!dead){ gl[name] = v; } },
			});
		}
	});
	Object.defineProperty(lease, 'canvas', { configurable: true, get: ()=>canvas });
	Object.defineProperty(lease, 'drawingBufferWidth', { configurable: true, get: ()=>canvas.width });
	Object.defineProperty(lease, 'drawingBufferHeight', { configurable: true, get: ()=>canvas.height });
	const track = (create, del, withArg)=>{
		const mk = gl[create].bind(gl);
		const rm = gl[del].bind(gl);
		set(create, withArg ? (...a)=>{ const o = mk(...a); if(o){ made.set(o, rm); } return o; } : ()=>{ const o = mk(); if(o){ made.set(o, rm); } return o; });
		// 只删自己建的:图层的贴图也会被引擎当普通贴图删,那是图层的
		set(del, (o)=>{ if(o && made.delete(o)){ rm(o); } });
	};
	CREATES.forEach((k)=>{ if(typeof gl[`create${k}`] === 'function'){ track(`create${k}`, `delete${k}`, k === 'Shader'); } });
	if(typeof gl.fenceSync === 'function'){ track('fenceSync', 'deleteSync', true); }

	const release = ()=>{
		if(dead){
			return;
		}
		dead = true;
		methods.forEach((name)=>{ const v = deadValue(name, gl); set(name, ()=>v); });
		set('getExtension', (name)=>(isLoseExt(name) ? ext : null));   // 引擎收尾时可能再还一次
		if(!gl.isContextLost()){
			made.forEach((rm, o)=>{ try{ rm(o); }catch(e){ /* 已随别的删掉 */ } });
			try{ resetGlState(gl); }catch(e){ entry.broken = true; }
		}
		made.clear();
		layersBusy.forEach((r)=>{ r.busy = false; });
		layersBusy.clear();
		onRelease();
		// 引擎按「上下文丢了」收尾:不再排画面
		try{ canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })); }catch(e){ /* 不影响 */ }
	};
	const ext = { loseContext: release, restoreContext: ()=>{} };
	const getExtension = gl.getExtension.bind(gl);
	set('getExtension', (name)=>(isLoseExt(name) ? ext : getExtension(name)));
	return { lease, canvas, release, layersBusy };
}

const layerKey = (kind, init)=>{
	const i = { ...(init || {}) };
	LAYER_PLACE.forEach((k)=>{ delete i[k]; });
	return `${kind}:${JSON.stringify(Object.keys(i).sort().map((k)=>[k, i[k]]))}`;
};

// session():现在的沉浸会话(没有就返回 null —— 平面窗口里要看得见画布,给真的上下文)
export function createGlPool({ session, doc = (typeof document !== 'undefined' ? document : null) } = {}){
	const entries = [];
	const byCanvas = new WeakMap();    // 画布 → 租约
	const plain = new WeakSet();       // 已有真上下文的画布:再要一次得给回原来那个,不能换成租约
	const leaving = new WeakSet();     // 正在退场的画布:离开页面就可以收回,不用等它自己还
	const byLease = new WeakMap();     // 租约 → 上下文条目
	const byBinding = new WeakMap();   // 绑定 → 上下文条目
	const byLayer = new WeakMap();     // 图层 → 记录

	const dropIdle = ()=>{
		for(let i = entries.length - 1; i >= 0; i -= 1){
			const e = entries[i];
			if(!e.used){
				entries.splice(i, 1);
				try{ const x = e.gl.getExtension('WEBGL_lose_context'); if(x){ x.loseContext(); } }catch(err){ /* 不支持 */ }
			}
		}
	};

	const acquire = (canvas, attrs, realGetContext)=>{
		const has = byCanvas.get(canvas);
		if(has){
			return has;
		}
		if(plain.has(canvas)){
			return null;
		}
		const s = session();
		if(!s || !doc){
			dropIdle();   // 会话已经没了:图层随它释放,闲着的上下文也不用再留
			return null;
		}
		const key = JSON.stringify(Object.entries(attrs || {}).sort());
		for(let i = entries.length - 1; i >= 0; i -= 1){
			if(entries[i].broken || entries[i].gl.isContextLost()){ entries.splice(i, 1); }
		}
		const idle = ()=>entries.find((e)=>!e.used && e.key === key);
		let entry = idle();
		if(!entry){
			// 换模块时旧画布刚离开页面、还没来得及还,新的就来要了:先替它还,免得多建一套上下文与图层
			entries.forEach((e)=>{ if(e.key === key && e.lease && leaving.has(e.lease.canvas) && !e.lease.canvas.isConnected){ e.lease.release(); } });
			entry = idle();
		}
		if(!entry){
			const own = doc.createElement('canvas');
			own.width = 2;
			own.height = 2;
			const gl = realGetContext.call(own, 'webgl2', { ...(attrs || {}), xrCompatible: true });
			if(!gl){
				return null;
			}
			entry = { gl, key, used: false, broken: false, layers: [], binding: null, session: null, lease: null };
			entries.push(entry);
			own.addEventListener('webglcontextlost', ()=>{
				entry.broken = true;
				const l = entry.lease;
				if(l){ l.release(); }
			});
		}
		const made = makeLease(entry, canvas, ()=>{ entry.used = false; entry.lease = null; });
		entry.used = true;
		entry.lease = made;
		byCanvas.set(canvas, made.lease);
		byLease.set(made.lease, entry);
		return made.lease;
	};

	const bindingFor = (s, gl, make)=>{
		const entry = byLease.get(gl);
		if(!entry){
			return make(s, gl);
		}
		if(!entry.binding || entry.session !== s){
			entry.binding = make(s, entry.gl);
			entry.session = s;
			entry.layers = [];
			byBinding.set(entry.binding, entry);
		}
		return entry.binding;
	};

	const layerFor = (binding, kind, init, make)=>{
		const entry = byBinding.get(binding);
		if(!entry || !entry.lease){
			return make(init);
		}
		const key = layerKey(kind, init);
		let rec = entry.layers.find((r)=>!r.busy && r.key === key);
		if(rec){
			Object.keys(rec.initial).forEach((k)=>{ try{ rec.layer[k] = rec.initial[k]; }catch(e){ /* 只读 */ } });
			LAYER_PLACE.forEach((k)=>{ if(init && init[k] !== undefined && init[k] !== null){ rec.layer[k] = init[k]; } });
		}else{
			const layer = make(init);
			const initial = {};
			['fixedFoveation', 'blendTextureSourceAlpha', 'chromaticAberrationCorrection', 'opacity'].forEach((k)=>{
				if(layer[k] !== undefined && layer[k] !== null){ initial[k] = layer[k]; }
			});
			rec = { layer, key, busy: false, initial, entry };
			entry.layers.push(rec);
			byLayer.set(layer, rec);
		}
		rec.busy = true;
		entry.lease.layersBusy.add(rec);
		return rec.layer;
	};

	// 归池返回 true;不是池里的返回 false(照常销毁)
	const layerBack = (layer)=>{
		const rec = byLayer.get(layer);
		if(!rec){
			return false;
		}
		rec.busy = false;
		if(rec.entry.lease){ rec.entry.lease.layersBusy.delete(rec); }
		return true;
	};

	return {
		acquire,
		bindingFor,
		layerFor,
		layerBack,
		owns: (gl)=>byLease.has(gl),
		keepPlain: (canvas)=>{ plain.add(canvas); },
		leaving: (canvas)=>{ leaving.add(canvas); },
		// 页面上还挂着的画布里有没有拿着租约的:会话结束后它在平面窗口里是空白的,要重新挂一次
		onPage: ()=>entries.some((e)=>!!(e.lease && e.lease.canvas && e.lease.canvas.isConnected)),
		stats: ()=>entries.map((e)=>({ used: e.used, key: e.key, layers: e.layers.map((r)=>`${r.key}${r.busy ? ' *' : ''}`) })),
	};
}

// 接到浏览器的接口上:引擎与加载画面的代码都不用改
export function installGlPool(session, win = (typeof window !== 'undefined' ? window : null)){
	const Canvas = win && win.HTMLCanvasElement;
	const Binding = win && win.XRWebGLBinding;
	if(!Canvas || !Binding || !win.Proxy || !win.WebGL2RenderingContext || typeof Binding.prototype.createProjectionLayer !== 'function'){
		return null;
	}
	if(win.__horosaGlPool){
		return win.__horosaGlPool;
	}
	const pool = createGlPool({ session, doc: win.document });
	const getContext = Canvas.prototype.getContext;
	Canvas.prototype.getContext = function(type, attrs){
		if(type === 'webgl2' && this instanceof Canvas){
			const lease = pool.acquire(this, attrs, getContext);
			if(lease){ return lease; }
		}
		const ctx = getContext.apply(this, arguments);
		if(ctx && this instanceof Canvas){ pool.keepPlain(this); }
		return ctx;
	};
	win.XRWebGLBinding = new win.Proxy(Binding, {
		construct: (T, [s, gl])=>pool.bindingFor(s, gl, (a, b)=>new T(a, b)),
	});
	['createProjectionLayer', 'createQuadLayer'].forEach((name)=>{
		const make = Binding.prototype[name];
		if(typeof make === 'function'){
			Binding.prototype[name] = function(init){ return pool.layerFor(this, name, init, (i)=>make.call(this, i)); };
		}
	});
	const Layer = win.XRCompositionLayer;
	if(Layer && typeof Layer.prototype.destroy === 'function'){
		const destroy = Layer.prototype.destroy;
		Layer.prototype.destroy = function(){ return pool.layerBack(this) ? undefined : destroy.call(this); };
	}
	win.__horosaGlPool = pool;
	return pool;
}
