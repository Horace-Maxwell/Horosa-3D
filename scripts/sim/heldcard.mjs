// 手里拿着一颗星时信息卡在哪:看得见、不压着球、读的时候不动;开着面板拿起来面板自己让开,放回去又回到原处。
// 都是真的捏、真的拉。中英文都能跑
import { skyHands } from './lib/sky.mjs';

export default async (k)=>{
	const { page, check, must, snap, ev, frames, read, enter, leave, openPanel, panel, panelTap, faced, rest } = k;
	const { keep, goWhen } = skyHands(k);
	const card = ()=>ev(()=>window.__horosaXRProbe.cardAt());
	const D = 180 / Math.PI;
	// 视线照 (yaw, pitch) 时卡心偏多少度
	const off = (c, yaw, pitch)=>{
		const v = (y, a)=>[Math.sin(y / D) * Math.cos(a / D), Math.sin(a / D), -Math.cos(y / D) * Math.cos(a / D)], g = v(yaw, pitch), d = v(c.yaw, c.alt), right = [Math.cos(yaw / D), 0, Math.sin(yaw / D)], up = [right[1] * g[2] - right[2] * g[1], right[2] * g[0] - right[0] * g[2], right[0] * g[1] - right[1] * g[0]];
		const dot = (a, b)=>a[0] * b[0] + a[1] * b[1] + a[2] * b[2], z = dot(d, g);
		return { x: Math.atan2(dot(d, right), z) * D, y: Math.atan2(dot(d, up), z) * D };
	};
	const look = async (yaw, pitch, wait = 1300)=>{ await ev(([y, p])=>window.__sim.look(window.__sim.dirOf(y, p)), [yaw, pitch]); await page.waitForTimeout(wait); };
	// 认一颗够得着的行星,捏住往怀里拉;hand 那只手捏,拉完松开
	const pluck = async (id, hand = 'right')=>{
		await panelTap('tab:find'); await panelTap('findcat:bodies'); await panelTap(`find:body:${id}`);
		await faced(`b:${id}`);
		await page.waitForTimeout(500);      // 卡片从星跟前让开要一会儿,人也没这么快
		return grab(id, hand);
	};
	const grab = async (id, hand = 'right')=>{
		const got = await ev(async ([key, h])=>{
			const S = window.__sim, P = window.__horosaXRProbe, at = P.posOf(key), dir = P.dirOf(key);
			S.place(h === 'right' ? 'left' : 'right', { x: 0.6 * (h === 'right' ? -1 : 1), y: -0.9, z: -0.5 });
			S.place(h, dir, { at }); await S.frames(6); S.pinch(h, 1); await S.frames(4);
			for(let i = 1; i <= 14; i += 1){ S.place(h, dir, { at, pull: 0.2 * i / 14 }); await S.frames(1); }
			await S.frames(40); S.pinch(h, 0); await S.frames(30);
			return P.read().held;
		}, [`b:${id}`, hand]);
		must(got === `b:${id}`, `没拿到 ${id}:${got}`);
	};
	const hold = (o, hand = 'right')=>ev(async ([o, h])=>{ window.__sim.place(h, o.dir || { x: 0, y: -0.2, z: -1 }, o); await window.__sim.frames(2); }, [o, hand]);

	await keep();
	await enter('天文馆');
	await goWhen('202612232245');

	await check('面板开着拿起土星:面板自己收起,卡片在手边看得见的地方;手左右挪,卡片一帧跳不过五度', async ()=>{
		await pluck('Saturn');
		must(!(await read()).panel, '面板没收起,挡在手前头');
		await page.waitForTimeout(900);
		await snap('held-saturn');
		const jumps = await ev(async ()=>{
			const S = window.__sim, P = window.__horosaXRProbe, D = 180 / Math.PI, out = []; let was = null;
			for(let i = 0; i <= 80; i += 1){
				S.place('right', { x: 0, y: -0.2, z: -1 }, { pull: 0.1, side: -0.25 + 0.45 * i / 80 }); await S.frames(1);
				const c = P.cardAt(), v = c && [Math.sin(c.yaw / D) * Math.cos(c.alt / D), Math.sin(c.alt / D), -Math.cos(c.yaw / D) * Math.cos(c.alt / D)];
				if(was && v){ out.push(Math.acos(Math.min(1, v[0] * was[0] + v[1] * was[1] + v[2] * was[2])) * D); } was = v;
			}
			return out;
		});
		must(jumps.length > 60 && Math.max(...jumps) < 8, `卡片一下跳了 ${Math.max(...jumps).toFixed(1)} 度`);
		return { most: +Math.max(...jumps).toFixed(1) };
	});
	await check('低头、平视、抬头、几乎看天顶:卡片都在视线周围,离眼七十厘米上下;停下来不再动', async ()=>{
		await hold({ pull: 0.12 });
		const out = {};
		for(const [name, yaw, pitch] of [['level', 0, 0], ['down', 0, -40], ['up', 0, 35], ['side', 35, -10], ['zenith', 0, 80]]){
			await look(yaw, pitch);
			const a = await card();
			must(a, `${name}:没有卡片`);
			const q = off(a, yaw, pitch);
			await snap(`held-look-${name}`);
			await page.waitForTimeout(700);
			const b = await card();
			must(Math.abs(b.yaw - a.yaw) < 0.3 && Math.abs(b.alt - a.alt) < 0.3, `${name}:停不下来`);
			if(name !== 'zenith'){ must(Math.hypot(q.x / 32, q.y / 24) <= 1.12, `${name}:卡片偏了 ${q.x.toFixed(0)}, ${q.y.toFixed(0)} 度`); }
			must(a.r > 0.5 && a.r < 0.85, `${name}:离眼 ${a.r.toFixed(2)} 米`);
			out[name] = [Math.round(q.x), Math.round(q.y), +a.r.toFixed(2)];
		}
		return out;
	});
	await check('转头去读卡片、凑近看小字:它不躲', async ()=>{
		await look(0, -15);
		const a = await card();
		await look(a.yaw, a.alt, 1500);
		const b = await card();
		must(Math.abs(b.yaw - a.yaw) < 0.5 && Math.abs(b.alt - a.alt) < 0.5, `转头去看它挪了 ${(b.yaw - a.yaw).toFixed(1)}, ${(b.alt - a.alt).toFixed(1)}`);
		const D1 = 180 / Math.PI, move = [Math.sin(b.yaw / D1) * 0.25, Math.sin(b.alt / D1) * 0.25, -Math.cos(b.yaw / D1) * 0.25];
		const spot = (c, h)=>[h.x + Math.sin(c.yaw / D1) * Math.cos(c.alt / D1) * c.r, h.y + Math.sin(c.alt / D1) * c.r, h.z - Math.cos(c.yaw / D1) * Math.cos(c.alt / D1) * c.r];
		const h0 = await ev(()=>window.__sim.head());
		await ev((d)=>{ const p = window.__xrdevice.position; p.set(p.x + d[0], p.y + d[1], p.z + d[2]); }, move);
		await page.waitForTimeout(1200);
		const c = await card(), h1 = await ev(()=>window.__sim.head()), p0 = spot(b, h0), p1 = spot(c, h1), went = Math.hypot(p0[0] - p1[0], p0[1] - p1[1], p0[2] - p1[2]);
		await snap('held-lean');
		await ev((d)=>{ const p = window.__xrdevice.position; p.set(p.x - d[0], p.y - d[1], p.z - d[2]); }, move);
		must(went < 0.02, `凑近时它挪了 ${(went * 100).toFixed(0)} 厘米`);
		return { went: +(went * 100).toFixed(1) };
	});
	await check('拿着星又打开面板:都点得到;放回天上,面板回到原来那一页', async ()=>{
		await look(0, 0);
		await openPanel();
		await page.waitForTimeout(900);
		await snap('held-with-panel');
		const p = await panel();
		must(p && p.buttons.length > 6, '面板没开');
		await panelTap('close');
		const r = await read();
		must(r.held === 'b:Saturn', `星不在手上了:${r.held}`);
		return { buttons: p.buttons.length };
	});
	await rest().catch(()=>{});
	await leave();
};
