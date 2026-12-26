import { createGlPool, installGlPool, resetGlState } from '../xr/glPool';
import { contextOf } from '../xr/releaseGl';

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
	getProgramParameter(){ return 'linked'; }
	useProgram(p){ this.calls.push(['useProgram', p]); }
	bufferData(...a){ this.calls.push(['bufferData', ...a]); }
	uniform1f(...a){ this.calls.push(['uniform1f', ...a]); }
	drawArrays(...a){ this.calls.push(['drawArrays', ...a]); }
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

	test('要到过上下文没有:没要过的画布问一句就知道,不会因此现建一个', ()=>{
		const pool = make(), never = cv(), leased = cv(), flat = cv();
		never.getContext = jest.fn(()=>new FakeGL(never)); leased.getContext = jest.fn(()=>'租约');
		pool.acquire(leased, ATTRS, real);
		expect([pool.has(never), pool.has(leased), pool.has(flat)]).toEqual([false, true, false]);
		window.__horosaGlPool = pool;
		try{
			expect(contextOf(never)).toBe(null); expect(never.getContext).not.toHaveBeenCalled();
			expect(contextOf(leased)).toBe('租约');
			expect(contextOf(null)).toBe(null);
			delete window.__horosaGlPool; flat.getContext = jest.fn(()=>'真的'); expect(contextOf(flat)).toBe('真的');      // 没有回收池(平面页面):照旧直接问
		}finally{ delete window.__horosaGlPool; }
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

	test('沉浸里正用着的上下文真丢了:结束会话,不留一片停住的黑;没人用的、平面窗口里的不管', ()=>{
		const pool = make(), end = jest.fn(()=>Promise.reject(new Error('已经结束')));
		session = { id: 1, end };
		const gl = pool.acquire(cv(), ATTRS, real);
		lose(gl);                                                       // 换模块时的「丢」是还回来,不是真丢
		expect(end).not.toHaveBeenCalled();
		made[0]._c.dispatchEvent(new Event('webglcontextlost'));        // 没人用着
		expect(end).not.toHaveBeenCalled();
		pool.acquire(cv(), ATTRS, real);
		const own = made[made.length - 1];
		own.lost = true; own._c.dispatchEvent(new Event('webglcontextlost'));
		expect(end).toHaveBeenCalledTimes(1);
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

describe('睡下与叫醒(换走的模块留着渲染器与贴图)', ()=>{
	const lend = (pool, c = cv())=>pool.acquire(c, ATTRS, real);

	test('启动时的加载画面交进来:换下来以后,下一份加载画面用的还是那一套,不多建;换了会话、丢了上下文、重复交的不收', ()=>{
		const pool = make(), P = { xrCompatible: true, antialias: false }, init = { colorFormat: 1, depthFormat: 0, scaleFactor: 1 };
		const c = cv(), gl = new FakeGL(c, P), layer = { n: 'boot', opacity: 0.1 }, other = session = { id: 1, renderState: { layers: ['E', null] } }, binding = { s: session, g: gl }, give = (more = {})=>pool.take({ gl, attrs: P, session, binding, layer, init, ...more });
		expect(give({ session: { id: 2 } })).toBe(false);
		expect(give({ gl: null })).toBe(false);
		expect(give({ gl: Object.assign(new FakeGL(cv(), P), { lost: true }) })).toBe(false);
		expect(give()).toBe(true);
		const n = made.length, next = ()=>{ const g = pool.acquire(cv(), { antialias: false, xrCompatible: true }, real), b = pool.bindingFor(session, g, ()=>'另建'); return { g, b, l: pool.layerFor(b, 'createProjectionLayer', { ...init }, ()=>({ n: '另建' })) }; };
		other.renderState.layers[1] = layer;
		const early = next();      // 还挂在会话上:图层不能给别人
		expect([made.length, early.b === binding, early.l.n]).toEqual([n, true, '另建']);
		pool.layerBack(early.l); lose(early.g);
		other.renderState = { layers: ['E'] };      // 一换下来就能用,不等会话管家两秒后的清扫
		const later = next();
		expect([made.length, later.l === layer, layer.opacity]).toEqual([n, true, 1]);
		expect(pool.take({ gl: later.g, attrs: P, session, binding, layer, init })).toBe(false);
	});

	test('睡下:建过的都还在显卡上,上下文与投影层让给下一个;轮回来叫醒,方法照旧管用', ()=>{
		const pool = make(), a = lend(pool), tex = a.createTexture(), layer = proj(pool, bind(pool, a));
		expect(pool.sleep(a)).toBe(true); expect(pool.sleep(a)).toBe(false);
		expect(made[0].live.has(tex)).toBe(true); expect(a.isContextLost()).toBe(false); expect(a.getProgramParameter({})).toBe('linked');
		const b = lend(pool);
		expect(made.length).toBe(1); expect(proj(pool, bind(pool, b))).toBe(layer); expect(layers).toBe(1);
		expect(pool.wake(a)).toBe(false);                       // 别人正用着
		b.createBuffer(); expect(pool.sleep(b)).toBe(true);
		expect(pool.stats()[0]).toMatchObject({ used: false, made: 0, sleepers: [{ made: 1, dirty: '' }, { made: 1, dirty: '' }] });
		expect(pool.wake(a)).toBe(true); expect(pool.sound(a)).toBe(true);
		expect(proj(pool, bind(pool, a))).toBe(layer);
		const n = made[0].calls.length; a.useProgram(null); a.bufferData(1, 2); expect(made[0].calls.length).toBe(n + 2);
		expect(a.createTexture()).toBeTruthy(); expect(pool.stats()[0].made).toBe(2);
	});

	test('来回换四十五次:上下文、投影层各一份,资源不见多', ()=>{
		const pool = make(), all = [lend(pool)]; all[0].createTexture(); pool.sleep(all[0]);
		for(let k = 1; k < 3; k += 1){ all.push(lend(pool)); all[k].createTexture(); pool.sleep(all[k]); }
		for(let i = 0; i < 45; i += 1){
			const gl = all[i % 3]; expect(pool.wake(gl)).toBe(true);
			proj(pool, bind(pool, gl)); const rt = gl.createFramebuffer(); gl.deleteFramebuffer(rt); expect(pool.sleep(gl)).toBe(true);
		}
		expect([made.length, layers, made[0].live.size]).toEqual([1, 1, 3]);
	});

	test('睡着时:绑定、开关悄悄不做;写过一笔(建、传、改参数、画)就叫不醒;删自己的照删', ()=>{
		const writes = { createTexture: null, bufferData: undefined, uniform1f: undefined, drawArrays: undefined };
		Object.keys(writes).forEach((name)=>{
			const pool = make(), a = lend(pool), tex = a.createTexture(), own = made[made.length - 1];
			pool.sleep(a); const n = own.calls.length;
			a.useProgram({}); a.bindTexture(1, tex); a.enable(1); expect(pool.sound(a)).toBe(true);
			a.deleteTexture(tex); expect(own.live.size).toBe(0);
			expect(a[name](1)).toEqual(writes[name]); expect(own.calls.filter((c)=>c[0] === name)).toHaveLength(0); expect(own.calls.length).toBe(n + 1);
			expect(pool.sound(a)).toBe(false); expect(pool.wake(a)).toBe(false); expect(pool.stats()[0].sleepers[0].dirty).toBe(name);
		});
	});

	test('睡着时真的还掉:只删自己的,正用着的那一家的状态与图层不碰', ()=>{
		const pool = make(), a = lend(pool); a.createTexture(); pool.sleep(a);
		const b = lend(pool), mine = b.createTexture(), layer = proj(pool, bind(pool, b)), touched = jest.spyOn(made[0], 'enable');
		lose(a);
		expect(Array.from(made[0].live)).toEqual([mine]); expect(touched).not.toHaveBeenCalled(); expect(a.isContextLost()).toBe(true);
		expect(pool.stats()[0]).toMatchObject({ used: true, sleepers: [] }); expect(pool.stats()[0].layers).toHaveLength(1); expect(proj(pool, bind(pool, b))).not.toBe(layer);      // 那张还占着
		expect(pool.wake(a)).toBe(false); expect(pool.sleep(a)).toBe(false); expect(b.isContextLost()).toBe(false);
	});

	test('上一家正在退场、还没来得及还:叫醒时替它还;还在页面上的不收', ()=>{
		const pool = make(), a = lend(pool); pool.sleep(a);
		const c = cv(); document.body.appendChild(c); const b = lend(pool, c); pool.leaving(c);
		expect(pool.wake(a)).toBe(false); expect(b.isContextLost()).toBe(false);
		c.remove(); expect(pool.wake(a)).toBe(true); expect(b.isContextLost()).toBe(true); expect(pool.stats()[0]).toMatchObject({ used: true, sleepers: [] });
	});

	test('上下文真的丢了:睡着的一起作废;没人正用着就不结束会话', ()=>{
		const end = jest.fn(()=>Promise.resolve()); session = { id: 1, end };
		const pool = make(), a = lend(pool), onLost = jest.fn(), gone = ()=>{ made[0].lost = true; made[0]._c.dispatchEvent(new Event('webglcontextlost')); };
		a.canvas.addEventListener('webglcontextlost', onLost); pool.sleep(a); gone();
		expect(onLost).toHaveBeenCalledTimes(1); expect(end).not.toHaveBeenCalled(); expect(pool.sound(a)).toBe(false); expect(pool.wake(a)).toBe(false);
		lend(pool); expect(made.length).toBe(2);
		const two = make(); made = []; const x = lend(two); two.sleep(x); const y = lend(two); gone();
		expect([x.isContextLost(), y.isContextLost()]).toEqual([true, true]); expect(end).toHaveBeenCalledTimes(1);
	});

	test('会话没了:睡着的随闲着的上下文一起丢;平面上还挂着的画布说得出来', ()=>{
		const pool = make(), c = cv(), a = lend(pool, c); document.body.appendChild(c); pool.sleep(a);
		expect(pool.onPage()).toBe(true); c.remove(); expect(pool.onPage()).toBe(false);
		session = null; lend(pool);
		expect(made[0].lost).toBe(true); expect(pool.sound(a)).toBe(false); expect(pool.stats()).toEqual([]);
	});

	test('不是池里的上下文:睡不下、叫不醒', ()=>{ const pool = make(), gl = new FakeGL(cv(), {}); expect([pool.sleep(gl), pool.wake(gl), pool.sound(gl)]).toEqual([false, false, false]); });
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
