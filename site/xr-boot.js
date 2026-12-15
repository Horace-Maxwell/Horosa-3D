// 头显启动脚本:网页一解析到这里(排在 <head> 最前、先于样式与应用脚本)就申请沉浸会话,并往里画「加载画面」。
// 为什么单独一份:应用脚本有好几兆、计算引擎几十兆,首次打开还要从网上下载;等它们到了再进沉浸,头显里会空等几秒到一分钟
// (商店要求:启动 4 秒内要有跟着头转的画面,或在头显里有加载提示)。这里不依赖任何别的文件,装配站点时内联进 index.html。
//
// window.HorosaXrBoot:
//   state      'idle'(不是从应用图标打开,不自动进) | 'requesting' | 'live' | 'failed' | 'ended'
//   promise    申请的结果:会话,或 null(没申请 / 没申请到)
//   session / painter
//   setStatus({ text, sub, frac })   加载画面上的字与进度(0–1);换模块时的加载画面共用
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
	var RETRY_MS = [250, 700, 1500];     // 页面刚打开、还没拿到焦点时可能被拒:隔一会儿再试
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
		sub: firstRun ? (zh ? '首次打开约下载 60 MB,之后几秒即开、断网可用' : 'First launch downloads about 60 MB. After that it opens in seconds, even offline.') : '',
		frac: 0.05,
	};
	var statusRev = 1;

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
					if(views.length){ api.frames += 1; }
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
				setTimer(function(){
					try{ var ext = g.getExtension('WEBGL_lose_context'); if(ext){ ext.loseContext(); } }catch(e){ /* 不支持 */ }
				}, LOSE_CONTEXT_MS);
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

	var boot = { state: 'idle', session: null, painter: null, promise: null, error: null, setStatus: setStatus, getStatus: function(){ return Object.assign({}, status); }, createPainter: createPainter, INIT: INIT };
	win.HorosaXrBoot = boot;

	function attempt(i){
		return nav.xr.requestSession('immersive-vr', INIT).catch(function(e){
			boot.error = e;
			if(i >= RETRY_MS.length || (e && e.name === 'NotSupportedError')){ throw e; }
			return new Promise(function(r){ setTimeout(r, RETRY_MS[i]); }).then(function(){ return attempt(i + 1); });
		});
	}
	if(nav && nav.xr && typeof nav.xr.requestSession === 'function' && launchedAsApp()){
		boot.state = 'requesting';
		boot.promise = attempt(0).then(function(session){
			boot.session = session;
			boot.state = 'live';
			session.addEventListener('end', function(){ boot.state = 'ended'; if(boot.painter){ boot.painter.stop(); } }, { once: true });
			boot.painter = createPainter(session);
			return session;
		}, function(){
			boot.state = 'failed';
			return null;
		});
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
