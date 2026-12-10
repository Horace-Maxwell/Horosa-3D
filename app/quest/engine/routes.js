// 头显版:把 3D 模块用到的四条服务层接口接到本机计算引擎(本地计算通道 utils/localCompute)。
// 每条 = 服务层口径整理入参(javaWire)→ 引擎 → 计算服务报错转错误码 → 服务层后处理。
// 严格模式打开:任何未登记的接口一律本地报错,绝不联网。
import { registerLocalComputeRoute, setLocalComputeStrict } from '../../utils/localCompute';
import {
	chartParams, chartEngineArgs, finishChart,
	chart3dParams, planetariumParams, predictParams, raiseEngineErr,
} from './javaWire';

// 服务层路径 → { 计算服务路径, 入参整理, 后处理 }
export const QUEST_ROUTES = {
	'/chart': {
		engine: '/',
		params: chartParams,
		args: chartEngineArgs,
		finish: finishChart,
	},
	'/chart3d/state': { engine: '/chart3d/state', params: chart3dParams },
	'/planetarium/state': { engine: '/planetarium/state', params: planetariumParams },
	'/predict/pd3d': { engine: '/predict/pd3d', params: predictParams },
};

// 最近一次失败(界面据此说清「为什么没算出来」;request() 的 silent 路径只留痕不弹)
let lastError = null;
export function lastQuestComputeError(){
	return lastError;
}

export function makeHandler(engine, spec, path){
	return async (body, { signal } = {})=>{
		try{
			const params = spec.params(body || {});
			const args = spec.args ? spec.args(params) : params;
			const res = raiseEngineErr(await engine.call(spec.engine, args, { signal }));
			lastError = null;
			return spec.finish ? spec.finish(res, params, body || {}) : res;
		}catch(e){
			if(!(e && e.name === 'AbortError')){
				lastError = { path: path || spec.engine, message: (e && (e.Result || e.message)) || `${e}`, code: e && (e.ResultCode || e.code), at: Date.now() };
			}
			throw e;
		}
	};
}

export function installQuestRoutes(engine){
	const offs = Object.keys(QUEST_ROUTES).map((path)=>registerLocalComputeRoute(path, makeHandler(engine, QUEST_ROUTES[path], path)));
	setLocalComputeStrict(true);
	return ()=>{
		offs.forEach((off)=>off());
		setLocalComputeStrict(false);
	};
}
