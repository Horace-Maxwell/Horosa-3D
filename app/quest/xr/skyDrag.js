// 拖着太阳走 / 拖着月亮走(天文馆):捏住太阳沿它的日周弧拖 = 一天里的时刻跟着变;捏住月亮沿黄道拖 = 日期跟着变。
// 只管「手指着的方向 → 该挪多少时间」的换算,与引擎无关;预览、落定由天文馆那边做(planetariumSky.js)。
//   太阳:时角每小时走 15°。手指着的方向按「按下那一刻的时刻」换成赤经,赤经往西挪多少,时刻就往后挪多少(时角 = 恒星时 − 赤经)
//   月亮:相对同一钟点的天空,每天沿黄道往东走约 12.19°(恒星月 13.18° 减去太阳每天的 0.99°),整天整天地挪
export const SUN_DEG_PER_HOUR = 15;
export const MOON_DEG_PER_DAY = 12.19;
export const DRAG_START_DEG = 2;    // 手挪过这么多才算拖(点一下太阳照旧是看详情)
const MAX_STEP_DEG = 25;            // 一帧里跳得比这还多:追踪跳了 / 指到天极附近,不跟

const wrap180 = (a)=>((((a + 180) % 360) + 360) % 360) - 180;

// 射线落在天球上的哪个方向(单位向量,天球心在原点、半径 R):
// 人在球里(站在地面)取前方那个交点;人在球外(从外面看)取朝着人的那个交点;没碰到球取离球心最近的那点
export function skyPointDir(ray, R){
	if(!ray || !ray.origin || !ray.direction){
		return null;
	}
	const o = ray.origin;
	const dl = Math.hypot(ray.direction.x, ray.direction.y, ray.direction.z);
	if(!(dl > 0)){
		return null;
	}
	const d = { x: ray.direction.x / dl, y: ray.direction.y / dl, z: ray.direction.z / dl };
	const b = o.x * d.x + o.y * d.y + o.z * d.z;
	const c = o.x * o.x + o.y * o.y + o.z * o.z - R * R;
	const disc = b * b - c;
	let t;
	if(disc >= 0){
		const s = Math.sqrt(disc);
		t = c < 0 ? -b + s : -b - s;
		if(t < 0){ t = -b + s; }
	}
	if(!(t >= 0)){
		t = Math.max(0, -b);
	}
	const p = { x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t };
	const l = Math.hypot(p.x, p.y, p.z);
	return l > 0 ? { x: p.x / l, y: p.y / l, z: p.z / l } : d;
}

// 角度累计:一段段按最短弧加起来(跨 0° / 360° 不跳),挪过 startDeg 才算开始拖
export function createAngleDrag({ startDeg = DRAG_START_DEG } = {}){
	let last = null;
	let total = 0;
	let live = false;
	const out = { total: 0, live: false, started: false };
	return {
		reset(a){
			last = Number.isFinite(a) ? a : null;
			total = 0;
			live = false;
		},
		// a = 这一帧的角度(度);返回 { total, live, started(这一帧刚开始拖) }
		move(a){
			out.started = false;
			if(!Number.isFinite(a)){
				out.total = total;
				out.live = live;
				return out;
			}
			if(last === null){
				last = a;
			}
			const step = wrap180(a - last);
			last = a;
			if(Math.abs(step) <= MAX_STEP_DEG){
				total += step;
			}
			if(!live && Math.abs(total) >= startDeg){
				live = true;
				out.started = true;
			}
			out.total = total;
			out.live = live;
			return out;
		},
	};
}

// 累计角度 → 时间:太阳按小时(到分钟),月亮按整天
export function sunHours(totalDeg){
	return Math.round(totalDeg / SUN_DEG_PER_HOUR * 60) / 60;
}
export function moonDays(totalDeg){
	return Math.round(totalDeg / MOON_DEG_PER_DAY);
}

// 拖动时显示的挪了多少:「+3 时 20 分」「−2 天」
export function shiftText(kind, amount, L){
	const t = (zh, en)=>(L ? L(zh, en) : zh);
	if(kind === 'moon'){
		const n = Math.round(amount);
		const s = n > 0 ? '+' : (n < 0 ? '−' : '±');
		return t(`${s}${Math.abs(n)} 天`, `${s}${Math.abs(n)} d`);
	}
	const m = Math.round(Math.abs(amount) * 60);
	const s = amount > 0 ? '+' : (amount < 0 ? '−' : '±');
	const h = Math.floor(m / 60);
	const mm = m % 60;
	return h
		? t(`${s}${h} 时 ${mm} 分`, `${s}${h} h ${mm} min`)
		: t(`${s}${mm} 分`, `${s}${mm} min`);
}
