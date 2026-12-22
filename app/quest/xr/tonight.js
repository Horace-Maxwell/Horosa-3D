// 「今晚看什么」:按人在的地方,从今天天黑(已经天黑就从此刻)起,挑出那时在天上、值得看的几样 —— 月亮、看得见的行星、
// 最亮的星、几处肉眼看得见的星团星云星系。按方位排好,一样样转过去看不用来回转。纯函数,高度由调用方给。
import { L } from '../questI18n';

// 肉眼看得见的深空天体:赤经、赤纬(J2000)、名字、一句话。距离取通行的数值
export const DEEP_SKY = [
	{ id: 'm45', cat: 'M45', ra: 56.75, decl: 24.117, name: ['昴星团', 'Pleiades'], fact: ['约四百四十光年外的一团年轻恒星,眼力好的数得出六七颗', 'A young star cluster about 440 light-years away; most people count six or seven stars'], rank: 78 },
	{ id: 'm42', cat: 'M42', ra: 83.822, decl: -5.391, name: ['猎户座大星云', 'Orion Nebula'], fact: ['约一千三百光年外,新的恒星正在里面形成', 'About 1,300 light-years away; new stars are forming inside it'], rank: 80 },
	{ id: 'm31', cat: 'M31', ra: 10.685, decl: 41.269, name: ['仙女座星系', 'Andromeda Galaxy'], fact: ['约二百五十万光年外,肉眼看得到的最远的东西之一', 'About 2.5 million light-years away: one of the farthest things the eye can see'], rank: 76 },
	{ id: 'core', cat: '', ra: 266.417, decl: -29.008, name: ['银河系中心', 'Centre of the Milky Way'], fact: ['约两万六千光年外,银河最宽最亮的那一段', 'About 26,000 light-years away, behind the widest, brightest part of the Milky Way'], rank: 82 },
	{ id: 'm44', cat: 'M44', ra: 130.1, decl: 19.67, name: ['鬼星团', 'Beehive Cluster'], fact: ['约六百光年外,古书里叫积尸气', 'About 600 light-years away: a faint patch that is really a cluster of stars'], rank: 58 },
	{ id: 'omega', cat: 'NGC 5139', ra: 201.697, decl: -47.48, name: ['半人马座 ω 星团', 'Omega Centauri'], fact: ['约一万七千光年外,几百万颗恒星挤成一团', 'About 17,000 light-years away: millions of stars packed together'], rank: 74 },
	{ id: 'lmc', cat: 'LMC', ra: 80.894, decl: -69.756, name: ['大麦哲伦云', 'Large Magellanic Cloud'], fact: ['约十六万光年外的一个小星系', 'A small galaxy about 160,000 light-years away'], rank: 77 },
	{ id: 'smc', cat: 'SMC', ra: 13.187, decl: -72.829, name: ['小麦哲伦云', 'Small Magellanic Cloud'], fact: ['约二十万光年外的一个小星系', 'A small galaxy about 200,000 light-years away'], rank: 66 },
];
export const deepName = (o)=>L(o.name[0], o.name[1]);
export const deepFact = (o)=>L(o.fact[0], o.fact[1]);

const DARK = -12;             // 太阳落到地平下这么多度:看得见三四等星
const STEP = 1 / 144;
export const MOST = 8;

// 天什么时候黑:此刻已经黑 = 此刻;否则往后找,黑透再过二十几分钟。整天不黑返回 null
export function darkFrom(jd, sunAlt){
	if(sunAlt(jd) < DARK){ return jd; }
	for(let t = jd; t < jd + 1.05; t += STEP){
		if(sunAlt(t) < DARK){ return t + 1 / 60; }
	}
	return null;
}

const PLANET_RANK = { Venus: 96, Jupiter: 93, Saturn: 88, Mars: 86, Mercury: 72 };
//   where(id, jd) → { alt, az };planets = [{ id, mag }];stars = [{ id, mag }];moon = { lit }
export function planTonight({ jd, where, planets, stars, moon }){
	const t = darkFrom(jd, (x)=>where('body:Sun', x).alt);
	if(t === null){ return { jd: null, list: [] }; }
	const out = [];
	const add = (id, rank, low)=>{ const p = where(id, t); if(p && p.alt >= low){ out.push({ id, rank, alt: p.alt, az: p.az }); } };
	const moonUp = where('body:Moon', t);
	const bright = moonUp && moonUp.alt > 5 && moon && moon.lit > 0.4;
	if(!moon || moon.lit > 0.02){ add('body:Moon', 100, 6); }
	planets.forEach((p)=>{ if(PLANET_RANK[p.id]){ add(`body:${p.id}`, PLANET_RANK[p.id] - Math.max(0, p.mag) * 8, 8); } });
	DEEP_SKY.forEach((o)=>add(`deep:${o.id}`, o.rank - (bright ? 22 : 0), 18));
	stars.forEach((s)=>add(`star:${s.id}`, 64 - s.mag * 9, 14));
	const list = out.sort((a, b)=>b.rank - a.rank).slice(0, MOST);
	// 从最值得看的那一样起,往右转一圈
	const first = list.length ? list[0].az : 0;
	return { jd: t, list: list.sort((a, b)=>((a.az - first + 720) % 360) - ((b.az - first + 720) % 360)) };
}
