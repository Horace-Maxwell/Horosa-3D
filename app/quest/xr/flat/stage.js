// 平面盘的总控:化成盘、换一种盘、回到天空。全挂在会话的叠画层里:不换模块、不走加载画面,原来的天空一直在后头。
//   phase:off → rising(收拢)→ [停在 HOLD 等盘] → landed(看盘)→ leaving(倒着放回去)→ off
// 盘面照三种画法各自的模块(wheelAstro / wheelGuolao / wheelIndia)画,它们只管一张画布;这里管取数、摆位、过场、指与点。
import * as THREE from 'three';
import { fetchChart } from '../../../services/astro';
import { fieldsToParams } from '../../../models/astro/fields';
import { fitRing } from '../../../components/projection/camera';
import { currentScriptMode } from '../../../utils/scriptMode';
import { watchChartScript } from '../../../utils/chartDrawGuard';
import { L, getLang, onLangChange } from '../../questI18n';
import { chartPrefs } from '../../chartPrefs';
import { blackBall } from '../three/planes';
import { v3, add, sub, scale, len, dot, norm } from '../vecMath';
import { createActors } from './actors';
import { createBoard } from './board';
import { SIGN_MARKS, markOf, toneOf } from './source';
import { sayWhy, told } from './told';
import { BALL, HOLD, RUN_S, boardAt, bodyAt, facing, hitBoard, onBelt, poseAt, spotOf } from './unfold';

const WAIT_TELL_S = 0.7, WAIT_MOST_S = 20;
const WIDE = [0.75, 1.6];                // 盘宽(米):推远拉近。每一种各有各的缺省(KINDS 的 width:七政的字最多,盘最大),人改过的各记各的
const BACK_S = 3;                        // 放回天空:盘折回面前那颗球照这么快;球张开成满天照化盘时一样慢(RUN_S),不然星星从身边飞过去,看着晕
const FOLD_S = 0.85, WASH_S = 0.5;       // 等着办别的事:折回那颗球就停住,演员淡掉、天再亮起来 —— 不赶着张开
const DARK = 0.96, DARK_STILL = 0.9;     // 背后的天压到多暗:过场里、看盘时
const SOLID = 0.94;
const ORDER = 8930;
export const KINDS = {
	astro: { load: ()=>import(/* webpackChunkName: "quest-xr-flat-astro" */ './wheelAstro'), label: ()=>L('占星盘', 'Western wheel'), short: ()=>L('占星盘', 'Western'), round: true, band: 30 / 305, width: 1 },
	guolao: { load: ()=>import(/* webpackChunkName: "quest-xr-flat-guolao" */ './wheelGuolao'), label: ()=>L('七政四余', 'Qi Zheng Si Yu'), short: ()=>L('七政四余', 'Qi Zheng'), round: false, band: 0.05, width: 1.25 },
	india: { load: ()=>import(/* webpackChunkName: "quest-xr-flat-india" */ './wheelIndia'), label: ()=>L('印度盘', 'Indian chart'), short: ()=>L('印度盘', 'Indian'), round: false, band: 0.05, width: 0.95 },
};
const STYLES = [['south', '南印式', 'South'], ['north', '北印式', 'North'], ['east', '东印式', 'East']];
const DEG = Math.PI / 180;

/** 一帧一帧地让:头显每画完一帧放行一次(见 step);系统菜单盖着、不来帧时隔一阵也放行 */
export function framePace(later = (f)=>setTimeout(f, 120)){
	let line = [];
	const go = ()=>{ const now = line; line = []; now.forEach((f)=>f()); };
	return { turn: ()=>new Promise((r)=>{ line.push(r); const n = line; later(()=>{ if(line === n && line.length){ go(); } }); }), flush: go };
}

//   source 见 source.js;sound(哪一声)、close()(收起信息卡)、show(盘上一颗星)(打开它的卡片)、renew()(同一种盘换了时刻:开着的卡片照新的重写)、say(一句话)(写在提示板上:盘没开成时按钮带也跟着收了)、changed()(菜单要跟着变);veil() = 看得见房间时返回压暗几成,看不见 = null
export function createFlat({ overlay, renderer, aniso = 1, source, sound = ()=>{}, close = ()=>{}, show = ()=>{}, renew = ()=>{}, say = ()=>{}, changed = ()=>{}, veil = ()=>null, calm = false, load = null, ask = null }){
	const pace = framePace(), ball = blackBall(40, { transparent: true, opacity: 0 }, ORDER);
	ball.visible = false; overlay.add(ball);
	const mods = {}, loading = {}, wide = {};
	const wideOf = (k)=>wide[k] || KINDS[k].width;
	// 盘的下沿不动,往上长:按钮带留在原处
	const resize = (w)=>{ at = { ...at, width: w, P: add(at.P, scale(at.up, (w - at.width) / 2)) }; };
	const settleWidth = (dt)=>{ const s = board.shown && phase === 'landed' ? board.shown.kind : kind, to = wideOf(s); if(Math.abs(to - at.width) > 1e-3){ resize(at.width + (to - at.width) * Math.min(1, dt / 0.09)); } };
	const placed = ()=>{ const b = boardAt(eye, gaze), w = wideOf(board.shown ? board.shown.kind : kind); at = b; resize(w); };
	let actors = null, board = null, phase = 'off', kind = 'astro', style = 'south', t = 0, wash = 1, at = null, sky = null, job = null, ready = null, waited = 0, note = '', noteLeft = 0, eye = v3(), gaze = v3(0, 0, -1), look = { asc: 0, turn: 0, ring: null, band: 0.1 }, moved = 0, after = null, then = null, due = false, stale = false, shade = 1, warmed = null, landedFor = 0, fields = null, frames = 0, covers = false;

	const parts = ()=>{ if(!board){ board = createBoard({ overlay, renderer, aniso }); actors = createActors({ overlay, aniso }); } };
	const module = (k)=>{
		if(!loading[k]){ loading[k] = (load || KINDS[k].load)(k).then((m)=>{ mods[k] = m; return m; }, (e)=>{ loading[k] = null; throw e; }); }
		return loading[k];
	};
	const keyOf = (k, f)=>[k, k === 'india' ? style : '', getLang(), currentScriptMode(), JSON.stringify(fieldsToParams(f)), k === 'astro' ? JSON.stringify(chartPrefs.get()) : ''].join('|');
	const chartOf = (f, signal)=>{
		const p = { ...fieldsToParams(f), cid: null, includePrimaryDirection: false };
		return (ask || ((x)=>fetchChart(x, { silent: true, signal })))(p).then((r)=>{ const c = r && r.Result ? r.Result : r; if(!c || !c.chart){ throw told('这一刻的盘没有算出来', 'The chart for this moment did not compute'); } return c; });
	};
	const cancel = ()=>{ if(job){ job.stop.abort(); job = null; } };
	const tell = (text, s = 6)=>{ note = text; noteLeft = s; };

	// 备一张盘:取那一种的画法、起盘、画、交给显卡。已经画过的直接拿来
	const prepare = (k)=>{
		cancel();
		ready = null; waited = 0; note = ''; noteLeft = 0;      // 上回没成的那句话别挂到这回
		const f = fields, key = keyOf(k, f), had = board.get(key);
		if(had){ ready = had; return; }
		const stop = new AbortController(), mine = { stop }, live = ()=>job === mine && !stop.signal.aborted;
		job = mine;
		const { round, band } = KINDS[k], opt = k === 'india' ? { style } : {};
		(async ()=>{
			const [m, chartObj] = await Promise.all([module(k), k === 'astro' ? chartOf(f, stop.signal) : null]);
			if(!live()){ return; }
			const mineStyle = style, x = await board.make(key, (canvas)=>m.draw({ fields: f, chartObj, canvas, pace, signal: stop.signal, ...opt }), { round, band, rest: pace.turn, live });
			if(!live() || !x){ return; }
			job = null; x.kind = k; x.fields = f; x.style = mineStyle; ready = x;
		})().catch((e)=>{
			if(!live()){ return; }
			job = null;
			console.error('[沉浸] 平面盘', k, e);
			fail(sayWhy(e));
		});
	};
	const fail = (text)=>{
		sound('tick');
		tell(text, 8);
		// 换盘、重画没成:还看原来那张,按钮带上写的时刻、样式也都是它的
		if(phase === 'landed' && board.shown){ kind = board.shown.kind; fields = board.shown.fields; style = board.shown.style; changed(); return; }
		say(text);
		leave();
	};
	const leave = ()=>{
		if(phase === 'off' || phase === 'leaving'){ return; }
		close(); cancel();
		phase = 'leaving'; t = Math.min(t, 1); wash = 1;
		cast();
		sound('back');
		changed();
	};
	// 这一刻的天交给演员
	const cast = ()=>{ sky = source.scene() || sky; if(sky){ actors.cast(sky); } };
	const fit = ()=>{
		const x = board.shown || ready;
		look = { asc: sky ? sky.asc : 0, ring: x ? x.ring : { u: 0.5, v: 0.5, r: 0.44 }, band: x && x.band ? x.band : 0.1, turn: 0 };
		if(x && x.ring && sky){
			const spots = {};
			Object.keys(x.bodies).forEach((id)=>{ spots[id] = { x: x.bodies[id].u, y: x.bodies[id].v }; });
			const f = fitRing(sky.bodies, spots, { x: x.ring.u, y: x.ring.v }, sky.asc);
			look.turn = f.turn;
		}
	};
	const settle = ()=>{      // 盘落定
		phase = 'landed'; t = 1; landedFor = 0;
		actors.hide();
		sound('select');
		if(after && after !== board.shown.kind){ kind = after; prepare(after); }
		after = null;
		changed();
	};
	const finish = ()=>{
		phase = 'off'; t = 0; after = null; stale = false;
		actors.hide(); board.hide(); ball.visible = false;
		board.clear(board.shown && board.shown.key);      // 留着刚看的这张:多半还会再打开
		board.show(null);
		source.hold(false);
		changed();
		const f = then; then = null;
		if(f){ f(); }
	};

	// 换了语言、简繁、显示哪些星:画好的都不作数。正看着的等下一次查看时重画(见 step)
	const reword = ()=>{ if(phase !== 'off'){ stale = true; }else if(board){ board.clear(); } };
	const offs = [onLangChange(reword), watchChartScript(reword), chartPrefs.subscribe(reword)];

	// 起点就是面前的一颗球(捧着、从外面看)
	const balled = ()=>{ const f = source.from(eye); return !!f && f.R < len(sub(f.C, eye)) * 0.95; };
	const drawActors = (p)=>{
		actors.pose(p, 1);
		if(p.actors <= 0.004){ actors.done(); return; }
		const anchors = (board.shown && board.shown.bodies) || {}, arc = !!look.ring && look.turn !== null, down = p.land;
		// 十二座:天上在黄道带里,盘上自有一圈的到时候让给盘面
		SIGN_MARKS.forEach((m, i)=>{ const at0 = onBelt(p, i * 30 + 15, 0.5); actors.glyph(at0, eye, at, { ...m, size: p.R * p.band * 0.72, color: '#e2c07c', alpha: p.actors * p.belt * (1 - p.chart) * facing(p, at0, eye), face: p.squash }); });
		(sky ? sky.bodies : []).forEach((b)=>{
			const to = anchors[b.id] || null, pos = bodyAt(p, at, b, to, arc, look.ring), alpha = p.actors * (to ? 1 : 1 - down) * facing(p, pos, eye), d = len(sub(pos, eye)), tone = b.tone || toneOf(b.id), big = b.id === 'Sun' ? 0.95 : (b.id === 'Moon' ? 0.85 : 0.5);
			if(down < 0.98){ actors.glow(pos, eye, big * (1 - 0.6 * down), tone, alpha * (1 - down)); }
			const mark = markOf(b.id), lift = (big * 0.7 + 1.1) * (1 - down) * DEG * d, base = d * Math.tan(1.75 * DEG), size = to ? base + (to.size * at.width - base) * down : base;
			if(mark.text || to){ actors.glyph(add(pos, scale(v3(0, 1, 0), lift)), eye, at, { ...(mark.text ? mark : to), size, angle: to ? to.angle * down : 0, face: p.squash, color: to && down > 0.5 ? to.color : tone, alpha, to: to ? { text: to.text, font: to.font, weight: to.weight, k: down } : null }); }
		});
		actors.done();
	};

	const words = ()=>{
		const now = board.shown && phase === 'landed' && !job ? board.shown.kind : kind, wait = !!job && (phase === 'landed' || waited > WAIT_TELL_S);
		const say = noteLeft > 0 ? note : (wait ? L(`正在起${KINDS[kind].label()}…`, `Casting: ${KINDS[kind].label()}…`) : source.caption(phase === 'landed' && !job && board.shown ? board.shown.fields : fields));
		const items = Object.keys(KINDS).map((k)=>({ id: `flat:${k}`, label: KINDS[k].short(), active: now === k }));      // 按钮带窄:英文用短写法
		if(now === 'india'){ const s = STYLES.find((x)=>x[0] === style); items.push({ id: 'flat:style', label: L(`${s[1]} ▸`, `${s[2]} ▸`) }); }
		items.push({ id: 'flat:back', label: source.home() });
		return { items, note: say };
	};

	const api = {
		get on(){ return phase !== 'off'; },
		get phase(){ return phase; },
		get kind(){ return kind; },
		/** 看着盘,指得着、点得着 */
		get landed(){ return phase === 'landed' && !!board.shown; },
		why: ()=>source.ready(),
		/** 空闲时先把画法、字体、着色器备好 */
		warm(){
			if(!warmed){
				parts();
				// 一种一种来:头一回化成七政、印度盘时,取画法、取字体、头一次算农历都不留到过场里
				warmed = ['astro', 'guolao', 'india'].reduce((p, k)=>p.then(()=>module(k)).then((m)=>(m.warm ? m.warm({ pace }) : null)).then(()=>pace.turn()), Promise.resolve()).catch(()=>{ warmed = null; });
				due = true;
			}
			return warmed;
		},
		/** 化成盘(已经是盘 = 换一种)。返回一句话 = 没成的原因 */
		open(k = kind){
			if(!KINDS[k]){ return ''; }
			const why = phase === 'off' ? source.ready() : '';
			if(why){ return why; }
			parts();
			close();
			const same = kind === k && phase !== 'off' && phase !== 'leaving';
			kind = k; then = null;
			// 已经开着:照此刻的时刻起。同一种又是同一刻 = 摆回面前;上回改了时刻没画成的,这一下就是再试
			if(phase === 'landed'){
				const f = source.fields(), fresh = !!f && !!board.shown && keyOf(k, f) !== board.shown.key;
				if(fresh){ fields = f; cast(); }
				if(same && !fresh){ placed(); return ''; }
			}
			if(same && phase !== 'landed'){ return ''; }
			if(phase === 'landed'){ prepare(k); sound('select'); changed(); return ''; }
			if(phase === 'rising'){ if(board.shown){ after = k; }else{ prepare(k); } return ''; }      // 正往盘上落:落定了再换
			if(phase === 'off'){ placed(); source.hold(true); fields = source.fields(); t = 0; cast(); }
			phase = 'rising'; wash = 1; board.show(null); prepare(k); fit();
			sound('morph');
			changed();
			return '';
		},
		/** 放回天空。f = 放完以后接着办的(菜单上点了要用天空的一样),这时放得快些 */
		back(f = null){ if(phase === 'off' || (phase === 'leaving' && then && !f)){ return; } then = f; leave(); },      // 正赶着去办别的事:再点一下「回去」不把那件事弄丢
		/** 写在按钮带上的一句 */
		note(text, s){ tell(text, s); },
		/** 看得见房间时原来的天空压不暗(压暗会把房间也盖黑):演员亮起来以后、看着盘时干脆不画它 */
		get covers(){ return covers; },
		/** 演着的时候点一下:直接到头 */
		skip(){
			if(phase === 'rising'){ if(ready || board.shown){ t = Math.max(t, 0.98); } else { t = Math.max(t, HOLD); } return true; }
			if(phase === 'leaving'){ if(then){ wash = Math.min(wash, 0.04); }else{ t = Math.min(t, 0.02); } return true; }
			return false;
		},
		/** 按钮带上点了一颗 */
		press(uv){
			const b = board && board.barAt(uv);
			if(!b){ return null; }
			if(b.id === 'flat:back'){ then = null; leave(); }
			else if(b.id === 'flat:style'){ style = STYLES[(STYLES.findIndex((x)=>x[0] === style) + 1) % STYLES.length][0]; prepare('india'); close(); sound('select'); }
			else { api.open(b.id.slice(5)); }
			return b.id;
		},
		hoverBar(uv){ const b = uv && board ? board.barAt(uv) : null; return !!board && board.hoverAt(b ? b.id : null); },
		get bar(){ return board && board.bar && board.bar.visible && shade > 0.6 ? board.bar : null; },
		zoom(k){
			if(!at || phase === 'off'){ return; }
			const s = board.shown ? board.shown.kind : kind;
			wide[s] = Math.max(WIDE[0], Math.min(WIDE[1], at.width * k));
			resize(wide[s]);
		},
		recenter(){ moved = 3; },      // 新坐标里的头位要过一两帧才量得到
		/** 射线落在盘上哪里(世界坐标);没落在盘上 = null */
		spot(ray){
			const h = at && phase === 'landed' ? hitBoard(at, ray) : null;
			return h && h.u > -0.03 && h.u < 1.03 && h.v > -0.03 && h.v < 1.03 ? spotOf(at, h.u, h.v, 0.002) : null;
		},
		board: ()=>at,

		step({ dt = 0, head, look: g, busy = false }){
			eye = head; if(g){ gaze = g; }
			frames += 1;
			pace.flush();
			// 着色器要在画头显的那张画布上编,所以等到这里
			if(due && renderer.compile){ due = false; const cam = new THREE.PerspectiveCamera(); actors.meshes.concat(ball, board.face).forEach((m)=>{ try{ renderer.compile(m, cam, overlay); }catch(e){ /* 用到时再编 */ } }); }
			if(phase === 'off'){ covers = false; return; }
			if(moved && (moved -= 1) === 0){ placed(); }
			settleWidth(dt);
			if(noteLeft > 0){ noteLeft -= dt; }
			if(phase === 'rising'){
				const slow = t > HOLD ? 1 + Math.abs(look.turn || 0) / 110 : (t < BALL && balled() ? 0.5 : 1), next = t + dt / (calm ? 0.4 : RUN_S) / slow;      // 本来就捧着一颗球:不用退那么久
				if(!board.shown && next >= HOLD){
					t = HOLD;
					if(ready){ board.show(ready); fit(); }
					else { waited += dt; if(waited > WAIT_MOST_S){ fail(L('这张盘等了很久还没算出来', 'This chart is taking too long')); return; } }
				} else { t = next; }
				if(t >= 1){ settle(); }
			}else if(phase === 'leaving'){
				if(!then || calm){ t -= dt / (calm ? 0.4 : (t > BALL ? BACK_S : RUN_S * (balled() ? 0.5 : 1))); }
				else if(t > BALL && wash === 1){ t = Math.max(BALL, t - dt * (1 - BALL) / FOLD_S); }
				else{ wash -= dt / WASH_S; }
				if(t <= 0 || wash <= 0){ covers = false; finish(); return; }
			}else{
				landedFor += dt;
				if(ready && ready !== board.shown){ const was = board.shown; board.show(ready, true); fit(); ready = null; if(was && was.kind !== board.shown.kind){ close(); }else{ renew(); } changed(); }
				if(job){ waited += dt; if(waited > WAIT_MOST_S){ cancel(); fail(L('这张盘等了很久还没算出来', 'This chart is taking too long')); } }
				// 看着盘又从菜单里改了时刻、换了命盘:等它停下来,照新的重画一张
				if(frames % 24 === 0){ const hit = source.moved ? source.moved() : false; if(hit){ stale = true; }else if(stale){ stale = false; const f = source.fields(); if(f){ fields = f; cast(); prepare(kind); } } }
			}
			// 菜单开着:盘让暗,别与菜单叠成一片
			shade += ((busy ? 0.16 : 1) - shade) * Math.min(1, dt / 0.08);
			const from = source.from(eye), dark = veil() === null ? 1 : 0;
			const p = from && sky ? poseAt(t, from, at, eye, look) : null;
			if(p && wash < 1){ p.actors *= Math.max(0, wash * 2 - 1); p.dark *= Math.min(1, wash * 2); p.chart *= Math.max(0, wash * 2 - 1); }
			covers = !dark && (phase === 'landed' || (!!p && p.actors > 0.9) || (!!p && t > HOLD));
			ball.position.set(eye.x, eye.y, eye.z); ball.updateMatrixWorld();
			ball.material.opacity = (phase === 'landed' ? DARK_STILL : DARK * (p ? p.dark : 0)) * dark; ball.visible = ball.material.opacity > 0.004;
			const solid = phase === 'landed' ? 1 : (p ? p.chart : 0);
			board.step(at, solid * SOLID * shade, (phase === 'landed' ? 1 : (t >= HOLD && phase === 'rising' ? Math.min(1, waited / WAIT_TELL_S + (p ? p.chart : 0)) : (p ? p.chart : 0))) * Math.max(0, (shade - 0.3) / 0.7), dt);
			if(phase !== 'landed' && p){ drawActors(calm ? { ...p, actors: 0 } : p); }
			if(frames % 4 === 0){ board.say(words()); }
		},

		// ---------- 指与查看 ----------
		/** 套在模块的「指向与查看」外面:开着盘时指的是盘上的星 */
		wrap(a){
			const mine = (x)=>!!(x && x.flat), mod = ()=>(board && board.shown ? mods[board.shown.kind] : null), facts = (x)=>{ const m = mod(), s = board && board.shown; return (m && s && s.bodies[x.id] && m.facts(x.id, s.data)) || { title: x.id, sub: '', rows: [] }; };
			const aspects = (x)=>{ const m = mod(), s = board && board.shown; return m && m.aspectsOf && s && s.bodies[x.id] ? m.aspectsOf(x.id, s.data) : []; }, targetOf = (id)=>({ key: `f:${board.shown.kind}:${id}`, id, kind: board.shown.kind, flat: true, lockable: false });
			const pass = (name, none)=>(...args)=>(a && typeof a[name] === 'function' ? a[name](...args) : none);
			return Object.assign(Object.create(a || {}), {
				pick(ray, w = 1, o){
					if(phase === 'off'){ return pass('pick', null)(ray, w, o); }
					const h = api.landed && ray ? hitBoard(at, ray) : null;
					if(!h){ return null; }
					let best = null, near = Infinity;
					Object.keys(board.shown.bodies).forEach((id)=>{ const b = board.shown.bodies[id], d = Math.hypot(h.u - b.u, h.v - b.v), r = Math.max(b.size * 0.75, 0.024) * Math.min(1.6, w); if(d < r && d < near){ near = d; best = id; } });
					return best ? targetOf(best) : null;
				},
				label(x, ...rest){ if(!mine(x)){ return pass('label', { title: '' })(x, ...rest); } const f = facts(x); return { title: f.title, kicker: f.sub, plain: true }; },
				detail(x){ if(!mine(x)){ return pass('detail', null)(x); } const f = facts(x), asp = aspects(x), n = f.rows.length - asp.length; return { kicker: KINDS[x.kind].label(), title: f.title, subtitle: f.sub || '', rows: f.rows.slice(0, n), list: asp.length ? { title: L('相位(点一条看那颗星)', 'Aspects (tap to see that body)'), items: asp.map((o, i)=>({ id: o.id, text: f.rows[n + i].join('  ') })) } : null, footer: L('点别的星:换一颗  ·  点空处:收起', 'Tap another body to switch  ·  Tap empty space to close') }; },
				position(x){
					if(!mine(x)){ return pass('position', null)(x); }
					const s = board && board.shown, b = api.landed && s.kind === x.kind ? s.bodies[x.id] : null;
					return b ? spotOf(at, b.u, b.v, 0.004) : null;
				},
				emptyPick: (ray)=>(phase === 'off' ? pass('emptyPick', null)(ray) : null),
				hover: (x)=>{ if(!mine(x)){ pass('hover')(x); } },
				select: (x)=>{ if(!mine(x)){ pass('select')(x); } },
				act(id, x){ if(!mine(x)){ return pass('act')(id, x); } if(board.shown && board.shown.bodies[id]){ show(targetOf(id)); } return undefined; },
				slide: (v, ph, x)=>(mine(x) ? undefined : pass('slide')(v, ph, x)),
				figure: (x)=>(mine(x) ? null : pass('figure', null)(x)),
				...(a && a.samples ? { samples: ()=>a.samples() } : {}),
			});
		},
		probe: ()=>({ phase, kind, style, t: Math.round(t * 1000) / 1000, waited: Math.round(waited * 100) / 100, busy: !!job, note, width: at ? at.width : 0, textures: board ? board.textures() : 0, count: actors ? actors.count : null, turn: look.turn, landedFor,
			bodies: board && board.shown ? Object.keys(board.shown.bodies) : [], bar: board && phase !== 'off' ? words().items.map((x)=>x.id) : [], labels: board && phase !== 'off' ? words().items.map((x)=>x.label) : [], caption: board && phase !== 'off' ? words().note : '' }),
		// 模拟头显要往哪儿指
		pointOf(id){ const s = board && board.shown, b = s ? s.bodies[id] : null; return b ? spotOf(at, b.u, b.v) : null; },
		barPoint(id){ const m = board && board.bar, b = m && m.visible ? board.button(id) : null; return b ? m.localToWorld(m.position.clone().set(b.x, b.y, 0)) : null; },
		dispose(){ offs.forEach((f)=>{ if(typeof f === 'function'){ f(); } }); cancel(); overlay.remove(ball); ball.geometry.dispose(); ball.material.dispose(); if(board){ board.dispose(); actors.dispose(); } board = null; actors = null; phase = 'off'; },
		facing: ()=>(at ? dot(norm(sub(at.P, eye)), gaze) : 1),
	};
	return api;
}
