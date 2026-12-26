// 手势实跑(离屏、不开窗口):用 Meta 的 IWER 冒充一台 Quest 3(手势追踪),在真站点里真进沉浸、真捏、真划,
// 逐项看应用的反应(读数来自 xr/xrProbe.js 的探针:只有这里预先放了 window.__horosaXRProbe 才挂)。
// 天文馆与 3D 星盘各跑一遍:
//   单手捏住往旁边拖 —— 天不能转;拇指左右划 —— 转一步 30°;
//   对着星捏住往怀里拉(带横向偏移)—— 摘下来、手上照天上的样子、松开还留着,手往外推 / 再捏一下 / 卡片按钮 —— 放回;
//   连捏两下锁定时头显顺带报「点两下」—— 不开面板;双手捏住拉开 —— 放大;点两下 —— 开合面板;
//   放大镜开着:视线对着星停一会儿 —— 选中它,手捏别的星 —— 不选;
//   天文馆另跑:捏住太阳 / 月亮停一下再拖 —— 改时刻;捏住太阳直接往怀里拉 —— 是摘不是拖;描二十八宿一宿;
//   天文馆的图层、预设、播放档、从外面看、放大看(sky);
//   天文馆面板(guide):找星(点了转到正前方)、天象(各类单子、跳到日全食并搬到食甚处、食画得出来)、观测地、两页英文;
//   3D 星盘另跑:对着相位线一捏 —— 拨响;
//   主限法天球:方向多的点,信息卡名单翻页翻得到每一条、日期时刻整行不截,点一条播放;摘下来手上是它的字形。
// profile(只在点名时跑):不判对错,量各种状态下主线程每帧花几毫秒、谁最费,明细写 report.json 的 profile。
//   要看得出函数名,先用 COMPRESS=none 构建一次站点(量完再正常构建)。
// probe(只在点名时跑):进天文馆沉浸后跑 PROBE_JS 指的那个脚本(页面里执行,//---SHOT 分段),每段打印返回值、拍一张 —— 看画面、查问题用。
// 每步截图到输出目录,结果写 report.json;任何一项不过 exit 1。
// 用法:node xr_sim.mjs <playwright-core 目录> <chrome-headless-shell> <iwer 目录> <URL> <输出目录> [只跑:planetarium|sky|guide|turn|page|chart3d|pdsphere|profile]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [pwDir, exe, iwerDir, url, outDir, only = ''] = process.argv.slice(2);
// 少传一个参数时后面的会整体前移(网址被当成输出目录,建出名叫 http: 的空文件夹)
if(!outDir || !/^https?:\/\//.test(url) || /^https?:/.test(outDir) || !fs.existsSync(path.join(iwerDir, 'build/iwer.min.js'))){
	console.error('参数不对。用法:node xr_sim.mjs <playwright-core 目录> <chrome-headless-shell> <iwer 目录> <URL> <输出目录> [只跑:planetarium|sky|guide|turn|page|chart3d|pdsphere|profile]');
	process.exit(2);
}
// scripts/sim/ 里一个文件一组(导出 default async (k)=>{…},k = 下面那些现成的手脚);没点名时也跑
const MORE = fs.readdirSync(new URL('./sim/', import.meta.url)).filter((f)=>f.endsWith('.mjs')).map((f)=>f.slice(0, -4)).sort();
const OWN = ['planetarium', 'sky', 'guide', 'turn', 'page', 'chart3d', 'pdsphere', 'profile', 'probe'];
if(only && !OWN.includes(only) && !MORE.includes(only)){
	console.error(`不认识的模块:${only}(只认 ${OWN.concat(MORE).join(' / ')})`);
	process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });
const { chromium } = await import(pathToFileURL(path.join(pwDir, 'node_modules/playwright-core/index.mjs')).href);
// 显卡:缺省用本机显卡(Metal,帧率接近真机,拇指「点两下」这类按时间判的才测得准);XR_SIM_GL=swiftshader 用软件渲染(慢,约 3 帧 / 秒)
const GL = process.env.XR_SIM_GL === 'swiftshader' ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const browser = await chromium.launch({ executablePath: exe, headless: true, args: [...GL, '--autoplay-policy=no-user-gesture-required'] });
// XR_SIM_SIZE=2560x1440:按这个尺寸开画布(拍商店截图用)
const [WIDE, HIGH] = (process.env.XR_SIM_SIZE || '1280x800').split('x').map(Number);
const LANG = process.env.XR_SIM_LANG === 'en' ? 'en' : 'zh';   // XR_SIM_LANG=en:界面用英文(拍英文版商店截图用)
// 「此刻」钉在一个有月亮的晚上:检查要在天上找星、拖月亮,照真的钟点跑的话天一亮就整组不过。XR_SIM_NOW=2026-06-21T12:00:00-04:00 换一刻,XR_SIM_NOW=real 照真的钟
const NOW = process.env.XR_SIM_NOW || '2026-12-17T20:30:00-05:00';
const context = await browser.newContext({ viewport: { width: WIDE, height: HIGH }, locale: 'zh-CN', timezoneId: 'America/New_York' });
const page = await context.newPage();
if(NOW !== 'real'){
	await page.addInitScript((at)=>{
		const Real = Date, late = Real.parse(at) - Real.now(), now = ()=>Real.now() + late;
		window.Date = new Proxy(Real, {
			construct: (t, a)=>(a.length ? new Real(...a) : new Real(now())),
			apply: ()=>new Real(now()).toString(),
			get: (t, k)=>(k === 'now' ? now : Reflect.get(t, k)),
		});
	}, NOW);
}
await page.addInitScript((lang)=>{
	try{ localStorage.setItem('horosa.quest.lang.v1', lang); }catch(e){}
	window.__horosaXRProbe = { keepSky: true };
}, LANG);
// probe:留着三维引擎的渲染器,脚本可以挑着画(拍商店截图时不要手、面板与提示)
if(only === 'probe'){ await page.addInitScript(()=>{ window.__renderers = []; window.__THREE_DEVTOOLS__ = new EventTarget(); window.__THREE_DEVTOOLS__.addEventListener('observe', (e)=>{ if(e.detail && typeof e.detail.render === 'function'){ window.__renderers.push(e.detail); } }); }); }
// XR_SIM_DEVICE=quest2 / questpro:冒充旧机型(机型写在浏览器标识里,应用照它定清晰度、留不留换走的模块)。缺省 Quest 3
const DEVICE = { quest2: 'metaQuest2', questpro: 'metaQuestPro' }[process.env.XR_SIM_DEVICE || ''] || 'metaQuest3';
if(process.env.XR_SIM_DEVICE && DEVICE === 'metaQuest3' && process.env.XR_SIM_DEVICE !== 'quest3'){ console.error(`不认识的机型:${process.env.XR_SIM_DEVICE}(quest2 | questpro | quest3)`); process.exit(2); }
// XR_SIM_ROOM=dim / clear:按「看见房间」打开(混合现实会话)
if(process.env.XR_SIM_ROOM){
	await page.addInitScript((v)=>{ try{ localStorage.setItem('horosa.quest.room.v1', '1'); localStorage.setItem('horosa.quest.roomLook.v1', v); }catch(e){} }, process.env.XR_SIM_ROOM);
}
// 模拟器的头显帧拿窗口的逐帧回调推;应用在沉浸里会接管窗口的那一份(xrSupport.pumpWindowFrames)。
// 真头显的帧由系统推、与窗口无关:给模拟器留一份原本的
await page.addInitScript(()=>{ window.__rawRAF = window.requestAnimationFrame.bind(window); window.__rawCAF = window.cancelAnimationFrame.bind(window); });
await page.addInitScript(fs.readFileSync(path.join(iwerDir, 'build/iwer.min.js'), 'utf8').replaceAll('globalThis.requestAnimationFrame(', 'globalThis.__rawRAF(').replaceAll('globalThis.cancelAnimationFrame(', 'globalThis.__rawCAF('));
await page.addInitScript((device)=>{
	const d = new window.IWER.XRDevice(window.IWER[device], { stereoEnabled: false });
	d.primaryInputMode = 'hand';
	d.installRuntime({ forceInstall: true });
	window.__xrdevice = d;
	// 数每帧的绘制次数与顶点数(只有 profile 读它)
	window.__draws = { n: 0, v: 0 };
	const G = window.WebGL2RenderingContext && window.WebGL2RenderingContext.prototype;
	[['drawElements', 1], ['drawArrays', 2], ['drawElementsInstanced', 1], ['drawArraysInstanced', 2]].forEach(([k, at])=>{
		if(!G || !G[k]){ return; }
		const raw = G[k];
		G[k] = function(...a){ window.__draws.n += 1; window.__draws.v += (a[at] || 0) * (/Instanced$/.test(k) ? (a[a.length - 1] || 1) : 1); return raw.apply(this, a); };
	});
}, DEVICE);
const errors = [];
page.on('console', (m)=>{ if(m.type() === 'error'){ errors.push(m.text().slice(0, 300)); } });
page.on('pageerror', (e)=>errors.push(`pageerror: ${e.message.slice(0, 300)}`));

// —— 页面里的小工具:摆手、捏、划、等帧、扫方向 ——
const tools = ()=>{
	const d = window.__xrdevice;
	const P = window.__horosaXRProbe;
	const n3 = (v)=>{ const l = Math.hypot(v.x, v.y, v.z); return { x: v.x / l, y: v.y / l, z: v.z / l }; };
	const sim = {
		head(){ const p = d.position; return { x: p.x, y: p.y, z: p.z }; },
		// 手的射线起点放在头旁(右手偏右、左手偏左),指向 dir(参考空间);pull = 往头那边收多少米(往怀里拉),side = 横向再挪多少米;
		// at = 从手上瞄向这一点(参考空间位置;近处的东西从头算方向会偏,真人是从手上瞄的)
		// faced = 身子跟着头转过去了(手在脸的前方,不是横过身子去够):指身后、侧面的东西时真人是这样
		place(h, dir, { pull = 0, side = 0, lift = 0, at = null, faced = false } = {}){
			const hd = sim.head(), q0 = d.quaternion, a = faced ? 2 * Math.atan2(q0.y, q0.w) : 0, r = (h === 'right' ? 0.18 : -0.18) + side;
			const o0 = { x: hd.x + r * Math.cos(a) - 0.3 * Math.sin(a), y: hd.y - 0.25 + lift, z: hd.z - r * Math.sin(a) - 0.3 * Math.cos(a) };
			const toHead = n3({ x: hd.x - o0.x, y: hd.y - o0.y, z: hd.z - o0.z });
			const o = { x: o0.x + toHead.x * pull, y: o0.y + toHead.y * pull, z: o0.z + toHead.z * pull };
			const f = at ? n3({ x: at.x - o.x, y: at.y - o.y, z: at.z - o.z }) : n3(dir);
			const hand = d.hands[h];
			hand.position.set(o.x, o.y, o.z);
			const q = window.IWER.lookRotation(f);
			hand.quaternion.set(q.x, q.y, q.z, q.w);
		},
		pinch(h, v){ d.hands[h].updatePinchValue(v); },
		// 头转向 dir(参考空间);null = 回到正前方
		look(dir){
			if(!dir){ d.quaternion.set(0, 0, 0, 1); return; }
			const q = window.IWER.lookRotation(n3(dir));
			d.quaternion.set(q.x, q.y, q.z, q.w);
		},
		gesture(h, id, v){ d.hands[h].updateGestureButton(id, v); },
		frames(n){
			const s = d.activeSession;
			return new Promise((res)=>{
				if(!s){ res(); return; }
				let k = 0;
				const f = ()=>{ k += 1; if(k >= n){ res(); }else{ s.requestAnimationFrame(f); } };
				s.requestAnimationFrame(f);
			});
		},
		dirOf(yawDeg, pitchDeg){
			const y = yawDeg * Math.PI / 180;
			const p = pitchDeg * Math.PI / 180;
			return { x: Math.sin(y) * Math.cos(p), y: Math.sin(p), z: -Math.cos(y) * Math.cos(p) };
		},
		// 扫一遍方向,记下挑得中的目标(key → 方向)与挑不中的空处
		scan({ yaw = [-75, 75], pitch = [6, 70], step = 3, widen = 1 } = {}){
			const hits = {};
			const empty = [];
			for(let a = yaw[0]; a <= yaw[1]; a += step){
				for(let b = pitch[0]; b <= pitch[1]; b += step){
					const dir = sim.dirOf(a, b);
					const t = P.pick(dir, widen);
					if(t){
						if(!hits[t.key]){ hits[t.key] = { key: t.key, title: t.title, kicker: t.kicker }; }
					}else if(!P.pick(dir, 2.5)){
						empty.push({ yaw: a, pitch: b, dir });
					}
				}
			}
			// solid = 正对着它、往四边偏一点都还是它(星压在字牌底下时,指着它认的是字:那种拿来试手势会试歪)
			Object.values(hits).forEach((h)=>{
				h.dir = P.dirOf(h.key);
				const a = h.dir ? Math.atan2(h.dir.x, -h.dir.z) * 180 / Math.PI : 0, b = h.dir ? Math.asin(Math.max(-1, Math.min(1, h.dir.y))) * 180 / Math.PI : 0;
				h.solid = !!h.dir && [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].every(([x, y])=>{ const t = P.pick(sim.dirOf(a + x, b + y), 1); return !!t && t.key === h.key; });
			});
			return { hits: Object.values(hits), empty };
		},
		// 两个方向之间第 k / n 处(球面插值)
		lerpDir(a, b, k){
			const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z));
			const th = Math.acos(dot);
			if(th < 1e-6){ return a; }
			const s = Math.sin(th);
			const wa = Math.sin((1 - k) * th) / s;
			const wb = Math.sin(k * th) / s;
			return n3({ x: a.x * wa + b.x * wb, y: a.y * wa + b.y * wb, z: a.z * wa + b.z * wb });
		},
		// 绕竖直轴把方向转 deg 度(右手系,正 = 往左)
		yawDir(v, deg){
			const t = deg * Math.PI / 180;
			const c = Math.cos(t);
			const s = Math.sin(t);
			return { x: v.x * c + v.z * s, y: v.y, z: -v.x * s + v.z * c };
		},
		qAngleDeg(a, b){
			const dot = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
			return 2 * Math.acos(Math.min(1, dot)) * 180 / Math.PI;
		},
	};
	window.__sim = sim;
};

const report = { checks: [], skipped: [] };
const RELEASE = JSON.parse(fs.readFileSync(new URL('../config/quest_release.json', import.meta.url), 'utf8'));
let shot = 0;
const snap = async (name)=>{
	shot += 1;
	await page.screenshot({ path: path.join(outDir, `${String(shot).padStart(2, '0')}-${name}.png`) }).catch(()=>{});
};
const check = async (name, fn)=>{
	const t0 = Date.now();
	try{
		const info = await fn();
		report.checks.push({ name, ok: true, ms: Date.now() - t0, ...(info ? { info } : {}) });
		console.log(`✓ ${name}${info ? ` ${JSON.stringify(info).slice(0, 220)}` : ''}`);
	}catch(e){
		report.checks.push({ name, ok: false, ms: Date.now() - t0, error: String(e && e.message || e).slice(0, 600) });
		console.log(`✗ ${name}: ${String(e && e.message || e).slice(0, 600)}`);
		await rest().catch(()=>{});   // 手松开、放下,别连累后面的
	}
	await snap(name.replace(/[^\w一-鿿]+/g, '_').slice(0, 40));
};
const must = (cond, msg)=>{ if(!cond){ throw new Error(msg); } };
const ev = (fn, arg)=>page.evaluate(fn, arg);
const frames = (n)=>ev((n)=>window.__sim.frames(n), n);
const read = ()=>ev(()=>window.__horosaXRProbe.read());
const soundsSince = (k)=>ev((k)=>window.__horosaXRProbe.sounds.slice(k), k);
const soundMark = ()=>ev(()=>window.__horosaXRProbe.sounds.length);
// 等到 cond(读数) 成立,最多 ms 毫秒
const until = async (cond, ms = 4000, what = '')=>{
	const t0 = Date.now();
	let r = null;
	while(Date.now() - t0 < ms){
		r = await read();
		if(cond(r)){ return r; }
		await frames(2);
	}
	throw new Error(`等不到${what}:${JSON.stringify(r).slice(0, 400)}`);
};
// 手回到身边松开、指向正前方
const rest = async ()=>{
	await ev(()=>{ ['left', 'right'].forEach((h)=>{ window.__sim.pinch(h, 0); window.__sim.place(h, { x: 0, y: -0.6, z: -0.8 }); }); });
	await frames(6);
};

// 等天转完、停稳(连着 12 帧没动);ms 毫秒还在动就是没停住
const still = async (ms = 4000)=>{
	const t0 = Date.now();
	for(let was = (await read()).q, calm = 0; calm < 4;){
		await frames(3); const { q } = await read();
		calm = (await ev(([x, y])=>window.__sim.qAngleDeg(x, y), [was, q])) < 0.01 ? calm + 1 : 0; was = q;
		if(Date.now() - t0 > ms){ throw new Error(`天转了 ${ms / 1000} 秒还没停`); }
	}
};

const boot = async ()=>{
	await page.goto(url);
	await page.waitForSelector('.quest-bar', { timeout: 60000 });
	await page.waitForFunction(()=>!document.querySelector('.quest-boot'), null, { timeout: 240000 });
	await ev(tools);
	// 头显上用网页打开会先盖一层「进入天球」入口:先关掉,用顶栏的按钮进
	const stay = page.getByRole('button', { name: LANG === 'en' ? 'Stay in 2D for now' : '先在平面里看看' });
	await stay.waitFor({ timeout: 60000 }).then(()=>stay.click()).catch(()=>{});
	// 点了没收起来 = 真毛病(按钮在手底下挪了位置),不许当没看见
	await page.waitForFunction(()=>!document.querySelector('.quest-entry'), null, { timeout: 5000 });
};
const ENGLISH = { 天文馆: 'Planetarium', '3D 星盘': '3D Chart', 主限法天球: 'Primary directions' };
const enter = async (label)=>{
	await page.locator('.quest-bar').getByRole('button', { name: (LANG === 'en' && ENGLISH[label]) || label }).first().click();
	await page.waitForFunction(()=>[...document.querySelectorAll('.quest-stage canvas')].some((c)=>c.width > 200 && c.height > 200), null, { timeout: 120000 });
	await page.waitForTimeout(3000);
	await page.locator('.quest-bar').getByRole('button', { name: LANG === 'en' ? 'Enter VR' : '进入天球' }).first().click();
	await page.waitForFunction(()=>!!window.__horosaXRProbe.engine && typeof window.__horosaXRProbe.read === 'function', null, { timeout: 60000 });
	await rest();
	await frames(30);
	const t0 = Date.now();
	await frames(30);
	const fps = 30000 / (Date.now() - t0);
	report.fps = { ...(report.fps || {}), [label]: +fps.toFixed(1) };
	console.log(`  模拟头显帧率(${label}):${fps.toFixed(1)} 帧 / 秒`);
};
const leave = async ()=>{
	await ev(()=>window.__xrdevice.activeSession && window.__xrdevice.activeSession.end());
	await page.waitForFunction(()=>!window.__horosaXRProbe.engine, null, { timeout: 30000 });
	await page.waitForTimeout(1500);
};

// 对着一处捏一下就松(点选);at = 从手上瞄向的位置(近处的要用)
const click = async (dir, at = null)=>{
	await ev(([d, at])=>window.__sim.place('right', d, at ? { at } : {}), [dir, at]);
	await frames(4);
	await ev(()=>window.__sim.pinch('right', 1));
	await frames(3);
	await ev(()=>window.__sim.pinch('right', 0));
	await frames(8);
	await page.waitForTimeout(500);   // 过了「连捏两下」的时限,下一捏不算第二下
};
const SUN_MOON = /Sun|Moon|太阳|月亮/;
// 先点开一颗星的信息卡:之后哪一捏松手被误当成点选,选中就会变(点空处会关卡 / 换成天区读数)
const selectStar = async ()=>{
	await ev(()=>window.__horosaXRProbe.closeCard());      // 上一张卡片可能正挡在要点的那颗前头
	await frames(4);
	const sc = await ev(()=>window.__sim.scan({ step: 3, yaw: [-60, 60], pitch: [10, 60] }));
	const some = sc.hits.filter((h)=>h.solid && !SUN_MOON.test(`${h.key}${h.title}`));
	const star = some.find((h)=>/^(b|s|p|pd):/.test(h.key)) || some[0];      // 浑天仪上还指得中宫、宿、圈:那些是一大片,瞄它的中点未必落在它上
	must(star, '扫不到星');
	const at = await ev((key)=>window.__horosaXRProbe.posOf(key), star.key);
	await click(star.dir, at);
	const r = await read();
	must(r.selected === star.key, `点星没选中:${r.selected}(点的是 ${star.key})`);
	return { star, sc };
};

// 对着星捏住往怀里拉(手顺带往旁边偏 6 厘米),等到摘下来;返回读数(手还捏着)
const pluckIn = async (star, at)=>{
	await ev(([d, at])=>window.__sim.place('right', d, { at }), [star.dir, at]);
	await frames(6);
	const aimed = await read();
	await ev(()=>window.__sim.pinch('right', 1));
	await frames(4);
	for(let i = 1; i <= 12; i += 1){
		await ev(([d, at, k])=>window.__sim.place('right', d, { at, pull: 0.16 * k, side: 0.06 * k, lift: 0.02 * k }), [star.dir, at, i / 12]);
		await frames(1);
	}
	const got = await until((r)=>!!r.held, 3000, '摘下');
	return { got, aimed };
};
// 用右手瞄着信息卡上的按钮(id)捏一下 —— 真点
const cardTap = async (id)=>{
	const pt = await ev((id)=>window.__horosaXRProbe.cardPoint(id), id);
	must(pt, `卡片上找不到按钮 ${id}`);
	await ev((pt)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at: pt }), pt);
	await frames(4);
	await ev(()=>window.__sim.pinch('right', 1));
	await frames(3);
	await ev(()=>window.__sim.pinch('right', 0));
	await frames(8);
	const r = await read();
	must(!r.panel, `点卡片上的 ${id} 却把面板打开了(射线穿过了「菜单」)`);
};
// 拿着星的右手(在怀里 pull 0.16 处)往外一抛 26 厘米,等它放回去
const tossBack = async (dir, side = 0.06, at = null)=>{
	for(let i = 1; i <= 10; i += 1){
		await ev(([d, k, side, at])=>window.__sim.place('right', d, { ...(at ? { at } : {}), pull: 0.16 - 0.26 * k, side }), [dir, i / 10, side, at]);
		await frames(1);
	}
	await until((r)=>!r.held, 3000, '往外一抛放回');
};
const pickableStars = async (opt = { step: 3, yaw: [-60, 60], pitch: [10, 60] })=>{
	const sc = await ev((o)=>window.__sim.scan(o), opt);
	const able = sc.hits.filter((h)=>h.solid && !SUN_MOON.test(`${h.key}${h.title}`)), points = able.filter((h)=>/^(b|s|p|pd):/.test(h.key));
	return points.length > 1 ? points : able;
};

// —— 两个模块共用的几项 ——
async function common(tag){
	await check(`${tag}:开场提示(空手、头显报了拇指微手势)说「握拳抓住天、左右挪」,不再说拖动`, async ()=>{
		const r = await read();
		const micro = await ev(()=>[...window.__xrdevice.activeSession.inputSources].some((s)=>s.hand && s.gamepad && s.gamepad.buttons.length > 9));
		must(r.hands, '没认成空手');
		must(micro, '模拟头显没报微手势按钮');
		must(r.hintPage === 0, `提示已翻到第 ${r.hintPage} 页,来不及看第一页`);
		must(/握拳抓住天、左右挪:转动|Make a fist/i.test(r.hint) && !/拖动|\bdrag\b/i.test(r.hint), `提示不对:${r.hint}`);
		return { hint: r.hint };
	});
	await check(`${tag}:单手捏住往旁边拖,天不转;松手不当点选`, async ()=>{
		const { star, sc } = await selectStar();
		// 空处挑在信息卡的另一边、也往那边拖,不然捏到的是卡片不是天空
		const yawOf = (d)=>Math.atan2(d.x, -d.z) * 180 / Math.PI;
		const starYaw = yawOf(star.dir);
		const away = await ev((yaw)=>{ const c = window.__horosaXRProbe.cardPoint('card:close'); const h = window.__sim.head(); return Math.atan2(c.x - h.x, -(c.z - h.z)) * 180 / Math.PI > yaw ? -1 : 1; }, starYaw);
		const spot = sc.empty.find((e)=>(e.yaw - starYaw) * away > 20 && (e.yaw - starYaw) * away < 60 && e.pitch > 15 && e.pitch < 50);
		must(spot, `星(方位 ${starYaw.toFixed(0)}°)${away > 0 ? '右' : '左'}边找不到空处`);
		const before = await read();
		await ev((d)=>{ window.__sim.place('right', d); }, spot.dir);
		await frames(4);
		await ev(()=>window.__sim.pinch('right', 1));
		await frames(4);
		// 手往旁边挪 35 厘米、射线跟着扫过 40°
		for(let i = 1; i <= 24; i += 1){
			await ev(([d, k])=>window.__sim.place('right', window.__sim.yawDir(d, -40 * k), { side: 0.35 * k }), [spot.dir, away * i / 24]);
			await frames(1);
		}
		await frames(10);
		const mid = await read();
		await ev(()=>window.__sim.pinch('right', 0));
		await frames(20);
		const after = await read();
		const turned = await ev(([a, b])=>window.__sim.qAngleDeg(a, b), [before.q, after.q]);
		const turnedMid = await ev(([a, b])=>window.__sim.qAngleDeg(a, b), [before.q, mid.q]);
		must(turned < 0.01 && turnedMid < 0.01, `天转了 ${turned.toFixed(3)}°(拖着时 ${turnedMid.toFixed(3)}°)`);
		must(!after.held, `不该摘下:${after.held}`);
		must(after.selected === star.key, `拖完松手被当成点了一下:选中从 ${star.key} 变成 ${after.selected}`);
		// 对照:同一处轻点一下(不拖)才算点选,选中要变 —— 证明上面那条判得出来
		await page.waitForTimeout(500);
		const k0 = await soundMark();
		await ev((d)=>window.__sim.place('right', d), spot.dir);
		await frames(4);
		const aim = await read();
		await ev(()=>window.__sim.pinch('right', 1));
		await frames(3);
		await ev(()=>window.__sim.pinch('right', 0));
		await frames(8);
		const ctl = await read();
		const sk = await soundsSince(k0);
		const near = await ev((d)=>[window.__horosaXRProbe.pick(d, 1), window.__horosaXRProbe.pick(d, 2.5)], spot.dir);
		await ev(()=>window.__horosaXRProbe.closeCard());
		must(ctl.selected !== star.key, `对照失败:点空处选中没变(${ctl.selected}),上一条判不出误点。点前 hover=${aim.hover} 声音=${sk} 近处=${JSON.stringify(near)} 星=${star.key} 空处=${spot.yaw},${spot.pitch}`);
		await rest();
		return { spot: [spot.yaw, spot.pitch], turned, kept: after.selected, afterTapEmpty: ctl.selected };
	});

	await check(`${tag}:拇指往右划一下,转一步 30°;往左划转回来`, async ()=>{
		const a = await read();
		const k = await soundMark();
		await ev(()=>window.__sim.gesture('right', 'swipe-right', 1));
		await frames(2);
		await ev(()=>window.__sim.gesture('right', 'swipe-right', 0));
		await still();      // 一格慢慢转,约一秒
		const b = await read();
		const deg = await ev(([x, y])=>window.__sim.qAngleDeg(x, y), [a.q, b.q]);
		must(Math.abs(deg - 30) < 0.5, `转了 ${deg.toFixed(2)}°`);
		const s = await soundsSince(k);
		must(s.includes('snap'), `没响 snap:${s}`);
		await ev(()=>window.__sim.gesture('right', 'swipe-left', 1));
		await frames(2);
		await ev(()=>window.__sim.gesture('right', 'swipe-left', 0));
		await still();      // 一格慢慢转,约一秒
		const c = await read();
		const back = await ev(([x, y])=>window.__sim.qAngleDeg(x, y), [a.q, c.q]);
		must(back < 0.5, `没转回来:差 ${back.toFixed(2)}°`);
		return { deg: +deg.toFixed(2) };
	});

	await check(`${tag}:对着星捏住往怀里拉(手顺带往旁边偏 6 厘米)摘下来,手上照天上的样子;天不转;松开手指还留在手上,手往外一推放回去`, async ()=>{
		const pick = await pickableStars({ step: 3, yaw: [-90, 90], pitch: [5, 70] });
		must(pick.length, '扫不到星');
		// 有行星先摘行星(3D 星盘里行星是占星字形:看手上是不是字形)
		const star = pick.find((h)=>/^(p|b):(Mercury|Venus|Mars|Jupiter|Saturn|Uranus|Neptune|Pluto)$/.test(h.key)) || pick[0];
		const at = await ev((key)=>window.__horosaXRProbe.posOf(key), star.key);
		const before = await read();
		const k = await soundMark();
		const { got, aimed } = await pluckIn(star, at);
		const s = await soundsSince(k);
		const turned = await ev(([a, b])=>window.__sim.qAngleDeg(a, b), [before.q, got.q]);
		must(got.held === star.key, `摘下的是 ${got.held},瞄的是 ${star.key}`);
		must(s.includes('grab'), `没响 grab:${s}`);
		must(turned < 0.01, `摘星时天转了 ${turned.toFixed(3)}°`);
		await frames(24);   // 飞到手上
		const shape = await ev(()=>window.__horosaXRProbe.heldShape());
		must(shape.length === 1, `手上显示的不是一件:${JSON.stringify(shape)}`);
		if(tag === 'chart3d'){
			// 浑天仪:手上是那颗星的球(暗的恒星小一些);简洁画法与点:占星字形
			must((shape[0].sprite ? Math.abs(shape[0].size - 0.075) < 0.004 : shape[0].size > 0.02 && shape[0].size < 0.18) && !shape[0].depthTest, `手上不是它的样子(或大小不对):${JSON.stringify(shape)}`);
		}else{
			const ok = /held/.test(shape[0].name) ? !!shape[0].material : !!shape[0].color;
			must(ok, `手上不是天上那颗的样子:${JSON.stringify(shape)}`);
		}
		await snap(`${tag}-holding-star`);
		await ev(()=>window.__sim.pinch('right', 0));
		await frames(40);
		const still = await read();
		must(still.held === star.key, `松开手指星就飞回去了(应留在手上):${still.held}`);
		const card = await ev(()=>window.__horosaXRProbe.card());
		must(card && card.held && card.buttons.includes('card:return'), `卡片上没有「放回天上」:${JSON.stringify(card)}`);
		// 手往外推 26 厘米
		for(let i = 1; i <= 10; i += 1){
			await ev(([d, at, k])=>window.__sim.place('right', d, { at, pull: 0.16 - 0.26 * k, side: 0.06, lift: 0.02 }), [star.dir, at, i / 10]);
			await frames(1);
		}
		const back = await until((r)=>!r.held, 3000, '推回去');
		const s2 = await soundsSince(k);
		must(s2.includes('drop'), `没响 drop:${s2}`);
		await frames(30);
		const gone = await ev(()=>window.__horosaXRProbe.heldShape());
		must(!gone.length, `放回去了手上还显示着:${JSON.stringify(gone)}`);
		await rest();
		return { star: star.title || star.key, hoverBeforePinch: aimed.hover, shape: shape[0], heldAfterRelease: still.held, heldAfterPush: back.held };
	});

	await check(`${tag}:拿着星时这只手再捏一下就放回;那一捏不当点选`, async ()=>{
		await ev(()=>window.__horosaXRProbe.closeCard());
		await frames(4);
		const pick = await pickableStars();
		const star = pick[Math.min(1, pick.length - 1)];
		const at = await ev((key)=>window.__horosaXRProbe.posOf(key), star.key);
		await pluckIn(star, at);
		await ev(()=>window.__sim.pinch('right', 0));
		await frames(20);
		const a = await read();
		must(a.held === star.key && a.selected === star.key, `没拿着 / 卡片没开:${JSON.stringify({ held: a.held, selected: a.selected })}`);
		// 手指向空处再捏一下(要是被当成点选,选中会变成那片天区 / 收起卡片)
		const sc = await ev(()=>window.__sim.scan({ step: 6 }));
		const spot = sc.empty.find((e)=>e.yaw > 10 && e.yaw < 60 && e.pitch > 15) || sc.empty[0];      // 往右:左边近处摆着信息卡,指在卡片上的捏不算
		await ev((d)=>window.__sim.place('right', d, { pull: 0.16, side: 0.06, lift: 0.02 }), spot.dir);   // 手留在怀里,只转腕指向空处(一下挪远了会算「抛回去」)
		await frames(4);
		await ev(()=>window.__sim.pinch('right', 1));
		await frames(3);
		await ev(()=>window.__sim.pinch('right', 0));
		const b = await until((r)=>!r.held, 3000, '再捏一下放回');
		await frames(10);
		const c = await read();
		must(c.selected === star.key, `放回那一捏被当成点选:选中从 ${star.key} 变成 ${c.selected}`);
		await page.waitForTimeout(500);
		if(tag === 'chart3d'){
			// 卡片上的「放回天上」也行
			await pluckIn(star, at);
			await ev(()=>window.__sim.pinch('right', 0));
			await frames(30);
			await cardTap('card:return');
			await until((r)=>!r.held, 3000, '卡片按钮放回');
		}
		await ev(()=>window.__horosaXRProbe.closeCard());
		await rest();
		return { star: star.key, heldAfter: b.held, selectedAfter: c.selected };
	});

	await check(`${tag}:连捏两下锁定星,头显顺带报成「点两下」也不开面板`, async ()=>{
		const { star } = await selectStar();
		const at = await ev((key)=>window.__horosaXRProbe.posOf(key), star.key);
		await ev(([d, at])=>window.__sim.place('right', d, { at }), [star.dir, at]);
		await frames(4);
		const twice = async ()=>{
			for(let i = 0; i < 2; i += 1){
				await ev(()=>{ window.__sim.pinch('right', 1); window.__sim.gesture('right', 'tap', 1); });
				await frames(2);
				await ev(()=>{ window.__sim.pinch('right', 0); window.__sim.gesture('right', 'tap', 0); });
				await frames(3);
			}
			await page.waitForTimeout(900);
			await frames(4);
		};
		await twice();
		const a = await read();
		must(!a.panel, '连捏两下把面板打开了');
		must(a.locked && a.selected === star.key, `连捏两下没锁定:${JSON.stringify({ locked: a.locked, selected: a.selected })}`);
		// 锁定把天转过来了:星挪到视线正中,重新瞄准它
		await frames(60);
		const dir2 = await ev((key)=>window.__horosaXRProbe.dirOf(key), star.key);
		const at2 = await ev((key)=>window.__horosaXRProbe.posOf(key), star.key);
		await ev(([d, at])=>window.__sim.place('right', d, { at }), [dir2, at2]);
		await frames(4);
		await twice();
		const b = await read();
		must(!b.panel, '再连捏两下把面板打开了');
		must(!b.locked, '再连捏两下没解锁');
		await ev(()=>window.__horosaXRProbe.closeCard());
		await rest();
		await frames(120);   // 解锁后天慢慢摆正:等摆完,后面几项量「天转没转」才不受影响
		return { locked: a.locked, unlocked: !b.locked, panel: a.panel || b.panel };
	});

	await check(`${tag}:放大镜开着,视线对着星停一会儿就选中;手捏别的星不选`, async ()=>{
		for(let i = 0; i < 2; i += 1){
			await ev(()=>window.__sim.gesture('right', 'swipe-forward', 1));
			await frames(2);
			await ev(()=>window.__sim.gesture('right', 'swipe-forward', 0));
			await frames(2);
		}
		await until((r)=>r.lens > 2, 3000, '放大镜打开');
		const pick = await pickableStars({ step: 2, yaw: [-35, 35], pitch: [12, 45] });
		must(pick.length >= 2, `前方星太少:${pick.length}`);
		const star = pick[0];
		const other = pick.find((h)=>h.key !== star.key);
		await ev((d)=>window.__sim.look(d), star.dir);
		const r = await until((x)=>!!x.selected, 4000, '镜心对着的星被选中');
		const lensKey = await ev(()=>window.__horosaXRProbe.lensAim());
		must(lensKey && r.selected === lensKey, `选中的不是镜心那颗:选中 ${r.selected},镜心 ${lensKey}`);
		await snap(`${tag}-lens-select`);
		const atO = await ev((key)=>window.__horosaXRProbe.posOf(key), other.key);
		await click(other.dir, atO);
		const c = await read();
		must(c.selected === r.selected, `放大镜开着手捏别的星把它选上了:${c.selected}(本来是 ${r.selected},捏的是 ${other.key})`);
		// 关掉卡片:视线还停在那颗上,卡片不能自己弹回来
		await ev(()=>window.__horosaXRProbe.closeCard());
		await frames(50);
		const d = await read();
		must(!d.selected, `放大镜里关了卡片又自己弹回来了:${d.selected}`);
		await ev(()=>window.__sim.look(null));
		for(let i = 0; i < 6 && (await read()).lens > 1; i += 1){
			await ev(()=>window.__sim.gesture('right', 'swipe-backward', 1));
			await frames(2);
			await ev(()=>window.__sim.gesture('right', 'swipe-backward', 0));
			await frames(2);
		}
		await until((x)=>x.lens === 1, 3000, '放大镜收起');
		await ev(()=>window.__horosaXRProbe.closeCard());
		await rest();
		return { lens: r.lens, selected: r.selected, handTried: other.key, afterClose: d.selected };
	});

	await check(`${tag}:双手捏住拉开,放大`, async ()=>{
		const sc = await ev(()=>window.__sim.scan({ step: 6 }));
		const L = sc.empty.find((e)=>e.yaw < -10 && e.pitch > 15);
		const R = sc.empty.find((e)=>e.yaw > 10 && e.pitch > 15);
		must(L && R, '找不到两处空处');
		const a = await read();
		await ev(([l, r])=>{ window.__sim.place('left', l); window.__sim.place('right', r); }, [L.dir, R.dir]);
		await frames(4);
		await ev(()=>{ window.__sim.pinch('left', 1); window.__sim.pinch('right', 1); });
		await frames(4);
		for(let i = 1; i <= 20; i += 1){
			await ev(([l, r, k])=>{ window.__sim.place('left', l, { side: -0.15 * k }); window.__sim.place('right', r, { side: 0.15 * k }); }, [L.dir, R.dir, i / 20]);
			await frames(1);
		}
		await frames(6);
		const b = await read();
		await ev(()=>{ window.__sim.pinch('left', 0); window.__sim.pinch('right', 0); });
		await frames(10);
		const grew = b.lens > a.lens * 1.3;
		must(grew, `放大镜没变大:${a.lens} → ${b.lens}`);
		const turned = await ev(([x, y])=>window.__sim.qAngleDeg(x, y), [a.q, b.q]);
		must(turned < 0.01, `缩放时天转了 ${turned.toFixed(3)}°`);
		// 拇指往后划缩回去
		for(let i = 0; i < 6 && (await read()).lens > 1; i += 1){
			await ev(()=>window.__sim.gesture('right', 'swipe-backward', 1));
			await frames(2);
			await ev(()=>window.__sim.gesture('right', 'swipe-backward', 0));
			await frames(2);
		}
		await rest();
		return { lens: [a.lens, +b.lens.toFixed(2)] };
	});

	await check(`${tag}:放大镜开着时换看法:画面照走、不被踢出沉浸,镜子自己收起;换回来也一样`, async ()=>{
		const zoom = async ()=>{
			for(let i = 0; i < 2; i += 1){ await ev(()=>window.__sim.gesture('right', 'swipe-forward', 1)); await frames(2); await ev(()=>window.__sim.gesture('right', 'swipe-forward', 0)); await frames(2); }
			await until((r)=>r.lens > 2, 3000, '放大镜打开');
			await frames(10);
		};
		const views = async ()=>{ await openPanel(); await panelTap('tab:view'); const all = (await panel()).buttons.filter((b)=>/^view:/.test(b.id) && b.id !== 'view:reset'); return { now: all.find((b)=>b.active).id, other: all.find((b)=>!b.active).id }; };
		await zoom();
		const v = await views();
		must((await read()).lens > 1.04, '开面板时放大镜已经收了,这一项没试到');
		await panelTap(v.other);
		await frames(120);        // 以前这里每帧报错,四十五帧后被当成崩了、换模块
		const far = await read(), kept = await views();
		must(kept.now === v.other, `没换成 ${v.other}:现在是 ${kept.now}`);
		must(far.lens === 1, `换了看法放大镜还开着:${far.lens}`);
		must(await ev(()=>!!(window.__xrdevice.activeSession)), '沉浸会话没了');
		await panelTap(v.now);
		await panelTap('close');
		await frames(90);
		must((await read()).lens === 1, '换回来放大镜又冒出来了');
		return { from: v.now, to: v.other };
	});

	await check(`${tag}:看着天上时手的射线穿过「菜单」捏一下,不开面板;看着「菜单」捏才开`, async ()=>{
		await rest();
		const hp = await ev(()=>window.__horosaXRProbe.handlePoint());
		must(hp, '找不到「菜单」');
		await ev(()=>window.__sim.look(window.__sim.dirOf(0, 35)));   // 抬头看天
		await frames(10);
		const tap = async ()=>{
			await ev((hp)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at: hp }), hp);
			await frames(4);
			await ev(()=>window.__sim.pinch('right', 1));
			await frames(3);
			await ev(()=>window.__sim.pinch('right', 0));
			await frames(10);
		};
		await tap();
		const a = await read();
		must(!a.panel, '没看着「菜单」,射线穿过它一捏就把面板打开了');
		await page.waitForTimeout(500);
		const h = await ev(()=>window.__sim.head());
		await ev(([hp, h])=>window.__sim.look({ x: hp.x - h.x, y: hp.y - h.y, z: hp.z - h.z }), [hp, h]);
		await frames(10);
		await tap();
		const b = await until((r)=>r.panel, 2000, '看着「菜单」捏一下开面板');
		await page.waitForTimeout(500);
		for(let i = 0; i < 2; i += 1){
			await ev(()=>window.__sim.gesture('right', 'tap', 1));
			await frames(1);
			await ev(()=>window.__sim.gesture('right', 'tap', 0));
			await frames(1);
		}
		await until((r)=>!r.panel, 3000, '点两下关面板');
		await ev(()=>window.__sim.look(null));
		await rest();
		return { lookingAway: a.panel, lookingAt: b.panel };
	});

	await check(`${tag}:拇指点两下开面板,再点两下关`, async ()=>{
		const tap2 = async ()=>{
			for(let i = 0; i < 2; i += 1){
				await ev(()=>window.__sim.gesture('right', 'tap', 1));
				await frames(1);
				await ev(()=>window.__sim.gesture('right', 'tap', 0));
				await frames(1);
			}
		};
		await tap2();
		const o = await until((r)=>r.panel, 3000, '面板打开');
		await snap(`${tag}-panel`);
		await page.waitForTimeout(500);
		await tap2();
		const c = await until((r)=>!r.panel, 3000, '面板关上');
		return { open: o.panel, closed: !c.panel };
	});
}

// 用右手瞄着面板上的按钮(id)捏一下 —— 真点;面板没开就先拇指点两下开
const openPanel = async ()=>{
	if(!(await read()).panel){
		await page.waitForTimeout(500);
		for(let i = 0; i < 2; i += 1){
			await ev(()=>window.__sim.gesture('right', 'tap', 1));
			await frames(1);
			await ev(()=>window.__sim.gesture('right', 'tap', 0));
			await frames(1);
		}
		await until((r)=>r.panel, 3000, '开面板');
	}
};
const tapHere = async (id)=>{
	const pt = await ev((id)=>window.__horosaXRProbe.panelPoint(id), id);
	must(pt, `面板上找不到按钮 ${id}:${JSON.stringify(((await ev(()=>window.__horosaXRProbe.panel())) || { buttons: [] }).buttons.map((b)=>b.id))}`);
	await ev((pt)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at: pt }), pt);
	await frames(4);
	await ev(()=>window.__sim.pinch('right', 1));
	await frames(3);
	await ev(()=>window.__sim.pinch('right', 0));
	await frames(20);
};
const panel = ()=>ev(()=>window.__horosaXRProbe.panel());
// 点到某一颗:不在这一页上的,照菜单自己指的路(探针的 route)一颗颗点过去 —— 先退出小页、换页签、换「显示」里的小页。
// 停下来的写法:播放与暂停是同一颗(local:play),已经停着就不点
const STOP = /^(play:0|ball:play:stop)$/;
const panelTap = async (id)=>{
	await openPanel();
	const want = STOP.test(id) ? 'local:play' : id, path = [];
	for(let i = 0; i < 8; i += 1){
		const at = await ev((id)=>window.__horosaXRProbe.route(id), want);
		must(at, `菜单里哪一页都没有 ${id}(走过 ${path}):${JSON.stringify(((await panel()) || { buttons: [] }).buttons.map((b)=>b.id))}`);
		if(at === want && STOP.test(id) && !/暂停|Pause/.test((await panel()).buttons.find((b)=>b.id === at).label)){ return; }
		await tapHere(at);
		if(at === want){ return; }
		path.push(at);
		must((await read()).panel, `去 ${id} 的路上点了 ${at},菜单收了`);
	}
	throw new Error(`绕了八步还没到 ${id}:${path}`);
};
// 捏住面板的拖杆(时间带)或信息卡的高度曲线,从 from 拖到 to(0–1),松手。mid:还捏着时看一眼
const slideTo = async (id, from, to, { card = false, mid = null } = {})=>{
	if(!card){ await openPanel(); }
	const aim = async (f)=>{
		const pt = await ev(([id, f, card])=>window.__horosaXRProbe[card ? 'cardPoint' : 'panelPoint'](id, f), [id, f, card]);
		must(pt, `找不到能拖的 ${id}`);
		await ev((pt)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at: pt }), pt);
		await frames(2);
	};
	await aim(from);
	await frames(3);
	await ev(()=>window.__sim.pinch('right', 1));
	await frames(3);
	for(let i = 1; i <= 8; i += 1){ await aim(from + (to - from) * i / 8); }
	const seen = mid ? await mid() : null;
	await ev(()=>window.__sim.pinch('right', 0));
	await frames(12);
	return seen;
};
// 某一颗离正前方(人正对的水平方向)多少度
const offAhead = async (key)=>{
	const d = await ev((k)=>window.__horosaXRProbe.dirOf(k), key);
	return d ? Math.abs(Math.atan2(d.x, -d.z)) * 180 / Math.PI : null;
};
const faced = async (key)=>{
	await page.waitForFunction(()=>!window.__horosaXRProbe.face(), null, { timeout: 30000 });
	await frames(10);
	const off = await offAhead(key);
	must(off !== null && off < 1.5, `${key} 没转到正前方:差 ${off}°`);
	return +off.toFixed(2);
};

// 太阳系模型:着色器编好才现身
const drawn = ()=>page.waitForFunction(()=>(window.__horosaXRProbe.orrery() || {}).drawn, null, { timeout: 8000 });
const swipe = async (which, times = 1)=>{ for(let i = 0; i < times; i += 1){ await ev((g)=>window.__sim.gesture('right', g, 1), which); await frames(2); await ev((g)=>window.__sim.gesture('right', g, 0), which); await frames(4); } if(/left|right/.test(which)){ await still(4000 * times); } };
// 逐帧记下眼前有多黑、朝着哪边:act 之后记到转完为止
const watchTurn = async (act)=>{
	await ev(()=>{ const P = window.__horosaXRProbe, log = []; window.__turn = { log, on: true }; const tick = ()=>{ if(!window.__turn.on){ return; } const q = P.read().q; log.push({ t: performance.now(), dark: P.dark(), q: [q.x, q.y, q.z, q.w] }); requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
	await act();
	await page.waitForFunction(()=>window.__horosaXRProbe.face() === null, null, { timeout: 15000 });
	await page.waitForTimeout(900);
	return ev(()=>{
		window.__turn.on = false;
		const { log } = window.__turn, deg = (a, b)=>2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]))) * 180 / Math.PI;
		let most = 0, shown = 0, dips = 0, was = false;
		for(let i = 1; i < log.length; i += 1){ const d = deg(log[i - 1].q, log[i].q); most = Math.max(most, d); if(d > 5 && log[i].dark < 0.95){ shown = Math.max(shown, d); } const black = log[i].dark > 0.95; if(black && !was){ dips += 1; } was = black; }
		const dark = log.filter((x)=>x.dark > 0.01);
		return { turned: +deg(log[0].q, log[log.length - 1].q).toFixed(1), biggestStep: +most.toFixed(1), stepWhileSeeing: +shown.toFixed(1), dips, darkMs: dark.length ? Math.round(dark[dark.length - 1].t - dark[0].t) : 0, endDark: log[log.length - 1].dark };
	});
};
// 「命盘」页:一格一格真的捏着敲
const tapAll = async (ids)=>{ for(const id of ids){ await panelTap(id); } };
const digits = (t)=>tapAll(Array.from(t).map((c)=>`chart:n:${c}`));
const typed = (t)=>tapAll(Array.from(t).map((c)=>`chart:k:${c === ' ' ? 'space' : c}`));
const has = async (id)=>(await panel()).buttons.some((b)=>b.id === id);
const waitButton = async (re, ms = 20000)=>{ const t0 = Date.now(); for(;;){ const b = (await panel()).buttons.find((x)=>re.test(x.id)); if(b){ return b; } if(Date.now() - t0 > ms){ throw new Error(`等不到按钮 ${re}`); } await page.waitForTimeout(200); } };
const HAN = /[㐀-鿿]/;

// 要转很多的,画面暗一下再转到;看法、年代、模型、描宿、带看互相换着开
async function turns(){
	await check('找星要转一大圈:画面暗一下、暗着的时候一步转到,亮回来它就在正前方;转得少的平着转', async ()=>{
		await panelTap('tab:find');
		await panelTap('findcat:bodies');
		const up = (await panel()).buttons.filter((b)=>/^find:body:/.test(b.id) && !b.dim);
		must(up.length, '此刻没有一颗在天上');
		const id = up[0].id, key = `b:${id.slice(10)}`;
		await panelTap(id);
		await faced(key);
		await swipe('swipe-right', 4);
		const off = await offAhead(key);
		must(off > 100, `转开了却只差 ${off}°`);
		const big = await watchTurn(()=>panelTap(id));
		await faced(key);
		must(big.dips === 1 && big.stepWhileSeeing < 5, `暗下去 ${big.dips} 回,看得见时一步转了 ${big.stepWhileSeeing}°`);
		must(big.turned > 100 && big.endDark === 0 && big.darkMs < 1500, JSON.stringify(big));
		// 找一颗差得不多的:不暗
		let small = null;
		for(const b of up.slice(1)){ const d = await offAhead(`b:${b.id.slice(10)}`); if(d !== null && d > 4 && d < 25){ small = b.id; break; } }
		const calm = small ? await watchTurn(()=>panelTap(small)) : null;
		if(calm){ await faced(`b:${small.slice(10)}`); must(calm.dips === 0 && calm.biggestStep < 5, `只差一点也暗了:${JSON.stringify(calm)}`); }
		await rest();
		return { big, calm };
	});
	await check('转到一半系统菜单盖上来:不黑着;收掉以后接着转到', async ()=>{
		await swipe('swipe-right', 4);
		await panelTap('tab:find');
		const id = (await panel()).buttons.find((b)=>/^find:body:/.test(b.id) && !b.dim).id;
		const pt = await ev((id)=>window.__horosaXRProbe.panelPoint(id), id);
		await ev((pt)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at: pt }), pt);
		await frames(4);
		await ev(()=>window.__sim.pinch('right', 1)); await frames(3);
		await ev(()=>window.__sim.pinch('right', 0)); await frames(6);
		await ev(()=>window.__xrdevice.updateVisibilityState('visible-blurred'));
		await page.waitForTimeout(1200);
		const during = await ev(()=>window.__horosaXRProbe.dark());
		await ev(()=>window.__xrdevice.updateVisibilityState('visible'));
		await faced(`b:${id.slice(10)}`);
		await page.waitForTimeout(600);      // 转到以后还要四分之一秒亮回来
		const after = await ev(()=>window.__horosaXRProbe.dark());
		await rest();
		must(during < 0.05 && after < 0.05, `黑着:${during} / ${after}`);
		return { during, after };
	});
	const orrery = ()=>ev(()=>window.__horosaXRProbe.orrery()), sky = ()=>ev(()=>window.__horosaXRProbe.realSky());
	const seeing = async (id)=>{ await panelTap('tab:view'); await panelTap(`view:${id}`); await frames(60); must((await read()).view === id, `没换成 ${id}`); };
	await check('太阳系模型、别的年代与「从外面看」:从外面看时模型收着,回地面又在;在外面点开就自己落回地面', async ()=>{
		await panelTap('tab:space'); await panelTap('orrery:all'); await drawn();
		await seeing('outside');
		const out = await orrery();
		await snap('orrery-from-outside');
		must(!out.drawn && out.mode === 'all', `从外面看时:${JSON.stringify(out)}`);
		await seeing('ground'); await drawn();
		await panelTap('tab:space'); await panelTap('orrery:off');
		await seeing('outside');
		await panelTap('tab:space'); await panelTap('orrery:all'); await drawn();
		must((await read()).view === 'ground', '模型开了,人还在外面');
		await panelTap('orrery:off');
		await seeing('outside');
		await panelTap('tab:space'); await panelTap('era:50000');
		await page.waitForFunction(()=>window.__horosaXRProbe.realSky().deep.era === 50000, null, { timeout: 20000 });
		must((await read()).view === 'ground', '换了年代,人还在外面');
		await panelTap('era:0');
		await page.waitForFunction(()=>window.__horosaXRProbe.realSky().deep.era === 0, null, { timeout: 20000 });
		return { outside: out };
	});
	await check('走进星空时点「描二十八宿」「看它走的路」:天先收回来,该画的都画出来', async ()=>{
		const open = async ()=>{ await panelTap('tab:space'); await panelTap('deep:open'); await page.waitForFunction(()=>window.__horosaXRProbe.realSky().deep.s === 1, null, { timeout: 20000 }); };
		await open();
		await panelTap('tab:more');
		must(await has('local:trace'), '没有「描二十八宿」');
		await panelTap('local:trace');
		await page.waitForFunction(()=>window.__horosaXRProbe.realSky().deep.s === 0 && !!window.__horosaXRProbe.traceInfo(), null, { timeout: 20000 });
		await panelTap('close'); await frames(30); await snap('trace-from-deep');
		await ev(()=>window.__horosaXRProbe.setTrace(false));
		await panelTap('tab:find'); await panelTap('findcat:bodies'); await panelTap('find:body:Mars');
		await open();
		await panelTap('tab:find'); await panelTap('find-path');
		await page.waitForFunction(()=>window.__horosaXRProbe.realSky().deep.s === 0 && (window.__horosaXRProbe.skyPath() || {}).drawn, null, { timeout: 20000 });
		const gap = (await ev(()=>window.__horosaXRProbe.skyPath())).gap;
		await panelTap('find-path');
		must((await sky()).deep.s === 0, '没收回来');
		must(gap < 0.05, `路没穿过火星:${gap}`);
		return { gap };
	});
	await check('带着看的半路上点「命盘时刻」:停在命盘那一刻,不再被带走', async ()=>{
		await panelTap('tab:events'); await panelTap('evcat:tonight'); await panelTap('tour');
		await until((r)=>r.banner && r.selected, 30000, '第一样');
		await panelTap('tab:time'); await panelTap('time:home');
		await panelTap('close');
		await frames(20);
		const a = (await read()).jd;
		await page.waitForTimeout(12000);
		const b = (await read()).jd;
		must(Math.abs(a - b) * 86400 < 1, `又被带走了 ${(b - a) * 24} 小时`);
		must(await ev(()=>window.__horosaXRProbe.face()) === null, '还在转');
		return {};
	});
}

// 「命盘」页与「关于」:装好的应用只有头显里这一面,录生日、选地点、存取命盘都在这儿
async function chartPage(tag){
	// 画面里此刻是哪一刻(儒略日):天文馆 = 正看着的,3D 星盘 = 这一盘的
	const castJd = ()=>ev(()=>{ const P = window.__horosaXRProbe; return P.chart ? P.chart().jd : P.read().jd; });
	const shows = async (re, what)=>{ await page.waitForTimeout(300); const t = (await ev(()=>window.__horosaXRProbe.panel())); const all = JSON.stringify(t); must(re.test(all), `${what}:${all.slice(0, 500)}`); };
	await check(`${tag}:「命盘」页敲生日、敲城市名、起盘、保存、换盘、载入、删除 —— 不出沉浸`, async ()=>{
		await panelTap('tab:chart');
		for(const id of ['chart:new', 'chart:when', 'chart:place', 'chart:zone', 'chart:houses', 'chart:zodiac', 'chart:cast', 'chart:saved']){ must(await has(id), `没有 ${id}`); }
		await snap(`${tag}-chart-page`);
		await panelTap('chart:new');
		await digits('199007040905');
		await snap(`${tag}-chart-when`);
		await panelTap('chart:place');
		await typed('new york');
		await snap(`${tag}-chart-place`);
		const hit = await waitButton(/^chart:hit:40\./);
		must(/纽约|New York/.test(hit.label), `找到的是 ${hit.label}`);
		await panelTap(hit.id);
		await panelTap('chart:cast');
		await page.waitForTimeout(3500);
		await panelTap('tab:chart');
		await waitButton(/^chart:save$/);
		await panelTap('chart:save');
		await page.waitForTimeout(600);
		const kept = await ev(()=>JSON.parse(localStorage.getItem('horosa.quest.profiles.v1') || '[]'));
		const mine = kept.find((p)=>p.date === '1990-07-04');
		must(mine && mine.time === '09:05:00' && mine.zone === '-04:00' && Math.abs(mine.place.gpsLat - 40.7) < 0.2, `存的是 ${JSON.stringify(mine)}`);
		must(Math.abs(await castJd() - 2448077.0451) < 0.002, `画面没到那一刻:${await castJd()}`);
		// 先看别的一刻,再把存的那盘载回来:真的回到那一刻
		await panelTap('chart:new'); await digits('200112310000'); await panelTap('chart:back'); await panelTap('chart:cast');
		await page.waitForTimeout(2500);
		must(Math.abs(await castJd() - 2452274.7) < 1, `起的盘没到那一刻:${await castJd()}`);
		await panelTap('tab:chart');
		if(!(await has('chart:saved'))){ await panelTap('chart:back'); }
		await panelTap('chart:saved');
		await snap(`${tag}-chart-saved`);
		await panelTap(`chart:load:${mine.id}`);
		await page.waitForTimeout(2500);
		must(Math.abs(await castJd() - 2448077.0451) < 0.002, `载入存的盘,画面没换过去:${await castJd()}`);
		await panelTap('tab:chart');
		await panelTap('chart:saved');
		await panelTap(`chart:drop:${mine.id}`);
		must(await has(`chart:load:${mine.id}`), '点一下就删了');
		await panelTap(`chart:drop:${mine.id}`);
		await page.waitForTimeout(300);
		must(!(await has(`chart:load:${mine.id}`)), '点两下没删掉');
		// 它算过的结果也不留(缓存库里按生日记着);等过了排着的那一批再看
		await page.waitForTimeout(1200);
		const [mark, others] = await ev(()=>new Promise((ok)=>{ const q = indexedDB.open('horosa-cache-v1', 1); q.onupgradeneeded = ()=>q.result.createObjectStore('kv', { keyPath: 'key' }).createIndex('ts', 'ts'); q.onsuccess = ()=>{ const db = q.result, r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = ()=>{ db.close(); ok([r.result.filter((k)=>k.includes('1990/07/04')).length, r.result.length]); }; }; }));
		must(mark === 0, `删了命盘,还留着它的 ${mark} 条结果`);
		must(await ev(()=>!!window.__xrdevice.activeSession), '沉浸断了');
		await panelTap('chart:back');
		return { place: hit.label, sub: hit.sub, results: others };
	});
	await check(`${tag}:宫制换了以后挪时间不退回去;改到一半收起面板、换语言都不丢`, async ()=>{
		await panelTap('tab:chart'); await panelTap('chart:houses');
		const other = (await panel()).buttons.find((b)=>/^chart:house:\d+$/.test(b.id) && !b.active);
		await panelTap(other.id); await page.waitForTimeout(1500);
		await panelTap('tab:time');
		const step = (await panel()).buttons.find((b)=>/^time:\+(1h|ball:)/.test(b.id));
		await panelTap(step.id); await page.waitForTimeout(1500);
		await panelTap('tab:chart');
		if(!(await has(other.id))){ await panelTap('chart:houses'); }
		must((await panel()).buttons.find((b)=>b.id === other.id).active, `挪了时间,宫制退回去了(${other.label})`);
		await panelTap('chart:back');
		await panelTap('chart:when'); await digits('19');
		await panelTap('close'); await openPanel();
		await shows(/19_/, '敲到一半的年份丢了');
		await panelTap('tab:more'); await panelTap('lang:en'); await page.waitForTimeout(1200);
		await panelTap('tab:chart'); await panelTap('chart:when');
		const left = (await panel()).buttons.filter((b)=>HAN.test(`${b.label}${b.sub}`)).map((b)=>b.label);
		await snap(`${tag}-chart-when-en`);
		await panelTap('chart:back');
		const page1 = (await panel()).buttons.filter((b)=>HAN.test(`${b.label}${b.sub}`)).map((b)=>b.label);
		await snap(`${tag}-chart-page-en`);
		await panelTap('tab:more'); await panelTap(`lang:${LANG}`); await page.waitForTimeout(1200);
		await panelTap('tab:chart');
		if(await has('chart:undo')){ await panelTap('chart:undo'); }
		must(!left.length && !page1.length, `英文界面还有中文:${[...left, ...page1]}`);
		return { house: other.label };
	});
	await check(`${tag}:「关于」页翻得到头:版本、许可证、源代码地址、第三方清单;退回来「更多」页还在,首页有模块按钮`, async ()=>{
		await panelTap('tab:more');
		await panelTap('about:open');
		await snap(`${tag}-about-1`);
		const all = [(await panel()).texts.join('')];
		for(let i = 0; i < 8; i += 1){ const n = (await panel()).buttons.find((b)=>b.id === 'about:next'); if(!n || n.off){ break; } await panelTap('about:next'); all.push((await panel()).texts.join('')); }
		await snap(`${tag}-about-last`);
		await panelTap('about:back');
		must(await has('exit'), '退回来没有「退出沉浸」'); await panelTap('tab:home'); must((await panel()).buttons.some((b)=>/^module:/.test(b.id)), '首页没有模块按钮');
		const words = all.join('').replace(/\s+/g, '');
		for(const w of [RELEASE.version, 'AGPL-3.0', RELEASE.sourceUrl, RELEASE.supportEmail, 'privacy.html', 'THIRD_PARTY_NOTICES', 'Stellarium']){ must(words.includes(w), `「关于」里没有 ${w}`); }
		await panelTap('close');
		await rest();
		return { pages: all.length };
	});
}

// 面板「找星」「天象」与观测地(中英文各看一遍)
async function guide(){
	await check('写实夜空:星全在、脚下有真的地;太阳落下去才看得见星;真实大小点得开、关得掉', async ()=>{
		let st = null;
		for(let i = 0; i < 60 && !(st && st.eye > 0); i += 1){ await page.waitForTimeout(250); st = await ev(()=>(window.__horosaXRProbe.realSky ? window.__horosaXRProbe.realSky() : null)); }
		must(st && st.stars > 8000 && st.starsOn, `星没画出来:${JSON.stringify(st)}`);
		must(st.near, '脚下那片真的地没出来');
		must(st.sunAlt > 0 ? st.limit < 0 : (st.sunAlt < -18 ? st.limit > 5 : true), `太阳高 ${st.sunAlt.toFixed(1)}° 时看得见 ${st.limit.toFixed(1)} 等`);
		await panelTap('tab:show');
		await snap('panel-show');
		const size = ()=>ev(()=>window.__horosaXRProbe.bodySize('Moon'));
		await panelTap('toggle:trueSize');
		await frames(4);
		const small = await size();
		await panelTap('toggle:trueSize');
		await frames(4);
		const back = await size();
		must(Math.abs(small.drawn / small.real - 1) < 0.02 && back.drawn > back.real * 1.5, `真实大小:${JSON.stringify([small, back])}`);
		return { sunAlt: +st.sunAlt.toFixed(1), limit: +st.limit.toFixed(1), stars: st.stars, eye: +st.eye.toFixed(2) };
	});
	await check('太阳系模型:摆在面前;内圈一天一步地走,视线的落点跟着记下来;收得起来', async ()=>{
		await panelTap('tab:space');
		await panelTap('orrery:all');
		await drawn();
		await snap('orrery-all');
		const all = await ev(()=>window.__horosaXRProbe.orrery());
		must(all && all.mode === 'all' && all.drawn, `没画出来:${JSON.stringify(all)}`);
		await panelTap('orrery:inner');
		await drawn();
		await panelTap('tab:time');
		await panelTap((await panel()).buttons.find((b)=>/一天一步|Day by day/.test(b.label)).id);
		await page.waitForTimeout(4000);
		await panelTap('play:0');
		await snap('orrery-inner');
		const inner = await ev(()=>window.__horosaXRProbe.orrery());
		must(inner.mode === 'inner' && inner.trail > 8, `视线没记下来:${JSON.stringify(inner)}`);
		await panelTap('tab:space');
		await panelTap('orrery:off');
		must((await ev(()=>window.__horosaXRProbe.orrery())).mode === 'off', '收不起来');
		await panelTap('tab:time');
		await panelTap('now');
		await page.waitForTimeout(1500);
		return { trail: inner.trail };
	});
	await check('走进星空:各星退到真实的距离、天文馆的连线名牌收起;拇指前划往前飞;拨到十万年后再拨回来,收回天幕后原样', async ()=>{
		const deep = async ()=>(await ev(()=>window.__horosaXRProbe.realSky())).deep;
		const groups = ()=>ev(()=>window.__horosaXRProbe.layersOn());
		const settle = async (ok, what)=>{ for(let i = 0; i < 60; i += 1){ const d = await deep(); if(ok(d)){ return d; } await page.waitForTimeout(250); } throw new Error(`${what}:${JSON.stringify(await deep())}`); };
		const before = await groups();
		const parts = ()=>ev(()=>window.__horosaXRProbe.skyParts()), was = await parts();
		await panelTap('tab:space');
		await panelTap('deep:open');
		await settle((d)=>d.s === 1, '没散开');
		must((await groups()) === 0, '天文馆的图层没收起');
		await snap('deep-open');
		await ev(()=>window.__sim.place('right', { x: 0, y: -0.6, z: -0.8 }));
		await ev(()=>window.__sim.gesture('right', 'swipe-forward', 1));
		await frames(2);
		await ev(()=>window.__sim.gesture('right', 'swipe-forward', 0));
		const flown = await settle((d)=>d.away > 15, '没往前飞');
		await snap('deep-fly');
		await panelTap('deep:home');
		await settle((d)=>d.away < 1, '没回到太阳');
		await panelTap('era:100000');
		await settle((d)=>d.era === 100000, '年代没推过去');
		await panelTap('deep:dome');
		await settle((d)=>d.s === 0, '没收回');
		await snap('deep-era');
		await panelTap('era:0');
		await settle((d)=>d.era === 0, '年代没拨回来');
		await page.waitForTimeout(2500);      // 白天:天光一秒半里慢慢亮回来
		const after = await groups();
		must(after === before, `收回后图层 ${before} → ${after}:${JSON.stringify([was, await parts()])}`);
		return { flown: +flown.away.toFixed(1), lines: flown.lines, layers: after };
	});
	await check('找星:点一颗在天上的,天转过去、它到正前方、信息卡打开', async ()=>{
		await panelTap('tab:find');
		let p = await panel();
		must(p.buttons.filter((b)=>/^find:body:/.test(b.id)).length === 12, `天体清单头一页不是十二个:${p.buttons.map((b)=>b.label)}`);
		await snap('find-bodies');
		let up = p.buttons.find((b)=>/^find:body:/.test(b.id) && !b.dim);
		if(!up){
			await panelTap('findcat:stars');
			p = await panel();
			up = p.buttons.find((b)=>/^find:/.test(b.id) && !b.dim);
		}
		must(up, '一颗在天上的都没有');
		const q0 = (await read()).q;
		await panelTap(up.id);
		const sel = (await until((r)=>!!r.selected, 5000, '打开信息卡')).selected;
		const off = await faced(sel);
		const note = (await panel()).notes[0];
		must(/高 \d+°|\d+° up/.test(note), `说明没写在哪儿:${note}`);
		const turned = await ev(([x, y])=>window.__sim.qAngleDeg(x, y), [q0, (await read()).q]);
		return { picked: up.label, selected: sel, offDeg: off, turnedDeg: +turned.toFixed(1), note };
	});
	await check('找星:地平线下的变暗;点了说几点升起,「跳到它最高时」真到正前方', async ()=>{
		await panelTap('findcat:stars');
		const p = await panel();
		const low = p.buttons.filter((b)=>/^find:star:/.test(b.id) && b.dim);
		must(low.length, '亮星里没有一颗在地平线下');
		let used = null;
		for(const b of low){
			await panelTap(b.id);
			const now = await panel();
			if(now.buttons.some((x)=>x.id === 'find-top')){ used = { b, note: now.notes[0] }; break; }
		}
		must(used, '没有一颗给「跳到它最高时」');
		must(/约 \d\d:\d\d 升起|rises ~\d\d:\d\d/.test(used.note), `没说几点升起:${used.note}`);
		const jd0 = (await read()).jd;
		await snap('find-below');
		await panelTap('find-top');
		const after = await until((r)=>Math.abs(r.jd - jd0) > 0.01, 20000, '跳到最高时');
		const sel = (await until((r)=>!!r.selected, 20000, '打开信息卡')).selected;
		const off = await faced(sel);
		const alt = await ev((k)=>Math.asin(window.__horosaXRProbe.dirOf(k).y) * 180 / Math.PI, sel);
		must(alt > 0, `跳过去了它还在地平线下:${alt}`);
		return { star: used.b.label, note: used.note, hours: +((after.jd - jd0) * 24).toFixed(2), altDeg: +alt.toFixed(1), offDeg: off, noteAfter: (await panel()).notes[0] };
	});
	await check('行星走过的路:找到火星,画出它的路(穿过火星、写着转向日期);快放跟着天转;收起不留', async ()=>{
		await panelTap('tab:find');
		await panelTap('findcat:bodies');
		await panelTap('find:body:Mars');
		must((await panel()).buttons.some((b)=>b.id === 'find-path'), '没有「看它走的路」');
		await panelTap('find-path');
		await page.waitForFunction(()=>(window.__horosaXRProbe.skyPath() || {}).drawn, null, { timeout: 20000 });
		const st = await ev(()=>window.__horosaXRProbe.skyPath());
		const note = (await panel()).notes[0];
		must(st.gap < 0.05, `路没穿过火星,差 ${st.gap}°`);
		must(/转(逆|顺)行|· (retrograde|direct)/.test(note), `说明里没有转向日期:${note}`);
		if(!(await panel()).buttons.find((b)=>b.id === 'find:body:Mars').dim){ await faced('b:Mars'); }
		else if((await panel()).buttons.some((b)=>b.id === 'find-top')){ await panelTap('find-top'); await faced('b:Mars'); }
		await panelTap('close');
		await ev(()=>window.__horosaXRProbe.closeCard());
		await ev((d)=>window.__sim.look(d), await ev(()=>window.__horosaXRProbe.dirOf('b:Mars')));
		await rest();
		await frames(60);
		await snap('sky-path');
		await ev(()=>window.__sim.look(null));
		await panelTap('tab:time');
		await panelTap('play:3600');
		let worst = 0;
		for(let i = 0; i < 12; i += 1){ await frames(7); worst = Math.max(worst, (await ev(()=>window.__horosaXRProbe.skyPath())).gap); }
		await panelTap('play:0');
		must(worst < 0.1, `快放时路离开了火星 ${worst.toFixed(2)}°`);
		// 一天一步:星空不动、只有行星挪位(火星一直在自己那条路上)
		const oneStar = ()=>ev(()=>{ const s = window.__sim.scan({ yaw: [-90, 90], pitch: [10, 80], step: 2.5 }).hits.find((h)=>/^s:/.test(h.key)); return s ? s.key : null; });
		let star = await oneStar();
		for(let i = 0; i < 12 && !star; i += 1){ await panelTap('time:-1h'); await frames(20); star = await oneStar(); }      // 快放放到了天亮:往回退到有星的时候
		must(star, '扫不到一颗恒星');
		const spot = ()=>ev((k)=>({ star: window.__horosaXRProbe.dirOf(k), moon: window.__horosaXRProbe.dirOf('b:Moon'), jd: window.__horosaXRProbe.read().jd, t: performance.now(), gap: window.__horosaXRProbe.skyPath().gap }), star);
		const sep = (a, b)=>Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))) * 180 / Math.PI;
		await panelTap((await panel()).buttons.find((b)=>/一天一步|Day by day/.test(b.label)).id);
		await page.waitForTimeout(700);
		const a = await spot();
		let drift = 0;
		let stray = 0;
		for(let i = 0; i < 10; i += 1){ await page.waitForTimeout(300); const p = await spot(); drift = Math.max(drift, sep(a.star, p.star)); stray = Math.max(stray, p.gap); }
		const b = await spot();
		await snap('day-by-day');
		await panelTap('play:0');
		const days = b.jd - a.jd;
		must(days > 6 && Math.abs(days / 0.99726957 - Math.round(days / 0.99726957)) < 0.001, `走了 ${days.toFixed(4)} 天,不是整数个恒星日`);
		must(drift < 0.05, `星空挪了 ${drift.toFixed(3)}°`);
		must(sep(a.moon, b.moon) > 5, '月亮没动');
		must(stray < 0.1, `一天一步时火星离开了它的路 ${stray.toFixed(2)}°`);
		const byDay = { days: +days.toFixed(3), perSecond: +(days / ((b.t - a.t) / 1000)).toFixed(2), drift: +drift.toFixed(4), stray: +stray.toFixed(4) };
		await panelTap('tab:find');
		must(/收起|Hide/.test((await panel()).buttons.find((b)=>b.id === 'find-path').label), '没变成「收起它的路」');
		await panelTap('find-path');
		await frames(5);
		must(!(await ev(()=>window.__horosaXRProbe.skyPath())).drawn, '收不起来');
		return { ...st, note, playGap: +worst.toFixed(4), byDay };
	});
	let eclipse = null;
	await check('今晚看什么:天黑后值得看的几样;点一样转过去说一句;带着看一遍,一样样换', async ()=>{
		await panelTap('tab:events');
		await panelTap('evcat:tonight');
		const p = await panel();
		const list = p.buttons.filter((b)=>/^event:\d/.test(b.id));
		must(list.length >= 4, `只有 ${list.length} 样:${list.map((b)=>b.label)}`);
		await snap('tonight');
		await panelTap('event:0');
		await page.waitForFunction(()=>!window.__horosaXRProbe.face(), null, { timeout: 30000 });
		const said = (await panel()).notes.join('');
		must(said.length > 6, `没说话:${said}`);
		await panelTap('tour');
		await until((r)=>!r.panel, 3000, '带着看时收起面板');
		const first = await until((r)=>r.banner && r.selected, 30000, '第一样');
		await snap('tour-1');
		const second = await until((r)=>r.banner && r.banner !== first.banner, 30000, '第二样');
		await snap('tour-2');
		await openPanel();
		await panelTap('tour');
		return { list: list.map((b)=>`${b.label} ${b.sub}`), said, tour: [first.banner, second.banner] };
	});
	await check('天象:单子出得来、各类都有字;日月食里点一次日食,跳过去、搬到食甚处', async ()=>{
		await panelTap('tab:events');
		const waitList = async ()=>{
			for(let i = 0; i < 60; i += 1){
				const p = await panel();
				if(p.buttons.some((b)=>/^event:/.test(b.id))){ return p; }
				await page.waitForTimeout(500);
			}
			throw new Error('单子没出来');
		};
		const sample = {};
		for(const cat of ['today', 'moon', 'planets', 'terms', 'eclipse']){
			await panelTap(`evcat:${cat}`);
			const p = await waitList();
			const list = p.buttons.filter((b)=>/^event:/.test(b.id));
			must(list.every((b)=>b.label && b.sub), `${cat} 有空字的`);
			sample[cat] = `${list[0].label} ${list[0].sub}`;
			await snap(`events-${cat}`);
		}
		let hit = null;
		for(let k = 0; k < 6 && !hit; k += 1){
			hit = (await waitList()).buttons.find((b)=>/^event:/.test(b.id) && ['日全食', 'Total solar eclipse'].includes(b.label));
			if(!hit){ await panelTap('event-ahead'); await waitList(); }
		}
		must(hit, '翻了六页没有日全食');
		await panelTap(hit.id);
		await page.waitForFunction(()=>window.__horosaXRProbe.panel().buttons.some((b)=>b.id === 'event-place'), null, { timeout: 20000 });
		await panelTap('event-place');
		await faced('b:Sun');
		// 搬过去之后单子按新地方重算:点着的那一件写的是这里的食分
		await page.waitForFunction(()=>window.__horosaXRProbe.panel().buttons.some((b)=>/^event:/.test(b.id) && b.active && /(此地食分|here: mag) 1\./.test(b.sub)), null, { timeout: 20000 })
			.catch(async ()=>{ throw new Error(`单子还是原来那个地方的:${JSON.stringify((await panel()).buttons.filter((b)=>/^event:/.test(b.id)).map((b)=>[b.label, b.sub, b.active]))}`); });
		must(!(await panel()).buttons.some((b)=>b.id === 'event-place'), '已经在食甚处了还给「去那里看」');
		eclipse = hit;
		return { sample, picked: `${hit.label} ${hit.sub}` };
	});
	await check('日全食画得出来:食甚处是全食,天暗下来;拨过去半小时成偏食', async ()=>{
		must(eclipse, '上一项没点成');
		await page.waitForFunction(()=>window.__horosaXRProbe.eclipse && window.__horosaXRProbe.eclipse() && window.__horosaXRProbe.eclipse().total, null, { timeout: 20000 })
			.catch(async ()=>{ throw new Error(`不是全食:${JSON.stringify(await ev(()=>window.__horosaXRProbe.eclipse && window.__horosaXRProbe.eclipse()))}`); });
		const st = await ev(()=>window.__horosaXRProbe.eclipse());
		await panelTap('close');
		await ev(()=>window.__horosaXRProbe.closeCard());
		const d = await ev(()=>window.__horosaXRProbe.dirOf('b:Sun'));
		await ev((d)=>window.__sim.look(d), d);
		await rest();
		await frames(20);
		await snap('eclipse-total');
		await ev(()=>window.__sim.look(null));
		await panelTap('tab:time');
		// 快放:日面要一直贴着太阳;天色表最多隔一帧重画一回
		await panelTap('play:600');
		const run = await ev(()=>new Promise((res)=>{
			const s = window.__xrdevice.activeSession;
			const out = { gap: 0, frames: 0, paints: [] };
			const step = ()=>{
				const e = window.__horosaXRProbe.eclipse();
				if(e){ out.frames += 1; out.gap = Math.max(out.gap, e.gap); out.paints.push(e.paints); }
				if(out.frames >= 120 || out.frames < 0){ res({ gap: out.gap, frames: out.frames, paints: out.paints[out.paints.length - 1] - out.paints[0] }); }else{ s.requestAnimationFrame(step); }
			};
			s.requestAnimationFrame(step);
		}));
		await panelTap('play:0');
		must(run.gap < 0.02, `快放时日面离太阳 ${run.gap.toFixed(2)}°`);
		must(run.paints <= run.frames / 2 + 2, `${run.frames} 帧里天色重画了 ${run.paints} 回`);
		await panelTap('time:+10m');      // 快放已经走了二十来分钟:再加十分钟,出了全食、还在偏食里
		await page.waitForFunction(()=>window.__horosaXRProbe.eclipse() && !window.__horosaXRProbe.eclipse().total, null, { timeout: 20000 });
		await panelTap('close');
		await ev((d)=>window.__sim.look(d), await ev(()=>window.__horosaXRProbe.dirOf('b:Sun')));
		await rest();
		await snap('eclipse-partial');
		await ev(()=>window.__sim.look(null));
		return { state: st, play: run };
	});
	await check('月全食画得出来:跳过去、搬到食甚处,月亮整个进本影', async ()=>{
		await panelTap('tab:events');
		await panelTap('evcat:eclipse');
		let hit = null;
		for(let k = 0; k < 6 && !hit; k += 1){
			let p = await panel();
			for(let i = 0; i < 40 && !p.buttons.some((b)=>/^event:/.test(b.id)); i += 1){ await page.waitForTimeout(500); p = await panel(); }
			hit = p.buttons.find((b)=>/^event:/.test(b.id) && ['月全食', 'Total lunar eclipse'].includes(b.label));
			if(!hit){ await panelTap('event-ahead'); await page.waitForTimeout(800); }
		}
		must(hit, '翻了六页没有月全食');
		await panelTap(hit.id);
		await page.waitForFunction(()=>window.__horosaXRProbe.eclipse() && window.__horosaXRProbe.eclipse().kind === 'lunar' && window.__horosaXRProbe.eclipse().total, null, { timeout: 20000 })
			.catch(async ()=>{ throw new Error(`不是月全食:${JSON.stringify(await ev(()=>window.__horosaXRProbe.eclipse()))}`); });
		const st = await ev(()=>window.__horosaXRProbe.eclipse());
		if((await panel()).buttons.some((b)=>b.id === 'event-place')){ await panelTap('event-place'); await page.waitForTimeout(1500); }
		await faced('b:Moon');
		await panelTap('close');
		await ev(()=>window.__horosaXRProbe.closeCard());
		await ev((d)=>window.__sim.look(d), await ev(()=>window.__horosaXRProbe.dirOf('b:Moon')));
		await rest();
		await frames(20);
		await snap('eclipse-lunar');
		await ev(()=>window.__sim.look(null));
		return { picked: `${hit.label} ${hit.sub}`, state: st };
	});
	await check('流星雨:点一场,跳到天黑后辐射点最高时、转向辐射点,流星真的从那儿划出来', async ()=>{
		await panelTap('tab:events');
		await panelTap('evcat:meteors');
		let hit = null;
		for(let k = 0; k < 6 && !hit; k += 1){
			let p = await panel();
			for(let i = 0; i < 40 && !p.buttons.some((b)=>/^event:/.test(b.id)); i += 1){ await page.waitForTimeout(500); p = await panel(); }
			hit = p.buttons.find((b)=>/^event:/.test(b.id) && ['双子座流星雨', 'Geminids'].includes(b.label) && /每小时约|an hour/.test(b.sub));
			if(!hit){ await panelTap('event-ahead'); await page.waitForTimeout(800); }
		}
		must(hit, '翻了六页没有双子座流星雨');
		await snap('events-meteors');
		await panelTap(hit.id);
		await page.waitForFunction(()=>window.__horosaXRProbe.meteors().marked, null, { timeout: 20000 });
		await rest();
		const note = (await panel()).notes[0];
		must(/^辐射点在.+高 \d+°;画面放快 \d+ 倍$|^Radiant .+, \d+° up; shown \d+× faster$/.test(note), `说明不对:${note}`);
		await snap('meteor-note');
		await panelTap('close');
		await ev(()=>window.__sim.look({ x: 0, y: 0.8, z: -0.6 }));
		const seen = await ev(()=>new Promise((res)=>{
			const s = window.__xrdevice.activeSession;
			const t0 = performance.now();
			const out = { off: 0, live: 0 };
			const step = ()=>{
				const m = window.__horosaXRProbe.meteors();
				if(m.live){ out.live += 1; out.off = Math.max(out.off, m.off); }
				out.made = m.made;
				if(performance.now() - t0 > 20000){ res(out); }else{ s.requestAnimationFrame(step); }
			};
			s.requestAnimationFrame(step);
		}));
		must(seen.made >= 2, `二十秒只划了 ${seen.made} 颗`);
		must(seen.off < 0.3, `有一颗不是从辐射点来的,差 ${seen.off.toFixed(2)}°`);
		await page.waitForFunction(()=>window.__horosaXRProbe.meteors().live > 0, null, { timeout: 60000 });
		await frames(8);
		await snap('meteor');
		await ev(()=>window.__sim.look(null));
		return { picked: `${hit.label} ${hit.sub}`, note, ...seen, off: +seen.off.toFixed(3) };
	});
	await check('600 倍播放:一秒走十分钟左右;停得下来', async ()=>{
		await panelTap('tab:time');
		must((await panel()).buttons.some((b)=>b.id === 'play:600'), `没有 600 倍:${(await panel()).buttons.map((b)=>b.id).join(' ')}`);
		await panelTap('play:600');
		const at = ()=>ev(()=>({ jd: window.__horosaXRProbe.read().jd, t: performance.now() }));
		await page.waitForTimeout(600);
		const a = await at();
		await page.waitForTimeout(3000);
		const b = await at();
		await panelTap('play:0');
		const rate = (b.jd - a.jd) * 86400000 / (b.t - a.t);
		await page.waitForTimeout(600);
		const c = await at();
		await page.waitForTimeout(600);
		const d = await at();
		await snap('play-600');
		must(rate > 480 && rate < 720, `实际 ${rate.toFixed(0)} 倍`);
		must(Math.abs(d.jd - c.jd) < 1e-6, '停不下来');
		return { rate: Math.round(rate) };
	});
	await check('观测地:北极、赤道、南北对换、回命盘地点;北极星在北极差不多在头顶', async ()=>{
		await panelTap('tab:view');
		await snap('places');
		await panelTap('place:np');
		await page.waitForTimeout(3000);
		must((await panel()).buttons.find((b)=>b.id === 'place:np').active, '北极没亮');
		await panelTap('tab:find');
		await panelTap('findcat:stars');
		const pol = (await panel()).buttons.find((b)=>/北极星|Polaris/.test(b.label));
		must(pol, '没有北极星');
		await panelTap(pol.id);
		const note = (await panel()).notes[0];
		const alt = Number((note.match(/(\d+)°/) || [])[1]);
		must(alt >= 88, `在北极看北极星高 ${alt}°:${note}`);
		await panelTap('tab:view');
		await panelTap('place:home');
		await page.waitForTimeout(2000);
		must((await panel()).buttons.find((b)=>b.id === 'place:home').active, '没回到命盘地点');
		return { note };
	});
	await check('英文:找星、天象两页全是英文', async ()=>{
		await panelTap('tab:more');
		await panelTap('lang:en');
		await page.waitForTimeout(1500);
		const out = {};
		for(const tab of ['home', 'time', 'find', 'events', 'view', 'chart', 'space', 'looks', 'show', 'marks', 'circles', 'text', 'more']){
			await panelTap(`tab:${tab}`);
			await page.waitForTimeout(1500);
			const p = await panel();
			const cn = p.buttons.filter((b)=>!/^lang:/.test(b.id) && /[㐀-鿿]/.test(`${b.label}${b.sub}`)).concat(p.notes.filter((n)=>/[㐀-鿿]/.test(n)));
			must(!cn.length, `${tab} 页还有中文:${JSON.stringify(cn).slice(0, 200)}`);
			out[tab] = p.buttons.length;
			await snap(`en-${tab}`);
		}
		// 信息卡:日月行星与亮星各开一张,逐行没有中文
		await panelTap('tab:find');
		for(const cat of ['bodies', 'stars', 'east']){
			await panelTap(`findcat:${cat}`);
			const first = (await panel()).buttons.find((b)=>/^find:/.test(b.id) && !b.dim);
			if(!first){ continue; }
			await panelTap(first.id);
			await page.waitForTimeout(500);
			const c = await ev(()=>window.__horosaXRProbe.card());
			const left = [c.title, ...c.rows].filter((t)=>/[㐀-鿿]/.test(t));
			must(c.rows.length > 5, `${first.label} 的信息卡只有 ${c.rows.length} 行`);
			must(!left.length, `${first.label} 的信息卡还有中文:${left.join(' | ').slice(0, 300)}`);
			out[`card-${cat}`] = c.title;
			await snap(`en-card-${cat}`);
		}
		await panelTap('tab:more');
		await panelTap(`lang:${LANG}`);
		await page.waitForTimeout(1500);
		await panelTap('close');
		await rest();
		return out;
	});
}

async function planetarium(){
	await enter('天文馆');
	await snap('planetarium-entered');
	await check('天文馆:进沉浸、手势追踪、探针读得到', async ()=>{
		const r = await read();
		must(r.view === 'ground', `不是站在地面:${r.view}`);
		must(r.hands, '没认成空手(手势追踪)');
		return { view: r.view, hintPage: r.hintPage };
	});
	await common('planetarium');
	await check('天文馆:开着一颗星的信息卡再指向另一颗,名牌写两颗相距几度(与实际角距对得上)', async ()=>{
		const { star, sc } = await selectStar();
		const deg = (a, b)=>Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))) * 180 / Math.PI;
		const others = sc.hits.filter((h)=>h.key !== star.key && h.dir && deg(h.dir, star.dir) > 12 && deg(h.dir, star.dir) < 60);
		for(const other of others.slice(0, 6)){
			const at = await ev((key)=>window.__horosaXRProbe.posOf(key), other.key);
			await ev(([d, at])=>window.__sim.place('right', d, at ? { at } : {}), [other.dir, at]);
			await frames(8);
			const tag = await ev(()=>window.__horosaXRProbe.tag());
			const r = await read();
			if(r.hover !== other.key){ continue; }   // 被信息卡挡住的换一颗
			const m = JSON.stringify(tag).match(LANG === 'en' ? /([\d.]+)° from / : /距[^"]*?([\d.]+)°/);
			must(m, `名牌上没写相距几度:${JSON.stringify(tag)}`);
			must(!/^b:bsc5-/.test(other.key) || !/^HR \d/.test(tag.title), `亮星的名牌写的是星表编号:${tag.title}`);
			const real = await ev(([a, b])=>{ const p = window.__horosaXRProbe.dirOf(a); const q = window.__horosaXRProbe.dirOf(b); return Math.acos(p.x * q.x + p.y * q.y + p.z * q.z) * 180 / Math.PI; }, [star.key, other.key]);
			must(Math.abs(Number(m[1]) - real) < 0.6, `写的 ${m[1]}°,实际 ${real.toFixed(1)}°`);
			await snap('planetarium-apart');
			await ev(()=>window.__horosaXRProbe.closeCard());
			await rest();
			return { from: star.key, to: other.key, tag: m[0], real: +real.toFixed(2) };
		}
		throw new Error(`附近 ${others.length} 颗都指不中`);
	});

	// 太阳 / 月亮:找在地平线上的那个
	const sc = await ev(()=>window.__sim.scan({ yaw: [-180, 180], pitch: [2, 88], step: 2.5 }));
	const sun = sc.hits.find((h)=>h.key === 'b:Sun');
	const moon = sc.hits.find((h)=>h.key === 'b:Moon');
	const body = sun || moon;
	if(!body){
		report.skipped.push('太阳、月亮此刻都在地平线下:拖太阳 / 月亮两项没跑');
	}else{
		const name = body === sun ? '太阳' : '月亮';
		await check(`天文馆:捏住${name}停一下再拖,改时刻 / 日期,松手落定`, async ()=>{
			const a = await read();
			const k = await soundMark();
			await ev((d)=>window.__sim.place('right', d), body.dir);
			await frames(6);
			await ev(()=>window.__sim.pinch('right', 1));
			const g = await until((r)=>r.clock && r.clock.grabbed, 3000, '抓住');
			const s = await soundsSince(k);
			must(s.includes('tick'), `抓住时没响 tick:${s}`);
			must(/抓住|^Holding /.test(g.banner), `提示板没说抓住:${g.banner}`);
			await snap('planetarium-grabbed');
			const dir0 = await ev((key)=>window.__horosaXRProbe.dirOf(key), body.key);
			// 太阳沿它一天走的路(左右)拖;月亮沿黄道拖:朝黄道上另一颗隔得够远的行星那边
			const swing = Math.min(80, 25 / Math.max(0.05, Math.hypot(dir0.x, dir0.z)));   // 越靠近头顶,同样的方位角在天上越短
			const along = body === sun ? null : await ev((d0)=>{
				const apart = (a, b)=>Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))) * 180 / Math.PI;
				return ['Jupiter', 'Saturn', 'Mars', 'Venus', 'Neptune'].map((id)=>window.__horosaXRProbe.dirOf(`b:${id}`)).find((d)=>d && apart(d, d0) > 32 && apart(d, d0) < 150) || null;
			}, dir0);
			const step = (k)=>{
				if(!along){ return null; }
				const c = dir0.x * along.x + dir0.y * along.y + dir0.z * along.z;
				const th = Math.acos(c);
				const a = 30 * Math.PI / 180 * k;
				const [p, q] = [Math.sin(th - a) / Math.sin(th), Math.sin(a) / Math.sin(th)];
				return { x: dir0.x * p + along.x * q, y: dir0.y * p + along.y * q, z: dir0.z * p + along.z * q };
			};
			for(let i = 1; i <= 20; i += 1){
				await ev(([d, k, at])=>window.__sim.place('right', at || window.__sim.yawDir(d, -k)), [dir0, swing * i / 20, step(i / 20)]);
				await frames(1);
			}
			const live = await until((r)=>r.clock && r.clock.live && r.clock.amount, 3000, '拖动生效');
			await frames(6);
			const mid = await read();
			await snap('planetarium-dragging');
			await ev(()=>window.__sim.pinch('right', 0));
			const done = await until((r)=>!r.clock, 3000, '松手');
			await frames(30);
			const end = await read();
			const turned = await ev(([x, y])=>window.__sim.qAngleDeg(x, y), [a.q, end.q]);
			must(turned < 0.01, `拖太阳时天转了 ${turned.toFixed(3)}°`);
			const dh = (end.jd - a.jd) * 24;
			must(Math.abs(dh) > 0.4, `时刻没变:${a.jd} → ${end.jd}`);
			return { amount: live.clock.amount, banner: mid.banner, hoursChanged: +dh.toFixed(2), done: !done.clock };
		});

		await check(`天文馆:捏住${name}直接往怀里拉(不停),是摘不是拖`, async ()=>{
			const dir = await ev((key)=>window.__horosaXRProbe.dirOf(key), body.key);
			const a = await read();
			// 转过头去看着它再捏:头不转、右手横过身子去够左边的,掌心就对着脸了(那是系统菜单的手势,应用不接)
			await ev((d)=>{ window.__sim.look({ x: d.x, y: 0, z: d.z }); window.__sim.place('right', d, { faced: true }); }, dir);
			await frames(4);
			await ev(()=>window.__sim.pinch('right', 1));
			await frames(2);
			for(let i = 1; i <= 8; i += 1){
				await ev(([d, k])=>window.__sim.place('right', d, { pull: 0.16 * k, side: 0.04 * k, faced: true }), [dir, i / 8]);
				await frames(1);
			}
			const got = await until((r)=>!!r.held, 3000, '摘下');
			must(got.held === body.key, `摘下的是 ${got.held}`);
			must(!got.clock || !got.clock.live, '成了拖动');
			await ev(()=>window.__sim.pinch('right', 0));
			await tossBack(dir, 0.04);
			// 先捏住停一会儿(「抓住」了太阳),再慢慢拉:拉够了仍是摘
			await rest();
			await ev((d)=>window.__sim.place('right', d, { faced: true }), dir);
			await frames(4);
			await ev(()=>window.__sim.pinch('right', 1));
			let grabbedFirst = false;
			await frames(28);
			for(let i = 1; i <= 36; i += 1){
				await ev(([d, k])=>window.__sim.place('right', d, { pull: 0.16 * k, side: 0.04 * k, faced: true }), [dir, i / 36]);
				await frames(1);
				const r = await read();
				grabbedFirst = grabbedFirst || !!(r.clock && r.clock.grabbed);
			}
			must(grabbedFirst, '慢拉没先「抓住」:这一项没测到「抓住后再拉仍是摘」');
			const slow = await until((r)=>!!r.held, 3000, '慢拉摘下');
			must(slow.held === body.key, `慢拉摘下的是 ${slow.held}`);
			await ev(()=>window.__sim.pinch('right', 0));
			await tossBack(dir, 0.04);
			const end = await read();
			must(Math.abs(end.jd - a.jd) * 24 < 0.02, `时刻被改了:${(end.jd - a.jd) * 24} 小时`);
			await rest();
			return { held: got.held, slowPullGrabbedFirst: grabbedFirst, slowHeld: slow.held };
		}).finally(()=>ev(()=>window.__sim.look(null)));
	}

	await check('天文馆:描二十八宿,描完一宿', async ()=>{
		await ev(()=>window.__horosaXRProbe.closeCard());   // 开着的信息卡会挡住一部分星
		await ev(()=>window.__horosaXRProbe.setTrace(true));
		await frames(10);
		let info = await ev(()=>window.__horosaXRProbe.traceInfo());
		must(info && info.lines.length, `没挑出要描的宿:${JSON.stringify(info)}`);
		const low = Math.min(...info.dirs.map((d)=>(d ? d.alt : -90)));
		must((await read()).view === 'ground', '描宿这一项要站在地面');
		must(low > 2, `挑的宿(${info.name})有星离地平线不到 2°(最低 ${low.toFixed(1)}°):点不中或描着描着就沉下去`);
		const name = info.name;
		const k = await soundMark();
		await snap('planetarium-trace-start');
		for(let round = 0; round < 4 && info && info.name === name && info.drawn.length < info.lines.length; round += 1){
			for(let li = 0; li < info.lines.length; li += 1){
				if(info.drawn.includes(li)){ continue; }
				const [ia, ib] = info.lines[li];
				const A = info.dirs[ia];
				const B = info.dirs[ib];
				if(!A || !B){ continue; }
				await ev((d)=>window.__sim.place('right', d), A);
				await frames(3);
				await ev(()=>window.__sim.pinch('right', 1));
				await frames(3);
				for(let i = 1; i <= 8; i += 1){
					await ev(([a, b, k])=>window.__sim.place('right', window.__sim.lerpDir(a, b, k)), [A, B, i / 8]);
					await frames(1);
				}
				await frames(3);
				await ev(()=>window.__sim.pinch('right', 0));
				await frames(3);
				info = await ev(()=>window.__horosaXRProbe.traceInfo());
				if(!info || info.name !== name){ break; }
			}
		}
		const r = await read();
		const s = await soundsSince(k);
		const sep = (a, b)=>(a && b ? +(Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))) * 180 / Math.PI).toFixed(2) : null);
		must(r.trace.done >= 1 || r.trace.celebrate > 0, `没描完:${JSON.stringify(info && { drawn: info.drawn, lines: info.lines, alt: info.dirs.map((d)=>d && +d.alt.toFixed(1)), len: info.lines.map(([x, y])=>sep(info.dirs[x], info.dirs[y])) })}`);
		must(s.some((x)=>x.startsWith('note:')), `没响钟音:${s}`);
		await frames(10);
		await snap('planetarium-trace-done');
		await ev(()=>window.__horosaXRProbe.setTrace(false));
		await rest();
		return { mansion: name, notes: s.filter((x)=>x.startsWith('note:')).length };
	});
	await check('系统菜单盖上来:画面照画,手与射线藏起来,正播着的停住;收掉以后手回来、接着播', async ()=>{
		await panelTap('tab:time');
		await panelTap('play:3600');
		await panelTap('close');
		await ev(()=>window.__sim.place('right', { x: 0.2, y: 0.5, z: -1 }));
		await frames(30);
		const seen = ()=>ev(()=>{ const g = window.__horosaXRProbe.gloves(); return { hands: !!g && Object.values(g).some((x)=>x.on), rays: window.__horosaXRProbe.raysOn() }; });
		const jd = async ()=>(await read()).jd;
		const a0 = await jd();
		await frames(40);
		const a1 = await jd();
		must(a1 > a0, '没在播');
		const before = await seen();
		must(before.hands, '手本来就没画');
		await ev(()=>window.__xrdevice.updateVisibilityState('visible-blurred'));
		await frames(8);
		const during = await seen();
		const b0 = await jd();
		await frames(60);      // 等得到这么多帧 = 画面没停
		const b1 = await jd();
		await snap('planetarium-blurred');
		await ev(()=>window.__xrdevice.updateVisibilityState('visible'));
		await frames(20);
		const c0 = await jd();
		await frames(40);
		const c1 = await jd();
		const after = await seen();
		await panelTap('tab:time');
		await panelTap('play:0');
		await panelTap('close');
		await rest();
		must(!during.hands && !during.rays, `菜单盖着时还看得见:${JSON.stringify(during)}`);
		must(b1 === b0, `菜单盖着时天还在走:${(b1 - b0) * 86400} 秒`);
		must(after.hands && c1 > c0, `收掉以后没恢复:${JSON.stringify({ after, moved: c1 - c0 })}`);
		must((c0 - b1) * 86400 < 3600 * 3, `收掉以后跳了一大截:${(c0 - b1) * 24} 小时`);
		return { before, during, after };
	});
	// 放在最后:换过之后这次打开都不再换回来
	await check('帧率撑不住时换成简洁的天空:画面不黑、面板照常、播放照走;看着房间时不换', async ()=>{
		const was = await ev(()=>window.__horosaXRProbe.realSky());
		must(was, '写实夜空没装上');
		const eased = await ev(()=>window.__horosaXRProbe.easeSky());
		if(process.env.XR_SIM_ROOM){
			must(!eased, '看着房间时不该换');
			return { eased };
		}
		must(eased, '没换');
		await frames(30);
		must(await ev(()=>window.__horosaXRProbe.realSky() === null), '还是写实的那一套');
		await snap('plain-sky');
		// 白天星收起来;关掉大气层就四面都有
		const stars = ()=>ev(()=>(window.__horosaXRProbe.skyParts().stars ? window.__horosaXRProbe.starsDrawn() : 0));
		if(was.sunAlt > 5){ must((await stars()) < 20, `白天的蓝天上还画着 ${await stars()} 颗星`); }
		await panelTap('tab:show');
		const moon = ()=>ev(()=>window.__horosaXRProbe.bodySize('Moon'));
		await panelTap('toggle:trueSize');
		await frames(4);
		const small = await moon();
		await panelTap('toggle:trueSize');
		await frames(4);
		const large = await moon();
		must(Math.abs(small.drawn / small.real - 1) < 0.02 && large.drawn > large.real * 1.5, `换过之后「真实大小」点了没用:${JSON.stringify([small, large])}`);
		await panelTap('toggle:atmosphere');
		await panelTap('close');
		await frames(20);
		for(const [name, d] of [['东', { x: 1, y: 0.4, z: 0 }], ['西', { x: -1, y: 0.4, z: 0 }], ['南', { x: 0, y: 0.4, z: 1 }], ['北', { x: 0, y: 0.4, z: -1 }]]){
			await ev((v)=>window.__sim.look(v), d);
			await frames(6);
			const drawn = await stars();
			must(drawn > 100, `换过之后朝${name}看只有 ${drawn} 颗星`);
		}
		await ev(()=>window.__sim.look(null));
		await frames(6);
		await panelTap('tab:show');
		await panelTap('toggle:atmosphere');
		await panelTap('close');
		must(await ev(()=>window.__horosaXRProbe.skyParts().ground), '换过之后地面没了');
		const r = await read();
		must(r && r.view === 'ground' && r.jd > 0, `读数没了:${JSON.stringify(r).slice(0, 200)}`);
		await panelTap('tab:time');
		await panelTap('play:600');
		await frames(60);
		await panelTap('play:0');
		await snap('plain-panel');
		await panelTap('close');
		return { eased, starsOn: was.starsOn, limit: +was.limit.toFixed(1) };
	});
	await leave();
}

// 「显示」底下几小页里的开关(编号合 re)逐个点一遍:都得翻过来;再点一遍:都得回到原样。at least = 至少该有几个
async function flipAll(re, least, shot){
	const lit = (b)=>!!(b.on || b.active);
	await panelTap('tab:look');
	const shownTabs = (await panel()).buttons.map((b)=>b.id), tabs = ['show', 'marks', 'circles', 'text'].filter((t)=>shownTabs.includes(`tab:${t}`));
	const all = async ()=>{ const out = {}; for(const t of tabs){ await panelTap(`tab:${t}`); (await panel()).buttons.filter((b)=>re.test(b.id)).forEach((b)=>{ out[b.id] = { tab: t, on: lit(b), label: b.label }; }); } return out; };
	const was = await all(), ids = Object.keys(was), stuck = [];
	must(ids.length >= least, `只有 ${ids.length} 个:${ids}`);
	for(const t of tabs){
		await panelTap(`tab:${t}`);
		const mine = ids.filter((id)=>was[id].tab === t);
		for(const id of mine){ await panelTap(id); }
		const now = (await panel()).buttons;
		mine.forEach((id)=>{ const b = now.find((x)=>x.id === id); if(!b || lit(b) === was[id].on){ stuck.push(id); } });
		await frames(20);
		await snap(`${shot}-${t}`);
		for(const id of mine){ await panelTap(id); }
	}
	must(!stuck.length, `点了没反应:${stuck}`);
	const after = await all(), left = ids.filter((id)=>!after[id] || after[id].on !== was[id].on);
	must(!left.length, `点两下没回到原样:${left}`);
	return { toggles: ids.length };
}

// 新天文馆照搬过来的那些:图层、预设、星等、播放档、从外面看、放大看行星圆面(桌面版有的,头显里一样不少)
const parts = ()=>ev(()=>({ ...window.__horosaXRProbe.skyParts(), drawn: window.__horosaXRProbe.starsDrawn() }));
async function skyRun(){
	await enter('天文馆');
	await check('图层:桌面版的每一个开关面板上都有,逐个点一遍都真的翻过来、再翻回去,画面不报错', ()=>flipAll(/^toggle:/, 45, 'layers'));
	await check('预设六套:各点一次,画面跟着换;「只看星」一条线一个星座名都没有', async ()=>{
		const out = {};
		for(const id of ['night', 'west', 'east', 'chart', 'plain', 'astro']){
			await panelTap(`preset:${id}`);
			await panelTap('close');
			await frames(90);
			out[id] = await parts();
			await snap(`preset-${id}`);
		}
		must(out.plain.lines === 0, `「只看星」还有 ${out.plain.lines} 批线`);
		['west', 'east', 'chart', 'astro'].forEach((k)=>must(out[k].names > 20 && out[k].lines > 0, `${k}:${JSON.stringify(out[k])}`));
		return Object.fromEntries(Object.entries(out).map(([k, v])=>[k, `${v.lines} 线 ${v.names} 名`]));
	});
	await check('星等:二等只剩最亮的几十颗,八等多得多', async ()=>{
		await panelTap('tab:looks');
		const count = async (v)=>{ await panelTap(`mag:${v}`); await frames(40); return (await parts()).drawn; };
		const few = await count(2), many = await count(8), usual = await count(6);
		must(few > 5 && few < 120 && usual > few * 10 && many > usual, `二等 ${few} 颗、六等 ${usual} 颗、八等 ${many} 颗`);
		return { few, usual, many };
	});
	await check('播放:一秒一天、一秒一年走得对;倒退真的往回走;停得下来', async ()=>{
		const rate = async (id, ms = 2000)=>{
			await panelTap('tab:time');
			await panelTap(id);
			const at = ()=>ev(()=>({ jd: window.__horosaXRProbe.read().jd, t: performance.now() }));
			await page.waitForTimeout(1500);
			const a = await at();
			await page.waitForTimeout(ms);
			const b = await at();
			return (b.jd - a.jd) / ((b.t - a.t) / 1000);
		};
		// 一天一秒以上一次跨整天:量久一点,多一步少一步都算对
		const day = await rate('play:86400', 5000);
		await snap('play-day');
		await panelTap('play:back');
		const back = await rate('tab:time', 5000);
		const year = await rate('play:31536000');
		await panelTap('play:0');
		await panelTap('play:back');
		await panelTap('now');
		must(Math.abs(day - 1) < 0.25, `一秒一天实际 ${day.toFixed(2)} 天`);
		must(Math.abs(back + 1) < 0.25, `倒退实际 ${back.toFixed(2)} 天`);
		must(Math.abs(Math.abs(year) - 365) < 40, `一秒一年实际 ${year.toFixed(0)} 天`);
		await page.waitForTimeout(500);
		const x = (await read()).jd;
		await page.waitForTimeout(600);
		must(Math.abs((await read()).jd - x) < 1e-4, '停不下来');
		return { day: +day.toFixed(3), back: +back.toFixed(3), year: +year.toFixed(0) };
	});
	await check('一秒一周:星空纹丝不动、天一直黑着(不许昼夜狂闪),名字还在;停下来天光回来', async ()=>{
		await openPanel();
		await panelTap('tab:time');
		await panelTap('play:604800');
		await page.waitForTimeout(1500);
		const run = await ev(async ()=>{
			const P = window.__horosaXRProbe, out = [];
			for(let i = 0; i < 120; i += 1){ const s = P.sky(); out.push([s.jd, s.lst, s.air, s.names]); await window.__sim.frames(1); }
			return out;
		});
		await snap('play-week');
		await panelTap('play:0');
		await page.waitForTimeout(900);
		const lst = run.map((x)=>((x[1] - run[0][1]) % 360 + 540) % 360 - 180), days = run[run.length - 1][0] - run[0][0];
		must(Math.max(...lst.map(Math.abs)) < 0.5, `星空转了 ${Math.max(...lst.map(Math.abs)).toFixed(1)} 度`);
		must(Math.max(...run.map((x)=>x[2])) < 0.02, `天光亮了 ${Math.max(...run.map((x)=>x[2]))}`);
		must(days > 5, `两秒只走了 ${days.toFixed(1)} 天`);
		must(run.every((x)=>x[3] > 5), '名字没了');
		await panelTap('now');
		return { days: +days.toFixed(1), names: run[0][3] };
	});
	await check('从外面看:天变成面前一颗球,名字只在朝着人的这一面;指得中星;回到地面', async ()=>{
		await panelTap('tab:view');
		await panelTap('view:outside');
		await panelTap('close');
		await until((r)=>r.view === 'outside', 4000, '换到外面');
		await frames(120);
		const p = await parts();
		await snap('outside');
		const sc = await ev(()=>window.__sim.scan({ yaw: [-22, 22], pitch: [-30, 14], step: 1.5 }));
		must(p.names > 10 && p.names < 90, `球上 ${p.names} 个名字`);
		must(!p.ground && !p.dome, '地面 / 天幕还画着');
		must(sc.hits.length > 5, `球上只指得中 ${sc.hits.length} 样`);
		// 挑最靠近人的一颗:贴着球边、背面的,从手那里瞄过去不一定还是它
		const near = await ev((ks)=>ks.map((k)=>({ k, z: (window.__horosaXRProbe.posOf(k) || { z: -9 }).z })).sort((a, b)=>b.z - a.z)[0].k, sc.hits.filter((h)=>h.dir && /^(s|b):/.test(h.key)).map((h)=>h.key));
		const hit = sc.hits.find((h)=>h.key === near);
		await click(hit.dir, await ev((k)=>window.__horosaXRProbe.posOf(k), hit.key));
		must((await read()).selected === hit.key, `点 ${hit.key} 选中的是 ${(await read()).selected}`);
		await snap('outside-card');
		await ev(()=>window.__horosaXRProbe.closeCard());
		await panelTap('tab:view');
		await panelTap('view:ground');
		await panelTap('close');
		await until((r)=>r.view === 'ground', 4000, '回到地面');
		return { names: p.names, pickable: sc.hits.length };
	});
	await check('量角:点两颗星,画出连线、写出度数,与实际角距对得上;资料卡翻得到后面几面', async ()=>{
		const sc = await ev(()=>window.__sim.scan({ yaw: [-60, 60], pitch: [12, 60], step: 3 }));
		const two = sc.hits.filter((h)=>h.dir && /^s:/.test(h.key)).slice(0, 40);
		must(two.length > 1, '扫不到两颗星');
		const a = two[0], b = two.reduce((m, h)=>{ const d = (x)=>x.dir.x * a.dir.x + x.dir.y * a.dir.y + x.dir.z * a.dir.z; return d(h) < d(m) ? h : m; }, two[1]);
		await panelTap('tab:more');
		await panelTap('local:measure');
		await panelTap('close');
		for(const h of [a, b]){ await click(h.dir, await ev((k)=>window.__horosaXRProbe.posOf(k), h.key)); }
		const m = (await read()).measure, real = Math.acos(a.dir.x * b.dir.x + a.dir.y * b.dir.y + a.dir.z * b.dir.z) * 180 / Math.PI;
		await snap('measure');
		must(m && Math.abs(m.deg - real) < 1.2, `量出来 ${JSON.stringify(m)},实际约 ${real.toFixed(1)}°`);
		await panelTap('tab:more');
		await panelTap('local:measure');
		await panelTap('close');
		await click(a.dir, await ev((k)=>window.__horosaXRProbe.posOf(k), a.key));
		const first = await ev(()=>window.__horosaXRProbe.card());
		let more = first.list.ids.find((id)=>/more$/.test(id));
		while(!more && (await ev(()=>window.__horosaXRProbe.card())).buttons.includes('card:page:next')){ await cardTap('card:page:next'); more = (await ev(()=>window.__horosaXRProbe.card())).list.ids.find((id)=>/more$/.test(id)); if((await ev(()=>window.__horosaXRProbe.card())).list.page + 1 >= first.list.pages){ break; } await page.waitForTimeout(500); }
		must(more, `卡片上没有「更多资料」:${JSON.stringify(first.list)}`);
		await page.waitForTimeout(500);
		await cardTap(more);
		const second = await ev(()=>window.__horosaXRProbe.card());
		must(JSON.stringify(second.rows) !== JSON.stringify(first.rows) && !second.overflow, '「更多资料」没翻过去');
		await snap('card-more');
		await ev(()=>window.__horosaXRProbe.closeCard());
		return { deg: +m.deg.toFixed(2), real: +real.toFixed(2), rows: [first.rows.length, second.rows.length] };
	});
	await check('找星座与深空天体、接下来的天象:各页有字,点一个星座转过去、资料卡打开', async ()=>{
		await panelTap('tab:find');
		const cats = (await panel()).buttons.filter((b)=>/^findcat:/.test(b.id)).map((b)=>b.id), out = {};
		must(cats.some((x)=>/con/.test(x)) && cats.some((x)=>/deep/.test(x)), `找星的分类:${cats}`);
		for(const c of ['findcat:con', 'findcat:deep']){ await panelTap(cats.find((x)=>x.startsWith(c))); const its = (await panel()).buttons.filter((b)=>/^find:/.test(b.id)); must(its.length > 8, `${c} 只有 ${its.length} 样`); out[c] = its.length; }
		await panelTap(cats.find((x)=>x.startsWith('findcat:con')));
		const con = (await panel()).buttons.find((b)=>/^find:con:/.test(b.id) && !b.dim);
		must(con, '星座都在地平线下');
		await panelTap(con.id);
		await page.waitForFunction(()=>!window.__horosaXRProbe.face(), null, { timeout: 30000 });
		await frames(20);
		const sel = (await read()).selected;
		must(/^(c|con):/.test(sel || ''), `点「${con.label}」以后选中的是 ${sel}`);
		await snap('find-constellation');
		await ev(()=>window.__horosaXRProbe.closeCard());
		await panelTap('tab:events');
		await panelTap('evcat:soon');
		await page.waitForFunction(()=>(window.__horosaXRProbe.panel() || { buttons: [] }).buttons.filter((b)=>/^ev/.test(b.id) && !/^evcat/.test(b.id)).length > 3, null, { timeout: 20000 });
		await snap('events-soon');
		out.soon = (await panel()).buttons.filter((b)=>/^ev/.test(b.id) && !/^evcat/.test(b.id)).slice(0, 4).map((b)=>`${b.label} ${b.sub || ''}`.slice(0, 40));
		await panelTap('close');
		await rest();
		return { con: con.label, ...out };
	});
	await check('放大看:找一颗在天上的行星,镜子推到看得清圆面,跟着它走;再点一下收起', async ()=>{
		await panelTap('tab:find');
		await panelTap('findcat:bodies');
		const up = (await panel()).buttons.find((b)=>/^find:body:(Saturn|Jupiter|Mars|Venus|Moon|Uranus|Neptune)$/.test(b.id) && !b.dim);
		must(up, '行星都在地平线下');
		await panelTap(up.id);
		const key = `b:${up.id.slice(10)}`;
		await faced(key);
		must((await panel()).buttons.some((b)=>b.id === 'find-zoom'), '没有「放大看」');
		await panelTap('find-zoom');
		const r = await until((x)=>x.lens > 1.5 && x.locked, 9000, '放大并锁定');
		await panelTap('close');
		await page.waitForTimeout(2500);
		await ev((d)=>window.__sim.look(d), await ev((k)=>window.__horosaXRProbe.dirOf(k), key));
		await frames(60);
		await snap(`zoom-${up.id.slice(10)}`);
		await ev(()=>window.__sim.look(null));
		await panelTap('tab:find');
		await panelTap('find-zoom');
		await until((x)=>x.lens === 1 && !x.locked, 4000, '收起');
		await panelTap('close');
		await rest();
		return { body: up.label, lens: Math.round(r.lens) };
	});
	await leave();
	await check('退出后平面天文馆照常:画布没丢、还在画,再进一次也行', async ()=>{
		const flat = ()=>ev(()=>new Promise((res)=>{
			const c = [...document.querySelectorAll('.quest-stage canvas')].find((x)=>x.width > 200);
			const e = window.__horosaPlanetarium && window.__horosaPlanetarium.engine;
			if(!c || !e){ res({ ok: false, why: '没有画布或引擎' }); return; }
			const was = e.renderer.draw.bind(e.renderer);
			let n = 0;
			e.renderer.draw = (...a)=>{ was(...a); n += 1; };
			e.invalidate();
			setTimeout(()=>{ delete e.renderer.draw; res({ ok: n > 0 && !e.dead && !e.renderer.asleep, n, dead: !!e.dead, asleep: !!e.renderer.asleep }); }, 1200);
		}));
		await page.waitForTimeout(800);
		const a = await flat();
		await snap('flat-after');
		must(a.ok, `平面画面没回来:${JSON.stringify(a)}`);
		await page.locator('.quest-bar').getByRole('button', { name: LANG === 'en' ? 'Enter VR' : '进入天球' }).first().click();
		await page.waitForFunction(()=>!!window.__horosaXRProbe.engine && typeof window.__horosaXRProbe.read === 'function', null, { timeout: 60000 });
		await rest();
		await frames(30);
		must((await read()).view === 'ground', '再进时不在地面');
		await leave();
		return a;
	});
}

async function guideRun(){
	await enter('天文馆');
	await guide();
	await leave();
}
async function turnRun(){
	await enter('天文馆');
	await turns();
	await leave();
}
async function pageRun(){
	await enter('天文馆');
	await chartPage('天文馆');
	await leave();
	await enter('3D 星盘');
	await chartPage('3D 星盘');
	await leave();
}

async function chart3d(){
	await enter('3D 星盘');
	await snap('chart3d-entered');
	await common('chart3d');
	await check('3D 星盘:对着相位线一捏,拨响它;天不转', async ()=>{
		const list = await ev(()=>window.__horosaXRProbe.aspectInfo());
		must(list.length, '没有相位线');
		// 不对冲(弦中点在球心附近,方向不定)、中点方向在前上方、附近没有星体
		const cand = [];
		for(const it of list){
			if(it.asp === 180){ continue; }
			const clear = await ev((d)=>!window.__horosaXRProbe.pick(d, 1.8), it.dir);
			if(clear){ cand.push(it); }
		}
		must(cand.length, `找不到附近没有星体的相位线(共 ${list.length} 条)`);
		const it = cand[0];
		const { star } = await selectStar();
		const a = await read();
		const k = await soundMark();
		await ev(([d, at])=>window.__sim.place('right', d, { at }), [it.dir, it.mid]);
		await frames(4);
		await ev(()=>window.__sim.pinch('right', 1));
		await frames(6);
		const s = await soundsSince(k);
		// 同一对星体的相位可能有两条(太阳—木星、木星—太阳),重合在一起,拨响哪条都对
		const pair = (key)=>key.split('-').slice(0, 2).sort().join('-');
		must(s.some((x)=>x.startsWith('strum:') && pair(x.slice(6)) === pair(it.key)), `没拨响 ${it.key}:${s}`);
		await snap('chart3d-strum');
		await ev(()=>window.__sim.pinch('right', 0));
		await frames(6);
		const b = await read();
		const turned = await ev(([x, y])=>window.__sim.qAngleDeg(x, y), [a.q, b.q]);
		must(turned < 0.01, `天转了 ${turned.toFixed(3)}°`);
		await ev(()=>window.__horosaXRProbe.closeCard());
		must(b.selected === star.key, `拨弦松手被当成点选:选中从 ${star.key} 变成 ${b.selected}`);
		await rest();
		return { line: it.key, asp: it.asp };
	});
	const chart = ()=>ev(()=>window.__horosaXRProbe.chart());
	await check('浑天仪:每个图层开关都真的翻过来、再翻回去;六套预设各点一次', async ()=>{
		const r = await flipAll(/^ball:layer:/, 40, 'chart-layers');
		for(const id of ['chart', 'naked', 'chinese', 'western', 'atlas', 'full']){
			await panelTap('tab:show');
			await panelTap(`ball:set:${id}`);
			must((await chart()).preset === id, `点了 ${id},此刻是 ${(await chart()).preset}`);
			await panelTap('close');
			await frames(40);
			await snap(`chart-set-${id}`);
		}
		return r;
	});
	await check('浑天仪:推动时间 —— 一秒一天走得对、倒着走、回到起盘时刻', async ()=>{
		const rate = async ()=>{ const at = ()=>ev(()=>({ v: window.__horosaXRProbe.chart().offset, t: performance.now() })); await page.waitForTimeout(900); const a = await at(); await page.waitForTimeout(1800); const b = await at(); return (b.v - a.v) / ((b.t - a.t) / 1000); };
		await panelTap('tab:time');
		await panelTap('ball:play:day');
		const on = await rate();
		await snap('chart-play');
		await panelTap('ball:play:back');
		const back = await rate();
		await panelTap('ball:play:back');
		await panelTap('ball:play:origin');
		await until(()=>true, 200);
		await page.waitForTimeout(2500);
		const end = await chart();
		await panelTap('close');
		const day = on / 24, un = back / 24;      // offset 一律是小时
		must(Math.abs(day - 1) < 0.03 && Math.abs(un + 1) < 0.03, `一秒一天实际 ${day.toFixed(2)},倒着 ${un.toFixed(2)}`);
		must(!end.playing && Math.abs(end.offset) < 1e-3, `没回到起盘时刻:${JSON.stringify(end)}`);
		return { day: +day.toFixed(3), back: +un.toFixed(3) };
	});
	await check('浑天仪:换中心(太阳、火星)再换回地球;换成简洁画法再换回来 —— 会话不断,各处都还指得中', async ()=>{
		const settle = (want)=>page.waitForFunction((w)=>{ const c = window.__horosaXRProbe.chart(); return c && !c.swapping && (w.look === undefined || c.look === w.look) && (w.centre === undefined || c.centre === w.centre); }, want, { timeout: 30000 });
		const hits = ()=>ev(()=>window.__sim.scan({ yaw: [-90, 90], pitch: [-60, 70], step: 4 }).hits.filter((h)=>/^b:|^p:/.test(h.key)).length);
		const out = {};
		for(const c of ['helio', 'mars', 'geo']){
			await panelTap('tab:view');
			await panelTap(`ball:centre:${c}`);
			await settle({ centre: c });
			await panelTap('close');
			await frames(90);
			out[c] = await hits();
			await snap(`chart-centre-${c}`);
			must(out[c] >= (c === 'geo' ? 3 : 1), `${c}:只指得中 ${out[c]} 颗`);
		}
		const looks = [];
		const cur = (await chart()).look;
		await panelTap('tab:looks');
		const other = (await panel()).buttons.find((b)=>/^ball:look:/.test(b.id) && b.id !== `ball:look:${cur}`);
		for(const id of [other.id, `ball:look:${cur}`]){
			await panelTap('tab:show');
			await panelTap(id);
			await settle({ look: id.slice(10) });
			await panelTap('close');
			await frames(90);
			looks.push([id.slice(10), await hits()]);
			await snap(`chart-look-${id.slice(10)}`);
		}
		must(looks.every(([, n])=>n >= 3), `换画法后指不中:${JSON.stringify(looks)}`);
		await rest();
		return { ...out, looks: Object.fromEntries(looks) };
	});
	await check('浑天仪:点了火星马上又点地球 —— 停在后点的那个,不会被慢的那份盖掉', async ()=>{
		await panelTap('tab:view');
		const at = {};
		for(const c of ['mars', 'geo']){ at[c] = await ev((id)=>window.__horosaXRProbe.panelPoint(id), `ball:centre:${c}`); must(at[c], `没有 ${c}`); }
		for(const c of ['mars', 'geo']){
			await ev((pt)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at: pt }), at[c]);
			await frames(2);
			await ev(()=>window.__sim.pinch('right', 1)); await frames(2);
			await ev(()=>window.__sim.pinch('right', 0)); await frames(2);
		}
		await page.waitForTimeout(5000);
		const c = await chart();
		await panelTap('close'); await rest();
		must(c.centre === 'geo' && !c.away && !c.swapping, JSON.stringify({ centre: c.centre, away: c.away, swapping: c.swapping }));
		return { centre: c.centre, words: c.words };
	});
	await check('浑天仪:一天一秒、一周一秒 —— 星空纹丝不动、天一直黑着(不许昼夜狂闪),只有日月行星在走;停下来落在真的一刻', async ()=>{
		const { star } = await selectStar();
		await ev(()=>window.__horosaXRProbe.closeCard());
		const fixed = star.key.startsWith('s:') ? star.key : (await ev(()=>window.__sim.scan({ step: 3, yaw: [-60, 60], pitch: [10, 60] }))).hits.find((h)=>/^s:/.test(h.key)).key;
		const sep = (a, b)=>Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))) * 180 / Math.PI, out = {};
		const spot = ()=>ev((k)=>({ star: window.__horosaXRProbe.dirOf(k), c: window.__horosaXRProbe.chart() }), fixed);
		for(const speed of ['day', 'week']){
			await panelTap('tab:time'); await panelTap(`ball:play:${speed}`);
			await page.waitForTimeout(900);
			const a = await spot();
			let drift = 0, light = 0;
			for(let i = 0; i < 12; i += 1){ await page.waitForTimeout(170); const b = await spot(); drift = Math.max(drift, sep(a.star, b.star)); light = Math.max(light, b.c.daylight); must(b.c.fast, `${speed} 没按快放走`); }
			out[speed] = { drift: +drift.toFixed(4), light };
			must(drift < 0.06, `${speed} 星空挪了 ${drift.toFixed(3)}°`);
			must(light < 0.01, `${speed} 天光在闪:${light}`);
		}
		await snap('chart-play-week');
		await panelTap('ball:play:stop'); await page.waitForTimeout(2500);
		const end = await chart(), days = end.offset / 23.9344696;
		must(!end.fast && !end.playing && Math.abs(days - Math.round(days)) < 0.002, `停下来不在整数个恒星日上:${days}`);
		await panelTap('ball:play:origin'); await page.waitForTimeout(1500);
		await panelTap('close'); await rest();
		return { ...out, days: +days.toFixed(3) };
	});
	await check('浑天仪:开着深空天体,选中的圈与量角的十字照样画得出来', async ()=>{
		await panelTap('tab:show'); await panelTap('ball:set:naked'); await panelTap('close'); await frames(60);
		const before = (await chart()).marks;
		const { star } = await selectStar(); await frames(10);
		const after = (await chart()).marks;
		await snap('chart-naked-picked');
		await ev(()=>window.__horosaXRProbe.closeCard());
		await panelTap('tab:show'); await panelTap('ball:set:chart'); await panelTap('close'); await rest();
		must(before > 300 && after > before, `记号 ${before} → ${after}(选了 ${star.key})`);
		return { before, after };
	});
	await check('浑天仪:快放一阵,名字一直在、写得下;停下来宫位回来', async ()=>{
		await panelTap('tab:time');
		await panelTap('ball:play:day');
		await panelTap('close');
		let least = Infinity, most = 0;
		for(let i = 0; i < 24; i += 1){ await page.waitForTimeout(500); const c = await chart(); least = Math.min(least, c.words); most = Math.max(most, c.letters); }
		await snap('chart-play-long');
		const run = await chart();
		await panelTap('tab:time'); await panelTap('ball:play:stop'); await page.waitForTimeout(2500);
		const still = await chart();
		await panelTap('ball:play:origin'); await page.waitForTimeout(1500);
		await panelTap('close'); await rest();
		must(least > 20 && most <= 1, `最少只剩 ${least} 块字,字版用到 ${most}`);
		return { least, most, inked: run.inked, still: still.words };
	});
	await check('3D 星盘:信息卡翻到下一面、换长短,字从不被拉长压扁', async ()=>{
		const { star } = await selectStar();
		const fits = [];
		for(let i = 0; i < 3; i += 1){
			const more = ((await ev(()=>window.__horosaXRProbe.card())) || { buttons: [] }).buttons.map((b)=>b.id || b).find((id)=>/more|page:next/.test(id));
			if(!more){ break; }
			await cardTap(more); await frames(6);
			fits.push(await ev(()=>window.__horosaXRProbe.cardFit()));
		}
		const now = await ev(()=>window.__horosaXRProbe.cardFit());
		await ev(()=>window.__horosaXRProbe.closeCard()); await rest();
		must([...fits, now].every((f)=>Math.abs(f - 1) < 1e-6), `拉长了:${[...fits, now]}`);
		return { star: star.key, turns: fits.length };
	});
	await check('3D 星盘:闲着的左手正对着信息卡时打开面板,卡片照样让开,最左最右的按钮都点得到', async ()=>{
		await panelTap('tab:view'); await panelTap('view:orb'); await frames(80);
		await panelTap('tab:find'); await panelTap('ball:findcat:body'); await panelTap('ball:find:b:Moon'); await frames(70);
		await panelTap('close'); await frames(20);
		const card = await ev(()=>window.__horosaXRProbe.card()), id = card.buttons.map((b)=>b.id || b)[0];
		const over = await ev((id)=>window.__horosaXRProbe.cardPoint(id), id), low = await ev(()=>window.__horosaXRProbe.posOf('b:Moon'));
		await ev((at)=>window.__sim.place('left', { x: 0, y: -0.1, z: -1 }, { at }), { x: over.x, y: over.y - 0.08, z: over.z }); await frames(6);
		must(await ev(()=>window.__horosaXRProbe.onCard()), '左手没指着卡片:这一项没测到');
		await openPanel(); await frames(36);      // 卡片半秒滑开
		for(const t of ['tab:time', 'tab:more', 'tab:home']){
			await panelTap(t);
			const on = (await panel()).buttons.find((b)=>b.id === t);
			must(on && on.active, `${t} 按不到:卡片压在面板上`);
		}
		await panelTap('tab:time'); await panelTap('ball:play:two'); await frames(20);
		must((await chart()).playing, '没走起来');
		await panelTap('ball:play:stop'); must(!(await chart()).playing, '点了「暂停」还在走');
		await panelTap('ball:play:origin'); await page.waitForTimeout(1200); await panelTap('tab:view'); await panelTap('view:inside'); await frames(80); await panelTap('close');      // 站回球心:下一项从那儿开始
		await ev(()=>window.__horosaXRProbe.closeCard()); await rest();
		return { star: low };
	});
	await check('简洁画法:桌面版那几十个开关逐个翻过去、再翻回来', async ()=>{
		const looks = async (id)=>{ await panelTap('tab:show'); await panelTap(`ball:look:${id}`); await page.waitForFunction((w)=>{ const c = window.__horosaXRProbe.chart(); return c && !c.swapping && c.look === w; }, id, { timeout: 30000 }); await frames(60); };
		const was = (await chart()).look;
		await panelTap('tab:looks');
		const other = (await panel()).buttons.find((b)=>/^ball:look:/.test(b.id) && b.id !== `ball:look:${was}`).id.slice(10);
		await looks(other);
		const r = await flipAll(/^ball:opt:/, 14, 'chart-plain');
		await panelTap('tab:show');
		must(!(await panel()).buttons.some((b)=>b.id === 'ball:opt:隐藏地球'), '站在里面还有「地球」开关');
		await panelTap('close'); await frames(40); await snap('chart-plain-after');
		await looks(was);
		await panelTap('close'); await rest();
		return r;
	});
	await leave();
}

async function pdsphere(){
	await enter('主限法天球');
	await snap('pdsphere-entered');
	await check('主限法天球:摘下来手上是这个点的字形,不是小球', async ()=>{
		const sc = await ev(()=>window.__sim.scan({ yaw: [-90, 90], pitch: [-30, 70], step: 3 }));
		const pt = sc.hits.find((h)=>h.dir && /^pd:N_/.test(h.key)) || sc.hits.find((h)=>h.dir);
		must(pt, '扫不到点');
		const at = await ev((key)=>window.__horosaXRProbe.posOf(key), pt.key);
		await pluckIn(pt, at);
		await ev(()=>window.__sim.pinch('right', 0));
		await frames(30);
		const shape = await ev(()=>window.__horosaXRProbe.heldShape());
		must(shape.length === 1 && shape[0].sprite && Math.abs(shape[0].size - 0.075) < 0.004, `手上不是字形:${JSON.stringify(shape)}`);
		await snap('pdsphere-holding-glyph');
		for(let i = 1; i <= 10; i += 1){
			await ev(([d, at, k])=>window.__sim.place('right', d, { at, pull: 0.16 - 0.26 * k, side: 0.06, lift: 0.02 }), [pt.dir, at, i / 10]);
			await frames(1);
		}
		await until((r)=>!r.held, 3000, '推回去');
		await rest();
		return { point: pt.title || pt.key, shape: shape[0] };
	});
	await check('主限法天球:方向多的点,信息卡名单翻页翻得到每一条、日期时刻整行不截;点一条就播它', async ()=>{
		const sc = await ev(()=>window.__sim.scan({ yaw: [-180, 177], pitch: [-40, 80], step: 3 }));
		const cand = sc.hits.map((h)=>({ ...h, n: Number((/(\d+)/.exec(h.kicker || '') || [])[1] || 0) })).filter((h)=>h.dir).sort((a, b)=>b.n - a.n);
		must(cand.length && cand[0].n > 8, `找不到方向多的点:${JSON.stringify(cand.slice(0, 3))}`);
		const pt = cand[0];
		await ev((d)=>window.__sim.look(d), pt.dir);
		await frames(30);
		const dir = await ev((key)=>window.__horosaXRProbe.dirOf(key), pt.key);
		const at = await ev((key)=>window.__horosaXRProbe.posOf(key), pt.key);
		await click(dir || pt.dir, at);
		const r = await read();
		must(r.selected === pt.key, `没点开这个点:${r.selected}(点的是 ${pt.key})`);
		await frames(20);
		let card = await ev(()=>window.__horosaXRProbe.card());
		must(card && card.list, `卡片上没有名单:${JSON.stringify(card)}`);
		must(card.list.total === pt.n, `名单条数 ${card.list.total} ≠ 名牌上说的 ${pt.n}`);
		must(card.list.pages > 1, `${pt.n} 条却只有一页`);
		must(!card.overflow, '卡片越出画布');
		await snap('pdsphere-card-page1');
		const seen = new Set();
		const bad = [];
		const take = (c)=>{
			c.list.ids.forEach((id)=>seen.add(id));
			c.list.subs.forEach((x, i)=>{ if(!x || /…/.test(x) || !/\d{4}/.test(x)){ bad.push(`日期行「${x}」(${c.list.ids[i]})`); } });
			c.list.lines.forEach((x)=>{ if(/…/.test(x)){ bad.push(`正文被截「${x}」`); } });
		};
		while(card.list.page > 0){ await cardTap('card:page:prev'); card = await ev(()=>window.__horosaXRProbe.card()); await page.waitForTimeout(500); }      // 卡片从岁数最近的那一页打开:先翻回头一页
		take(card);
		for(let pg = 1; pg < card.list.pages; pg += 1){
			await cardTap('card:page:next');
			const c = await ev(()=>window.__horosaXRProbe.card());
			must(c.list.page === pg, `翻页没到第 ${pg + 1} 页:${c.list.page + 1}(${c.list.pager})`);
			must(!c.overflow, `第 ${pg + 1} 页越出画布`);
			take(c);
			await page.waitForTimeout(500);   // 不算连点
		}
		must(seen.size === card.list.total, `翻遍各页只见到 ${seen.size} / ${card.list.total} 条`);
		must(!bad.length, `有截断:${bad.slice(0, 4).join(';')}`);
		await snap('pdsphere-card-last');
		// 往回翻一页,点这一页的第二条:它就成了正在播的那条
		await cardTap('card:page:prev');
		card = await ev(()=>window.__horosaXRProbe.card());
		const item = card.list.ids[1];
		await page.waitForTimeout(500);
		await cardTap(item);
		const after = await until(()=>true, 100);
		await frames(30);
		const c2 = await ev(()=>window.__horosaXRProbe.card());
		must(c2.list.ids[c2.list.active] === item, `点的 ${item} 没成正在播的那条:${JSON.stringify({ active: c2.list.active, ids: c2.list.ids })}`);
		await snap('pdsphere-played');
		return { point: pt.title || pt.key, directions: pt.n, pages: card.list.pages, played: item, sample: c2.list.subs[c2.list.active], selected: after.selected };
	});
	await check('主限法天球:系统菜单盖上来,正播着的一段停住、手不画;收掉以后接着走完', async ()=>{
		// 天球引擎(挂在页面组件上):取它此刻转了多少
		const turn = ()=>ev(()=>{
			for(const el of document.querySelectorAll('.quest-stage *')){
				const k = Object.keys(el).find((x)=>/^__react(Fiber|InternalInstance)/.test(x));
				for(let f = k ? el[k] : null; f; f = f.return){ const e = f.stateNode && f.stateNode.engine; if(e && e.dirGroup){ return { y: e.dirGroup.rotation.y, busy: !!e._tweenActive }; } }
			}
			return null;
		});
		const card = await ev(()=>window.__horosaXRProbe.card());
		must(card && card.list, '名单不在了');
		await cardTap(card.list.ids.find((id, i)=>i !== card.list.active));
		const go = await turn();
		must(go && go.busy, `没在播:${JSON.stringify(go)}`);
		await ev(()=>window.__xrdevice.updateVisibilityState('visible-blurred'));
		await frames(4);
		const a = await turn();
		await frames(120);      // 等得到这么多帧 = 画面没停
		const b = await turn();
		await snap('pdsphere-blurred');
		await ev(()=>window.__xrdevice.updateVisibilityState('visible'));
		await frames(3);
		let c = await turn();
		const first = c;
		for(let i = 0; i < 40 && c.busy; i += 1){ await frames(15); c = await turn(); }
		must(a.busy && b.busy && a.y === b.y, `菜单盖着时还在转:${JSON.stringify([a, b])}`);
		must(first.busy && Math.abs(first.y - b.y) < 0.5 * Math.abs(c.y - b.y), `收掉以后跳了一大截:${JSON.stringify([b, first, c])}`);
		must(!c.busy && c.y !== b.y, '收掉以后没走完');
		return { held: +a.y.toFixed(4), next: +first.y.toFixed(4), end: +c.y.toFixed(4) };
	});
	await ev(()=>window.__sim.look(null));
	await check('主限法天球:拇指点一下停住、再点一下接着走;快慢、复位在面板上', async ()=>{
		const pd = async ()=>(await read()).pd;
		await panelTap('tab:home');
		const ids = (await panel()).buttons.map((b)=>b.id);
		await snap('pdsphere-panel');
		await panelTap('close');
		await rest();
		const tap = async ()=>{ await ev(()=>window.__sim.gesture('right', 'tap', 1)); await frames(1); await ev(()=>window.__sim.gesture('right', 'tap', 0)); await page.waitForTimeout(600); await frames(4); };
		let st = await pd();
		if(!st.playing || st.held){ await tap(); st = await pd(); }
		must(st.playing && !st.held, `没播起来:${JSON.stringify(st)}`);
		await tap();
		const a = await pd();
		await frames(40);
		const b = await pd();
		must(b.held && Math.abs(b.turned - a.turned) < 1e-6, `没停住:${JSON.stringify([a, b])}`);
		await tap();
		const c = await pd();
		must(!c.held, `没接着走:${JSON.stringify(c)}`);
		return { rows: ids.length, story: c.story };
	});
	await leave();
}

// 一种状态量 ms 毫秒:每帧主线程毫秒数、出帧数、自身耗时最多的函数
const cost = async (label, ms = 4000)=>{
	const cdp = await context.newCDPSession(page);
	await cdp.send('Performance.enable');
	await cdp.send('Profiler.enable');
	await cdp.send('Profiler.setSamplingInterval', { interval: 250 });
	const read1 = async ()=>Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m)=>[m.name, m.value]));
	await ev(()=>{ const s = window.__xrdevice.activeSession; window.__cost = { n: 0, on: true, gaps: [], last: 0, d0: { ...window.__draws } }; const f = (t)=>{ const c = window.__cost; if(!c.on){ return; } c.n += 1; if(c.last){ c.gaps.push(t - c.last); } c.last = t; s.requestAnimationFrame(f); }; s.requestAnimationFrame(f); });
	const a = await read1();
	await cdp.send('Profiler.start');
	await page.waitForTimeout(ms);
	const { profile } = await cdp.send('Profiler.stop');
	const b = await read1();
	const { n, gaps, d0, d1 } = await ev(()=>{ window.__cost.on = false; return { ...window.__cost, d1: { ...window.__draws } }; });
	const self = new Map();
	const byId = new Map(profile.nodes.map((x)=>[x.id, x]));
	profile.samples.forEach((id, i)=>{
		const f = byId.get(id).callFrame;
		const k = `${f.functionName || '(匿名)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}:${f.columnNumber + 1}`;
		self.set(k, (self.get(k) || 0) + profile.timeDeltas[i] / 1000);
	});
	const per = (x)=>+(x * 1000 / n).toFixed(2);
	gaps.sort((x, y)=>x - y);
	const row = {
		label, frames: n, draws: Math.round((d1.n - d0.n) / n), verts: Math.round((d1.v - d0.v) / n), busy: per(b.TaskDuration - a.TaskDuration), script: per(b.ScriptDuration - a.ScriptDuration),
		p95: +(gaps[Math.floor(gaps.length * 0.95)] || 0).toFixed(1), heapMB: +(b.JSHeapUsedSize / 1e6).toFixed(0),
		top: [...self].filter(([k])=>!/^\((idle|program|root)\)/.test(k)).sort((x, y)=>y[1] - x[1]).slice(0, 25).map(([k, v])=>[k, +(v / n).toFixed(3)]),
	};
	await cdp.detach();
	report.profile = [...(report.profile || []), row];
	console.log(`${label}:每帧 ${row.busy} ms(脚本 ${row.script}),绘制 ${row.draws} 次 / ${(row.verts / 1000).toFixed(0)}k 顶点(两眼合计),${n} 帧 / ${ms / 1000} 秒,95% 帧距 ${row.p95} ms,堆 ${row.heapMB} MB`);
	row.top.slice(0, 12).forEach(([k, v])=>console.log(`    ${v.toFixed(3)}  ${k}`));
};
async function profileRun(){
	await enter('天文馆');
	await cost('天文馆 · 静看');
	await panelTap('tab:time');
	await panelTap('play:600');
	await panelTap('close');
	await cost('天文馆 · 600 倍播放');
	await panelTap('play:0');
	await panelTap('tab:events');
	await page.waitForTimeout(2500);
	await cost('天文馆 · 天象页开着');
	await panelTap('tab:find');
	await cost('天文馆 · 找星页开着');
	await panelTap('tab:marks');
	await panelTap('toggle:xingguan');
	await panelTap('close');
	await page.waitForTimeout(6000);
	await cost('天文馆 · 星官全开');
	await panelTap('tab:time');
	await panelTap('play:3600');
	await panelTap('close');
	await cost('天文馆 · 星官全开 + 3600 倍');
	await panelTap('play:0');
	await leave();
	await enter('3D 星盘');
	await cost('3D 星盘 · 静看');
	await selectStar();
	await cost('3D 星盘 · 开着信息卡');
	await leave();
	await enter('主限法天球');
	await cost('主限法天球 · 播放中');
	await leave();
}

let fatal = null;
try{
	await boot();
	if(only === 'profile'){ await profileRun(); }
	if(only === 'probe'){
		await enter(process.env.PROBE_MODULE || (LANG === 'en' ? 'Planetarium' : '天文馆'));
		for(const part of fs.readFileSync(process.env.PROBE_JS, 'utf8').split('//---SHOT')){
			console.log(JSON.stringify(await page.evaluate(part)));
			await snap('shot');
		}
	}
	if(!only || only === 'planetarium'){ await planetarium(); }
	if(!only || only === 'sky'){ await skyRun(); }
	if(!only || only === 'guide'){ await guideRun(); }
	if(!only || only === 'turn'){ await turnRun(); }
	if(!only || only === 'page'){ await pageRun(); }
	if(!only || only === 'chart3d'){ await chart3d(); }
	if(!only || only === 'pdsphere'){ await pdsphere(); }
	const kit = {
		DEVICE,
		page, context, LANG, HAN, check, must, snap, ev, frames, read, until, rest, boot, enter, leave, click, selectStar, pluckIn, cardTap, openPanel, panelTap, panel, slideTo, has, waitButton, tapAll, digits, typed,
		offAhead, faced, watchTurn, cost, soundsSince, soundMark, report,
	};
	for(const name of MORE){ if(!only || only === name){ await (await import(new URL(`./sim/${name}.mjs`, import.meta.url))).default(kit); } }
}catch(e){
	fatal = String(e && e.stack || e).slice(0, 1200);
	console.log(`✗ 中途出错:${fatal}`);
	await snap('FATAL');
}
report.errors = errors;
report.fatal = fatal;
fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));
const bad = report.checks.filter((c)=>!c.ok);
console.log(`\n${report.checks.length - bad.length} / ${report.checks.length} 通过${report.skipped.length ? `;跳过:${report.skipped.join(';')}` : ''}${errors.length ? `;控制台错误 ${errors.length} 条(算不过,见 report.json)` : ''}`);
await browser.close();
// 一项没跑、有一项不过、中途出错、页面报错(帧循环里抛异常也算):都不算过
process.exit(bad.length || fatal || errors.length || (!['profile', 'probe'].includes(only) && !report.checks.length) ? 1 : 0);
