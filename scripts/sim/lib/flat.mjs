// 平面盘那两组(unfold、unfoldball)共用的手脚
export function flatHands(k){
	const { page, must, ev, frames, read, panelTap, click } = k;
	const flat = ()=>ev(()=>window.__horosaXRProbe.flat());
	const till = async (cond, ms, what)=>{ const t0 = Date.now(); let f = await flat(); while(!cond(f)){ if(Date.now() - t0 > ms){ throw new Error(`${what}:等了 ${ms} 毫秒还是 ${JSON.stringify(f)}`); } await frames(2); f = await flat(); } return { f, ms: Date.now() - t0 }; };
	const landed = (kind, ms = 25000)=>till((f)=>f.phase === 'landed' && f.kind === kind && !f.busy, ms, `没化成 ${kind}`);
	const off = (ms = 6000)=>till((f)=>f.phase === 'off', ms, '没回到天空');
	const shut = async ()=>{ if((await read()).panel){ await panelTap('close'); } };
	const front = ()=>ev(()=>window.__sim.look({ x: 0, y: -0.02, z: -1 }));
	const tap = async (pt, what)=>{ must(pt, `${what} 不在眼前`); await click({ x: 0, y: 0, z: -1 }, pt); };
	const button = async (id)=>tap(await ev((id)=>window.__horosaXRProbe.flatButton(id), id), `按钮 ${id}`);
	const star = async (id)=>tap(await ev((id)=>window.__horosaXRProbe.flatPoint(id), id), `盘上的 ${id}`);
	const card = ()=>ev(()=>window.__horosaXRProbe.card());
	const texts = (c)=>JSON.stringify(c || '');
	return { flat, till, landed, off, shut, front, button, star, card, texts };
}
