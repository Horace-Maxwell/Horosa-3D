// 面板「找星」「天象」「地点」三页与带着看一遍(单子与推算见 skyGuide.js):点了哪一样,天转过去、打开它的信息卡、要放大就锁住再开镜。
import { L } from '../questI18n';
import { D2R, R2D, clamp } from '../../components/planetarium/sky/vec';
import { lensFactor, readLensSize } from './lensPref';
import { lensDeg, lensReach } from './sky/lensReach';
import { layoutPanel, noteLines, textWidth } from './xrPanel';

const FACE_SECONDS = 8;            // 转过去最多等这么久(引擎自己六秒收手并回话,这里只防它没回话)
const TOUR_S = 10.5;               // 带着看:一样停这么久
const TOUR_TEXT_S = 10;
const PLAN_S = 0.5, PLAN_WAIT_S = 20;      // 带着看、单子还没排出来:隔这么久问一回,最多等这么久
const WORTH = { find: 1.04, events: 5 };      // 放大不到这么多倍就不给「放大看」(天象页那一行还有别的按钮,说明又长)
const GUIDE_ID = /^(find|findcat|evcat|event|place):|^(find-top|find-path|find-zoom|event-place|event-back|event-ahead|tour)$/;
const SKY_ID = /^(find|event|place):|^(find-top|find-path|find-zoom|event-place|tour)$/;      // 说的是贴在天上的星:正走在星空里、拨到了别的年代,先回来

// 放大看:圆面占镜子六成(土星连环),星云留出四周,恒星只近一点看得见伴星(都同桌面版 SkyEngine.closeFov)。返回放大几倍(不值得放大 = 1)
export function zoomFor(t, scn, lens = lensFactor(readLensSize())){
	if(!t){ return 1; }
	let deg = 8;
	if(t.kind === 'body'){
		const b = scn && scn.bodies ? scn.bodies[t.id] : null;
		if(b && b.hidden && b.parent){ return zoomFor({ ...t, id: b.parent }, scn, lens); }      // 转到行星背后了:看它在行星后面的哪里
		if(!b || b.point || !(b.radius > 0 || b.comet)){ return 1; }
		deg = b.comet ? 12 : b.radius * 2 * R2D * (t.id === 'Saturn' ? 2.9 : 1.6);
	}else if(t.kind === 'dso'){
		deg = clamp((t.size || D2R) * R2D * 2.6, 0.12, 30);
	}else if(t.kind !== 'star'){      // 星座、星官、辐射点:铺开几十度,放大了反而看不全
		return 1;
	}
	return clamp(lensDeg(lens) / deg, 1, lensReach(t, scn, lens));
}

//   rig = 见 skyRig.js;guide = skyGuide(sky, …)
export function createGuiding(rig, guide){
	let face = null;              // 正替人转过去的那一个:{ id, left, shown, zoom }
	let last = null;              // 上回说的是哪一个(放大看的就是它)
	let where = '';               // 在哪一页点的:只在那一页给「放大看」(两页的说明各说各的)
	let wait = 0;
	let late = 0;                 // 等单子等了多久
	let shown = 0;                // 这一趟带着看了几样
	let mag = false;              // 镜子是我们为「放大看」开的:去看别的就先收起来,不然满镜空天
	const { find, events, places } = guide;

	// 天转过去、让这一个(单子上的写法,如 body:Mars)到正前方,并打开它的信息卡;刚跳了时刻的等那片天落地再转
	const lookAt = (id, from = where, zoom = false)=>{
		rig.svc.unlock();
		if(face && face.shown){ rig.svc.lookAt(null); }
		if(mag){ mag = false; rig.svc.setLens(1); }
		face = id ? { id, left: FACE_SECONDS, shown: false, zoom } : null;
		if(id){ last = id; where = from; }
	};
	const enlarge = (id)=>{
		const { ins } = rig.svc;
		const f = zoomFor(rig.host(guide.target(id)), rig.sky.scn);
		if(!(f > 1.04) || !ins || !ins.selected){ return; }
		if(!ins.locked){ ins.toggleLock(); }
		rig.svc.setLens(f);
		mag = true;
		rig.sound('zoomIn');
	};
	const stepFace = (dt)=>{
		if(!face || !guide.settled()){ return; }
		if(!face.shown){
			const mine = face;
			mine.shown = true;
			const t = guide.target(mine.id);
			if(t){ rig.svc.show(t); }
			if(!rig.placeOf(guide.position(mine.id))){ face = null; return; }
			rig.svc.lookAt(()=>rig.placeOf(guide.position(mine.id)), (ok)=>{
				if(face !== mine){ return; }
				face = null;
				if(mine.zoom && ok !== false){ enlarge(mine.id); }
			});
			return;
		}
		face.left -= dt;
		if(face.left <= 0){ face = null; }
	};
	// 正锁着它、开着镜
	const zoomed = ()=>{
		const { ins } = rig.svc;
		const t = ins && ins.locked && rig.lensOn() && last ? guide.target(last) : null;
		return !!(t && ins.selected && ins.selected.key === t.key);
	};
	// 在天上、放大了有东西看的才给这颗按钮
	const zoomItem = (tab)=>{
		if(!last || tab !== where || rig.deepActive()){ return []; }
		const on = zoomed();
		const h = on ? null : rig.enuOf(guide.position(last));
		if(!on && !(h && h[2] > 0 && zoomFor(rig.host(guide.target(last)), rig.sky.scn) > WORTH[tab])){ return []; }
		return [{ id: 'find-zoom', label: L('放大看', 'Zoom in'), kind: 'toggle', on }];
	};
	// 太阳:一年里同一钟点的位置连成的 8 字(天文馆自己的图层,这里只是顺手开关)
	const sunPath = ()=>(last === 'body:Sun' && where === 'find' ? [{ id: 'toggle:analemma', label: L('日行迹', 'Analemma'), kind: 'toggle', on: !!(rig.sky.engine.layers || {}).analemma }] : []);

	// 那一行说明写不全(末尾要出省略号)= 按钮占得太多。估字宽不量画布;英文的估宽偏大一成
	const ruler = { measureText: (t)=>({ width: textWidth(t, 32) * (/[㐀-鿿]/.test(t) ? 1 : 0.9) }) };
	let fit = { key: '', ok: true };
	const readable = (tab, pg)=>{
		const key = `${tab}|${pg.note}|${pg.actions.map((a)=>a.label).join('|')}`;
		if(fit.key !== key){
			const at = layoutPanel({ module: 'planetarium', tab, [tab]: { ...pg, items: [] } }).labels.find((l)=>l.note);
			fit = { key, ok: !at || !noteLines(ruler, pg.note, at.w).join('').endsWith('…') };
		}
		return fit.ok;
	};
	const page = (g, on, more)=>({ cols: g.cols, high: !!g.high, cats: g.cats(), items: on ? g.items() : [], note: on ? g.note() : '', actions: on ? [...more(), ...g.actions()] : [] });
	return {
		get facing(){ return face ? face.id : null; },
		owns: (id)=>GUIDE_ID.test(id),
		// 只排看得见的那一页的单子(找星要逐颗算在不在天上);别的页只占住位置
		pages(tab){
			if(tab === 'events'){ events.sync(); }
			const out = {
				find: page(find, tab === 'find', ()=>[...sunPath(), ...zoomItem('find')]),
				events: page(events, tab === 'events', ()=>zoomItem('events')),
				places: places.items(), touring: !!events.touring,
			};
			const pg = out[tab];      // 说明长、按钮又多的那几样:先让说明写全,「放大看」不出(摇杆照样开得了镜)
			if(pg && pg.actions && pg.actions.some((a)=>a.id === 'find-zoom' && !a.on) && !readable(tab, pg)){ pg.actions = pg.actions.filter((a)=>a.id !== 'find-zoom'); }
			const own = guide.pages ? guide.pages(tab) : null;      // 打字查找自己排行(见 skyGuide.js)
			if(own && own.over){ out.over = own.over; }
			return out;
		},
		shown(tab){ if(tab === 'events'){ events.ensure(); } },
		fresh(){ find.shut(); },
		act(id){
			if(SKY_ID.test(id)){ rig.comeBack(); }
			const cut = id.indexOf(':');
			const key = cut < 0 ? '' : id.slice(cut + 1);
			switch(cut < 0 ? id : id.slice(0, cut)){
			case 'findcat': find.setCat(key); last = null; break;
			case 'find': find.go(key); lookAt(key, 'find'); break;
			case 'find-top': lookAt(find.top(), 'find'); break;
			case 'find-path': find.path(); break;
			case 'find-zoom':
				if(zoomed()){ mag = false; rig.svc.setLens(1); rig.svc.unlock(); }
				else if(last){ rig.svc.closePanel(); if(rig.view() !== 'ground'){ rig.svc.setView('ground'); } lookAt(last, where, true); }
				break;
			case 'evcat': events.setCat(key); last = null; break;
			case 'event': lookAt(events.go(Number(key)), 'events'); break;
			case 'tour': events.tour(!events.touring); wait = 0; late = 0; shown = 0; if(events.touring){ rig.stopTrace(); rig.stopMeasure(); rig.svc.closePanel(); } break;
			case 'event-place': lookAt(events.there(), 'events'); break;
			case 'event-back': events.turn(-1); last = null; break;
			case 'event-ahead': events.turn(1); last = null; break;
			default: places.go(key);
			}
			rig.sound('select');
		},
		stopTour(){ if(events.touring){ events.tour(false); } },
		stepFace,
		// 带着看一遍:转到一样、说一句,隔十来秒换下一样;打开面板就等着(面板上可以停)
		stepTour(dt){
			if(!events.touring || rig.panelOpen() || face){ return; }
			if(events.strayed()){ events.tour(false); return; }
			wait -= dt;
			if(wait > 0){ return; }
			if(events.waiting){
				wait = PLAN_S; late += PLAN_S;
				events.sync();
				if(events.waiting){
					if(late > PLAN_WAIT_S){ events.tour(false); rig.say(L('今晚的星空没取到,过一会儿再试', 'Tonight’s sky did not load. Try again in a moment'), 5); }
					else if(!rig.banner()){ rig.say(L('正在推算今晚看什么…', 'Working out tonight’s sky…'), 3); }
					return;
				}
			}
			const it = events.next();
			if(!it){ rig.say(shown ? L('今晚就看这些', 'That is tonight\'s sky') : events.note(), 4); return; }
			shown += 1;
			lookAt(it.id, 'events');
			rig.say(it.text, TOUR_TEXT_S);
			wait = TOUR_S;
			rig.sound('snap');
		},
		drop(){ face = null; },
	};
}
