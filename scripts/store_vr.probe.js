// 商店截图(沉浸里的画面,不带面板与提示):
//   XR_SIM_SIZE=2560x1440 PROBE_JS=scripts/store_vr.probe.js node scripts/xr_sim.mjs … build/store/vr probe
(async ()=>{
	const P = window.__horosaXRProbe, sim = window.__sim, dev = window.__xrdevice;
	const wait = (ms)=>new Promise((r)=>setTimeout(r, ms));
	for(let i = 0; i < 100 && !(P.realSky && P.realSky() && P.realSky().eye && P.realSky().deep); i += 1){ await wait(200); }
	let inst = null;
	for(const el of document.querySelectorAll('.quest-stage *')){
		const k = Object.keys(el).find((x)=>/^__react(Fiber|InternalInstance)/.test(x));
		let f = k ? el[k] : null;
		while(f && !inst){ if(f.stateNode && f.stateNode.renderer && f.stateNode.jumpToTime){ inst = f.stateNode; } f = f.return; }
		if(inst){ break; }
	}
	const scene = window.BABYLON.EngineStore.LastCreatedScene;
	const T = window.__T = { P, sim, dev, inst, wait, scene };
	// 面板、把手、提示、手都不拍(画面里只有天和地)
	T.bare = (hands)=>{ scene.meshes.forEach((m)=>{ if(/^quest-xr-(panel|handle|hint|tag|card|reticle|leader)/.test(m.name) || /laserPointer/.test(m.name) || (!hands && /^quest-xr-hand-/.test(m.name))){ m.layerMask = 0; } }); };
	T.layers = (o)=>new Promise((r)=>inst.setState({ layers: { ...Object.fromEntries(Object.keys(inst.state.layers).map((k)=>[k, false])), atmosphere: true, ground: true, stars: true, bodies: true, milkyWay: true, ...o } }, r));
	T.go = async (y, m, d, h, mi)=>{ const t = (inst.playbackLastFrameTime || inst.state.time).clone(); const n = t.clone(); n.year = y; n.month = m; n.date = d; n.hour = h; n.minute = mi; n.second = 0; n.calcJdn(); inst.jumpToTime(n); await wait(2500); };
	T.shot = async (x, y, z, fov)=>{ dev.fovy = fov; sim.look({ x, y, z }); sim.place('right', { x: 0, y: -0.6, z: -0.8 }); sim.place('left', { x: 0, y: -0.6, z: -0.8 }); await wait(400); T.bare(false); await sim.frames(20); };
	T.act = async (id)=>{ const pt = P.panelPoint(id); sim.place('right', { x: 0, y: 0, z: -1 }, { at: pt }); await sim.frames(4); sim.pinch('right', 1); await sim.frames(3); sim.pinch('right', 0); await sim.frames(20); };
	T.panel = async (on)=>{ if(P.read().panel !== on){ await wait(600); for(let i = 0; i < 2; i += 1){ sim.gesture('right', 'tap', 1); await sim.frames(1); sim.gesture('right', 'tap', 0); await sim.frames(1); } await sim.frames(20); } };
	T.show = ()=>scene.meshes.forEach((m)=>{ if(/^quest-xr-(panel|handle)/.test(m.name)){ m.layerMask = 0x0FFFFFFF; } });
	await wait(9000);
	// 夏夜没有月亮:银河从南边的山后立起来
	await T.layers({ bodies: false });
	await T.go(2026, 7, 14, 23, 20);
	await T.shot(0.12, 0.42, 1, 1.25);
	return P.realSky();
})()
//---SHOT
(async ()=>{ const T = window.__T; await T.layers({ starNames: true, constellationLines: true, bodies: false }); await T.go(2027, 1, 7, 21, 30); await T.shot(0.55, 0.62, 0.75, 1.2); return 1; })()
//---SHOT
(async ()=>{ const T = window.__T; await T.layers({}); await T.go(2026, 10, 4, 17, 50); await T.shot(-1, 0.17, 0.2, 1.05); return T.P.realSky(); })()
//---SHOT
(async ()=>{ const T = window.__T; await T.go(2026, 7, 14, 23, 20); T.sim.look({ x: 0, y: 0, z: -1 }); await T.sim.frames(20); T.show(); await T.panel(true); await T.act('tab:space'); await T.act('orrery:all'); await T.panel(false); T.dev.position.set(0, 1.95, -0.42); await T.shot(0, -0.62, -1, 1.0); return T.P.orrery(); })()
//---SHOT
(async ()=>{ const T = window.__T; T.dev.position.set(0, 1.6, 0); T.sim.look({ x: 0, y: 0, z: -1 }); await T.sim.frames(20); T.show(); await T.panel(true); await T.act('orrery:off'); await T.act('deep:open'); await T.wait(3800); await T.act('deep:fwd'); await T.act('deep:fwd'); await T.panel(false); await T.wait(2500); await T.shot(0.3, 0.5, -1, 1.3); return T.P.realSky().deep; })()
