// 描二十八宿的画面:这一宿的星亮成金点、下一颗该连的那颗一圈圈往外荡、已连上的是一根带柔光的金线、没连的是一道淡淡的虚影;
// 捏着时从当前那颗拉出一根跟着手走的线;整宿描完,线与星一齐亮起、一点光顺着线走一遍,再慢慢落回去。
// 星的位置按依巴谷编号取星表里那一颗(带自行),与天上画着的星严丝合缝;存 J2000 方向,天转不用重传。
import { fromSpherical, unit } from '../../components/planetarium/sky/vec';
import { starDirection } from '../../components/planetarium/sky/scene';
import { KIND, createMarks, createStrands, toEnu } from './skyMarks';

const GOLD = [1, 0.80, 0.42];
const LINE = [1, 0.76, 0.32];
const HOT = [1, 0.97, 0.84];
const GUIDE = [1, 0.86, 0.6];
const GUIDE_ALPHA = 0.20;
const DOT = 7;              // 星点半径(格):亮芯约 0.4 度,外面是柔光
const TUBE = 2.6;           // 已连的线多粗(格)
const ORDER = -858;         // 画在山影之上:贴着地平的那几颗不叫山挡住
const TICK_YEARS = 0.5;     // 日子走过这么多年才重取一次星的位置(自行)

// sky = 天空(合同 B)。show 的 pos 只看某一项是不是空(空 = 那颗此刻不画);方向按图形自己的星取
export function createTraceView(sky){
	const { stage } = sky;
	const lines = createStrands(sky, { order: ORDER, over: true });
	const dots = createMarks(sky, { order: ORDER + 1, over: true });
	let fig = null;
	let years = null;
	let dirs = [];
	let fixed = 0;            // 线里头几段是整宿的(后面跟着手拉的那根)
	let state = null;
	let shape = '';           // 上回画线时的样子:没变不重传
	let stretched = null;     // 手拉的线那一头(J2000)
	let shown = false;

	const place = (next)=>{
		const scn = sky.scn;
		if(next === fig && years !== null && Math.abs(scn.years - years) < TICK_YEARS){ return false; }
		fig = next;
		years = scn.years;
		dirs = fig.stars.map((s)=>{
			const star = s.hip && sky.catalog && sky.catalog.starByHip ? sky.catalog.starByHip(s.hip) : null;
			return star ? starDirection(star.pos, star.move, scn) : unit(fromSpherical(s.ra, s.decl));
		});
		return true;
	};
	// 重画手拉的那根;from = 从第几段起变了(整宿重画时是 0)
	const rope = (from = fixed)=>{
		lines.rewind(fixed);
		if(stretched && state && state.current !== null && dirs[state.current]){
			lines.arc(dirs[state.current], stretched, { color: LINE, alpha: 0.85, width: TUBE * 0.6, glow: 5 });
		}
		lines.commit(from);
	};
	const hide = ()=>{
		if(!shown){ return; }
		shown = false;
		fig = null;
		years = null;
		shape = '';
		stretched = null;
		lines.visible = false;
		dots.visible = false;
	};
	return {
		// fig = 星宿图形;pos[i] = 第 i 颗的位置(空 = 不画);posVer 留着给调用方记「重算过没有」;
		// st = { drawn: Set(线序号), current, next, hover, celebrate: 0 ~ 1(描完后的余辉), hideBelow, t(秒) }
		show(next, pos, posVer, st){
			if(!next){ hide(); return; }
			shown = true;
			state = st;
			const moved = place(next);
			const up = dirs.map((d, i)=>{
				if(pos && pos[i] === null){ return false; }
				return !(st.hideBelow && sky.seenOfJ2000(d)[2] < -0.005);
			});
			const glow = Math.max(0, Math.min(1, st.celebrate || 0));
			const key = `${fig.name}|${up.map((v)=>(v ? 1 : 0)).join('')}|${[...st.drawn].join()}|${glow > 0 ? 1 : 0}`;
			if(moved || key !== shape){
				shape = key;
				lines.reset();
				let run = 0;
				fig.lines.forEach(([a, b], li)=>{
					if(!up[a] || !up[b]){ return; }
					const done = glow > 0 || st.drawn.has(li);
					const span = Math.acos(Math.max(-1, Math.min(1, dirs[a][0] * dirs[b][0] + dirs[a][1] * dirs[b][1] + dirs[a][2] * dirs[b][2])));
					lines.arc(dirs[a], dirs[b], { color: glow > 0 ? HOT : (done ? LINE : GUIDE), alpha: done ? 0.92 : GUIDE_ALPHA, width: done ? TUBE : 1.4, glow: done ? 8 : 0, run: [run, run + span] });
					run += span;
				});
				fixed = lines.count;
				lines.span = run || 1;
				rope(0);
			}
			// 描完:一点光把整宿走一遍;平时没有流光
			lines.flow(1 - glow, lines.span, glow > 0 ? 2.6 : 0, lines.span * 1.02);
			lines.fade(glow > 0 ? 0.45 + 0.55 * glow : 1);
			lines.visible = true;

			dots.reset();
			dots.clock(st.t || 0);
			dirs.forEach((d, i)=>{
				if(!up[i]){ return; }
				const hot = glow > 0 || i === st.current;
				const big = (i === st.current ? 1.25 : 1) * (i === st.hover ? 1.2 : 1) * (1 + 0.5 * glow * Math.sin(Math.PI * glow));
				dots.add(d, { color: hot ? HOT : GOLD, alpha: glow > 0 ? 0.5 + 0.5 * glow : 0.95, size: DOT * big });
				if(glow > 0){ dots.add(d, { color: GOLD, alpha: glow * glow * 0.8, size: 8 + 26 * (1 - glow), kind: KIND.ring }); }
				else if(i === st.next){ dots.add(d, { color: HOT, alpha: 1, size: 19, kind: KIND.beacon }); }
			});
			dots.commit();
			dots.visible = true;
		},
		// 捏着时从当前那颗拉到手指着的地方的那根线。to = 地平方向(也收场景里的方向或位置);任一头为空就收起
		band(from, to){
			const end = from && to ? toEnu(sky, to) : null;
			const next = end ? sky.j2000OfSeen(end) : null;
			if(!next && !stretched){ return; }
			stretched = next;
			rope();
		},
		hide,
		check: ()=>({ on: shown, name: fig ? fig.name : null, lines: lines.count, dots: dots.count, draws: (lines.visible ? 1 : 0) + (dots.visible ? 1 : 0), dirs: dirs.slice(), stage: !!stage }),
		dispose(){ lines.dispose(); dots.dispose(); shown = false; },
	};
}
