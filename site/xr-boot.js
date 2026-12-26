// 头显启动脚本:网页一解析到这里(排在 <head> 最前、先于样式与应用脚本)就申请沉浸会话,并往里画「加载画面」。
// 为什么单独一份:应用脚本有好几兆、计算引擎几十兆,首次打开还要从网上下载;等它们到了再进沉浸,头显里会空等几秒到一分钟
// (商店要求:启动 4 秒内要有跟着头转的画面,或在头显里有加载提示)。这里不依赖任何别的文件,装配站点时内联进 index.html。
//
// window.HorosaXrBoot:
//   state      'idle'(不是从应用图标打开,不自动进) | 'requesting' | 'live' | 'failed' | 'ended'
//   promise    申请的结果:会话,或 null(没申请 / 没申请到)
//   session / painter
//   setStatus({ text, sub, frac })   加载画面上的字与进度(0–1);换模块时的加载画面共用
//   engine     提前起好的计算引擎线程 { worker, messages, error, taken }(起不了、或先让着路是 null)
//   hold       引擎先让路:第一片天空用头显里存的数就画得出来,引擎等天空出来以后由应用放行(见 app/quest/engine/engineClient.js)
//   run(地址)   应用主包:从图标打开时等加载画面画出来再执行(见下)
//   leaving    应用自己决定退出(不是系统收走会话):不再自动回来
//   broke      画不下去才退的(不是人要退):「看见房间」连着几回这样就不再要
//   createPainter(session, opts)     往会话里画加载画面 → { ready, release(), stop(), frames 画了几帧, gap 最长隔多久才画下一帧, stopped }(会话管家换模块时也用它)
(function(win){
	'use strict';
	if(!win || win.HorosaXrBoot){ return; }
	var nav = win.navigator;
	var doc = win.document;
	// 与 xr/sessionKeeper.js 的 KEEP_SESSION_INIT 一致(会话一旦开了就加不了功能;测试对照)
	var INIT = { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'layers'] };
	var PAINTER_READY_MS = 1000;
	var PAINTER_RELEASE_MS = 10000;
	var PANEL_OUT_MS = 90;
	var LOSE_CONTEXT_MS = 8000;
	// 页面刚打开、还没拿到焦点时可能被拒;刚退出就重开时,上一个会话还没收完,也会被拒(报「不支持」):隔一会儿再试
	var RETRY_MS = [250, 400, 400, 400, 400, 400, 400, 400, 400, 400, 500, 1000, 2000, 3000];
	var NO_TAP_TRIES = 5;   // 报「要用户点一下」(普通网页带 ?xr 打开):再试几次就作罢,把「进入天球」入口给出来
	var PANEL_M = { w: 1.5, h: 0.9375, dist: 2 };
	var PANEL_PX = { w: 1024, h: 640 };
	var RING = { x: 512, y: 210, r: 118 };  // 圆环在画布上的位置(像素)
	var FOLLOW = Math.cos(40 * Math.PI / 180);   // 转头超过 40° 加载牌跟过去,不会转个身就看不见
	var zh = /^zh/i.test((nav && nav.language) || '');      // 没选过语言的跟着头显走(与 app/quest/questI18n.js 同一口径)
	try{ zh = (win.localStorage.getItem('horosa.quest.lang.v1') || (zh ? 'zh' : 'en')) === 'zh'; }catch(e){ /* 存储不可用:跟头显走 */ }
	var firstRun = !(nav && nav.serviceWorker && nav.serviceWorker.controller);
	var status = {
		title: zh ? '星阙 3D' : 'Horosa 3D',
		text: zh ? '正在载入…' : 'Loading…',
		sub: firstRun ? (zh ? '首次打开约下载 30 MB,之后几秒即开。其余图片约 20 MB 随后在后台下载,下完断网也能看全' : 'First launch downloads about 30 MB. About 20 MB more pictures follow in the background; then everything works offline.') : '',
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
		// 头显上名字全落空,sans-serif 是汉字字体(西文撇号占一个字宽):英文走 system-ui,同 app/quest/xr/uiFont.js
		var font = '-apple-system,"Noto Sans SC","Noto Sans CJK SC","PingFang SC",' + (/[\u3400-\u9fff]/.test(status.title + status.text) ? '' : 'system-ui,') + 'sans-serif';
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
	var FS_QUAD = 'precision mediump float;varying vec2 uv;uniform sampler2D tex;uniform float stay;void main(){gl_FragColor=texture2D(tex,uv)*stay;}';
	var VS_PT = 'attribute vec4 p;uniform mat4 proj;uniform mat4 view;varying float a;'
		+ 'void main(){a=p.w;gl_PointSize=p.w>1.5?18.0:(2.0+2.5*p.w);gl_Position=proj*view*vec4(p.xyz,1.0);}';
	var FS_PT = 'precision mediump float;varying float a;uniform float stay;void main(){float d=length(gl_PointCoord-0.5);float k=1.0-smoothstep(0.3,0.5,d);'
		+ 'vec3 c=a>1.5?vec3(0.906,0.741,0.459):vec3(0.94,0.89,0.82);float s=min(a,1.0)*k*stay;gl_FragColor=vec4(c*s,s);}';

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

	// ---------- 真星空 ----------
	// 上次在天文馆里记下的那片天(app/quest/xr/sky/nextSky.js):肉眼看得见的星与日月行星,转到打开这一刻、那个地点。
	// 每一条式子都与进去以后的天空(xr/sky/SkyStage.js 与它用的着色器)同式、同数,交接时叠得上;那边改了,xrBootSky.test.js 会报。
	// 天光、银河、线、名字、脚下的地都没有:进去以后从这个样子慢慢长出来(白天打开也先是满天星,天再亮起来)
	var SKY_VERT = '#version 300 es\nprecision highp float;uniform mat4 proj,view;uniform float bendOn;\n'
		+ 'float refraction(float h){float a=max(h,-1.0);float r=1.02/tan((a+10.3/(a+5.11))/57.29577951308232)/60.0*(283.0/288.0);return h<-1.0?r*clamp((h+6.0)/5.0,0.0,1.0):max(0.0,r);}'
		+ 'vec3 bend(vec3 v){if(bendOn<0.5){return v;}float r=refraction(asin(clamp(v.z,-1.0,1.0))*57.29577951308232)/57.29577951308232,c=length(v.xy);float cr=1.0-r*r*0.5,sr=r-r*r*r/6.0;'
		+ 'return vec3(v.xy*(c>1e-6?cr-v.z*sr/c:1.0),v.z*cr+c*sr);}'
		+ 'vec4 seen(vec3 e){vec4 q=proj*vec4(mat3(view)*vec3(e.x,e.z,-e.y),0.0);return vec4(q.xy,0.0,q.w);}\n';
	var SKY_STAR_VS = SKY_VERT + 'layout(location=0) in vec4 p;layout(location=1) in vec4 c;uniform mat3 hor;uniform float lim,dpr,ext;out vec3 v_c;out float v_a,v_r;'
		+ 'void main(){vec3 h=bend(hor*normalize(p.xyz));float mag=p.w*16.0;if(ext>0.0){mag+=ext*(min(1.0/max(0.03,h.z),14.0)-1.0);}float d=lim-mag;'
		+ 'if(d<=0.0){gl_Position=vec4(2.0,2.0,2.0,1.0);gl_PointSize=1.0;return;}'
		+ 'v_r=min(0.78+0.42*pow(d,1.03),8.0);v_a=smoothstep(0.0,0.35,d)*clamp(0.34+d*0.42,0.0,1.0);v_c=c.rgb;gl_Position=seen(h);gl_PointSize=max(3.0,v_r*6.4)*dpr;}';
	var SKY_STAR_FS = '#version 300 es\nprecision highp float;in vec3 v_c;in float v_a,v_r;out vec4 o;'
		+ 'void main(){float d=length(gl_PointCoord-0.5)*2.0;if(d>1.0){discard;}float px=d*max(3.0,v_r*6.4)*0.5;float core=1.0-smoothstep(v_r*0.55,v_r*1.05+0.35,px);'
		+ 'float glow=exp(-pow(px/(v_r*1.15+0.2),1.25))*0.55*smoothstep(1.0,0.55,d);o=vec4(mix(v_c,vec3(1.0),core*0.55)*(core+glow*(1.0-core))*v_a,0.0);}';
	var SKY_DOME_VS = SKY_VERT + 'layout(location=0) in vec4 p;uniform vec4 night;out vec3 v_c;void main(){v_c=night.rgb+vec3(0.020,0.016,0.011)*exp(-max(p.z,0.0)*7.0)*night.w;gl_Position=seen(p.xyz);}';
	var SKY_DOME_FS = '#version 300 es\nprecision highp float;in vec3 v_c;out vec4 o;void main(){o=vec4(v_c+(fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(0.06711056,0.00583715))))-0.5)/255.0,1.0);}';
	// 太阳、月亮:一块贴在那个方向上的方片。kind 0 光晕 1 太阳 2 月亮;圆面上的明暗照真的算,表面的花纹进去以后才有(一度宽的圆面上看不出接缝)
	var SKY_BODY_VS = SKY_VERT + 'uniform mat3 place;uniform float size,reach;out vec2 v_p;void main(){vec2 q=vec2(float(gl_VertexID&1),float((gl_VertexID>>1)&1))*2.0-1.0;v_p=q*reach;gl_Position=seen(normalize(vec3(v_p*size,1.0)*place));}';
	var SKY_BODY_FS = '#version 300 es\nprecision highp float;in vec2 v_p;uniform float kind,shade;uniform vec3 light,tint;uniform vec4 halo;out vec4 o;void main(){float r=length(v_p);'
		+ 'if(kind<0.5){float x=r/halo.y;if(x>1.0){discard;}o=vec4(tint*halo.z/(1.0+pow(r*halo.w,2.0))*(1.0-x)*(1.0-x),0.0);return;}'
		+ 'float e=clamp((1.0-r)/max(fwidth(r),1e-6)+0.5,0.0,1.0);if(e<=0.0){discard;}float mu=sqrt(max(1.0-r*r,0.0));vec3 c;'
		+ 'if(kind<1.5){c=(0.24+0.80*0.833)*vec3(1.12,1.0,0.80)*(1.0-vec3(0.45,0.58,0.75)*(1.0-mu))*1.12;}'
		+ 'else{float l=clamp(dot(vec3(v_p,-mu),light),0.0,1.0);l=1.55*l/(l+mu+0.03);c=vec3(0.4226,0.4238,0.4182)*(vec3(l)*1.35+vec3(0.012,0.014,0.017)*shade);}'
		+ 'o=vec4(sqrt(max(c,0.0))*e*tint,e);}';
	var RAD = Math.PI / 180;
	var AU = 149597870.7;
	function bytesOf(text){ var b = win.atob(text); var out = new Uint8Array(b.length); for(var i = 0; i < b.length; i += 1){ out[i] = b.charCodeAt(i); } return out; }
	function rows(m, v){ return [m[0] * v[0] + m[1] * v[1] + m[2] * v[2], m[3] * v[0] + m[4] * v[1] + m[5] * v[2], m[6] * v[0] + m[7] * v[1] + m[8] * v[2]]; }
	function columns(m, v){ return [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]]; }
	function unit(v){ var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
	function dot3(a, b){ return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
	// 那一刻的天:J2000 → 地平的矩阵,与每个天体的方位、星等、大小
	function skyAt(k, jd){
		var lst = (k.g[1] + k.g[2] * (jd - k.g[0]) + k.lon) * RAD;
		var c = Math.cos(lst), s = Math.sin(lst), sp = Math.sin(k.lat * RAD), cp = Math.cos(k.lat * RAD);
		var h = [-s, c, 0, -sp * c, -sp * s, cp, cp * c, cp * s, sp], hor = [];
		for(var i = 0; i < 9; i += 1){ var r = Math.floor(i / 3) * 3; hor.push(h[r] * k.rot[i % 3] + h[r + 1] * k.rot[3 + i % 3] + h[r + 2] * k.rot[6 + i % 3]); }
		// 人站在地面上,不在地心:月亮差到一度
		var f = 1 / 298.257223563, C = 1 / Math.sqrt(cp * cp + (1 - f) * (1 - f) * sp * sp), a = 6378.137 / AU;
		var me = columns(k.rot, [a * C * cp * c, a * C * cp * s, a * C * (1 - f) * (1 - f) * sp]);
		var x = k.count > 1 ? Math.min(k.count - 1.001, Math.max(0, (jd - k.at) / k.step)) : 0, n = Math.floor(x), t = x - n, w = k.ids.length;
		var get = function(q, i, e){ return k.table[(Math.min(k.count - 1, Math.max(0, q)) * w + i) * 4 + e]; };
		var bodies = k.ids.map(function(id, i){
			var at = [0, 1, 2].map(function(e){
				var p0 = get(n - 1, i, e), p1 = get(n, i, e), p2 = get(n + 1, i, e), p3 = get(n + 2, i, e);
				if(n < 1){ p0 = 2 * p1 - p2; }
				if(n + 2 > k.count - 1){ p3 = 2 * p2 - p1; }
				return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0))) - me[e];
			});
			var dir = unit(at), up = rows(hor, dir), seen = up;
			if(k.air){
				var alt = Math.asin(Math.min(1, Math.max(-1, up[2]))) / RAD, q = Math.max(alt, -1), z = 1.02 / Math.tan((q + 10.3 / (q + 5.11)) * RAD) / 60 * (283 / 288);
				z = (alt < -1 ? z * Math.min(1, Math.max(0, (alt + 6) / 5)) : Math.max(0, z)) * RAD;
				var ch = Math.cos(alt * RAD), g = ch > 1e-9 ? Math.cos(alt * RAD + z) / ch : 1;
				seen = [up[0] * g, up[1] * g, Math.sin(alt * RAD + z)];
			}
			return { id: id, at: at, dir: dir, seen: seen, mag: get(n, i, 3) * (1 - t) + get(n + 1, i, 3) * t, color: k.colors[i] };
		});
		return { hor: hor, bodies: bodies };
	}
	function airTint(k, z){
		var alt = Math.asin(Math.min(1, Math.max(-1, z))) / RAD;
		if(!k.air || alt > 60 || alt < -1.2){ return [1, 1, 1]; }
		var m = Math.min(26, 1 / Math.max(0.035, Math.sin(Math.max(alt, 0) * RAD) + 0.02)) - 1;
		return [Math.exp(-0.028 * m), Math.exp(-0.075 * m), Math.exp(-0.17 * m)];
	}
	// 给一块画布(要 WebGL2)画那片天;数不对、画布太旧就抛错,由外头照旧画星点。draw 每只眼一次
	function createSky(gl, k){
		if(!gl.createVertexArray || !k){ throw new Error('sky'); }
		var stars = bytesOf(k.stars);
		k.table = new Float32Array(bytesOf(k.eph).buffer);
		if(stars.length !== k.n * 12 || k.table.length !== k.count * k.ids.length * 4){ throw new Error('sky'); }
		var P = { dome: program(gl, SKY_DOME_VS, SKY_DOME_FS), star: program(gl, SKY_STAR_VS, SKY_STAR_FS), body: program(gl, SKY_BODY_VS, SKY_BODY_FS) };
		Object.keys(P).forEach(function(n){ if(!gl.getProgramParameter(P[n], gl.LINK_STATUS)){ throw new Error('sky ' + n + ' ' + gl.getProgramInfoLog(P[n])); } });
		var at = {}, u = function(name, key){ var id = name + key; if(!(id in at)){ at[id] = gl.getUniformLocation(P[name], key); } return at[id]; };
		var bufferOf = function(data){ var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
		// 天幕:方位 36 份、高度从脚底到天顶,近地平处密(颜色在顶点上算)
		var grid = [], alts = [-90, -20, -1.2], cols = 36;
		for(var j = 0; j < 14; j += 1){ alts.push(j / 13 * (j / 13) * 90); }
		for(j = 0; j + 1 < alts.length; j += 1){
			for(var i = 0; i <= cols; i += 1){ [alts[j], alts[j + 1]].forEach(function(a){ var z = i / cols * Math.PI * 2, c = Math.cos(a * RAD); grid.push(c * Math.sin(z), c * Math.cos(z), Math.sin(a * RAD), 0); }); }
		}
		var dome = bufferOf(new Float32Array(grid)), starBuf = bufferOf(stars);
		var jdOf = function(){ return k.jd === null ? Date.now() / 86400000 + 2440587.5 : k.jd; };
		var jd = jdOf(), sky = skyAt(k, jd), sun = null, moon = null, list = new DataView(new ArrayBuffer(k.ids.length * 12)), n = 0;
		sky.bodies.forEach(function(b){
			if(b.id === 'Sun'){ sun = b; return; }
			if(b.id === 'Moon'){ moon = b; return; }
			b.dir.forEach(function(x, i){ list.setInt16(n * 12 + i * 2, Math.round(x * 32767), true); });
			list.setInt16(n * 12 + 6, Math.round(Math.min(15.9, b.mag) / 16 * 32767), true);
			b.color.forEach(function(x, i){ list.setUint8(n * 12 + 8 + i, Math.round(x * 255)); });
			n += 1;
		});
		var planets = bufferOf(list.buffer);
		var wide = k.big && sun && moon && dot3(sun.dir, moon.dir) < 0.9986, none = gl.createVertexArray(), quads = [];
		var quad = function(b, kind, ang, reach, more){
			var h = b.seen, flat = Math.hypot(h[0], h[1]), r = flat > 1e-3 ? [h[1] / flat, -h[0] / flat, 0] : [1, 0, 0];
			var up = [r[1] * h[2] - r[2] * h[1], r[2] * h[0] - r[0] * h[2], r[0] * h[1] - r[1] * h[0]], t = airTint(k, h[2]);
			var q = { kind: kind, place: r.concat(up, h), size: Math.tan(ang), reach: reach, light: [0, 0, -1], shade: 0, halo: [0, 1, 0, 0], tint: t };
			Object.keys(more).forEach(function(e){ q[e] = more[e]; });
			if(more.color){ q.tint = t.map(function(x, i){ return x * more.color[i]; }); }
			quads.push(q);
		};
		var angOf = function(b, km){ return Math.max(Math.asin(km / AU / Math.hypot(b.at[0], b.at[1], b.at[2])), wide ? 0.0085 : 0); };
		// 地面还没画:落到地平线下三度以外的太阳、月亮不画,不然半夜脚边一团火(SkyStage.aimBodies 同一条)
		var under = function(b){ return k.ground && b.seen[2] < -0.052; };
		if(sun && !under(sun)){
			var a = angOf(sun, 695700), px = a * 573, reach = Math.min(Math.max(9, (k.air ? 260 : 130) / px), 0.9 / a);
			quad(sun, 0, a, reach, { halo: [0, reach, (k.air ? 0.62 : 0.42) * Math.min(1, Math.max(0.16, 1.25 - px / 260)), Math.min(1.6, Math.max(0.22, 26 / px))], color: [1, 0.93, 0.8] });
			quad(sun, 1, a, 1.02, {});
		}
		if(moon && sun && !under(moon)){
			var to = unit([0, 1, 2].map(function(i){ return sun.at[i] - moon.at[i]; })), lit = (1 - dot3(to, moon.dir)) / 2, w = angOf(moon, 1737.4), far = Math.min(Math.max(7, 70 / (w * 573)), 0.9 / w);
			quad(moon, 0, w, far, { halo: [0, far, 0.16 * lit, 0.85], color: [0.86, 0.88, 0.92] });
			quad(moon, 2, w, 1.02, { shade: Math.min(1, Math.max(0, 1 - lit * 1.6)) });
			quads[quads.length - 1].light = rows(quads[quads.length - 1].place, rows(sky.hor, to));
		}
		var use = function(name, proj, view){ gl.useProgram(P[name]); gl.uniformMatrix4fv(u(name, 'proj'), false, proj); gl.uniformMatrix4fv(u(name, 'view'), false, view); gl.uniform1f(u(name, 'bendOn'), k.air ? 1 : 0); };
		var points = function(buf, count){
			gl.bindBuffer(gl.ARRAY_BUFFER, buf);
			gl.vertexAttribPointer(0, 4, gl.SHORT, true, 12, 0);
			gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 12, 8);
			gl.drawArrays(gl.POINTS, 0, count);
		};
		return {
			at: k, jd: function(){ return jd; },
			update: function(){ var next = jdOf(); if(Math.abs(next - jd) > 5e-6){ jd = next; sky.hor = skyAt(k, jd).hor; } },      // 天在转:半秒跟一次
			draw: function(proj, view, height){
				use('dome', proj, view);
				gl.uniform4f(u('dome', 'night'), 0.036, 0.033, 0.032, k.air ? 1 : 0);
				gl.disable(gl.BLEND);
				gl.enableVertexAttribArray(0);
				gl.bindBuffer(gl.ARRAY_BUFFER, dome);
				gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
				for(var i = 0; i + 1 < alts.length; i += 1){ gl.drawArrays(gl.TRIANGLE_STRIP, i * (cols + 1) * 2, (cols + 1) * 2); }
				gl.enable(gl.BLEND);
				gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
				use('star', proj, view);
				gl.uniformMatrix3fv(u('star', 'hor'), true, sky.hor);
				gl.uniform1f(u('star', 'lim'), k.lim);
				gl.uniform1f(u('star', 'dpr'), height / 2 * proj[5] / 573);
				gl.uniform1f(u('star', 'ext'), k.air ? 0.2 : 0);
				gl.enableVertexAttribArray(1);
				points(starBuf, k.n);
				if(n){ points(planets, n); }
				gl.disableVertexAttribArray(1);
				if(quads.length){
					use('body', proj, view);
					gl.bindVertexArray(none);
					quads.forEach(function(q){
						gl.uniformMatrix3fv(u('body', 'place'), true, q.place);
						gl.uniform1f(u('body', 'size'), q.size); gl.uniform1f(u('body', 'reach'), q.reach); gl.uniform1f(u('body', 'kind'), q.kind); gl.uniform1f(u('body', 'shade'), q.shade);
						gl.uniform3fv(u('body', 'light'), q.light); gl.uniform3fv(u('body', 'tint'), q.tint); gl.uniform4fv(u('body', 'halo'), q.halo);
						gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
					});
					gl.bindVertexArray(null);
				}
			},
		};
	}

	// known:上次记下的那片天;没有、画不了就画星点
	function createScene(gl, known){
		var real = null;
		if(known){ try{ real = createSky(gl, known); }catch(e){ real = null; } }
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
		var U = { q: { proj: u(quad, 'proj'), view: u(quad, 'view'), at: u(quad, 'at'), right: u(quad, 'right'), size: u(quad, 'size'), tex: u(quad, 'tex'), stay: u(quad, 'stay') }, p: { proj: u(pt, 'proj'), view: u(pt, 'view'), stay: u(pt, 'stay') } };
		var face = null;   // 加载牌朝向(水平单位向量 x, z)与中心
		var at = [0, 0, -PANEL_M.dist];
		// 每帧一次:摆牌(第一次测到位姿时摆到正前方;转头转远了跟过去)、字变了重画、环上的亮点走一格
		function update(t, m){
			if(real){ real.update(); }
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
		// stay:加载牌还剩几成(交接时先淡出去,不「啪」地没了)
		function draw(proj, view, height, stay){
			gl.disable(gl.DEPTH_TEST);
			gl.disable(gl.CULL_FACE);
			if(real){ real.draw(proj, view, height); }
			if(real && stay <= 0){ return; }
			gl.enable(gl.BLEND);
			gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
			gl.enableVertexAttribArray(0);
			gl.useProgram(pt);
			gl.uniformMatrix4fv(U.p.proj, false, proj);
			gl.uniformMatrix4fv(U.p.view, false, view);
			gl.uniform1f(U.p.stay, 1);
			if(!real){ points(sBuf, N); }
			gl.useProgram(quad);
			gl.uniform1f(U.q.stay, stay);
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
			gl.uniform1f(U.p.stay, stay);
			points(dBuf, 1);
		}
		var scene = { update: update, draw: draw, right: [1, 0, 0], real: real };
		return scene;
	}

	// 加载画面的底有多浓:开成透视、又选了看见房间的,加载时也看得见房间(商店 Functional.14);不然是整片星空
	function roomShade(s){
		if(!s || s.environmentBlendMode !== 'alpha-blend'){ return 1; }
		var look = store('horosa.quest.roomLook.v1');
		return look === 'clear' ? 0 : (look === 'dim' ? 0.62 : 1);
	}

	// raf / caf:会话原本的逐帧回调(会话管家接管后会给会话换上记账的那份,加载画面要绕过记账)
	function createPainter(session, opts){
		var o = opts || {};
		var setTimer = o.setTimer || function(f, ms){ return setTimeout(f, ms); };
		var raf = o.raf || session.requestAnimationFrame.bind(session);
		var caf = o.caf || session.cancelAnimationFrame.bind(session);
		var Layer = o.Layer !== undefined ? o.Layer : (typeof XRWebGLLayer !== 'undefined' ? XRWebGLLayer : null);
		var Binding = o.Binding !== undefined ? o.Binding : (typeof XRWebGLBinding !== 'undefined' ? XRWebGLBinding : null);
		var CTX = { xrCompatible: true, antialias: false, alpha: false, depth: false };
		var gl = null;
		var rafId = null;
		var stopped = false;
		var released = false;
		var releasedAt = null;
		var leftAt = 0;
		var layer = null;
		var layerInit = null;
		var KINDS = ['Program', 'Shader', 'Buffer', 'Texture', 'VertexArray', 'Framebuffer'];
		var made = [];          // 自己建的显卡资源:连上下文一起交进回收池之前删净
		var note = function(g, k){ var mk = g['create' + k]; if(typeof mk === 'function'){ g['create' + k] = function(){ var o = mk.apply(g, arguments); made.push([k, o]); return o; }; } };
		var binding = null;
		var fb = null;
		var space = null;
		var scene = null;
		var last = 0;
		var api = {};
		api.frames = 0;
		api.gap = 0;
		api.stopped = false;
		api.ready = new Promise(function(resolve){
			var done = function(){ resolve(); };
			setTimer(done, PAINTER_READY_MS);
			(async function(){
				if(!Layer && !Binding){ done(); return; }
				var canvas = doc.createElement('canvas');
				canvas.width = 2;
				canvas.height = 2;
				gl = canvas.getContext('webgl2', CTX) || canvas.getContext('webgl', CTX);
				if(!gl){ done(); return; }
				if(!win.__horosaGlPool){ KINDS.forEach(function(k){ note(gl, k); }); }
				if(typeof gl.makeXRCompatible === 'function'){ await gl.makeXRCompatible(); }
				// 切上下文那一下,会话已经交给了新引擎:再把自己的图层挂上去,就把它的顶掉了
				if(stopped || released){ api.stop(); done(); return; }
				var feats = session.enabledFeatures;
				var hasLayers = !!(Binding && feats && Array.prototype.indexOf.call(feats, 'layers') >= 0);
				var known = o.sky && roomShade(session) === 1 ? o.sky : null;
				try{
					if(!Layer || hasLayers){ throw new Error('layers'); }
					layer = new Layer(session, gl, { antialias: true, depth: false });
					session.updateRenderState({ baseLayer: layer });
				}catch(e){
					layer = null;
					if(!Binding){ throw e; }
					binding = new Binding(session, gl);
					// 小一号、不带深度(70 MB,原先 185 MB):这一张建了就跟到会话结束,头显摘下再戴上时浏览器还会把建过的每一张反复重建
					//(见 docs/QUEST_PLAYBOOK.md「摘下再戴上」)。交接时比引擎那张软一点,由会话管家几帧里化过去
					layerInit = { colorFormat: gl.RGBA8 || 0x8058, depthFormat: 0, scaleFactor: 1 };
					layer = binding.createProjectionLayer(layerInit);
					session.updateRenderState({ layers: [layer] });
					fb = gl.createFramebuffer();
				}
				// 'local':原点在开场时的头位,加载牌就在眼前的高度
				try{ space = await session.requestReferenceSpace('local'); }catch(e){ space = null; }
				scene = createScene(gl, known);
				api.sky = scene.real;      // 画的是真星空:交接时接得上(见 app/quest/xr/skyOpen.js);不是就 null
				api.layer = binding ? layer : null;
				var onScreen = function(){
					var rs = session.renderState;
					if(!rs){ return false; }
					return binding ? !!rs.layers && Array.prototype.indexOf.call(rs.layers, layer) >= 0 : rs.baseLayer === layer;
				};
				var frame = function(t, xrFrame){
					rafId = null;
					if(stopped || !gl){ return; }
					// 两帧之间隔了多久,记最长的一回(系统菜单盖着、头显摘下时本来就不画,不算)
					var now = session.visibilityState && session.visibilityState !== 'visible' ? 0 : clock();
					if(last && now && now - last > api.gap){ api.gap = now - last; }
					last = now;
					// 交接后一直画到新引擎的图层换上为止(停早了中间是黑的)
					if(released && !onScreen()){ api.stop(); return; }
					rafId = raf(frame);
					done();
					if(!onScreen()){ return; }   // 图层要等下一帧才生效
					var pose = space && xrFrame && xrFrame.getViewerPose ? xrFrame.getViewerPose(space) : null;
					var views = pose ? pose.views : [];
					scene.update(t, pose ? pose.transform.matrix : null);
					var a = roomShade(session);
					if(releasedAt !== null && !leftAt){ leftAt = t; }
					var stay = scene.real && leftAt ? Math.max(0, 1 - (t - leftAt) / PANEL_OUT_MS) : 1;
					api.bare = stay <= 0;      // 加载牌已经淡没了,只剩那片天
					gl.clearColor(0.012 * a, 0.012 * a, 0.02 * a, a);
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
						scene.draw(v.projectionMatrix, v.transform.inverse.matrix, vp.height, stay);
					}
					if(binding){ gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
					if(views.length){
						if(!api.frames && boot.painter === api){ boot.marks.first = clock(); if(scene.real){ boot.marks.stars = boot.marks.first; } shown(); }
						api.frames += 1;
					}
				};
				rafId = raf(frame);
			})().catch(function(e){ api.error = e; done(); });
		});
		api.release = function(){
			if(released || stopped){ return; }
			released = true;
			releasedAt = clock();
			setTimer(function(){ api.stop(); }, PAINTER_RELEASE_MS);
		};
		// 停画。上下文晚几秒再丢:新引擎换上自己的图层要到下一帧才生效,这期间会话里挂的仍是这一层
		api.stop = function(){
			if(stopped){ return; }
			stopped = true;
			api.stopped = true;
			if(rafId !== null){ try{ caf(rafId); }catch(e){ /* 会话已结束 */ } rafId = null; }
			var g = gl;
			gl = null;
			if(g){
				var lose = function(){
					try{ var ext = g.getExtension('WEBGL_lose_context'); if(ext){ ext.loseContext(); } }catch(e){ /* 不支持 */ }
				};
				// 上下文是回收池里的(见 app/quest/xr/glPool.js):还回去不影响正挂着的图层,马上还,下一份加载画面接着用同一套。
				// 头一份是池子装上之前自己建的:删净自己的东西,连图层一起交进池子
				var pool = win.__horosaGlPool;
				if(pool && pool.owns(g)){ lose(); }
				else if(layerInit && layer && pool && pool.take && !g.isContextLost()){
					KINDS.forEach(function(k){ delete g['create' + k]; });
					made.splice(0).forEach(function(m){ g['delete' + m[0]](m[1]); });
					if(!pool.take({ gl: g, attrs: CTX, session: session, binding: binding, layer: layer, init: layerInit })){ setTimer(lose, LOSE_CONTEXT_MS); }
				}
				else{ setTimer(lose, LOSE_CONTEXT_MS); }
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

	// 上次开着的时候记下的「下次打开会是哪一页、哪一刻」(见 app/quest/questStock.js 的 noteNext):同一版引擎、同一页同一盘、
	// 还在存货管的日子里,才算有存货
	var NEXT = 'horosa.quest.nextOpen.v1';
	// 「此刻」的盘摆在头显所在的城市:还是那个时区、那座城市才作数(人带着头显去了别处,应用会重新认)
	function sameHome(sky){
		try{
			var home = JSON.parse(store('horosa.quest.home.v1'));
			if(home.tz !== Intl.DateTimeFormat().resolvedOptions().timeZone){ return false; }
			return !sky || (Math.abs(home.place.gpsLat - sky.lat) < 0.01 && Math.abs(home.place.gpsLon - sky.lon) < 0.01);
		}catch(e){ return false; }
	}
	var plan = null;
	function stocked(){
		var made = (win.__horosaBuild || {}).engine;
		try{ plan = JSON.parse(store(NEXT) || 'null'); }catch(e){ plan = null; }
		if(!plan || !made || plan.engine !== made || plan.session !== store('horosa.quest.session.v1')){ plan = null; return false; }
		var jd = Date.now() / 86400000 + 2440587.5;
		if(plan.live && (plan.home !== store('horosa.quest.home.v1') || !sameHome(plan.sky) || !(jd >= plan.from && jd <= plan.to))){ plan = null; }
		return !!plan;
	}

	// 那片天:下次要看的正是天文馆、显示设置也没动过,才画得对
	function nextSky(){
		var k = plan && plan.sky, jd = Date.now() / 86400000 + 2440587.5;
		if(k && k.jd === null && !(jd >= k.at && jd <= k.at + k.step * (k.count - 1))){ return null; }      // 日月行星的位置表管不到今天
		return k && k.set === store('horosa.planetarium.settings.v1') ? k : null;
	}

	var clock = function(){ return win.performance && win.performance.now ? Math.round(win.performance.now()) : 0; };
	// marks:申请 / 拿到会话 / 加载画面第一帧的时刻(毫秒,从网页打开算起),真机核对「4 秒内出画面」用
	var boot = { marks: {}, state: 'idle', session: null, painter: null, promise: null, error: null, leaving: false, setStatus: setStatus, getStatus: function(){ return Object.assign({}, status); }, createPainter: createPainter, INIT: INIT, sky: { at: skyAt, tint: airTint, star: SKY_STAR_VS + SKY_STAR_FS, dome: SKY_DOME_VS, body: SKY_BODY_FS } };
	win.HorosaXrBoot = boot;
	var inApp = !!(nav && nav.xr && typeof nav.xr.requestSession === 'function' && launchedAsApp());
	boot.hold = inApp && stocked();
	boot.engine = boot.hold ? null : startEngine();

	// 应用主包一执行就占住主线程大半秒,会话这时批下来也画不出加载画面。从图标打开时等加载画面画出第一帧再执行;
	// 会话批得慢(刚退出就重开)或没批,最多等 RUN_WAIT_MS。文件本身早就在取(网页里的 preload)
	var RUN_WAIT_MS = 600;
	var shown = null;
	var firstShown = new Promise(function(r){ shown = r; });
	boot.run = function(src){
		var done = false;
		var go = function(){
			if(done){ return; }
			done = true;
			boot.marks.main = clock();
			var el = doc.createElement('script');
			el.src = src;
			doc.body.appendChild(el);
		};
		if(boot.state !== 'requesting'){ go(); return; }
		setTimeout(go, RUN_WAIT_MS);
		firstShown.then(go);
		boot.promise.then(function(s){ if(!s){ go(); } });
	};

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
		boot.broke = false;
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
	// 要之前先记一笔('1'),应用自己画稳了(roomView.roomSteady)才擦掉:万一这台头显一要透视就出事,
	// 下次打开见着这一笔就不再要,不会反复打不开。给了却没画稳就结束(early1、early2 …)的,连着三回也不再要 ——
	// 开关在头显里的面板上,进不去就关不掉;人自己退出、让给别的页面的不算。这一次被拒过,这次打开就不再要
	var ROOM = 'horosa.quest.room.v1';
	var TRY = 'horosa.quest.roomTry.v1';
	function store(k, v){ try{ if(v === undefined){ return win.localStorage.getItem(k); } win.localStorage.setItem(k, v); }catch(e){ /* 存不了 */ } return null; }
	var refused = false;
	function open(mode, init){
		if(mode !== 'immersive-vr' || refused || store(ROOM) !== '1'){ return nav.xr.requestSession(mode, init); }
		var was = store(TRY) || '0';
		if(was === '1'){
			store(ROOM, '0');
			store(TRY, '0');
			return nav.xr.requestSession(mode, init);
		}
		store(TRY, '1');
		var p;
		try{ p = nav.xr.requestSession('immersive-ar', init); }catch(e){ p = Promise.reject(e); }
		return p.then(function(s){
			var over = function(){
				win.removeEventListener('pagehide', over);      // 只管这一回会话:让给别的页面以后,别去改人家的记号
				if(store(TRY) !== '1'){ return; }      // 画稳过了,或已经记过
				if((boot.leaving || boot.yielding) && !boot.broke){ store(TRY, was); return; }      // broke:不是人要退,是画不下去了
				var n = (Number((/^early(\d)$/.exec(was) || [])[1]) || 0) + 1;
				if(n >= 3){ store(ROOM, '0'); }
				store(TRY, n >= 3 ? '0' : 'early' + n);
			};
			s.addEventListener('end', over);
			win.addEventListener('pagehide', over);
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
	if(inApp){
		boot.state = 'requesting';
		boot.marks.ask = clock();
		boot.promise = attempt(0).then(function(session){
			boot.marks.live = clock();
			boot.error = null;
			track(session);
			boot.painter = createPainter(session, { sky: nextSky() });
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
