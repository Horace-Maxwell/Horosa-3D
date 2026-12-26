// 过场要的「这一片天」从哪里来:天文馆(skySource)、3D 星盘(ballSource)。两边交出同一种东西:
//   ready()          现在化得了吗;不行 = 一句原因
//   scene()          { stars [[方向, 星等]], lines [[方向, 方向]], zenith, east, asc, mc, bodies [{ id, lon, lat, tone }] }(方向一律是黄道直角坐标)
//   from(head)       此刻天球摆在哪 { C, R, q(黄道 → 世界) };人、天都可能在动,每帧现取
//   fields()         按哪一刻哪一地起盘(桌面版的 fields);undefined = 还没准备好
//   caption()        按钮带上那一行:哪一刻、哪一地
//   moved()          看着盘的时候,人又从菜单里改了时刻、地点、命盘:上回问过以后变了没有(天自己慢慢走着的不算)
//   needsSky(id)     菜单上这一样要不要先放回天空再办(各模块自己的;大家都有的见 flatDoor 的 SKY_BOUND)
//   hold(on)         过场与看盘时别放着走;home = 回去那颗按钮怎么写
import { AstroMsg } from '../../../constants/AstroText';
import { eclipticOf } from '../../../components/planetarium/sky/scene';
import { apply, applyT, dot, fromSpherical, norm360, rotZ, D2R, R2D } from '../../../components/planetarium/sky/vec';
import { L } from '../../questI18n';
import { placeName } from '../../questProfile';
import { pageOf } from '../planetariumSky';
import { FRAME } from '../skyball/frames';
import { v3, len, norm, scale, sub, cross as cross3 } from '../vecMath';
import { quatOf } from './unfold';

const IDS = { Sun: 'Sun', Moon: 'Moon', Mercury: 'Mercury', Venus: 'Venus', Mars: 'Mars', Jupiter: 'Jupiter', Saturn: 'Saturn', Uranus: 'Uranus', Neptune: 'Neptune', Pluto: 'Pluto', Node: 'North Node', SouthNode: 'South Node' };
const TONES = { Sun: '#ffd98a', Moon: '#efe9d8', Mercury: '#cdbb9f', Venus: '#f6e6bd', Mars: '#e58a68', Jupiter: '#e6c594', Saturn: '#dcc684', Uranus: '#a5d3d9', Neptune: '#8fb0e6', Pluto: '#c0adcf' };
export const toneOf = (id)=>TONES[id] || '#c9c4b6';
/** 天上写的那个符号 */
export const markOf = (id)=>({ text: AstroMsg[id] || '', font: 'ywastrochart', weight: 400 });
export const SIGN_MARKS = ['Aries', 'Taurus', 'Gemini', 'Cancer', 'Leo', 'Virgo', 'Libra', 'Scorpio', 'Sagittarius', 'Capricorn', 'Aquarius', 'Pisces'].map(markOf);
const BRIGHT = 4.9, FAR = 344;
const JUMP = 5 / 86400;                  // 两次问话之间(不到半秒)时刻差了五秒以上:是人拨的

const vec = (a)=>v3(a[0], a[1], a[2]);
/** 上升点:黄道与地平的交点,取东边那个 */
export function risingOf(zenith, east){
	const n = Math.hypot(zenith[0], zenith[1]) || 1, r = [-zenith[1] / n, zenith[0] / n, 0], s = dot(r, east) < 0 ? -1 : 1;
	return norm360(Math.atan2(r[1] * s, r[0] * s) * R2D);
}
const stamp = (f)=>{ const d = f && f.date && f.date.value, t = f && f.time && f.time.value; return d ? `${d.format('YYYY-MM-DD')} ${t ? t.format('HH:mm') : ''}`.trim() : ''; };
const captionOf = (f, place)=>[stamp(f), place, f && f.zone ? `UTC${f.zone.value}` : ''].filter(Boolean).join(' · ');

// ---------- 天文馆 ----------
//   fields() 见 PlanetariumPane;play = 播放的记性(见 skyRigPlay);space = 走进星空、换年代
export function skySource(sky, { bridge, play = null, before = null }){
	const { engine } = sky;
	let seen = null;
	const stand = ()=>{ const p = pageOf(sky), at = p.placeOf ? p.placeOf() : null; return { jd: engine.jd, at: at ? `${at.gpsLat},${at.gpsLon}` : '' }; };
	return {
		home: ()=>L('回到星空', 'Back to sky'),
		ready(){
			if(!sky.scn || !engine.catalog || !engine.catalog.tiers[0]){ return L('星空还没画好', 'The sky is not ready yet'); }
			return bridge && bridge.flatFields && bridge.flatFields() ? '' : L('这一刻的星空还没取到', 'The sky for this moment has not loaded');
		},
		scene(){
			const sc = sky.scn, cat = engine.catalog, toEcl = (h)=>applyT(sc.eclToHor, h), fromSky = (d)=>applyT(sc.eclToEq, apply(sc.rot, d)), d = cat.tiers[0], stars = [], lines = [];
			for(let i = 0; i < d.count && d.mag[i] < BRIGHT; i += 1){ stars.push([fromSky([d.pos[i * 3], d.pos[i * 3 + 1], d.pos[i * 3 + 2]]), d.mag[i]]); }      // 头一档按亮度排好
			const spot = (p)=>fromSky(fromSpherical(p.ra, p.decl));
			if(engine.layers.xingguan){ cat.asterisms.forEach((a)=>(a.lines || []).forEach(([i, j])=>{ if(a.stars[i] && a.stars[j]){ lines.push([spot(a.stars[i]), spot(a.stars[j])]); } })); }
			else { cat.lines.forEach((f)=>f.lines.forEach((l)=>{ const p = l.map(spot); for(let i = 1; i < p.length; i += 1){ lines.push([p[i - 1], p[i]]); } })); }
			const zenith = toEcl([0, 0, 1]), east = toEcl([1, 0, 0]), lst = sc.lst * D2R, eps = sc.eps * D2R;
			return {
				stars, lines, zenith, east, asc: risingOf(zenith, east), mc: norm360(Math.atan2(Math.sin(lst), Math.cos(lst) * Math.cos(eps)) * R2D),
				bodies: Object.keys(IDS).filter((id)=>sc.bodies[id]).map((id)=>{ const e = eclipticOf(sc, sc.bodies[id].dir); return { id: IDS[id], lon: e[0], lat: e[1], tone: toneOf(IDS[id]) }; }),
			};
		},
		from(head){
			const m = sky.scn.eclToHor, axis = (v)=>sky.worldDir(apply(m, v)), x = axis([1, 0, 0]), y = axis([0, 1, 0]), z = axis([0, 0, 1]), { ball } = sky;
			return { C: ball ? vec([ball.center.x, ball.center.y, ball.center.z]) : head, R: ball ? ball.radius : FAR, q: quatOf(x, y, z) };
		},
		fields: ()=>(bridge && bridge.flatFields ? bridge.flatFields() : undefined),
		caption(f){ const p = pageOf(sky), at = p.placeOf ? p.placeOf() : null; return captionOf(f, at ? placeName(at) : ''); },
		moved(){
			const now = stand(), was = seen;
			seen = now;
			return !!was && (now.at !== was.at || Math.abs(now.jd - was.jd) > JUMP);
		},
		// 从化盘那一刻起记着:过场里、等着算的时候改了时刻,落定以后也看得出来
		hold(on){ if(on && before){ before(); } if(play){ if(on){ play.away('flat'); } else { play.back('flat'); } } seen = on ? stand() : null; },
	};
}

// ---------- 3D 星盘 ----------
// 「简洁」画法没有自己的星历:天顶从盘上的中天与纬度推出来
function chartScene(chartObj, lat){
	const o = (chartObj && chartObj.chart && chartObj.chart.objects) || [], find = (id)=>o.find((x)=>x.id === id), asc = find('Asc'), mc = find('MC');
	if(!asc || !mc){ return null; }
	const eps = 23.44 * D2R, shift = Number.isFinite(mc.ra) ? norm360(Math.atan2(Math.sin(mc.ra * D2R), Math.cos(mc.ra * D2R) * Math.cos(eps)) * R2D - mc.lon) : 0, ramc = Number.isFinite(mc.ra) ? mc.ra : Math.atan2(Math.sin(mc.lon * D2R) * Math.cos(eps), Math.cos(mc.lon * D2R)) * R2D;
	const toEcl = (v)=>apply(rotZ(shift), [v[0], v[1] * Math.cos(eps) + v[2] * Math.sin(eps), v[2] * Math.cos(eps) - v[1] * Math.sin(eps)]), zenith = toEcl(fromSpherical(ramc, lat || 0)), east = toEcl(fromSpherical(ramc + 90, 0));
	return { zenith, east, asc: asc.lon, mc: mc.lon, bodies: o.filter((x)=>Object.values(IDS).includes(x.id)).map((x)=>({ id: x.id, lon: x.lon, lat: Number(x.lat) || 0, tone: toneOf(x.id) })), stars: [], lines: [] };
}
//   chart 见 skyball/chartTarget;cur() = 眼下装着的那一种画法
export function ballSource(chart, cur){
	const fields = ()=>{ const m = chart.main(); return (m && m.props && m.props.fields) || undefined; };
	const V = (p)=>vec(p);
	let seen = null;
	const axes = ()=>{
		const c = cur();
		if(c && c.arm && c.engine.now){
			const O = V(c.arm.toWorld([0, 0, 0])), at = (v)=>sub(V(c.arm.at(FRAME.ecl, v)), O), x = at([1, 0, 0]);
			return { C: O, R: len(x), x: norm(x), y: norm(at([0, 1, 0])), z: norm(at([0, 0, 1])) };
		}
		return c && c.frame ? c.frame() : null;
	};
	return {
		home: ()=>L('回到 3D 星盘', 'Back to 3D'),
		ready(){
			if(chart.swapping() || !cur() || !axes()){ return L('星盘还没画好', 'The chart is not ready yet'); }
			if(chart.centre() !== 'geo'){ return L('先把中心换回地球:平面盘都是从地球上看的', 'Switch the center back to Earth first: flat charts are drawn from Earth'); }
			return fields() ? '' : L('还没有命盘', 'There is no chart yet');
		},
		scene(){
			const e = chart.engine(), f = fields(), lat = f && f.gpsLat ? Number(f.gpsLat.value) : 0;
			if(!e || !e.now){ return chartScene(chart.reply(), lat); }
			const n = e.now, turn = rotZ(n.shift), toEcl = (h)=>apply(turn, applyT(n.eclToHor, h)), fromSky = (v)=>toEcl(apply(n.j2000ToHor, v)), d = e.catalog.tiers[0], stars = [], lines = [];
			if(d && e.set.layers.stars){ for(let i = 0; i < d.count && d.mag[i] < BRIGHT; i += 1){ stars.push([fromSky([d.pos[i * 3], d.pos[i * 3 + 1], d.pos[i * 3 + 2]]), d.mag[i]]); } }
			if(e.field && e.set.layers.mansionLines){ e.field.asterisms.forEach((a)=>{ if(a.main || a.dipper){ a.lines.forEach(([i, j])=>{ if(a.dirs[i] && a.dirs[j]){ lines.push([fromSky(a.dirs[i]), fromSky(a.dirs[j])]); } }); } }); }
			return { stars, lines, zenith: toEcl([0, 0, 1]), east: toEcl([1, 0, 0]), asc: n.axes.Asc, mc: n.axes.MC, bodies: n.bodies.filter((o)=>!e.disp.size || e.disp.has(o.id)).map((o)=>({ id: o.id, lon: o.lon, lat: o.lat, tone: toneOf(o.id) })) };
		},
		from(){ const a = axes(); return a ? { C: a.C, R: a.R, q: quatOf(a.x, a.y, a.z) } : null; },
		fields,
		caption: (f)=>captionOf(f, f && f.pos ? placeName({ name: f.pos.value || '', gpsLat: f.gpsLat && f.gpsLat.value, gpsLon: f.gpsLon && f.gpsLon.value }) : ''),
		moved(){ const f = fields(), was = seen; seen = f; return !!was && was !== f; },
		// 平面盘画的是命盘那一刻:天正转在别的时刻,先转回来
		// 这几样拨的是球上的天,盘画的是命盘那一刻:先放回立体再办
		needsSky: (id)=>id === 'local:play' || /^(time:[+-]ball:|ball:(track:time$|nudge:|play:(?!(stop|origin|back)$)))/.test(id),
		hold(on){ seen = on ? fields() : null; const e = chart.engine(); if(!on || !e){ return; } if(e.playing){ e.stop(); } if(e.offset){ e.setOffset(0); } },
	};
}
export const axesFrom = (C, x, z, R)=>{ const X = norm(x), Z = norm(sub(z, scale(X, X.x * z.x + X.y * z.y + X.z * z.z))); return { C, R, x: X, y: cross3(Z, X), z: Z }; };
