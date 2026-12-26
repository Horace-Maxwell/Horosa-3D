// 平面盘 · 印度盘(南印 / 北印 / 东印;岁差 Lahiri、整宫、D1)。
// 盘面数据由本机引擎的 /india/board 给(桌面版的印度盘内核,engine/py/india_board.py)。格子的几何、第几宫在哪一格照桌面版
// IndiaSouthChart / IndiaNorthChart / IndiaEastChart(单测逐格对);画法是这里自己的,直接画在画布上,不经离屏排版:
// 桌面版的字号按近看定,两米外认不出,中间那行说明也压在格子上。这里一格里有几颗星就把字撑到放得下的最大,行星名按界面语言写。
import * as AstroText from '../../../constants/AstroText';
import { matchLocalComputeRoute } from '../../../utils/localCompute';
import { L, getLang } from '../../questI18n';
import { uiFont } from '../uiFont';
import { BUDGET_MS, stillOn } from './domPaint';
import { told } from './told';

export const KEY = 'india';
export const LABEL = ()=>L('印度盘', 'Indian chart');
export const STYLES = [['south', '南印', 'South Indian'], ['north', '北印', 'North Indian'], ['east', '东印', 'East Indian']]
	.map(([id, zh, en])=>({ id, zh, en, label: ()=>L(zh, en) }));

const SIGNS = [
	['Aries', '白羊', 'Mesha'], ['Taurus', '金牛', 'Vrishabha'], ['Gemini', '双子', 'Mithuna'], ['Cancer', '巨蟹', 'Karka'], ['Leo', '狮子', 'Simha'], ['Virgo', '处女', 'Kanya'],
	['Libra', '天秤', 'Tula'], ['Scorpio', '天蝎', 'Vrischika'], ['Sagittarius', '射手', 'Dhanu'], ['Capricorn', '摩羯', 'Makara'], ['Aquarius', '水瓶', 'Kumbha'], ['Pisces', '双鱼', 'Mina'],
];
const signNo = (o)=>SIGNS.findIndex((s)=>s[0] === o.sign) + 1;

// 九曜与上升:盘上的写法(中、英)、全名(中、英)、梵名、颜色(深底上看得清)
export const POINTS = {
	Sun: ['日', 'Su', '太阳', 'Sun', 'Surya', '#ffd36e'],
	Moon: ['月', 'Mo', '月亮', 'Moon', 'Chandra', '#eef2f7'],
	Mars: ['火', 'Ma', '火星', 'Mars', 'Mangala', '#ff9478'],
	Mercury: ['水', 'Me', '水星', 'Mercury', 'Budha', '#9be3b4'],
	Jupiter: ['木', 'Ju', '木星', 'Jupiter', 'Guru', '#ffc48a'],
	Venus: ['金', 'Ve', '金星', 'Venus', 'Shukra', '#f7dcec'],
	Saturn: ['土', 'Sa', '土星', 'Saturn', 'Shani', '#a9c0f5'],
	'North Node': ['罗', 'Ra', '罗睺', 'Rahu', null, '#d3b8f0'],
	'South Node': ['计', 'Ke', '计都', 'Ketu', null, '#d9bfa3'],
	Asc: ['升', 'As', '上升', 'Ascendant', 'Lagna', '#f0c777'],
};
const GOLD = '#d9b36c', GRID = 'rgba(217, 179, 108, 0.78)', DIM = '#b9b1a2', RETRO = '#ff9db4';
const WORDS = uiFont('"Inter", "SF Pro Text", "Noto Sans CJK SC", "PingFang SC", -apple-system');
const GLYPHS = 'ywastrochart';
const idle = { turn: ()=>new Promise((r)=>{ setTimeout(r, 0); }) };

// ---------- 几何(单位 = 盘边的百分之一) ----------
const T = 100 / 3, U = 200 / 3;
// 北印:宫位钉死(第一宫在上方正中的菱形,逆时针数),星座跟着上升走。号 = 宫号、符 = 星座符号
const NORTH = {
	1: [[[50, 0], [75, 25], [50, 50], [25, 25]], [50, 5.5], [50, 41]],
	2: [[[0, 0], [50, 0], [25, 25]], [10, 4.4], [25, 20]],
	3: [[[0, 0], [25, 25], [0, 50]], [4.4, 11], [20, 25]],
	4: [[[0, 50], [25, 25], [50, 50], [25, 75]], [6.4, 50], [41, 50]],
	5: [[[0, 50], [25, 75], [0, 100]], [4.4, 89], [20, 75]],
	6: [[[0, 100], [25, 75], [50, 100]], [10, 95.6], [25, 80]],
	7: [[[50, 100], [25, 75], [50, 50], [75, 75]], [50, 94.5], [50, 59]],
	8: [[[50, 100], [75, 75], [100, 100]], [90, 95.6], [75, 80]],
	9: [[[100, 100], [75, 75], [100, 50]], [95.6, 89], [80, 75]],
	10: [[[100, 50], [75, 75], [50, 50], [75, 25]], [93.6, 50], [59, 50]],
	11: [[[100, 50], [75, 25], [100, 0]], [95.6, 11], [80, 25]],
	12: [[[100, 0], [75, 25], [50, 0]], [90, 4.4], [75, 20]],
};
// 东印:星座钉死(白羊在上方正中,逆时针数),宫号跟着上升走
const EAST = {
	1: [[[T, 0], [U, 0], [U, T], [T, T]], [50, 4.2], [50, 29]],
	2: [[[0, 0], [T, 0], [T, T]], [11, 4.2], [27.5, 22]],
	3: [[[0, 0], [T, T], [0, T]], [4.2, 11], [22, 28.5]],
	4: [[[0, T], [T, T], [T, U], [0, U]], [4.4, 50], [29, 50]],
	5: [[[0, U], [T, U], [0, 100]], [4.2, 89], [22, 71.5]],
	6: [[[T, U], [T, 100], [0, 100]], [11, 95.8], [27.5, 78]],
	7: [[[T, U], [U, U], [U, 100], [T, 100]], [50, 95.8], [50, 71]],
	8: [[[100, 100], [U, 100], [U, U]], [89, 95.8], [72.5, 78]],
	9: [[[100, U], [100, 100], [U, U]], [95.8, 89], [78, 71.5]],
	10: [[[U, T], [100, T], [100, U], [U, U]], [95.6, 50], [71, 50]],
	11: [[[100, 0], [100, T], [U, T]], [95.8, 11], [78, 28.5]],
	12: [[[U, 0], [100, 0], [U, T]], [89, 4.2], [72.5, 22]],
};
// 南印:星座钉死(双鱼在左上角,顺时针数)
const SOUTH = {};
[[12, 1, 2, 3], [11, 0, 0, 4], [10, 0, 0, 5], [9, 8, 7, 6]].forEach((row, r)=>row.forEach((s, c)=>{
	const x = c * 25, y = r * 25;
	if(s){ SOUTH[s] = [[[x, y], [x + 25, y], [x + 25, y + 25], [x, y + 25]], [x + 3.2, y + 3.4], [x + 21.4, y + 3.6]]; }
}));
const wrap12 = (n)=>((n - 1) % 12 + 12) % 12 + 1;
/** 十二格:星座(1 白羊…12 双鱼)、第几宫、四边、宫号与星座符号写在哪 */
export function cellsOf(style, ascSign){
	const table = { north: NORTH, east: EAST }[style] || SOUTH;
	return Object.keys(table).map((k)=>{
		const n = Number(k), sign = style === 'north' ? wrap12(ascSign + n - 1) : n;
		return { sign, house: wrap12(sign - ascSign + 1), poly: table[k][0], no: table[k][1], glyph: table[k][2] };
	});
}

// ---------- 数据 ----------
/** 引擎的入参:时刻、地点取自桌面版的 fields,其余一律用桌面版印度盘的缺省 */
export function boardParams(fields){
	const v = (k)=>(fields[k] ? fields[k].value : undefined);
	return {
		date: v('date').format('YYYY/MM/DD'), time: v('time').format('HH:mm:ss'), ad: v('ad'), zone: v('zone'), lat: v('lat'), lon: v('lon'), gpsLat: v('gpsLat'), gpsLon: v('gpsLon'),
		hsys: 0, indiaHsys: 0, indiaAyanamsa: 'lahiri', ayanamsa: 'lahiri', siderealMode: 'lahiri', zodiacal: 1, chartnum: 1,
	};
}
export function askBoard(params, { signal } = {}, route = matchLocalComputeRoute){
	return Promise.resolve().then(()=>{
		const handler = route('/india/board');
		if(!handler){ throw told('本机引擎没有印度盘', 'The local engine has no Indian chart'); }
		return handler(params, { signal });
	}).catch((e)=>{
		if(e && (e.name === 'AbortError' || e.told)){ throw e; }
		console.error('[沉浸] 印度盘', e);
		throw told('这一刻的印度盘没有算出来', 'The Indian chart did not compute');
	});
}
/** 引擎的回答 → 盘上用得着的:九曜与上升各在哪一座、第几宫、什么宿 */
export function readBoard(res){
	const seen = {}, more = res.grahas || {};
	res.chart.objects.forEach((o)=>{ if(POINTS[o.id] && signNo(o)){ seen[o.id] = { ...o, ...more[o.id], signNo: signNo(o), houseNo: Number(`${o.house}`.replace(/\D+/g, '')) || null }; } });
	if(!seen.Asc){ throw told('这一刻的印度盘没有上升点', 'This Indian chart has no ascendant'); }
	const sun = seen.Sun;
	Object.keys(seen).forEach((id)=>{ if(sun){ seen[id].fromSun = Math.abs((seen[id].lon - sun.lon + 540) % 360 - 180); } });
	return { points: seen, asc: seen.Asc.signNo, params: res.params || {} };
}
// 度分向下截,与桌面版的 splitDegree 同一口径:29°59.9′ 不写成 30°00′
export const dm = (deg)=>{ const m = Math.floor(Math.abs(deg) * 60 + 1e-7); return `${Math.floor(m / 60)}°${`${m % 60}`.padStart(2, '0')}′`; };

// ---------- 一格里的星怎么摆 ----------
// 凸多边形各边往里收 pad 以后,这一行(从 y0 到 y1)左右各到哪;碰上宫号与符号就让开,留宽的那一边
export function spanOf(cell, y0, y1){
	let lo = -Infinity, hi = Infinity;
	for(const [nx, ny, d] of cell.edges){
		for(const y of [y0, y1]){
			const need = d - ny * y;
			if(Math.abs(nx) < 1e-6){ if(need > 1e-6){ return null; } }
			else if(nx > 0){ lo = Math.max(lo, need / nx); }
			else{ hi = Math.min(hi, need / nx); }
		}
	}
	for(const b of cell.taken){
		if(b[1] < y1 && b[3] > y0 && b[0] < hi && b[2] > lo){ if(b[0] - lo > hi - b[2]){ hi = b[0]; } else { lo = b[2]; } }
	}
	return hi > lo ? [lo, hi] : null;
}
export function edgesOf(poly, pad){
	const n = poly.length, cx = poly.reduce((s, p)=>s + p[0], 0) / n, cy = poly.reduce((s, p)=>s + p[1], 0) / n;
	return poly.map((p, i)=>{
		const q = poly[(i + 1) % n], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
		let nx = (p[1] - q[1]) / len, ny = (q[0] - p[0]) / len;
		if(nx * cx + ny * cy < nx * p[0] + ny * p[1]){ nx = -nx; ny = -ny; }
		return [nx, ny, nx * p[0] + ny * p[1] + pad];
	});
}
const LINE = 1.24, GAP = 0.62;      // 行高、同一行两颗星之间(都按字号算)
// 几颗星分成 k 行:先试匀着分,放不下再从头塞满一行换一行
function rowsIn(widths, spans, gap){
	const n = widths.length, k = spans.length, wide = (a, b)=>widths.slice(a, b).reduce((s, w)=>s + w + gap, -gap);
	const even = [];
	for(let r = 0, at = 0; r < k; r += 1){ const m = Math.floor(n / k) + (r < n % k ? 1 : 0); even.push([at, at + m]); at += m; }
	if(even.every(([a, b], r)=>wide(a, b) <= spans[r][1] - spans[r][0])){ return even; }
	const full = [];
	for(let r = 0, at = 0; r < k; r += 1){
		let to = at;
		while(to < n && wide(at, to + 1) <= spans[r][1] - spans[r][0]){ to += 1; }
		if(to === at){ return null; }
		full.push([at, to]); at = to;
		if(at === n){ return r === k - 1 ? full : null; }
	}
	return null;
}
/** 放得下的最大字号与各行:widthAt(字号) → 每颗星连度数多宽;head = 格子顶上整条让出来多高(南印)。放不下 = null */
export function packCell(cell, count, widthAt, { from, to }){
	const ys = cell.poly.map((p)=>p[1]), top = Math.min(...ys) + (cell.head || 0), bottom = Math.max(...ys), mid = cell.poly.reduce((s, p)=>s + p[1], cell.head * 2 || 0) / cell.poly.length;
	for(let size = from; size >= to; size *= 0.96){
		const widths = widthAt(size), line = size * LINE;
		for(let k = count; k >= 1; k -= 1){
			const high = k * line, tries = Math.floor((bottom - top - high) / (size / 6));
			// 从格子正中起,一点点往上下两头挪
			for(let t = 0; t <= tries; t += 1){
				const y0 = mid - high / 2 + (t % 2 ? 1 : -1) * Math.ceil(t / 2) * (size / 6);
				if(y0 < top || y0 + high > bottom){ continue; }
				const spans = [];
				for(let r = 0; r < k; r += 1){ const s = spanOf(cell, y0 + r * line, y0 + (r + 1) * line); if(!s){ break; } spans.push(s); }
				const rows = spans.length === k ? rowsIn(widths, spans, size * GAP) : null;
				if(rows){ return { size, rows: rows.map((ab, r)=>({ ab, y: y0 + (r + 0.5) * line, span: spans[r] })), widths }; }
			}
		}
	}
	return null;
}

// ---------- 画 ----------
let fonts = null;
// 星座符号的字体没到就画,盘上全是字母:等它。取不到就写星座名
function lettersReady(){
	if(!fonts){
		fonts = document.fonts.load(`30px ${GLYPHS}`).then((got)=>got.length > 0, ()=>false);
		fonts.then((ok)=>{ if(!ok){ fonts = null; } });
	}
	return fonts;
}
const LEAST = 0.0125;                // 最小的字占画布宽几成(两米外还认得出)

/** 把盘画到画布上。返回每颗星的字落在哪(笔画正中);印度盘没有黄道圈,ring 恒为 null */
export async function draw({ fields, canvas, pace = idle, signal, style = 'south', ask = askBoard, clock = ()=>performance.now() }){
	stillOn(signal);
	const [res, symbols] = await Promise.all([ask(boardParams(fields), { signal }), lettersReady()]);
	stillOn(signal);
	return paint(readBoard(res), symbols, { canvas, pace, signal, style, clock });
}

async function paint(board, symbols, { canvas, pace, signal, style, clock }){
	const g = canvas.getContext('2d'), S = canvas.width, zh = getLang() === 'zh', family = `${WORDS}`, bodies = {};
	let since = clock();
	const rest = async ()=>{ if(clock() - since > BUDGET_MS){ await pace.turn(); stillOn(signal); since = clock(); } };       // 占满几毫秒才让一帧
	const face = (px, weight = 600, name = family)=>{ g.font = `${weight} ${px}px ${name}`; };
	// 盘在画布上的位置:北印中间是四个尖角,说明写在盘下
	const hollow = { south: 1 / 2, east: 1 / 3 }[style] || 0, foot = hollow ? 0 : S * 0.045, lift = hollow < 0.4 ? 0.17 : 0.13, side = S * 0.93 - foot, left = (S - side) / 2, up = (S - side - foot) / 2, k = side / 100;
	const at = (p)=>[left + p[0] * k, up + p[1] * k], least = S * LEAST;
	// 以笔画正中为准落字,返回那个正中
	const put = (text, x, y, color, how = 'center')=>{
		g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = color;
		const m = g.measureText(text), w = m.actualBoundingBoxRight + m.actualBoundingBoxLeft, h = m.actualBoundingBoxAscent - m.actualBoundingBoxDescent;
		const x0 = how === 'left' ? x : x - w / 2;
		g.fillText(text, x0 + m.actualBoundingBoxLeft, y + h / 2);
		return { x: x0 + w / 2, y, w };
	};
	const trace = (poly)=>{ g.beginPath(); poly.forEach((p, i)=>{ const q = at(p); if(i){ g.lineTo(q[0], q[1]); } else { g.moveTo(q[0], q[1]); } }); g.closePath(); };
	g.save();
	try{
		g.lineJoin = 'round';
		const cells = cellsOf(style, board.asc);

		// 底:上升那一格染一层金,其余一层极淡的暖色,把盘从背景里托出来
		cells.forEach((c)=>{
			trace(c.poly);
			g.fillStyle = 'rgba(255, 226, 170, 0.035)';
			if(c.house === 1){
				const xs = c.poly.map((p)=>p[0]), ys = c.poly.map((p)=>p[1]), a = at([Math.min(...xs), Math.min(...ys)]), b = at([Math.max(...xs), Math.max(...ys)]);
				g.fillStyle = g.createLinearGradient(a[0], a[1], b[0], b[1]);
				g.fillStyle.addColorStop(0, 'rgba(255, 196, 92, 0.30)'); g.fillStyle.addColorStop(1, 'rgba(255, 196, 92, 0.07)');
			}
			g.fill();
		});
		if(hollow){ hub(g, at([50, 50]), hollow * side, lift); }
		g.strokeStyle = GRID; g.lineWidth = S * 0.0014;
		cells.forEach((c)=>{ trace(c.poly); g.stroke(); });
		// 外框两道:外粗内细
		const rim = S * 0.0085;
		g.strokeStyle = GOLD; g.lineWidth = S * 0.0026; g.strokeRect(left, up, side, side);
		g.strokeStyle = 'rgba(217, 179, 108, 0.45)'; g.lineWidth = S * 0.001; g.strokeRect(left - rim, up - rim, side + rim * 2, side + rim * 2);
		await rest();

		for(let i = 0; i < cells.length; i += 1){
			const c = cells[i], list = Object.keys(board.points).map((id)=>board.points[id]).filter((o)=>o.signNo === c.sign).sort((a, b)=>a.signlon - b.signlon);
			cell(c, list);
			await rest();                    // eslint-disable-line no-await-in-loop
		}
		title();
	}finally{ g.restore(); }
	return { bodies, ring: null, data: { ...board, style } };

	function cell(c, list){
		const taken = [], no = at(c.no), sym = at(c.glyph), big = S * 0.032;
		const keep = (p, w, h)=>taken.push([p[0] - w / 2, p[1] - h / 2, p[0] + w / 2, p[1] + h / 2]);
		face(S * 0.0265, 700);
		const a = put(`${c.house}`, no[0], no[1], c.house === 1 ? '#ffe0a0' : GOLD);
		keep([a.x, a.y], a.w + S * 0.008, S * 0.032);
		if(symbols){ face(big, 400, GLYPHS); }else{ face(S * 0.019, 600); }
		const b = put(symbols ? AstroText.AstroMsg[SIGNS[c.sign - 1][0]] : L(SIGNS[c.sign - 1][1], SIGNS[c.sign - 1][0].slice(0, 3)), sym[0], sym[1], '#e8c98c');
		keep([b.x, b.y], b.w + S * 0.012, S * 0.038);
		if(!list.length){ return; }
		// 一颗星 = 名字 + 度 + 逆行。先按一百像素量一遍,字号变了按比例缩放;度数缩到头就不再缩
		const words = list.map((o)=>({ o, name: POINTS[o.id][zh ? 0 : 1], deg: `${Math.floor(o.signlon + 1e-9)}°`, back: Number(o.lonspeed) < 0 ? L('逆', 'R') : '' }));
		const measure = (text, weight)=>{ face(100, weight); return g.measureText(text).width / 100; };
		words.forEach((w)=>{ w.wide = [measure(w.name, 700), measure(w.deg, 600), w.back ? measure(w.back, 700) : 0]; });
		const small = (size)=>Math.max(size * 0.58, least), tiny = (size)=>Math.max(size * (zh ? 0.46 : 0.5), least);
		const widthOf = (w, size)=>w.wide[0] * size + size * 0.12 + w.wide[1] * small(size) + (w.back ? size * 0.1 + w.wide[2] * tiny(size) : 0);
		const box = { poly: c.poly.map(at), edges: edgesOf(c.poly.map(at), S * 0.01), taken, head: style === 'south' ? side * 0.054 : 0 };
		const got = packCell(box, words.length, (size)=>words.map((w)=>widthOf(w, size)), { from: S * 0.048, to: least });
		if(!got){ console.error('[沉浸] 印度盘这一格放不下', c.house, list.map((o)=>o.id)); return; }
		const { size, rows, widths } = got;
		// 各行放得进同一段宽度时排成列:名字对名字、度数对度数。菱形与三角格各行宽窄不同,排不成就各行居中
		const lo = Math.max(...rows.map((r)=>r.span[0])), hi = Math.min(...rows.map((r)=>r.span[1])), cols = [];
		rows.forEach((r)=>{ for(let i = r.ab[0]; i < r.ab[1]; i += 1){ const j = i - r.ab[0], c0 = cols[j] || { name: 0, rest: 0 }, name = words[i].wide[0] * size; cols[j] = { name: Math.max(c0.name, name), rest: Math.max(c0.rest, widths[i] - name) }; } });
		const all = cols.reduce((w, c0)=>w + c0.name + c0.rest + size * GAP, -size * GAP), lined = rows.length > 1 && all <= hi - lo;
		rows.forEach((r)=>{
			const run = widths.slice(r.ab[0], r.ab[1]).reduce((s, w)=>s + w + size * GAP, -size * GAP);
			let x = lined ? (lo + hi - all) / 2 : (r.span[0] + r.span[1] - run) / 2;
			for(let i = r.ab[0]; i < r.ab[1]; i += 1){
				const w = words[i], color = POINTS[w.o.id][5], col = cols[i - r.ab[0]], nameWide = lined ? col.name : w.wide[0] * size;
				face(size, 700);
				const p = put(w.name, x, r.y, color, 'left');
				bodies[w.o.id] = { u: p.x / S, v: p.y / S, size: size / S, angle: 0, text: w.name, font: family, weight: '700', color };
				let to = x + nameWide + size * 0.12;
				// 英文:小一号的度数与名字坐在同一条线上;中文:对着字的正中
				const drop = zh ? 0 : (size - small(size)) * 0.36, dropR = zh ? 0 : (size - tiny(size)) * 0.36;
				face(small(size), 600); put(w.deg, to, r.y + drop, '#efe7d8', 'left');
				to += w.wide[1] * small(size) + size * 0.1;
				if(w.back){ face(tiny(size), 700); put(w.back, to, r.y + dropR, RETRO, 'left'); }
				x += (lined ? col.name + col.rest : widths[i]) + size * GAP;
			}
		});
	}

	// 是哪一刻、哪一种岁差与宫制。南印、东印写在正中,北印写在盘下一行
	function title(){
		const p = board.params, [day, clock] = `${p.birth || ''}`.split(' '), when = `${day || ''} ${(clock || '').slice(0, 5)}`.trim();
		const ayan = Number.isFinite(p.ayanamsaValue) ? ` ${dm(p.ayanamsaValue)}` : '', mid = at([50, 50]);
		if(!hollow){
			const r = side * 0.03;
			g.beginPath(); g.moveTo(mid[0], mid[1] - r); g.lineTo(mid[0] + r, mid[1]); g.lineTo(mid[0], mid[1] + r); g.lineTo(mid[0] - r, mid[1]); g.closePath();
			g.fillStyle = '#d9b36c'; g.fill();
			face(S * 0.0195, 700); put('D1', mid[0], mid[1], '#14100a');
			face(S * 0.0165, 500); put([when, `Lahiri${ayan}`, L('整宫制', 'Whole-sign houses')].filter(Boolean).join('  ·  '), S / 2, up + side + S * 0.036, DIM);
			return;
		}
		const h = side * hollow, z = hollow < 0.4 ? 0.78 : 1;
		const rows = [[LABEL(), 0.034, 700, '#f0d59c', 0.15], [when, 0.0215, 600, '#efe7d8', 0.235], [L(`岁差 Lahiri${ayan}`, `Lahiri${ayan}`), 0.0185, 500, DIM, 0.3], [L('整宫制', 'Whole-sign houses'), 0.0185, 500, DIM, 0.36]];
		face(S * 0.05 * z, 700); put('D1', mid[0], mid[1] - h * lift, '#f6dfae');
		rows.forEach(([text, px, weight, color, dy])=>{ face(S * px * z, weight); put(text, mid[0], mid[1] + h * dy, color); });
	}
}

// ---------- 预热 ----------
// 头一回画要把字体与画法都热一遍,头显上几十毫秒:空闲时拿一张编的盘在小画布上先画一次,扔掉
const rehearsal = ()=>({ chart: { objects: Object.keys(POINTS).map((id, i)=>({ id, lon: i * 33, sign: SIGNS[Math.floor(i * 1.1) % 12][0], signlon: (i * 33) % 30, lonspeed: i % 3 ? 1 : -1, house: `House${i + 1}` })) }, params: { birth: '2000-01-01 00:00:00', ayanamsaValue: 23.5 } });
let warmed = null;
/** 叫几次都只做一回;没做成下回再试 */
export function warm({ pace = idle, signal } = {}){
	if(!warmed){
		const canvas = document.createElement('canvas');
		canvas.width = 256; canvas.height = 256;
		warmed = lettersReady().then((symbols)=>{ stillOn(signal); return paint(readBoard(rehearsal()), symbols, { canvas, pace, signal, style: 'south', clock: ()=>performance.now() }); })
			.then(()=>true, (e)=>{ warmed = null; if(!e || e.name !== 'AbortError'){ console.error('[沉浸] 印度盘预热', e); } return false; });
	}
	return warmed;
}

// 正中那块空地的花纹:一朵十六瓣的莲花,淡淡的一层
function hub(g, [x, y], wide, lift){
	g.save();
	g.translate(x, y - wide * lift);
	g.lineWidth = wide * 0.0022;
	[[16, 0.225, 0.16, 0.20], [8, 0.17, 0.115, 0.34]].forEach(([n, far, near, alpha])=>{
		g.strokeStyle = `rgba(217, 179, 108, ${alpha})`;
		for(let i = 0; i < n; i += 1){
			const half = Math.PI / n;
			g.save();
			g.rotate(i * half * 2);
			g.beginPath();
			g.moveTo(-Math.sin(half) * wide * near, -Math.cos(half) * wide * near);
			g.quadraticCurveTo(-Math.sin(half) * wide * far * 0.98, -Math.cos(half) * wide * far * 0.93, 0, -wide * far);
			g.quadraticCurveTo(Math.sin(half) * wide * far * 0.98, -Math.cos(half) * wide * far * 0.93, Math.sin(half) * wide * near, -Math.cos(half) * wide * near);
			g.stroke();
			g.restore();
		}
	});
	g.strokeStyle = 'rgba(217, 179, 108, 0.5)';
	[0.112, 0.104].forEach((r)=>{ g.beginPath(); g.arc(0, 0, wide * r, 0, Math.PI * 2); g.stroke(); });
	g.restore();
}

// ---------- 指着一颗星:卡片上写什么 ----------
const LORDS = { Rahu: 'North Node', Ketu: 'South Node' };
const nameOf = (id)=>(POINTS[id] ? L(POINTS[id][2], POINTS[id][3]) : id);
const MOTION = { Retrograde: ['逆行', 'Retrograde'], Direct: ['顺行', 'Direct'], Stationary: ['留', 'Stationary'] };
export function facts(id, data){
	const o = data && data.points[id], p = POINTS[id];
	if(!o){ return null; }
	const [en, zh, rashi] = SIGNS[o.signNo - 1], nak = o.nakshatra, rows = [];
	rows.push([L('星座', 'Sign'), L(`${zh} ${rashi} ${dm(o.signlon)}`, `${rashi} (${en}) ${dm(o.signlon)}`)]);
	if(o.houseNo){ rows.push([L('宫', 'House'), L(`第 ${o.houseNo} 宫`, `${o.houseNo}`)]); }
	if(nak){
		rows.push([L('宿', 'Nakshatra'), L(`${nak.label}宿 ${nak.name} 第 ${nak.pada} 足`, `${nak.name}, pada ${nak.pada}`)]);
		rows.push([L('宿主', 'Nakshatra lord'), nameOf(LORDS[nak.lord] || nak.lord)]);
	}
	if(id !== 'Asc' && MOTION[o.movedir]){ rows.push([L('行向', 'Motion'), L(MOTION[o.movedir][0], MOTION[o.movedir][1])]); }
	if(o.combust){ rows.push([L('燃烧', 'Combust'), L(`距太阳 ${dm(o.fromSun)}`, `${dm(o.fromSun)} from the Sun`)]); }
	return { title: nameOf(id), sub: p[4] || (id === 'North Node' ? L('Rahu · 北交点', 'North lunar node') : L('Ketu · 南交点', 'South lunar node')), rows };
}
