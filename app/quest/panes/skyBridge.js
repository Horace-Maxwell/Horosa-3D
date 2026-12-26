// 天文馆页面与沉浸部分之间的桥:页面(桌面版 PlanetariumPage)每次重画都把此刻的引擎、状态与操作放进 bridge.current,
// 这里再添上头显要的几样(播放倍数与倒退、按日历挪一步、换观测地),并守住头显版的年代范围。平面与沉浸用的是同一份。
//   bridge.current  页面给的那些 + play(v) / playValue() / playOptions() / stepBy(数, 单位) / observe(地点 | null) / homeObserver() / goHome(连地点一起) / atHome()
//     + goWhen({ date, time, zone }) 拨到某一刻 → 去成了没有 / goPlace({ name, en, gpsLat, gpsLon, zone }) 换到某地 → 去成了没有 / placeOf() 此刻的观测地 { name, en, gpsLat, gpsLon }
//   bridge.sky      沉浸中 = 天空对象,平面 = null;bridge.note(文字) 由沉浸那边设,没设就用平面的提示
import { unstable_batchedUpdates } from 'react-dom';
import { placeFromFields, timeAt, timeFromFields } from '../../components/planetarium/sky/observer';
import { clockTime } from '../clockTime';
import { L } from '../questI18n';
import { QUEST_DATE_MIN, QUEST_YEAR_MAX, momentInRange, noteSpot, yearLimitText, zoneForPlace } from '../questProfile';
import { skyStepArgs } from '../questXrBridge';
import { DAY, DAY_STEP_SPEED, XR_LAYER_GROUPS, layerGroups, levelOf, magItems, playItems, presetItems, presetLayers, speedOfLevel } from './skyPanel';

export const QUIET_MS = 10000;       // 播放中没有什么要页面跟着算的:十秒告诉一次就够,它每次整页重画要占好几毫秒
export const PLAY_STATE_MS = 1000;   // 沉浸里平面页面看不见:时刻最多这么久告诉它一次(每次整页重画),它照旧替我们取宫头
const isDeg = (v)=>v !== null && v !== '' && Number.isFinite(Number(v));
const EDGE_S = 1.2;                  // 播放离年代边界只剩这么多秒就停在边界上(时刻一秒才报一次,再晚就冲过去了)

export function createSkyBridge({ say = ()=>{}, now = ()=>performance.now() } = {}){
	let page = null;          // 页面最近一次给的
	let shown = null;         // 添上几样之后的
	let sky = null;
	let engine = null;
	let told = null;          // 引擎原来往页面报时刻的那个回调
	let timer = null;
	let toldAt = -Infinity;
	let due = 0;              // 排着的那一次什么时候报
	let run = { value: 0, level: 0, back: false, stepping: false };
	let named = null;         // 上回换到的地方,两种语言的名字都记着:页面只存一个写法,换语言时照它换
	const edges = {};

	// 沉浸里的点击不经 React:页面有几处状态要改就得整页重画几回,并成一回
	const once = (f)=>{ let r; unstable_batchedUpdates(()=>{ r = f(); }); return r; };
	const tell = (text)=>(bridge.note || say)(text);
	const warnYears = ()=>tell(yearLimitText());

	// ---------- 播放 ----------
	// 带正负号的倍数;页面自己换过档(平面上点的)以页面为准
	const playValue = ()=>(!page || !page.level ? 0 : (page.level === run.level ? run.value : speedOfLevel(page.level)));
	const isBack = ()=>(playValue() ? playValue() < 0 : run.back);
	const start = (value)=>{
		const stepping = !!sky && Math.abs(value) === DAY_STEP_SPEED;
		run.value = value;
		run.level = levelOf(value);
		page.setSpeed(run.level);                               // 页面按最近的一档走(它拿档位决定取不取宫头),真正的快慢随后给引擎
		if(page.engine){ page.engine.setRate(stepping ? 0 : value / DAY); }
		if(sky && (stepping || run.stepping)){ sky.dayStep(stepping ? Math.sign(value) : 0); }
		run.stepping = stepping;
	};
	const play = (v)=>{
		const turn = v === 'back', want = turn ? Math.abs(playValue()) : Math.abs(Number(v));
		if(!page || !Number.isFinite(want)){ return; }
		run.back = turn ? !isBack() : (Number(v) < 0 || isBack());
		if(turn && !want){ return; }                              // 停着时只记住方向
		start(run.back ? -want : want);
	};

	// ---------- 时刻与地点 ----------
	const allow = (jd, at)=>{
		if(Number.isFinite(jd) && momentInRange(timeAt(jd, at))){ return true; }
		warnYears();
		return false;
	};
	const edgeOf = (ahead)=>{
		const zone = (page.base && page.base.zone) || '+00:00', key = `${zone}${ahead ? '>' : '<'}`;
		if(edges[key] === undefined){ edges[key] = clockTime(ahead ? `${QUEST_YEAR_MAX}-12-31 23:59:59` : `${QUEST_DATE_MIN} 00:00:00`, zone).jdn; }
		return edges[key];
	};
	const hitEdge = (jd)=>{
		const rate = !page || !engine ? 0 : (run.stepping ? Math.sign(run.value) * DAY_STEP_SPEED / DAY : engine.rate);
		if(!rate){ return false; }
		const edge = edgeOf(rate > 0);
		if((edge - jd) * Math.sign(rate) > Math.abs(rate) * EDGE_S){ return false; }
		page.goTo(edge);
		warnYears();
		return true;
	};
	const stepBy = (amount, unit)=>{
		if(!page || !page.engine || page.engine.jd === null || !Number.isFinite(amount)){ return; }
		const jd = page.engine.jd, args = skyStepArgs(timeAt(jd, page.base), amount, unit);
		if(!args){ warnYears(); return; }
		page.goTo(jd + (args[1] === 'h' ? args[0] / 24 : args[0]));
	};
	// 这一刻在 zone 那里的钟面;到了那里就出了可看的年代 = null,说一声。
	// 换地方以前先看:页面是先把钟面原样搬过去(天就成了另一刻)再对回来,搬完才发现对不回来就晚了
	const clockIn = (jd, zone)=>{
		const t = page.base.clone();
		t.zone = zone;
		return allow(jd, t) ? timeAt(jd, t) : null;
	};
	// 记下两种写法,返回眼下该写的那一种
	const remember = (name, en, lat, lon)=>{
		named = { name: name || '', en: en || '', lat: Number(lat), lon: Number(lon) };
		return L(named.name, named.en || named.name);
	};
	// 换个地方看同一刻的天(不改钟面时区,除非另给);null = 回命盘地点。正在播放的接着播。
	// place = { lat, lon, name, en?, zone? }:给了 en 就是两种写法都有(北极、食甚处),起成盘时也用得上
	const observe = (place)=>{
		if(!page || !page.engine || page.engine.jd === null){ return; }
		const value = playValue();
		flush();                                                  // 页面手上的时刻可能是一秒前的
		const jd = page.engine.jd, zone = (place ? place.zone : page.away && page.away.zone) || page.base.zone;
		if(!clockIn(jd, zone)){ return; }
		if(place){
			const both = place.en !== undefined, name = both ? remember(place.name, place.en, place.lat, place.lon) : place.name || '';
			if(both){ noteSpot({ name: place.name, en: place.en, gpsLat: place.lat, gpsLon: place.lon }); }
			page.movePlace({ gpsLat: place.lat, gpsLng: place.lon, name, zone });
		} else { page.backHome(); }
		page.goTo(jd);
		if(value){ start(value); }
	};
	// 拨到某一刻(同页面顶上的时间框):钟面与时区都照给的,停播。出了可看的年代 = 不去,说一声
	const goWhen = ({ date, time, zone } = {})=>{
		const t = page && page.engine ? clockTime(`${date} ${time}`, zone || page.base.zone) : null;
		if(!t || !Number.isFinite(t.jdn)){ return false; }
		return once(()=>page.setClock(t)) !== false;
	};
	// 换到某地:同 observe,还是这一刻,钟面换成那里的时区(桌面版选地点是钟面不动、换的是哪一刻;头显里「观测地」那一排一向是同一刻,选城市也跟它一致)
	const goPlace = ({ name, en, gpsLat, gpsLon, zone } = {})=>{
		if(!page || !page.engine || page.engine.jd === null || !isDeg(gpsLat) || !isDeg(gpsLon)){ return false; }
		const value = playValue();
		flush();
		const { jd } = page.engine, t = clockIn(jd, zone || zoneForPlace({ gpsLat, gpsLon }, timeAt(jd, page.base).format('YYYY-MM-DD')) || page.base.zone);
		if(!t){ return false; }
		const said = remember(name, en, gpsLat, gpsLon);
		once(()=>{
			page.movePlace({ gpsLat, gpsLng: gpsLon, name: said, zone: t.zone });
			page.setClock(t);
			if(value){ start(value); }
		});
		return true;
	};
	const knownAs = (p)=>(named && p && p.lat === named.lat && p.lon === named.lon ? named : null);
	const placeOf = ()=>{ const p = page && page.place, k = knownAs(p); return p ? { name: k ? k.name : p.name || '', en: k ? k.en : '', gpsLat: p.lat, gpsLon: p.lon } : null; };
	const homeObserver = ()=>(page ? placeFromFields(page.home) : null);
	// 回命盘那一刻(同页面上的「回命盘时间」);whole = 看天的地方也回到命盘地点。停播
	const chartMoment = ()=>(page && page.home ? timeFromFields(page.home) : null);
	const goHome = (whole)=>{
		const t = chartMoment();
		if(!t || !page.engine){ return; }
		if(whole && page.away){ page.backHome(); }
		page.setClock(page.away && !whole ? timeAt(t.jdn, page.base) : t);
	};
	const atHome = ()=>{ const t = chartMoment(); return !!t && !!page.engine && page.engine.jd !== null && Math.abs(page.engine.jd - t.jdn) < 1 / 86400; };

	// ---------- 引擎往页面报时刻 ----------
	const flush = ()=>{
		clearTimeout(timer);
		timer = null;
		if(!engine || !told || engine.alive === false || !engine.scene){ return; }
		toldAt = now();
		told(engine.jd, engine.scene);
	};
	const listen = (e)=>{
		clearTimeout(timer);
		timer = null;
		engine = e;
		told = e && e.on ? e.on.onTick : null;
		if(!told){ return; }
		e.on.onTick = (jd, scene)=>{
			if(hitEdge(jd)){ return; }
			if(!sky){ told(jd, scene); return; }
			// 放到定时器里报:页面当场就重画,不能占着头显的这一帧
			const at = toldAt + (sky.quiet && sky.quiet() ? QUIET_MS : PLAY_STATE_MS);
			if(timer && at >= due){ return; }
			clearTimeout(timer);
			due = at;
			timer = setTimeout(flush, Math.max(0, at - now()));
		};
	};

	const land = ()=>{
		bridge.note = null;
		flush();
		// 平面页面没有「一天一步」和 600 倍:前一个停下,后一个换成它写着的那一档
		if(page && run.stepping){ page.setSpeed(0); } else if(page && page.level && playValue() !== speedOfLevel(page.level)){ page.setSpeed(page.level); }
		run = { value: 0, level: 0, back: false, stepping: false };
	};

	// 沉浸停着、不拆(换去别的模块了,见 xr/skyTarget.js):放回刚打开时的样子 —— 停播、什么也没选、命盘那一刻那一处。
	// 走开之前就回去:那一刻的星历趁人在别处时取
	const rest = ()=>once(()=>{
		clearTimeout(timer);
		timer = null;
		bridge.note = null;
		if(!page || !page.engine){ return; }
		if(page.level || run.stepping){ page.setSpeed(0); }
		run = { value: 0, level: 0, back: false, stepping: false };
		if(page.engine.selected || page.selected){ page.engine.select(null); }
		if(page.away || !atHome()){ goHome(true); }
	});

	// 换界面语言时地名跟着换写法,页面会当成换了命盘:跳回命盘的时刻与地点、取消选中。先记下,返回的函数等它跳完再摆回去
	const hold = ()=>{
		if(!page || !page.engine || page.engine.jd === null){ return ()=>{}; }
		const e = page.engine, jd = e.jd, value = playValue(), sel = sky ? e.selected : page.selected, spot = page.away ? { ...page.place, zone: page.base.zone } : null;
		return ()=>{
			if(!page || page.engine !== e){ return; }
			flush();
			if(spot){ const k = knownAs(spot); observe(k ? { ...spot, name: L(k.name, k.en || k.name) } : spot); }
			page.goTo(jd);
			if(sel || sky){ e.select(sel || null, !!sky); }      // 沉浸里的选中不经页面(平面上选过的那一个也别冒出来)
			if(value){ start(value); }
		};
	};

	const extras = { play, playValue, playOptions: ()=>playItems(playValue(), isBack()), stepBy, observe, goWhen, goPlace, placeOf, homeObserver, goHome, atHome };
	const bridge = {
		note: null,
		allow,
		hold,
		rest,
		get current(){ return shown; },
		set current(v){
			page = v || null;
			shown = page ? { ...page, ...extras } : null;
			if((page ? page.engine : null) !== engine){ listen(page ? page.engine : null); }
			// 页面自己停了(挪时刻、换命盘都会停):一天一步也跟着停
			if(page && !page.level && run.stepping){ run.stepping = false; if(sky){ sky.dayStep(0); } }
		},
		get sky(){ return sky; },
		set sky(v){
			const was = sky;
			sky = v || null;
			if(was && !sky){ land(); }
		},
	};
	return bridge;
}

// 沉浸面板读写天文馆的那一面(见 questXrBridge 的 surface)
export function skySurface(bridge){
	const page = bridge.current;
	if(!page || !page.engine){ return null; }
	const { engine, layers } = page;
	const item = ([k, zh, en])=>({ id: `toggle:${k}`, label: L(zh, en), on: !!layers[k] });
	return {
		time: {
			// 快放时钟点一帧一变,只写到日;一个月一秒以上只写到月
			label: ()=>(engine.jd === null ? '' : timeAt(engine.jd, page.base).format(bridge.sky && bridge.sky.leaping && bridge.sky.leaping() ? (Math.abs(engine.rate) >= 25 ? 'YYYY-MM' : 'YYYY-MM-DD') : 'YYYY-MM-DD HH:mm')),
			step: page.stepBy,
			now: page.goNow,
			home: page.goHome,
			atHome: page.atHome,
		},
		play: { options: page.playOptions, set: page.play, value: page.playValue },
		toggles: {
			list: ()=>XR_LAYER_GROUPS.flatMap((g)=>g.chips).map(item),
			groups: ()=>layerGroups(item, !page.bigDiscs),
			toggle: (k)=>{ if(k === 'trueSize'){ page.changeDiscs(!page.bigDiscs); }else if(layers[k] !== undefined){ page.changeLayers({ ...layers, [k]: !layers[k] }); } },
		},
		mag: {
			options: ()=>magItems(page.starLimit, layers.stars !== false),
			set: (v)=>{ if(!layers.stars){ page.changeLayers({ ...layers, stars: true }); } page.changeLimit(v); },
		},
		presets: { options: ()=>presetItems(layers), apply: (id)=>{ const next = presetLayers(id); if(next){ page.changeLayers(next); } } },
	};
}
