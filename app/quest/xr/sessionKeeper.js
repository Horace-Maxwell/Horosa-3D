// 会话管家:整个应用从头到尾只开一个沉浸会话,换模块时交给下一个渲染引擎。
//
// 为什么:装好的头显应用(沉浸启动的 PWA)里,沉浸会话一结束系统就把整个应用关掉 —— 浏览器日志
// 「cr_XRActivity: terminate! … WebXRCustomTabActivity finish!」,在会话进入 EXITING 后几毫秒内发生,
// 哪怕新会话的申请早已发出。所以换模块不能「结束旧会话 → 开新会话」,只能一直用同一个会话。
//
// 怎么做:渲染引擎退出时最终都调 session.end(),收尾都挂在会话的 end 事件上。管家接管这个会话:
//   - 引擎在租期内挂的事件监听、申请的逐帧回调都记账;
//   - 换模块前 park():下一次 end() 不真结束,而是先挂上管家自己的图层画黑底加载点(会话不断帧),
//     再只把「结束」发给旧引擎登记过的 end 监听(引擎照常收尾、还原画面),然后撤掉它剩下的监听与逐帧回调;
//   - 新模块的引擎来申请会话时,把同一个会话交给它(新租期),补发一次输入源变化让它认上手柄。
// 头显实测(Quest 3 浏览器 157):同一会话里投影层 → baseLayer → baseLayer → 投影层逐个换上不断帧;
// 已换下的图层所在上下文丢掉也不结束会话。
//
// createSessionKeeper(opts) →
//   xr            给引擎用的「xr」:requestSession 停着的会话就交出,否则真申请(功能取并集);
//                 picture() = 加载画面画了几帧(没在画 = null)、holding() = 手里的会话(没有 = null) —— 新模块备料照它们的节拍走(见 pace.js)
//   park()        换模块:下一次 end() 改为交还(会话不结束);当前没有会话返回 false
//   unpark()      取消上面这一步(退出没走成时)
//   adopt(session, painter)  接手启动脚本开好的会话(见 site/xr-boot.js):当作停着的,等第一个模块的引擎来要
//   endForReal()  真的结束会话(应用卸载 / 新模块载入失败 / 等太久)
//   state         'none' | 'live' | 'parked'
//   session
import { L } from '../questI18n';
import { steadySession } from './steadyPinch';
import { notePicture } from './slowLog';

// layers:合成层(见 compLayers)要在会话建立时就请求;开了之后引擎走投影层
export const KEEP_SESSION_INIT = { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'layers'] };
// 最后一道保险:新模块这么久还没接手就真结束。要比应用自己的兜底(90 秒没进展换天文馆、再不行说明原因)加起来更长,不然抢在它前面把应用关了
export const PARK_TIMEOUT_MS = 240000;
const COVER_FRAMES = 5;           // 新引擎画过这么多帧才撤掉盖在上面的加载画面;最多盖这么久
const COVER_FADE = 8;            // 撤的时候这么多帧化掉
const COVER_MS = 1500;            // 从新引擎挂上自己的图层算起;一直没挂上的,到 PAINTER_RELEASE_MS 也不再等
export const LAYER_SWEEP_MS = 2000;        // 换下来的投影层过这么久销毁(等新的一层真换上)
export const FRAME_CRASHES = 45;           // 同一个逐帧回调连着出错这么多帧:这一页画不下去了
export const PAINTER_READY_MS = 1000;      // 管家图层换上后最多等这么久的一帧,再让旧引擎收尾
export const PAINTER_RELEASE_MS = 10000;   // 交给新引擎后,新引擎一直没换上自己的图层,管家最多再画这么久

// 经管家交接过的会话(引擎据此补发一次「输入源变化」,见 replayInputSources)
const relayed = typeof WeakSet === 'function' ? new WeakSet() : null;
export function isRelayedSession(session){
	return !!(relayed && session && typeof session === 'object' && relayed.has(session));
}

// 交接时补发一次「输入源变化」:three 只靠 inputsourceschange 认手柄 / 手,不读会话里已有的输入源;
// 交来的会话早就连上手柄、事件早发过了 —— 不补,换模块后射线、扳机、捏合全都没反应。
// 引擎对已认过的输入源会跳过,补发不会重复建手柄。
export function replayInputSources(session){
	const srcs = session && session.inputSources ? Array.from(session.inputSources) : [];
	if(!srcs.length || typeof session.dispatchEvent !== 'function'){
		return false;
	}
	let ev = null;
	try{
		ev = new XRInputSourcesChangeEvent('inputsourceschange', { session, added: srcs, removed: [] });
	}catch(e){
		ev = new Event('inputsourceschange');
		Object.defineProperties(ev, { session: { value: session }, added: { value: srcs }, removed: { value: [] } });
	}
	session.dispatchEvent(ev);
	return true;
}

// 加载点:每只眼视口中央一排三个小方块,按相位依次明暗(只用 scissor + clear,不要着色器)
export function loadingDots(t, viewport){
	const s = Math.max(2, Math.round(Math.min(viewport.width, viewport.height) * 0.012));
	const gap = s * 2;
	const cx = viewport.x + viewport.width / 2;
	const cy = viewport.y + viewport.height / 2;
	return [-1, 0, 1].map((k, i)=>{
		const phase = (t / 1000) * 2 * Math.PI * 0.8 - i * 0.9;
		const level = 0.12 + 0.22 * (0.5 + 0.5 * Math.sin(phase));
		return { x: Math.round(cx + k * gap - s / 2), y: Math.round(cy - s / 2), w: s, h: s, level };
	});
}

// 申请参数取并集:先开会话的模块要替后开的模块把功能一起要上(会话一旦开了就加不了功能)
export function mergeSessionInit(base, extra){
	const uniq = (a, b)=>Array.from(new Set([...(a || []), ...(b || [])]));
	const out = { ...(base || {}), ...(extra || {}) };
	const required = uniq(base && base.requiredFeatures, extra && extra.requiredFeatures);
	const optional = uniq(base && base.optionalFeatures, extra && extra.optionalFeatures).filter((f)=>required.indexOf(f) < 0);
	if(required.length){ out.requiredFeatures = required; }else{ delete out.requiredFeatures; }
	out.optionalFeatures = optional;
	return out;
}

function endEventFor(session){
	try{
		return new XRSessionEvent('end', { session });
	}catch(e){
		const ev = typeof Event === 'function' ? new Event('end') : { type: 'end' };
		try{ Object.defineProperty(ev, 'session', { value: session }); }catch(err){ /* 只读也无妨 */ }
		return ev;
	}
}

function callListener(l, session, ev){
	try{
		if(typeof l.fn === 'function'){
			l.fn.call(session, ev);
		}else if(l.fn && typeof l.fn.handleEvent === 'function'){
			l.fn.handleEvent(ev);
		}
	}catch(e){ /* 旧引擎收尾出错不影响交接 */ }
}

// 加载画面两帧之间隔了多久,记最长的一回(系统菜单盖着、头显摘下时本来就不画,不算)
function pictureGap(api, last, session){
	const t = typeof performance !== 'undefined' ? performance.now() : Date.now();
	if(session.visibilityState && session.visibilityState !== 'visible'){ return 0; }
	if(last && t - last > api.gap){ api.gap = t - last; }
	return t;
}

// 管家自己的画法:引擎都撒手的这段时间往会话里画黑底加载点(长时间不出帧,头显可能显示系统等待画面或判应用无响应)。
// 会话开了 layers 功能(baseLayer 被禁用)就用投影层;否则先试 baseLayer,被拒(InvalidStateError)再改投影层
function createPainter(session, { doc, Layer, Binding, setTimer }){
	let gl = null;
	let rafId = null;
	let stopped = false;
	let layer = null;
	let binding = null;
	let fb = null;
	let space = null;
	let released = false;    // 已交给新引擎:新引擎的图层换上之后自己停
	let last = 0;
	const cancel = ()=>{
		if(rafId !== null){
			try{ XRSessionProtoCall(session, 'cancelAnimationFrame', rafId); }catch(e){ /* 会话已结束 */ }
			rafId = null;
		}
	};
	const ready = new Promise((resolve)=>{
		let settled = false;
		const done = ()=>{ if(!settled){ settled = true; resolve(); } };
		setTimer(done, PAINTER_READY_MS);
		(async ()=>{
			if(!doc || (!Layer && !Binding) || typeof session.updateRenderState !== 'function'){
				done();
				return;
			}
			const canvas = doc.createElement('canvas');
			canvas.width = 2;
			canvas.height = 2;
			const opt = { xrCompatible: true, antialias: false, alpha: false, depth: false };
			gl = canvas.getContext('webgl2', opt) || canvas.getContext('webgl', opt);
			if(!gl){
				done();
				return;
			}
			if(typeof gl.makeXRCompatible === 'function'){ await gl.makeXRCompatible(); }
			// 切上下文那一下,会话已经交给了新引擎:再把自己的图层挂上去,就把它的顶掉了
			if(stopped || released){
				api.stop();
				done();
				return;
			}
			// 会话开了 layers 就直接走投影层:先交 baseLayer 被拒、再在同一上下文建投影层,头显浏览器会报一串 GL_INVALID_OPERATION(实测)
			const hasLayers = !!(Binding && session.enabledFeatures && Array.prototype.indexOf.call(session.enabledFeatures, 'layers') >= 0);
			try{
				if(!Layer || hasLayers){ throw new Error('no XRWebGLLayer'); }
				layer = new Layer(session, gl, { antialias: false, depth: false });
				session.updateRenderState({ baseLayer: layer });
			}catch(e){
				layer = null;
				if(!Binding){ throw e; }
				binding = new Binding(session, gl);
				layer = binding.createProjectionLayer({ colorFormat: gl.RGBA8 || 0x8058, depthFormat: 0, scaleFactor: 0.5 });
				session.updateRenderState({ layers: [layer] });
				fb = gl.createFramebuffer();
			}
			try{ space = await session.requestReferenceSpace('local'); }catch(e){ space = null; }
			const onScreen = ()=>{
				const rs = session.renderState;
				if(!rs){
					return false;
				}
				return binding
					? !!rs.layers && Array.prototype.indexOf.call(rs.layers, layer) >= 0
					: rs.baseLayer === layer;
			};
			const frame = (t, xrFrame)=>{
				rafId = null;
				if(stopped || !gl){
					return;
				}
				last = pictureGap(api, last, session);
				// 交接后一直画到新引擎的图层换上为止(新引擎从申请会话到出第一帧要半秒多,停早了中间是黑的)
				if(released && !onScreen()){
					api.stop();
					return;
				}
				rafId = XRSessionProtoCall(session, 'requestAnimationFrame', frame);
				done();
				const pose = space && xrFrame && typeof xrFrame.getViewerPose === 'function' ? xrFrame.getViewerPose(space) : null;
				const views = pose && pose.views && pose.views.length ? pose.views : [];
				const targets = [];
				// 投影层要等交上去的下一帧才在会话里生效:生效前不画
				if(binding && onScreen()){
					views.forEach((v)=>{
						const sub = binding.getViewSubImage(layer, v);
						if(sub){ targets.push({ tex: sub.colorTexture, vp: sub.viewport }); }
					});
				}else if(session.renderState && session.renderState.baseLayer === layer){
					const vps = views.length
						? views.map((v)=>layer.getViewport(v)).filter(Boolean)
						: [{ x: 0, y: 0, width: layer.framebufferWidth / 2, height: layer.framebufferHeight }, { x: layer.framebufferWidth / 2, y: 0, width: layer.framebufferWidth / 2, height: layer.framebufferHeight }];
					gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
					gl.disable(gl.SCISSOR_TEST);
					gl.clearColor(0, 0, 0, 1);
					gl.clear(gl.COLOR_BUFFER_BIT);
					vps.forEach((vp)=>targets.push({ tex: null, vp }));
				}
				targets.forEach(({ tex, vp })=>{
					if(tex){
						gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
						gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
						gl.disable(gl.SCISSOR_TEST);
						gl.viewport(vp.x, vp.y, vp.width, vp.height);
						gl.clearColor(0, 0, 0, 1);
						gl.clear(gl.COLOR_BUFFER_BIT);
					}
					gl.enable(gl.SCISSOR_TEST);
					loadingDots(t, vp).forEach((d)=>{
						gl.scissor(d.x, d.y, d.w, d.h);
						gl.clearColor(d.level, d.level, d.level, 1);
						gl.clear(gl.COLOR_BUFFER_BIT);
					});
					gl.disable(gl.SCISSOR_TEST);
				});
				if(binding){ gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
				if(targets.length){ api.frames += 1; }
			};
			rafId = XRSessionProtoCall(session, 'requestAnimationFrame', frame);
		})().catch(()=>done());
	});
	const api = {
		ready,
		frames: 0,          // 画了几帧
		gap: 0,             // 最长隔多久才画下一帧(毫秒)
		get stopped(){ return stopped; },
		// 交给新引擎:接着画,等会话里换上了新引擎的图层再自己停;新引擎一直不换(起不来)也最多再画一阵
		release(){
			if(released || stopped){
				return;
			}
			released = true;
			setTimer(()=>api.stop(), PAINTER_RELEASE_MS);
		},
		// 停画。上下文晚几秒再丢:新引擎换上自己的图层要到下一帧才生效,这期间会话里挂的仍是管家这一层
		stop(){
			if(stopped){
				return;
			}
			stopped = true;
			cancel();
			const g = gl;
			gl = null;
			if(g){
				setTimer(()=>{
					try{
						const ext = g.getExtension && g.getExtension('WEBGL_lose_context');
						if(ext){ ext.loseContext(); }
					}catch(e){ /* 不支持 */ }
				}, 8000);
			}
		},
	};
	return api;
}

// 管家自己调会话方法时绕过记账(用会话原本的方法)
const ORIGINALS = typeof WeakMap === 'function' ? new WeakMap() : null;
function XRSessionProtoCall(session, name, ...args){
	const o = ORIGINALS && ORIGINALS.get(session);
	const fn = o && o[name] ? o[name] : session[name];
	return fn.apply(session, args);
}

const RELAY_MS = 250;            // 说好马上接得上、却过了这么久没人来接:画加载画面
const BLACK_MS = 40;

export function createSessionKeeper({
	xr = (typeof navigator !== 'undefined' ? navigator.xr : null),
	mode = 'immersive-vr',
	init = KEEP_SESSION_INIT,
	doc = (typeof document !== 'undefined' ? document : null),
	Layer = (typeof XRWebGLLayer !== 'undefined' ? XRWebGLLayer : null),
	Binding = (typeof XRWebGLBinding !== 'undefined' ? XRWebGLBinding : null),
	timeoutMs = PARK_TIMEOUT_MS,
	setTimer = (f, ms)=>setTimeout(f, ms),
	clearTimer = (t)=>clearTimeout(t),
	onLost = null,       // 停着(换模块加载中)时会话被系统结束了(按系统键退出等)
	onTimeout = null,    // 停太久没人接手,已真结束
	onCrash = null,      // 引擎连着很多帧画不出来
	onLeave = null,      // 应用自己要真结束会话(不是系统收走)
	makePainter = null,  // 加载画面的画法(启动脚本那份:星空 + 进度牌);没有就画三个加载点
} = {}){
	let state = 'none';
	let session = null;
	let orig = null;
	let steady = null;       // 捏合防抖(见 steadyPinch.js)
	let lease = null;        // { listeners: [{type, fn, capture}], rafs: Map(编号 → 回调), … }
	let parkArmed = false;
	let painter = null;
	let shown = null;        // 最近一份加载画面:交给新引擎以后它还画着,到新引擎的图层换上为止
	let timer = null;
	let requesting = null;

	const clearParkTimer = ()=>{ if(timer !== null){ clearTimer(timer); timer = null; } };
	const stopPainter = ()=>{ if(painter){ const p = painter; painter = null; p.stop(); } };
	const releasePainter = ()=>{ if(painter){ const p = painter; painter = null; p.release(); } };
	// 加载画面上画的已经是真星空(site/xr-boot.js 的 createSky)、进去的又是同一片天:新引擎的图层先垫在它底下,
	// 等新引擎画过几帧(头位第三帧才量到)、加载牌也淡没了,再撤上面这一层 —— 当中一帧黑都没有。要会话开着多图层
	let cover = null;        // { p: 加载画面, left: 还等几帧, under: 新引擎要挂的图层 }
	let coverNext = null;    // 下一个来要会话的安排好的:它那边头一眼要的图齐了没有
	const uncover = ()=>{
		const c = cover;
		cover = null;
		if(c && c.under && session){ try{ orig.updateRenderState.call(session, { layers: c.under }); noteLayers(c.under); }catch(e){ /* 会话已结束 */ } }
	};
	const stepCover = ()=>{
		const c = cover;
		if(!c || !c.under){ return; }
		c.left -= 1;
		if(c.left > 0 || !(c.p.stopped || (c.p.bare && c.ready()))){ return; }
		// 加载画面那张图层小一号(省显存),一下子撤掉星点会忽然变锐:几帧里化过去。图层不认透明度的照旧直接撤
		const l = c.p.layer;
		c.fade = (c.fade || 0) + 1;
		if(c.p.stopped || !l || typeof l.opacity !== 'number' || c.fade > COVER_FADE){ uncover(); return; }
		try{ l.opacity = 1 - c.fade / (COVER_FADE + 1); }catch(e){ uncover(); }
	};
	const newLease = ()=>({ listeners: [], rafs: new Map(), seen: new WeakSet(), loops: new WeakSet(), bad: new Map(), crashed: false });

	const newPainter = (s)=>{
		if(typeof makePainter === 'function'){
			try{
				return makePainter(s, {
					setTimer,
					raf: (f)=>XRSessionProtoCall(s, 'requestAnimationFrame', f),
					caf: (id)=>XRSessionProtoCall(s, 'cancelAnimationFrame', id),
				});
			}catch(e){ /* 画不了:退回加载点 */ }
		}
		return createPainter(s, { doc, Layer, Binding, setTimer });
	};

	// 撤掉一个租期里旧引擎剩下的监听与逐帧回调
	const revoke = (L)=>{
		L.rafs.forEach((cb, id)=>{ try{ orig.cancelAnimationFrame.call(session, id); }catch(e){ /* 已结束 */ } });
		L.rafs.clear();
		L.listeners.forEach((l)=>{ try{ orig.removeEventListener.call(session, l.type, l.fn, l.capture); }catch(e){ /* 已结束 */ } });
		L.listeners = [];
	};

	// 换下来的投影层主动销毁:一层是几张双眼整幅的画面(头显上百兆),引擎退场时只是不再引用它,
	// 要等垃圾回收才交还 —— 来回换几次模块就把显存占满
	const projections = new Set();
	let wantedLayers = [];
	let sweeping = false;
	/* global XRProjectionLayer */
	const isProjection = (l)=>typeof XRProjectionLayer !== 'undefined' && l instanceof XRProjectionLayer;
	const armSweep = ()=>{
		if(sweeping){
			return;
		}
		sweeping = true;
		setTimer(()=>{
			sweeping = false;
			const rs = session && session.renderState;
			const shown = (rs && rs.layers) || [];
			let left = false;
			projections.forEach((l)=>{
				if(wantedLayers.indexOf(l) >= 0){
					return;
				}
				if(Array.prototype.indexOf.call(shown, l) >= 0){
					left = true;   // 新的一层还没生效(会话正被系统菜单盖着、不出帧):过会儿再来
					return;
				}
				projections.delete(l);
				try{ l.destroy(); }catch(e){ /* 已随上下文释放 */ }
			});
			if(left){ armSweep(); }
		}, LAYER_SWEEP_MS);
	};
	const noteLayers = (layers)=>{
		wantedLayers = Array.from(layers);
		wantedLayers.forEach((l)=>{ if(isProjection(l)){ projections.add(l); } });
		if(Array.from(projections).some((l)=>wantedLayers.indexOf(l) < 0)){ armSweep(); }
	};

	const onRealEnd = ()=>{
		cover = null;
		coverNext = null;
		projections.clear();
		wantedLayers = [];
		const was = state;
		state = 'none';
		parkArmed = false;
		relay = false;
		rising = null;
		clearParkTimer();
		clearLate();
		stopPainter();
		shown = null;
		lease = null;
		session = null;
		if(was === 'parked' && typeof onLost === 'function'){
			try{ onLost(); }catch(e){ /* 不影响 */ }
		}
	};

	// 换模块的「结束」:管家图层先换上(会话不断帧),再让旧引擎收尾、撤掉它剩下的东西
	// 收尾途中(等管家图层那几帧)就有人来要会话:等它收完再交(不然收尾完会给正用着的会话挂上停放超时,几分钟后把应用关掉)
	let ending = null;
	const softEnd = ()=>{
		const p = settle();
		const done = ()=>{ if(ending === p){ ending = null; } };
		ending = p;
		p.then(done, done);
		return p;
	};
	const showPicture = (s)=>{
		painter = newPainter(s);
		shown = painter;
		notePicture(painter);
		return painter.ready;
	};
	// —— 换去的那一页还留着没拆(见 keep.js):几十毫秒就接得上,不画加载画面 ——
	// 上一页暗透的那一帧留在图层上,人只觉得眼前一暗。RELAY_MS 还没人来接,再把加载画面画出来
	let relay = false;       // 这一趟这样换
	let still = false;       // 旧引擎收尾的当口还是这个打算(收尾途中应用就可能发觉又得从头搭)
	let late = null;         // 那只钟
	let rising = null;       // 晚出的加载画面正换上:等它换好再交,不然两边抢着挂图层
	const clearLate = ()=>{ if(late !== null){ clearTimer(late); late = null; } };
	const pictureNow = ()=>{
		clearLate();
		const s = session;
		if(!s || state !== 'parked' || painter || rising){ return; }
		const p = Promise.resolve(showPicture(s)), done = ()=>{ if(rising === p){ rising = null; } };
		rising = p;
		p.then(done, done);
	};
	// 写字的板(合成层)先撤,只留暗透的那一幅;等它送出去(一帧;系统菜单盖着不出帧时最多等 BLACK_MS)
	const blackOut = (s)=>new Promise((r)=>{
		const own = wantedLayers.filter(isProjection);
		if(!own.length || own.length === wantedLayers.length){ setTimer(r, 0); return; }
		try{ orig.updateRenderState.call(s, { layers: own }); noteLayers(own); orig.requestAnimationFrame.call(s, ()=>r()); }catch(e){ /* 会话已结束 */ }
		setTimer(r, BLACK_MS);
	});
	const settle = async ()=>{
		parkArmed = false;
		state = 'parked';
		const quick = still = relay;
		relay = false;
		const L = lease;
		lease = null;
		const s = session;
		cover = null;
		stopPainter();
		if(quick){ shown = null; await blackOut(s); }else{ await showPicture(s); }
		if(session !== s){
			return;   // 等图层的时候会话被系统结束了(真的结束事件已派发给所有监听)
		}
		const ev = endEventFor(s);
		if(L){
			L.listeners.filter((l)=>l.type === 'end').forEach((l)=>callListener(l, s, ev));
			revoke(L);
		}
		if(state !== 'parked' || session !== s){
			return;   // 结束监听里应用已经真退出了:没有停着的会话要计时
		}
		clearParkTimer();
		timer = setTimer(()=>{
			timer = null;
			keeper.endForReal();
			if(typeof onTimeout === 'function'){ try{ onTimeout(); }catch(e){ /* 不影响 */ } }
		}, timeoutMs);
		if(quick && !painter){ if(still){ late = setTimer(()=>{ late = null; pictureNow(); }, RELAY_MS); }else{ pictureNow(); } }
	};

	// 某一帧画的时候抛错:两个引擎都是「画完这一帧再排下一帧」,抛错就再也不排,画面从此定格。
	// 替它把下一帧排上(偶然错一帧看不出来);连着很多帧都错就不再排 —— 错的是画面循环(或已经没有别的在画),
	// 说明这一页画不下去了,告诉应用换一页;错的只是旁的一次性回调,丢掉它就行
	const queueFrame = (s, L, cb)=>{
		let id = null;
		id = orig.requestAnimationFrame.call(s, (t, f)=>{
			L.rafs.delete(id);
			if(steady){ try{ steady.frame(f); }catch(e){ /* 防抖出错不影响画面 */ } }
			try{
				cb(t, f);
				L.bad.delete(cb);
				stepCover();
			}catch(e){
				frameFailed(s, L, cb, e);
			}
		});
		L.rafs.set(id, cb);
		return id;
	};
	const frameFailed = (s, L, cb, e)=>{
		if(lease !== L){
			return;
		}
		const n = (L.bad.get(cb) || 0) + 1;
		L.bad.set(cb, n);
		if(n === 1 && typeof console !== 'undefined'){ console.error('[xr] frame failed', e); }
		const queued = Array.from(L.rafs.values());
		if(n < FRAME_CRASHES){
			if(queued.indexOf(cb) < 0){ queueFrame(s, L, cb); }
			return;
		}
		if((L.loops.has(cb) || !queued.length) && !L.crashed){
			L.crashed = true;
			if(typeof onCrash === 'function'){ try{ onCrash(e); }catch(err){ /* 不影响 */ } }
		}
	};

	const install = (s)=>{
		const o = {
			addEventListener: s.addEventListener,
			removeEventListener: s.removeEventListener,
			requestAnimationFrame: s.requestAnimationFrame,
			cancelAnimationFrame: s.cancelAnimationFrame,
			end: s.end,
			updateRenderState: s.updateRenderState,
		};
		orig = o;
		// 捏合防抖要排在所有人前头:会话一到手就挂上
		try{ steady = steadySession(s, { add: (t, f)=>o.addEventListener.call(s, t, f), remove: (t, f)=>o.removeEventListener.call(s, t, f) }); }catch(e){ steady = null; }
		if(ORIGINALS){ ORIGINALS.set(s, o); }
		if(typeof o.updateRenderState === 'function'){
			if(s.renderState && s.renderState.layers){ noteLayers(s.renderState.layers); }
			s.updateRenderState = function(st){
				let set = st;
				if(cover && st && st.layers){ if(!cover.under){ const c = cover; setTimer(()=>{ if(cover === c){ uncover(); } }, COVER_MS); } cover.under = Array.from(st.layers); set = { ...st, layers: [...cover.under, cover.p.layer] }; }
				const out = o.updateRenderState.call(s, set);
				if(set && set.layers){ noteLayers(set.layers); }
				return out;
			};
		}
		s.addEventListener = function(type, fn, opts){
			if(lease && fn){
				lease.listeners.push({ type, fn, capture: !!(opts === true || (opts && opts.capture)) });
			}
			return o.addEventListener.call(s, type, fn, opts);
		};
		s.removeEventListener = function(type, fn, opts){
			if(lease){
				const capture = !!(opts === true || (opts && opts.capture));
				lease.listeners = lease.listeners.filter((l)=>!(l.type === type && l.fn === fn && l.capture === capture));
			}
			return o.removeEventListener.call(s, type, fn, opts);
		};
		s.requestAnimationFrame = function(cb){
			const L = lease;
			if(!L){
				return o.requestAnimationFrame.call(s, cb);
			}
			if(L.seen.has(cb)){ L.loops.add(cb); }
			L.seen.add(cb);
			return queueFrame(s, L, cb);
		};
		s.cancelAnimationFrame = function(id){
			if(lease){ lease.rafs.delete(id); }
			return o.cancelAnimationFrame.call(s, id);
		};
		s.end = function(){
			if(parkArmed && state === 'live' && session === s){
				return softEnd();
			}
			leave();
			return o.end.call(s);
		};
		o.addEventListener.call(s, 'end', onRealEnd, { once: true });
	};

	// 应用自己要结束会话(退出、起不来):说一声,免得被当成「系统收走了」又自动回来(见 site/xr-boot.js)
	const leave = ()=>{ if(typeof onLeave === 'function'){ try{ onLeave(); }catch(e){ /* 不影响结束 */ } } };

	const handOver = ()=>{
		if(coverNext && coverable()){
			const c = cover = { p: painter, left: COVER_FRAMES, under: null, ready: coverNext };
			setTimer(()=>{ if(cover === c){ uncover(); } }, PAINTER_RELEASE_MS);
		}
		coverNext = null;
		releasePainter();
		clearParkTimer();
		clearLate();
		lease = newLease();
		state = 'live';
		if(relayed){ relayed.add(session); }
		return session;
	};

	const coverable = ()=>state === 'parked' && !!painter && !painter.stopped && !!painter.sky && !!painter.layer;

	const keeper = {
		get state(){ return state; },
		get session(){ return session; },
		xr: {
			isSessionSupported: (...a)=>(xr && typeof xr.isSessionSupported === 'function' ? xr.isSessionSupported(...a) : Promise.resolve(false)),
			picture: ()=>(state !== 'none' && shown && !shown.stopped && typeof shown.frames === 'number' ? shown.frames : null),
			// 下一个来要会话的,画的就是加载画面上那片天:交接时让加载画面在上面多盖几帧,到 ready() 为止。盖不了 = false,照旧渐亮;null = 不盖了
			cover: (ready)=>{ coverNext = ready && coverable() ? ready : null; return !!coverNext; },
			covered: ()=>!!cover,
			holding: ()=>(state !== 'none' ? session : null),
			requestSession: (m, opts)=>{
				if(state === 'parked' && session && m === mode){
					if(ending || rising){
						const again = ()=>keeper.xr.requestSession(m, opts);
						return (ending || rising).then(again, again);
					}
					return Promise.resolve(handOver());
				}
				if(state === 'live'){
					// 会话在别的引擎手里(按理不会发生):照浏览器的规矩拒掉,不另开一个
					return Promise.reject(Object.assign(new Error(L('沉浸模式已经开着', 'VR is already running')), { name: 'InvalidStateError' }));
				}
				if(requesting){
					return Promise.reject(Object.assign(new Error(L('正在进入沉浸模式', 'VR is already starting')), { name: 'InvalidStateError' }));
				}
				if(!xr || typeof xr.requestSession !== 'function'){
					return Promise.reject(Object.assign(new Error(L('这个浏览器不支持沉浸模式', 'this browser does not support VR')), { name: 'NotSupportedError' }));
				}
				requesting = xr.requestSession(m, mergeSessionInit(init, opts)).then((s)=>{
					requesting = null;
					session = s;
					install(s);
					lease = newLease();
					state = 'live';
					return s;
				}, (e)=>{
					requesting = null;
					throw e;
				});
				return requesting;
			},
		},
		// relay = 换去的那一页还留着,马上接得上:先不画加载画面(见 pictureNow)
		park({ relay: quick = false } = {}){
			if(state !== 'live' || !session){
				return false;
			}
			parkArmed = true;
			relay = !!quick;
			return true;
		},
		unpark(){
			parkArmed = false;
			relay = false;
		},
		// 以为马上接得上的,又得从头搭了:加载画面这就出来。没在这样换就什么也不做
		pictureNow(){ relay = false; still = false; if(late !== null){ pictureNow(); } },
		// 启动脚本已经开好会话、正画着加载画面:接过来停着。首次打开要下载几十兆,不设等待上限(加载画面上写着进度)
		adopt(s, p = null){
			if(state !== 'none' || requesting || !s){
				return false;
			}
			session = s;
			install(s);
			lease = null;
			painter = p;
			shown = p;
			notePicture(p);
			state = 'parked';
			return true;
		},
		endForReal(){
			parkArmed = false;
			relay = false;
			clearParkTimer();
			clearLate();
			const s = session;
			if(!s){
				return Promise.resolve();
			}
			leave();
			try{
				const p = orig ? orig.end.call(s) : s.end();
				return p && typeof p.catch === 'function' ? p.catch(()=>{}) : Promise.resolve();
			}catch(e){
				return Promise.resolve();
			}
		},
	};
	return keeper;
}
