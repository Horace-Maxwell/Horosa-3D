// 流星雨:在天上真的划起来。点了「天象」里的一场,时刻又在它极大前后一天里、天黑着、辐射点在地平线上,就一颗颗地划。
// 每颗的路线都从辐射点往外(倒着延长都交在辐射点上),快慢与长短按入大气的速度和离辐射点的远近算
// (在约一百公里高处发光,角速度 = 速度 × sin 离辐射点的角度 ÷ 到它的距离)。真实的疏密要半分钟一颗甚至更久,
// 画面里放快,面板上写明放快了几倍。辐射点画一个往外放光的记号、写上名字。
// 全部流星共用一个网格,一次绘制:路上每一处亮多少,由着色器按「流星几时经过这里」算,出生时传一次数据,此后只走钟。
import * as THREE from 'three';
import { fromSpherical } from '../../components/planetarium/sky/vec';
import { PROJECT } from './sky/glsl';
import { KIND, compileAhead, createMarks, createTags } from './skyMarks';

export const METEOR_TAGS = 'meteors';
export const POOL = 8;             // 同时最多几颗
const SEGS = 20;                   // 一颗分几段画(头亮尾淡)
const DAYS = 1;                    // 离极大多远还划
const SUN_DARK = -6;               // 太阳低过这么多才划
const BURN_KM = 100;               // 发光的高度
const MIN_ALT = 6;                 // 整段都要高出地平线这么多
const TAIL_S = 0.60;               // 尾巴拖这么多秒的路
const TRAIN_S = 1.3;               // 又快又亮的留一道余迹,这么多秒才散尽
const RADIANT_PX = 34;             // 辐射点的记号半径(格)
const ORDER = -884;                // 星点之后、星体之前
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

// 一颗 = 一条带子(沿着路分 SEGS 段,头里另有一团光)。position = (沿路 0–1 或 2 = 头上那团光, 左右 ±1, 前后 ±1)
const VERT = `precision highp float;
layout(location=0) in vec3 position;
layout(location=1) in vec3 a_from;     // 辐射点(地平方向)
layout(location=2) in vec3 a_way;      // 往哪边走(与它垂直)
layout(location=3) in vec4 a_go;       // 起、止(弧度)、每秒几弧度、出生的时刻
layout(location=4) in vec3 a_look;     // 用几秒、多亮、余迹多浓
uniform float u_now;
uniform vec2 u_res;
uniform float u_dpr;
out vec4 v_state;
out vec2 v_q;
out float v_head;
${PROJECT}
vec3 on(float a){ return a_from * cos(a) + a_way * sin(a); }
void main(){
	float age = u_now - a_go.w, head = min(a_go.y, a_go.x + a_go.z * max(age, 0.0));
	float keep = ${TRAIN_S.toFixed(2)} * step(0.01, a_look.z) + ${TAIL_S.toFixed(2)};
	float tail = clamp(a_go.x + a_go.z * (age - keep), a_go.x, head);
	bool ball = position.x > 1.5;
	float a = ball ? head : mix(tail, head, position.x);
	vec4 p = projectSeen(on(a)), n = projectSeen(on(a - 0.004));
	if(a_look.x <= 0.0 || age < 0.0 || age > a_look.x + keep || p.z < 0.0 || n.z < 0.0){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
	vec2 along = normalize((p.xy - n.xy) * u_res + vec2(1e-6, 0.0)), side = vec2(-along.y, along.x);
	float passed = (a - a_go.x) / a_go.z, since = age - passed, life = clamp(passed / a_look.x, 0.0, 1.0);
	// 亮度沿路先升后降,末了一闪:发光的高度在中段偏后最旺
	float burn = smoothstep(0.0, 0.35, life) * (1.0 - 0.55 * smoothstep(0.86, 1.0, life)) + 0.35 * exp(-pow((life - 0.82) * 14.0, 2.0));
	v_state = vec4(max(since, 0.0), burn * a_look.y, a_look.z * a_look.y, a_go.z);
	v_head = ball ? 1.0 : 0.0;
	v_q = position.yz;
	float dead = age > a_look.x ? 0.0 : 1.0;
	float wide = (ball ? (8.0 + 16.0 * a_look.y) * dead : 2.6 + 4.2 * a_look.y + 5.0 * min(max(since, 0.0), 1.0)) * u_dpr;
	vec2 at = p.xy * u_res * 0.5 + side * position.y * wide + (ball ? along * position.z * wide : vec2(0.0));
	gl_Position = ball && dead < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(at / (u_res * 0.5), g_depth, 1.0);
}`;
// 头是青白的,刚过去的一截偏绿(高空的氧),再往后是暖色的余温。余迹淡淡一道,慢慢散开
const FRAG = `precision highp float;
in vec4 v_state;
in vec2 v_q;
in float v_head;
uniform float u_dpr;
out vec4 o;
void main(){
	float since = v_state.x;
	vec3 c;
	float a;
	if(v_head > 0.5){
		float r = length(v_q);
		float g = clamp(1.0 - r, 0.0, 1.0);
		a = (exp(-r * r * 30.0) * 1.4 + g * g * g * 0.62) * v_state.y;
		c = mix(vec3(0.72, 0.95, 1.0), vec3(1.0), exp(-r * r * 16.0));
	}else{
		float across = abs(v_q.x), soft = 1.0 - across;
		float core = exp(-across * across * 14.0), hot = exp(-since * 9.0), warm = exp(-since * 4.2) * (1.0 - smoothstep(0.35, 0.58, since));
		float train = v_state.z * 0.26 * exp(-since * 2.6) * smoothstep(0.02, 0.2, since);
		a = (core * (hot * 1.25 + warm * 0.55) + soft * soft * (hot * 0.45 + warm * 0.12)) * v_state.y + soft * soft * train;
		c = mix(mix(vec3(1.0, 0.62, 0.36), vec3(0.62, 1.0, 0.84), clamp(hot * 2.2, 0.0, 1.0)), vec3(1.0), hot * hot);
		c = mix(c, vec3(0.66, 0.92, 0.84), clamp(train / max(a, 1e-3), 0.0, 1.0));
	}
	a = clamp(a, 0.0, 1.0);
	if(a < 0.002){ discard; }
	o = vec4(c * a, 0.0);
}`;
const PUT = { a_from: 3, a_way: 3, a_go: 4, a_look: 3 };

//   sky = 天空(合同 B);label(ev) → 辐射点旁写的字;每帧由宿主叫一次 tick(秒)
export function createMeteors(sky, { label = ()=>'', rnd = Math.random } = {}){
	let ev = null;
	let mark = null;        // 辐射点的记号
	let marked = false;
	const name = createTags(sky, METEOR_TAGS);
	let mesh = null;
	let ready = null;       // 着色器编好了没有(见 skyMarks)
	let spent = false;      // 八个位子里有没有留着划过的
	let live = [];
	let wait = 0;
	let made = 0;
	let still = false;
	let now = 0;            // 自己的钟:系统菜单盖着时停住;天上空了就归零(显卡只有单精度,走久了会一格一格地跳)
	let beat = 0;           // 辐射点记号的钟

	const build = ()=>{
		const { stage } = sky;
		const pos = [];
		const idx = [];
		for(let i = 0; i <= SEGS; i += 1){ pos.push(i / SEGS, -1, 0, i / SEGS, 1, 0); }
		for(let i = 0; i < SEGS; i += 1){ const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
		const o = pos.length / 3;
		pos.push(2, -1, -1, 2, 1, -1, 2, -1, 1, 2, 1, 1);
		idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
		const geo = new THREE.InstancedBufferGeometry();
		geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
		Object.keys(PUT).forEach((k)=>geo.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(POOL * PUT[k]), PUT[k]).setUsage(THREE.DynamicDrawUsage)));
		geo.setIndex(idx);
		geo.instanceCount = POOL;
		const mat = stage.glaze(VERT, FRAG, { ...stage.view, u_enu: { value: new THREE.Matrix3() }, u_proj: { value: new THREE.Vector4(1, 1, 0, 0) }, u_now: { value: 0 } });
		mesh = stage.mesh(geo, mat, ORDER);
		mesh.name = 'quest-meteors';
		ready = compileAhead(stage.renderer, mesh);
		mesh.visible = false;
	};
	// 出生时把这一颗交给显卡;slot = 八个位子里空着的那个
	const launch = (m)=>{
		if(!mesh){ build(); }
		const { a_from, a_way, a_go, a_look } = mesh.geometry.attributes;
		const used = new Set(live.map((x)=>x.slot));
		m.slot = Array.from({ length: POOL }, (_, i)=>i).find((i)=>!used.has(i));
		m.born = now;
		m.train = ev.speed >= 50 && m.bright > 0.6 ? 1 : (m.bright > 0.85 ? 0.6 : 0);
		const enu = (p)=>[p.x, -p.z, p.y];
		a_from.setXYZ(m.slot, ...enu(m.R));
		a_way.setXYZ(m.slot, ...enu(m.U));
		a_go.setXYZW(m.slot, m.from, m.to, m.rate, now);
		a_look.setXYZ(m.slot, m.life, m.bright, m.train);
		[a_from, a_way, a_go, a_look].forEach((a)=>{ a.needsUpdate = true; });
		live.push(m);
		spent = true;
		made += 1;
	};
	const unmark = ()=>{
		if(!marked){ return; }
		marked = false;
		mark.visible = false;
		name.clear();
	};
	const setMark = ()=>{
		if(!mark){ mark = createMarks(sky, { order: ORDER - 1 }); }
		const dir = fromSpherical(ev.ra, ev.decl);
		mark.reset();
		mark.add(dir, { color: [0.75, 0.95, 1], alpha: 0.85, size: RADIANT_PX, kind: KIND.radiant });
		mark.commit();
		mark.visible = true;
		name.set([{ id: 'radiant', dir, text: label(ev), size: 14, color: [214, 244, 255], pr: 1, dy: RADIANT_PX + 10, keep: true }]);
		marked = true;
	};
	const rest = ()=>{
		// 钟要归零:八个位子里还记着旧的出生时刻,不清掉的话,钟再走到那一刻旧流星会原样重划一遍
		if(spent){ spent = false; const { a_look } = mesh.geometry.attributes; a_look.array.fill(0); a_look.needsUpdate = true; }
		live = [];
		now = 0;
		if(mesh){ mesh.visible = false; }
	};
	// 辐射点此刻在哪(场景里没转过的那副坐标:x 东、y 上、z 南);不该划 = null
	const sight = ()=>{
		const scn = sky.scn;
		if(!ev || !scn || Math.abs(scn.jd - ev.jd) > DAYS || (sky.deep && sky.deep.active)){ return null; }      // 走进星空时地面和天都收起了
		const sun = scn.bodies.Sun;
		if(sun && sun.seen[2] > Math.sin(SUN_DARK * RAD)){ return null; }
		const h = sky.seenOfJ2000(fromSpherical(ev.ra, ev.decl));
		return h[2] > 0.02 ? { x: h[0], y: h[2], z: -h[1] } : null;
	};
	const clear = ()=>{
		ev = null;
		unmark();
		rest();
	};
	return {
		hold: (on)=>{ still = !!on; },
		get event(){ return ev; },
		show(next){
			if(ev && next && ev.shower === next.shower && Math.abs(ev.jd - next.jd) < DAYS){ ev = next; if(marked){ setMark(); } return; }
			clear();
			if(!next){ return; }
			ev = next;
			wait = 0.8;
		},
		clear,
		tick(real = 0){
			if(!ev || !sky.scn){ return; }
			const near = Math.abs(sky.scn.jd - ev.jd) <= DAYS && !(sky.deep && sky.deep.active);
			if(!near){ unmark(); }else if(!marked){ setMark(); }
			const dt = still ? 0 : Math.min(0.1, Math.max(0, real));
			now += dt;
			beat = (beat + dt) % 200;
			if(marked){ mark.clock(beat); name.tick(dt); }
			const here = sight();
			live.forEach((m)=>{ m.age += dt; });
			live = live.filter((m)=>m.age < m.life + TAIL_S + (m.train ? TRAIN_S : 0));
			wait -= dt;
			if(here && wait <= 0){
				// 一小时几颗随辐射点的高低变
				const m = live.length < POOL ? makeMeteor(here, ev.speed, rnd) : null;
				if(m){ launch(m); }
				wait = -Math.log(1 - Math.min(0.98, rnd())) * meteorGap(ev.zhr * here.y);
			}
			if(!live.length){ rest(); return; }
			mesh.material.uniforms.u_now.value = now;
			mesh.visible = ready();
		},
		// 换了语言、简繁:名字按新写法重给
		repaint(){ if(marked){ setMark(); } },
		// 此刻一小时约几颗、放快几倍(不在划 = null)
		rate(){
			const here = sight();
			const n = here ? Math.round(ev.zhr * here.y) : 0;
			return n > 0 ? { perHour: n, times: speedUp(n) } : null;
		},
		// 模拟头显核对用:划过几颗;正在划的每一颗,按交给显卡的数把头尾连成大圆,离辐射点多远(度,该近于 0)
		check: ()=>({ shower: ev ? ev.shower : null, made, live: live.length, on: !!(mesh && mesh.visible), marked,
			off: live.reduce((worst, m)=>{
				if(m.age < 0.1 || !sky.scn || !ev){ return worst; }
				const { a_from, a_way, a_go } = mesh.geometry.attributes;
				const i = m.slot;
				const at = (t)=>{ const c = Math.cos(t); const s = Math.sin(t); return { x: a_from.getX(i) * c + a_way.getX(i) * s, y: a_from.getY(i) * c + a_way.getY(i) * s, z: a_from.getZ(i) * c + a_way.getZ(i) * s }; };
				const head = Math.min(a_go.getY(i), a_go.getX(i) + a_go.getZ(i) * m.age);
				const h = sky.seenOfJ2000(fromSpherical(ev.ra, ev.decl));
				return Math.max(worst, Math.abs(Math.asin(dot(unit(cross(at(a_go.getX(i)), at(head))), { x: h[0], y: h[1], z: h[2] }))) / RAD);
			}, 0) }),
		dispose(){
			clear();
			if(mark){ mark.dispose(); mark = null; }
			if(mesh){ mesh.geometry.dispose(); mesh.material.dispose(); if(mesh.parent){ mesh.parent.remove(mesh); } mesh = null; spent = false; }
		},
	};
}
