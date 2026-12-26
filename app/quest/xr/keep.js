// 换走的模块留着不拆:渲染器、贴图、几何、编好的着色器都还在,下回叫醒就能画,不必从头搭一遍。
// 几个渲染器轮着用同一套显卡上下文与图层(见 glPool 的 sleep / wake):一张投影层就上百兆,各占一套头显受不起。
// 有一点拿不准就不留:照老路整个拆掉,下回重搭(慢一点,但不会错)。
const poolNow = ()=>(typeof window !== 'undefined' ? window.__horosaGlPool : null);

// close() = 真拆(照旧那一套收尾),只拆一次。返回
//   can()      此刻留得住吗:上下文得是回收池里的(进沉浸以前就开着的那种不是)、还好好的
//   park(rt)   沉浸收尾时叫:等 three 自己收完再睡下。rt = 头显那张画布,three 只撒手、不释放,每来一回漏几十上百兆
//   wake()     叫醒:真 = 接着画;假 = 不行了,整个重来
//   ok()       正好好地睡着
//   drop()     不留了
export function createKeep({ renderer, close, pool = poolNow() }){
	const gl = renderer && typeof renderer.getContext === 'function' ? renderer.getContext() : null;
	let state = 'live';                // live → parking → parked → live …;bad 没睡好;gone 拆了
	const sound = ()=>!!gl && !!pool && typeof pool.sleep === 'function' && pool.owns(gl) && pool.sound(gl);
	const can = ()=>state === 'live' && sound();
	return {
		can,
		park(rt = null){
			if(!can()){ return false; }
			state = 'parking';
			const { xr } = renderer;
			// three 收尾的最后一步才发 sessionend;它自己先挂的那一条会把窗口那边的循环又开起来
			const last = ()=>{
				xr.removeEventListener('sessionend', last);
				if(state !== 'parking'){ return; }
				try{
					renderer.setAnimationLoop(null);
					if(rt){ rt.dispose(); }
					state = pool.sleep(gl) ? 'parked' : 'bad';
				}catch(e){ state = 'bad'; console.error('[沉浸] 留着模块', e); }
			};
			xr.addEventListener('sessionend', last);
			return true;
		},
		wake(){
			if(state !== 'parked' || !pool.wake(gl)){ return false; }
			state = 'live';
			renderer.resetState();         // three 记着的「现在绑着什么」早已不对
			return true;
		},
		ok: ()=>state === 'parked' && sound(),
		drop(){ if(state !== 'gone'){ state = 'gone'; close(); } },
	};
}

// 一页在头显里的一场场,同一套渲染器可以进好几回:begin(问应用这回留不留)→ 进 → leave → …
//   canRest() = 这一套此刻停得住吗;rest() = 停下、放回刚进来的样子(出错 = 不留)
export function createStay({ renderer, close, canRest, rest, pool }){
	const keep = createKeep({ renderer, close, pool });
	let ask = null, resting = false;
	const staying = ()=>!resting && !!ask && !!ask() && keep.can() && !!canRest();
	return {
		begin(f){ ask = typeof f === 'function' ? f : null; resting = false; },
		/** 收尾一开始问:这回会留着吗(手与面板的着色器要不要占着,见 threeXR) */
		staying,
		/** 收尾最后一步:停好 = true;false = 照旧拆 */
		leave({ ok = false, rt = null } = {}){
			if(!ok || !staying()){ return false; }
			try{ rest(); resting = keep.park(rt); }catch(e){ console.error('[沉浸] 停下模块', e); }
			return resting;
		},
		get resting(){ return resting; },
		ok: keep.ok, wake: keep.wake, drop: keep.drop,
	};
}

const pinned = new WeakMap();          // 渲染器 → 已有材质占着的着色器(three 的键)
const matsOf = (o)=>[].concat(o.material || [], (o.userData && [o.userData.holeMat, o.userData.flatMat]) || []).filter(Boolean);
// 手、面板、射线这些每回进来都新做、出去都拆:着色器没有材质用着 three 就删,下回又得重编。每一份留一个材质占着 ——
// 只把用过的次数加一不行:自写着色器的编号是认「还有没有材质用着这段代码」给的,断了就换新号,对不上。
// pick = 只看哪些东西(缺省都看)。返回一共占着几份
export function pinPrograms(renderer, roots, pick = ()=>true){
	const props = renderer && renderer.properties;
	if(!props || typeof props.has !== 'function'){ return 0; }
	if(!pinned.has(renderer)){ pinned.set(renderer, new Set()); }
	const mine = pinned.get(renderer);
	const pin = (m)=>{
		const programs = props.has(m) ? props.get(m).programs : null;
		if(!programs || !programs.forEach){ return; }
		let first = false;
		programs.forEach((p, key)=>{ if(!mine.has(key)){ mine.add(key); first = true; } });
		// 占着的不再算「用完」;它的贴图照样撒手(画布几兆一张)。自写着色器的那几个数可能与别的材质共用,不动
		if(!first){ return; }
		const drop = (o, k)=>{ if(o[k] && o[k].isTexture){ o[k] = null; } };
		m.dispose = ()=>{
			Object.keys(m).forEach((k)=>drop(m, k));
			const u = !m.isShaderMaterial && props.has(m) ? props.get(m).uniforms : null;
			if(u){ Object.keys(u).forEach((k)=>drop(u[k], 'value')); }
		};
	};
	roots.filter((r)=>r && typeof r.traverse === 'function').forEach((r)=>r.traverse((o)=>{ if(pick(o)){ matsOf(o).forEach(pin); } }));
	return mine.size;
}
