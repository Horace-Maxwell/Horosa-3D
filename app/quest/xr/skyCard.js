// 天文馆的全息资料卡:内容就是桌面版资料卡那一份(components/planetarium/sky/info.js 的 objectInfo),按卡片的版面重新排。
//   一面写不下的(全部坐标、别名编号、长长的物理数据)放到后面几面,「更多资料」翻过去;每一面的行数按 holo.js 的版面算,不会写出板外。
//   底下的单子都点得动:去它升起 / 最高 / 落下的那一刻、从它起量角度、翻面、看它所在的星座与星官、星座里的亮星。
// 交给 holo.js 的形状照旧,头一面多两样可有可无的:curve(见 curveOf)与 photo(深空天体的照片,底下写着是谁拍的、按什么许可)。
import { L, getLang } from '../questI18n';
import { objectInfo } from '../../components/planetarium/sky/info';
import { mansionStarts } from '../../components/planetarium/sky/astro';
import { dms } from '../../components/planetarium/sky/text';
import { SKY_BASE } from '../../components/planetarium/sky/catalog';
import { cuspsOf } from './sky/liveCusps';
import { CARD_H, CARD_W, layoutCard } from './holo';
import { asterismName, planetariumName, speech, targetOf } from './skyTargets';
import { deepFact, deepOf } from './tonight';
import { bodyLabel, cardKind, cardLabel, cardValue, hasChinese } from './skyWords';
import { textWidth } from './xrPanel';

const TITLE_W = 540;           // 卡片标题排得下多宽(右边是锁定与关闭);更长的在副题里把全名写全
const LEAST_ROWS = 4;
const PAGER = 104;             // 排满了的卡片上,单子会先为自己的翻页键留这么高;不留给它,几颗按钮就要翻页才看得全
const CREDIT_W = CARD_W - 44 * 2 - 32;      // 照片角上那行署名写得下多宽(见 holo.js 的 drawPhoto)
const STEP = 288;              // 曲线上「现在」一天分多少格:五分钟才挪一格,卡片不为它时时重画

// 同一个条目名在哪一组里:单看「类型」「周期」不知道说的是什么
const IN_GROUP = {
	变星: { 类型: ['变星类型', 'Variable type'], 周期: ['变光周期', 'Light cycle'] },
	双星: { 测量年份: ['双星测于', 'Pair measured in'], 位置角: ['伴星方位', 'Position angle'] },
};
const find = (rows, label)=>{ const r = rows.find((x)=>x[0] === label); return r ? r[1] : null; };
const plain = (rows)=>rows.map(([label, value])=>[cardLabel(label), cardValue(value)]);

export function nowText(at){
	const dir = cardValue(find(at.rows, '方位')), deg = dms(Math.abs(at.alt), { seconds: false });
	return at.alt >= 0 ? L(`方位 ${dir} · 高 ${deg}`, `${dir} · ${deg} up`) : L(`方位 ${dir} · 地平线下 ${deg}`, `${dir} · ${deg} below the horizon`);
}

// 一组条目 → 卡片的行:星座度数与宫位、速度与行向、距离与光走多久各并成一行
function groupRows(g){
	if(g.title === '星盘位置'){
		const sign = find(g.rows, '星座度数'), house = find(g.rows, '落宫'), speed = find(g.rows, '黄经速度'), turn = find(g.rows, '行向');
		const own = find(g.rows, '距星'), mansion = find(g.rows, '入宿');
		return [
			[cardLabel(g.title), [cardValue(sign), house ? L(house, `house ${cardValue(house)}`) : ''].filter(Boolean).join(' · ')],
			...(mansion ? [[cardLabel('入宿'), cardValue(mansion)]] : []),
			...(own ? [[cardLabel('距星'), cardValue(own)]] : []),
			...(speed ? [[cardLabel('黄经速度'), [cardValue(speed), turn ? cardValue(turn) : ''].filter(Boolean).join(' · ')]] : []),
		];
	}
	const light = find(g.rows, '光到地球要');
	return g.rows.filter((r)=>r[0] !== '光到地球要').map(([label, value])=>{
		const own = IN_GROUP[g.title] && IN_GROUP[g.title][label];
		const text = cardValue(value);
		return [own ? L(own[0], own[1]) : cardLabel(label), label === '距离' && light ? L(`${text},光走 ${light}`, `${text}, light takes ${cardValue(light)}`) : text];
	});
}

// 这一趟没有升落。日月行星自己在走,只能说今天;星不动,说的是在这个地方
const riseText = (state, moving)=>{
	if(state === 'up'){ return moving ? L('今天整天都在地平线上', 'Above the horizon all day') : L('一直在地平线上,不落', 'Always above the horizon'); }
	return moving ? L('今天整天都在地平线下', 'Below the horizon all day') : L('在这里看,它不会升起', 'Never rises here');
};

// 高度曲线(可有可无的一项):从当地正午到次日正午。alt / sun = 每二十分钟一点的高度(整度;地平线下为负),now = 此刻在哪(0–1),
// top = 最高处 { x, alt },marks = 底下写的钟点 [{ x, text }]
export function curveOf(c, jd, clockText){
	if(!c){ return null; }
	const n = c.alt.length - 1, high = c.alt.reduce((m, a, i)=>(a > c.alt[m] ? i : m), 0);
	return {
		title: L('这一昼夜的高度', 'Altitude, noon to noon'), alt: c.alt, sun: c.sun, now: Math.round(Math.max(0, Math.min(1, jd - c.from)) * STEP) / STEP,
		drag: true,      // 捏住左右拖 = 拨到那一刻(见 planetariumInspect 的 slide)
		top: { x: high / n, alt: c.alt[high] }, marks: [0.25, 0.5, 0.75].map((x)=>({ x, text: clockText(c.from + x) })),
	};
}

// 升、最高、落:文字带上昨天 / 明天
function whenText(kind, t, day, clockText, top){
	const at = clockText(t), d = day(t);
	const deg = top === null ? '' : ` · ${Math.round(top)}°`;
	const zh = { rise: '升起', top: '最高', set: '落下' }[kind], en = { rise: ['Rose', 'Rises', 'Rises'], top: ['Peaked', 'Highest', 'Peaks'], set: ['Set', 'Sets', 'Sets'] }[kind];
	return L(`${['昨天 ', '', '明天 '][d + 1]}${at} ${zh}${deg}`, `${en[d + 1]} ${at}${[' yesterday', '', ' tomorrow'][d + 1]}${deg}`);
}
const KIND = { rise: 'rise', top: 'transit', set: 'set' };

// 每一面放哪几行:按画卡片的那份版面量,量的时候把单子、曲线、「放回天上」与页脚都算上
function split(card, rows){
	const probe = { ...card, held: true, footer: 'x' };
	const spare = CARD_H - layoutCard({ ...probe, rows: [] }).height - (card.photo ? PAGER : 0);
	const tall = layoutCard({ rows }).rows.map((r)=>r.h);
	const pages = [];
	let used = Infinity;
	rows.forEach((r, i)=>{
		if(used + tall[i] > spare && !(pages.length && pages[pages.length - 1].length < (card.photo ? 1 : LEAST_ROWS))){ pages.push([]); used = 0; }
		pages[pages.length - 1].push(r);
		used += tall[i];
	});
	return pages.length ? pages : [[]];
}

//   sky = 天空;night = 见 skyNight.js;page() = 页面那边;clock = planetariumClock(sky).clock
export function createCards(sky, { night, page, clock }){
	let starts = { jd: null, list: null };
	let brightest = { id: null, list: null };        // 一个星座里最亮的几颗要扫八千多颗:一次一个地记着
	const catalog = ()=>sky.engine.catalog || sky.catalog;
	const hm = (jd)=>clock.text(jd, 'HH:mm');

	const starList = (stars)=>stars.map((s)=>{
		const t = targetOf({ kind: 'star', star: s }), name = planetariumName(t), code = s.info && s.info.bayer.length ? s.info.bayer[0] : `HIP ${s.hip}`;
		return { id: `star:${s.hip}`, text: [name, code !== name ? code : '', s.mag.toFixed(1)].filter(Boolean).join(' · ') };
	});
	// 页面在沉浸里播着时十秒才更新一次宫头:有公式的当场按这一刻算
	const cuspsNow = (scn)=>{ const p = page(); return p.houses ? cuspsOf(p.hsys === undefined ? -1 : Number(p.hsys), scn.lst, scn.observer.lat, scn.eps) || p.houses : null; };
	const facts = (h)=>{
		const scn = sky.scn, c = catalog();
		// 二十八宿的距星一百年才挪半度多:隔一天算一次
		if(!starts.list || Math.abs(starts.jd - scn.jd) > 1){ starts = { jd: scn.jd, list: mansionStarts(c, scn) }; }
		const area = h.kind === 'constellation';
		const cat = area && brightest.id === h.id ? Object.assign(Object.create(c), { brightestIn: ()=>brightest.list }) : c;
		const info = objectInfo(h, scn, cat, speech(), { cusps: cuspsNow(scn), starts: starts.list }, (t)=>clock.text(t, 'YYYY-MM-DD'));
		if(area && info && info.stars.length){ brightest = { id: h.id, list: info.stars }; }
		return info;
	};
	const dayOf = (jd)=>{ const noon = (x)=>Math.floor(x + (sky.engine.zoneDays || 0) + 0.5); const today = noon(jd); return (t)=>Math.max(-1, Math.min(1, noon(t) - today)); };

	return {
		// 能跳去的那一刻(rise / top / set);还没算出来、这一趟没有 = null
		when(h, kind){ const p = night.pass(h, sky.scn.jd); return p ? p[KIND[kind]] : null; },
		//   face = 看第几面;measure = { on: 正等第二处, row: [标签, 值] | null }
		detail(t, { face = 0, measure = { on: false, row: null } } = {}){
			const h = t.target, scn = sky.scn, c = catalog(), info = scn ? facts(h) : null;
			// 彗星的轨道数据只管一段年代:拨出去了,拿在手上的那颗就这么写(在天上的由 skyRig 的 stepLost 收掉)
			if(!info){ return scn && h.kind === 'body' ? { kicker: L('天文馆', 'Planetarium'), title: bodyLabel(h.id), rows: [[L('此刻', 'Now'), L('这个日期没有它的轨道数据,换个日期再看', 'No orbit data for this date. Try another date.')]] } : null; }
			const zh = getLang() === 'zh', spot = h.kind === 'point' && !h.spot;
			const title = planetariumName(t, c), con = info.constellation ? planetariumName({ kind: 'constellation', id: info.constellation }, c) : '';
			const names = info.names.filter((x)=>x !== title && (zh || !hasChinese(x)));
			// 快放时日月行星走在它们自己的钟上,高低方位、几点升落说的不是哪个真的一刻:停下来才写
			const gliding = h.kind === 'body' && !!sky.leaping && sky.leaping();
			const pass = gliding || (h.kind === 'point' && !h.spot) ? null : night.pass(h, scn.jd), curve = curveOf(spot || gliding ? null : night.curve(h), scn.jd, hm);
			const known = h.kind === 'dso' ? deepOf(`deep:${h.o.ids[0]}`) : (h.spot ? deepOf(`deep:${h.spot}`) : null);

			const rows = [[L('此刻', 'Now'), gliding ? L('快放中,停下来再看高度和方位', 'Fast playback: pause for height and direction') : nowText(info.at)]];
			if(measure.row){ rows.push(measure.row); }
			if(pass && pass.state){ rows.push([L('升落', 'Rise and set'), riseText(pass.state, h.kind === 'body')]); }
			if(known){ rows.push([L('说明', 'About'), deepFact(known)]); }
			info.groups.forEach((g)=>rows.push(...groupRows(g)));
			if(info.belongs){ rows.push([L('天区', 'Part of the sky'), cardKind(info.belongs)]); }
			// 署名写在照片角上;长得写不下一行的,资料里再写全
			const credit = info.photo ? [info.photo.credit[0], info.photo.credit[1]].filter(Boolean).join(', ') : '';
			if(credit && textWidth(credit, 26) > CREDIT_W){ rows.push([L('照片', 'Photo'), credit]); }
			const photo = info.photo ? { url: `${SKY_BASE}photos/${info.photo.file}`, note: credit } : null;
			const ids = [...names, ...(info.ids || [])];
			const back = [...(gliding ? [] : plain(info.at.rows)), ...(ids.length ? [[L('别名编号', 'Other names'), ids.join(' · ')]] : [])];

			const list = [];
			const passes = h.kind === 'body' ? !scn.bodies[h.id].point : !spot;
			if(passes && !gliding && !(pass && pass.state)){
				const day = dayOf(scn.jd);
				['rise', 'top', 'set'].forEach((k)=>{
					const at = pass ? pass[KIND[k]] : null, word = { rise: L('升起', 'Rises'), top: L('最高', 'Highest'), set: L('落下', 'Sets') }[k];
					list.push({ id: k, text: at === null ? `${word} ${night.ready() ? '—' : '…'}` : whenText(k, at, day, hm, k === 'top' ? pass.top : null) });
				});
			}
			list.push({ id: 'measure', text: measure.on ? L('再点另一处,量它们相距多少(点这里作罢)', 'Now pick another one to measure to (tap here to cancel)') : L('从这里量角度', 'Measure an angle from here'), active: measure.on });
			const stars = info.stars && info.stars.length ? starList(info.stars) : [];
			const kin = [
				...(info.constellation ? [{ id: `con:${info.constellation}`, text: L(`所在星座:${con}`, `In the constellation ${con}`) }] : []),
				...(info.asterism && c.asterisms[info.asterism.i] ? [{ id: `ast:${info.asterism.i}`, text: L(`所属星官:${info.asterism.name}`, `Chinese constellation: ${asterismName(c.asterisms[info.asterism.i])}`) }] : []),
			];
			const listOf = (pageCount, at)=>({
				title: stars.length ? (h.kind === 'constellation' ? L('最亮的几颗', 'Brightest stars') : L('组成它的星', 'Stars in it')) : L('点一下', 'Tap to'),
				items: [...stars, ...list, { id: 'more', text: at + 1 < pageCount ? L(`更多资料(${at + 1} / ${pageCount})`, `More facts (${at + 1} / ${pageCount})`) : L('回到第一面', 'Back to the first page') }, ...kin],
			});
			const kicker = spot ? L('天文馆 · 天区读数', 'Planetarium · sky readout') : L('天文馆', 'Planetarium');
			const head = [textWidth(title, 60) > TITLE_W ? title : '', info.type ? cardKind(info.type) : '', con, ...names.slice(0, 3)].filter(Boolean).join(' · ');
			const card = { kicker, title, subtitle: head, list: listOf(2, 0) };
			// 只有头一面带曲线与照片(后面几面照它的行数排,略空一点);坐标从新的一面起
			const more = { ...(photo ? { photo } : {}), ...(curve ? { curve } : {}) };
			const pages = [...split({ ...card, ...more }, rows), ...split(card, back)];
			const at = ((face % pages.length) + pages.length) % pages.length;
			return { ...card, rows: pages[at], list: listOf(pages.length, at), ...(at === 0 ? more : {}), pages: pages.length };
		},
	};
}
