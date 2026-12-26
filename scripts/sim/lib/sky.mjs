// 天文馆几组共用的手脚(不是一组检查:只认上一级目录里的 .mjs)
import fs from 'node:fs';
import path from 'node:path';

export function skyHands(k){
	const { page, context, LANG, HAN, must, snap, ev, frames, panelTap, panel, tapAll } = k, outDir = process.argv[6], zh = LANG !== 'en';
	let n = 0;
	// 面板、信息卡画在画布上:进沉浸以前先叫一次 keep(),之后 board('panel' / 'card', 名字) 把那张画布原样存一张 —— 看排版用,比眼前拍的清楚
	const keep = ()=>ev(()=>{
		if(window.__boards){ return; }
		window.__boards = [];
		const raw = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = function(...a){ if(a[0] === '2d' && !window.__boards.includes(this)){ window.__boards.push(this); } return raw.apply(this, a); };
		const C = CanvasRenderingContext2D.prototype, wipe = C.clearRect;      // 每回重画都先擦一遍:记下最近画的是哪一张
		C.clearRect = function(...a){ this.canvas.__at = performance.now(); return wipe.apply(this, a); };
	});
	const board = async (name, kind = 'panel')=>{
		await page.waitForTimeout(250);
		const url = await ev((kind)=>{
			const c = window.__boards.filter((x)=>(kind === 'card' ? x.width === 1120 && x.height > 1500 : x.width === 1600 && x.height === 1000)).sort((a, b)=>(a.__at || 0) - (b.__at || 0)).pop();
			if(!c){ return null; }
			const o = document.createElement('canvas'); o.width = c.width; o.height = c.height;
			const g = o.getContext('2d'); g.fillStyle = '#05070c'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c, 0, 0);
			return o.toDataURL('image/png');
		}, kind);
		must(url, `没有${kind}的画布`);
		n += 1;
		fs.writeFileSync(path.join(outDir, `b${String(n).padStart(2, '0')}-${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
		if(kind !== 'panel'){ return; }
		const p = await panel();
		must(p.height <= 1000, `${name}:面板高 ${p.height}`);
		if(!zh){ const bad = p.buttons.filter((b)=>!/^(lang|profile):/.test(b.id) && HAN.test(`${b.label}${b.sub}`)).map((b)=>`${b.label} ${b.sub}`).concat(p.notes.filter((t)=>HAN.test(t))); must(!bad.length, `${name} 有中文:${bad}`); }
	};
	// 做一件事,看主线程上一件一件的活各实际用了多少 CPU(浏览器自己的跟踪):别的程序抢走的、等显卡的都不算 —— 机器忙时墙钟时间信不得。
	// 一件超过十二毫秒就不通过(头显慢四到六倍,那就是看得见的一顿)。返回最长的三件
	const LONG_MS = 12;
	const busy = async (label, act)=>{
		const cdp = await context.newCDPSession(page), got = [];
		cdp.on('Tracing.dataCollected', (e)=>got.push(...e.value));
		await cdp.send('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { includedCategories: ['devtools.timeline', 'disabled-by-default-devtools.timeline'] } });
		await act();
		const done = new Promise((r)=>{ cdp.once('Tracing.tracingComplete', r); });
		await cdp.send('Tracing.end');
		await done;
		await cdp.detach();
		const mains = new Set(got.filter((e)=>e.ph === 'M' && e.name === 'thread_name' && /CrRendererMain/.test(e.args.name)).map((e)=>`${e.pid}/${e.tid}`)), by = new Map();
		got.filter((e)=>e.ph === 'X' && mains.has(`${e.pid}/${e.tid}`)).forEach((e)=>{ const at = `${e.pid}/${e.tid}`; by.set(at, (by.get(at) || []).concat([e])); });
		const all = [...by.values()].sort((a, b)=>b.length - a.length)[0] || [], tasks = all.filter((e)=>e.name === 'RunTask').sort((a, b)=>(b.tdur || 0) - (a.tdur || 0)), ms = (v)=>+((v || 0) / 1000).toFixed(1);
		must(tasks.length > 20, `${label}:没量到(${tasks.length} 件活)`);
		const why = (t)=>all.filter((e)=>e !== t && e.ts >= t.ts && e.ts < t.ts + t.dur && /GC|FunctionCall|TimerFire|FireAnimationFrame|Compile|Evaluate|Layout|Paint/.test(e.name)).sort((a, b)=>b.dur - a.dur).slice(0, 4).map((e)=>`${e.name}${e.args && e.args.data && e.args.data.functionName ? ` ${e.args.data.functionName}` : ''} ${ms(e.tdur || e.dur)}`).join(', ');
		console.log(`  ${label}:最长的几件活用 CPU ${tasks.slice(0, 5).map((t)=>ms(t.tdur)).join(' / ')} ms(墙钟最长 ${ms(Math.max(...tasks.map((t)=>t.dur)))})`);
		tasks.slice(0, 1).forEach((t)=>console.log(`    ${why(t)}`));
		must(ms(tasks[0].tdur) <= LONG_MS, `${label}:有一件活用了 ${ms(tasks[0].tdur)} 毫秒 CPU:${why(tasks[0])}`);
		return tasks.slice(0, 3).map((t)=>ms(t.tdur));
	};
	// 「拨到某一刻」:一格格敲年月日时分(秒)
	const typeWhen = (t)=>tapAll(Array.from(t).map((c)=>`sky-at:n:${c}`));
	const goWhen = async (t)=>{ await panelTap('tab:time'); await panelTap('sky-at:when'); await typeWhen(t); await panelTap('sky-at:go'); await page.waitForTimeout(1000); };
	// 提示板上依次说过些什么
	const listen = ()=>ev(()=>{ window.__heard = []; clearInterval(window.__ear); window.__ear = setInterval(()=>{ const P = window.__horosaXRProbe, b = P && P.read ? P.read().banner : ''; if(b && b !== window.__heard[window.__heard.length - 1]){ window.__heard.push(b); } }, 40); });
	const heard = ()=>ev(()=>window.__heard.slice());
	const sky = ()=>ev(()=>{ const s = window.__horosaXRProbe.sky(); return { jd: s.jd, lst: s.lst, status: s.status, stars: s.stars, limit: s.limit, lensFill: s.lensFill, why: s.why, sunAlt: s.sunAlt, photos: s.photos }; });
	const texts = async ()=>(await panel()).texts, line = async (re)=>(await texts()).find((t)=>re.test(t)) || '';
	const button = async (id)=>(await panel()).buttons.find((b)=>b.id === id) || null;
	void snap; void frames;
	return { zh, keep, board, busy, typeWhen, goWhen, listen, heard, sky, texts, line, button };
}
