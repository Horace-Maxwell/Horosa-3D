// 头显版离线缓存(service worker)的页面一侧:注册、报告「已可离线使用」、新版本就绪后由用户点「重新载入」再切换。
// 开发服务器(umi dev)下不注册,免得缓存挡住热更新。
const listeners = new Set();
let state = { supported: false, offlineReady: false, updateReady: false, error: null };

function emit(patch){
	state = { ...state, ...patch };
	listeners.forEach((fn)=>fn(state));
}

export function subscribePwa(fn){
	listeners.add(fn);
	fn(state);
	return ()=>listeners.delete(fn);
}

export function getPwaState(){
	return state;
}

let waitingWorker = null;

export function registerQuestPwa({ nav = typeof navigator !== 'undefined' ? navigator : null, url = './sw.js', dev = process.env.NODE_ENV === 'development' } = {}){
	if(dev || !nav || !nav.serviceWorker){
		return Promise.resolve(null);
	}
	emit({ supported: true });
	const sw = nav.serviceWorker;
	let reloading = false;
	sw.addEventListener('controllerchange', ()=>{
		// 首次安装时页面本就没有控制者:那次不刷新;只有「用户点了更新」之后的切换才刷新
		if(waitingWorker && !reloading){
			reloading = true;
			window.location.reload();
		}
	});
	return sw.register(url).then((reg)=>{
		const track = (worker)=>{
			if(!worker){
				return;
			}
			worker.addEventListener('statechange', ()=>{
				if(worker.state === 'installed'){
					if(sw.controller){
						waitingWorker = worker;
						emit({ updateReady: true });
					}else{
						emit({ offlineReady: true });
					}
				}else if(worker.state === 'activated' && !sw.controller){
					emit({ offlineReady: true });
				}
			});
		};
		if(reg.waiting && sw.controller){
			waitingWorker = reg.waiting;
			emit({ updateReady: true });
		}
		if(reg.active && sw.controller){
			emit({ offlineReady: true });
		}
		track(reg.installing);
		reg.addEventListener('updatefound', ()=>track(reg.installing));
		return reg;
	}).catch((e)=>{
		emit({ error: (e && e.message) || `${e}` });
		return null;
	});
}

// 用户点「重新载入以更新」:让等待中的新版本接管,controllerchange 后整页刷新
export function applyPwaUpdate(){
	if(waitingWorker){
		waitingWorker.postMessage({ type: 'SKIP_WAITING' });
		return true;
	}
	return false;
}

// 问当前接管页面的离线缓存是哪个内容版本(关于面板显示用);没有接管者或超时 = null
export function askContentVersion(nav = typeof navigator !== 'undefined' ? navigator : null, timeoutMs = 1500){
	const ctrl = nav && nav.serviceWorker && nav.serviceWorker.controller;
	if(!ctrl || typeof MessageChannel === 'undefined'){
		return Promise.resolve(null);
	}
	return new Promise((resolve)=>{
		const ch = new MessageChannel();
		const t = setTimeout(()=>resolve(null), timeoutMs);
		ch.port1.onmessage = (e)=>{
			clearTimeout(t);
			resolve((e.data && e.data.version) || null);
		};
		ctrl.postMessage({ type: 'VERSION' }, [ch.port2]);
	});
}
