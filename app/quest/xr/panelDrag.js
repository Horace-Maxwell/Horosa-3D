// 抓着「菜单」挪:捏住板的空白处(标题那一条、按钮之间、板底下的横条)或用握把键抓住,板跟着射线走,一直正对着人;松手就停在那儿。
// 只有换算,不碰引擎。坐标用米、弧度(local-floor)。
//   抓的那一处一直在射线上,离人的远近不变(板绕着人滑,不会凑到脸前);手往前伸 / 往怀里收(手柄:摇杆前后)才推远 / 拉近。
//   握拳抓的(拳头攥起来射线就不稳了):拿「肩膀 → 手掌」当射线,point 不给 = 就抓在那条线穿过的地方(见 armRay)。
//   射线转过 slop 才开始挪(空手给得宽:捏下时射线自己会滑一两度):没点准按钮的一捏,板不会歪一下。空手松开前最后 BACK_S 那一点不算:捏着的手指一松,射线总会跳一下。
import { v3, add, sub, scale, norm, cross, dot, len } from './vecMath';

export const NEAR_M = 0.55, FAR_M = 2.2;         // 板心离眼多远
export const LOW = -55 * Math.PI / 180, HIGH = 40 * Math.PI / 180;      // 板心俯仰
export const SLOP = Math.cos(1.1 * Math.PI / 180);
export const PUSH = 2;                           // 手伸出去一厘米,板远两厘米
export const BACK_S = 0.08;
export const STAY_YAW = 35 * Math.PI / 180;      // 记着的偏向最多这么大:下回打开还在眼角以内
const SMOOTH_S = 0.05;
const CLIMB = 0.12;                              // 射线离板太斜、太近时点会飞得很远:一帧最多挪这么多(米)

const clamp = (x, a, b)=>Math.max(a, Math.min(b, x));
const wrap = (a)=>Math.atan2(Math.sin(a), Math.cos(a));
/** 板心相对人的方位:yaw 与面板摆位同一个约定(0 = −Z,往左为正),pitch 抬头为正 */
export function polarOf(head, p){ const d = sub(p, head), r = len(d) || 1e-6; return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(clamp(d.y / r, -1, 1)), dist: r }; }
export function pointAt(head, { yaw, pitch, dist }){ const c = Math.cos(pitch) * dist; return v3(head.x - Math.sin(yaw) * c, head.y + Math.sin(pitch) * dist, head.z - Math.cos(yaw) * c); }
export const within = (o)=>({ yaw: o.yaw, pitch: clamp(o.pitch, LOW, HIGH), dist: clamp(o.dist, NEAR_M, FAR_M) });
/** 正对着人的板:右、上(世界) */
function axes(head, p){ const out = norm(sub(head, p)), right = norm(cross(v3(0, 1, 0), out)); return { right, up: cross(out, right) }; }

/** 射线走到离人 r 远的那一处(手在这个球里头,只有一处);手伸到球外头去了:取射线上最近的一处 */
const spotOn = (ray, head, r)=>{ const d = norm(ray.direction), v = sub(ray.origin, head), b = dot(v, d), k = b * b - (dot(v, v) - r * r); return add(ray.origin, scale(d, Math.max(0.12, k > 0 ? -b + Math.sqrt(k) : -b))); };

export function createPanelDrag(){
	let g = null;      // { dir0, far 抓的那一处离人多远, reach0, off 抓的那一处离板心(右、上), at 板心, moved, past:[{ p, s }] }
	const lead = (ray, head)=>Math.hypot(ray.origin.x - head.x, ray.origin.z - head.z);      // 手伸出去多远:只看水平,抬手放手、转手腕都不算
	const wanted = (ray, head, far)=>{
		const spot = spotOn(ray, head, far);
		// 板心在抓的那一处旁边;板转着正对人,两步就够准
		let p = g.at;
		for(let i = 0; i < 2; i += 1){ const a = axes(head, p); p = sub(spot, add(scale(a.right, g.off.x), scale(a.up, g.off.y))); }
		return pointAt(head, within(polarOf(head, p)));
	};
	return {
		get on(){ return !!g; },
		/** 真挪起来了(过了 SLOP) */
		get moving(){ return !!g && g.moved; },
		/** 抓住。at = 板心,point = 射线落在板上的那一处 */
		begin(ray, head, at, on = null, slop = SLOP){
			const point = on || spotOn(ray, head, len(sub(at, head))), a = axes(head, at), d = sub(point, at);
			g = { dir0: norm(ray.direction), far: len(sub(point, head)), reach0: lead(ray, head), off: { x: dot(d, a.right), y: dot(d, a.up) }, at: { ...at }, slop, moved: false, past: [] };
		},
		/** 摇杆往前推 k 米(只推远拉近) */
		push(k){ if(g && k){ g.far = clamp(g.far + k, NEAR_M, FAR_M + 0.1); g.moved = true; } },
		/** 一帧。ray = null(手丢了)就停在原处。返回板心该在哪 */
		step(ray, head, dt){
			if(!g){ return null; }
			if(ray && dt > 0){
				const dir = norm(ray.direction), reach = lead(ray, head);
				if(!g.moved && (dot(dir, g.dir0) < g.slop || Math.abs(reach - g.reach0) > 0.03)){ g.moved = true; }      // 头上那两厘米由缓动补上,不跳
				if(g.moved){
					const to = wanted(ray, head, clamp(g.far + (reach - g.reach0) * PUSH, NEAR_M, FAR_M + 0.1)), d = sub(to, g.at), l = len(d), k = (1 - Math.exp(-dt / SMOOTH_S)) * (l > CLIMB ? CLIMB / l : 1);
					g.at = add(g.at, scale(d, k));
				}
			}
			g.past.forEach((x)=>{ x.s += dt; });
			g.past.unshift({ p: g.at, s: 0 });
			while(g.past.length > 1 && g.past[g.past.length - 1].s > BACK_S + 0.03){ g.past.pop(); }
			return g.at;
		},
		/** 松手:停在哪 { p, moved }。松手那一下把板带偏的不算 */
		end(){
			if(!g){ return null; }
			const back = g.past.find((x)=>x.s >= BACK_S) || g.past[g.past.length - 1], out = { p: g.moved ? (back ? back.p : g.at) : g.at, moved: g.moved };
			g = null;
			return out;
		},
		drop(){ g = null; },
	};
}

/** 肩膀(头下 0.22 米、往手那边 0.17 米)→ 手掌。right = 人的右手边 */
export const armRay = (head, right, palm, side)=>{ const s = add(head, v3(right.x * 0.17 * side, -0.22, right.z * 0.17 * side)); return { origin: { ...palm }, direction: norm(sub(palm, s)) }; };
/** 挪过以后记着:相对人面对的方向偏多少、多高、多远。下回打开、按 B 叫过来都照这个摆 */
export const stayOf = (head, headYaw, p)=>{ const o = within(polarOf(head, p)); return { yaw: clamp(wrap(o.yaw - headYaw), -STAY_YAW, STAY_YAW), pitch: o.pitch, dist: o.dist }; };
export const stayAt = (head, headYaw, stay)=>pointAt(head, { yaw: headYaw + stay.yaw, pitch: stay.pitch, dist: stay.dist });
