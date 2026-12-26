// 主限天球新加的一批(二):停在半路报出历时与各星自行、银白字形点得开、信息卡开在离今天最近的那条并一点就播、
// 自定义度数敲数字、扩展整组全选清空、各项说明与色点;每一页存一张板面图。中英文都能跑
import { NAME, seed, ballOf, eye as shoot } from './lib/pd.mjs';
import { chartHands } from './lib/chart.mjs';

export default async (k)=>{
	const { check, must, ev, frames, read, until, enter, leave, panelTap, panel, has, waitButton, cardTap, click, rest, page, LANG, HAN } = k;
	const { keepBoards, board, spike } = chartHands(k), eye = (name)=>shoot(k, name), en = LANG === 'en';
	const say = (zh, e)=>(en ? e : zh);
	const pd = async ()=>(await read()).pd, card = ()=>ev(()=>window.__horosaXRProbe.card());
	const shut = async ()=>{ if((await read()).panel){ await panelTap('close'); } await rest(); };
	const thumb = async ()=>{ await ev(()=>window.__sim.gesture('right', 'tap', 1)); await frames(1); await ev(()=>window.__sim.gesture('right', 'tap', 0)); await page.waitForTimeout(600); await frames(4); };
	const notes = async ()=>(await panel()).notes.join(' ');
	// 一页:不超高、英文界面没有中文,存一张板面图
	const page1 = async (name)=>{
		await frames(12);
		const p = await panel(), bad = en ? p.buttons.filter((b)=>!/^(lang|profile):/.test(b.id) && HAN.test(`${b.label}${b.sub}`)).map((b)=>`${b.label} ${b.sub}`).concat(p.notes.filter((t)=>HAN.test(t))) : [];
		await board('panel', name);
		must(p.height <= 1000, `${name}:面板高 ${p.height}`);
		must(!bad.length, `${name} 有中文:${bad}`);
		must(!p.notes.concat(p.buttons.map((b)=>`${b.label}${b.sub}`)).some((t)=>/undefined|NaN/.test(t)), `${name} 有坏字:${p.notes}`);
		return p;
	};
	// 改了口径:等这一回算完
	const settled = async (what)=>{
		const t0 = Date.now();
		await page.waitForTimeout(400);
		for(;;){ const b = await ballOf(k); if(b && !b.loading){ must(!b.err, `${what}:${b.err}`); return { rows: b.rows, ms: Date.now() - t0 }; } must(Date.now() - t0 < 40000, `${what}:算了四十秒还没完`); await page.waitForTimeout(150); }
	};
	const points = (yaw = [-180, 177])=>ev((yaw)=>window.__sim.scan({ yaw, pitch: [-20, 75], step: 3 }), yaw);
	const open = async (h)=>{      // 转头对着它点开
		await ev((d)=>window.__sim.look(d), h.dir); await frames(20);
		const [dir, at] = await ev((key)=>[window.__horosaXRProbe.dirOf(key), window.__horosaXRProbe.posOf(key)], h.key);
		await click(dir || h.dir, at); await frames(20);
	};

	await seed(k);
	await keepBoards();
	await enter(NAME);
	await page.waitForFunction(()=>window.__horosaXRProbe.read().pd.zenith, null, { timeout: 20000 });
	await settled('开场');

	await check('主限天球:没在看哪条时点开一个方向多的点,卡片开在离今天最近的那一页;一颗键就播那条,亮着的看得见', async ()=>{
		const sc = await points(), cand = sc.hits.map((h)=>({ ...h, n: Number((/(\d+)/.exec(h.kicker || '') || [])[1] || 0) })).filter((h)=>h.dir && h.solid && /^pd:N_(Sun|Moon|Mercury|Venus|Mars|Jupiter|Saturn)_0$/.test(h.key)).sort((a, b)=>b.n - a.n)[0];      // 日月五星:停在半路时才有自己走了多远
		must(cand && cand.n > 8, `找不到方向多的点:${JSON.stringify(cand)}`);
		await spike('头一回打开信息卡', ()=>open(cand));
		const r = await read();
		must(r.selected === cand.key, `没点开:${r.selected}`);
		const c = await card(), near = new RegExp(say('离今天最近$', 'nearest to today$'));
		await board('card', 'card-near'); await eye('card-near');
		must(c.list && c.list.page > 0, `没翻到中间那页:${JSON.stringify(c.list)}`);
		must(c.list.subs.filter((s)=>near.test(s)).length === 1, `这一页没标出最近的:${c.list.subs}`);
		must(!c.overflow && !c.list.subs.concat(c.list.lines).some((t)=>/…/.test(t)), `卡片越界或有截断:${JSON.stringify(c.list)}`);
		if(en){ must(!HAN.test(JSON.stringify([c.title, c.rows, c.list])), `卡片上有中文:${JSON.stringify(c)}`); }
		const year = Number((/(\d{4})/.exec(c.list.subs.find((s)=>near.test(s))) || [])[1]);
		must(Math.abs(year - new Date().getFullYear()) < 4, `离今天最近的是 ${year} 年`);
		await cardTap('card:item:near');
		await until((x)=>x.pd.selected >= 0 && x.pd.playing, 3000, '播起来');
		await frames(20);
		const d = await card();
		await board('card', 'card-playing'); await eye('card-playing');
		must(d.list.active >= 0 && d.list.page === c.list.page, `正播的不在这一页:${JSON.stringify(d.list)}`);
		return { point: cand.title, n: cand.n, page: `${c.list.page + 1}/${c.list.pages}`, year };
	});

	await check('主限天球:停在半路,说明牌与信息卡写出历时与各星自己走了多远;接着走就收起', async ()=>{
		let s = await pd();
		if(!s.playing){ await cardTap('card:item:near'); await until((x)=>x.pd.playing, 3000, '播起来'); }
		await until((x)=>x.pd.turned > 0.25, 6000, '走到半路');
		await thumb();
		s = await pd();
		must(s.held && s.turned < 0.98, `没停在半路:${JSON.stringify(s)}`);
		await frames(20);
		s = await pd();
		await eye('paused'); await board('card', 'card-paused');
		must(new RegExp(say('停在此刻$', 'paused$')).test(s.story.sub) && s.story.more, `说明牌:${JSON.stringify(s.story)}`);
		const c = await card();
		must(c.rows.some((x)=>x.startsWith(say('自己又走了', 'Own motion'))), `信息卡没写自行:${c.rows}`);
		await thumb();
		const go = await pd();
		must(!go.held && !go.story.more, `接着走没收起:${JSON.stringify(go.story)}`);
		await until((x)=>!x.pd.playing, 15000, '走完');
		return { sub: s.story.sub, more: s.story.more };
	});

	await check('主限天球:开着复合运动、停在一条推运上,银白字形指得到、点得开,写着它自己走了多远', async ()=>{
		await ev(()=>window.__horosaXRProbe.closeCard());
		await panelTap('tab:show');
		do{ await panelTap('toggle:trueMotion'); }while(!(await panel()).buttons.find((b)=>b.id === 'toggle:trueMotion').active);
		await page1('show-truemotion');
		must((await notes()).includes(say('银白的字形', 'Silver glyphs')), `没解释银白字形:${await notes()}`);
		// 看远一点的一条:各星自己走开得多,字形不贴着本体
		await panelTap('tab:events');
		const at = await ev(()=>window.__horosaXRProbe.panelPoint('pd:strip', 0.92));
		await ev((at)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at }), at); await frames(4); await ev(()=>window.__sim.pinch('right', 1)); await frames(3); await ev(()=>window.__sim.pinch('right', 0)); await frames(60);
		await shut();
		const sc = await points(), real = sc.hits.filter((h)=>/~$/.test(h.key) && h.dir);
		must(real.length, `一个银白字形也指不到:${sc.hits.slice(0, 12).map((h)=>h.key)}`);
		must(real.every((h)=>h.kicker === say('星的真实位置', 'True position')), `名牌:${real[0].kicker}`);
		const pick = real.find((h)=>h.solid) || real[0];
		await open(pick);
		const r = await read(), c = await card();
		await board('card', 'card-true'); await eye('silver');
		must(r.selected === pick.key, `点开的是 ${r.selected},点的是 ${pick.key}`);
		must(c.rows.some((x)=>x.startsWith(say('自己又走了', 'Own motion'))), `卡上没写:${c.rows}`);
		await ev(()=>window.__horosaXRProbe.closeCard()); await ev(()=>window.__sim.look(null));
		return { found: real.length, title: pick.title, rows: c.rows };
	});

	await check('主限天球:「显示」「参考圈」「方法」各页说明在、排得下', async ()=>{
		await spike('头一回开推运页', ()=>panelTap('tab:events')); await page1('events');
		await panelTap('tab:show'); await page1('show');
		for(const t of ['houses', 'aspect', 'autoReset', 'focus']){ await panelTap(`toggle:${t}`); await frames(4); if(t === 'houses'){ must((await notes()).includes(say('十二宫首', 'twelve cusps')), `宫位的说明:${await notes()}`); await page1('show-houses'); } }
		for(const t of ['focus', 'autoReset', 'aspect', 'houses']){ await panelTap(`toggle:${t === 'focus' ? 'all' : t}`); }
		await panelTap('toggle:focus');
		await panelTap('tab:circles'); await page1('circles');
		must((await notes()).includes(say('色点', 'dots match')), `参考圈的说明:${await notes()}`);
		await spike('头一回开方法页', ()=>panelTap('tab:find')); await page1('method-school');
		for(const c of ['arc', 'key', 'frame', 'way', 'more', 'fine']){ await panelTap(`pd:cat:${c}`); await page1(`method-${c}`); if(c === 'arc'){ must((await notes()).includes(say('决定主限弧', 'arc')), `弧算法的说明:${await notes()}`); } }
		const fine = (await panel()).buttons.filter((b)=>/^pd:set:fine:/.test(b.id));
		await panelTap(fine[0].id); await settled('改一项取点'); await page1('method-fine-tapped');
		await panelTap(fine[0].id); await settled('改回来');
		return { fine: fine.length };
	});

	await check('主限天球:自定义度数敲 0.9856,超出范围不收', async ()=>{
		await panelTap('tab:find'); await panelTap('pd:cat:key');
		for(let i = 0; i < 6 && !(await has('pd:set:key:User')); i += 1){ await panelTap('pd:turn:1'); }
		await panelTap('pd:set:key:User'); await settled('换成自定义'); await page1('rate-custom');
		await panelTap('pd:pad:open'); await page1('rate-pad');
		for(const x of ['n:4', 'n:5', 'ok']){ await panelTap(`pd:pad:${x}`); }
		must(await has('pd:pad:ok') && (await notes()).includes('0.001'), `四十五度也收了:${await notes()}`);
		await page1('rate-pad-bad');
		await panelTap('pd:pad:clear');
		for(const x of ['n:0', 'dot', 'n:9', 'n:8', 'n:5', 'n:6']){ await panelTap(`pd:pad:${x}`); }
		await page1('rate-pad-typed');
		await panelTap('pd:pad:ok'); const t = await settled('按 0.9856 重算'); await frames(10);
		must((await notes()).includes('0.9856'), `没写新的度数:${await notes()}`);
		await page1('rate-done');
		await panelTap('pd:rate:0.01'); await page.waitForTimeout(700); await settled('加 0.01');
		must((await notes()).includes('0.9956'), `加一点以后:${await notes()}`);
		for(let i = 0; i < 6 && !(await has('pd:set:key:Ptolemy')); i += 1){ await panelTap('pd:turn:-1'); }
		await panelTap('pd:set:key:Ptolemy'); await settled('改回 Ptolemy');
		return { ms: t.ms };
	});

	await check('主限天球:扩展整组全选、清空;全选以后几千条,时间带与帧数都还行', async ()=>{
		await panelTap('tab:find'); await panelTap('pd:cat:more');
		const on = async (g)=>(await panel()).buttons.filter((b)=>b.id.startsWith(`pd:set:${g}:`)).map((b)=>b.active), was = await ballOf(k);
		await panelTap('pd:set:all:pdPromissorTypes'); await settled('迫星全选');
		const a = await on('pdPromissorTypes');
		must(a.length === 3 && a.every(Boolean), `迫星没全选上:${a}`);
		await panelTap('pd:set:all:pdSignificators'); const all = await settled('应星全选'); await page1('method-more-all');
		await spike('几千条时头一回开推运页', ()=>panelTap('tab:events')); await page1('events-all');
		await shut(); await k.cost('主限天球 · 应星迫星全选', 3000);
		await panelTap('tab:find'); await panelTap('pd:cat:more');
		await panelTap('pd:set:none:pdPromissorTypes'); await settled('迫星清空'); const b = await on('pdPromissorTypes');
		await panelTap('pd:set:none:pdSignificators'); const none = await settled('应星清空'); const c = await on('pdSignificators');
		must(!b.some(Boolean) && !c.some(Boolean), `没清空:${b} / ${c}`);
		await shut();
		return { before: was.rows, all, none, busy: k.report.profile.slice(-1)[0].busy };
	});
	await leave();

	await check('天文馆拨快一个月起成主限天球:还是同一个会话,进来天顶在头顶,推运按新的一刻算', async ()=>{
		await enter('天文馆');
		await panelTap('tab:time'); await panelTap('time:+1mo'); await page.waitForTimeout(1200);
		await ev(()=>{ window.__sess = window.__xrdevice.activeSession; });
		await panelTap('cast:pdsphere');
		await page.waitForFunction(()=>{ const P = window.__horosaXRProbe; return P.engine && P.read && P.read().pd && P.read().pd.zenith && P.dark() < 0.05; }, null, { timeout: 60000 });
		await settled('起盘');
		const s = await pd(), b = await ballOf(k);
		must(await ev(()=>window.__sess === window.__xrdevice.activeSession), '会话断了重开');
		must(s.zenith[1] > 0.9995 && b.rows > 50, `起出来的天球:${JSON.stringify([s.zenith, b])}`);
		await eye('cast');
		await panelTap('tab:chart'); await eye('cast-chart');      // 换过模块,原样存板面的那张还是上一台的:从眼前拍
		const t = (await panel()).texts.join(' ');
		must(/1985-04-1\d/.test(t), `命盘页不是拨到的那一天:${t.slice(0, 300)}`);
		await shut();
		return { rows: b.rows };
	});
	await leave();
};
