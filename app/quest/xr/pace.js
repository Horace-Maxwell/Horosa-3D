// 换模块时的节拍:新模块备料(建几何、排字、编着色器、传贴图)与加载画面同在主线程上,一口气做完画面就停住不动。
// 这里一小步一小步地放:攒够 WORK_MS 就停手,等加载画面真画出下一帧再接着做。
// 只让出一拍(setTimeout 0)不够:头显实测连着跑了五个任务,加载画面一帧都没轮上 —— 所以数的是它画了几帧。
// 系统菜单盖着、头显摘下时它一帧也不画:最多等 WAIT_MS 就接着做,不会卡死在这里。
import { L } from '../questI18n';

export const WORK_MS = 11;       // 两帧加载画面之间最多做这么久(头显一帧 13.9 毫秒,加载画面自己只要零点几)
export const WAIT_MS = 40;
const POLL_MS = 1;
const now = ()=>(typeof performance !== 'undefined' ? performance.now() : Date.now());
const later = (ms)=>new Promise((r)=>{ setTimeout(r, ms); });

//   xr = 应用给的「xr」(会话管家):picture() = 加载画面画了几帧(没在画 = null)、holding() = 手里的会话(没了 = null)
//   gone() = 不用做了(模块卸掉了);会话半路没了自己会算
// 返回 { gone(), check()(不用做了就抛错), shown(有没有加载画面), turn() / nap(ms) / breathe()(让出来), until(step), hold(promise, ms) }
export function createPace({ xr = null, gone = ()=>false, clock = now, sleep = later, work = WORK_MS, wait = WAIT_MS } = {}){
	const frames = ()=>(xr && typeof xr.picture === 'function' ? xr.picture() : null);
	const holding = ()=>!!(xr && typeof xr.holding === 'function' && xr.holding());
	const held = holding();
	const over = ()=>!!gone() || (held && !holding());
	let since = clock();
	// 让出来:等加载画面走一帧(没有加载画面就让一拍)
	const turn = async ()=>{
		const at = frames();
		if(at === null){ await sleep(0); }
		else {
			const t0 = clock();
			do{ await sleep(POLL_MS); }while(!over() && frames() === at && clock() - t0 < wait);      // eslint-disable-line no-await-in-loop
		}
		since = clock();
	};
	const breathe = ()=>(clock() - since >= work ? turn() : null);
	return {
		gone: over,
		check(){
			if(!over()){ return; }
			// 会话半路没了 = 人自己退出去的,应用见了这个名字不再提示、也不弹入口
			throw held && !holding() ? Object.assign(new Error(L('已经退出沉浸模式', 'VR was closed')), { name: 'AbortError' }) : new Error(L('模块已关闭', 'this page was closed'));
		},
		get shown(){ return frames() !== null; },
		turn,
		breathe,
		async nap(ms){ await sleep(ms); since = clock(); },
		// step() 做一小步,返回 true = 全做完了。做完返回 true,半路不要了返回 false
		async until(step){
			while(!over()){
				if(step()){ return true; }
				const p = breathe();
				if(p){ await p; }      // eslint-disable-line no-await-in-loop
			}
			return false;
		},
		// 等一件别处的事(贴图取来没有),最多 ms 毫秒;这段时间加载画面照样在动
		async hold(promise, ms){
			let done = false;
			const mark = ()=>{ done = true; };
			Promise.resolve(promise).then(mark, mark);
			const t0 = clock();
			await sleep(0);
			while(!done && !over() && clock() - t0 < ms){ await sleep(POLL_MS); }      // eslint-disable-line no-await-in-loop
			since = clock();
			return done;
		},
	};
}
