// 沉浸里的天空 · 快放时的星历。主仓一次取一长段(最长两千八百天),新的一段和手上那段大半重叠,每隔三四秒就解一大块、扔一大块,画面跟着一顿;
// 刚按下快放时手上只有前后几天,还得先等一段。这里按固定的格子取:每格 720 天,点距两天,一次一格,用不着的丢掉;人刚进来、停下来时先把眼前这格备好。
import { decodeBlock } from '../../../components/planetarium/sky/ephemeris';
import { fitPlan } from '../../engine/ephemEdge';

export const SPAN = 720, STEP = 2;
const ORIGIN = 2451545, KEEP = 6, AHEAD_S = 4, AGAIN_S = [5, 10, 20, 40, 60];
export const cellOf = (jd)=>Math.floor((jd - ORIGIN) / SPAN);

export class FarAhead{
	constructor(store, clock = ()=>performance.now()){
		this.store = store; this.clock = clock;
		this.cells = new Map();        // 第几格 → 数据
		this.busy = null;              // 正在取的那格
		this.sorry = new Map();        // 没取到的:{ tries, at }
		this.failed = null;
		this.dead = false;
	}

	find(jd){ return this.cells.get(cellOf(jd)) || null; }

	fetch(k){
		if(this.dead || this.busy !== null || this.cells.has(k)){ return null; }
		const sorry = this.sorry.get(k);
		if(sorry && this.clock() < sorry.at){ return null; }
		const from = ORIGIN + k * SPAN, fit = fitPlan({ from, to: from + SPAN, step: STEP });
		if(!fit){ return null; }       // 整格都在星历外头
		this.busy = k; this.failed = null;
		return this.store.fetcher(fit.from, fit.to, STEP).then((d)=>{
			this.busy = null;
			if(this.dead){ return; }
			this.cells.set(k, decodeBlock(d)); this.sorry.delete(k); this.failed = null;
			if(this.cells.size > KEEP){ let far = null; this.cells.forEach((b, i)=>{ if(far === null || Math.abs(i - k) > Math.abs(far - k)){ far = i; } }); this.cells.delete(far); }
			if(this.store.onChange){ this.store.onChange(); }
		}, (err)=>{
			this.busy = null;
			if(this.dead){ return; }
			const tries = (sorry ? sorry.tries : 0) + 1;
			this.sorry.set(k, { tries, at: this.clock() + AGAIN_S[Math.min(tries, AGAIN_S.length) - 1] * 1000 });
			this.failed = { message: `${(err && err.message) || err}`, jd: from };
			if(this.store.onChange){ this.store.onChange(); }
		});
	}

	// 从 jd 起、照 rate(天 / 秒)走 AHEAD_S 秒要用到的格子,缺的先取最近的那格
	ensure(jd, rate){
		const a = cellOf(jd), b = cellOf(jd + rate * AHEAD_S), way = b < a ? -1 : 1;
		for(let k = a; k !== b + way; k += way){ if(!this.cells.has(k)){ return this.fetch(k); } }
		return null;
	}

	// 人停着时备好眼前这格,再备近的那个邻居
	warm(jd){
		const k = cellOf(jd), near = jd - ORIGIN - k * SPAN > SPAN / 2 ? k + 1 : k - 1;
		return this.cells.has(k) ? (this.cells.has(near) ? null : this.fetch(near)) : this.fetch(k);
	}

	dispose(){ this.dead = true; this.cells.clear(); }
}
