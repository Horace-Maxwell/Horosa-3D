// 3D 星盘「简洁」画法捧在面前(从外面看):名牌按眼睛此刻看到的样子互相让开。
// 站在球心时只按方向排一遍就够(见 plainTags);从外面看,球的前后两面叠在一处,转一转球、挪一挪头谁压着谁就变了,得跟着眼睛重排。
//   · 行星名牌让开四轴的字,也互相让开;前后两头的轴字撞上时,远的那块让(桌面版两块都不动,会叠)
//   · 盖在名牌底下的星座符号、宫号、度数退淡(同桌面版 fadeCovered)
//   · 恒星名等停下来再挑:转着的时候一会儿有一会儿没有,晃眼
// 看着变了三分之一度以上才重排,最密一秒十来遍;排出来的是「该去哪」,名牌一点点滑过去,不跳。名牌只在自己那颗星旁边挪,星的位置不动。
import * as THREE from 'three';
import { LOOK_DEG, MOST, TRIM, axesOf, lap, pushApart, stemEnd } from './plainTags';

const RAD = Math.PI / 180, GAP = 0.5;             // 两块之间至少空几度(比站在里面多留一点:没到重排的那一点挪动也算在内)
const TURN = 0.006, ROLL = 0.03, SIZE = 0.01;     // 眼睛挪了(按到球心的远近算)、头歪了、字大小变了多少才重排
const EVERY_S = 0.08, CALM_S = 0.3;               // 最密隔多久排一遍;停多久才重挑恒星名
const TAU = 0.14, FAST = 0.5;                     // 滑过去的快慢:时间常数;一秒最多挪半个弧度
const KEEP = 0.5, STAY = 0.1;                     // 上一回让到哪边,这一回先往那边偏一点;看着只变了这么一点(按远近算)、原来的摆法又还没叠上,就不动:头轻轻晃时不来回换边
const NEAR = 0.3;                                 // 离眼睛不到半径的几倍的字(放得很大、轴正朝着人):糊在眼前,不参与
const AGAIN_S = 4;                                // 一直转着停不下来(「慢慢转」):隔这么久重挑一回恒星名
const CLEAR = 1.1;                                // 离球心不到半径的几倍(换视角的那一下、快走进球里):先不排
const COVERED = 0.14;                             // 被压着的字退到多淡(同桌面版)

const E = new THREE.Vector3(), H = new THREE.Vector3(), C = new THREE.Vector3(), P = new THREE.Vector3(), M = new THREE.Matrix4();

export class PlainHeld{
	constructor(a, stars){ this.a = a; this.stars = stars; this.on = false; this.eye = new THREE.Vector3(); this.pole = new THREE.Vector3(0, 1, 0); this.reset(); }

	reset(){ this.pose = null; this.root = null; this.last = null; this.dirty = true; this.wait = 0; this.calm = 0; this.age = 0; this.picked = false; this.goals = new Map(); this.byId = new Map(); this.dim = new Map(); this.rings = []; }

	/** 换过东西(重画名牌、撤添星体、换盘):下一帧就重排 */
	again(){ this.dirty = true; }

	/** 每帧一次 */
	step(ctx){
		const { a } = this;
		if(!a.group || !a.planetMap){ return; }
		if(a.group.visible === false){ this.dirty = true; return; }      // 换了中心,这一套收着
		if(!this.on){ this.reset(); this.on = true; this.home(); }
		this.wait -= ctx.dt || 0; this.age += ctx.dt || 0;
		if(this.dirty){ a.group.updateWorldMatrix(true, true); }      // 刚建的东西还没有世界矩阵
		this.adopt();
		const now = this.look(ctx);
		if(now){
			const moved = this.dirty || this.differs(now) || Math.abs(this.pose.ring - now.ring) > SIZE * now.ring;
			if(moved && (this.dirty || this.wait <= 0)){
				const redo = this.dirty;
				if(redo || !this.stays(now)){ this.layout(); this.root = now; }
				now.ring = this.ringSize(); this.pose = now; this.dirty = false; this.wait = EVERY_S; this.calm = 0; this.picked = false;
				if(redo || this.age >= AGAIN_S){ this.names(); }
			}else if(!moved && !this.picked){ this.calm += ctx.dt || 0; if(this.calm >= CALM_S){ this.names(); } }
		}
		this.slide(ctx.dt || 0);
	}

	// 眼睛与头顶在这颗球自己的坐标里(球转、人走,都只看这个);太近时没有
	look(ctx){
		const { a } = this, m = a.group.matrixWorld, unit = C.setFromMatrixColumn(m, 0).length();
		this.eye.set(ctx.head.x, ctx.head.y, ctx.head.z);
		if(ctx.headUp){ this.pole.set(ctx.headUp.x, ctx.headUp.y, ctx.headUp.z); }
		if(!(this.pole.lengthSq() > 0.5)){ this.pole.set(0, 1, 0); }
		this.pole.normalize();
		if(!(unit > 0) || C.setFromMatrixPosition(m).distanceTo(this.eye) < CLEAR * unit * (Number(a.radius) || 100)){ return null; }
		M.copy(m).invert();
		let size = 0;
		a.planetMap.forEach((g)=>{ const t = g.userData.tag; if(t && t.badge){ size += t.badge.scale.y; } });
		axesOf(a).forEach((o)=>{ size += o.scale.y + o.center.y; });
		return { group: a.group, ring: this.ringSize(), eye: E.copy(this.eye).applyMatrix4(M).toArray(), up: H.copy(this.pole).transformDirection(M).toArray(), size };
	}

	ringSize(){ return this.rings.reduce((n, o)=>n + o.scale.y, 0); }      // 圈上的字放大过:退淡的要重认

	differs(now, was = this.pose, turn = TURN, roll = ROLL){
		const far = (p, q)=>Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
		return !was || was.group !== now.group || far(was.eye, now.eye) > turn * Math.hypot(...now.eye) || far(was.up, now.up) > roll || Math.abs(was.size - now.size) > SIZE * now.size;
	}

	// 名牌重画、轴字重建:新的一块接着旧的那块所在的地方,不先弹回原处
	adopt(){
		const put = (o, id, grp)=>{ const old = this.byId.get(id); if(this.goals.has(o) || !old || old === o || !this.goals.has(old)){ return; } const g = this.goals.get(old); this.goals.delete(old); this.goals.set(o, g); this.byId.set(id, o); o.position.copy(old.position); if(grp){ this.stem(grp); } };
		if(!this.root || this.root.group !== this.a.group){ return; }
		this.a.planetMap.forEach((g, id)=>{ const t = g.userData.tag; if(t && t.badge){ if(!t.home){ t.home = t.badge.position.clone(); } put(t.badge, id, g); } });
		axesOf(this.a).forEach((o, i)=>{ if(!o.userData.questHome){ o.userData.questHome = o.position.clone(); } put(o, `axis:${i}`); });
	}

	/** 离上回排的时候没差多少,那时定的地方现在看也还一处不叠:照旧,只把退淡的字重认一遍 */
	stays(now){
		if(this.differs(now, this.root, STAY, STAY)){ return false; }
		const list = this.tags((o)=>(this.goals.has(o) ? this.goals.get(o).at : o.position));
		if(list.length !== this.last.length){ return false; }
		if(list.some((p, i)=>list.slice(i + 1).some((q)=>this.touch(p, q)))){ return false; }
		this.last = list; this.fade(list);
		return true;
	}

	/** 一块字从眼睛看:v 方向、r 多远(世界)、w / h 半边几度。at = 它的世界位置;字已经放大过的,大小照它此刻的算 */
	box(sprite, at, unit, more){
		const v = at.clone().sub(this.eye), r = v.length();
		v.normalize();
		return { v, r, w: sprite.scale.x * unit / r / RAD / 2 * TRIM, h: sprite.scale.y * unit / r / RAD / 2 * TRIM, sprite, ...more };
	}

	unit(){ return C.setFromMatrixColumn(this.a.group.matrixWorld, 0).length(); }

	/** 眼前的行星名牌与四轴的字。spot(字, 它原来该在的地方) = 照哪一处算,没给 = 此刻画着的地方 */
	tags(spot = (o)=>o.position){
		const { a } = this, unit = this.unit(), list = [], add = (t)=>(t.r > NEAR * unit * (Number(a.radius) || 100) ? list : this.near).push(t);
		this.near = [];
		Array.from(a.planetMap).filter(([, g])=>g.visible !== false && g.userData.tag && g.userData.tag.badge).sort(([p], [q])=>(p < q ? -1 : 1)).forEach(([id, g])=>{
			const t = g.userData.tag;
			if(!t.home){ t.home = t.badge.position.clone(); }
			add(this.box(t.badge, P.copy(spot(t.badge, t.home)).applyMatrix4(g.matrixWorld), unit, { id, parent: g, home0: t.home }));
		});
		axesOf(a).forEach((o, i)=>{
			if(!o.userData.questHome){ o.userData.questHome = o.position.clone(); }
			add(this.box(o, P.copy(spot(o, o.userData.questHome)).applyMatrix4(o.parent.matrixWorld), unit, { id: `axis:${i}`, axis: true, parent: o.parent, home0: o.userData.questHome }));
		});
		return list;
	}

	/** 排一遍:定下每块该去哪、哪些字该退淡 */
	layout(){
		const { a } = this;
		const list = this.tags((o, home)=>home), axes = list.filter((t)=>t.axis).sort((p, q)=>p.r - q.r), how = { pole: this.pole, gap: GAP }, was = this.goals, from = new Map(), fresh = !this.root || this.root.group !== a.group;
		list.forEach((t)=>{
			t.home = t.v.clone();
			const g = was.get(t.sprite);
			if(g){ t.v.addScaledVector(P.copy(g.at).applyMatrix4(t.parent.matrixWorld).sub(this.eye).normalize().sub(t.home), KEEP).normalize(); }
			from.set(t, t.v.clone());
		});
		// 四轴的字先自己分开:最近的那块不动。分好以后都不动,行星名牌去让它们
		axes.forEach((t, i)=>{ t.fixed = !i; }); pushApart(axes, how);
		// 没碰着谁、原处也空着:回原处
		const back = (t, all)=>{ if(t.v.equals(from.get(t)) && !t.v.equals(t.home)){ const v = t.v.clone(); t.v.copy(t.home); if(all.some((q)=>q !== t && this.touch(t, q, GAP))){ t.v.copy(v); } } };
		axes.forEach((t)=>back(t, axes)); axes.forEach((t)=>{ t.fixed = true; });
		pushApart(list, { ...how, rise: true });
		this.goals = new Map(); this.byId = new Map();
		list.forEach((t)=>{
			if(!t.axis){ back(t, list); }
			const at = t.v.equals(t.home) ? t.home0.clone() : t.parent.worldToLocal(t.v.clone().multiplyScalar(t.r).add(this.eye));
			if(fresh){ t.sprite.position.copy(at); if(!t.axis){ this.stem(t.parent); } }      // 刚捧起来、整盘重建过:直接放好。后来添的从原处滑过去
			this.goals.set(t.sprite, { at, grp: t.axis ? null : t.parent }); this.byId.set(t.id, t.sprite);
		});
		this.near.forEach((t)=>{ this.goals.set(t.sprite, { at: t.home0.clone(), grp: t.axis ? null : t.parent }); this.byId.set(t.id, t.sprite); });      // 糊在眼前的:回原处
		this.fade(list);
		this.last = list;
	}

	// 圈上的字被名牌盖住的退淡,让开了再亮回来
	fade(list){
		const { a } = this, unit = this.unit(), seen = new Map(), rings = [];
		[a.wheelGroup, a.houseGroup, a.realGroup, a.horizonGroup].forEach((g)=>{
			if(!g){ return; }
			g.traverse((o)=>{
				if(!o.isSprite || !o.material){ return; }
				const b = this.box(o, P.setFromMatrixPosition(o.matrixWorld), unit);
				rings.push(o); seen.set(o.material, list.some((t)=>this.touch(t, b)) ? COVERED : 1);
			});
		});
		this.dim = seen; this.rings = rings;
	}

	touch(p, q, gap = 0){
		const far = (Math.hypot(p.w + q.w, p.h + q.h) * 1.5 + gap * 2) * RAD;      // 隔得远的不必细算(1.5:头顶脚下那一带按大的一边算)
		if(p.v.dot(q.v) < 1 - far * far / 2){ return false; }
		const o = lap(p, q, gap, this.pole);
		return o.x > 0 && o.y > 0;
	}

	/** 恒星名:照停下来时眼睛看到的样子重挑 */
	names(){
		this.picked = true; this.age = 0;
		if(!this.last || !this.stars.items.some((x)=>x.tag)){ return; }
		const unit = this.unit();
		this.stars.pick(this.last.slice(), (x)=>this.starBox(x, unit), (p, q)=>this.touch(p, q, q.was ? 0 : 0.3));      // 已经写着的,真碰上了才收:在边上的不一会儿有一会儿没有
	}

	// 没写着的星名没有放大过,写出来以后才放大(见 legible3):照放大后的大小占地方
	starBox(x, unit){
		const b = this.box(x.tag, P.copy(x.tag.position).applyMatrix4(x.grp.matrixWorld), unit), deg = x.tall * unit / b.r / RAD, h = (deg < LOOK_DEG ? Math.min(MOST * deg, LOOK_DEG) : deg) / 2 * TRIM;
		b.w *= h / b.h; b.h = h; b.was = x.tag.visible;
		return b;
	}

	// 往该去的地方滑一步
	slide(dt){
		const k = 1 - Math.exp(-dt / TAU), most = FAST * dt * (Number(this.a.radius) || 100);
		this.goals.forEach((g, o)=>{
			const far = o.position.distanceTo(g.at);
			if(far === 0){ return; }
			if(far < 0.02){ o.position.copy(g.at); } else { o.position.lerp(g.at, Math.min(k, most / far)); }
			if(g.grp){ this.stem(g.grp); }
		});
		this.dim.forEach((v, m)=>{ if(m.opacity !== v){ m.opacity = Math.abs(m.opacity - v) < 0.02 ? v : m.opacity + (v - m.opacity) * k; } });
	}

	// 引线跟着名牌。画出来的是加粗的那一条(见 legible3),逐帧直接改它的端点,不必整条重建;还没配上粗线的照旧报一声改过了
	stem(grp){
		const t = grp.userData.tag, pos = t && t.stem && t.stem.geometry && t.stem.geometry.getAttribute('position');
		if(!pos){ return; }
		pos.setXYZ(1, ...stemEnd(t.badge.position));
		const fat = t.stem.children.find((o)=>o.userData.questFat), end = fat && fat.geometry.getAttribute('instanceEnd');
		if(end && end.data){ end.setXYZ(0, pos.getX(1), pos.getY(1), pos.getZ(1)); end.data.needsUpdate = true; } else { pos.needsUpdate = true; }
	}

	/** 都放回原来该在的地方、原来的浓淡 */
	home(){
		const { a } = this;
		if(a.planetMap){ a.planetMap.forEach((g)=>{ const t = g.userData.tag; if(t && t.badge && t.home){ t.badge.position.copy(t.home); this.stem(g); } }); }
		axesOf(a).forEach((o)=>{ if(o.userData.questHome){ o.position.copy(o.userData.questHome); } });
		this.dim.forEach((v, m)=>{ m.opacity = 1; });
	}

	leave(){
		if(!this.on){ return; }
		this.on = false; this.home(); this.reset();
	}

	/** 此刻画着的还叠着哪几对:[名字, 名字, 叠了几度](模拟头显与单测拿它核对) */
	laps(){
		if(!this.a.group || this.a.group.visible === false){ return []; }
		const list = this.tags(), out = [];
		list.forEach((p, i)=>list.slice(i + 1).forEach((q)=>{ if(p.v.dot(q.v) < 0.5){ return; } const o = lap(p, q, 0, this.pole); if(o.x > 0.05 && o.y > 0.05){ out.push([p.id, q.id, +Math.min(o.x, o.y).toFixed(2)]); } }));
		return out;
	}
}
