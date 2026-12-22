// 头显版:把 3D 模块用到的四条服务层接口、加上头显版自己的天象预报,接到本机计算引擎(本地计算通道 utils/localCompute)。
// 每条 = 服务层口径整理入参(javaWire)→ 引擎 → 计算服务报错转错误码 → 服务层后处理。
// 严格模式打开:任何未登记的接口一律本地报错,绝不联网。
import { registerLocalComputeRoute, setLocalComputeStrict } from '../../utils/localCompute';
import {
	chartParams, chartEngineArgs, finishChart,
	chart3dParams, planetariumParams, predictParams, raiseEngineErr,
} from './javaWire';
import { fillStars } from './starCatalog';

// 服务层路径 → { 计算服务路径, 入参整理, 另外要取的(aside,结果交给下面两步), 交给引擎的, 后处理 }
export const QUEST_ROUTES = {
	'/chart': {
		engine: '/',
		params: chartParams,
		args: chartEngineArgs,
		finish: finishChart,
	},
	'/chart3d/state': { engine: '/chart3d/state', params: chart3dParams },
	'/planetarium/state': {
		engine: '/planetarium/state',
		params: planetariumParams,
		// 要星表的:引擎只算会动的那部分,星表由本机那份静态的补上(没取到就让引擎照旧自己带)
		aside: (params, { stars })=>(params.starLimit > 0 && stars ? stars() : null),
		args: (params, stars)=>(stars ? { ...params, starLimit: 0 } : params),
		finish: (res, params, body, stars)=>(stars ? fillStars(res, params, stars) : res),
	},
	'/predict/pd3d': { engine: '/predict/pd3d', params: predictParams },
	// 桌面版没有的三条(见 engine/py/sky_events.py),入参由调用方给全:
	// 从某一刻起接下来的天象(xr/skyEvents.js)、一次食的盘面(xr/eclipseView.js)、一颗行星走过的路(xr/skyPath.js)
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

export function makeHandler(engine, spec, path, tools = {}){
	return async (body, { signal } = {})=>{
		if(path === '/chart' && !appCharts){
			return null;
		}
		try{
			const params = spec.params(body || {});
			const extra = spec.aside ? await spec.aside(params, tools) : null;
			const args = spec.args ? spec.args(params, extra) : params;
			const res = raiseEngineErr(await engine.call(spec.engine, args, { signal }));
			lastError = null;
			return spec.finish ? spec.finish(res, params, body || {}, extra) : res;
		}catch(e){
			if(!(e && e.name === 'AbortError')){
				lastError = { path: path || spec.engine, message: (e && (e.Result || e.message)) || `${e}`, code: e && (e.ResultCode || e.code), at: Date.now() };
			}
			throw e;
		}
	};
}

// tools.stars:取静态星表(见 starCatalog.js);holdCharts:等 startAppCharts() 之后才真排盘
export function installQuestRoutes(engine, { holdCharts = false, ...tools } = {}){
	appCharts = !holdCharts;
	const offs = Object.keys(QUEST_ROUTES).map((path)=>registerLocalComputeRoute(path, makeHandler(engine, QUEST_ROUTES[path], path, tools)));
	setLocalComputeStrict(true);
	return ()=>{
		offs.forEach((off)=>off());
		setLocalComputeStrict(false);
	};
}
