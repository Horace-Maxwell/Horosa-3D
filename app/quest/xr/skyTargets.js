// 头显认天上东西的两种写法:指着、点开、摘下来用「目标」{ key, target(主仓引擎认的), item };面板单子、带着看用「编号」(body:Mars、star:32349、
// con:Ori、mansion:角、ast:12、deep:M 42、radiant:GEM)。两边与它们的名字都在这里对上。
//   key:b:天体 s:依巴谷编号(没有编号的 s:t档.序) n:深空序号 c:星座 m:宿 a:星官序号 r:流星雨 p:随手指的一处
import { L, getLang, mansionName } from '../questI18n';
import { dsoName, figureName, starName } from '../../components/planetarium/sky/catalog';
import { resolveTarget } from '../../components/planetarium/sky/search';
import { dms, hms } from '../../components/planetarium/sky/text';
import { fromSpherical, toSpherical } from '../../components/planetarium/sky/vec';
import { bodyLabel, hasChinese } from './skyWords';

const LY_PER_PC = 3.261564;
export const speech = ()=>(getLang() === 'zh' ? 'hans' : 'en');
export const lightYears = (ly)=>(ly < 100 ? ly.toFixed(1) : `${(Math.round(ly / (ly < 1000 ? 1 : 10)) * (ly < 1000 ? 1 : 10)).toLocaleString('en-US')}`);
// 多少光年;视差小到量不准的 = null
export const starDistance = (s)=>(s && s.parallax >= 1 ? 1000 / s.parallax * LY_PER_PC : null);

const starCode = (s)=>(s.hip ? `HIP ${s.hip}` : (s.hd ? `HD ${s.hd}` : ''));
function starTitle(s){
	const n = starName(s, speech());
	if(n && !(getLang() !== 'zh' && hasChinese(n))){ return n; }
	if(starCode(s)){ return starCode(s); }
	const [ra, dec] = toSpherical(s.pos);
	return `${hms(ra)} ${dms(dec, { sign: true, seconds: false })}`;      // 没有任何编号的暗星:写它在哪
}
export const asterismName = (a)=>(getLang() === 'zh' ? a.name : (a.mansion === a.name ? mansionName(a.name) : a.english || a.pinyin));

const host = (t)=>(t && t.target ? t.target : t);
// 一样东西叫什么(目标或引擎的写法都认)
export function planetariumName(t, catalog = null){
	const h = host(t);
	if(!h){ return ''; }
	switch(h.kind){
	case 'body': return bodyLabel(h.id);
	case 'star': return starTitle(h.star);
	case 'dso': return dsoName(h.o, speech());
	case 'constellation': return h.figure || catalog ? figureName(h.figure || catalog.figureByKey[h.id], speech()) : h.id;
	case 'asterism': return h.asterism || catalog ? asterismName(h.asterism || catalog.asterisms[h.id]) : `${h.id}`;
	default: return h.label ? h.label() : (h.name || L('这片天区', 'Sky position'));
	}
}

export function keyOf(h){
	switch(h.kind){
	case 'body': return `b:${h.id}`;
	case 'star': return h.star.hip ? `s:${h.star.hip}` : `s:t${h.star.tier}.${h.star.index}`;
	case 'dso': return `n:${h.o.i}`;
	case 'constellation': return `c:${h.id}`;
	case 'asterism': return h.asterism && h.asterism.mansion === h.asterism.name ? `m:${h.asterism.name.slice(0, 1)}` : `a:${h.id}`;
	case 'radiant': return `r:${h.id}`;
	default: { const [ra, dec] = toSpherical(h.dir); return h.spot ? `p:${h.spot}` : `p:${Math.round(ra * 20)}:${Math.round(dec * 20)}`; }
	}
}
// 引擎的写法 → 目标
export function targetOf(h){
	if(!h){ return null; }
	const mag = h.kind === 'star' ? h.star.mag : (h.kind === 'dso' ? h.o.mag : null);
	return { key: keyOf(h), target: h, item: { id: h.kind === 'star' ? h.star.hip : h.id, kind: h.kind, mag }, ...(h.kind === 'point' && !h.spot ? { readout: true, lockable: false } : {}) };
}

// 银河系中心:星表里没有这一件(那里没有肉眼看得见的东西),只是一个方向
export const CORE = { id: 'core', ra: 266.417, decl: -29.008 };

//   radiant() = 正看着的那场流星雨 { id, label(), ra, dec, days(), … }(没有 = null);名字与日子现用现写,换语言跟着换
export function createTargets(sky, { radiant = ()=>null } = {}){
	const { engine } = sky;
	const cat = ()=>engine.catalog || sky.catalog;
	const areas = new Map();      // 星座与星官的中心要把整张图过一遍:记着
	let deep = null;
	let deepOf = null;
	const dso = (name)=>{
		const list = cat().dso;
		if(deepOf !== list){ deepOf = list; deep = new Map(); list.forEach((o)=>o.ids.forEach((k)=>{ if(!deep.has(k)){ deep.set(k, o); } })); }
		return deep.get(name) || null;
	};
	const area = (kind, id)=>{
		const key = `${kind}:${id}`, c = cat();
		if(!areas.has(key)){
			const it = kind === 'constellation' ? { figure: c.figureByKey && c.figureByKey[id] } : { asterism: c.asterisms[id] };
			const h = it.figure || it.asterism ? resolveTarget({ kind, id }, engine) : null;
			if(!h){ return null; }        // 目录还没到:下回再找
			areas.set(key, { ...h, ...it });
		}
		return areas.get(key);
	};
	const mansion = (ch)=>cat().asterisms.findIndex((a)=>a.mansion === a.name && a.name.slice(0, 1) === ch);
	const hostOf = (id)=>{
		const cut = `${id}`.indexOf(':'), kind = cut < 0 ? `${id}` : id.slice(0, cut), key = cut < 0 ? '' : id.slice(cut + 1);
		switch(kind){
		case 'body': return sky.scn && sky.scn.bodies[key] ? engine.bodyTarget(key) : null;
		case 'star': { const s = cat().starByHip(Number(key)); return s ? engine.starTarget(s) : null; }
		case 'deep': {
			if(key === CORE.id){ return { kind: 'point', spot: CORE.id, dir: fromSpherical(CORE.ra, CORE.decl), label: ()=>L('银河系中心', 'Center of the Milky Way') }; }
			const o = dso(key);
			return o ? engine.dsoTarget(o) : null;
		}
		case 'con': return area('constellation', key);
		case 'ast': return area('asterism', Number(key));
		case 'mansion': { const i = mansion(key); return i < 0 ? null : area('asterism', i); }
		case 'radiant': {
			const r = radiant();
			if(!r){ return null; }
			const { days, ...rest } = r, t = resolveTarget({ kind: 'radiant', ...rest }, engine);
			return t ? Object.defineProperties(t, { name: { get: r.label, enumerable: true, configurable: true }, days: { get: days, enumerable: true, configurable: true } }) : null;
		}
		default: return null;
		}
	};
	return {
		dso,
		host: hostOf,
		target: (id)=>targetOf(hostOf(id)),
		// 现在在哪个方向(看上去的;[东, 北, 天顶]);不知道 = null
		seen: (id)=>{ const h = hostOf(id); return h ? sky.seen(h) : null; },
		// 此刻不在天上的(拨出了年代的彗星)也叫得出名字
		name: (id)=>{ const h = hostOf(id); return h ? planetariumName(h, cat()) : `${id}`.startsWith('body:') ? bodyLabel(id.slice(5)) : ''; },
	};
}
