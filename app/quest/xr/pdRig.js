// 主限法天球沉浸时的那一套:名牌 / 背景星 / 路径弧(pdLabels.js)、「正在播哪一条」的说明牌、播放与面板(pdInspect.js)接到 threeXR 的 target 上。
// 说明牌:桌面版把这一行大字写在画布上方的网页里,头显看不见网页,这里画成一块牌:
//   捧在面前 = 停在球顶上;站在球心 = 跟着视线待在上方(人转一点不动,转开了才慢慢跟过去),压到正在走的点或它要去的地方就换个高低,叠着信息卡就横着让开。
//   播着、停在此刻时一直在,播完再留几秒;盯着它看不收。在时间带上拖着找时,当场写手底下那一条。
// 三种看法与地平扶正在 pdLevel.js。
import * as THREE from 'three';
import { uiFont } from './uiFont';
import { getLang } from '../questI18n';
import { toDisplayScript } from '../../utils/scriptMode';
import { fitText } from './xrPanel';
import { CARD_M } from './holo';
import { shadowMethods } from './xrSupport';
import { createPdStage } from './pdLabels';
import { createPdPages, pdStatus, pdStoryLines } from './pdInspect';
import { PD_VIEWS, createPdLevel } from './pdLevel';

const RAD = Math.PI / 180;
const CARD_W = 1440;
const CARD_H = 248;
const RATIO = CARD_H / CARD_W;
const FONT = uiFont('"Inter", "SF Pro Text", "PingFang SC", "Noto Sans SC", "Noto Sans CJK SC", -apple-system');
const INSIDE_DEG = 34;        // 说明牌横着占多少度:大字约 1.3°、小字约 0.85°
const ORB_DEG = 30;
const DIST = 1.6;             // 站在球心时放多远(米)
const SLOTS = [17, 26, -17];  // 相对视线的高低(度):上方、再高一点、下方
const OVER_PANEL = -3;        // 面板开着时说明牌最低到这里(度):低头看面板也不压在面板上沿
const HOLD = 9;               // 播完 / 换一条后留几秒
const FADE = 0.22;
const DRAG_GAP = 0.08;        // 拖着找时换字最多这么勤(秒):一次重画加上传要一两毫秒
const wrap = (a)=>Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v, a, b)=>Math.max(a, Math.min(b, v));
const dirOf = (yaw, pitch)=>({ x: Math.sin(yaw) * Math.cos(pitch), y: Math.sin(pitch), z: -Math.cos(yaw) * Math.cos(pitch) });
const polar = (v)=>({ yaw: Math.atan2(v.x, -v.z), pitch: Math.atan2(v.y, Math.hypot(v.x, v.z)), far: Math.hypot(v.x, v.y, v.z) });

// 说明牌这一帧该在哪(纯计算):st 由调用方留着。返回 { pos, w(米), jump(换了高低:调用方先淡出再淡入) }
//   avoid = [世界坐标](正在走的点、它要去的地方);panel = 面板开着(下方那一档让给它);
//   card = 开着的信息卡 { pos, w, h }(米):它画在说明牌前头,叠上就把牌横着挪到卡片另一边
export function storySpot(st, { inside, head, gaze, ball, avoid = [], card = null, panel = false, dt = 0 }){
	if(!inside){
		const to = polar({ x: ball.x - head.x, y: ball.y - head.y, z: ball.z - head.z });
		const half = Math.asin(Math.min(1, ball.r / Math.max(ball.r, to.far)));
		const pitch = Math.min(30 * RAD, to.pitch + half * 1.08 + 3.4 * RAD);
		const d = dirOf(to.yaw, pitch);
		const far = clamp(to.far, 0.5, DIST);
		st.yaw = undefined;
		return { pos: { x: head.x + d.x * far, y: head.y + d.y * far, z: head.z + d.z * far }, w: 2 * far * Math.tan(ORB_DEG / 2 * RAD), jump: false };
	}
	const g = polar(gaze);
	const spot = (slot)=>clamp(g.pitch + SLOTS[slot] * RAD, (panel ? OVER_PANEL : -50) * RAD, 70 * RAD);
	const c = card ? polar({ x: card.pos.x - head.x, y: card.pos.y - head.y, z: card.pos.z - head.z }) : null;
	if(st.yaw === undefined){ st.side = 0; }
	// 牌心在 (yaw, pitch) 时要横着挪多少才不叠着卡片(0 = 本来就错得开);挪到哪边记在 st.side,错开以前不换边 —— 看着卡片时头总在晃,每帧重判会来回横扫
	const clear = (yaw, pitch)=>{
		if(!c || Math.abs(c.pitch - pitch) > Math.atan(card.h / 2 / c.far) + (INSIDE_DEG * RATIO / 2 + (st.side ? 8 : 1)) * RAD){ return 0; }
		const rel = wrap(c.yaw - yaw) * Math.cos(pitch), need = Math.atan(card.w / 2 / c.far) + (INSIDE_DEG / 2 + 2) * RAD;
		return Math.abs(rel) >= need ? 0 : (rel + (st.side || (rel < 0 ? 1 : -1)) * need) / Math.cos(pitch);
	};
	const shift = clear(g.yaw, spot(st.slot || 0));
	st.side = shift ? st.side || Math.sign(shift) : 0;
	const yawAt = (pitch)=>wrap(g.yaw + clear(g.yaw, pitch));
	const covers = (slot)=>{
		const p0 = slot === st.slot && st.pitch !== undefined ? st.pitch : spot(slot);
		const y0 = slot === st.slot && st.yaw !== undefined ? st.yaw : yawAt(p0);
		return avoid.some((p)=>{
			const a = polar({ x: p.x - head.x, y: p.y - head.y, z: p.z - head.z });
			return Math.abs(wrap(a.yaw - y0)) * Math.cos(a.pitch) < (INSIDE_DEG / 2 + 3) * RAD && Math.abs(a.pitch - p0) < (INSIDE_DEG * RATIO / 2 + 3) * RAD;
		});
	};
	let jump = false;
	if(st.yaw === undefined){
		st.slot = SLOTS.findIndex((_, i)=>(i !== 2 || !panel) && !covers(i));
		if(st.slot < 0){ st.slot = 0; }
		st.pitch = spot(st.slot); st.yaw = yawAt(st.pitch); st.blocked = 0; st.follow = false;
	}
	st.blocked = covers(st.slot) || (st.slot === 2 && panel) ? st.blocked + dt : 0;
	if(st.blocked > 0.4){
		const next = SLOTS.findIndex((_, i)=>i !== st.slot && (i !== 2 || !panel) && !covers(i));
		if(next >= 0){ st.slot = next; st.pitch = spot(next); st.yaw = yawAt(st.pitch); jump = true; }
		st.blocked = 0;
	}
	const dp = spot(st.slot) - st.pitch;
	const dy = wrap(yawAt(spot(st.slot)) - st.yaw);
	// 横着偏出 15° 才跟;竖着只在视线离牌更远时跟 —— 抬头去看它的时候不许它往上躲
	const rel = (st.pitch - g.pitch) / RAD;
	const away = rel > Math.max(0, SLOTS[st.slot]) + 10 || rel < Math.min(0, SLOTS[st.slot]) - 6 || (panel && st.pitch < (OVER_PANEL - 0.5) * RAD);
	if(away || clear(st.yaw, st.pitch) !== 0 || Math.abs(dy) * Math.cos(st.pitch) > 15 * RAD){ st.follow = true; }
	if(Math.hypot(dy * Math.cos(st.pitch), dp) < RAD){ st.follow = false; }
	if(st.follow){
		const k = 1 - Math.exp(-dt / 0.28);
		st.yaw = wrap(st.yaw + dy * k);
		st.pitch += dp * k;
	}
	const d = dirOf(st.yaw, st.pitch);
	return { pos: { x: head.x + d.x * DIST, y: head.y + d.y * DIST, z: head.z + d.z * DIST }, w: 2 * DIST * Math.tan(INSIDE_DEG / 2 * RAD), jump };
}

const roundRect = (g, x, y, w, h, r)=>{ g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
// 三行字(后两行可以没有)排在牌上;太长先缩字号,再截
export function drawStory(g, t){
	g.clearRect(0, 0, CARD_W, CARD_H);
	const lines = [[t.main, 600, 54, 40, t.converse ? '#8fd6d2' : '#f2cd7c'], [t.sub, 500, 36, 30, '#efe4d2'], [t.more, 500, 33, 28, '#c9d6e4']].filter((x)=>x[0]);
	const gap = [0, 62, 50];
	const tall = 54 + lines.slice(1).reduce((a, _, i)=>a + gap[i + 1], 0);
	const h = Math.min(CARD_H - 4, tall + 66);
	const y0 = (CARD_H - h) / 2;
	roundRect(g, 3, y0, CARD_W - 6, h, 34);
	g.fillStyle = 'rgba(18, 16, 13, 0.92)';
	g.fill();
	g.lineWidth = 3;
	g.strokeStyle = t.converse ? 'rgba(111, 196, 192, 0.5)' : 'rgba(216, 171, 82, 0.5)';
	g.stroke();
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	let y = y0 + 26 + 27;
	lines.forEach(([text, weight, big, small, color], i)=>{
		y += gap[i];
		let size = big;
		const s = toDisplayScript(text);
		do{ g.font = `${weight} ${size}px ${FONT}`; size -= 2; }while(size >= small && g.measureText(s).width > CARD_W - 90);
		g.fillStyle = color;
		g.fillText(fitText(g, s, CARD_W - 90), CARD_W / 2, y);
	});
	return { bar: 1 - (y0 + h - 17) / CARD_H };   // 进度细条的高度(贴图坐标,原点在下)
}

const VERT = `
varying vec2 v_uv;
void main(){ v_uv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `
uniform sampler2D u_map;
uniform float u_op;
uniform float u_f;
uniform float u_bar;
uniform float u_on;
uniform vec3 u_col;
varying vec2 v_uv;
void main(){
	vec4 t = texture2D(u_map, v_uv);
	float x = (v_uv.x - 0.06) / 0.88;
	float line = u_on * (1.0 - smoothstep(0.009, 0.017, abs(v_uv.y - u_bar))) * step(0.0, x) * step(x, 1.0);
	t.rgb = mix(t.rgb, mix(vec3(0.07), u_col, step(x, u_f)), line);
	gl_FragColor = vec4(t.rgb, t.a * u_op);
	#include <colorspace_fragment>
}`;

export function createPdStory(inst, player, overlay, { clock = ()=>performance.now() / 1000, anisotropy = 1 } = {}){
	const canvas = document.createElement('canvas');
	canvas.width = CARD_W;
	canvas.height = CARD_H;
	const g = canvas.getContext && canvas.getContext('2d');
	if(!g || !overlay){ return null; }
	const map = new THREE.CanvasTexture(canvas);
	map.colorSpace = THREE.SRGBColorSpace;
	map.anisotropy = anisotropy;
	const gold = new THREE.Color('#ffd700'), teal = new THREE.Color('#00e0e0');
	const u = { u_map: { value: map }, u_op: { value: 0 }, u_f: { value: 0 }, u_bar: { value: 0 }, u_on: { value: 0 }, u_col: { value: gold } };
	const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, RATIO), new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthTest: false, depthWrite: false }));
	mesh.renderOrder = 9980;      // 面板、信息卡、射线都画在它上面
	mesh.frustumCulled = false;
	mesh.visible = false;
	mesh.raycast = ()=>{};
	overlay.add(mesh);
	const spot = {};
	let key = '';
	let text = null;
	let until = 0;
	let was = { idx: -1, going: false, info: null };
	let busyFor = 0;
	let said = '';
	let op = 0;
	let hop = false;
	let painted = -1;
	const seen = new THREE.Vector3();
	const place = [];
	// 信息卡那块板(核心挂在同一组里;认它的大小)
	let board = null;
	const cardNow = ()=>{
		if(!board){ board = overlay.children.find((m)=>{ const q = m.geometry && m.geometry.parameters; return !!q && q.width === CARD_M.width && q.height === CARD_M.height; }) || null; }
		return board && board.visible ? { pos: board.position, w: CARD_M.width * board.scale.x, h: CARD_M.height * board.scale.y } : null;
	};

	// 此刻该写什么;null = 收起
	const wanted = (now, dt)=>{
		const st = inst.state || {};
		const going = !!st.playing;
		const eyed = player.preview, lit = eyed >= 0 ? inst.shownRows()[eyed] : null;
		if(lit){ until = now + HOLD; return { id: `p:${eyed}`, row: lit, info: null, drag: true }; }
		if(st.selIdx !== was.idx || going !== was.going || st.trueInfo !== was.info){ until = now + HOLD; was = { idx: st.selIdx, going, info: st.trueInfo }; }
		const status = pdStatus(inst);
		const busy = !!status && status.kind === 'busy';
		busyFor = busy ? busyFor + dt : 0;
		if(busy && busyFor > 0.4){ said = ''; return { id: `s:${status.text}`, status }; }
		// 出错、没有推运:说一会儿就收(面板里一直写着,也能重试)
		if(!busy && (status ? status.kind : '') !== said){ said = status ? status.kind : ''; until = now + HOLD; }
		if(status && !busy && now < until){ return { id: `s:${status.text}`, status }; }
		if(!(st.selIdx >= 0) || !(going || now < until)){ return null; }
		const row = inst.shownRows()[st.selIdx];
		return row ? { id: `r:${st.selIdx}:${row.arc}:${row.date}:${player.held ? 1 : 0}:${st.trueInfo && !player.playing ? st.trueInfo.days : ''}`, row, info: player.playing ? null : st.trueInfo } : null;
	};
	const paint = (w)=>{
		text = w.status ? { main: w.status.text, sub: '', more: '', converse: false } : pdStoryLines(w.row, inst.getBirthMs(), { info: w.info, held: player.held && !w.drag });
		const at = drawStory(g, text);
		u.u_bar.value = at.bar;
		u.u_on.value = w.status || w.drag ? 0 : 1;
		u.u_col.value = text.converse ? teal : gold;
		map.needsUpdate = true;
	};
	// 正在走的点、它要去的地方、这条推运自己的几张名牌:说明牌让开
	const keep = (o)=>{
		if(!o || !o.parent || !o.isSprite){ return; }
		seen.copy(o.position).applyMatrix4(o.parent.matrixWorld);
		place.push({ x: seen.x, y: seen.y, z: seen.z });
	};
	const avoid = ()=>{
		place.length = 0;
		const e = inst.engine;
		const sel = e && e._selection;
		if(!sel){ return place; }
		const en = e.pointMeshMap && sel.row ? e.pointMeshMap.get(sel.row.sig) : null;
		keep(en && en.dot);
		(e.dirGroup ? e.dirGroup.children : []).forEach(keep);
		(e.selGroup ? e.selGroup.children : []).forEach(keep);
		return place;
	};
	return {
		mesh,
		get text(){ return op > 0.02 || mesh.visible ? text : null; },
		get opacity(){ return op; },
		step({ dt, head, gaze, inside, ball, panel = false }){
			const now = clock();
			const w = wanted(now, dt);
			const nk = w ? `${getLang()}|${w.id}` : '';
			// 换话:正显示着就当场换字(同一处换一行字不晃眼)
			if(w && nk !== key && !(w.drag && now - painted < DRAG_GAP)){ paint(w); key = nk; painted = now; }
			if(!w && op <= 0){ mesh.visible = false; spot.yaw = undefined; return; }
			const at = storySpot(spot, { inside, head, gaze, ball, avoid: avoid(), card: cardNow(), panel, dt });
			if(at.jump){ hop = true; op = 0; }
			const goal = w && !hop ? 1 : 0;
			hop = false;
			op = goal > op ? Math.min(1, op + dt / FADE) : Math.max(0, op - dt / FADE);
			mesh.visible = op > 0.004;
			u.u_op.value = op;
			u.u_f.value = inst.engine && inst.engine.poseFraction ? inst.engine.poseFraction() : 0;
			mesh.position.set(at.pos.x, at.pos.y, at.pos.z);
			mesh.scale.setScalar(at.w);
			mesh.lookAt(head.x, head.y, head.z);
			// 盯着它看:不收
			const l = Math.hypot(at.pos.x - head.x, at.pos.y - head.y, at.pos.z - head.z) || 1;
			if(w && ((at.pos.x - head.x) * gaze.x + (at.pos.y - head.y) * gaze.y + (at.pos.z - head.z) * gaze.z) / l > Math.cos(9 * RAD)){ until = Math.max(until, now + 2); }
		},
		dispose(){
			if(mesh.parent){ mesh.parent.remove(mesh); }
			mesh.geometry.dispose();
			mesh.material.dispose();
			map.dispose();
		},
	};
}

// 交给 threeXR 的那几样。begin / 返回的收尾由 target.suspend 调(进出沉浸各一次);其余是它的可选接口
export function createPdRig(inst, player, { onEnd } = {}){
	const engine = inst.engine;
	const pages = createPdPages(inst, player);
	let svc = null;
	let stage = null;
	let story = null;
	let level = null;
	let undo = null;         // 把天球放回平面那样子(只做一次)
	const quiet = (fn)=>{ try{ return fn(); }catch(e){ return null; } };
	const wake = ()=>{ if(svc && svc.refreshPanel){ svc.refreshPanel(); } };
	return {
		begin(){
			// 天球自己的窗口循环停画;播放时宿主逐帧重建的那条尾迹不要(路径弧自己带亮尾巴)
			const back = shadowMethods(engine, { render: ()=>{}, _trailAppend: ()=>{} });
			player.settle();
			level = quiet(()=>createPdLevel(engine));
			stage = quiet(()=>createPdStage(engine, { renderer: engine.renderer }));
			undo = ()=>{
				undo = null;
				if(stage){ quiet(()=>stage.dispose()); stage = null; }
				if(story){ quiet(()=>story.dispose()); story = null; }
				if(level){ quiet(()=>level.dispose()); level = null; }
				pages.dispose();
				player.leave();
				quiet(()=>engine.setHoverPoint(null));
				back();
				svc = null;
			};
			return ()=>{ if(undo){ undo(); if(onEnd){ onEnd(); } } };
		},
		// 换走了留着不拆(见 keep.js)。停得住:数据到齐、没出错、没有刚改还没存回来的设置(不然晚到的数据会在别的模块底下重建一场)
		canRest(){ const s = inst.state || {}; return !!undo && !!engine.res && !engine.disposed && !inst.pendingRes && !s.loading && !s.err && !s.pdDraft; },
		// 放回刚打开时的样子:停播、没选中、回到本命姿态。不走「复位」:那是半秒的补间,停着的时候没有帧给它
		rest(){
			inst.playSeq += 1;
			engine._playToken += 1;
			engine._tweenActive = false;
			engine._setBeaconEmphasis(false);
			// 清选中会顺手报一声「真实位置没有了」,平面那一页就整个重画一遍(几十毫秒,正黑着):先捂住,有变的下面一并交代
			const tell = engine.onTrueMotionInfo;
			engine.onTrueMotionInfo = null;
			try{ engine.clearSelection(); }finally{ engine.onTrueMotionInfo = tell; }
			const calm = { playing: false, selIdx: -1, hoverIdx: -1, dragAge: null, trueInfo: null }, st = inst.state;
			if(Object.keys(calm).some((k)=>st[k] !== calm[k])){ inst.setState(calm); }
			undo();
		},
		hooks: {
			views: PD_VIEWS,
			onView(id){ if(level){ level.say(id); } },
			onStart(services){
				svc = services;
				if(level){ level.start(services); }
				const caps = engine.renderer && engine.renderer.capabilities;
				story = quiet(()=>createPdStory(inst, player, services && services.overlay, { anisotropy: caps && caps.getMaxAnisotropy ? Math.min(8, caps.getMaxAnisotropy()) : 1 }));
			},
			beforeFrame(){ player.settle(); player.warm(); },
			afterPlace(ctx){
				if(level){ level.step(ctx.view, ctx.gaze); }
				if(stage){ stage.setLens(ctx.lens); }
				if(!story){ return; }
				const e = engine.root.matrixWorld.elements;
				const ball = ctx.ball || { x: e[12], y: e[13], z: e[14], r: engine.radius * Math.hypot(e[0], e[1], e[2]) };
				story.step({ dt: ctx.dt, head: ctx.head, gaze: ctx.gaze, inside: ctx.mode ? ctx.mode === 'inside' : ctx.view === 'inside', ball, panel: !!(svc && svc.panelOpen && svc.panelOpen()) });
			},
			tap(){
				if(!player.toggle()){ return false; }
				if(svc && svc.sounds){ svc.sounds.play('toggle'); }
				wake();
				return true;
			},
			panel: pages,
			hints: { micro: 'play' },
			probe: {
				read: ()=>({ pd: {
					playing: player.playing, held: player.held, speed: player.speed, selected: inst.state.selIdx, preview: player.preview,
					view: level ? level.view : '', zenith: level ? level.zenith() : null,
					turned: engine.poseFraction ? engine.poseFraction() : 0, story: story ? story.text : null, labels: stage ? stage.stats : null,
				} }),
				pdLabel: (pid)=>{ const en = engine.pointMeshMap && engine.pointMeshMap.get(pid); return en && stage && stage.labels ? stage.labels.sizeOf(en.dot) : null; },
			},
		},
	};
}
