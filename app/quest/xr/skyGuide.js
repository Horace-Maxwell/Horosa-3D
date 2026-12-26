// 天文馆交给头显的「带路」:找一颗星 / 一颗行星 / 一宿 / 一个星座 / 一处星云 / 月面上的一处(从单子里点,或打字查;转过去、说清此刻在哪),跳到某件天象,换一个地方看天。
// 时刻、地点、选中都走页面自己的那一套(见 panes/skyBridge.js),不另起一套天空;方向一律是 [东, 北, 天顶]。
import { L, getLang, mansionName } from '../questI18n';
import { placeName } from '../questProfile';
import { applyT, clamp, horizonAngles, norm360, refractVector, apply, toSpherical, wrap180, AU_KM, D2R, R2D } from '../../components/planetarium/sky/vec';
import { starDirection } from '../../components/planetarium/sky/scene';
import { dayStart } from '../../components/planetarium/sky/observer';
import { mansionFigures } from './mansionTrace';
import { createEventBook, eventText, placeText, showerName, EVENT_CATS, SHOWER_YEARS } from './skyEvents';
import { PATH_BODIES } from './skyPath';
import { deepFact, deepOf, fullDark, needText, planScope, planTonight, planetNight } from './tonight';
import { createTargets, lightYears, starDistance } from './skyTargets';
import { bodyLabel, cardKind, noOrbit, windAt } from './skyWords';
import { degrees } from './entryPages';
import { createBodyList, LISTED } from './bodyList';
import { createSearchPage, entryText, SEARCH } from './skySearchPage';
import { bodyOfSpot, createSurface } from './surfaceSpot';
import { inSlices } from './slices';
import { pageOf, planetariumClock, sceneAt } from './planetariumSky';
import { leaveSky } from './planetariumInspect';
import { dsoTypeName } from '../../components/planetarium/sky/text';
import { DAY_STEP_SPEED } from '../panes/skyPanel';

// 亮星:依巴谷编号 → 中文通称、英文名。全天最亮的一批里挑耳熟能详的,加上北极星与大陵五
export const GUIDE_STARS = [
	[32349, '天狼星', 'Sirius'], [30438, '老人星', 'Canopus'], [69673, '大角', 'Arcturus'], [91262, '织女星', 'Vega'], [24608, '五车二', 'Capella'],
	[24436, '参宿七', 'Rigel'], [37279, '南河三', 'Procyon'], [27989, '参宿四', 'Betelgeuse'], [7588, '水委一', 'Achernar'], [97649, '牛郎星', 'Altair'],
	[21421, '毕宿五', 'Aldebaran'], [80763, '心宿二', 'Antares'], [65474, '角宿一', 'Spica'], [37826, '北河三', 'Pollux'], [113368, '北落师门', 'Fomalhaut'],
	[102098, '天津四', 'Deneb'], [49669, '轩辕十四', 'Regulus'], [36850, '北河二', 'Castor'], [11767, '北极星', 'Polaris'], [14576, '大陵五', 'Algol'],
];
const QUADRANTS = [['east', '东方七宿', 'East'], ['north', '北方七宿', 'North'], ['west', '西方七宿', 'West'], ['south', '南方七宿', 'South']];
export const FIND_CATS = [['bodies', '日月行星', 'Planets'], ['stars', '亮星', 'Stars'], ['con', '星座', 'Constellations'], ['deep', '星云星系', 'Deep sky'], ...QUADRANTS];
// 分类那一排:打字找(见 skySearchPage.js)单独一颗在最前;二十八宿四方合成一颗,用箭头换
const FOUR = QUADRANTS.map((q)=>q[0]);
const catRow = ()=>[[SEARCH, '打字找', 'Search'], ...FIND_CATS.slice(0, 4), [FOUR[0], '二十八宿', 'Mansions']];
/** 翻页的两颗:往回只画箭头,往后写着第几页。到头的那颗按不动 */
// brief = 那一行正写着一长句(点了哪一样的来历):只画箭头,把地方让给字
const pager = (back, ahead, at, n, brief = false)=>[{ id: back, label: '‹', off: at <= 0 }, { id: ahead, label: brief ? '›' : L(`下一页 ${at + 1}/${n}`, `Next ${at + 1}/${n}`), off: at >= n - 1 }];
// 八十八个星座,有得看的在前:三等半以内的星多的先排(照天文馆的星表数的),一样多的先排最亮那颗更亮的
export const CONSTELLATIONS = ('Sco UMa Cen Car Ori Sgr Oph CMa Gem Leo Lup Her Vel Per Pup Peg Aur Aql Tau Vir Cyg Hya Cas Dra Boo Cet Cep Eri Cru Gru And Lep Crv Ara Lyr TrA UMi Phe Lib Hyi Aqr CMi Pav Ari Ser Col Cap Tri PsA CrB Mus Tuc CVn Ind Lyn Cir Pic Dor Ret Tel '
	+ 'Sge Ant Aps Cae Cam Cnc Cha Com CrA Crt Del Equ For Hor Lac LMi Men Mic Mon Nor Oct Psc Pyx Scl Sct Sex Vol Vul').split(' ');
// 星云、星团、星系里的名胜(星表编号;由亮到暗,前面的肉眼看得见,后面的要拿镜子)
export const SHOWPIECES = ['M 45', 'M 44', 'PGC 17223', 'NGC 292', 'M 31', 'M 42', 'NGC 3372', 'IC 2602', 'M 7', 'NGC 869', 'NGC 104', 'NGC 5139',
	'M 6', 'NGC 4755', 'NGC 7000', 'M 35', 'M 22', 'M 4', 'M 37', 'M 33', 'M 5', 'M 11', 'M 13', 'M 8',
	'M 17', 'M 16', 'M 15', 'M 3', 'NGC 5128', 'M 81', 'NGC 6992', 'NGC 2070', 'M 27', 'M 83', 'NGC 7293', 'M 101',
	'M 104', 'NGC 253', 'M 51', 'M 1', 'M 82', 'M 64', 'M 20', 'M 63', 'M 87', 'M 57', 'NGC 2238', 'M 97'];
// 英文名太长、或满是缩写不好认的:按钮上换个短的(说明与资料卡上仍照星表)
const SHORT = { 'NGC 5139': 'Omega Centauri', 'NGC 3372': 'Carina Nebula', 'NGC 104': '47 Tucanae', TrA: 'Triangulum Aust.', CrA: 'Corona Aust.', PsA: 'Piscis Aust.', 'M 22': 'Sagittarius Cluster', 'M 37': 'M 37 in Auriga', 'M 13': 'Hercules Cluster', 'M 83': 'Southern Pinwheel' };
// 换个地方看天:经度与时区不动,只换纬度(同一时刻,只是站的地方不同)
const POLE = 89.9;
export const GUIDE_PLACES = [['np', '北极', 'North Pole', ()=>POLE], ['eq', '赤道', 'Equator', ()=>0], ['mirror', '赤道另一侧', 'Other hemisphere', (lat)=>-lat], ['sp', '南极', 'South Pole', ()=>-POLE]];
const LINES = 4;           // 面板「找星」一页几行(见 xrPanel)
const SETTLE_MS = 20000;   // 等跳过去的那片天落地,最多等这么久
const SKY_TURN = 360.98564736629;      // 天一天转多少度
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const LIGHT_KM_MIN = 299792.458 * 60;

const altOf = (h)=>Math.asin(clamp(h[2] / (Math.hypot(...h) || 1), -1, 1)) * R2D;
export const windOf = (h)=>windAt(horizonAngles(h)[0]);

//   sky = 天空;asterisms = 星官数据(二十八宿的名目);clock = planetariumClock(sky);bridge = 页面那边;ask / soon = 向引擎要天象(测试可换);
//   makePath(opts) = 行星走过的路(见 skyPath;没给 = 没有这一项);makeMeteors(opts) = 流星雨(见 meteorView)
export function skyGuide(sky, { asterisms = null, clock: given = null, bridge = sky.bridge, ask, soon, makePath = null, makeMeteors = null, now = ()=>Date.now() } = {}){
	const { engine } = sky;
	const geo = given || planetariumClock(sky);
	const { clock } = geo;
	const page = ()=>pageOf(sky, bridge);
	const dayOf = (jd)=>{ const [m, d] = clock.text(jd, 'YYYY-MM-DD').split('-').slice(-2).map(Number); return L(`${m}月${d}日`, `${MONTHS[m - 1]} ${d}`); };
	// 名字与日子写成函数:卡片开着换语言,跟着换写法
	const radiantOf = (ev)=>({ id: ev.shower, label: ()=>showerName(ev.shower), ra: ev.ra, dec: ev.decl, zhr: ev.zhr, speed: ev.speed, days: ()=>(ev.from ? `${dayOf(ev.from)} – ${dayOf(ev.to)}` : '') });
	const targets = createTargets(sky, { radiant: ()=>(pickedEv && pickedEv.kind === 'meteors' ? radiantOf(pickedEv) : null) });
	let version = 0;          // 单子变了(引擎回话):面板跟着重画
	let cat = 'bodies';
	let leaf = 0;             // 星座、星云星系翻到第几页
	let last = null;          // 刚找的那一个
	let pickedEv = null;      // 刚点的那件天象
	let landing = 0;          // 跳出去的时刻;0 = 没在等
	let coming = null;        // 点了一颗暗一档的星、它那一份还没取来:{ id, at }
	let before = 'bodies';    // 打开「查找」以前在看哪一类
	let figs = null;
	let closed = false;       // 沉浸结束了
	const cell = createBodyList(sky, { cusps: ()=>page().houses || null });
	const surface = createSurface(sky);
	const change = ()=>{ version += 1; };
	const loadFaint = (t = 1)=>(sky.loadTier ? sky.loadTier(t) : engine.catalog.loadTier(t));

	// —— 找 ——
	const mansions = (quarter)=>{
		if(!figs){ figs = asterisms ? mansionFigures(asterisms) : []; }
		return figs.filter((f)=>f.group.startsWith(quarter));
	};
	// 名字长的一行少放几个
	const colsOf = (c)=>{
		const zh = getLang() === 'zh';
		if(c === 'deep'){ return 3; }
		if(c === 'con'){ return zh ? 5 : 4; }
		if(c === 'bodies' || c === SEARCH){ return 3; }
		return QUADRANTS.some((q)=>q[0] === c) ? (zh ? 4 : 3) : 5;
	};
	const button = (id, key)=>L(targets.name(id) || key, SHORT[key] || targets.name(id) || key);
	const whole = (c)=>{
		if(c === 'bodies'){ return LISTED.map((b)=>({ id: `body:${b}`, label: bodyLabel(b) })); }
		if(c === SEARCH){ return search.been.map((id)=>({ id, label: nameOf(id) })); }
		if(c === 'stars'){ return GUIDE_STARS.map(([n, zh, en])=>({ id: `star:${n}`, label: L(zh, en) })); }
		if(c === 'con'){ return CONSTELLATIONS.map((k)=>({ id: `con:${k}`, label: button(`con:${k}`, k) })); }
		if(c === 'deep'){ return SHOWPIECES.filter((k)=>targets.dso(k)).map((k)=>({ id: `deep:${k}`, label: button(`deep:${k}`, k) })); }
		const q = QUADRANTS.find((x)=>x[0] === c);
		return q ? mansions(q[1].slice(0, 2)).map((f)=>({ id: `mansion:${f.name.slice(0, 1)}`, label: mansionName(f.name) })) : [];
	};
	const sizeOf = (c)=>({ con: ()=>CONSTELLATIONS.length, deep: ()=>SHOWPIECES.filter((k)=>targets.dso(k)).length, bodies: ()=>LISTED.length, [SEARCH]: ()=>search.been.length }[c] || (()=>1))();
	const leavesOf = (c)=>Math.max(1, Math.ceil(sizeOf(c) / (colsOf(c) * LINES)));
	const items = ()=>{ const n = colsOf(cat) * LINES; return whole(cat).slice(leaf * n, (leaf + 1) * n); };
	const nameOf = (id)=>{
		const s = id.startsWith('star:') ? GUIDE_STARS.find((x)=>`star:${x[0]}` === id) : null;
		if(s){ return L(s[1], s[2]); }
		if(bodyOfSpot(id)){ return surface.name(id); }
		return targets.name(id) || (id.startsWith('star:') ? entryText({ kind: 'star', id: Number(id.slice(5)) }, engine.catalog).name : '');
	};
	// 月面、行星面上的一处:看的是那颗星
	const real = (id)=>(bodyOfSpot(id) ? `body:${bodyOfSpot(id)}` : id);
	const whereIs = (id)=>targets.seen(real(id));
	const low = (id)=>{ const p = whereIs(id); return !p || altOf(p) < 0; };
	const search = createSearchPage({
		catalog: ()=>engine.catalog, dso: targets.dso, faint: ()=>loadFaint(), onChange: change,
		labelOf: (id)=>({ label: nameOf(id), sub: bodyOfSpot(id) ? L(`在${bodyLabel(bodyOfSpot(id))}上`, `On ${bodyOfSpot(id) === 'Moon' ? 'the Moon' : bodyOfSpot(id)}`) : '' }),
		dim: (id)=>!(coming && coming.id === id) && (!!targets.host(real(id)) || (real(id).startsWith('body:') && !!sky.scn)) && low(id),
	});
	// 有名字的星里四百来颗比六等半暗:它们那一份要用才取。一档一档找过去,找到了天再转(见 settled);一直没有就算了
	const summon = (id)=>{
		coming = null;
		if(!id.startsWith('star:') || engine.catalog.starByHip(Number(id.slice(5)))){ return; }
		const mine = coming = { id, at: now() };
		const next = (t)=>{
			if(coming !== mine){ return; }
			if(t > 2 || engine.catalog.starByHip(Number(id.slice(5)))){ coming = null; change(); return; }
			Promise.resolve().then(()=>loadFaint(t)).then(()=>next(t + 1), ()=>next(t + 1));
		};
		next(1);
	};

	// 接下来几小时后升起、几小时后最高。日月行星自己也在走(月亮一天十三度):按估出来的那一刻再对两回
	let tracked = { key: '', out: null };
	const track = (which)=>{
		const id = real(which), f = geo.frame(), p = f ? whereIs(id) : null, eq = p ? geo.angles(p, f) : null;
		if(!eq){ return null; }
		const key = `${id}|${Math.round(f.jd * 1440)}|${f.obs.lat}|${f.obs.lon}`;
		if(tracked.key === key){ return tracked.out; }
		const r = geo.risings(eq.ra, eq.decl, f), body = id.startsWith('body:') ? id.slice(5) : null;
		const settle = (hours, k)=>{
			let h = hours;
			for(let i = 0; body && h !== null && i < 2; i += 1){
				const scn = sceneAt(sky, f.jd + h / 24), b = scn && scn.bodies[body];
				if(!b){ break; }
				const [ra, decl] = toSpherical(applyT(scn.eqToHor, b.hor)), next = geo.risings(ra, decl, { jd: scn.jd, obs: f.obs, scn })[k];
				if(next === null){ break; }
				h += next > 12 ? next - 24 / 1.00273791 : next;
			}
			return h;
		};
		tracked = { key, out: { ...r, rise: settle(r.rise, 'rise'), top: settle(r.top, 'top') } };
		return tracked.out;
	};
	const clockAfter = (h)=>clock.text(sky.scn.jd + h / 24, 'HH:mm');
	const describe = (id)=>{
		const p = whereIs(id), name = nameOf(id);
		if(coming && coming.id === id){ return L(`${name}:正在取它的资料…`, `${name}: loading…`); }
		if(bodyOfSpot(id)){ return `${surface.text(id)} · ${describe(real(id))}`; }
		if(!p && id.startsWith('body:') && sky.scn && !sky.scn.bodies[id.slice(5)]){ return noOrbit(id.slice(5)); }
		if(!p){ return L(`${name}:这会儿画面上没有它`, `${name} is not in the picture right now`); }
		const alt = altOf(p), b = id.startsWith('body:') ? sky.scn.bodies[id.slice(5)] : null;
		if(b && b.hidden){ return L(`${name}:正躲在${bodyLabel(b.parent)}背后`, `${name}: behind ${b.parent} right now`); }
		if(alt >= 0){ return L(`${name}:在${windOf(p)},高 ${Math.round(alt)}°`, `${name}: ${windOf(p)}, ${Math.round(alt)}° up`); }
		const t = track(id);
		// 日月行星自己在走:今天升不起来,过些日子就升得起来
		if(t && t.never){ return id.startsWith('body:') ? L(`${name}:今天整天都在地平线下`, `${name} stays below the horizon all day today`) : L(`${name}:在这个地方永远升不起来`, `${name} never rises from this place`); }
		const when = t && t.rise !== null ? L(`,约 ${clockAfter(t.rise)} 升起`, `, rises ~${clockAfter(t.rise)}`) : '';
		return L(`${name}:在地平线下 ${Math.round(-alt)}°${when}`, `${name}: ${Math.round(-alt)}° below the horizon${when}`);
	};
	// 不在天上、但会升起来的:给一个「跳到它最高时」
	const canWait = (id)=>{
		const p = whereIs(id);
		if(!p || altOf(p) >= 0){ return false; }
		const t = track(id);
		return !!(t && !t.never);
	};

	// —— 跳 ——
	const jump = (jd)=>{
		if(!clock.go(jd)){ return false; }
		landing = now();
		return true;
	};
	const settled = ()=>{
		if(coming && now() - coming.at < SETTLE_MS){ return false; }
		if(!landing){ return true; }
		const { scn } = sky, here = scn && scn.jd === engine.jd && scn.observer.lat === engine.observer.lat && scn.observer.lon === engine.observer.lon;
		if(!here && now() - landing < SETTLE_MS){ return false; }
		landing = 0;
		return true;
	};

	// —— 地点 ——
	const spotNow = ()=>({ lat: Number(engine.observer.lat), lon: Number(engine.observer.lon) });
	const moveTo = (lat, lon, name, en)=>{      // 名字两种写法都给:换语言时页面照它换(见 skyBridge.js 的 observe)
		if(page().observe){ page().observe({ lat, lon, name, en }); }else{ engine.setObserver({ lat, lon }); }
		landing = now();
	};
	const over = ()=>!!page().away;
	const homeLat = ()=>{ const h = page().homeObserver ? page().homeObserver() : null; return h && Number.isFinite(h.lat) ? h.lat : 0; };

	// —— 天象 ——
	let meteors = null;
	const book = createEventBook({
		ask, soon,
		stamp: (jd)=>{ const [date, time] = clock.text(jd, 'YYYY-MM-DD HH:mm:ss').split(' '); return { date, time }; },
		onChange: ()=>{
			version += 1;
			if(pickedEv){ pickedEv = book.same(pickedEv) || pickedEv; }
			if(meteors && meteors.event && pickedEv && pickedEv !== meteors.event && pickedEv.shower === meteors.event.shower){ meteors.show(pickedEv); }
		},
		where: ()=>(Number.isFinite(engine.jd) ? { jd: engine.jd, zone: (page().base && page().base.zone) || '+00:00', ...spotNow() } : null),
	});
	// 此地看不到或只看得到偏食、而人又不在食甚处的日食
	const farEclipse = (ev)=>{
		const g = ev && ev.kind === 'solarEclipse' && ev.place && (!ev.here || ev.here.type === 'partial') ? spotNow() : null;
		return !!g && !(Math.abs(g.lat - ev.place.lat) < 0.5 && Math.abs(g.lon - ev.place.lon) < 0.5);
	};

	// —— 行星走过的路 ——
	const path = makePath ? makePath({ zone: ()=>(page().base && page().base.zone) || '+00:00', onChange: ()=>{ version += 1; } }) : null;
	const pathOf = (id)=>(path && id && id.startsWith('body:') && PATH_BODIES.includes(id.slice(5)) ? id.slice(5) : null);
	const walking = ()=>!!page().playValue && Math.abs(page().playValue()) === DAY_STEP_SPEED;
	const pathNote = (id)=>{
		if(!path || !path.body || pathOf(id) !== path.body){ return ''; }
		if(path.failed){ return L(' · 路没算出来', ' · path failed'); }
		const turn = sky.scn ? path.next(sky.scn.jd) : '';
		return turn ? ` · ${turn}` : '';
	};

	// —— 流星雨 ——
	meteors = makeMeteors ? makeMeteors({ label: (ev)=>L(`${eventText(ev).title}从这里来`, `${eventText(ev).title} radiate from here`) }) : null;
	const meteorNote = (ev)=>{
		const p = whereIs('radiant'), alt = p ? altOf(p) : -1;
		if(!ev.here){ return L('极大时此地看不到(天亮着或辐射点升不起来)', 'Not visible here at its peak'); }
		const where = alt >= 0 ? L(`辐射点在${windOf(p)},高 ${Math.round(alt)}°`, `Radiant ${windOf(p)}, ${Math.round(alt)}° up`) : L('辐射点在地平线下', 'Radiant below the horizon');
		const n = meteors ? meteors.rate() : null;
		return n ? L(`${where};画面放快 ${n.times} 倍`, `${where}; shown ${n.times}× faster`) : where;
	};
	// 单子上的一件该看哪儿
	const aimOf = (ev)=>(ev.kind === 'meteors' ? 'radiant' : `body:${ev.target}`);

	// —— 今晚看什么(见 tonight.js):头一页天黑那一刻肉眼看的,第二页这一夜看得见的行星、各从几点到几点,第三页拿镜子看的 ——
	const [EYE, WANDER, SCOPE] = [0, 1, 2];
	const tonight = { on: false, plan: null, scope: null, planets: null, leaf: EYE, at: '', picked: null, touring: -1 };
	// 太阳一夜里在群星间挪不到一度:按此刻与明天的赤经赤纬拉直线,天按恒星时转 —— 找天黑的钟点要试上百个时刻,不逐个算全天
	const sunLine = (f)=>{
		const eq = (scn)=>toSpherical(applyT(scn.eqToHor, scn.bodies.Sun.hor)), a = eq(f.scn), next = sceneAt(sky, f.jd + 1), b = next ? eq(next) : a, lat = f.obs.lat * D2R;
		const rate = SKY_TURN - wrap180(b[0] - a[0]), past = (jd)=>f.scn.lst - a[0] + rate * (jd - f.jd);      // 太阳过了正南(北)多少度
		const alt = (jd)=>{
			const dec = (a[1] + (b[1] - a[1]) * (jd - f.jd)) * D2R;
			return Math.asin(clamp(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(past(jd) * D2R), -1, 1)) * R2D;
		};
		alt.noon = (jd)=>jd - norm360(past(jd)) / rate;      // jd 以前太阳最后一次升到最高
		return alt;
	};
	// 这一夜从哪个正午算起:照太阳,不照钟面 —— 去食甚处看、手拨过时区的,钟面的正午可能正是当地半夜。
	// 取在钟面的整十分上:时区就是当地的,一刻一刻与桌面版那一夜对得上
	const nightNoon = (f, sun)=>{
		const at = tonight.plan && tonight.plan.jd !== null ? tonight.plan.jd : f.jd, day = dayStart(at, engine.zoneDays || 0);
		return day + Math.round((sun.noon(at) - day) * 144) / 144;
	};
	const spotIn = (id, scn)=>{
		const h = targets.host(id);
		if(!h || !scn){ return null; }
		const seen = h.kind === 'body' ? scn.bodies[h.id] && scn.bodies[h.id].seen : refractVector(apply(scn.toHor, h.star ? starDirection(h.star.pos, h.star.move, scn) : h.dir));
		if(!seen){ return null; }
		const [az, alt] = horizonAngles(seen);
		return { alt, az };
	};
	const makePlan = ()=>{
		const f = geo.frame();
		if(!f){ return; }
		tonight.at = `${f.obs.lat},${f.obs.lon}`;
		tonight.from = f.jd;
		tonight.leaf = EYE;
		tonight.scope = null;
		tonight.planets = null;
		tonight.picked = null;
		tonight.gone = null;      // 上一张单子跳去过的那一刻,与这一张无关
		const sun = sunLine(f);
		let then = null;
		tonight.plan = planTonight({
			jd: f.jd, moon: { lit: f.scn.bodies.Moon ? f.scn.bodies.Moon.lit : 0 },
			where: (id, jd)=>{
				if(id === 'body:Sun'){ return { alt: sun(jd), az: 0 }; }
				if(!then || then.jd !== jd){ then = { jd, scn: sceneAt(sky, jd) }; }
				return spotIn(id, then.scn) || { alt: -90, az: 0 };
			},
			planets: ['Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn'].filter((id)=>f.scn.bodies[id]).map((id)=>({ id, mag: f.scn.bodies[id].mag })),
			stars: GUIDE_STARS.map(([n])=>engine.catalog.starByHip(n)).filter(Boolean).map((s)=>({ id: s.hip, mag: s.mag })),
		});
		// 天黑那一刻的星历还没到手:先去要,到了再排(sync 见单子空着就重排)
		if(tonight.plan.jd !== null && !engine.store.at(tonight.plan.jd)){
			engine.store.ensure(tonight.plan.jd, 0);
			tonight.plan = null;
		}
	};
	const makeScope = ()=>{
		const f = geo.frame();
		if(!f || tonight.scope){ return; }
		const sunAlt = sunLine(f);
		tonight.scope = planScope({ list: engine.catalog.dso, sampler: (jd)=>engine.store.at(jd), observer: f.obs, sunAlt, noon: nightNoon(f, sunAlt) });
	};
	// 这一夜的行星要算一百四十五份天象:分段算,算完了单子自己出来。星历没到手的先去要,sync 时再来
	const makePlanets = ()=>{
		const f = geo.frame();
		if(!f || tonight.planets){ return; }
		const sun = sunLine(f), noon = nightNoon(f, sun), job = planetNight({ sampler: (jd)=>engine.store.at(jd), observer: f.obs, noon }), mine = tonight.planets = { list: null, dark: null, lack: false };
		inSlices(job.step, { gone: ()=>closed || tonight.planets !== mine }).then((done)=>{
			if(!done){ return; }
			if(job.list){ mine.list = job.list; mine.dark = fullDark(sun, noon); }else{ mine.lack = true; engine.store.ensure(job.lack, 0); }
			change();
		}, ()=>{});
	};
	const scoped = ()=>tonight.leaf === SCOPE;
	const tonightList = ()=>([tonight.plan, tonight.planets, { list: tonight.scope }][tonight.leaf] || {}).list || [];
	const leaves = ()=>[EYE, WANDER, ...(engine.catalog.dso.length ? [SCOPE] : [])];
	const hm = (jd)=>clock.text(jd, 'HH:mm');
	const tonightSub = (it)=>{
		const alt = Math.round(it.alt);
		if(scoped()){ return L(`${hm(it.jd)} 最高,${alt}° · ${needText(it.need)}`, `Highest ${hm(it.jd)}, ${alt}° · ${needText(it.need)}`); }
		if(tonight.leaf === WANDER){ return L(`${hm(it.from)} – ${hm(it.to)} · ${windAt(it.az)},最高 ${alt}°`, `${hm(it.from)} – ${hm(it.to)} · ${windAt(it.az)}, up to ${alt}°`); }
		return L(`${windAt(it.az)},高 ${alt}°`, `${windAt(it.az)}, ${alt}° up`);
	};
	// 还没点哪一样时,这一页是什么
	const leafNote = ()=>{
		if(scoped()){ return tonightList().length ? L('星云、星团与星系,按升到最高的先后排。末尾写着实地看要用什么', 'Nebulas, clusters and galaxies, by when they stand highest, and what you need to see them') : L('今夜没有合适的,换个地方或换一天看看', 'Nothing suitable tonight. Try another place or day'); }
		if(tonight.leaf === WANDER){
			const p = tonight.planets;
			if(!p || !p.list){ return p && p.lack && engine.store.failed ? L('没算出来,再点一次「今晚」试试', 'That did not work. Tap Tonight again') : L('正在推算…', 'Computing…'); }
			const dark = p.dark ? L(` · 天全黑 ${hm(p.dark.from)} – ${hm(p.dark.to)}`, ` · fully dark ${hm(p.dark.from)} – ${hm(p.dark.to)}`) : '';
			return (p.list.length ? L('这一夜看得见的行星。点一颗,去到它最高的时候', 'Planets you can see tonight. Pick one to go to its best moment') : L('这一夜没有肉眼行星', 'No planets to see by eye tonight')) + dark;
		}
		return L('天黑以后值得看的几样。点一样,或者让我带你看一遍。往后翻是行星、星云与星团', 'Worth a look once it is dark. Pick one, or take the tour. Next: planets, then nebulas');
	};
	// 一样东西配的那句话
	const story = (id)=>{
		const h = targets.host(id), name = nameOf(id), known = deepOf(id);
		if(known){ return L(`${name}:${deepFact(known)}`, `${name}. ${deepFact(known)}`); }
		if(!h){ return name; }
		if(h.kind === 'star'){
			const ly = starDistance(h.star);
			if(!ly){ return name; }
			const n = ly < 20 ? ly.toFixed(1) : `${Math.round(ly)}`;
			return L(`${name}:${n} 光年外,现在看到的光是 ${n} 年前出发的`, `${name}: ${n} light-years away. The light you see left it ${n} years ago`);
		}
		if(h.kind === 'dso'){
			const kind = cardKind(dsoTypeName(h.o)), ly = h.o.dist ? h.o.dist * 1000 * 3.261564 : 0;
			const far = ly >= 1e6 ? L(`约 ${(ly / 1e6).toPrecision(2)} 百万光年外`, `about ${(ly / 1e6).toPrecision(2)} million light-years away`) : (ly ? L(`约 ${lightYears(ly)} 光年外`, `about ${lightYears(ly)} light-years away`) : '');
			return `${name}${L(':', ': ')}${[kind, far].filter(Boolean).join(L(',', ', '))}`;
		}
		const b = h.kind === 'body' && sky.scn ? sky.scn.bodies[h.id] : null;
		if(!b || b.point){ return name; }
		const km = b.dist * AU_KM, min = Math.round(km / LIGHT_KM_MIN);
		if(h.id === 'Moon'){ return L(`月亮:${(km / 1e4).toFixed(1)} 万公里外,光走一秒多就到`, `The Moon: ${(Math.round(km / 1000) * 1000).toLocaleString('en-US')} km away. Its light takes just over a second`); }
		return L(`${name}:离我们 ${b.dist.toFixed(1)} 倍日地距离,光要走 ${min} 分钟`, `${name}: ${b.dist.toFixed(1)} times as far as the Sun. Its light takes ${min} minutes`);
	};

	const guide = {
		get version(){ return version; },
		dispose(){ closed = true; search.close(); surface.clear(); if(path){ path.dispose(); } if(meteors){ meteors.dispose(); } leaveSky(sky); },
		pathState: ()=>(path ? path.check() : null),
		hold: (on)=>{ if(meteors){ meteors.hold(on); } },      // 系统菜单盖着:流星停在半空
		meteorState: ()=>(meteors ? meteors.check() : null),
		settled,
		find: {
			get cols(){ return colsOf(cat); },
			get high(){ return cat === 'bodies'; },      // 天体清单一格两行字
			cats: ()=>catRow().map(([id, zh, en])=>({ id: `findcat:${id}`, label: L(zh, en), active: id === cat || (id === FOUR[0] && FOUR.includes(cat)), ...(id === SEARCH ? { lead: true } : {}) })),
			items: ()=>(search.open ? [] : items().map((it)=>({ id: `find:${it.id}`, label: it.label, active: it.id === last, ...(cat === 'bodies' ? cell(it.id.slice(5)) : { dim: low(it.id) }) }))),
			note: ()=>{
				if(last){ return describe(last) + pathNote(last); }
				if(cat === SEARCH){ return L('找过的都在这里。再点「打字找」接着找', 'What you looked up. Tap Search to look for more'); }
				const q = FOUR.indexOf(cat);
				return (q < 0 ? '' : L(`${QUADRANTS[q][1]}。`, `${['Eastern', 'Northern', 'Western', 'Southern'][q]} mansions. `)) + L('点一颗,天就转到它那边;暗的此刻在地平线下', 'Pick one and the sky turns to it. Dim ones are below the horizon');
			},
			actions(){
				if(search.open){ return []; }
				const n = leavesOf(cat), q = FOUR.indexOf(cat);
				const own = [
					...(pathOf(last) ? [{ id: 'find-path', label: path.body === pathOf(last) ? L('收起它的路', 'Hide path') : L('看它走的路', 'Show path') }] : []),
					// 画着它的路:一步一天地走给人看(与「时间」页的「一天一步」是同一档)
					...(pathOf(last) && walking() ? [{ id: 'play:0', label: L('停下', 'Stop') }] : []),
					...(pathOf(last) && !walking() && path.body === pathOf(last) ? [{ id: `play:${DAY_STEP_SPEED}`, label: L('一天一步', 'Day by day') }] : []),
					...(last && canWait(last) ? [{ id: 'find-top', label: L('跳到它最高时', 'When highest') }] : []),
				];
				if(q >= 0){ return [...own, ...pager(`findcat:${FOUR[Math.max(0, q - 1)]}`, `findcat:${FOUR[Math.min(3, q + 1)]}`, q, 4)]; }
				// 清单里点了一颗、又要画路又要跳时刻的:箭头让给说明(再点一下分类就回来)
				return n > 1 && own.length < 2 ? [...own, ...pager(`findcat:${cat}:${Math.max(0, leaf - 1)}`, `findcat:${cat}:${Math.min(n - 1, leaf + 1)}`, leaf, n)] : own;
			},
			// 画 / 收起刚找的这颗行星走过的路
			path(){ return pathOf(last) ? path.toggle(pathOf(last)) : null; },
			// c = 分类,或「分类:第几页」
			//   search = 打开键盘;search:<键> = 键盘上的一下(见 skySearchPage.js)
			setCat(c){
				const [id, at] = `${c}`.split(':');
				if(id === SEARCH && at !== undefined && !/^\d+$/.test(at)){
					if(at === 'back'){ search.close(); if(!search.been.length){ cat = before; } }else if(search.open){ search.act(c.slice(SEARCH.length + 1)); }
					return;
				}
				if(id !== SEARCH){ before = id; }
				cat = id; last = null; coming = null;
				surface.clear();
				if(id === SEARCH && at === undefined){ search.show(); }else{ search.close(); }
				leaf = clamp(Number(at) || 0, 0, leavesOf(id) - 1);
			},
			// 键盘开着就收起来(同点「返回」)
			shut(){ if(search.open){ this.setCat(`${SEARCH}:back`); } },
			// 返回要转过去的对象;找不到(目录还没到等)= null
			go(id){
				if(search.open){ search.picked(id); cat = SEARCH; leaf = 0; }
				last = id;
				summon(id);
				if(bodyOfSpot(id)){ surface.show(id); }else{ surface.clear(); }
				return targets.target(real(id));
			},
			top(){
				const t = last ? track(last) : null;
				return t && jump(sky.scn.jd + t.top / 24) ? last : null;
			},
		},
		target: (id)=>targets.target(real(id)),
		position: whereIs,
		// 哪一页要自己排行(见 xrPanel 的 over):打字查找占住整页
		pages: (tab)=>(tab === 'find' && search.open ? { over: { find: search.rows(last) } } : {}),
		events: {
			cats: ()=>[{ id: 'evcat:tonight', label: L('今晚', 'Tonight'), active: tonight.on }, ...EVENT_CATS.map((c)=>({ id: `evcat:${c.id}`, label: c.label(), active: !tonight.on && c.id === book.cat }))],
			items: ()=>(tonight.on ? tonightList().map((it, i)=>({
				id: `event:${i}`, label: nameOf(it.id), active: it.id === tonight.picked, sub: tonightSub(it),
			})) : book.page().map(({ ev, index })=>{
				const tx = eventText(ev);
				return { id: `event:${index}`, label: tx.title, sub: `${ev.date} ${ev.time.slice(0, 5)}${tx.note ? ` · ${tx.note}` : ''}`, active: ev === pickedEv };
			})),
			note(){
				if(tonight.on){
					if(!tonight.plan){ return L('正在推算…', 'Computing…'); }
					if(tonight.leaf === EYE && tonight.plan.jd === null){ return L('这几天这里整夜不黑,换个地方看吧', 'It never gets dark here at this time of year'); }
					return tonight.picked ? story(tonight.picked) : leafNote();
				}
				if(book.busy){ return L('正在推算…', 'Computing…'); }
				if(book.failed){ return L('没算出来,再点一次分类试试', 'That did not work. Tap the category again'); }
				if(!pickedEv && !book.page().length){
					return book.cat === 'meteors' ? L(`流星雨只推 ${SHOWER_YEARS[0]}–${SHOWER_YEARS[1]} 年的`, `Meteor showers are listed for ${SHOWER_YEARS[0]}–${SHOWER_YEARS[1]}`) : L('这段时间里没有', 'Nothing in this period');
				}
				if(!pickedEv){ return L('点一件,就去到那一刻', 'Pick one to go to that moment'); }
				if(farEclipse(pickedEv)){ return L(`食甚处在 ${placeText(pickedEv.place)}`, `Best seen from ${placeText(pickedEv.place)}`); }
				return pickedEv.kind === 'meteors' ? meteorNote(pickedEv) : describe(`body:${pickedEv.target}`);
			},
			actions(){
				if(tonight.on){
					if(!tonight.plan){ return []; }
					const all = leaves(), brief = !!tonight.picked;
					return [      // 整夜不黑的地方,亮行星在暮色里照样看得见:翻页一直给着
						...(tonight.plan.list.length ? [{ id: 'tour', label: tonight.touring >= 0 ? L('停下', 'Stop') : (brief ? L('带我看', 'Tour') : L('带我看一遍', 'Take the tour')), primary: true }] : []),
						...pager('event-back', 'event-ahead', all.indexOf(tonight.leaf), all.length, brief),
					];
				}
				const out = [];
				if(farEclipse(pickedEv)){ out.push({ id: 'event-place', label: L('去那里看', 'Go there') }); }
				if(over()){ out.push({ id: 'place:home', label: L('回命盘地点', 'Back home') }); }
				out.push({ id: 'event-back', label: '‹', off: !book.canBack() }, { id: 'event-ahead', label: L('下一页', 'Next'), off: !book.canAhead() });
				return out;
			},
			// 打开「天象」页时:还没有单子就先开一张
			ensure(){ if(!book.cat && !tonight.on){ tonight.on = true; makePlan(); } },
			sync(){
				if(!tonight.on){ book.sync(); return; }
				const f = geo.frame();
				// 换了地方、换了日子(自己跳到今晚那一刻的不算):重排
				const near = (jd)=>Number.isFinite(jd) && Math.abs(f.jd - jd) < 0.5;
				if(f && (!tonight.plan || tonight.at !== `${f.obs.lat},${f.obs.lon}` || !(near(tonight.from) || near(tonight.plan.jd) || tonight.gone && near(tonight.gone)))){ makePlan(); }
				const p = tonight.planets;
				if(p && p.lack && !engine.store.pending && !engine.store.failed){ tonight.planets = null; makePlanets(); }      // 差的星历到了:接着算
			},
			setCat(c){
				pickedEv = null;
				tonight.on = c === 'tonight';
				tonight.touring = -1;
				if(tonight.on){ makePlan(); version += 1; }else{ book.open(c); }
			},
			// 带着看一遍:从头一样起,一样样换;next() 返回 { id, text },看完返回 null
			get touring(){ return tonight.touring >= 0; },
			// 要带着看、单子还没排出来(天黑那一刻的星历没到手):等着
			get waiting(){ return tonight.touring >= 0 && !tonight.plan; },
			// 看到一半,人自己动了时刻(拨时间、回命盘那一刻、拖太阳)或换了地方:下一样不能再把他拽回今晚。播着的走开不算
			strayed(){
				if(tonight.touring < 1 || !settled()){ return false; }
				const f = geo.frame(), p = page(), playing = p.playValue ? !!p.playValue() : !!engine.rate;
				return !!f && (tonight.at !== `${f.obs.lat},${f.obs.lon}` || (!playing && Math.abs(engine.jd - tonight.gone) > 0.03));
			},
			tour(on){ if(on){ if(tonight.on){ this.sync(); }else{ this.setCat('tonight'); } } tonight.touring = on ? 0 : -1; if(on){ tonight.leaf = EYE; } version += 1; },      // 从首页点的:先换到「今晚」那张单子,换过日子、换过地方的重排
			next(){
				const it = tonight.plan && tonight.plan.list[tonight.touring];
				if(!it){ tonight.touring = -1; version += 1; return null; }
				tonight.leaf = EYE;
				const id = this.go(tonight.touring);
				tonight.touring += 1;
				return { id, text: story(it.id) };
			},
			turn(dir){
				if(!tonight.on){ book.turn(dir); return; }
				const all = leaves();
				tonight.leaf = all[clamp(all.indexOf(tonight.leaf) + (dir > 0 ? 1 : -1), 0, all.length - 1)];
				tonight.picked = null;
				if(scoped()){ makeScope(); }else if(tonight.leaf === WANDER){ makePlanets(); }
				version += 1;
			},
			// 去到那一刻;返回该看谁(单子上的写法)
			go(index){
				coming = null;        // 刚才点的那颗星还在取:不等它了
				if(tonight.on){
					const it = tonightList()[index];
					if(!it){ return null; }
					tonight.picked = it.id;
					version += 1;
					const jd = tonight.leaf === EYE ? tonight.plan.jd : it.jd;
					tonight.gone = jd;
					return Math.abs(jd - engine.jd) > (tonight.leaf === WANDER ? 1e-4 : 0.02) && !jump(jd) ? null : it.id;      // 行星页说的是「最高的时候」,差几分钟也去
				}
				const ev = book.at(index);
				if(!ev){ return null; }
				pickedEv = ev;
				if(!jump(ev.here && Number.isFinite(ev.here.jd) ? ev.here.jd : ev.jd)){ return null; }
				if(meteors && ev.kind === 'meteors'){ meteors.show(ev); }
				return aimOf(ev);
			},
			// 去食甚处看(时区不换,钟面还是原来那套)
			there(){
				const ev = pickedEv;
				if(!farEclipse(ev)){ return null; }
				const spot = degrees({ gpsLat: ev.place.lat, gpsLon: ev.place.lon });      // 写到整度:「视角」页那颗钮上写得全,细的在读数里
				moveTo(ev.place.lat, ev.place.lon, `食甚处 ${spot}`, `Eclipse ${spot}`);
				return jump(ev.jd) ? `body:${ev.target}` : null;
			},
		},
		places: {
			items(){
				const away = over(), lat = spotNow().lat, home = homeLat();
				const h = page().homeObserver ? page().homeObserver() : null, degree = (v)=>(Math.abs(v) < 0.5 ? '0°' : `${Math.round(Math.abs(v))}° ${v < 0 ? 'S' : 'N'}`);
				return [{ id: 'place:home', label: L('命盘地点', 'Chart place'), sub: (h && placeName({ name: h.name, gpsLat: h.lat, gpsLon: h.lon })) || degree(home), active: !away }, ...GUIDE_PLACES.map(([id, zh, en, to])=>({ id: `place:${id}`, label: L(zh, en), sub: degree(id === 'np' || id === 'sp' ? Math.sign(to(home)) * 90 : to(home)), active: away && Math.abs(lat - to(home)) < 1e-6 }))];
			},
			go(id){
				if(id === 'home'){ if(over()){ page().observe(null); landing = now(); } return; }
				const p = GUIDE_PLACES.find((x)=>x[0] === id);
				if(p){ moveTo(p[3](homeLat()), spotNow().lon, p[1], p[2]); }
			},
		},
	};
	return guide;
}
