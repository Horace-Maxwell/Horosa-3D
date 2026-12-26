// 拨响相位线(3D 星盘):射线对着一条相位线捏下去(或扣扳机)= 拨一下,线抖起来、响出这个相位的音程;
// 捏着扫过别的相位线,扫到一条响一条(像扫弦)。音程按开普勒的弦长分法(见 xrFx.js 的 aspectRatio)。
// 这里只读星盘已经画好的相位线(不改它):查出是哪两颗、哪种相位;判定与抖动的形状与引擎无关。
// 一条相位 = { key, ids, asp, freqs, a, b(世界坐标) } 加上 line(three 的线对象)或 { color, ends(), hide(on) }(线是合批画的,没有各自的对象)。
import { aspectRatio, STRING_BASE_HZ } from './xrFx';

const DEG = Math.PI / 180;
const STANDARD = [0, 30, 36, 40, 45, 60, 72, 90, 120, 135, 144, 150, 180];

function applyMatrix(e, x, y, z){
	const w = e[3] * x + e[7] * y + e[11] * z + e[15] || 1;
	return {
		x: (e[0] * x + e[4] * y + e[8] * z + e[12]) / w,
		y: (e[1] * x + e[5] * y + e[9] * z + e[13]) / w,
		z: (e[2] * x + e[6] * y + e[10] * z + e[14]) / w,
	};
}

function shown(o){
	for(let n = o; n; n = n.parent){
		if(n.visible === false){
			return false;
		}
	}
	return true;
}

// 线两端在它自己坐标里的位置。粗线(Line2)的两端在 instanceStart / instanceEnd 里:它的 position 是画线用的小方片,不是端点
function localEnds(line){
	const at = line && line.geometry && line.geometry.attributes;
	if(!at){
		return null;
	}
	const p = (attr, i)=>({ x: attr.getX(i), y: attr.getY(i), z: attr.getZ(i) });
	if(at.instanceStart && at.instanceEnd){
		return at.instanceStart.count ? { a: p(at.instanceStart, 0), b: p(at.instanceEnd, at.instanceEnd.count - 1) } : null;
	}
	return at.position && at.position.count >= 2 ? { a: p(at.position, 0), b: p(at.position, 1) } : null;
}

function toWorld(line, ends){
	if(typeof line.updateWorldMatrix === 'function'){ line.updateWorldMatrix(true, false); }
	const e = line.matrixWorld && line.matrixWorld.elements;
	return e && ends ? { a: applyMatrix(e, ends.a.x, ends.a.y, ends.a.z), b: applyMatrix(e, ends.b.x, ends.b.y, ends.b.z) } : null;
}

// 一条线此刻两端的世界坐标
export const lineEnds = (line)=>toWorld(line, localEnds(line));

// 星盘相位表里 a、b 两颗之间是哪种相位(度);查不到返回 null
export function aspectBetween(chartObj, a, b){
	const table = chartObj && chartObj.aspects && chartObj.aspects.normalAsp;
	if(!table){
		return null;
	}
	const find = (x, y)=>{
		const t = table[x];
		if(!t){
			return null;
		}
		const all = [].concat(t.Exact || [], t.Applicative || [], t.Separative || []);
		const hit = all.find((it)=>it && it.id === y);
		return hit && Number.isFinite(Number(hit.asp)) ? Number(hit.asp) : null;
	};
	const v = find(a, b);
	return v !== null ? v : find(b, a);
}

// 黄经差折到最近的常用相位(表里查不到时兜底)
export function nearestAspect(lonA, lonB){
	let d = Math.abs((((Number(lonA) - Number(lonB)) % 360) + 360) % 360);
	if(d > 180){ d = 360 - d; }
	let best = 0;
	STANDARD.forEach((s)=>{ if(Math.abs(d - s) < Math.abs(d - best)){ best = s; } });
	return best;
}

// 拨这条相位线响哪两个音。合相:同音(加一个高八度让它亮一点)
export function aspectFreqs(asp){
	const r = aspectRatio(asp);
	return [STRING_BASE_HZ, STRING_BASE_HZ * (r === 1 ? 2 : r)];
}

const isLine = (o)=>!!(o && (o.isLine2 || o.isLineSegments2 || o.isLine));

// 星盘(简洁画法)上此刻画着的相位线:[{ key, line, ids: [a, b], asp, freqs, a: 世界坐标, b: 世界坐标 }]
// a = Astro3D 实例。地心:aspectGroup 里每组 = 一条线 + 一个相位符号,组上记着是哪两颗;换了中心:另一组,只有线,按端点对回星体
export function chartAspects(a){
	const away = a && a.chartMode && a.chartMode !== 'geo' ? a.pctrMode : null;
	const grp = away ? away.aspectGroup : (a && a.aspectGroup);
	if(!grp || !grp.children || !shown(grp)){
		return [];
	}
	const planets = [];
	const bodies = away ? away.bodyMap : a.planetMap;
	if(bodies && typeof bodies.forEach === 'function'){
		bodies.forEach((mesh, id)=>{ if(mesh && mesh.position){ planets.push([id, mesh.position]); } });
	}
	const objects = (a.chartObj && a.chartObj.chart && a.chartObj.chart.objects) || [];
	const lonOf = (id)=>{
		const o = away ? ((away.state && away.state.bodies) || []).find((x)=>x && x.id === id) : objects.find((x)=>x && x.id === id);
		return o ? Number(o.lon) : NaN;
	};
	const idAt = (q)=>{
		let best = null;
		let bd = Infinity;
		planets.forEach(([id, p])=>{
			const d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
			if(d < bd){ bd = d; best = id; }
		});
		return bd < 1e-3 * Math.max(1, Number(a.radius) || 100) ? best : null;
	};
	const table = (x, y)=>{
		if(!away){ return aspectBetween(a.chartObj, x, y); }
		const hit = ((away.state && away.state.aspects) || []).find((it)=>(it.a === x && it.b === y) || (it.a === y && it.b === x));
		return hit && Number.isFinite(Number(hit.aspect)) ? Number(hit.aspect) : null;
	};
	const out = [];
	grp.children.forEach((g, gi)=>{
		const line = isLine(g) ? g : (g && g.children ? g.children.find(isLine) : null);
		const ends = localEnds(line);
		// 正抖着的那条(原线被 strings3 暂时藏起)照样算在内:抖着也能再拨、扫回来也响
		const lineShown = line && (line.visible !== false || !!(line.userData && line.userData.questStrum)) && shown(line.parent);
		if(!ends || !lineShown){
			return;
		}
		const pair = g.userData && g.userData.pair;
		const ida = pair ? pair[0] : idAt(ends.a);
		const idb = pair ? pair[1] : idAt(ends.b);
		let asp = ida && idb ? table(ida, idb) : null;
		if(asp === null && ida && idb && Number.isFinite(lonOf(ida)) && Number.isFinite(lonOf(idb))){
			asp = nearestAspect(lonOf(ida), lonOf(idb));
		}
		const at = asp === null ? null : toWorld(line, ends);
		if(!at){
			return;
		}
		out.push({ key: `${ida}-${idb}-${gi}`, line, ids: [ida, idb], asp, freqs: aspectFreqs(asp), a: at.a, b: at.b });
	});
	return out;
}

// 射线与线段的角距(度):线段上离射线最近的那点,与射线方向的夹角;那点在身后返回 Infinity
export function raySegmentDeg(ray, A, B){
	const o = ray.origin;
	const dl = Math.hypot(ray.direction.x, ray.direction.y, ray.direction.z);
	if(!(dl > 0)){
		return Infinity;
	}
	const d = { x: ray.direction.x / dl, y: ray.direction.y / dl, z: ray.direction.z / dl };
	const u = { x: B.x - A.x, y: B.y - A.y, z: B.z - A.z };
	const w = { x: A.x - o.x, y: A.y - o.y, z: A.z - o.z };
	const uu = u.x * u.x + u.y * u.y + u.z * u.z;
	const ud = u.x * d.x + u.y * d.y + u.z * d.z;
	const uw = u.x * w.x + u.y * w.y + u.z * w.z;
	const dw = d.x * w.x + d.y * w.y + d.z * w.z;
	const den = uu - ud * ud;   // |u|²·sin²(夹角)
	let s = den > 1e-12 ? (ud * dw - uw) / den : 0;
	s = Math.max(0, Math.min(1, s));
	const p = { x: A.x + u.x * s - o.x, y: A.y + u.y * s - o.y, z: A.z + u.z * s - o.z };
	const pl = Math.hypot(p.x, p.y, p.z);
	if(!(pl > 0)){
		return 0;
	}
	const c = (p.x * d.x + p.y * d.y + p.z * d.z) / pl;
	if(c <= 0){
		return Infinity;
	}
	return Math.acos(Math.min(1, c)) / DEG;
}

// 指着哪条相位线(角距最小、不超过 maxDeg)
export function pickAspect(ray, list, maxDeg = 1.6){
	if(!ray || !ray.origin || !ray.direction){
		return null;
	}
	let best = null;
	let bd = maxDeg;
	(list || []).forEach((it)=>{
		const deg = raySegmentDeg(ray, it.a, it.b);
		if(deg <= bd){
			bd = deg;
			best = it;
		}
	});
	return best;
}

// —— 弦的抖动 ——
export const STRING_S = 1.2;       // 抖多久(秒)
export const STRING_SEGS = 24;     // 抖着的线分这么多段画
const WOBBLE_HZ = 9;               // 看得清的抖动频率(不是声音的频率)
const WOBBLE_TAU = 0.32;
const WOBBLE_AMP = 0.045;          // 最大振幅 = 线长的这个比例

// t 秒时的振幅系数(带正负,衰减到 0)
export const wobble = (t)=>(t < 0 || t > STRING_S ? 0 : Math.exp(-t / WOBBLE_TAU) * Math.cos(2 * Math.PI * WOBBLE_HZ * t));

// 抖的方向:既垂直于线、又垂直于视线(人看得见它在抖)
export function wobbleSide(A, B, eye){
	const u = { x: B.x - A.x, y: B.y - A.y, z: B.z - A.z };
	const m = { x: (A.x + B.x) / 2 - eye.x, y: (A.y + B.y) / 2 - eye.y, z: (A.z + B.z) / 2 - eye.z };
	let s = { x: u.y * m.z - u.z * m.y, y: u.z * m.x - u.x * m.z, z: u.x * m.y - u.y * m.x };
	let l = Math.hypot(s.x, s.y, s.z);
	if(!(l > 1e-9)){
		s = { x: -u.y, y: u.x, z: 0 };
		l = Math.hypot(s.x, s.y, s.z) || 1;
	}
	return { x: s.x / l, y: s.y / l, z: s.z / l };
}

// 抖着的弦上 STRING_SEGS + 1 个点(写进 out:Float32Array 或数组,x y z 相连);k = wobble(t)
export function stringPoints(A, B, side, k, out){
	const len = Math.hypot(B.x - A.x, B.y - A.y, B.z - A.z);
	const amp = len * WOBBLE_AMP * k;
	for(let i = 0; i <= STRING_SEGS; i += 1){
		const s = i / STRING_SEGS;
		const off = amp * Math.sin(Math.PI * s);
		out[i * 3] = A.x + (B.x - A.x) * s + side.x * off;
		out[i * 3 + 1] = A.y + (B.y - A.y) * s + side.y * off;
		out[i * 3 + 2] = A.z + (B.z - A.z) * s + side.z * off;
	}
	return out;
}
