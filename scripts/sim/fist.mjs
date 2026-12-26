// 转身与手柄摘星。空手:握拳抓住天左右挪(慢慢转)、菜单里点左转右转;手柄:握把键摘下 / 放回,扣着扳机往回拉摇杆也摘。中英文都能跑
import { skyHands } from './lib/sky.mjs';

export default async (k)=>{
	const { page, check, must, snap, ev, frames, read, enter, leave, rest, panelTap } = k;
	const { goWhen } = skyHands(k);
	const wrap = (x)=>((x % 360) + 540) % 360 - 180;
	const yaw = async ()=>{ const { q } = await read(); return 2 * Math.atan2(q.y, q.w) * 180 / Math.PI; };
	const see = async (key)=>{ await ev((d)=>window.__sim.look(d), await ev((x)=>window.__horosaXRProbe.dirOf(x), key)); await frames(20); };
	const up = async (ids)=>{ const out = []; for(const id of ids){ const d = await ev((x)=>window.__horosaXRProbe.dirOf(x), `b:${id}`); if(d && d.y > 0.1){ out.push(id); } } return out; };

	await enter('天文馆');
	// 攥拳:四指指尖收到掌心边上,拇指压在指节上(只改右手的关节,手整个照样由 place 挪)
	await ev(()=>{
		const raw = window.XRFrame.prototype.getJointPose, TIP = /^(index|middle|ring|pinky)-finger-tip$|^thumb-tip$/;
		window.__fist = null;      // 'fist' 攥着;'open' 张开
		window.XRFrame.prototype.getJointPose = function(joint, base){
			const pose = raw.call(this, joint, base), want = window.__fist;
			if(!want || !TIP.test(joint.jointName)){ return pose; }
			const src = [...window.__xrdevice.activeSession.inputSources].find((x)=>x.hand && x.handedness === 'right');
			if(!src || src.hand.get(joint.jointName) !== joint){ return pose; }
			const at = (n)=>raw.call(this, src.hand.get(n), base).transform.position, w = at('wrist'), m = at('middle-finger-phalanx-proximal'), L = Math.hypot(m.x - w.x, m.y - w.y, m.z - w.z), i = joint.jointName.startsWith('thumb') ? 2 : 0, far = want === 'fist' ? 0.5 : 1.4;
			return { transform: new window.XRRigidTransform({ x: (w.x + m.x) / 2 + i * 0.02, y: (w.y + m.y) / 2 - L * far, z: (w.z + m.z) / 2 }, pose.transform.orientation), radius: 0.008 };
		};
	});
	// 右手从 from 挪到 to 用 ms 毫秒;返回这一趟天最快每秒转几度(隔六帧量一次)
	const sweep = (from, to, ms)=>ev(async ([a, b, ms])=>{
		const S = window.__sim, P = window.__horosaXRProbe, t0 = performance.now(), yaw = ()=>{ const { q } = P.read(); return 2 * Math.atan2(q.y, q.w) * 180 / Math.PI; }; let top = 0, was = [t0, yaw()], n = 0;
		const look = ()=>{ n += 1; if(n % 6 === 0){ const now = [performance.now(), yaw()], d = Math.abs(((now[1] - was[1]) % 360 + 540) % 360 - 180) / (now[0] - was[0]) * 1000; top = Math.max(top, d); was = now; } };
		for(;;){ const f = Math.min(1, (performance.now() - t0) / ms); S.place('right', { x: 0, y: -0.1, z: -1 }, { side: a + (b - a) * f }); await S.frames(1); look(); if(f >= 1){ break; } }
		for(let i = 0; i < 40; i += 1){ await S.frames(1); look(); }
		return top;
	}, [from, to, ms]);
	const fist = async (on)=>{ await ev((on)=>{ window.__fist = on; }, on); await page.waitForTimeout(220); };
	const turns = async (name, from = 'inside')=>{
		await check(`${name}:握拳抓住往右挪,眼前的东西跟着往右走;松开手再挪不转;同时被报成捏合也照样转、不点星`, async ()=>{
			await rest();
			await sweep(-0.1, -0.1, 50); await fist('fist');
			must((await ev(()=>window.__horosaXRProbe.fist())) === 'right', '没认出攥着拳');
			const a = await yaw(), slow = await sweep(-0.1, 0.1, 900), b = await yaw();
			must(Math.abs(wrap(b - a)) > 8 && Math.abs(wrap(b - a)) < 40, `挪了二十厘米转了 ${wrap(b - a).toFixed(1)} 度`);
			const fast = await sweep(0.1, -0.1, 160); await sweep(-0.1, 0.1, 160);
			must(Math.max(slow, fast) < (from === 'outside' ? 60 : 34), `最快每秒转了 ${slow.toFixed(0)}、${fast.toFixed(0)} 度`);
			await fist('open'); const c = await yaw(); await sweep(0.1, -0.1, 300); const d = await yaw();
			must(Math.abs(wrap(d - c)) < 1, `松开了还转 ${wrap(d - c).toFixed(1)} 度`);
			const was = (await read()).selected;
			await fist('fist'); await ev(()=>window.__sim.pinch('right', 1)); await sweep(-0.1, 0.1, 900);
			const e = await yaw(); await ev(()=>window.__sim.pinch('right', 0)); await frames(12); await fist(null);
			must(Math.sign(wrap(e - d)) === Math.sign(wrap(b - a)) && Math.abs(wrap(e - d)) > 8, `带着捏合只转 ${wrap(e - d).toFixed(1)} 度`);
			must((await read()).selected === was, '攥拳点着了星');
			return { deg: +wrap(b - a).toFixed(1) };
		});
		await check(`${name}:「菜单」两边不再摆箭头;菜单里点左转、右转各转一格,慢慢转过去`, async ()=>{
			await rest(); await k.openPanel(); await panelTap('tab:home'); await panelTap('tab:view'); await snap(`grab-turn-${name}`);
			const step = async (id)=>{ const a = await yaw(), t0 = Date.now(); await panelTap(id); await page.waitForTimeout(1500); return { deg: +wrap((await yaw()) - a).toFixed(2), ms: Date.now() - t0 }; };
			const l = await step('local:turn:left'), r = await step('local:turn:right');
			must(Math.abs(Math.abs(l.deg) - 30) < 0.5 && Math.abs(l.deg + r.deg) < 0.5, `左 ${l.deg} 右 ${r.deg} 度`);
			await panelTap('close'); await rest();
			return { l, r };
		});
	};
	await turns('天文馆');
	await check('指着「菜单」握拳:抓住的是菜单,跟着手走;天不转,也不点着按钮', async ()=>{
		await rest(); await k.openPanel(); await frames(10);
		const lay = ()=>ev(()=>{ const a = window.__horosaXRProbe.panelPoint('grab'), h = window.__sim.head(); return Math.atan2(a.x - h.x, -(a.z - h.z)) * 180 / Math.PI; });
		const tab = await ev(()=>window.__horosaXRProbe.panel().tab), a = await lay(), y = await yaw(), at = await ev(()=>window.__horosaXRProbe.panelPoint(window.__horosaXRProbe.panel().buttons.find((b)=>b.id !== 'close').id));
		const put = (side)=>ev(([at, side])=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at, side }), [at, side]);
		await put(0); await frames(10); await fist('fist'); for(let i = 1; i <= 30; i += 1){ await put(0.2 * i / 30); await frames(1); } await frames(20); await snap('grab-fist');
		const b = await lay(); await fist('open'); await frames(20); const c = await lay(); await put(-0.2); await frames(20); const d = await lay(); await fist(null);
		must(b - a > 10, `菜单只挪了 ${(b - a).toFixed(1)} 度`); must(Math.abs(wrap((await yaw()) - y)) < 0.5, '天跟着转了'); must(Math.abs(c - b) < 3 && Math.abs(d - c) < 0.1, `松开以后又动了 ${(c - b).toFixed(1)} / ${(d - c).toFixed(1)}`); must((await ev(()=>window.__horosaXRProbe.panel().tab)) === tab, '点着了按钮');
		await panelTap('view:reset'); await panelTap('close'); await rest(); return { deg: +(b - a).toFixed(1) };
	});

	const pads = async (on)=>{ await ev((on)=>{ window.__xrdevice.primaryInputMode = on ? 'controller' : 'hand'; }, on); await frames(14); };
	const point = (key)=>ev(async (key)=>{
		const d = window.__xrdevice, S = window.__sim, P = window.__horosaXRProbe, h = S.head(), at = P.posOf(key), away = window.IWER.lookRotation({ x: -0.3, y: -0.9, z: -0.3 });
		d.controllers.left.position.set(h.x - 0.25, h.y - 0.5, h.z - 0.2); d.controllers.left.quaternion.set(away.x, away.y, away.z, away.w);
		const c = d.controllers.right, o = { x: h.x + 0.2, y: h.y - 0.3, z: h.z - 0.3 }, q = window.IWER.lookRotation({ x: at.x - o.x, y: at.y - o.y, z: at.z - o.z });
		c.position.set(o.x, o.y, o.z); c.quaternion.set(q.x, q.y, q.z, q.w); await S.frames(14);
		return P.read().hover;
	}, key);
	const button = async (id, on = 60)=>{ await ev((id)=>window.__xrdevice.controllers.right.updateButtonValue(id, 1), id); await page.waitForTimeout(on); await ev((id)=>window.__xrdevice.controllers.right.updateButtonValue(id, 0), id); await frames(40); };
	const grips = async (name, key)=>{
		await check(`${name} · 手柄:握把键把指着的摘到手上、再按放回;扣着扳机往回拉摇杆也摘;没指着星时锁定开着卡片的那颗`, async ()=>{
			await pads(true); await see(key);
			must((await point(key)) === key, `指着的是 ${(await read()).hover}`);
			await button('squeeze'); must((await read()).held === key, `握把键没摘下来(${(await read()).held})`);
			await snap(`grab-pad-${name}`);
			await button('squeeze'); must(!(await read()).held, '再按没放回');
			await ev(()=>window.__horosaXRProbe.closeCard());
			must((await point(key)) === key, `放回以后指着的是 ${(await read()).hover}`);
			const lens = (await read()).lens;
			await ev(async ()=>{ const c = window.__xrdevice.controllers.right, S = window.__sim; c.updateButtonValue('trigger', 1); await S.frames(6); c.updateAxes('thumbstick', 0, 1); await S.frames(20); c.updateAxes('thumbstick', 0, 0); await S.frames(4); c.updateButtonValue('trigger', 0); await S.frames(40); });
			const r = await read();
			must(r.held === key, `拉摇杆没摘下来(${r.held})`); must(r.lens === lens, '摇杆同时把放大镜也动了');
			await button('squeeze');
			await ev(async ()=>{ const c = window.__xrdevice.controllers.right, q = window.IWER.lookRotation({ x: 0.2, y: -1, z: -0.2 }); c.quaternion.set(q.x, q.y, q.z, q.w); await window.__sim.frames(40); });
			if(!(await read()).hover){ await button('squeeze'); must((await read()).locked, '没指着星时握把键没锁定'); await button('squeeze'); must(!(await read()).locked, '没解锁'); }
			await ev(()=>window.__horosaXRProbe.closeCard());
			await pads(false); await rest();
		});
	};
	await goWhen('202612240630'); await panelTap('close'); await frames(20);
	await grips('天文馆', `b:${(await up(['Venus', 'Jupiter', 'Mars']))[0]}`);
	await leave();

	await enter('3D 星盘');
	await frames(40);
	await turns('3D 星盘');
	const mine = (await ev(()=>{ const S = window.__sim; return S.scan({ yaw: [-60, 60], pitch: [-50, 70], step: 4 }).hits; })).filter((h)=>h.solid && /^b:/.test(h.key)).map((h)=>h.key)[0];
	must(mine, '眼前一颗行星都指不到');
	await grips('3D 星盘', mine);
	await leave();
};
