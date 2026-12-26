// 3D 星盘捧在面前时换看法:几个固定视角、俯角与经度两根拖杆、摆正、站进去天地不歪、斜着也点得中;找星页的几类
import { chartHands } from './lib/chart.mjs';

export default async (k)=>{
	const { check, must, ev, frames, panelTap, panel, slideTo, enter, leave, click, rest, read, has, snap, page } = k;
	const h = chartHands(k), { chart, look, view, close, deg } = h;
	await h.keepBoards();
	await enter('3D 星盘');
	const pose = async ()=>(await chart()).pose;
	const near = (a, b, tol, what)=>must(a !== undefined && Math.abs(((a - b + 540) % 360) - 180) <= tol, `${what}:${a} 该在 ${b} ± ${tol}`);
	// 逐帧记着一颗星相对球心在哪边:转过去的路上一帧最多跳了多少度(俯角读数是「要去的」那个,一按就变,不能拿来量)
	const glide = async (keys, act, ms = 1100)=>{
		await ev((keys)=>{ const P = window.__horosaXRProbe, log = [], [key, other] = keys; window.__pose = { log, on: true }; const f = ()=>{ if(!window.__pose.on){ return; } const a = P.posOf(key), b = P.posOf(other); if(a && b){ const v = [a.x - b.x, a.y - b.y, a.z - b.z], l = Math.hypot(...v); log.push([performance.now(), ...v.map((x)=>x / l)]); } window.__xrdevice.activeSession.requestAnimationFrame(f); }; f(); }, keys);
		await act();
		await page.waitForTimeout(ms);
		return ev(()=>{ window.__pose.on = false; const l = window.__pose.log; let step = 0, sum = 0, moved = 0; for(let i = 1; i < l.length; i += 1){ const d = Math.acos(Math.max(-1, Math.min(1, l[i][1] * l[i - 1][1] + l[i][2] * l[i - 1][2] + l[i][3] * l[i - 1][3]))) * 180 / Math.PI; if(d > 0.05){ moved += 1; } sum += d; step = Math.max(step, d); } return { step: +step.toFixed(1), sum: Math.round(sum), moved }; });
	};
	const planets = async (yaw = [-40, 40], pitch = [-60, 40])=>(await ev((o)=>window.__sim.scan(o), { step: 2, yaw, pitch })).hits.filter((x)=>x.solid && /^[bp]:(Mercury|Venus|Mars|Jupiter|Saturn|Uranus|Neptune|Pluto|Sun|Moon)$/.test(x.key));

	for(const id of ['armillary', 'plain']){
		const plain = id === 'plain', name = plain ? '简洁' : '浑天仪';
		await look(id);
		await view('orb');
		await check(`${name}:八个固定视角,俯角都对,转过去是连着的不是跳过去`, async ()=>{
			const out = {};
			// 探针只认得指过的星:先指两颗离得开的(连线的方向 = 整颗球此刻的朝向)
			await close();
			const some = await planets(), pair = some.flatMap((a, i)=>some.slice(i + 1).map((b)=>[a, b])).sort((p, q)=>deg(q[0].dir, q[1].dir) - deg(p[0].dir, p[1].dir))[0];
			must(pair, `只指得到 ${some.map((x)=>x.key)}`);
			await panelTap('tab:view');
			// 简洁画法立着的是黄极:看北天极是从上头斜 23.4° 看下去
			for(const [v, want, tol] of [['side', 4, 3], ['tilt', 34, 4], ['pole', plain ? 66.6 : 90, 1.5], ['horizon', plain ? null : 15, 4], ['ecliptic', 90, 1.5], ['vernal', null], ['flat', 90, 1.5], ['asc', null]]){
				must(await has(`ball:view:${v}`), `没有视角 ${v}`);
				const g = await glide(pair.map((x)=>x.key), ()=>panelTap(`ball:view:${v}`));
				const p = await pose();
				out[v] = `${p.pitch.toFixed(1)}/${p.lon.toFixed(0)} 一共 ${g.sum} 一帧最多 ${g.step}`;
				if(want !== null){ must(Math.abs(p.pitch - want) <= tol, `${v} 俯角 ${p.pitch}`); }
				must(g.moved > 5, `${v} 没转起来`); must(g.step < 15, `${v} 一帧跳了 ${g.step}°`);
			}
			await h.board('panel', `${id}-view`);
			await close(); await snap(`view-${id}-asc`);
			return out;
		});
		await check(`${name}:俯角、经度两根拖杆拖到哪停在哪;摆正;返回`, async ()=>{
			await panelTap('tab:view'); await panelTap('ball:lean');
			await h.board('panel', `${id}-lean`);
			await slideTo('ball:track:pitch', 0.5, 0.75); await frames(60);
			const a = await pose();
			must(Math.abs(a.pitch - 45) < 1.5, `俯角 ${a.pitch}`);
			await slideTo('ball:track:lon', 0.2, 0.5); await frames(60);
			const b = await pose();
			near(b.lon, 180, 2.5, '经度'); must(Math.abs(b.pitch - a.pitch) < 1, `拖经度时俯角变了 ${a.pitch} → ${b.pitch}`);
			await h.board('panel', `${id}-lean-set`);
			await panelTap('ball:level'); await page.waitForTimeout(1000);
			const c = await pose();
			await panelTap('ball:back');
			must(await has('ball:view:tilt') && !(await has('ball:track:pitch')), '没返回');
			return { a, b, c };
		});
		await check(`${name}:斜着的时候照样点得中行星,开的是它自己的卡`, async ()=>{
			await panelTap('tab:view'); await panelTap('ball:view:tilt'); await page.waitForTimeout(1000); await close();
			const list = await planets();
			must(list.length, '一颗行星也指不到');
			await click(list[0].dir, await ev((key)=>window.__horosaXRProbe.posOf(key), list[0].key));
			const r = await read();
			must(r.selected === list[0].key, `点的是 ${list[0].key},开的是 ${r.selected}`);
			await snap(`view-${id}-tilt-picked`);
			await ev(()=>window.__horosaXRProbe.closeCard()); await rest();
			return { picked: list[0].key, seen: list.length };
		});
		await check(`${name}:歪着时站进去,天地是平的;再捧出来、复位,朝着人的那一面回到开场`, async ()=>{
			await panelTap('tab:view'); await panelTap('view:reset'); await page.waitForTimeout(900);
			const home = await pose();
			// 站在里面时太阳与土星(隔着九十来度)各有多高:天地歪了,至少有一颗的高度变
			const heights = async ()=>{ const out = []; for(const x of ['Sun', 'Saturn']){ await panelTap('tab:find'); await panelTap('ball:findcat:body'); await panelTap(`ball:find:b:${x}`); await h.faced(`b:${x}`); out.push(await ev((key)=>{ const d = window.__horosaXRProbe.dirOf(key); return d ? Math.asin(d.y) * 180 / Math.PI : null; }, `${plain ? 'p' : 'b'}:${x}`)); } return out; };
			await view('inside'); const flat = await heights();
			await view('orb'); await panelTap('tab:view'); await panelTap('view:reset'); await page.waitForTimeout(900);
			await panelTap('ball:view:asc'); await page.waitForTimeout(900);
			await view('inside'); const now = await heights();
			must(flat.concat(now).every((x)=>x !== null), `问不到高度:${flat} / ${now}`);
			flat.forEach((x, i)=>must(Math.abs(x - now[i]) < 0.5, `歪着站进去,${['太阳', '土星'][i]}的高度从 ${x.toFixed(2)}° 变成 ${now[i].toFixed(2)}°`));
			await panelTap('tab:find');
			// 浑天仪的天顶在正头顶(简洁画法没有天顶这个点,看上面那两颗的高度)
			if(!plain){ await panelTap('ball:findcat:point'); await panelTap('ball:find:p:zenith'); await page.waitForTimeout(1500); const up = await ev(()=>window.__horosaXRProbe.dirOf('p:zenith')); must(up, '问不到天顶在哪'); const lean = deg(up, { x: 0, y: 1, z: 0 }); must(lean < 2, `天顶歪了 ${lean}°`); }
			await close(); await ev(()=>window.__horosaXRProbe.closeCard()); await snap(`view-${id}-inside-level`);
			await view('orb');
			const back = await pose();
			near(back.lon, home.lon, 6, '捧出来的经度');
			await panelTap('ball:view:asc'); await page.waitForTimeout(900); await panelTap('view:reset'); await page.waitForTimeout(900);
			const reset = await pose();
			near(reset.lon, home.lon, 3, '复位后的经度'); must(Math.abs(reset.pitch - home.pitch) < 2, `复位后的俯角 ${reset.pitch} ≠ ${home.pitch}`);
			await close();
			return { flat: flat.map((x)=>+x.toFixed(2)), now: now.map((x)=>+x.toFixed(2)), home, back, reset };
		});
		await check(`${name}:找星页的每一类都有东西,点一颗就转过去`, async ()=>{
			await view('inside');
			await panelTap('tab:find');
			const cats = (await panel()).buttons.filter((b)=>/^ball:findcat:/.test(b.id)).map((b)=>b.id.slice(13)), out = {};
			(id === 'plain' ? ['body', 'angle', 'point'] : ['body', 'star', 'angle', 'sign', 'mansion', 'point']).forEach((c)=>must(cats.includes(c), `没有 ${c} 这一类:${cats}`));
			for(const c of cats){
				await panelTap(`ball:findcat:${c}`); await frames(20);
				const b = (await panel()).buttons.filter((x)=>/^ball:find:/.test(x.id));
				must(b.length, `${c} 是空的`);
				out[c] = b.length;
				await h.board('panel', `${id}-find-${c}`);
				if(c === 'point'){ (id === 'plain' ? ['p:ve', 'p:en', 'p:pn'] : ['p:ve', 'p:en', 'p:es']).forEach((r)=>must(b.some((x)=>x.id === `ball:find:${r}`), `没有 ${r}:${b.map((x)=>x.id)}`)); }
			}
			await panelTap('ball:findcat:body');
			const first = (await panel()).buttons.find((x)=>/^ball:find:b:(Jupiter|Saturn|Mars|Venus)/.test(x.id)) || (await panel()).buttons.find((x)=>/^ball:find:b:/.test(x.id));
			await panelTap(first.id);
			const off = await h.faced(first.id.slice(10));
			await close(); await snap(`find-${id}`);
			return { ...out, turned: first.id, off };
		});
	}
	await leave();
};
