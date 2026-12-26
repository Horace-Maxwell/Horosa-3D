// 显卡上下文与画面图层的回收池(只在沉浸会话里用)。
// 头显浏览器每建一张合成图层就占住一份显存,图层销毁、上下文丢掉、垃圾回收都不归还,直到会话结束(头显实测:
// 一张 1.5 倍投影层约 150 MB,换一次模块连引擎带加载画面约丢 180 MB,换十来次系统就把浏览器杀掉)。
// 整个应用只开一个会话,所以图层只能循环用;图层认上下文,上下文也得一起循环用。
// 做法:会话期间申请 WebGL 上下文的,拿到的是一份「租约」—— 用起来和真的上下文一样;还的时候(丢上下文)把这份租约
// 建过的显卡资源删净、状态复位,上下文留给下一个。还掉之后旧引擎再调什么都不起作用,弄不脏后来的。
// 换走的模块想留着渲染器与贴图、下回接着用(见 keep.js):租约先「睡下」(sleep)—— 建过的都留在显卡上,上下文与图层照样让给下一个;
// 轮回来再「叫醒」(wake)。睡着的只许问、只许删;往里写过一笔就算弄脏了,叫不醒,由那边整个重做。
const CREATES = ['Buffer', 'Texture', 'Framebuffer', 'Renderbuffer', 'Program', 'Shader', 'VertexArray', 'Sampler', 'Query', 'TransformFeedback'];
const LAYER_PLACE = ['space', 'transform', 'width', 'height'];   // 摆在哪、多大:建好之后还能改,不算图层的规格

// WebGL 2 的状态回到刚建好的样子。drain = 把积着的错误取走(要等显卡答一回;换手时不等)
export function resetGlState(gl, { drain = true } = {}){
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
	for(let i = 0; drain && i < 16 && gl.getError(); i += 1){ /* 把旧租约留下的错误取走 */ }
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

// 睡着的租约:问的、删自己东西的照旧;动到资源本身的(建、传、改参数、画)记一笔「弄脏了」;其余(绑定、开关)悄悄不做 —— 叫醒时本来就要整个复位
const ASLEEP_OK = /^(get|is|delete|checkFramebufferStatus$)/;
const ASLEEP_DIRTY = /^(create|fence|shaderSource|compile|link|attach|detach|bindAttribLocation|transformFeedbackVaryings|uniform|vertexAttrib|enableVertex|disableVertex|tex|copy|compressed|generateMipmap|buffer|framebuffer|renderbuffer|invalidate|blit|sampler|draw(?!Buffers)|clear$|clearBuffer|readPixels)/;

const isLoseExt = (name)=>String(name).toUpperCase() === 'WEBGL_LOSE_CONTEXT';

function makeLease(entry, canvas, onRelease){
	const gl = entry.gl;
	const proto = Object.getPrototypeOf(gl);
	const lease = Object.create(proto);   // instanceof 照样成立;常量从原型上取
	const made = new Map();               // 建过还没删的显卡资源 → 用什么删
	const layersBusy = new Set();
	const methods = [];
	let dead = false;
	let asleep = null;                   // 睡下时换掉的那些方法:名字 → 原来的
	let dirty = '';                      // 睡着时被谁写过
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
				set: (v)=>{ if(!dead && !asleep){ gl[name] = v; } },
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

	const freeLayers = ()=>{ layersBusy.forEach((r)=>{ r.busy = false; }); layersBusy.clear(); };
	const release = ()=>{
		if(dead){
			return;
		}
		dead = true;
		const slept = !!asleep;
		asleep = null;
		methods.forEach((name)=>{ const v = deadValue(name, gl); set(name, ()=>v); });
		set('getExtension', (name)=>(isLoseExt(name) ? ext : null));   // 引擎收尾时可能再还一次
		if(!gl.isContextLost()){
			made.forEach((rm, o)=>{ try{ rm(o); }catch(e){ /* 已随别的删掉 */ } });
			// 睡着时还的:上下文这会儿在别人手里,只删自己的东西,状态不碰
			if(!slept){ try{ resetGlState(gl); }catch(e){ entry.broken = true; } }
		}
		made.clear();
		if(slept){ entry.sleepers.delete(me); }else{ freeLayers(); onRelease(); }
		// 引擎按「上下文丢了」收尾:不再排画面
		try{ canvas.dispatchEvent(new Event('webglcontextlost', { cancelable: true })); }catch(e){ /* 不影响 */ }
	};
	const ext = { loseContext: release, restoreContext: ()=>{} };
	const getExtension = gl.getExtension.bind(gl);
	set('getExtension', (name)=>(isLoseExt(name) ? ext : getExtension(name)));
	// 睡下:资源留着,上下文、图层让出来
	const sleep = ()=>{
		if(dead || asleep || entry.lease !== me || entry.broken || gl.isContextLost()){ return false; }
		try{ resetGlState(gl, { drain: false }); }catch(e){ entry.broken = true; return false; }
		asleep = new Map();
		dirty = '';
		methods.forEach((name)=>{
			if(ASLEEP_OK.test(name)){ return; }
			const v = deadValue(name, gl), writes = ASLEEP_DIRTY.test(name);
			asleep.set(name, lease[name]);
			set(name, writes ? ()=>{ dirty = dirty || name; return v; } : ()=>v);
		});
		freeLayers();
		entry.sleepers.add(me);
		onRelease();
		return true;
	};
	// 叫醒:谁都没在用、没弄脏、上下文还在,才接着用原来那一套
	const wake = ()=>{
		if(dead || !asleep || dirty || entry.broken || gl.isContextLost()){ return false; }
		if(entry.lease){ return false; }
		asleep.forEach((fn, name)=>set(name, fn));
		asleep = null;
		entry.sleepers.delete(me);
		entry.used = true;
		entry.lease = me;
		return true;
	};
	const me = { lease, canvas, release, layersBusy, sleep, wake, get made(){ return made.size; }, get asleep(){ return !!asleep; }, get dirty(){ return dirty; }, get sound(){ return !dead && !dirty && !entry.broken && !gl.isContextLost(); } };
	return me;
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
	const records = new WeakMap();     // 租约 → 它的那份记录(睡下、叫醒)

	// 旧画布已经离开页面、只是还没来得及还:替它还
	const evict = (e)=>{ if(e.lease && leaving.has(e.lease.canvas) && !e.lease.canvas.isConnected){ e.lease.release(); } };
	const dropIdle = ()=>{
		for(let i = entries.length - 1; i >= 0; i -= 1){
			const e = entries[i];
			if(!e.used){
				entries.splice(i, 1);
				Array.from(e.sleepers).forEach((l)=>l.release());
				try{ const x = e.gl.getExtension('WEBGL_lose_context'); if(x){ x.loseContext(); } }catch(err){ /* 不支持 */ }
			}
		}
	};

	const keyOf = (attrs)=>JSON.stringify(Object.entries(attrs || {}).sort());
	const enter = (gl, key, canvas)=>{
		const entry = { gl, key, used: false, broken: false, layers: [], binding: null, session: null, lease: null, sleepers: new Set() };
		entries.push(entry);
		canvas.addEventListener('webglcontextlost', ()=>{
			entry.broken = true;
			const l = entry.lease, s = session();
			Array.from(entry.sleepers).forEach((x)=>x.release());
			if(!l){ return; }
			l.release();
			// 正用着的显卡上下文真被系统收走了:沉浸里已经画不出东西,留着会话就是一片停住的黑。结束它,重新打开即可
			if(s && typeof s.end === 'function'){ Promise.resolve(s.end()).catch(()=>{}); }
		});
		return entry;
	};
	// 启动脚本的加载画面(site/xr-boot.js)赶在池子装上之前就画着,用的是自己建的上下文与图层。它画完了交进来,换模块的加载画面接着用同一套:
	// 图层建一张多占一份,销毁也不还。图层这会儿可能还挂在会话上(加载画面盖着新引擎的那几帧):给别人之前当场看一眼
	const take = ({ gl, attrs, session: s, binding, layer, kind = 'createProjectionLayer', init })=>{
		if(!s || s !== session() || !gl || !binding || !layer || gl.isContextLost() || byLease.has(gl)){ return false; }
		try{ resetGlState(gl, { drain: false }); }catch(e){ return false; }
		const entry = enter(gl, keyOf(attrs), gl.canvas);
		entry.binding = binding;
		entry.session = s;
		byBinding.set(binding, entry);
		const shown = ()=>Array.prototype.indexOf.call((s.renderState && s.renderState.layers) || [], layer) >= 0;
		const rec = { layer, key: layerKey(kind, init), busy: false, shown, initial: typeof layer.opacity === 'number' ? { opacity: 1 } : {}, entry };
		entry.layers.push(rec);
		byLayer.set(layer, rec);
		return true;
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
		const key = keyOf(attrs);
		for(let i = entries.length - 1; i >= 0; i -= 1){
			if(entries[i].broken || entries[i].gl.isContextLost()){ entries.splice(i, 1); }
		}
		const idle = ()=>entries.find((e)=>!e.used && e.key === key);
		let entry = idle();
		if(!entry){
			// 换模块时旧画布刚离开页面、还没来得及还,新的就来要了:先替它还,免得多建一套上下文与图层
			entries.forEach((e)=>{ if(e.key === key){ evict(e); } });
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
			entry = enter(gl, key, own);
		}
		const made = makeLease(entry, canvas, ()=>{ entry.used = false; entry.lease = null; });
		entry.used = true;
		entry.lease = made;
		byCanvas.set(canvas, made.lease);
		byLease.set(made.lease, entry);
		records.set(made.lease, made);
		return made.lease;
	};
	const wake = (gl)=>{ const r = records.get(gl), e = byLease.get(gl); if(!r || !r.asleep){ return false; } evict(e); return r.wake(); };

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
		let rec = entry.layers.find((r)=>!r.busy && r.key === key && !(r.shown && r.shown()));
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
		take,
		bindingFor,
		layerFor,
		layerBack,
		// 此刻真有沉浸会话开着(池子一打开应用就装上,装了不等于在沉浸里)
		live: ()=>!!session(),
		owns: (gl)=>byLease.has(gl),
		// 留着的模块:睡下(资源留着、上下文让出来)、叫醒、还好好的没有(见 keep.js)
		sleep: (gl)=>{ const r = records.get(gl); return !!r && r.sleep(); },
		wake,
		sound: (gl)=>{ const r = records.get(gl); return !!r && r.sound; },
		// 这张画布要到过上下文没有(租约或真的):没有的话别去问它,一问就现建一个
		has: (canvas)=>byCanvas.has(canvas) || plain.has(canvas),
		keepPlain: (canvas)=>{ plain.add(canvas); },
		leaving: (canvas)=>{ leaving.add(canvas); },
		// 页面上还挂着的画布里有没有拿着租约的:会话结束后它在平面窗口里是空白的,要重新挂一次
		onPage: ()=>entries.some((e)=>[e.lease, ...e.sleepers].some((l)=>!!(l && l.canvas && l.canvas.isConnected))),
		// made / sleepers:正用着的、睡着的各建着多少件显卡资源(来回换多少次都该是那么多)
		stats: ()=>entries.map((e)=>({ used: e.used, key: e.key, layers: e.layers.map((r)=>`${r.key}${r.busy ? ' *' : ''}`), made: e.lease ? e.lease.made : 0, sleepers: Array.from(e.sleepers).map((l)=>({ made: l.made, dirty: l.dirty })) })),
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
