// 化成平面盘(天文馆):天空当场化成占星盘 / 七政四余 / 印度盘,盘上点得着星、换得了种类、回得去天空。中英文都能跑
import { flatHands } from './lib/flat.mjs';

export default async (k)=>{
	const { page, check, must, snap, ev, frames, read, enter, leave, rest, panelTap, panel, click, openPanel, soundMark, soundsSince } = k;
	const { flat, till, landed, off, shut, front, button, star, card, texts } = flatHands(k);

	await enter('天文馆');
	await front(); await frames(20);
	await check('菜单首页「化成盘」三颗;点「占星盘」:菜单收起,天空化成盘落在眼前', async ()=>{
		await openPanel(); const ids = (await panel()).buttons.map((b)=>b.id);
		must(['flat:astro', 'flat:guolao', 'flat:india'].every((x)=>ids.includes(x)), `首页上只有 ${ids}`);
		await snap('unfold-menu');
		const m = await soundMark();
		await panelTap('flat:astro');
		await rest(); await front();
		must(!(await panel()), '菜单没收起,挡在盘前头');
		const seen = [];
		for(let i = 0; i < 24; i += 1){ const f = await flat(); seen.push(`${f.phase}@${f.t}`); if(f.phase === 'landed'){ break; } await snap(`unfold-run-${i}`); await page.waitForTimeout(120); }
		const { ms } = await landed('astro'); await frames(6); await snap('unfold-astro');
		const f = await flat(); must(f.bodies.length >= 12, `盘上只有 ${f.bodies}`); must((await soundsSince(m)).includes('morph'), '没出声');
		return { seen, ms, count: f.count, turn: f.turn, caption: f.caption };
	});
	await check('捏一下盘上的太阳:卡片在盘旁边,写着星座、宫位;卡片不压着盘;换一颗;捏空处收起', async ()=>{
		await star('Sun'); await frames(10);
		const c = await card(); must(c && /Sun|太阳/.test(texts(c)), `卡片写着 ${texts(c).slice(0, 200)}`);
		await snap('unfold-card-sun');
		const at = await ev(()=>window.__horosaXRProbe.cardAt()); must(at && Math.abs(at.yaw) - at.wide / 2 > 20, `卡片压着盘:${JSON.stringify(at)}`);
		await star('Moon'); await frames(10); const d = await card(); must(d && /Moon|月/.test(texts(d)), `换成月亮以后写着 ${texts(d).slice(0, 200)}`);
		await rest(); await click({ x: -0.55, y: 0.75, z: -1 }); must(!(await card()), '捏空处,卡片还开着');
		return { at, title: c.title };
	});
	await check('按钮带:换成七政四余,再换印度盘;印度盘的样式换得了', async ()=>{
		await button('flat:guolao'); await rest(); const a = await landed('guolao'); await frames(20); await snap('unfold-guolao');
		await star('Mars'); await frames(10); const c = await card(); must(c && c.rows ? c.rows.length : texts(c).length > 40, `火星的卡片:${texts(c)}`); await snap('unfold-guolao-card');
		await button('flat:india'); await rest(); const b = await landed('india'); await frames(20); await snap('unfold-india');
		must(!(await card()), '换了一种盘,上一张的卡片还开着');
		await button('flat:style'); await rest(); await till((f)=>f.style === 'north' && !f.busy, 8000, '没换成北印式'); await frames(20); await snap('unfold-india-north');
		return { guolao: a.ms, india: b.ms };
	});
	await check('再点回占星盘:画过的直接拿来', async ()=>{
		await button('flat:astro'); const { ms } = await landed('astro', 3000); await rest(); await frames(12); const f = await flat();
		return { ms, textures: f.textures };
	});
	await check('开着盘改时刻:加一天,盘跟着重画', async ()=>{
		const was = (await flat()).caption;
		await panelTap('tab:home'); await panelTap('time:+1d'); await frames(10); await snap('unfold-behind-menu'); await shut(); await rest(); await front();
		const { f } = await till((f)=>f.phase === 'landed' && !f.busy && f.caption !== was, 12000, '盘没跟着变'); await frames(20); await snap('unfold-next-day');
		return { was, now: f.caption };
	});
	await check('「回到星空」:倒着放回去,天空照旧点得着星;菜单上三颗都不亮', async ()=>{
		await button('flat:back'); await rest();
		for(let i = 0; i < 4; i += 1){ await snap(`unfold-back-${i}`); await page.waitForTimeout(120); }
		await off(); await frames(10); await snap('unfold-sky-again');
		const s = await k.selectStar(); must(s, '点不着天上的星'); await ev(()=>window.__horosaXRProbe.closeCard());
		await openPanel(); must(!(await panel()).buttons.some((b)=>/^flat:/.test(b.id) && b.active), '菜单上还亮着'); await shut(); await rest();
		return { star: s.key || s };
	});
	await check('手刚摘过星、放回,再化成盘:同一只手点得着盘上的星', async ()=>{
		await front(); await panelTap('flat:astro'); await rest(); await landed('astro'); await button('flat:back'); await rest(); await off();
		const { star: one } = await k.selectStar(); await ev(()=>window.__horosaXRProbe.closeCard()); await frames(20);
		await k.pluckIn(one, await ev((key)=>window.__horosaXRProbe.posOf(key), one.key)); await ev(()=>window.__sim.pinch('right', 0)); await frames(12);
		await ev(async ()=>{ const S = window.__sim; S.place('right', { x: 0.9, y: 0.6, z: -0.5 }); await S.frames(6); S.pinch('right', 1); await S.frames(4); S.pinch('right', 0); await S.frames(50); window.__horosaXRProbe.closeCard(); });
		must(!(await read()).held, '没放回去');
		await panelTap('flat:astro'); await rest(); await front(); await landed('astro'); await star('Sun'); await frames(10); const c = await card(); must(c && /Sun|太阳/.test(texts(c)), `点了太阳没开卡片:${texts(c).slice(0, 80)}`);
		return texts(c).slice(0, 60);
	});
	await check('开着盘打开菜单:有「回到星空」;点「太阳系模型」先回天空再摆出来;「怎么操作」重放提示', async ()=>{
		await openPanel(); must((await panel()).buttons.some((b)=>b.id === 'flat:back'), '菜单上没有「回到星空」'); await snap('unfold-menu-open-board');
		await panelTap('tab:space'); await panelTap('orrery:all'); await off(); await rest(); await page.waitForFunction(()=>(window.__horosaXRProbe.orrery() || {}).drawn, null, { timeout: 8000 }); await frames(10); await snap('unfold-then-orrery');
		await panelTap('tab:space'); await panelTap('orrery:all'); await shut(); await rest(); await frames(20);
		await panelTap('tab:more'); await panelTap('local:help'); await rest(); await frames(20); must(!(await panel()), '「怎么操作」点完菜单没收'); must((await read()).hint, '提示没重放'); await snap('unfold-tips-again');
	});
	await check('演到一半捏一下:直接到头;再从七政四余直接化起', async ()=>{
		await front(); await panelTap('flat:astro'); await rest(); await front(); await page.waitForTimeout(250); await click({ x: 0, y: 0.1, z: -1 });
		const a = await landed('astro', 4000); await button('flat:back'); await rest(); await off();
		await panelTap('flat:guolao'); await rest(); await front(); const b = await landed('guolao'); await button('flat:back'); await rest(); await off();
		return { skip: a.ms, guolao: b.ms };
	});
	await leave();
};
