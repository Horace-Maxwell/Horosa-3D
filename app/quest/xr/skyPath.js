// 一颗行星走过的路:它前后各半年左右(水星、金星短些)在群星间怎么走 —— 顺行一段淡蓝、逆行一段玫红,
// 每月一号点一个点写上月份,转向处写上日期。坐标由本机引擎给(engine/py/sky_events.py 的 sky_path,J2000)。
// 线、点、名牌都登记给天文馆的渲染器,和星官连线走同一条路:重投影、随天转、落到地平下藏起来、沉浸里加粗与合批都不用另管。
// 时刻挪出这段路的中间一半就以新时刻为中心重画;换盘、换地方时天文馆会清掉所有图层,下一帧补画。
import { matchLocalComputeRoute } from '../../utils/localCompute';
import { L } from '../questI18n';
import { openLayer, eraseLayer, layerGone } from './skyLayer';

export const PATH_BODIES = ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];
export const PATH_GROUP = 'quest-path-layer';
const COLORS = [[0.7, 0.87, 1], [1, 0.42, 0.62]];   // 顺行、逆行
const DOT = 5;             // 月初的点的直径(场景单位;半径 820 处约 0.35°)
const BEHIND = 8;          // 比星体远一点点:从星体后面穿过去
// 名牌写在路的北边或南边这么多度(先近后远地试);两块名牌的中心至少离开两者半宽之和 —— 逆行的圈里才几度宽,
// 不错开就是一团字。转向的日期一定写(写远了拉一根细线),月份写不下就只留那个点
const OFFSETS = { month: [1.6, -1.6, 2.9, -2.9], turn: [2.4, -2.4, 4, -4, 6, -6, 8, -8] };
const HALF = { month: 1.7, turn: 4.2 };
const SELF = 1.3;          // 行星自己连同名字占的半宽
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

//   inst = 天文馆组件;sky = planetariumSky(inst);zone() = 写日期用的时区
export function createSkyPath(B, inst, sky, { zone, ask = askPath, onChange = ()=>{} } = {}){
	const R = ()=>(inst && !inst._isUnmounted ? inst.renderer : null);
	const first = R();
	const scene = first && first.scene;
	let body = null;       // 要看哪一颗
	let data = null;       // 引擎给的
	let drawn = null;      // { r, group, mats }
	let token = 0;
	let busy = false;
	let failed = false;

	const erase = ()=>{ eraseLayer(drawn); drawn = null; };
	const draw = (r, f)=>{
		erase();
		drawn = openLayer(r, PATH_GROUP);
		const { group, mats } = drawn;
		mats.push(...[COLORS[0], COLORS[1], COLORS[0]].map((c, i)=>{
			const m = new B.StandardMaterial(`${PATH_GROUP}-dot-${i}`, r.scene);
			m.disableLighting = true;
			m.emissiveColor = new B.Color3(c[0], c[1], c[2]);
			m.diffuseColor = new B.Color3(0, 0, 0);
			return m;
		}));
		const radius = sky.bodyRadius + BEHIND;
		const eq = (ra, decl)=>({ ra, decl, epoch: 'J2000' });
		const at = (src, rad)=>{ const p = sky.project(src, f, rad); return new B.Vector3(p.x, p.y, p.z); };
		pathRuns(data.rows).forEach((run, i)=>{
			const src = run.rows.map((row)=>eq(row[1], row[2]));
			const line = B.MeshBuilder.CreateLines(`quest-path-${i}`, { points: src.map((s)=>at(s, radius)), updatable: true }, r.scene);
			const c = COLORS[run.retro ? 1 : 0];
			line.color = new B.Color3(c[0], c[1], c[2]);
			line.alpha = run.retro ? 0.95 : 0.75;
			line.parent = group;
			line.isPickable = false;
			line.metadata = { questPath: true };
			r.registerProjectableLine(line, src, radius);
		});
		const now = data.rows.reduce((a, b)=>(Math.abs(b[0] - f.jd) < Math.abs(a[0] - f.jd) ? b : a));
		const names = placeNames(data.marks, [{ ra: now[1], decl: now[2], half: SELF }]);
		const kinds = [null, null, null];   // 月初、转逆行、转顺行各一个母点,其余是它的分身:一次画完
		data.marks.forEach((mark, i)=>{
			const k = mark.kind === 'month' ? 0 : (mark.kind === 'retrograde' ? 1 : 2);
			const src = eq(mark.ra, mark.decl);
			let dot = null;
			if(kinds[k]){
				dot = kinds[k].createInstance(`quest-path-dot-${i}`);
			}else{
				dot = B.MeshBuilder.CreateSphere(`quest-path-dot-${i}`, { diameter: k ? DOT * 1.7 : DOT, segments: 8 }, r.scene);
				dot.material = mats[k];
				kinds[k] = dot;
			}
			dot.position = at(src, radius);
			dot.parent = group;
			dot.isPickable = false;
			if(!dot.isAnInstance){ dot.metadata = { questPath: true }; }
			r.registerProjectableMesh(dot, src, radius);
			if(!names[i]){ return; }
			const spot = eq(names[i].ra, names[i].decl);
			if(names[i].off > LEADER_FROM){
				const lead = B.MeshBuilder.CreateLines(`quest-path-lead-${i}`, { points: [at(src, radius), at(spot, radius)], updatable: true }, r.scene);
				const c = COLORS[k === 1 ? 1 : 0];
				lead.color = new B.Color3(c[0], c[1], c[2]);
				lead.alpha = 0.35;
				lead.parent = group;
				lead.isPickable = false;
				lead.metadata = { questPath: true };
				r.registerProjectableLine(lead, [src, spot], radius);
			}
			const name = r.createTextPlane(()=>markText(mark), k ? 30 : 24, k === 1 ? '#ffc4d6' : '#d9ebff', 'rgba(0,0,0,0)');
			name.position = at(spot, radius);
			name.parent = group;
			name.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
			name.metadata = { labelKind: 'starName', questPath: true };   // 与星名同例:落到地平下就藏
			r.registerProjectableMesh(name, spot, radius);
		});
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
	const tick = ()=>{
		if(!body){ return; }
		const r = R();
		const f = r && r.scene === scene ? sky.frame() : null;
		if(!f){ return; }
		if(!busy && !failed && (!data || data.body !== body || Math.abs(f.jd - data.jd) > data.half / 2)){
			load(f.jd);
		}
		if(data && data.body === body && layerGone(drawn, r)){
			draw(r, f);
		}
	};
	const obs = scene && scene.onBeforeRenderObservable ? scene.onBeforeRenderObservable.add(tick) : null;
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
		get drawn(){ return !!drawn; },
		// 看这一颗;已经在看它 = 收起
		toggle(id){
			const same = body === id;
			clear();
			if(!same && obs && PATH_BODIES.includes(id)){ body = id; }
			onChange();
			return body;
		},
		// 接下来哪天转向(画着的那一颗;没有就空)
		next(jd){
			const m = data && data.body === body ? data.marks.find((x)=>x.kind !== 'month' && x.jd > jd) : null;
			return m ? markText(m) : '';
		},
		clear,
		// 模拟头显核对用:画着的这条路离那颗行星此刻的位置有多远(度;路总要穿过它)
		check(){
			const star = drawn && drawn.r.bodyMeshes ? drawn.r.bodyMeshes[body] : null;
			if(!star){ return { body, drawn: false }; }
			const world = (m, p)=>B.Vector3.TransformCoordinates(p, m.computeWorldMatrix(true)).normalize();
			const at = star.getAbsolutePosition().clone().normalize();
			const kids = drawn.group.getChildMeshes();
			let gap = 180;
			let points = 0;
			kids.filter((m)=>/^quest-path-\d/.test(m.name)).forEach((m)=>{
				const pos = m.getVerticesData(B.VertexBuffer.PositionKind) || [];
				let a = null;
				for(let i = 0; i + 2 < pos.length; i += 3){
					const b = world(m, new B.Vector3(pos[i], pos[i + 1], pos[i + 2]));
					points += 1;
					if(a){
						const ab = b.subtract(a);
						const t = Math.max(0, Math.min(1, B.Vector3.Dot(at.subtract(a), ab) / (ab.lengthSquared() || 1)));
						gap = Math.min(gap, B.Vector3.Distance(at, a.add(ab.scale(t))) * 180 / Math.PI);
					}
					a = b;
				}
			});
			return { body, drawn: true, points, gap, marks: data.marks.length, names: kids.filter((m)=>m.labelGlyphHeight).length };
		},
		dispose(){
			clear();
			if(obs){ scene.onBeforeRenderObservable.remove(obs); }
		},
	};
}
