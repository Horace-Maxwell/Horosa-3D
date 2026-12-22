// 天文馆交给头显的「带路」:找一颗星 / 一颗行星 / 一宿(转过去、说清此刻在哪),跳到某件天象,换一个地方看天。
// 只调天文馆组件已有的方法(跳时刻、换观测点)与它画面上现成的位置,不另起一套天空。
//   座标:场景里 x = 东、y = 天顶、z = 北(天文馆自己的约定,见它的 skyMath)。
import { L, mansionName } from '../questI18n';
import { mansionFigures } from './mansionTrace';
import { bodyLabel, BODY_IDS, createEventBook, eventText, placeText, EVENT_CATS } from './skyEvents';
import { PATH_BODIES } from './skyPath';
import { DAY_STEP_SPEED } from './dayStep';
import { DEEP_SKY, deepFact, deepName, planTonight } from './tonight';
import { lighting, magnitude } from './planets';
import { clockTime } from '../clockTime';
import { QUEST_YEAR_MIN, QUEST_YEAR_MAX } from '../questProfile';

const DEG = Math.PI / 180;
// 亮星:星表编号(HR)→ 中文通称、英文名。全天最亮的一批里挑耳熟能详的,加上北极星与大陵五
export const GUIDE_STARS = [
	[2491, '天狼星', 'Sirius'], [2326, '老人星', 'Canopus'], [5340, '大角', 'Arcturus'], [7001, '织女星', 'Vega'], [1708, '五车二', 'Capella'],
	[1713, '参宿七', 'Rigel'], [2943, '南河三', 'Procyon'], [2061, '参宿四', 'Betelgeuse'], [472, '水委一', 'Achernar'], [7557, '牛郎星', 'Altair'],
	[1457, '毕宿五', 'Aldebaran'], [6134, '心宿二', 'Antares'], [5056, '角宿一', 'Spica'], [2990, '北河三', 'Pollux'], [8728, '北落师门', 'Fomalhaut'],
	[7924, '天津四', 'Deneb'], [3982, '轩辕十四', 'Regulus'], [2891, '北河二', 'Castor'], [424, '北极星', 'Polaris'], [936, '大陵五', 'Algol'],
];
const QUADRANTS = [['east', '东方七宿', 'East'], ['north', '北方七宿', 'North'], ['west', '西方七宿', 'West'], ['south', '南方七宿', 'South']];
export const FIND_CATS = [['bodies', '日月行星', 'Planets'], ['stars', '亮星', 'Stars'], ...QUADRANTS];
const WINDS = [['北方', 'north'], ['东北方', 'northeast'], ['东方', 'east'], ['东南方', 'southeast'], ['南方', 'south'], ['西南方', 'southwest'], ['西方', 'west'], ['西北方', 'northwest']];
// 换个地方看天:经度与时区不动,只换纬度(同一时刻,只是站的地方不同)
const POLE = 89.9;
export const GUIDE_PLACES = [['np', '北极', 'North Pole', ()=>POLE], ['eq', '赤道', 'Equator', ()=>0], ['mirror', '赤道另一侧', 'Other hemisphere', (lat)=>-lat], ['sp', '南极', 'South Pole', ()=>-POLE]];
const MOON_LAG = 1.0366;   // 月亮每天往东挪 13°:它的「一圈」比恒星长这么多
const SETTLE_MS = 20000;   // 等跳过去的那片天落地,最多等这么久

const altitudeOf = (p)=>{
	const l = Math.hypot(p.x, p.y, p.z);
	return l > 0 ? Math.asin(Math.max(-1, Math.min(1, p.y / l))) / DEG : 0;
};
export function windOf(p){
	const az = ((Math.atan2(p.x, p.z) / DEG) % 360 + 360) % 360;
	const w = WINDS[Math.round(az / 45) % 8];
	return L(w[0], w[1]);
}

// 同一瞬间换一个时区写(天文馆的 setZone 留着钟面、挪了瞬间)
export function sameInstant(time, zone){
	const t = time.clone();
	const jd = t.jdn;
	t.setZone(zone);
	t.add((jd - t.jdn) * 24, 'h');
	return t;
}

//   sky = planetariumSky(inst)(天空几何);asterisms = 星官数据(二十八宿的名目);ask = 向引擎要天象(测试可换);
//   makePath(opts) = 行星走过的路(见 skyPath;没给 = 没有这一项);makeMeteors(opts) = 流星雨(见 meteorView)
export function skyGuide(inst, { sky, asterisms = null, ask, makePath = null, makeMeteors = null, now = ()=>Date.now() } = {}){
	const R = ()=>(inst && !inst._isUnmounted ? inst.renderer : null);
	const time = ()=>inst.playbackLastFrameTime || (inst.state && inst.state.time) || null;
	let version = 0;          // 单子变了(引擎回话):面板跟着重画
	let cat = 'bodies';
	let last = null;          // 刚找的那一个
	let pickedEv = null;      // 刚点的那件天象
	let landing = 0;          // 跳出去的时刻;0 = 没在等
	let figs = null;

	// —— 找 ——
	let hr = null;
	let hrOf = null;
	const star = (id)=>{
		const r = R();
		const cat8k = r && r.lastData && r.lastData.stars && r.lastData.stars.catalog;
		if(!cat8k){ return null; }
		if(hrOf !== cat8k){
			hrOf = cat8k;
			hr = new Map();
			const want = new Set(GUIDE_STARS.map((s)=>`bsc5-${s[0]}`));
			cat8k.forEach((s)=>{ if(want.has(s.id)){ hr.set(s.id, s); } });
		}
		return hr.get(id) || null;
	};
	const mansions = (quarter)=>{
		if(!figs){ figs = asterisms ? mansionFigures(asterisms) : []; }
		return figs.filter((f)=>f.group.startsWith(quarter));
	};
	const mesh = (id)=>{
		const r = R();
		const m = r && r.bodyMeshes ? r.bodyMeshes[id] : null;
		return m && !(m.isDisposed && m.isDisposed()) && m.metadata && m.metadata.body ? m : null;
	};
	// 单子上的一项 → 头显认的对象(与指着它点中时同一个 key,见 planetariumInspect)
	const targetOf = (id)=>{
		const key = id.slice(id.indexOf(':') + 1);
		const m = mesh(key);
		if(m){
			const body = m.metadata.body;
			return { key: `b:${body.id || body.name || key}`, item: body };
		}
		const o = id.startsWith('deep:') ? DEEP_SKY.find((x)=>x.id === key) : null;
		if(o){ return { key: `n:${o.id}`, item: { ...o, kind: 'deepSky' } }; }
		const s = id.startsWith('star:') ? star(key) : null;
		return s ? { key: `s:${s.hipId != null ? s.hipId : s.name}`, item: { ...s, kind: 'catalogStar', layer: 'stars' } } : null;
	};
	const whereIs = (id)=>{
		if(id === 'radiant'){
			const f = sky.frame();
			return f && pickedEv ? sky.project({ ra: pickedEv.ra, decl: pickedEv.decl, epoch: 'J2000' }, f) : null;
		}
		const key = id.slice(id.indexOf(':') + 1);
		if(id.startsWith('deep:')){
			const o = DEEP_SKY.find((x)=>x.id === key);
			const f = sky.frame();
			return o && f ? sky.project(o, f) : null;
		}
		if(id.startsWith('star:')){
			const s = star(key);
			const f = sky.frame();
			return s && f ? sky.project(s, f) : null;   // 星点那一层里要扫八千多颗才找得到它,直接按坐标投影
		}
		const m = mesh(key);
		return m ? m.getAbsolutePosition() : null;
	};
	const items = (c)=>{
		if(c === 'bodies'){
			return BODY_IDS.map((b)=>({ id: `body:${b}`, label: bodyLabel(b) }));
		}
		if(c === 'stars'){
			return GUIDE_STARS.map(([n, zh, en])=>({ id: `star:bsc5-${n}`, label: L(zh, en) }));
		}
		const q = QUADRANTS.find((x)=>x[0] === c);
		return q ? mansions(q[1].slice(0, 2)).map((f)=>({ id: `mansion:${f.name.slice(0, 1)}`, label: mansionName(f.name) })) : [];
	};
	const nameOf = (id)=>{
		if(id.startsWith('deep:')){ const o = DEEP_SKY.find((x)=>x.id === id.slice(5)); return o ? deepName(o) : ''; }
		const all = FIND_CATS.reduce((acc, c)=>acc || items(c[0]).find((x)=>x.id === id) || null, null);
		return all ? all.label : '';
	};
	// 接下来几小时后升起、几小时后最高
	const track = (id)=>{
		const f = sky.frame();
		const p = whereIs(id);
		const eq = f && p ? sky.angles(p, f) : null;
		if(!eq){ return null; }
		const r = sky.risings(eq.ra, eq.decl, f);
		const lag = id === 'body:Moon' ? MOON_LAG : 1;
		return { ...r, rise: r.rise === null ? null : r.rise * lag, top: r.top * lag };
	};
	const clockAfter = (h)=>{
		const t = time().clone();
		t.add(h, 'h');
		return t.format('HH:mm');
	};
	const describe = (id)=>{
		const p = whereIs(id);
		const name = nameOf(id);
		if(!p){
			return L(`${name}:这会儿画面上没有它`, `${name} is not in the picture right now`);
		}
		const alt = altitudeOf(p);
		if(alt >= 0){
			return L(`${name}:在${windOf(p)},高 ${Math.round(alt)}°`, `${name}: ${windOf(p)}, ${Math.round(alt)}° up`);
		}
		const t = track(id);
		if(t && t.never){
			return L(`${name}:在这个地方永远升不起来`, `${name} never rises from this place`);
		}
		const when = t && t.rise !== null ? L(`,约 ${clockAfter(t.rise)} 升起`, `, rises ~${clockAfter(t.rise)}`) : '';
		return L(`${name}:在地平线下 ${Math.round(-alt)}°${when}`, `${name}: ${Math.round(-alt)}° below the horizon${when}`);
	};
	// 不在天上、但会升起来的:给一个「跳到它最高时」
	const canWait = (id)=>{
		const p = whereIs(id);
		if(!p || altitudeOf(p) >= 0){ return false; }
		const t = track(id);
		return !!(t && !t.never);
	};

	// —— 跳 ——
	const jump = (t)=>{
		const y = Number(t.year) * (Number(t.ad) === -1 ? -1 : 1);
		if(y < QUEST_YEAR_MIN || y > QUEST_YEAR_MAX){
			return false;
		}
		landing = now();
		inst.jumpToTime(t);
		return true;
	};
	const settled = ()=>{
		if(!landing){ return true; }
		if((inst._jumpFullPending || inst.requestInFlight) && now() - landing < SETTLE_MS){
			return false;
		}
		landing = 0;
		return true;
	};

	// —— 地点 ——
	const geo = ()=>{
		const f = sky.frame();
		return f && f.obs ? { lat: Number(f.obs.lat), lon: Number(f.obs.lon) } : null;
	};
	const moveTo = (lat, lon, name)=>{
		const zone = time().zone;
		inst.changeObserverGeo({ lat, lng: lon, gpsLat: lat, gpsLng: lon, name, zone });
	};
	const over = ()=>(inst.state && inst.state.observerOverride) || null;
	const homeLat = ()=>{
		const f = inst.props && inst.props.fields;
		const v = f && f.gpsLat ? Number(f.gpsLat.value) : NaN;
		return Number.isFinite(v) ? v : 0;
	};

	// —— 天象 ——
	const book = createEventBook({
		ask,
		onChange: ()=>{
			version += 1;
			if(pickedEv){ pickedEv = book.same(pickedEv) || pickedEv; }
			if(meteors && meteors.event && pickedEv && pickedEv !== meteors.event && pickedEv.shower === meteors.event.shower){ meteors.show(pickedEv); }
		},
		where: ()=>{
			const t = time();
			const g = geo();
			return t && g ? { jd: Number(t.jdn), zone: t.zone, lat: g.lat, lon: g.lon } : null;
		},
	});
	const timeOf = (ev, jd = ev.jd)=>{
		const t = clockTime(`${ev.date} ${ev.time}`, time().zone);
		if(jd !== ev.jd){ t.add((jd - ev.jd) * 24, 'h'); }
		return t;
	};
	// 此地看不到或只看得到偏食、而人又不在食甚处的日食
	const farEclipse = (ev)=>{
		const g = ev && ev.kind === 'solarEclipse' && ev.place && (!ev.here || ev.here.type === 'partial') ? geo() : null;
		return !!g && !(Math.abs(g.lat - ev.place.lat) < 0.5 && Math.abs(g.lon - ev.place.lon) < 0.5);
	};

	// —— 行星走过的路 ——
	const path = makePath ? makePath({ zone: ()=>time().zone, onChange: ()=>{ version += 1; } }) : null;
	const pathOf = (id)=>(path && id && id.startsWith('body:') && PATH_BODIES.includes(id.slice(5)) ? id.slice(5) : null);
	const walking = ()=>!!(inst.state && Number(inst.state.speed) === DAY_STEP_SPEED);
	const pathNote = (id)=>{
		if(!path || !path.body || pathOf(id) !== path.body){ return ''; }
		if(path.failed){ return L(' · 路没算出来', ' · path failed'); }
		const f = sky.frame();
		const turn = f ? path.next(f.jd) : '';
		return turn ? ` · ${turn}` : '';
	};

	// —— 流星雨 ——
	const meteors = makeMeteors ? makeMeteors({ label: (ev)=>L(`${eventText(ev).title}从这里来`, `${eventText(ev).title} radiate from here`) }) : null;
	const meteorNote = (ev)=>{
		const p = whereIs('radiant');
		const alt = p ? altitudeOf(p) : -1;
		if(!ev.here){ return L('极大时此地看不到(天亮着或辐射点升不起来)', 'Not visible here at its peak'); }
		const where = alt >= 0 ? L(`辐射点在${windOf(p)},高 ${Math.round(alt)}°`, `Radiant ${windOf(p)}, ${Math.round(alt)}° up`) : L('辐射点在地平线下', 'Radiant below the horizon');
		const n = meteors ? meteors.rate() : null;
		return n ? L(`${where};画面放快 ${n.times} 倍`, `${where}; shown ${n.times}× faster`) : where;
	};
	// 单子上的一件该看哪儿
	const aimOf = (ev)=>(ev.kind === 'meteors' ? 'radiant' : `body:${ev.target}`);

	// —— 今晚看什么(见 tonight.js) ——
	const tonight = { on: false, plan: null, at: '', picked: null, touring: -1 };
	const makePlan = ()=>{
		const f = sky.frame();
		if(!f){ return; }
		tonight.at = `${f.obs.lat},${f.obs.lon}`;
		tonight.from = f.jd;
		const R0 = R();
		const body = (id)=>{ const m = mesh(id); return m ? m.metadata.body : null; };
		// 太阳、月亮、行星一晚上在群星间挪得不多:按此刻的赤经赤纬推到那一刻(月亮每小时往东半度,补上)
		const spot = (id, jd)=>{
			const key = id.slice(id.indexOf(':') + 1);
			const src = id.startsWith('body:') ? body(key) : (id.startsWith('star:') ? star(key) : DEEP_SKY.find((x)=>x.id === key));
			if(!src || !Number.isFinite(Number(src.ra))){ return null; }
			const ra = Number(src.ra) + (key === 'Moon' ? (jd - f.jd) * 13.18 : (key === 'Sun' ? (jd - f.jd) * 0.986 : 0));
			const p = sky.project({ ra, decl: Number(src.decl), ofDate: id.startsWith('body:') }, { ...f, jd }, 1);
			return p ? { alt: altitudeOf(p), az: ((Math.atan2(p.x, p.z) / DEG) + 360) % 360 } : null;
		};
		const sun = body('Sun');
		const moon = body('Moon');
		const lit = sun && moon ? (1 - Math.cos((Number(moon.lon) - Number(sun.lon)) * DEG)) / 2 : 0;
		tonight.plan = planTonight({
			jd: f.jd, where: (id, jd)=>spot(id, jd) || { alt: -90, az: 0 }, moon: { lit },
			planets: R0 ? ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'].filter((id)=>body(id)).map((id)=>({ id, mag: magnitude(id, f.jd) })) : [],
			stars: GUIDE_STARS.map(([n])=>star(`bsc5-${n}`)).filter(Boolean).map((s)=>({ id: s.id, mag: Number(s.mag) })),
		});
		tonight.picked = null;
	};
	// 一样东西配的那句话
	const story = (id)=>{
		const f = sky.frame();
		const key = id.slice(id.indexOf(':') + 1);
		if(id.startsWith('deep:')){ const o = DEEP_SKY.find((x)=>x.id === key); return o ? L(`${deepName(o)}:${deepFact(o)}`, `${deepName(o)}. ${deepFact(o)}`) : ''; }
		if(id.startsWith('star:')){
			const s = star(key);
			const r = R();
			const cat8k = (r && r.starFullCatalog) || [];
			const ly = s && r && r._questLight ? r._questLight(cat8k.indexOf(s) >= 0 ? cat8k.indexOf(s) : cat8k.findIndex((x)=>x.id === s.id)) : null;
			if(!ly){ return nameOf(id); }
			const n = ly < 20 ? ly.toFixed(1) : Math.round(ly);
			return L(`${nameOf(id)}:${n} 光年外,现在看到的光是 ${Math.round(ly)} 年前出发的`, `${nameOf(id)}: ${n} light-years away. The light you see left it ${Math.round(ly)} years ago`);
		}
		if(key === 'Moon'){ return L('月亮:三十八万公里外,光走一秒多就到', 'The Moon: 380,000 km away. Its light takes just over a second'); }
		const { d } = lighting(key, f ? f.jd : 2461396);
		const min = Math.round(d * 8.3167);
		return L(`${nameOf(id)}:离我们 ${d.toFixed(1)} 倍日地距离,光要走 ${min} 分钟`, `${nameOf(id)}: ${d.toFixed(1)} times as far as the Sun. Its light takes ${min} minutes`);
	};

	const guide = {
		get version(){ return version; },
		dispose(){ if(path){ path.dispose(); } if(meteors){ meteors.dispose(); } },
		pathState: ()=>(path ? path.check() : null),
		meteorState: ()=>(meteors ? meteors.check() : null),
		settled,
		find: {
			get cols(){ return QUADRANTS.some((q)=>q[0] === cat) ? 4 : 5; },   // 英文的宿名(拼音 + 译名)长,一行放四个
			cats: ()=>FIND_CATS.map(([id, zh, en])=>({ id: `findcat:${id}`, label: L(zh, en), active: id === cat })),
			items: ()=>items(cat).map((it)=>{
				const p = whereIs(it.id);
				return { id: `find:${it.id}`, label: it.label, active: it.id === last, dim: !p || altitudeOf(p) < 0 };
			}),
			note: ()=>(last ? describe(last) + pathNote(last) : L('点一颗,天就转到它那边;暗的此刻在地平线下', 'Pick one and the sky turns to it. Dim ones are below the horizon')),
			actions: ()=>[
				...(pathOf(last) ? [{ id: 'find-path', label: path.body === pathOf(last) ? L('收起它的路', 'Hide path') : L('看它走的路', 'Show path'), active: path.body === pathOf(last) }] : []),
				// 画着它的路:一步一天地走给人看(与「时间」页的「一天一步」是同一档)
				...(pathOf(last) && walking() ? [{ id: 'play:0', label: L('停下', 'Stop'), active: true }] : []),
				...(pathOf(last) && !walking() && path.body === pathOf(last) ? [{ id: `play:${DAY_STEP_SPEED}`, label: L('一天一步', 'Day by day') }] : []),
				...(last && canWait(last) ? [{ id: 'find-top', label: L('跳到它最高时', 'When highest') }] : []),
			],
			// 画 / 收起刚找的这颗行星走过的路
			path(){ return pathOf(last) ? path.toggle(pathOf(last)) : null; },
			setCat(c){ cat = c; last = null; },
			// 返回要转过去的对象;找不到(被星等档藏起来等)= null
			go(id){ last = id; return targetOf(id); },
			top(){
				const t = last ? track(last) : null;
				if(!t){ return null; }
				const to = time().clone();
				to.add(t.top, 'h');
				return jump(to) ? last : null;
			},
		},
		target: targetOf,
		position: whereIs,
		events: {
			cats: ()=>[{ id: 'evcat:tonight', label: L('今晚', 'Tonight'), active: tonight.on }, ...EVENT_CATS.map((c)=>({ id: `evcat:${c.id}`, label: c.label(), active: !tonight.on && c.id === book.cat }))],
			items: ()=>(tonight.on ? ((tonight.plan && tonight.plan.list) || []).map((it, i)=>({
				id: `event:${i}`, label: nameOf(it.id), active: it.id === tonight.picked,
				sub: L(`${windOf({ x: Math.sin(it.az * DEG), z: Math.cos(it.az * DEG) })},高 ${Math.round(it.alt)}°`, `${windOf({ x: Math.sin(it.az * DEG), z: Math.cos(it.az * DEG) })}, ${Math.round(it.alt)}° up`),
			})) : book.page().map(({ ev, index })=>{
				const tx = eventText(ev);
				return { id: `event:${index}`, label: tx.title, sub: `${ev.date} ${ev.time.slice(0, 5)}${tx.note ? ` · ${tx.note}` : ''}`, active: ev === pickedEv };
			})),
			note(){
				if(tonight.on){
					if(!tonight.plan || tonight.plan.jd === null){ return L('这几天这里整夜不黑,换个地方看吧', 'It never gets dark here at this time of year'); }
					return tonight.picked ? story(tonight.picked) : L('天黑以后值得看的几样。点一样,或者让我带你看一遍', 'Worth a look once it is dark. Pick one, or take the tour');
				}
				if(book.busy){ return L('正在推算…', 'Computing…'); }
				if(book.failed){ return L('没算出来,再点一次分类试试', 'That did not work. Tap the category again'); }
				if(!pickedEv){ return L('点一件,就去到那一刻', 'Pick one to go to that moment'); }
				if(farEclipse(pickedEv)){
					return L(`食甚处在 ${placeText(pickedEv.place)}`, `Best seen from ${placeText(pickedEv.place)}`);
				}
				return pickedEv.kind === 'meteors' ? meteorNote(pickedEv) : describe(`body:${pickedEv.target}`);
			},
			actions(){
				if(tonight.on){
					return tonight.plan && tonight.plan.list.length ? [{ id: 'tour', label: tonight.touring >= 0 ? L('停下', 'Stop') : L('带我看一遍', 'Take the tour'), active: tonight.touring >= 0 }] : [];
				}
				const out = [];
				if(farEclipse(pickedEv)){ out.push({ id: 'event-place', label: L('去那里看', 'Go there') }); }
				if(over()){ out.push({ id: 'place:home', label: L('回命盘地点', 'Back home') }); }
				out.push({ id: 'event-back', label: '‹', dim: !book.canBack() }, { id: 'event-ahead', label: '›', dim: !book.canAhead() });
				return out;
			},
			// 打开「天象」页时:还没有单子就先开一张
			ensure(){ if(!book.cat && !tonight.on){ tonight.on = true; makePlan(); } },
			sync(){
				if(!tonight.on){ book.sync(); return; }
				const f = sky.frame();
				// 换了地方、换了日子(自己跳到今晚那一刻的不算):重排
				const near = (jd)=>Number.isFinite(jd) && Math.abs(f.jd - jd) < 0.5;
				if(f && (tonight.at !== `${f.obs.lat},${f.obs.lon}` || !(near(tonight.from) || (tonight.plan && near(tonight.plan.jd))))){ makePlan(); }
			},
			setCat(c){
				pickedEv = null;
				tonight.on = c === 'tonight';
				tonight.touring = -1;
				if(tonight.on){ makePlan(); version += 1; }else{ book.open(c); }
			},
			// 带着看一遍:从头一样起,一样样换;next() 返回 { id, text },看完返回 null
			get touring(){ return tonight.touring >= 0; },
			tour(on){ tonight.touring = on ? 0 : -1; version += 1; },
			next(){
				const it = tonight.plan && tonight.plan.list[tonight.touring];
				if(!it){ tonight.touring = -1; version += 1; return null; }
				const id = this.go(tonight.touring);
				tonight.touring += 1;
				return { id, text: story(it.id) };
			},
			turn: (dir)=>book.turn(dir),
			// 去到那一刻;返回该看谁(单子上的写法)
			go(index){
				if(tonight.on){
					const it = tonight.plan && tonight.plan.list[index];
					if(!it){ return null; }
					tonight.picked = it.id;
					version += 1;
					const t = time();
					const off = tonight.plan.jd - Number(t.jdn);
					if(Math.abs(off) > 0.02){ const next = t.clone(); next.add(off * 24, 'h'); if(!jump(next)){ return null; } }
					return it.id;
				}
				const ev = book.at(index);
				if(!ev){ return null; }
				pickedEv = ev;
				const here = ev.here && Number.isFinite(ev.here.jd) ? ev.here.jd : ev.jd;
				if(!jump(timeOf(ev, here))){ return null; }
				if(meteors && ev.kind === 'meteors'){ meteors.show(ev); }
				return aimOf(ev);
			},
			// 去食甚处看(时区不换,钟面还是原来那套)
			there(){
				const ev = pickedEv;
				if(!farEclipse(ev)){ return null; }
				moveTo(ev.place.lat, ev.place.lon, L(`食甚处 ${placeText(ev.place)}`, `Greatest eclipse ${placeText(ev.place)}`));
				return jump(timeOf(ev)) ? `body:${ev.target}` : null;
			},
		},
		places: {
			items(){
				const o = over();
				const lat = o ? Number(o.gpsLat) : null;
				const home = homeLat();
				const list = GUIDE_PLACES.map(([id, zh, en, to])=>({ id: `place:${id}`, label: L(zh, en), active: !!o && Math.abs(lat - to(home)) < 1e-6 }));
				return [{ id: 'place:home', label: L('命盘地点', 'Chart place'), active: !o }, ...list];
			},
			go(id){
				const t = time();
				if(id === 'home'){
					const o = over();
					if(!o){ return; }
					inst.clearObserverOverride();
					// 天文馆回命盘地点时留着钟面、换回原来的时区;这里要的是同一瞬间
					if(o.prevZone && o.prevZone !== t.zone){ jump(sameInstant(t, o.prevZone)); }
					return;
				}
				const p = GUIDE_PLACES.find((x)=>x[0] === id);
				const g = geo();
				if(p && g){ moveTo(p[3](homeLat()), g.lon, L(p[1], p[2])); }
			},
		},
	};
	return guide;
}
