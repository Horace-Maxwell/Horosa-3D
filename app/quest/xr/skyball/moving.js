// 浑天仪(立体)· 跟着时刻走的东西:宫界、四轴、相位线、星体、虚点、星下点、记号、量角。每走一步照此刻的天空重写一遍(都不大);
// 粗细、大小、浓淡、虚实照桌面版(components/astro3d/skyball/bodies.js、circles.js)。纯计算,不碰画面。
import { fromSpherical, clamp, toSpherical, apply, mul, rotX, norm360, wrap180, D2R } from '../../../components/planetarium/sky/vec';
import { bodyColor, aspectTone } from '../../../components/astro3d/skyball/palette';
import { arcBetween } from '../../../components/astro3d/skyball/brush';
import { MAIN, MINOR } from '../../../components/astro3d/skyball/chartSky';
import { MANSIONS } from '../../../components/planetarium/sky/lines';
import { FRAME, toObject, rgb } from './frames';
import { BEAD, MARK } from './beads';
import { SIZE, SMALL, FEET } from './earthBall';
import { precessionAt, PRECESSION_YEARS, dipperTip } from './drawings';
import { poleList, dsoOf, focusOf } from './writing';

const RADIUS = { Sun: 9, Moon: 8, Jupiter: 6, Saturn: 5.4, Venus: 5.4 };
const solid = (x)=>x.kind === 'planet' || x.kind === 'minor';
/** 一颗星画多大(桌面像素) */
export const sizeOf = (x, set)=>(solid(x) ? (RADIUS[x.id] || (x.kind === 'minor' ? 3.6 : 4.8)) : 3.6) * set.bodySize;

/** 相位线:[{ key, a, b, asp, from, to, color, width, near, dash, mine }];两端 = 地平向量。拨弦、画线、写符号都从这里取 */
export function chordsOf(e){
	const { now, pal } = e, on = new Set((e.bodies || []).map((x)=>x.id)), me = focusOf(e);
	return e.set.layers.aspects ? (e.aspects || []).filter((a)=>on.has(a.a) && on.has(a.b)).map((a)=>{
		const mine = !!me && (a.a === me || a.b === me), tight = clamp(1 - a.orb / 9, 0, 1);
		return { key: `${a.a}|${a.b}|${a.asp}`, a: a.a, b: a.b, asp: a.asp, from: now.byId[a.a].hor, to: now.byId[a.b].hor, color: aspectTone(pal, a.asp), width: mine ? 1.5 + tight * 0.8 : 0.8 + tight * 0.7, alpha: mine ? 0.92 : (me ? 0.13 : 0.22 + tight * 0.4), dash: a.asp === 0 || a.asp === 60 };
	}) : [];
}
const PX = 0.0028;
export function writeChords(bag, frame, chords, hidden){
	chords.forEach((c)=>{ if(!hidden || !hidden.has(c.key)){ bag.seg(frame, c.from, c.to, rgb(c.color), c.width, c.alpha, c.alpha, c.dash ? 8 * PX : 0, 0, c.dash ? 0.5 : 1); } });
}

export function writeLines(bag, e, chords, hidden){
	const { now, pal, set } = e, L = set.layers, up = (lon, list)=>list.map((b)=>fromSpherical(lon, b));
	if(L.houses && now.cusps){ now.cusps.forEach((c)=>bag.curve(FRAME.ecl, up(c, [-7, -10.5, -14]), rgb(pal.house), 1.4, 0.95, 0.12)); }
	['Asc', 'Desc', 'MC', 'IC'].forEach((id)=>bag.curve(FRAME.ecl, up(now.axes[id], [-14, -7, 0, 7, 9.5]), rgb(pal.axis), 1.9, 1, 0.3));
	writeChords(bag, FRAME.hor, chords, hidden);
	const m = measured(e);
	if(m.length > 1){ bag.curve(FRAME.hor, arcBetween(m[0], m[1]), rgb(pal.measure), 2.1, 1, 0.4); }
}
export const measured = (e)=>(e.measure || []).map((r)=>e.where(r)).filter(Boolean);

/** 星体:圆珠、小八面体、地球上的星下点。object 坐标,大小仍是桌面像素 */
export function beadsOf(e, inside, unit){
	const { pal, set, now } = e, balls = [], gems = [], sun = now.byId.Sun, glow = clamp(set.glow, 0, 2);
	(e.bodies || []).forEach((x)=>{
		const mine = e.pick === `b:${x.id}`, tone = rgb(bodyColor(pal, x, set.bodyColor)), at = toObject(x.hor), r = sizeOf(x, set), alpha = !inside || mine || x.hor[2] > 0 ? 1 : 0.74;
		if(!solid(x)){ gems.push({ at, r, tone, alpha }); return; }
		const own = x.id === 'Sun' && pal.glowOwn;
		balls.push({ at, r, tone, alpha, kind: x.id === 'Sun' ? BEAD.sun : (x.id === 'Moon' && sun ? BEAD.moon : (x.id === 'Saturn' ? BEAD.saturn : BEAD.ball)), halo: own ? 0 : (x.id === 'Sun' ? 3.4 + glow * 1.4 : 3.2), elong: x.id === 'Moon' && sun ? Math.abs(wrap180(x.lon - sun.lon)) : 0 });
		if(own){ balls.push({ at, r, tone: rgb(pal.glowOwn), alpha, kind: BEAD.glow, halo: 3.4 + glow * 1.4 }); }
		if(set.layers.subPoints && set.layers.earth){
			const k = inside ? SMALL : SIZE, o = inside ? FEET : [0, 0, 0], small = inside ? 0.42 : 1;
			balls.push({ at: at.map((v, i)=>o[i] + v * k), r: (x.id === 'Sun' ? 4.2 : 3.1) * small, tone, alpha: 1, kind: BEAD.dot });
		}
	});
	return { balls, gems, unit };
}

// ---------- 记号 ----------
const dot = (frame, at, size, color, near = 1, far = 0.3)=>({ frame, at, shape: MARK.dot, size, tone: rgb(color), near, far });
const cross = (frame, at, size, color, width = 1.2, near = 1, far = 0.25)=>({ frame, at, shape: MARK.cross, size, tone: rgb(color), near, far, width });
/** 静止的那些:极、岁差圈上的年份点、距星、北斗、星云星团 */
export function fixedMarks(e, { more = 0, year }){
	const { pal, set, field: F, now } = e, L = set.layers, out = [];
	if(L.poles){ poleList(e).forEach(([, , frame, at])=>out.push(cross(frame, at, 5, pal.gold))); }
	if(L.precession){ PRECESSION_YEARS.forEach((y)=>out.push(dot(FRAME.trop, precessionAt(y, year, now.eps), 2.4, pal.precession, 1, 0.2))); }
	if(F){
		if(L.mansionLines){
			const leads = F.leads || new Set(MANSIONS.map((m)=>m[1]));
			F.asterisms.forEach((a)=>{ if(a.main){ const i = a.hips.findIndex((h)=>leads.has(h)); if(i >= 0){ out.push({ frame: FRAME.sky, at: a.dirs[i], shape: MARK.ring, size: 4.6, width: 1, tone: rgb(pal.mansion[a.group]), near: 0.85, far: 0.12 }); } } });
		}
		if(L.dipper){ const t = dipperTip(F); if(t){ t.a.dirs.forEach((d)=>out.push(dot(FRAME.sky, d, 2.4, pal.dipper, 0.95, 0.16))); } }
		if(L.dso){ dsoOf(e, more).forEach((o)=>{ const r = (o.maj || 6) / 60 * D2R / 2; out.push({ frame: FRAME.sky, at: o.dir, shape: MARK.dashed, size: r > 4 * PX ? -Math.min(r, 26 * PX) : 4, width: 1.1, tone: rgb(pal.dso), near: 0.9, far: 0.1 }); }); }
	}
	return out;
}
/** 跟着时刻走的:四轴上的点、选中圈、量角的两处、自己所在的地方 */
export function movingMarks(e, { inside, unit }){
	const { pal, now, set } = e, out = ['Asc', 'Desc', 'MC', 'IC'].map((id)=>dot(FRAME.ecl, fromSpherical(now.axes[id], 0), 3.4, pal.axis));
	const v = e.pick && !/^[cr]:/.test(e.pick) ? e.where(e.pick) : null;
	if(v){
		const b = e.pick.charAt(0) === 'b' ? now.byId[e.pick.slice(2)] : null, r = b ? sizeOf(b, set) : 0;
		out.push({ frame: FRAME.hor, at: v, shape: MARK.ring, size: b ? -Math.max(r * unit * 1.75, 13 * unit) : 15, width: 1.7, tone: rgb(pal.pick), near: 1, far: 0.5 });
	}
	measured(e).forEach((p)=>out.push(cross(FRAME.hor, p, 9, pal.measure, 2, 1, 0.45)));
	if(set.layers.earth){ out.push(cross(FRAME.hor, inside ? [FEET[0], -FEET[2], FEET[1] + SMALL] : [0, 0, SIZE], inside ? 3 : 4.5, pal.pick, 2, 1, inside ? 1 : 0)); }
	return out;
}

// ---------- 选中那颗的路、日行迹:一帧算一小段,算齐了才换上 ----------
const HALF = { Moon: 14, Jupiter: 190, Saturn: 190, Uranus: 190, Neptune: 190, Pluto: 190 };
export const BLOCK = 200;                 // 天。前后一年的星历:中点前后各这么多(见引擎的 wantYear)
export const LOOP_DAY = 360 / 365.2422;   // 度。同一钟点的太阳,每过一天在星空里东移这么多;一回归年正好一圈
const GONE_S = 0.6;                       // 快到这么久就走出自己那条路的:来不及画,干脆不画,免得忽有忽无
export const hasTrail = (id)=>MAIN.includes(id) || MINOR.includes(id);
export const trailHalf = (id)=>HALF[id] || 182;
/** 此刻该画谁的路(没有 = null) */
export function trailAt(e){
	const id = e.pick && e.pick.indexOf('b:') === 0 ? e.pick.slice(2) : null;
	return id && hasTrail(id) && !(e.playing && Math.abs(e.rate()) * GONE_S > trailHalf(id)) ? id : null;
}
const pad = (n)=>String(n).padStart(2, '0');

/** 前后各半年(月亮半个月)在星空走过的路。写在回归黄道里:推动时刻时只跟着转。
 * 手上那段星历的中点不一定就是此刻(快放时按提前量取、停下来新的还没到):取它盖得住的、离此刻最近的一段;虚实仍在此刻分界 */
export class TrailJob{
	constructor(e, id, civil){
		const half = trailHalf(id), mid = e.year && Number.isFinite(e.year.mid) ? e.year.mid : e.jd, slack = Math.max(0, BLOCK - half - 1);
		this.e = e; this.id = id; this.civil = civil; this.half = half;
		this.jd = clamp(e.jd, mid - slack, mid + slack);
		this.cut = clamp(Math.round((e.jd - this.jd) * 72 / half), -72, 72) + 72;
		this.k = -72; this.pts = []; this.marks = []; this.month = null; this.frame = FRAME.trop;
		this.failed = Math.abs(e.jd - this.jd) >= half;      // 截出来的那一段上已经没有它了
	}
	step(count){
		if(this.failed){ return true; }
		const { e, id, half } = this, stop = Math.min(72, this.k + count - 1);
		for(; this.k <= stop; this.k += 1){
			const jd = this.jd + this.k * half / 72, s = e.year && e.year.at(jd);
			if(!s || !s.bodies[id]){ this.failed = true; return true; }
			const ecl = toSpherical(apply(mul(rotX(s.eps), s.rot), s.bodies[id].pos)), v = fromSpherical(ecl[0], ecl[1]), m = this.civil(jd);
			this.pts.push(v);
			if(id === 'Moon' ? this.k % 12 === 0 : (this.month !== null && m.month !== this.month)){ this.marks.push([v, id === 'Moon' ? `${m.month}-${m.date}` : `${m.year}-${pad(m.month)}`]); }
			this.month = m.month;
		}
		return this.k > 72;
	}
	draw(bag, color){ const c = rgb(color); bag.curve(FRAME.trop, this.pts.slice(0, this.cut + 1), c, 1.5, 0.6, 0.12, [3, 4]); bag.curve(FRAME.trop, this.pts.slice(this.cut), c, 2, 0.95, 0.2); }
}
/** 一年里每天同一钟点太阳在哪。写在那段星历中点当日的赤道里、按各天的恒星时折回那一天;到了别的日子只要整条绕天极转过去
 * (见 frames 的 loop),一年年都用得上,不必重算 */
export class AnalemmaJob{
	constructor(e, civil){ this.e = e; this.civil = civil; this.jd = e.year && Number.isFinite(e.year.mid) ? e.year.mid : e.jd; this.k = -182; this.pts = []; this.marks = []; this.month = null; this.lst = null; this.frame = FRAME.loop; }
	step(count){
		const { e } = this;
		if(this.lst === null){ const s = e.year && e.year.at(this.jd); if(!s){ this.failed = true; return true; } this.lst = e.sky.frameAt(this.jd, s).lst; }
		for(let n = 0; n < count && this.k <= 183; n += 1, this.k += 3){
			const jd = this.jd + this.k, s = e.year && e.year.at(jd);
			if(!s){ this.failed = true; return true; }
			const lst = e.sky.frameAt(jd, s).lst, eq = toSpherical(apply(s.rot, s.bodies.Sun.pos)), v = fromSpherical(norm360(eq[0] + this.lst - lst), eq[1]), m = this.civil(jd);
			this.pts.push(v);
			if(this.month !== null && m.month !== this.month){ this.marks.push([v, `${m.year}-${pad(m.month)}`]); }
			this.month = m.month;
		}
		return this.k > 183;
	}
	draw(bag, color){ bag.curve(FRAME.loop, this.pts, rgb(color), 1.8, 0.95, 0.25); }
}
export const pathDots = (job, color)=>job.marks.map(([v])=>dot(job.frame, v, 2.6, color, 1, 0.2));
