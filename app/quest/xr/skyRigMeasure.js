// 量两处之间的角度:捏一处、再捏另一处(或按住从一处拖到另一处),天上连一道弧,写着相距多少。
// 弧与数字由天空那边按引擎的 measure 画({ a, b, hover } 都是 J2000 单位向量,与平面画面同一份),这里只管点在哪。
import { dms } from '../../components/planetarium/sky/text';
import { angleBetween, R2D } from '../../components/planetarium/sky/vec';
import { L } from '../questI18n';
import { planetariumName } from './skyTargets';
import { dot, norm } from './vecMath';

const DRAG_DEG = 3;            // 按住以后手转过这么多才算拖:松手处就是第二点。按手算,不按点中的那颗离射线多远算(吸住的星可以偏开几度)
const FOLLOW_DEG = 0.15;       // 第二点没定时弧线跟着手走:挪过这么多、隔这么久才改一次(改一次要重写一回数字)
const FOLLOW_S = 0.06;
const EMPTY = Object.freeze({ a: null, b: null, hover: null });

export function createMeasure(rig){
	let on = false;
	let press = null;            // 正按着的那一下
	let who = null;              // 上次按的那只手:没按着时弧线跟着它
	let since = 0;
	let side = false;            // 从外面看:第一点在球的另一面,弧线的另一头也跟在那一面
	const cur = ()=>rig.sky.engine.measure || EMPTY;
	const put = (m)=>{ rig.sky.engine.measure = m; };
	// 射线指着天上哪里(J2000);指着地面、没碰到球 = null。指着一样东西就取它的正中
	const spot = (ray, obj, far = false)=>{
		const { sky } = rig;
		const t = rig.host(obj);
		const dir = t ? sky.engine.dirOf(t) : null;
		if(dir){ return { dir, name: nameOf(t) }; }
		const h = ray ? sky.rayEnu(ray, far) : null;
		return h && !sky.hidden(h) ? { dir: sky.j2000OfSeen(h), name: '' } : null;
	};
	const nameOf = (t)=>(t.kind === 'point' ? '' : planetariumName(t, rig.sky.catalog));      // 空处没有名字
	const deg = (a, b)=>angleBetween(a, b) * R2D;
	// 放大镜开着:手不指星,量的是镜心
	const aimOf = (p, ray)=>(p.lens ? rig.lensRay() : ray);
	const swung = (a, b)=>Math.acos(Math.max(-1, Math.min(1, dot(norm(a.direction), norm(b.direction))))) * 180 / Math.PI;
	const pickAt = (p, ray)=>rig.pick(ray, !!p.lens);      // 与指着、点开同一套挑法:认得出那颗亮的,不落到旁边没名字的暗星上
	const follow = (dir)=>{
		const m = cur();
		if(!m.a || m.b || !dir){ return; }
		if(since < FOLLOW_S || (m.hover && deg(m.hover, dir) < FOLLOW_DEG)){ return; }
		since = 0;
		put({ ...m, hover: dir });
	};
	const finish = (to)=>{
		const m = cur();
		put({ ...m, b: to.dir, bName: to.name, hover: null });
		const gap = dms(deg(m.a, to.dir));
		rig.sound('select');
		const ends = m.aName && to.name ? L(`${m.aName} — ${to.name}:`, `${m.aName} to ${to.name}: `) : '';
		rig.say(L(`${ends}相距 ${gap}`, `${ends}${gap} apart`), 8);
	};
	return {
		get on(){ return on; },
		set(v){
			on = !!v;
			press = null;
			put(on ? { ...EMPTY } : null);
			rig.sound('toggle');
			rig.say(on ? L('点两个地方,量它们之间的角度', 'Pick two points to measure the angle between them') : null, 6);
		},
		down(p){
			if(!on || p.late || !p.ray || rig.deepActive()){ return null; }
			const ray = aimOf(p, p.ray);
			const at = spot(ray, p.obj);
			if(!at){ return null; }
			const m = cur();
			const first = !m.a || !!m.b;
			const far = !!p.obj && rig.behind(rig.sky.seenOfJ2000(at.dir), ray);
			if(first){ side = far; put({ a: at.dir, aName: at.name, b: null, hover: null }); }
			rig.sound('tick');
			const g = rig.svc.gestures;
			if(g && p.src){ g.claim(p.src, true); }
			const mine = { first, from: at, start: ray, ray, moved: false };
			press = mine;
			who = p.i;
			return {
				claim: true,
				move(r){
					if(!r || press !== mine){ return; }
					mine.ray = aimOf(p, r);
					mine.moved = swung(mine.start, mine.ray) > DRAG_DEG;
					const h = mine.moved ? spot(mine.ray, null, far) : null;
					if(h){ follow(h.dir); }
				},
				up(cancelled){
					if(press !== mine){ return true; }
					press = null;
					if(cancelled){
						if(first){ put({ ...EMPTY }); }
						return true;
					}
					// 松手时指着一样东西就取它;挪开不多仍算按下时那一处
					const end = mine.moved ? spot(mine.ray, pickAt(p, mine.ray), far) : mine.from;
					if(first && !mine.moved){ rig.say(L('再点第二个地方', 'Now pick the second point'), 6); return true; }
					if(end){ finish(end); }
					return true;
				},
			};
		},
		step(dt){
			since += dt;
			const m = cur();
			if(!on || press || !m.a || m.b){ return; }
			const ray = rig.lensOn() ? rig.lensRay() : rig.rayOf(who);
			const h = ray ? spot(ray, null, side) : null;
			if(h){ follow(h.dir); }
		},
		drop(){ if(on){ on = false; press = null; put(null); } },
		read: ()=>(on ? { a: !!cur().a, b: !!cur().b, deg: cur().a && (cur().b || cur().hover) ? deg(cur().a, cur().b || cur().hover) : null } : null),
	};
}
