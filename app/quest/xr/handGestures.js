// 空手(手势追踪)时的两个动作,两种引擎共用 —— 手上没有摇杆,不给动作就没法推近推远、转不了天球:
//   双手都捏住再拉开 / 合拢 = 放大 / 缩小(站在球心时是放大镜,捧在面前时是天球大小)
//   单手捏住拖动           = 转天球
// 「一捏」仍是点选:手没挪出门槛就松开照旧算点;一旦成了动作,松手不再当成点(suppressed)。
// 捏合用会话的 selectstart / selectend(系统识别的捏合),手的位置取掌心(gripSpace):
// 松开手指时掌心不跟着跳,指尖会。坐标一律在会话参考空间里算(右手系、米),引擎自己换算。

export const TURN_START_RAD = 4.5 * Math.PI / 180;   // 单手:掌心绕头转过这么多才算拖动(点选时手会抖一两厘米)
export const LIFT_SPENT_RAD = 9 * Math.PI / 180;     // 上下挪天不转:挪少了仍算点选(捏的时候手会往下沉),挪到这么多才作废这一捏
export const ZOOM_START = 0.05;                        // 双手:间距变化超过 5% 才开始缩放
const MIN_GAP_M = 0.06;          // 两手贴在一起时间距按这个算(比值不发散)
const SMOOTH_TAU = 0.05;         // 掌心位置的平滑(秒):去掉追踪的毫米级抖动
const MAX_STEP_RAD = 0.35;       // 一帧里转得比这还多:追踪跳了一下,不跟
// 甩一下松手:天球按松手前的转速接着转、慢慢停;再捏一下(任一只手)刹住。转速按掌心绕头转的角速度(弧度 / 秒,未乘各视角的倍数)
const VEL_TAU = 0.08;            // 转速的平滑(秒):松手前最后这一小段的平均
export const COAST_MIN = 0.35;   // 松手时慢于这个:是放下,不是甩
export const COAST_MAX = 2.5;    // 甩得再猛也不超过这个
export const COAST_TAU = 0.8;    // 惯性衰减的时间常数(秒)
const COAST_STOP = 0.03;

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
export function createHandGestures({ session, onSky = ()=>true }){
	const pinches = new Map();      // 输入源 → { pos, az, el, az0, el0, dragged }
	const spent = new WeakSet();    // 这一捏已经当动作用掉:松手不再点选(到下一次捏下为止)
	let claimed = new WeakSet();    // 这一捏被别的动作接走了(摘星、拖太阳……):到松手为止不拿它转天 / 缩放
	const out = { zoom: 1, turn: 0, mode: null, coasting: false };
	let gap = null;                 // { ref, last, on }
	let coast = null;               // 松手后还在转:{ vel }

	const onStart = (ev)=>{
		const src = ev && ev.inputSource;
		if(src && !src.hand && coast){
			coast = null;   // 手柄扣扳机也刹住(那一下照常点选)
		}
		if(!src || !src.hand){
			return;
		}
		if(claimed.has(src)){
			return;   // 保险:这一捏已被别的动作接走(两种引擎里系统的捏合事件都先到,正常走不到这里)
		}
		spent.delete(src);
		if(coast){
			coast = null;
			spent.add(src);   // 这一捏是刹住转动的天球,松手不再当点星
		}
		pinches.set(src, { pos: null, az: null, el: null, az0: null, el0: null, dragged: false, zoomed: false, vel: 0 });
		gap = null;
	};
	const onEnd = (ev)=>{
		if(ev && ev.inputSource){ claimed.delete(ev.inputSource); }
		const p = ev ? pinches.get(ev.inputSource) : null;
		if(p && p.dragged && pinches.size === 1 && Math.abs(p.vel) > COAST_MIN){
			coast = { vel: Math.max(-COAST_MAX, Math.min(COAST_MAX, p.vel)) };
		}
		if(ev && pinches.delete(ev.inputSource)){
			gap = null;
			pinches.forEach(anchor);   // 双手松了一只:剩下那只从现在的位置重新起算,天球不跳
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
		coast = null;
	};

	return {
		suppressed: (src)=>!!src && spent.has(src),
		get active(){ return out.mode !== null; },
		// 每帧一次。返回 zoom = 这一帧两手间距的倍数变化(1 = 没动);turn = 天球该绕竖直轴转多少(弧度,右手系)
		frame(frame, space, dt){
			out.zoom = 1;
			out.turn = 0;
			out.mode = null;
			out.coasting = false;
			if(session.visibilityState && session.visibilityState !== 'visible'){
				if(pinches.size || coast){ reset(); }
				if(anyClaim){
					claimed = new WeakSet();   // 系统菜单盖上时可能收不到松手:接走的记号一并作废,回来后的下一捏照常
					anyClaim = false;
				}
				return out;
			}
			if(!pinches.size){
				if(coast){
					const d = Math.max(0, dt);
					out.turn = coast.vel * d;
					out.coasting = true;
					coast.vel *= Math.exp(-d / COAST_TAU);
					if(Math.abs(coast.vel) < COAST_STOP){ coast = null; }
				}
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
					p.vel = 0;      // 这时松手不甩(转速是断之前的)
					return;
				}
				if(p.pos){
					p.pos = { x: p.pos.x + (now.x - p.pos.x) * k, y: p.pos.y + (now.y - p.pos.y) * k, z: p.pos.z + (now.z - p.pos.z) * k };
				}else{
					p.pos = now;
				}
				const dx = p.pos.x - head.x;
				const dz = p.pos.z - head.z;
				p.prev = p.az;
				p.az = Math.atan2(dx, dz);
				p.el = Math.atan2(p.pos.y - head.y, Math.hypot(dx, dz));
				if(p.prev === null || p.az0 === null){
					anchor(p);
					p.prev = p.az;
				}
				if(onSky(src)){ live.push([src, p]); }
			});
			if(live.length >= 2){
				const [a, b] = [live[0][1].pos, live[1][1].pos];
				const d = Math.max(MIN_GAP_M, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z));
				live.forEach(([src, p])=>{ spent.add(src); p.dragged = false; p.zoomed = true; anchor(p); });   // 两只手一起捏住就不是在点星(也不是摘星)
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
				if(Math.abs(p.el - p.el0) > LIFT_SPENT_RAD){ spent.add(src); }
				if(!p.dragged && Math.abs(wrapPi(p.az - p.az0)) * Math.cos(p.el) > TURN_START_RAD){
					p.dragged = true;
					spent.add(src);
					out.mode = 'turn';
					return out;
				}
				if(p.dragged){
					const step = wrapPi(p.az - p.prev);
					out.mode = 'turn';
					out.turn = Math.abs(step) > MAX_STEP_RAD ? 0 : step;
					if(dt > 0){
						p.vel += (out.turn / dt - p.vel) * (1 - Math.exp(-dt / VEL_TAU));
					}
				}
			}
			return out;
		},
		stop(){ coast = null; },
		// 这一捏另有用处(摘星、抓太阳 / 月亮、描星宿;拨相位线不接走):不再拿它转天 / 缩放。used = 松手也不当点选
		claim(src, used = false){
			if(src){
				claimed.add(src);
				anyClaim = true;
			}
			if(src && pinches.delete(src)){
				gap = null;
				pinches.forEach(anchor);
			}
			if(src && used && src.hand){ spent.add(src); }   // 只记手的(手柄的捏合事件不清它;手柄松手不当点选由各动作自己管)
		},
		// 这只手是不是已经在拖着转天、或在两手缩放里(摘星、拖太阳要让给它们)
		dragging(src){
			const p = src ? pinches.get(src) : null;
			return !!(p && (p.dragged || p.zoomed));
		},
		dispose(){
			pinches.clear();
			coast = null;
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
// 站在球心:手只有半米的活动范围,转得比手多一些;放大镜开着时镜里的天空动得快,按倍数收
export const insideTurn = (turn, lens = 1)=>turn * Math.max(0.3, 1.8 / Math.max(1, lens));
// 从外面看:人面对的是球的正面(球心靠人这一侧),要它跟着手走,转的方向与站在球心时相反
export const orbTurn = (turn)=>-turn * 2.6;
