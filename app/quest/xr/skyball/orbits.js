// 浑天仪(立体)· 换个中心看:平放的黄道盘上,各星按远近(或等距)散开,绕着各自的路。摆法照桌面版(components/astro3d/skyball/center.js),
// 只是真的有高低:黄纬不为零的星浮在盘面上下。位置写在盘的坐标里(x 朝春分点,z 朝北黄极)。
import { fromSpherical, clamp } from '../../../components/planetarium/sky/vec';
import { aspectTone } from '../../../components/astro3d/skyball/palette';
import { FRAME, rgb } from './frames';
import { flat, DISC_IN } from './drawings';
import { MARK, BEAD } from './beads';
import { toneAway } from './writing';

const RADIUS = { Sun: 9, Jupiter: 6.6, Saturn: 6, Moon: 4.4, Pluto: 3.8 };
export const awaySize = (id, set)=>(RADIUS[id] || 5) * clamp(set.bodySize, 0.6, 2);

/** 每颗离盘心多远:开方缩进圈里,近的不挤作一团;等距摆则按远近次序一圈一圈排 */
export function spreadOf(m, spread){
	let far = 0;
	m.bodies.forEach((x)=>{ far = Math.max(far, x.dist); });
	Object.keys(m.orbits).forEach((id)=>(m.orbits[id].samples || []).forEach((s)=>{ far = Math.max(far, s.dist); }));
	const mean = (id)=>{ const o = m.orbits[id], s = (o && o.samples) || []; return s.length ? s.reduce((n, x)=>n + x.dist, 0) / s.length : (m.byId[id] ? m.byId[id].dist : 0); };
	const rank = m.bodies.map((x)=>x.id).sort((x, y)=>mean(x) - mean(y));
	return (id, d)=>(spread === 'even' ? 0.13 + 0.64 * (rank.indexOf(id) + 0.6) / rank.length : 0.09 + 0.7 * Math.sqrt(d / (far || 1)));
}
const spot = (radius, id, lon, lat, d)=>{ const r = radius(id, d), v = fromSpherical(lon, lat); return [v[0] * r, v[1] * r, v[2] * r]; };

export function placesOf(m, spread){
	const radius = spreadOf(m, spread), out = {};
	m.bodies.forEach((x)=>{ out[x.id] = spot(radius, x.id, x.lon, x.lat, x.dist); });
	return out;
}

/** 轨道:服务给的一圈取样,不随时刻变(换中心、换摆法才重做) */
export function writeOrbits(bag, m, pal, spread, pick, by){
	const radius = spreadOf(m, spread);
	m.bodies.forEach((x)=>{
		const o = m.orbits[x.id], s = o && o.samples;
		if(!s || s.length < 2){ return; }
		const P = s.map((q)=>spot(radius, x.id, q.lon, q.lat, q.dist)), mine = pick === `b:${x.id}`;
		if(o.closed){ P.push(P[0]); }
		bag.curve(FRAME.disc, P, rgb(toneAway(pal, x.id, by, x.sign)), mine ? 2 : 1.1, mine ? 0.95 : 0.5, mine ? 0.95 : 0.5);
	});
}

export function awayChords(e, place){
	const m = e.around;
	return e.set.layers.aspects ? m.aspects.filter((a)=>place[a.a] && place[a.b]).map((a)=>{
		const mine = e.pick === `b:${a.a}` || e.pick === `b:${a.b}`;
		return { key: `${a.a}|${a.b}|${a.aspect}`, a: a.a, b: a.b, asp: a.aspect, from: place[a.a], to: place[a.b], color: aspectTone(e.pal, a.aspect), width: mine ? 1.8 : 1, alpha: mine ? 0.9 : 0.34 };
	}) : [];
}

/** 从每颗星垂到盘面、再连到外圈度数的虚线:看它落在黄道几度 */
export function writeDrops(bag, e, place){
	const { around: m, pal } = e;
	m.bodies.forEach((x)=>{
		const p = place[x.id], mine = e.pick === `b:${x.id}`, tone = rgb(toneAway(pal, x.id, e.set.bodyColor, x.sign)), a = mine ? 0.9 : 0.34, foot = [p[0], p[1], 0];
		if(Math.abs(p[2]) > 0.012){ bag.curve(FRAME.disc, [p, foot], tone, 1, a, a, [2, 4]); }
		bag.curve(FRAME.disc, [foot, flat(x.lon, DISC_IN)], tone, 1, a, a, [2, 4]);
	});
}

/** 盘上的珠子与记号。toObject(v) = 盘坐标 → 物体坐标 */
export function awayBeads(e, place, toObject){
	const { around: m, pal, set } = e, c = m.centre, sun = m.byId.Sun;
	const balls = [{ at: toObject([0, 0, 0]), r: c === 'Sun' ? 13 : 10, tone: rgb(toneAway(pal, c, set.bodyColor)), alpha: 1, kind: c === 'Sun' ? BEAD.sun : (c === 'Saturn' ? BEAD.saturn : BEAD.ball), halo: 3.2 }];
	m.bodies.forEach((x)=>balls.push({ at: toObject(place[x.id]), r: awaySize(x.id, set), tone: rgb(toneAway(pal, x.id, set.bodyColor, x.sign)), alpha: 1, kind: x.id === 'Sun' ? BEAD.sun : (x.id === 'Saturn' ? BEAD.saturn : BEAD.ball), halo: 3.2 }));
	return { balls, sun: sun ? toObject(place.Sun) : null };
}
export function awayMarks(e, place, unit){
	const { around: m, pal, set } = e, out = [];
	m.bodies.forEach((x)=>{
		const r = awaySize(x.id, set) * unit;
		out.push({ frame: FRAME.disc, at: flat(x.lon, DISC_IN), shape: MARK.dot, size: 2.6, tone: rgb(toneAway(pal, x.id, set.bodyColor, x.sign)), near: 1, far: 1 });
		if(x.id === 'Earth'){ out.push({ frame: FRAME.disc, at: place[x.id], shape: MARK.ring, size: -r * 1.6, width: 1.4, tone: rgb(pal.gold), near: 1, far: 1 }); }
		if(e.pick === `b:${x.id}`){ out.push({ frame: FRAME.disc, at: place[x.id], shape: MARK.ring, size: -r * 2.3, width: 1.7, tone: rgb(pal.pick), near: 1, far: 1 }); }
	});
	return out;
}
