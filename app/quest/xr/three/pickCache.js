// 指向的结果按射线留着用:天文馆每帧对整张星表比夹角,头显实测占一帧的一成。
// 手柄拿稳时射线几乎不动 —— 方向偏不到 deg、起点挪不到 dist(米)、离上次算不到 maxAge 秒,就用上次的结果。
// 手不动而天在动(播放、转球、换时刻 / 开关图层):maxAge 一到照样重算(悬停名牌最多晚这么一下,
// 扣扳机那一下另外照实算,选中不受影响)。key 区分两只手(各留各的);widen 原样交给 pick(吸附放宽,各倍数各留各的)
export function pickCache(pick, { deg = 0.1, dist = 0.002, maxAge = 0.1, clock = null } = {}){
	const minCos = Math.cos(deg * Math.PI / 180);
	const now = clock || (()=>(typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000);
	const kept = new Map();   // key → [放宽倍数, 上次的射线与结果, …](一只手只用到两三种倍数)
	return (ray, key, widen = 1)=>{
		if(!ray || !ray.origin || !ray.direction){
			return pick(ray, widen);
		}
		const { origin: o, direction: d } = ray;
		const l = Math.hypot(d.x, d.y, d.z);
		if(!(l > 0)){
			return pick(ray, widen);
		}
		let row = kept.get(key);
		if(!row){ row = []; kept.set(key, row); }
		let e = null;
		for(let i = 0; i < row.length; i += 1){ if(row[i].widen === widen){ e = row[i]; break; } }
		const t = now();
		const x = d.x / l;
		const y = d.y / l;
		const z = d.z / l;
		if(e && t - e.t < maxAge && e.x * x + e.y * y + e.z * z >= minCos && Math.hypot(o.x - e.ox, o.y - e.oy, o.z - e.oz) < dist){
			return e.v;
		}
		if(!e){ e = { widen }; row.push(e); }
		e.x = x; e.y = y; e.z = z; e.ox = o.x; e.oy = o.y; e.oz = o.z; e.t = t;
		e.v = pick(ray, widen);
		return e.v;
	};
}
