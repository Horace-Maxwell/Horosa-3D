// 描二十八宿(图形与连到哪了见 mansionTrace.js,画法见 traceView.js):一宿的星亮起来,捏住一颗颗连过去;
// 连对一段升一个音,连完整宿亮起、奏一个和弦,换下一宿。done = 这次沉浸描完的。
import { L, mansionName } from '../questI18n';
import { mansionFigures, createTrace, pickFigure } from './mansionTrace';
import { traceNote } from './xrFx';
import { sub, dot, cross, norm, len, angleDeg, v3 } from './vecMath';

const MIN_ALT = 2;             // 挑要描的宿:地面视角下每颗星至少高出地平线这么多度
const HIDE_ALT = -0.3;         // 落到这么低就不画、也点不中
const REACH_DEG = 2.8;         // 射线离一颗星这么近就算点到
const MOVED_DAYS = 8e-5;       // 约 7 秒,天转 0.03°:没挪过这么多就不重投影、不重摆连线(播放时每帧都在变)
const GLOW_S = 2.6;            // 描完的余辉
const SUNK_S = 1;              // 整宿落到地平线下这么久:换一宿
const UP = v3(0, 1, 0);

//   rig = 见 skyRig.js;data = 星官数据(天文馆画星官的那份);makeView() = 画法
export function createTracing(rig, { data, makeView }){
	const st = { on: false, idx: -1, fig: null, t: null, done: new Set(), pos: [], posVer: 0, jd: null, obs: '', hold: null, celebrate: 0, clock: 0, sunk: 0 };
	let figs = null;
	let view = null;
	const figures = ()=>{
		if(figs === null){ try{ figs = data ? mansionFigures(data) : []; }catch(e){ figs = []; } }
		return figs;
	};
	const ground = ()=>rig.view() === 'ground';
	const project = (fig, f)=>fig.stars.map((s)=>rig.project(s, f));
	const place = ()=>{
		const f = rig.frame();
		if(!st.fig || !f){ return f; }
		const obs = f.obs ? `${f.obs.lat},${f.obs.lon}` : '';
		if(st.jd === null || Math.abs(f.jd - st.jd) > MOVED_DAYS || obs !== st.obs){
			st.jd = f.jd;
			st.obs = obs;
			st.pos = project(st.fig, f);
			st.posVer += 1;
		}
		return f;
	};
	// 射线点到这一宿的哪颗。站在地面:天在无穷远,只比方向(不然手离眼睛那半米会差出零点几度);从外面看:按球面上的位置
	const starAt = (ray)=>{
		if(!ray || !st.fig){ return -1; }
		let best = -1;
		let near = REACH_DEG;
		st.pos.forEach((p, i)=>{
			if(!p || (ground() && p.alt < HIDE_ALT)){ return; }
			const to = ground() ? rig.sky.worldDir(p.h) : sub(rig.sky.worldAt(p.h), ray.origin);
			const a = angleDeg(ray.direction, to);
			if(a < near){ near = a; best = i; }
		});
		return best;
	};
	// 一宿的中心(几颗星方向的平均)与最低那颗的高度
	const centreOf = (fig, f)=>{
		const pts = f ? project(fig, f).filter(Boolean) : [];
		if(!pts.length){ return null; }
		const h = [0, 1, 2].map((k)=>pts.reduce((a, p)=>a + p.h[k], 0));
		const l = Math.hypot(...h) || 1;
		return { h: h.map((x)=>x / l), alt: pts.reduce((a, p)=>a + p.alt, 0) / pts.length, low: pts.reduce((a, p)=>Math.min(a, p.alt), Infinity) };
	};
	// 从头看过去它在哪个方向(单位向量)
	const lookTo = (c)=>(ground() ? rig.sky.worldDir(c.h) : norm(sub(rig.sky.worldAt(c.h), rig.head())));
	const whereIs = (fig)=>{
		const c = centreOf(fig, rig.frame());
		if(!c){ return ''; }
		if(c.alt < 0 && ground()){ return L('还在地平线下(可以从外面看)', 'below the horizon (try the outside view)'); }
		const gaze = rig.gaze();
		const right = cross(gaze, rig.headUp() || UP);
		const d = lookTo(c);
		const ahead = dot(d, gaze);
		if(ahead > 0.75){ return L('就在前方', 'right ahead'); }
		if(ahead < -0.35){ return L('在你身后', 'behind you'); }
		return len(right) > 0 && dot(d, right) > 0 ? L('在你右边', 'to your right') : L('在你左边', 'to your left');
	};
	const intro = (gone = null)=>{
		const { fig } = st;
		const where = whereIs(fig);
		rig.say(L(
			`${gone ? `${gone.name}落下去了,换一宿` : '描二十八宿'} · ${fig.name}(${fig.symbol})${where ? ` · ${where}` : ''} · 从一闪一闪的那颗起,捏住一颗颗连下去`,
			`${gone ? `${mansionName(gone.name)} has set. Next` : 'Trace the mansions'} · ${mansionName(fig.name)}${where ? ` · ${where}` : ''} · Start at the twinkling star and pinch from star to star`,
		), 7);
	};
	// 整宿都在地平线上、还没描过的(站在地面)
	const isUp = (fig, c)=>!st.done.has(fig.name) && !!c && c.low > MIN_ALT;
	const next = (gone = null)=>{
		const all = figures();
		const f = rig.frame();
		const cs = all.map((fig)=>centreOf(fig, f));
		st.sunk = 0;
		if(gone && !all.some((fig, i)=>isUp(fig, cs[i]))){ return; }      // 没有别的可换:留着,等它升起来
		const ball = rig.ball();
		const facing = ball ? norm(sub(rig.head(), ball)) : null;
		const idx = pickFigure(all, st.done, {
			// 站在地面:每颗都在地平线上 2° 以上才挑(地平线下的点不中,描不完;留 2° 是描的这几分钟里天还在转)
			above: (i)=>!ground() || !!(cs[i] && cs[i].low > MIN_ALT),
			// 离视线最近的;从外面看:朝着人的那一面优先
			score: (i)=>(!cs[i] ? -1 : (facing ? dot(rig.sky.worldDir(cs[i].h), facing) : dot(rig.sky.worldDir(cs[i].h), rig.gaze()))),
			after: st.idx,
		});
		st.idx = idx;
		st.fig = idx >= 0 ? all[idx] : null;
		st.t = st.fig ? createTrace(st.fig) : null;
		st.jd = null;
		st.hold = null;
		st.celebrate = 0;
		if(st.fig){
			place();
			intro(gone);
		}else{
			rig.say(L('二十八宿都描完了', 'All 28 mansions traced'), 4);
		}
	};
	const touch = (i)=>{
		const ev = st.t ? st.t.touch(i) : null;
		if(!ev){ return; }
		const { sounds } = rig.svc;
		if(ev.type === 'start'){
			sounds.note(traceNote(0) / 2, { g: 0.035, t: 0.35 });
		}else if(ev.type === 'segment'){
			sounds.note(traceNote(ev.step - 1));
		}else if(ev.type === 'complete'){
			sounds.note(traceNote(ev.step - 1));
			[0, 2, 3].forEach((k, j)=>sounds.note(traceNote(k + 5), { g: 0.045, t: 1.2, at: 0.18 + j * 0.12 }));
			st.done.add(st.fig.name);
			st.celebrate = GLOW_S;
			st.hold = null;
			rig.say(L(
				`${st.fig.name}(${st.fig.symbol})描好了 · 已描 ${st.done.size} / ${figures().length}`,
				`${mansionName(st.fig.name)} done · ${st.done.size} / ${figures().length}`,
			), 3);
		}
	};

	return {
		get on(){ return st.on; },
		can: ()=>!!(rig.geo && figures().length),
		set(on){
			if(on && !(rig.geo && figures().length)){ return; }
			if(on){
				st.on = true;
				st.hold = null;
				if(!view){ try{ view = makeView(); }catch(e){ view = null; } }
				if(st.done.size >= figures().length){ st.done.clear(); }   // 全描完了再开:从头再来
				next();
			}else{
				this.stop();
			}
			rig.sound('toggle');
		},
		// 收起(不出声):换成量角度时也用
		stop(){
			if(!st.on){ return; }
			st.on = false;
			st.fig = null;
			st.t = null;
			st.hold = null;
			st.celebrate = 0;
			if(view){ view.hide(); }
			rig.say(null);
		},
		// 天空里按下:指着这一宿的星就是在描(这一捏不点星)
		down(press){
			if(!st.on || !st.fig || st.celebrate > 0 || press.late || !press.ray || rig.deepActive()){ return null; }
			place();
			const i = starAt(press.ray);
			if(i < 0){ return null; }
			const mine = { ray: press.ray };
			st.hold = mine;
			const g = rig.svc.gestures;
			if(g && press.src){ g.claim(press.src, true); }
			touch(i);
			return {
				claim: true,
				move(ray){ mine.ray = ray || null; },
				up(){ if(st.hold === mine){ st.hold = null; } return true; },
			};
		},
		// 换了视角(从外面看不算折射):重新投影
		moved(){ st.jd = null; },
		// 系统菜单盖上时可能收不到松手:不再连
		release(){ st.hold = null; },
		step(dt){
			if(!st.on || !view){ return; }
			if(rig.deepActive()){ view.hide(); st.hold = null; return; }      // 走进星空:星都不在天上那个位置了
			st.clock += dt;
			if(st.celebrate > 0){
				st.celebrate -= dt;
				if(st.celebrate <= 0){ next(); }
			}
			if(!st.fig){
				view.hide();
				return;
			}
			place();
			// 时间走过了(快放、跳到别的时刻、换了地方):这一宿全落到地平线下,一颗也看不见、点不中 —— 换一宿
			const down = ground() && !st.hold && st.celebrate <= 0 && st.pos.length > 0 && st.pos.every((p)=>!p || p.alt < HIDE_ALT);
			st.sunk = down ? st.sunk + dt : 0;
			if(st.sunk > SUNK_S){ next(st.fig); }
			const ray = st.hold ? st.hold.ray : null;
			if(ray){
				const i = starAt(ray);
				if(i >= 0){ touch(i); }
			}
			view.show(st.fig, st.pos, st.posVer, {
				drawn: st.t.drawn,
				current: st.t.current,
				next: st.t.next(),
				hover: null,
				celebrate: st.celebrate > 0 ? Math.min(1, st.celebrate / GLOW_S) : 0,
				hideBelow: ground(),
				t: st.clock,
			});
			const cur = st.t.current;
			const from = st.hold && ray && cur !== null ? st.pos[cur] : null;
			view.band(from, from ? rig.skyDir(ray) : null);
		},
		read: ()=>({ on: st.on, fig: st.fig ? st.fig.name : null, done: st.done.size, celebrate: st.celebrate }),
		// 正在描的这一宿:各星从头看过去的方向、连线、下一颗该连哪颗
		info(){
			place();
			if(!st.fig || !st.t){ return null; }
			return {
				name: st.fig.name, lines: st.fig.lines, drawn: [...st.t.drawn], current: st.t.current, next: st.t.next(),
				dirs: st.pos.map((p)=>(p ? { ...lookTo(p), alt: p.alt } : null)),
			};
		},
		dispose(){ st.on = false; st.hold = null; if(view){ view.dispose(); view = null; } },
	};
}

