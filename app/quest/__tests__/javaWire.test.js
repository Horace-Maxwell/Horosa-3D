// 头显版服务层口径防漂移:直接读桌面版服务层源码,抽出各控制器 getParams 认的键,
// 与 quest/engine/javaWire.js 的移植逐键核对(双向:服务层认的键移植都认;移植产出的键服务层都认)。
// 服务层加键而头显版没跟 = 这里判红。
import fs from 'fs';
import path from 'path';
import {
	chartParams, chartEngineArgs, finishChart, chart3dParams, planetariumParams, predictParams, raiseEngineErr,
	javaInt, javaBool, javaDouble,
	PD_WIRE_REV, RUNTIME_VERSION, GUOLAO_LIFE_REV, SU28_MODE_ZHENG_SIDEREAL,
} from '../engine/javaWire';

const SRV = path.resolve(__dirname, '../../../../astrostudysrv');
const readJava = (rel)=>fs.readFileSync(path.join(SRV, rel), 'utf8');
const HAVE_JAVA = fs.existsSync(SRV);

const CHART = 'astrostudycn/src/main/java/spacex/astrostudycn/controller/ChartController.java';
const CHART3D = 'astrostudycn/src/main/java/spacex/astrostudycn/controller/Chart3DController.java';
const PLANET = 'astrostudycn/src/main/java/spacex/astrostudycn/controller/PlanetariumController.java';
const PREDICT = 'astrostudy/src/main/java/spacex/astrostudy/controller/PredictiveController.java';
const PDWIRE = 'basecomm/src/main/java/spacex/basecomm/constants/PdWire.java';
const RTWIRE = 'basecomm/src/main/java/spacex/basecomm/constants/RuntimeWire.java';

function methodBody(src, signature){
	const at = src.indexOf(signature);
	if(at < 0){
		throw new Error(`找不到 ${signature}`);
	}
	const open = src.indexOf('{', at);
	let depth = 0;
	for(let i = open; i < src.length; i++){
		if(src[i] === '{'){ depth++; }
		if(src[i] === '}'){ depth--; if(depth === 0){ return src.slice(open, i + 1); } }
	}
	throw new Error('方法体不闭合');
}

function stringArray(src, name){
	const m = src.match(new RegExp(`${name}\\s*=\\s*(?:new String\\[\\]\\s*)?\\{([\\s\\S]*?)\\};`));
	if(!m){
		throw new Error(`找不到数组 ${name}`);
	}
	return (m[1].replace(/\/\/[^\n]*/g, '').match(/"([^"]+)"/g) || []).map((s)=>s.slice(1, -1));
}

// getParams 里出现的请求键:containsParam / TransData.get / getValueAs*("x" / 循环的字符串数组
function javaParamKeys(body, arrays){
	const keys = new Set();
	const re = /(?:containsParam|TransData\.get|TransData\.getValueAs\w+)\("([^"]+)"/g;
	let m;
	while((m = re.exec(body))){
		keys.add(m[1]);
	}
	(arrays || []).forEach((arr)=>arr.forEach((k)=>keys.add(k)));
	return keys;
}

function fullBody(keys){
	const body = {};
	keys.forEach((k)=>{ body[k] = 1; });
	Object.assign(body, { date: '2000/01/01', time: '12:00:00', zone: '+08:00', lat: '39n54', lon: '116e24' });
	return body;
}

// 服务层自己加、不来自请求体的键
const SERVER_ADDED = new Set(['_wireRev', '_runtimeVer', '_guolaoLifeRev', 'predictive', 'datetime']);

function bothWays(port, javaKeys){
	const out = port(fullBody(javaKeys));
	const missing = Array.from(javaKeys).filter((k)=>!Object.prototype.hasOwnProperty.call(out, k));
	const extra = Object.keys(out).filter((k)=>!javaKeys.has(k) && !SERVER_ADDED.has(k));
	return { missing, extra };
}

(HAVE_JAVA ? describe : describe.skip)('服务层键表逐键对齐(读源码)', ()=>{
	it('常量与服务层同值', ()=>{
		expect(readJava(PDWIRE)).toContain(`REV = "${PD_WIRE_REV}"`);
		expect(readJava(RTWIRE)).toContain(`RUNTIME_VERSION = "${RUNTIME_VERSION}"`);
		const chart = readJava(CHART);
		expect(chart).toContain(`GUOLAO_LIFE_REV = "${GUOLAO_LIFE_REV}"`);
		expect(chart).toContain(`SU28_MODE_ZHENG_SIDEREAL = ${SU28_MODE_ZHENG_SIDEREAL}`);
	});
	it('/chart', ()=>{
		const src = readJava(CHART);
		// getParams 另经 getSu28Mode() 读宿度键
		const keys = javaParamKeys(methodBody(src, 'private Map<String, Object> getParams()') + methodBody(src, 'private int getSu28Mode()'), [
			stringArray(src, 'classicalBatch2Keys'), stringArray(readJava(PDWIRE), 'SETTING_KEYS'),
		]);
		expect(bothWays(chartParams, keys)).toEqual({ missing: [], extra: [] });
	});
	it('/chart3d/state', ()=>{
		const keys = javaParamKeys(methodBody(readJava(CHART3D), 'private Map<String, Object> getParams()'));
		expect(bothWays(chart3dParams, keys)).toEqual({ missing: [], extra: [] });
	});
	it('/planetarium/state', ()=>{
		const keys = javaParamKeys(methodBody(readJava(PLANET), 'private Map<String, Object> getParams()'));
		expect(bothWays(planetariumParams, keys)).toEqual({ missing: [], extra: [] });
	});
	it('/predict/pd3d', ()=>{
		const src = readJava(PREDICT);
		const keys = javaParamKeys(methodBody(src, 'private Map<String, Object> getParams()'), [
			stringArray(src, 'TECHNIQUE_OPTION_KEYS'), stringArray(src, 'classicalKeys'), stringArray(readJava(PDWIRE), 'SETTING_KEYS'),
		]);
		expect(bothWays(predictParams, keys)).toEqual({ missing: [], extra: [] });
	});
});

describe('取值语义', ()=>{
	it('整数:截尾 / 布尔 / 字符串 / 失败取缺省', ()=>{
		expect(javaInt(2.9, 0)).toBe(2);
		expect(javaInt(-2.9, 0)).toBe(-2);
		expect(javaInt(true, 0)).toBe(1);
		expect(javaInt('3', 0)).toBe(3);
		expect(javaInt('0x10', 0)).toBe(16);
		expect(javaInt('abc', 7)).toBe(7);
		expect(javaInt(null, 5)).toBe(5);
	});
	it('布尔:字面认读,认不出取缺省', ()=>{
		expect(javaBool(1, false)).toBe(true);
		expect(javaBool(0, true)).toBe(false);
		expect(javaBool('true', false)).toBe(true);
		expect(javaBool('否', true)).toBe(false);
		expect(javaBool(2, false)).toBe(false);
		expect(javaBool(2, true)).toBe(true);
		expect(javaBool(undefined, true)).toBe(true);
	});
	it('小数', ()=>{
		expect(javaDouble('1.5', 1)).toBe(1.5);
		expect(javaDouble('x', 1)).toBe(1);
	});
});

describe('各接口口径', ()=>{
	const base = { date: '0500/03/01', time: '12:00:00', zone: '+08:00', lat: '39n54', lon: '116e24' };
	it('公元前:ad≠1 时日期补负号;/chart 缺 ad 但日期带负号补 ad=-1', ()=>{
		expect(chartParams({ ...base, ad: -1 }).date).toBe('-0500/03/01');
		expect(chartParams({ ...base, ad: -1, date: '-0500/03/01' }).date).toBe('-0500/03/01');
		expect(chartParams({ ...base, date: '-0500/03/01' }).ad).toBe(-1);
		expect(chart3dParams({ ...base, date: '-0500/03/01' }).ad).toBeUndefined();
	});
	it('缺必填键 → 服务层错误码', ()=>{
		expect(()=>chartParams({ ...base, zone: undefined })).toThrow(expect.objectContaining({ ResultCode: 100003, Result: 'miss.zone' }));
		expect(()=>predictParams({ ...base, date: null })).toThrow(expect.objectContaining({ ResultCode: 200001, Result: 'miss.date' }));
	});
	it('/chart 缺省:predictive 开 / 主限关 / zodiacal 0;经纬度小数不进计算服务、结果里写回', ()=>{
		const p = chartParams({ ...base, gpsLat: 39.9, gpsLon: 116.4 });
		expect(p.predictive).toBe(true);
		expect(p.includePrimaryDirection).toBe(false);
		expect(p.zodiacal).toBe(0);
		const args = chartEngineArgs(p);
		expect(args.gpsLat).toBeUndefined();
		expect(args.gpsLon).toBeUndefined();
		const res = finishChart({ params: {} }, p, { ...base, gpsLat: 39.9, gpsLon: 116.4 });
		expect(res.params.gpsLat).toBe(39.9);
		expect(res.params.gpsLon).toBe(116.4);
		expect(res.params.pdSyncRev).toBe(PD_WIRE_REV);
		expect(res.params.showPdBounds).toBe(1);
	});
	it('郑氏恒星制宿度:按恒星黄道起盘并回显', ()=>{
		const p = chartParams({ ...base, doubingSu28: 4 });
		expect(chartEngineArgs(p)).toMatchObject({ zodiacal: 1, guolaoZhengSidereal: 1 });
		expect(finishChart({ params: {} }, p, base).params).toMatchObject({ zodiacal: 1, guolaoZhengSidereal: 1, doubingSu28: 4 });
	});
	it('天文馆缺省:hsys 1 / 星数 9000 / 不算推运', ()=>{
		const p = planetariumParams(base);
		expect(p).toMatchObject({ hsys: 1, starLimit: 9000, predictive: false, zodiacal: 0, doubingSu28: 0, southchart: false });
	});
	it('主限天球缺省:asporb 1 / datetime 恒在(null)', ()=>{
		const p = predictParams(base);
		expect(p.asporb).toBe(1);
		expect(p.datetime).toBeNull();
		expect(p.predictive).toBe(false);
	});
	it('计算服务报 err → 错误码 200001', ()=>{
		expect(()=>raiseEngineErr({ err: 'param error' })).toThrow(expect.objectContaining({ ResultCode: 200001, Result: 'param error' }));
		expect(raiseEngineErr({ ok: 1 })).toEqual({ ok: 1 });
	});
});
