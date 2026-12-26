// 测试探针:离屏模拟头显(scripts/xr_sim.mjs)在页面加载前放一个 window.__horosaXRProbe = {},沉浸时往里挂几个读数与瞄准用的函数;
// 平时(头显、网页)没有这个对象,什么都不挂、不多算一次。挂上的只读不改,除了 sounds 记一笔放过的音效名。
// 方向一律在会话参考空间里(右手系、米;与模拟头显摆手的坐标同一套)。
import { cardPhoto } from './holo';

export function xrProbe(){
	const p = typeof window !== 'undefined' ? window.__horosaXRProbe : null;
	return p && typeof p === 'object' ? p : null;
}

const unit = (v)=>{
	const l = Math.hypot(v.x, v.y, v.z);
	return l > 0 ? { x: v.x / l, y: v.y / l, z: v.z / l } : null;
};

// engine:引擎名;read() → 状态快照;adapter:模块的「指向与查看」接口(inspector.js);
// toWorldRay(dir) → 从头出发、沿参考空间方向 dir 的世界射线;toRefPos(world) → 世界里这一点在参考空间的位置;head() → 头在参考空间的位置;
// sounds:createSounds 的对象(放音时记一笔);extra:模块另给的读数函数(同样挂在探针上)
export function attachProbe(probe, { engine, read, adapter, toWorldRay, toRefPos, head, sounds, extra = {} }){
	if(!probe){
		return ()=>{};
	}
	const seen = new Map();   // pick 见过的目标(key → 目标):dirOf 按它取位置
	probe.engine = engine;
	probe.read = read;
	Object.assign(probe, extra);
	probe.sounds = probe.sounds || [];
	// 从头沿 dir 看出去,模块会挑中哪一个(与手里的射线同一套 pick;widen 同吸附的倍数)
	probe.pick = (dir, widen = 1)=>{
		const ray = adapter && toWorldRay(dir);
		const t = ray ? adapter.pick(ray, widen) : null;
		if(!t){
			return null;
		}
		seen.set(t.key, t);
		const lb = adapter.label ? adapter.label(t) : null;
		return { key: t.key, title: lb ? lb.title : '', kicker: lb ? lb.kicker || '' : '' };
	};
	// 这个目标此刻在参考空间的位置(星会随播放、转向挪动:用时再取);手离头几十厘米,近处的(3D 星盘)要从手上瞄
	probe.posOf = (key)=>{
		const t = seen.get(key) || (extra.targetOf ? extra.targetOf(key) : null);
		const w = t && adapter && adapter.position ? adapter.position(t) : null;
		return w ? toRefPos(w) : null;
	};
	// 从头看过去它在哪个方向
	probe.dirOf = (key)=>{
		const p = probe.posOf(key);
		const h = head();
		return p ? unit({ x: p.x - h.x, y: p.y - h.y, z: p.z - h.z }) : null;
	};
	probe.head = head;
	// 放过的音效记一笔:play(名字)、note(频率;描星宿的钟音)、strum(频率组, 相位线 key)
	if(sounds && !sounds.probed){
		[['play', (k)=>k], ['note', (f)=>`note:${Math.round(f)}`], ['strum', (fs, key)=>`strum:${key}`]].forEach(([m, tag])=>{
			if(typeof sounds[m] !== 'function'){
				return;
			}
			const fn = sounds[m].bind(sounds);
			sounds[m] = (...a)=>{
				probe.sounds.push(tag(...a));
				return fn(...a);
			};
		});
		sounds.probed = true;
	}
	return ()=>{
		delete probe.read;
		delete probe.pick;
		delete probe.dirOf;
		delete probe.posOf;
		delete probe.head;
		Object.keys(extra).forEach((k)=>{ delete probe[k]; });
		probe.engine = null;
	};
}

// 信息卡的快照:摘在手上没有、有哪些按钮、名单看到第几页、这页各条的正文与日期行
export function cardProbe(ins){
	const lay = ins && ins.layout;
	if(!lay){
		return null;
	}
	const ls = lay.list;
	return {
		key: ins.selected ? ins.selected.key : null,
		held: !!ins.held,
		rows: ins.card && ins.card.rows ? ins.card.rows.map((r)=>`${r[0]}:${r[1]}`) : [],
		title: ins.card ? ins.card.title : '',
		buttons: lay.buttons.map((b)=>b.id),
		overflow: !!lay.overflow,
		photo: ins.card && ins.card.photo ? { ready: !!cardPhoto(ins.card.photo.url), note: ins.card.photo.note || ins.card.photo.credit || '' } : null,
		list: ls ? {
			page: ls.page,
			pages: ls.pages,
			pager: ls.pager ? ls.pager.text : '',
			ids: ls.items.map((b)=>b.id),
			lines: ls.items.map((b)=>(b.lines || []).join(' / ')),
			subs: ls.items.map((b)=>(b.sub && b.sub[0]) || ''),
			active: ls.items.findIndex((b)=>b.on),
			total: ins.card && ins.card.list ? ins.card.list.items.length : 0,
		} : null,
	};
}
