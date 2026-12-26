// 平面盘 · 占星盘。排版全用桌面版的 AstroChartCircle(离屏画成 SVG:避让、相位线、宫头都照它),再逐节点画到画布上。
// 外圈用整圈十二宫带:天上那条黄道收下来正好是它。
// 桌面版的版面留白大、字按近看定的;这里圆心摆到正中、圈撑满画布,「分」、度、相位符号加大,线从字底下断开 —— 两米外也认得出。
// 单独一个异步分包:只由 import() 引进来,d3 与盘面那几个文件不进首屏。
import { select } from 'd3';
import AstroChartCircle from '../../../components/astro/AstroChartCircle';
import { splitDegree } from '../../../components/astro/AstroHelper';
import * as AstroConst from '../../../constants/AstroConst';
import * as AstroText from '../../../constants/AstroText';
import { readChartAnchors } from '../../../utils/chartBodyMarks';
import { SCRIPT_KEEP_CLASS } from '../../../utils/scriptMode';
import { chartPrefs } from '../../chartPrefs';
import { L, englishName, getLang } from '../../questI18n';
import { uiFont } from '../uiFont';
import { paintPaced, stillOn } from './domPaint';
import { told } from './told';

export const KEY = 'astro';
export const LABEL = ()=>L('占星盘', 'Western wheel');

export const PAGE = 680;          // 排版用多大的方块(像素):再小,星那一列(符号、度、座、分、逆行)就挤到宫位圈上
const EDGE = 5;                   // 圈外留白
const BAND = 30;                  // 桌面版各处画这张盘都用的带宽
const GLYPHS = 'ywastrochart';
const WORDS = uiFont('"Inter", "SF Pro Text", "Noto Sans CJK SC", "PingFang SC", -apple-system');
const faceOf = (family)=>(/ywastro/.test(family) ? `${GLYPHS}, ${WORDS}` : `${WORDS}`);
const FAINT = '#c4bcae';          // 「分」与逆行以外的小字:桌面版那支灰在深底上远看太暗
const idle = { turn: ()=>new Promise((r)=>{ setTimeout(r, 0); }) };

// 画盘会往星体、宫位对照表上写字段(poslon、objectMap……),3D 星盘和资料卡用的是同一份:给它一份副本
export const copyOf = (o)=>({
	...o, houseMap: undefined, objectMap: undefined, su28Map: undefined, starMap: undefined, suHouseMap: undefined,
	chart: { ...o.chart, objects: o.chart.objects.map((x)=>({ ...x, poslon: undefined })) },
	lots: Array.isArray(o.lots) ? o.lots.map((x)=>({ ...x, poslon: undefined })) : o.lots,
});
/** 显示哪些星、哪些选项:与 3D 星盘同一份设置 */
export const shownOf = ()=>{ const p = chartPrefs.get(); return { bodies: new Set(p.planets.concat(p.lots)), display: p.display }; };

let fonts = null;
// 符号字体没到就画,盘上全是字母:等它。取不到就报错,下回再试
function lettersReady(){
	if(!fonts){
		fonts = document.fonts.load(`30px ${GLYPHS}`).then((got)=>{ if(!got.length){ throw told('星盘符号的字体没取到', 'The chart symbols did not load'); } });
		fonts.catch(()=>{ fonts = null; });
	}
	return fonts;
}

let primed = false;
// 每种粗细头一回用,浏览器要去翻系统字体:一帧只翻一种
async function primeFonts(ctx, rest){
	if(primed){ return; }
	for(const face of [`400 30px ${GLYPHS}`, `400 17px ${WORDS}`, `500 13px ${WORDS}`, `600 16px ${WORDS}`]){ ctx.font = face; ctx.measureText('0'); await rest(); }        // eslint-disable-line no-await-in-loop
	primed = true;
}

let count = 0;
function stage(){
	const host = document.createElement('div'), svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
	// 放屏幕外、写死像素:沉浸时页面里的容器高度会变成 0。字不用整站译字那一层来换(画布那一层自己会换)
	host.className = SCRIPT_KEEP_CLASS;
	host.setAttribute('aria-hidden', 'true');
	host.style.cssText = `position:fixed;left:-20000px;top:0;width:${PAGE}px;height:${PAGE}px;visibility:hidden;pointer-events:none;contain:strict`;
	svg.id = `quest-flat-astro-${count += 1}`;
	svg.style.cssText = `display:block;width:${PAGE}px;height:${PAGE}px`;
	host.appendChild(svg);
	document.body.appendChild(host);
	return { host, svg };
}

// 桌面版一口气画完整张盘。这里让它照样走一遍,但大块(星体、宫位、相位)先只占好位置(层次不变),随后一块一块补上,中间可以让出一帧
const PARTS = ['desposeStars', 'desposeHouses', 'desposeAspects'];
function layOut(svg, chart, shown){
	const c = new AstroChartCircle({}), later = [];
	c.ChartMoveUp = 0; c.ChartMarginDelta = EDGE; c.TxtOffsetTop = 0;
	// 只画符号时字大一号,照原来的间距会叠;勾得太多、一圈排不下时匀开
	const spread = c.declusterPlanetPositions, glyphs = shown.display.includes(AstroConst.CHART_GLYPH_ONLY);
	c.declusterPlanetPositions = (list, on, gap)=>spread.call(c, list, on, Math.min(glyphs ? 10 : gap, 350 / Math.max(1, list.filter((x)=>on.has(x.id)).length)));
	c.fitChartRoot = (root, x, y, radius)=>({ root, radius });       // 英文界面下它会嫌盘小,整盘再缩一道
	PARTS.forEach((k)=>{ const own = c[k]; c[k] = (at, ...rest)=>{ const g = at.append('g'); later.push(()=>own.call(c, g, ...rest)); return g; }; });
	c.drawChart(svg.id, chart, BAND, shown.display, shown.bodies, null, AstroConst.CHART_STYLE_ORIGINAL);
	return { c, later };
}

// 桌面版把四轴的符号另往上抬四分之一个字(它照字框摆,那几个字形笔画偏低);这里本来就按笔画正中摆(domPaint 的 centre),再抬就高了:去掉
const LIFTED = /^(translate\([^)]*\) rotate\([^)]*\)) translate\(0, [^)]*\)$/;
const settle = (svg)=>svg.querySelectorAll('text').forEach((el)=>{ const m = LIFTED.exec(el.getAttribute('transform') || ''); if(m){ el.setAttribute('transform', m[1]); } });

const dress = (el, o)=>{ Object.keys(o).forEach((k)=>el.setAttribute(k, o[k])); };
const along = (el, dr)=>{ const m = /^translate\(([-\d.e]+),\s*([-\d.e]+)/.exec(el.getAttribute('transform') || ''), x = m ? Number(m[1]) : 0, y = m ? Number(m[2]) : 0, k = 1 - dr / (Math.hypot(x, y) || 1); return [x * k, y * k]; };      // 那个字的位置,往圆心挪 dr
const inward = (el, dr)=>{ const [x, y] = along(el, dr); el.setAttribute('transform', (el.getAttribute('transform') || '').replace(/^translate\([^)]*\)/, `translate(${x}, ${y})`)); };
// 加大。返回 { clear: Map(字 → 四周擦出多宽), lanes: 每颗星那一列底下要擦掉的一条 }:宫头线、四轴线穿过一列字时到它跟前就断,不在字缝里露出一截一截。
// 一列照桌面版的次序:0 符号、2 度、4 座、6 分、7 逆行或留驻(「只画符号」时 2 就是逆行)
const AROUND = 3.5, SNUG = 1.5, LINE = 2.6, LANE = 23;
function enlarge(svg, bodies){
	const clear = new Map(), lanes = new Set();
	Object.keys(bodies).forEach((id)=>{
		const t = Array.from(bodies[id].node.parentNode.children), full = t.length > 4, mark = t[full ? 7 : 2];
		t.forEach((el)=>clear.set(el, el === mark ? SNUG : AROUND));
		if(!full){ if(mark){ dress(mark, { 'font-size': 18 }); inward(mark, -24); } return; }
		dress(t[2], { 'font-size': 16.5, 'font-weight': 600 }); inward(t[2], -1);
		dress(t[4], { 'font-size': 19.5 }); inward(t[4], 1);
		dress(t[6], { 'font-size': 13, 'font-weight': 500, fill: FAINT });
		if(mark){ dress(mark, { 'font-size': mark.textContent === AstroText.AstroMsg.Retrograde ? 16 : 14, 'font-weight': 600 }); inward(mark, -1); }
		const lane = document.createElementNS(svg.namespaceURI, 'line'), [x1, y1] = along(t[0], -17), [x2, y2] = along(mark || t[6], mark ? 5 : 0);      // 从符号外缘到末一个字
		dress(lane, { x1, y1, x2, y2, 'stroke-width': LANE });
		bodies[id].node.closest('svg > g').appendChild(lane);        // 排在四轴线之后,才擦得到它
		lanes.add(lane);
	});
	svg.querySelectorAll('text').forEach((el)=>{
		if(clear.has(el)){ return; }
		const size = Number(el.getAttribute('font-size'));
		if(size === 10){ dress(el, { 'font-size': 14 }); clear.set(el, LINE); }        // 相位线正中的符号
		else if(size === 24){ dress(el, { 'font-size': 27 }); }                         // 外圈十二座
	});
	return { clear, lanes };
}

/** 把盘画到画布上。返回每颗星的符号落在哪(笔画正中)、黄道圈在哪 */
export async function draw({ chartObj, canvas, pace = idle, signal }){
	stillOn(signal);
	await lettersReady();
	stillOn(signal);
	const shown = shownOf(), S = canvas.width, { host, svg } = stage(), ctx = canvas.getContext('2d');
	const rest = async ()=>{ await pace.turn(); stillOn(signal); };
	try{
		await primeFonts(ctx, rest);
		const { c, later } = layOut(svg, copyOf(chartObj), shown);
		for(const part of later){ await rest(); part(); }                    // eslint-disable-line no-await-in-loop
		settle(svg);
		c.solidifyText(select(svg));
		await rest();
		const found = readChartAnchors(host), bodies = found ? found.bodies : {}, { clear, lanes } = enlarge(svg, bodies);
		const watch = new Map(Object.keys(bodies).map((id)=>[bodies[id].node, id]));
		await rest();
		ctx.save(); ctx.restore();        // 画布头一回用要现开十几兆:单占一帧,不跟头几笔挤在一起
		await rest();
		const done = await paintPaced(ctx, host, S / PAGE, { font: faceOf, watch, wipe: lanes, halo: (el)=>clear.get(el) || 0, centre: (el, cs)=>/ywastro/.test(cs.fontFamily) }, { pace, signal });
		if(done.unknown.length){ console.error('[沉浸] 占星盘上有不会画的东西', done.unknown); }
		const out = {};
		Object.keys(done.placed).forEach((id)=>{ const p = done.placed[id]; out[id] = { u: p.x / S, v: p.y / S, size: p.px / S, angle: p.angle, text: p.text, font: p.font, weight: p.weight, color: p.color }; });
		return { bodies: out, ring: { u: 0.5, v: 0.5, r: 0.5 - EDGE / PAGE }, data: { chartObj, shown: shown.bodies, outer: shown.display.includes(AstroConst.CHART_THREEPLANETASP), asps: aspectsShown() } };
	}finally{ host.remove(); }
}

// ---------- 预热 ----------
// 头一次画要把 d3、盘面代码、字体都热一遍,头显上十来分之一秒:空闲时拿一张编的盘先画一次(画在一块小画布上,扔掉)
const PLAIN = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'North Node', 'South Node', 'Pars Fortuna', 'Asc', 'MC'];
const at30 = (lon)=>({ lon, sign: AstroConst.LIST_SIGNS[Math.floor(lon / 30)], signlon: lon % 30 });
const rehearsal = ()=>({
	params: {}, lots: [],
	chart: {
		isDiurnal: true, houses: AstroConst.LIST_HOUSES.map((id, i)=>({ id, size: 30, ...at30((i * 30 + 10) % 360) })),
		objects: PLAIN.concat('Desc', 'IC').map((id, i)=>({ id, lonspeed: i % 3 ? 1 : -1, ...at30((i * 25.4 + 3) % 360) })),
	},
	aspects: { normalAsp: { Sun: { Exact: [], Separative: [], Applicative: [{ id: 'Moon', asp: 60, orb: 1 }, { id: 'Mars', asp: 120, orb: 1 }] } } },
});
let warmed = null;
/** 取字体、把画法热一遍。叫几次都只做一回;没做成下回再试 */
export function warm({ pace = idle, signal } = {}){
	if(!warmed){
		const canvas = document.createElement('canvas');
		canvas.width = 256; canvas.height = 256;
		warmed = draw({ chartObj: rehearsal(), canvas, pace, signal }).then(()=>true, (e)=>{ warmed = null; if(!e || e.name !== 'AbortError'){ console.error('[沉浸] 占星盘预热', e); } return false; });
	}
	return warmed;
}

// ---------- 指着一颗星:卡片上写什么 ----------
const EN = {
	'Dark Moon': 'Lilith', 'Purple Clouds': 'Purple Qi', Intp_Apog: 'Lunar Apogee', Intp_Perg: 'Lunar Perigee', MoonSun: 'Sun / Moon midpoint', SaturnMars: 'Mars / Saturn midpoint', JupiterVenus: 'Venus / Jupiter midpoint',
	[AstroConst.PARS_SONS]: 'Part of Children', [AstroConst.PARS_SONS_VALENS]: 'Part of Sons', [AstroConst.PARS_WEDDING_MALE]: 'Part of Marriage (men)', [AstroConst.PARS_WEDDING_FEMALE]: 'Part of Marriage (women)', [AstroConst.PARS_WEDDING_DOROTHEAN]: 'Part of Marriage',
};
export const nameOf = (id)=>(getLang() === 'zh' ? AstroText.AstroMsgCN[id] || AstroText.AstroTxtMsg[id] || id : EN[id] || englishName(id).replace(/^Pars /, 'Part of '));
const signOf = (sign)=>(getLang() === 'zh' ? AstroText.AstroMsgCN[sign] || sign : sign);
const ASPECT = { 0: ['合相', 'Conjunction'], 30: ['半六合', 'Semisextile'], 45: ['半刑', 'Semisquare'], 60: ['六合', 'Sextile'], 90: ['刑相', 'Square'], 120: ['拱相', 'Trine'], 135: ['倍半刑', 'Sesquiquadrate'], 150: ['梅花相', 'Quincunx'], 180: ['对冲', 'Opposition'] };
const DIGNITY = { ruler: 'Domicile', exalt: 'Exaltation', dayTrip: 'Day triplicity', nightTrip: 'Night triplicity', partTrip: 'Participating triplicity', term: 'Bounds', face: 'Face', exile: 'Detriment', fall: 'Fall' };
const isNum = (v)=>typeof v === 'number' && Number.isFinite(v);
// 度分照盘上那几个字的取法(舍去秒);正负另写
const degrees = (v)=>{ const d = splitDegree(Math.abs(v)); return `${d[0]}°${`${d[1]}`.padStart(2, '0')}′`; };
const signed = (v)=>{ const t = degrees(v); return /[1-9]/.test(t) ? `${v < 0 ? '−' : '+'}${t}` : t; };

// 勾着哪几种相位:与桌面版同一个存储键、同一种读法(placement.js 的 desposeAspects)
export function aspectsShown(){
	let v = null;
	try{ v = JSON.parse(localStorage.getItem(AstroConst.AspKey)); }catch(e){ v = null; }
	return new Set((Array.isArray(v) ? v : AstroConst.DEFAULT_ASPECTS).map((x)=>Number(`${x}`.replace('Asp', ''))));
}
const PHASE = { Exact: ['正相位', 'exact'], Applicative: ['入相', 'applying'], Separative: ['出相', 'separating'] };
/** 与盘上画出来的相位线是同一批:两颗都显示着、这种相位勾着、哪一边的容许度够都算 */
export function aspectsOf(id, { chartObj, shown, asps, outer }){
	const all = (chartObj.aspects && chartObj.aspects.normalAsp) || {}, got = new Map();
	const take = (from, to, mine)=>Object.keys(PHASE).forEach((phase)=>((all[from] && all[from][phase]) || []).forEach((x)=>{
		const other = mine ? x.id : from;
		if(x.id !== to && to){ return; }
		if(!shown.has(other) || !asps.has(Number(x.asp)) || got.has(`${other}|${x.asp}`)){ return; }
		if(!outer && AstroConst.THREE_PLANETS.has(id) && AstroConst.THREE_PLANETS.has(other)){ return; }
		got.set(`${other}|${x.asp}`, { id: other, asp: Number(x.asp), orb: x.orb, phase });
	}));
	take(id, null, true);
	Object.keys(all).forEach((k)=>{ if(k !== id){ take(k, id, false); } });
	return Array.from(got.values()).sort((a, b)=>a.orb - b.orb);
}

/** 只写引擎算出来的;没有的那一行就不出 */
export function facts(id, data){
	const { chartObj } = data, o = (chartObj.chart.objects || []).concat(chartObj.lots || []).find((x)=>x.id === id);
	if(!o){ return { title: nameOf(id), sub: '', rows: [] }; }
	const rows = [], add = (zh, en, value)=>{ if(value){ rows.push([L(zh, en), value]); } }, lot = o.type === 'Arabic Part';
	const house = Number(`${o.house || ''}`.replace('House', ''));
	add('宫位', 'House', house && L(`第 ${house} 宫`, `House ${house}`));
	// 四轴、福点一类推算点没有自己的快慢(引擎给 0 或不给)
	if(isNum(o.lonspeed) && o.lonspeed !== 0){
		const still = { S: L('留驻', 'stationary'), D: L('留后顺行', 'direct after station') }[o.stationState];
		add('每天走', 'Daily motion', `${Math.abs(o.lonspeed).toFixed(3)}° · ${still || (o.lonspeed < 0 ? L('逆行', 'retrograde') : L('顺行', 'direct'))}`);
	}
	// 希腊点的黄纬、赤纬引擎没算(一律填 0);恰在黄道上的点不写黄纬
	if(!lot && isNum(o.lat) && o.lat !== 0){ add('黄纬', 'Latitude', signed(o.lat)); }
	if(!lot && isNum(o.decl)){ add('赤纬', 'Declination', signed(o.decl) + (o.outOfBounds ? L(' · 出界', ' · out of bounds') : '')); }
	if(Array.isArray(o.selfDignity)){
		const has = o.selfDignity.map((k)=>(getLang() === 'zh' ? AstroText.AstroMsg[k] : DIGNITY[k]) || k);
		add('禀赋', 'Dignities', [has.length ? has.join(L('、', ', ')) : L('游走', 'Peregrine'), isNum(o.score) ? L(`${o.score} 分`, `score ${o.score}`) : null].filter(Boolean).join(' · ').replace('-', '−'));
	}
	aspectsOf(id, data).forEach((a)=>{
		const n = ASPECT[a.asp] || [`${a.asp}°`, `${a.asp}°`];
		rows.push([L(...n), [nameOf(a.id), L(`差 ${degrees(a.orb)}`, `orb ${degrees(a.orb)}`), L(...PHASE[a.phase])].join(' · ')]);
	});
	return { title: nameOf(id), sub: `${signOf(o.sign)} ${degrees(o.signlon)}`, rows };
}
