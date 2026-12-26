// 真头显上量「从打开到眼前有真星空」:不用人戴着。电脑上 adb 接好(见 docs/QUEST_PLAYBOOK.md「头显实测」),它自己叫醒头显、反复打开页面、逐项记时刻,量完把头显还原成睡着。
//   node scripts/quest_boot.mjs <网址,带 ?xr> <输出.json> [hot=5] [cold=0] [first=0] [old=0] [gap=12] [via=电脑端口] [module=planetarium]
//     hot    热启动几次:离线缓存齐、浏览器活着,隔 gap 秒重开(隔短了量到的是系统收上一个会话的工夫)
//     cold   冷启动几次:强停浏览器 → 从系统打开。装好的应用从图标打开时系统替人给了「点按」,网页没有,而调试口要两秒才接得上 ——
//            所以分两段量:下达打开 → 网页开始导航(开一个打不开的地址量),接着在刚起来的浏览器里打开真页面。报的冷启动 = 两段相加
//     first  首次打开几次:先把这个网址存的东西全清掉(本机存储量完放回原样,缓存会自己再长出来)
//     old    先往缓存库里垫多少条旧结果(每条约 80 KB):用久了的头显是什么样
//     module 开哪一页(planetarium | chart3d | pdsphere),命盘一律用「此刻」
//     via    量另一份站点:头显上仍用网址里那个端口,量的时候接到电脑上的这个端口,量完接回来。新开一个网址不行 ——
//            头显浏览器会问「允许进入 VR 吗」,没人答会话就一直批不下来,调试口也替不了
// 本机存储先备份、量完放回原样;垫的旧结果删掉。
// 报的几个时刻(毫秒,从网页开始导航算起):加载画面第一帧、加载画面上的真星空、真天空第一帧、全亮(眼前罩着的黑退干净)。各取中位。
// 不依赖任何包;环境变量 HOROSA_QUEST_CDP_PORT 缺省 9333。
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const [url, out, ...rest] = process.argv.slice(2);
if(!/^https?:\/\//.test(url || '') || !out){ console.error('用法:node scripts/quest_boot.mjs <网址,带 ?xr> <输出.json> [hot=5] [cold=0] [first=0] [old=0] [gap=12] [via=电脑端口]'); process.exit(2); }
const opt = Object.fromEntries(rest.map((a)=>{ const [k, v] = a.split('='); return [k, v === undefined ? true : (Number.isFinite(Number(v)) ? Number(v) : v)]; })), num = (k, d)=>(opt[k] === undefined ? d : Number(opt[k]));
const HOT = num('hot', 5), COLD = num('cold', 0), FIRST = num('first', 0), OLD = num('old', 0), GAP = num('gap', 12) * 1000;
const port = process.env.HOROSA_QUEST_CDP_PORT || '9333', origin = new URL(url).origin, plain = `${origin}/privacy.html`;
const here = /^(localhost|127\.0\.0\.1)$/.test(new URL(url).hostname) ? new URL(url).port || '80' : null;
const sleep = (ms)=>new Promise((r)=>{ setTimeout(r, ms); }), adb = (...a)=>execFileSync('adb', a, { encoding: 'utf8' });
const mid = (a)=>{ const s = a.filter((x)=>Number.isFinite(x)).sort((x, y)=>x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };

// ---------- 调试口 ----------
async function connect(){
	const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(), ws = new WebSocket(v.webSocketDebuggerUrl);
	await new Promise((r, j)=>{ ws.onopen = r; ws.onerror = ()=>j(new Error('调试口接不上')); });
	let seq = 0;
	const open = new Map(), subs = new Set();
	ws.onmessage = (e)=>{ const m = JSON.parse(e.data); if(!m.id){ subs.forEach((f)=>f(m)); return; } const p = open.get(m.id); open.delete(m.id); if(p){ if(m.error){ p.j(new Error(`${p.method}: ${m.error.message}`)); } else { p.r(m.result); } } };
	ws.onclose = ()=>{ open.forEach((p)=>p.j(new Error(`${p.method}:调试口断了(浏览器没了?)`))); open.clear(); };      // 等着的都落空:不然脚本停在半路,头显没人还原
	const send = (method, params = {}, sessionId)=>new Promise((r, j)=>{ seq += 1; const id = seq; setTimeout(()=>{ if(open.delete(id)){ j(new Error(`${method}:三十秒没回音`)); } }, 30000).unref(); open.set(id, { r, j, method }); ws.send(JSON.stringify({ id: seq, method, params, ...(sessionId ? { sessionId } : {}) })); });
	return { send, on: (f)=>subs.add(f), close: ()=>ws.close() };
}

// 头显搁着看不清四周时,系统会弹「正在寻找房间中的位置」挡在前头,会话一直批不下来:点它的「继续,不追踪」(手册「头显实测」里的做法,不改设置)
// 点了没反应的(那个窗口有时卡住不收点按):睡一下再叫醒,换一个新的窗口再点
const asking = ()=>/GuardianDialogActivity/.test(adb('shell', 'dumpsys window displays | grep mCurrentFocus'));
function clearAsk(again = true){
	try{
		if(!asking()){ return false; }
		const ui = adb('shell', 'uiautomator dump /sdcard/horosa-ui.xml >/dev/null 2>&1; cat /sdcard/horosa-ui.xml; rm -f /sdcard/horosa-ui.xml'), hit = /text="(?:继续,不追踪|继续，不追踪|Continue without tracking)"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/i.exec(ui);
		if(!hit){ return false; }
		const [x0, y0, x1, y1] = hit.slice(1).map(Number);
		adb('shell', 'input', 'tap', String((x0 + x1) >> 1), String((y0 + y1) >> 1));
		adb('shell', 'sleep', '3');
		if(again && asking()){
			adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP'); adb('shell', 'sleep', '5');
			adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'); adb('shell', 'am', 'broadcast', '-a', 'com.oculus.vrpowermanager.prox_close'); adb('shell', 'sleep', '4');
			clearAsk(false);
		}
		return true;
	}catch(e){ return false; }
}

// 接上一个标签页:挂探针、一有执行环境就替人「点一下」
async function attach(c){
	const pages = (await c.send('Target.getTargets')).targetInfos.filter((t)=>t.type === 'page' && (t.url.startsWith(origin) || /^(about:blank|chrome-error:|http:\/\/localhost:1\/)/.test(t.url)));      // 别的标签页是人家开着的,不碰
	if(!pages.length){ throw new Error('头显浏览器里没有能用的标签页'); }
	for(const t of pages.slice(1)){ await c.send('Target.closeTarget', { targetId: t.targetId }).catch(()=>{}); }      // 一个浏览器只许一个沉浸会话
	const { sessionId } = await c.send('Target.attachToTarget', { targetId: pages[0].targetId, flatten: true }), P = (m, p)=>c.send(m, p, sessionId);
	c.on((m)=>{ if(m.sessionId === sessionId && m.method === 'Runtime.executionContextCreated' && (m.params.context.origin || '') === origin){ P('Runtime.evaluate', { expression: '1', userGesture: true, contextId: m.params.context.id }).catch(()=>{}); } });
	await P('Page.enable'); await P('Runtime.enable');
	const ev = async (expression)=>{ const r = await P('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }); if(r.exceptionDetails){ throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text); } return r.result.value; };
	return { P, ev };
}

// ---------- 页面里的刻度 ----------
const inPage = ()=>{
	window.__horosaXRProbe = window.__horosaXRProbe || { keepSky: true };
	const T = window.__boot = { frames: [], calls: [], errors: [] }, now = ()=>Math.round(performance.now() * 10) / 10;
	const Real = window.Worker;
	window.Worker = function(...a){
		const w = new Real(...a), open = new Map(), post = w.postMessage.bind(w), engine = /engine\/worker/.test(String(a[0]));
		if(engine){ T.worker = now(); }
		w.postMessage = (m, ...r)=>{ if(m && m.type === 'call'){ open.set(m.id, [m.path, now()]); } return post(m, ...r); };
		w.addEventListener('message', (e)=>{ const m = e.data || {}; if(m.type === 'ready'){ T.engine = now(); T.mode = m.mode; } if(m.type === 'result' && open.has(m.id)){ T.calls.push([...open.get(m.id), now(), m.ms]); } });
		return w;
	};
	window.Worker.prototype = Real.prototype;
	// 会话要「点一下」才批:替人点的那一下可能晚到几毫秒,等到了再申请
	if(navigator.xr){
		const ask = navigator.xr.requestSession.bind(navigator.xr);
		navigator.xr.requestSession = async (...a)=>{ for(let k = 0; k < 800 && !(navigator.userActivation && navigator.userActivation.isActive); k += 1){ await new Promise((r)=>{ setTimeout(r, 4); }); } T.asked = T.asked || now(); return ask(...a); };
	}
	const F = window.XRFrame && window.XRFrame.prototype;
	if(F){ const raw = F.getViewerPose; let last = 0; F.getViewerPose = function(space){ const t = performance.now(); if(t - last > 4 && T.frames.length < 4000){ last = t; const row = [Math.round(t * 10) / 10, 1]; T.frames.push(row); queueMicrotask(()=>{ const p = window.__horosaXRProbe; row[1] = p.dark ? Math.round(p.dark() * 100) / 100 : 1; }); } return raw.call(this, space); }; }
	window.addEventListener('error', (e)=>T.errors.push(String(e.message || (e.target && e.target.src) || e).slice(0, 200)), true);
	window.addEventListener('unhandledrejection', (e)=>T.errors.push(String((e.reason && e.reason.message) || e.reason).slice(0, 200)));
};
const read = `(()=>{ const b = window.HorosaXrBoot, T = window.__boot, P = window.__horosaXRProbe, n = performance.getEntriesByType('navigation')[0] || {}, L = P.long ? P.long() : { calls: [] }, one = L.calls.find((x)=>x.n === 1);
	if(!b || !one){ return null; }
	const lit = T.frames.find((f)=>f[0] >= one.at && f[1] <= 0.02);
	return { at: performance.now(), html: Math.round(n.responseStart || 0), asked: T.asked, session: b.marks.live, loading: b.marks.first, stars: b.marks.stars || null, sky: one.at, lit: lit ? Math.round(lit[0]) : null, skyMs: one.ms, gap: b.painter ? Math.round(b.painter.gap) : null, pictures: b.painter ? b.painter.frames : null,
		main: b.marks.main || null, worker: T.worker || null, engine: T.engine || null, mode: T.mode || null, name: one.name, calls: T.calls, errors: T.errors, refused: b.error ? b.error.name : null, held: !!b.held, frames: T.frames.filter((f)=>f[0] >= one.at - 60 && f[0] < one.at + 700) }; })()`;

async function open(tab, where = url){
	clearAsk();
	await tab.P('Page.navigate', { url: where });
	const t0 = Date.now();
	let got = null;
	while(Date.now() - t0 < 60000){
		await sleep(400);
		if(!got && Date.now() - t0 > 5000 && clearAsk()){ return { blocked: true }; }      // 被系统的窗口挡住的这一次不算数,重来
		got = await tab.ev(read).catch(()=>null);
		if(got && got.lit && got.at - got.sky > 5500){ break; }      // 引擎让路时最晚四秒才起:等它也起好,免得下一次量到它的尾巴
	}
	return got;
}
// 量 n 回:没量成的重来,至多多试一倍
async function rounds(name, n, once){
	for(let done = 0, tries = 0; done < n && tries < n * 2; tries += 1){
		const r = await once(tries);
		if(r && !r.blocked){ done += 1; report[name].push(r); save(); console.log(`${NAMES[name]} ${done}:${r.start === undefined ? '' : `浏览器起来 ${r.start} · `}${line(r)}`); }
		else{ console.log(`${NAMES[name]}:这一回没量成(${r ? '系统的窗口挡着,已点「继续,不追踪」' : '一分钟没进去'}),重来`); if(tries + 1 === n * 2){ bad = 1; } else if(!r && name !== 'cold'){ await again(); } }
	}
}
const NAMES = { hot: '热启动', cold: '冷启动', first: '首次打开' };
const line = (r)=>`会话 ${r.session} · 加载画面 ${r.loading}${r.stars ? ` · 加载画面上的真星空 ${r.stars}` : ''} · 真天空 ${r.sky} · 全亮 ${r.lit} · 引擎 ${r.worker} → ${r.engine}${r.errors.length ? ` · 报错 ${r.errors.join(' | ')}` : ''}`;
const tidy = async (tab)=>{ await tab.P('Page.navigate', { url: 'about:blank' }); };

// 往缓存库里垫旧结果(桌面版 utils/idbCacheStore.js 那个库)
const pad = (n)=>`(async ()=>{ const db = await new Promise((r, j)=>{ const q = indexedDB.open('horosa-cache-v1', 1); q.onupgradeneeded = ()=>{ if(!q.result.objectStoreNames.contains('kv')){ q.result.createObjectStore('kv', { keyPath: 'key' }).createIndex('ts', 'ts'); } }; q.onsuccess = ()=>r(q.result); q.onerror = ()=>j(q.error); });
	const v = 'x'.repeat(80000), tx = db.transaction('kv', 'readwrite'), s = tx.objectStore('kv'); for(let i = 0; i < ${n}; i += 1){ s.put({ key: 'boot-pad.' + i, v, ts: 1000 + i, bytes: v.length }); } await new Promise((r)=>{ tx.oncomplete = r; }); db.close(); return ${n}; })()`;

let bad = 0, again = null;
const report = { url, at: new Date().toISOString(), site: null, hot: [], cold: [], first: [] };
const save = ()=>fs.writeFileSync(out, JSON.stringify(report, null, 1));
let c = null, tab = null, was = null;
// 打开浏览器、接上。fresh = 先强停:端口换接到另一份站点时,浏览器手里还留着接到原来那一份的连接,两份会混着拿
async function browse(fresh){
	if(c){ c.close(); c = null; }
	if(fresh){ adb('shell', 'am', 'force-stop', 'com.oculus.browser'); await sleep(4000); }
	for(let i = 0; i < 80 && !c; i += 1){      // 那个窗口还挡着时,浏览器起不来
		if(i % 16 === 0){ clearAsk(); adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', plain, 'com.oculus.browser'); }
		c = await connect().catch(()=>null); if(!c){ await sleep(500); }
	}
	if(!c){ throw new Error('头显浏览器的调试口接不上'); }
	await sleep(2500);
	tab = await attach(c);
}
try{
	adb('forward', `tcp:${port}`, 'localabstract:chrome_devtools_remote');
	if(here){ adb('reverse', `tcp:${here}`, `tcp:${opt.via || here}`); }
	adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
	adb('shell', 'am', 'broadcast', '-a', 'com.oculus.vrpowermanager.prox_close');
	await sleep(1500);
	const inject = async ()=>{ await tab.P('Page.addScriptToEvaluateOnNewDocument', { source: `(${inPage.toString()})()` }); };
	// 一分钟没进去:多半是系统那一层卡住了(页面一直算藏着,会话批不下来)。睡一下再叫醒,浏览器重起
	again = async ()=>{ adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP'); await sleep(5000); adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'); adb('shell', 'am', 'broadcast', '-a', 'com.oculus.vrpowermanager.prox_close'); await sleep(3000); await browse(true); await inject(); };
	await browse(!!opt.via);
	await inject();
	await tab.P('Page.navigate', { url: plain }); await sleep(2000);
	// 上一回量到一半就睡过去的话,浏览器的离线缓存可能整个卡住(一问就没回音):重起浏览器才放得开
	if(!await Promise.race([tab.ev('caches.keys().then(()=>true)'), sleep(8000)])){
		console.log('离线缓存卡住了,重起浏览器');
		await browse(true); await inject(); await tab.P('Page.navigate', { url: plain }); await sleep(2000);
	}
	was = await tab.ev('Object.fromEntries(Object.keys(localStorage).map((k)=>[k, localStorage.getItem(k)]))');
	fs.writeFileSync(`${out}.localstorage.json`, JSON.stringify(was));      // 半路断了也找得回来
	const aim = ()=>tab.ev(`localStorage.setItem('horosa.quest.session.v1', '${JSON.stringify({ profileId: 'now', module: opt.module || 'planetarium' })}')`);
	await aim();
	// 在这个网址自己的页面里一样样删(调试口一口气清空的那条命令会让头显浏览器整个退掉)
	const wipe = async ()=>{ await tab.P('Page.navigate', { url: plain }); await sleep(2000); return tab.ev(`(async ()=>{ for(const r of await navigator.serviceWorker.getRegistrations()){ await r.unregister(); } for(const k of await caches.keys()){ await caches.delete(k); } for(const d of await indexedDB.databases()){ await new Promise((r)=>{ const q = indexedDB.deleteDatabase(d.name); q.onsuccess = r; q.onerror = r; q.onblocked = r; }); } localStorage.clear(); sessionStorage.clear(); return true; })()`); };
	// 首次打开的人,浏览器自己那层缓存里也什么都没有
	const raw = async (off)=>{ await tab.P('Network.enable').catch(()=>{}); await tab.P('Network.setCacheDisabled', { cacheDisabled: off }); };
	await rounds('first', FIRST, async ()=>{ await raw(true); await wipe(); await aim(); await tidy(tab); await sleep(GAP); return open(tab); });
	if(FIRST){ await raw(false); }
	if(HOT || COLD){
		// 离线缓存要先装好、接管这一页,而且正是站点上现在这一版;再完整打开一回(下次要用的存货在那一回存下:进天空后等引擎好、再隔六秒)
		const settle = `(async ()=>{ const want = /VERSION = '([^']+)'/.exec(await (await fetch('./sw.js?' + Date.now(), { cache: 'no-store' })).text())[1], reg = await navigator.serviceWorker.getRegistration(); if(!reg){ return null; }
			await reg.update().catch(()=>{});
			if(reg.waiting){ reg.waiting.postMessage({ type: 'SKIP_WAITING' }); }
			if(!navigator.serviceWorker.controller || reg.installing || reg.waiting){ return null; }
			const has = await new Promise((r)=>{ const ch = new MessageChannel(); ch.port1.onmessage = (e)=>r(e.data.version); navigator.serviceWorker.controller.postMessage({ type: 'VERSION' }, [ch.port2]); setTimeout(()=>r(null), 1500); });
			return has === want ? has : null; })()`;
		const upTo = async ()=>{ for(let k = 0; k < 60; k += 1){ const v = await tab.ev(settle).catch(()=>null); if(v){ return v; } await sleep(1000); } throw new Error('离线缓存一直没换到站点上现在这一版'); };
		await tab.P('Page.navigate', { url: plain }); await sleep(1500);
		if(!await tab.ev('navigator.serviceWorker.getRegistration().then((r)=>!!r)')){ await open(tab); await sleep(3000); }
		report.site = await upTo();
		for(let i = 0; i < 2; i += 1){ await tidy(tab); await sleep(GAP); if(!await open(tab)){ await again(); await open(tab); } await sleep(14000); }
		report.site = await upTo();
		console.log(`站点 ${report.site}`);
		if(OLD){ await tab.ev(pad(OLD)); }
		await tidy(tab);
	}
	await rounds('hot', HOT, async ()=>{ await sleep(GAP); const r = await open(tab); await tidy(tab); return r; });
	await rounds('cold', COLD, async (i)=>{
		await tidy(tab); await sleep(1000);
		c.close(); c = null;
		adb('shell', 'am', 'force-stop', 'com.oculus.browser'); await sleep(GAP);
		const t0 = Number(adb('shell', `date +%s%3N; am start -a android.intent.action.VIEW -d "http://localhost:1/cold-${i}" com.oculus.browser`).trim().split('\n')[0]);
		for(let k = 0; k < 80 && !c; k += 1){ c = await connect().catch(()=>null); if(!c){ await sleep(100); } }
		tab = null;
		for(let k = 0; k < 40 && !tab; k += 1){ tab = await attach(c).catch(()=>null); if(!tab){ await sleep(100); } }
		const start = Math.round(await tab.ev('performance.timeOrigin') - t0);
		await inject(); await sleep(1500);
		const r = await open(tab);
		return r && !r.blocked ? { start, ...r } : r;
	});
	await tidy(tab);
}catch(e){ bad = 1; console.error('停下了:', e.message); }
finally{
	// 归位:端口接回来、垫的旧结果删掉、本机存储放回原样、离线缓存换回那边现在的一版
	if(here && opt.via){ adb('reverse', `tcp:${here}`, `tcp:${here}`); }
	if(was && opt.via){ await browse(true).catch(()=>{}); }
	if(tab && was){
		await tab.P('Page.navigate', { url: plain }).then(()=>sleep(2500)).then(()=>tab.ev(`(async ()=>{ const was = ${JSON.stringify(was)}; localStorage.clear(); for(const k of Object.keys(was)){ localStorage.setItem(k, was[k]); }
			if((await indexedDB.databases()).some((d)=>d.name === 'horosa-cache-v1')){ await new Promise((r)=>{ const q = indexedDB.open('horosa-cache-v1'); q.onerror = r; q.onsuccess = ()=>{ const db = q.result; if(!db.objectStoreNames.contains('kv')){ db.close(); r(); return; } const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(IDBKeyRange.bound('boot-pad.', 'boot-pad/')); tx.oncomplete = ()=>{ db.close(); r(); }; }; }); }
			const reg = await navigator.serviceWorker.getRegistration(); if(reg){ await reg.update().catch(()=>{}); for(let i = 0; i < 50 && (reg.installing || reg.waiting); i += 1){ if(reg.waiting){ reg.waiting.postMessage({ type: 'SKIP_WAITING' }); } await new Promise((r)=>setTimeout(r, 500)); } }
			return [Object.keys(localStorage).length, (await caches.keys()).join()]; })()`)).then((r)=>console.log(`归位:本机存储 ${r[0]} 项 · ${r[1]}`)).then(()=>tidy(tab)).catch((e)=>{ bad = 1; console.log(`没能归位(备份在 ${out}.localstorage.json):${e.message}`); });
	}
	if(c){ c.close(); }
	const say = (name, rows, add = ()=>0)=>{
		if(!rows.length){ return; }
		const m = (k)=>{ const v = mid(rows.map((r)=>(Number.isFinite(r[k]) ? r[k] + add(r) : NaN))); return v === null ? '—' : Math.round(v); };
		report[`${name}Mid`] = { loading: m('loading'), stars: m('stars'), sky: m('sky'), lit: m('lit'), n: rows.length };
		console.log(`${name}(${rows.length} 次中位):加载画面第一帧 ${m('loading')} · 加载画面上的真星空 ${m('stars')} · 真天空第一帧 ${m('sky')} · 全亮 ${m('lit')} ms`);
	};
	say('首次打开', report.first); say('热启动', report.hot); say('冷启动', report.cold, (r)=>r.start);
	save();
	// 必须还原:不再当有人戴着,睡回去
	adb('shell', 'am', 'broadcast', '-a', 'com.oculus.vrpowermanager.automation_disable'); adb('shell', 'input', 'keyevent', 'KEYCODE_SLEEP');
	await sleep(2500);
	console.log('头显', (adb('shell', 'dumpsys', 'power').match(/mWakefulness=\w+/) || ['?'])[0]);
}
process.exit(bad);
