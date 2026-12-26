// 换模块:天文馆 → 3D 星盘 → 主限法天球 → 3D 星盘 → 天文馆,主线程放慢 4 倍(差不多是头显的快慢),来回三圈取中位数。
// 一路上加载画面不许停过 400 毫秒(头显上量到的最长 0.42 秒,改以前是一秒多;剩下的是平面页自己重画。想要的是 50,头显实测见 docs/QUEST_PLAYBOOK.md),新模块头一帧不许超过 25 毫秒;进来以后不再现编着色器、不问编译日志、不多建显卡上下文,星盘的名字头一秒不挪。
// 中文空手、英文手柄各三圈;「看见房间」一圈;换到一半系统菜单盖上来、换到一半退出沉浸各一次。
// 模拟头显没有投影层,显卡上下文的回收池(glPool.js)就不装 —— 换模块时少走一大段。这里垫一个假的 XRWebGLBinding(写字的板 = 合成层也垫上,只是没人来叠,画面里是挖好的洞):
// 投影层 = 自己建的一张贴图(不显示),底下另挂一张空画布,模拟头显靠它出帧;页面截图因此是黑的,每一步的画面从那张贴图里读出来,存成 switch-<场合>-<步>.png。
// 从点下到全亮不许过 900 毫秒(全是真在备料的工夫,不许再往里加干等);留着的再去一回不许过 450,中间没人画的不许过 150,头一帧不许过 40(面板与提示的字这时才传上去;那一帧还全黑着,看不见)。
// 每一步的明细写进输出目录的 switch-*.json。只跑一部分:SWITCH_ONLY=zh / en / room / menu / quit / keep / away / gap / icon / many(逗号隔开)。
// SWITCH_KEEP=0–2:前五样换走的模块留几个不拆(写进本机存储,见 app/quest/paneShelf.js;不给就照机型的缺省:Quest 3 = 2;XR_SIM_DEVICE=quest2 / questpro = 0,换走就拆)。keep / away / gap / many 四样自己定,总是留着跑:
//   keep = 再去一回的:一个着色器不编、一个上下文不建、显卡不报错,画面与头一回进来的一样;away = 走开的工夫换了盘、换了语言、停着的那份被弄脏;gap = 正叫醒时系统菜单盖上来、人退出;many = 来回四十五次,各样数目不涨
// SWITCH_GLCHECK=1:每次调显卡都当场问一声有没有错,头几处连同是谁调的记进明细的 glErrors(很慢,只用来找错在哪)
// SWITCH_PROFILE=1:每一步另存一份 switch-<圈>-<步>.cpuprofile(连同每帧起止,对得上是谁占住了主线程;要看得出函数名,先用 COMPRESS=none 构建)
import fs from 'node:fs';
import path from 'node:path';

const ALL_MS = 900, WARM_ALL_MS = 450, WARM_HOLE_MS = 150, GAP_MS = 400, FIRST_MS = 25, WARM_FIRST_MS = 40, SLOW = Number(process.env.SWITCH_SLOW || 4), ROUNDS = Number(process.env.SWITCH_ROUNDS || 3), PROFILE = process.env.SWITCH_PROFILE === '1', GLCHECK = process.env.SWITCH_GLCHECK === '1';
const ROUTE = ['chart3d', 'pdsphere', 'chart3d', 'planetarium'];
const KEEP = process.env.SWITCH_KEEP || (/^quest(2|pro)$/.test(process.env.XR_SIM_DEVICE || '') ? '0' : '2'), KEPT = ['chart3d', 'planetarium', 'pdsphere'];      // 换走了会留着的几个

// —— 页面里:赶在页面脚本前头 ——
const standIn = ()=>{
	const S = window.XRSession.prototype, update = S.updateRenderState, state = Object.getOwnPropertyDescriptor(S, 'renderState'), features = Object.getOwnPropertyDescriptor(S, 'enabledFeatures');
	const blank = document.createElement('canvas'), under = blank.getContext('webgl2'), layersOf = new WeakMap(), W = 1680, H = 1050;
	class XRCompositionLayer extends EventTarget{ destroy(){ (this.textures || []).forEach((t)=>this.gl.deleteTexture(t)); this.textures = []; } }
	class XRProjectionLayer extends XRCompositionLayer{}
	class XRQuadLayer extends XRCompositionLayer{}
	const texture = (gl, format, w, h)=>{ const t = gl.createTexture(), was = gl.getParameter(gl.TEXTURE_BINDING_2D); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h); gl.bindTexture(gl.TEXTURE_2D, was); return t; };
	class XRWebGLBinding{
		constructor(session, gl){ this.session = session; this.gl = gl; }
		createProjectionLayer(init = {}){
			const l = new XRProjectionLayer(), { gl } = this, k = init.scaleFactor || 1;
			Object.assign(l, { gl, textureWidth: Math.round(W * k), textureHeight: Math.round(H * k), ignoreDepthValues: true, fixedFoveation: 0 });
			l.color = texture(gl, init.colorFormat || gl.RGBA8, l.textureWidth, l.textureHeight);
			l.depth = init.depthFormat ? texture(gl, init.depthFormat, l.textureWidth, l.textureHeight) : null;
			l.textures = [l.color, l.depth].filter(Boolean);
			window.__projections = (window.__projections || []).concat(k);
			{ let o = 1; Object.defineProperty(l, 'opacity', { get: ()=>o, set: (v)=>{ o = v; (window.__faded = window.__faded || []).push(v); } }); }
			return l;
		}
		// 写字的板(见 compLayers.js):贴图真传上去,只是没有合成器来叠 —— 画面里那几处是挖好的洞
		createQuadLayer(init = {}){ const l = new XRQuadLayer(), { gl } = this; Object.assign(l, { gl, transform: init.transform, width: init.width, height: init.height, space: init.space, needsRedraw: false }); l.color = texture(gl, gl.RGBA8, init.viewPixelWidth, init.viewPixelHeight); l.textures = [l.color]; window.__switch.quads += 1; return l; }
		getSubImage(l){ if(!(this.session.renderState.layers || []).includes(l)){ throw new DOMException('这块板没挂在会话上', 'InvalidStateError'); } return { colorTexture: l.color, viewport: { x: 0, y: 0, width: 1, height: 1 } }; }
		// 模拟头显只画一只眼(另一只眼的那一块宽是 0,与它自己的图层一样)
		getViewSubImage(l, view){ if(!(this.session.renderState.layers || []).includes(l)){ throw new DOMException('这张图层没挂在会话上', 'InvalidStateError'); } window.__layerNow = l; const on = view.eye === 'right' ? 0 : 1; return { colorTexture: l.color, depthStencilTexture: l.depth || undefined, colorTextureWidth: l.textureWidth, colorTextureHeight: l.textureHeight, imageIndex: 0, viewport: { x: 0, y: 0, width: l.textureWidth * on, height: l.textureHeight * on } }; }
	}
	Object.assign(window, { XRWebGLBinding, XRProjectionLayer, XRQuadLayer, XRCompositionLayer });
	// 图层照规矩下一帧才换上:每换一次垫一张新的底,底换上了就是图层换上了
	S.updateRenderState = function(o = {}){
		const { layers, ...rest } = o;
		if(layers){ rest.baseLayer = new window.XRWebGLLayer(this, under); layersOf.set(rest.baseLayer, [...layers]); }
		return update.call(this, rest);
	};
	Object.defineProperty(S, 'renderState', { configurable: true, get(){
		const now = state.get.call(this), base = now.baseLayer, layers = base ? layersOf.get(base) : undefined;
		return { depthNear: now.depthNear, depthFar: now.depthFar, inlineVerticalFieldOfView: now.inlineVerticalFieldOfView, baseLayer: layers ? null : base, layers };
	} });
	Object.defineProperty(S, 'enabledFeatures', { configurable: true, get(){ const f = features ? [...(features.get.call(this) || [])] : []; return f.includes('layers') ? f : f.concat('layers'); } });
	window.__xrdevice.frameClearEnabled = false;
	// 头显直接往贴图里做多重采样,一帧里分几回画、前面画的都在。电脑上没有那个扩展:three 每画完一回就把多重采样的那份作废,
	// 下一回(手与面板)盖上来时天就没了 —— 不许它作废
	window.WebGL2RenderingContext.prototype.invalidateFramebuffer = function(){};
	// 此刻那张投影层上画着什么(缩一半)
	window.__picture = ()=>{
		const l = window.__layerNow, { gl, textureWidth: w, textureHeight: h } = l, fb = gl.createFramebuffer(), was = gl.getParameter(gl.READ_FRAMEBUFFER_BINDING), px = new Uint8ClampedArray(w * h * 4), full = document.createElement('canvas'), half = document.createElement('canvas');
		gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, l.color, 0); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, was); gl.deleteFramebuffer(fb);
		for(let i = 3; i < px.length; i += 4){ px[i] = 255; }
		full.width = w; full.height = h; full.getContext('2d').putImageData(new ImageData(px, w, h), 0, 0);
		half.width = w >> 1; half.height = h >> 1; const c = half.getContext('2d'); c.translate(0, half.height); c.scale(0.5, -0.5); c.drawImage(full, 0, 0);
		return half.toDataURL('image/png').split(',')[1];
	};
};
// 流水账:每个沉浸帧回调的起止、现编的着色器、问编译日志几回、新建几个显卡上下文
const watch = ()=>{
	const log = window.__switch = { frames: [], links: [], asked: [], contexts: 0, quads: 0 }, G = window.WebGL2RenderingContext.prototype, now = ()=>performance.now();
	let inside = false;
	const from = ()=>new Error().stack.split('\n').slice(3, 11).map((x)=>x.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//, ''));
	const wrap = (name, before)=>{ const raw = G[name]; G[name] = function(...a){ before(this, ...a); return raw.apply(this, a); }; };
	// 哪一份着色器:three 写在头上的名字与开关
	const which = (gl, p)=>(gl.getAttachedShaders(p) || []).map((s)=>{ const x = gl.getShaderSource(s) || ''; if(!/#define SHADER_/.test(x)){ return x.replace(/#(version|define|extension)[^\n]*|precision[^;]*;/g, '').replace(/\s+/g, ' ').slice(0, 200); } const of = (k)=>(x.match(new RegExp(`#define SHADER_${k} (.*)`)) || [])[1] || ''; return `${of('TYPE')} ${of('NAME') || x.replace(/#[^\n]*|precision[^;]*;/g, '').replace(/\s+/g, ' ').trim().slice(0, 160)} ${(x.match(/#define (USE_\w+|OPAQUE|DOUBLE_SIDED|FLIP_SIDED|\w+ \d+)/g) || []).map((q)=>q.slice(8)).join(',')}`; }).join(' | ').slice(0, 600);
	wrap('linkProgram', (gl, p)=>{ log.links.push({ at: now(), frame: inside, from: [which(gl, p), ...from()] }); });
	wrap('getProgramInfoLog', ()=>{ log.asked.push(from()); });
	log.glErrors = [];
	if(window.__glCheck){
		const ask = G.getError;
		Object.getOwnPropertyNames(G).forEach((n)=>{ const d = Object.getOwnPropertyDescriptor(G, n); if(n === 'getError' || n === 'constructor' || !d || typeof d.value !== 'function'){ return; } G[n] = function(...a){ const before = ask.call(this), o = d.value.apply(this, a), e = ask.call(this); if((before || e) && log.glErrors.length < 12){ log.glErrors.push([before, e, n, a.map((x)=>(x && typeof x === 'object' ? x.constructor.name : `${x}`)).join(','), ...from()]); } return o; }; });
	}
	// 建了还没删的显卡资源,连同是谁建的:来回换多少次都该是那么多
	const live = new Map(), KINDS = ['Texture', 'Buffer', 'Framebuffer', 'Renderbuffer', 'VertexArray', 'Program', 'Shader', 'Sampler'];
	KINDS.forEach((kind)=>{ const make = G[`create${kind}`], drop = G[`delete${kind}`]; G[`create${kind}`] = function(...a){ const o = make.apply(this, a); if(o){ live.set(o, [kind, now(), new Error().stack.split('\n').slice(2, 9).map((x)=>x.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//, ''))]); } return o; }; G[`delete${kind}`] = function(o){ live.delete(o); return drop.call(this, o); }; });
	log.live = ()=>{ const n = {}; live.forEach(([kind])=>{ n[kind] = (n[kind] || 0) + 1; }); return n; };
	log.since = (t)=>Array.from(live.values()).filter((x)=>x[1] > t).map(([kind, , from])=>`${kind} ${from.join(' < ')}`);
	const got = new WeakSet(), get = window.HTMLCanvasElement.prototype.getContext;
	window.HTMLCanvasElement.prototype.getContext = function(type, ...a){ const c = get.call(this, type, ...a); if(c && /^webgl/.test(type) && !got.has(this)){ got.add(this); log.contexts += 1; } return c; };
	// 系统菜单整个盖住(hidden)时头显一帧也不给,模拟头显却照给:这里攒着,看得见了再给
	const S = window.XRSession.prototype, raf = S.requestAnimationFrame, drop = S.cancelAnimationFrame, later = new Map();
	S.requestAnimationFrame = function(cb){
		const run = (t, f)=>{
			if(this.visibilityState === 'hidden'){ later.set(id, raf.call(this, run)); return; }
			later.delete(id);
			const a = now(), was = inside; inside = true;
			try{ cb(t, f); }finally{ inside = was; log.frames.push([a, now()]); }
		}, id = raf.call(this, run);
		return id;
	};
	S.cancelAnimationFrame = function(id){ drop.call(this, later.has(id) ? later.get(id) : id); later.delete(id); };
	log.take = ()=>{ const r = { frames: log.frames.splice(0), links: log.links.splice(0), asked: log.asked.splice(0), contexts: log.contexts, quads: log.quads }; log.contexts = 0; log.quads = 0; r.glErrors = log.glErrors.splice(0); return r; };
};

const mid = (a)=>{ const s = a.filter((x)=>x !== null).sort((x, y)=>x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const round = (x)=>(x === null || x === undefined ? null : Math.round(x * 10) / 10);

export default async (k)=>{
	const { check, must, page } = k, only = (process.env.SWITCH_ONLY || '').split(',').filter(Boolean);
	const browser = page.context().browser(), url = page.url().split('#')[0], out = process.argv[6], iwer = fs.readFileSync(path.join(process.argv[4], 'build/iwer.min.js'), 'utf8')
		.replaceAll('globalThis.requestAnimationFrame(', 'globalThis.__rawRAF(').replaceAll('globalThis.cancelAnimationFrame(', 'globalThis.__rawCAF(');
	// 开一份自己的页面,进到天文馆里
	// icon = 从应用图标打开(?xr):启动脚本先开会话、画加载画面;不给 = 网页上点「进入天球」
	const open = async ({ lang, input, room = false, keep = KEEP, icon = false })=>{
		const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN', timezoneId: 'America/New_York' }), p = await c.newPage(), errors = [];
		p.on('pageerror', (e)=>errors.push(`pageerror ${e.message.slice(0, 300)}`)); p.on('console', (m)=>{ if(m.type() === 'error'){ errors.push(m.text().slice(0, 300)); } });
		// 「此刻」钉住(与 xr_sim.mjs 同一刻):星盘不同,字排得不一样
		await p.addInitScript((at)=>{ const Real = Date, late = Real.parse(at) - Real.now(), now = ()=>Real.now() + late; window.Date = new Proxy(Real, { construct: (t, a)=>(a.length ? new Real(...a) : new Real(now())), apply: ()=>new Real(now()).toString(), get: (t, k)=>(k === 'now' ? now : Reflect.get(t, k)) }); }, process.env.XR_SIM_NOW && process.env.XR_SIM_NOW !== 'real' ? process.env.XR_SIM_NOW : '2026-12-17T20:30:00-05:00');
		await p.addInitScript(([lang, room, keep])=>{
			try{ if(!localStorage.getItem('horosa.quest.lang.v1')){ localStorage.setItem('horosa.quest.lang.v1', lang); } if(keep !== undefined && keep !== null){ localStorage.setItem('horosa.quest.keep.v1', `${keep}`); } if(room){ localStorage.setItem('horosa.quest.room.v1', '1'); localStorage.setItem('horosa.quest.roomLook.v1', 'dim'); } }catch(e){ /* 没有存储 */ }
			window.__horosaXRProbe = { keepSky: true };
			window.__rawRAF = window.requestAnimationFrame.bind(window); window.__rawCAF = window.cancelAnimationFrame.bind(window);
		}, [lang, room, keep]);
		await p.addInitScript(iwer);
		await p.addInitScript(([input, device])=>{ const d = new window.IWER.XRDevice(window.IWER[device], { stereoEnabled: false }); d.primaryInputMode = input; d.installRuntime({ forceInstall: true }); window.__xrdevice = d; }, [input, k.DEVICE]);
		if(GLCHECK){ await p.addInitScript(()=>{ window.__glCheck = true; }); }
		await p.addInitScript(standIn);
		await p.addInitScript(watch);
		const cdp = await c.newCDPSession(p), slow = (rate)=>cdp.send('Emulation.setCPUThrottlingRate', { rate });
		if(icon){
			await p.goto(`${url}${url.includes('?') ? '&' : '?'}xr`);
			await p.waitForFunction(()=>!!window.__horosaXRProbe.engine && typeof window.__horosaXRProbe.press === 'function', null, { timeout: 240000 });
			await p.waitForTimeout(700);      // 人最快也要先打开菜单再点;比清扫换下的图层那两秒短
			return { c, p, slow, errors, cdp };
		}
		await p.goto(url);
		await p.waitForFunction(()=>!!document.querySelector('.quest-bar') && !document.querySelector('.quest-boot'), null, { timeout: 240000 });
		const stay = p.getByRole('button', { name: lang === 'en' ? 'Stay in 2D for now' : '先在平面里看看' });
		await stay.waitFor({ timeout: 60000 }).then(()=>stay.click()).catch(()=>{});
		const bar = (name)=>p.locator('.quest-bar').getByRole('button', { name }).first().click();
		await bar(lang === 'en' ? 'Planetarium' : '天文馆');
		await p.waitForFunction(()=>[...document.querySelectorAll('.quest-stage canvas')].some((x)=>x.width > 200 && x.height > 200), null, { timeout: 120000 });
		await p.waitForTimeout(3000);
		await bar(lang === 'en' ? 'Enter VR' : '进入天球');
		await p.waitForFunction(()=>!!window.__horosaXRProbe.engine && typeof window.__horosaXRProbe.press === 'function', null, { timeout: 90000 });
		await p.waitForTimeout(2500);
		must(await p.evaluate(()=>!!window.__horosaGlPool && window.__horosaGlPool.live()), '显卡上下文的回收池没装上:这一组量的就不是头显上那条路');
		return { c, p, slow, errors, cdp };
	};
	const arrived = (p, id, ms = 90000)=>p.waitForFunction((id)=>JSON.parse(localStorage.getItem('horosa.quest.session.v1') || '{}').module === id && !!window.__horosaXRProbe.engine && window.__horosaXRProbe.long().calls.some((x)=>x.n === 1), id, { timeout: ms, polling: 50 });
	const press = async (p, id)=>{ const got = await p.evaluate((id)=>window.__horosaXRProbe.press(id), id); must(got === id, `面板上没有 ${id}`); };
	// 换一次;读数都从按下去那一刻算起,看到新模块画了一秒为止
	let nth = 0;
	const go = async ({ p, slow, cdp }, id, during = null, tap = null)=>{
		await p.evaluate(()=>{ window.__horosaXRProbe.long(true); window.__switch.take(); });
		if(PROFILE){ await cdp.send('Performance.enable'); await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start'); }
		await slow(SLOW);
		await p.evaluate(()=>{ const L = window.__lift = { on: true, at: performance.now(), rows: [] }, f = ()=>{ if(!L.on){ return; } const P = window.__horosaXRProbe; L.rows.push([performance.now(), P.dark ? P.dark() : 1]); window.__rawRAF(f); }; window.__rawRAF(f); });
		await press(p, tap || `module:${id}`);
		if(during){ await during(); }
		await arrived(p, id);
		const names = ()=>p.evaluate(()=>(window.__horosaXRProbe.chartNames ? window.__horosaXRProbe.chartNames() : []));
		const before = id === 'chart3d' ? await names() : [];
		await p.waitForTimeout(1200);
		const after = new Set(id === 'chart3d' ? await names() : []), r = await p.evaluate(()=>({ ...window.__switch.take(), long: window.__horosaXRProbe.long(), layers: (window.__xrdevice.activeSession.renderState.layers || []).map((l)=>l.constructor.name.slice(2, 6)) }));
		await slow(1);
		if(PROFILE){
			const { profile } = await cdp.send('Profiler.stop'), { metrics } = await cdp.send('Performance.getMetrics'), zero = metrics.find((m)=>m.name === 'NavigationStart').value;
			nth += 1; fs.writeFileSync(path.join(out, `switch-${nth}-${id}.cpuprofile`), JSON.stringify({ ...profile, zero: zero * 1e6, frames: r.frames, first: r.long.calls.find((x)=>x.n === 1) }));
		}
		await p.waitForTimeout(800);
		const lift = await p.evaluate(()=>{ window.__lift.on = false; return window.__lift; });
		const dark = await p.evaluate(()=>window.__horosaXRProbe.dark());
		const first = r.long.calls.find((x)=>x.n === 1), until = r.frames.filter((f)=>f[0] <= first.at + 2), gaps = until.slice(1).map((f, i)=>f[0] - until[i][0]), tail = r.links.filter((l)=>l.frame && l.at > first.at + first.ms + 1);
		// hole:不管是谁画的,相邻两次有人画隔了多久(加载画面自己记的不含交接那两下)
		const clear = lift.rows.find((x)=>x[0] >= first.at && x[1] <= 0.002);
		// 眼前全黑、旧模块撒手以前(它的窗口计时器还在走)编的不算在换过去的账上:放大镜那一片要进来三秒才备,正赶上点下去
		const black = lift.rows.find((x)=>x[1] >= 0.999), fresh = r.links.filter((l)=>!black || l.at >= black[0] + 20);
		const card = await p.evaluate(()=>({ error: window.__layerNow.gl.getError(), pool: window.__horosaGlPool.stats().map((e)=>[e.used, e.made || 0, ...(e.sleepers || []).map((s)=>`${s.made}${s.dirty}`)]), slots: document.querySelectorAll('.quest-slot').length }));
		return { to: id, ...card, ...(GLCHECK ? { glErrors: r.glErrors } : {}), links: fresh.length, black: black ? Math.round(black[0] - lift.at) : null, seen: Math.round(first.at - lift.at), clear: clear ? Math.round(clear[0] - lift.at) : null, gap: Math.max(0, ...r.long.pictures.map((x)=>x.gap)), pictures: r.long.pictures.reduce((n, x)=>n + x.frames, 0), hole: round(Math.max(0, ...gaps)), holes: gaps.filter((x)=>x > GAP_MS).map(Math.round), first: first.ms, wait: round(until.length ? first.at - until[0][0] : null),
			linksFirst: r.links.filter((l)=>l.frame && l.at >= first.at - 1 && l.at <= first.at + first.ms + 1).length, linksAfter: tail.length, dark: round(dark), asked: r.asked.length, what: fresh.map((l)=>[Math.round(l.at - lift.at), l.from[0].slice(0, 200), ...l.from.slice(2, 9)]), who: tail.map((l)=>l.from).concat(r.asked).slice(0, 4), contexts: r.contexts, quads: r.quads, layers: r.layers, names: before.length, moved: before.filter((x)=>!after.has(x)).length, movedNames: before.filter((x)=>!after.has(x)).slice(0, 5).map((x)=>[x, [...after].find((y)=>y.replace(/\|[^|]*\|[^|]*$/, '') === x.replace(/\|[^|]*\|[^|]*$/, '')) || '不见了']), slowAfter: r.long.calls.filter((x)=>x.n > 1).map((x)=>x.ms).sort((a, b)=>b - a).slice(0, 5) };
	};
	const shoot = async (p, name)=>fs.writeFileSync(path.join(out, `switch-${name}.png`), Buffer.from(await p.evaluate(()=>window.__picture()), 'base64'));
	const save = (name, rows)=>fs.writeFileSync(path.join(out, `switch-${name}.json`), JSON.stringify(rows, null, 1));
	const judge = (rows, rounds)=>{
		const legs = ROUTE.map((to, i)=>{ const at = rows.filter((x)=>x.leg === i); return { leg: `${i + 1}→${to}`, gap: mid(at.map((x)=>x.gap)), hole: mid(at.map((x)=>x.hole)), first: mid(at.map((x)=>x.first)), seen: mid(at.map((x)=>x.seen)), clear: mid(at.map((x)=>x.clear)), cold: [at[0].gap, at[0].hole, at[0].first] }; }), bad = [];
		legs.forEach((l)=>{ if(!l.clear || l.clear > ALL_MS){ bad.push(`${l.leg} 点下到全亮 ${l.clear} 毫秒`); } if(l.gap > GAP_MS){ bad.push(`${l.leg} 加载画面停了 ${l.gap} 毫秒`); } if(l.first > FIRST_MS){ bad.push(`${l.leg} 头一帧 ${l.first} 毫秒`); } });
		rows.forEach((x, i)=>{
			const who = `第 ${x.round + 1} 圈 ${x.leg + 1}→${x.to}`, warm = Number(KEEP) > 0 && KEPT.includes(x.to) && rows.slice(0, i).some((y)=>y.to === x.to);      // 留着的再去一回:不画加载画面
			if(!x.pictures && !warm){ bad.push(`${who} 没画加载画面`); }
			if(x.linksAfter){ bad.push(`${who} 进来以后又现编了 ${x.linksAfter} 个着色器`); }
			if(x.asked){ bad.push(`${who} 问了 ${x.asked} 回编译日志`); }
			if(x.moved){ bad.push(`${who} ${x.moved} / ${x.names} 个名字挪了`); }
			if(x.round > 0 && x.contexts){ bad.push(`${who} 又建了 ${x.contexts} 个显卡上下文`); }      // 头一圈两份(加载画面一份、引擎一份)是该建的
			if(x.round === 0 && x.contexts > (x.leg ? 0 : 2)){ bad.push(`${who} 建了 ${x.contexts} 个显卡上下文`); }
			if(x.to === 'chart3d' && !x.names){ bad.push(`${who} 星盘上没有名字`); }
		});
		must(!bad.length, `${bad.join(';')} · ${JSON.stringify(legs)}`);
		return { rounds, legs };
	};
	const run = async (name, opt, rounds)=>{
		const w = await open(opt), rows = [];
		try{
			for(let r = 0; r < rounds; r += 1){ for(const [leg, id] of ROUTE.entries()){ rows.push({ round: r, leg, ...(await go(w, id)) }); save(name, rows); if(r === 0){ await shoot(w.p, `${name}-${leg + 1}-${id}`); } } }
			must(!w.errors.length, `页面报错:${w.errors.slice(0, 4).join(' | ')}`);
			return judge(rows, rounds);
		}finally{ await w.c.close(); }
	};
	const want = (x)=>!only.length || only.includes(x);
	if(want('zh')){ await check(`换模块(中文、空手,主线程慢 ${SLOW} 倍,${ROUNDS} 圈):加载画面不停、头一帧不卡`, ()=>run('zh', { lang: 'zh', input: 'hand' }, ROUNDS)); }
	if(want('en')){ await check(`换模块(英文、手柄,主线程慢 ${SLOW} 倍,${ROUNDS} 圈):加载画面不停、头一帧不卡`, ()=>run('en', { lang: 'en', input: 'controller' }, ROUNDS)); }
	if(want('room')){ await check('换模块(看见房间,一圈)', ()=>run('room', { lang: 'zh', input: 'hand', room: true }, 1)); }
	if(want('menu')){
		await check('换到一半系统菜单盖上来(还看得见 / 整个盖住),收起后照样进得去、会话不断', async ()=>{
			const w = await open({ lang: 'zh', input: 'hand' }), rows = [];
			try{
				const s0 = await w.p.evaluate(()=>{ window.__was = window.__xrdevice.activeSession; return !!window.__was; }); must(s0, '没进沉浸');
				const menu = (state, wait)=>async ()=>{ await w.p.waitForTimeout(wait); await w.p.evaluate((s)=>window.__xrdevice.updateVisibilityState(s), state); await w.p.waitForTimeout(2500); await w.p.evaluate(()=>window.__xrdevice.updateVisibilityState('visible')); };
				for(const [i, [id, state, wait]] of [['chart3d', 'visible-blurred', 150], ['pdsphere', 'hidden', 150], ['chart3d', 'hidden', 700], ['planetarium', 'visible-blurred', 700]].entries()){
					rows.push({ leg: i, state, ...(await go(w, id, menu(state, wait))) }); save('menu', rows); await shoot(w.p, `menu-${i + 1}-${id}`);
					must(await w.p.evaluate(()=>window.__xrdevice.activeSession === window.__was), `到 ${id} 时会话断了`);
				}
				must(!w.errors.length, `页面报错:${w.errors.slice(0, 4).join(' | ')}`);
				return rows.map((x)=>[x.to, x.state, x.first, x.linksAfter]);
			}finally{ await w.c.close(); }
		});
	}
	if(want('quit')){
		await check('换到一半退出沉浸:回到平面、画面在、不报错;再进去好好的。从平面进主限天球再出来,平面上那张也在', async ()=>{
			const w = await open({ lang: 'zh', input: 'hand' }), { p } = w, seen = [];
			// 系统收走会话(按 Meta 键退出):会话管家在会话上换过 end(),换模块途中调它只是把会话停着,得绕过去
			const quitNow = ()=>p.evaluate(()=>{ const s = window.__xrdevice.activeSession; if(s){ window.XRSession.prototype.end.call(s); } });
			try{
				for(const [id, wait] of [['chart3d', 50], ['chart3d', 600], ['pdsphere', 500]]){      // 加载画面出来以后多少毫秒:刚停下来 / 新模块备到一半
					await p.evaluate(()=>window.__horosaXRProbe.long(true));
					await w.slow(SLOW); await press(p, `module:${id}`);
					await p.waitForFunction(()=>window.__horosaXRProbe.long().pictures.some((x)=>x.on && x.frames), null, { timeout: 30000, polling: 20 }); await p.waitForTimeout(wait);
					await quitNow();
					await w.slow(1);
					await p.waitForFunction(()=>!window.__xrdevice.activeSession && !window.__horosaXRProbe.engine, null, { timeout: 30000 });
					// 平面那边真画着东西:取一张画布看有没有不同的颜色
					await p.waitForFunction(()=>[...document.querySelectorAll('.quest-stage canvas')].some((x)=>x.width > 200 && x.height > 200), null, { timeout: 60000 });
					await p.waitForTimeout(4000);
					const shot = path.join(out, `switch-quit-${id}-${wait}.png`); await p.screenshot({ path: shot }); seen.push([id, wait, fs.statSync(shot).size]);
					must(fs.statSync(shot).size > 40000, `平面上像是空白的(${shot})`);
					await p.locator('.quest-bar').getByRole('button', { name: '天文馆' }).first().click(); await p.waitForTimeout(3000);
					await p.locator('.quest-bar').getByRole('button', { name: '进入天球' }).first().click();
					await p.waitForFunction(()=>!!window.__horosaXRProbe.engine && typeof window.__horosaXRProbe.press === 'function', null, { timeout: 90000 }); await p.waitForTimeout(1500);
				}
				await quitNow();
				await p.waitForFunction(()=>!window.__xrdevice.activeSession && !window.__horosaXRProbe.engine, null, { timeout: 30000 }); await p.waitForTimeout(1500);
				await p.locator('.quest-bar').getByRole('button', { name: '主限法天球' }).first().click(); await p.waitForTimeout(5000);
				const canvas = ()=>p.locator('.quest-stage canvas').first().screenshot({ path: path.join(out, `switch-flat-${seen.length}.png`) }).then((b)=>b.length), had = await canvas(); seen.push(['pd', had]);
				await p.locator('.quest-bar').getByRole('button', { name: '进入天球' }).first().click();
				await p.waitForFunction(()=>!!window.__horosaXRProbe.engine && typeof window.__horosaXRProbe.press === 'function', null, { timeout: 90000 }); await p.waitForTimeout(1500);
				await quitNow(); await p.waitForFunction(()=>!window.__horosaXRProbe.engine, null, { timeout: 30000 }); await p.waitForTimeout(3000);
				const now = await canvas(); seen.push(['pd 出来', now]);
				must(now > had * 0.6, `主限天球退出沉浸后平面上像是空白的(${had} → ${now})`);
				must(!w.errors.length, `页面报错:${w.errors.slice(0, 4).join(' | ')}`);
				return seen;
			}finally{ await w.c.close(); }
		});
	}
	// 两张画面差多少:[差得看得出的点占几成, 平均差多少]。盖着的手、射线、提示都照样算
	const differ = (p, a, b)=>p.evaluate(async ([a, b])=>{
		const read = async (x)=>{ const i = new Image(); i.src = `data:image/png;base64,${x}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, c.width, c.height).data; };
		const [x, y] = [await read(a), await read(b)]; let far = 0, sum = 0;
		for(let i = 0; i < x.length; i += 4){ const d = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2])); sum += d; if(d > 24){ far += 1; } }
		return [Math.round(far / (x.length / 4) * 1e5) / 1e5, Math.round(sum / (x.length / 4) * 100) / 100];
	}, [a, b]);
	const picture = (p)=>p.evaluate(()=>window.__picture());
	if(want('keep')){
		await check(`换走的留着(两个,${ROUNDS} 圈):再去一回不编着色器、不建上下文、显卡不报错,画面同头一回`, async ()=>{
			const w = await open({ lang: 'zh', input: 'hand', keep: 2 }), rows = [], bad = [], cold = {}, seen = new Set();      // 开场那一回的天文馆是会话之前就挂上的,上下文不是回收池里的:留不住,在会话里再去一回才算
			try{
				await w.p.waitForTimeout(1500); cold.planetarium = await picture(w.p); fs.writeFileSync(path.join(out, 'switch-keep-0-planetarium.png'), Buffer.from(cold.planetarium, 'base64'));
				for(let r = 0; r < ROUNDS; r += 1){
					for(const [leg, id] of ROUTE.entries()){
						const row = { round: r, leg, warm: KEPT.includes(id) && seen.has(id), ...(await go(w, id)) }, who = `第 ${r + 1} 圈 ${leg + 1}→${id}`;
						seen.add(id); rows.push(row); await w.p.waitForTimeout(700);
						const now = await picture(w.p); if(!cold[id]){ cold[id] = now; }
						row.differ = await differ(w.p, cold[id], now);
						if(r < 2){ fs.writeFileSync(path.join(out, `switch-keep-${r + 1}-${leg + 1}-${id}.png`), Buffer.from(now, 'base64')); }
						save('keep', rows);
						if(row.error){ bad.push(`${who} 显卡报错 ${row.error}`); }
						if(row.warm && row.links){ bad.push(`${who} 又编了 ${row.links} 个着色器:${JSON.stringify(row.what.map((x)=>x[1].slice(0, 80)))}`); }
						if(row.warm && row.contexts){ bad.push(`${who} 又建了 ${row.contexts} 个上下文`); }
						if(row.warm && row.differ[0] > 0.004){ bad.push(`${who} 画面与头一回不同 ${row.differ}`); }
						if(row.warm && !(row.clear <= WARM_ALL_MS)){ bad.push(`${who} 点下到全亮 ${row.clear} 毫秒`); }
						if(row.warm && row.hole > WARM_HOLE_MS){ bad.push(`${who} 黑着 ${row.hole} 毫秒没人画`); }
						if(row.first > (row.warm ? WARM_FIRST_MS : FIRST_MS) && r > 0){ bad.push(`${who} 头一帧 ${row.first} 毫秒`); }
						if(row.linksAfter){ bad.push(`${who} 进来以后又现编了 ${row.linksAfter} 个`); }
					}
				}
				const legs = ROUTE.map((to, i)=>{ const at = rows.filter((x)=>x.leg === i && x.warm === KEPT.includes(to)); return { leg: `${i + 1}→${to}`, warm: KEPT.includes(to), clear: mid(at.map((x)=>x.clear)), seen: mid(at.map((x)=>x.seen)), gap: mid(at.map((x)=>x.gap)), hole: mid(at.map((x)=>x.hole)), first: mid(at.map((x)=>x.first)), pictures: mid(at.map((x)=>x.pictures)), differ: Math.max(...at.map((x)=>x.differ[0])) }; });
				if(w.errors.length){ bad.push(`页面报错:${w.errors.slice(0, 4).join(' | ')}`); }
				must(!bad.length, `${bad.slice(0, 8).join(';')} · ${JSON.stringify(legs)}`);
				return { legs, pool: rows[rows.length - 1].pool };
			}finally{ await w.c.close(); }
		});
	}
	if(want('away')){
		// 同一串动作走两遍:一遍留着两个、一遍一个不留(= 从头搭,当作对的),每一站的画面与盘上的名字都要一样
		const trip = async (keep)=>{
			const w = await open({ lang: 'zh', input: 'hand', keep }), { p } = w, stops = [];
			// 停着的那一份(最后睡下的)被谁动了一下
			const spoil = ()=>p.evaluate(()=>{ const gl = window.__slept[window.__slept.length - 1]; if(gl){ gl.createTexture(); } return window.__slept.length; });
			const stop = async (name, id, during = null, tap = null)=>{
				const row = { name, ...(await go(w, id, during, tap)) }; await p.waitForTimeout(700);
				row.shot = await picture(p); Object.assign(row, await p.evaluate(()=>{ const r = window.__horosaXRProbe.read(); return { jd: r.jd || null, pd: r.pd ? [r.pd.playing, r.pd.held, r.pd.speed, r.pd.selected, r.pd.turned] : null }; })); row.list = id === 'chart3d' ? (await p.evaluate(()=>window.__horosaXRProbe.chartNames())).map((x)=>x.split('|')[0]).sort() : [];
				must(await p.evaluate(()=>window.__xrdevice.activeSession === window.__was), `「${name}」时会话断了`);
				fs.writeFileSync(path.join(out, `switch-away-${keep}-${stops.length + 1}-${id}.png`), Buffer.from(row.shot, 'base64')); stops.push(row); return row;
			};
			try{
				await p.evaluate(()=>{ window.__was = window.__xrdevice.activeSession; const P = window.__horosaGlPool, { sleep } = P; window.__slept = []; P.sleep = (gl)=>{ window.__slept.push(gl); return sleep(gl); }; });
				await stop('头一回', 'chart3d'); await stop('回天文馆', 'planetarium');
				await press(p, 'time:+1mo'); await p.waitForTimeout(1500);
				await stop('起成另一张盘', 'chart3d', null, 'cast:chart3d'); await stop('再回天文馆', 'planetarium'); await stop('同一张盘再来', 'chart3d'); await stop('第三回天文馆', 'planetarium');
				await press(p, 'lang:en'); await p.waitForTimeout(1200); await stop('换成英文再去', 'chart3d'); await stop('英文天文馆', 'planetarium');
				const n = await spoil(); if(keep){ must(n > 0, '没有停着的可弄脏'); } await stop('弄脏了再去', 'chart3d'); await stop('第五回天文馆', 'planetarium');
				await stop('正换着弄脏', 'chart3d', spoil);
				// 主限天球:放着一条推运、改了快慢就走,回来是没选过的样子;另起一张盘再去,画的是新的那张
				await stop('主限天球', 'pdsphere'); await press(p, 'play:200'); await press(p, 'pd:row:3'); await p.waitForTimeout(700); await stop('第六回天文馆', 'planetarium'); await stop('放过推运再来', 'pdsphere');
				await stop('第七回天文馆', 'planetarium'); await press(p, 'time:+1mo'); await p.waitForTimeout(1500); await stop('起成另一张主限天球', 'pdsphere', null, 'cast:pdsphere'); await stop('那张盘的星盘', 'chart3d');
				return { stops, errors: w.errors };
			}finally{ await w.c.close(); }
		};
		await check('走开的工夫换了盘、换了语言、停着的那份被弄脏:画出来的与从头搭的一样,会话不断', async ()=>{
			const a = await trip(2), b = await trip(0), id = (x)=>x.to === 'planetarium', bad = [], w = await open({ lang: 'zh', input: 'hand', keep: 0 });
			try{
				for(const [i, x] of a.stops.entries()){
					const y = b.stops[i]; x.differ = await differ(w.p, y.shot, x.shot);
					if(JSON.stringify(x.list) !== JSON.stringify(y.list)){ bad.push(`「${x.name}」盘上的名字不同:${x.list.filter((q)=>!y.list.includes(q)).slice(0, 5)} ≠ ${y.list.filter((q)=>!x.list.includes(q)).slice(0, 5)}`); }
					if(Math.abs((x.jd || 0) - (y.jd || 0)) > 0.003){ bad.push(`「${x.name}」画的时刻不同:${x.jd} ≠ ${y.jd}`); }
					if(JSON.stringify(x.pd) !== JSON.stringify(y.pd)){ bad.push(`「${x.name}」主限天球停在别处:${JSON.stringify(x.pd)} ≠ ${JSON.stringify(y.pd)}`); }
					// 天文馆的宿名、星座名摆在哪儿看排的那一刻眼睛朝哪儿(转头超过几度才重排):叫醒的那一份照走开前的朝向排着,差一点不算错
					if(x.differ[0] > (id(x) ? 0.02 : 0.004)){ bad.push(`「${x.name}」画面不同 ${x.differ}`); }
				}
			}finally{ await w.c.close(); }
			const drop = ({ shot, list, ...x })=>({ ...x, names: list.length }); save('away', a.stops.map(drop)); save('away-cold', b.stops.map(drop));
			const by = (n)=>a.stops.find((x)=>x.name === n);
			['起成另一张盘', '换成英文再去', '弄脏了再去', '正换着弄脏', '起成另一张主限天球', '那张盘的星盘'].forEach((n)=>{ if(!by(n).links){ bad.push(`「${n}」没有从头搭`); } });
			['同一张盘再来', '第三回天文馆', '放过推运再来'].forEach((n)=>{ if(by(n).links){ bad.push(`「${n}」本来接得上,却重搭了`); } });
			[...a.errors.filter((x)=>!/没叫醒/.test(x)), ...b.errors].slice(0, 4).forEach((x)=>bad.push(`页面报错:${x}`));
			must(!bad.length, bad.slice(0, 10).join(';'));
			return a.stops.map((x)=>[x.name, x.clear, x.links, x.differ[0]]);
		});
	}
	if(want('gap')){
		await check('留着的正要叫醒时系统菜单盖上来、人退出:会话不断 / 退得干净,再进去好好的', async ()=>{
			const w = await open({ lang: 'zh', input: 'hand', keep: 2 }), { p } = w, seen = [];
			const quitNow = ()=>p.evaluate(()=>{ const s = window.__xrdevice.activeSession; if(s){ window.XRSession.prototype.end.call(s); } });
			const slots = ()=>p.evaluate(()=>[document.querySelectorAll('.quest-slot').length, document.querySelectorAll('.quest-slot.is-parked').length]);
			try{
				await p.evaluate(()=>{ window.__was = window.__xrdevice.activeSession; });
				await go(w, 'chart3d'); await go(w, 'planetarium');
				// 从点下去算:还在暗下去 / 刚停好 / 新的一页刚接手;看得见但失了焦、整个盖住各来一回
				for(const [id, state, wait] of [['chart3d', 'hidden', 40], ['planetarium', 'visible-blurred', 100], ['chart3d', 'hidden', 130], ['planetarium', 'hidden', 180]]){
					const row = await go(w, id, async ()=>{ await p.waitForTimeout(wait); await p.evaluate((s)=>window.__xrdevice.updateVisibilityState(s), state); await p.waitForTimeout(1500); await p.evaluate(()=>window.__xrdevice.updateVisibilityState('visible')); });
					seen.push([id, state, wait, row.links, row.pictures, row.error]); await shoot(p, `gap-menu-${seen.length}-${id}`);
					must(await p.evaluate(()=>window.__xrdevice.activeSession === window.__was), `到 ${id} 时会话断了`); must(row.dark < 0.01, `到 ${id} 以后没亮起来`);
				}
				for(const wait of [30, 90, 150, 260]){
					must((await slots())[1] > 0, '没有停着的');
					await w.slow(SLOW); await press(p, 'module:chart3d'); await p.waitForTimeout(wait); await quitNow(); await w.slow(1);
					await p.waitForFunction(()=>!window.__xrdevice.activeSession && !window.__horosaXRProbe.engine, null, { timeout: 30000 }); await p.waitForTimeout(4000);
					const [all, parked] = await slots(); must(all === 1 && !parked, `退出以后页面上还有 ${all} 页(停着 ${parked})`);
					const shot = path.join(out, `switch-gap-quit-${wait}.png`); await p.screenshot({ path: shot }); must(fs.statSync(shot).size > 40000, `平面上像是空白的(${shot})`); seen.push(['quit', wait, fs.statSync(shot).size, await p.evaluate(()=>JSON.parse(localStorage.getItem('horosa.quest.session.v1') || '{}').module)]);
					await p.locator('.quest-bar').getByRole('button', { name: '天文馆' }).first().click(); await p.waitForTimeout(3000);
					await p.locator('.quest-bar').getByRole('button', { name: '进入天球' }).first().click();
					await p.waitForFunction(()=>!!window.__horosaXRProbe.engine && typeof window.__horosaXRProbe.press === 'function', null, { timeout: 90000 }); await p.waitForTimeout(1500);
					await go(w, 'chart3d'); await go(w, 'planetarium');
				}
				must(!w.errors.length, `页面报错:${w.errors.slice(0, 4).join(' | ')}`);
				return seen;
			}finally{ await w.c.close(); }
		});
	}
	if(want('icon')){
		await check('从图标打开、三个模块走一圈再走一圈:整幅图层一共只建两张(加载画面一张、引擎一张),启动那一套收进了回收池', async ()=>{
			const w = await open({ lang: 'zh', input: 'hand', keep: 2, icon: true }), { p } = w;
			try{
				for(const id of [...ROUTE, ...ROUTE]){ await p.evaluate(()=>window.__horosaXRProbe.long(true)); await press(p, `module:${id}`); await arrived(p, id); await p.waitForTimeout(600); }      // 一进来就换、接着换:不许等清扫(两秒)才空出来
				await p.waitForTimeout(2500);
				const made = await p.evaluate(()=>window.__projections), pool = await p.evaluate(()=>window.__horosaGlPool.stats().map((e)=>[e.used, e.layers.filter((l)=>/^createProjection/.test(l)).length]));
				// 建过的都跟到会话结束,销毁也不还;头显摘下再戴上时还会一起重建(见 docs/QUEST_PLAYBOOK.md)
				const boot = await p.evaluate(()=>{ const b = window.HorosaXrBoot.painter; return b && { frames: b.frames, stopped: b.stopped, error: b.error ? String(b.error) : '' }; });
				must(boot && boot.frames > 0 && boot.stopped && !boot.error, `启动时的加载画面没画好:${JSON.stringify(boot)}`);
				must(made.length === 2 && Math.min(...made) === 1, `整幅图层建了 ${made.length} 张(倍数 ${made.join('、')})`);
				must(pool.length === 2 && pool.every(([, n])=>n === 1), `回收池:${JSON.stringify(pool)}`);
				// 再打开一回:上次记下了那片天,加载画面画的就是它,交给引擎时几帧里化过去
				await p.waitForFunction(()=>{ const n = JSON.parse(localStorage.getItem('horosa.quest.nextOpen.v1') || 'null'); return !!(n && n.sky); }, null, { timeout: 90000 }); await p.reload();
				await p.waitForFunction(()=>window.HorosaXrBoot && window.HorosaXrBoot.painter && window.HorosaXrBoot.painter.stopped && !!window.__horosaXRProbe.engine, null, { timeout: 120000 }); await p.waitForTimeout(500);
				const next = await p.evaluate(()=>{ const b = window.HorosaXrBoot.painter; return { sky: !!b.sky, frames: b.frames, error: b.error ? String(b.error) : '', made: window.__projections, faded: (window.__faded || []).map((v)=>Math.round(v * 100) / 100) }; });
				must(next.sky && next.frames > 0 && !next.error && next.made.length === 2, `第二次打开:${JSON.stringify(next)}`);
				must(next.faded.length === 8 && next.faded.every((v, i)=>v > 0 && v < (i ? next.faded[i - 1] : 1)), `交接时没有化过去:${JSON.stringify(next.faded)}`);
				must(!w.errors.length, `页面报错:${w.errors.slice(0, 4).join(' | ')}`);
				return { made, pool, boot, next };
			}finally{ await w.c.close(); }
		});
	}
	if(want('many')){
		await check('留着两个来回四十五次:显卡资源、页面上的画布、监听与内存都不涨,会话不断', async ()=>{
			const w = await open({ lang: 'zh', input: 'controller', keep: 2 }), { p } = w, rows = [], bad = [], MANY = Number(process.env.SWITCH_MANY || 45);
			try{
				await p.evaluate(()=>{ window.__was = window.__xrdevice.activeSession; });
				for(let i = 0; i < MANY; i += 1){
					const id = ROUTE[i % ROUTE.length], at = await p.evaluate(()=>performance.now());
					await p.evaluate(()=>window.__horosaXRProbe.long(true)); await press(p, `module:${id}`); await arrived(p, id); await p.waitForTimeout(900);
					const { metrics } = i % 4 === 3 ? await (async ()=>{ await w.cdp.send('Performance.enable'); await w.cdp.send('HeapProfiler.collectGarbage'); return w.cdp.send('Performance.getMetrics'); })() : { metrics: [] }, of = (n)=>(metrics.find((m)=>m.name === n) || {}).value;
					rows.push({ i, id, live: await p.evaluate(()=>window.__switch.live()), slots: await p.evaluate(()=>document.querySelectorAll('.quest-slot').length), canvases: await p.evaluate(()=>document.querySelectorAll('canvas').length), pool: await p.evaluate(()=>window.__horosaGlPool.stats().map((e)=>[e.used, e.made || 0, e.layers.length, ...(e.sleepers || []).map((s)=>`${s.made}${s.dirty}`)])), error: await p.evaluate(()=>window.__layerNow.gl.getError()), heap: of('JSHeapUsedSize') ? Math.round(of('JSHeapUsedSize') / 1e6) : undefined, listeners: of('JSEventListeners'), nodes: of('Nodes'), since: i >= 12 ? await p.evaluate((t)=>window.__switch.since(t), at) : [] });
					save('many', rows);
					must(await p.evaluate(()=>window.__xrdevice.activeSession === window.__was), `第 ${i + 1} 次到 ${id} 时会话断了`);
				}
				// 同一页前后两回比:第三圈起就该不变了
				const at = (i)=>rows[i], first = 8, end = MANY - 1 - ((MANY - 1 - first) % 4);
				Object.keys(at(end).live).forEach((k)=>{ const a = at(first).live[k] || 0, b = at(end).live[k]; if(b > a){ bad.push(`${k} ${a} → ${b}`); } });
				rows.forEach((x)=>{ if(x.error && x.i > 3){ bad.push(`第 ${x.i + 1} 次显卡报错 ${x.error}`); } });
				if(at(end).canvases > at(first).canvases){ bad.push(`画布 ${at(first).canvases} → ${at(end).canvases}`); }
				const heaps = rows.filter((x)=>x.heap), a = heaps[2], b = heaps[heaps.length - 1];
				if(b.heap > a.heap * 1.25){ bad.push(`网页内存 ${a.heap} → ${b.heap} MB`); } if(b.listeners > a.listeners * 1.2 + 20){ bad.push(`监听 ${a.listeners} → ${b.listeners}`); }
				if(w.errors.length){ bad.push(`页面报错:${w.errors.slice(0, 4).join(' | ')}`); }
				must(!bad.length, `${bad.slice(0, 10).join(';')} · 最后一次新添的:${JSON.stringify(at(end).since.slice(0, 6))}`);
				return { live: at(end).live, heap: heaps.map((x)=>x.heap), listeners: [a.listeners, b.listeners], pool: at(end).pool };
			}finally{ await w.c.close(); }
		});
	}
};
