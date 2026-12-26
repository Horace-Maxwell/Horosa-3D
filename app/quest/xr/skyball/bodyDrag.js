// 浑天仪:捏住太阳沿天空拖 = 改时刻,捏住月亮拖 = 改日期。手势与换算同天文馆(见 ../skyRigClock.js、../skyDrag.js),
// 这里只交代:射线落在这颗球的哪一处、那一处在哪个赤经黄经、时刻怎么拨。
import { applyT, toSpherical } from '../../../components/planetarium/sky/vec';
import { createClockDrag } from '../skyRigClock';
import { fromObject, toObject } from './frames';

const D = (a, b)=>a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** services() = 会话给的那一套(进沉浸后才有);返回 { down(press), cancel(), live } */
export function createBodyDrag({ arm, drive, services }){
	const { e } = arm;
	let from = null, base = null;      // 按下那一刻的天与球的摆法;拖起来时离起盘几小时
	const spot = (w, dir)=>arm.toLocal.call(from, w, dir);
	const rayOf = (ray)=>{ const o = spot([ray.origin.x, ray.origin.y, ray.origin.z], false), v = spot([ray.direction.x, ray.direction.y, ray.direction.z], true), l = Math.hypot(v[0], v[1], v[2]) || 1; return { o, d: [v[0] / l, v[1] / l, v[2] / l] }; };
	const say = ()=>e.clock().format('YYYY-MM-DD HH:mm');
	const drag = createClockDrag({
		get svc(){ return services() || {}; },
		geo: {
			frame(){ from = e.now ? { world: Array.from(arm.world), scale: arm.scale, eqToHor: e.now.eqToHor, eclToHor: e.now.eclToHor } : null; return from; },
			angles: (h, f0)=>({ ra: toSpherical(applyT(f0.eqToHor, h))[0], lon: toSpherical(applyT(f0.eclToHor, h))[0] }),
			clock: {
				begin(){ e.stop(); if(drive.seeking !== null){ drive.seek(drive.seeking, true); } base = { at: e.offset }; return base; },
				preview(b, hours){ e.scrub(b.at + hours); return say(); },
				commit(hours){ e.setOffset(base.at + hours); return true; },
				cancel(){ if(base){ e.setOffset(base.at); } },
			},
		},
		// 射线碰着球面的哪一处:站在球里取前头那一处,从外面看取按下时那颗星所在的那一侧;擦着球边过去的取最近的一处
		skyDir(ray, far){
			if(!from || !ray || !ray.direction){ return null; }
			const { o, d } = rayOf(ray), b = D(o, d), c = D(o, o) - 1, h = b * b - c, t = h < 0 ? -b : (c < 0 || far ? -b + Math.sqrt(h) : -b - Math.sqrt(h)), p = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t], l = Math.hypot(p[0], p[1], p[2]);
			return l > 1e-6 && t > 0 ? fromObject([p[0] / l, p[1] / l, p[2] / l]) : null;
		},
		ball: ()=>!arm.inside,
		behind(at, ray){ if(!at || !from){ return false; } const { o } = rayOf(ray), p = toObject(at); return D(p, [p[0] - o[0], p[1] - o[1], p[2] - o[2]]) > 0; },
		sky: { seen: ({ id })=>(e.now && e.now.byId[id] ? e.now.byId[id].hor : null) },
		say: (text, s, lazy)=>{ const v = services(); if(v){ v.say(text, s, lazy); } },
		sound: (k)=>{ const v = services(); if(v && v.sounds){ v.sounds.play(k); } },
		refresh: ()=>{ const v = services(); if(v){ v.refreshPanel(); } },
	});
	return {
		down(press){
			if(arm.away || e.measure || !e.now){ return null; }
			// 黄极朝上从外面看时黄道钉着不动、转的是地平:太阳不跟着手走,不给拖
			if(!arm.inside && e.set.up === 'ecliptic' && press.obj && press.obj.key === 'b:Sun'){ return null; }
			return drag.down(press);
		},
		cancel: ()=>drag.cancel(),
		get live(){ return drag.live; },
	};
}
