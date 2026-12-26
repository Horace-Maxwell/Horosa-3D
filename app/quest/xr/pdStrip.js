// 主限法「推运」页上的时间带(纯数据,画由 xrPanel 的 track 行管):上一道顺推、下一道逆推,一次推运一个点,点越大越要紧;
// 红线是今天;在带子上拖 = 找那个岁数最近的一条。点的大小、颜色、刻度与「最近」的算法都照桌面版的时间轴。
// 全带只在换了表行 / 换了类 / 换了年限时排一次;同一处挤不下的只画要紧的那个(找的时候仍一条不少)。
import { L } from '../questI18n';
import { niceTickStep } from '../../components/astro3d/pdTimelineMath';
import { isConverseRow } from '../../components/astro3d/pdSphereMath';

export const STRIP_ID = 'pd:strip';
export const LANE_PX = 83;            // 一道多高:两道加年岁那一行,正好替下名单的两排(板高不变)
export const STRIP_PX = 1452;         // 0 到年限之间有多宽(面板内宽减两头)
export const TODAY = '#ff6b6b';
const DOT_K = 2.2;                    // 桌面版的半径(像素)放大到面板上
const TICK_GAP = 96;                  // 两个年岁至少隔这么远
const ROWS = [-9, 9, 27, -27];        // 一道里四行(离中线多远):先放中间两行,挤了再往下、往上
const LABEL_PX = 124;                 // 左上角写着「顺推 / 逆推」(英文 Converse 最宽):碰得到它的点只用下面两行
const NOW_PX = [8, 80];               // 今天那条红线右边写着「今 / Now」:从线往右这一段、离中线这么高以上让给它
const NOW_LOW = -15;
const TIGHT = 0.62;                   // 挨着的点可以压着一点边
const INK = [[239, 194, 97], [111, 196, 192]];      // 顺推金、逆推青(同桌面版 DIRECT_HEX / CONVERSE_HEX)

// 一次推运有多要紧:桌面版时间轴的点档分级(pdTimelineModel.js 的 dotSpecOf 没有导出,照抄;测试对着它的源码比)
export function dotSpecOf(row){
	const pid = `${(row && row.prom) || ''}`;
	if(/^[TACDS]_/.test(pid)){ return { r: 2.4, op: 0.42 }; }
	const base = pid.indexOf('_') >= 0 ? pid.split('_')[1] || pid : pid;
	if(base === 'Sun' || base === 'Moon'){ return { r: 5, op: 0.95 }; }
	if(base === 'Mercury' || base === 'Venus' || base === 'Mars'){ return { r: 4.2, op: 0.85 }; }
	if(base === 'Jupiter' || base === 'Saturn'){ return { r: 3.6, op: 0.8 }; }
	return { r: 3, op: 0.6 };
}
// 要紧的:日月与行星的合与冲(桌面版大小说明里的前两档)
export const isMajor = (row)=>dotSpecOf(row).r >= 3.6;

// 按年龄排好的 [{ idx, age }] 里离 age 最近的那条排第几(空表 −1)。与桌面版 nearestRowIndexByAge 挑的是同一条:一样近的取表里靠前的
export function nearestAt(order, age){
	const n = order ? order.length : 0;
	if(!n || !Number.isFinite(age)){ return -1; }
	let lo = 0, hi = n;
	while(lo < hi){ const m = (lo + hi) >> 1; if(order[m].age < age){ lo = m + 1; }else{ hi = m; } }
	if(lo === 0){ return 0; }
	let left = lo - 1;
	while(left > 0 && order[left - 1].age === order[left].age){ left -= 1; }
	if(lo === n){ return left; }
	const a = age - order[left].age, b = order[lo].age - age;
	return a < b || (a === b && order[left].idx < order[lo].idx) ? left : lo;
}

const colors = new Map();
const ink = (conv, op)=>{ const k = conv ? op + 1 : op; if(!colors.has(k)){ colors.set(k, `rgba(${INK[conv ? 1 : 0].join(', ')}, ${op})`); } return colors.get(k); };
const SIZES = [5, 4.2, 3.6, 3, 2.4];

// 排好的点:{ dots: [顺推, 逆推], at: 序号 → 它在哪, merged: 挤掉没画的条数 }。now = 今天那条线在第几个像素(不在带子上 = NaN)
export function placeDots(rows, order, years, now = NaN){
	const dots = [[], []], at = new Map(), taken = [0, 1].map(()=>ROWS.map(()=>new Uint8Array(STRIP_PX + 1)));
	const by = new Map(SIZES.map((r)=>[r, []]));
	const near = now < LABEL_PX;      // 今天就在左端(刚起的盘):两行字都让到红线右边,占得更长(见 xrPanel 的 drawTrack)
	const clear = near ? [now + 176, now + 142] : [LABEL_PX, LABEL_PX];
	let merged = 0;
	order.forEach((o)=>{ if(o.age >= 0 && o.age <= years){ const s = dotSpecOf(rows[o.idx]); by.get(s.r).push({ o, s }); } });
	SIZES.forEach((size)=>by.get(size).forEach(({ o, s })=>{
		const conv = isConverseRow(rows[o.idx]), lane = conv ? 1 : 0, x = Math.round(o.age / years * STRIP_PX), r = Math.round(s.r * DOT_K * 10) / 10;
		const reach = Math.ceil(r * TIGHT), from = Math.max(0, x - reach), to = Math.min(STRIP_PX, x + reach);
		const byNow = !near && !conv && x + r > now + NOW_PX[0] && x - r < now + NOW_PX[1], byName = near && x - r >= LABEL_PX && x - r < clear[lane];
		let row = -1;
		// 要紧的让不开「今」字时照样画(第二遍);小的就算挤掉了
		for(let n = 0; n < ROWS.length * ((byNow || byName) && s.r >= 3.6 ? 2 : 1) && row < 0; n += 1){
			const i = n % ROWS.length, first = n < ROWS.length;
			if((ROWS[i] < 0 && x - r < (first ? clear[lane] : LABEL_PX)) || (byNow && first && ROWS[i] - r < NOW_LOW)){ continue; }
			const t = taken[lane][i];
			let free = true;
			for(let k = from; k <= to; k += 1){ if(t[k]){ free = false; break; } }
			if(free){ row = i; t.fill(1, from, to + 1); }
		}
		const d = { t: Math.round(x / STRIP_PX * 1e5) / 1e5, r, color: ink(conv, s.op), dy: row >= 0 ? ROWS[row] : ROWS[1] };
		at.set(o.idx, { lane, d });
		if(row < 0){ merged += 1; }else{ dots[lane].push(d); }
	}));
	dots.forEach((list)=>list.reverse());      // 要紧的后画,压在上面
	return { dots, at, merged };
}

// 面板状态每秒要转成文字比几次:几百个点只交一个编号,不逐个写出来
const quiet = (lanes, mark)=>Object.defineProperty(lanes, 'toJSON', { value: ()=>mark, enumerable: false });

export function createPdStrip(){
	let base = null;       // { order, years, dots, at, merged, id }
	let shown = null;      // 加上亮着的那一两个点以后的:{ mark, lanes }
	let ticks = null;
	let seq = 0;
	return {
		get merged(){ return base ? base.merged : 0; },
		/** rows 表行,order 这一类按年龄排好的,years 年限,lit 亮着的(正看着的、正拖到的),value 竖线停在哪(0–1),today 今天几岁 */
		track({ rows, order, years, lit = [], value, today }){
			const now = today >= 0 && today <= years ? Math.round(today / years * STRIP_PX) : NaN;
			if(!base || base.order !== order || base.years !== years || !Object.is(base.now, now)){ seq += 1; base = { order, years, now, id: seq, ...placeDots(rows, order, years, now) }; }
			const names = [L('顺推', 'Direct'), L('逆推', 'Converse')], on = lit.filter((i)=>base.at.has(i)), mark = `${base.id}|${on.join()}|${names[0]}`;
			if(!shown || shown.mark !== mark){
				shown = { mark, lanes: quiet(names.map((label, i)=>({ label, dots: base.dots[i].concat(on.filter((k)=>base.at.get(k).lane === i).map((k)=>({ ...base.at.get(k).d, color: ink(!!i, 1), lit: true }))) })), mark) };
			}
			if(!ticks || ticks.years !== years){
				const step = niceTickStep(STRIP_PX / years, TICK_GAP), list = [];
				for(let a = 0; a <= years; a += step){ list.push({ t: a / years, label: `${a}` }); }
				ticks = { years, list };
			}
			const t = today / years;
			return { id: STRIP_ID, h: LANE_PX, lanes: shown.lanes, ticks: ticks.list, marks: t >= 0 && t <= 1 ? [{ t: Math.round(t * 1e4) / 1e4, color: TODAY, label: L('今', 'Now') }] : [], ...(Number.isFinite(value) ? { value: Math.max(0, Math.min(1, value)) } : {}) };
		},
	};
}
