// 七政圆盘的画法:盘面几何(各圈、宿界、限度、星与星让位)全用桌面版的 GuoLaoMoiraWheel,一层一层离屏排好,再逐节点画到画布上。
// 桌面版的字按近看定的:岁数 9、神煞 11(1180 见方里的像素),两米外认不出。这里不改它的源码,换的是:
//   各圈的宽窄自己排(BANDS):神煞两圈放宽,别的收紧;没有的圈不占地方,整张盘跟着撑大;
//   垣主与支拉开;庙旺的角标挪到星的外侧(原来钉在右上角,挤着的几颗里看着像邻星的);
//   画布裁到圆盘的边(四角的说明写进圆外的空当),同样的字大出一成;
//   神煞两圈、宿度刻度、正中立命、四角说明由这里直接画:神煞照格子的地方挑最大的字,分两三排错开;
//   岁数挤不下就隔一岁写一个(刻度一条不少)。最小的字不小于画布宽的 1.1%(MIN)。
// 英文界面:曜换占星符号,宿、支、神煞写拼音,宫名用桌面版的英文。
import React from 'react';   // jest 用经典 JSX 转换,要 React 在作用域里
import ReactDOM from 'react-dom';
import GuoLaoMoiraWheel from '../../../components/guolao/GuoLaoMoiraWheel';
import { r, setActiveLayout, moiraThetaFromDegree, sectorTheta, tangentRotate, norm } from '../../../components/guolao/moiraWheel/geometry';
import { BIRTH_GOD_ORDER, HOUSE_BRANCH, TRANSIT_GOD_ORDER, TWELVE_SIGNS } from '../../../components/guolao/moiraWheel/constants';
import { buildFixedStars, godsFromRuleHits, longLifeCharFor, orderedGods } from '../../../components/guolao/moiraWheel/gods';
import { fullStellarByName, stellarIndexForDegree } from '../../../components/guolao/moiraWheel/stellar';
import { lifeDegree } from '../../../components/guolao/moiraWheel/limits';
import { SCRIPT_KEEP_CLASS } from '../../../utils/scriptMode';
import { L, getLang } from '../../questI18n';
import { uiFont } from '../uiFont';
import { paintPaced, stillOn } from './domPaint';
import { GLYPHS, bodyOfChar, branchName, godName, houseName, mansionMark, pillarName, starMark } from './guolaoWords';

const R = 560;                    // 桌面版盘面的半径单位:圈的位置 = 几成 × R
export const PAGE = 1130;         // 排版用多大的方块(像素)
const YEARS = 29;                 // 最外一圈再往外:年份的字与留边
// 从里到外各圈多宽。次序是桌面版十三道圈的:立命、垣主与支、西占宫、人事宫、流年星、刻度、宿、刻度、本命星、流年神煞、本命神煞、岁数
const BANDS = [56, 67, 25, 28, 46, 8, 31, 8, 55, 96, 96, 20];
const NOW = 4, STARS = 8, GODS_IN = 9, GODS_OUT = 10;
const LEAN = 5;                   // 英文的拼音沿半径写:里圈一格的弧短、放不下几行,从外圈匀一点深度过去,挤的时候两条并一行
/** 这张盘有哪几圈 → 桌面版要的十三道圈的位置、画布半边合多少单位 */
export function ringsOf({ transit, rules }){
	const lean = transit && rules && getLang() !== 'zh' ? LEAN : 0;
	let at = 0;
	const pos = BANDS.map((w, i)=>{ at += (i === NOW && !transit) || (i === GODS_IN && !(rules && transit)) || (i === GODS_OUT && !rules) ? 0 : w + (i === GODS_IN ? lean : i === GODS_OUT ? -lean : 0); return at / R; });
	return { pos: pos.concat((at + YEARS) / R), half: at + YEARS };
}
export const MIN = 0.0113;        // 最小的字占画布宽几成

const INK = '#eef4f2', LINE = 'rgba(200, 216, 222, 0.6)', GREEN = '#8be29a', BLUE = '#9db8ff', RED = '#ff7d75', MAGENTA = '#ff96f2', SOFT = '#a9bac2', GOLD = '#f0c777';
const VARS = {
	'--moira-bg': 'transparent', '--moira-ink': INK, '--moira-green': GREEN, '--moira-blue': BLUE, '--moira-red': RED, '--moira-magenta': MAGENTA, '--moira-now-mark': '#d8988c',
	'--moira-pale': 'transparent', '--moira-muted-planet': SOFT, '--moira-dignity-strong': GOLD, '--moira-dignity-weak': '#e3a08f',
};
const WORDS = uiFont('"Inter", "SF Pro Text", "Noto Sans CJK SC", "PingFang SC", -apple-system, "HorosaRareCJK"');
const faceOf = (family)=>(/ywastro/.test(family) ? `${GLYPHS}` : `${WORDS}`);
const WIDE = 0.6;                 // 西文一个字母约几个字号宽(粗体、大小写混着算)
const rad = (deg)=>deg * Math.PI / 180;

// ---------- 桌面版的盘,一次只出一层 ----------
const LAYERS = {
	frame: (w)=>[<g key="a">{w.renderRings()}</g>, <g key="b">{w.renderSectorLines()}</g>],
	limits: (w, o)=>w.renderLimitRing(o.rootValue, o.chart, o.fields),       // 赶在岁数前头:宿界的红线从数字底下断开
	degrees: (w, o)=>w.renderDegreeTicks(o.chart, o.fields),
	twelve: (w, o)=>w.renderStaticTwelve(o.rootValue, o.chart, o.fields),
	mansions: (w, o)=>w.renderStellarRing(o.chart),
	planets: (w, o)=>w.renderPlanetLayers(o.chart, o.transitChart),
};
class Board extends GuoLaoMoiraWheel{
	shouldComponentUpdate(){ return true; }
	componentDidMount(){}             // 不听尺寸、不听界面语言:排完这一层就拆
	componentDidUpdate(){}
	componentWillUnmount(){}
	tooltipHandlers(){ return {}; }
	// 两条刻度带共 720 根线:只记下在哪,由画布一笔画完
	renderDegreeMarkBand(inner, outer, key, thetaOf, opt){ this.props.ticks.push({ inner, outer, inward: !(opt && opt.anchor === 'inner') }); return []; }
	render(){
		const { layer, rings, half } = this.props;
		setActiveLayout('full', rings);    // 桌面版的环位是整个模块共用的一份:每排一层都重设
		return <svg style={{ display: 'block', width: PAGE, height: PAGE }}><g transform={`translate(${PAGE / 2} ${PAGE / 2}) scale(${PAGE / 2 / half})`}>{LAYERS[layer](this, this.props)}</g></svg>;
	}
}

const put = (el, o)=>{ Object.keys(o).forEach((k)=>el.setAttribute(k, o[k])); return el; };
const hide = (el)=>put(el, { visibility: 'hidden' });       // 逐节点画的那边认元素自己写的这一条
const at = (el)=>({ x: Number(el.getAttribute('x')), y: Number(el.getAttribute('y')) });
// 改一个字怎么写:符号换字体,转过角度的围着自己的点转
function rewrite(el, { text, glyph, size, weight, turn }){
	if(text !== undefined){ el.textContent = text; }
	if(glyph){ put(el, { 'font-family': GLYPHS, 'font-weight': 400 }); }
	if(size){ put(el, { 'font-size': size }); }
	if(weight){ put(el, { 'font-weight': weight }); }
	if(turn !== undefined){ const p = at(el); put(el, { transform: `translate(${p.x} ${p.y}) rotate(${turn}) translate(${-p.x} ${-p.y})` }); }
}

/** 一圈字各有多宽、想待在几度:挤的推开一点,次序不变。widths 是度数 */
export function spread(at0, widths, gap){
	const a = at0.slice(), n = a.length;
	for(let pass = 0; pass < 24; pass += 1){
		let moved = 0;
		for(let i = 0; i < n; i += 1){
			const j = (i + 1) % n, room = norm(a[j] - a[i]), short = (widths[i] + widths[j]) / 2 + gap - (room > 180 && n > 2 ? room - 360 : room);
			if(short > 0.001){ a[i] -= short / 2; a[j] += short / 2; moved += short; }
		}
		if(moved < 0.01){ break; }
	}
	return a;
}

/** 岁数:每个数字离左右邻居多远 → 哪些写、写多大。挤不下的隔一岁写一个 */
export function agesOf(angles, radius, min){
	const n = angles.length, arc = (i, j)=>Math.abs((angles[j] - angles[i] + 540) % 360 - 180) * Math.PI / 180 * radius;
	const room = angles.map((_, i)=>Math.min(i ? arc(i - 1, i) : 1e3, i < n - 1 ? arc(i, i + 1) : 1e3));
	const fit = (i, k)=>(room[i] * k - 3) / (0.58 * `${i + 1}`.length);
	const tight = angles.map((_, i)=>fit(i, 1) < min);
	return angles.map((_, i)=>{
		const crowded = tight[i] || tight[i - 1] || tight[i + 1];
		return crowded && (i + 1) % 2 && i >= 9 ? 0 : Math.max(min, Math.min(14.5, fit(i, crowded && i >= 9 ? 2 : 1)));
	});
}

const LINES = 'line, circle, path';
// 桌面版的角标是单字(dignityBadgeChar):入垣、升殿、失垣、落陷
export const BADGES = { 垣: 'Do', 殿: 'Ex', 失: 'De', 陷: 'Fa' };
/** 沿半径挪到离圆心 d 的地方 */
const shove = (el, d)=>{ const p = at(el), m = Math.hypot(p.x, p.y); put(el, { x: p.x / m * d, y: p.y / m * d }); };
/** 排好的一层改成头显上的样子。返回 { halo 四周要擦出空的字, watch 本命的曜 → 天文标识 } */
export function dress(svg, layer, { half, pos }){
	const zh = getLang() === 'zh', min = MIN * half * 2, halo = new Map(), watch = new Map(), all = (q)=>Array.from(svg.querySelectorAll(q));
	all('.moira-hover-zone').forEach(hide);
	all(LINES).forEach((el)=>{
		if(/moira-ink/.test(el.getAttribute('stroke') || '')){ put(el, { stroke: LINE }); }
		if(/moira-ring/.test(el.getAttribute('class') || '')){ put(el, { fill: 'none', stroke: LINE, 'stroke-width': 1.35 }); }
	});
	if(layer === 'degrees'){
		const ages = all('text'), where = ages.map((el)=>{ const p = at(el); return Math.atan2(p.y, p.x) * 180 / Math.PI; }), p0 = ages[0] && at(ages[0]);
		(p0 ? agesOf(where, Math.hypot(p0.x, p0.y), min) : []).forEach((size, i)=>{ if(size){ rewrite(ages[i], { size }); halo.set(ages[i], 1.2); } else { hide(ages[i]); } });
	}else if(layer === 'twelve'){
		// 最后一组是正中的立命三行:由 centre 另画
		all('.moira-static-twelve > g:last-child text').forEach(hide);
		all('.moira-paired-radial-text').forEach((g)=>{
			const [lord, branch] = Array.from(g.querySelectorAll('text'));
			// 斜着的几格里两个字角碰着角:拉开些。拼音比一个汉字宽,再远一点
			if(zh){ shove(lord, 106); shove(branch, 73.5); return; }
			rewrite(lord, { ...starMark(lord.textContent), size: 21 }); shove(lord, 111); rewrite(branch, { text: branchName(branch.textContent), size: 14 }); shove(branch, 75);
		});
		all('.moira-weak-solid-markers text').forEach((el)=>rewrite(el, { size: 19 }));
		all('text[data-horosa-i18n]').forEach((el)=>{
			const k = HOUSE_BRANCH.indexOf(el.textContent), p = at(el);
			if(!zh && k >= 0){ const text = houseName(k); rewrite(el, { text, size: Math.min(17, Math.hypot(p.x, p.y) * Math.PI / 6 * 0.94 / (WIDE * text.length)) }); }
		});
	}else if(layer === 'mansions'){
		const names = all('text'), p0 = names[0] && at(names[0]);
		if(p0){
			const ring = Math.hypot(p0.x, p0.y), size = zh ? 23 : 15, deg = (u)=>u / ring * 180 / Math.PI, want = names.map((el)=>{ const p = at(el); return Math.atan2(p.y, p.x) * 180 / Math.PI; }), texts = names.map((el)=>mansionMark(el.textContent));
			// 角度沿盘面往回数(度数增加、角度减小):倒过来推,推完再倒回去
			const put2 = spread(want.map((a)=>-a), texts.map((t)=>deg(zh ? size * 0.96 : size * WIDE * t.length)), deg(zh ? 1 : 3)).map((a)=>-a);
			names.forEach((el, i)=>{
				put(el, { x: ring * Math.cos(rad(put2[i])), y: ring * Math.sin(rad(put2[i])) });
				rewrite(el, zh ? { size } : { text: texts[i], size, turn: tangentRotate(norm(put2[i] + 180) - 180) });
				halo.set(el, 2.5);
			});
		}
	}else if(layer === 'planets'){
		all('.moira-planet-layer > g').forEach((g)=>{
			const mark = g.querySelector('g text'), badge = Array.from(g.children).find((n)=>n.tagName.toLowerCase() === 'text'), ch = mark.textContent, birth = /birth/.test(g.parentNode.getAttribute('class')), how = starMark(ch);
			if(birth){ watch.set(mark, bodyOfChar(ch)); shove(mark, pos[STARS - 1] * R + 25); }
			if(!zh){ rewrite(mark, { ...how, size: how.small ? 16 : birth ? 29 : 26 }); }
			halo.set(mark, 2.5);
			if(!badge){ return; }
			const p = at(mark), a = Math.atan2(p.y, p.x) * 180 / Math.PI, c = Math.cos(rad(a)), s = Math.sin(rad(a));
			if(zh){
				// 汉字是方的:贴在朝外的那一边(上下左右取一),斜着的几颗也不碰角
				const flat = Math.abs(c) >= Math.abs(s);
				put(badge, { x: p.x + (flat ? Math.sign(c) * 21 : 0), y: p.y + (flat ? 0 : Math.sign(s) * 21) }); rewrite(badge, { size: 14.5 });
			}else{
				put(badge, { x: p.x + c * 21, y: p.y + s * 21 }); rewrite(badge, { text: BADGES[badge.textContent] || badge.textContent, size: 13, turn: tangentRotate(a) });
			}
			halo.set(badge, 2);
		});
	}else if(layer === 'limits'){
		all('text').forEach((el)=>rewrite(el, { size: 20, weight: 500 }));
		all('path').forEach((el)=>{ if(/moira-blue/.test(el.getAttribute('fill') || '')){ put(el, { stroke: BLUE, 'stroke-width': 2.4 }); } });      // 今年这一岁的弧:原来两像素粗,看不见
	}
	return { halo, watch };
}

// ---------- 自己写的字 ----------
const lifts = new Map();
// 字的笔画正中到基线多高(占字号几成)。汉字量「国」,西文量大写 H:各自一行里看着齐
function liftOf(g, cjk, weight){
	const face = `${WORDS}`, key = `${cjk}|${weight}|${face}`;
	if(!lifts.has(key)){
		g.font = `${weight} 100px ${face}`; g.textBaseline = 'alphabetic';
		const m = g.measureText(cjk ? '国' : 'H'), v = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 200;
		lifts.set(key, Number.isFinite(v) ? v : 0.36);
	}
	return lifts.get(key);
}
const CJK = /[⺀-鿿]/;
function write(g, text, x, y, { size, weight = 600, color = INK, align = 'center', turn = 0, squash = 1 }){
	const up = liftOf(g, CJK.test(text), weight) * size, c = Math.cos(rad(turn)), s = Math.sin(rad(turn));
	g.save(); g.transform(c * squash, s * squash, -s, c, x, y);
	g.font = `${weight} ${size}px ${WORDS}`; g.fillStyle = color; g.textAlign = align; g.textBaseline = 'alphabetic';
	g.fillText(text, 0, up);
	g.restore();
}

/** 某一支宫里的神煞:十二长生的字在最前,其余照桌面版的次序 */
export function godsOf(rules, zi, kind){
	const long = longLifeCharFor(rules, zi, kind);
	return { long, gods: orderedGods(godsFromRuleHits(rules, zi, kind) || [], kind === 'transit' ? TRANSIT_GOD_ORDER : BIRTH_GOD_ORDER) };
}

const LEAD = 0.92;                // 一行占多高(字号的几成):大写字母的头到 g、y 的尾
const SPAN = 28.8;                // 一格三十度,两边各让一点
const guess = (t)=>t.length * WIDE;
/**
 * 英文一格里的神煞:拼音沿半径写,一条一行,都从外圈那边对齐(外头地方大)。em = 各条多宽(几个字号)。
 * 行距照两行真挨着的那一段算:短的挨着短的,可以靠得近。最小的字也排不下,就把短的两条并在一行(一条靠外、一条靠里)。
 * 返回 { size, rows: [{ a 离正中几度, row: [{ k 第几条, size }] }] };并了还排不下 = null
 */
export function rowsOf(em, inner, outer, { min, most = 15, pad = 5 }){
	const deep = outer - inner - pad * 2, sizeOf = (i, size)=>Math.max(min, Math.min(size, deep / em[i])), wide = (i, size)=>em[i] * sizeOf(i, size);       // 一两条特别长的单独小一号
	// 这一行的字占哪几段半径
	const cover = (row, size)=>row.map((i, k)=>(k ? [inner + pad, inner + pad + wide(i, size)] : [outer - pad - wide(i, size), outer - pad]));
	const meet = (a, b)=>{ let low = outer - pad; a.forEach((p)=>b.forEach((q)=>{ const from = Math.max(p[0], q[0]); if(from < Math.min(p[1], q[1])){ low = Math.min(low, from); } })); return low; };
	const steps = (rows, size)=>{
		const c = rows.map((row)=>cover(row, size)), turn = (d, k = 1)=>LEAD * size * k / d * 180 / Math.PI, foot = (x)=>Math.min(...x.map((p)=>p[0]));
		return [turn(foot(c[0]), 0.5), ...c.slice(1).map((x, i)=>turn(meet(c[i], x))), turn(foot(c[c.length - 1]), 0.5)];
	};
	const sum = (a)=>a.reduce((x, y)=>x + y, 0), done = (rows, size)=>{
		const gap = steps(rows, size), n = rows.length, more = (SPAN - sum(gap)) / n, inside = gap.slice(1, -1).map((g)=>g + Math.max(0, Math.min(more, 5.2 - g)));
		let a = sum(inside) / 2;
		return { size, rows: rows.map((row, i)=>{ if(i){ a -= inside[i - 1]; } return { a, row: row.map((k)=>({ k, size: sizeOf(k, size) })) }; }) };
	};
	const single = em.map((_, i)=>[i]);
	for(let size = most; size > min; size -= 0.25){ if(sum(steps(single, size)) <= SPAN){ return done(single, size); } }
	let rows = single;
	while(sum(steps(rows, min)) > SPAN){
		// 最短的那条找一个并得下的最长的作伴:长的留给别人就更难配了
		const free = rows.filter((row)=>row.length === 1).map((row)=>row[0]).sort((a, b)=>em[a] - em[b]), one = free[0], mate = free.slice(1).reverse().find((k)=>(em[k] + em[one] + 0.5) * min <= deep);
		if(mate === undefined){ return null; }
		const [first, second] = one < mate ? [one, mate] : [mate, one];
		rows = rows.filter((row)=>row[0] !== second).map((row)=>(row[0] === first ? [first, second] : row));
	}
	return done(rows, min);
}
/**
 * 一格三十度里的神煞怎么摆。返回 [{ text, x, y, size, turn, align, long, squash 压到几成宽 }],字号小于 min 的一个也没有。
 * 中文:一条两个字、沿半径排,分两排(不够再三排)里外错开,挑放得下的最大的字。字跟着半径斜:
 *   桌面版的字个个正着放,斜向的几格里一条的两个字错成台阶,与旁边那条分不清谁跟谁。
 * 英文:见 rowsOf;并了行还排不下就把字压窄一两成(高矮不动),再不行才把末几条并成「+几个」
 */
export function layGods({ long, gods }, theta, inner, outer, { zh, min, wide = guess }){
	const names = (long ? [long] : []).concat(gods), n = names.length, out = [], pad = 3;
	if(!n){ return out; }
	const spot = (a, d)=>({ x: d * Math.cos(rad(a)), y: d * Math.sin(rad(a)) });
	if(!zh){
		let words = names.map(godName), got = null, squash = 1;
		const fit = ()=>[1, 0.9, 0.8].some((q)=>{ squash = q; got = rowsOf(words.map((w)=>wide(w) * q), inner, outer, { min }); return got; });
		for(let kept = n - 1; !fit(); kept -= 1){ words = names.slice(0, kept).map(godName).concat(`+${n - kept}`); }
		got.rows.forEach(({ a: off, row })=>row.forEach(({ k, size }, inside)=>{
			const a = theta + off, left = Math.cos(rad(a)) < 0;       // 左半边倒过来写,不让人歪头
			out.push({ text: words[k], ...spot(a, inside ? inner + 5 : outer - 5), size, turn: left ? a + 180 : a, align: left === Boolean(inside) ? 'right' : 'left', long: Boolean(long) && k === 0, squash });
		}));
		return out;
	}
	let best = null;
	[2, 3].forEach((tiers)=>{
		const deep = (outer - inner - pad * 2) / tiers, wide = Math.ceil(n / tiers);
		for(let size = Math.min(20, (deep - 1.5) / 2.04); size >= min; size -= 0.25){
			if(size * 1.1 * wide <= rad(28.5) * (inner + pad + deep / 2 - size)){ if(!best || size > best.size){ best = { size, tiers, deep }; } break; }
		}
	});
	const { size, tiers, deep } = best || { size: min, tiers: 3, deep: (outer - inner - pad * 2) / 3 }, step = Math.min(28.5 / n, 11 / tiers + 1.5);
	const upright = Math.abs(Math.sin(rad(theta))) > 0.8, top = Math.sin(rad(theta)) < 0;        // 正上、正下的几格竖着写(头一个字在上),其余横着写
	names.forEach((name, i)=>{
		const a = theta + step * ((n - 1) / 2 - i), mid = outer - pad - deep * (i % tiers + 0.5), first = Boolean(long) && i === 0;
		if(!upright){ out.push({ text: name, ...spot(a, mid), size, turn: Math.cos(rad(a)) < 0 ? a + 180 : a, align: 'center', long: first }); return; }
		const chars = Array.from(name);
		chars.forEach((text, k)=>{ const d = ((chars.length - 1) / 2 - k) * size * 1.03; out.push({ text, ...spot(a, mid + (top ? d : -d)), size, turn: top ? a + 90 : a - 90, align: 'center', long: first }); });
	});
	return out;
}

// 正中:命度落在哪一宿几度
const cnNumber = (n)=>{ const d = '零一二三四五六七八九', t = Math.floor(n / 10), u = n % 10; return t ? `${t > 1 ? d[t] : ''}十${u ? d[u] : ''}` : d[u]; };
function centre(g, chart, fields){
	const life = lifeDegree(chart, fields), stars = buildFixedStars(chart), i = stellarIndexForDegree(stars, life), name = i < 0 ? '' : stars[i].name || '', into = i < 0 ? 0 : Math.floor(norm(life - stars[i].ra));
	[[L(fullStellarByName(name), mansionMark(name)), -27], [L(`${cnNumber(into)}度`, `${into}°`), 0], [L('立命', 'Life'), 27]].forEach(([t, y])=>write(g, t, 0, y, { size: 24, weight: 700, color: GREEN }));
}

function ticksOn(g, bands){
	const p = new Path2D();
	bands.forEach(({ inner, outer, inward })=>{
		const third = (outer - inner) / 3;
		for(let d = 0; d < 360; d += 1){
			const len = d % 30 ? (d % 5 ? 1 : 2) * third : outer - inner, a = rad(moiraThetaFromDegree(d)), from = inward ? outer - len : inner, c = Math.cos(a), s = Math.sin(a);
			p.moveTo(c * from, s * from); p.lineTo(c * (from + len), s * (from + len));
		}
	});
	g.save(); g.strokeStyle = LINE; g.lineWidth = 1.2; g.setLineDash([]); g.stroke(p); g.restore();
}

// ---------- 四角 ----------
const coord = (v, zh, en)=>{ const m = /^(\d+)([nsew])(\d+)$/i.exec(`${v || ''}`); return m ? L(`${zh[m[2].toLowerCase()]}${m[1]}°${m[3]}′`, `${m[1]}°${m[3]}′ ${en[m[2].toLowerCase()]}`) : ''; };
const place = (p)=>[coord(p.lat, { n: '北纬', s: '南纬' }, { n: 'N', s: 'S' }), coord(p.lon, { e: '东经', w: '西经' }, { e: 'E', w: 'W' })].filter(Boolean).join(' ');
const cell = (c)=>(c && c.stem && c.branch ? `${c.stem.cell || ''}${c.branch.cell || ''}` : '');
const day = (p)=>`${`${p.date || ''}`.replace(/\//g, '-')} ${`${p.time || ''}`.slice(0, 5)}`;
/** 四角写什么:[文字, 颜色, 字号] 由外到里 */
export function cornersOf({ natal, params, transit, transitParams, rules, houses }){
	const n = natal.chart.nongli || {}, four = n.bazi || {}, poles = ['year', 'month', 'day', 'time'].map((k)=>cell(four[k])).filter((s)=>s.length === 2);
	return {
		tl: [[L('七政四余', 'Qi Zheng Si Yu'), INK, 25], [L(`起盘 ${day(params)}`, `Cast for ${day(params)}`), GREEN], [`UTC${params.zone}`, SOFT], [place(params), SOFT]],
		tr: [[L('宿度制：荀爽距星', 'Mansions: Xun Shuang'), SOFT], [L('命度：占星上升', 'Life: ascendant'), SOFT], [L('北计南罗', 'Ji Du = north node'), SOFT], houses && houses.equal ? [L('高纬度：数字圈用等宫', 'High latitude: equal houses'), SOFT] : null].filter(Boolean),
		bl: poles.length ? [
			[L(`四柱 ${poles.join(' ')}`, `Pillars ${poles.map(pillarName).join(', ')}`), INK],
			n.monthNum ? [L(`农历 ${n.leap ? '闰' : ''}${`${n.month}`.replace('闰', '')}${n.day}`, `Lunar ${n.leap ? 'leap ' : ''}month ${n.monthNum}, day ${n.dayNum}`), SOFT] : null,
			n.birth ? [L(`真太阳时 ${`${n.birth}`.slice(-8, -3)}`, `Solar time ${`${n.birth}`.slice(-8, -3)}`), SOFT] : null,
		].filter(Boolean) : [],
		br: [transit ? [L(`流年 ${day(transitParams)}`, `Now ${day(transitParams)}`), BLUE] : null, [L('红：逆行', 'Red: retrograde'), RED], rules ? [L('＋ 实宫　－ 虚宫', '+ full, − empty house'), SOFT] : null].filter(Boolean),
	};
}
// 四角的字按画布宽定大小(不跟着盘的裁法走)
function corners(g, half, data){
	const k = half / 565, all = cornersOf(data);
	Object.keys(all).forEach((c)=>{
		const top = c[0] === 't', left = c[1] === 'l';
		let y = 0;
		all[c].filter(([t])=>t).forEach(([text, color, size = L(17, 15.5)])=>{
			y += size * 0.62;
			write(g, text, (left ? -1 : 1) * (half - 12 * k), (top ? -1 : 1) * (half - (8 + y) * k), { size: size * k, weight: size > 20 ? 700 : 500, color, align: left ? 'left' : 'right' });
			y += size * 0.78;
		});
	});
}

// ---------- 整张 ----------
function stage(){
	const host = document.createElement('div');
	host.className = SCRIPT_KEEP_CLASS;       // 字怎么写由这里定,整站译字那一层别动它(画布那一层自己会换繁体)
	host.setAttribute('aria-hidden', 'true');
	host.style.cssText = `position:fixed;left:-20000px;top:0;width:${PAGE}px;height:${PAGE}px;visibility:hidden;pointer-events:none;contain:strict`;
	Object.keys(VARS).forEach((k)=>host.style.setProperty(k, VARS[k]));
	document.body.appendChild(host);
	return host;
}

/** data = castGuolao 的结果。画到 canvas 上,返回 { bodies, ring } */
export async function paintBoard({ canvas, data, pace, signal }){
	const { natal, transit, fields, transitParams, houses, rules } = data, S = canvas.width, g = canvas.getContext('2d'), host = stage(), zh = getLang() === 'zh';
	const { pos, half } = ringsOf({ transit, rules }), k = S / (half * 2), ticks = [], bodies = {};
	const chart = { ...natal.chart, params: natal.params };
	const props = {
		rings: pos, half, ticks, fields, chart, rootValue: natal, value: natal.chart, transitValue: transit || {}, transitChart: transit ? { ...transit.chart, params: transit.params } : null, transitParams: transit ? transitParams : null,
		electionData: houses, election: { hsys: 'P' }, moiraRules: rules, showMoiraTransitGods: Boolean(transit), showAgeRing: true, showDignity: true, limitChildBase: 9, limitYearBoundary: 'gregorian',
	};
	const rest = async ()=>{ await pace.turn(); stillOn(signal); };
	const own = (f)=>{ g.save(); g.translate(S / 2, S / 2); g.scale(k, k); try{ f(); }finally{ g.restore(); } };
	try{
		for(const layer of Object.keys(LAYERS)){
			ReactDOM.render(<Board key={layer} layer={layer} {...props} />, host);
			await rest();        // eslint-disable-line no-await-in-loop
			const { halo, watch } = dress(host.firstChild, layer, { half, pos });
			await rest();        // eslint-disable-line no-await-in-loop
			if(layer === 'degrees'){ own(()=>ticksOn(g, ticks)); }
			// 汉字、符号、数字按笔画正中摆;西文的词照字框摆(有的字母带尾巴,按笔画摆一圈就高高低低)
			const done = await paintPaced(g, host, S / PAGE, { font: faceOf, watch, halo: (el)=>halo.get(el) || 0, centre: (el, cs)=>/ywastro/.test(cs.fontFamily) || !/[a-z]{2}/i.test(el.textContent) }, { pace, signal });       // eslint-disable-line no-await-in-loop
			if(done.unknown.length){ console.error('[沉浸] 七政盘上有不会画的东西', layer, done.unknown); }
			Object.keys(done.placed).forEach((id)=>{ const p = done.placed[id]; bodies[id] = { u: p.x / S, v: p.y / S, size: p.px / S, angle: p.angle, text: p.text, font: p.font, weight: p.weight, color: p.color }; });
			await rest();        // eslint-disable-line no-await-in-loop
		}
		setActiveLayout('full', pos);
		const ems = new Map(), wide = (t)=>{ if(!ems.has(t)){ g.font = `600 100px ${WORDS}`; ems.set(t, g.measureText(t).width / 100 || guess(t)); } return ems.get(t); };
		const bands = rules ? [['birth', r(GODS_OUT - 1), r(GODS_OUT), GREEN]].concat(transit ? [['transit', r(GODS_IN - 1), r(GODS_IN), BLUE]] : []) : [];
		for(const [kind, inner, outer, color] of bands){
			for(let i = 0; i < 12; i += 3){
				// 摆三格画三格:英文头一回要量一百来条拼音的宽,攒在一起就是一大段
				own(()=>TWELVE_SIGNS.slice(i, i + 3).forEach((zi, j)=>layGods(godsOf(rules, zi, kind), sectorTheta(i + j), inner, outer, { zh, min: MIN * half * 2, wide }).forEach((o)=>write(g, o.text, o.x, o.y, { size: o.size, color: o.long ? GOLD : color, turn: o.turn, align: o.align, squash: o.squash }))));
				await rest();    // eslint-disable-line no-await-in-loop
			}
		}
		own(()=>{ centre(g, chart, fields); corners(g, half, data); });
		return { bodies, ring: { u: 0.5, v: 0.5, r: pos[11] * R / (half * 2) } };
	}finally{
		ReactDOM.unmountComponentAtNode(host);
		host.remove();
	}
}
