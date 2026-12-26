// 够星、摘星。日月行星:手指偏开几度也认得是它,往脸前、往胸口、快快一拽都拽得过来;圈在两只眼睛里都套着星。中英文都能跑
import { skyHands } from './lib/sky.mjs';

export default async (k)=>{
	const { page, check, must, snap, ev, frames, read, enter, leave, rest, panelTap } = k;
	const { goWhen } = skyHands(k);
	const see = async (key)=>{ await ev((d)=>window.__sim.look(d), await ev((x)=>window.__horosaXRProbe.dirOf(x), key)); await frames(20); };
	const up = async (ids)=>{ const out = []; for(const id of ids){ const d = await ev((x)=>window.__horosaXRProbe.dirOf(x), `b:${id}`); if(d && d.y > 0.1){ out.push(id); } } return out; };
	// 手从 { off 度偏在星的哪边 } 指过去捏住,照 path(k 0–1 → 手挪多少米)走 ms 毫秒,再松开;返回手上是谁
	const tug = async (key, { off = [0, 0], way = 'chest', cm = 9, ms = 220, before = 0 } = {})=>ev(async ([key, off, way, cm, ms, before])=>{
		const S = window.__sim, P = window.__horosaXRProbe, d = window.__xrdevice, h = S.head(), at = P.posOf(key), D = Math.PI / 180;
		S.place('left', { x: -0.6, y: -0.9, z: -0.5 });
		// 手举在星的方向上、离头四十多厘米:星高手就高
		const v = { x: at.x - h.x, y: at.y - h.y, z: at.z - h.z }, l = Math.hypot(v.x, v.y, v.z), u = { x: v.x / l, y: v.y / l, z: v.z / l }, o = { x: h.x + u.x * 0.45 + 0.1, y: h.y + u.y * 0.35 - 0.12, z: h.z + u.z * 0.45 };
		const yawOf = Math.atan2(at.x - o.x, -(at.z - o.z)) / D + off[0], alt = Math.asin((at.y - o.y) / Math.hypot(at.x - o.x, at.y - o.y, at.z - o.z)) / D + off[1], q = window.IWER.lookRotation(S.dirOf(yawOf, alt)), hand = d.hands.right;
		hand.quaternion.set(q.x, q.y, q.z, q.w); hand.position.set(o.x, o.y, o.z);
		await S.frames(20);
		const aimed = P.read().hover, why = aimed === key ? '' : JSON.stringify({ card: P.onCard(), menu: !!P.panel(), held: P.read().held, picked: P.read().selected, banner: P.read().banner, fist: P.fist(), handle: !!P.handlePoint() });
		S.pinch('right', 1); await S.frames(3);
		if(before){ await new Promise((r)=>setTimeout(r, before)); }
		const to = way === 'chest' ? { x: h.x, y: h.y - 0.45, z: h.z - 0.12 } : { x: h.x, y: h.y, z: h.z }, w = { x: to.x - o.x, y: to.y - o.y, z: to.z - o.z }, n = Math.hypot(w.x, w.y, w.z), t0 = performance.now();
		const seen = []; for(;;){ const f = Math.min(1, (performance.now() - t0) / ms), m = cm / 100 * f / n; seen.push(P.pull ? P.pull() : null); hand.position.set(o.x + w.x * m, o.y + w.y * m, o.z + w.z * m); await S.frames(1); if(f >= 1){ break; } }
		S.pinch('right', 0); await S.frames(30);
		const got = P.read();
		return { aimed, why, held: got.held, banner: got.banner, seen };
	}, [key, off, way, cm, ms, before]);
	// 放回去:手挪到空处再捏一下(信息卡跟着手,正好落在卡上就换个方向:卡上的高度曲线一捏就是拨时刻)
	const back = async ()=>{
		for(const dir of [{ x: 0.9, y: 0.6, z: -0.5 }, { x: 0.2, y: 1, z: 0.1 }, { x: 0.9, y: -0.1, z: 0.3 }]){
			if(!(await read()).held){ break; }
			await ev(async (dir)=>{ const S = window.__sim; S.place('right', dir); await S.frames(6); if(window.__horosaXRProbe.onCard()){ return; } S.pinch('right', 1); await S.frames(4); S.pinch('right', 0); await S.frames(50); }, dir);
		}
		must(!(await read()).held, '放不回去');
		await ev(async ()=>{ window.__horosaXRProbe.closeCard(); await window.__sim.frames(10); });
	};

	await enter('天文馆');
	const visible = {};
	for(const [when, ids] of [['202612231900', ['Moon', 'Saturn', 'Jupiter']], ['202612240630', ['Venus', 'Jupiter', 'Mars', 'Mercury']], ['202612241300', ['Sun', 'Venus']]]){
		await goWhen(when); await panelTap('close'); await frames(20);
		visible[when] = await up(ids);
		await check(`${when.slice(8, 10)} 点:${visible[when].join('、')} 偏开三度也认得,往胸口拽、快快一拽都到手上;不会变成拖时刻`, async ()=>{
			must(visible[when].length, `天上一颗都没有(想看 ${ids})`);
			const out = [];
			for(const id of visible[when]){
				const key = `b:${id}`;
				await see(key);
				for(const [name, o] of [['往胸口', { off: [2.4, 1.8] }], ['往脸前', { off: [-2.4, -1.8], way: 'face' }], ['快快一拽', { cm: 5, ms: 70 }], ['停一下再拽', { before: 600 }]]){
					const r = await tug(key, o);
					must(r.aimed === key, `${id} ${name}:指着的是 ${r.aimed} ${r.why}`);
					must(r.held === key, `${id} ${name}:没拽过来(手上 ${r.held},提示「${r.banner}」,收了 ${r.seen.map((x)=>(x === null ? '-' : x.toFixed(2)))})`);
					await back();
				}
				out.push(id);
			}
			return out;
		});
	}

	await check('圈套着星:两只眼睛各自看过去,圈心离星都不到 0.1 度(指着的、选中的)', async ()=>{
		await goWhen('202612240630'); await panelTap('close'); await frames(20);
		const id = (await up(['Venus', 'Jupiter', 'Mars']))[0], key = `b:${id}`;
		await see(key);
		const off = ()=>ev((key)=>{
			const P = window.__horosaXRProbe, r = P.rings(), s = P.posOf(key), h = window.__sim.head(), out = {};
			for(const kind of ['hover', 'picked']){
				const p = r[kind]; if(!p){ continue; }
				// 星在天边,两只眼睛看过去同一个方向;圈要在那个方向上
				const u = { x: s.x - h.x, y: s.y - h.y, z: s.z - h.z }, l = Math.hypot(u.x, u.y, u.z);
				out[kind] = Math.max(...[-0.0315, 0.0315].map((e)=>{ const v = { x: p.x - h.x - e, y: p.y - h.y, z: p.z - h.z }, m = Math.hypot(v.x, v.y, v.z); return Math.acos(Math.min(1, (u.x * v.x + u.y * v.y + u.z * v.z) / l / m)) * 180 / Math.PI; }));
			}
			return out;
		}, key);
		await ev(async (key)=>{ const S = window.__sim, P = window.__horosaXRProbe; S.place('right', P.dirOf(key), { at: P.posOf(key) }); await S.frames(20); }, key);
		const a = await off();
		await snap('grab-hover');
		await ev(async ()=>{ const S = window.__sim; S.pinch('right', 1); await S.frames(4); S.pinch('right', 0); await S.frames(30); });
		const b = await off();
		must(a.hover < 0.1, `指着的圈偏 ${a.hover}`);
		must(b.picked < 0.1, `选中的圈偏 ${b.picked}`);
		await snap('grab-picked');
		await ev(()=>window.__horosaXRProbe.closeCard()); await rest();
		return { hover: +a.hover.toFixed(3), picked: +b.picked.toFixed(3) };
	});
	await leave();
};
