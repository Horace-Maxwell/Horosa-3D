// 头显版本机计算 · 服务层口径:照桌面版服务层控制器,把前端请求体转成计算服务入参,
// 再按服务层的口径补齐返回值。桌面版这一步在 Java 服务里做(白名单 + 类型归一 + 公元前日期前缀 +
// 计算服务报错转成错误码);头显版没有 Java 服务,由这里逐条照做,保证计算服务收到的入参与桌面版一致。
//
// 对照的服务层代码:
//   /chart              ChartController.getParams + chart()(回显参数 / 经纬度)
//   /chart3d/state      Chart3DController.getParams
//   /planetarium/state  PlanetariumController.getParams
//   /predict/pd3d       PredictiveController.getParams
//   /india/chart        IndiaChartController.getParams(头显只要盘面,走自己的 /india/board,入参同一份)
// /qizhengelection/pan 桌面版不经服务层、直接到计算服务,键表照计算服务的 webqizhengelectionsrv.py。
// 防漂移:quest/__tests__/javaWire.test.js 直接读服务层源码抽键名,与本文件的键表逐一核对。
//
// 桌面版 /chart 另有四项附加内容(农历四柱 / 命度 / 郑氏恒星制二十八宿 / 行星落座释义),
// 头显版的三个 3D 模块都不读,不补;需要时再补(docs/QUEST_PLAYBOOK.md「与桌面版的差异」)。

import { PD_SYNC_REV as PD_WIRE_REV } from '../../utils/primaryDirectionSync';

// 与服务层常量同值(测试从源码核对);主限法协议代次直接用主仓前端那一个
export { PD_WIRE_REV };
export const RUNTIME_VERSION = '3.17.0-runtime1';
export const GUOLAO_LIFE_REV = 'life_cotrans_v5_gumao_custom';
export const SU28_MODE_ZHENG_SIDEREAL = 4;

export const PD_SETTING_KEYS = [
	'pdGeometry', 'pdAspectSide', 'pdTradConverse', 'pdIgnoreSigLat', 'pdIgnorePromLat', 'pdLunarParallax', 'pdTruePosition',
	'pdSolarArcRegressive', 'pdYearDays', 'pdPromAspectLat',
];

// ChartController.getParams 的古典口径批(原样透传)
export const CHART_CLASSICAL_KEYS = [
	'geminiBoundEmended', 'houseCuspAdvance', 'cazimiOrb', 'combustOrb',
	'underBeamsOrb', 'vocMode', 'vocIncludeOuter', 'starOrb', 'starOrbMode', 'antisciaOrb', 'viaCombustaVariant',
	'lotsDocReverse', 'nodeExaltation',
	'combustOwnChariotExempt', 'westLilithType', 'topocentricMoon', 'stationMarking',
	'hermeticLotsReversal', 'erosConstruction', 'lotFortuneVariant', 'lotFatherCombustAlt', 'lotProjection',
	'dignityDebilities', 'almutenTripMode', 'planetaryHourMethod',
	'orbSystem', 'luminaryOrbBonus',
	'aspectIncludeCusps', 'aspectIncludeLots', 'aspectIncludeMidpoints',
	'solarReturnVariant', 'returnLatitudeMode',
	'customTermsDay', 'customTermsNight', 'userAyanT0', 'userAyanDeg',
	'vulcanCalc',
];

// PredictiveController.getParams 的古典口径键(原样透传)
export const PREDICT_CLASSICAL_KEYS = [
	'geminiBoundEmended', 'leoBoundFirst', 'triplicity', 'lotReversal', 'westNodeType', 'sectBuffer', 'sunriseMode',
	'houseCuspAdvance', 'cazimiOrb', 'combustOrb', 'underBeamsOrb', 'vocMode', 'vocIncludeOuter',
	'starOrb', 'starOrbMode', 'antisciaOrb', 'viaCombustaVariant',
	'lotsDocReverse', 'nodeExaltation', 'orbs', 'orbScale',
	'combustOwnChariotExempt', 'westLilithType', 'topocentricMoon', 'stationMarking',
	'hermeticLotsReversal', 'erosConstruction', 'lotFortuneVariant', 'lotFatherCombustAlt', 'lotProjection',
	'dignityDebilities', 'almutenTripMode', 'planetaryHourMethod',
	'orbSystem', 'luminaryOrbBonus',
	'aspectIncludeCusps', 'aspectIncludeLots', 'aspectIncludeMidpoints',
	'solarReturnVariant', 'returnLatitudeMode',
	'customTermsDay', 'customTermsNight', 'userAyanT0', 'userAyanDeg',
	'vulcanCalc',
];

// PredictiveController.TECHNIQUE_OPTION_KEYS
export const PREDICT_TECHNIQUE_OPTION_KEYS = [
	'distReleaser', 'distMethod', 'distYear', 'distYears',
	'apMethod', 'apEvents', 'apYear', 'apMaxAge',
];

// ── 服务层的取值语义(ConvertUtility / TransData) ─────────────────────────────

// containsParam:值存在且非 null
function has(body, key){
	return body[key] !== undefined && body[key] !== null;
}

function javaString(v){
	if(v === undefined || v === null){
		return '';
	}
	return `${v}`;
}

// getValueAsInt:数字截尾取整;布尔 1/0;字符串按十进制(含 0x 十六进制)解析;失败取缺省
export function javaInt(v, def){
	if(v === undefined || v === null){
		return def;
	}
	if(typeof v === 'boolean'){
		return v ? 1 : 0;
	}
	if(typeof v === 'number'){
		return Number.isFinite(v) ? Math.trunc(v) : def;
	}
	const s = `${v}`.trim();
	if(/^0x/i.test(s)){
		const n = parseInt(s.slice(2), 16);
		return Number.isFinite(n) ? n : def;
	}
	if(!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)){
		return def;
	}
	return Math.trunc(Number(s));
}

export function javaDouble(v, def){
	if(v === undefined || v === null){
		return def;
	}
	if(typeof v === 'number'){
		return v;
	}
	const s = `${v}`.trim();
	if(!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s)){
		return def;
	}
	return Number(s);
}

const FALSE_WORDS = ['N', 'FALSE', '否', '关', 'NO', '0', '0.0', 'OFF', 'INACTIVE', 'DISABLE'];
const TRUE_WORDS = ['Y', 'TRUE', '是', '开', 'YES', '1', '1.0', 'ON', 'ACTIVE', 'ENABLE'];

// getValueAsBool:布尔原样;其余按字面(1/0/true/false/是/否…),认不出取缺省
export function javaBool(v, def){
	if(typeof v === 'boolean'){
		return v;
	}
	if(v === undefined || v === null){
		return def;
	}
	const s = javaString(v).toUpperCase();
	if(FALSE_WORDS.indexOf(s) >= 0){
		return false;
	}
	if(TRUE_WORDS.indexOf(s) >= 0){
		return true;
	}
	return def;
}

// 相位集以 JSON 字符串到达时按字符串列表解码(JsonUtility.decodeList(..., String.class))
function decodeStringList(v){
	if(typeof v !== 'string'){
		return v;
	}
	try{
		const arr = JSON.parse(v);
		return Array.isArray(arr) ? arr.map((x)=>(x === null ? null : `${x}`)) : v;
	}catch(e){
		return v;
	}
}

export function serviceError(code, key){
	const err = new Error(key);
	err.ResultCode = code;
	err.Result = key;
	err.code = key;
	return err;
}

function copyIf(dst, body, keys){
	keys.forEach((k)=>{
		if(has(body, k)){
			dst[k] = body[k];
		}
	});
}

// 必填五键 + 公元前日期前缀(各控制器同一段)
function head(body, codeBase, { adWhenMissing }){
	const req = ['date', 'time', 'zone', 'lat', 'lon'];
	req.forEach((k, i)=>{
		if(!has(body, k)){
			throw serviceError(codeBase + i + 1, `miss.${k}`);
		}
	});
	const p = {};
	p.date = body.date;
	p.time = body.time;
	if(has(body, 'ad')){
		const ad = javaInt(body.ad, 1);
		p.ad = ad;
		if(ad !== 1){
			const dt = javaString(body.date);
			if(dt.indexOf('-') !== 0){
				p.date = `-${dt}`;
			}
		}
	}else if(adWhenMissing){
		const dt = javaString(body.date);
		if(dt.indexOf('-') === 0){
			p.ad = -1;
		}
	}
	p.zone = body.zone;
	p.lat = body.lat;
	p.lon = body.lon;
	return p;
}

function su28Mode(body){
	if(!has(body, 'doubingSu28')){
		return 0;
	}
	const raw = body.doubingSu28;
	if(typeof raw === 'number'){
		return Math.trunc(raw);
	}
	if(typeof raw === 'boolean'){
		return raw ? 1 : 0;
	}
	const s = javaString(raw);
	if(s.toLowerCase() === 'true'){
		return 1;
	}
	if(s.toLowerCase() === 'false'){
		return 0;
	}
	return javaInt(raw, 0);
}

// ── /chart ────────────────────────────────────────────────────────────────

export function chartParams(body){
	const b = body || {};
	const p = head(b, 100000, { adWhenMissing: true });
	p._wireRev = PD_WIRE_REV;
	p._runtimeVer = RUNTIME_VERSION;
	copyIf(p, b, ['_su28Rev']);
	p.hsys = javaInt(b.hsys, 0);
	p.tradition = javaBool(b.tradition, false);
	copyIf(p, b, ['termsVariant']);
	p.doubingSu28 = su28Mode(b);
	if(has(b, 'guolaoLifeMode')){
		p.guolaoLifeMode = b.guolaoLifeMode;
		p._guolaoLifeRev = GUOLAO_LIFE_REV;
	}
	p.strongRecption = javaBool(b.strongRecption, false);
	p.virtualPointReceiveAsp = javaBool(b.virtualPointReceiveAsp, false);
	p.simpleAsp = javaBool(b.simpleAsp, false);
	copyIf(p, b, ['orbs', 'orbScale']);
	p.predictive = javaBool(b.predictive, true);
	p.includePrimaryDirection = javaBool(b.includePrimaryDirection, false);
	p.southchart = javaBool(b.southchart, false);
	if(has(b, 'pdaspects')){
		p.pdaspects = decodeStringList(b.pdaspects);
	}
	copyIf(p, b, ['pdtype', 'pdMethod', 'pdTimeKey',
		'pdProjection', 'pdFrame', 'pdParallel', 'pdRaptParallel', 'pdFramework', 'pdTimeKeyCustom', 'pdSignificators', 'pdPromissorTypes']);
	copyIf(p, b, PD_SETTING_KEYS);
	copyIf(p, b, ['pdYears', 'pdDirect', 'pdConverse', 'pdAntiscia', 'pdTerms']);
	p.zodiacal = has(b, 'zodiacal') ? b.zodiacal : 0;
	copyIf(p, b, ['siderealAyanamsa', 'trueSolarTime', 'guolaoNodeType', 'guolaoLilithType', 'guolaoZiqiMode',
		'guolaoTuibianMethod', 'guolaoGufaPrecess', 'guolaoEqTropicalAnchor',
		'westNodeType', 'sectBuffer', 'sunriseMode', 'leoBoundFirst', 'triplicity', 'lotReversal']);
	copyIf(p, b, CHART_CLASSICAL_KEYS);
	if(has(b, 'gpsLat')){
		p.gpsLat = b.gpsLat;
		p.gpsLon = b.gpsLon === undefined ? null : b.gpsLon;
	}
	copyIf(p, b, ['after23NewDay', 'lateZiHourUseNextDay', 'nongliTimeAlg']);
	return p;
}

// 交给计算服务的入参(chart() 里的 keyparams → astroArgs):
//   · 经纬度小数(gpsLat / gpsLon)不进计算服务 —— 服务层只把它们用在缓存键之外,结果回来再由 finishChart 写回;
//   · 郑氏恒星制宿度时按恒星黄道起盘。
export function chartEngineArgs(params){
	const args = { ...params };
	delete args.gpsLat;
	delete args.gpsLon;
	if(javaInt(args.doubingSu28, 0) === SU28_MODE_ZHENG_SIDEREAL){
		args.zodiacal = 1;
		args.guolaoZhengSidereal = 1;
	}
	return args;
}

// 计算服务结果按服务层口径补齐:回显参数 + 主限回显 + 经纬度
export function finishChart(res, params, body){
	if(!res || typeof res !== 'object'){
		return res;
	}
	const rp = res.params;
	if(rp && typeof rp === 'object'){
		rp.doubingSu28 = params.doubingSu28;
		if(Object.prototype.hasOwnProperty.call(params, 'guolaoLifeMode')){
			rp.guolaoLifeMode = params.guolaoLifeMode;
			rp._guolaoLifeRev = GUOLAO_LIFE_REV;
		}
		if(javaInt(params.doubingSu28, 0) === SU28_MODE_ZHENG_SIDEREAL){
			rp.zodiacal = 1;
			rp.guolaoZhengSidereal = 1;
		}
		rp.pdSyncRev = PD_WIRE_REV;
		rp.showPdBounds = javaInt(params.showPdBounds, 1);
		['pdtype', 'pdMethod', 'pdTimeKey', 'pdProjection', 'pdFrame', 'pdParallel', 'pdRaptParallel', 'pdFramework',
			'pdTimeKeyCustom', 'pdSignificators', 'pdPromissorTypes'].concat(PD_SETTING_KEYS)
			.concat(['pdYears', 'pdDirect', 'pdConverse', 'pdAntiscia', 'pdTerms'])
			.forEach((k)=>{
				if(Object.prototype.hasOwnProperty.call(params, k)){
					rp[k] = params[k];
				}
			});
		const b = body || {};
		rp.gpsLat = has(b, 'gpsLat') ? b.gpsLat : null;
		rp.gpsLon = has(b, 'gpsLon') ? b.gpsLon : null;
	}
	return res;
}

// ── /chart3d/state ────────────────────────────────────────────────────────

export function chart3dParams(body){
	const b = body || {};
	const p = head(b, 100000, { adWhenMissing: false });
	copyIf(p, b, ['center', 'includeMoon', 'orbitSamples', 'asporb']);
	if(has(b, 'aspects')){
		p.aspects = decodeStringList(b.aspects);
	}
	return p;
}

// ── /planetarium/state ────────────────────────────────────────────────────

export function planetariumParams(body){
	const b = body || {};
	const p = head(b, 100000, { adWhenMissing: false });
	p.hsys = javaInt(b.hsys, 1);
	p.zodiacal = javaInt(b.zodiacal, 0);
	copyIf(p, b, ['siderealAyanamsa']);
	p.doubingSu28 = javaInt(b.doubingSu28, 0);
	p.southchart = javaBool(b.southchart, false);
	p.predictive = false;
	p.starLimit = javaInt(b.starLimit, 9000);
	copyIf(p, b, ['gpsLat', 'gpsLon', 'name', 'pos']);
	if(has(b, 'includeTrails')){
		p.includeTrails = javaInt(b.includeTrails, 0);
	}
	if(has(b, 'includeRiseSet')){
		p.includeRiseSet = javaInt(b.includeRiseSet, 0);
	}
	if(has(b, 'includeOverlays')){
		p.includeOverlays = javaBool(b.includeOverlays, true);
	}
	if(has(b, 'includeTraditions')){
		p.includeTraditions = javaBool(b.includeTraditions, true);
	}
	return p;
}

// ── /predict/pd3d ─────────────────────────────────────────────────────────

export function predictParams(body){
	const b = body || {};
	const p = head(b, 200000, { adWhenMissing: true });
	p._wireRev = PD_WIRE_REV;
	p._runtimeVer = RUNTIME_VERSION;
	p.hsys = javaInt(b.hsys, 0);
	p.tradition = javaBool(b.tradition, false);
	p.predictive = javaBool(b.predictive, false);
	p.southchart = javaBool(b.southchart, false);
	if(has(b, 'pdaspects')){
		p.pdaspects = decodeStringList(b.pdaspects);
	}
	copyIf(p, b, ['pdtype', 'pdMethod', 'pdTimeKey', 'pdDirect', 'pdConverse', 'pdAntiscia', 'pdTerms', 'pdYears',
		'pdProjection', 'pdFrame', 'pdParallel', 'pdRaptParallel', 'pdFramework', 'pdTimeKeyCustom', 'pdSignificators', 'pdPromissorTypes']);
	copyIf(p, b, PREDICT_TECHNIQUE_OPTION_KEYS);
	copyIf(p, b, PD_SETTING_KEYS);
	copyIf(p, b, ['termsVariant']);
	copyIf(p, b, PREDICT_CLASSICAL_KEYS);
	copyIf(p, b, ['startSign', 'stopLevelIdx']);
	p.asporb = javaDouble(b.asporb, 1);
	p.nodeRetrograde = javaBool(b.nodeRetrograde, false);
	p.datetime = has(b, 'datetime') ? b.datetime : null;
	copyIf(p, b, ['dirLat', 'dirLon', 'dirZone', 'zodiacal', 'siderealAyanamsa', 'virtualPointReceiveAsp',
		'arcSource', 'rateKey', 'direction', 'persianYear']);
	return p;
}

// ── /india/board(桌面版 /india/chart 的盘面那一半,engine/py/india_board.py)──────────

export const INDIA_OPTIONS_REV = 'india_kernel_yoga_v1';
// 给了才透传的键:大运、分盘变体、年盘……盘面只认 vargaVariant,其余照服务层登记,不让两边的键表走散
export const INDIA_OPTIONAL_KEYS = [
	'pdtype', 'pdMethod', 'pdTimeKey', 'vargaSet', 'transitDate', 'dashaSystem', 'dashaSeed', 'sthiraStart', 'dashaYearLength',
	'vargaVariant', 'karakaScheme', 'yuddhaCriterion', 'panelBasis', 'dashaVariants', 'varshaLat', 'varshaLon', 'annualChartType', 'tripataki',
];

export function indiaParams(body){
	const b = body || {};
	const p = head(b, 100000, { adWhenMissing: true });
	p._wireRev = PD_WIRE_REV;
	p._indiaOptionsRev = INDIA_OPTIONS_REV;
	if(has(b, '_jyotishRev')){
		p._jyotishRev = javaString(b._jyotishRev);
	}
	p.hsys = javaInt(b.indiaHsys, javaInt(b.hsys, 0));
	p.indiaHsys = p.hsys;
	const ayan = ['indiaAyanamsa', 'ayanamsa', 'siderealMode'].find((k)=>has(b, k));
	p.indiaAyanamsa = ayan ? javaString(b[ayan]) : 'lahiri';
	p.ayanamsa = p.indiaAyanamsa;
	p.siderealMode = p.indiaAyanamsa;
	const node = ['nodeType', 'indiaNodeType'].find((k)=>has(b, k));
	p.nodeType = node ? javaString(b[node]) : 'mean';
	['tradition', 'strongRecption', 'virtualPointReceiveAsp', 'simpleAsp', 'predictive', 'includePrimaryDirection', 'southchart']
		.forEach((k)=>{ p[k] = javaBool(b[k], false); });
	p.zodiacal = 1;
	p.chartnum = javaInt(b.chartnum, 0);
	if(has(b, 'pdaspects')){
		p.pdaspects = decodeStringList(b.pdaspects);
	}
	copyIf(p, b, INDIA_OPTIONAL_KEYS);
	if(has(b, 'tajakaYear')){
		p.tajakaYear = javaInt(b.tajakaYear, 0);
	}
	if(has(b, 'tajakaApprox')){
		p.tajakaApprox = javaBool(b.tajakaApprox, false);
	}
	if(has(b, 'prashnaTime')){      // 问事的几项跟着起卦时刻走,没起卦一律不带
		copyIf(p, b, ['prashnaTime', 'prashnaMatter', 'prashnaSchools', 'prashnaCuspMode']);
		['prashnaNumber', 'prashnaPrimaryHouse'].forEach((k)=>{ if(has(b, k)){ p[k] = javaInt(b[k], 0); } });
	}
	if(has(b, 'gpsLat')){
		p.gpsLat = b.gpsLat;
		p.gpsLon = b.gpsLon === undefined ? null : b.gpsLon;
	}
	return p;
}

// 经纬度小数同 /chart:不进计算服务,结果回来再写回去
export function indiaEngineArgs(params){
	const args = { ...params };
	delete args.gpsLat;
	delete args.gpsLon;
	return args;
}

export function finishIndia(res, params, body){
	if(res && typeof res === 'object' && res.params && typeof res.params === 'object'){
		const b = body || {};
		res.params.gpsLat = has(b, 'gpsLat') ? b.gpsLat : null;
		res.params.gpsLon = has(b, 'gpsLon') ? b.gpsLon : null;
	}
	return res;
}

// ── /qizhengelection/pan(七政盘要的动盘十一曜与十一套分宫)────────────────────

// 计算服务认的键(ping 是探活用的,不收)
export const ELECTION_KEYS = [
	'date', 'time', 'zone', 'gpsLat', 'gpsLon', 'height', 'nodeType', 'nodeMode', 'lilithType', 'ayanamsaDeg',
	'eleLifeMode', 'eleLifeCustomTime', 'extraBodies', 'staticDate', 'staticTime',
];

export function electionParams(body){
	const b = body || {};
	['date', 'zone', 'gpsLat', 'gpsLon'].forEach((k, i)=>{      // 少了这几样计算服务只会回一句「算不出来」
		if(!has(b, k)){
			throw serviceError(100001 + i, `miss.${k}`);
		}
	});
	const p = {};
	copyIf(p, b, ELECTION_KEYS);
	return p;
}

// 这一条计算服务自带外壳 { ResultCode, Result }:剥掉,失败照服务层的口径报
export function finishElection(res){
	if(!res || res.ResultCode !== 0 || !res.Result){
		throw serviceError(200001, javaString(res && res.Result) || 'qizhengelection.fetch.failed');
	}
	return res.Result;
}

// 计算服务回了 { err } —— 服务层统一转成错误码 200001(AstroHelper.requestEngineAt)
export function raiseEngineErr(res){
	if(res && typeof res === 'object' && Object.prototype.hasOwnProperty.call(res, 'err')){
		throw serviceError(200001, javaString(res.err));
	}
	return res;
}
