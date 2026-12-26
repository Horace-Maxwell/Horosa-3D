// 指着的 / 选中的那一个旁边浮着的全息界面:准星、名牌、信息卡、引线。画什么由查看状态机(inspector)给,摆哪里见 hudLayout。
import * as THREE from 'three';
import { TAG_W, TAG_H, TAG_M, CARD_W, CARD_H, CARD_M, RETICLE_PX, drawTag, drawCard, drawReticle, onCardBody } from '../holo';
import { hudFrame, reticlePose, tagPose, cardPose, tagSide, cardSide, onPanel, wallPose, CARD_DEG } from '../hudLayout';
import { PANEL_M } from '../xrPanel';
import { createCardFollow, polar, place, glide, seenFrom, dirAngles, HOLD_CARD } from '../cardFollow';
import { add, scale, sub, norm, dot, cross, v3 } from '../vecMath';
import { canvasPlane } from './planes';

const UNIT = { width: 1, height: 1 };
const HOVER_DEG = 3.4;
const SELECT_DEG = 3.8;
const LOCK_DEG = 4.4;
const RAD = Math.PI / 180;
const HOLD_DEG = HOLD_CARD.deg;
// 卡心还在视线附近(转转眼睛、稍稍偏头就看得见)
const inSight = (h, gaze, p)=>{ const c = polar(h, p), q = seenFrom(dirAngles(gaze), c.yaw, c.alt); return Math.hypot(q.x / 70, q.y / 60) <= 1; };
const apart = (h, a, b)=>Math.acos(Math.max(-1, Math.min(1, dot(norm(sub(a, h)), norm(sub(b, h)))))) / RAD;
const STRAY = 20;
const OVER = 9999.5;       // 名牌、信息卡压在提示板与「菜单」前头(那两块离人更近,不另排次序会盖住卡上的字)

// up = 看着那颗星时的「上」:照竖直方向摆的话,星在头顶附近或脚下时板子偏到旁边就跟着歪,最多横过来
const put = (m, pos, sx, sy, h, up)=>{
	m.position.set(pos.x, pos.y, pos.z);
	m.scale.set(sx, sy, 1);
	m.up.set(up.x, up.y, up.z);
	m.lookAt(h.x, h.y, h.z);
	m.visible = true;
	if(m.updateMatrixWorld){ m.updateMatrixWorld(); }
};
const hide = (m)=>{ if(m){ m.visible = false; } };

export function createHud({ overlay, ins, aniso }){
	const tag = canvasPlane(TAG_W, TAG_H, TAG_M, (g)=>drawTag(g, ins.tag || {}), aniso);
	const card = canvasPlane(CARD_W, CARD_H, CARD_M, (g)=>{
		if(ins.layout){ drawCard(g, ins.card, ins.layout, ins.cardHover, ins.pressed); }
	}, aniso);
	[tag, card].forEach((m)=>{ if(m){ m.renderOrder = OVER; } });
	const hoverRet = canvasPlane(RETICLE_PX, RETICLE_PX, UNIT, (g)=>drawReticle(g, 'hover'), aniso);
	const selRet = canvasPlane(RETICLE_PX, RETICLE_PX, UNIT, (g, kind)=>drawReticle(g, kind || 'selected'), aniso);
	const leader = new THREE.Line(
		new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]),
		new THREE.LineBasicMaterial({ color: 0x6ee6ff, transparent: true, opacity: 0.75, depthTest: false }),
	);
	leader.renderOrder = 9998;
	leader.frustumCulled = false;      // 端点每帧都在变:不必每帧重算包围球
	[tag, card, hoverRet, selRet, leader].forEach((m)=>{ if(m){ m.visible = false; overlay.add(m); } });
	const st = { sideKey: null, side: 1, sideHand: null, sideDir: null };
	let ratio = 1;                     // 信息卡有内容的那一截占整张画布多少
	let pose = null;                   // 这一帧卡片摆成什么样:{ pos, k, w, h, up, to }
	const follow = createCardFollow(); // 手上拿着星时另一套摆法(见 cardFollow)
	// 摆法一下子变了(换边、让开面板、手刚从卡片上挪开、放回天上):从原来那儿滑过去,不闪。{ yaw, alt, r, deg, v* } = 离该在的地方还差多少
	const drift = { on: false, yaw: 0, alt: 0, r: 0, deg: 0, vy: 0, va: 0, vr: 0, vd: 0 };
	let how = null;                    // 上一帧是按什么摆的(边、让没让面板、放大镜)
	let stuck = false;                 // 上一帧停着没跟
	let dirWas = null;                 // 上一帧星在哪个方向
	let rush = 0;                      // 它每秒挪多少度(抹平过)
	let racing = false;
	let keyShown = null;               // 卡片上是哪一颗(换了一颗就直接摆到新的旁边,不从旧的那儿滑过去)
	let kindShown = null;
	let painted = false;               // 这一帧重画了卡片:同一帧里「菜单」就先不画(见 threeXR 的 stepPanel)
	// 卡片只显示有内容的那一截:板按比例缩短、贴图只取画布上面那一截(射线落点的 v 换回画布坐标见 cardUv)
	const fit = ()=>{
		ratio = ins.layout ? Math.min(1, Math.max(0.05, ins.layout.height / CARD_H)) : 1;
		const tex = card && card.material && card.material.map;
		if(tex && tex.repeat && tex.offset){
			tex.repeat.set(1, ratio);
			tex.offset.set(0, 1 - ratio);
		}
	};
	// 手正指着卡片时它原地不动(见 update);这时内容变长变短,只收放下沿 —— 上沿、字的大小与按钮的位置都不变
	const resize = (was)=>{
		if(!card.visible || !pose || ratio === was){ return; }
		const up = scale(pose.up, (was - ratio) * CARD_M.height * pose.k / 2);      // 上沿不动
		follow.shift(up);
		pose = { ...pose, pos: add(pose.pos, up), h: CARD_M.height * pose.k * ratio };
		card.scale.y = pose.k * ratio;
		card.translateY((was - ratio) * CARD_M.height * pose.k / 2);
		card.updateMatrixWorld();
	};
	const degOf = (r, k)=>2 * Math.atan(CARD_M.width * k / 2 / r) / RAD;
	// 从 at(世界位置、角宽)滑到以后每帧算出来的地方
	const slideFrom = (h, was, to)=>{
		const a = polar(h, was.pos), b = polar(h, to.pos), wrap = (x)=>((x % 360) + 540) % 360 - 180;
		Object.assign(drift, { on: true, yaw: wrap(a.yaw - b.yaw), alt: a.alt - b.alt, r: a.r - b.r, deg: degOf(a.r, was.k) - degOf(b.r, to.k), vy: 0, va: 0, vr: 0, vd: 0 });
	};
	const settle = (h, to, dt)=>{
		if(!drift.on){ return to; }
		if(!(dt > 0)){ drift.on = false; return to; }
		[drift.yaw, drift.vy] = glide(drift.yaw, 0, drift.vy, dt); [drift.alt, drift.va] = glide(drift.alt, 0, drift.va, dt);
		[drift.r, drift.vr] = glide(drift.r, 0, drift.vr, dt); [drift.deg, drift.vd] = glide(drift.deg, 0, drift.vd, dt);
		if(Math.hypot(drift.yaw, drift.alt) < 0.1 && Math.abs(drift.r) < 0.004 && Math.abs(drift.deg) < 0.05){ drift.on = false; return to; }
		const b = polar(h, to.pos), r = b.r + drift.r, pos = place(h, b.yaw + drift.yaw, Math.max(-85, Math.min(85, b.alt + drift.alt)), r);
		const k = 2 * r * Math.tan((degOf(b.r, to.k) + drift.deg) / 2 * RAD) / CARD_M.width;
		return { ...to, pos, k, w: CARD_M.width * k, h: CARD_M.height * k * ratio, to: add(to.to, sub(pos, to.pos)) };
	};
	// 引线接到卡片靠 at 那条边上、尽量与它一样高的地方
	const edge = (p, at, h)=>{
		const out = norm(sub(h, p.pos)), right = norm(cross(p.up, out)), d = sub(at, p.pos), x = dot(d, right), y = Math.max(-p.h * 0.46, Math.min(p.h * 0.46, dot(d, p.up)));
		return add(p.pos, add(scale(right, Math.sign(x || 1) * p.w / 2), scale(p.up, y)));
	};
	const covers = (h, star, p)=>{ const c = polar(h, p.pos), s = polar(h, star), q = seenFrom(c, s.yaw, s.alt), m = 2; return Math.abs(q.x) < Math.atan(p.w / 2 / c.r) / RAD + m && Math.abs(q.y) < Math.atan(p.h / 2 / c.r) / RAD + m; };
	const cardUv = (uv)=>(uv ? { u: uv.u, v: 1 - (1 - uv.v) * ratio } : null);
	const line = (a, b)=>{
		const p = leader.geometry.attributes.position;
		p.setXYZ(0, a.x, a.y, a.z);
		p.setXYZ(1, b.x, b.y, b.z);
		p.needsUpdate = true;
		leader.visible = true;
	};
	return {
		tag, card, hoverRet, selRet, leader,
		get pose(){ return card.visible ? pose : null; },
		cardUv,
		get ratio(){ return ratio; },
		get painted(){ return painted; },
		onBody: (uv)=>onCardBody(ins.layout, cardUv(uv).v),
		// 重新居中:记着的位置都是旧坐标里的
		recenter(){ follow.drop(); drift.on = false; how = null; pose = null; dirWas = null; rush = 0; racing = false; },
		// 卡片重新判放哪边(换了手按、换了一颗)
		reside(){ st.sideKey = null; },
		// h = 头位;aimOrigin() = 定卡片放哪边用的手的位置;aimed = 手正指着卡片(卡片原地不动:按钮不会从射线下跑掉);panel = 开着的菜单(null = 没开);gap = 卡片离星多少度(放大镜开着:让到镜框外头)
		// gaze = 视线方向;held = 选中的那颗正拿在手上:{ pos, radius, side }(见 holding.grip);press = 手刚捏下或换了指着的按钮;dt 秒(不给 = 当场摆好)
		// anchor = 卡片照哪儿摆(放回去的星还在往天上飞时给它的真位置,卡片不跟着小球一路扫过去);gazeYaw 见 cardFollow;bare = 走得太快,不圈它
		// wall = 面前开着的平面盘(见 flat/unfold 的 boardAt):卡片放在盘的外侧,星在哪半边就放哪边
		// through(p) = 放大镜开着时那一点显在镜面的哪儿(圈要套在镜里看见的那颗上);pull = { key, k } 正拽着的那颗拽了几成(圈跟着收紧)
		update({ h, aimOrigin, aimed, panel, gap, gaze = null, held = null, press = false, dt = 0, gazeYaw = null, anchor = null, bare = false, through = null, pull = null, blocked = false, wall = null }){
			painted = false;
			if(ins.dirty.tag && tag){
				tag.userData.repaint();
				ins.dirty.tag = false;
			}
			const sel = ins.selected;
			const shownAt = (p)=>(p && through ? through(p) : p);
			const squeeze = (key)=>(pull && pull.key === key ? 1 - 0.45 * pull.k : 1);
			const hp = shownAt(ins.hover && (!sel || ins.hover.key !== sel.key) ? ins.hoverPosition() : null);
			if(hp && hoverRet && tag){
				const f = hudFrame(h, hp);
				const r = reticlePose(f, HOVER_DEG * squeeze(ins.hover.key));
				put(hoverRet, r.pos, r.size, r.size, h, f.up);
				const t = tagPose(f, r.size, TAG_M, undefined, tagSide(f, card && card.visible ? card.position : null));
				put(tag, t.pos, t.k, t.k, h, f.up);
			}else{
				hide(hoverRet); hide(tag);
			}
			const sp = sel ? ins.selectedPosition() : null;
			if(!sp || !selRet || !card){
				hide(selRet); hide(card); hide(leader);
				st.sideKey = null;   // 关了再选同一颗(也许换了只手):重新判边
				follow.drop(); drift.on = false; how = null; pose = null;
				return;
			}
			const f = hudFrame(h, sp);
			const kind = ins.locked ? 'locked' : 'selected';
			if(kindShown !== kind){
				selRet.userData.repaint(kind);
				kindShown = kind;
			}
			const rp = shownAt(sp), rf = rp && rp !== sp ? hudFrame(h, rp) : f;
			const r = reticlePose(rf, (ins.locked ? LOCK_DEG : SELECT_DEG) * squeeze(sel.key));
			if(held || bare || !rp){ hide(selRet); }else{ put(selRet, r.pos, r.size, r.size, h, rf.up); }      // 拿在手上:不用再圈它
			if(ins.dirty.card){
				const was = ratio;
				card.userData.repaint();
				fit();
				resize(was);
				ins.dirty.card = false;
				painted = true;
			}
			if(!ins.layout){
				hide(card); hide(leader);
				return;
			}
			const over = panel ? { center: panel.position, width: PANEL_M.width, height: PANEL_M.height } : null, same = keyShown === sel.key, shown = card.visible && pose;
			keyShown = sel.key;
			if(held){
				const away = held.side === 'right' ? -1 : (held.side === 'left' ? 1 : (dot(sub(held.pos, h), norm(cross(gaze || f.dir, v3(0, 1, 0)))) > 0 ? -1 : 1));
				const c = follow.step({ head: h, gaze: gaze || norm(sub(held.pos, h)), ball: held.pos, radius: held.radius, away, gazeYaw, cardM: CARD_M, ratio, dt, aimed, press, frozen: !!ins.sliding, panel: over, from: shown && same && dt > 0 ? pose.pos : null, clear: gap ? gap + 13 : 0 });
				// 从星旁边(大、远)收到手边(小、近):角宽跟着远近变
				// 停下来以后大小就定了:人凑近看小字,字要真的变大
				const wide = (r, deg)=>2 * r * Math.tan(deg / 2 * RAD) / CARD_M.width, r0 = polar(h, c.pos).r;
				const want = c.moving ? wide(r0, HOLD_DEG + (CARD_DEG - HOLD_DEG) * Math.max(0, Math.min(1, (r0 - HOLD_CARD.dist) / (1.45 - HOLD_CARD.dist)))) : wide(HOLD_CARD.dist, HOLD_DEG), k = how === 'held' && shown && dt > 0 ? pose.k + (want - pose.k) * (1 - Math.exp(-dt / 0.1)) : want;
				pose = { pos: c.pos, k, w: CARD_M.width * k, h: CARD_M.height * k * ratio, up: c.up };
				pose.to = edge(pose, held.pos, h);
				drift.on = false; how = 'held'; stuck = false;
				put(card, pose.pos, pose.k, pose.k * ratio, h, pose.up);
				const out = norm(sub(pose.to, held.pos));
				line(add(held.pos, scale(out, held.radius * 1.15)), pose.to);
				return;
			}
			follow.drop();
			const fc = anchor ? hudFrame(h, anchor) : f;
			// 快放时月亮一秒绕小半圈:卡片跟着它绕着人转,看不成字还发晕。走得太快就停在原处、收起引线,慢下来再滑过去
			const pace = same && dt > 0 && dirWas ? Math.min(200, Math.acos(Math.max(-1, Math.min(1, dot(dirWas, fc.dir)))) / RAD / dt) : 0;
			rush += (pace - rush) * Math.min(1, dt / 0.25); dirWas = fc.dir;
			racing = rush > (racing ? 12 : 25);
			if(racing && shown && same && !(over && onPanel(h, pose.pos, pose.w, CARD_M.height * pose.k * ratio, over))){ stuck = true; put(card, pose.pos, pose.k, pose.k * ratio, h, pose.up); hide(leader); return; }      // 压着面板时先让开再停
			if(wall){ st.sideKey = null; st.side = dot(sub(sp, wall.P), wall.right) < 0 ? -1 : 1; }else{ cardSide(st, sel.key, fc, aimOrigin); }
			// 手正指着卡片:它原地不动(按钮不会从射线下跑掉)。星已经离它很远、它又不在眼前时除外 —— 不然天转过去了,它会一直停在背后。
			// 闲着的那只手也常常正对着卡片:面板打开时照样得让开,不然左半边的按钮全压在卡片底下。
			// 正在卡上的高度曲线上拖时不让:星跟着时刻走远了,一重摆卡片就从手底下跳走
			const beside = (p, star, eye)=>{ const q = { ...p, up: v3(0, 1, 0) }; q.to = edge(q, star, eye); return q; };
			const place1 = ()=>(wall ? beside(wallPose(fc, wall, CARD_M, ratio, st.side), sp, h) : { ...cardPose(fc, CARD_M, ratio, { side: st.side, gapDeg: gap, over }), up: fc.up });
			// 它正盖着那颗星:让开 —— 从菜单里找一颗星,手还对着卡片,星转过来就躲在卡片后头,怎么捏都捏不到。(摆的时候都在星的旁边:会盖着,一定是星挪过来了)
			// blocked = 手正对着这颗星伸过去,射线却被卡片截住了:换到另一边去
			const hides = shown && !wall && !ins.sliding && (blocked || covers(h, sp, pose));
			const near = !gaze || !shown || inSight(h, gaze, pose.pos) || apart(h, place1().pos, pose.pos) < STRAY;
			if(!aimed || !shown || hides || how === 'held' || (!near && !ins.sliding) || (over && !ins.sliding && onPanel(h, pose.pos, pose.w, CARD_M.height * pose.k * ratio, over))){
				const next = place1();
				const now = `${st.side}|${next.lifted ? 1 : 0}|${gap ? 1 : 0}`;
				if(!same){ drift.on = false; }
				if(shown && same && dt > 0 && (how !== now || stuck)){ slideFrom(h, pose, next); }
				how = now; stuck = false;
				pose = settle(h, next, dt);
				put(card, pose.pos, pose.k, pose.k * ratio, h, fc.up);
			}else{ stuck = true; }
			line(add(r.pos, scale(f.right, r.size * 0.5 * (st.side || 1))), pose.to);
		},
	};
}
