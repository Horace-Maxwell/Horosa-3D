// 浑天仪(立体)· 字的避让。规矩与桌面版(components/astro3d/skyball/labels.js)一样:重的先占位,压着别的字就换边,实在没地方就不写;
// 不同的是「画面」换成了从头的位置看出去的方向:头转到哪边都不必重排,只有天动了、人走开了、球转了才重来。纯计算,不碰画面。
const CELL = 0.16;

const dot = (a, b)=>a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b)=>[a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a)=>{ const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** 看着 l 方向时字的右与上。站在球心:横平竖直,快看到头顶、脚下时改用头自己的上方向,免得打转;从外面看(axis = 头到球心):一律照球心那个方向摆平(与 signs.js 着色器里同一式) */
export function uprightAt(l, headUp, axis){
	const f = axis || l, k0 = Math.min(1, Math.max(0, (Math.abs(f[1]) - 0.94) / 0.045)), k = k0 * k0 * (3 - 2 * k0), lv = unit([-f[0] * f[1], 1 - f[1] * f[1], -f[2] * f[1]]);
	const r = cross(f, [lv[0] + (headUp[0] - lv[0]) * k, lv[1] + (headUp[1] - lv[1]) * k, lv[2] + (headUp[2] - lv[2]) * k]), n = dot(r, l), right = unit([r[0] - l[0] * n, r[1] - l[1] * n, r[2] - l[2] * n]);
	return [right, cross(right, l)];
}

export class Board{
	constructor(){ this.kept = new Map(); }

	/**
	 * view = { head, center, headUp, unit(一个字像素合多少弧度), inside, at(item 的坐标系, 点) → 世界坐标, plate(可选:挡视线的地平环,(方向, 距离) → 挡不挡), cone(可选:只要这个方向附近的,{ dir, cos }) }
	 * items 每个 = { id, frame, at:[[x,y,z]…], w, h(半宽、半高,字像素), pri, spots, gap, facing(朝着人几成才写), far(背面时的浓淡,0 = 不写), free(不分正反面), must, once, ref }
	 */
	begin(view, items, blocks){
		this.view = view;
		this.grid = new Map();
		this.boxes = [];
		this.done = new Set();
		this.out = [];
		this.i = 0;
		let most = 0;
		items.forEach((g)=>{ most = Math.max(most, g.w, g.h); });
		this.reach = most * view.unit;
		(blocks || []).forEach((b)=>{ const l = this.look(b.at); if(l){ this.block(l.d, b.r / l.far, b.r / l.far); } });
		// 上一回写着的稍稍加重:两块字一样重时不来回换
		this.items = items.map((g, k)=>({ g, rank: g.pri + (this.kept.has(g.id) ? 0.4 : 0) - k * 1e-5 })).sort((a, b)=>b.rank - a.rank);
		return this;
	}

	look(p){ const h = this.view.head, v = [p[0] - h[0], p[1] - h[1], p[2] - h[2]], far = Math.hypot(v[0], v[1], v[2]); return far > 1e-6 ? { d: [v[0] / far, v[1] / far, v[2] / far], far } : null; }

	block(d, hw, hh, axes){
		const [right, up] = axes || uprightAt(d, this.view.headUp, this.view.axis), b = [d, right, up, hw, hh], r = Math.max(hw, hh) + this.reach, lo = d.map((x)=>Math.floor((x - r) / CELL)), hi = d.map((x)=>Math.floor((x + r) / CELL));
		this.boxes.push(b);
		for(let x = lo[0]; x <= hi[0]; x += 1){ for(let y = lo[1]; y <= hi[1]; y += 1){ for(let z = lo[2]; z <= hi[2]; z += 1){ const k = (x + 64) * 16384 + (y + 64) * 128 + z + 64, l = this.grid.get(k); if(l){ l.push(b); } else { this.grid.set(k, [b]); } } } }
		return b;
	}

	free(d, right, up, hw, hh){
		const l = this.grid.get((Math.floor(d[0] / CELL) + 64) * 16384 + (Math.floor(d[1] / CELL) + 64) * 128 + Math.floor(d[2] / CELL) + 64);
		return !l || !l.some((b)=>{ const v = [b[0][0] - d[0], b[0][1] - d[1], b[0][2] - d[2]]; return Math.abs(dot(v, right)) < hw + b[3] && Math.abs(dot(v, up)) < hh + b[4]; });
	}

	// 锚点此刻看得见吗:返回浓淡(0 = 不写)
	seen(g, p, l){
		const { center, inside } = this.view;
		if(g.free){ return 1; }
		const n = unit([p[0] - center[0], p[1] - center[1], p[2] - center[2]]);
		if(inside){ return n[1] > (g.low === undefined ? -0.004 : g.low) ? 1 : (g.far || 0); }
		return -dot(n, l.d) > (g.facing === undefined ? 0.04 : g.facing) ? 1 : (g.far || 0);
	}

	// 被宽环切掉半截的字不如不写:中间、两头、上下都要看得见
	cut(d, axes, hw, hh, far){
		const { plate } = this.view, [r, u] = axes;
		return plate(d, far) || plate(unit([d[0] + r[0] * hw, d[1] + r[1] * hw, d[2] + r[2] * hw]), far) || plate(unit([d[0] - r[0] * hw, d[1] - r[1] * hw, d[2] - r[2] * hw]), far) || plate(unit([d[0] + u[0] * hh, d[1] + u[1] * hh, d[2] + u[2] * hh]), far) || plate(unit([d[0] - u[0] * hh, d[1] - u[1] * hh, d[2] - u[2] * hh]), far);
	}

	/** 往下排,到 until(毫秒时刻)为止;返回排完没有 */
	step(until, now){
		const { view } = this, U = view.unit;
		while(this.i < this.items.length){
			if(until !== undefined && (this.i & 7) === 7 && now() > until){ return false; }
			const { g } = this.items[this.i];
			this.i += 1;
			if(g.once && this.done.has(g.once)){ continue; }
			const spots = g.spots || SAME, hw = g.w * U, hh = g.h * U, had = this.kept.get(g.id), n = g.at.length * spots.length;
			let hit = null, first = null, clear = null;
			for(let t = had ? -1 : 0; t < n && !hit; t += 1){
				const a = t < 0 ? had[0] : Math.floor(t / spots.length), s = spots[t < 0 ? had[1] : t % spots.length], at = g.at[a];
				if(!at || !s){ continue; }
				const p = view.at(g.frame, at), l = this.look(p);
				if(!l || (view.cone && dot(l.d, view.cone.dir) < view.cone.cos)){ continue; }
				const show = this.seen(g, p, l);
				if(!show){ continue; }
				const axes = uprightAt(l.d, view.headUp, view.axis), x = s[0] * (g.w + (g.gap || 0)), y = -s[1] * (g.h + (g.gap || 0)), d = unit([0, 1, 2].map((i)=>l.d[i] + (axes[0][i] * x + axes[1][i] * y) * U));
				const put = { g, a, s: t < 0 ? had[1] : t % spots.length, x, y, d, axes, hw, hh, show, far: l.far };
				if(!first){ first = put; }
				if(!g.over && view.plate && this.cut(d, axes, hw, hh, l.far)){ continue; }
				if(!clear){ clear = put; }
				if(this.free(d, axes[0], axes[1], hw, hh)){ hit = put; }
			}
			// 非写不可的:宁可压着别的字,也不让圈把它切掉一半
			if(!hit){ if(!g.must || !first){ continue; } hit = clear || first; }
			this.block(hit.d, hw, hh, hit.axes);
			if(g.once){ this.done.add(g.once); }
			this.out.push(hit);
		}
		this.kept = new Map(this.out.map((h)=>[h.g.id, [h.a, h.s]]));
		this.shown = this.out;      // 排到一半的那份不拿去认字
		return true;
	}

	/** 射线(世界:起点 o、方向 d)压着哪块字。字立在它锚点那么远的地方,从手里看过去的偏角与从头看不同 */
	under(o, d, more = 0){
		const h0 = this.view.head;
		let best = null, near = Infinity;
		(this.shown || []).forEach((h)=>{
			if(!h.g.ref){ return; }
			const v = [h0[0] + h.d[0] * h.far - o[0], h0[1] + h.d[1] * h.far - o[1], h0[2] + h.d[2] * h.far - o[2]], face = dot(d, h.d), t = dot(v, h.d) / (face || 1e-9);
			if(face < 0.3 || t <= 0){ return; }
			// 射线穿过字牌那个平面的一点,离字心横竖各差多少(米)→ 换成角度
			const q = [d[0] * t - v[0], d[1] * t - v[1], d[2] * t - v[2]], x = (Math.abs(dot(q, h.axes[0])) - h.hw * h.far) / t, y = (Math.abs(dot(q, h.axes[1])) - h.hh * h.far) / t, off = Math.max(x, y);
			if(off < more && off < near){ near = off; best = h.g.ref; }
		});
		return best;
	}
}
const SAME = [[0, 0]];
