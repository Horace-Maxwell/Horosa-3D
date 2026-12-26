// 商店截图:沉浸里的真画面,不带面板、提示与手。store_assets.sh 用它拍;单独跑:
//   XR_SIM_SIZE=2560x1440 PROBE_JS=scripts/store_vr.probe.js node scripts/xr_sim.mjs … <输出目录> probe      天文馆
//   另加 PROBE_MODULE="3D 星盘"(英文界面写 "3D chart")                                                    浑天仪
(async ()=>{
	const P = window.__horosaXRProbe, sim = window.__sim, dev = window.__xrdevice, wait = (ms)=>new Promise((r)=>setTimeout(r, ms));
	const T = window.__T = { P, sim, dev, wait, chart: !!P.chart, keep: null, over: null };
	T.shot = async (x, y, z, fov)=>{ dev.fovy = fov; sim.look({ x, y, z }); ['right', 'left'].forEach((h)=>sim.place(h, { x: 0, y: -0.6, z: -0.8 })); await wait(1200); await sim.frames(30); };
	// 照菜单自己指的路一颗颗点过去
	T.act = async (id)=>{ for(let i = 0; i < 8; i += 1){ const at = P.route(id), pt = at && P.panelPoint(at); if(!pt){ throw new Error(`菜单里没有 ${id}`); } sim.place('right', { x: 0, y: 0, z: -1 }, { at: pt }); await sim.frames(4); sim.pinch('right', 1); await sim.frames(3); sim.pinch('right', 0); await sim.frames(20); if(at === id){ return; } } };
	T.panel = async (on)=>{ if(P.read().panel !== on){ await wait(600); for(let i = 0; i < 2; i += 1){ sim.gesture('right', 'tap', 1); await sim.frames(1); sim.gesture('right', 'tap', 0); await sim.frames(1); } await sim.frames(20); } };
	// 一帧里最后画到眼前的那一趟是手、面板与提示:平时整趟不画。太阳系模型也在那一趟里,拍它时只留它(T.keep)
	const r = window.__renderers.find((x)=>x.xr && x.xr.isPresenting), raw = r.render.bind(r);
	let last = null;
	const WORDS = ['a_uv', 'a_cell'];     // 写字的网格才有的属性
	const tick = ()=>{ T.over = last; last = null; dev.activeSession.requestAnimationFrame(tick); };
	dev.activeSession.requestAnimationFrame(tick);
	await sim.frames(3);
	r.render = (s, c)=>{
		last = s;
		if(s !== T.over){
			if(!T.mute){ return raw(s, c); }
			const words = []; s.traverse((k)=>{ if(k.visible && k.isMesh && k.geometry && WORDS.some((x)=>k.geometry.attributes[x])){ words.push(k); k.visible = false; } });
			T.muted = words.length;
			const out = raw(s, c); words.forEach((k)=>{ k.visible = true; });
			return out;
		}
		if(!T.keep){ return undefined; }
		const was = s.children.map((k)=>k.visible);
		s.children.forEach((k)=>{ if(!T.keep.includes(k)){ k.visible = false; } });
		const out = raw(s, c);
		s.children.forEach((k, i)=>{ k.visible = was[i]; });
		return out;
	};
	T.lit = ()=>T.over.children.filter((k)=>k.visible);
	await wait(6000);
	if(T.chart){ await T.shot(0.1, 0.42, -1, 1.35); return P.chart(); }
	const e = T.e = window.__horosaPlanetarium.engine;
	T.first = { ...e.layers };
	T.layers = (o)=>{ e.setLayers({ ...Object.fromEntries(Object.keys(T.first).map((k)=>[k, false])), atmosphere: true, ground: true, stars: true, bodies: true, milkyWay: true, photos: true, ...o }); };
	T.go = async (y, m, d, h, mi)=>{ e.setRate(0); e.setTime(Date.UTC(y, m - 1, d, h, mi) / 86400000 + 2440587.5 - (e.zoneDays || 0)); await wait(2500); };
	// 夏夜没有月亮:银河从南边的山后立起来
	T.layers({ bodies: false });
	await T.go(2026, 7, 14, 23, 20);
	await T.shot(0.12, 0.42, 1, 1.25);
	return P.sky();
})()
//---SHOT
(async ()=>{ const T = window.__T; if(T.chart){ await T.shot(-1, 0.5, 0.2, 1.35); return 1; } T.layers({ starNames: true, constellationLines: true, constellationNames: true, bodies: false }); await T.go(2027, 1, 7, 21, 30); await T.shot(0.55, 0.67, 0.75, 1.2); return 1; })()
//---SHOT
(async ()=>{
	const T = window.__T;
	if(T.chart){
		// 从外面看:整架仪器摆在正中
		T.sim.look({ x: 0, y: 0, z: -1 }); await T.panel(true); await T.act('tab:view');
		const far = T.P.panel().buttons.find((x)=>/^view:/.test(x.id) && !x.active && x.id !== 'view:reset').id;
		await T.act(far); await T.panel(false); await T.wait(2500);
		T.dev.position.set(0, 1.62, 0.28); await T.shot(0, -0.17, -1, 1.02);
		return far;
	}
	T.layers({}); await T.go(2026, 10, 4, 17, 50); await T.shot(-1, 0.10, 0.2, 1.05); return T.P.sky();
})()
//---SHOT
(async ()=>{
	const T = window.__T;
	// 封面、头图上只留标志:仪器上的字全藏(Meta 要求封面不带多余文字),圈环星点照旧
	if(T.chart){ T.mute = true; T.dev.position.set(0, 1.62, 0.7); await T.shot(-0.36, -0.16, -1, 1.02); return `封面:仪器靠右,藏了 ${T.muted} 批字`; }
	await T.go(2026, 7, 14, 23, 20); T.sim.look({ x: 0, y: 0, z: -1 }); await T.sim.frames(20);
	const was = T.lit();
	await T.panel(true); await T.act('tab:space'); await T.act('orrery:all'); await T.panel(false); await T.wait(1500);
	T.keep = T.lit().filter((k)=>!was.includes(k));
	T.dev.position.set(0, 1.95, -0.42); await T.shot(0, -0.62, -1, 1.0);
	return [T.keep.length, T.P.orrery()];
})()
//---SHOT
(async ()=>{
	const T = window.__T;
	if(T.chart){ T.dev.position.set(0, 1.62, 1.0); await T.shot(-0.40, -0.13, -1, 1.18); return '头图:仪器靠右,上下留边'; }
	T.keep = null; T.dev.position.set(0, 1.6, 0); T.sim.look({ x: 0, y: 0, z: -1 }); await T.sim.frames(20);
	await T.panel(true); await T.act('orrery:off'); await T.act('deep:open'); await T.wait(3800); await T.act('deep:fwd'); await T.act('deep:fwd'); await T.panel(false); await T.wait(2500);
	await T.shot(0.3, 0.5, -1, 1.3);
	return T.P.realSky();
})()
