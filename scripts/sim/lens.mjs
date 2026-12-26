// 天文馆的放大镜与信息卡:锁着行星一直放大到圆面盖满镜面、镜心不抖、解锁退回三十倍;在高度曲线上拖着改时刻;照片;地面与天光为什么不见了。
// 都是真的捏、真的推摇杆。中英文都能跑
import { skyHands } from './lib/sky.mjs';

export default async (k)=>{
	const { page, context, check, must, snap, ev, frames, read, until, rest, enter, leave, panelTap, panel, faced, cardTap, slideTo, cost } = k;
	const { zh, keep, board, busy, goWhen, listen, heard, sky } = skyHands(k);
	const see = async (key)=>{ await ev((d)=>window.__sim.look(d), await ev((x)=>window.__horosaXRProbe.dirOf(x), key)); await frames(20); };
	// 换成手柄:左右都放在身边、指着前上方;推右边的摇杆(y < 0 = 往前)
	const pads = async (on)=>{
		await ev((on)=>{
			const d = window.__xrdevice, h = window.__sim.head();
			d.primaryInputMode = on ? 'controller' : 'hand';
			if(on){ ['left', 'right'].forEach((s)=>{ const c = d.controllers[s], q = window.IWER.lookRotation({ x: 0, y: -0.8, z: -0.6 }); c.position.set(h.x + (s === 'right' ? 0.25 : -0.25), h.y - 0.45, h.z - 0.2); c.quaternion.set(q.x, q.y, q.z, q.w); }); }
		}, on);
		await frames(12);
	};
	const stick = async (y, stop, ms = 9000)=>{
		await ev((y)=>window.__xrdevice.controllers.right.updateAxes('thumbstick', 0, y), y);
		const t0 = Date.now();
		while(Date.now() - t0 < ms && !stop(await read())){ await frames(3); }
		await ev(()=>window.__xrdevice.controllers.right.updateAxes('thumbstick', 0, 0));
		await frames(20);
		return read();
	};
	// 眼前正中那面镜子里亮的那一团:中心在哪、多宽(屏幕像素)
	const glass = async ()=>{
		const { width, height } = page.viewportSize(), r = height * 0.1, shot = await page.screenshot({ clip: { x: width / 2 - r, y: height / 2 - r, width: r * 2, height: r * 2 } });
		return ev(async (b64)=>{
			const im = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
			const g = c.getContext('2d'); g.drawImage(im, 0, 0);
			const p = g.getImageData(0, 0, c.width, c.height).data; let n = 0, x = 0, y = 0, sum = 0;
			for(let j = 0; j < c.height; j += 1){ for(let i = 0; i < c.width; i += 1){ const a = (j * c.width + i) * 4, v = (p[a] + p[a + 1] + p[a + 2]) / 3; sum += v; if(v > 45){ n += 1; x += i; y += j; } } }
			return { n, x: n ? x / n : 0, y: n ? y / n : 0, mean: sum / (c.width * c.height) };
		}, shot.toString('base64'));
	};
	const zoomTo = async (id)=>{
		await panelTap('tab:find');
		if(!(await panel()).buttons.some((b)=>b.id === `find:body:${id}`)){ await panelTap('findcat:bodies'); }
		await panelTap(`find:body:${id}`);
		await faced(`b:${id}`);
		await panelTap('find-zoom');
		const r = await until((x)=>x.lens > 2 && x.locked, 9000, `${id} 放大并锁定`);
		await see(`b:${id}`);
		await page.waitForTimeout(2500);
		return { ...r, ...(await sky()), lens: (await read()).lens };
	};
	const away = async ()=>{
		await pads(false);
		await ev(()=>window.__sim.look(null));
		await panelTap('tab:find');
		if((await read()).locked){ const b = (await panel()).buttons.find((x)=>x.id === 'find-zoom'); if(b && b.active){ await panelTap('find-zoom'); } else { await cardTap('card:lock').catch(()=>{}); } }
		await panelTap('close');
		await ev(()=>window.__horosaXRProbe.closeCard());
		await until((x)=>x.lens === 1, 5000, '镜子收起').catch(()=>{});
		await rest();
		await frames(60);
	};

	await keep();
	await enter('天文馆');
	await goWhen('202612232245');
	await panelTap('close');
	await cost(zh ? '天文馆 · 静看' : 'planetarium at rest');

	await check('放大镜:锁着木星放大看,圆面占镜子六成上下;推摇杆一直推到盖满镜面就停;头晃几毫米圆面不跳', async ()=>{
		let a = null;
		const ms = await busy('头一回放大木星', async ()=>{ a = await zoomTo('Jupiter'); });
		must(a.lens > 500, `只有 ${a.lens} 倍`);
		must(a.lensFill > 0.45 && a.lensFill < 0.85, `圆面占镜子 ${a.lensFill}`);
		await snap('jupiter-60');
		const g0 = await glass();
		let drift = 0;
		for(const d of [[0.003, 0, 0], [-0.003, 0.002, 0], [0, -0.003, 0.002], [0.002, 0.002, -0.003]]){
			await ev((d)=>{ const v = window.__xrdevice; v.position.set(v.position.x + d[0], v.position.y + d[1], v.position.z + d[2]); }, d);
			await frames(30);
			const g = await glass();
			drift = Math.max(drift, Math.hypot(g.x - g0.x, g.y - g0.y));
			await ev((d)=>{ const v = window.__xrdevice; v.position.set(v.position.x - d[0], v.position.y - d[1], v.position.z - d[2]); }, d);
			await frames(10);
		}
		must(g0.n > 200 && drift < 6, `头晃三毫米圆面挪了 ${drift.toFixed(1)} 像素(${JSON.stringify(g0)})`);
		await pads(true);
		let last = 0, same = 0;
		const b = await stick(-1, (r)=>{ same = Math.abs(r.lens - last) < 1e-6 * r.lens ? same + 1 : 0; last = r.lens; return same > 10; });
		const full = await sky();
		must(full.lensFill > 1.05 && full.lensFill < 1.45, `推到头圆面占镜子 ${full.lensFill}(${b.lens} 倍)`);
		await page.waitForTimeout(1500);
		await snap('jupiter-full');
		return { ms, lens: Math.round(a.lens), fill: +a.lensFill.toFixed(2), drift: +drift.toFixed(1), top: Math.round(b.lens), topFill: +full.lensFill.toFixed(2) };
	});
	await check('放大镜:一百五十倍上下看得见木星的四颗卫星;解锁后镜子自己退回三十倍;不锁推不过三十倍,说一声锁住还能再近', async ()=>{
		await stick(1, (r)=>r.lens < 160);
		await page.waitForTimeout(1500);
		await snap('jupiter-moons');
		const was = await read();
		await pads(false);
		await listen();
		await cardTap('card:lock');
		const t0 = Date.now(), r = await until((x)=>x.lens <= 30.01, 3000, '退回三十倍');
		const took = Date.now() - t0;
		must(!r.locked, '没解锁');
		await see('b:Jupiter');
		await pads(true);
		await stick(-1, ()=>false, 1500);
		const top = await read();
		must(top.lens <= 30.01, `没锁却推到 ${top.lens} 倍`);
		await frames(60);
		const said = (await heard()).filter((t)=>/锁住它|Lock it to zoom/.test(t));
		await snap('lens-hint');
		must(said.length === 1, `该说一回,说了:${await heard()}`);
		return { was: Math.round(was.lens), took, said: said[0] };
	});
	await check('放大镜:月亮、土星、火星各推到头,都盖满镜面就停(月面地名、土星环看图)', async ()=>{
		await away();
		const out = {};
		for(const id of ['Saturn', 'Mars', 'Moon']){
			const a = await zoomTo(id);
			await snap(`${id.toLowerCase()}-60`);
			await cost(`${id} 镜子开着(六成)`, 2500);
			await pads(true);
			let last = 0, same = 0;
			const b = await stick(-1, (r)=>{ same = Math.abs(r.lens - last) < 1e-6 * r.lens ? same + 1 : 0; last = r.lens; return same > 10; });
			await page.waitForTimeout(1500);
			await snap(`${id.toLowerCase()}-full`);
			await cost(`${id} 推到头`, 2500);
			const fill = (await sky()).lensFill;
			must(fill > 1.05 && fill < 1.45, `${id} 推到头,圆面占镜子 ${fill}`);
			out[id] = `${Math.round(a.lens)} → ${Math.round(b.lens)} 倍,占 ${fill.toFixed(2)}`;
			await away();
		}
		return out;
	});

	const noon = (jd)=>((jd + 0.5 - 5 / 24 - 0.5) % 1 + 1) % 1;      // 纽约冬令时:从当地正午起过了几成天
	const openMoon = async ()=>{
		await panelTap('tab:find');
		await panelTap('findcat:bodies');
		await panelTap('find:body:Moon');
		await faced('b:Moon');
		await panelTap('close');
		await rest();
	};
	await check('高度曲线:捏住从三成拖到七成,天跟着走;松手停在那一刻', async ()=>{
		await goWhen('202612232245');
		await openMoon();
		await board('card-moon', 'card');
		let mid = null, ms = null;
		const j0 = (await sky()).jd;
		ms = await busy('在曲线上拖', async ()=>{ mid = await slideTo('card:curve', 0.3, 0.7, { card: true, mid: async ()=>(await sky()).jd }); });
		await page.waitForTimeout(1200);
		const j1 = (await sky()).jd, x = noon(j1);
		must(Math.abs(mid - j0) > 0.001, '拖着时天没动');
		must(Math.abs(x - 0.7) * 1440 < 12, `停在正午后 ${(x * 24).toFixed(2)} 小时,该是 16.8`);
		await page.waitForTimeout(700);
		must(Math.abs((await sky()).jd - j1) < 1e-7, '没停住');
		await openMoon();
		await slideTo('card:curve', 0.5, 0.25, { card: true, mid: async ()=>{ await board('card-drag', 'card'); await snap('curve-drag'); } });
		return { ms, at: +(x * 24).toFixed(2) };
	});
	await check('高度曲线:拖到一半手丢了、系统菜单盖上来,都回到原来那一刻接着播', async ()=>{
		const out = {};
		for(const how of ['lost', 'menu']){
			await panelTap('tab:time');
			await panelTap('play:60');
			await panelTap('close');
			await rest();
			const pt = async (f)=>{ const p = await ev((f)=>window.__horosaXRProbe.cardPoint('card:curve', f), f); must(p, '卡片上没有曲线'); await ev((p)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at: p }), p); await frames(3); };
			const j0 = (await sky()).jd;
			await pt(0.3);
			await ev(()=>window.__sim.pinch('right', 1));
			await frames(4);
			for(const f of [0.35, 0.4, 0.45, 0.5, 0.55, 0.6]){ await pt(f); }
			const mid = (await sky()).jd;
			must(Math.abs(mid - j0) > 0.02, `${how}:拖着时天没动`);
			if(how === 'lost'){ await ev(()=>{ window.__xrdevice.hands.right.connected = false; }); }else{ await ev(()=>window.__xrdevice.updateVisibilityState('visible-blurred')); }
			await frames(30);
			await ev(()=>{ window.__sim.pinch('right', 0); window.__xrdevice.hands.right.connected = true; window.__xrdevice.updateVisibilityState('visible'); });
			await frames(20);
			const a = (await sky()).jd;
			await page.waitForTimeout(1500);
			const b = (await sky()).jd;
			must(Math.abs(a - j0) * 1440 < 20, `${how}:没回到原来那一刻,差 ${((a - j0) * 1440).toFixed(1)} 分`);
			must((b - a) * 86400 > 40, `${how}:没接着播(1.5 秒走了 ${((b - a) * 86400).toFixed(0)} 秒)`);
			out[how] = `拖开 ${((mid - j0) * 24).toFixed(1)} 小时,回来差 ${((a - j0) * 1440).toFixed(1)} 分`;
			await panelTap('tab:time');
			await panelTap('play:0');
			await panelTap('close');
			await rest();
		}
		return out;
	});
	await check('高度曲线:用手柄扣着扳机拖也一样', async ()=>{
		await openMoon();
		await pads(true);
		const pt = async (f)=>{
			await ev((f)=>{ const p = window.__horosaXRProbe.cardPoint('card:curve', f), c = window.__xrdevice.controllers.right, o = c.position, q = window.IWER.lookRotation({ x: p.x - o.x, y: p.y - o.y, z: p.z - o.z }); c.quaternion.set(q.x, q.y, q.z, q.w); }, f);
			await frames(4);
		};
		await pt(0.6);
		await pt(0.6);
		await ev(()=>window.__xrdevice.controllers.right.updateButtonValue('trigger', 1));
		await frames(4);
		for(const f of [0.55, 0.5, 0.45, 0.4, 0.4]){ await pt(f); }
		await ev(()=>window.__xrdevice.controllers.right.updateButtonValue('trigger', 0));
		await frames(20);
		const x = noon((await sky()).jd);
		await pads(false);
		must(Math.abs(x - 0.4) * 24 < 0.6, `停在正午后 ${(x * 24).toFixed(2)} 小时,该是 9.6`);
		return { at: +(x * 24).toFixed(2) };
	});
	await check('照片:猎户座大星云的信息卡上有照片与署名;断了网照样在', async ()=>{
		await goWhen('202612232245');
		await panelTap('tab:find');
		await panelTap('findcat:deep');
		const b = (await panel()).buttons.find((x)=>/猎户座大星云|Orion Nebula/.test(x.label));
		must(b, '名单上没有猎户座大星云');
		const ms = await busy('头一回打开带照片的卡片', async ()=>{ await panelTap(b.id); await page.waitForTimeout(2500); });
		await board('card-m42', 'card');
		const card = await ev(()=>window.__horosaXRProbe.card());
		must(!card.overflow, '卡片装不下');
		must(card.photo && card.photo.ready && card.photo.note, `照片没出来:${JSON.stringify(card.photo)}`);
		await panelTap('close');
		await snap('card-m42');
		await context.setOffline(true);
		await ev(()=>window.__horosaXRProbe.closeCard());
		await panelTap('tab:find');
		// 换一张这次没看过的:看过的留在内存里,断网也在,说明不了什么
		const far = (await panel()).buttons.find((x)=>/仙女座(大)?星系|Andromeda Galaxy/.test(x.label));
		must(far, '名单上没有仙女座星系');
		await panelTap(far.id);
		let off = null;
		for(let i = 0; i < 20 && !(off && off.photo && off.photo.ready); i += 1){ await page.waitForTimeout(300); off = await ev(()=>window.__horosaXRProbe.card()); }
		await board('card-m31-offline', 'card');
		await context.setOffline(false);
		await panelTap('close');
		must(off && off.title !== card.title && off.photo && off.photo.ready, `断网后照片没出来:${JSON.stringify(off && off.photo)}`);
		return { ms, title: card.title, rows: card.rows.slice(0, 3) };
	});
	await check('为什么地面、天光不见了:夜里看太阳说它在地平线下;白天看火星说天光会盖住它', async ()=>{
		await listen();
		await panelTap('tab:find');
		await panelTap('findcat:bodies');
		await panelTap('find:body:Sun');
		await faced('b:Sun');
		await panelTap('close');
		must((await sky()).why === '', '还没低头看它,地面就透明了');
		await see('b:Sun');
		await page.waitForTimeout(1500);
		const night = await sky(), a = (await heard()).slice();
		must(night.why === 'ground', `夜里看太阳:${night.why}`);
		await snap('why-ground');
		await ev(()=>window.__sim.look(null));
		await goWhen('202612241000');
		await panelTap('tab:find');
		await panelTap('findcat:bodies');
		await panelTap('find:body:Mars');
		await faced('b:Mars');
		await panelTap('close');
		await see('b:Mars');
		await page.waitForTimeout(1500);
		const day = await sky(), b = (await heard()).slice(a.length);
		await snap('why-air');
		await ev(()=>window.__sim.look(null));
		must(/air|both/.test(day.why), `白天看火星:${day.why}`);
		must(a.some((t)=>/地平线下|below the horizon/.test(t)) && b.some((t)=>/天光|daylight/i.test(t)), `说的是:${a} | ${b}`);
		return { night: night.why, day: day.why, said: [a.pop(), b.pop()] };
	});
	await leave();
};
