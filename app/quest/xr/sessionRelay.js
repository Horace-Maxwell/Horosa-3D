// 换模块时的会话接力。
// 两个模块是两套渲染引擎,换模块只能「结束旧会话 → 换模块 → 再开新会话」。浏览器只在用户刚点过(扳机 / 捏合)
// 之后几秒内允许开沉浸会话;新模块(尤其天文馆)在头显里加载要好几秒,等它画好再去申请,早就过了宽限 → 被拒,
// 人直接掉回平面页面。改成:旧会话一结束**当场**申请新会话(还在宽限内)拿在手里,先自己往里画黑底 + 三个
// 慢慢明暗的加载点(头显里看得出「在加载」而不是卡死),新模块画好后把这个会话交给它的引擎(引擎按自己的
// 画布换上图层);新模块迟迟画不好 / 失败 / 用户按系统键退出,就关掉这个会话。
//
// createSessionRelay({ xr, mode, init, doc, now, timeoutMs, onLost }) →
//   hold()   申请会话(只申请一次),兑现为 session(失败为 null,不抛)
//   xrFor()  一个只有 requestSession 的「xr」:引擎拿它申请时交出手里的会话(只交一次;没有就转给真的 xr)
//   release() 没交出去就关掉;交出去了不动
//   state    'idle' | 'requesting' | 'held' | 'handed' | 'released' | 'failed' | 'lost'
export const RELAY_SESSION_INIT = { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] };
export const RELAY_TIMEOUT_MS = 20000;   // 新模块这么久还没画好(多半是载入失败):关掉,改弹入口

// 经接力交出去的会话(引擎据此补发一次「输入源变化」,见 replayInputSources)
const relayed = typeof WeakSet === 'function' ? new WeakSet() : null;
export function isRelayedSession(session){
	return !!(relayed && session && typeof session === 'object' && relayed.has(session));
}

// 交接时补发一次「输入源变化」:three 与 Babylon 都只靠 inputsourceschange 认手柄 / 手,不读会话里已有的输入源;
// 接力的会话在交出之前就已经连上手柄、事件早发过了 —— 不补,换模块后射线、扳机、捏合全都没反应。
// 两个引擎对已认过的输入源都会跳过,补发不会重复建手柄。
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

export function createSessionRelay({
	xr = (typeof navigator !== 'undefined' ? navigator.xr : null),
	mode = 'immersive-vr',
	init = RELAY_SESSION_INIT,
	doc = (typeof document !== 'undefined' ? document : null),
	Layer = (typeof XRWebGLLayer !== 'undefined' ? XRWebGLLayer : null),
	timeoutMs = RELAY_TIMEOUT_MS,
	setTimer = (f, ms)=>setTimeout(f, ms),
	clearTimer = (t)=>clearTimeout(t),
	onLost = null,
	onTimeout = null,
} = {}){
	let state = 'idle';
	let session = null;
	let pending = null;
	let gl = null;
	let canvas = null;
	let rafId = null;
	let timer = null;
	const onEnd = ()=>{
		if(state === 'held' || state === 'requesting'){
			state = 'lost';
			stopPainting();
			if(timer !== null){ clearTimer(timer); timer = null; }
			if(typeof onLost === 'function'){ try{ onLost(); }catch(e){ /* 不影响 */ } }
		}
	};
	// 交给引擎时先别丢掉上下文:引擎换上自己的图层前(Babylon 还要先取参考空间)会话里挂的仍是这一层,
	// 上下文一丢有的浏览器会把会话当出错结束 —— 晚几秒再丢(到时引擎早换好了)
	const stopPainting = (loseLater = false)=>{
		if(rafId !== null && session && typeof session.cancelAnimationFrame === 'function'){
			try{ session.cancelAnimationFrame(rafId); }catch(e){ /* 会话已结束 */ }
		}
		rafId = null;
		const g = gl;
		gl = null;
		canvas = null;
		if(!g){
			return;
		}
		const lose = ()=>{
			try{
				const ext = g.getExtension && g.getExtension('WEBGL_lose_context');
				if(ext){ ext.loseContext(); }
			}catch(e){ /* 不支持 */ }
		};
		if(loseLater){ setTimer(lose, 8000); }else{ lose(); }
	};
	// 自己往会话里画:没有图层时头显合成器可能显示浏览器自己的等待画面,或在长时间不出帧时结束会话
	const startPainting = async ()=>{
		if(!doc || !Layer || !session || typeof session.updateRenderState !== 'function'){
			return;
		}
		try{
			canvas = doc.createElement('canvas');
			canvas.width = 2;
			canvas.height = 2;
			gl = canvas.getContext('webgl2', { xrCompatible: true, antialias: false, alpha: false, depth: false })
				|| canvas.getContext('webgl', { xrCompatible: true, antialias: false, alpha: false, depth: false });
			if(!gl){
				return;
			}
			if(typeof gl.makeXRCompatible === 'function'){ await gl.makeXRCompatible(); }
			if(state !== 'held'){
				stopPainting();
				return;
			}
			const layer = new Layer(session, gl, { antialias: false, depth: false });
			session.updateRenderState({ baseLayer: layer });
			let space = null;
			try{ space = await session.requestReferenceSpace('local'); }catch(e){ space = null; }
			if(state !== 'held'){
				return;
			}
			const frame = (t, xrFrame)=>{
				if(state !== 'held' || !gl){
					return;
				}
				rafId = session.requestAnimationFrame(frame);
				const lay = session.renderState && session.renderState.baseLayer;
				if(lay !== layer){
					return;   // 引擎已换上自己的图层
				}
				gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
				gl.disable(gl.SCISSOR_TEST);
				gl.clearColor(0, 0, 0, 1);
				gl.clear(gl.COLOR_BUFFER_BIT);
				const pose = space && xrFrame && typeof xrFrame.getViewerPose === 'function' ? xrFrame.getViewerPose(space) : null;
				const views = pose && pose.views && pose.views.length ? pose.views : null;
				const vps = views
					? views.map((v)=>layer.getViewport(v)).filter(Boolean)
					: [{ x: 0, y: 0, width: layer.framebufferWidth / 2, height: layer.framebufferHeight }, { x: layer.framebufferWidth / 2, y: 0, width: layer.framebufferWidth / 2, height: layer.framebufferHeight }];
				gl.enable(gl.SCISSOR_TEST);
				vps.forEach((vp)=>{
					loadingDots(t, vp).forEach((d)=>{
						gl.scissor(d.x, d.y, d.w, d.h);
						gl.clearColor(d.level, d.level, d.level, 1);
						gl.clear(gl.COLOR_BUFFER_BIT);
					});
				});
				gl.disable(gl.SCISSOR_TEST);
			};
			rafId = session.requestAnimationFrame(frame);
		}catch(e){
			stopPainting();
		}
	};
	const relay = {
		get state(){ return state; },
		get session(){ return session; },
		hold(){
			if(pending){
				return pending;
			}
			if(!xr || typeof xr.requestSession !== 'function'){
				state = 'failed';
				pending = Promise.resolve(null);
				return pending;
			}
			state = 'requesting';
			// 旧会话的「结束」刚派发,个别浏览器此刻还把它算作在用(InvalidStateError):隔 150 毫秒再试一次,仍在宽限内
			const ask = ()=>xr.requestSession(mode, init);
			const retry = ()=>new Promise((res)=>setTimer(res, 150)).then(()=>(state === 'requesting' ? ask() : Promise.reject(new Error('放弃'))));
			pending = Promise.resolve().then(ask).catch((e)=>(e && e.name === 'InvalidStateError' ? retry() : Promise.reject(e))).then((s)=>{
				if(state !== 'requesting'){
					// 申请途中就被放弃了:拿到也关掉
					try{ s.end(); }catch(e){ /* 已结束 */ }
					return null;
				}
				session = s;
				state = 'held';
				if(typeof s.addEventListener === 'function'){ s.addEventListener('end', onEnd); }
				timer = setTimer(()=>{
					timer = null;
					relay.release();
					if(typeof onTimeout === 'function'){ try{ onTimeout(); }catch(e){ /* 不影响 */ } }
				}, timeoutMs);
				startPainting();
				return s;
			}, ()=>{
				if(state === 'requesting'){ state = 'failed'; }
				return null;
			});
			return pending;
		},
		xrFor(){
			return {
				isSessionSupported: (...a)=>(xr && typeof xr.isSessionSupported === 'function' ? xr.isSessionSupported(...a) : Promise.resolve(false)),
				requestSession: (m, opts)=>{
					if(state === 'held' && session && m === mode){
						state = 'handed';
						stopPainting(true);
						if(timer !== null){ clearTimer(timer); timer = null; }
						if(typeof session.removeEventListener === 'function'){ session.removeEventListener('end', onEnd); }
						if(relayed){ relayed.add(session); }
						return Promise.resolve(session);
					}
					if(state === 'lost' || state === 'released'){
						// 加载时用户按系统键退出了 / 等太久已关:不另外申请(不把刚退出的人又拉进去)
						return Promise.reject(Object.assign(new Error('沉浸已退出'), { name: 'AbortError' }));
					}
					return xr.requestSession(m, opts);
				},
			};
		},
		release(){
			if(state === 'requesting'){
				state = 'released';
				return;
			}
			if(state !== 'held'){
				return;
			}
			state = 'released';
			stopPainting();
			if(timer !== null){ clearTimer(timer); timer = null; }
			if(session && typeof session.removeEventListener === 'function'){ session.removeEventListener('end', onEnd); }
			try{ const p = session && session.end(); if(p && p.catch){ p.catch(()=>{}); } }catch(e){ /* 已结束 */ }
		},
	};
	return relay;
}
