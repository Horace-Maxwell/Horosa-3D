// 空手(手势追踪)时的捏合动作,两种引擎共用:
//   双手都捏住再拉开 / 合拢 = 放大 / 缩小(站在球心时是放大镜,捧在面前时是天球大小)
// 单手捏住拖动不再转天球(往怀里拉着摘星时手总会带着往旁边挪,一挪就被当成转天):转向交给拇指左右划(microGestures.js)、手柄摇杆,
// 或者人自己转身。单手的一捏就是点选 / 摘星 / 抓太阳 / 描星宿 / 拨相位线,这里只管:手挪得太远就不当点选(spent)。
// 捏合用会话的 selectstart / selectend(系统识别的捏合),手的位置取掌心(gripSpace):
// 松开手指时掌心不跟着跳,指尖会。坐标一律在会话参考空间里算(右手系、米),引擎自己换算。

export const MOVE_SPENT_RAD = 9 * Math.PI / 180;   // 单手捏着挪过这么多(绕头的角度,上下左右都算)才作废这一捏的点选:捏的时候手会抖、会往下沉
export const ZOOM_START = 0.05;                     // 双手:间距变化超过 5% 才开始缩放
const MIN_GAP_M = 0.06;          // 两手贴在一起时间距按这个算(比值不发散)
const SMOOTH_TAU = 0.05;         // 掌心位置的平滑(秒):去掉追踪的毫米级抖动

function wrapPi(a){
	let x = a;
	while(x > Math.PI){ x -= Math.PI * 2; }
	while(x < -Math.PI){ x += Math.PI * 2; }
	return x;
}

const p3 = (p)=>(p ? { x: p.x, y: p.y, z: p.z } : null);

// 掌心位置;系统没给 gripSpace 时用手腕关节(摘星也用它量手往怀里收了多少)
export function palmOf(frame, src, space){
	try{
		const pose = src.gripSpace && frame.getPose ? frame.getPose(src.gripSpace, space) : null;
		if(pose){
			return p3(pose.transform.position);
		}
		const wrist = src.hand && typeof src.hand.get === 'function' ? src.hand.get('wrist') : null;
		const jp = wrist && frame.getJointPose ? frame.getJointPose(wrist, space) : null;
		return jp ? p3(jp.transform.position) : null;
	}catch(e){
		return null;   // 这一刻没追踪到
	}
}

// onSky(src):这只手是不是按在天空里(按在面板 / 把手 / 卡片上的不算,照旧是点按钮)
// yields(src):这只手正朝着脸(系统的手势,见 palmGuard.js),新起的一捏不记
export function createHandGestures({ session, onSky = ()=>true, yields = ()=>false }){
	const pinches = new Map();      // 输入源 → { pos, az, el, az0, el0, zoomed }
	const spent = new WeakSet();    // 这一捏已经当动作用掉:松手不再点选(到下一次捏下为止)
	let claimed = new WeakSet();    // 这一捏被别的动作接走了(摘星、拖太阳……):到松手为止不拿它缩放
	const out = { zoom: 1, mode: null };
	let gap = null;                 // { ref, last, on }

	const onStart = (ev)=>{
		const src = ev && ev.inputSource;
		if(!src || !src.hand || yields(src)){
			return;
		}
		if(claimed.has(src)){
			return;   // 保险:这一捏已被别的动作接走(两种引擎里系统的捏合事件都先到,正常走不到这里)
		}
		spent.delete(src);
		pinches.set(src, { pos: null, az: null, el: null, az0: null, el0: null, zoomed: false });
		gap = null;
	};
	const onEnd = (ev)=>{
		if(ev && ev.inputSource){ claimed.delete(ev.inputSource); }
		if(ev && pinches.delete(ev.inputSource)){
			gap = null;
			pinches.forEach(anchor);   // 双手松了一只:剩下那只从现在的位置重新起算
		}
	};
	const onSources = (ev)=>{
		((ev && ev.removed) || []).forEach((src)=>{ claimed.delete(src); if(pinches.delete(src)){ gap = null; } });
	};
	function anchor(p){
		p.az0 = p.az;
		p.el0 = p.el;
	}
	if(session && typeof session.addEventListener === 'function'){
		session.addEventListener('selectstart', onStart);
		session.addEventListener('selectend', onEnd);
		session.addEventListener('inputsourceschange', onSources);
	}

	let anyClaim = false;
	const reset = ()=>{
		pinches.forEach((p, src)=>{ spent.add(src); });   // 被系统菜单打断的那一捏也作废
		pinches.clear();
		gap = null;
	};

	return {
		suppressed: (src)=>!!src && spent.has(src),
		get active(){ return out.mode !== null; },
		// 每帧一次。返回 zoom = 这一帧两手间距的倍数变化(1 = 没动);mode = 'zoom'(两手都捏着)或 null
		frame(frame, space, dt){
			out.zoom = 1;
			out.mode = null;
			if(session.visibilityState && session.visibilityState !== 'visible'){
				if(pinches.size){ reset(); }
				if(anyClaim){
					claimed = new WeakSet();   // 系统菜单盖上时可能收不到松手:接走的记号一并作废,回来后的下一捏照常
					anyClaim = false;
				}
				return out;
			}
			if(!pinches.size){
				return out;
			}
			const viewer = frame && space && frame.getViewerPose ? frame.getViewerPose(space) : null;
			if(!viewer){
				return out;
			}
			const head = viewer.transform.position;
			const k = 1 - Math.exp(-Math.max(0, dt) / SMOOTH_TAU);
			const live = [];
			pinches.forEach((p, src)=>{
				const now = palmOf(frame, src, space);
				if(!now){
					p.pos = null;   // 追踪断了:回来时从新位置重新起算
					p.az = null;
					return;
				}
				if(p.pos){
					p.pos = { x: p.pos.x + (now.x - p.pos.x) * k, y: p.pos.y + (now.y - p.pos.y) * k, z: p.pos.z + (now.z - p.pos.z) * k };
				}else{
					p.pos = now;
				}
				const dx = p.pos.x - head.x;
				const dz = p.pos.z - head.z;
				const fresh = p.az === null;
				p.az = Math.atan2(dx, dz);
				p.el = Math.atan2(p.pos.y - head.y, Math.hypot(dx, dz));
				if(fresh || p.az0 === null){
					anchor(p);
				}
				if(onSky(src)){ live.push([src, p]); }
			});
			if(live.length >= 2){
				const [a, b] = [live[0][1].pos, live[1][1].pos];
				const d = Math.max(MIN_GAP_M, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
				live.forEach(([src, p])=>{ spent.add(src); p.zoomed = true; anchor(p); });   // 两只手一起捏住就不是在点星(也不是摘星)
				if(!gap){
					gap = { ref: d, last: d, on: false };
				}
				if(!gap.on && Math.abs(d / gap.ref - 1) > ZOOM_START){
					gap.on = true;
					gap.last = d;   // 门槛那一段不补进去:不会一开始就跳一下
				}
				out.mode = 'zoom';
				if(gap.on){
					out.zoom = d / gap.last;
					gap.last = d;
				}
				return out;
			}
			gap = null;
			if(live.length === 1){
				const [src, p] = live[0];
				const moved = Math.max(Math.abs(p.el - p.el0), Math.abs(wrapPi(p.az - p.az0)) * Math.cos(p.el));
				if(moved > MOVE_SPENT_RAD){ spent.add(src); }
			}
			return out;
		},
		// 这一捏另有用处(摘星、抓太阳 / 月亮、描星宿;拨相位线不接走):不再拿它缩放。used = 松手也不当点选
		claim(src, used = false, now = false){
			// now:只有这只手此刻真捏着才记。攥拳抓天、松手那一刻才成的摘星都没有捏着的一下,记了就赖到下一捏头上,那一捏缩放不了
			if(src && (!now || pinches.has(src))){
				claimed.add(src);
				anyClaim = true;
			}
			if(src && pinches.delete(src)){
				gap = null;
				pinches.forEach(anchor);
			}
			if(src && used && src.hand){ spent.add(src); }   // 只记手的(手柄的捏合事件不清它;手柄松手不当点选由各动作自己管)
		},
		// 这只手是不是在两手缩放里(摘星、拖太阳要让给它)
		zooming(src){
			const p = src ? pinches.get(src) : null;
			return !!(p && p.zoomed);
		},
		dispose(){
			pinches.clear();
			if(session && typeof session.removeEventListener === 'function'){
				session.removeEventListener('selectstart', onStart);
				session.removeEventListener('selectend', onEnd);
				session.removeEventListener('inputsourceschange', onSources);
			}
		},
	};
}

// 动作 → 量。放大镜 1 到 8 倍要一次拉开就够得着:间距的 1.7 次方;天球大小跟着手走,一比一
export const lensZoom = (zoom)=>Math.pow(zoom, 1.7);
