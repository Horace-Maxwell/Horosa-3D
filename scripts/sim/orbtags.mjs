// 3D 星盘「简洁」画法捧在面前:从各个固定视角、转着看、走近看,名牌之间、名牌与四轴的字一处不叠(按眼睛此刻看到的算);走进球里再捧出来也一样
import { chartHands } from './lib/chart.mjs';

export default async (k)=>{
	const { check, must, ev, frames, panelTap, enter, slideTo, page } = k;
	const h = chartHands(k), { chart, look, view, close } = h;
	const clear = async (what)=>{ const c = await chart(); must(c.held === true, `${what}:没按眼睛排`); must(Array.isArray(c.laps) && !c.laps.length, `${what} 还叠着:${JSON.stringify(c.laps)}`); };
	const shot = (name)=>h.eye(name, [0.25, 0.2, 0.5, 0.75]);
	const zenith = async (on)=>{
		await panelTap('tab:circles');
		const b = (await k.panel()).buttons.find((x)=>x.id === 'ball:opt:天顶朝上'); must(b, '没有「天顶朝上」');
		if(!!(b.on ?? b.active) !== on){ await panelTap('ball:opt:天顶朝上'); }
		await close();
	};

	await enter('3D 星盘'); await look('plain'); await view('orb');
	for(const up of [false, true]){
		await zenith(up);
		await check(`${up ? '天顶朝上' : '平放'} · 从各个固定视角看,一处不叠`, async ()=>{
			const seen = [];
			for(const v of ['tilt', 'side', 'asc', 'horizon', 'vernal', 'pole', 'flat']){
				await panelTap('tab:view'); if(!(await k.has(`ball:view:${v}`))){ continue; }
				await panelTap(`ball:view:${v}`); await close(); await page.waitForTimeout(600); await frames(60);
				await shot(`orb-${up ? 'up' : 'flat'}-${v}`); await clear(v); seen.push(v);
			}
			must(seen.length >= 5, `只看了 ${seen}`);
			return { seen };
		});
	}
	await zenith(false);
	await check('绕着转一圈,每停一处都不叠', async ()=>{
		await panelTap('tab:view'); await panelTap('ball:lean'); await slideTo('ball:track:pitch', 0.5, 0.56);
		const out = [];
		for(const x of [0.04, 0.16, 0.28, 0.4, 0.52, 0.64, 0.76, 0.88]){ await slideTo('ball:track:lon', 0.5, x); await frames(70); await clear(`经度 ${x}`); out.push(+(await chart()).pose.lon.toFixed(0)); }
		await panelTap('ball:back'); await close();
		return { out };
	});
	await check('走近、偏到一边、低下头看:照样不叠', async ()=>{
		const was = await ev(()=>{ const p = window.__xrdevice.position; return [p.x, p.y, p.z]; });
		try{
			for(const [x, y, z] of [[0.35, 0, -0.25], [-0.45, -0.25, -0.1], [0, 0.35, -0.2]]){
				await ev((p)=>window.__xrdevice.position.set(...p), [was[0] + x, was[1] + y, was[2] + z]); await frames(80); await clear(`挪到 ${[x, y, z]}`);
			}
			await shot('orb-moved');
		}finally{ await ev((p)=>window.__xrdevice.position.set(...p), was); await frames(20); }
	});
	await check('「找」里点四轴:让开过的也找得到、转得到正面,转到了照样不叠', async ()=>{
		const off = {};
		for(const id of ['Desc', 'Asc', 'IC', 'MC', 'Desc']){
			await panelTap('tab:find'); await panelTap('ball:findcat:angle'); must(await k.has(`ball:find:x:${id}`), `「找」里没有 ${id}`);
			await panelTap(`ball:find:x:${id}`); await close(); off[id] = await h.faced(`x:${id}`); await frames(60); await clear(id);
		}
		return off;
	});
	await check('走进球里照球心排、不叠;再捧出来照眼睛排、不叠', async ()=>{
		await view('inside'); const c = await chart(); must(c.held === false && !c.laps.length, `里面:${JSON.stringify([c.held, c.laps])}`);
		await view('orb'); await close(); await frames(60); await clear('捧出来');
	});
	await view('inside');
};
