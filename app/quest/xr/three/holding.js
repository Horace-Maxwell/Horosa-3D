// 把星星摘下来(判定见 pluck.js):小球 / 复制品从星的位置飞到手上,松手也留着,放回时飞回去。
import { createPluck, createBallFlight } from '../pluck';
import { add, scale, sub } from '../vecMath';
import { heldFigures } from './heldFigures';
import { compileAhead } from '../sky/compileAhead';

const CLAIM_EVERY = 8;                   // 隔几帧认领一个着色器

//   slotOf(src) → 第几只手;pinchPoint(src) → 这只手捏着的那一点;busy(src) / onUi(src) 见 pluck.frame;
//   onPluck(src, target, at) / onDrop(src) —— 摘下、放回的那一刻;head() = 头位(手上的球朝着它)、renderer(着色器先编好再露面)
export function createHolding({ session, overlay, adapter, ins, fx, slotOf, pinchPoint, busy, onUi, onPluck, onDrop, head = null, renderer = null }){
	const pluck = createPluck({ session });
	const balls = new Map();                 // 输入源 → { target, flight, hand, slot }
	const figures = heldFigures(overlay, renderer);
	const held = { key: null, world: null }; // 信息卡、准星跟着手上的小球走(key = 哪颗,world = 小球此刻的位置)
	const rules = { busy, onUi };
	// 手上那几样的着色器:进场这一刻就交给显卡在后台编(挂在叠画层里藏着,叠画层整个预备时也顺带轮到它们),编好了隔几帧认领一个 ——
	// 头一回认领要与显卡来回问一趟,几样挤在摘下来的那一帧就掉帧
	const early = renderer && renderer.compile && renderer.properties && adapter && adapter.samples ? adapter.samples() : null;
	let ready = early ? compileAhead(renderer, early) : null;
	let claimed = 0, rest = 0;
	const claim = ()=>{
		if(!ready() || (rest += 1) < CLAIM_EVERY){ return; }
		const m = early.children[claimed], p = m ? renderer.properties.get(m.material).currentProgram : null;
		rest = 0; claimed += 1;
		if(!m){ ready = null; return; }
		if(p && p.isReady()){ p.getUniforms(); }
	};
	if(early){ overlay.add(early); ready(); }
	// 天上的真位置(不经过「跟着小球」那层)
	const starAt = (t)=>{
		try{
			return adapter && adapter.position ? adapter.position(t) : null;
		}catch(e){
			return null;
		}
	};
	const stepBall = (b, src, dt)=>{
		const k = b.flight.step(dt);
		const hand = pinchPoint(src);
		if(hand){ b.hand = hand; }
		// 画在手指上头一点(甩出去、放回照旧看手本身)。头一帧还没有模样 = 0:那时它还在天上
		const up = figures.lift(b.slot);
		b.at = b.hand ? { x: b.hand.x, y: b.hand.y + up, z: b.hand.z } : null;
		const star = starAt(b.target);
		const from = star || b.at;
		const to = b.at || star;
		const done = b.flight.phase === 'done' || !from;
		const pos = done ? null : add(from, scale(sub(to, from), k));
		const shaped = adapter && adapter.figure ? figures.show(b.slot, b.target.key, ()=>adapter.figure(b.target), pos, dt, head ? head() : null, b.flight.phase !== 'in') : false;
		const tint = shaped ? null : figures.tint(b.slot);
		fx.orb(b.slot, shaped ? null : pos, 1, tint && tint.color, tint && tint.mag);
		if(held.key === b.target.key){ held.world = pos; }
		if(!done){
			return;
		}
		balls.delete(src);
		figures.show(b.slot, null, null, null);
		fx.orb(b.slot, null);
		let still = false;      // 另一只手还拿着同一颗
		balls.forEach((o)=>{ if(o.target.key === b.target.key){ still = true; } });
		if(held.key === b.target.key && !still){
			held.key = null;
			held.world = null;
		}
	};
	return {
		pluck,
		held,
		starAt,
		// 这只手拿着的(正飞着的也算)
		of: (src)=>balls.get(src) || null,
		step(xrFrame, space, dt){
			const evs = pluck.frame(xrFrame, space, rules);
			for(let i = 0; i < evs.length; i += 1){
				const e = evs[i];
				const was = balls.get(e.src);
				if(e.type === 'pluck'){
					if(was){ was.flight.back(); }
					const at = pinchPoint(e.src);
					balls.set(e.src, { target: e.target, flight: createBallFlight(), hand: at, slot: Math.max(0, slotOf(e.src)) });
					held.key = e.target.key;
					held.world = null;
					onPluck(e.src, e.target, at);
				}else if(e.type === 'drop' && was){
					was.flight.back();
					onDrop(e.src);
				}
			}
			if(balls.size){ balls.forEach((b, src)=>stepBall(b, src, dt)); }
			if(ready){ claim(); }
			if(ins){ ins.setHeld(!!(ins.selected && pluck.heldBy(ins.selected.key))); }   // 卡片上「放回天上」跟着出 / 收
		},
		// 拿着 key 这颗的手在哪儿、那件多大、是哪只手(信息卡按它摆;小球还在飞时已经按手的位置算,卡片不跟着飞)
		grip(key){
			for(const [src, b] of balls){
				if(b.target.key === key && b.hand && b.flight.phase !== 'out' && b.flight.phase !== 'done'){ return { pos: b.at || b.hand, radius: figures.radius(b.slot), side: src.handedness || null }; }
			}
			return null;
		},
		get any(){ return balls.size > 0; },
		// 测试探针用:手上此刻看得见的那件(复制品 / 小球)
		info: ()=>[...figures.info(), ...fx.orbInfo()],
		// 量显卡用(scripts/quest_bench.mjs,头显搁在桌上没有手):把一颗摆在 pos;target 不给 = 收走
		pretend(target, pos, slot = 0){
			const src = `pretend${slot}`, was = balls.get(src);
			if(target){ balls.set(src, { target, flight: createBallFlight(), hand: pos, slot }); }else if(was){ was.flight.back(); }
		},
		dispose(){
			pluck.dispose();
			figures.dispose();
			balls.clear();
			if(early){ overlay.remove(early); ready = null; }
		},
	};
}
