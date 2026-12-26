// 真头显上量:不用人戴着。电脑上 adb 接好、头显醒着(见 docs/QUEST_PLAYBOOK.md「测帧率」),它自己打开页面、进沉浸、挨个场景量。
//   HOROSA_PW_DIR=<playwright-core 所在目录> node scripts/quest_bench.mjs <页面网址> <输出.json> [每个场景几秒,缺省 6] [场景名片段]
// 只量换模块:前面加 QUEST_SWITCH=0(换走就拆)或 2(留两个),见 quest_scenes.mjs 的 switches。
// 看旧机型那一档的画法有多省:前面加 QUEST_AS='Quest 2'(只改浏览器标识;显卡还是手上这台的,读数要自己折算)。
// 量的是:VrApi 每秒一行的帧率 / 没赶上的帧 / 显卡一帧几毫秒,加上页面里每帧的间隔与主线程用时(挂在 XRFrame.getViewerPose 上,读数攒着最后才取,不打扰画面)。
import fs from 'node:fs'; import path from 'node:path'; import { pathToFileURL } from 'node:url'; import { execFileSync, spawn } from 'node:child_process';

const [url, out, secArg = '6', only = ''] = process.argv.slice(2), sec = Number(secArg) || 6;
if(!url || !out || !process.env.HOROSA_PW_DIR){ console.error('用法:HOROSA_PW_DIR=… node scripts/quest_bench.mjs <页面网址> <输出.json> [秒] [场景]'); process.exit(2); }
const { chromium } = await import(pathToFileURL(path.join(process.env.HOROSA_PW_DIR, 'node_modules/playwright-core/index.mjs')).href);
const adb = (...a)=>execFileSync('adb', a, { encoding: 'utf8' }), port = process.env.HOROSA_QUEST_CDP_PORT || '9333', sleep = (ms)=>new Promise((r)=>setTimeout(r, ms));
const host = new URL(url).host;
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
const tabs = browser.contexts().flatMap((c)=>c.pages()).filter((p)=>p.url().includes(host)), page = tabs[0];
for(const p of tabs.slice(1)){ await p.close().catch(()=>{}); }      // 一个浏览器只许一个沉浸会话:同一站开了两个标签页会抢
if(!page){ console.error(`头显浏览器里没有打开 ${host}`); process.exit(2); }
const cdp = await page.context().newCDPSession(page);
const errors = [];
page.on('pageerror', (e)=>errors.push(`pageerror ${e.message.slice(0, 300)}`));
page.on('console', (m)=>{ if(m.type() === 'error'){ errors.push(m.text().slice(0, 300)); } });
// 探针与逐帧计时都要赶在页面脚本前头(不先开 Page 这一域,登记的脚本不会跑)
await cdp.send('Page.enable');
if(process.env.QUEST_AS){ const ua = await page.evaluate(()=>navigator.userAgent); await cdp.send('Emulation.setUserAgentOverride', { userAgent: ua.replace(/Quest( ?(2|3S?|Pro))?/i, process.env.QUEST_AS) }); }
const { identifier } = await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${(()=>{
	window.__horosaXRProbe = { keepSky: true };
	const P = window.XRFrame && window.XRFrame.prototype;
	if(!P){ return; }
	const raw = P.getViewerPose, log = window.__frames = []; let last = 0;
	P.getViewerPose = function(space){ const now = performance.now(); if(now - last > 4){ last = now; const row = [now, 0]; log.push(row); queueMicrotask(()=>{ row[1] = performance.now() - now; }); } return raw.call(this, space); };
}).toString()})()` });
// 只认浏览器自己那几行:系统外壳也往 VrApi 写帧率(渲染倍数 0.3–0.6,帧率二三十),混进来会把浏览器量低。
// pidof 可能给出好几个进程号,交画面的只有主进程:挑写帧率行最多的那个,一样多挑渲染倍数(SF)高的。换了进程(浏览器重开)也跟着换
const vr = [], seen = new Map(); let tail = '', mine = null;
const whose = ()=>{
	let ids = [];
	try{ ids = adb('shell', 'pidof', 'com.oculus.browser').trim().split(/\s+/).filter(Boolean).map(Number); }catch(e){ /* 一个都没有时 pidof 报 1 */ }
	const able = ids.filter((id)=>seen.has(id)).sort((a, b)=>seen.get(b).lines - seen.get(a).lines || seen.get(b).scale - seen.get(a).scale), got = able.length ? able[0] : null;
	if(got !== mine){ mine = got; console.log(`帧率只看浏览器的进程 ${got}(pidof 给出 ${ids.join('、') || '无'};写过帧率行的:${[...seen].map(([id, x])=>`${id} × ${x.lines} 行、渲染倍数 ${x.scale}`).join(',') || '还没有'})`); }
	return mine;
};
const lc = spawn('adb', ['logcat', '-T', '1', '-s', 'VrApi']);
lc.stdout.on('data', (d)=>{ tail += d; const L = tail.split('\n'); tail = L.pop(); L.forEach((l)=>{ const m = l.match(/^\S+\s+\S+\s+(\d+)\s.*?FPS=(\d+)\/(\d+).*?Stale=(\d+).*?App=([\d.]+)ms.*?GPU%=([\d.]+)(?:.*?SF=([\d.]+))?/); if(!m){ return; } const pid = +m[1], x = seen.get(pid) || { lines: 0, scale: 0 }; seen.set(pid, { lines: x.lines + 1, scale: Math.max(x.scale, +m[7] || 0) }); vr.push({ at: Date.now(), pid, fps: +m[2], stale: +m[4], app: +m[5], gpu: +m[6] }); }); });
const ev = (f, a)=>page.evaluate(f, a), mid = (a, q = 0.5)=>{ const s = [...a].sort((x, y)=>x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : null; };
const rows = [];
// act:量之前要做的那一下(换模块);给了就从按下去那一刻量起,帧率行也从头算 —— 要看的正是头一秒
const cost = async (name, ms = sec * 1000, act = null)=>{
	if(only && !name.includes(only)){ if(act){ await act(); await sleep(1500); } return; }      // 不量也照换,后面的才接得上
	await ev(()=>{ window.__frames.length = 0; if(window.__horosaXRProbe.long){ window.__horosaXRProbe.long(true); } });
	const t = Date.now(); if(act){ await act(); } await sleep(ms);
	const f = await ev(()=>window.__frames.splice(0).map((r)=>[+r[0].toFixed(1), +r[1].toFixed(1)])), pid = whose(), v = vr.filter((x)=>x.pid === pid && x.at > t + (act ? 0 : 900)), slow = await ev(()=>(window.__horosaXRProbe.long ? window.__horosaXRProbe.long() : null)), gap = f.slice(1).map((r, i)=>r[0] - f[i][0]), work = f.map((r)=>r[1]);
	const row = { name, seconds: v.length, fps: mid(v.map((x)=>x.fps)), least: v.length ? Math.min(...v.map((x)=>x.fps)) : null, stale: mid(v.map((x)=>x.stale)), gpuMs: mid(v.map((x)=>x.app)), gpuMost: v.length ? Math.max(...v.map((x)=>x.app)) : null, frames: f.length, gap95: mid(gap, 0.95), gapMost: gap.length ? Math.max(...gap) : null, hitches: gap.filter((x)=>x > 28).length, work: mid(work), work95: mid(work, 0.95), workMost: work.length ? Math.max(...work) : null, staleSum: v.reduce((n, x)=>n + x.stale, 0), pid, slow };
	rows.push(row); fs.writeFileSync(out, JSON.stringify({ rows, errors }, null, 1));
	console.log(`${name}:帧率 ${row.fps}(最低 ${row.least}) · 显卡 ${row.gpuMs} ms(最多 ${row.gpuMost}) · 主线程 ${row.work} ms(95% ${row.work95},最多 ${row.workMost}) · 帧距最长 ${Math.round(row.gapMost)} ms,超过两帧 ${row.hitches} 次`);
	if(act){ const pics = slow ? slow.pictures : [], first = slow ? slow.calls.filter((x)=>x.n === 1) : []; console.log(`  换这一次:没赶上的帧共 ${row.staleSum} · 加载画面最长隔 ${pics.length ? Math.max(...pics.map((x)=>x.gap)) : '?'} ms · 新模块头一帧 ${first.map((x)=>`${x.name} ${x.ms}`).join('、') || '?'} ms`); }
};
const press = async (id, wait = 350)=>{ const got = await ev((id)=>window.__horosaXRProbe.press(id), id); if(got !== id){ throw new Error(`面板上没有 ${id}:${JSON.stringify((await ev(()=>window.__horosaXRProbe.panel()) || { buttons: [] }).buttons.map((b)=>b.id)).slice(0, 700)}`); } await sleep(wait); };
const shut = ()=>ev(()=>window.__horosaXRProbe.openPanel(false));
const ready = (ms = 60000)=>page.waitForFunction(()=>window.__horosaXRProbe && typeof window.__horosaXRProbe.press === 'function', null, { timeout: ms, polling: 100 });      // 按时间查:沉浸里网页自己的逐帧回调可能不走
const { scenes } = await import(pathToFileURL(path.resolve(process.env.QUEST_SCENES || new URL('./quest_scenes.mjs', import.meta.url).pathname)).href);
let bad = 0;
try{
	adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP');
	await page.goto(url, { waitUntil: 'commit', timeout: 60000 });
	// 第一次授权过沉浸的网址会自己进去;没进就替人点一下「进入」
	await ready(25000).catch(async ()=>{
		await cdp.send('Runtime.evaluate', { userGesture: true, awaitPromise: false, expression: `(()=>{ const all = [...document.querySelectorAll('button')], b = all.find((x)=>/^(进入天球|Enter VR|走进天空|Step into the sky)$/.test(x.innerText.trim())); if(b){ b.click(); } return !!b; })()` });
		await ready(60000);
	});
	await sleep(3000);
	await scenes({ page, ev, cost, press, shut, sleep, ready, adb, note: (row)=>{ rows.push(row); fs.writeFileSync(out, JSON.stringify({ rows, errors }, null, 1)); } });
}catch(e){ bad = 1; console.error('停下了:', e.message.slice(0, 900)); }
finally{
	await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier }).catch(()=>{});
	lc.kill(); console.log('报错:', errors.length ? errors.slice(0, 6).join(' | ') : '无'); await browser.close().catch(()=>{});
}
process.exit(bad);
