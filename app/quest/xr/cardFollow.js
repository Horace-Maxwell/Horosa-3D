// 手上拿着星时信息卡摆哪里。原来它跟着「星」摆:星在手上,卡片就挂在手底下(低头也看不全),开着「调整」时又被顶到面板上头(要抬头)。
// 现在:卡片停在手边、离头 0.7 米、差不多平视略低的地方,放在世界里不动(转头看它时它不跑);
// 视线离开它一阵子,或者它压着手上那颗了,才缓缓挪到看得见的地方。两边都试,挑压不着星、离视线近的那边。
// 纯数据:位置用会话世界坐标(右手系、米);角度一律度,yaw 正 = 右,alt 正 = 上。
import { v3, add, sub, len, norm } from './vecMath';

const R = Math.PI / 180, G = 180 / Math.PI;
export const HOLD_CARD = {
	dist: 0.70, deg: 26,           // 离头多远、多宽(最小的字正好 0.6°)
	gap: 3,                        // 卡边离球边
	comfort: -12, keep: 4,         // 卡心尽量在俯 12° 上下,同时球仍在卡片上下沿以内
	goalH: 22, goalV: 12,          // 挪过去时落在视线左右 / 上下这么多以内:连角上也要在下面那个椭圆里,不然到了又算出界、来回挪个不停
	least: 6, leastHit: 1.5,       // 要挪的不到这么多(压着球时):不挪
	near: 0.35, far: 1.0,          // 离头这个范围里都行:人凑近看小字时它不往后躲
	restH: 31, restV: 23,          // 卡心在视线周围这个椭圆里:不动
	clear: 21,                     // 没在看球:卡心离视线正中至少这么远,不糊在眼前
	wake: 0.25, wakeHit: 0.1, wakeRead: 0.6,      // 出了椭圆多久 / 压着球多久(正读着卡片时)才动
	aim: 1.2,                      // 手指着卡片:最多让它这样停多久
	smooth: 0.15, vmax: 220,       // 平滑时间(秒)、最快每秒多少度
	seen: 34,                      // 球离视线这么近 = 正看着球
	hand: 1.1,                     // 摆到拿着星的那只手那边要多担多少(手指、手掌会挡着卡片;背着手的那边看不见时才过去)
	eye: 0.032,                    // 半个瞳距(米):球比卡片近,两只眼看过去各偏一点,偏的那点也不能压着
	lift: 2,                       // 开着的面板:下沿至少高出它上沿这么多
};
const clamp = (x, a, b)=>Math.min(b, Math.max(a, x));
const wrap = (a)=>{ let x = a; while(x > 180){ x -= 360; } while(x < -180){ x += 360; } return x; };
export const polar = (head, p)=>{ const d = sub(p, head); return { r: len(d), yaw: Math.atan2(d.x, -d.z) * G, alt: Math.atan2(d.y, Math.hypot(d.x, d.z)) * G }; };
export const place = (head, yaw, alt, r)=>add(head, v3(Math.sin(yaw * R) * Math.cos(alt * R) * r, Math.sin(alt * R) * r, -Math.cos(yaw * R) * Math.cos(alt * R) * r));
export const dirAngles = (d)=>({ yaw: Math.atan2(d.x, -d.z) * G, alt: Math.atan2(d.y, Math.hypot(d.x, d.z)) * G });
// 从 c 那个方向看,(yaw, alt) 偏左右 / 上下多少度
export const seenFrom = (c, yaw, alt)=>{
	const dy = wrap(yaw - c.yaw) * R, a = alt * R, a0 = c.alt * R, cs = Math.sin(a0) * Math.sin(a) + Math.cos(a0) * Math.cos(a) * Math.cos(dy);
	if(cs <= 0.05){ return { x: 90 * Math.sign(dy || 1), y: 90 }; }
	return { x: Math.atan(Math.cos(a) * Math.sin(dy) / cs) * G, y: Math.atan((Math.cos(a0) * Math.sin(a) - Math.sin(a0) * Math.cos(a) * Math.cos(dy)) / cs) * G };
};
// 临界阻尼的跟随(不过冲)
export function glide(x, to, v, dt, smooth = HOLD_CARD.smooth, vmax = HOLD_CARD.vmax){
	const w = 2 / smooth, X = w * dt, e = 1 / (1 + X + 0.48 * X * X + 0.235 * X * X * X), ch = clamp(x - to, -vmax * smooth, vmax * smooth), tmp = (v + w * ch) * dt;
	return [x - ch + (ch + tmp) * e, (v - w * tmp) * e];
}
// 卡片多大:ratio = 有内容那一截占整张画布多少
export function cardSize(cardM, ratio){
	const c = HOLD_CARD, w = 2 * c.dist * Math.tan(c.deg / 2 * R), k = w / cardM.width, h = cardM.height * k * ratio;
	return { k, w, h, hw: c.deg / 2, hh: Math.atan(h / 2 / c.dist) * G };
}
const hits = (at, size, ball, margin)=>{ const q = seenFrom(at, ball.yaw, ball.alt); return Math.abs(q.x) < size.hw + ball.rad + margin && Math.abs(q.y) < size.hh + ball.rad + margin; };
// 开着的面板占的那一块(度):卡片放在 at 会压着它吗
const overPanel = (at, size, panel)=>!!panel && Math.abs(wrap(at.yaw - panel.yaw)) < panel.hw + size.hw && at.alt - size.hh < panel.top + 0.5;

// 卡心离视线左右多远以内算「看得见」。球越大、越低,卡片本来就得站得越远:这个范围跟着放宽,不然头一晃就出界、来回换边
const reach = (size, ball)=>Math.max(HOLD_CARD.restH, (size.hw + ball.rad + HOLD_CARD.gap) / Math.max(0.35, Math.cos(ball.alt * R)) + 9);

// 该挪到哪儿。side = 现在在哪边(1 右、-1 左),away = 背着手的那边,clear = 放大镜开着时卡心至少离视线多远
export function goal({ gaze, ball, size, side, away, panel = null, clear = 0 }){
	const c = HOLD_CARD, b = seenFrom(gaze, ball.yaw, ball.alt), off = Math.hypot(b.x, b.y), seen = off < c.seen && !clear, least = Math.max(c.clear, clear), most = Math.max(c.goalH, clear, size.hw + ball.rad + c.gap), restH = reach(size, ball);
	const one = (sd, push)=>{
		let alt = clamp(c.comfort, ball.alt - (size.hh - c.keep), ball.alt + (size.hh - c.keep));
		alt = clamp(clamp(alt, gaze.alt - c.goalV, gaze.alt + c.goalV), -58, 70);
		const cos0 = Math.max(0.35, Math.cos(alt * R)), sep = (size.hw + ball.rad + c.gap) / Math.max(0.35, Math.min(cos0, Math.cos(ball.alt * R)));      // 球比卡片低得多:同样的方位差在它那儿更窄
		let yaw = ball.yaw + sd * sep;
		if(!seen || push){
			yaw = gaze.yaw + clamp(wrap(yaw - gaze.yaw), -most / cos0, most / cos0);
			if(Math.abs(wrap(yaw - gaze.yaw)) * cos0 < least){ yaw = gaze.yaw + sd * least / cos0; }
		}
		if(overPanel({ yaw, alt }, size, panel)){ alt = Math.min(58, panel.top + c.lift + size.hh); }
		const q = seenFrom(gaze, yaw, alt), blocks = off > 12 && Math.abs(q.x) < size.hw + 5 && Math.abs(q.y) < size.hh + 5;
		const far = (q.x / restH) ** 2 + (q.y / c.restV) ** 2;
		return { yaw, alt, side: sd, cost: far + Math.max(0, far - 1.1) * 8 + (hits({ yaw, alt }, size, ball, 0.5) ? 20 : 0) + (sd === side ? 0 : 0.7) + (sd === away ? 0 : c.hand) + (blocks ? 0.6 : 0) + (push ? 0.15 : 0) };
	};
	let best = null;
	[side, -side].forEach((sd)=>(seen ? [false, true] : [false]).forEach((push)=>{ const g = one(sd, push); if(!best || g.cost < best.cost){ best = g; } }));
	return best;
}

// 一直跟着的那一份。step(in) 每帧一次:
//   head 头位、gaze 视线方向(单位向量)、ball 手上那颗的位置、radius 它的半径(米)、away 背着手的那边(1 / -1)、cardM / ratio 卡片大小、dt 秒
//   aimed 手正指着卡片、press 这只手刚捏下或换了指着的按钮(重新计时)、frozen 正在卡上拖曲线、panel 开着的面板 { center, width, height } 或 null
//   gazeYaw 人面朝哪边(度,右正):快看到头顶时视线方向算出来的方位乱转,用它
//   from 刚拿起来时卡片已经开着的位置(从那儿滑过来;null = 直接摆好)
// 返回 { pos, up, k, w, h, side, moving }
export function createCardFollow(){
	const st = { pos: null, side: 1, moving: false, goal: null, calm: null, out: 0, hit: 0, aimed: 0, vy: 0, va: 0, vr: 0, up: v3(0, 1, 0) };
	// 板子的「上」:平常照竖直摆;人仰头看到四十五度以上时慢慢换成那一眼的上方(快到天顶时竖直方向一挪就转圈,板子会横过来)。换的时候缓缓转,不闪
	const upOf = (yaw, alt)=>{ const y = yaw * R, a = alt * R; return v3(-Math.sin(y) * Math.sin(a), Math.cos(a), Math.cos(y) * Math.sin(a)); };
	const tilt = (yaw, alt, dt)=>{
		const { k = 0, eye = null } = st.goal || {}, u = upOf(yaw, alt), to = k ? v3(u.x + (eye.x - u.x) * k, u.y + (eye.y - u.y) * k, u.z + (eye.z - u.z) * k) : u, f = dt ? 1 - Math.exp(-dt / 0.12) : 1;
		st.up = norm(v3(st.up.x + (to.x - st.up.x) * f, st.up.y + (to.y - st.up.y) * f, st.up.z + (to.z - st.up.z) * f));
	};
	const step = ({ head, gaze, ball, radius = 0.035, away = 1, cardM, ratio = 1, dt = 0, aimed = false, press = false, frozen = false, panel = null, from = null, clear = 0, gazeYaw = null })=>{
		const c = HOLD_CARD, size = cardSize(cardM, ratio), g0 = Object.assign(dirAngles(gaze), gazeYaw === null ? null : { yaw: gazeYaw }), b0 = polar(head, ball), out = { k: size.k, w: size.w, h: size.h };
		const at = { yaw: b0.yaw, alt: b0.alt, rad: (Math.atan(radius / Math.max(0.15, b0.r)) + Math.max(0, Math.atan(c.eye / Math.max(0.15, b0.r)) - Math.atan(c.eye / c.dist))) * G };
		const restH = reach(size, at), across = clear ? Math.max(restH, clear + 6) : restH;
		let over = null;
		if(panel){ const p = polar(head, panel.center); over = { yaw: p.yaw, hw: Math.atan(panel.width / 2 / p.r) * G, top: p.alt + Math.atan(panel.height / 2 / p.r) * G }; }
		const want = (side)=>{ const x = clamp((Math.abs(g0.alt) - 45) / 25, 0, 1); return Object.assign(goal({ gaze: g0, ball: at, size, side, away, panel: over, clear }), { k: x * x * (3 - 2 * x), eye: upOf(g0.yaw, g0.alt) }); };
		if(!st.pos){
			const g = want(away);
			st.side = g.side; st.out = 0; st.hit = 0; st.aimed = 0; st.vy = 0; st.va = 0; st.vr = 0;
			st.pos = from || place(head, g.yaw, g.alt, c.dist);
			st.moving = !!from; st.goal = g;
			tilt(g.yaw, g.alt, 0);
			return Object.assign(out, { pos: st.pos, up: st.up, side: st.side, moving: st.moving });
		}
		const settled = ()=>{ const p = polar(head, st.pos); return { gaze: g0, ball: at, panel: !!over, hit: overPanel(p, size, over) || hits(p, size, at, 1) }; };
		const now = polar(head, st.pos), q = seenFrom(g0, now.yaw, now.alt);
		st.aimed = aimed && !press ? st.aimed + dt : 0;
		if(!st.moving && !frozen){
			const held = aimed && st.aimed <= c.aim && Math.hypot(q.x / 42, q.y / 34) <= 1;
			// 有的姿势怎么摆都不十全(两边都压着面板、都偏出去):停下来以后视线和手没怎么动,就别为了同一个毛病再挪
			const from = st.calm, turned = (a, b)=>{ const d = seenFrom(a, b.yaw, b.alt); return Math.hypot(d.x, d.y); }, same = !!from && turned(from.gaze, g0) < c.least && turned(from.ball, at) < c.least && from.panel === !!over;
			const near = (same || Math.hypot(q.x / across, q.y / c.restV) <= 1) && now.r > c.near && now.r < c.far;
			const onPanel = overPanel(now, size, over), hit = (onPanel || hits(now, size, at, 1)) && !(same && from.hit);
			// 停在拿着星的那只手这边(先前那边看不见才来的):没在读它时,过一会儿看看能不能回背着手的那边去
			const reading = Math.abs(q.x) < size.hw && Math.abs(q.y) < size.hh, behind = st.side !== away && !same && !reading;
			st.out = held || (near && !behind) ? 0 : st.out + dt * (near ? 0.4 : 1);
			st.hit = hit ? st.hit + dt : 0;
			if(st.out >= c.wake || st.hit >= (reading && !onPanel ? c.wakeRead : c.wakeHit)){
				const g = want(st.side), m = seenFrom(now, g.yaw, g.alt);
				if(!onPanel && now.r > c.near && now.r < c.far && Math.hypot(m.x, m.y) < (hit ? c.leastHit : c.least)){ st.out = 0; st.hit = 0; st.calm = settled(); }
				else { st.moving = true; st.goal = g; st.vy = 0; st.va = 0; st.vr = 0; }
			}
		}
		if(st.moving && !frozen){
			// 去处定了就不改:人转头来看它时,按新的视线重算会让它一直往旁边躲。那里已经看不见、压着球或面板了才重挑
			const w = seenFrom(g0, st.goal.yaw, st.goal.alt), fine = Math.hypot(w.x / across, w.y / c.restV) <= 1 && !hits(st.goal, size, at, 0.5) && !overPanel(st.goal, size, over);
			if(!fine){ st.goal = want(st.side); }
			const g = st.goal, to = now.yaw + wrap(g.yaw - now.yaw);
			st.side = g.side;
			let y, a, r;
			[y, st.vy] = glide(now.yaw, to, st.vy, dt);
			[a, st.va] = glide(now.alt, g.alt, st.va, dt);
			[r, st.vr] = glide(now.r, c.dist, st.vr, dt);
			st.pos = place(head, y, a, r);
			tilt(y, a, dt);
			if(Math.hypot((y - to) * Math.cos(a * R), a - g.alt) < 0.6 && Math.hypot(st.vy, st.va) < 4 && Math.abs(r - c.dist) < 0.02){ st.moving = false; st.out = 0; st.hit = 0; st.calm = settled(); }
		}
		return Object.assign(out, { pos: st.pos, up: st.up, side: st.side, moving: st.moving });
	};
	return { step, shift(d){ if(st.pos){ st.pos = add(st.pos, d); } }, drop(){ st.pos = null; st.moving = false; st.calm = null; }, get on(){ return !!st.pos; } };
}
