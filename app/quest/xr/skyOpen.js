// 从加载画面上的真星空接到天文馆的天空:画的是同一片天(同一刻、同一处、同样画到几等),就不从全黑渐亮 ——
// 天空头几帧只画加载画面画过的那几样(星、日月行星、夜色),垫在它底下;它撤走以后,地面、天光、银河、线与名字在半秒里长出来。
// 正逢日食、月食的(加载画面不画食相),哪一样对不上的,就作罢,照旧渐亮:错开一点跳一下,比渐亮更难看。
import { skipBlack } from './fade';

const SECONDS = 10 / 86400;                // 两边的时刻差到这么多(天转过两三分角,不到一格像素)就不接
const near = (a, b)=>Math.abs(a - b) < 1e-6;

// known = 加载画面上那片天的记录(xr/sky/nextSky.js 写的那一包),jd = 它此刻画的是哪一刻
export function sameSky(sky, known, jd){
	const e = sky.engine, L = e.layers, o = e.observer, { stage } = sky;
	return !!(known && e.scene && near(known.lat, o.lat) && near(known.lon, o.lon) && Math.abs(e.jd - jd) < SECONDS
		&& known.lim === e.baseLimit && !!known.air === (L.atmosphere !== false) && !!known.big === (e.big !== false) && !!known.ground === (L.ground !== false)
		&& L.stars !== false && L.bodies !== false && !stage.plain && !stage.room && !e.rate && !e.scene.solarEclipse && !e.scene.lunarEclipse && !(e.scene.shadow && e.scene.shadow.near) && sky.view === 'ground');
}

// 进会话之前叫。接得上就安排好,返回「进来以后(成没成都算)」要叫的收尾
export function joinSky({ sky, xr }){
	const p = typeof window !== 'undefined' && window.HorosaXrBoot ? window.HorosaXrBoot.painter : null, real = p && !p.stopped ? p.sky : null;
	if(!real || !xr || !xr.cover || !sameSky(sky, real.at, real.jd()) || !xr.cover(()=>!sky.stage.faceless)){ return null; }
	sky.rise = 0;
	sky.waiting = xr.covered;
	skipBlack();
	return ()=>{ skipBlack(false); xr.cover(null); };
}
