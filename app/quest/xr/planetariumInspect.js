// 天文馆交给头显「指向与查看」的接口(见 inspector.js 的 adapter;世界坐标,米)。
// 挑哪一颗、它此刻在哪、资料卡写什么,都从页面那一个天空引擎与桌面版的资料来,这里只管头显才有的几件事:
// 随手一指不认太暗的星、近距双星只认一颗、卡片上的按钮、从一处量到另一处、摘到手上的样子。
import { L } from '../questI18n';
import { yearLimitText } from '../questProfile';
import { angleBetween, cross, dot, D2R, R2D } from '../../components/planetarium/sky/vec';
import { dms } from '../../components/planetarium/sky/text';
import { createCards } from './skyCard';
import { createHeld, FILL } from './skyHeld';
import { createNight } from './skyNight';
import { createTargets, planetariumName as nameOf, targetOf } from './skyTargets';
import { pageOf, planetariumClock } from './planetariumSky';

export { lightYears, planetariumName } from './skyTargets';
export const MAIN_DEG = 4.5;      // 日月与五颗行星:射线偏开这么多度以内都认得(空手、吸附时另外放宽)
export const MAIN_WEIGHT = 0.35;  // 与旁边的星争时,它们的偏角只按这几成算
const MAINS = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'];      // 肉眼看得见的七颗;天王、海王照旧要指准
export const PICK_MAG = 4.2;      // 不开放大镜时,点得到几等以内的暗星(约六百颗)。满天都认的话随手一指总挨着一颗,名牌乱跳、也点不到空处
const REACH_DEG = 2.2;
const TWIN_DEG = 0.02;            // 近距双星:挨得比这还近,镜心微微一晃就在两颗之间来回换,信息卡跟着跳。只认亮的那颗(镜子放到很大、分得开了再各认各的)
const TWIN_LENS = 0.2;            // 拾取收窄到这么窄 = 放大到分得开

const known = new WeakMap();      // 天空 → 它的收尾(见 leaveSky)
// 沉浸结束:把选中的那个告诉平面页面,收起量角的弧,放掉手上那几件的贴图
export function leaveSky(sky){
	const f = known.get(sky);
	if(f){ known.delete(sky); f(); }
}

const DUSK = -6;                  // 太阳高过这么多度:天还亮着,手上那颗的暗面不能全黑
const SUN = { kind: 'body', id: 'Sun' };
const CURVE_CARD_MS = 150;        // 在曲线上拖着时,卡片上别的字隔这么久才重写一回
const CURVE_LINE_MS = 45;         // 竖线与时刻这么久跟一回:整张卡片重画、重传一次不便宜,天空自己是每帧跟手的
const CURVE_STEP = 288;           // 拖着时那根竖线五分钟一格,够细也不必逐帧重画

//   opts.go(编号) = 天转过去看那一样并打开它的卡片(编号见 skyTargets;没给就在原来的卡片上直接换成它,天不转)
//   opts.face(对象) = 在曲线上拨到了另一刻,它可能已经转到人身后:把它转回眼前;opts.hear(哪一声)
export function planetariumInspect(sky, { go = null, face: turnTo = null, hear = null, makeHeld = createHeld } = {}){
	const { engine } = sky;
	const page = ()=>pageOf(sky);
	const { clock } = planetariumClock(sky);
	const night = createNight(sky);
	const cards = createCards(sky, { night, page, clock });
	const targets = createTargets(sky);
	const cat = ()=>engine.catalog || sky.catalog;
	const deep = ()=>(sky.deep && sky.deep.active ? sky.deep : null);
	let held = null;
	// 手上那几件的样子(见 skyHeld):天亮着、看得见房间时,暗面留一点亮
	const hand = ()=>{
		if(!held){ held = makeHeld({ renderer: sky.renderer || (sky.stage && sky.stage.renderer) || null, fill: ()=>((sky.stage && sky.stage.room) || (sky.scn && sky.scn.sunAlt > DUSK) ? FILL : 0) }); }
		return held;
	};
	let selected = null;
	let face = { key: null, at: 0 };            // 资料卡翻到第几面
	let drag = null;                            // 正捏着高度曲线:{ key, t, base, curve, x, hours, label, card, at }

	// ---------- 挑 ----------
	const mains = new Map();                    // 星 → 近距双星里该认的那一颗
	const mainOf = (star)=>{
		if(mains.has(star.key)){ return mains.get(star.key); }
		const d = cat().tiers[0], cos = Math.cos(TWIN_DEG * D2R), p = star.pos;
		let best = star;
		// 头一档按亮度排好:比它亮的都在前面
		for(let i = 0; d && i < d.count && d.mag[i] < star.mag - 0.005; i += 1){
			if(d.pos[i * 3] * p[0] + d.pos[i * 3 + 1] * p[1] + d.pos[i * 3 + 2] * p[2] > cos){ best = cat().star(0, i); break; }
		}
		if(mains.size > 400){ mains.clear(); }
		mains.set(star.key, best);
		return best;
	};
	// 指着的地方附近够亮的一颗(主仓那边认到了更暗的一颗时才来找)
	const brightNear = (ray, w, most, far)=>{
		const d = cat().tiers[0], h = sky.rayEnu(ray, far);
		if(!d || !h){ return null; }
		const at = sky.j2000OfSeen(h), cos = Math.cos(REACH_DEG * w * D2R), limit = Math.min(most, sky.limit + 0.4);
		let best = -1, score = Infinity;
		for(let i = 0; i < d.count && d.mag[i] <= limit; i += 1){
			const c = d.pos[i * 3] * at[0] + d.pos[i * 3 + 1] * at[1] + d.pos[i * 3 + 2] * at[2];
			if(c < cos){ continue; }
			const s = Math.acos(Math.min(1, c)) * R2D + 0.1 * d.mag[i];
			if(s < score){ score = s; best = i; }
		}
		if(best < 0){ return null; }
		const star = cat().star(0, best), seen = sky.seenOfJ2000(star.pos);
		return sky.hidden(seen) ? null : engine.starTarget(star);
	};

	// ---------- 量角 ----------
	// 弧与数字由天空按 engine.measure 画。own = 我们放上去的那一份:被面板的「量角度」换掉了就不再归这里管
	let ruler = null;                           // { from, to, own }
	const measuring = ()=>{ if(ruler && engine.measure !== ruler.own){ ruler = null; } return ruler; };
	const spotName = (t)=>(t.readout ? '' : nameOf(t, cat()));
	const draw = (hover = null)=>{
		const { from, to } = ruler, a = engine.dirOf(from.target), b = to ? engine.dirOf(to.target) : null;
		if(!a || (to && !b)){ return; }
		ruler.own = { a, aName: spotName(from), b, bName: to ? spotName(to) : '', hover };
		ruler.scn = sky.scn;
		engine.measure = ruler.own;
	};
	const stopMeasure = ()=>{ if(measuring()){ engine.measure = null; } ruler = null; };
	const rulerRow = (t)=>{
		const r = measuring();
		if(!r || !r.to || r.to.key !== t.key){ return null; }
		if(r.scn !== sky.scn && (r.from.target.kind === 'body' || r.to.target.kind === 'body')){ draw(); }      // 日月行星自己在走
		const deg = dms(angleBetween(r.own.a, r.own.b) * R2D), name = spotName(r.from);
		return [L('相距', 'Apart'), L(`距${name || '选中处'} ${deg}`, `${deg} from ${name || 'the chosen spot'}`)];
	};

	const cardOf = (t)=>{
		const r = deep() ? null : measuring();
		const card = cards.detail(t, { face: face.key === t.key ? face.at : 0, measure: { on: !!(r && !r.to && r.from.key === t.key), row: r ? rulerRow(t) : null } });
		// 走进星空、换了年代:弧画在天幕上,星已经不在那儿了 —— 不给「量角度」
		if(card && deep()){ card.list.items = card.list.items.filter((x)=>x.id !== 'measure'); }
		return card;
	};

	// ---------- 在高度曲线上拖 ----------
	// 同桌面版:左右一昼夜从当地正午到次日正午,拖到哪儿天就到哪一刻;松手定下(在播的停在那里),中途断了回到原来的时刻接着播
	const letGo = (keep = false)=>{
		const d = drag;
		if(!d){ return; }
		drag = null;
		sky.timeHeld = false;
		if(!keep){ clock.cancel(); return; }
		if(clock.commit(d.hours)){ if(hear){ hear('select'); } if(turnTo){ turnTo(d.t); } }
	};
	const startDrag = (t)=>{
		const card = t && t.target && !sky.timeHeld && !deep() ? cardOf(t) : null, c = card && card.curve ? night.curve(t.target) : null, base = c ? clock.begin() : null;
		if(!base){ return; }
		drag = { key: t.key, t: { ...t }, base, from: c.from, to: c.to, x: 0, hours: 0, label: '', card: null, at: 0, shown: null, shownAt: 0 };
		sky.timeHeld = true;
	};
	const dragTo = (x)=>{
		const d = drag, was = d.hours;
		// 正午那一刻算前一天还是后一天只在毫厘之间:从正午过一秒起,到次日正午差一分为止
		const jd = Math.max(d.from + 1 / 86400, Math.min(d.to - 1 / 1440, d.from + x * (d.to - d.from)));
		d.x = x; d.hours = (jd - d.base.jd) * 24;
		d.label = clock.preview(d.base, d.hours);
		if(hear && Math.floor(was) !== Math.floor(d.hours)){ hear('tick'); }
	};
	// 拖着时:竖线与时刻跟着手,别的字慢一点跟上(整张卡片重算一遍要一毫秒多)
	const dragCard = (make)=>{
		const d = drag, now = performance.now();
		if(d.shown && now - d.shownAt < CURVE_LINE_MS){ return d.shown; }
		if(!d.card || now - d.at > CURVE_CARD_MS){ d.card = make(); d.at = now; if(d.card && d.card.curve){ d.curve = d.card.curve; } }
		d.shownAt = now;
		d.shown = !d.card || !d.curve ? d.card : { ...d.card, curve: { ...d.curve, now: Math.round(d.x * CURVE_STEP) / CURVE_STEP, title: d.label ? L(`松手拨到 ${d.label}`, `Release for ${d.label}`) : yearLimitText() } };
		return d.shown;
	};

	// 日月与五颗行星先认。满天的星一度半度就有一颗,照「谁离射线近就是谁」来,手偏一点指着的就成了旁边那颗小星 ——
	// 人冲着金星伸手,要的总是金星。它们在 MAIN_DEG 以内、按 MAIN_WEIGHT 折过的偏角还比小星近,就是它
	const mainAt = (ray, w, on)=>{
		const hor = sky.rayEnu ? sky.rayEnu(ray, false, MAIN_DEG * w * D2R) : null;
		if(!hor || (engine.layers && engine.layers.bodies === false)){ return null; }
		let id = null, off = MAIN_DEG * w;
		MAINS.forEach((k)=>{
			const b = sky.scn.bodies[k];
			if(!b || b.hidden || (sky.hidden && sky.hidden(b.seen))){ return; }
			const a = angleBetween(hor, b.seen) * R2D;
			if(a < off){ off = a; id = k; }
		});
		if(!id){ return null; }
		if(off < 0.5){ return engine.bodyTarget(id); }
		const h = on(false), at = h ? sky.seen(h) : null;      // 天王、海王、小行星、彗星与星一样:指得准就是它
		if(h && h.kind === 'body' && MAINS.indexOf(h.id) >= 0){ return h; }
		return at && angleBetween(hor, at) * R2D < off * MAIN_WEIGHT ? null : engine.bodyTarget(id);
	};

	// 选中的那颗暗得平常点不到(从清单里点开的彗星、暗星):圈着它、开着卡片,射线对着它就该认它,不认旁边的
	const chosenAt = (ray, w, other)=>{
		const h = selected && selected.target, b = h && h.kind === 'body' ? sky.scn.bodies[h.id] : null;
		if(!h || !sky.rayEnu || !(h.kind === 'star' || (b && b.comet))){ return null; }
		const hor = sky.rayEnu(ray, false), at = hor ? sky.seen(h) : null, off = at && !(sky.hidden && sky.hidden(at)) ? angleBetween(hor, at) * R2D : Infinity;
		if(!(off < Math.min(1, w))){ return null; }
		const o = other ? sky.seen(other) : null;
		return !o || off <= angleBetween(hor, o) * R2D + (w > TWIN_LENS ? TWIN_DEG : 0) ? h : null;
	};

	const api = {
		// 捏在信息卡的高度曲线上(见 inspector.js):value 0–1 是从左到右的几成
		slide(value, phase){
			if(phase === 'cancel'){ letGo(); return; }
			if(phase === 'start'){ if(drag){ letGo(); } startDrag(selected); }
			if(!drag){ return; }
			if(Number.isFinite(value)){ dragTo(value); }
			if(phase === 'end'){ letGo(true); }
		},
		get dragging(){ return !!drag; },
		letGo: ()=>letGo(),
		// widen = 角度门槛的倍数:吸附时放宽(见 magnet.js),放大镜里收窄(越放大认得越暗);lens = 按镜子里看见的挑
		pick(ray, widen = 1, { lens = widen < 1 } = {}){
			const w = Number(widen) > 0 ? Number(widen) : 1;
			if(!ray || !sky.scn){ return null; }
			// 走进星空时各星不在天球上,按真位置认
			const d = deep();
			if(d){ const s = d.pick(ray, w); return s ? targetOf(engine.starTarget(s)) : null; }
			const seen = {};
			const on = (far)=>{ if(seen[far] === undefined){ seen[far] = find(far); } return seen[far]; };
			const find = (far)=>{
				const h = sky.pick(ray, w, { lens, far });
				if(!h || h.kind !== 'star'){ return h; }
				const most = PICK_MAG + 2.2 * Math.max(0, Math.log2(1 / w));
				if(h.star.mag > most){ return brightNear(ray, w, most, far); }
				const m = w > TWIN_LENS ? mainOf(h.star) : h.star;
				return m !== h.star ? engine.starTarget(m) : h;
			};
			// 从外面看:朝着人的这一面没有,就认隔着球看得见的另一面
			const hit = (lens ? null : mainAt(ray, w, on)) || on(false);
			return targetOf(chosenAt(ray, w, hit) || hit || (sky.ball ? on(true) : null));
		},
		// 开着一颗星的信息卡、又指向另一颗:顺手写上两者相距几度(从人这里看过去的角距)
		label(t, from){
			const a = from && !deep() ? sky.seen(t.target) : null, b = a ? sky.seen(from.target) : null;
			const gap = a && b ? (angleBetween(a, b) * R2D).toFixed(1) : null;
			const far = gap === null ? '' : L(`距${from.readout ? '选中处' : nameOf(from, cat())} ${gap}°`, `${gap}° from ${from.readout ? 'the chosen spot' : nameOf(from, cat())}`);
			const marks = !!engine.measure && !measuring();      // 菜单里的「量角度」开着:一捏是记一点,不是看详情
			if(t.readout){ return { title: L('这片天区', 'Sky position'), kicker: far, marks }; }
			const h = t.target, b0 = h.kind === 'body' && sky.scn ? sky.scn.bodies[h.id] : null;
			const mag = b0 ? b0.mag : t.item.mag, code = !far && h.kind === 'dso' && h.o.ids[0] !== nameOf(t, cat()) ? h.o.ids[0] : '';
			return { title: nameOf(t, cat()), kicker: [Number.isFinite(mag) && mag !== null ? L(`星等 ${mag.toFixed(1)}`, `mag ${mag.toFixed(1)}`) : '', code, far].filter(Boolean).join(' · '), marks };
		},
		detail(t){
			night.work();
			return drag && t.key === drag.key ? dragCard(()=>cardOf(t)) : cardOf(t);
		},
		position(t){
			if(selected && t && t.key === selected.key){ night.work(); }      // 开着卡片时每帧都来问位置:顺手把升落往前算一点
			const d = deep();
			return t && t.target ? (d ? d.position(t.target) : sky.position(t.target)) : null;
		},
		// 摘到手上时的样子。光从真太阳此刻在的那一边来(左右是真的,照得到多少看卡片上的「照亮部分」)
		figure(t){
			if(!t || !t.target){ return null; }
			const f = hand().of(t.target), a = f && f.object && f.object.userData.sun && !deep() ? sky.seen(t.target) : null, sun = a ? sky.seen(SUN) : null;
			if(sun){ f.object.userData.side = dot(sun, cross(a, [0, 0, 1])) > 0 ? 1 : -1; }
			return f;
		},
		samples: ()=>hand().samples(),
		target: (id)=>targets.target(id),      // 量显卡时按编号找一颗(见 threeXR 探针的 pretend)
		// 点空处:读出那个方向。指着地面、没碰到球、走在星空里:没有
		emptyPick(ray){
			if(!ray || !sky.scn || deep()){ return null; }
			const h = sky.rayEnu(ray);
			return h && !sky.hidden(h) ? targetOf(engine.pointTarget(sky.j2000OfSeen(h))) : null;
		},
		hover(t){
			const r = measuring();
			if(r && !r.to){ draw(t && t.key !== r.from.key ? engine.dirOf(t.target) : null); }      // 弧先连到指着的那颗
		},
		// 选中同步给天空引擎(选中环、地平线下时地面变透明)。不惊动平面页面:它整页重算要好几十毫秒,退出时再告诉它
		select(t){
			if(drag && (!t || t.key !== drag.key)){ letGo(); }      // 拖到一半卡片收了、换了一颗
			selected = t || null;
			const r = measuring();
			if(r && t && !r.to && t.key !== r.from.key){ r.to = t; draw(); }
			else if(r && (!t || r.to) && !(t && r.to && t.key === r.to.key)){ stopMeasure(); }
			// 流星雨的辐射点已经另画着(见 meteorView),再选中会多出一把示意线
			engine.select(t && t.target.kind !== 'radiant' ? t.target : null, true);
		},
		act(id, t){
			if(!t || !t.target){ return; }
			if(id === 'rise' || id === 'top' || id === 'set'){ const jd = cards.when(t.target, id); if(jd){ clock.go(jd); } return; }
			if(id === 'more'){ face = { key: t.key, at: (face.key === t.key ? face.at : 0) + 1 }; return; }
			if(id === 'measure'){
				const r = measuring();
				if(r && !r.to && r.from.key === t.key){ stopMeasure(); }else{ stopMeasure(); ruler = { from: { ...t }, to: null, own: null }; draw(); if(!ruler.own){ ruler = null; } }
				return;
			}
			const next = targets.target(id);
			if(!next){ return; }
			if(go){ go(id); return; }
			delete t.readout; delete t.lockable;
			Object.assign(t, next);
			api.select(t);
		},
	};
	known.set(sky, ()=>{
		letGo();
		stopMeasure();
		if(held){ held.dispose(); held = null; }
		if(engine.alive !== false && engine.on && engine.on.onSelect){ engine.on.onSelect(engine.selected, null); }
	});
	return api;
}
