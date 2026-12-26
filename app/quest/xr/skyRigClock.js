// 拖着太阳 / 月亮走(换算见 skyDrag.js):沿日周弧拖太阳改时刻、沿黄道拖月亮改日期。
// 在天空里按下时指着太阳 / 月亮:先候着(点一下照旧看详情),手挪过门槛才开始拖;开始拖就停播、预览,松手落定。
import { L } from '../questI18n';
import { createAngleDrag, sunHours, moonDays, shiftText } from './skyDrag';
import { dot, norm } from './vecMath';

export const CLOCK_START_DEG = 3;       // 手柄指着太阳 / 月亮挪过这么多(射线角)才算拖(扣扳机时手柄会晃一两度)
export const CLOCK_START_HAND_DEG = 5;  // 空手(已停住抓着之后)挪过这么多才算拖
const PULLING = 0.4;                    // 空手挪开时已经往怀里收了这么几成(见 pluck.js):人是在摘它,不是拖
export const CLOCK_HOLD_S = 0.35;       // 空手捏住太阳 / 月亮停这么久 = 抓住
const HOLD_SLOP_COS = Math.cos(2.5 * Math.PI / 180);   // 停的时候手可以抖这么多
const LOST_FRAMES = 10;                 // 手 / 手柄连着这么多帧跟不到:作废
const REASSERT = 12;                    // 隔这么多帧按预览再投一次(星历新到一段、别处动了时刻都可能盖掉它)

const cosDeg = (d)=>Math.cos(d * Math.PI / 180);
const seconds = ()=>performance.now() / 1000;
export const clockKind = (t)=>(t && t.key === 'b:Sun' ? 'sun' : (t && t.key === 'b:Moon' ? 'moon' : null));
const nameOf = (kind)=>(kind === 'sun' ? L('太阳', 'Sun') : L('月亮', 'Moon'));

//   rig = 见 skyRig.js(geo 天空几何与时钟、skyDir 射线指着天上哪里、say、svc)
export function createClockDrag(rig){
	let cur = null;
	// 按下那一刻的天(f0)里,手指着的方向在哪个角度:太阳看赤经(往西 = 往后),月亮看黄经
	const angleOf = (cd, ray)=>{
		const h = rig.skyDir(ray, cd.far);
		const a = h ? rig.geo.angles(h, cd.f0) : null;
		if(!a){ return NaN; }
		return cd.kind === 'sun' ? -a.ra : (Number.isFinite(a.lon) ? a.lon : NaN);
	};
	const text = (cd)=>`${nameOf(cd.kind)} ${shiftText(cd.kind, cd.amount, L)}${cd.label ? ` → ${cd.label}` : ''}`;
	const hoursOf = (cd, amount)=>(cd.kind === 'sun' ? amount : amount * 24);
	const claim = (cd, used)=>{ const g = rig.svc.gestures; if(g && cd.src){ g.claim(cd.src, used); } };

	// commit = 松手落定;否则作废、画面回到原来的时刻
	const end = (commit)=>{
		const cd = cur;
		cur = null;
		if(!cd || !cd.live){ return; }
		rig.sky.timeHeld = false;
		if(commit && cd.amount && rig.geo.clock.commit(hoursOf(cd, cd.amount))){
			rig.sound('select');
			rig.say(text(cd), 2.5);
			rig.refresh();
			return;
		}
		rig.geo.clock.cancel();
	};

	const step = (cd, ray)=>{
		const { gestures, pluck } = rig.svc;
		if(!cd.live && pluck && pluck.held(cd.i)){ cur = null; return; }                      // 已经摘到手上了
		if(!cd.live && rig.sky.timeHeld){ cur = null; return; }                               // 按着还没拖,另一只手先拖起了信息卡上的高度曲线:时刻归它管
		if(!cd.grabbed && gestures && cd.src && gestures.zooming(cd.src)){ cur = null; return; }   // 先成了两手缩放
		if(!ray || !ray.direction){
			cd.lost += 1;
			if(cd.lost > LOST_FRAMES){ end(false); }
			return;
		}
		cd.lost = 0;
		const total = cd.drag.move(angleOf(cd, ray)).total;
		// 门槛按射线在房间里转过的角度算(不按赤经:天极附近赤经变得飞快;不按天上的方向:摇杆转身不算手挪了)
		const d = norm(ray.direction);
		const moved = dot(d, cd.d0);
		if(!cd.grabbed){
			if(moved < HOLD_SLOP_COS){ cur = null; return; }   // 没停住就挪开了:是在摘星 / 点选,不抓
			if(seconds() - cd.t0 >= CLOCK_HOLD_S){
				cd.grabbed = true;
				cd.d0 = d;
				claim(cd);                                       // 抓住了:这只手不再参加缩放(松手前没拖就仍是点选)
				cd.drag.reset(angleOf(cd, ray));
				rig.sound('tick');
				rig.say(cd.kind === 'sun' ? L('抓住太阳了 · 沿天空拖:改时刻', 'Holding the Sun · drag along the sky to change the time')
					: L('抓住月亮了 · 沿天空拖:改日期', 'Holding the Moon · drag along the sky to change the date'), 2);
			}
			return;
		}
		if(!cd.live && moved < cd.startCos){
			// 往怀里拽着摘,射线也会跟着挪:收得多就让给摘星,不然太阳、月亮永远拽不过来
			if(cd.hand && pluck && pluck.pull && pluck.pull(cd.i) >= PULLING){ cur = null; return; }
			cd.live = true;
			cd.used = true;                                      // 这一按成了拖动:松手不当点选(哪怕拖动中途被作废)
			if(pluck){ pluck.forget(cd.i); }
			claim(cd, true);
			rig.svc.unlock();
			cd.base = rig.geo.clock.begin();
			rig.sky.timeHeld = true;
			cd.amount = null;
			rig.sound('pinch');
		}
		if(!cd.live || !cd.base){ return; }
		const amount = cd.kind === 'sun' ? sunHours(total) : moonDays(total);
		cd.reassert -= 1;
		if(amount === cd.amount && cd.reassert > 0){ return; }
		cd.reassert = REASSERT;
		const label = rig.geo.clock.preview(cd.base, hoursOf(cd, amount));
		if(amount === cd.amount){ return; }
		if(cd.amount !== null && (cd.kind === 'moon' || Math.floor(amount) !== Math.floor(cd.amount))){
			rig.sound('tick');                                   // 每过一个整点 / 一天轻响一下
		}
		cd.amount = amount;
		cd.label = label;
		rig.say(text(cd), 2.5, true);
	};

	return {
		get active(){ return !!cur; },
		get live(){ return !!(cur && cur.live); },
		// 天空里按下。手柄:按住就抓着。空手:捏住太阳 / 月亮先不动停一下(CLOCK_HOLD_S)才抓住 ——
		// 不停就照旧是摘星(往怀里拉)/ 两手缩放 / 点选:往怀里拉时射线也会挪,不先停一下就分不清是摘还是拖
		down(press){
			const kind = clockKind(press.obj);
			if(!kind || !rig.geo || cur || !press.ray || press.late || press.lens || rig.sky.timeHeld){ return null; }      // 另一只手正捏着信息卡上的高度曲线
			const f0 = rig.geo.frame();
			if(!f0){ return null; }
			const hand = !!press.hand;
			const cd = { i: press.i, src: press.src, kind, f0, d0: norm(press.ray.direction), t0: seconds(), grabbed: !hand, hand,
				startCos: cosDeg(hand ? CLOCK_START_HAND_DEG : CLOCK_START_DEG), drag: createAngleDrag({ startDeg: Infinity }),
				base: null, amount: 0, live: false, used: false, label: '', reassert: 0, lost: 0 };
			cd.far = !!rig.ball() && rig.behind(rig.sky.seen({ kind: 'body', id: cd.kind === 'sun' ? 'Sun' : 'Moon' }), press.ray);
			cd.drag.reset(angleOf(cd, press.ray));
			cur = cd;
			return {
				click: true,                                         // 点一下照旧是看详情
				get live(){ return cd.live; },
				move: (ray)=>{ if(cur === cd){ step(cd, ray); } },
				up: (cancelled)=>{ if(cur === cd){ end(!cancelled); } return cd.used; },
			};
		},
		// 系统菜单盖上来、退出沉浸:回到原来的时刻
		cancel: ()=>end(false),
		read: ()=>(cur ? { kind: cur.kind, grabbed: cur.grabbed, live: cur.live, amount: cur.amount } : null),
	};
}
