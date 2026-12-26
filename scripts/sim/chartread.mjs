// 3D 星盘「解盘」页与信息卡:几类都有字、写得下、点得开;换中心、挪了时刻有说明;两种画法是同一份(XR_SIM_LOOK 只走一种)
import { chartHands } from './lib/chart.mjs';

export default async (k)=>{
	const { check, must, ev, frames, panelTap, panel, enter, leave, click, cardTap, rest, read, has, snap, page, LANG, HAN } = k;
	const h = chartHands(k), { chart, look, settle, close, card, spike } = h, en = LANG === 'en';
	await h.keepBoards();
	await enter('3D 星盘');
	const words = async ()=>{ const p = await panel(); return [...(p.notes || []), ...(p.texts || []), ...p.buttons.flatMap((b)=>[b.label, b.sub])].filter(Boolean).map(String); };
	const ready = ()=>page.waitForFunction(()=>{ const p = window.__horosaXRProbe.panel(); return p && !JSON.stringify([p.notes, p.texts]).match(/正在整理|Preparing/); }, null, { timeout: 8000 });
	const clean = async (where)=>{ const w = await words(); must(w.length > 6, `${where} 几乎没字:${w}`); if(en){ const bad = w.filter((x)=>HAN.test(x) && !/^[一-鿿]{1,3}$/.test(x)); must(!bad.length, `${where} 英文页有中文:${bad.slice(0, 5)}`); const odd = w.filter((x)=>/\+ ?:|\( ?:/.test(x)); must(!odd.length, `${where} 有个词译成了冒号:${odd}`); } const p = await panel(); must(!(p.height > 1000), `${where} 高 ${p.height}`); return w; };
	const flip = async (cat)=>{ let n = 1; for(; n < 30; n += 1){ const b = (await panel()).buttons.find((x)=>x.id === 'read:page:1'); if(!b || b.off){ break; } await panelTap('read:page:1'); await clean(`${cat} 第 ${n + 1} 页`); if(n < 4){ await h.board('panel', `${cat}-${n + 1}`); } } return n; };
	for(const id of ['armillary', 'plain'].filter((x)=>!process.env.XR_SIM_LOOK || x === process.env.XR_SIM_LOOK)){
		const name = id === 'plain' ? '简洁' : '浑天仪';
		await look(id); await close();
		await check(`${name}:头一回开「解盘」:两秒内整理好,写着出生日期`, async ()=>{
			// 在页面里量:「解盘」这一页露面 → 「正在整理」没了、字出来了
			await ev(()=>{ const w = { on: true, shown: 0, done: 0, wrote: false }; window.__prep = w; const f = ()=>{ if(!w.on){ return; } const p = window.__horosaXRProbe.panel(), now = performance.now(); if(p && p.buttons.some((b)=>b.id === 'read:cat:info')){ w.shown = w.shown || now; if(/正在整理|Preparing/.test(JSON.stringify([p.notes, p.texts]))){ w.wrote = true; }else if(!w.done){ w.done = now; } } window.__xrdevice.activeSession.requestAnimationFrame(f); }; f(); });
			await spike(`${name} 头一回开「解盘」`, ()=>panelTap('tab:read'), 1500);
			await ready();
			const prep = await ev(()=>{ window.__prep.on = false; return window.__prep; }), ms = Math.round(prep.done - prep.shown);
			must(prep.shown && prep.done && ms < 2000, `整理了 ${ms} 毫秒`);
			for(const x of ['read:cat:info', 'read:cat:aspect', 'read:cat:planet', 'read:cat:lots', 'read:page:1']){ must(await has(x), `没有 ${x}`); }
			await panelTap('read:cat:info'); await ready();      // 换画法之前停在哪一类、哪一页,这里也停在那:回到头一页再看
			const w = await clean('信息'); must(w.some((x)=>/\d{4}-\d{2}-\d{2}/.test(x)), `没有出生日期:${w.slice(0, 8)}`);
			await h.board('panel', `${id}-info-1`);
			return { ms, wrote: prep.wrote };
		});
		await check(`${name}:几类逐页翻到底,页页有字、写得下`, async ()=>{
			const out = { info: await flip(`${id}-info`) };
			for(const c of ['aspect', 'planet', 'lots']){ await spike(`${name} 头一回开「${c}」`, ()=>panelTap(`read:cat:${c}`), 1200); await ready(); await clean(c); await h.board('panel', `${id}-${c}-1`); out[c] = await flip(`${id}-${c}`); }
			return out;
		});
		await check(`${name}:相位页点一颗,转过去、开它的卡`, async ()=>{
			await panelTap('read:cat:aspect'); await ready();
			while(!(await panel()).buttons.find((b)=>b.id === 'read:page:-1').off){ await panelTap('read:page:-1'); }
			const b = (await panel()).buttons.find((x)=>/^read:turn:/.test(x.id)); must(b, '没有能点的');
			const ref = b.id.slice(10).split('#')[0];
			await spike(`${name} 头一张星体卡`, ()=>panelTap(b.id), 1500); await page.waitForTimeout(800);
			const c = await card(); must(c && h.same(c.key, ref), `开的是 ${c && c.key},点的是 ${ref}`);
			must(!c.overflow, '卡越出画布');
			const off = await h.faced(ref);
			await h.board('card', `${id}-card-turned`);
			return { ref, off };
		});
		await check(`${name}:星体页 12 颗,开月亮有两列数,翻过头到水星,返回到原来那页`, async ()=>{
			await panelTap('tab:read'); await panelTap('read:cat:planet'); await ready();
			const grid = (await panel()).buttons.filter((b)=>/^read:open:/.test(b.id)); must(grid.length === 12, `${grid.length} 颗`);
			await panelTap('read:open:Moon'); must(await has('read:back') && await has('read:turn:b:Moon'), '没打开月亮');
			await clean('月亮'); await h.board('panel', `${id}-planet-moon`);
			let n = 0; while(!(await has('read:turn:b:Mercury')) && n < 6){ await panelTap('read:page:1'); n += 1; if(n === 1){ await h.board('panel', `${id}-planet-moon-2`); } }
			must(await has('read:turn:b:Mercury'), '翻不到水星');
			await panelTap('read:back'); must(await has('read:open:Mercury'), '没回到星体那一页');
			return { pages: n };
		});
		await check(`${name}:福点一类开精神点(图上没显示也行),卡开得出来`, async ()=>{
			await panelTap('read:cat:lots'); await ready();
			for(let i = 0; i < 10 && !(await has('read:open:Pars Spirit')); i += 1){ await panelTap('read:page:1'); }
			await panelTap('read:open:Pars Spirit'); await h.board('panel', `${id}-lot-spirit`);
			await panelTap('read:turn:b:Pars Spirit'); await page.waitForTimeout(900);
			if(id === 'plain'){      // 简洁画法不画希腊点:就写在这颗按钮上。没勾上的星也一样,到「样子」里点亮以后就去得了
				const said = async (x)=>{ const p = await panel(), b = p.buttons.find((k)=>k.id === `read:turn:b:${x}`); must(b, `没开着${x}:${p.buttons.map((k)=>k.id).join(' ')}`); return b.label; };
				must(/浑天仪|armillary/.test(await said('Pars Spirit')), `没说为什么去不了:${await said('Pars Spirit')}`); await h.board('panel', 'plain-lot-missing');
				const to = async ()=>{ await panelTap('read:turn:b:Vesta'); await page.waitForTimeout(900); };
				await panelTap('read:back'); await panelTap('read:cat:planet'); while(!(await has('read:open:Vesta'))){ await panelTap('read:page:1'); }
				await panelTap('read:open:Vesta'); await to(); must(/显示 · 细调|Display, Fine/.test(await said('Vesta')), `没说没点亮:${await said('Vesta')}`); await h.board('panel', 'plain-body-missing');
				const light = async ()=>{ await panelTap('tab:style'); await panelTap('style:go:bodies'); await panelTap('style:group:bodies:asteroids'); await panelTap('style:b:Vesta'); await page.waitForTimeout(900); await panelTap('style:back'); await panelTap('tab:read'); await panelTap('read:open:Vesta'); };      // 换页要先「返回」,回来在有它的那一页名单上
				await light(); must(!/样子|Style/.test(await said('Vesta')), '点亮以后还写着没画'); await to();
				const c = await card(); must(c && h.same(c.key, 'b:Vesta'), `开的是 ${c && c.key}`);
				await light(); await panelTap('read:back'); await ev(()=>window.__horosaXRProbe.closeCard());
				return { body: c.key };
			}
			const c = await card(); must(c && h.same(c.key, 'b:Pars Spirit'), `开的是 ${c && c.key}`);
			await h.board('card', `${id}-card-spirit`);
			await panelTap('tab:read'); if(await has('read:back')){ await panelTap('read:back'); }
			await ev(()=>window.__horosaXRProbe.closeCard());
			return { rows: c.rows && c.rows.length };
		});
		if(!en){
			await check(`${name}:开着「解盘」换成英文再换回来,页面跟着换`, async ()=>{
				await panelTap('tab:more'); await panelTap('lang:en'); await panelTap('tab:read'); await ready();
				const bad = (await words()).filter((x)=>HAN.test(x) && !/^[一-鿿]{1,3}$/.test(x)); await h.board('panel', `${id}-read-en`);
				await panelTap('tab:more'); await panelTap('lang:zh'); await panelTap('tab:read'); await ready();
				const zh = (await words()).some((x)=>HAN.test(x));
				must(!bad.length, `英文页有中文:${bad.slice(0, 6)}`); must(zh, '没换回中文');
			});
		}
		await check(`${name}:换到火星看、挪了时刻,「解盘」都写着说明`, async ()=>{
			await panelTap('tab:view');
			if(!(await has('ball:centre:mars'))){ return { skip: '这种画法不换中心' }; }
			await panelTap('ball:centre:mars'); await settle({ centre: 'mars' }); await panelTap('tab:read'); await ready();
			const a = (await words()).find((x)=>/换了中心|Earth-centered/.test(x)); await h.board('panel', `${id}-read-mars`);
			await panelTap('tab:view'); await panelTap('ball:centre:geo'); await settle({ centre: 'geo' });
			if(id === 'plain'){      // 简洁画法挪时刻 = 重新起一张盘:「解盘」跟着换成那一刻的
				await panelTap('tab:read'); if(await has('read:back')){ await panelTap('read:back'); } await panelTap('read:cat:info'); await ready(); const when = async ()=>(await words()).find((x)=>/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(x)), was = await when();
				await panelTap('tab:time'); await panelTap('time:+1h'); await page.waitForTimeout(3500); await panelTap('tab:read'); await ready(); const now = await when();
				await panelTap('tab:time'); await panelTap('now'); await page.waitForTimeout(3500); must(a && now && now !== was, `挪了一小时,还是 ${was}`); return { a, was, now };
			}
			await panelTap('tab:time'); await panelTap('time:+ball:hour'); await page.waitForTimeout(600); await panelTap('tab:read'); await ready();
			const b = (await words()).filter((x)=>/起盘|出生时|此刻|时刻|birth|chart time|moment/i.test(x)); await h.board('panel', `${id}-read-moved`);
			await panelTap('tab:time'); await panelTap('ball:play:origin'); await page.waitForTimeout(1200);
			must(a, '换中心没说明'); must(b.length, '挪了时刻没说明');
			return { a, b: b.slice(0, 2) };
		});
		await check(`${name}:月亮的卡一页页翻到头又回第一页;每页写得下;挪了时刻,出生时才有的那几行收走`, async ()=>{
			await panelTap('tab:find'); if(await has('ball:findcat:body')){ await panelTap('ball:findcat:body'); } await panelTap('ball:find:b:Moon'); await h.faced('b:Moon'); await close();
			let c = await card(); must(c && h.same(c.key, 'b:Moon'), `开的是 ${c && c.key}`);
			const first = JSON.stringify(c.rows), all = [];
			let n = 0;
			for(; n < 8; n += 1){
				must(!c.overflow, `第 ${n + 1} 页越出`); all.push(...(c.rows || []).map((x)=>JSON.stringify(x)), ...((c.list && c.list.lines) || []));
				await h.board('card', `${id}-moon-${n + 1}`);
				const more = c.buttons.map((b)=>b.id || b).find((x)=>/item:more$|page:next$/.test(x)); if(!more){ break; }
				await cardTap(more); await page.waitForTimeout(400); c = await card();
				if(JSON.stringify(c.rows) === first && n > 0){ n += 1; break; }
			}
			const extra = all.filter((x)=>/禀赋|宗派|远地点|Dignit|Sect|Apogee/i.test(x)).length;
			must(extra, `没有禀赋、宗派那几行:${all.slice(0, 12)}`);
			if(id === 'plain'){ await ev(()=>window.__horosaXRProbe.closeCard()); await rest(); return { pages: n, extra }; }
			await panelTap('tab:time'); await panelTap('time:+ball:hour'); await page.waitForTimeout(700); await close();
			// 那几行不在第一页:挪过以后也要一页页翻完
			let later = '';
			for(let i = 0; i < 8; i += 1){ c = await card(); later += JSON.stringify(c.rows) + JSON.stringify(c.list || {}); const more = c.buttons.map((b)=>b.id || b).find((x)=>/item:more$|page:next$/.test(x)); if(!more){ break; } await cardTap(more); await page.waitForTimeout(400); if(JSON.stringify((await card()).rows) === first && i > 0){ break; } }
			await h.board('card', `${id}-moon-moved`);
			await panelTap('tab:time'); await panelTap('ball:play:origin'); await page.waitForTimeout(1200); await close();
			await ev(()=>window.__horosaXRProbe.closeCard()); await rest();
			must(!/禀赋|宗派|远地点|Dignit|Sect|Apogee/i.test(later), '挪了时刻,出生时才有的那几行还在');
			return { pages: n, extra };
		});
		await check(`${name}:卡上「与谁成相位」点一颗就转到那颗`, async ()=>{
			await panelTap('tab:find'); if(await has('ball:findcat:body')){ await panelTap('ball:findcat:body'); } await panelTap('ball:find:b:Sun'); await h.faced('b:Sun'); await close();
			let c = await card();
			for(let i = 0; i < 6 && !c.buttons.some((b)=>/^card:item:b:/.test(b.id || b)); i += 1){ const m = c.buttons.map((b)=>b.id || b).find((x)=>/item:more$|page:next$/.test(x)); if(!m){ break; } await cardTap(m); await page.waitForTimeout(400); c = await card(); }
			const b = c.buttons.map((x)=>x.id || x).find((x)=>/^card:item:b:/.test(x)); must(b, `没有能点的相位:${JSON.stringify(c.buttons)}`);
			await h.board('card', `${id}-sun-aspects`);
			await cardTap(b); await page.waitForTimeout(800);
			const to = (await card()).key; must(h.same(to, b.slice(10)), `转到了 ${to},点的是 ${b}`);
			const off = await h.faced(to); await ev(()=>window.__horosaXRProbe.closeCard()); await rest();
			return { to, off };
		});
	}
	if(!process.env.XR_SIM_LOOK || process.env.XR_SIM_LOOK === 'armillary'){
		await check('浑天仪:天狼星的卡,别名写全、分得下页', async ()=>{
			await look('armillary');
			await panelTap('tab:find'); await panelTap('ball:findcat:star');
			const re = en ? /Sirius/i : /天狼/; let b = null;
			for(let i = 0; i < 12 && !b; i += 1){ b = (await panel()).buttons.find((x)=>/^ball:find:/.test(x.id) && re.test(`${x.label}${x.sub || ''}`)); if(!b){ const n = (await panel()).buttons.find((x)=>x.id === 'ball:findpage:1'); if(!n || n.off){ break; } await panelTap('ball:findpage:1'); } }
			must(b, '名单上没有天狼'); await panelTap(b.id); await page.waitForTimeout(1500); await close();
			let c = await card(); must(c, '没开卡'); must(!c.overflow, '越出'); await h.board('card', 'sirius-1');
			const more = c.buttons.map((x)=>x.id || x).find((x)=>/item:more$|page:next$/.test(x)); if(more){ await cardTap(more); await page.waitForTimeout(400); c = await card(); must(!c.overflow, '第二页越出'); await h.board('card', 'sirius-2'); }
			await ev(()=>window.__horosaXRProbe.closeCard()); await rest();
			return { id: b.id, more: !!more };
		});
	}
	await leave();
};
