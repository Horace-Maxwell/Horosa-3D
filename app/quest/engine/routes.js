// 头显版:把 3D 模块与平面盘用到的七条接口、加上头显版自己的天象预报与印度盘面,接到本机计算引擎(本地计算通道 utils/localCompute)。
// 每条 = 服务层口径整理入参(javaWire)→ 引擎 → 计算服务报错转错误码 → 服务层后处理。
// 严格模式打开:任何未登记的接口一律本地报错,绝不联网。
import { registerLocalComputeRoute, setLocalComputeStrict } from '../../utils/localCompute';
import {
	chartParams, chartEngineArgs, finishChart,
	chart3dParams, planetariumParams, predictParams, raiseEngineErr,
	indiaParams, indiaEngineArgs, finishIndia, electionParams, finishElection,
} from './javaWire';
import { ephemSlices, joinEphem } from './ephemSlices';
import { installEphemEdge } from './ephemEdge';

// 天文馆与浑天仪播放时隔两秒要一次十二宫头,走的是整份天象的接口。只要宫头时引擎有条近路(engine/py/house_cusps.py),数字相同
const cuspsOnly = (p)=>p.starLimit === 0 && p.includeTraditions === false && p.includeOverlays !== false && !p.includeTrails && !p.includeRiseSet && !p.southchart;

// 很长的一段星历一截一截地要(ephemSlices.js):引擎只有一个线程,截与截之间轮得到排盘
async function askEphem(ask, params){
	const parts = ephemSlices(params);
	if(parts){
		const got = [];
		for(let i = 0; i < parts.length; i += 1){ got.push(await ask('/planetarium/ephem', parts[i])); }   // eslint-disable-line no-await-in-loop
		const whole = joinEphem(got);
		if(whole){ return whole; }
	}
	return ask('/planetarium/ephem', params);
}

// 服务层路径 → { 计算服务路径(或由入参定), 入参整理, 交给引擎的, 自己安排怎么问引擎的(run), 后处理 }
// once:结果由要的人自己留着,引擎客户端不留
export const QUEST_ROUTES = {
	'/chart': {
		engine: '/',
		params: chartParams,
		args: chartEngineArgs,
		finish: finishChart,
	},
	'/chart3d/state': { engine: '/chart3d/state', params: chart3dParams },
	'/planetarium/state': {
		engine: (params)=>(cuspsOnly(params) ? '/planetarium/cusps' : '/planetarium/state'),
		params: planetariumParams,
	},
	// 桌面版这两条不经服务层,入参直接到计算服务(components/planetarium/sky/ephemeris.js)
	'/planetarium/ephem': { engine: '/planetarium/ephem', params: (body)=>body, run: askEphem, once: true },
	'/planetarium/events': { engine: '/planetarium/events', params: (body)=>body },
	'/predict/pd3d': { engine: '/predict/pd3d', params: predictParams },
	// 平面盘:印度盘只要盘面(桌面版 /india/chart 去掉大运、六力那一大包,engine/py/india_board.py);七政盘的动盘与分宫
	'/india/board': { engine: '/india/board', params: indiaParams, args: indiaEngineArgs, finish: finishIndia },
	'/qizhengelection/pan': { engine: '/qizhengelection/pan', params: electionParams, finish: finishElection },
	// 桌面版没有的三条(见 engine/py/sky_events.py),入参由调用方给全:
	// 从某一刻起接下来的天象(xr/skyEvents.js)、一次食的盘面、一颗行星走过的路(xr/skyPath.js)
	'/sky/events': { engine: '/sky/events', params: (body)=>body },
	'/sky/eclipse': { engine: '/sky/eclipse', params: (body)=>body },
	'/sky/path': { engine: '/sky/path', params: (body)=>body },
};

// 最近一次失败(界面据此说清「为什么没算出来」;request() 的 silent 路径只留痕不弹)
let lastError = null;
export function lastQuestComputeError(){
	return lastError;
}

// 桌面版启动流程一上来就给「此刻 + 缺省地点」起一盘。头显版的盘由 QuestApp 按用户的命盘另起,那一盘没有人看,
// 却排在第一片天空前面占着引擎 —— 应用自己开始排盘之前,/chart 一律给空结果
let appCharts = true;
export function startAppCharts(){
	appCharts = true;
}

export function makeHandler(engine, spec, path){
	return async (body, { signal } = {})=>{
		if(path === '/chart' && !appCharts){
			return null;
		}
		try{
			const params = spec.params(body || {});
			const args = spec.args ? spec.args(params) : params;
			const ask = async (at, input)=>raiseEngineErr(await engine.call(at, input, { signal, once: !!spec.once }));
			const res = await (spec.run ? spec.run(ask, args) : ask(typeof spec.engine === 'function' ? spec.engine(params) : spec.engine, args));
			lastError = null;
			return spec.finish ? spec.finish(res, params, body || {}) : res;
		}catch(e){
			if(!(e && e.name === 'AbortError')){
				lastError = { path, message: (e && (e.Result || e.message)) || `${e}`, code: e && (e.ResultCode || e.code), at: Date.now() };
			}
			throw e;
		}
	};
}

// holdCharts:等 startAppCharts() 之后才真排盘
export function installQuestRoutes(engine, { holdCharts = false } = {}){
	appCharts = !holdCharts;
	const offs = Object.keys(QUEST_ROUTES).map((path)=>registerLocalComputeRoute(path, makeHandler(engine, QUEST_ROUTES[path], path)));
	offs.push(installEphemEdge());
	setLocalComputeStrict(true);
	return ()=>{
		offs.forEach((off)=>off());
		setLocalComputeStrict(false);
	};
}
