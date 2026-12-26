// 拇指在食指侧面划:系统没报也认得;系统同时报了不算两下;捏合时头显抖一下,拿着的星不掉。
// 关节的位置由这里改(window.__thumb),别的都照真的走。中英文都能跑
export default async (k)=>{
	const { page, check, must, ev, frames, read, enter, leave, selectStar, rest } = k;
	await ev(()=>{
		const raw = window.XRFrame.prototype.getJointPose, names = ['index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal', 'index-finger-tip'];
		window.__thumb = null;       // { s 沿食指走到几成, d 离骨头几厘米 }
		window.XRFrame.prototype.getJointPose = function(joint, base){
			const T = window.__thumb, pose = raw.call(this, joint, base), src = T && joint.jointName === 'thumb-tip' && [...window.__xrdevice.activeSession.inputSources].find((x)=>x.hand && x.handedness === 'right');
			if(!src || src.hand.get('thumb-tip') !== joint){ return pose; }
			const line = names.map((n)=>raw.call(this, src.hand.get(n), base).transform.position), seg = line.slice(1).map((b, i)=>Math.hypot(b.x - line[i].x, b.y - line[i].y, b.z - line[i].z)), all = seg.reduce((a, b)=>a + b, 0);
			let left = T.s * all, i = 0;
			while(i < 2 && left > seg[i]){ left -= seg[i]; i += 1; }
			const a = line[i], b = line[i + 1], f = Math.min(1, left / seg[i]);
			return { transform: new window.XRRigidTransform({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f - T.d / 100, z: a.z + (b.z - a.z) * f }, pose.transform.orientation), radius: 0.008 };
		};
	});
	const yaw = async ()=>{ const { q } = await read(); return 2 * Math.atan2(q.y, q.w) * 180 / Math.PI; };
	const wrap = (x)=>((x % 360) + 540) % 360 - 180;
	const stroke = async (from, to, ms, system = '')=>{
		await ev(([from, to, ms, system])=>new Promise((ok)=>{
			const s = window.__xrdevice.activeSession, t0 = performance.now(); let told = false;
			const f = ()=>{
				const t = Math.min(1, (performance.now() - t0) / ms);
				window.__thumb = { s: from + (to - from) * t, d: 1.6 };
				if(system && !told && t > 0.9){ told = true; window.__sim.gesture('right', system, 1); }
				if(t < 1){ s.requestAnimationFrame(f); }else{ if(system){ window.__sim.gesture('right', system, 0); } ok(); }
			};
			s.requestAnimationFrame(f);
		}), [from, to, ms, system]);
		await page.waitForTimeout(250);
	};
	const settle = ()=>page.waitForTimeout(1300);      // 一格慢慢转,约一秒转完
	const lift = async ()=>{ await ev(()=>{ window.__thumb = { s: 0.2, d: 5 }; }); await page.waitForTimeout(700); };

	await enter('天文馆');
	await ev(()=>window.__sim.place('right', { x: 0, y: -0.1, z: -1 }));
	await frames(6);
	await check('拇指往指尖划、往回划,各转一格;挪回去那一程不算', async ()=>{
		await lift();
		const a = await yaw();
		await stroke(0.1, 0.5, 220); const b = await yaw();
		await stroke(0.5, 0.1, 260);      // 马上挪回去
		await lift(); await settle(); const c = await yaw();
		await stroke(0.6, 0.15, 220); await settle(); const d = await yaw();
		must(Math.abs(wrap(b - a)) > 2, `划了没转(${wrap(b - a).toFixed(1)} 度)`);
		must(Math.abs(Math.abs(wrap(c - a)) - 30) < 1, `划一下、挪回去,一共转了 ${wrap(c - a).toFixed(1)} 度`);
		must(Math.abs(wrap(d - a)) < 1, `反着划没转回来:差 ${wrap(d - a).toFixed(1)} 度`);
		return { out: +wrap(c - a).toFixed(1), back: +wrap(d - c).toFixed(1) };
	});
	await check('慢慢蹭、只碰一下:不转', async ()=>{
		await lift();
		const a = await yaw();
		await stroke(0.1, 0.5, 1600); await stroke(0.5, 0.56, 200);
		const b = await yaw();
		must(Math.abs(wrap(b - a)) < 1, `转了 ${wrap(b - a).toFixed(1)} 度`);
	});
	await check('系统也报了这一下:只转一格', async ()=>{
		await lift();
		const a = await yaw();
		await stroke(0.1, 0.5, 220); await settle();
		const one = Math.abs(wrap((await yaw()) - a));
		await lift(); await lift();
		const b = await yaw();
		await stroke(0.1, 0.5, 220, 'swipe-left'); await settle();
		const both = Math.abs(wrap((await yaw()) - b));
		must(Math.abs(both - one) < 1, `自己认出转 ${one.toFixed(1)} 度,系统也报时转了 ${both.toFixed(1)}`);
		return { one: +one.toFixed(1), both: +both.toFixed(1) };
	});
	await check('拿着星时头显把捏合报断了几十毫秒:星不掉;真松开照样放', async ()=>{
		await ev(()=>{ window.__thumb = null; });
		const { star } = await selectStar();
		const at = await ev((key)=>window.__horosaXRProbe.posOf(key), star.key);
		await ev(async ([d, at])=>{ const S = window.__sim; S.place('right', d, { at }); await S.frames(6); S.pinch('right', 1); await S.frames(4); for(let i = 1; i <= 14; i += 1){ S.place('right', d, { at, pull: 0.2 * i / 14 }); await S.frames(1); } await S.frames(20); }, [star.dir, at]);
		must((await read()).held === star.key, '没拿起来');
		const ends = await ev(async ()=>{
			const S = window.__sim, s = window.__xrdevice.activeSession, got = []; const on = (e)=>got.push(e.type); ['selectstart', 'selectend'].forEach((t)=>s.addEventListener(t, on));
			window.__thumb = { s: 1, d: 1 };      // 指尖其实一直挨着
			for(let i = 0; i < 4; i += 1){ S.pinch('right', 0); await S.frames(3); S.pinch('right', 1); await S.frames(6); }
			['selectstart', 'selectend'].forEach((t)=>s.removeEventListener(t, on)); return got;
		});
		must(!ends.length, `抖动传下去了:${ends}`);
		must((await read()).held === star.key, '抖一下星就掉了');
		await ev(async ()=>{ const s = window.__xrdevice.activeSession; window.__ends = 0; s.addEventListener('selectend', ()=>{ window.__ends += 1; }); window.__thumb = null; window.__sim.pinch('right', 0); await window.__sim.frames(20); });
		must(await ev(()=>window.__ends) === 1, `真松开报了 ${await ev(()=>window.__ends)} 回`);
	});
	await ev(()=>{ window.__thumb = null; });
	await rest().catch(()=>{});
	await leave();
};
