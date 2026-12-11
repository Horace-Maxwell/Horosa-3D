// 沉浸面板 ↔ 应用:面板要显示什么(时间、命盘、本模块的播放与显示项、模块)、点了按钮应用做什么。
// 纯函数,应用把当下的状态与动作交进来(ctx),便于测试。
//   ctx = { profile, profiles, module, computing, surface, applyProfile(p), setNow(), switchModule(key) }
//   surface = 当前模块给的 { time?: { label(), step(amount, unit), now?() }, play?: { options(), set(v) },
//     toggles?: { list(), groups?(): [{ page, label, items }], toggle(k) }, mag?: { options(), set(v) }, presets?: { options(), apply(k) } }
//   给了 groups 的(天文馆:图层多,按组分行、分页)面板按组排,不再出一整排平铺的开关
import { MODULES } from './questModules';
import { TIME_STEPS, stepProfileTime, profileSummary, profileDisplayName, normalizeTime, QUEST_YEAR_MIN, QUEST_YEAR_MAX } from './questProfile';
import { L } from './questI18n';

export const XR_PROFILE_SLOTS = 4;

export function buildXrPanelState(ctx){
	const { profile, profiles = [], module, computing, surface } = ctx || {};
	const meta = MODULES.find((m)=>m.key === module) || MODULES[0];
	const name = profileDisplayName(profile);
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
	return {
		title: meta.label,
		summary: ownTime ? `${name} · ${L('观测', 'Sky at')} ${ownTime}` : `${name} · ${profileSummary(profile)}`,
		busy: !!computing,
		time: {
			// 面板「时间」页顶上显示的当前时刻:天文馆 = 它自己的观测时刻,其余模块 = 命盘时间
			current: ownTime || (profile ? `${profile.date || ''} ${normalizeTime(profile.time).slice(0, 5)}`.trim() : ''),
			own: !!ownTime,
			steps: TIME_STEPS.map((s)=>({ id: s.id, label: s.label })),
			nowLabel: L('此刻', 'Now'),
		},
		profiles: list,
		play: surface && surface.play ? surface.play.options() : [],
		toggleGroups: groups,
		toggles: surface && surface.toggles && !groups ? surface.toggles.list() : [],
		mag: surface && surface.mag ? surface.mag.options() : [],
		presets: surface && surface.presets ? surface.presets.options() : [],
		modules: MODULES.map((m)=>({ id: `module:${m.key}`, label: m.label, active: m.key === module })),
	};
}

// 天文馆自己的时刻按它的 DateTime.add 走:'y' 年、'm' 是「月」、'd' 日、'h' 时;分钟没有单位,换成小时的小数
// 天文馆的单步(宿主 stepTime(数, 单位),单位 y / m(= 月)/ d / h)换成实际要传的参数:
//   · 月 / 年按日历挪(宿主 DateTime.addCalendar:1 月 31 日 +1 月 = 2 月末、闰日 +1 年 = 2 月 28 日、跳过的 1582 年十天落到 15 日),
//     换算成整天数走「日」—— 宿主 stepTime 的 add(数, 'm' / 'y') 会把月末溢出到下月 1 日,与另两个模块的月末口径不一;
//   · 挪出可排年代(QUEST_YEAR_MIN ~ MAX)就不动(返回 null),与另两个模块同。
//   base = 画面上的当前时刻(宿主 DateTime,有 clone / add / addCalendar / year / ad / jdn)
export function skyStepArgs(base, amount, unit){
	if(!base || typeof base.clone !== 'function' || !Number.isFinite(amount)){
		return [amount, unit];
	}
	try{
		const t = base.clone();
		const calendar = (unit === 'm' || unit === 'y') && typeof t.addCalendar === 'function';
		if(calendar){ t.addCalendar(amount, unit); }else{ t.add(amount, unit); }
		const year = Number(t.year) * (Number(t.ad) === -1 ? -1 : 1);
		if(Number.isFinite(year) && (year < QUEST_YEAR_MIN || year > QUEST_YEAR_MAX)){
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

// 执行面板按钮;返回是否认得这个 id
export function runXrAction(id, ctx){
	const c = ctx || {};
	const surface = c.surface;
	const sid = `${id || ''}`;
	if(sid.startsWith('time:')){
		const step = TIME_STEPS.find((s)=>s.id === sid);
		if(!step){
			return false;
		}
		if(surface && surface.time){
			// 天文馆:挪它自己的观测时刻(与平面画面里「−1日 / +1时」同一个方法)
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
		if(c.profile && pid === c.profile.id){
			return true;
		}
		const p = (c.profiles || []).find((x)=>x.id === pid);
		if(p && c.applyProfile){
			c.applyProfile(p);
		}
		return true;
	}
	if(sid.startsWith('play:')){
		if(surface && surface.play){ surface.play.set(Number(sid.slice('play:'.length))); }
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
	if(sid.startsWith('module:')){
		const key = sid.slice('module:'.length);
		if(key !== c.module && MODULES.some((m)=>m.key === key) && c.switchModule){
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
