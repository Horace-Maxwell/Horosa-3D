// 头显里的加载画面(site/xr-boot.js 画的那块牌)上写什么:启动时随计算引擎的阶段走,换模块时写正在载入哪一页。
// 启动脚本只在装配好的站点里有(开发服务器、测试里没有):没有就什么也不做。
import { MODULES } from './questModules';
import { L } from './questI18n';

export const XR_FAIL_READ_MS = 8000;   // 载入失败的原因在头显里留这么久
export const XR_STALL_MS = 90000;      // 加载停在一处这么久:算没有进展
export const PANE_RETRY_MS = 1500;

export function xrBoot(win = typeof window !== 'undefined' ? window : null){
	return (win && win.HorosaXrBoot) || null;
}

export function setXrLoading(next){
	const b = xrBoot();
	if(b && typeof b.setStatus === 'function'){
		b.app = true;   // 应用起来了:此后脚本没取到由应用自己重试、说明,启动脚本不再插话
		b.setStatus(next);
	}
}

const STAGE = {
	idle: [0.08, ()=>L('正在载入计算环境…', 'Loading the runtime…')],
	starting: [0.12, ()=>L('正在载入计算环境…', 'Loading the runtime…')],
	runtime: [0.35, ()=>L('正在载入星历…', 'Loading the ephemeris…')],
	packages: [0.6, ()=>L('正在载入排盘程序…', 'Loading the chart engine…')],
	source: [0.75, ()=>L('正在载入排盘程序…', 'Loading the chart engine…')],
};

export function xrLoadingText({ engine, module, computing = false, failure = '' } = {}){
	const title = L('星阙 3D', 'Horosa 3D');
	if(engine && engine.stage === 'failed'){
		return { title, text: L('计算引擎没能启动', 'The calculation engine didn’t start') };
	}
	if(!engine || !engine.ready){
		const [frac, text] = STAGE[(engine && engine.stage) || 'idle'] || STAGE.idle;
		return { title, text: text(), frac };
	}
	const meta = MODULES.find((m)=>m.key === module) || MODULES[0];
	if(computing && meta.needsChart && !failure){
		return { title, text: L('正在排盘…', 'Calculating the chart…'), frac: 0.82, sub: '' };
	}
	return { title, text: L(`正在画${meta.label}…`, `Drawing the ${meta.label}…`), frac: 0.92, sub: '' };
}
