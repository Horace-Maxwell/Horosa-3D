// 沉浸模式用的小向量 / 四元数运算(纯数据 {x,y,z} / {x,y,z,w},与 three.js / Babylon 无关,两边共用、可单测)。
// 四元数一律按右手系、主动旋转(q · v · q⁻¹);Babylon 那边需要时由调用方换手性。

export const v3 = (x = 0, y = 0, z = 0)=>({ x, y, z });
export const add = (a, b)=>v3(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a, b)=>v3(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a, k)=>v3(a.x * k, a.y * k, a.z * k);
export const dot = (a, b)=>a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b)=>v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const len = (a)=>Math.hypot(a.x, a.y, a.z);
export function norm(a){
	const l = len(a);
	return l > 0 ? v3(a.x / l, a.y / l, a.z / l) : v3(0, 0, -1);
}

export const QI = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

export function qmul(a, b){
	return {
		x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
		y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
		z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
		w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
	};
}

export function qconj(q){
	return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

export function qnorm(q){
	const l = Math.hypot(q.x, q.y, q.z, q.w) || 1;
	return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l };
}

export function qrot(q, v){
	// v' = q v q*,展开式(不建中间四元数)
	const tx = 2 * (q.y * v.z - q.z * v.y);
	const ty = 2 * (q.z * v.x - q.x * v.z);
	const tz = 2 * (q.x * v.y - q.y * v.x);
	return v3(
		v.x + q.w * tx + (q.y * tz - q.z * ty),
		v.y + q.w * ty + (q.z * tx - q.x * tz),
		v.z + q.w * tz + (q.x * ty - q.y * tx),
	);
}

export function qaxis(axis, angle){
	const a = norm(axis);
	const s = Math.sin(angle / 2);
	return { x: a.x * s, y: a.y * s, z: a.z * s, w: Math.cos(angle / 2) };
}

export const qyaw = (angle)=>qaxis(v3(0, 1, 0), angle);

// 把单位向量 from 转到 to 的最短旋转
export function qarc(from, to){
	const f = norm(from);
	const t = norm(to);
	const d = dot(f, t);
	if(d > 1 - 1e-9){
		return { ...QI };
	}
	if(d < -1 + 1e-9){
		// 反向:绕任一垂直轴转半圈(优先竖轴,天球不打滚)
		const ax = Math.abs(f.y) < 0.99 ? cross(f, v3(0, 1, 0)) : cross(f, v3(1, 0, 0));
		return qaxis(ax, Math.PI);
	}
	const c = cross(f, t);
	return qnorm({ x: c.x, y: c.y, z: c.z, w: 1 + d });
}

export function qslerp(a, b, t){
	let bx = b.x, by = b.y, bz = b.z, bw = b.w;
	let c = a.x * bx + a.y * by + a.z * bz + a.w * bw;
	if(c < 0){ c = -c; bx = -bx; by = -by; bz = -bz; bw = -bw; }
	if(c > 0.9995){
		return qnorm({ x: a.x + (bx - a.x) * t, y: a.y + (by - a.y) * t, z: a.z + (bz - a.z) * t, w: a.w + (bw - a.w) * t });
	}
	const th = Math.acos(c);
	const s = Math.sin(th);
	const ka = Math.sin((1 - t) * th) / s;
	const kb = Math.sin(t * th) / s;
	return { x: a.x * ka + bx * kb, y: a.y * ka + by * kb, z: a.z * ka + bz * kb, w: a.w * ka + bw * kb };
}

// 两个四元数之间的夹角(弧度)
export function qangle(a, b){
	const c = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
	return 2 * Math.acos(Math.min(1, c));
}

// 摆正:保留朝向、去掉俯仰与横滚(让物体自身的 up 回到竖直)
export function qlevel(q){
	const up = qrot(q, v3(0, 1, 0));
	return qnorm(qmul(qarc(up, v3(0, 1, 0)), q));
}

// 帧率无关的指数趋近系数:每秒趋近 rate 的比例
export function ease(dt, tau){
	return tau > 0 ? 1 - Math.exp(-Math.max(0, dt) / tau) : 1;
}

// 射线与方向的夹角(度)
export function angleDeg(a, b){
	const c = dot(norm(a), norm(b));
	return Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI;
}
