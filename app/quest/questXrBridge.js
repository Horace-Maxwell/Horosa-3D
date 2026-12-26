// 沉浸面板 ↔ 应用:面板要显示什么(时间、命盘、本模块的播放与显示项、模块)、点了按钮应用做什么。
// 纯函数,应用把当下的状态与动作交进来(ctx),便于测试。
//   ctx = { profile, profiles, module, computing, surface, applyProfile(p), setNow(), switchModule(key),
//     chartPage?(命盘页,见 xr/chartPage.js), aboutPage?(见 xr/aboutPage.js), options?:{ hsys, zodiacal, siderealAyanamsa }, failure?(没算出来的原因), saveProfile?(p, 要不要重算, 正看着的改成什么样), deleteProfile?(id), setOptions?(值), castSky?(一片天的 fields) }
//   surface = 当前模块给的 { cast?() → 把正看着的这一刻、这个地点交出来起盘(fields;null = 就是当前命盘那一刻,不用另起;undefined = 还没画好), time?: { label(), step(amount, unit), now?(), home?(连地点一起), atHome?() }, play?: { options(), set(v) },
//     toggles?: { list(), groups?(): [{ page, label, items }], toggle(k) }, mag?: { options(), set(v) }, presets?: { options(), apply(k) } }
//   play.set 收到的是倍数,或 'back'(天文馆的「倒退」)
//   给了 groups 的(天文馆:图层多,按组分行、分页)面板按组排,不再出一整排平铺的开关
import { MODULES } from './questModules';
import { TIME_STEPS, stepProfileTime, profileSummary, profileDisplayName, isAutoName, placeName, normalizeTime, momentInRange, sameReading } from './questProfile';
import { CHART_ID, isEdited, sameMoment, houseName, zodiacName } from './xr/chartPage';
import { coordText } from './xr/entryPages';
import { ABOUT_ID } from './xr/aboutPage';
import { L } from './questI18n';

export const XR_PROFILE_SLOTS = 4;

// 命盘页要的那一份(见 xr/chartPage.js 开头)
// 起的(载入的)就是正看着的这一盘:应用那边没有变化,画面自己有时刻的(天文馆)要叫它回到那一刻
const goThere = (c, p)=>{ const t = c.surface && c.surface.time; if(t && typeof t.home === 'function' && c.profile && sameMoment(p, c.profile)){ t.home(true); } };
const chartEnv = (c)=>({
	profile: c.profile, profiles: c.profiles || [], options: c.options || {}, computing: !!c.computing, failure: c.failure || '', now: Date.now(),
	apply: (p)=>{ goThere(c, p); if(c.applyProfile){ c.applyProfile(p); } }, save: (p, recalc, shown)=>!!(c.saveProfile && c.saveProfile(p, recalc, shown)), remove: (id)=>{ if(c.deleteProfile){ c.deleteProfile(id); } }, setOptions: (v)=>{ if(c.setOptions){ c.setOptions(v); } },
});

// tab = 面板正开着哪一页:命盘页的行只在它开着时排
export function buildXrPanelState(ctx, tab = ''){
	const { profile, profiles = [], module, computing, surface } = ctx || {};
	const meta = MODULES.find((m)=>m.key === module) || MODULES[0];
	const name = profileDisplayName(profile);
	const dated = !!profile && !!profile.name && profile.id !== 'now' && isAutoName(profile);      // 名字是自动起的「日期 地点」:后面那截已经写着,不写两遍
	const spot = profile && profile.place && !placeName(profile.place) && Number.isFinite(profile.place.gpsLat) ? ` · ${coordText(profile.place)}` : '';      // 手写的经纬度没有地名
	const ownTime = surface && surface.time ? surface.time.label() : '';
	const groups = surface && surface.toggles && typeof surface.toggles.groups === 'function' ? surface.toggles.groups() : null;
	// 当前命盘排第一,其余按存的顺序(最近改的在前)补满
	const list = [];
	if(profile){
		list.push({ id: `profile:${profile.id}`, label: name, active: true });
	}
	profiles.forEach((p)=>{
		if(list.length < XR_PROFILE_SLOTS && (!profile || p.id !== profile.id)){
			list.push({ id: `profile:${p.id}`, label: profileDisplayName(p), active: false });
		}
	});
	const when = profile ? `${profile.date || ''} ${normalizeTime(profile.time).slice(0, 5)}`.trim() : '', options = (ctx && ctx.options) || {};
	return {
		module: meta.key,
		title: meta.label,
		// 名字就叫「此刻」的不跟在别的时刻后面
		summary: ownTime ? `${L('观测', 'Sky at')} ${ownTime}${profile && profile.id === 'now' ? '' : ` · ${name}`}` : `${dated ? '' : `${name} · `}${profileSummary(profile)}${spot}`,
		busy: !!computing,
		time: {
			// 首页与「时间」页顶上显示的当前时刻:天文馆 = 它自己的观测时刻,其余模块 = 命盘时间
			current: ownTime || when,
			own: !!ownTime,
			steps: TIME_STEPS.map((s)=>({ id: s.id, label: s.label })),
			// 天文馆的「此刻」只拨天;另两个模块按的是同一颗,却是拿这一刻、这个地点另起一盘 —— 写明白
			nowLabel: surface && surface.time ? L('回到此刻', 'Go to now') : L('起此刻的盘', 'Chart for now'),
			home: ownTime && typeof surface.time.home === 'function' ? { id: 'time:home', label: L('命盘时刻', 'Chart time'), active: !!(surface.time.atHome && surface.time.atHome()) } : null,
		},
		profiles: list, saved: profiles.length,
		// 首页顶上写的这一盘:名字、时刻、地点、宫制、黄道
		card: profile ? { name, now: profile.id === 'now', when, place: placeName(profile.place) || (profile.place && Number.isFinite(profile.place.gpsLat) ? coordText(profile.place) : ''), houses: houseName(options.hsys), zodiac: options.zodiacal === undefined ? '' : zodiacName(options) } : null,
		play: surface && surface.play ? surface.play.options() : [],
		speed: surface && surface.play && surface.play.value ? surface.play.value() : undefined,      // 此刻真的多快:平面上选的几档单子里没有,光看哪一颗亮着会以为停着
		toggleGroups: groups,
		toggles: surface && surface.toggles && !groups ? surface.toggles.list() : [],
		mag: surface && surface.mag ? surface.mag.options() : [],
		presets: surface && surface.presets ? surface.presets.options() : [],
		modules: MODULES.map((m)=>({ id: `module:${m.key}`, label: m.label, active: m.key === module })),
		chart: ctx && ctx.chartPage && profile ? { rows: tab === 'chart' ? ctx.chartPage.rows(chartEnv(ctx)) : null, draft: isEdited(ctx.chartPage.state) } : null,
		about: ctx && ctx.aboutPage ? { rows: ctx.aboutPage.rows(meta.key) } : null,
	};
}

// 天文馆的单步(单位同桌面版 DateTime:y 年、m 是「月」、d 日、h 时;分钟没有单位,换成小时的小数)换成要挪多少天 / 多少时:
//   · 月 / 年按日历挪(DateTime.addCalendar:1 月 31 日 +1 月 = 2 月末、闰日 +1 年 = 2 月 28 日、跳过的 1582 年十天落到 15 日),
//     换算成整天数走「日」,与另两个模块的月末同一口径;
//   · 挪出可排年代(见 questProfile)就不动(返回 null),与另两个模块同。
//   base = 画面上的当前时刻(宿主 DateTime,有 clone / add / addCalendar / year / ad / jdn)
export function skyStepArgs(base, amount, unit){
	if(!base || typeof base.clone !== 'function' || !Number.isFinite(amount)){
		return [amount, unit];
	}
	try{
		const t = base.clone();
		const calendar = (unit === 'm' || unit === 'y') && typeof t.addCalendar === 'function';
		if(calendar){ t.addCalendar(amount, unit); }else{ t.add(amount, unit); }
		if(Number.isFinite(Number(t.year)) && !momentInRange(t)){
			return null;
		}
		if(calendar){
			const b = base.clone();
			const days = Math.round(Number(t.jdn) - Number(b.jdn));
			return Number.isFinite(days) ? [days, 'd'] : [amount, unit];
		}
	}catch(e){ /* 换算不了就照原样交给宿主 */ }
	return [amount, unit];
}

const SKY_UNIT = { y: [1, 'y'], mo: [1, 'm'], d: [1, 'd'], h: [1, 'h'], m: [1 / 60, 'h'] };

// 菜单回首页、换模块:「关于」「命盘」开着的小页收起来(不然点到那一页还停在里头,连「退出」都看不见);真改过的命盘草稿留着
export function freshPages(c){ [c.chartPage, c.aboutPage].forEach((p)=>{ if(p && p.fresh){ p.fresh(); } }); }

// 执行面板按钮;返回是否认得这个 id
export function runXrAction(id, ctx){
	const c = ctx || {};
	const surface = c.surface;
	const sid = `${id || ''}`;
	if(sid.startsWith(CHART_ID)){
		if(c.chartPage && c.profile){ c.chartPage.act(sid.slice(CHART_ID.length), chartEnv(c)); }
		return true;
	}
	if(sid.startsWith(ABOUT_ID)){
		if(c.aboutPage){ c.aboutPage.act(sid.slice(ABOUT_ID.length), c.module); }
		return true;
	}
	if(sid === 'time:home'){
		if(surface && surface.time && typeof surface.time.home === 'function'){ surface.time.home(); }
		return true;
	}
	if(sid.startsWith('time:')){
		const step = TIME_STEPS.find((s)=>s.id === sid);
		if(!step){
			return false;
		}
		if(surface && surface.time){
			// 天文馆:挪它自己的观测时刻
			const m = /^time:([+-]\d+)(y|mo|d|h|m)$/.exec(sid);
			if(!m || !SKY_UNIT[m[2]]){
				return false;   // 以后加了别的步长单位而这里没跟上:不动,也不抛错
			}
			const [k, unit] = SKY_UNIT[m[2]];
			surface.time.step(Number(m[1]) * k, unit);
		}else if(c.profile && c.applyProfile){
			const next = stepProfileTime(c.profile, step);
			if(next !== c.profile){ c.applyProfile(next); }
		}
		return true;
	}
	if(sid === 'now'){
		if(surface && surface.time && typeof surface.time.now === 'function'){
			surface.time.now();   // 天文馆:观测时刻跳到此刻(观测地点与当前命盘都不动)
		}else if(c.setNow){
			c.setNow();
		}
		return true;
	}
	if(sid.startsWith('profile:')){
		const pid = sid.slice('profile:'.length);
		const p = (c.profiles || []).find((x)=>x.id === pid);
		// 正看着的这一盘(没挪过时刻、地点):画面有自己的时刻(天文馆)就回到它的那一刻、那个地点。挪过的 = 重新取存着的那一份
		if(c.profile && pid === c.profile.id && (!p || (sameMoment(p, c.profile) && sameReading(p, c.profile)))){
			if(surface && surface.time && typeof surface.time.home === 'function'){ surface.time.home(true); }
			return true;
		}
		if(p && c.applyProfile){
			c.applyProfile(p);
		}
		return true;
	}
	if(sid.startsWith('play:')){
		const v = sid.slice('play:'.length);
		if(surface && surface.play){ surface.play.set(v === 'back' ? v : Number(v)); }
		return true;
	}
	if(sid.startsWith('toggle:')){
		if(surface && surface.toggles){ surface.toggles.toggle(sid.slice('toggle:'.length)); }
		return true;
	}
	if(sid.startsWith('mag:')){
		const v = Number(sid.slice('mag:'.length));
		if(surface && surface.mag && Number.isFinite(v)){ surface.mag.set(v); }
		return true;
	}
	if(sid.startsWith('preset:')){
		if(surface && surface.presets){ surface.presets.apply(sid.slice('preset:'.length)); }
		return true;
	}
	// 天文馆「起 3D 星盘 / 起主限天球」:此刻这片天另起一盘,人留在头显里换过去(同平面的「化成盘」)。先换盘再换页:新页面不先画一遍旧盘
	if(sid.startsWith('cast:')){
		const key = sid.slice('cast:'.length), to = MODULES.find((m)=>m.key === key && m.needsChart), next = to && key !== c.module && surface && typeof surface.cast === 'function' ? surface.cast() : undefined;
		if(next === undefined || !c.switchModule){ return true; }
		if(next && c.castSky){ c.castSky(next); }
		freshPages(c);
		c.switchModule(key);
		return true;
	}
	if(sid.startsWith('module:')){
		const key = sid.slice('module:'.length);
		if(key !== c.module && MODULES.some((m)=>m.key === key) && c.switchModule){
			freshPages(c);
			c.switchModule(key);
		}
		return true;
	}
	return false;
}

// 是否按「装好的应用」打开(主屏图标 / 应用库启动,或地址带 ?xr):这种打开方式算一次点按,可以一启动就进天球
export function launchedAsApp(win = typeof window !== 'undefined' ? window : null){
	if(!win){
		return false;
	}
	try{
		if(new URLSearchParams(win.location.search || '').has('xr')){
			return true;
		}
		const mm = win.matchMedia;
		return !!(mm && (mm('(display-mode: standalone)').matches || mm('(display-mode: fullscreen)').matches));
	}catch(e){
		return false;
	}
}
