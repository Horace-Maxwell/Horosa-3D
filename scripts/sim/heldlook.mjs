// 摘到手上的行星、恒星像不像真的:有亮面有暗面、大小对、换手柄与左手也摘得下来、两只手各拿各的。
// 都是真的捏、真的拉;明暗从眼前那一幕的像素上量。中英文都能跑。只画一只眼(stereoEnabled: false),照模拟头显自己的视角换算
import { skyHands } from './lib/sky.mjs';

export default async (k)=>{
	const { page, check, must, snap, ev, frames, read, until, enter, leave, panelTap, faced, rest } = k;
	const { keep, goWhen } = skyHands(k);
	const shapes = ()=>ev(()=>window.__horosaXRProbe.heldShape().filter((s)=>s.at));
	const find = async (id)=>{ await panelTap('tab:find'); await panelTap('findcat:bodies'); await panelTap(`find:body:${id}`); await faced(`b:${id}`); await ev(()=>window.__horosaXRProbe.closeCard()); };      // 卡片就摆在那颗星旁边,从低处的手上看会挡着它
	// 捏住 key 往怀里拉;hand 那只手来,拉完松开。side = 停在旁边多远(两只手都拿着时别叠在一起)
	const grab = async (key, hand = 'right', side = 0)=>{
		const n = (await shapes()).length;
		await ev(async ([key, h, side])=>{
			const S = window.__sim, P = window.__horosaXRProbe, at = P.posOf(key), dir = P.dirOf(key);
			S.place(h, dir, { at }); await S.frames(6); S.pinch(h, 1); await S.frames(4);
			for(let i = 1; i <= 14; i += 1){ S.place(h, dir, { at, pull: 0.2 * i / 14, side: side * i / 14 }); await S.frames(1); }
			await S.frames(40); S.pinch(h, 0); await S.frames(30);
		}, [key, hand, side]);
		const now = await shapes();
		must((await read()).held === key && now.length === n + 1, `${hand} 没拿到 ${key}:${JSON.stringify(now)}`);
		return now;
	};
	// 眼睛转过去正对着手上那件,量它亮的一侧、暗的一侧各多亮(0–255)
	const shade = async (i = 0)=>{
		// 画的是左眼看见的:瞳距的一半在这么近的地方就是五度
		await ev((i)=>{ window.__eyeTo = (a)=>{ const h = window.__sim.head(); let e = h; for(let k = 0; k < 4; k += 1){ const x = a.x - e.x, z = a.z - e.z, l = Math.hypot(x, z) || 1, d = (window.__xrdevice.ipd || 0.063) / 2; e = { x: h.x + z / l * d, y: h.y, z: h.z - x / l * d }; } return e; }; const a = window.__horosaXRProbe.heldShape().filter((s)=>s.at)[i].at, h = window.__eyeTo(a); window.__sim.look({ x: a.x - h.x, y: a.y - h.y, z: a.z - h.z }); }, i);
		await page.waitForTimeout(700);
		const s = (await shapes())[i], shot = (await page.screenshot()).toString('base64');
		return ev(async ([b64, s])=>{
			const h = window.__eyeTo(s.at), im = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), c = new OffscreenCanvas(im.width, im.height), g = c.getContext('2d', { willReadFrequently: true });
			g.drawImage(im, 0, 0);
			const d = [s.at.x - h.x, s.at.y - h.y, s.at.z - h.z], r = Math.hypot(...d), f = d.map((v)=>v / r), flat = Math.hypot(f[0], f[2]) || 1e-6;
			const right = [-f[2] / flat, 0, f[0] / flat], up = [right[1] * f[2] - right[2] * f[1], right[2] * f[0] - right[0] * f[2], right[0] * f[1] - right[1] * f[0]], dot = (a, b)=>a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
			const l = s.sun ? [s.sun.x, s.sun.y, s.sun.z] : [-1, 0, 0], u = [dot(l, right), dot(l, up)], n = Math.hypot(...u) || 1;
			const px = Math.asin(Math.min(1, s.size / 2 / r)) * (im.height / 2) / Math.tan(window.__xrdevice.fovy / 2);      // 球在屏上的半径
			const luma = (k)=>{ const w = Math.max(1, Math.round(px * 0.06)), x = Math.round(im.width / 2 + u[0] / n * px * k), y = Math.round(im.height / 2 - u[1] / n * px * k), p = g.getImageData(x - w, y - w, 2 * w + 1, 2 * w + 1).data; let t = 0; for(let i = 0; i < p.length; i += 4){ t += p[i] * 0.2126 + p[i + 1] * 0.7152 + p[i + 2] * 0.0722; } return t / (p.length / 4); };
			return { lit: Math.round(luma(0.5)), mid: Math.round(luma(0)), dark: Math.round(luma(-0.8)), px: Math.round(px) };
		}, [shot, s]);
	};
	const down = async ()=>{ await ev(()=>window.__sim.look(null)); await rest(); await ev(()=>window.__horosaXRProbe.closeCard()); await until((r)=>!r.held, 4000, '放回天上').catch(()=>{}); await frames(40); };
	// 再捏一下就放回(两只手都试)
	const back = async (hand = 'right')=>{ await ev(async (h)=>{ const S = window.__sim; S.pinch(h, 1); await S.frames(4); S.pinch(h, 0); await S.frames(50); }, hand); };
	const lit = (q, name)=>must(q.px > 20 && q.lit > 60 && q.lit >= 4 * Math.max(1, q.dark), `${name} 看不出明暗:${JSON.stringify(q)}`);

	await keep();
	await enter('天文馆');
	await goWhen('202612232245');

	for(const id of ['Moon', 'Saturn', 'Mars']){
		await check(`手上的 ${id}:亮的一面比暗的一面亮四倍以上,大小对`, async ()=>{
			await find(id); await panelTap('close');
			const [s] = await grab(`b:${id}`);
			await page.waitForTimeout(1500);      // 高清图一条条交上去
			const q = await shade();
			await snap(`heldlook-${id}`);
			await back(); await down();
			must(s.size > 0.05 && s.size < 0.1, `大小不对:${s.size}`);
			lit(q, id);
			return q;
		});
	}
	await check('手上的恒星:一团发亮的,不是暗球', async ()=>{
		await goWhen('202612232245'); await panelTap('close');
		const star = (await ev(()=>window.__sim.scan({ step: 3, yaw: [-90, 90], pitch: [10, 60] }))).hits.find((h)=>/^s:/.test(h.key) && h.solid);
		must(star, '扫不到恒星');
		const [s] = await grab(star.key), q = await shade();
		await snap('heldlook-star'); await back(); await down();
		must(!s.sun && s.size > 0.02 && s.size < 0.07 && q.mid > 120 && q.dark > 80, `恒星不亮:${JSON.stringify({ s, q })}`);
		return { star: star.title || star.key, ...q };
	});
	await check('左手摘得下来;右手再摘一颗:两颗各在各的手上,明暗都对', async ()=>{
		await find('Jupiter'); await panelTap('close'); await grab('b:Jupiter', 'left', -0.12);
		await ev(()=>window.__horosaXRProbe.closeCard());
		const at = await ev(()=>window.__horosaXRProbe.posOf('b:Saturn'));
		must(at, '找不到土星');
		const both = await grab('b:Saturn', 'right', 0.12), a = await shade(0), b = await shade(1);
		await snap('heldlook-both');
		await back('right'); await back('left'); await down();
		must(both.length === 2 && Math.hypot(both[0].at.x - both[1].at.x, both[0].at.y - both[1].at.y, both[0].at.z - both[1].at.z) > 0.1, `两颗叠在一起:${JSON.stringify(both)}`);
		lit(a, '头一颗'); lit(b, '第二颗');
		return { a, b };
	});
	await check('手柄也摘得下来:扣住往怀里拉', async ()=>{
		await find('Jupiter'); await panelTap('close');
		const got = await ev(async ()=>{
			const d = window.__xrdevice, S = window.__sim, P = window.__horosaXRProbe, c = d.controllers.right, h = S.head(), at = P.posOf('b:Jupiter');
			d.primaryInputMode = 'controller'; await S.frames(12);
			const put = (k)=>{ const o = { x: h.x + 0.18, y: h.y - 0.25 + 0.06 * k, z: h.z - 0.45 + 0.24 * k }, v = { x: at.x - o.x, y: at.y - o.y, z: at.z - o.z }, l = Math.hypot(v.x, v.y, v.z), q = window.IWER.lookRotation({ x: v.x / l, y: v.y / l, z: v.z / l }); c.position.set(o.x, o.y, o.z); c.quaternion.set(q.x, q.y, q.z, q.w); };
			put(0); await S.frames(8); c.updateButtonValue('trigger', 1); await S.frames(4);
			for(let i = 1; i <= 14; i += 1){ put(i / 14); await S.frames(1); }
			await S.frames(40); c.updateButtonValue('trigger', 0); await S.frames(20);
			return P.read().held;
		});
		const q = got ? await shade() : null;
		await snap('heldlook-controller');
		await ev(async ()=>{ const S = window.__sim, c = window.__xrdevice.controllers.right; c.updateButtonValue('trigger', 1); await S.frames(4); c.updateButtonValue('trigger', 0); await S.frames(50); window.__xrdevice.primaryInputMode = 'hand'; await S.frames(12); });
		await down();
		must(got === 'b:Jupiter', `手柄没拿到:${got}`);
		lit(q, '木星');
		return q;
	});
	await rest().catch(()=>{});
	await leave();
};
