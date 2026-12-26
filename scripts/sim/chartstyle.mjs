// 3D 星盘「样子」页:星体增减、恒星大小、颜色、字号、容许度、慢慢转、恢复默认 —— 两种画法各走一遍(XR_SIM_LOOK 只走一种)
import { chartHands } from './lib/chart.mjs';

export default async (k)=>{
	const { check, must, ev, frames, panelTap, panel, slideTo, enter, leave, read, has, snap, page } = k;
	const h = chartHands(k), { chart, look, view, close, spike } = h;
	await h.keepBoards();
	await enter('3D 星盘');
	const btn = async (id)=>(await panel()).buttons.find((b)=>b.id === id);
	const home = async ()=>{ for(let i = 0; i < 4 && await has('style:back'); i += 1){ await panelTap('style:back'); } };
	const go = async (id)=>{ await panelTap('tab:style'); await home(); await panelTap(`style:go:${id}`); };
	// 「找星」名单只列画着的;再对着天上扫一遍,真的指得到 / 指不到(名单与画面对得上)。回到原来那张小页
	const seen = async (key)=>{
		await panelTap('tab:find'); await panelTap('ball:findcat:body');
		return has(`ball:find:${key}`);
	};
	const seven = async ()=>{ await go('bodies'); await panelTap('style:group:bodies:seven'); };
	// 拖着的时候每帧隔多久:最长的一帧
	const gaps = async (act, ms = 400)=>{
		await ev(()=>{ const log = []; window.__gp = { log, on: true, t: 0 }; const f = ()=>{ if(!window.__gp.on){ return; } const t = performance.now(); if(window.__gp.t){ log.push(t - window.__gp.t); } window.__gp.t = t; window.__xrdevice.activeSession.requestAnimationFrame(f); }; f(); });
		await act(); await page.waitForTimeout(ms);
		return ev(()=>{ window.__gp.on = false; const l = window.__gp.log.sort((a, b)=>a - b); return { mid: +l[l.length >> 1].toFixed(1), p95: +l[Math.floor(l.length * 0.95)].toFixed(1), max: +l[l.length - 1].toFixed(1) }; });
	};
	for(const id of ['armillary', 'plain'].filter((x)=>!process.env.XR_SIM_LOOK || x === process.env.XR_SIM_LOOK)){
		const plain = id === 'plain', name = plain ? '简洁' : '浑天仪';
		await look(id); await close();
		await snap(`style-${id}-default`);
		await check(`${name}:样子页头一页与每一张小页都写得下、没有空页`, async ()=>{
			await spike(`${name} 头一回开「样子」`, ()=>panelTap('tab:style'));
			await h.board('panel', `${id}-style`);
			const cards = (await panel()).buttons.filter((b)=>/^style:go:/.test(b.id)).map((b)=>b.id.slice(9)), out = {};
			must(cards.length >= 5, `只有 ${cards}`);
			for(const c of cards){ await go(c); const p = await panel(); out[c] = p.buttons.filter((b)=>/^style:/.test(b.id)).length; must(out[c] > 1, `${c} 是空的`); must(p.height === undefined || p.height <= 1000, `${c} 太高 ${p.height}`); await h.board('panel', `${id}-style-${c}`); }
			await home();
			return out;
		});
		await check(`${name}:点一下太阳就收走,再点一下回来`, async ()=>{
			must(await seen('b:Sun'), '一开始就没有太阳');
			await panelTap('ball:find:b:Sun'); await h.faced('b:Sun');
			const at = await ev(()=>{ const P = window.__horosaXRProbe; return P.dirOf('b:Sun') || P.dirOf('p:Sun'); }), there = ()=>ev((d)=>{ const t = window.__horosaXRProbe.pick(d, 1); return !!t && /^[bp]:Sun$/.test(t.key); }, at);
			must(await there(), '太阳在名单上,却指不到');
			await ev(()=>window.__horosaXRProbe.closeCard());
			await seven(); await h.board('panel', `${id}-bodies-seven`);
			await panelTap('style:b:Sun'); await frames(30); must(!(await there()), '收走了还指得到'); must(!(await seen('b:Sun')), '收走了名单上还有');
			await seven(); await panelTap('style:b:Sun'); await frames(30); must(await there(), '加回来却指不到'); must(await seen('b:Sun'), '没回到名单上');
		});
		await check(`${name}:小行星全上、全收:几帧内就出来,不卡`, async ()=>{
			await go('bodies'); await panelTap('style:group:bodies:asteroids');
			await h.board('panel', `${id}-bodies-asteroids`);
			await spike(`${name} 小行星全上`, ()=>panelTap('style:all:bodies'), 2500);
			const c = await chart(); must(!c.waiting, `还在等 ${c.waiting} 张`);
			const on = (await panel()).buttons.filter((b)=>/^style:b:/.test(b.id) && b.active).length;
			must(on > 3, `只亮了 ${on} 颗`);
			await snap(`style-${id}-asteroids`);
			await spike(`${name} 小行星全收`, ()=>panelTap('style:none:bodies'));
			must(!(await panel()).buttons.some((b)=>/^style:b:/.test(b.id) && b.active), '没收干净');
			await panelTap('style:def:bodies'); await frames(20);
			return { on };
		});
		await check(`${name}:阿拉伯点换三类,点得上`, async ()=>{
			await go('lots');
			const groups = (await panel()).buttons.filter((b)=>/^style:group:lots:/.test(b.id)).map((b)=>b.id);
			must(groups.length >= 2, `${groups}`);
			for(const g of groups){ await panelTap(g); await h.board('panel', `${id}-lots-${g.split(':').pop()}`); }
			await panelTap(groups[0]);
			const first = (await panel()).buttons.find((b)=>/^style:l:/.test(b.id)), was = !!first.active;
			await panelTap(first.id); must(!!(await btn(first.id)).active !== was, '没翻过来');
			await panelTap(first.id);
			return { groups: groups.length, first: first.id };
		});
		await check(`${name}:背景改成墨绿再改回默认`, async ()=>{
			await go('colors');
			await panelTap(plain ? 'style:part:星盘背景' : 'style:part:back'); await frames(10);
			const hues = (await panel()).buttons.filter((b)=>/^style:hue:/.test(b.id)).map((b)=>b.id);
			must(hues.includes('style:hue:#0f2620'), `没有墨绿:${hues}`);
			await panelTap('style:hue:#0f2620'); await frames(40);
			must((await btn('style:hue:#0f2620')).active, '没选上');
			await h.board('panel', `${id}-colors-green`);
			await close(); await snap(`style-${id}-green`);
			await go('colors'); await panelTap(plain ? 'style:part:星盘背景' : 'style:part:back'); await panelTap('style:hue:'); await frames(40);
			must(!(await btn('style:hue:#0f2620')).active, '没改回');
			await close(); await snap(`style-${id}-green-back`);
			return { hues: hues.length };
		});
		await check(`${name}:${plain ? '恒星大小' : '字的大小'}从一头拖到另一头,不掉帧`, async ()=>{
			await go(plain ? 'stars' : 'sizes');
			const s = plain ? 'style:s:恒星半径' : 'style:s:textSize', was = (await btn(s)).value;
			const g = await gaps(()=>slideTo(s, 0.02, 0.98));
			await page.waitForTimeout(700);
			const big = await chart(); await h.board('panel', `${id}-slider`); await close(); await snap(`style-${id}-big`);
			await go(plain ? 'stars' : 'sizes');
			await slideTo(s, 0.98, 0.02); await page.waitForTimeout(700);
			const small = await chart(); await close(); await snap(`style-${id}-small`);
			await go(plain ? 'stars' : 'sizes'); await slideTo(s, 0.02, was); await page.waitForTimeout(500);
			if(!plain){ must(big.words > 0 && small.words > 0, `字没了:大 ${big.words} 小 ${small.words}`); }
			return { ...g, words: plain ? undefined : [big.words, small.words], stars: [big.stars, small.stars] };
		});
		await check(`${name}:容许度收到最紧,相位线变少;恢复默认又回来`, async ()=>{
			const lines = ()=>ev(()=>window.__horosaXRProbe.aspectInfo().length);
			const before = await lines();
			await go('orbs');
			await h.board('panel', `${id}-orbs`);
			const s = await btn('style:s:orbScale');
			if(!s && await has('style:orbs:own')){ await panelTap('style:orbs:own'); }
			await slideTo('style:s:orbScale', (await btn('style:s:orbScale')).value, 0);
			await page.waitForFunction((n)=>window.__horosaXRProbe.aspectInfo().length < n, before, { timeout: 20000 }).catch(()=>{});
			const few = await lines();
			await h.board('panel', `${id}-orbs-tight`);
			must(few < before, `相位线 ${before} → ${few}`);
			await panelTap('style:def:orbs');
			await page.waitForFunction((n)=>window.__horosaXRProbe.aspectInfo().length === n, before, { timeout: 20000 }).catch(()=>{});
			const again = await lines(); must(again === before, `没回来:${before} → ${again}`);
			return { before, few, again };
		});
		await check(`${name}:捧在面前慢慢转(约一秒 9 度),站进去就停`, async ()=>{
			await view('orb'); await panelTap('tab:style'); await home();
			if(!(await has('style:spin'))){ for(const c of ['sizes', 'chart', 'colors', 'stars']){ if(await has(`style:go:${c}`)){ await go(c); if(await has('style:spin')){ break; } } } }
			await panelTap('style:spin'); await close();
			const lon = async ()=>ev(()=>[performance.now(), window.__horosaXRProbe.chart().pose.lon]);
			const a = await lon(); await page.waitForTimeout(2000); const b = await lon();
			const rate = Math.abs(((b[1] - a[1] + 540) % 360) - 180) / ((b[0] - a[0]) / 1000);
			must(rate > 7 && rate < 11, `一秒 ${rate.toFixed(1)} 度`);
			await view('inside'); await close(); await frames(20);
			const some = (await ev(()=>window.__sim.scan({ step: 4 }))).hits.find((x)=>x.dir && /^[bpsx]:/.test(x.key)); must(some, '什么也指不到');
			const at = ()=>ev((key)=>window.__horosaXRProbe.dirOf(key), some.key), d0 = await at(); await page.waitForTimeout(1200); const d1 = await at();
			must(h.deg(d0, d1) < 0.3, `站在里面还在转 ${h.deg(d0, d1)}°`);
			return { rate: +rate.toFixed(2) };
		});
		await check(`${name}:恢复默认要按两下;头一下什么也不动`, async ()=>{
			// 选了哪些星不归它管(页上写着):拿一根拖杆与一个开关来看
			const page1 = plain ? 'stars' : 'sizes', s = plain ? 'style:s:恒星半径' : 'style:s:textSize', val = async ()=>{ await go(page1); return (await btn(s)).value; };
			const was = await val(); await slideTo(s, was, 0.9);
			must(Math.abs((await val()) - 0.9) < 0.05, `没拖过去:${await val()}`);
			await home(); await panelTap('style:reset'); await frames(10);
			await h.board('panel', `${id}-reset-sure`);
			await page.waitForTimeout(6500); must(Math.abs((await val()) - 0.9) < 0.05, '只按了一下就恢复了');      // 过了六秒:头一下作废
			await home(); await panelTap('style:reset'); await panelTap('style:reset'); await page.waitForTimeout(1200);
			must(Math.abs((await val()) - was) < 0.02, `两下以后没恢复:${await val()} ≠ ${was}`);
			await close(); await snap(`style-${id}-reset`);
		});
	}
	await check('拖好的大小退出头显还在:平面上照着画,再进来拖杆还停在那;最后恢复默认', async ()=>{
		const plain = (await chart()).look === 'plain', where = plain ? 'stars' : 'sizes', s = plain ? 'style:s:恒星半径' : 'style:s:textSize';
		await go(where); const was = (await btn(s)).value; await slideTo(s, was, 0.8); await page.waitForTimeout(600);
		await leave(); await page.waitForTimeout(1500); await snap('flat-after-leave');
		await enter('3D 星盘'); await go(where); const kept = (await btn(s)).value;
		await home(); await panelTap('style:reset'); await panelTap('style:reset'); await page.waitForTimeout(800); await leave();
		must(Math.abs(kept - 0.8) < 0.04, `再进来是 ${kept}`);
		return { was, kept };
	});
};
