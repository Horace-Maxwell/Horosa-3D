// 三个模块交给头显「指向与查看」的接口(见 inspector.js 的 adapter)。只读桌面版组件已有的数据与详情出口,不另算一份。
import { L, trTerm, trRows, englishName, getLang } from '../questI18n';
import { parsePdStarPointId } from '../../utils/primaryDirectionSync';
import { sceneEnglish } from '../questCanvasLang';

const DEG = Math.PI / 180;

// 角度拾取:与射线夹角最小、不超过 maxDeg 的那一个(头显里星体很小,不靠网格求交)。
// items: [{ key, pos:{x,y,z} }];返回 item 或 null
export function angularPick(ray, items, maxDeg = 3){
	if(!ray || !ray.origin || !ray.direction){
		return null;
	}
	const d = ray.direction;
	const dl = Math.hypot(d.x, d.y, d.z);
	if(!(dl > 0)){
		return null;
	}
	let best = null;
	let bestCos = Math.cos(maxDeg * DEG);
	(items || []).forEach((it)=>{
		const p = it && it.pos;
		if(!p){
			return;
		}
		const vx = p.x - ray.origin.x;
		const vy = p.y - ray.origin.y;
		const vz = p.z - ray.origin.z;
		const l = Math.hypot(vx, vy, vz);
		if(!(l > 0)){
			return;
		}
		const c = (vx * d.x + vy * d.y + vz * d.z) / (l * dl);
		if(c > bestCos){
			bestCos = c;
			best = it;
		}
	});
	return best;
}

function worldPos(obj){
	if(!obj){
		return null;
	}
	if(typeof obj.updateWorldMatrix === 'function'){
		obj.updateWorldMatrix(true, false);
	}
	const e = obj.matrixWorld && obj.matrixWorld.elements;
	return e && e.length >= 15 ? { x: e[12], y: e[13], z: e[14] } : null;
}

// —— 3D 星盘(Astro3D 实例) ——
// 星体对象:getPlanetsAry() 里每个对象(或其父链)带 planet;同一颗星可能有本体、光晕、名牌几件,按 id 去重取本体
function chartBodies(a){
	const out = new Map();
	let list = [];
	try{
		list = typeof a.getPlanetsAry === 'function' ? a.getPlanetsAry() || [] : [];
	}catch(e){
		list = [];
	}
	list.forEach((o)=>{
		if(!o || o.visible === false){
			return;
		}
		const planet = typeof a.planetOfNode === 'function' ? a.planetOfNode(o) : null;
		if(!planet || planet.id === undefined || planet.id === null){
			return;
		}
		const k = `p:${planet.id}`;
		if(!out.has(k) || (!o.isSprite && out.get(k).obj.isSprite)){
			out.set(k, { key: k, id: planet.id, planet, obj: o });
		}
	});
	return out;
}

export function chart3dInspect(a){
	const find = (t)=>{
		const m = chartBodies(a);
		return t ? m.get(t.key) || null : null;
	};
	return {
		pick(ray, widen = 1){
			const items = [];
			chartBodies(a).forEach((b)=>{ items.push({ ...b, pos: worldPos(b.obj) }); });
			const hit = angularPick(ray, items, 3 * (Number(widen) > 0 ? Number(widen) : 1));
			return hit ? { key: hit.key, id: hit.id } : null;
		},
		label(t){
			const b = find(t);
			if(!b){
				return { title: t.key };
			}
			const d = a.planetDetail(b.planet);
			return { title: englishName(b.id, d.title), kicker: trTerm(d.degLine) };
		},
		detail(t){
			const b = find(t);
			if(!b){
				return null;
			}
			const d = a.planetDetail(b.planet);
			return {
				kicker: L('3D 星盘 · 天体', '3D chart · body'),
				title: englishName(b.id, d.title),
				subtitle: trTerm(d.degLine),
				rows: trRows(d.rows),
			};
		},
		position(t){
			const b = find(t);
			return b ? worldPos(b.obj) : null;
		},
		// 摘到手上时照天上那件的样子(占星字形精灵 / 太阳连光晕 / 行星模型)
		figure(t){
			const b = find(t);
			return b ? b.obj : null;
		},
	};
}

// 站在球心时藏起来的:球心的地球与它的经纬网、地轴(人站进去会糊在脸上)
export function chart3dInsideHide(a){
	return [a && a.earthGroup].filter(Boolean);
}

// —— 主限法天球(AstroPDSphere 组件 inst,引擎 inst.engine) ——
// —— 主限法点位 id → 英文短名(与平面版点位短名同一套 id 语法:N_/D_/S_/A_/C_/T_/PD_/PC_/MP_/RP_/LT_/HC_ 与恒星点) ——
const enBody = (id)=>{
	const s = `${id || ''}`;
	const house = /^House(\d+)$/.exec(s);
	if(house){ return `House ${house[1]}`; }
	const cusp = /^Cusp(\d+)$/.exec(s);
	if(cusp){ return `Cusp ${cusp[1]}`; }
	return englishName(s, s);
};
export function pdPointEnglish(pid){
	const text = `${pid || ''}`;
	const sp = parsePdStarPointId(text);
	if(sp){
		const nm = `★${sceneEnglish(sp.name) || sp.name}`.replace(/_/g, ' ');
		if(sp.head === 'D'){ return `${nm} ${sp.deg}° dexter`; }
		if(sp.head === 'S'){ return `${nm} ${sp.deg}° sinister`; }
		return sp.deg ? `${nm} ${sp.deg}°` : nm;
	}
	const p = text.split('_');
	if(p.length < 2){
		return enBody(text);
	}
	const a = enBody(p[1]);
	switch(p[0]){
	case 'T': return `${a} term of ${enBody(p[2])}`;
	case 'A': return `${a} antiscion`;
	case 'C': return `${a} contra-antiscion`;
	case 'D': return `${a} ${p[2]}° dexter`;
	case 'S': return `${a} ${p[2]}° sinister`;
	case 'N': return p[2] && p[2] !== '0' ? `${a} ${p[2]}°` : a;
	case 'PD': return `${a} parallel`;
	case 'PC': return `${a} contra-parallel`;
	case 'MP': case 'RP': {
		const axis = { 0: 'MC', 90: 'ASC', 180: 'IC', 270: 'DSC' }[p[2]] || p[2];
		return `${a} ${p[0] === 'MP' ? 'mundane' : 'rapt'} parallel · ${axis}`;
	}
	case 'LT': return a.replace(/^Pars /, '');
	case 'HC': { const m = /^Cusp(\d+)$/.exec(p[1] || ''); return `Cusp ${m ? m[1] : p[1]}`; }
	default: return text.replace(/_/g, ' ');
	}
}
// 弧(度)→ 度分(逆向负弧显示绝对值;与平面版同一进位规矩)
function arcText(arc){
	const n = Math.abs(Number(arc));
	if(!Number.isFinite(n)){ return `${arc || ''}`; }
	let d = Math.floor(n);
	let m = Math.round((n - d) * 60);
	if(m >= 60){ m = 0; d += 1; }
	return `${d}°${m < 10 ? '0' : ''}${m}′`;
}
// 一条方向的英文摘要(中文界面照用平面版那句)
export function pdDirectionEnglish(r){
	return `${r.converse ? 'Converse' : 'Direct'} ${arcText(r.arc)} ${pdPointEnglish(r.prom)} → ${pdPointEnglish(r.sig)}`;
}

export function pdSphereInspect(inst){
	const eng = ()=>inst && inst.engine;
	const entry = (pid)=>{
		const e = eng();
		return e && e.pointMeshMap ? e.pointMeshMap.get(pid) || null : null;
	};
	// 中文界面用平面版短名;英文界面按点位 id 拼英文(平面版短名是拼好的中文串,翻不干净)
	const name = (pid, d)=>(getLang() === 'zh' ? (d && d.title ? d.title : pid) : pdPointEnglish(pid));
	return {
		pick(ray, widen = 1){
			const e = eng();
			if(!e || typeof e.pickPointByRay !== 'function' || !ray){
				return null;
			}
			const pid = e.pickPointByRay(ray.origin, ray.direction, 3 * (Number(widen) > 0 ? Number(widen) : 1));
			return pid ? { key: `pd:${pid}`, pid } : null;
		},
		label(t){
			const d = inst.pointDetail(t.pid);
			const n = d && d.directions ? d.directions.length : 0;
			return {
				title: name(t.pid, d),
				kicker: n ? L(`${n} 条相关方向`, `${n} direction${n === 1 ? '' : 's'}`) : L('主限法点', 'Directions point'),
			};
		},
		detail(t){
			const d = inst.pointDetail(t.pid);
			if(!d){
				return null;
			}
			const sel = inst.state ? inst.state.selIdx : -1;
			// 一条一项:上面是方向(长了折两行),下面单独一行是完整的应期日期时刻(原先挤在一行里,时刻常被截掉)
			const items = (d.directions || []).map((r)=>({
				id: `${r.idx}`,
				text: getLang() === 'zh' ? r.text.replace(/ · \d{4}-.*$/, '') : pdDirectionEnglish(r),
				sub: r.date ? `${r.date}` : '',
				active: r.idx === sel,
			}));
			return {
				kicker: L('主限法天球 · 点', 'Primary directions · point'),
				title: name(t.pid, d),
				rows: trRows(d.rows),
				list: items.length ? {
					title: L(`相关方向 ${items.length} 条(点一条播放;‹ › 翻页)`, `${items.length} directions (tap to play; ‹ › for more)`),
					items,
				} : null,
			};
		},
		position(t){
			const en = entry(t.pid);
			return en && en.dot ? worldPos(en.dot) : null;
		},
		// 摘到手上时照天上那件的样子(点位的占星字形)
		figure(t){
			const en = entry(t.pid);
			return en && en.dot ? en.dot : null;
		},
		hover(t){
			const e = eng();
			if(e && typeof e.setHoverPoint === 'function'){
				e.setHoverPoint(t ? t.pid : null);
			}
		},
		act(id){
			const idx = Number(id);
			if(Number.isInteger(idx) && typeof inst.selectAndPlay === 'function'){
				inst.selectAndPlay(idx);
			}
		},
	};
}

// 指向的结果按射线留着用:天文馆每帧对整张星表(星等放到 6.5 是八千多颗)比夹角,头显实测占一帧的一成。
// 手柄拿稳时射线几乎不动 —— 方向偏不到 deg、起点挪不到 dist(米)、离上次算不到 maxAge 秒,就用上次的结果。
// 手不动而天在动(播放、外视角转球、换时刻 / 开关图层):maxAge 一到照样重算(0.1 秒;悬停名牌最多晚这么一下,
// 扣扳机那一下另外照实算,选中不受影响)。key 区分两只手(各留各的);widen 原样交给 pick(吸附放宽,各倍数各留各的)
export function cachedPick(pick, { deg = 0.1, dist = 0.002, maxAge = 0.1, clock = null } = {}){
	const now = clock || (()=>(typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000);
	const cosMax = Math.cos(deg * DEG);
	const memo = new Map();
	const fn = (ray, key = '', widen = 1)=>{
		if(!ray || !ray.origin || !ray.direction){
			return pick(ray, widen);
		}
		const mk = `${key}|${widen}`;
		const t = now();
		const o = ray.origin;
		const d = ray.direction;
		const dl = Math.hypot(d.x, d.y, d.z);
		const m = memo.get(mk);
		if(m && t - m.t < maxAge && dl > 0
			&& Math.hypot(o.x - m.o.x, o.y - m.o.y, o.z - m.o.z) < dist
			&& (d.x * m.d.x + d.y * m.d.y + d.z * m.d.z) / dl >= cosMax){
			return m.res;
		}
		const res = pick(ray, widen);
		memo.set(mk, { t, res, o: { x: o.x, y: o.y, z: o.z }, d: dl > 0 ? { x: d.x / dl, y: d.y / dl, z: d.z / dl } : { x: 0, y: 0, z: 0 } });
		return res;
	};
	fn.forget = ()=>memo.clear();
	return fn;
}
