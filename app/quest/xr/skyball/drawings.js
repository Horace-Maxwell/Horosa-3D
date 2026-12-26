// 浑天仪(立体)· 每一层画哪些线。粗细、浓淡、刻度长短照桌面版那张画(components/astro3d/skyball/circles.js、stars.js、ground.js),
// 只是写在各自的坐标系里:换时刻不必重算。纯计算,不碰画面。
import { fromSpherical, norm360, unit, D2R } from '../../../components/planetarium/sky/vec';
import { FRAME, onSphere, onHorizon, rgb } from './frames';
import { LineBag } from './lines';

const parallel = (lat, step = 3, r = 1)=>{ const out = []; for(let l = 0; l <= 360 + 1e-9; l += step){ out.push(onSphere(l, lat, r)); } return out; };
const upright = (lon, lo, hi, step = 6)=>{ const out = []; for(let b = lo; b <= hi + 1e-9; b += step){ out.push(fromSpherical(lon, b)); } return out; };
const horizonCircle = (alt, step = 3, r = 1)=>{ const out = []; for(let a = 0; a <= 360 + 1e-9; a += step){ out.push(onHorizon(a, alt, r)); } return out; };
/** 两个方向之间的大圆弧(每 step 度一点) */
export function arc(a, b, step = 3){
	const c = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])), d = Math.acos(c), n = Math.max(1, Math.round(d / D2R / step)), s = Math.sin(d) || 1, out = [];
	for(let i = 0; i <= n; i += 1){ const t = i / n, x = d < 1e-6 ? 1 - t : Math.sin((1 - t) * d) / s, y = d < 1e-6 ? t : Math.sin(t * d) / s; out.push([a[0] * x + b[0] * y, a[1] * x + b[1] * y, a[2] * x + b[2] * y]); }
	return out;
}

const made = (fn)=>{ const g = new LineBag(); fn(g); return g.done(); };
// 逐度刻度:一度短、五度中、十度长
const degreeTicks = (g, frame, base, side, tone, scale = 1)=>{
	for(let a = 0; a < 360; a += 1){ const len = (a % 10 === 0 ? 1.9 : (a % 5 === 0 ? 1.3 : 0.7)) * scale; g.seg(frame, fromSpherical(a, base), fromSpherical(a, base + side * len), tone, 0.8, 0.75, 0.12); }
};

// ---------- 圈与带 ----------
export const zodiac = (pal, ticks)=>made((g)=>{
	const gold = rgb(pal.gold);
	g.curve(FRAME.ecl, parallel(0), gold, 2, 1, 0.24);
	[-7, 7].forEach((lat)=>g.curve(FRAME.ecl, parallel(lat), gold, 0.8, 0.48, 0.09));
	for(let k = 0; k < 36; k += 1){
		const major = k % 3 === 0, lon = k * 10;
		if(!major && !ticks){ continue; }
		if(major){ g.curve(FRAME.ecl, upright(lon, -7, 7, 7), gold, 1.2, 0.88, 0.14); } else { g.curve(FRAME.ecl, [fromSpherical(lon, -7), fromSpherical(lon, -5.2)], gold, 0.8, 0.6, 0.08); }
	}
	if(ticks){ degreeTicks(g, FRAME.ecl, -7, 1, gold); }
});

export const equator = (pal, ticks)=>made((g)=>{ const soft = rgb(pal.soft); g.curve(FRAME.eq, parallel(0), soft, 1.4, 0.88, 0.18); if(ticks){ degreeTicks(g, FRAME.eq, 0, -1, soft); } });

export const meridian = (pal, ticks)=>made((g)=>{
	const soft = rgb(pal.soft), at = (a, x = 0)=>[x, Math.cos(a * D2R), Math.sin(a * D2R)], pts = [];
	for(let a = 0; a <= 360; a += 3){ pts.push(at(a)); }
	g.curve(FRAME.hor, pts, soft, 1.2, 0.62, 0.16);
	if(ticks){ for(let a = 0; a < 360; a += 1){ const w = a % 10 === 0 ? 0.024 : (a % 5 === 0 ? 0.015 : 0.007); g.seg(FRAME.hor, at(a, -w), at(a, w), soft, a % 10 === 0 ? 1 : 0.7, a % 10 === 0 ? 0.7 : 0.4, 0.08); } }
});
export const vertical = (pal)=>made((g)=>{ const pts = []; for(let a = 0; a <= 360; a += 3){ pts.push([Math.cos(a * D2R), 0, Math.sin(a * D2R)]); } g.curve(FRAME.hor, pts, rgb(pal.vertical), 1.2, 0.8, 0.16); });
export const galactic = (pal)=>made((g)=>g.curve(FRAME.gal, parallel(0), rgb(pal.galactic), 1.4, 0.88, 0.16, [8, 4]));

// 岁差圈:天极绕黄极走的一圈,每两千年一个记号
export const PRECESSION_YEARS = Array.from({ length: 13 }, (_, i)=>-10000 + i * 2000);
export const precessionAt = (y, year, eps)=>fromSpherical(90 - (y - year) * 50.29 / 3600, 90 - eps);
export const precession = (pal, eps)=>made((g)=>[1, -1].forEach((s)=>g.curve(FRAME.trop, parallel(s * (90 - eps)), rgb(pal.precession), 1.3, 0.88, 0.15, [5, 4])));

// 地平:从外面看有一圈实体的环(见 brass.js),这里只有环上的刻度;站在球心时换成贴着地平线往下的刻度
export const RING_IN = 1.012, RING_OUT = 1.15, RING_TOP = 0.0075;
export const horizonOutside = (pal, ticks)=>made((g)=>{
	const gold = rgb(pal.gold), lift = (v)=>[v[0], v[1], RING_TOP + 0.0008];
	if(ticks){ for(let a = 0; a < 360; a += 1){ const r = a % 30 === 0 ? 1.062 : (a % 10 === 0 ? 1.046 : (a % 5 === 0 ? 1.036 : 1.024)); g.seg(FRAME.hor, lift(onHorizon(a, 0, RING_IN)), lift(onHorizon(a, 0, r)), gold, 0.85, 0.72, 0.72); } }
	for(let a = 0; a < 360; a += 45){ g.seg(FRAME.hor, lift(onHorizon(a, 0, 1.118)), lift(onHorizon(a, 0, RING_OUT - 0.006)), gold, 1.2, 0.9, 0.9); }
});
export const horizonInside = (pal, ticks)=>made((g)=>{
	const gold = rgb(pal.gold);
	g.curve(FRAME.hor, horizonCircle(0), gold, 1.4, 0.85, 0.85);
	if(ticks){ for(let a = 0; a < 360; a += 1){ g.seg(FRAME.hor, onHorizon(a, 0), onHorizon(a, a % 10 === 0 ? -1.5 : (a % 5 === 0 ? -1.1 : -0.6)), gold, 1, 0.7, 0.7); } }
});
export const axisLine = (pal)=>made((g)=>[1, -1].forEach((s)=>g.seg(FRAME.eq, [0, 0, s * 0.284], [0, 0, s], rgb(pal.gold), 0.9, 0.34, 0.34)));

// ---------- 经纬网 ----------
export const grid = (frame, hex, stepL, stepB)=>made((g)=>{
	const tone = rgb(hex);
	for(let lat = -90 + stepB; lat < 90; lat += stepB){ if(lat){ g.curve(frame, parallel(lat, 4), tone, 0.7, 0.4, 0.08); } }
	for(let l = 0; l < 360; l += stepL){ g.curve(frame, upright(l, -80, 80, 8), tone, 0.7, 0.4, 0.08); }
});
export const horizonGrid = (pal)=>made((g)=>{
	const tone = rgb(pal.goldSoft);
	[15, 30, 45, 60, 75].forEach((h)=>g.curve(FRAME.hor, horizonCircle(h, 4), tone, 0.7, 0.42, 0.08));
	for(let k = 0; k < 12; k += 1){ const pts = []; for(let h = 0; h <= 90; h += 5){ pts.push(onHorizon(k * 30, h)); } g.curve(FRAME.hor, pts, tone, 0.7, 0.42, 0.08); }
});
export const mansionGrid = (pal, list)=>made((g)=>list.forEach((x)=>g.curve(FRAME.eq, upright(x.ra, -90, 90), rgb(pal.mansion[x.group]), 0.9, 0.5, 0.08)));

// ---------- 二十八宿带的边 ----------
export const mansionEdges = (pal, list)=>made((g)=>{
	g.curve(FRAME.eq, parallel(7), rgb(pal.soft), 0.8, 0.52, 0.1);
	list.forEach((x)=>g.curve(FRAME.eq, [fromSpherical(x.ra, 0), fromSpherical(x.ra, 3.5), fromSpherical(x.ra, 7)], rgb(pal.mansion[x.group]), 1, 0.85, 0.12));
});

// ---------- 星官与星座的连线 ----------
const links = (g, dirs, pairs, tone, width, near, far)=>pairs.forEach(([i, j])=>{ if(dirs[i] && dirs[j]){ g.curve(FRAME.sky, arc(dirs[i], dirs[j], 8), tone, width, near, far); } });
const chain = (n)=>Array.from({ length: Math.max(0, n - 1) }, (_, i)=>[i, i + 1]);
export const asterisms = (pal, field, mains, others)=>made((g)=>field.asterisms.forEach((a)=>{
	if(a.dipper || !(a.main ? mains : others)){ return; }
	links(g, a.dirs, a.lines, rgb(a.main ? pal.mansion[a.group] : pal.asterism), a.main ? 1.2 : 1, a.main ? 0.66 : 0.42, 0.12);
}));
export const walls = (pal, field)=>made((g)=>field.walls.forEach((w)=>links(g, w.dirs, chain(w.dirs.length), rgb(pal.wall), 1.2, 0.6, 0.12)));
/** 北斗七星连线,再顺着玉衡 → 摇光的方向虚线指出去,末端一个箭头 */
export function dipperTip(field){
	const a = field.asterisms.find((x)=>x.dipper);
	if(!a || !a.dirs[4] || !a.dirs[6]){ return null; }
	const u = unit([0, 1, 2].map((i)=>a.dirs[6][i] - a.dirs[4][i]));
	return { a, from: a.dirs[6], to: unit([0, 1, 2].map((i)=>a.dirs[6][i] + u[i] * 0.3)) };
}
export const dipper = (pal, field)=>made((g)=>{
	const t = dipperTip(field), tone = rgb(pal.dipper);
	if(!t){ return; }
	links(g, t.a.dirs, t.a.lines.concat([[3, 0]]), tone, 2, 0.95, 0.16);
	g.curve(FRAME.sky, arc(t.from, t.to), tone, 1.7, 1, 0.16, [4, 4]);
	const back = unit([0, 1, 2].map((i)=>t.to[i] - (t.to[i] - t.from[i]) * 0.12)), s = unit([t.to[1] * back[2] - t.to[2] * back[1], t.to[2] * back[0] - t.to[0] * back[2], t.to[0] * back[1] - t.to[1] * back[0]]);
	[1, -1].forEach((k)=>g.seg(FRAME.sky, t.to, unit([0, 1, 2].map((i)=>back[i] + s[i] * 0.017 * k)), tone, 2, 1, 0.16));
});
export const figures = (pal, field)=>made((g)=>field.figures.forEach((f)=>f.lines.forEach((l)=>links(g, l, chain(l.length), rgb(pal.figure), 1.1, 0.58, 0.1))));
export const bounds = (pal, field)=>made((g)=>field.bounds.forEach((ls)=>ls.forEach((l)=>g.curve(FRAME.sky, l, rgb(pal.bound), 0.8, 0.6, 0.06, [2, 3]))));

// ---------- 换中心看的底盘 ----------
// 盘面在黄道坐标里:x 朝春分点、z 朝北黄极;盘上的经度要加恒星黄道的偏移
const flat = (lon, r, z = 0)=>{ const a = lon * D2R; return [Math.cos(a) * r, Math.sin(a) * r, z]; };
export const DISC_IN = 0.88;
export const disc = (pal, shift)=>made((g)=>{
	const gold = rgb(pal.gold), ring = (r, w, a)=>{ const pts = []; for(let i = 0; i <= 120; i += 1){ pts.push(flat(i * 3, r)); } g.curve(FRAME.disc, pts, gold, w, a, a); };
	ring(1, 1.5, 0.95); ring(DISC_IN, 1.1, 0.75);
	for(let i = 0; i < 360; i += 1){ const len = i % 30 === 0 ? 0.042 : (i % 10 === 0 ? 0.027 : (i % 5 === 0 ? 0.018 : 0.01)); g.seg(FRAME.disc, flat(i + shift, DISC_IN), flat(i + shift, DISC_IN - len), gold, 0.8, 0.7, 0.7); }
	for(let k = 0; k < 12; k += 1){ g.seg(FRAME.disc, flat(k * 30 + shift, DISC_IN), flat(k * 30 + shift, 1), gold, 1, 0.8, 0.8); }
});

/** 静止不动的各层 → 该画哪几块。返回 [[键, 图层开没开, 做出那一块的函数, 指纹]…];指纹变了才重做 */
export function staticLayers({ pal, layers: L, mansions, eps, field, inside, cusps, key }){
	const T = !!L.ticks, m = (mansions || []).map((x)=>x.ra.toFixed(2)).join(), F = !!field;
	return [
		['zodiac', L.zodiac, ()=>zodiac(pal, T), `${key}|${T}`],
		['houseRing', L.houses && cusps, ()=>made((g)=>g.curve(FRAME.ecl, parallel(-14), rgb(pal.house), 1, 0.66, 0.12)), key],
		['equator', L.equator, ()=>equator(pal, T), `${key}|${T}`],
		['meridian', L.meridian, ()=>meridian(pal, T), `${key}|${T}`],
		['vertical', L.vertical, ()=>vertical(pal), key],
		['galactic', L.galactic, ()=>galactic(pal), key],
		['precession', L.precession, ()=>precession(pal, eps), `${key}|${eps.toFixed(2)}`],
		['horizon', L.horizon, ()=>(inside ? horizonInside(pal, T) : horizonOutside(pal, T)), `${key}|${T}|${inside}`],
		['axis', L.axis && L.earth && !inside, ()=>axisLine(pal), key],
		['gridEquator', L.gridEquator, ()=>grid(FRAME.eq, pal.soft, 15, 15), key],
		['gridEcliptic', L.gridEcliptic, ()=>grid(FRAME.ecl, pal.goldSoft, 30, 30), key],
		['gridGalactic', L.gridGalactic, ()=>grid(FRAME.gal, pal.galactic, 30, 30), key],
		['gridHorizon', L.gridHorizon, ()=>horizonGrid(pal), key],
		['gridMansion', L.gridMansion && m, ()=>mansionGrid(pal, mansions), `${key}|${m}`],
		['mansions', L.mansions && m, ()=>mansionEdges(pal, mansions), `${key}|${m}`],
		['bounds', F && L.bounds, ()=>bounds(pal, field), key],
		['figures', F && L.figures, ()=>figures(pal, field), key],
		['asterisms', F && (L.mansionLines || L.asterisms), ()=>asterisms(pal, field, L.mansionLines || L.asterisms, L.asterisms), `${key}|${!!L.asterisms}`],
		['walls', F && L.walls, ()=>walls(pal, field), key],
		['dipper', F && L.dipper, ()=>dipper(pal, field), key],
	];
}
export { flat, norm360 };
