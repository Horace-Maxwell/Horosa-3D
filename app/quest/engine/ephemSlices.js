// 天文馆的星历:很长的一段分成几截向引擎要,再首尾相接。引擎只有一个线程,一口气取 1401 点在头显上要占住它一秒多,
// 这时起盘、宫头都得等;分成几截,别的请求就能插在两截之间。
//
// 接起来与一口气取的逐字节相同(engine/verify/slices.mjs 拿引擎包实跑),靠的是只切「切得准」的那种:
//   · 取样时刻 = 起点 + k × 步长。儒略日在 2²¹–2²² 之间时双精度的最小一格是 2⁻³¹ 天,步长是它的整数倍,加法就不带舍入,从哪截起算都一样;
//   · 引擎另给一串五天一格的节点(岁差章动、恒星时、星等):总长是五天的整数倍时节点恰好隔五天,切口落在节点上;
//   · 切口处两截都有的那一点只留后一截的。一行的字节数是三的倍数时 base64 可以直接按字符截、按字符接,不用解开;
//     单个数一行的那三样(恒星时、时差、黄赤交角)要三行一凑,所以每截是十五天的整数倍。
// 切不准的、不够长的,照旧一口气取。小行星星历有起讫年代:一截的头一行缺了哪颗,一口气取时缺法不同,也改回一口气取。
export const SLICE_OVER = 700;     // 多于这么多点才切(400 点在头显上约两三百毫秒)
export const SLICE_POINTS = 360;

const NODE_DAYS = 5;
const ROW = { pos: 960, rot: 96, mag: 160 };                 // 一行多少个 base64 字符:15×6、9、15 个双精度数
const SINGLE = ['gst', 'dt', 'eps'];                          // 三行 32 个字符
const BODY = 64;                                             // pos 一行里一颗星占的字符
const NO_BODY = 'AAAAAAAA+H8AAAAAAAD4fwAAAAAAAPh/'.repeat(2);   // 六个 NaN

/** 切成几截各自的请求;不切 = null */
export function ephemSlices({ from, to, step } = {}){
	if(![from, to, step].every((x)=>typeof x === 'number' && Number.isFinite(x)) || !(step > 0) || to <= from){ return null; }
	const n = Math.ceil((to - from) / step - 1e-9) + 1;       // 与 sky_ephemeris.ephem_block 同式
	const span = (n - 1) * step, unit = 3 * NODE_DAYS;
	if(n <= SLICE_OVER || from < 2 ** 21 || from + span >= 2 ** 22 || !Number.isInteger(step * 2 ** 31)){ return null; }
	if(!Number.isInteger(span / NODE_DAYS)){ return null; }
	const part = Math.round(SLICE_POINTS * step / unit) * unit;
	if(!(part > 0) || !Number.isInteger(part / step)){ return null; }
	const cuts = [];
	for(let at = 0; at < span; at += part){ cuts.push(at); }
	if(cuts.length > 1 && span - cuts[cuts.length - 1] < part / 2){ cuts.pop(); }     // 尾巴太短的并进前一截
	return cuts.map((at, i)=>({ from: from + at, to: from + (i + 1 < cuts.length ? cuts[i + 1] : span), step }));
}

/** 各截的回包 → 一整段的;接不得 = null(调用方改回一口气取) */
export function joinEphem(parts){
	const first = parts[0];
	for(let k = 0; k < parts.length; k += 1){
		const { pos, order, nodes, n } = parts[k];
		if(!nodes || order.length !== 15 || pos.length !== n * ROW.pos || nodes.step !== NODE_DAYS){ return null; }
		if(k + 1 < parts.length && (nodes.n - 1) % 3){ return null; }
		for(let j = 0; j < 15; j += 1){
			if(pos.substr(j * BODY, BODY) === NO_BODY || pos.substr((n - 1) * ROW.pos + j * BODY, BODY) === NO_BODY){ return null; }
		}
	}
	const chain = (pick, chars)=>parts.map((p, k)=>(k + 1 < parts.length ? pick(p).slice(0, chars(p)) : pick(p))).join('');
	const nodes = {
		...first.nodes,
		n: parts.reduce((a, p)=>a + p.nodes.n - 1, 1),
		rot: chain((p)=>p.nodes.rot, (p)=>(p.nodes.n - 1) * ROW.rot),
		mag: chain((p)=>p.nodes.mag, (p)=>(p.nodes.n - 1) * ROW.mag),
	};
	SINGLE.forEach((key)=>{ nodes[key] = chain((p)=>p.nodes[key], (p)=>(p.nodes.n - 1) / 3 * 32); });
	return { ...first, n: parts.reduce((a, p)=>a + p.n - 1, 1), pos: chain((p)=>p.pos, (p)=>(p.n - 1) * ROW.pos), nodes };
}
