// 抓着「菜单」拖走:空手捏住底下的横条、手柄扣住空白处、握把键抓住按钮,板都跟着走,松手停住;点按钮照旧;收起再打开还在那边。
export default async (k)=>{
	const { page, check, must, ev, frames, read, rest, enter, leave, snap, panelTap, panel, openPanel } = k;
	const lay = ()=>ev(()=>{ const a = window.__horosaXRProbe.panelPoint('grab'), h = window.__sim.head(); return { yaw: Math.atan2(a.x - h.x, -(a.z - h.z)) * 180 / Math.PI, y: a.y, far: Math.hypot(a.x - h.x, a.y - h.y, a.z - h.z) }; });
	const aim = (at, dx = 0, dy = 0)=>ev(([at, dx, dy])=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at: { x: at.x + dx, y: at.y + dy, z: at.z } }), [at, dx, dy]);
	const point = (id)=>ev((id)=>window.__horosaXRProbe.panelPoint(id), id);
	const sweep = async (at, dx, dy)=>{ for(let i = 1; i <= 30; i += 1){ await aim(at, dx * i / 30, dy * i / 30); await frames(1); } await frames(20); };
	await enter('天文馆'); await openPanel(); await frames(10);
	const from = await lay();
	await check('空手捏住横条往右拖:板跟着走,松手停住', async ()=>{
		const at = await point('grab'); await aim(at); await frames(6); await snap('haul-0');
		await ev(()=>window.__sim.pinch('right', 1)); await frames(5); await sweep(at, 0.6, 0.12); await snap('haul-1');
		const mid = await lay(); await ev(()=>window.__sim.pinch('right', 0)); await frames(12); const a = await lay();
		await aim(at, -0.8, 0.9); await frames(40); const b = await lay();
		must(a.yaw - from.yaw > 15, `只挪了 ${(a.yaw - from.yaw).toFixed(1)} 度`); must(Math.abs(a.far - from.far) < 0.2, `远近变了 ${(a.far - from.far).toFixed(2)}`); must(Math.abs(b.yaw - a.yaw) < 0.01, '松手以后还在动'); must(Math.abs(mid.yaw - a.yaw) < 1, '松手那一下跳了');
		must((await panel()).buttons.length > 3 && (await read()).panel, '菜单没了'); await rest(); return { yaw: +(a.yaw - from.yaw).toFixed(1) };
	});
	await check('挪过以后按钮照样点得准;收起再打开还在那边', async ()=>{
		await panelTap('tab:time'); must((await panel()).tab === 'time', `在 ${(await panel()).tab}`); const a = await lay();
		await panelTap('close'); await rest(); await openPanel(); await frames(10); const b = await lay(); must(Math.abs(b.yaw - a.yaw) < 3, `回到了 ${b.yaw.toFixed(1)},原来 ${a.yaw.toFixed(1)}`);
		await panelTap('view:reset'); await panelTap('close'); await rest(); await openPanel(); await frames(10); const c = await lay(); must(Math.abs(c.yaw - from.yaw) < 3, `「正过来」以后在 ${c.yaw.toFixed(1)}`);
	});
	await check('手柄握把键抓着按钮也能拖,不会点着它;摇杆往前推远', async ()=>{
		await ev(()=>{ const d = window.__xrdevice; d.primaryInputMode = 'controller'; }); await frames(10);
		const hold = (at, dx = 0)=>ev(([at, dx])=>{ const c = window.__xrdevice.controllers.right, h = window.__sim.head(), o = { x: h.x + 0.2, y: h.y - 0.35, z: h.z - 0.25 }, l = Math.hypot(at.x + dx - o.x, at.y - o.y, at.z - o.z), q = window.IWER.lookRotation({ x: (at.x + dx - o.x) / l, y: (at.y - o.y) / l, z: (at.z - o.z) / l }); c.position.set(o.x, o.y, o.z); c.quaternion.set(q.x, q.y, q.z, q.w); }, [at, dx]);
		const was = await panel(), at = await point(was.buttons.find((b)=>!/^(close|local:turn)/.test(b.id)).id), tab = was.tab, a = await lay(); await hold(at); await frames(8);
		await ev(()=>window.__xrdevice.controllers.right.updateButtonValue('squeeze', 1)); await frames(5);
		for(let i = 1; i <= 30; i += 1){ await hold(at, -0.5 * i / 30); await frames(1); } await frames(15); const b = await lay(); must(a.yaw - b.yaw > 10, `只挪了 ${(a.yaw - b.yaw).toFixed(1)} 度`);
		await ev(()=>window.__xrdevice.controllers.right.updateAxes('thumbstick', 0, -1)); await page.waitForTimeout(600); await ev(()=>window.__xrdevice.controllers.right.updateAxes('thumbstick', 0, 0)); const c = await lay(); must(c.far - b.far > 0.15, `没推远:${b.far.toFixed(2)} → ${c.far.toFixed(2)}`); must((await read()).lens === 1, '放大镜跟着动了');
		await ev(()=>window.__xrdevice.controllers.right.updateButtonValue('squeeze', 0)); await frames(8); must((await panel()).tab === tab, `点着了 ${(await panel()).tab}`); await snap('haul-2');
		await ev(()=>{ window.__xrdevice.primaryInputMode = 'hand'; }); await frames(10); return { yaw: +(b.yaw - a.yaw).toFixed(1), far: +(c.far - b.far).toFixed(2) };
	});
	await check('推到最远、松手时摇杆还推着:不冒放大镜;那么远也不算走开,按 B 收得起来', async ()=>{
		await ev(()=>{ window.__xrdevice.primaryInputMode = 'controller'; }); await frames(10);
		const set = (id, v)=>ev(([id, v])=>window.__xrdevice.controllers.right.updateButtonValue(id, v), [id, v]), push = (y)=>ev((y)=>window.__xrdevice.controllers.right.updateAxes('thumbstick', 0, y), y);
		const aim = async (at)=>{ await ev((at)=>{ const c = window.__xrdevice.controllers.right, h = window.__sim.head(), o = { x: h.x + 0.2, y: h.y - 0.35, z: h.z - 0.25 }, l = Math.hypot(at.x - o.x, at.y - o.y, at.z - o.z), q = window.IWER.lookRotation({ x: (at.x - o.x) / l, y: (at.y - o.y) / l, z: (at.z - o.z) / l }); c.position.set(o.x, o.y, o.z); c.quaternion.set(q.x, q.y, q.z, q.w); }, at); await frames(8); };
		await aim(await point('grab')); await set('squeeze', 1); await frames(4); await push(-1); await page.waitForTimeout(1600); await set('squeeze', 0); await frames(30); const lens = (await read()).lens; await push(0); await frames(40);
		const far = (await lay()).far, p = await panel(); must(lens === 1, `冒出放大镜 ${lens}`); must(far > 2, `只推到 ${far.toFixed(2)} 米`); must(!p.away, '当成走开了');
		await set('b-button', 1); await frames(4); await set('b-button', 0); await frames(20); must(!(await read()).panel, '按 B 收不起来');
		await ev(()=>{ window.__xrdevice.primaryInputMode = 'hand'; }); await frames(10); await openPanel(); await frames(20); await panelTap('view:reset'); await frames(40); const back = (await lay()).far; must(back < 1.4, `「正过来」以后还在 ${back.toFixed(2)} 米`); await panelTap('close'); return { far: +far.toFixed(2) };
	});
	await rest(); await leave();
	await enter('3D 星盘'); await openPanel(); await frames(10); const base = await lay();
	await check('3D 星盘里「正过来」:挪开的菜单滑回去,不是一下跳回去', async ()=>{
		const at = await point('grab'); await aim(at); await frames(6); await ev(()=>window.__sim.pinch('right', 1)); await frames(5); await sweep(at, 0.6, 0.1); await ev(()=>window.__sim.pinch('right', 0)); await frames(12);
		const away = await lay(); must(away.yaw - base.yaw > 15, `只挪了 ${(away.yaw - base.yaw).toFixed(1)} 度`);
		const steps = await ev(async ()=>{      // 点下「正过来」以后逐帧记菜单在哪
			const P = window.__horosaXRProbe, yaw = ()=>{ const a = P.panelPoint('grab'), h = window.__sim.head(); return Math.atan2(a.x - h.x, -(a.z - h.z)) * 180 / Math.PI; }, out = [yaw()];
			P.press('view:reset'); for(let i = 0; i < 60; i += 1){ await window.__sim.frames(1); out.push(yaw()); } return out;
		});
		const jump = Math.max(...steps.slice(1).map((v, i)=>Math.abs(v - steps[i]))), all = Math.abs(steps[0] - steps[steps.length - 1]);
		must(Math.abs(steps[steps.length - 1] - base.yaw) < 3, `停在 ${steps[steps.length - 1].toFixed(1)},原来 ${base.yaw.toFixed(1)}`); must(jump < all * 0.5, `一帧里跳了 ${jump.toFixed(1)} 度(一共 ${all.toFixed(1)})`); return { jump: +jump.toFixed(1), all: +all.toFixed(1) };
	});
	await rest(); await leave();
};
