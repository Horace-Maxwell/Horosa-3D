// 3D 星盘「简洁」画法:行星名牌不压四轴的字(Asc / Dsc / MC / IC)。先把盘起到北交点正落在下降点上的那一刻,「天顶朝上」开、关都看
import { chartHands } from './lib/chart.mjs';

export default async (k)=>{
	const { check, must, ev, frames, panelTap, enter, page, has, digits } = k;
	const h = chartHands(k), { chart, look, view, close, deg } = h, NODE = 'p:North Node', DSC = 'p:Desc';
	const dir = (key)=>ev((x)=>window.__horosaXRProbe.dirOf(x), key);
	const cast = async (ms)=>{
		await panelTap('tab:chart'); if(!(await has('chart:new'))){ await panelTap('chart:back'); }
		await panelTap('chart:new'); await digits(new Date(ms).toISOString().replace(/\D/g, '').slice(0, 12));
		if(!(await has('chart:cast'))){ await panelTap('chart:back'); }
		await panelTap('chart:cast'); await page.waitForTimeout(2600); await close(); await frames(20);
	};
	const zenith = async (on)=>{
		await panelTap('tab:circles');
		const b = (await k.panel()).buttons.find((x)=>x.id === 'ball:opt:天顶朝上'); must(b, '没有「天顶朝上」');
		if(!!(b.on ?? b.active) !== on){ await panelTap('ball:opt:天顶朝上'); }
		await close(); await frames(60);
	};
	const shot = async (name)=>{
		await ev((d)=>window.__sim.look(d), await dir(DSC)); await frames(20); await h.eye(name, [0.25, 0.2, 0.5, 0.6]);
		await ev(()=>window.__sim.look(null)); await frames(10);
	};
	const clear = async ()=>{ const { laps } = await chart(); must(Array.isArray(laps) && !laps.length, `还叠着:${JSON.stringify(laps)}`); };

	await enter('3D 星盘'); await look('plain'); await view('inside'); await zenith(false);
	const near = { at: 0, off: 0 };
	await check('找到北交点落在下降点上的那一刻', async ()=>{
		// 下降点一天走一圈黄道:差几度就挪约几个四分钟,从哪边差着看北交离天底近还是离天顶近
		await ev(()=>window.__sim.scan({ yaw: [-180, 180], pitch: [-12, 40], step: 2 }));      // 探针只说得出扫到过的在哪
		must(await dir(NODE) && await dir(DSC), '北交或下降点指不到');
		let t = Date.UTC(1992, 5, 5, 12, 30), step = 1, was = null;      // 这几天北交点附近没有别的星,名牌贴着点放
		for(let i = 0; i < 9; i += 1){
			await cast(t); const off = deg(await dir(NODE), await dir(DSC));
			near.at = t; near.off = off; if(off < 1.2){ break; }
			if(was !== null && off > was){ step = -step; }
			was = off; t += step * off * 4 * 60000;
		}
		must(near.off < 4, `最近只到 ${near.off.toFixed(1)}°`);
		return { utc: new Date(near.at).toISOString(), off: +near.off.toFixed(2) };
	});
	for(const on of [false, true]){
		const name = on ? '天顶朝上' : '平放';
		await zenith(on);
		await check(`${name} · 站在里面:北交点的度数不压 Dsc,别的名牌也不叠`, async ()=>{ await shot(`tags-${on ? 'up' : 'flat'}-inside`); await clear(); return near; });
	}
	await check('天顶朝上 · 前后各挪几刻钟,从四面挨近 Dsc 都不压', async ()=>{
		for(const m of [-24, -12, 12, 24]){ await cast(near.at + m * 60000); await shot(`tags-up${m > 0 ? '+' : ''}${m}`); await clear(); }
	});
	await check('捧在面前,把北交点转到正面:照球心排的那一遍不叠(从外面看的样子看图)', async ()=>{
		await cast(near.at); await view('orb'); await panelTap('tab:find'); await panelTap('ball:findcat:body');
		for(let i = 0; i < 4 && !(await has('ball:find:b:North Node')); i += 1){ await panelTap('ball:find:next'); }
		await panelTap('ball:find:b:North Node'); await close(); const off = await h.faced('b:North Node'); await frames(40);
		await h.eye('tags-orb', [0.25, 0.15, 0.5, 0.7]); await clear(); return { off };
	});
	await view('inside'); await zenith(false);
};
