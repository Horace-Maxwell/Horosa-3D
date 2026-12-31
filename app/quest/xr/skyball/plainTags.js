// 3D 星盘「简洁」画法进头显:行星名牌(符号 + 度数)与四轴的字(Asc / Dsc / MC / IC)互相让开。
// 桌面版每帧按平面镜头把挤在一起的名牌推开;头显里两只眼各看一回,那一套停着,靠近上升、下降、天顶、天底的行星就压在四轴的字上。
// 这里按站在球心看到的大小排一遍:四轴的字不动,行星名牌往最近的空处挪一点,引线跟着。人左右转不影响谁压着谁;球歪了、换了盘、换了要画的星才重排(见 plainStars 的 names)。
// 捧在面前(从外面看)时四轴的字正压在点上,站进去才挂到点的上方(见 three/sceneCare 的 applyLabelSides):字挂在哪由 hang(它的 center.y)说了算。
// 这里只管站在球心看。捧在面前时远近不同、前后两面的字会撞在一处,得按眼睛此刻在哪排:见 plainHeld。
import * as THREE from 'three';

const RAD = Math.PI / 180;
export const LOOK_DEG = 0.85, MOST = 2.2;      // 后两个数同 legible3 的缺省
export const TRIM = 0.84;                                     // 字占整块名牌的几成(四周留了白边)
const GAP = 0.3;                                              // 两块之间至少空这么多度
const FAR = 10, ROUNDS = 60, STEEP = 0.93;                    // 最多挪开几度;来回推几遍;头顶脚下这一带分不出横竖
export const AXIS_GAP = 0.12;                                 // 站在球心时四轴的字挂在点的上方,隔开字高的几倍(见 plainLook 的 ROWS)
const UP = new THREE.Vector3(0, 1, 0), SIDE = new THREE.Vector3(0, 0, -1);
const mid = new THREE.Vector3(), up = new THREE.Vector3(), right = new THREE.Vector3(), step = new THREE.Vector3();

/** 站在球心看,一块字各占多大(度):[左右, 上下, 半宽, 半高];小于 LOOK_DEG 的会被放大,照放大后的算 */
export function nameBox(tag, dir, r){
	const h = Math.max(1e-6, tag.scale.y / r / RAD), k = h < LOOK_DEG ? Math.min(MOST, LOOK_DEG / h) : 1, alt = Math.asin(Math.max(-1, Math.min(1, dir.y))) / RAD;
	return { yaw: Math.atan2(dir.x, -dir.z) / RAD, alt, w: tag.scale.x / r / RAD * k / 2, h: h * k / 2 };
}

/** 在 v 这一处,哪边是上、哪边是右;pole = 头顶那一头 */
function frameAt(v, pole = UP){
	up.copy(Math.abs(v.dot(pole)) > 0.9999 ? SIDE : pole); up.addScaledVector(v, -up.dot(v)).normalize();
	right.crossVectors(v, up);
}

export const axesOf = (a)=>(a.axesGroup ? a.axesGroup.children : []).filter((o)=>o.isSprite && o.visible !== false);
/** 四轴的字此刻挂在哪(center.y)。刚重建、还没重新挂好的,照原来的 was */
export function hangOf(a, was = 0.5){ const o = axesOf(a)[0]; return o && o.userData.labelSide ? o.center.y : was; }

/** 眼前的行星名牌与四轴的字:[{ badge, grp(四轴的没有), v(方向), r, w, h }],宽高是半边、度 */
function tagsOf(a, hang){
	a.group.updateWorldMatrix(true, false);
	const c = new THREE.Vector3().setFromMatrixPosition(a.group.matrixWorld), unit = new THREE.Vector3().setFromMatrixColumn(a.group.matrixWorld, 0).length(), out = [];
	const add = (badge, grp)=>{
		badge.updateWorldMatrix(true, false);
		const v = new THREE.Vector3().setFromMatrixPosition(badge.matrixWorld).sub(c), r = v.length() / unit;
		if(!(r > 0)){ return; }
		v.normalize();
		const b = nameBox(badge, v, r);
		if(!grp && hang !== 0.5){ frameAt(v); v.addScaledVector(up, b.h * (1 - 2 * hang) * RAD).normalize(); }
		out.push({ badge, grp, v, r: r * unit, w: b.w * TRIM, h: b.h * TRIM });
	};
	// 按名字排:先画后画不影响让到哪边
	Array.from(a.planetMap || []).filter(([, g])=>g.visible !== false && g.userData.tag && g.userData.tag.badge).sort(([p], [q])=>(p < q ? -1 : 1)).forEach(([, g])=>add(g.userData.tag.badge, g));
	// 开着四角连线时,四轴的字牌归连线那一组
	axesOf(a).forEach((o)=>add(o, null));
	return { list: out, c };
}

/** 两块叠了多少:{ x, y } = 横竖各叠几度(负的 = 没叠),dx / dy = q 在 p 的哪边 */
export function lap(p, q, gap = 0, pole = UP){
	mid.addVectors(p.v, q.v).normalize(); frameAt(mid, pole); step.subVectors(q.v, p.v);
	const round = Math.abs(mid.dot(pole)) > STEEP, dx = step.dot(right) / RAD, dy = step.dot(up) / RAD, size = (t, k)=>(round ? Math.max(t.w, t.h) : t[k]);
	return { x: size(p, 'w') + size(q, 'w') + gap - Math.abs(dx), y: size(p, 'h') + size(q, 'h') + gap - Math.abs(dy), dx, dy };
}

/** 互相推开(只动 v);fixed 的不动。隔得远的不会碰上,先用夹角筛掉。home = 从哪儿算挪了几度(没给 = 此刻的 v);
 *  rise = 上下让时由上面那块往上走,下面的不动(往下会压着自己那颗星);实在让不开再各让一半 */
export function pushApart(list, { pole = UP, gap = GAP, rise = false } = {}){
	const from = list.map((t)=>(t.home || t.v).clone()), reach = list.map((t)=>Math.hypot(Math.max(t.w, t.h), Math.max(t.w, t.h)));
	const move = (i, dir, deg)=>{
		const t = list[i];
		t.v.addScaledVector(dir, deg * RAD).normalize();
		const off = t.v.angleTo(from[i]) / RAD;
		if(off > FAR){ t.v.lerp(from[i], 1 - FAR / off).normalize(); }
	};
	for(let n = 0; n < ROUNDS; n += 1){
		let moved = false;
		for(let i = 0; i < list.length; i += 1){
			for(let j = i + 1; j < list.length; j += 1){
				const p = list[i], q = list[j];
				if((p.fixed && q.fixed) || p.v.dot(q.v) < 1 - ((reach[i] + reach[j] + gap) * RAD) ** 2 / 2){ continue; }
				const o = lap(p, q, gap, pole);
				if(o.x <= 0.02 || o.y <= 0.02){ continue; }
				const free = p.fixed ? q : p, wall = p.fixed || q.fixed;
				let flat = o.x <= o.y;
				// 极区里两条轴的字会挨得很近:夹在中间、左右都被顶回来的,改往上下让
				if(wall && flat){ const s = Math.sign(o.dx) * (p.fixed ? 1 : -1); if(free.side && free.side !== s){ free.tall = true; } free.side = s; flat = !free.tall; }
				const dir = (flat ? right : up).clone().multiplyScalar((flat ? o.dx : o.dy) < 0 ? -1 : 1), by = flat ? o.x : o.y;
				const half = rise && !flat && n < ROUNDS / 2 ? (o.dy < 0 ? 1 : 0) : 0.5;      // p 让几成
				if(!p.fixed){ move(i, dir, q.fixed ? -by : -by * half); }
				if(!q.fixed){ move(j, dir, p.fixed ? by : by * (1 - half)); }
				moved = true;
			}
		}
		if(!moved){ break; }
	}
}

/** 行星名牌各就各位,再从四轴的字与别的名牌上让开 */
export function spreadTags(a, hang){
	if(!a.group || !a.planetMap || typeof a.placeLabel !== 'function'){ return; }
	a.planetMap.forEach((g)=>{ const t = g.userData.tag; if(t && t.home){ t.badge.position.copy(t.home); } });      // home:原来该在的地方(见 plainLook 的 upright)
	const { list, c } = tagsOf(a, hang), was = list.map((t)=>t.v.clone());
	list.forEach((t)=>{ t.fixed = !t.grp; });
	pushApart(list);
	list.forEach((t, i)=>{
		if(!t.grp){ return; }
		if(!t.v.equals(was[i])){ t.badge.position.copy(t.grp.worldToLocal(t.v.clone().multiplyScalar(t.r).add(c))); }
		pullStem(t.grp);
	});
}

/** 引线够到名牌的哪一处(同桌面版 layoutLabels) */
export const stemEnd = (p)=>[p.x * 0.55, p.y * 0.45, p.z * 0.55];

/** 引线拉到名牌底下;没挪就不写(写了会话就要把粗引线重建一遍) */
export function pullStem(grp){
	const t = grp.userData.tag, pos = t && t.stem && t.stem.geometry && t.stem.geometry.getAttribute('position');
	if(!pos){ return; }
	const p = t.badge.position, [x, y, z] = stemEnd(p);
	if(Math.abs(pos.getX(1) - x) + Math.abs(pos.getY(1) - y) + Math.abs(pos.getZ(1) - z) > 1e-3){ pos.setXYZ(1, x, y, z); pos.needsUpdate = true; }
}

/** 占着的几块(恒星名要绕开它们) */
export function tagBoxes(a, hang){
	return tagsOf(a, hang).list.map((t)=>({ yaw: Math.atan2(t.v.x, -t.v.z) / RAD, alt: Math.asin(Math.max(-1, Math.min(1, t.v.y))) / RAD, w: t.w, h: t.h }));
}

/** 还叠着的几对:[名字, 名字, 叠了几度](模拟头显与单测拿它核对) */
export function tagLaps(a, hang){
	if(!a.group){ return []; }
	const { list } = tagsOf(a, hang), name = (t)=>(t.grp ? t.grp.name : 'axis'), out = [];
	list.forEach((p, i)=>list.slice(i + 1).forEach((q)=>{ if(p.v.dot(q.v) < 0.5 || (!p.grp && !q.grp)){ return; } const o = lap(p, q); if(o.x > 0.05 && o.y > 0.05){ out.push([name(p), name(q), +Math.min(o.x, o.y).toFixed(2)]); } }));
	return out;
}
