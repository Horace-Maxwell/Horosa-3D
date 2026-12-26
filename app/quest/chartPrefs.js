// 3D 星盘显示哪些星体(桌面版页头「显示星体」)、哪些希腊点、盘面选项(桌面版「星盘设置」里 3D 读的那几样)、改过的容许度。
// 桌面版存在应用模型里;头显版没有那一层,这里自己记一份。缺省同桌面版。数组逐项换新的:组件按引用认变没变。
import './questStorageKeys';
import { safeLocalStorageSet } from '../utils/safeStorage';
import { CHART_DEFAULTOPTS, DEFAULT_LOTS, DEFAULT_OBJECTS } from '../constants/AstroConst';

export const CHART_PREFS_KEY = 'horosa.quest.chartPrefs.v1';
// 容许度:orbs = { 星体: 度 }(只有改过的几颗),orbScale = 整体几倍;没改过 = undefined,排盘照引擎自己的表。
// 桌面版把它写在每张命盘里;头显版换一盘时宫制、黄道、容许度都接着用,同一页的别的选择也记在本机,它就记在这里
export const CHART_PREFS_DEFAULT = { planets: DEFAULT_OBJECTS, lots: DEFAULT_LOTS, display: CHART_DEFAULTOPTS, orbs: undefined, orbScale: undefined };
const list = (v, none)=>(Array.isArray(v) ? v : none);
const within = (v, min, max)=>typeof v === 'number' && v >= min && v <= max;
// 范围同「样子」页的两根杆;坏的那几颗不要,好的照用
const orbsOf = (v)=>{ const ok = v && typeof v === 'object' && !Array.isArray(v) ? Object.keys(v).filter((k)=>within(v[k], 0, 30)) : []; return ok.length ? ok.reduce((m, k)=>{ m[k] = v[k]; return m; }, {}) : undefined; };
const clean = (v)=>({
	planets: list(v && v.planets, DEFAULT_OBJECTS), lots: list(v && v.lots, DEFAULT_LOTS), display: list(v && v.display, CHART_DEFAULTOPTS),
	orbs: orbsOf(v && v.orbs), orbScale: v && within(v.orbScale, 0.5, 2.5) && v.orbScale !== 1 ? v.orbScale : undefined,
});
const heard = new Set();
let now = null;
const read = ()=>{ try{ return clean(JSON.parse(window.localStorage.getItem(CHART_PREFS_KEY) || 'null')); }catch(e){ return clean(null); } };

export const chartPrefs = {
	get(){ if(!now){ now = read(); } return now; },
	set(patch){
		now = clean({ ...chartPrefs.get(), ...patch });
		safeLocalStorageSet(CHART_PREFS_KEY, JSON.stringify(now));
		heard.forEach((f)=>f(now));
	},
	// 有就去掉,没有就添上
	flip(kind, key){ const was = chartPrefs.get()[kind]; chartPrefs.set({ [kind]: was.includes(key) ? was.filter((x)=>x !== key) : was.concat([key]) }); },
	reset(){ chartPrefs.set(CHART_PREFS_DEFAULT); },
	subscribe(f){ heard.add(f); return ()=>heard.delete(f); },
	forget(){ now = null; },      // 测试用:下回重新从存着的读
};
