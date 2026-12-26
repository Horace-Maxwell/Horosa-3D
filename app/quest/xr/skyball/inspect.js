// 浑天仪(立体)· 指着的是谁、它的细目。拾取按「从手里看过去偏几度」算(星体小,不靠网格求交);谁先谁后照桌面版:
// 星体与四轴 → 字牌 → 恒星与星团 → 带与宫 → 圈。细目整份取自桌面版右栏(components/astro3d/skyball/detail.js),这里只换语言、排成卡片的行。
import * as AstroText from '../../../constants/AstroText';
import { fromSpherical, toSpherical, norm360, applyT, unit } from '../../../components/planetarium/sky/vec';
import { kindOf, restOf, starOf, skyPoint } from '../../../components/astro3d/skyball/refs';
import { detailOf, centreDetail } from '../../../components/astro3d/skyball/detail';
import { wrapDegMin, signedDegMin, signDegMin } from '../../../components/astro3d/skyball/angles';
import { ZODIAC } from '../../../components/planetarium/sky/lines';
import { centreName } from '../../../components/astro3d/skyball/center';
import { bodyColor } from '../../../components/astro3d/skyball/palette';
import { L, getLang } from '../../questI18n';
import { pickCache } from '../three/pickCache';
import { FRAME, toObject, fromObject, rgb } from './frames';
import { SIZE, SMALL, FEET } from './earthBall';
import { RING_IN, RING_OUT, RING_TOP } from './drawings';
import { poleList, dsoOf, bodyName, toneAway } from './writing';
import { say, modeOf } from './words';
import { textWidth } from '../xrPanel';
import { createFacts } from './bodyFacts';
import { faces, createFaces, MORE } from './cardFaces';

const DEG = Math.PI / 180;
// 门槛(度):body 星体、axis 四轴、pole 极点、star 亮星 / 其余、ring 圈。背面的打对折
const REACH = { body: 4, axis: 2, pole: 1.6, bright: 1.8, star: 1.3, ring: 0.7 };
const BACK = 0.55;
const worthFirst = (x)=>[...x.worth, ...x.classical];
const NAMES_W = 1030;      // 信息卡副名那一行的宽(CARD_W 减两边)
const D2 = (a, b)=>a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const target = (ref, spot)=>(ref ? { key: ref, ref, ...(spot ? { spot } : {}) } : null);
// 整圈的东西没有一个「在哪」:指着它的那一处就是(记在它自己的坐标系里,跟着天转);没指过的取一圈里最高的一点
const RINGS = {
	'c:ecliptic': [FRAME.ecl, (t)=>fromSpherical(t, 0)], 'c:equator': [FRAME.eq, (t)=>fromSpherical(t, 0)], 'c:galactic': [FRAME.gal, (t)=>fromSpherical(t, 0)],
	'c:horizon': [FRAME.hor, (t)=>[Math.sin(t * DEG), Math.cos(t * DEG), 0]], 'c:meridian': [FRAME.hor, (t)=>[0, Math.cos(t * DEG), Math.sin(t * DEG)]], 'c:vertical': [FRAME.hor, (t)=>[Math.cos(t * DEG), 0, Math.sin(t * DEG)]],
	'c:precession': [FRAME.trop, (t, now)=>fromSpherical(t, 90 - now.eps)],
};

// 卡片里带说明的几行:只留说得出新东西的,解释「这是什么量」的不写。升落那行的说明有时是「过中天时高 68°」(一个新数目),有时只是解释
const NOTED = ['看得见吗', '时角', '落在哪宫', '二十八宿', '每天走', '容许度'];
const noted = (r)=>r.note && (NOTED.includes(r.label) || (r.label === '当日升落' && /\d/.test(r.note)));
const ASPECT = new Map([0, 30, 36, 40, 45, 60, 72, 90, 120, 135, 144, 150, 180].map((x)=>[AstroText.AstroMsg[`Asp${x}`], `${x}°`]).filter((x)=>x[0]));
const flat = (x)=>{
	if(Array.isArray(x)){ return x.map(flat).filter(Boolean).join(' '); }
	if(x && typeof x === 'object'){ return x.glyph ? ASPECT.get(x.t) || '' : `${x.keep ? x.t : say(x.t)}`; }      // 占星字形卡片的字体里没有:后面本来就跟着名字
	return say(x);
};
const textOf = (value)=>{ const list = Array.isArray(value) ? value : [value], pairs = list.some(Array.isArray); return list.map(flat).filter(Boolean).join(pairs ? ' · ' : ' '); };

const HAN = /[\u3400-\u9fff]/;
// 只有中文名的星,英文界面写它的编号
const starCode = (s)=>(s ? (s.hip ? `HIP ${s.hip}` : (s.hd ? `HD ${s.hd}` : (s.hr ? `HR ${s.hr}` : ''))) : '');

/** 桌面版的一份细目 → 卡片 { kicker, title, subtitle, rows, lead 头一面的几行, list };code(ref) = 没有英文名的星写什么 */
export function cardOf(d, code){
	let lead = null;
	const rows = [], items = [], heads = [], named = (t, ref)=>{ const s = say(t); return getLang() !== 'zh' && HAN.test(s) && code && kindOf(ref) === 's' ? code(ref) || s : s; };
	d.groups.forEach((g)=>{
		if(g.rows[0] && g.rows[0].label){ g.rows.forEach((r)=>rows.push([say(r.label), `${textOf(r.value)}${noted(r) ? ` · ${say(r.note)}` : ''}`])); lead = lead === null ? rows.length : lead; return; }
		heads.push(say(g.title));
		g.rows.forEach((r)=>items.push({ id: r.ref, text: named(textOf(r.value), r.ref), sub: [r.tail, r.note ? say(r.note) : ''].filter(Boolean).join(' · ') }));
	});
	if(d.pair){ heads.push(L('两颗星', 'The two bodies')); d.pair.forEach((p)=>items.push({ id: p.ref, text: say(p.name), sub: '' })); }
	if(d.belongs){ heads.push(L('所在的星官', 'Its Chinese constellation')); items.push({ id: d.belongs.ref, text: d.belongs.said ? d.belongs.text : say(d.belongs.text), sub: '' }); }
	const title = d.pair ? d.pair.map((p)=>say(p.name)).join(' – ') : named(d.title, d.ref);
	// 别名与编号照桌面版写到七个:副名那一行放得下几个写几个,其余的单写一行
	const names = (d.names || []).slice(0, 7).filter((x)=>x !== title);
	let fit = names.length;
	while(fit > 1 && textWidth(names.slice(0, fit).join(' · '), 32) > NAMES_W){ fit -= 1; }
	if(fit < names.length){ rows.unshift([L('别名与编号', 'Other names'), names.slice(fit).join(' · ')]); lead += 1; }
	return {
		kicker: [L('浑天仪', 'Armillary sphere'), say(d.type)].filter(Boolean).join(' · '), title,
		subtitle: names.length ? names.slice(0, fit).join(' · ') : say(d.say || ''),
		rows, lead: lead || 0, list: items.length ? { title: heads.join(' · '), items } : null,
	};
}

export class Finder{
	constructor(arm){
		this.arm = arm;
		this.cache = pickCache((ray, widen)=>this.find(ray, widen));
		this.lensCache = pickCache((ray, widen)=>this.find(ray, widen, true));
	}

	/** 射线(世界)→ 记号。lens = 放大镜正对着的那一处:暗一些的星也算 */
	pick(ray, widen = 1, { lens = false } = {}){ return ray && ray.origin && ray.direction ? (lens ? this.lensCache(ray, 'lens', widen) : this.cache(ray, 'hand', widen)) : null; }

	// 射线与球面:从外面看取近的那一处,人在球里取前头那一处;没碰着 = null
	surface(o, d){
		const b = D2(o, d), h = b * b - (D2(o, o) - 1);
		if(h < 0){ return null; }
		const s = Math.sqrt(h), t = D2(o, o) > 1 ? -b - s : -b + s;
		return t > 0 ? [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t] : null;
	}

	find(ray, widen = 1, lens = false){
		const { arm } = this, { e, inside } = arm, { now } = e;
		if(!now || !arm.pal){ return null; }
		const L0 = e.set.layers, o = arm.toLocal([ray.origin.x, ray.origin.y, ray.origin.z]), dw = arm.toLocal([ray.direction.x, ray.direction.y, ray.direction.z], true), dl = Math.hypot(dw[0], dw[1], dw[2]);
		if(!(dl > 0)){ return null; }
		const d = [dw[0] / dl, dw[1] / dl, dw[2] / dl], hit = arm.away ? null : this.surface(o, d);
		let best = null, near = Infinity;
		// 一处候选:偏角减去一点偏爱,最小的赢。p = 物体坐标
		const offer = (ref, p, reach, favour = 0, flatSide = false)=>{
			const v = [p[0] - o[0], p[1] - o[1], p[2] - o[2]], l = Math.hypot(v[0], v[1], v[2]), c = D2(v, d) / (l || 1);
			if(c < 0.9){ return; }
			const off = Math.acos(Math.min(1, c)) / DEG, back = !flatSide && (inside ? p[1] < -0.01 : D2(p, v) > 0), most = reach * widen * (back ? BACK : 1);
			if(off < most && off + (back ? 1 : 0) - favour < near){ near = off + (back ? 1 : 0) - favour; best = ref; }
		};
		if(arm.away){
			e.around.bodies.forEach((x)=>offer(`b:${x.id}`, arm.frames.at(FRAME.disc, arm.place[x.id]), REACH.body, 0, true));
			return target(best || this.word(ray, widen));
		}
		(e.bodies || []).forEach((x)=>offer(`b:${x.id}`, toObject(x.hor), REACH.body, 2.2));
		['Asc', 'Desc', 'MC', 'IC'].forEach((id)=>offer(`x:${id}`, arm.frames.at(FRAME.ecl, fromSpherical(now.axes[id], 0)), REACH.axis, 0.4));
		if(L0.earth){
			// 地球上的星下点、自己站的地方:凑近了才指得准
			const k = inside ? SMALL : SIZE, at = inside ? FEET : [0, 0, 0];
			offer('p:here', [at[0], at[1] + k, at[2]], 1.1, 0.3, true);
			if(L0.subPoints && !inside){ (e.bodies || []).forEach((x)=>{ const p = toObject(x.hor); if(D2(p, o) > 0){ offer(`b:${x.id}`, [p[0] * k, p[1] * k, p[2] * k], 0.9, 0, true); } }); }
		}
		// 圈名、相位符号、脚下的地球没有自己的方向:连指着天上哪一处一起记下(量角要用);擦着球边过去的取最近的一处
		const on = (ref)=>{
			const ring = RINGS[ref], f = ring ? ring[0] : FRAME.hor;
			return ring || kindOf(ref) === 'r' || ref === 'p:here' ? target(ref, [f, arm.frames.back(f, unit(hit || o.map((x, i)=>x - d[i] * D2(o, d))))]) : target(ref);
		};
		if(best){ return on(best); }
		const word = this.word(ray, widen, lens);
		if(word){ return on(word); }
		if(L0.poles){ poleList(e).forEach(([id, , frame, at])=>offer(`p:${id}`, arm.frames.at(frame, at), REACH.pole)); }
		this.stars(o, d, offer, lens);
		if(L0.dso && e.field){ dsoOf(e, lens ? Math.log2(arm.lens) : 0).forEach((x)=>offer(`d:${x.i}`, arm.frames.at(FRAME.sky, x.dir), Math.max(1.3, Math.min(3, (x.maj || 6) / 120)))); }
		if(best){ return target(best); }
		const plate = this.plate(o, d, hit);
		if(plate){ return target('c:horizon', [FRAME.hor, plate]); }
		const ref = hit ? this.region(hit) : null, ring = RINGS[ref];
		return target(ref, ring ? [ring[0], arm.frames.back(ring[0], hit)] : null);
	}

	// 从外面看时那块宽宽的地平环:比球面先碰着才算
	plate(o, d, hit){
		const { arm } = this;
		if(arm.inside || !arm.e.set.layers.horizon || arm.e.set.up !== 'zenith' || Math.abs(d[1]) < 1e-5){ return null; }
		const t = ((o[1] > 0 ? RING_TOP : -RING_TOP) - o[1]) / d[1], x = o[0] + d[0] * t, z = o[2] + d[2] * t, r = Math.hypot(x, z);
		if(t <= 0 || r < RING_IN || r > RING_OUT || (hit && D2([hit[0] - o[0], hit[1] - o[1], hit[2] - o[2]], d) < t)){ return null; }
		return fromObject([x, 0, z]);
	}

	// 恒星:在它自己的坐标系里比,一趟扫完亮的那几百颗(放大镜里扫到画出来为止)
	stars(o, d, offer, lens){
		const { arm } = this, { e } = arm, S = arm.stars;
		if(!e.set.layers.stars || !S.mags){ return; }
		const most = lens || e.set.starLimit < 4 ? S.count : S.upTo(3.4), a = S.geometry.attributes.position.array, k = arm.inside ? 1 : S.u.u_star.value.z;
		const oo = arm.frames.back(FRAME.sky, o), dd = arm.frames.back(FRAME.sky, d), z = Math.cos(3.4 * DEG);
		for(let i = 0; i < most; i += 1){
			const x = a[i * 3] * k - oo[0], y = a[i * 3 + 1] * k - oo[1], w = a[i * 3 + 2] * k - oo[2], c = x * dd[0] + y * dd[1] + w * dd[2];
			if(c <= 0 || c * c < z * z * (x * x + y * y + w * w)){ continue; }
			offer(`s:0.${S.order[i]}`, arm.frames.at(FRAME.sky, [a[i * 3] * k, a[i * 3 + 1] * k, a[i * 3 + 2] * k]), S.mags[i] < 2 ? REACH.bright : REACH.star, (S.mags[i] < 2 ? 0.4 : 0) - Math.max(0, S.mags[i]) * 0.05);      // 挨在一起的双星认亮的那颗
		}
	}

	// 指着哪块字牌
	word(ray, widen = 1, lens = false){
		const { arm } = this, board = lens ? arm.lensBoard : arm.board;
		return board.view ? board.under([ray.origin.x, ray.origin.y, ray.origin.z], [ray.direction.x, ray.direction.y, ray.direction.z], 0.35 * DEG * widen) : null;
	}

	// 球面上这一处落在哪条圈、哪段带里;什么都不是 = null
	region(p){
		const { arm } = this, { e, inside } = arm, { now } = e, L0 = e.set.layers;
		if(inside && p[1] < -0.02 && L0.land){ return null; }
		const ecl = toSpherical(arm.frames.back(FRAME.ecl, p)), eq = toSpherical(arm.frames.back(FRAME.eq, p)), h = fromObject(p), w = REACH.ring;
		if(L0.zodiac && Math.abs(ecl[1]) < w){ return 'c:ecliptic'; }
		if(L0.equator && Math.abs(eq[1]) < w){ return 'c:equator'; }
		if(L0.zodiac && Math.abs(ecl[1]) <= 7){ return `z:${Math.floor(norm360(ecl[0]) / 30)}`; }
		if(L0.mansions && eq[1] >= 0 && eq[1] <= 7){ const m = (e.mansions || []).find((x)=>norm360(eq[0] - x.ra) < x.width); if(m){ return `m:${m.name}`; } }
		if(L0.houses && now.cusps && ecl[1] < -7 && ecl[1] >= -14){ const i = now.cusps.findIndex((c, n)=>norm360(ecl[0] - c) < norm360(now.cusps[(n + 1) % 12] - c)); if(i >= 0){ return `h:${i + 1}`; } }
		const s = Math.sin(w * DEG);
		if(L0.horizon && Math.abs(h[2]) < s){ return 'c:horizon'; }
		if(L0.meridian && Math.abs(h[0]) < s){ return 'c:meridian'; }
		if(L0.vertical && Math.abs(h[1]) < s){ return 'c:vertical'; }
		if(L0.galactic && Math.abs(arm.frames.back(FRAME.gal, p)[2]) < s){ return 'c:galactic'; }
		if(L0.precession && Math.abs(toSpherical(arm.frames.back(FRAME.trop, p))[1] - 90 + now.eps) < w){ return 'c:precession'; }
		return null;
	}

	/** 空处:星空里的这一点(记的是星空坐标,跟着天转) */
	empty(ray){
		const { arm } = this;
		if(arm.away || !arm.e.now){ return null; }
		const o = arm.toLocal([ray.origin.x, ray.origin.y, ray.origin.z]), dw = arm.toLocal([ray.direction.x, ray.direction.y, ray.direction.z], true), dl = Math.hypot(dw[0], dw[1], dw[2]) || 1, p = this.surface(o, dw.map((x)=>x / dl));
		return p ? target(skyPoint(arm.e.now, fromObject(p))) : null;
	}
}

/** 交给 inspector.js 的那一份。turn(ref) = 转过去看;measuring() = 正在量角吗;mark(ref) = 量角点了一处;held = 手上那颗的样子(skyHeld) */
export function armillaryInspect(arm, finder, { turn, measuring, mark, held }){
	const { e } = arm, facts = createFacts(), turned = createFaces();
	const idOf = (ref)=>(kindOf(ref) === 'b' || kindOf(ref) === 'x' ? restOf(ref) : null);
	const endsOf = (ref)=>(kindOf(ref) === 'b' ? [restOf(ref)] : (kindOf(ref) === 'r' ? restOf(ref).split('|').slice(0, 2) : []));      // 这张卡片说的是哪几颗星
	// 古典那几项是起盘那一刻的:拨动了时间、换了中心就不写
	const classical = (ref)=>{ const id = idOf(ref); return id && !arm.away && e.now && e.now.still && e.sky ? worthFirst(facts.of(e.sky.chartObj, id)) : []; };
	const place = (t)=>{
		if(!t){ return null; }
		if(arm.away){ const p = kindOf(t.ref) === 'b' && arm.place ? arm.place[restOf(t.ref)] : null; return p ? arm.at(FRAME.disc, p) : null; }
		if(t.ref === 'p:here'){ return arm.toWorld(arm.inside ? [FEET[0], FEET[1] + SMALL, FEET[2]] : [0, SIZE, 0]); }
		if(kindOf(t.ref) === 'r'){ const c = (arm.chords || []).find((x)=>`r:${x.key}` === t.ref); return c ? arm.at(FRAME.hor, c.from.map((v, i)=>(v * 0.7 + c.to[i] * 0.3))) : null; }
		const ring = RINGS[t.ref];
		if(ring){
			if(t.spot){ return arm.at(t.spot[0], t.spot[1]); }
			let top = null;
			for(let a = 0; a < 360; a += 10){ const p = arm.at(ring[0], ring[1](a, e.now)); if(!top || p[1] > top[1]){ top = p; } }
			return top;
		}
		const v = e.where(t.ref);
		return v ? arm.at(FRAME.hor, v) : null;
	};
	// 手上那颗的光从哪边来:此刻站的地方看过去,太阳画在它的左边(-1)还是右边(1)。说不准的(太阳没画出来、就在头顶、正上正下)照旧从左边来
	const sunSide = (t)=>{
		const h = arm.head, from = (p)=>(p ? [p[0] - h.x, p[1] - h.y, p[2] - h.z] : null), a = from(place(t)), s = from(arm.away && e.around.centre === 'Sun' ? arm.at(FRAME.disc, [0, 0, 0]) : place({ ref: 'b:Sun' }));
		if(!a || !s){ return -1; }
		const rx = -a[2], rz = a[0], flat = Math.hypot(rx, rz), across = (s[0] * rx + s[2] * rz) / ((flat * Math.hypot(s[0], s[1], s[2])) || 1);
		return flat > 0.15 * Math.hypot(a[0], a[1], a[2]) && across > 0.02 ? 1 : -1;
	};
	// 量角量的是天上两处:有方向的认它自己(跟着它走),没有的记指着的那一处(星空里的一点,跟着天转)
	const markOf = (t)=>(e.where(t.ref) || !t.spot ? t.ref : skyPoint(e.now, unit(fromObject(arm.frames.at(t.spot[0], t.spot[1])))));
	const find = (t)=>(arm.away ? centreDetail(e, t.ref) : detailOf(e, t.ref, modeOf()));
	// 开着卡片时它不在了(时刻走出容许度、这种宫制走着时先不画、换了中心):名字照写,说清楚为什么没有内容
	const gone = (ref)=>{
		const k = kindOf(ref), why = k === 'r' ? L('此刻不在容许度内', 'Not in orb now') : (k === 'h' ? L('走着时先不分宫,停下来再算', 'Houses return when time stops') : L('此刻没有它的位置', 'No position for it now'));
		return { kicker: [L('浑天仪', 'Armillary sphere'), kicker(ref)].filter(Boolean).join(' · '), title: nameOf(ref) || say('天上这一点'), subtitle: why, rows: [] };
	};
	const codeOf = (ref)=>starCode(starOf(e.catalog, ref)) || say('一颗恒星');
	const nameOf = (ref)=>{
		const k = kindOf(ref), id = restOf(ref);
		if(k === 'b'){ const x = !arm.away && e.now && e.now.byId[id]; return x ? bodyName(x) : say(centreName(id)); }
		if(k === 'r'){ return id.split('|').slice(0, 2).map((q)=>nameOf(`b:${q}`)).join(' – '); }
		const t = e.nameOf(ref, modeOf());
		if(k !== 's'){ return say(t); }
		const s = say(t);
		return !s || (getLang() !== 'zh' && HAN.test(s)) ? codeOf(ref) : s;
	};
	const kicker = (ref)=>{
		const k = kindOf(ref), id = restOf(ref), n = e.now;
		if(k === 'b'){ const x = arm.away ? e.around.byId[id] : n && n.byId[id]; return x ? `${say(ZODIAC[x.sign])} ${signDegMin(x.inside)}` : ''; }
		if(k === 'r'){ return `${id.split('|')[2]}°`; }
		if(k === 'h'){ return say(`第 ${id} 宫`); }
		if(k === 's'){ const s = starOf(e.catalog, ref); return s ? L(`${s.mag.toFixed(1)} 等`, `mag ${s.mag.toFixed(1)}`) : ''; }
		if(k === 'q'){ const eq = toSpherical(applyT(n.eqToHor, e.where(ref) || [0, 0, 1])); return `${wrapDegMin(eq[0])} ${signedDegMin(eq[1])}`; }
		if(k === 'z' || k === 'm' || k === 'c' || k === 'x'){ return say({ z: '黄道十二座', m: '二十八宿', c: '大圈', x: '四轴' }[k]); }
		return '';
	};
	return {
		pick: (ray, widen, o)=>finder.pick(ray, widen, o),
		label: (t)=>({ title: nameOf(t.ref) || say('天上这一点'), kicker: measuring() ? L('量角:点两处', 'Measuring: pick two points') : kicker(t.ref), marks: !!measuring() }),      // marks = 这时一捏是记一点,不是看详情
		detail(t){
			if(!t || !e.now){ return null; }
			const d = find(t);
			if(!d){ return gone(t.ref); }
			const { lead, rows, ...card } = cardOf(d.ref ? d : { ...d, ref: t.ref }, codeOf);
			return faces(card, rows.slice(0, lead), [...classical(t.ref), ...rows.slice(lead)], turned.at(t.ref));
		},
		// 盘里有、可没勾着画的星也算不在了,说它的相位的也是;换了中心时行星都画着
		holds: (t)=>!!find(t) && (arm.away || endsOf(t.ref).every((id)=>e.bodies.some((x)=>x.id === id))),
		position(t){ const p = place(t); return p ? { x: p[0], y: p[1], z: p[2] } : null; },
		emptyPick: (ray)=>finder.empty(ray),
		// 点中 = 桌面版点中:突出它的相位、圈出来;量角开着时点的是量哪两处
		select(t){
			if(measuring()){ if(t){ mark(markOf(t)); } return; }
			const ref = t ? t.ref : null;
			if(e.pick === ref && (!ref || e.focus || kindOf(ref) !== 'b')){ return; }
			if(!ref){ e.focus = false; e.pick = null; e.moment(true); e.invalidate(); e.emit('pick'); return; }
			e.select(ref);
		},
		// 卡片名单里点了一行:翻到下一面,或转过去看那一颗
		act(id, t){ if(id === MORE){ if(t){ turned.next(t.ref); } return; } turned.back(); turn(id); },
		figure(t){
			const k = kindOf(t.ref), id = restOf(t.ref);
			if(k === 'b'){
				const f = held.of({ kind: 'body', id }), x = arm.away ? null : e.now && e.now.byId[id];
				if(f && f.object){ f.object.userData.side = sunSide(t); }
				return f || { color: rgb(x ? bodyColor(e.pal, x, e.set.bodyColor) : toneAway(e.pal, id, e.set.bodyColor, (arm.away && e.around.byId[id] || {}).sign)), mag: 0 };      // 交点、凯龙、福点……:与球上那颗同色
			}
			if(k === 's'){ const s = starOf(e.catalog, t.ref); return s ? held.of({ kind: 'star', star: s }) : null; }
			if(k === 'd'){ const f = held.of({ kind: 'dso', o: e.catalog.dso[Number(id)] }), tint = { color: rgb(e.pal.dso), mag: 3 }; return f ? { ...f, tint } : tint; }      // 照片没到、取不到:也是这粒光
			return null;
		},
		samples: ()=>(held.samples ? held.samples() : null),
	};
}
