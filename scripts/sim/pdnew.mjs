// 主限天球新加的一批(一):三种看法与地平扶正、走进捧着的球、锁定后放平、换到南半球的盘;推运页的时间带(拖着找、点一下、手丢了)。
// 方法页、信息卡、停在此刻在 pdpages.mjs。用的盘是先写进本机存储的两张(北京 1985、悉尼 1970),在头显的「命盘」页里载入来换
import { NAME, seed, ballOf, watch, eye as shoot } from './lib/pd.mjs';
import { chartHands } from './lib/chart.mjs';

export default async (k)=>{
	const { check, must, ev, frames, read, until, enter, leave, panelTap, slideTo, panel, has, waitButton, rest, page } = k, { keepBoards, board } = chartHands(k), eye = (name)=>shoot(k, name);
	const pd = async ()=>(await read()).pd, up = (z)=>!!z && z[1] > 0.9995;
	const look = (d)=>ev((d)=>window.__sim.look(d), d);
	const shut = async ()=>{ if((await read()).panel){ await panelTap('close'); } await rest(); };
	const view = async (id)=>{ await panelTap('tab:view'); await panelTap(id); await shut(); await frames(20); };
	await seed(k);
	await keepBoards();
	await enter(NAME);

	await check('主限天球:一进来站在球心,天顶在头顶、地平线齐着眼睛', async ()=>{
		await page.waitForFunction(()=>window.__horosaXRProbe.read().pd.zenith, null, { timeout: 20000 });
		const r = await read(), b = await ballOf(k);
		must(r.view === 'inside' && r.pd.view === 'inside', `看法 ${r.view} / ${r.pd.view}`);
		must(up(r.pd.zenith), `天顶朝着 ${r.pd.zenith}`);
		must(b.rows > 50 && !b.err, `推运没算出来:${JSON.stringify(b)}`);
		await eye('inside-east');
		await look({ x: 1, y: 0.05, z: -0.3 }); await frames(30); await eye('inside-south');
		await look({ x: 0, y: 0.9, z: -0.4 }); await frames(30); await eye('inside-up');
		await look(null); await frames(10);
		return { rows: b.rows, r: +b.r.toFixed(2) };
	});

	await check('主限天球:观测者 = 天顶朝上、从上往下看二十来度;捧在面前 = 天北极朝上;回到球心天顶又在头顶', async ()=>{
		await panelTap('tab:view');
		for(const id of ['view:inside', 'view:orb', 'view:observer']){ must(await has(id), `「视角」没有 ${id}`); }
		await board('panel', 'view');
		await panelTap('view:observer'); await frames(20);
		must(!(await read()).banner, '面板还开着就说了(看不见)');
		await shut(); await frames(20);
		const a = await read(), b = await ballOf(k), told = a.banner;
		must(/观测者|Observer/.test(told), `收起面板后没说观测者是怎么看的:${told}`);
		await eye('observer-told');
		must(a.view === 'observer' && up(a.pd.zenith), `观测者:${a.view} 天顶 ${a.pd.zenith}`);
		must(Math.abs(b.y + 0.455) < 0.06 && Math.abs(-b.z - 1.25) < 0.08, `球心离眼睛 ${JSON.stringify(b)}`);
		await look({ x: b.x, y: b.y, z: b.z }); await frames(30); await eye('observer');
		await look(null);
		await view('view:orb');
		const c = await read(), at = await ballOf(k);
		must(c.view === 'orb' && Math.abs(c.pd.zenith[1] - Math.sin(39.9 * Math.PI / 180)) < 0.02, `捧在面前:${c.view} 天顶 ${c.pd.zenith}`);
		await look({ x: at.x, y: at.y, z: at.z }); await frames(30); await eye('orb');
		await look(null);
		await view('view:inside');
		const d = await read();
		must(d.view === 'inside' && up(d.pd.zenith), `回到球心:${d.view} 天顶 ${d.pd.zenith}`);
		return { observer: [+b.y.toFixed(3), +b.z.toFixed(3)], orb: c.pd.zenith, told };
	});

	// 头一步步挪进球里(每步 4 厘米,走一步的快慢),再站一会儿
	const walkIn = async ()=>{
		const b = await ballOf(k), h = await ev(()=>window.__sim.head()), n = Math.ceil(Math.hypot(b.x, b.y, b.z) / 0.04);
		for(let i = 1; i <= n; i += 1){ await ev(([h, b, f])=>window.__xrdevice.position.set(h.x + b.x * f, h.y + b.y * f, h.z + b.z * f), [h, b, i / n]); await frames(2); }
		await frames(70);
		return h;
	};
	const back = async (h)=>{ await ev((h)=>window.__xrdevice.position.set(h.x, h.y, h.z), h); await frames(10); };
	await check('主限天球:走进捧着的球,全黑了才换成天顶朝上;从观测者走进去不暗、天顶一直朝上', async ()=>{
		await view('view:orb');
		let h = null;
		const a = await watch(k, async ()=>{ h = await walkIn(); });
		must(a.last.v === 'inside' && up(a.last.z), `走进去以后:${JSON.stringify(a.last)}`);
		must(a.most > 0.98 && a.last.dark < 0.02, `没暗透或没亮回来:最黑 ${a.most},最后 ${a.last.dark}`);
		must(a.jumpSeen < 3, `看得见的时候天顶一帧跳了 ${a.jumpSeen}°`);
		await eye('walked-in');
		await back(h);
		await view('view:observer');
		const b = await watch(k, async ()=>{ h = await walkIn(); });
		must(b.last.v === 'inside' && up(b.last.z), `从观测者走进去以后:${JSON.stringify(b.last)}`);
		must(b.most < 0.05, `从观测者走进去也暗了:${b.most}`);
		must(b.jumpSeen < 1, `天顶一帧跳了 ${b.jumpSeen}°`);
		await back(h);
		await view('view:inside');
		return { orb: a, observer: { most: b.most, jump: b.jumpSeen } };
	});

	await check('主限天球:锁着一个点天会转过来,解锁后慢慢放平;载入南半球的盘天顶照样在头顶', async ()=>{
		await look(null);
		await ev(()=>window.__horosaXRProbe.closeCard());
		const sc = await ev(()=>window.__sim.scan({ yaw: [-60, 60], pitch: [15, 60], step: 3 })), pt = sc.hits.find((h)=>h.solid && /^pd:/.test(h.key));
		must(pt, '扫不到点');
		const twice = async ()=>{      // 对准它连捏两下 = 锁定 / 解锁
			const at = await ev((key)=>window.__horosaXRProbe.posOf(key), pt.key);
			await ev((at)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at }), at);
			await frames(6);
			for(let i = 0; i < 2; i += 1){ await ev(()=>window.__sim.pinch('right', 1)); await frames(3); await ev(()=>window.__sim.pinch('right', 0)); await frames(3); }
			await frames(10);
		};
		await twice();
		must((await read()).locked, '没锁上');
		await look({ x: 0.6, y: 0.1, z: -0.8 }); await frames(120);      // 转头:锁着的点跟过来
		const mid = await pd();
		await eye('locked');
		await look(null); await frames(60);
		await twice();
		must(!(await read()).locked, '没解开');
		await rest();
		await frames(300);
		const flat = await pd();
		must(flat.zenith[1] > 0.999, `解锁以后没放平:${flat.zenith}`);
		await ev(()=>window.__horosaXRProbe.closeCard());
		await panelTap('tab:chart'); await panelTap('chart:saved'); await waitButton(/^chart:load:simsouth$/); await panelTap('chart:load:simsouth');
		await page.waitForTimeout(1500);
		await page.waitForFunction(()=>{ const s = window.__horosaXRProbe.read().pd.story; return !s || !/计算|算/.test(s.main); }, null, { timeout: 30000 });
		await shut();
		const s = await pd(), b = await ballOf(k);
		must(up(s.zenith) && !b.err && b.rows > 50, `南半球:天顶 ${s.zenith},${JSON.stringify(b)}`);
		await eye('south-inside');
		await view('view:orb');
		const o = await pd();
		must(Math.abs(o.zenith[1] + Math.sin(33.87 * Math.PI / 180)) < 0.02, `南半球捧在面前,天顶 ${o.zenith}`);
		await view('view:inside');
		await panelTap('tab:chart');
		if(!(await has('chart:saved'))){ await panelTap('chart:back'); }
		await panelTap('chart:saved'); await panelTap('chart:load:simnorth'); await page.waitForTimeout(3000);
		return { point: pt.title, tiltedWhileLocked: mid.zenith[1], south: s.zenith };
	});

	const lit = async ()=>{ const p = await panel(); return p.buttons.filter((b)=>/^pd:row:/.test(b.id) && b.active).map((b)=>Number(b.id.slice(7))); };
	await check('主限天球:推运页的时间带 —— 拖着时名单与说明牌跟着走、天球不动,松手转到那一条;点一下也转;手丢了就当没拖过', async ()=>{
		await panelTap('tab:events');
		await frames(30);
		await board('panel', 'strip'); await eye('strip');
		const p0 = await panel();
		must(p0.buttons.some((b)=>b.id === 'pd:strip') && p0.buttons.filter((b)=>/^pd:row:/.test(b.id)).length === 4, `推运页:${JSON.stringify(p0.buttons.map((b)=>b.id))}`);
		const before = await pd();
		const mid = await slideTo('pd:strip', 0.2, 0.6, { mid: async ()=>{ await frames(20); const r = await pd(), on = await lit(); await board('panel', 'strip-dragging'); await eye('strip-dragging'); return { r, on, notes: (await panel()).notes }; } });
		must(mid.r.preview >= 0 && mid.r.selected === before.selected, `拖着时:${JSON.stringify(mid.r)}`);
		must(mid.on.length === 1 && mid.on[0] === mid.r.preview, `名单亮着的 ${mid.on} ≠ 正拖到的 ${mid.r.preview}`);
		must(mid.r.story && /\d{4}-\d\d-\d\d/.test(mid.r.story.main), `说明牌:${JSON.stringify(mid.r.story)}`);
		const age = Number((/Age (\d+)|(\d+)岁|(\d+) 岁/.exec(mid.r.story.main) || []).slice(1).find(Boolean));
		must(age >= 57 && age <= 63, `拖到六十岁那里,牌上写 ${mid.r.story.main}`);
		const after = await until((r)=>r.pd.preview === -1 && r.pd.selected === mid.r.preview && r.pd.turned > 0.999, 3000, '松手后转到那一条');
		await board('panel', 'strip-released');
		// 点一下(不拖)
		await slideTo('pd:strip', 0.3, 0.3);
		const tapped = await until((r)=>r.pd.selected !== mid.r.preview && r.pd.turned > 0.999, 3000, '点一下转过去');
		await frames(10);
		const t30 = tapped.pd.story && tapped.pd.story.main;
		// 捏着拖到一半,手丢了追踪
		const pt = (f)=>ev((f)=>window.__horosaXRProbe.panelPoint('pd:strip', f), f);
		const aim = async (f)=>{ const at = await pt(f); await ev((at)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at }), at); await frames(3); };
		await aim(0.3); await ev(()=>window.__sim.pinch('right', 1)); await frames(3);
		for(const f of [0.5, 0.7, 0.85]){ await aim(f); }
		const held = await pd();
		must(held.preview >= 0, `没拖起来:${JSON.stringify(held)}`);
		await ev(()=>{ window.__xrdevice.hands.right.connected = false; }); await frames(20);
		const lost = await pd();
		await ev(()=>{ window.__sim.pinch('right', 0); window.__xrdevice.hands.right.connected = true; }); await frames(20);
		must(lost.preview === -1 && lost.selected === tapped.pd.selected, `手丢了以后:${JSON.stringify(lost)}`);
		await rest();
		return { dragged: mid.r.story.main, note: mid.notes, tapped: t30, released: after.pd.story && after.pd.story.main };
	});

	await check('主限天球:时间带上拖四秒,帧跟得上', async ()=>{
		await shut();
		await k.cost('主限天球 · 静看', 3000);
		await panelTap('tab:events');
		await k.cost('主限天球 · 推运页开着', 3000);
		const at = await ev(()=>[0.05, 0.95].map((f)=>window.__horosaXRProbe.panelPoint('pd:strip', f)));
		await ev((p)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at: p }), at[0]); await frames(3);
		await ev(()=>window.__sim.pinch('right', 1)); await frames(3);
		await ev(([a, b])=>{ const t0 = performance.now(), s = window.__xrdevice.activeSession; window.__dragOn = true; const f = ()=>{ if(!window.__dragOn){ return; } const k = 0.5 - 0.5 * Math.cos((performance.now() - t0) / 700); window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at: { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k } }); s.requestAnimationFrame(f); }; f(); }, at);
		await k.cost('主限天球 · 一直拖着时间带', 4000);
		await ev(()=>{ window.__dragOn = false; }); await ev(()=>window.__sim.pinch('right', 0)); await frames(10);
		await shut();
		const [still, open, drag] = k.report.profile.slice(-3);
		must(drag.busy < 12, `拖着时一帧要 ${drag.busy} 毫秒`);
		return { still: still.busy, open: open.busy, drag: drag.busy, p95: drag.p95 };
	});
	await leave();
};
