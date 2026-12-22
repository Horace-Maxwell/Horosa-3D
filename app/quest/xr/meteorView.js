// 流星雨:在天上真的划起来。点了「天象」里的一场,时刻又在它极大前后一天里、天黑着、辐射点在地平线上,就一颗颗地划。
// 每颗的路线都从辐射点往外(倒着延长都交在辐射点上),快慢与长短按入大气的速度和离辐射点的远近算
// (在约一百公里高处发光,角速度 = 速度 × sin 离辐射点的角度 ÷ 到它的距离)。真实的疏密要半分钟一颗甚至更久,
// 画面里放快,面板上写明放快了几倍。辐射点画一个小圈、写上名字。
// 全部流星共用一个网格,一次绘制;没有流星在划时整个关掉。
import { openLayer, eraseLayer, layerGone } from './skyLayer';

export const METEOR_GROUP = 'quest-meteor-layer';
export const POOL = 8;             // 同时最多几颗
const SEGS = 14;                   // 一颗分几段画(头亮尾淡)
const DAYS = 1;                    // 离极大多远还划
const SUN_DARK = -6;               // 太阳低过这么多才划
const BURN_KM = 100;               // 发光的高度
const MIN_ALT = 6;                 // 整段都要高出地平线这么多
const TAIL_S = 0.28;               // 尾巴拖这么多秒的路
const RING_DEG = 1;
const RAD = Math.PI / 180;

// 平均几秒一颗:多的(一小时 150 颗)三秒左右,少的(一小时 5 颗)十来秒
export const meteorGap = (perHour)=>Math.max(2.5, Math.min(12, 3 * Math.sqrt(120 / Math.max(1, perHour))));
// 比真的快几倍
export const speedUp = (perHour)=>Math.max(1, Math.round(3600 / Math.max(1, perHour) / meteorGap(perHour)));

const dot = (a, b)=>a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b)=>({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const mix = (a, ka, b, kb)=>({ x: a.x * ka + b.x * kb, y: a.y * ka + b.y * kb, z: a.z * ka + b.z * kb });
const unit = (a)=>{ const l = Math.hypot(a.x, a.y, a.z) || 1; return { x: a.x / l, y: a.y / l, z: a.z / l }; };

// 一颗流星:从辐射点 R(单位向量,y 向上)往 U 那边走,θ 从 from 到 to(弧度),用 life 秒。放不进天空 = null
export function makeMeteor(R, speed, rnd = Math.random){
	for(let n = 0; n < 12; n += 1){
		const side = Math.abs(R.y) > 0.95 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 1, z: 0 };
		const e1 = unit(cross(side, R));
		const e2 = cross(R, e1);
		const phi = rnd() * 2 * Math.PI;
		const U = mix(e1, Math.cos(phi), e2, Math.sin(phi));
		const from = (8 + 47 * Math.sqrt(rnd())) * RAD;
		const at = mix(R, Math.cos(from), U, Math.sin(from));
		if(at.y < Math.sin(MIN_ALT * RAD)){ continue; }
		const rate = speed * Math.sin(from) / (BURN_KM / Math.max(0.15, at.y));   // 弧度 / 秒
		const life = 0.35 + 0.65 * rnd();
		const to = from + rate * life;
		const end = mix(R, Math.cos(to), U, Math.sin(to));
		if(end.y < Math.sin(MIN_ALT * RAD)){ continue; }
		return { R, U, from, to, rate, life, bright: 0.35 + 0.65 * rnd() ** 2, age: 0 };
	}
	return null;
}

//   inst = 天文馆组件;sky = planetariumSky(inst);label(ev) → 辐射点旁写的字
export function createMeteors(B, inst, sky, { label = ()=>'', rnd = Math.random } = {}){
	const R = ()=>(inst && !inst._isUnmounted ? inst.renderer : null);
	const first = R();
	const scene = first && first.scene;
	let ev = null;
	let layer = null;       // 辐射点的小圈与名牌
	let mesh = null;
	let mat = null;
	let pos = null;
	let col = null;
	let live = [];
	let wait = 0;
	let made = 0;

	const build = ()=>{
		const verts = POOL * (SEGS + 1) * 2;
		pos = new Float32Array(verts * 3);
		col = new Float32Array(verts * 4);
		const idx = [];
		for(let k = 0; k < POOL; k += 1){
			const o = k * (SEGS + 1) * 2;
			for(let i = 0; i < SEGS; i += 1){ const a = o + i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
		}
		mesh = new B.Mesh('quest-meteors', scene);
		const vd = new B.VertexData();
		vd.positions = pos;
		vd.colors = col;
		vd.indices = idx;
		vd.applyToMesh(mesh, true);
		mat = new B.StandardMaterial('quest-meteors', scene);
		mat.disableLighting = true;
		mat.emissiveColor = new B.Color3(1, 1, 1);
		mat.diffuseColor = new B.Color3(0, 0, 0);
		mat.specularColor = new B.Color3(0, 0, 0);
		mat.backFaceCulling = false;
		mat.disableDepthWrite = true;
		mat.alphaMode = B.Constants.ALPHA_ADD;
		mesh.material = mat;
		mesh.hasVertexAlpha = true;
		mesh.isPickable = false;
		mesh.alwaysSelectAsActiveMesh = true;
		mesh.renderingGroupId = 1;
		mesh.metadata = { questMeteors: true };
		mesh.setEnabled(false);
	};
	const paint = ()=>{
		col.fill(0);
		const rad = sky.bodyRadius;
		live.forEach((m, k)=>{
			const o = k * (SEGS + 1) * 2;
			const head = Math.min(m.to, m.from + m.rate * m.age);
			const tail = Math.min(head, Math.max(m.from, m.from + m.rate * (m.age - TAIL_S)));
			const t = m.age / m.life;
			const glow = m.bright * Math.min(1, t * 5) * (t > 0.8 ? Math.max(0, (1.25 - t) / 0.45) : 1);
			for(let i = 0; i <= SEGS; i += 1){
				const s = i / SEGS;                     // 0 = 尾,1 = 头
				const a = tail + (head - tail) * s;
				const p = mix(m.R, Math.cos(a), m.U, Math.sin(a));
				const across = unit(cross(p, mix(m.R, -Math.sin(a), m.U, Math.cos(a))));
				const w = rad * (0.03 + 0.12 * s * m.bright) * RAD * (i === SEGS ? 0.35 : 1);
				for(let e = 0; e < 2; e += 1){
					const v = (o + i * 2 + e) * 3;
					const q = e ? w : -w;
					pos[v] = p.x * rad + across.x * q;
					pos[v + 1] = p.y * rad + across.y * q;
					pos[v + 2] = p.z * rad + across.z * q;
					const c = (o + i * 2 + e) * 4;
					col[c] = 0.8 + 0.2 * s; col[c + 1] = 0.95; col[c + 2] = 1; col[c + 3] = glow * s * s;
				}
			}
		});
		mesh.updateVerticesData(B.VertexBuffer.PositionKind, pos);
		mesh.updateVerticesData(B.VertexBuffer.ColorKind, col);
	};
	const mark = (r, f)=>{
		eraseLayer(layer);
		layer = openLayer(r, METEOR_GROUP);
		const eq = (ra, decl)=>({ ra, decl, epoch: 'J2000' });
		const at = (s, rad)=>{ const p = sky.project(s, f, rad); return new B.Vector3(p.x, p.y, p.z); };
		const ring = [];
		for(let i = 0; i <= 32; i += 1){
			const a = i / 32 * 2 * Math.PI;
			ring.push(eq(ev.ra + RING_DEG * Math.cos(a) / Math.max(0.05, Math.cos(ev.decl * RAD)), ev.decl + RING_DEG * Math.sin(a)));
		}
		const line = B.MeshBuilder.CreateLines('quest-radiant', { points: ring.map((s)=>at(s, sky.bodyRadius)), updatable: true }, r.scene);
		line.color = new B.Color3(0.75, 0.95, 1);
		line.alpha = 0.8;
		line.parent = layer.group;
		line.isPickable = false;
		line.metadata = { questMeteors: true };
		r.registerProjectableLine(line, ring, sky.bodyRadius);
		const mine = ev;
		const spot = eq(ev.ra, Math.max(-89.9, ev.decl - 2.6));
		const name = r.createTextPlane(()=>label(mine), 28, '#d6f4ff', 'rgba(0,0,0,0)');
		name.position = at(spot, sky.bodyRadius);
		name.parent = layer.group;
		name.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
		name.metadata = { labelKind: 'starName', questMeteors: true };
		r.registerProjectableMesh(name, spot, sky.bodyRadius);
	};
	const rest = ()=>{
		live = [];
		if(mesh && mesh.isEnabled()){ mesh.setEnabled(false); }
	};
	// 此刻划不划:{ R(辐射点方向)};不划 = null
	const sight = (r, f)=>{
		if(Math.abs(f.jd - ev.jd) > DAYS || r._questDeep){ return null; }      // 走进星空时地面和天都收起了
		const p = sky.project({ ra: ev.ra, decl: ev.decl, epoch: 'J2000' }, f);
		const sun = r.bodyMeshes ? r.bodyMeshes.Sun : null;
		const s = sun ? sun.getAbsolutePosition() : null;
		if(!p || (s && s.y / (s.length() || 1) > Math.sin(SUN_DARK * RAD))){ return null; }
		const u = unit(p);
		return u.y > 0.02 ? u : null;
	};
	const tick = ()=>{
		if(!ev){ return; }
		const r = R();
		const f = r && r.scene === scene ? sky.frame() : null;
		if(!f){ return; }
		if(Math.abs(f.jd - ev.jd) > DAYS){
			if(layer){ eraseLayer(layer); layer = null; }
		}else if(layerGone(layer, r)){
			mark(r, f);
		}
		const dt = Math.min(0.1, Math.max(0, scene.getEngine().getDeltaTime() / 1000));
		const here = sight(r, f);
		live.forEach((m)=>{ m.age += dt; });
		live = live.filter((m)=>m.age < m.life + TAIL_S);
		wait -= dt;
		if(here && wait <= 0){
			// 一小时几颗随辐射点的高低变
			const m = live.length < POOL ? makeMeteor(here, ev.speed, rnd) : null;
			if(m){ live.push(m); made += 1; }
			wait = -Math.log(1 - Math.min(0.98, rnd())) * meteorGap(ev.zhr * here.y);
		}
		if(!live.length){
			rest();
			return;
		}
		if(!mesh){ build(); }
		paint();
		mesh.setEnabled(true);
	};
	const obs = scene && scene.onBeforeRenderObservable ? scene.onBeforeRenderObservable.add(tick) : null;
	const clear = ()=>{
		ev = null;
		eraseLayer(layer);
		layer = null;
		rest();
	};
	return {
		get event(){ return ev; },
		show(next){
			if(ev && next && ev.shower === next.shower && Math.abs(ev.jd - next.jd) < DAYS){ ev = next; return; }
			clear();
			if(!next || !obs){ return; }
			ev = next;
			wait = 0.8;
		},
		clear,
		// 此刻一小时约几颗、放快几倍(不在划 = null)
		rate(){
			const r = R();
			const f = ev && r && r.scene === scene ? sky.frame() : null;
			const here = f ? sight(r, f) : null;
			const n = here ? Math.round(ev.zhr * here.y) : 0;
			return n > 0 ? { perHour: n, times: speedUp(n) } : null;
		},
		// 模拟头显核对用:划过几颗;正在划的每一颗,按网格上画着的头尾两处连成大圆,离辐射点多远(度,该近于 0)
		check: ()=>({ shower: ev ? ev.shower : null, made, live: live.length, on: !!(mesh && mesh.isEnabled()), marked: !!layer,
			off: live.reduce((worst, m, k)=>{
				const f = ev ? sky.frame() : null;
				const p = f ? sky.project({ ra: ev.ra, decl: ev.decl, epoch: 'J2000' }, f) : null;
				const end = (i)=>{ const v = (k * (SEGS + 1) + i) * 6; return unit({ x: pos[v] + pos[v + 3], y: pos[v + 1] + pos[v + 4], z: pos[v + 2] + pos[v + 5] }); };
				if(!p || !pos || m.age < 0.1){ return worst; }
				return Math.max(worst, Math.abs(Math.asin(dot(unit(cross(end(0), end(SEGS))), unit(p)))) / RAD);
			}, 0) }),
		dispose(){
			clear();
			if(obs){ scene.onBeforeRenderObservable.remove(obs); }
			if(mesh){ try{ mesh.dispose(); mat.dispose(); }catch(e){ /* 已随场景释放 */ } }
			mesh = null;
		},
	};
}
