// 头显启动脚本:网页一解析到这里(排在 <head> 最前、先于样式与应用脚本)就申请沉浸会话,并往里画「加载画面」。
// 为什么单独一份:应用脚本有好几兆、计算引擎几十兆,首次打开还要从网上下载;等它们到了再进沉浸,头显里会空等几秒到一分钟
// (商店要求:启动 4 秒内要有跟着头转的画面,或在头显里有加载提示)。这里不依赖任何别的文件,装配站点时内联进 index.html。
//
// window.HorosaXrBoot:
//   state      'idle'(不是从应用图标打开,不自动进) | 'requesting' | 'live' | 'failed' | 'ended'
//   promise    申请的结果:会话,或 null(没申请 / 没申请到)
//   session / painter
//   setStatus({ text, sub, frac })   加载画面上的字与进度(0–1);换模块时的加载画面共用
//   engine     提前起好的计算引擎线程 { worker, messages, error, taken }(起不了是 null)
//   leaving    应用自己决定退出(不是系统收走会话):不再自动回来
//   createPainter(session, opts)     往会话里画加载画面 → { ready, release(), stop() }(会话管家换模块时也用它)
(function(win){
	'use strict';
	if(!win || win.HorosaXrBoot){ return; }
	var nav = win.navigator;
	var doc = win.document;
	// 与 xr/sessionKeeper.js 的 KEEP_SESSION_INIT 一致(会话一旦开了就加不了功能;测试对照)
	var INIT = { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'layers'] };
	var PAINTER_READY_MS = 1000;
	var PAINTER_RELEASE_MS = 10000;
	var LOSE_CONTEXT_MS = 8000;
	// 页面刚打开、还没拿到焦点时可能被拒;刚退出就重开时,上一个会话还没收完,也会被拒(报「不支持」):隔一会儿再试
	var RETRY_MS = [250, 400, 400, 400, 400, 400, 400, 400, 400, 400, 500, 1000, 2000, 3000];
	var NO_TAP_TRIES = 5;   // 报「要用户点一下」(普通网页带 ?xr 打开):再试几次就作罢,把「进入天球」入口给出来
	var PANEL_M = { w: 1.5, h: 0.9375, dist: 2 };
	var PANEL_PX = { w: 1024, h: 640 };
	var RING = { x: 512, y: 210, r: 118 };  // 圆环在画布上的位置(像素)
	var FOLLOW = Math.cos(40 * Math.PI / 180);   // 转头超过 40° 加载牌跟过去,不会转个身就看不见
	var zh = false;
	try{ zh = win.localStorage.getItem('horosa.quest.lang.v1') === 'zh'; }catch(e){ /* 存储不可用:英文 */ }
	var firstRun = !(nav && nav.serviceWorker && nav.serviceWorker.controller);
	var status = {
		title: zh ? '星阙 3D' : 'Horosa 3D',
		text: zh ? '正在载入…' : 'Loading…',
		sub: firstRun ? (zh ? '首次打开约下载 30 MB,之后几秒即开、断网可用' : 'First launch downloads about 30 MB. After that it opens in seconds, even offline.') : '',
		frac: 0.05,
	};
	var statusRev = 1;

	// 计算引擎的线程现在就起:等应用脚本下载、解析完再起要白等近一秒(头显上更久)。应用起来后接过去
	// (quest/engine/engineClient.js);接手之前它报的消息先记着
	function startEngine(){
		try{
			var e = { worker: new win.Worker(new win.URL('engine/worker.mjs', doc.baseURI), { type: 'module' }), messages: [], error: null, taken: false };
			e.worker.onmessage = function(ev){ e.messages.push(ev.data); };
			e.worker.onerror = function(ev){ e.error = ev || {}; };
			return e;
		}catch(err){ return null; }   // 起不了:应用自己会再起一次并报原因
	}

	function setStatus(next){
		var changed = false;
		['title', 'text', 'sub', 'frac'].forEach(function(k){
			if(next && next[k] !== undefined && next[k] !== status[k]){ status[k] = next[k]; changed = true; }
		});
		if(changed){ statusRev += 1; }
	}

	function drawPanel(ctx){
		var W = PANEL_PX.w;
		var H = PANEL_PX.h;
		var font = '-apple-system,"Noto Sans SC","Noto Sans CJK SC","PingFang SC",sans-serif';
		ctx.clearRect(0, 0, W, H);
		ctx.lineCap = 'round';
		ctx.lineWidth = 5;
		ctx.strokeStyle = 'rgba(239,228,210,0.22)';
		ctx.beginPath();
		ctx.arc(RING.x, RING.y, RING.r, 0, Math.PI * 2);
		ctx.stroke();
		ctx.lineWidth = 9;
		ctx.strokeStyle = '#e7bd75';
		ctx.beginPath();
		ctx.arc(RING.x, RING.y, RING.r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, Math.max(0.02, status.frac)));
		ctx.stroke();
		ctx.fillStyle = '#e7bd75';
		ctx.beginPath();
		ctx.arc(RING.x, RING.y, 11, 0, Math.PI * 2);
		ctx.fill();
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillStyle = '#efe4d2';
		ctx.font = '600 58px ' + font;
		ctx.fillText(status.title, W / 2, 410, W - 40);
		ctx.font = '400 36px ' + font;
		ctx.fillText(status.text, W / 2, 486, W - 40);
		if(status.sub){
			ctx.fillStyle = '#b7ad9f';
			ctx.font = '400 26px ' + font;
			wrap(ctx, status.sub, W - 120).slice(0, 2).forEach(function(line, i){ ctx.fillText(line, W / 2, 548 + i * 36, W - 40); });
		}
	}
	function wrap(ctx, text, max){
		var out = [];
		var line = '';
		(/[㐀-鿿]/.test(text) ? text.split('') : text.split(/(?<= )/)).forEach(function(w){
			if(line && ctx.measureText(line + w).width > max){ out.push(line); line = w; }else{ line += w; }
		});
		if(line){ out.push(line); }
		return out;
	}

	var VS_QUAD = 'attribute vec2 p;uniform mat4 proj;uniform mat4 view;uniform vec3 at;uniform vec3 right;uniform vec2 size;varying vec2 uv;'
		+ 'void main(){uv=vec2(p.x+0.5,0.5-p.y);gl_Position=proj*view*vec4(at+right*(p.x*size.x)+vec3(0.0,p.y*size.y,0.0),1.0);}';
	var FS_QUAD = 'precision mediump float;varying vec2 uv;uniform sampler2D tex;void main(){gl_FragColor=texture2D(tex,uv);}';
	var VS_PT = 'attribute vec4 p;uniform mat4 proj;uniform mat4 view;varying float a;'
		+ 'void main(){a=p.w;gl_PointSize=p.w>1.5?18.0:(2.0+2.5*p.w);gl_Position=proj*view*vec4(p.xyz,1.0);}';
	var FS_PT = 'precision mediump float;varying float a;void main(){float d=length(gl_PointCoord-0.5);float k=1.0-smoothstep(0.3,0.5,d);'
		+ 'vec3 c=a>1.5?vec3(0.906,0.741,0.459):vec3(0.94,0.89,0.82);float s=min(a,1.0)*k;gl_FragColor=vec4(c*s,s);}';

	function program(gl, vs, fs){
		var p = gl.createProgram();
		[[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function(x){
			var s = gl.createShader(x[0]);
			gl.shaderSource(s, x[1]);
			gl.compileShader(s);
			gl.attachShader(p, s);
		});
		gl.bindAttribLocation(p, 0, 'p');
		gl.linkProgram(p);
		return p;
	}

	// 星点:均匀撒在半径 40 米的球面上(跟头转的参照物),次序固定,每次一样
	function starField(n){
		var out = new Float32Array(n * 4);
		var seed = 7;
		var rnd = function(){ seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
		for(var i = 0; i < n; i += 1){
			var y = rnd() * 2 - 1;
			var a = rnd() * Math.PI * 2;
			var r = Math.sqrt(1 - y * y) * 40;
			out[i * 4] = Math.cos(a) * r;
			out[i * 4 + 1] = y * 40;
			out[i * 4 + 2] = Math.sin(a) * r;
			out[i * 4 + 3] = 0.2 + 0.8 * Math.pow(rnd(), 3);
		}
		return out;
	}

	function createScene(gl){
		var quad = program(gl, VS_QUAD, FS_QUAD);
		var pt = program(gl, VS_PT, FS_PT);
		var qBuf = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, qBuf);
		gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
		var N = 900;
		var sBuf = gl.createBuffer();
		gl.bindBuffer(gl.ARRAY_BUFFER, sBuf);
		gl.bufferData(gl.ARRAY_BUFFER, starField(N), gl.STATIC_DRAW);
		var dBuf = gl.createBuffer();
		var dot = new Float32Array(4);
		var tex = gl.createTexture();
		var canvas = doc.createElement('canvas');
		canvas.width = PANEL_PX.w;
		canvas.height = PANEL_PX.h;
		var ctx = canvas.getContext('2d');
		var rev = 0;
		var u = function(p, n){ return gl.getUniformLocation(p, n); };
		var U = { q: { proj: u(quad, 'proj'), view: u(quad, 'view'), at: u(quad, 'at'), right: u(quad, 'right'), size: u(quad, 'size'), tex: u(quad, 'tex') }, p: { proj: u(pt, 'proj'), view: u(pt, 'view') } };
		var face = null;   // 加载牌朝向(水平单位向量 x, z)与中心
		var at = [0, 0, -PANEL_M.dist];
		// 每帧一次:摆牌(第一次测到位姿时摆到正前方;转头转远了跟过去)、字变了重画、环上的亮点走一格
		function update(t, m){
			if(m){
				var fx = -m[8];
				var fz = -m[10];
				var l = Math.hypot(fx, fz);
				if(l > 0.2){
					fx /= l; fz /= l;
					if(!face || fx * face[0] + fz * face[1] < FOLLOW){
						face = [fx, fz];
						at = [m[12] + fx * PANEL_M.dist, m[13], m[14] + fz * PANEL_M.dist];
					}
				}
			}
			if(rev !== statusRev && ctx){
				rev = statusRev;
				drawPanel(ctx);
				gl.bindTexture(gl.TEXTURE_2D, tex);
				gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
				gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
				gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
			}
			var f = face || [0, -1];
			var right = [-f[1], 0, f[0]];
			var ang = (t / 1000) * 2.2;
			var dx = (RING.x / PANEL_PX.w - 0.5 + Math.cos(ang) * RING.r / PANEL_PX.w) * PANEL_M.w;
			var dy = (0.5 - RING.y / PANEL_PX.h + Math.sin(-ang) * RING.r / PANEL_PX.h) * PANEL_M.h;
			dot[0] = at[0] + right[0] * dx - f[0] * 0.01;
			dot[1] = at[1] + dy;
			dot[2] = at[2] + right[2] * dx - f[1] * 0.01;
			dot[3] = 2;
			gl.bindBuffer(gl.ARRAY_BUFFER, dBuf);
			gl.bufferData(gl.ARRAY_BUFFER, dot, gl.DYNAMIC_DRAW);
			scene.right = right;
		}
		function points(buf, n){
			gl.bindBuffer(gl.ARRAY_BUFFER, buf);
			gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
			gl.drawArrays(gl.POINTS, 0, n);
		}
		function draw(proj, view){
			gl.disable(gl.DEPTH_TEST);
			gl.disable(gl.CULL_FACE);
			gl.enable(gl.BLEND);
			gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
			gl.enableVertexAttribArray(0);
			gl.useProgram(pt);
			gl.uniformMatrix4fv(U.p.proj, false, proj);
			gl.uniformMatrix4fv(U.p.view, false, view);
			points(sBuf, N);
			gl.useProgram(quad);
			gl.uniformMatrix4fv(U.q.proj, false, proj);
			gl.uniformMatrix4fv(U.q.view, false, view);
			gl.uniform3fv(U.q.at, at);
			gl.uniform3fv(U.q.right, scene.right);
			gl.uniform2f(U.q.size, PANEL_M.w, PANEL_M.h);
			gl.activeTexture(gl.TEXTURE0);
			gl.bindTexture(gl.TEXTURE_2D, tex);
			gl.uniform1i(U.q.tex, 0);
			gl.bindBuffer(gl.ARRAY_BUFFER, qBuf);
			gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
			gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
			gl.useProgram(pt);
			points(dBuf, 1);
		}
		var scene = { update: update, draw: draw, right: [1, 0, 0] };
		return scene;
	}

	// raf / caf:会话原本的逐帧回调(会话管家接管后会给会话换上记账的那份,加载画面要绕过记账)
	function createPainter(session, opts){
		var o = opts || {};
		var setTimer = o.setTimer || function(f, ms){ return setTimeout(f, ms); };
		var raf = o.raf || session.requestAnimationFrame.bind(session);
		var caf = o.caf || session.cancelAnimationFrame.bind(session);
		var Layer = o.Layer !== undefined ? o.Layer : (typeof XRWebGLLayer !== 'undefined' ? XRWebGLLayer : null);
		var Binding = o.Binding !== undefined ? o.Binding : (typeof XRWebGLBinding !== 'undefined' ? XRWebGLBinding : null);
		var gl = null;
		var rafId = null;
		var stopped = false;
		var released = false;
		var layer = null;
		var binding = null;
		var fb = null;
		var space = null;
		var scene = null;
		var api = {};
		api.frames = 0;
		api.ready = new Promise(function(resolve){
			var done = function(){ resolve(); };
			setTimer(done, PAINTER_READY_MS);
			(async function(){
				if(!Layer && !Binding){ done(); return; }
				var canvas = doc.createElement('canvas');
				canvas.width = 2;
				canvas.height = 2;
				var ctxOpt = { xrCompatible: true, antialias: false, alpha: false, depth: false };
				gl = canvas.getContext('webgl2', ctxOpt) || canvas.getContext('webgl', ctxOpt);
				if(!gl){ done(); return; }
				if(typeof gl.makeXRCompatible === 'function'){ await gl.makeXRCompatible(); }
				if(stopped){ done(); return; }
				var feats = session.enabledFeatures;
				var hasLayers = !!(Binding && feats && Array.prototype.indexOf.call(feats, 'layers') >= 0);
				try{
					if(!Layer || hasLayers){ throw new Error('layers'); }
					layer = new Layer(session, gl, { antialias: true, depth: false });
					session.updateRenderState({ baseLayer: layer });
				}catch(e){
					layer = null;
					if(!Binding){ throw e; }
					binding = new Binding(session, gl);
					layer = binding.createProjectionLayer({ colorFormat: gl.RGBA8 || 0x8058, scaleFactor: 1 });
					session.updateRenderState({ layers: [layer] });
					fb = gl.createFramebuffer();
				}
				// 'local':原点在开场时的头位,加载牌就在眼前的高度
				try{ space = await session.requestReferenceSpace('local'); }catch(e){ space = null; }
				scene = createScene(gl);
				var onScreen = function(){
					var rs = session.renderState;
					if(!rs){ return false; }
					return binding ? !!rs.layers && Array.prototype.indexOf.call(rs.layers, layer) >= 0 : rs.baseLayer === layer;
				};
				var frame = function(t, xrFrame){
					rafId = null;
					if(stopped || !gl){ return; }
					// 交接后一直画到新引擎的图层换上为止(停早了中间是黑的)
					if(released && !onScreen()){ api.stop(); return; }
					rafId = raf(frame);
					done();
					if(!onScreen()){ return; }   // 图层要等下一帧才生效
					var pose = space && xrFrame && xrFrame.getViewerPose ? xrFrame.getViewerPose(space) : null;
					var views = pose ? pose.views : [];
					scene.update(t, pose ? pose.transform.matrix : null);
					gl.clearColor(0.012, 0.012, 0.02, 1);
					if(!binding){
						gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
						gl.clear(gl.COLOR_BUFFER_BIT);
					}
					for(var i = 0; i < views.length; i += 1){
						var v = views[i];
						var vp;
						if(binding){
							var sub = binding.getViewSubImage(layer, v);
							if(!sub){ continue; }
							vp = sub.viewport;
							gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
							gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sub.colorTexture, 0);
						}else{
							vp = layer.getViewport(v);
							if(!vp){ continue; }
						}
						gl.viewport(vp.x, vp.y, vp.width, vp.height);
						if(binding){
							gl.enable(gl.SCISSOR_TEST);
							gl.scissor(vp.x, vp.y, vp.width, vp.height);
							gl.clear(gl.COLOR_BUFFER_BIT);
							gl.disable(gl.SCISSOR_TEST);
						}
						scene.draw(v.projectionMatrix, v.transform.inverse.matrix);
					}
					if(binding){ gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
					if(views.length){
						if(!api.frames && boot.painter === api){ boot.marks.first = clock(); }
						api.frames += 1;
					}
				};
				rafId = raf(frame);
			})().catch(function(e){ api.error = e; done(); });
		});
		api.release = function(){
			if(released || stopped){ return; }
			released = true;
			setTimer(function(){ api.stop(); }, PAINTER_RELEASE_MS);
		};
		// 停画。上下文晚几秒再丢:新引擎换上自己的图层要到下一帧才生效,这期间会话里挂的仍是这一层
		api.stop = function(){
			if(stopped){ return; }
			stopped = true;
			if(rafId !== null){ try{ caf(rafId); }catch(e){ /* 会话已结束 */ } rafId = null; }
			var g = gl;
			gl = null;
			if(g){
				var lose = function(){
					try{ var ext = g.getExtension('WEBGL_lose_context'); if(ext){ ext.loseContext(); } }catch(e){ /* 不支持 */ }
				};
				// 上下文是回收池里的(见 app/quest/xr/glPool.js):还回去不影响正挂着的图层,马上还,下一份加载画面接着用同一套
				var pool = win.__horosaGlPool;
				if(pool && pool.owns(g)){ lose(); }else{ setTimer(lose, LOSE_CONTEXT_MS); }
			}
		};
		return api;
	}

	// 与 questXrBridge.launchedAsApp 同一口径(测试对照):主屏图标 / 应用库打开,或地址带 ?xr
	function launchedAsApp(){
		try{
			if(new URLSearchParams(win.location.search || '').has('xr')){ return true; }
			return win.matchMedia('(display-mode: standalone)').matches || win.matchMedia('(display-mode: fullscreen)').matches;
		}catch(e){ return false; }
	}

	var clock = function(){ return win.performance && win.performance.now ? Math.round(win.performance.now()) : 0; };
	// marks:申请 / 拿到会话 / 加载画面第一帧的时刻(毫秒,从网页打开算起),真机核对「4 秒内出画面」用
	var boot = { marks: {}, state: 'idle', session: null, painter: null, promise: null, error: null, leaving: false, setStatus: setStatus, getStatus: function(){ return Object.assign({}, status); }, createPainter: createPainter, INIT: INIT };
	win.HorosaXrBoot = boot;
	boot.engine = startEngine();

	// 会话已经结束、页面却又摆在人面前:头显浏览器会把还活着的旧页面接给新一次打开(从主页回来、重开得快时都见过),
	// 启动脚本早跑过了,不管的话人看到的就是一个平面窗口。重新载入 = 当成一次新的打开,照样直接进沉浸。
	// 应用内正常退出时系统随即关掉应用,等不到这一步;一分钟内至多自动回来两次,不会来回折腾
	var BACK_MS = 1500;
	var BACK_KEY = 'horosa.quest.xrBack.v1';
	var backTimer = null;
	function mayComeBack(now){
		var past = [];
		try{ past = JSON.parse(win.sessionStorage.getItem(BACK_KEY) || '[]'); }catch(e){ past = []; }
		past = (Array.isArray(past) ? past : []).filter(function(t){ return now - t < 60000 && t <= now; });
		if(past.length >= 2){ return false; }
		past.push(now);
		try{ win.sessionStorage.setItem(BACK_KEY, JSON.stringify(past)); }catch(e){ return false; }   // 记不住次数就不自动回来
		return true;
	}
	function comeBack(ms){
		if(backTimer !== null){ clearTimeout(backTimer); }
		backTimer = setTimeout(function(){
			backTimer = null;
			if(boot.state !== 'ended' || asking || boot.leaving || doc.visibilityState !== 'visible' || (doc.hasFocus && !doc.hasFocus()) || !launchedAsApp()){ return; }
			if(mayComeBack(Date.now())){ win.location.reload(); }
		}, ms || BACK_MS);
	}

	// 头显浏览器同一时刻只许一个沉浸会话。上一次打开的页面没真关掉、还占着会话(按 Home 后又点图标、外壳被系统收掉)时,
	// 新页面怎么申请都被拒,人就停在平面窗口里。被拒了就喊一声,占着的那一页把会话交出来。
	// 头显浏览器收掉那个会话时,有时把新开的窗口也一并关了,剩下旧窗口摆在人面前(头显实测):
	// 所以交出会话的那一页先等着 —— 听到新页面进去了才作罢,等不到就自己回到头显里
	var YIELD_MS = 5000;   // 要比对方两次申请之间最长的间隔(3 秒,加申请本身)长
	var myId = String(Math.random()).slice(2);
	var line = null;
	try{ line = typeof win.BroadcastChannel === 'function' ? new win.BroadcastChannel('horosa-quest-xr') : null; }catch(e){ line = null; }
	if(line){
		line.onmessage = function(ev){
			var d = ev && ev.data;
			if(!d || d.id === myId || (boot.state !== 'live' && boot.state !== 'ended')){ return; }
			if(d.type === 'live'){
				if(boot.state === 'ended'){ boot.leaving = true; }
				return;
			}
			if(d.type !== 'takeover' || (boot.state === 'ended' && boot.leaving)){ return; }
			boot.yieldSession();
			comeBack(YIELD_MS);   // 对方还在试,每喊一声就从头等起
		};
	}
	function tell(type){
		if(line){ try{ line.postMessage({ type: type, id: myId }); }catch(e){ /* 不影响重试 */ } }
	}

	// 页面被藏着时申请必被拒:等露面再申请,不耗次数
	function whenVisible(){
		if(doc.visibilityState !== 'hidden'){ return null; }
		return new Promise(function(r){
			var on = function(){
				if(doc.visibilityState === 'hidden'){ return; }
				doc.removeEventListener('visibilitychange', on);
				r();
			};
			doc.addEventListener('visibilitychange', on);
		});
	}

	// 开着的会话都在这里记一笔 —— 启动时申请的、后来在平面窗口里点「进入天球」开的都算:
	// 不记的话,人在头显里,这边却以为会话早没了,会把页面重新载入;别的页面来要,也交不出来
	var asking = 0;
	var endNow = null;
	function track(session){
		// 会话管家会换掉 session.end(换模块时不真结束):先记下原本的
		var end = session.end;
		if(backTimer !== null){ clearTimeout(backTimer); backTimer = null; }
		boot.session = session;
		boot.state = 'live';
		boot.leaving = false;
		boot.yielding = false;
		endNow = function(){ if(typeof end === 'function'){ try{ Promise.resolve(end.call(session)).catch(function(){}); }catch(e){ /* 已结束 */ } } };
		session.addEventListener('end', function(){
			if(boot.session !== session){ return; }
			boot.state = 'ended';
			endNow = null;
			if(boot.painter){ boot.painter.stop(); }
			if(!boot.yielding){ comeBack(); }
		}, { once: true });
		tell('live');
	}
	boot.yieldSession = function(){ if(boot.state === 'live' && endNow){ boot.yielding = true; endNow(); } };
	// 应用自己申请会话走这里(在点按的当场调,不能隔一拍)
	boot.request = function(mode, init){
		asking += 1;
		var done = function(){ asking -= 1; };
		var p;
		try{ p = open(mode, init); }catch(e){ p = Promise.reject(e); }
		return p.then(function(s){ done(); track(s); return s; }, function(e){ done(); throw e; });
	};

	// 看见房间(见 app/quest/xr/roomView.js):用户在面板里选了,就要透视的会话;要不到照常开沉浸的。
	// 要之前先记一笔,应用自己画稳了(roomView.roomSteady)、或者好好退出时擦掉:万一这台头显一要透视就出事,
	// 下次打开见着这一笔就不再要,不会反复打不开。这一次被拒过,这次打开就不再要
	var ROOM = 'horosa.quest.room.v1';
	var TRY = 'horosa.quest.roomTry.v1';
	function store(k, v){ try{ if(v === undefined){ return win.localStorage.getItem(k); } win.localStorage.setItem(k, v); }catch(e){ /* 存不了 */ } return null; }
	var refused = false;
	function open(mode, init){
		if(mode !== 'immersive-vr' || refused || store(ROOM) !== '1'){ return nav.xr.requestSession(mode, init); }
		if(store(TRY) === '1'){
			store(ROOM, '0');
			store(TRY, '0');
			return nav.xr.requestSession(mode, init);
		}
		store(TRY, '1');
		var p;
		try{ p = nav.xr.requestSession('immersive-ar', init); }catch(e){ p = Promise.reject(e); }
		return p.then(function(s){
			var calm = function(){ store(TRY, '0'); };
			s.addEventListener('end', calm);
			win.addEventListener('pagehide', calm);
			return s;
		}, function(e){
			store(TRY, '0');
			if(e && e.name === 'InvalidStateError'){ throw e; }      // 别的页面占着会话:照原来的办法再试
			refused = true;
			return nav.xr.requestSession(mode, init);
		});
	}
	function attempt(i){
		var go = function(){ return open('immersive-vr', INIT); };
		var wait = whenVisible();
		return (wait ? wait.then(go) : go()).catch(function(e){
			boot.error = e;
			var noTap = !!e && e.name === 'SecurityError';   // 不是别人占着,别去惊动
			if(i >= (noTap ? NO_TAP_TRIES : RETRY_MS.length)){ throw e; }
			if(!noTap){ tell('takeover'); }
			// 真不支持(不是头显)就别等了;问不出来也照样再试
			var ask = e && e.name === 'NotSupportedError' && nav.xr.isSessionSupported ? nav.xr.isSessionSupported('immersive-vr').catch(function(){ return true; }) : Promise.resolve(true);
			return ask.then(function(ok){
				if(!ok){ throw e; }
				return new Promise(function(r){ setTimeout(r, RETRY_MS[i]); }).then(function(){ return attempt(i + 1); });
			});
		});
	}
	if(nav && nav.xr && typeof nav.xr.requestSession === 'function' && launchedAsApp()){
		boot.state = 'requesting';
		boot.marks.ask = clock();
		boot.promise = attempt(0).then(function(session){
			boot.marks.live = clock();
			boot.error = null;
			track(session);
			boot.painter = createPainter(session);
			return session;
		}, function(){
			boot.state = 'failed';
			return null;
		});
		// 藏起来过再露面 = 又打开了一次:连「自己退出的」也回来
		doc.addEventListener('visibilitychange', function(){
			if(doc.visibilityState !== 'visible'){ boot.leaving = false; }else if(boot.state === 'ended'){ comeBack(); }
		});
		win.addEventListener('focus', function(){ if(boot.state === 'ended'){ comeBack(); } });
		win.addEventListener('pageshow', function(e){ if(e && e.persisted && boot.state === 'ended'){ comeBack(); } });
		// 应用脚本没下载下来(断网):加载牌上说清楚,不让人一直干等
		win.addEventListener('error', function(e){
			var el = e && e.target;
			if(!boot.app && el && el !== win && el.tagName === 'SCRIPT'){
				setStatus({ text: zh ? '没能下载完整' : 'Download didn’t finish', sub: zh ? '请检查头显的网络连接,退出后重新打开' : 'Check the headset’s internet connection, then close and reopen the app.' });
			}
		}, true);
	}else{
		boot.promise = Promise.resolve(null);
	}
})(typeof window !== 'undefined' ? window : null);
