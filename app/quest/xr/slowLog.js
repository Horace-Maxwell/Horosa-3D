// 慢回调的流水账,给模拟头显与真机测速看(见 xrProbe.js):window.__horosaXRProbe.long() →
//   { calls: 最近 64 次超过 11 毫秒的逐帧回调(每个模块的头一帧不论快慢都记), pictures: 最近几份加载画面各画了几帧、最长隔多久才画下一帧 }
// 没有探针对象(平时)什么都不记、不多算一次。单独一个文件:会话管家在主包里,不能为它把 xrProbe 连带的画卡代码拖进来。
const SLOW_MS = 11;
const CALLS = 64;
const PICTURES = 12;

export function slowLog(){
	const p = typeof window !== 'undefined' ? window.__horosaXRProbe : null;
	if(!p || typeof p !== 'object'){ return null; }
	if(!p.slow){
		p.slow = { calls: [], pictures: [] };
		// clear = 看完清空(加载画面还在画的那份留着)
		p.long = (clear)=>{
			const { calls, pictures } = p.slow;
			const out = { calls: calls.slice(), pictures: pictures.map((x)=>({ frames: x.frames, gap: Math.round(x.gap || 0), on: !x.stopped })) };
			if(clear){ calls.length = 0; p.slow.pictures = pictures.filter((x)=>!x.stopped); }
			return out;
		};
	}
	return p.slow;
}

// 满了先丢最早的普通慢帧:模块的头一帧是最要看的,后头慢帧一多不能把它挤掉
const keep = (list, x, n)=>{ list.push(x); if(list.length > n){ const at = list.findIndex((o)=>o.n !== 1); list.splice(at < 0 ? 0 : at, 1); } };

// 给逐帧回调 (时刻, 头显帧) 掐表;没有探针就原样还回去。没带头显帧的不算:三维库在窗口上也挂了一份,那一份进来就返回,不是真的一帧
export function timed(name, fn){
	const log = slowLog();
	if(!log){ return fn; }
	let n = 0;
	return function slowTimed(...a){
		if(!a[1]){ return fn.apply(this, a); }
		const t0 = performance.now();
		try{ return fn.apply(this, a); }finally{
			const ms = performance.now() - t0;
			n += 1;
			if(n === 1 || ms > SLOW_MS){ keep(log.calls, { name, n, at: Math.round(t0), ms: Math.round(ms * 10) / 10 }, CALLS); }
		}
	};
}

// 又开了一份加载画面(见 sessionKeeper.js)
export function notePicture(painter){
	const log = painter && typeof painter === 'object' ? slowLog() : null;
	if(log && log.pictures.indexOf(painter) < 0){ keep(log.pictures, painter, PICTURES); }
}
