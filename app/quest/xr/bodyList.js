// 天体清单:日月行星与交点此刻在盘上哪里、在天上哪里,一格一个。数都从桌面版天体清单那一行来(sky/info.js 的 chartRow)。
// 头一页十二个与桌面版同(北交点、南交点在内),后面是四颗小行星、木星的四颗卫星、土星的七颗卫星与彗星
import { L, getLang } from '../questI18n';
import { CHART_BODIES, CHART_MINORS, mansionStarts } from '../../components/planetarium/sky/astro';
import { chartRow } from '../../components/planetarium/sky/info';
import { MOONS_OF } from '../../components/planetarium/sky/scene';
import { COMETS } from '../../components/planetarium/sky/comets';
import { horizonAngles } from '../../components/planetarium/sky/vec';
import { bodyLabel, cardValue, windShort } from './skyWords';

const FAINTEST = 20;      // 彗星的亮度只是照公式估的,再暗就不报数(同桌面版资料卡)
export const LISTED = [...CHART_BODIES, ...CHART_MINORS, ...MOONS_OF.Jupiter, ...MOONS_OF.Saturn, ...COMETS];

//   cusps() = 此刻的宫头(没有 = null:不写宫位)
export function createBodyList(sky, { cusps = ()=>null } = {}){
	let starts = { jd: null, list: null };
	const degrees = (alt)=>`${alt < 0 ? '−' : ''}${Math.round(Math.abs(alt))}°`;
	// 一格两行:中文「水星 射手 28°15′ 逆 / 12宫 参宿5° 东南 高45°」;英文的星座名长,宿名写不下(信息卡里有)
	return (id)=>{
		const { scn } = sky, name = bodyLabel(id), b = scn && scn.bodies[id];
		if(!b){ return { label: name, sub: '', dim: true }; }
		const [az, alt] = horizonAngles(b.seen), zh = getLang() === 'zh', at = zh ? `${windShort(az)} 高${degrees(alt)}` : `${windShort(az)} ${degrees(alt)}`;
		if(b.parent){ return { label: name, sub: b.hidden ? L(`在${bodyLabel(b.parent)}背后`, `Behind ${b.parent}`) : L(`${at} · ${b.mag.toFixed(1)} 等`, `${at} · mag ${b.mag.toFixed(1)}`), dim: b.hidden || alt < 0 }; }
		if(b.comet){ return { label: name, sub: b.mag > FAINTEST ? L(`${at} · 暗于 ${FAINTEST} 等`, `${at} · fainter than ${FAINTEST}`) : L(`${at} · 约 ${b.mag.toFixed(1)} 等`, `${at} · about mag ${b.mag.toFixed(1)}`), dim: alt < 0 }; }
		const cat = sky.engine.catalog || sky.catalog;
		if(!starts.list || Math.abs(starts.jd - scn.jd) > 1){ starts = { jd: scn.jd, list: mansionStarts(cat, scn) }; }      // 二十八宿的距星一百年才挪半度多
		const r = chartRow(scn, id, { cusps: cusps(), starts: starts.list }), sign = cardValue(r.sign);
		return zh ? { label: [name, sign, r.retro ? '逆' : ''].filter(Boolean).join(' '), sub: [r.house ? `${r.house}宫` : '', r.mansion.replace(' ', ''), at].filter(Boolean).join(' '), dim: alt < 0 }
			: { label: [name, r.retro ? 'Rx' : '', at].filter(Boolean).join(' '), sub: [sign, r.house ? `H${r.house}` : ''].filter(Boolean).join(' · '), dim: alt < 0 };
	};
}
