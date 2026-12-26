// 七政盘要的数据:本命盘、此刻的流年盘、四柱农历、判读规则、西占宫头。只取数,不画。
// 天上那份 /chart 不能直接用:它是黄道坐标,没有命度,宿界也不是七政的口径。照桌面版七政页的缺省另排一盘:
//   宿度制 0(荀爽距星,按赤经摆)、黄道回归、命度 = 上升、北计南罗、罗计月孛取平、报时星用真太阳时、日出按日心。
// 取数的几处都能换(ask),单测与离线画图拿现成的结果来喂。
import { fetchChart } from '../../../services/astro';
import request from '../../../utils/request';
import { ServerRoot } from '../../../utils/constants';
import { buildLocalNongliLite } from '../../../utils/baziLunarLocal';
import { GUOLAO_DEFAULT_SU28_MODE, GUOLAO_RECORD_FACTORY_DEFAULTS } from '../../../components/guolao/GuoLaoChartStyle';
import { fieldsToParams, paramsWithMoiraTransit } from '../../../components/guolao/main/params';
import { applyGuolaoNodeMode } from '../../../components/guolao/main/aspectsNodeMode';
import { stillOn } from './domPaint';
import { told } from './told';
import { moiraRules, withNongli } from './moiraRules';
import { convertLatStrToDegree, convertLonStrToDegree } from '../../../components/astro/AstroHelper';

const ASK = {
	chart: (params, signal)=>fetchChart(params, { signal, silent: true }).then((r)=>r && r.Result),
	// 桌面版的 fetchQizhengElection 自己直接发请求,不经过本机算法那一层;这里走 request,登记了就在本机算,没登记就是空的
	houses: (params, signal)=>request(`${ServerRoot}/qizhengelection/pan`, { body: JSON.stringify(params), signal, silent: true }).then((r)=>r && r.Result),
	nongli: buildLocalNongliLite,
	rules: moiraRules,
};

/** 传进来的 fields 换成七政页的缺省口径(桌面版别的页、别的命盘存过什么取法都不带进来)。不改原来那份 */
export function guolaoFields(fields){
	const lock = { ...GUOLAO_RECORD_FACTORY_DEFAULTS, doubingSu28: GUOLAO_DEFAULT_SU28_MODE, planetaryHourMethod: 'sunrise', sunriseMode: 'center' }, out = { ...fields };
	Object.keys(lock).forEach((k)=>{ out[k] = { ...fields[k], value: lock[k] }; });
	return out;
}

// 盘 + 参数 → 组件与规则都认的样子。罗计按北计南罗换好(那一步自己会复制一份,不动缓存里的),再挂上农历四柱
function dress(raw, params, fields, nongli){
	let root = applyGuolaoNodeMode({ ...raw, params: { ...raw.params, ...params } }, fields);
	try{
		root = withNongli(root, nongli({ ...params, timeAlg: 0 }));        // 0 = 真太阳时:桌面版服务层给七政盘挂的就是它
	}catch(e){ console.warn('[沉浸] 七政盘的农历没算出来', e); }             // 农历库只管 1–9999 年:没有四柱照样画盘
	return root;
}

/** 返回 { fields, natal, params, transit, transitParams, houses, rules }。除了本命盘,哪一样没有就是 null,少画那一圈 */
export async function castGuolao({ fields: given, signal, ask: over, pace }){
	const rest = async ()=>{ if(pace){ await pace.turn(); } stillOn(signal); }, ask = { ...ASK, ...over }, fields = guolaoFields(given), params = fieldsToParams(fields), transitParams = paramsWithMoiraTransit(fields, null);
	const soft = (what, p)=>Promise.resolve().then(p).catch((e)=>{ if(!e || e.name !== 'AbortError'){ console.warn(`[沉浸] 七政盘的${what}没取到`, e); } return null; });
	const raw = await ask.chart(params, signal);
	stillOn(signal);
	if(!raw || !raw.chart || !Array.isArray(raw.chart.objects)){ throw told('七政盘没有算出来', 'The Qi Zheng chart did not compute'); }
	const [now, pan] = await Promise.all([
		soft('流年盘', ()=>ask.chart(transitParams, signal)),
		// 只用它的 staticHousesBySystem(本命这一刻的十二宫头);date / time 是桌面版择时盘的时刻,照它的写法给流年
		soft('宫头', ()=>ask.houses({
			date: transitParams.date, time: transitParams.time, staticDate: params.date, staticTime: params.time, zone: params.zone,
			// 本命盘用的是截到整分的经纬,宫头照同一份:用小数那份,两边的上升差几百分之一度,十宫头就不在「顶」上了
			gpsLat: convertLatStrToDegree(params.lat), gpsLon: convertLonStrToDegree(params.lon),
			eleLifeMode: 'sunrise', nodeType: 'mean', lilithType: 'mean', nodeMode: GUOLAO_RECORD_FACTORY_DEFAULTS.guolaoNodeMode, ayanamsaDeg: 0, extraBodies: [],
		}, signal)),
	]);
	await rest();
	const natal = dress(raw, params, fields, ask.nongli);
	await rest();
	const transit = now && now.chart && Array.isArray(now.chart.objects) ? dress(now, transitParams, fields, ask.nongli) : null;
	await rest();
	// 极圈以内不等宫(P)算不出来:留着等宫(A),盘面自己会退到它
	const cusps = pan && pan.staticHousesBySystem, whole = (k)=>!!cusps && Array.isArray(cusps[k]) && cusps[k].length >= 12;
	let rules = null;
	try{ rules = ask.rules({ chartObj: natal, params, transitChartObj: transit, transitParams: transit ? transitParams : null }); }catch(e){ console.warn('[沉浸] 七政的判读规则没算出来', e); }
	return { fields, natal, params, transit, transitParams, houses: whole('P') || whole('A') ? { staticHousesBySystem: cusps, equal: !whole('P') } : null, rules: rules && rules.godHits ? rules : null };
}
