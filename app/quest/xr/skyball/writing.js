// 浑天仪(立体)· 写哪些字。写什么、多大、哪支颜色、谁先谁后、往哪边放照桌面版(components/astro3d/skyball 的 circles / stars / bodies / ground / center);
// 位置写在各自的坐标系里,换时刻跟着矩阵走。静止的一批(圈、宿、星名)图层不变就不重做,跟着时刻走的(行星、四轴、宫、相位)每回重做。
import * as AstroText from '../../../constants/AstroText';
import { fromSpherical, norm360, wrap180, unit, clamp } from '../../../components/planetarium/sky/vec';
import { ZODIAC } from '../../../components/planetarium/sky/lines';
import { timeAt } from '../../../components/planetarium/sky/observer';
import { starName, dsoName, figureName } from '../../../components/planetarium/sky/catalog';
import { AROUND, ABOVE } from '../../../components/astro3d/skyball/labels';
import { PALACES, AXIS_NAMES } from '../../../components/astro3d/skyball/circles';
import { SIGN_IDS, signTone, bodyColor, aspectTone, mixHex } from '../../../components/astro3d/skyball/palette';
import { signDegMin, signIndex } from '../../../components/astro3d/skyball/angles';
import { shortNameOf, glyphOf } from '../../../components/astro3d/skyball/chartSky';
import { mansionPinyin } from '../../../components/astro3d/skyball/names';
import { centreName } from '../../../components/astro3d/skyball/center';
import { getLang } from '../../questI18n';
import { FRAME, onHorizon, rgb } from './frames';
import { flat, PRECESSION_YEARS, precessionAt, dipperTip, RING_IN, RING_OUT, RING_TOP } from './drawings';
import { say, modeOf, bodyEnglish } from './words';

const G = (id)=>AstroText.AstroMsg[id];
const signGlyph = (k)=>G(SIGN_IDS[k]);
const english = ()=>getLang() !== 'zh';
const AXES = [['Asc', '升', 'Asc'], ['Desc', '降', 'Dsc'], ['MC', '顶', 'MC'], ['IC', '底', 'IC']];
const BESIDE = [[0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1], [0, -2.4], [0, 2.4], [1.2, 0], [-1.2, 0]].concat(AROUND.slice(8));
const WINDS = { zh: ['北', '东北', '东', '东南', '南', '西南', '西', '西北'], en: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] };

/** 收字的本子:把一行(几段)量好宽,记成 board.js 要的一项 */
export class Script{
	constructor(letters, scale){ this.letters = letters; this.k = scale; this.list = []; }

	px(n){ return Math.round(n * this.k * 2) / 2; }

	add(id, frame, at, runs, o = {}){
		if(!at || !at.length){ return; }
		const out = [];
		let w = 0, px = 0;
		(Array.isArray(runs) ? runs : [runs]).forEach((r)=>{
			if(!r || r.t === undefined || r.t === null || r.t === ''){ return; }
			const run = { ...r, px: this.px(r.px), gap: r.gap ? this.px(r.gap) : 0 };
			run.w = this.letters.spell(run).w * run.px;
			w += run.w + (out.length ? run.gap : 0); px = Math.max(px, run.px);
			out.push(run);
		});
		if(!out.length){ return; }
		out[0].gap = 0;
		this.list.push({ id, frame, at, runs: out, w: w / 2 + 2, h: px * 0.58 + 1, wide: w, pri: 0, alpha: 1, spots: null, gap: 0, pad: 0.62, ...o });
	}
}
const word = (t, px, color, o)=>({ t, px, color, ...o }), num = (t, px, color, o)=>({ t: `${t}`, px, color, num: true, ...o }), mark = (t, px, color, o)=>({ t, px, color, glyph: true, ...o });

// ---------- 静止的一批 ----------
export function fixedWords(s, e, { inside, more = 0 }){
	const { pal, set, mansions, field: F, now } = e, L = set.layers, en = english(), mode = modeOf(), ecl = (l, b)=>fromSpherical(l, b), face = (x)=>(inside ? undefined : x);
	if(L.zodiac){
		for(let k = 0; k < 12; k += 1){
			const at = [15, 10, 20, 6, 24].map((x)=>ecl(k * 30 + x, 3.4)), sign = mark(signGlyph(k), 17, signTone(pal, k)), o = { pad: 0.34, ref: `z:${k}`, once: `z${k}`, facing: face(0.12) };
			s.add(`z${k}`, FRAME.ecl, at, [sign, word(say(ZODIAC[k]), 13, pal.gold, { gap: 3 })], { pri: 71, ...o });
			s.add(`Z${k}`, FRAME.ecl, at, [sign], { pri: 70, ...o });
			if(L.numbers){ [10, 20].forEach((x)=>s.add(`zn${k}.${x}`, FRAME.ecl, [ecl(k * 30 + x, -3.6)], num(`${x}°`, 10.5, pal.goldSoft), { pri: 22, pad: 0.2, facing: face(0.2) })); }
		}
	}
	if(L.equator && L.numbers){
		for(let k = 0; k < 36; k += 1){ s.add(`e${k}`, FRAME.eq, [[-3.4], [-5.2], [3.4], [-1.8], [-3.4, 1.8], [-3.4, -1.8], [5.2], [-5.2, 2.4], [-5.2, -2.4]].map(([d, by = 0])=>fromSpherical(k * 10 + by, d)), num(`${k * 10}°`, 10.5, pal.soft), { pri: 47, alpha: 0.85, pad: 0.2, ref: 'c:equator', facing: face(0.1) }); }
		if(!L.gridEquator){ for(let k = 0; k < 24; k += inside ? 1 : 3){ s.add(`eh${k}`, FRAME.eq, [fromSpherical(k * 15, -7)], [num(`${k}`, 12, pal.soft), word(en ? 'h' : '时', 11, pal.soft, { gap: en ? 0 : 2 })], { pri: 33, alpha: 0.88, pad: 0.4, facing: face(0.1) }); } }
	}
	if(L.mansions){ (mansions || []).forEach((x)=>s.add(`m${x.name}`, FRAME.eq, [fromSpherical(x.ra + x.width / 2, 3.6)], word(en ? mansionPinyin(x.name) : x.name, en ? 12 : 14, pal.mansion[x.group]), { pri: x.width < 4 ? 44 : 53, spots: [[0, 0], [0, -1.7], [0, 1.7]], pad: 0.25, ref: `m:${x.name}`, facing: face(0.14) })); }
	if(L.meridian && L.numbers){ [30, 60, 120, 150].forEach((a)=>s.add(`md${a}`, FRAME.hor, [onHorizon(a > 90 ? 180 : 0, a > 90 ? 180 - a : a)], num(`${a > 90 ? 180 - a : a}°`, 11, pal.soft), { pri: 32, spots: [[1.3, 0], [-1.3, 0]], alpha: 0.9, pad: 0.45 })); }
	if(L.precession){
		const year = timeAt(now.jd, e.sky.base).year;
		PRECESSION_YEARS.forEach((y)=>s.add(`y${y}`, FRAME.trop, [precessionAt(y, year, now.eps)], num(y < 0 ? `−${-y}` : `${y || 1}`, 11, pal.precession), { pri: 45, spots: ABOVE, gap: 3, pad: 0.45 }));
	}
	grids(s, e, face);
	if(L.poles){ poles(s, e); }
	if(L.horizon){
		const winds = en ? WINDS.en : WINDS.zh, r = (RING_IN + RING_OUT) / 2 + 0.02;
		for(let a = 0; a < 360; a += 15){
			const at = inside ? onHorizon(a, -3.6) : onHorizon(a, 0, r).map((x, i)=>(i === 2 ? RING_TOP + 0.004 : x)), o = { free: true, over: true };
			if(a % 45 === 0){ s.add(`w${a}`, FRAME.hor, [at], word(winds[a / 45], a % 90 ? (inside ? 14 : 13) : (inside ? 17 : 16), pal.gold, { bold: inside || a % 90 === 0 }), { pri: 96, pad: 0, ref: `w:${a}`, ...o }); }
			else if(L.numbers && (inside || a % 30 === 0)){ s.add(`w${a}`, FRAME.hor, [at], num(`${a}°`, 11, pal.gold), { pri: 40, pad: 0, alpha: 0.85, ...o }); }
		}
	}
	if(L.ringNames){ ringNames(s, e, inside); }
	if(F && L.starNames){
		if(L.mansionLines || L.asterisms){
			F.asterisms.forEach((a)=>{
				if(a.dipper || (a.main ? !(L.mansionLines || L.asterisms) : !L.asterisms) || (a.main && L.mansions && more < 0.8)){ return; }      // 宿带开着时宿名已写在带上
				const c = middle(a.dirs);
				if(c){ s.add(`a${a.i}`, FRAME.sky, [c], word(en && a.english ? a.english : a.name, a.main ? 13 : 12, a.main ? pal.mansion[a.group] : pal.asterism), { pri: a.main ? 42 : 20, spots: ABOVE, alpha: a.main ? 0.95 : 0.8, ref: `a:${a.i}`, pad: 0.4, facing: face(0.16) }); }
			});
		}
		if(L.walls){ F.walls.forEach((w)=>{ const c = middle(w.dirs); if(c){ s.add(`t${w.i}`, FRAME.sky, [c], word(say(w.name), 12, pal.wall), { pri: 34, spots: ABOVE, alpha: 0.85, ref: `t:${w.i}`, facing: face(0.2) }); } }); }
		if(L.figures){
			const by = F.catalog.figureByKey || {};
			F.figures.forEach((f)=>{ const info = by[f.key] || (f.key === 'Ser1' || f.key === 'Ser2' ? by.Ser : null), c = info ? middle([].concat(...f.lines)) : null; if(c){ s.add(`f${f.key}`, FRAME.sky, [c], word(figureName(info, mode), 12, pal.figure), { pri: 24, spots: ABOVE, alpha: 0.9, ref: `f:${info.k}`, once: `f${info.k}`, facing: face(0.2) }); } });
		}
	}
	if(F && L.dso){ dsoOf(e, more).forEach((o)=>{ if(L.starNames){ s.add(`d${o.i}`, FRAME.sky, [o.dir], word(dsoName(o, mode), 11, pal.dso), { pri: 26, spots: ABOVE, gap: 6, alpha: 0.92, ref: `d:${o.i}` }); } }); }
	if(F && L.starNames){ starWords(s, e, inside, more); }
	if(F && L.dipper && !L.starNames){ const t = dipperTip(F), c = t && middle(t.a.dirs); if(c){ s.add('dipper', FRAME.sky, [c], word(say('北斗'), 13, pal.dipper), { pri: 43, spots: ABOVE, ref: `a:${t.a.i}` }); } }
	return s.list;
}
function middle(dirs){ let x = 0, y = 0, z = 0; dirs.forEach((d)=>{ x += d[0]; y += d[1]; z += d[2]; }); return dirs.length && Math.hypot(x, y, z) > 1e-6 ? unit([x, y, z]) : null; }

export const dsoOf = (e, more = 0)=>(e.catalog.dso || []).filter((o)=>o.mag < (more > 0.8 ? 8 : 6.6));

function grids(s, e, face){
	const { pal, set } = e, L = set.layers;
	if(!L.numbers){ return; }
	const one = (key, frame, color, stepL, text)=>{
		for(let l = 0; l < 360; l += stepL){ s.add(`${key}${l}`, frame, [fromSpherical(l, -3)], num(text(l), 11, color), { pri: 34, spots: [[0, 1], [1, 1], [-1, 1]], alpha: 0.88, pad: 0.45, facing: face(0.05) }); }
		[-60, -30, 30, 60].forEach((b)=>{ for(let l = 0; l < 360; l += 90){ s.add(`${key}${l}b${b}`, frame, [fromSpherical(l + 2, b)], num(`${b < 0 ? '−' : '+'}${Math.abs(b)}°`, 11, color), { pri: 30, alpha: 0.85, pad: 0.45, facing: face(0.05) }); } });
	};
	if(L.gridEquator){ one('gq', FRAME.eq, pal.soft, 15, (l)=>`${l / 15}h`); }
	if(L.gridEcliptic){ one('gc', FRAME.ecl, pal.goldSoft, 30, (l)=>`${l}°`); }
	if(L.gridGalactic){ one('gg', FRAME.gal, pal.galactic, 30, (l)=>`${l}°`); }
	if(L.gridHorizon){ [15, 30, 45, 60, 75].forEach((h)=>[22, 142, 262].forEach((z)=>s.add(`gh${h}.${z}`, FRAME.hor, [onHorizon(z, h)], num(`${h}°`, 11, pal.gold), { pri: 31, alpha: 0.85, pad: 0.45, facing: face(0.05) }))); }
}
/** 极与天顶:写哪几个、各在哪 */
export function poleList(e){
	const L = e.set.layers, out = [['pn', '北天极', FRAME.eq, [0, 0, 1]], ['ps', '南天极', FRAME.eq, [0, 0, -1]], ['zenith', '天顶', FRAME.hor, [0, 0, 1]], ['nadir', '天底', FRAME.hor, [0, 0, -1]]];
	if(L.precession || L.gridEcliptic || e.set.up === 'ecliptic'){ out.push(['en', '北黄极', FRAME.trop, [0, 0, 1]], ['es', '南黄极', FRAME.trop, [0, 0, -1]]); }
	if(L.galactic || L.gridGalactic){ out.push(['gn', '北银极', FRAME.gal, [0, 0, 1]], ['gs', '南银极', FRAME.gal, [0, 0, -1]], ['gc', '银心', FRAME.gal, [1, 0, 0]]); }
	return out;
}
function poles(s, e){ poleList(e).forEach(([id, name, frame, at])=>s.add(`p${id}`, frame, [at], word(say(name), 12, e.pal.gold), { pri: 58, spots: ABOVE, ref: `p:${id}` })); }

// 圈名:一圈分三段,每段找一处写一遍 —— 球转到哪面、人朝哪边,近处总有一个
function ringNames(s, e, inside){
	const { pal, set } = e, L = set.layers;
	const ring = (key, name, frame, at, color)=>{ for(let k = 0; k < 3; k += 1){ s.add(`c${key}${k}`, frame, [0, 18, -18, 36, -36, 54, -54].map((d)=>at(k * 120 + 40 + d)), word(say(name), 12, color), { pri: 56, spots: [[0, 0], [0, -1.4], [0, 1.4]], alpha: 0.92, ref: `c:${key}`, facing: inside ? undefined : 0.35 }); } };
	const D = Math.PI / 180;
	if(L.equator){ ring('equator', '天赤道', FRAME.eq, (t)=>fromSpherical(t, -4), pal.soft); }
	if(L.zodiac){ ring('ecliptic', '黄道', FRAME.ecl, (t)=>fromSpherical(t, -4.4), pal.gold); }
	if(L.meridian){ ring('meridian', '子午圈', FRAME.hor, (t)=>[0.09, Math.cos(t * D), Math.sin(t * D)], pal.soft); }
	if(L.vertical){ ring('vertical', '卯酉圈', FRAME.hor, (t)=>[Math.cos(t * D), 0.08, Math.sin(t * D)], pal.vertical); }
	if(L.galactic){ ring('galactic', '银道', FRAME.gal, (t)=>fromSpherical(t, -3), pal.galactic); }
	if(L.precession){ s.add('cprecession', FRAME.trop, [0, 90, 180, 270].map((t)=>fromSpherical(t + 15, 90 - e.now.eps - 3)), word(say('岁差圈'), 12, pal.precession), { pri: 55, alpha: 0.92, ref: 'c:precession', facing: inside ? undefined : 0.2 }); }
}

// 牌上只写有专名的星(中文界面要有中国星名);北斗七星用天枢、天璇 … 这一套
function nameFor(s, mode){
	const n = s.info;
	if(mode === 'en'){ return n.names.length ? starName(s, mode) : ''; }
	if(!n.zh.length){ return ''; }
	return /^北斗/.test(n.zh[0]) && n.zh[1] ? n.zh[1] : n.zh[0];
}
function starWords(s, e, inside, more){
	const { catalog, field: F, set, pal } = e, d = catalog.tiers[0], pos = F.pos, mode = modeOf();
	if(!d || !pos){ return; }
	if(!F.xrNames || F.xrNames.mode !== mode){ F.xrNames = { mode, by: new Map() }; }
	const limit = Math.min(set.starLimit, (inside ? 2.25 : 1.85) + more * 1.25), seen = new Set(), R = inside ? 1 : clamp(set.starShell, 1, 1.35);
	const write = (i, pri, color)=>{
		if(seen.has(i)){ return; }
		seen.add(i);
		let name = F.xrNames.by.get(i);
		if(name === undefined){ const q = catalog.star(0, i); name = q && q.info ? nameFor(q, mode) : ''; F.xrNames.by.set(i, name); }
		if(name){ s.add(`s${i}`, FRAME.sky, [[pos[i * 3] * R, pos[i * 3 + 1] * R, pos[i * 3 + 2] * R]], word(name, 12, color), { pri, spots: ABOVE.concat(AROUND.slice(4, 8)), gap: 3, alpha: 0.9, ref: `s:0.${i}`, pad: 0.45 }); }
	};
	if(set.layers.dipper){ const a = F.asterisms.find((x)=>x.dipper); if(a){ a.hips.forEach((h)=>{ const k = catalog.hip.get(h); if(k && k[0] === 0){ write(k[1], 48, pal.dipper); } }); } }
	for(let i = 0; i < d.count; i += 1){ if(d.mag[i] <= limit){ write(i, 36 - d.mag[i], pal.star); } }
}

// ---------- 跟着时刻走的一批 ----------
export const bodyName = (x)=>(english() ? bodyEnglish(x.id) : shortNameOf(x.id, x.obj));

export function movingWords(s, e, { inside, sizeOf }){
	const { pal, set, now } = e, L = set.layers, en = english(), face = (x)=>(inside ? undefined : x);
	if(L.houses && now.cusps){
		now.cusps.forEach((c, i)=>{
			const size = norm360(now.cusps[(i + 1) % 12] - c), at = [0.5, 0.35, 0.65, 0.22, 0.78].map((x)=>fromSpherical(c + size * x, -10.6)), o = { pad: 0.4, ref: `h:${i + 1}`, once: `h${i}`, facing: face(0.08) }, byName = set.houseLabel === 'name';
			if(byName){ s.add(`h${i}`, FRAME.ecl, at, [num(i + 1, 11, pal.house, { alpha: 0.85 }), word(say(PALACES[i]), 13, pal.house, { gap: 3 })], { pri: 66, ...o }); }
			s.add(`H${i}`, FRAME.ecl, at, num(i + 1, byName ? 13 : 14, pal.house, { bold: true }), { pri: byName ? 65 : 66, ...o });
		});
	}
	AXES.forEach(([id, name, short])=>{
		const lon = now.axes[id], o = now.still && now.sky.objects[id], runs = [word(en ? short : name, en ? 14 : 16, pal.axisText, { bold: true })];
		if(L.degrees){
			const k = o && o.sign ? Math.max(0, SIGN_IDS.indexOf(o.sign)) : signIndex(lon);
			runs.push(mark(signGlyph(k), 13, pal.axisText, { gap: 4 }), num(signDegMin(o && Number.isFinite(o.signlon) ? o.signlon : norm360(lon) % 30), 12, pal.axisText, { gap: 2 }));
		}
		s.add(`x${id}`, FRAME.ecl, [13.4, 17, -17].map((b)=>fromSpherical(lon, b)), runs, { pri: 91, must: true, spots: [[0, 0], [1.05, 0], [-1.05, 0]], ref: `x:${id}`, pad: 0.5, facing: face(0), low: -0.3 });
	});
	(e.bodies || []).forEach((x)=>bodyTag(s, e, x, sizeOf(x), inside));
	if(L.aspects && L.aspectMarks){ aspectMarks(s, e, inside); }
	return s.list;
}

/** 名牌:符号 + 名字 + 座内度分 + 逆行记号。挤不下时依次省名字、再省度数;行星至少留符号 */
function bodyTag(s, e, x, r, inside){
	const { pal, set } = e, L = set.layers, main = x.kind === 'planet', ref = `b:${x.id}`, picked = e.pick === ref, g = glyphOf(x.id), tone = bodyColor(pal, x, set.bodyColor), up = x.hor[2] > 0;
	const glyph = g ? mark(g, main ? 21 : 17, tone) : null, name = word(bodyName(x), main ? 13 : 12, tone, { gap: glyph ? 3 : 0 });
	const tail = L.degrees ? [mark(signGlyph(x.sign), 13, signTone(pal, x.sign), { gap: 4 }), num(signDegMin(x.inside), 12, pal.textOwn ? pal.text : mixHex(tone, pal.text, 0.45), { gap: 1.5 })] : [];
	if(x.retro){ tail.push(mark(AstroText.AstroMsg.Retrograde, 13, pal.axisText, { gap: 3 })); }
	const pri = picked ? 93 : (main ? 88 : 64), o = { spots: AROUND, gap: r + 2, alpha: picked || inside || up ? 1 : 0.78, far: main || picked ? 0.62 : 0, ref, once: ref, pad: 0.6, low: main ? -2 : -0.004, over: true };
	const put = (id, runs, p, more)=>{ if(runs.length){ s.add(`${id}${x.id}`, FRAME.hor, [x.hor], runs, { ...o, pri: p, ...more }); } };
	put('b', (glyph ? [glyph] : []).concat([name], tail), pri);
	if(glyph){ put('B', [glyph].concat(tail), pri - 0.3); put('q', [glyph], pri - 0.6, { must: main }); }
	else { put('B', [name], pri - 0.6); }
}

/** 相位符号落在弦上哪几处。站在球心时弦可能正穿过人:离头近的那几处先不用 */
function aspectMarks(s, e, inside){
	const { pal, now } = e, on = new Set((e.bodies || []).map((x)=>x.id)), me = focusOf(e);
	(e.aspects || []).forEach((a)=>{
		if(!on.has(a.a) || !on.has(a.b)){ return; }
		const u = now.byId[a.a].hor, v = now.byId[a.b].hor, mine = me && (a.a === me || a.b === me), tight = clamp(1 - a.orb / 9, 0, 1), close = Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]) < 0.1, sym = G(`Asp${a.asp}`);
		const at = (close ? [0.5] : (inside ? [0.3, 0.7, 0.24, 0.76, 0.36, 0.64, 0.18, 0.82] : [0.5, 0.42, 0.58, 0.34, 0.66, 0.27, 0.73])).map((t)=>[u[0] + (v[0] - u[0]) * t, u[1] + (v[1] - u[1]) * t, u[2] + (v[2] - u[2]) * t]);
		const list = inside && !close ? at.filter((p)=>Math.hypot(p[0], p[1], p[2]) > 0.34) : at;
		s.add(`r${a.a}|${a.b}|${a.asp}`, FRAME.hor, list.length ? list : at, sym ? mark(sym, mine ? 17 : 15, aspectTone(pal, a.asp)) : num(`${a.asp}°`, mine ? 17 : 15, aspectTone(pal, a.asp)), { pri: mine ? 87 : 50 + tight * 6, alpha: mine ? 1 : (me ? 0.4 : 0.62 + tight * 0.36), pad: 0.7, ref: `r:${a.a}|${a.b}|${a.asp}`, free: true, ...(close ? { spots: BESIDE, gap: 11 } : null) });
	});
}
/** 正突出哪颗(点中它、而且它有相位) */
export function focusOf(e){
	const me = e.focus && e.pick && e.pick.indexOf('b:') === 0 ? e.pick.slice(2) : null;
	return me && (e.aspects || []).some((a)=>a.a === me || a.b === me) ? me : null;
}

// ---------- 走过的路、日行迹 ----------
export function pathWords(s, marks, color, key, frame){ marks.forEach(([v, text], i)=>s.add(`${key}${i}`, frame, [v], num(text, 11, color), { pri: 48, spots: AROUND, gap: 3, pad: 0.45 })); return s.list; }

// ---------- 量角 ----------
export function measureWords(s, e, points, text){
	points.forEach((v, i)=>s.add(`v${i}`, FRAME.hor, [v], word(i ? 'B' : 'A', 13, e.pal.measure), { pri: 99, spots: AROUND, gap: 6, must: true, free: true, over: true }));
	if(points.length > 1){ const m = middle(points) || points[0]; s.add('v', FRAME.hor, [m], num(text, 15, e.pal.measure, { bold: true }), { pri: 98, spots: ABOVE, must: true, pad: 0.75, free: true, over: true }); }
}

// ---------- 换中心看 ----------
export function centreWords(s, e, place){
	const { pal, set, around: m } = e, L = set.layers, o0 = { free: true };
	for(let k = 0; k < 12; k += 1){
		const at = [flat(k * 30 + 15 + m.shift, 0.94, 0.004)], sign = mark(signGlyph(k), 17, signTone(pal, k));
		s.add(`z${k}`, FRAME.disc, at, [sign, word(say(ZODIAC[k]), 13, pal.gold, { gap: 3 })], { pri: 71, pad: 0.3, once: `z${k}`, ...o0 }); s.add(`Z${k}`, FRAME.disc, at, [sign], { pri: 70, pad: 0.3, once: `z${k}`, ...o0 });
		if(L.numbers){ [10, 20].forEach((x)=>s.add(`zn${k}.${x}`, FRAME.disc, [flat(k * 30 + x + m.shift, 0.815, 0.004)], num(`${x}°`, 10.5, pal.goldSoft), { pri: 20, pad: 0.3, ...o0 })); }
	}
	s.add('middle', FRAME.disc, [[0, 0, 0]], word(english() ? say(centreName(m.centre)) : centreName(m.centre), 14, toneAway(pal, m.centre, set.bodyColor), { bold: true }), { pri: 97, spots: AROUND, gap: 13, must: true, ...o0 });
	m.bodies.forEach((x)=>{
		const p = place[x.id], color = toneAway(pal, x.id, set.bodyColor, x.sign), g = glyphOf(x.id), ref = `b:${x.id}`, head = g ? [mark(g, 20, color)] : [], name = [word(english() ? say(centreName(x.id)) : centreName(x.id), 13, color, { gap: g ? 3 : 0 })];
		const tail = L.degrees ? [mark(signGlyph(x.sign), 13, signTone(pal, x.sign), { gap: 4 }), num(signDegMin(x.inside), 12, color, { gap: 1.5 })] : [];
		if(x.speed < 0 && L.degrees){ tail.push(mark(AstroText.AstroMsg.Retrograde, 13, pal.axisText, { gap: 3 })); }
		const o = { spots: AROUND, gap: 8, ref, once: ref, ...o0 };
		s.add(`b${x.id}`, FRAME.disc, [p], head.concat(name, tail), { pri: 88, ...o }); s.add(`B${x.id}`, FRAME.disc, [p], (g ? head : name).concat(tail), { pri: 87.7, ...o }); s.add(`q${x.id}`, FRAME.disc, [p], g ? head : name, { pri: 87.4, must: true, ...o });
	});
	if(L.aspects && L.aspectMarks){
		m.aspects.forEach((a)=>{
			const p = place[a.a], q = place[a.b];
			if(!p || !q || Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 0.1){ return; }
			const mine = e.pick === `b:${a.a}` || e.pick === `b:${a.b}`, sym = G(`Asp${a.aspect}`), color = aspectTone(pal, a.aspect);
			s.add(`r${a.a}|${a.b}`, FRAME.disc, [0.5, 0.42, 0.58, 0.34, 0.66].map((t)=>[0, 1, 2].map((i)=>p[i] + (q[i] - p[i]) * t)), sym ? mark(sym, 15, color) : num(`${a.aspect}°`, 15, color), { pri: mine ? 86 : 50, alpha: mine ? 1 : 0.75, pad: 0.7, ...o0 });
		});
	}
	return s.list;
}
const EARTH_COLOR = ['#6fb2ff', '#2b62ad'];
// 颜色跟「星体颜色」那一项走(by);当中心的那颗没有所在星座,按本色。同桌面版 center.js 的 toneOf
export const toneAway = (pal, id, by, sign)=>(id === 'Earth' ? EARTH_COLOR[pal.dark ? 0 : 1] : bodyColor(pal, { id, sign, kind: 'planet', obj: { id } }, by === 'sign' && sign === undefined ? 'own' : by));
export { rgb, wrap180, AXIS_NAMES };
