// 浑天仪(立体)· 时刻。用的就是页面上那台引擎(SkyBallEngine:命盘、星历、设置都在它身上),沉浸期间只是换由头显的帧循环推它:
// 平面画布停画,走时照它自己的规矩(换盘时从旧时刻转过来、播放时星历没到就等)。退出时原样放回,平面那边接着用。
import { blockPlan } from '../../../components/planetarium/sky/ephemeris';
import { timeAt } from '../../../components/planetarium/sky/observer';
import { momentInRange } from '../../questProfile';
import { shadowMethods } from '../xrSupport';
import { DayJob } from './dayTable';
import { trailAt, trailHalf, BLOCK } from './moving';
import { TOLD, giveBack, quiet, takeOver } from './hush';

const smooth = (t)=>1 - ((1 - t) ** 3);
const DAY_MS = 0.4;                     // 当天的升落:一帧最多算这么久
const AGAIN_S = 3, TRIES = 3;           // 星历没取到:隔几秒再问、问几回
const TURN = 360.98564736629;           // 天一天转多少度(同 chartSky)
const STAR_H = 24 * 360 / TURN;         // 一个恒星日几小时
const FAST = 0.999;                     // 一天一秒以上 = 快放
const HAIR = 1e-5;                      // 小时。正好 0 = 命盘那一刻,星体按命盘的数钉着;快放要它们走,错开一丝
const SWEEP = 30;                       // 度。人站在球里,一次转过这么多就不平着扫
const YEAR = 150;                       // 天。快放时前后一年的星历:走到离它中点最多这么远就重取
const LABELS = 40;                      // 天 / 秒。快过这个,日行迹上的年月来不及看:只转那条线,不再取
const FOLLOW = 30;                      // 度 / 秒。人站在球里拖时间:天跟着手走,最多这么快(= 不钉天的最快一档播放)
const REST_S = 0.3;                     // 手停下来这么久,暗着的画面才亮回来:拖一下只暗一次
const WAIT_S = 1;                       // 等画面暗下来最多这么久
const GONE_S = 0.6;                     // 秒。没量过以前,当前后一年的星历要这么久才取得回来
const SLIDE_MS = 300;                   // 换盘时从旧时刻转过来:桌面版 620,戴着头显等它转完嫌慢
const BLINK = 25;                       // 度 / 秒。两颗星相对走得比这快,相位线亮不到半秒就没
/** 正在快放:整片天飞转、昼夜一秒闪几回,人会晕(对光敏的人有危险)—— 天钉着,只有日月行星走(与天文馆同一条规矩) */
export const leaping = (e)=>!!e.playing && Math.abs(e.rate()) >= FAST;
// 头显版的星历只到这两头(见 questProfile):离得远的不必细算
const EDGE = [2159400, 2816760];
/** 离起盘 h 小时的那一刻,头显版看得到吗 */
export function reaches(e, h){ const jd = e.sky.jd + h / 24; return (jd > EDGE[0] && jd < EDGE[1]) || momentInRange(timeAt(jd, e.sky.base)); }
const clockNow = ()=>(typeof performance !== 'undefined' ? performance.now() : Date.now());

export class Drive{
	constructor(engine){
		this.e = engine;
		this.told = new Set();
		this.stale = true;
		this.inside = false;            // 人站在球里(每帧由外头告诉)
		this.dip = null;                // 请画面先暗一下:每帧问一次,返回 true = 这一刻看不见了,可以动
		this.hold = null;               // 快放时天停在哪:{ sky, at(按下时离起盘几小时) }
		this.ahead = 0;                 // 日月行星比那片天多走了几天
		this.near = { at: (jd)=>this.store.at(jd + this.ahead) };
		this.goal = null;               // 正拖着时间:要去离起盘几小时(见 seek)
		this.lag = GONE_S;              // 前后一年的星历多久取得回来(秒):照上一回的算
		this.starMiss = 0; this.starRest = 0;
	}

	begin(){
		const e = this.e;
		takeOver(e).forEach((t)=>this.told.add(t));      // 换模块时它可能正歇着(见 hush.js):先放回原样再接手
		quiet(e);
		const nothing = ()=>{}, { moment, setOffset, scrub } = e;
		this.real = moment;
		this.undo = shadowMethods(e, {
			moment: (force)=>this.moment(force),
			setOffset: (h)=>{ this.goal = null; if(!this.allowed(h)){ return; } this.hold = null; setOffset.call(e, h); },      // 指定了时刻:天照那一刻摆
			scrub: (h)=>{ if(!this.allowed(h)){ return; } this.hold = null; scrub.call(e, h); },
			frame: nothing, paint: nothing, fade: nothing, resize: nothing, drain: nothing, pass: nothing, tick: nothing, warmWords: nothing,
			invalidate: ()=>{ this.stale = true; },
			// 桌面版闲下来一口气算完一天的升落,那几十毫秒里头显一帧也出不来:只记下要哪天,每帧算一小段(见 almanac)
			wantDay: (from)=>{ const d = e.day; if(d && d.sky === e.sky && Math.abs(d.from - from) < 1e-6){ return d.table; } this.dayOf = from; return null; },
			// 页面右栏、时间条不必一秒几次跟着重渲:记下有过哪几类动静,退出时一次补齐
			emit: (type)=>{ this.told.add(type); if(type === 'data'){ this.stale = true; } if(this.onTell){ this.onTell(type); } },
		});
		return this;
	}

	end(){
		if(!this.undo){ return; }
		this.undo(); this.undo = null;
		const e = this.e;
		giveBack(e);
		if(!e.alive){ return; }
		e.last = 0;
		if(this.hold){ this.hold = null; e.moment(true); }
		TOLD.forEach((t)=>{ if(this.told.has(t) || t === 'tick'){ e.emit(t); } });
		this.told.clear();
		e.resize(); e.invalidate();
	}

	// 出了头显版看得到的年代:不去,说一声
	allowed(h){
		const e = this.e, now = clockNow();
		if(!e.sky || !Number.isFinite(h) || reaches(e, h)){ return true; }
		if(this.onFail && !(now - this.barred < 3000)){ this.barred = now; this.onFail('years'); }
		return false;
	}

	// ---------- 拖时间 ----------
	/** 拖到离起盘 h 小时。从外面看当场就到;站在球里天不能猛转(见 follow)。done = 松手了:走到就停住 */
	seek(h, done = false){
		const e = this.e;
		if(!e.sky || !this.allowed(h)){ if(done){ this.last = true; } return; }
		if(e.playing){ e.stop(); }
		if(this.goal === null){ this.wait = 0; this.rest = 0; this.dark = false; this.aimed = h; }
		this.goal = h; this.last = done;
		if(!this.inside || e.centreKey !== 'geo'){ this.reach(h); }
	}
	/** 正拖着时要去的那一刻(离起盘几小时);没在拖 = null */
	get seeking(){ return this.goal; }

	reach(h){
		const { e } = this, end = this.last && h === this.goal;
		if(end){ this.goal = null; e.setOffset(h); return; }
		if(h !== e.offset){ e.scrub(h); }
	}

	// 站在球里:手慢,天跟着手走;手快得天要一秒转过 FOLLOW 度以上,就先暗下来、一步到位,等手停了再亮
	follow(dt){
		const { e, goal } = this, gap = (goal - e.offset) / 24 * TURN, pace = Math.abs(goal - this.aimed) / 24 * TURN / Math.max(dt, 1e-3);
		this.aimed = goal;
		if(!dt){ return; }
		if(!this.inside || e.centreKey !== 'geo'){ this.reach(goal); return; }      // 拖到一半换到外面看
		if(!this.dark && Math.abs(gap) <= SWEEP){ const most = FOLLOW * dt / TURN * 24, step = goal - e.offset; this.reach(Math.abs(step) <= most ? goal : e.offset + Math.sign(step) * most); return; }
		if(!this.dark){ this.dark = true; this.wait = 0; this.rest = 0; }
		this.wait += dt; this.rest = pace > FOLLOW ? 0 : this.rest + dt;
		if(this.dip && !this.dip() && this.wait < WAIT_S){ return; }
		if(this.last || this.rest >= REST_S){ this.dark = false; }
		this.reach(goal);
	}

	// ---------- 快放 ----------
	// 离现在最近的、天与按下快放时一样的那一刻(隔着整数个恒星日),离起盘几小时
	whole(){ const { at } = this.hold; return at + Math.round((this.e.offset - at) / STAR_H) * STAR_H; }

	// 顶替引擎的 moment。快放时天按整数个恒星日跨 —— 星空、地平、宫界纹丝不动;日月行星摆在真正走到的那一刻,一帧一帧地挪,不是一秒蹦一下
	moment(force){
		const { e, real } = this;
		if(!leaping(e) || !e.sky || !e.anchor()){ const landed = this.settle(); real.call(e, force || landed); return; }
		if(!this.hold || this.hold.sky !== e.sky){ this.hold = { sky: e.sky, at: e.offset }; }
		const { store, offset } = e, whole = this.whole();
		this.store = store; this.ahead = (offset - whole) / 24;
		e.store = this.near; e.offset = Math.abs(whole) < HAIR ? HAIR : whole;
		try{ real.call(e, true); }finally{ e.store = store; e.offset = offset; }
		this.steady();
	}

	// 停下来、或调慢了:落到真的一刻上,天还是原来那片。返回动没动
	settle(){
		const { e, hold } = this;
		if(!hold){ return false; }
		if(hold.sky !== e.sky){ this.hold = null; if(e.slide){ e.slide = null; e.offset = 0; } return true; }      // 换了命盘:天本来就没在走,没有可接着转的
		const to = this.whole(), other = to + (to > e.offset ? -STAR_H : STAR_H), has = (h)=>!!e.store.find(e.sky.jd + h / 24);
		this.hold = null;
		e.offset = !has(to) && has(other) ? other : to;
		e.store.ensure(e.jd, 0);
		return true;
	}

	// 走得太快的两颗星,它们的相位线一闪就没:一秒亮灭好几回,不画
	steady(){
		const { e } = this, { byId } = e.now, rate = Math.abs(e.rate()), own = (id)=>(byId[id] && byId[id].speed) || 0, pace = (id)=>(id === 'Pars Fortuna' ? e.sky.fortune * (own('Moon') - own('Sun')) : own(id));      // 福点跟着日月走
		e.aspects = e.aspects.filter((a)=>Math.abs(pace(a.a) - pace(a.b)) * rate < BLINK);
	}

	/** 走一帧。dt = 秒(菜单盖着 = 0),now = 毫秒。返回这一刻的天空换没换 */
	advance(dt, now){
		const e = this.e;
		if(!e.sky || !e.alive){ return false; }
		let moved = false;
		if(e.playing || e.slide){ this.goal = null; }
		if(this.goal !== null){ this.follow(dt); }      // 走到哪、换没换天空,e.now 自己会说
		if(e.slide){ moved = this.slides(dt); }
		if(e.playing && dt){
			const next = e.jd + e.rate() * dt, lack = this.lacks(next), ask = this.asks(dt);
			if(!reaches(e, (next - e.sky.jd) * 24)){ e.waiting = false; e.stop(); if(this.onFail){ this.onFail('years'); } }
			else if(ask < 0){ e.store.failed = null; e.waiting = false; e.stop(); if(this.onFail){ this.onFail('play'); } }
			else {
				if(ask){ if(lack === null || lack === next){ e.store.ensure(next, e.rate()); } else { e.store.ensure(lack, 0); } }
				if(lack === null){ e.offset += e.rate() * dt * 24; moved = true; e.waiting = false; this.missed = 0; } else { e.waiting = true; }
			}
		}
		if(moved || !e.now || (this.hold && !leaping(e))){ e.moment(false); }
		if(moved && !e.slide && !e.playing){ e.moment(true); }      // 转到位了:照停着的规矩再取一次(宫头要准数)
		this.want(now);
		this.almanac();
		if(!e.playing){ this.mend(dt); }
		this.starry(dt);
		const changed = this.seen !== e.now || this.stale;
		this.seen = e.now; this.stale = false;
		return changed;
	}

	// 换盘时从旧时刻转过来。人站在球里又差得多,平着转就是整片天从身边扫过去:一步到位(能先暗一下就等暗了再动)
	slides(dt){
		const e = this.e, s = e.slide;
		if(s !== this.sliding){ this.sliding = s; this.slid = 0; this.wait = 0; } else { this.slid += dt * 1000; }
		if(this.inside && e.centreKey === 'geo' && Math.abs(e.offset) / 24 * TURN > SWEEP){
			if(!dt){ return false; }
			this.wait += dt;
			if(this.dip && !this.dip() && this.wait < WAIT_S){ this.slid = 0; return false; }
			e.slide = null; this.sliding = null; e.offset = 0;
			return true;
		}
		const t = Math.min(1, this.slid / Math.min(s.ms, SLIDE_MS));
		e.offset = t >= 1 ? 0 : s.from * (1 - smooth(t));
		if(t >= 1){ e.slide = null; this.sliding = null; }
		return true;
	}

	// 桌面版画到哪层才去取哪层的数,这里照样:路与日行迹要前后半年的星历,星云要另一份表。没取到的隔几秒再要
	want(now){
		const e = this.e, L = e.set.layers, F = e.field;
		if(now - (this.asked || -1e9) < 400 || e.centreKey !== 'geo'){ return; }
		this.asked = now;
		if(L.trail || L.analemma){ this.wantYear(now); }
		if(F && L.dso && !e.catalog.dso.length && !this.deep && now >= (this.deepAt || 0)){ this.deep = true; e.catalog.loadDeep().then(()=>{ this.stale = true; }, ()=>{ this.deep = false; this.deepAt = this.asked + AGAIN_S * 1000; }); }
	}

	// 快放时取一段要零点几秒,这一会儿里已经走出好几天甚至一个月:按「取回来时走到哪了」往前头取;走到这一段的另一头才再取,不与正播着的那一段抢
	wantYear(now){
		const e = this.e, last = this.yearAsk, was = e.yearFor;
		if(last && !last.took && e.year !== last.had){ last.took = true; if(last.fast){ this.lag = Math.min(1.5, Math.max(0.3, (now - last.at) / 1000)); } }
		if(last && was === undefined && e.year === last.had && now - last.at < AGAIN_S * 1000){ return; }      // 上一回没取到
		const fast = leaping(e), { offset } = e;
		let lead = 0;
		if(fast){
			// far = 离中点多远以内用得上:画路的看那颗星的路有多长,只画日行迹的看年月写不写得出;0 = 都用不上
			const L = e.set.layers, id = L.trail ? trailAt(e) : null, r = Math.abs(e.rate()), way = e.rate() < 0 ? -1 : 1, late = r * this.lag;
			const far = id ? Math.max(Math.min(BLOCK - trailHalf(id) - 1, YEAR), Math.min(r * 2, 100)) : (L.analemma && r < LABELS ? YEAR : 0), at = e.year ? way * (e.jd - e.year.mid) : 0;
			if(e.year ? !far || (at < far - late && at > -far - late - 1) : !far && !L.analemma){ return; }
			lead = way * (late + far);
		}
		e.offset = offset + lead * 24;
		try{ e.wantYear(); }finally{ e.offset = offset; }
		if(e.yearFor !== undefined && e.yearFor !== was){ this.yearAsk = { had: e.year, at: now, fast }; }
	}

	// 星表没取到:隔几秒再取,几回都不行说一声(「找」那一页有「重试」)。取到了就从头再来
	starry(dt){
		const e = this.e;
		if(e.field){ this.starMiss = 0; this.starRest = 0; return; }
		if(!e.starFailed || this.starMiss >= TRIES){ return; }
		if(!this.starRest){ this.starMiss += 1; this.starRest = AGAIN_S; if(this.starMiss >= TRIES){ this.stale = true; if(this.onFail){ this.onFail('stars'); } return; } }
		this.starRest -= dt;
		if(this.starRest <= 0){ this.starRest = 0; e.starFailed = false; e.start(); }
	}
	/** 有什么没取到、自己也不再取了:'stars' / 'sky' / null */
	get lost(){ const e = this.e; return !e.field && e.starFailed && this.starMiss >= TRIES ? 'stars' : (this.quit && e.offset && this.lacks(e.jd) !== null ? 'sky' : null); }
	/** 人点了「重试」:从头再取 */
	again(){ this.starMiss = 0; this.starRest = 0; this.quit = false; this.missed = 0; this.seenFail = null; this.checked = null; this.e.retry(); }

	// ---------- 星历没到 ----------
	// 摆出 jd 这一刻还缺哪一刻的星历:它自己的,或起盘那一刻的(移动量从那里量起)。都有 = null
	lacks(jd){ const e = this.e; return !e.store.find(jd) ? jd : (e.anchor() ? null : e.sky.jd); }

	// 取失败了不一帧问一遍,隔几秒再问,几回都不行就算了。返回 1 = 可以问,0 = 先等着,-1 = 不问了
	asks(dt){
		const { failed, pending } = this.e.store;
		if(!failed || pending){ return 1; }
		if(this.seenFail !== failed){ this.seenFail = failed; this.missed = (this.missed || 0) + 1; this.rest = AGAIN_S; }
		if(this.missed >= TRIES){ this.missed = 0; return -1; }
		this.rest -= dt;
		return this.rest <= 0 ? 1 : 0;
	}

	// 停着:这一刻的行星、或当天升落缺着的那半天没取到,照样再取;还不行说一声,换了时刻才重新来过
	mend(dt){
		const e = this.e;
		if(e.slide || (this.checked === e.now && !this.short)){ return; }      // 这一刻看过了,什么都不缺
		const lack = this.lacks(e.jd), need = lack !== null ? lack : (this.short ? this.dayOf : null);
		if(this.need !== need){ this.need = need; this.missed = 0; this.quit = false; }
		if(need === null){ this.missed = 0; this.checked = e.now; return; }
		if(this.quit || e.store.pending){ return; }
		const ask = this.asks(dt);
		if(ask < 0){
			this.quit = true;
			if(this.onFail && (lack === null || e.offset)){ this.onFail(lack === null ? 'day' : 'still'); }      // 起盘那一刻用的是命盘自己的数,行星都在,不必说
			return;
		}
		if(!ask){ return; }
		e.store.failed = null; e.failed = null;
		if(lack === null){ e.store.load(blockPlan(need + 0.5, 0)); } else { e.store.ensure(lack, 0); }
	}

	// 当天的升落,一帧一小段。播放着不算(与桌面版同);星历还没到就下一帧再看,手上没有的那半天由 mend 去取
	almanac(){
		const e = this.e;
		this.short = false;
		if(this.dayOf === undefined || e.playing || e.slide){ return; }
		if(e.jd < this.dayOf - 1e-6 || e.jd > this.dayOf + 1 + 1e-6){ this.dayOf = undefined; this.day = null; return; }      // 已经到了别的日子:要看哪天,卡片会再来问
		if(!this.day || this.day.sky !== e.sky || this.day.from !== this.dayOf){ this.day = new DayJob((jd)=>e.sampler(jd), { lat: e.sky.lat, lon: e.sky.lon, height: 0 }, this.dayOf); this.day.sky = e.sky; }
		const until = clockNow() + DAY_MS;
		let table = null;
		do{ table = this.day.step(); }while(table === null && clockNow() < until);
		this.short = table === false;
		if(!table){ return; }
		e.day = { sky: e.sky, from: this.dayOf, table };
		this.day = null; this.dayOf = undefined;
		e.emit('data');
	}
}
