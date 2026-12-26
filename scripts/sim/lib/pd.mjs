// 主限天球几组共用的手脚(不是一组检查:只认上一级目录里的 .mjs)
import fs from 'node:fs';
import path from 'node:path';

export const CHARTS = [
	{ id: 'simnorth', name: 'North', date: '1985-03-12', time: '14:20:00', zone: '+08:00', zoneAuto: true, place: { name: '北京', en: 'Beijing', gpsLat: 39.9042, gpsLon: 116.4074, lat: '39n54', lon: '116e24' } },
	{ id: 'simsouth', name: 'South', date: '1970-11-03', time: '06:45:00', zone: '+10:00', zoneAuto: true, place: { name: '悉尼', en: 'Sydney', gpsLat: -33.8688, gpsLon: 151.2093, lat: '33s52', lon: '151e13' } },
];
export const NAME = '主限法天球';
// 换成备好的盘重开一次页面(进去就是那张,今天正好在一生中间)
export const seed = async ({ page, boot }, module = 'pdsphere')=>{
	await page.evaluate(([list, module])=>{ localStorage.setItem('horosa.quest.profiles.v1', JSON.stringify(list)); localStorage.setItem('horosa.quest.session.v1', JSON.stringify({ profileId: list[0].id, module })); }, [CHARTS, module]);
	await boot();
};
// 天球在哪、多大(读挂在页面组件上的引擎,只看不动)
export const ballOf = (k)=>k.ev(()=>{
	for(const el of document.querySelectorAll('.quest-stage *')){
		const key = Object.keys(el).find((x)=>/^__react(Fiber|InternalInstance)/.test(x));
		for(let f = key ? el[key] : null; f; f = f.return){ const e = f.stateNode && f.stateNode.engine; if(e && e.root && e.radius){ const m = e.root.matrixWorld.elements, h = window.__sim.head(); return { x: m[12] - h.x, y: m[13] - h.y, z: m[14] - h.z, r: e.radius * Math.hypot(m[0], m[1], m[2]), rows: f.stateNode.shownRows ? f.stateNode.shownRows().length : 0, err: f.stateNode.state.err || '', loading: !!f.stateNode.state.loading }; } }
	}
	return null;
});
// 逐帧记:眼前多黑、天顶朝哪、在哪种看法;stop 时算出看得见的时候天顶一帧最多跳了多少度
export const watch = async (k, act)=>{
	await k.ev(()=>{ const P = window.__horosaXRProbe, log = []; window.__w = { log, on: true }; const f = ()=>{ if(!window.__w.on){ return; } const r = P.read(); log.push({ t: performance.now(), dark: P.dark(), z: r.pd.zenith, v: r.view, pv: r.pd.view }); window.__xrdevice.activeSession.requestAnimationFrame(f); }; f(); });
	await act();
	return k.ev(()=>{
		window.__w.on = false;
		const { log } = window.__w, deg = (a, b)=>Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180 / Math.PI;
		let seen = 0, gap = 0;
		for(let i = 1; i < log.length; i += 1){ const d = deg(log[i - 1].z, log[i].z); if(log[i].dark < 0.95){ seen = Math.max(seen, d); } gap = Math.max(gap, log[i].t - log[i - 1].t); }
		return { n: log.length, most: Math.max(...log.map((x)=>x.dark)), jumpSeen: +seen.toFixed(2), first: log[0], last: log[log.length - 1], gap: Math.round(gap) };
	});
};

// 眼前的画面原样存一张:截网页的话画布被压扁,字看不清。沉浸时模拟头显把画布挪到自己的框里;换过模块的还留着加载画面那张,挑正画着东西的
let shots = 0;
export const eye = async (k, name)=>{
	const url = await k.ev(()=>new Promise((res)=>{ window.__xrdevice.activeSession.requestAnimationFrame(()=>{
		const bright = (c)=>{ const o = document.createElement('canvas'); o.width = 80; o.height = 50; const g = o.getContext('2d', { willReadFrequently: true }); g.drawImage(c, 0, 0, 80, 50); return g.getImageData(0, 0, 80, 50).data.reduce((a, v, i)=>a + (i % 4 === 3 ? 0 : v), 0); };
		const c = [...document.querySelectorAll('canvas')].filter((x)=>x.width > 200 && x.height > 200).map((x)=>[bright(x), x]).sort((a, b)=>b[0] - a[0])[0];
		if(!c || !c[0]){ res(''); return; }
		const o = document.createElement('canvas'); o.width = c[1].width; o.height = c[1].height; const g = o.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, o.width, o.height); g.drawImage(c[1], 0, 0); res(o.toDataURL('image/png'));
	}); }));
	k.must(url, '眼前一片黑');
	shots += 1;
	fs.writeFileSync(path.join(process.argv[6], `e${String(shots).padStart(2, '0')}-${name}.png`), Buffer.from(url.split(',')[1], 'base64'));
};
