// 天文馆「找星」与「今晚」:打字查找(拼音、月面地名、查不到)、天体清单两页、二十八宿翻页、今晚行星的起止时刻。
// 每一步都是真的瞄着按钮捏;页面看着怎么样,凑近了拍一张(脸凑到面板前面,手拿开)。中英文都能跑
import { skyHands } from './lib/sky.mjs';

export default async (k)=>{
	const { page, LANG, HAN, check, must, snap, ev, frames, read, until, rest, enter, leave, panelTap, panel, has, waitButton, faced } = k;
	const zh = LANG !== 'en', S = 'findcat:search';
	const type = async (t)=>{ for(const c of t){ await panelTap(`${S}:k:${c}`); } };
	const { keep, board, busy, goWhen, button } = skyHands(k);

	await keep();
	await enter('天文馆');
	await check('查找:头一回打开、敲头一个字,主线程没有长活(目录边建边查)', async ()=>{
		await panelTap('tab:find');
		await frames(30);
		const open = await busy('头一回打开「查找」', async ()=>{ await panelTap(S); await page.waitForTimeout(3000); });
		const one = await busy('敲一个字', async ()=>{ await type('h'); await page.waitForTimeout(800); });
		await panelTap(`${S}:del`);
		return { open, one };
	});
	await check('拨到一个月亮、火星都在天上的晚上', async ()=>{
		await goWhen('202612232330');
		return { jd: (await read()).jd, text: (await panel()).texts.find((t)=>/2026/.test(t)) };
	});
	await check('查找:敲 huoxing 找到火星,点它键盘收起、火星转到正前方、信息卡打开,「查找」里留着它', async ()=>{
		await panelTap('tab:find');
		if(!(await has(`${S}:k:q`))){ await panelTap(S); }
		const p = await panel(), keys = p.buttons.filter((b)=>b.id.startsWith(`${S}:`));
		must(keys.length >= 40, `键只有 ${keys.length} 颗`);
		must(p.height <= 1000, `面板高 ${p.height}`);
		await board('search-empty');
		await type('huoxing');
		await waitButton(/^find:body:Mars$/, 15000);
		await board('search-huoxing');
		await panelTap('find:body:Mars');
		const sel = (await until((r)=>!!r.selected, 5000, '打开信息卡')).selected;
		must(sel === 'b:Mars', `选中的是 ${sel}`);
		must(!(await has(`${S}:k:q`)), '键盘还在');
		must((await button(S)).active, '「查找」没亮着');
		must(await has('find:body:Mars'), '找过的没留下');
		const off = await faced('b:Mars');
		await board('search-been');
		return { off, note: (await panel()).notes[0] };
	});
	await check('查找:敲 tycho 找到月面上的第谷,点它看的是月亮,说明写着在月亮上;放大看得见圆面上写着它', async ()=>{
		await panelTap(S);
		await type('tycho');
		const b = await waitButton(/^find:feature:moon\./, 20000);
		await board('search-tycho');
		await panelTap(b.id);
		const sel = (await until((r)=>!!r.selected, 5000, '打开信息卡')).selected;
		must(sel === 'b:Moon', `选中的是 ${sel}`);
		const note = (await panel()).notes[0];
		must((zh ? /在月亮上/ : /on the Moon/).test(note), `说明:${note}`);
		await board('spot-note');
		await faced('b:Moon');
		await panelTap('find-zoom');
		await until((r)=>r.lens > 20 && r.locked, 9000, '放大并锁定');
		await page.waitForTimeout(3000);
		await ev((d)=>window.__sim.look(d), await ev(()=>window.__horosaXRProbe.dirOf('b:Moon')));
		await rest();
		await page.waitForTimeout(2500);
		await snap('spot-lens');
		await ev(()=>window.__sim.look(null));
		const lens = (await read()).lens;
		await panelTap('find-zoom');
		await until((r)=>r.lens === 1, 4000, '收起');
		return { note, name: b.label, sub: b.sub, lens: Math.round(lens) };
	});
	await check('查找:敲 zzzz 说没找到;删得掉、清得空;返回到原来那一类', async ()=>{
		await panelTap('findcat:stars');
		await panelTap(S);
		await type('zzzz');
		await page.waitForTimeout(1200);
		must((await panel()).texts.some((t)=>(zh ? /没找到/ : /no match/).test(t)), `没说没找到:${(await panel()).texts}`);
		await board('search-none');
		await panelTap(`${S}:del`);
		must((await panel()).texts.some((t)=>/zzz_/.test(t)), '删不掉');
		await panelTap(`${S}:clear`);
		must(!(await panel()).texts.some((t)=>/z_/.test(t)), '清不空');
		await panelTap(`${S}:back`);
		must(!(await has(`${S}:k:q`)), '键盘还在');
		return { cat: (await panel()).buttons.filter((b)=>/^findcat:/.test(b.id) && b.active).map((b)=>b.id), found: (await panel()).buttons.filter((b)=>/^find:/.test(b.id)).map((b)=>b.label) };
	});
	await check('查找:M42、仙后、天狼星各认得出;多的翻得了页', async ()=>{
		const out = {};
		for(const [t, re] of [['m42', /^find:deep:M 42$/], ['sirius', /^find:star:32349$/], ['cas', /^find:con:Cas$/]]){
			await panelTap(S);
			await type(t);
			const b = await waitButton(re, 20000);
			out[t] = `${b.label} | ${b.sub}`;
			await board(`search-${t}`);
			if(t === 'cas'){
				const first = (await panel()).buttons.filter((x)=>/^find:/.test(x.id)).map((x)=>x.id);
				const next = (await panel()).buttons.find((x)=>x.label === '›');
				must(next, '没有翻页');
				await panelTap(next.id);
				const second = (await panel()).buttons.filter((x)=>/^find:/.test(x.id)).map((x)=>x.id);
				must(second.length && !second.some((x)=>first.includes(x)), `翻页没换:${second}`);
			}
			await panelTap(`${S}:back`);
		}
		return out;
	});
	await check('天体清单:三页三十二颗(小行星、木星与土星的卫星、彗星都在),每颗都写着在哪;点彗星有资料,点土卫六镜子推得近', async ()=>{
		await panelTap('findcat:bodies');
		const one = (await panel()).buttons.filter((b)=>/^find:body:/.test(b.id));
		must(one.length === 12 && one.every((b)=>b.sub), `头一页:${JSON.stringify(one.map((b)=>[b.label, b.sub]))}`);
		await board('bodies-1');
		await panelTap('findcat:bodies:1');
		const two = (await panel()).buttons.filter((b)=>/^find:body:/.test(b.id));
		must(two.length === 12 && two.every((b)=>b.sub) && two.some((b)=>b.id === 'find:body:Ceres') && two.some((b)=>b.id === 'find:body:Io'), `第二页:${JSON.stringify(two.map((b)=>[b.id, b.sub]))}`);
		await board('bodies-2');
		await panelTap('find:body:Io');
		await page.waitForTimeout(1500);
		await board('bodies-io');
		await panelTap('findcat:bodies:2');
		const three = (await panel()).buttons.filter((b)=>/^find:body:/.test(b.id));
		must(three.length === 8 && three.every((b)=>b.sub) && ['Titan', '1P', '109P'].every((x)=>three.some((b)=>b.id === `find:body:${x}`)), `第三页:${JSON.stringify(three.map((b)=>[b.id, b.sub]))}`);
		await board('bodies-3');
		await panelTap('find:body:1P'); await page.waitForTimeout(3500); await snap('b10-halley');
		const halley = (await panel()).notes[0];
		must(/哈雷|Halley/.test(halley), `点了哈雷彗星:${halley}`);
		await panelTap('find:body:Titan'); await page.waitForTimeout(3500);
		const last = await panel();      // 「放大看」点下去菜单就收起,要读的先读好
		must(last.buttons.some((b)=>b.id === 'find-zoom'), '土卫六没有「放大看」');
		await panelTap('find-zoom'); await page.waitForTimeout(3500); await snap('b10-titan-lens');
		const titan = await ev(()=>window.__horosaXRProbe.sky().lensFill);
		must(titan > 0.5, `土卫六只占镜面 ${titan}`);
		return { three: three.map((b)=>`${b.label} / ${b.sub}`), halley, titan, one: one.map((b)=>`${b.label} / ${b.sub}`).slice(0, 4), two: two.map((b)=>`${b.label} / ${b.sub}`).slice(3, 6), note: last.notes[0], height: last.height };
	});
	await check('二十八宿:四方翻得到头', async ()=>{
		await panelTap('findcat:east');
		const seen = [];
		must((await button('findcat:east')).label === (zh ? '二十八宿' : 'Mansions'), `写的是 ${(await button('findcat:east')).label}`);
		for(const to of ['north', 'west', 'south']){
			const next = (await panel()).buttons.find((b)=>/^(下一页|Next)/.test(b.label));
			must(next && next.id === `findcat:${to}`, `「下一页」到 ${next && next.id},该到 ${to}`);
			seen.push((await panel()).buttons.filter((b)=>/^find:mansion:/.test(b.id)).length);
			await panelTap(next.id);
			must((await button('findcat:east')).active, '分类没亮着');
		}
		seen.push((await panel()).buttons.filter((b)=>/^find:mansion:/.test(b.id)).length);
		must(seen.length === 4 && seen.every((n)=>n === 7), `各方几宿:${seen}`);
		await board('mansions');
		return { seen };
	});
	if(!zh){
		await check('英文:找星各类与键盘上没有中文', async ()=>{
			for(const c of ['bodies', 'bodies:1', 'stars', 'con', 'con:1', 'con:2', 'deep', 'deep:1', 'deep:2', 'deep:3', 'east', 'north', 'west', 'south', 'search']){
				if(c === 'search' || (await has(`findcat:${c}`))){ await panelTap(`findcat:${c}`); }else{ continue; }
				const p = await panel(), bad = p.buttons.filter((b)=>HAN.test(`${b.label}${b.sub}`)).map((b)=>`${b.label} ${b.sub}`).concat(p.notes.filter((n)=>HAN.test(n)));
				must(!bad.length, `${c} 有中文:${bad}`);
				if(['stars', 'con', 'deep'].includes(c)){ await board(`en-${c}`); }
			}
			await panelTap(`${S}:back`);
		});
	}
	await check('今晚的行星:每颗从几点到几点;点一颗,时刻挪到它最高时、它在正前方的天上;再往后翻是要放大看的', async ()=>{
		await panelTap('tab:events');
		await panelTap('evcat:tonight');
		await board('tonight-eye');
		const ms = await busy('排今晚的行星', async ()=>{ await panelTap('event-ahead'); await page.waitForTimeout(2500); });
		await page.waitForFunction((re)=>!(window.__horosaXRProbe.panel().notes.join('')).includes(re), zh ? '正在推算' : 'Computing', { timeout: 15000 });
		const list = (await panel()).buttons.filter((b)=>/^event:\d/.test(b.id));
		must(list.length && list.every((b)=>/\d\d:\d\d – \d\d:\d\d/.test(b.sub)), `单子:${JSON.stringify(list.map((b)=>[b.label, b.sub]))}`);
		await board('tonight-planets');
		const jd = (await read()).jd;
		await panelTap('event:0');
		const r = await until((x)=>x.jd !== jd && !!x.selected, 15000, '跳到它最高时');
		const off = await faced(r.selected), alt = await ev((key)=>Math.asin(window.__horosaXRProbe.dirOf(key).y) * 180 / Math.PI, r.selected);
		must(alt > 0, `它在地平线下 ${alt}`);
		await board('tonight-picked');
		await panelTap('event-ahead');
		await page.waitForTimeout(1500);
		const scope = (await panel()).buttons.filter((b)=>/^event:\d/.test(b.id));
		must(scope.length && !scope.some((b)=>/\d\d:\d\d – \d\d:\d\d/.test(b.sub)), `要放大看的:${JSON.stringify(scope.map((b)=>[b.label, b.sub]))}`);
		await board('tonight-scope');
		return { ms, list: list.map((b)=>`${b.label} ${b.sub}`), off, alt: +alt.toFixed(1), moved: +((r.jd - jd) * 24).toFixed(2), scope: scope.length, height: (await panel()).height };
	});
	await leave();
};
