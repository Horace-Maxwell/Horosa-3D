// 3D 星盘的时间:时间拖杆(捧着、站在里面)、抓着太阳拖、手柄底下那块日期牌、拇指点一下先停住、走过的路与日行迹
import { chartHands } from './lib/chart.mjs';

export default async (k)=>{
	const { check, must, ev, frames, panelTap, panel, slideTo, enter, leave, click, rest, read, snap, page, cost } = k;
	const h = chartHands(k), { chart, view, close, deg } = h;
	await h.keepBoards();
	await enter('3D 星盘');
	await cost('3D 星盘 · 静看');
	const thumb = async ()=>{ await ev(()=>window.__sim.gesture('right', 'tap', 1)); await frames(1); await ev(()=>window.__sim.gesture('right', 'tap', 0)); await page.waitForTimeout(700); await frames(4); };
	const value = async (id)=>(await panel()).buttons.find((b)=>b.id === id).value;

	await check('捧在面前:时间拖杆拖到 +6 小时,回到起盘时刻又回正中', async ()=>{
		await view('orb');
		await panelTap('tab:time'); await panelTap('ball:drag');
		await h.board('panel', 'time-drag');
		await slideTo('ball:track:time', 0.5, 0.625);
		await page.waitForTimeout(600);
		const a = await chart(), v = await value('ball:track:time');
		must(Math.abs(a.offset - 6) < 0.25, `offset ${a.offset}`);
		await h.board('panel', 'time-drag-6h');
		if(!(await k.has('ball:play:origin'))){ await panelTap('ball:back'); }
		await panelTap('ball:play:origin'); await page.waitForTimeout(1500);
		const b = await chart();
		if(!(await k.has('ball:track:time'))){ await panelTap('ball:drag'); }
		const w = await value('ball:track:time');
		must(Math.abs(b.offset) < 1e-6 && Math.abs(w - 0.5) < 1e-6, `没回正中:${b.offset} ${w}`);
		await close();
		return { offset: a.offset, value: v };
	});
	await check('站在里面:很快地拖时间,眼前只暗一次就亮回来,最后停在松手的那一刻', async ()=>{
		await view('inside');
		await panelTap('tab:time');
		if(!(await k.has('ball:track:time'))){ await panelTap('ball:drag'); }
		await ev(()=>{ const P = window.__horosaXRProbe, log = []; window.__dk = { log, on: true }; const f = ()=>{ if(!window.__dk.on){ return; } log.push([performance.now(), P.dark(), P.chart().offset]); window.__xrdevice.activeSession.requestAnimationFrame(f); }; f(); });
		await slideTo('ball:track:time', 0.5, 0.75);
		await page.waitForTimeout(1300);
		const r = await ev(()=>{ window.__dk.on = false; const l = window.__dk.log; let ups = 0, was = false, gap = 0; l.forEach((x, i)=>{ const d = x[1] > 0.05; if(d && !was){ ups += 1; } was = d; if(i){ gap = Math.max(gap, x[0] - l[i - 1][0]); } }); return { ups, most: Math.max(...l.map((x)=>x[1])), end: l[l.length - 1][1], gap: Math.round(gap) }; });
		const c = await chart(), v = await value('ball:track:time');
		must(r.ups <= 1 && r.end < 0.01, `忽明忽暗:${JSON.stringify(r)}`);
		must(Math.abs(c.offset - (v - 0.5) * 48) < 0.05 && Math.abs(c.offset - 12) < 0.4, `停在 ${c.offset},拖杆 ${v}`);
		if(!(await k.has('ball:play:origin'))){ await panelTap('ball:back'); }
		await panelTap('ball:play:origin'); await page.waitForTimeout(1500); await close();
		return { ...r, offset: c.offset };
	});
	await check('捏住太阳停一下再拖:时刻跟着走、松手留住;短短一捏照旧开它的卡', async ()=>{
		// 太阳在不在天上看盘:转头去找它
		const at = async ()=>ev(()=>({ dir: window.__horosaXRProbe.dirOf('b:Sun'), pos: window.__horosaXRProbe.posOf('b:Sun') }));
		await view('orb');
		await panelTap('tab:find'); await panelTap('ball:findcat:body'); await panelTap('ball:find:b:Sun');
		await h.faced('b:Sun'); await close();
		const hit = await ev((d)=>window.__horosaXRProbe.pick(d, 1), (await at()).dir);      // 指一下它:探针只认得指过的
		await ev(()=>window.__horosaXRProbe.closeCard()); await frames(20);
		const s = await at();
		must(hit && hit.key === 'b:Sun', `太阳指不到:${JSON.stringify(hit)}`);
		await click(s.dir, s.pos);
		must((await read()).selected === 'b:Sun', `短捏没开太阳的卡:${(await read()).selected}`);
		await ev(()=>window.__horosaXRProbe.closeCard()); await frames(20);
		const before = await chart(), from = await at();
		await ev(([d, at])=>window.__sim.place('right', d, { at }), [from.dir, from.pos]); await frames(6);
		await ev(()=>window.__sim.pinch('right', 1));
		await page.waitForTimeout(600); await frames(4);
		let mid = null;
		// 手瞄着的那一点在球面上慢慢往右挪 16 厘米
		for(let i = 1; i <= 32; i += 1){ await ev(([d, at, x])=>window.__sim.place('right', d, { at: { ...at, x: at.x + x } }), [from.dir, from.pos, 0.005 * i]); await frames(1); }
		await frames(6);
		mid = await chart();
		await snap('sun-dragging');
		await ev(()=>window.__sim.pinch('right', 0)); await frames(20); await page.waitForTimeout(500);
		const after = await chart();
		await rest();
		must(mid.dragging, `没在拖:${JSON.stringify(mid)}`);
		must(Math.abs(mid.offset - before.offset) > 0.2, `时刻没走:${before.offset} → ${mid.offset}`);
		must(!after.dragging && Math.abs(after.offset - mid.offset) < 0.2, `松手没留住:${mid.offset} → ${after.offset}`);
		await panelTap('tab:time'); await panelTap('ball:play:origin'); await page.waitForTimeout(1200); await close();
		return { moved: +(after.offset - before.offset).toFixed(2) };
	});
	await check('日期牌:起盘时刻不出来;放着走时在,走得不勤;开着面板时收起', async ()=>{
		const a = await chart(); await page.waitForTimeout(1200);
		must(!a.plate && (await chart()).painted === a.painted, `起盘时刻就有牌,或者还在一遍遍画:${JSON.stringify([a.plate, a.painted])}`);
		await panelTap('tab:time'); await panelTap('ball:play:two'); await page.waitForTimeout(400);
		must(!(await chart()).plate, '开着面板时牌还在');
		await close(); await page.waitForTimeout(600);
		const b = await chart(); await snap('plate-playing');
		await page.waitForTimeout(3000);
		const c = await chart();
		must(b.plate && c.plate && c.plateText !== b.plateText, `牌没走:${b.plateText} → ${c.plateText}`);
		must((c.painted - b.painted) / 3 <= 4.6, `三秒重画 ${c.painted - b.painted} 回`);
		return { text: [b.plateText, c.plateText], painted: c.painted - b.painted };
	});
	await check('放着走时拇指点一下:先停住,不换看法;再点一下才换', async ()=>{
		const a = await read(); must((await chart()).playing, '没在走');
		await thumb();
		const b = await read(); must(!(await chart()).playing && b.view === a.view, `${a.view} → ${b.view}`);
		await thumb(); await frames(60);
		const c = await read(); must(c.view !== a.view, '再点一下没换看法');
		await thumb(); await frames(60);
		await panelTap('tab:time'); await panelTap('ball:play:origin'); await page.waitForTimeout(1200); await close();
		return { view: [a.view, b.view, c.view] };
	});
	await check('木星走过的路 + 日行迹,一秒一月放 10 秒再停:停下来线不闪;转到太阳那面看一眼', async ()=>{
		await view('orb');
		const on = async (id)=>(await panel()).buttons.find((b)=>b.id === id);
		await panelTap('tab:show');
		for(const id of ['ball:layer:trail', 'ball:layer:analemma']){ const b = await on(id); must(b, `没有 ${id}`); if(!b.active){ await panelTap(id); } }
		await panelTap('tab:find'); await panelTap('ball:findcat:body'); await panelTap('ball:find:b:Jupiter'); await h.faced('b:Jupiter');
		await panelTap('tab:time'); await panelTap('ball:play:month'); await close();
		await cost('3D 星盘 · 路与日行迹 + 一秒一月', 5000);
		await page.waitForTimeout(4000);
		// 逐帧记画了多少段线:停下来的前后不许掉到没有路的样子
		await ev(()=>{ const P = window.__horosaXRProbe, log = []; window.__ln = { log, on: true }; const f = ()=>{ if(!window.__ln.on){ return; } log.push(P.chart().lines); window.__xrdevice.activeSession.requestAnimationFrame(f); }; f(); });
		await panelTap('tab:time'); await panelTap('ball:play:stop'); must(!(await chart()).playing, '点了「暂停」还在走'); await close(); await page.waitForTimeout(3000);
		const l = await ev(()=>{ window.__ln.on = false; const x = window.__ln.log, s = [...x].sort((a, b)=>a - b); return { min: s[0], mid: s[s.length >> 1], max: s[s.length - 1], n: x.length }; });
		await snap('trail-analemma');
		await panelTap('tab:find'); await panelTap('ball:findcat:body'); await panelTap('ball:find:b:Sun'); await h.faced('b:Sun'); await close();
		await ev(()=>window.__horosaXRProbe.closeCard()); await frames(40); await h.eye('analemma-sun', [0.25, 0.2, 0.5, 0.6]);
		const c = await chart();
		must(l.min > l.mid * 0.85, `线少过一截:${JSON.stringify(l)}`);
		await panelTap('tab:time'); await panelTap('ball:play:origin'); await page.waitForTimeout(1200);
		await panelTap('tab:show'); await panelTap('ball:layer:trail'); await panelTap('ball:layer:analemma'); await close();
		await ev(()=>window.__horosaXRProbe.closeCard());
		return { ...l, offset: Math.round(c.offset / 24) };
	});
	await leave();
};
