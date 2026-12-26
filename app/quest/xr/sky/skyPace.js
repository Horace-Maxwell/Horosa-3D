// 沉浸里的天空 · 走多快、怎么走。
// 一天一秒以下:天照实转。一天一秒以上(和「一天一步」):照实转的话整片天飞转、昼夜狂闪;原来的办法是攒够一整天跳一下,
// 看着一顿一顿,月亮一跳十几度。现在有两个钟:
//   引擎的时刻 e.jd —— 永远是真的一刻,而且那一刻的天正好是按住的这个样子(一次挪整个恒星日)。读它的地方(加一天、起盘、换地方、高度曲线)都不用管快放。
//   flow —— 日月行星的钟,照流速平滑地走,离 e.jd 不到半天。画面 = 按住的星空 + flow 那一刻的日月行星(见 skyHost 的 heldScene)。
// 停下来(或调慢):e.jd 已经落定,不再动;日月行星用 SETTLE_S 滑到那一刻,才放开星空。
import { norm360, wrap180 } from '../../../components/planetarium/sky/vec';

export const SIDEREAL_DAY = 0.99726957;    // 一个恒星日多少天
export const TURN = 360.98564736629;       // 天一天转多少度
export const HELD_FROM = 0.999;            // 流速(天 / 秒)到这么快:按住星空
export const DAYS_A_SECOND = 5;            // 一天一步:一秒走几个恒星日(匀着走,不走走停停)
const RAMP_S = 0.3;                        // 起步、换档多久到位(加速越短越不晕)
const SETTLE_S = 0.35;
const PATIENCE_S = 0.3;                    // 星历没到:停这么久才说「正在取」
const smooth = (t)=>{ const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

export class SkyPace{
	constructor(engine){
		this.e = engine;
		this.lst = null;          // 按住的那片天:本地恒星时(度)。null = 没按住
		this.flow = null;         // 日月行星走到哪一刻
		this.stepping = 0;        // 一天一步:1 往后,-1 往前,0 没有
		this.real = 0;            // 此刻真正的流速(天 / 秒),起步与换档时慢慢变
		this.ramp = null;         // { from, to, t }
		this.slide = null;        // { from, t }
		this.lack = 0;
	}

	get fast(){ return !!this.stepping || Math.abs(this.e.rate) >= HELD_FROM; }

	get held(){ return this.lst !== null; }

	// 要走多快(天 / 秒)
	get rate(){ return this.stepping ? this.stepping * DAYS_A_SECOND * SIDEREAL_DAY : this.e.rate; }

	// 天每秒转多少度(按住了 = 0)
	get spin(){ return this.held ? 0 : Math.abs(this.real) * TURN; }

	// 那一刻的本地恒星时;没有星历 = null
	lstAt(jd){ const { store, observer } = this.e, s = store.find(jd) ? store.at(jd) : null; return s && Number.isFinite(s.gast) ? norm360(s.gast + observer.lon) : null; }

	// 离 jd 最近的、天正好转到这个样子的那一刻
	whole(jd, lst){ const at = this.lstAt(jd); return at === null ? null : jd + wrap180(lst - at) / TURN; }

	eased(rate, dt){
		if(!this.ramp || this.ramp.to !== rate){ this.ramp = { from: this.real, to: rate, t: 0 }; }
		const r = this.ramp;
		r.t += dt;
		this.real = r.t >= RAMP_S ? r.to : r.from + (r.to - r.from) * smooth(r.t / RAMP_S);
		return this.real;
	}

	// 那一刻有没有星历;没有就去要,等久了说一声。到了接着走,不攒着
	ready(jd, rate, dt){
		const { e } = this;
		e.store.ensure(jd, rate);
		if(e.store.find(jd)){ this.lack = 0; if(e.state !== 'ready' && e.status){ e.status('ready'); } return true; }
		this.lack += dt;
		if(e.status && (e.store.failed || this.lack > PATIENCE_S)){ e.status(e.store.failed ? 'failed' : 'loading'); }
		return false;
	}

	// 一帧。返回 true = 时刻由这里管(引擎这一帧别再走);dt 秒,系统菜单盖着 = 0
	step(dt){
		const { e } = this;
		if(e.jd === null){ return false; }
		if(this.fast){
			if(!this.held){ if(!this.ready(e.jd, this.rate, dt)){ return true; } this.lst = this.lstAt(e.jd); this.flow = e.jd; if(!this.held){ return true; } }
			this.slide = null;
			if(!dt){ return true; }
			const next = this.flow + this.eased(this.rate, dt) * dt;
			if(this.ready(next, this.rate, dt)){ this.flow = next; e.jd = this.whole(next, this.lst); }
			return true;
		}
		if(this.held){ this.settle(dt); return true; }
		if(!e.rate){ this.real = 0; this.ramp = null; return false; }
		if(dt){ this.eased(e.rate, dt); }
		return false;
	}

	// 慢档:引擎自己走,这一帧让它走几成
	share(){ const { rate } = this.e; return rate ? this.real / rate : 1; }

	// 停下来、调慢了:日月行星滑到 e.jd 那一刻,滑到了才放开星空
	settle(dt){
		const { e } = this;
		if(!this.slide){ this.slide = { from: this.flow, t: 0 }; this.ramp = null; this.real = 0; }
		if(!dt){ return; }
		// 走到星历的边上、下一段又没取到:e.jd 可能在边外半天。往里挪一个恒星日,天还是这个样子
		if(e.store.failed && !e.store.find(e.jd)){ const back = e.jd + Math.sign(this.flow - e.jd) * SIDEREAL_DAY; if(e.store.find(back)){ e.jd = back; this.slide.from = this.flow; } }
		if(!this.ready(e.jd, 0, dt)){ return; }
		const s = this.slide;
		s.t += dt;
		if(s.t < SETTLE_S){ this.flow = s.from + (e.jd - s.from) * smooth(s.t / SETTLE_S); return; }
		this.release();
		if(e.need){ e.need(); }      // 快放用的星历两天一点,停下来换成细的
		if(e.tick){ e.tick(true); }
	}

	// 放开(停稳了;换时刻、换地方、退出沉浸之前也是):e.jd 本来就是真的一刻,什么都不用挪
	release(){ this.lst = null; this.flow = null; this.slide = null; this.ramp = null; this.real = 0; this.lack = 0; this.e.sceneOf = null; }
}
