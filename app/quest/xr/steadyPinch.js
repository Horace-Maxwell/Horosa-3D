// 捏合防抖。头显认「捏住」靠两只指尖的远近,指尖被手挡住一点就认丢:人一直捏着,它报「松开」,几十毫秒后又报「捏下」。
// 真机录两分半钟的正常使用,这样的假松开有二十几回(间隔 14–123 毫秒)。拿在手上的星因此自己飞回去,按钮连按两下,拖着的东西断开。
// 做法:手报松开时先压着不往下传。两只指尖真的分开了(或过了 WAIT_MS 还没再捏上)才放行;这当中又捏上 = 根本没松,两头都不传。
// 只管手;手柄的扳机是实打实的开关,原样过。
export const OPEN_M = 0.025;       // 指尖离开这么远(米)……
export const GROWN_M = 0.010;      // ……并且比捏得最紧时远了这么多 = 真松开
export const WAIT_MS = 130;        // 指尖没分开也只等这么久
const TYPES = ['selectstart', 'select', 'selectend'];

// listen(type, fn) / unlisten:直接挂在会话上(要赶在别人前头挂);send(type, src, frame):把压着的那一下重新发出去;gap(src, frame) → 两只指尖多远(米),不知道 = null
export function createSteadyPinch({ listen, unlisten, send, gap, clock }){
	const live = new Map();          // 输入源 → { near 捏得最紧时多远, up 报松开的时刻(null = 还捏着), clicked 松开前给没给 select }
	let passing = false;
	const stop = (ev)=>{ if(typeof ev.stopImmediatePropagation === 'function'){ ev.stopImmediatePropagation(); } };
	const onRaw = (ev)=>{
		const src = ev && ev.inputSource;
		if(passing || !src || !src.hand){ return; }
		const p = live.get(src);
		if(ev.type === 'selectstart'){
			if(p && p.up !== null){ p.up = null; p.clicked = false; stop(ev); return; }      // 没真松:接着捏
			live.set(src, { near: Infinity, up: null, clicked: false });
			return;
		}
		if(!p){ return; }
		if(ev.type === 'select'){ p.clicked = true; stop(ev); return; }
		if(!p.clicked){ live.delete(src); return; }      // 系统收走的(没有 select):立刻照传
		p.up = clock(); stop(ev);
	};
	TYPES.forEach((t)=>listen(t, onRaw));
	const free = (src, frame)=>{
		live.delete(src);
		passing = true;
		try{ send('select', src, frame); send('selectend', src, frame); }finally{ passing = false; }
	};
	return {
		// 每帧最先叫;away = 系统菜单盖着:不等了
		frame(frame, away = false){
			if(!live.size){ return; }
			const now = clock();
			[...live.entries()].forEach(([src, p])=>{
				const d = gap(src, frame);
				if(p.up === null){ if(d !== null && d < p.near){ p.near = d; } return; }
				if(away || now - p.up >= WAIT_MS || (d !== null && d > OPEN_M && d > p.near + GROWN_M)){ free(src, frame); }
			});
		},
		drop(src){ live.delete(src); },
		get holding(){ return [...live.values()].some((p)=>p.up !== null); },
		dispose(){ TYPES.forEach((t)=>unlisten(t, onRaw)); live.clear(); },
	};
}

// 接到真的会话上
export function steadySession(s, { add, remove, clock = ()=>performance.now(), Event = typeof XRInputSourceEvent === 'function' ? XRInputSourceEvent : null }){
	if(!Event || typeof s.dispatchEvent !== 'function'){ return null; }
	const gap = (src, frame)=>{
		try{
			const a = src.hand.get('thumb-tip'), b = src.hand.get('index-finger-tip'), pose = a && b && frame.getJointPose ? frame.getJointPose(a, b) : null, q = pose && pose.transform.position;
			return q ? Math.hypot(q.x, q.y, q.z) : null;
		}catch(e){ return null; }
	};
	const send = (type, src, frame)=>{ try{ s.dispatchEvent(new Event(type, { frame, inputSource: src })); }catch(e){ /* 这一帧发不出去:输入源刚好没了 */ } };
	const pinch = createSteadyPinch({ listen: (t, f)=>add(t, f), unlisten: (t, f)=>remove(t, f), send, gap, clock });
	const gone = (ev)=>((ev && ev.removed) || []).forEach((src)=>pinch.drop(src));
	add('inputsourceschange', gone);
	return { frame: (f)=>pinch.frame(f, !!s.visibilityState && s.visibilityState !== 'visible'), dispose(){ pinch.dispose(); remove('inputsourceschange', gone); } };
}
