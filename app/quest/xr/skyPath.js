// 一颗行星走过的路:它前后各半年左右(水星、金星短些)在群星间怎么走 —— 顺行一段淡蓝、逆行一段玫红,
// 每月一号点一个点写上月份,转向处写上日期。坐标由本机引擎给(engine/py/sky_events.py 的 sky_path,J2000)。
// 存 J2000 方向:天怎么转、播放多快都不用重传,折射与天空同一段着色器;有一点微光顺着行星走的方向流过去。
// 时刻挪出这段路的中间一半就以新时刻为中心重画。名字交给天空的名牌(sky.tags),与别的名字一起错开。
import { matchLocalComputeRoute } from '../../utils/localCompute';
import { angleBetween, fromSpherical } from '../../components/planetarium/sky/vec';
import { L } from '../questI18n';
import { KIND, createMarks, createStrands, createTags } from './skyMarks';

export const PATH_BODIES = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
export const PATH_TAGS = 'path';
const COLORS = [[0.66, 0.85, 1], [1, 0.42, 0.62]];   // 顺行、逆行
const INK = [[217, 235, 255], [255, 196, 214]];      // 名牌的字色
const ORDER = { line: -899, dot: -885 };             // 比星体先画:从星体后面穿过去
const FLOW = { speed: 0.10, gap: 0.62 };             // 微光每秒走几弧度、隔几弧度一个
// 名牌写在路的北边或南边这么多度(先近后远地试);两块名牌的中心至少离开两者半宽之和 —— 逆行的圈里才几度宽,
// 不错开就是一团字。转向的日期一定写(写远了拉一根细线),月份写不下就只留那个点
const OFFSETS = { month: [1.6, -1.6, 2.9, -2.9], turn: [2.4, -2.4, 4, -4, 6, -6, 8, -8] };
const HALF = { month: 1.7, turn: 4.2 };
const SELF = 1.3;          // 行星自己连同名字占的半宽
const RACING = 25;             // 天 / 秒
const LEADER_FROM = 3;     // 写得比这还远就拉线
const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function askPath(params, route = matchLocalComputeRoute){
	return Promise.resolve().then(()=>{
		const handler = route('/sky/path');
		return handler ? handler(params) : null;
	});
}

// 2027-01-10 → 1月10日 / Jan 10
export function dayText(date){
	const [m, d] = `${date}`.split('-').slice(-2).map(Number);
	return L(`${m}月${d}日`, `${MONTHS_EN[m - 1]} ${d}`);
}
export function markText(mark){
	if(mark.kind === 'month'){
		const m = Number(`${mark.date}`.split('-').slice(-2)[0]);
		const y = parseInt(mark.date, 10);   // 天文纪年:0 = 公元前 1 年
		if(m !== 1){ return L(`${m}月`, MONTHS_EN[m - 1]); }
		return y > 0 ? L(`${y}年1月`, `Jan ${y}`) : L(`前${1 - y}年1月`, `Jan ${1 - y} BC`);
	}
	return mark.kind === 'retrograde' ? L(`${dayText(mark.date)} 转逆行`, `${dayText(mark.date)} · retrograde`) : L(`${dayText(mark.date)} 转顺行`, `${dayText(mark.date)} · direct`);
}
// 一格格的位置 → 一段段同向的(相邻两段共用转向的那一点,线不断)
export function pathRuns(rows){
	const runs = [];
	rows.forEach((row)=>{
		const now = runs[runs.length - 1];
		if(now){ now.rows.push(row); }
		if(!now || now.retro !== row[3]){ runs.push({ retro: row[3], rows: [row] }); }
	});
	return runs.filter((r)=>r.rows.length > 1);
}

const kindOf = (mark)=>(mark.kind === 'month' ? 'month' : 'turn');
export function sepDeg(a, b){
	const k = Math.PI / 180;
	const h = Math.sin((b.decl - a.decl) * k / 2) ** 2 + Math.cos(a.decl * k) * Math.cos(b.decl * k) * Math.sin((b.ra - a.ra) * k / 2) ** 2;
	return 2 * Math.asin(Math.min(1, Math.sqrt(h))) / k;
}
// 每个标记的名牌放哪儿(赤经赤纬;放不下的月份 = null)。转向的先挑;keep = 要让开的地方(行星自己和它的名字)
export function placeNames(marks, keep = []){
	const out = marks.map(()=>null);
	const taken = keep.slice();
	const room = (at, half)=>taken.reduce((m, t)=>Math.min(m, sepDeg(at, t) - half - t.half), 90);
	['turn', 'month'].forEach((kind)=>marks.forEach((mark, i)=>{
		if(kindOf(mark) !== kind){ return; }
		const tries = OFFSETS[kind].map((d)=>({ ra: mark.ra, decl: Math.max(-89.9, Math.min(89.9, mark.decl + d)), off: Math.abs(d), half: HALF[kind] }));
		const fit = tries.find((at)=>room(at, at.half) >= 0) || (kind === 'turn' ? tries.reduce((a, b)=>(room(b, b.half) > room(a, a.half) ? b : a)) : null);
		if(fit){ out[i] = fit; taken.push(fit); }
	}));
	return out;
}

//   sky = 天空(合同 B);zone() = 写日期用的时区;每帧由宿主叫一次 tick(秒)
export function createSkyPath(sky, { zone = ()=>'+00:00', ask = askPath, onChange = ()=>{} } = {}){
	let body = null;       // 要看哪一颗
	let data = null;       // 引擎给的
	let art = null;        // { lines, dots }:第一次画时才建
	let drawn = false;
	let token = 0;
	let busy = false;
	let failed = false;
	let clock = 0;
	const names = createTags(sky, PATH_TAGS);
	let written = 0;

	const erase = ()=>{
		if(!drawn){ return; }
		drawn = false;
		written = 0;
		names.clear();
		art.lines.visible = false;
		art.dots.visible = false;
	};
	const draw = (jd)=>{
		if(!art){ art = { lines: createStrands(sky, { order: ORDER.line }), dots: createMarks(sky, { order: ORDER.dot }) }; }
		const { lines, dots } = art;
		lines.reset();
		dots.reset();
		let run = 0;
		pathRuns(data.rows).forEach((part)=>{
			const look = { color: COLORS[part.retro ? 1 : 0], alpha: part.retro ? 0.95 : 0.78, width: part.retro ? 2 : 1.6, glow: 6 };
			part.rows.forEach((row, i)=>{
				if(!i){ return; }
				const a = fromSpherical(part.rows[i - 1][1], part.rows[i - 1][2]);
				const b = fromSpherical(row[1], row[2]);
				const step = angleBetween(a, b);
				lines.arc(a, b, { ...look, run: [run, run + step] });
				run += step;
			});
		});
		const now = data.rows.reduce((a, b)=>(Math.abs(b[0] - jd) < Math.abs(a[0] - jd) ? b : a));
		const spots = placeNames(data.marks, [{ ra: now[1], decl: now[2], half: SELF }]);
		const tags = [];
		data.marks.forEach((mark, i)=>{
			const turn = mark.kind !== 'month';
			const tone = mark.kind === 'retrograde' ? 1 : 0;
			const at = fromSpherical(mark.ra, mark.decl);
			dots.add(at, turn ? { color: COLORS[tone], size: 9, kind: KIND.station } : { color: COLORS[0], alpha: 0.95, size: 5.5 });
			const spot = spots[i];
			if(!spot){ return; }
			const dir = fromSpherical(spot.ra, spot.decl);
			if(spot.off > LEADER_FROM){ lines.arc(at, dir, { color: COLORS[tone], alpha: 0.35, width: 1 }); }
			// 位置已经挑开过,一律照写(keep):天空的名牌再给别的名字让位
			tags.push({ id: i, dir, text: markText(mark), size: turn ? 14.5 : 13, color: INK[tone], pr: turn ? 2 : 6, keep: turn });
		});
		lines.commit();
		dots.commit();
		lines.visible = true;
		dots.visible = true;
		written = tags.length;
		names.set(tags);
		drawn = true;
	};
	const load = (jd)=>{
		const mine = (token += 1);
		busy = true;
		failed = false;
		ask({ body, jd, zone: zone() }).then((d)=>d, ()=>null).then((d)=>{
			if(mine !== token){ return; }   // 这中间换了一颗或收起了
			busy = false;
			if(d && Array.isArray(d.rows) && d.rows.length > 1){
				data = d;
				erase();     // 下一帧画新的
			}else{
				failed = true;
			}
			onChange();
		});
		onChange();
	};
	const clear = ()=>{
		body = null;
		data = null;
		token += 1;
		busy = false;
		failed = false;
		erase();
	};
	return {
		get body(){ return body; },
		get failed(){ return failed; },
		get drawn(){ return drawn; },
		// 看这一颗;已经在看它 = 收起
		toggle(id){
			const same = body === id;
			clear();
			if(!same && PATH_BODIES.includes(id)){ body = id; }
			onChange();
			return body;
		},
		// 接下来哪天转向(画着的那一颗;没有就空)
		next(jd){
			const m = data && data.body === body ? data.marks.find((x)=>x.kind !== 'month' && x.jd > jd) : null;
			return m ? markText(m) : '';
		},
		tick(dt = 0){
			if(!body || !sky.scn){ return; }
			const jd = sky.scn.jd;
			// 一个月一秒以上:这段路还没取到人就走过了,停下来再取
			const racing = data && data.body === body && sky.pace && Math.abs(sky.pace.rate) >= RACING;
			if(!busy && !failed && !racing && (!data || data.body !== body || Math.abs(jd - data.jd) > data.half / 2)){ load(jd); }
			if(data && data.body === body && !drawn){ draw(jd); }
			if(drawn){
				// 走进星空:行星与天球都收起了,这条路也跟着淡出去
				const { deep } = sky;
				const left = deep && deep.active ? (deep.now ? 0 : Math.max(0, 1 - deep.amount * 8)) : 1;
				art.lines.fade(left);
				art.dots.fade(left);
				clock = (clock + dt) % (FLOW.gap / FLOW.speed);
				art.lines.flow(clock, FLOW.speed, 0.55, FLOW.gap);
				names.tick(dt);
			}
		},
		// 换了语言、简繁:名牌按新写法重给
		repaint(){ if(drawn){ draw(sky.scn.jd); } },
		clear,
		// 模拟头显核对用:交给显卡的这条路离那颗行星此刻的位置有多远(度;路总要穿过它)
		check(){
			const star = drawn && sky.scn.bodies[body];
			if(!star){ return { body, drawn: false }; }
			const at = sky.j2000OfSeen(star.seen);
			const p = art.lines.at('a_a').array;
			const q = art.lines.at('a_b').array;
			let gap = 180;
			for(let i = 0; i < art.lines.count; i += 1){
				const a = [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
				const ab = [q[i * 3] - a[0], q[i * 3 + 1] - a[1], q[i * 3 + 2] - a[2]];
				const l = ab[0] * ab[0] + ab[1] * ab[1] + ab[2] * ab[2] || 1;
				const t = Math.max(0, Math.min(1, ((at[0] - a[0]) * ab[0] + (at[1] - a[1]) * ab[1] + (at[2] - a[2]) * ab[2]) / l));
				gap = Math.min(gap, Math.hypot(a[0] + ab[0] * t - at[0], a[1] + ab[1] * t - at[1], a[2] + ab[2] * t - at[2]) * 180 / Math.PI);
			}
			return { body, drawn: true, points: art.lines.count, gap, marks: data.marks.length, names: written, shown: names.shown };
		},
		dispose(){
			clear();
			if(art){ art.lines.dispose(); art.dots.dispose(); art = null; }
		},
	};
}
