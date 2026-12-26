// 头显版离线缓存(service worker)的页面一侧:注册、报告「已可离线使用」、新版本就绪后由用户点「重新载入」再切换,
// 以及打开以后把「用到才取」的素材(更暗的星、照片……)在后台一件一件补齐(site/sw.template.js 的 LATER)。
// 开发服务器(umi dev)下不注册,免得缓存挡住热更新。
import { L } from './questI18n';

const listeners = new Set();
// stopped = 这次打开不再试了:'gone' 试够了 · 'blocked' 这里就是装不了 · 'full' 存满了
let state = { supported: false, offlineReady: false, updateReady: false, error: null, stopped: null };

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

// 「关于」里说清楚:此刻断了网还打不打得开。null = 这里没有离线缓存可言(开发时)
export function offlineText(){
	if(!state.supported){ return null; }
	if(state.offlineReady){ return L('这台头显已经备好,断网也能打开。', 'Ready on this headset: it opens without a network.'); }
	if(state.error === 'full'){ return L('还不能断网使用:头显存储满了,腾出空间后重新打开。', 'Not ready for offline use: storage is full. Free some space, then reopen the app.'); }
	if(state.stopped === 'blocked'){ return L('这里存不了离线文件,要连着网用。', 'Offline files can’t be stored here. Keep a network connection.'); }
	return state.stopped ? L('还不能断网使用:离线文件这次没下成,过一阵重新打开再试。', 'Not ready for offline use: the files couldn’t be downloaded this time. Reopen the app later to try again.')
		: L('还不能断网使用:离线文件还没下完,连着网多开一会儿。', 'Not ready for offline use yet: files are still downloading. Stay online a little longer.');
}

let waitingWorker = null;

// —— 补齐离线素材 ——
// 人站在天球里时也补:装好的应用从打开到关掉一直在沉浸里,等「没人看」就永远补不齐。这一页只是隔一会儿催一声,
// 下载、核对、存放都在离线缓存那个线程里,画面一样东西也不多画;页面自己在载入时那边会回「忙」,让着它
export const FILL_START_MS = 20000;
export const FILL_GAP_MS = 300;        // 六百多件、每件零点几秒:头一次打开六七分钟补齐
export const FILL_BUSY_MS = 2000;
export const FILL_RETRY_MS = [5000, 10000, 20000, 40000, 60000];   // 没连上:越等越久,网回来接着补
export const FILL_ANSWER_MS = 120000;  // 一件最大六兆多:这么久没回音就当离线缓存那边歇了,重新问
const FILL_GONE = 4;                   // 连着这么多件站点上都没有了 = 站点换了新版:这次打开就不补了

function askOne(ctrl, data, waitMs){
	return new Promise((resolve)=>{
		const ch = new MessageChannel();
		const t = setTimeout(()=>resolve(null), waitMs);
		ch.port1.onmessage = (e)=>{ clearTimeout(t); ch.port1.close(); resolve(e.data || null); };
		ctrl.postMessage(data, [ch.port2]);
	});
}

let filling = false;
// 返回停下的办法;不能补(没有离线缓存、开着省流量)返回 null
export function keepFilling({ nav = typeof navigator !== 'undefined' ? navigator : null, win = typeof window !== 'undefined' ? window : null, ask = askOne } = {}){
	const sw = nav && nav.serviceWorker;
	if(filling || !sw || !sw.controller || !win || typeof MessageChannel === 'undefined' || (nav.connection && nav.connection.saveData)){
		return null;
	}
	filling = true;
	let timer = null;
	let fails = 0;
	let gone = 0;
	const stop = ()=>{ filling = false; clearTimeout(timer); timer = null; };
	// 离线缓存接手以前这一页自己下的,先请它留下
	const perf = win.performance;
	const urls = perf && perf.getEntriesByType ? perf.getEntriesByType('resource').map((r)=>r.name).filter((u)=>/\/planetarium\/sky\//.test(u)) : [];
	if(urls.length){ sw.controller.postMessage({ type: 'SEEN', urls }); }
	const next = (ms)=>{ timer = setTimeout(step, ms); };
	async function step(){
		const ctrl = sw.controller;
		const got = ctrl ? await ask(ctrl, { type: 'FILL' }, FILL_ANSWER_MS) : null;
		if(timer === null){ return; }      // 等的时候叫停了
		if(got && got.busy){ next(FILL_BUSY_MS); return; }
		if(!got || got.failed === 'net'){
			next(FILL_RETRY_MS[Math.min(fails, FILL_RETRY_MS.length - 1)]);
			fails += 1;
			return;
		}
		fails = 0;
		gone = got.failed ? gone + 1 : 0;
		if(!got.left || got.full || gone >= FILL_GONE){ stop(); return; }
		next(FILL_GAP_MS);
	}
	next(FILL_START_MS);
	return stop;
}

// —— 装离线缓存 ——
// 头一次打开要装几十兆。中间断一阵网,浏览器就把这一回整个作废,自己要等下次打开才再装 —— 人还以为已经能断网用了。
// 这里替它重来:越等越久,下好的都还在缓存里,只补差的(site/sw.template.js)。没装成的缘由由那边说:
//   net 没连上(没说缘由的也算):一直试到成 · gone 站点正在换新版、新旧文件混着:托管那边要过一阵才换完,只试几回 · full 存满了:不再试
export const INSTALL_RETRY_MS = [10000, 20000, 40000, 80000, 120000];
export const INSTALL_GONE_MS = [600000, 1200000, 1800000];

let registering = null;
export function registerQuestPwa({ nav = typeof navigator !== 'undefined' ? navigator : null, url = './sw.js', dev = process.env.NODE_ENV === 'development' } = {}){
	if(dev || !nav || !nav.serviceWorker){
		return Promise.resolve(null);
	}
	if(!registering){ registering = register(nav, url); }      // 计算引擎重起后应用会再叫一回:一份就够
	return registering;
}

function register(nav, url){
	emit({ supported: true });
	const sw = nav.serviceWorker;
	let reloading = false;
	let reg = null;
	let timer = null;
	let why = null;                     // 离线缓存那边说的缘由;可能比「作废」早到,也可能晚到
	let tries = { net: 0, gone: 0 };
	const watched = new WeakSet();
	const again = (cause, note = cause)=>{
		clearTimeout(timer);
		timer = null;
		const ms = cause === 'net' ? INSTALL_RETRY_MS[Math.min(tries.net, INSTALL_RETRY_MS.length - 1)] : cause === 'gone' ? INSTALL_GONE_MS[tries.gone] : undefined;
		emit({ error: note, stopped: ms === undefined ? cause : null });
		if(ms !== undefined){
			tries[cause] += 1;
			timer = setTimeout(go, ms);
		}
	};
	const track = (worker)=>{
		if(!worker || watched.has(worker)){
			return;
		}
		watched.add(worker);
		why = null;
		let done = false;               // 装好以后被更新的一版顶掉也叫「作废」,那不是没装成
		worker.addEventListener('statechange', ()=>{
			if(worker.state === 'installed'){
				done = true;
				tries = { net: 0, gone: 0 };
				emit({ error: null, stopped: null });
				if(sw.controller){
					waitingWorker = worker;
					emit({ updateReady: true });
				}else{
					emit({ offlineReady: true });
				}
			}else if(worker.state === 'activated' && !sw.controller){
				emit({ offlineReady: true });
			}else if(worker.state === 'redundant' && !done){
				again(why || 'net');
			}
		});
	};
	const follow = (r)=>{
		if(r !== reg){
			reg = r;
			if(r.waiting && sw.controller){
				waitingWorker = r.waiting;
				emit({ updateReady: true });
			}
			if(r.active && sw.controller){
				emit({ offlineReady: true });
			}
			keepFilling({ nav });
			r.addEventListener('updatefound', ()=>track(r.installing));
		}
		emit({ error: null, stopped: null });
		track(r.installing);
		return r;
	};
	function go(){
		timer = null;
		// 已经有一版在用时,对同一个地址再登记什么也不会发生:叫它去查新的
		return (reg && reg.active ? reg.update().then((r)=>r || reg) : sw.register(url)).then(follow).catch((e)=>{
			const note = (e && e.message) || `${e}`;
			if(/^(Security|NotSupported)Error$/.test(e && e.name)){ emit({ error: note, stopped: 'blocked' }); }      // 这里就是装不了,再试也一样
			else{ again('net', note); }
			return null;
		});
	}
	sw.addEventListener('controllerchange', ()=>{
		if(!waitingWorker){ keepFilling({ nav }); }
		// 首次安装时页面本就没有控制者:那次不刷新;只有「用户点了更新」之后的切换才刷新
		if(waitingWorker && !reloading){
			reloading = true;
			window.location.reload();
		}
	});
	sw.addEventListener('message', (e)=>{
		if(!e.data || e.data.type !== 'NOT_INSTALLED'){
			return;
		}
		why = e.data.why;
		if(timer !== null && why !== 'net'){ again(why); }
	});
	return go();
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
