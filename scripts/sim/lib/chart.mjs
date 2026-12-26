// 3D 星盘几组共用的手脚(不是一组检查:只认上一级目录里的 .mjs)
import fs from 'node:fs';
import path from 'node:path';

export function chartHands(k){
	const { page, ev, frames, panelTap, panel, must, read, rest, report } = k, outDir = process.argv[6];
	const chart = ()=>ev(()=>window.__horosaXRProbe.chart());
	const settle = (want)=>page.waitForFunction((w)=>{ const c = window.__horosaXRProbe.chart(); return c && !c.swapping && (w.look === undefined || c.look === w.look) && (w.centre === undefined || c.centre === w.centre); }, want, { timeout: 30000 });
	const look = async (id)=>{ if((await chart()).look === id){ return; } await panelTap('tab:show'); await panelTap(`ball:look:${id}`); await settle({ look: id }); await frames(60); };
	const view = async (id)=>{ await panelTap('tab:view'); await panelTap(`view:${id}`); await frames(80); must((await read()).view === id, `没换成 ${id}`); };
	const card = ()=>ev(()=>window.__horosaXRProbe.card());
	const close = async ()=>{ await panelTap('close'); await rest(); };
	// 转过去看:3D 星盘这边读到的是「还在转吗」。浑天仪的星体写成 b:、简洁画法写成 p:,是同一颗
	const same = (a, b)=>!!a && !!b && (a === b || `${a}`.replace(/^[bxp]:/, '') === `${b}`.replace(/^[bxp]:/, ''));
	const faced = async (key)=>{
		await page.waitForFunction(()=>!window.__horosaXRProbe.face(), null, { timeout: 30000 });
		const at = (await chart()).look === 'plain' ? key.replace(/^[bx]:/, 'p:') : key;
		// 捧在面前时转的是球,不报「还在转」:等它自己停稳。按画了几帧数,不按钟数:机器忙时几百毫秒不出一帧,看着像停了
		let off = await k.offAhead(at);
		for(let i = 0, still = 0; i < 60 && still < 3; i += 1){ await frames(8); const now = await k.offAhead(at); still = off !== null && now !== null && Math.abs(now - off) < 0.02 ? still + 1 : 0; off = now; }
		must(off !== null && off < 2, `${key} 没转到正前方:差 ${off}°`);
		return +off.toFixed(2);
	};
	const deg = (a, b)=>Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))) * 180 / Math.PI;

	// 面板、信息卡画在画布上:进沉浸以前先叫一次 keepBoards(),之后 board('panel' / 'card', 名字) 把那张画布原样存成图(比从眼前拍的清楚,看排版用)
	const keepBoards = ()=>ev(()=>{
		if(window.__boards){ return; }
		window.__boards = [];
		const raw = HTMLCanvasElement.prototype.getContext;
		HTMLCanvasElement.prototype.getContext = function(...a){
			const g = raw.apply(this, a);
			if(g && a[0] === '2d' && (this.width === 1600 || this.width === 1120) && !window.__boards.includes(this)){
				window.__boards.push(this);
				const text = g.fillText;
				g.fillText = function(...b){ g.canvas.__at = performance.now(); return text.apply(this, b); };      // 换模块就换一张新画布、拖杆还留一张擦底用的旧图:挂在眼前的是最近写过字的那张
			}
			return g;
		};
	});
	let n = 0;
	const board = async (kind, name)=>{
		await page.waitForTimeout(250);
		const url = await ev((kind)=>{ const c = window.__boards.filter((x)=>(kind === 'card' ? x.width === 1120 && x.height > 1500 : x.width === 1600 && x.height === 1000)).sort((x, y)=>(y.__at || 0) - (x.__at || 0))[0];
			 if(!c){ return null; }
			const o = document.createElement('canvas'), h = c.height; o.width = c.width; o.height = h; const g = o.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#05070c'; g.fillRect(0, 0, o.width, h); g.drawImage(c, 0, 0); return o.toDataURL('image/png'); }, kind);
		if(!url){ console.log(`  没有 ${kind} 的画布`); return; }
		n += 1;
		fs.writeFileSync(path.join(outDir, `b${String(n).padStart(2, '0')}-${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
	};

	// 眼前的画面原样存一张(截网页的话画布被压扁)。at = [左, 上, 宽, 高],各占几成:只要中间一块,放大看
	const eye = async (name, at = [0, 0, 1, 1])=>{
		const url = await ev((at)=>new Promise((res)=>{ window.__xrdevice.activeSession.requestAnimationFrame(()=>{ const layer = window.__xrdevice.activeSession.renderState.baseLayer, c = layer ? layer.context.canvas : [...document.querySelectorAll('.quest-stage canvas')].sort((x, y)=>y.width * y.height - x.width * x.height)[0], o = document.createElement('canvas'), w = c.width * at[2], h = c.height * at[3]; o.width = w; o.height = h; const g = o.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.drawImage(c, c.width * at[0], c.height * at[1], w, h, 0, 0, w, h); res(o.toDataURL('image/png')); }); }), at);
		n += 1;
		fs.writeFileSync(path.join(outDir, `e${String(n).padStart(2, '0')}-${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
	};

	// 做一件事的前后,主线程最长一口气忙了多久、忙的是谁(采样;连着不歇的一截算一口气)
	const spike = async (label, act, ms = 900)=>{
		const cdp = await page.context().newCDPSession(page);
		await cdp.send('Profiler.enable');
		await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
		await cdp.send('Profiler.start');
		await act();
		await page.waitForTimeout(ms);
		const { profile } = await cdp.send('Profiler.stop');
		await cdp.detach();
		const byId = new Map(profile.nodes.map((x)=>[x.id, x])), up = new Map();
		profile.nodes.forEach((x)=>(x.children || []).forEach((c)=>up.set(c, x.id)));
		const nameOf = (x)=>`${x.callFrame.functionName || '匿名'} ${x.callFrame.url.split('/').pop()}:${x.callFrame.lineNumber + 1}:${x.callFrame.columnNumber + 1}`;
		const runs = [];
		let run = null, t = 0;
		profile.samples.forEach((id, i)=>{
			const dt = profile.timeDeltas[i] / 1000, x = byId.get(id), f = x.callFrame.functionName;
			t += dt;
			// getParameter:模拟头显每帧问一次画布状态,在软件显卡上等于等它画完,真机没有这一下
			if(f === 'getParameter'){ return; }
			if(f === '(idle)' || f === '(root)' || f === '(program)'){ run = null; return; }
			if(!run){ run = { at: t, ms: 0, self: new Map(), all: new Map() }; runs.push(run); }
			run.ms += dt;
			run.self.set(nameOf(x), (run.self.get(nameOf(x)) || 0) + dt);
			const seen = new Set();
			for(let q = id; q !== undefined; q = up.get(q)){ const nm = nameOf(byId.get(q)); if(!seen.has(nm)){ seen.add(nm); run.all.set(nm, (run.all.get(nm) || 0) + dt); } }
		});
		runs.sort((a, b)=>b.ms - a.ms);
		const top = runs.slice(0, 3).map((r)=>({ at: Math.round(r.at), ms: +r.ms.toFixed(1), self: [...r.self].sort((a, b)=>b[1] - a[1]).slice(0, 5).map(([a, b])=>`${b.toFixed(1)} ${a}`), all: [...r.all].sort((a, b)=>b[1] - a[1]).filter(([a])=>!/^\(root\)/.test(a)).slice(0, 14).map(([a, b])=>`${b.toFixed(1)} ${a}`) }));
		report.spikes = [...(report.spikes || []), { label, top }];
		console.log(`  一口气最长 ${label}:${top.map((r)=>`${r.ms} ms`).join(' / ')}`);
		if(top[0] && top[0].ms > 10){ console.log(`      自己:${top[0].self.join(' | ')}`); console.log(`      一路:${top[0].all.join(' | ')}`); }
		return top;
	};
	return { chart, settle, look, view, card, close, deg, same, faced, keepBoards, board, eye, spike };
}
