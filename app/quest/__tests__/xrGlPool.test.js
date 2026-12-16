import { createGlPool, installGlPool, resetGlState } from '../xr/glPool';

// 假的 WebGL 2:记下建了什么、删了什么
let made;
let layers;
class FakeGL {
	constructor(canvas, attrs){ this._c = canvas; this.attrs = attrs; this.live = new Set(); this.calls = []; this.lost = false; made.push(this); }
	get canvas(){ return this._c; }
	get drawingBufferWidth(){ return this._c.width; }
	get drawingBufferHeight(){ return this._c.height; }
	isContextLost(){ return this.lost; }
	getParameter(){ return 2; }
	getError(){ return 0; }
	getExtension(n){ return n === 'WEBGL_lose_context' ? { loseContext: ()=>{ this.lost = true; } } : { name: n }; }
	useProgram(p){ this.calls.push(['useProgram', p]); }
}
Object.assign(FakeGL.prototype, { TEXTURE0: 100, FRAMEBUFFER_UNSUPPORTED: 36061 });
['Buffer', 'Texture', 'Framebuffer', 'Renderbuffer', 'Program', 'Shader', 'VertexArray', 'Sampler', 'Query', 'TransformFeedback'].forEach((k)=>{
	FakeGL.prototype[`create${k}`] = function(){ const o = { k }; this.live.add(o); return o; };
	FakeGL.prototype[`delete${k}`] = function(o){ this.calls.push([`delete${k}`, o]); this.live.delete(o); };
});
['bindVertexArray', 'bindTransformFeedback', 'bindFramebuffer', 'bindRenderbuffer', 'activeTexture', 'bindTexture', 'bindSampler', 'bindBuffer', 'disableVertexAttribArray',
	'vertexAttribDivisor', 'vertexAttrib4f', 'bindBufferBase', 'disable', 'enable', 'blendColor', 'blendEquation', 'blendFunc', 'colorMask', 'clearColor', 'clearDepth', 'clearStencil',
	'depthFunc', 'depthMask', 'depthRange', 'cullFace', 'frontFace', 'stencilFunc', 'stencilMask', 'stencilOp', 'polygonOffset', 'sampleCoverage', 'lineWidth', 'viewport', 'scissor',
	'drawBuffers', 'readBuffer', 'pixelStorei', 'hint'].forEach((k)=>{ FakeGL.prototype[k] = function(){}; });

const real = function(type, attrs){ return new FakeGL(this, attrs); };
const cv = ()=>{ const c = document.createElement('canvas'); c.width = 640; c.height = 480; return c; };
const ATTRS = { antialias: true, xrCompatible: true };
const lose = (gl)=>gl.getExtension('WEBGL_lose_context').loseContext();

let session;
beforeEach(()=>{ made = []; layers = 0; session = { id: 1 }; });
const make = ()=>createGlPool({ session: ()=>session, doc: document });
const bind = (pool, gl)=>pool.bindingFor(session, gl, (s, g)=>({ s, g }));
const proj = (pool, b, init = { scaleFactor: 1.5 })=>pool.layerFor(b, 'P', init, ()=>({ n: (layers += 1), fixedFoveation: 0 }));

describe('上下文与图层的回收池', ()=>{
	test('没有会话时不插手(平面窗口里要看得见)', ()=>{
		session = null;
		expect(make().acquire(cv(), ATTRS, real)).toBe(null);
		expect(made.length).toBe(0);
	});

	test('来回换十次模块:上下文与投影层各只建一份', ()=>{
		const pool = make();
		for(let i = 0; i < 10; i += 1){
			const gl = pool.acquire(cv(), ATTRS, real);
			const b = bind(pool, gl);
			const l = proj(pool, b);
			expect(pool.layerBack(l)).toBe(true);
			lose(gl);
		}
		expect(made.length).toBe(1);
		expect(layers).toBe(1);
	});

	test('两份同时用着:各拿各的,不共用', ()=>{
		const pool = make();
		const a = pool.acquire(cv(), ATTRS, real);
		const b = pool.acquire(cv(), ATTRS, real);
		expect(made.length).toBe(2);
		expect(proj(pool, bind(pool, a))).not.toBe(proj(pool, bind(pool, b)));
	});

	test('同一份租约里要两张一样的图层,给两张', ()=>{
		const pool = make();
		const b = bind(pool, pool.acquire(cv(), ATTRS, real));
		expect(proj(pool, b)).not.toBe(proj(pool, b));
	});

	test('规格不同的图层不混用;只是摆放不同的可以', ()=>{
		const pool = make();
		const b = bind(pool, pool.acquire(cv(), ATTRS, real));
		const l = proj(pool, b, { viewPixelWidth: 10, width: 1, space: 's1' });
		pool.layerBack(l);
		expect(proj(pool, b, { viewPixelWidth: 20, width: 1, space: 's1' })).not.toBe(l);
		const again = proj(pool, b, { viewPixelWidth: 10, width: 3, space: 's2' });
		expect(again).toBe(l);
		expect([again.width, again.space]).toEqual([3, 's2']);
	});

	test('上一家改过的注视点设置复位', ()=>{
		const pool = make();
		const b = bind(pool, pool.acquire(cv(), ATTRS, real));
		const l = proj(pool, b);
		l.fixedFoveation = 1;
		pool.layerBack(l);
		expect(proj(pool, b).fixedFoveation).toBe(0);
	});

	test('还的时候把建过的资源删净;不是它建的不删', ()=>{
		const pool = make();
		const gl = pool.acquire(cv(), ATTRS, real);
		const tex = gl.createTexture();
		gl.createBuffer();
		gl.createShader(1);
		gl.deleteTexture({ layerTexture: true });
		expect(made[0].calls.filter((c)=>c[0] === 'deleteTexture').length).toBe(0);
		gl.deleteTexture(tex);
		expect(made[0].live.size).toBe(2);
		lose(gl);
		expect(made[0].live.size).toBe(0);
		expect(made[0].lost).toBe(false);
	});

	test('还掉之后旧引擎再调什么都不起作用,并收到「上下文丢了」', ()=>{
		const pool = make();
		const c = cv();
		const onLost = jest.fn();
		c.addEventListener('webglcontextlost', onLost);
		const gl = pool.acquire(c, ATTRS, real);
		lose(gl);
		expect(onLost).toHaveBeenCalledTimes(1);
		const n = made[0].calls.length;
		gl.useProgram({});
		expect(made[0].calls.length).toBe(n);
		expect(gl.createTexture()).toBe(null);
		expect(gl.isContextLost()).toBe(true);
		lose(gl);
		expect(onLost).toHaveBeenCalledTimes(1);
	});

	test('旧租约还着,后来的租约照常能用', ()=>{
		const pool = make();
		const a = pool.acquire(cv(), ATTRS, real);
		lose(a);
		const b = pool.acquire(cv(), ATTRS, real);
		b.createTexture();
		a.createTexture();
		expect(made[0].live.size).toBe(1);
		expect(b.isContextLost()).toBe(false);
	});

	test('租约看起来是自己那张画布的上下文', ()=>{
		const pool = make();
		const c = cv();
		const gl = pool.acquire(c, ATTRS, real);
		expect(gl instanceof FakeGL).toBe(true);
		expect(gl.canvas).toBe(c);
		expect([gl.drawingBufferWidth, gl.drawingBufferHeight]).toEqual([640, 480]);
		expect(gl.TEXTURE0).toBe(100);
		expect(pool.acquire(c, ATTRS, real)).toBe(gl);
		expect(pool.owns(gl)).toBe(true);
	});

	test('真的丢了上下文:租约作废,下一家拿新的', ()=>{
		const pool = make();
		const gl = pool.acquire(cv(), ATTRS, real);
		made[0].lost = true;
		made[0]._c.dispatchEvent(new Event('webglcontextlost'));
		expect(gl.isContextLost()).toBe(true);
		pool.acquire(cv(), ATTRS, real);
		expect(made.length).toBe(2);
	});

	test('换了会话:图层重建(旧的随会话没了)', ()=>{
		const pool = make();
		const a = pool.acquire(cv(), ATTRS, real);
		proj(pool, bind(pool, a));
		lose(a);
		session = { id: 2 };
		proj(pool, bind(pool, pool.acquire(cv(), ATTRS, real)));
		expect(layers).toBe(2);
	});

	test('会话没了:闲着的上下文真丢掉', ()=>{
		const pool = make();
		lose(pool.acquire(cv(), ATTRS, real));
		session = null;
		pool.acquire(cv(), ATTRS, real);
		expect(made[0].lost).toBe(true);
		expect(pool.stats().length).toBe(0);
	});

	test('页面上还挂着借来的画布时说得出来', ()=>{
		const pool = make();
		const c = cv();
		const gl = pool.acquire(c, ATTRS, real);
		expect(pool.onPage()).toBe(false);
		document.body.appendChild(c);
		expect(pool.onPage()).toBe(true);
		lose(gl);
		expect(pool.onPage()).toBe(false);
		c.remove();
	});
});

describe('接到浏览器接口上', ()=>{
	const fakeWin = ()=>{
		class Canvas {}
		Canvas.prototype.getContext = function(type, attrs){ return type === 'webgl2' ? new FakeGL(document.createElement('canvas'), attrs) : `real:${type}`; };
		class CompositionLayer { destroy(){ this.gone = true; } }
		class Binding { constructor(s, gl){ this.s = s; this.gl = gl; } createProjectionLayer(){ return new CompositionLayer(); } createQuadLayer(){ return new CompositionLayer(); } }
		return { HTMLCanvasElement: Canvas, XRWebGLBinding: Binding, XRCompositionLayer: CompositionLayer, WebGL2RenderingContext: FakeGL, Proxy, document: { createElement: ()=>{ const c = new Canvas(); c.addEventListener = ()=>{}; return c; } } };
	};

	test('绑定收到的是真的上下文;图层销毁改为归池;别的上下文照旧', ()=>{
		const win = fakeWin();
		installGlPool(()=>session, win);
		const c = new win.HTMLCanvasElement();
		c.dispatchEvent = ()=>{};
		expect(new win.HTMLCanvasElement().getContext('2d')).toBe('real:2d');
		const gl = c.getContext('webgl2', ATTRS);
		const b = new win.XRWebGLBinding(session, gl);
		expect(b.gl).toBe(made[0]);
		const l = b.createProjectionLayer({ scaleFactor: 1 });
		l.destroy();
		expect(l.gone).toBe(undefined);
		expect(b.createProjectionLayer({ scaleFactor: 1 })).toBe(l);
	});

	test('平面窗口里的上下文:绑定与销毁照旧', ()=>{
		const win = fakeWin();
		let s = null;
		installGlPool(()=>s, win);
		const gl = new win.HTMLCanvasElement().getContext('webgl2', ATTRS);
		s = session;
		const l = new win.XRWebGLBinding(session, gl).createProjectionLayer({});
		l.destroy();
		expect(l.gone).toBe(true);
	});

	test('浏览器没有投影层接口:不装', ()=>{
		const win = fakeWin();
		delete win.XRWebGLBinding.prototype.createProjectionLayer;
		expect(installGlPool(()=>session, win)).toBe(null);
	});
});

describe('进沉浸之前就画着的那一页', ()=>{
	const Canvas = class { constructor(){ this.width = 4; this.height = 4; this.on = {}; } addEventListener(){} dispatchEvent(){} getContext(type){ return type === 'webgl2' ? (this.gl = this.gl || new FakeGL(this, {})) : { two: true }; } };
	const win = ()=>({ HTMLCanvasElement: class extends Canvas {}, XRWebGLBinding: class { createProjectionLayer(){ return {}; } }, Proxy, WebGL2RenderingContext: FakeGL, document: { createElement: ()=>new Canvas() } });

	test('会话开了之后引擎再要一次上下文:给回原来那个真的,不换成租约', ()=>{
		let s = null;
		const w = win();
		const pool = installGlPool(()=>s, w);
		const c = new w.HTMLCanvasElement();
		const before = c.getContext('webgl2');
		expect(pool.owns(before)).toBe(false);
		s = { id: 1 };
		expect(c.getContext('webgl2')).toBe(before);
		expect(pool.stats()).toEqual([]);
		const later = new w.HTMLCanvasElement().getContext('webgl2');
		expect(pool.owns(later)).toBe(true);
	});
});

test('换模块时旧画布已离开页面、还没来得及还:新的来要就先收回,不多建一套;还在页面上的不收', ()=>{
	const pool = make();
	const a = cv();
	document.body.appendChild(a);
	const old = pool.acquire(a, ATTRS, real);
	pool.leaving(a);
	const other = pool.acquire(cv(), ATTRS, real);
	expect(made.length).toBe(2);
	lose(other);
	const busy = pool.acquire(cv(), ATTRS, real);
	a.remove();
	const next = pool.acquire(cv(), ATTRS, real);
	expect(made.length).toBe(2);
	expect(old.isContextLost()).toBe(true);
	expect(next.isContextLost()).toBe(false);
	expect(busy.isContextLost()).toBe(false);
});

test('状态复位:上一家动过的开关、混合、深度、传图设置都回到刚建好的样子', ()=>{
	const calls = [];
	const gl = new Proxy({}, { get: (t, k)=>(k === 'getParameter' ? ()=>2 : k === 'getError' ? ()=>0 : /^[A-Z0-9_]+$/.test(String(k)) ? (k === 'TEXTURE0' ? 100 : k) : (...a)=>{ calls.push([k, ...a].join(' ')); }) });
	resetGlState(gl);
	['BLEND', 'CULL_FACE', 'DEPTH_TEST', 'SCISSOR_TEST', 'STENCIL_TEST', 'POLYGON_OFFSET_FILL', 'RASTERIZER_DISCARD'].forEach((c)=>expect(calls).toContain(`disable ${c}`));
	['useProgram ', 'depthMask true', 'depthFunc LESS', 'colorMask true true true true', 'blendFunc ONE ZERO', 'pixelStorei UNPACK_FLIP_Y_WEBGL false', 'pixelStorei UNPACK_PREMULTIPLY_ALPHA_WEBGL false',
		'bindFramebuffer FRAMEBUFFER ', 'bindVertexArray ', 'activeTexture 101', 'bindTexture TEXTURE_2D ', 'disableVertexAttribArray 1', 'stencilMask 4294967295'].forEach((c)=>expect(calls).toContain(c));
	expect(calls.filter((c)=>/^activeTexture/.test(c)).pop()).toBe('activeTexture 100');
});
