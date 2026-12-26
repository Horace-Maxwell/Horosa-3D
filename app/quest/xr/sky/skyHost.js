// 沉浸里的天空 · 主控。页面那一个 SkyEngine 照旧管时刻、流速、地点、图层、选中、取星历;进沉浸时把它「画」的那一半换成 SkyStage + 名牌层,
// 每个头显帧叫它走一步。退出时原样还回去,平面画面接着刚才那一刻画。
// 方向一律用主仓的地平坐标(x 东、y 北、z 天顶);world = 头显的 local-floor(米,x 右、y 上、-z 前)。
import * as THREE from 'three';
import { SkyView } from '../../../components/planetarium/sky/view';
import { Overlay } from '../../../components/planetarium/sky/overlay';
import { SegmentList } from '../../../components/planetarium/sky/gl';
import { mode } from '../../../components/planetarium/sky/text';
import { apply, applyT, mul, transpose, unit, dot, cross, clamp, wrap180, norm360, fromSpherical, refractVector, unrefractVector, angleBetween, IDENTITY, D2R, R2D } from '../../../components/planetarium/sky/vec';
import { shadowMethods } from '../xrSupport';
import { createPace } from '../pace';
import { warmUp } from '../warmUp';
import { computeScene } from '../../../components/planetarium/sky/scene';
import { PALETTE } from '../../../components/planetarium/sky/lines';
import { SKY_BASE } from '../../../components/planetarium/sky/catalog';
import { LENS_DIST, LENS_R } from '../three/lens';
import { SkyStage, ORDER } from './SkyStage';
import { AGAIN } from './slowLoad';
import { LENS_OPEN } from './lensReach';
import { decodeTier } from './starDecode';
import { NamedStars } from './namedStars';
import { LiveCusps, meets, arc, spin } from './liveCusps';
import { SkyLabels, GROUPS, FAMILY, levelUp } from './SkyLabels';
import { SkyPace, SIDEREAL_DAY } from './skyPace';
import { FarAhead } from './farAhead';
import { Swift } from './swift';
import { EyeView, UNIT } from './EyeView';
import { enuToWorld, worldToEnu, PROJECT } from './glsl';

export const FAR = 100;                    // 天上的东西拿来摆卡片、量方向时,当它在几米外
export { SIDEREAL_DAY };
const CALM = [16, 40];                     // 天每秒转这么多度起,一点点静下来(一小时一秒 = 15 度照旧,三小时一秒 = 42 度全收)
const CALM_NAMES = new Set([1, 2, 3, 4, 6]);      // 转得快时不写的几组名字:恒星、星座与宫、星官、深空、网格数字
const WHOLE = 400;                         // 圈与网格一次铺满整个天球,过这么多天才重建(黄赤交角、宿距的变化不到半角分)
const WHOLE_HELD = 3650;                   // 快放时一秒一年:照上面那样一秒多就要重建一遍,一遍好几毫秒;宽到十年,停下来再补
const YEAR_RATE = 25;                      // 一个月一秒以上:一年的轨迹停下来再取
const LENS_UNITS = 500, LENS_SCALE = 1.63; // 「中」号放大镜当一张多大的画面看(名字的疏密;月面放到 30 倍时够写地名),里头的字放大几倍。镜子大一号,画面跟着大一号
const PICK_DEG = 2.2;
const LETTER = 1.3;                        // 名牌标准字号 13 格 = 1.3 度
const densityOf = (letter)=>3.6 * Math.max(0.8, letter / LETTER);
const norm3 = (v)=>{ const l = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / l, y: v.y / l, z: v.z / l }; };

const RISE_S = 0.6;

export class SkyHost{
	// letter:标准字号的名牌一个字占几度(面板「名牌大小」那一档)
	constructor({ engine, renderer, bridge = null, letter = 1.5 }){
		this.engine = engine;
		this.catalog = engine.catalog;
		this.renderer = renderer;
		this.bridge = bridge;
		this.scene = new THREE.Scene();
		this.stage = new SkyStage(renderer, this.catalog, ()=>{});
		this.root = this.stage.root;
		this.scene.add(this.root);
		this.view = 'ground';
		this.q = new THREE.Quaternion();
		this.qi = new THREE.Quaternion();
		this.head = { x: 0, y: 1.6, z: 0 };
		this.ball = null;
		this.eye = new EyeView().setup({});
		this.lensView = new SkyView();
		this.lensView.resize(LENS_UNITS, LENS_UNITS);
		this.finger = new SkyView();                             // 挑星时临时摆到指着的方向
		this.wide = new EyeView().setup({ span: 62 });           // 网格上的数字写在正前方这么宽一圈的四边
		this.named = new NamedStars(this.catalog, ()=>{ this.stamps[1] = null; this.lensStamps[1] = null; });      // 建好了:星名那一组重写
		this.overlay = this.named.serve(new Overlay(this.catalog));
		this.spare = new Overlay(this.catalog);                  // 量角线、流星雨示意线:随时会变,单独一份
		this.live = new LiveCusps();                             // 十二个宫头:每帧照这一刻算
		this.asked = {};                                         // 要过的数据:没取到的隔多久再要
		this.wantTier = (t)=>this.ask(`tier${t}`, ()=>this.loadTier(t));
		this.wantDeep = ()=>this.catalog.loadDeep();
		this.labels = new SkyLabels(this.stage, this.overlay);
		this.lensLabels = new SkyLabels(this.stage, this.named.serve(new Overlay(this.catalog)), this.labels.sheet, true);
		this.labels.scale = letter / LETTER;
		this.labels.sheet.setDensity(densityOf(letter));
		this.lensLabels.scale = LENS_SCALE;
		this.fade = { stars: 1, lines: 1, labels: 1, ground: 1, air: 1 };
		this.rise = 1;                                           // 从加载画面上那片天接过来时:0 = 只有星与日月行星,其余半秒里长出来(见 ../skyOpen.js)
		this.waiting = null;
		this.user = new Set();                                   // 别的功能要的线与点
		this.lineBatches = [];
		this.loose = [null, null, null, null];
		this.up = new THREE.Vector3(0, 1, 0);
		this.stamps = GROUPS.map(()=>null);
		this.lensStamps = GROUPS.map(()=>null);
		this.turn = 0;
		this.lensTurn = 0;
		this.grids = [];
		this.v = new THREE.Vector3();
		this.boarded = false;
		this.pace = new SkyPace(engine);
		this.swift = new Swift(this);
		this.calm = 0;
		this.window = { width: 1680, height: 1760, pxPerRad: 1400 };
		this.limitLens = 6;
	}

	get scn(){ return this.engine.scene; }

	get limit(){ return this.stage.limit; }

	// ---------- 上船 / 下船 ----------
	board(){
		const e = this.engine;
		if(this.boarded){ return; }
		this.boarded = true;
		if(e.raf){ cancelAnimationFrame(e.raf); e.raf = 0; }
		clearTimeout(e.slow); clearTimeout(e.rest);
		this.flat = { renderer: e.renderer, view: e.view, groundAlpha: e.groundAlpha, daylight: e.daylight };
		e.anim = null; e.zoom = null; e.spin = null; e.follow = false; e.hover = null;
		this.told = 0;
		this.leave = shadowMethods(e, {
			invalidate: ()=>{}, resize: ()=>{}, setQuality: ()=>{}, keepUp: ()=>{}, settle: ()=>{}, viewChanged: ()=>{}, tellStars: ()=>{},
			move: ()=>false, paint: ()=>this.think(), flyTo: ()=>{}, look: ()=>{}, setGlobe: ()=>{}, setMount: ()=>{},
			// 平面页面每收一次就重画一遍界面:沉浸里一秒一次就够它跟上
			tick: (force)=>{ const now = performance.now(); if(force || !(this.playing() || this.pace.held) || now - this.told > 1000){ if(force || e.tickJd !== e.scene.jd){ this.told = now; e.tickAt = now; e.tickJd = e.scene.jd; e.tickObserver = e.scene.observer; if(e.on.onTick){ e.on.onTick(e.jd, e.scene); } } } },
			// 一年的轨迹:快放时不必每隔十来天就重取重建
			wantYear: ()=>{ const y = e.year, now = performance.now(); if(y && this.playing() && (Math.abs(this.pace.rate) >= YEAR_RATE || Math.abs(e.jd - y.mid) < 120 || now - (this.yearAt || 0) < 3000)){ return; } this.yearAt = now; Object.getPrototypeOf(e).wantYear.call(e); },
			// 换时刻、换地方:按住的那片天先放开
			setTime: (jd)=>{ this.pace.release(); Object.getPrototypeOf(e).setTime.call(e, jd); },
			setObserver: (o)=>{ this.pace.release(); Object.getPrototypeOf(e).setObserver.call(e, o); },
			retry: ()=>{ this.far.sorry.clear(); this.far.failed = null; Object.getPrototypeOf(e).retry.call(e); },
			lookUp: ()=>{ if(this.pace.held){ this.heldScene(); return; } const was = e.scene; Object.getPrototypeOf(e).lookUp.call(e); if(e.scene !== was){ this.fresh = true; } },
		});
		// 快放用自己那一套星历格子;平时照旧用主仓的
		const { store } = e, find = store.find.bind(store), ensure = store.ensure.bind(store);
		this.far = new FarAhead(store);
		this.leaveStore = shadowMethods(store, {
			find: (jd)=>{ const near = find(jd), far = this.far.find(jd); return far && (!near || far.step < near.step) ? far : near; },
			ensure: (jd, rate = 0)=>{ if(!this.pace.fast && !this.pace.held){ return ensure(jd, rate); } const p = this.far.ensure(jd, rate); store.failed = this.far.failed; return p; },
		});
		e.renderer = this.stage;
		e.view = this.eye;
		e.awake = true;
		e.last = 0;
		this.asked = {};
		this.words = null;
	}

	land(){
		if(!this.boarded){ return; }
		this.boarded = false;
		const e = this.engine;
		this.pace.release(); this.pace.stepping = 0;
		this.swift.dispose();
		this.leave(); this.leaveStore();
		this.far.dispose();
		e.renderer = this.flat.renderer; e.view = this.flat.view; e.groundAlpha = this.flat.groundAlpha; e.daylight = this.flat.daylight;
		e.sceneOf = null; e.last = 0; e.tickJd = undefined;
		if(e.renderer.asleep){ e.dead = true; e.renderer.wake(); }
		if(e.alive){ if(e.need && e.jd !== null){ e.need(); } e.invalidate(); e.tick(true); }      // 快放用的星历扔了:眼前这一刻的要重新取
	}

	// ---------- 走时刻 ----------
	// 一帧开头:时刻往前走,算好这一刻的天象。now 毫秒,dt 秒(系统菜单盖着时为 0)。快放、一天一步怎么走见 skyPace
	step(now, dt){
		const e = this.engine, ours = this.pace.step(dt);
		this.fast = this.leaping();
		e.last = dt && !ours ? now - dt * 1000 * this.pace.share() : now;
		e.dead = false;                          // 平面画布让出了显存,主仓引擎以为画布坏了
		e.frame(now);
		// 停稳了:把眼前这一格星历备好,按下快放马上能走
		if(this.playing() || this.pace.held){ this.quietAt = now; }
		else if(this.boarded && now - (this.quietAt === undefined ? (this.quietAt = now + 1500) : this.quietAt) > 1500 && e.scene && this.far && !e.store.pending){ this.far.warm(e.jd); }
	}

	// 快放中(星空按住不动,只有日月行星在走):一天一秒以上、一天一步,停下后滑到位的那一小段也算
	leaping(){ return this.pace.held || this.pace.fast; }

	get stepping(){ return this.pace.stepping; }

	// 天每秒转多少度(按住了 = 0)
	spin(){ return this.pace.spin; }

	// 一天一步:时刻一次挪一个恒星日,星空纹丝不动,天一直黑着;日月行星匀着走。dir:1 往后走,-1 倒着走,0 停
	dayStep(dir){
		const d = Math.sign(Number(dir) || 0);
		if(this.stepping === d){ return; }
		this.pace.stepping = d;
		if(d){ this.engine.setRate(0); }
		else if(!this.pace.held && this.engine.need){ this.engine.need(); }      // 刚拨到别的时刻才停的:那时要的是快放那一套星历
		this.engine.tick(true);
	}

	// 日月行星走到哪一刻(没在快放 = 画面上的时刻)
	flowOf(scene){ return scene && scene.flow !== undefined ? scene.flow : scene && scene.jd; }

	// 快放时画的是「按住的星空 + flow 那一刻的日月行星」:恒星时换成按住的那个,时刻写真的那一刻
	heldScene(){
		const e = this.engine, { pace } = this, jd = pace.flow, o = e.observer, c = e.sceneOf, block = e.store.find(jd);
		if(!block || (e.scene && c && c.jd === jd && c.block === block && c.o === o && c.lst === pace.lst && e.scene.jd === e.jd)){ return; }
		const s = e.store.at(jd);
		if(!s){ return; }
		s.gast = norm360(pace.lst - o.lon);
		const scene = computeScene(s, o);
		// 星空按住了,月亮从太阳前头滑过去并不是真的日食
		scene.flow = jd; scene.jd = e.jd; scene.solarEclipse = 0; scene.totality = false;
		e.scene = scene;
		e.sceneOf = { jd, block, o, air: o.refraction !== false, lst: pace.lst };
		this.fresh = true;
		e.wantYear();
	}

	// 平面页面(看不见)多久告诉它一次就够:播放中没有什么要它跟着算的,十秒;宫头要靠它取的,一秒
	quiet(){
		return this.playing() && (!this.engine.layers.houses || this.live.own || this.pace.held);
	}

	playing(){ return !!this.stepping || !!this.engine.rate; }

	// 顶替引擎的 paint:只想清楚该怎么画,真正画在 draw(等头的位置出来)
	think(){
		const e = this.engine, L = e.layers, t0 = performance.now(), sel = e.selected;
		const trails = L.planetTrails && e.year && !e.trails;      // 和日行迹都要算好几毫秒:分在两帧里
		if(trails){ e.buildTrails(); }
		// 日行迹是同一钟点的太阳排成的圈:时刻挪了,整圈绕天极转过去就对(见 sunTurn)。只在停稳以后按新时刻重算一遍,一遍要算一百多天
		if(this.anaJd !== e.scene.jd){ this.anaJd = e.scene.jd; this.anaAt = t0; }
		if(L.analemma && e.year && !trails && (!e.analemma || !e.analemma.frame || (!this.playing() && Math.abs(e.analemma.jd - e.scene.jd) > 1 / 360 && t0 - this.anaAt > 400))){ e.buildAnalemma(); Object.assign(e.analemma, { frame: e.scene.eqToHor, lst: e.scene.lst }); }
		if((L.planetTrails || L.analemma) && e.year && !this.playing() && Math.abs(e.jd - e.year.mid) >= 12){ e.wantYear(); }
		// 选中的在地平线下、人正朝它看:地面变透明;白天被天光盖住:天光隐去
		const seen = e.seenOf(sel), near = !!(seen && angleBetween(seen, this.eye.center()) < 0.7);
		const spun = clamp((this.pace.spin - CALM[0]) / (CALM[1] - CALM[0]), 0, 1);
		this.calm = this.view === 'ground' ? spun * spun * (3 - 2 * spun) : 0;
		const under = !!(near && seen[2] < 0.004 && this.view === 'ground' && !this.calm);      // 天转得快:地面一直是实的,人好有个不动的东西看着
		this.seeThrough = this.ease1(this.seeThrough === undefined ? 1 : this.seeThrough, under ? 0.18 : 1);
		const veil = !!(near && this.view === 'ground' && sel.id !== 'Sun' && e.scene.sunAlt > -18 && (under || e.drowned(sel)));
		this.veil = this.ease1(this.veil === undefined ? 1 : this.veil, veil || !!this.stepping || this.fast || this.stage.room ? 0 : 1);
		e.groundAlpha = this.view === 'ground' ? this.seeThrough * this.fade.ground * this.risen() : 0;
		// 是为了看见选中的那一个才隐去的:哪几样(说给人听,见 skyNotice)。看着房间、快放时本来就不画,不算
		const soil = under && L.ground !== false && !this.stage.room, air = veil && L.atmosphere !== false && !this.stage.room && !this.stepping && !this.fast;
		this.why = soil ? (air ? 'both' : 'ground') : (air ? 'air' : '');
	}

	// 沉浸画面真的出来以后才让:进不去的话平面画布还得接着用
	yieldFlat(){ const r = this.flat && this.flat.renderer; if(this.boarded && r && r.sleep){ r.sleep(); } }

	ease1(v, to){ return Math.abs(v - to) < 0.01 ? to : v + (to - v) * 0.16; }

	// ---------- 摆在哪 ----------
	// pose 见 threeXR:地面 = 只绕竖直轴转,站的那块地钉在 origin;从外面看 = 一颗球
	place(pose){
		this.q.copy(pose.q); this.qi.copy(this.q).invert();
		const h = pose.head;
		this.head.x = h.x; this.head.y = h.y; this.head.z = h.z;
		this.root.quaternion.copy(this.q);
		if(pose.ball){
			this.view = 'outside';
			if(!this.ball){ this.ball = { center: new THREE.Vector3(), radius: 0.6 }; }
			this.ball.center.set(pose.ball.x, pose.ball.y, pose.ball.z); this.ball.radius = pose.ball.r;
			this.root.position.set(0, 0, 0);
		}else{
			this.view = 'ground';
			this.ball = null;
			this.root.position.set(pose.origin.x, 0, pose.origin.z);
		}
		this.stage.ball = this.ball;
		this.stage.eye.set(h.x - this.root.position.x, h.y, h.z - this.root.position.z).applyQuaternion(this.qi);
	}

	risen(){ const r = this.rise; return r * r * (3 - 2 * r); }

	stepRise(dt){ if(this.rise < 1 && !(this.waiting && this.waiting())){ this.rise = Math.min(1, this.rise + Math.min(dt, 0.05) / RISE_S); } }

	// 头的位置出来以后:画这一刻的天,名牌跟上。gaze / headUp 是 world 里的单位方向
	draw({ gaze, headUp, dt, real = dt, now }){
		const e = this.engine, scene = e.scene, { stage, eye } = this;
		if(!scene){ return; }
		if(this.ball){
			const c = this.ball.center, to = { x: this.head.x - c.x, y: this.head.y - c.y, z: this.head.z - c.z }, k = clamp(this.ball.radius / Math.max(Math.hypot(to.x, to.y, to.z), 1e-6), 0.02, 0.96);
			if(!eye.globe || Math.abs(eye.near - k) > k * 0.02){ eye.setup({ ball: k, fov: clamp(32 / Math.asin(k), 26, 110) }); }
			eye.lookAt(this.enuOf(norm3(to)));
		}else{
			if(eye.globe){ eye.setup({}); }
			const g = this.enuOf(gaze);
			if(angleBetween(g, eye.center()) > 0.004){ eye.lookAt(g); }
		}
		this.stepRise(real);      // 系统菜单盖着时 dt 是 0:地面、天光照样长出来
		const up = this.risen();
		stage.rising = this.rise < 1 && this.view === 'ground' && e.layers.ground !== false && !stage.room && !(this.seeThrough < 0.99);
		stage.time = now / 1000 % 3600;
		this.swift.step(scene, this.pace.real, this.pace.held);
		stage.lineGain = up * this.fade.lines * (1 - 0.6 * this.calm); stage.starGain = this.fade.stars; stage.milkyGain = up;
		this.weave(scene);
		stage.draw(scene, null, { layers: e.layers, baseLimit: e.baseLimit - (stage.plain ? 1 : 0) - 1.5 * this.calm, big: e.big, picked: e.selected && e.selected.kind === 'body' ? e.selected.id : '', groundAlpha: up * this.seeThrough * this.fade.ground, daylight: up * this.veil * this.fade.air * (1 - 0.5 * this.calm), wantTier: this.wantTier });
		if(!this.catalog.dso.length){ this.ask('deep', this.wantDeep); }
		this.user.forEach((u)=>u.sync(scene));
		stage.aim(eye, this.window);
		this.aimed = 'eyes';
		levelUp(gaze, headUp, this.up);
		this.write(scene, now);
		this.labels.frame(scene, dt, this.up, up * this.fade.labels);
		this.lensLabels.show(false);
	}

	// ---------- 要数据 ----------
	// 每帧都会来问:正在路上的不重要,没取到的隔几秒再要(越隔越久)
	ask(key, load){
		const a = this.asked[key] || (this.asked[key] = { tries: 0, at: 0 }), now = performance.now();
		if(now < a.at){ return; }
		a.at = Infinity;
		load().then(()=>{ a.tries = 0; }, ()=>{ a.tries += 1; a.at = performance.now() + AGAIN[Math.min(a.tries, AGAIN.length) - 1]; });
	}

	// 恒星的一档。肉眼看得见的照主仓的取;暗的几档解码放到后台
	loadTier(t){
		const c = this.catalog, seq = c.readSeq;
		if(t < 1 || c.tiers[t] || c._loading[t] || !c.meta){ return c.loadTier(t); }
		const info = c.meta.tiers[t];
		const mine = fetch(SKY_BASE + info.file).then((r)=>{ if(!r.ok){ throw new Error(info.file); } return r.arrayBuffer(); }).then((buf)=>decodeTier(buf, info, t, c.hip)).then((d)=>{
			if(seq === c.readSeq && !c.tiers[t]){ c.tiers[t] = d; c.changed(); }
			return c.tiers[t];
		}).catch((err)=>{ if(c._loading[t] === mine){ c._loading[t] = null; } throw err; });
		c._loading[t] = mine;
		return mine;
	}

	// ---------- 圈与网格 ----------
	weave(scene){
		const e = this.engine, key = [e.layers, e.trails, e.analemma, this.view], was = this.wove, tags = scene, sphere = { center: ()=>[0, 0, 1], radius: ()=>Math.PI, fov: 60, pxPerRad: UNIT };
		const redo = !was || was.key.some((x, i)=>x !== key[i]) || Math.abs(scene.jd - was.jd) > (this.pace.held ? WHOLE_HELD : WHOLE);
		if(redo){
			const c = this.eye.center(), whole = { center: ()=>c, radius: ()=>Math.PI, fov: 60, pxPerRad: UNIT };
			const named = [['hor', IDENTITY], ['eqToHor', scene.eqToHor], ['eclToHor', scene.eclToHor], ['galToHor', scene.galToHor], ['toHor', scene.toHor]];
			this.fixedBatches = this.overlay.lines(scene, whole, { layers: e.layers, selected: null, measure: null, houses: null, trails: e.trails, analemma: e.analemma });
			const nameOf = (f)=>{ const hit = named.find((n)=>n[1] === f); return hit ? hit[0] : null; };
			this.fixedBatches.forEach((b)=>{ b.of = b.color === PALETTE.analemma ? 'sun' : nameOf(b.frame); b.rel = b.of ? null : mul(transpose(scene.toHor), b.frame); });
			this.wove = { key, jd: scene.jd };
			this.grids = this.overlay.grids;
			this.grids.forEach((g)=>{ g.of = nameOf(g.frame); });
			if(this.overlay.precession){ this.overlay.precession.rel = mul(transpose(scene.toHor), this.overlay.precession.frame); }
		}
		// 宫头线:线本身不变(过两个黄极的整圈),每帧只把它转到这一刻的宫头上
		const cusps = this.cuspsNow(scene), rings = cusps ? (meets(cusps) ? 6 : 12) : 0, moved = redo || rings !== this.rings;
		if(moved){ this.rings = rings; this.cuspBatches = Array.from({ length: rings }, (_, i)=>({ list: this.ringOf(rings === 6), cusp: i, color: PALETTE.house, alpha: 0.42, width: i % 3 ? 1 : 1.3 })); }
		const m = e.measure && e.measure.a ? e.measure : null, shower = e.selected && e.selected.kind === 'radiant' ? e.selected.key : null, loose = [m, m && m.b, m && m.hover, shower];
		if(moved || loose.some((x, i)=>x !== this.loose[i])){
			const extra = m || shower ? this.spare.lines(scene, sphere, { layers: NONE, selected: e.selected, measure: m }) : [];
			extra.forEach((b)=>{ b.of = 'toHor'; });
			const kept = this.fixedBatches.length;
			this.lineBatches = this.fixedBatches.concat(this.cuspBatches, extra);
			this.stage.setBatches(this.lineBatches, redo ? 0 : (moved ? kept : kept + this.cuspBatches.length));
			this.loose = loose;
		}
		const frameOf = (b)=>(b.cusp !== undefined ? mul(scene.eclToHor, spin(cusps[b.cusp])) : b.of === 'hor' ? IDENTITY : (b.of === 'sun' ? this.sunTurn(scene) : (b.of ? tags[b.of] : mul(scene.toHor, b.rel))));
		this.lineBatches.forEach((b)=>{ b.frame = frameOf(b); });
		// 网格上的数字、岁差圈的年份也照这一刻的方位写
		this.grids.forEach((g)=>{ g.frame = frameOf(g); });
		if(e.layers.precessionCircle && this.overlay.precession){ this.overlay.precession.frame = mul(scene.toHor, this.overlay.precession.rel); }
	}

	// 这一刻的十二个宫头。宫制号由页面给;页面给的那一份宫头说的是它上回收到的那一刻(e.tickJd)
	cuspsNow(scene){
		const e = this.engine, page = (this.bridge && 'current' in this.bridge ? this.bridge.current : this.bridge) || {};
		const code = page.hsys === undefined ? -1 : Number(page.hsys);
		// 快放时星空是按住的,宫头也不动;页面这时不去取宫头(给的是空):要问服务的那几种宫制、进了极圈的,停在按住之前那一份
		const o = scene.observer, at = `${code}|${o.lat}|${o.lon}`, fresh = e.layers.houses ? this.live.at(scene, code, e.houses, e.tickJd === undefined ? scene.jd : e.tickJd, performance.now()) : null;
		if(fresh || !e.layers.houses || !this.pace.held || at !== this.cuspAt){ this.cuspList = fresh; this.cuspAt = at; }
		const list = this.cuspList;
		this.labels.house = list ? (i)=>applyT(scene.toHor, apply(scene.eclToHor, fromSpherical(list[i] + norm360(list[(i + 1) % 12] - list[i]) / 2, -7))) : null;
		return list;
	}

	// 一圈的线段:whole = 从这个宫头过黄极绕到对面再回来,否则只有这半圈
	ringOf(whole){
		const k = whole ? 'whole' : 'half';
		this.ringLists = this.ringLists || {};
		if(!this.ringLists[k]){
			const s = new SegmentList(256), half = arc(-90, 90);
			s.path(half, null, 1);
			if(whole){ s.path(half.map((v)=>[-v[0], v[1], v[2]]), null, 1); }
			this.ringLists[k] = s;
		}
		return this.ringLists[k];
	}

	// 日行迹从算好的那一刻转到这一刻:绕天极按太阳日转(整天数 = 不转)
	sunTurn(scene){
		const a = this.engine.analemma;
		if(!a || !a.frame){ return IDENTITY; }
		// 一个太阳日天多转 0.9856 度;快放时太阳走在 flow 那一刻
		const b = 0.98564736629 * (this.flowOf(scene) - a.jd) * D2R, c = Math.cos(b), s = Math.sin(b);
		return mul(mul(scene.eqToHor, [c, -s, 0, s, c, 0, 0, 0, 1]), transpose(a.frame));
	}

	turned(scene){ const a = this.engine.analemma; if(!a){ return a; } const m = this.sunTurn(scene); return { ...a, points: a.points.map((p)=>(p.text ? { dir: apply(m, p.dir), text: p.text } : p)) }; }

	// ---------- 名字 ----------
	// 一帧最多重算一组:转头超过十来度、天转过几度、换了图层或语言,那一组才重来
	write(scene, now){
		const e = this.engine, { labels, eye } = this, st = this.nameState(), L = st.layers, lang = mode(), day = Math.round(this.stage.limit * 3), c = eye.center(), flow = this.flowOf(scene);
		if(this.lang !== lang){ this.lang = lang; labels.forget(); this.lensLabels.forget(); this.words = null; this.stamps.fill(null); this.lensStamps.fill(null); }
		this.warm(e);
		// 时间走得快时总有一组等着重算:隔一阵先把排好的写上去,不然名字永远停在旧处
		if(labels.dirty && now - (this.laid || 0) > 250){ labels.layout(eye, scene, false); this.laid = now; return; }
		let did = false;
		for(let k = 0; k < GROUPS.length && !did; k += 1){
			const g = (this.turn + k) % GROUPS.length, on = this.wants(g, L), was = this.stamps[g];
			if(!on){ if(was){ labels.drop(g); this.stamps[g] = null; } continue; }
			const moved = was && angleBetween(was.c, c), span = eye.globe ? 0.16 : (g === 6 || g === 5 ? 0.13 : 0.22);
			if(was && was.layers === L && (g !== 0 || was.swift === st.swift) && (g !== 2 || was.houses === !!st.houses) && was.view === this.view && was.day === day && moved < span && Math.abs(wrap180(scene.lst - was.lst)) < 3 && Math.abs(was.limit - this.catalogSize()) < 1 && !(g === 0 && (flow !== was.flow || e.selected !== was.sel) && now - was.at > 240) && !(g === 5 && (e.trails !== was.trails || e.analemma !== was.analemma || (L.analemma && Math.abs(wrap180(scene.lst - was.lst - 0.98564736629 * (flow - was.flow))) > 3))) && Math.abs(scene.jd - was.jd) < (this.pace.held ? WHOLE_HELD : WHOLE)){ continue; }
			let view = eye;
			if(g === 6 && !eye.globe){ view = this.wide; view.lookAt(c); }
			this.overlay.grids = g === 6 ? this.grids : [];
			labels.collect(g, scene, view, g === 5 && L.analemma ? { ...st, analemma: this.turned(scene) } : st, this.stage);
			this.stamps[g] = { layers: L, swift: st.swift, houses: !!st.houses, view: this.view, day, c, lst: scene.lst, jd: scene.jd, flow, at: now, limit: this.catalogSize(), sel: e.selected, trails: e.trails, analemma: e.analemma };
			this.turn = g + 1;
			did = true;
		}
		const m = this.loose, key = m[0] && (m[1] || m[2]);
		if(m[0] !== this.measured || (key !== this.measuredTo && now - this.measuredAt > 90)){ this.measured = m[0]; this.measuredTo = key; this.measuredAt = now; if(m[0]){ labels.collect(-1, scene, eye, st, this.stage); } else { labels.drop(-1); } did = true; }
		if(!did && labels.dirty && now - (this.laid || 0) > 60){ labels.layout(eye, scene, false); this.laid = now; }
	}

	catalogSize(){ return (this.catalog.tiers[1] ? 1 : 0) + (this.catalog.dso.length ? 2 : 0) + (this.catalog.tiers[0] ? 4 : 0); }

	wants(g, L){ return !(this.calm > 0.5 && CALM_NAMES.has(g)) && (GROUPS[g].some((k)=>L[k] !== false && L[k] !== undefined) || (g === 4 && L.dso !== false) || (g === 0 && L.bodies !== false)); }

	nameState(){
		const e = this.engine;
		return { layers: this.openLayers(), selected: e.selected, measure: e.measure, houses: this.cuspList || null, trails: e.trails, analemma: e.analemma, blocked: null, dpr: 1, whole: false, still: true, calm: true, coarse: !!this.stepping || Math.abs(e.rate) > 1 / 24, swift: this.pace.held && Math.abs(this.pace.real) > 2 };
	}

	// 地面变透明(正看着地平线下的东西)时,那底下的名字也写
	openLayers(){
		const L = this.engine.layers;
		if(this.view !== 'ground' || !(this.seeThrough < 0.6)){ return L; }
		if(this.openOf !== L){ this.openOf = L; this.opened = { ...L, ground: false }; }
		return this.opened;
	}

	// 星官的名字先译好、量好,每帧一小段:头一次打开那一层时不顿
	warm(){
		if(!this.words){ this.words = this.overlay.words(); this.word = 0; if(!this.words.length){ this.words = null; return; } }
		if(this.word >= this.words.length){ return; }
		const until = performance.now() + 0.4;
		while(this.word < this.words.length && performance.now() < until){ this.overlay.measure(this.words[this.word], 1); this.word += 1; }
	}

	setLabelScale(letter){
		const z = letter / LETTER;
		if(z === this.labels.scale){ return; }
		this.labels.scale = z; this.labels.sheet.setDensity(densityOf(letter)); this.labels.forget(); this.lensLabels.forget(); this.stamps.fill(null); this.lensStamps.fill(null);
	}

	// ---------- 两眼 / 放大镜 ----------
	beforeRender(pass){
		const scene = this.engine.scene;
		if(!scene){ return; }
		if(pass.pass === 'lens'){ this.aimLens(pass, scene); return; }
		const w = this.window, same = this.aimed === 'eyes' && Math.abs(w.pxPerRad - pass.pxPerRad) < 1 && w.width === pass.width && w.height === pass.height;
		w.width = pass.width; w.height = pass.height; w.pxPerRad = pass.pxPerRad;
		if(!same){ this.stage.aim(this.eye, w); this.aimed = 'eyes'; }
		this.labels.show(this.risen() * this.fade.labels > 0.02);
		this.lensLabels.show(false);
	}

	aimLens(pass, scene){
		const v = this.lensView, l = this.lensLabels, now = performance.now(), e = this.engine, held = pass.lens > LENS_OPEN ? e.seenOf(e.selected) : null;
		let dir = this.enuOf(pass.dir);
		// 过了三十倍一定锁着一颗:镜心就当正对着它。头挪一毫米在方向上差不出多少,放大几千倍就偏出镜外了
		if(held && angleBetween(held, dir) < 0.002){ dir = held; }
		const right = unit(cross(dir, this.enuOf(pass.up))), axes = { right, up: cross(right, dir), front: dir, held }, heldKey = held ? e.selected.key : '';
		const units = Math.round(LENS_UNITS * clamp(Math.tan(pass.fovDeg * (pass.lens || 1) * D2R / 2) * LENS_DIST / LENS_R, 0.5, 2.5));
		if(v.width !== units){ v.resize(units, units); }
		v.fov = pass.fovDeg;
		v.lookAt(dir);
		this.stage.aim(v, pass, axes);
		this.aimed = 'lens';
		this.limitLens = this.stage.limit;
		this.lensFill = held && e.selected.kind === 'body' ? scene.bodies[e.selected.id].flat * 2 / units : 0;      // 锁着的圆面有镜面几成宽
		const moonLike = e.layers.bodies !== false && ['Moon', 'Mars', 'Mercury', 'Venus'].some((id)=>{ const b = scene.bodies[id]; return b && b.px >= 120 && b.screen && v.inside(b.screen, b.px); });
		if(moonLike){ this.ask('features', ()=>this.catalog.loadFeatures()); }
		l.overlay.showFeatures = moonLike && e.layers.surfaceNames !== false;
		if(l.near !== !!held){ l.near = !!held; l.dirty = true; }
		const st = { ...this.nameState(), measure: null }, L = st.layers;
		// 一帧一组,轮着来;镜子挪了四分之一或倍率变了一成才重来
		for(let k = 0; k < GROUPS.length; k += 1){
			const g = (this.lensTurn + k) % GROUPS.length, was = this.lensStamps[g];
			if(g === 6){ continue; }
			if(!this.wants(g, L)){ if(was){ l.drop(g); this.lensStamps[g] = null; } continue; }
			if(was && was.layers === L && was.held === heldKey && (g !== 0 || was.swift === st.swift) && Math.abs(Math.log(was.fov / v.fov)) < 0.08 && angleBetween(was.c, dir) < v.fov * D2R * 0.22 && !(now - was.at > 500 && (this.playing() ? !this.pace.held || g === 0 : now - was.at > 1500))){ continue; }      // 快放时星空不动:只有日月行星那一组要重写
			l.overlay.showFeatures = l.overlay.showFeatures && g === 0;
			l.collect(g, scene, v, g === 5 && L.analemma ? { ...st, analemma: this.turned(scene) } : st, this.stage, held);
			this.lensStamps[g] = { layers: L, swift: st.swift, held: heldKey, fov: v.fov, c: dir, at: now };
			this.lensTurn = g + 1;
			break;
		}
		if(l.dirty && now - (this.lensLaid || 0) > 90){ l.layout(v, scene, false); this.lensLaid = now; }
		this.v.set(pass.up.x, pass.up.y, pass.up.z);
		l.frame(scene, 0.014, this.v, this.fade.labels, axes);      // 走进星空时天幕上的名字收掉了,镜子里也收掉
		this.labels.show(false);
		l.show(true);
		// 贴着的字按这面镜子的疏密摆:倍率连续变时大小跟着变
		l.mesh.visible = l.count > 0 && this.fade.labels > 0.02;
	}

	// ---------- 方向换算 ----------
	enuOf(d){ this.v.set(d.x, d.y, d.z).applyQuaternion(this.qi); return worldToEnu([this.v.x, this.v.y, this.v.z]); }

	worldDir(h){ const w = enuToWorld(h); this.v.set(w[0], w[1], w[2]).applyQuaternion(this.q); return { x: this.v.x, y: this.v.y, z: this.v.z }; }

	worldAt(h){
		const d = this.worldDir(h);
		if(this.ball){ const c = this.ball.center, r = this.ball.radius; return { x: c.x + d.x * r, y: c.y + d.y * r, z: c.z + d.z * r }; }
		return { x: this.head.x + d.x * FAR, y: this.head.y + d.y * FAR, z: this.head.z + d.z * FAR };
	}

	// 射线指着天上哪里。从外面看时 far = 穿过去指着球的另一面;擦边没碰到球返回最近的那条边(slack 弧度以内),再远返回 null
	rayEnu(ray, far = false, slack = 0){
		if(!this.ball){ return this.enuOf(ray.direction); }
		const c = this.ball.center, r = this.ball.radius, o = ray.origin, d = ray.direction, ox = o.x - c.x, oy = o.y - c.y, oz = o.z - c.z;
		const b = ox * d.x + oy * d.y + oz * d.z, k = b * b - (ox * ox + oy * oy + oz * oz - r * r);
		if(k < 0){
			const t = Math.max(0, -b), p = { x: ox + d.x * t, y: oy + d.y * t, z: oz + d.z * t }, gap = Math.hypot(p.x, p.y, p.z) - r;
			return gap < slack * Math.max(t, 0.1) ? this.enuOf(norm3(p)) : null;
		}
		const t = far ? -b + Math.sqrt(k) : -b - Math.sqrt(k);
		return t < 0 ? null : this.enuOf(norm3({ x: ox + d.x * t, y: oy + d.y * t, z: oz + d.z * t }));
	}

	refracts(){ return this.engine.observer.refraction !== false && !this.ball; }

	seenOfJ2000(v){ const h = apply(this.scn.toHor, v); return this.refracts() ? refractVector(h) : h; }

	j2000OfSeen(h){ return unit(applyT(this.scn.toHor, this.refracts() ? unrefractVector(h) : h)); }

	seen(t){
		if(!t || !this.scn){ return null; }
		if(t.kind === 'body'){ const b = this.scn.bodies[t.id]; return b ? b.seen : null; }
		const d = this.engine.dirOf(t);
		return d ? this.seenOfJ2000(d) : null;
	}

	position(t){
		if(this.deep && this.deep.active){ const p = this.deep.position(t); if(p){ return p; } }
		const h = this.seen(t); return h ? this.worldAt(h) : null;
	}

	// 地面挡着的方向(站在地上、地面不透明时)
	hidden(h){ return this.view === 'ground' && this.engine.layers.ground !== false && !this.stage.room && this.engine.groundAlpha > 0.6 && h[2] < 0; }

	night(){ return this.stage.dark === undefined ? 1 : this.stage.dark; }

	starry(){ return this.engine.layers.stars !== false && this.stage.limit > 0.6; }

	// ---------- 挑 ----------
	// 用主仓引擎的 pick:临时把它的「画面」摆成正对着射线的一小块。widen 放宽几倍;lens = 按放大镜里看见的挑(更暗的星、圆面按镜子里的大小);
	// far = 从外面看时隔着球认另一面的
	pick(ray, widen = 1, { lens = false, far = false } = {}){
		if(!this.scn || !this.boarded){ return null; }
		// 走进星空:各星已不在天球上
		if(this.deep && this.deep.active){ const star = this.deep.pick(ray, widen); return star ? this.engine.starTarget(star) : null; }
		if(far && !this.ball){ return null; }
		const at = this.rayEnu(ray, far, PICK_DEG * D2R * widen);
		if(!at || (this.hidden(at) && at[2] < -0.005)){ return null; }
		return this.pickAt(at, widen, lens);
	}

	pickAt(h, widen, lens){
		const e = this.engine, f = this.finger, from = lens && !this.ball ? this.lensView : this.eye, per = from.pxPerRad, side = 4 * per * Math.tan(from.fov * D2R / 4), stage = this.stage;
		f.fov = from.fov; f.width = side; f.height = side;
		f.lookAt(h);
		const was = [e.view, e.groundAlpha, stage.limit, e.observer], sizes = [];
		e.view = f;
		if(this.ball){ e.observer = { ...e.observer, refraction: false }; }                // 球面上画的不带折射
		if(this.view !== 'ground' || this.stage.room){ e.groundAlpha = 0; }
		if(lens){ stage.limit = this.limitLens; }
		Object.values(this.scn.bodies).forEach((b)=>{ sizes.push([b, b.px]); b.px = b.radius ? Math.max(f.radiusPx(b.seen, b.radius), lens ? 0 : (b.ang || 0) * per) : 3; });
		let hit = null;
		try{ hit = e.pick(side / 2, side / 2, Math.max(5, PICK_DEG * widen * D2R * (this.ball ? UNIT : per))); } finally {
			[e.view, e.groundAlpha, stage.limit, e.observer] = was;
			sizes.forEach(([b, px])=>{ b.px = px; });
		}
		// 木卫紧挨着木星:肉眼、镜子倍数不够时分不开的,认木星
		const moon = hit && hit.kind === 'body' ? this.scn.bodies[hit.id] : null, main = moon && moon.parent ? this.scn.bodies[moon.parent] : null;
		return main && !main.hidden && angleBetween(moon.seen, main.seen) / Math.min(1, widen) < 1.2 * D2R ? e.bodyTarget(moon.parent) : hit;
	}

	// ---------- 给别的功能画东西 ----------
	matrixOf(frame, scene){ return frame === 'horizon' ? IDENTITY : (Array.isArray(frame) ? frame : scene.toHor); }

	segments(opts = {}){
		const mesh = this.stage.segments(), list = new SegmentList(256), st = { frame: 'j2000', color: [231, 197, 128], alpha: 1, width: 1.6, bend: undefined, top: false };
		const out = {
			list, visible: true, mesh,
			commit: ()=>{ this.stage.fill(mesh, list); return out; },
			style: (o)=>{ Object.assign(st, o); this.stage.userLines.set(mesh, st.width); mesh.renderOrder = st.top ? ORDER.top : ORDER.line + 1; mesh.material.depthTest = !st.top; return out; },
			sync: (scene)=>{ if(out.visible){ this.stage.style(mesh, this.matrixOf(st.frame, scene), st.alpha, st.width, st.frame === 'horizon' ? false : st.bend, st.color); } else { mesh.visible = false; } },
			dispose: ()=>{ this.user.delete(out); this.stage.userLines.delete(mesh); this.root.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); },
		};
		this.user.add(out);
		return out.style(opts);
	}

	// 一撮圆点:{ dir, size(格,0.1 度), color 0..1, alpha, ring }
	points(max = 64){
		const g = new THREE.BufferGeometry(), at = (n)=>new THREE.BufferAttribute(new Float32Array(max * n), n).setUsage(THREE.DynamicDrawUsage), a = { a_dir: at(3), a_color: at(4), a_size: at(2) };
		Object.keys(a).forEach((k)=>g.setAttribute(k, a[k]));
		g.setDrawRange(0, 0);
		const mesh = this.stage.mesh(g, this.stage.glaze(DOT_VS, DOT_FS, { ...this.stage.view, u_proj: { value: new THREE.Vector4(1, 1, 0, 1) }, u_enu: { value: new THREE.Matrix3() } }, { depthTest: false }), ORDER.top, THREE.Points);
		let frame = 'j2000', n = 0;
		const out = {
			visible: true, mesh,
			set: (list, opt = {})=>{
				if(opt.frame){ frame = opt.frame; }
				n = Math.min(max, list.length);
				for(let i = 0; i < n; i += 1){ const p = list[i], c = p.color || [1, 1, 1]; a.a_dir.setXYZ(i, p.dir[0], p.dir[1], p.dir[2]); a.a_color.setXYZW(i, c[0], c[1], c[2], p.alpha === undefined ? 1 : p.alpha); a.a_size.setXY(i, p.size || 8, p.ring ? 1 : 0); }
				Object.keys(a).forEach((k)=>{ a[k].needsUpdate = true; });
				g.setDrawRange(0, n);
				return out;
			},
			sync: (scene)=>{ mesh.visible = out.visible && n > 0; if(mesh.visible){ mesh.material.uniforms.u_enu.value.set(...this.matrixOf(frame, scene)); mesh.material.uniforms.u_proj.value.set(1, 1, this.ball ? 1 : 0, frame !== 'horizon' && this.stage.bend ? 1 : 0); } },
			dispose: ()=>{ this.user.delete(out); this.root.remove(mesh); g.dispose(); mesh.material.dispose(); },
		};
		this.user.add(out);
		return out;
	}

	tags(id, items){ this.labels.setTags(id, items); this.lensLabels.setTags(id, items); }

	// 收掉几成(0 照旧,1 全收):走进星空时天球上的星、线、名字、地面与天光淡出去
	mute(f){ Object.keys(f).forEach((k)=>{ this.fade[k] = 1 - f[k]; }); }

	// ---------- 省着画 / 看见房间 ----------
	get plain(){ return this.stage.plain; }

	ease(){ if(this.stage.plain || this.stage.room){ return false; } this.stage.plain = true; return true; }

	room(veil){ this.stage.room = veil !== null && veil !== undefined; }

	// ---------- 停着(换去别的模块了,不拆,见 ../keep.js)----------
	// 放回刚进来时的样子:站在地上、没在快放、别的功能要的线与名字都收掉。引擎还在船上:平面那边一笔不画
	rest(){
		const e = this.engine;
		this.pace.release(); this.pace.stepping = 0;
		e.setRate(0); e.measure = null; e.last = 0;
		Array.from(this.user).forEach((u)=>u.dispose());
		[this.labels, this.lensLabels].forEach((l)=>Array.from(l.tags.keys()).forEach((id)=>l.setTags(id, null)));
		Object.keys(this.fade).forEach((k)=>{ this.fade[k] = 1; });
		Object.assign(this, { rise: 1, waiting: null, ball: null, view: 'ground', calm: 0, why: '', timeHeld: false, seeThrough: undefined, veil: undefined, lensFill: 0, quietAt: undefined });
		this.stage.plain = false;
	}

	// 叫醒:照进会话之前那样把头一眼要画的摆一遍、名字补齐。着色器与贴图都还在
	async rouse(pace = createPace()){
		const over = ()=>!this.boarded || pace.gone();
		this.look();
		await this.nameAll(pace, over);
	}

	// 头一眼:站在地上、平视前方
	look(){
		this.step(performance.now(), 0);
		if(!this.engine.scene){ return false; }
		this.place({ q: new THREE.Quaternion(), origin: { x: 0, z: 0 }, head: { x: 0, y: 1.6, z: 0 }, ball: null });
		this.draw({ gaze: { x: 0, y: 0.17, z: -0.985 }, headUp: { x: 0, y: 1, z: 0 }, dt: 0, now: performance.now() });
		return true;
	}

	// 头一眼要用的名字量好写好
	async nameAll(pace, over){
		const e = this.engine;
		for(let k = 0; k < 90 && !over() && e.scene; k += 1){
			const t = performance.now();
			this.laid = 0;
			this.write(e.scene, t);
			if(!this.labels.dirty && this.stamps.every((s, g)=>s || !this.wants(g, e.layers))){ break; }
			await pace.breathe();
		}
	}

	// 进会话之前、加载画面后面:着色器编好,头一眼要用的名字量好写好,贴图传上去。一段一段来(照 pace 的节拍),加载画面照样在动
	async warmUp(pace = createPace()){
		const e = this.engine, over = ()=>!this.boarded || pace.gone();
		await e.catalog.loadCore();
		if(over()){ return; }
		['Sun', 'Moon'].forEach((id)=>this.stage.faceOf(id));      // 这两张图先要:头一眼就看得见的圆面
		await pace.turn();
		if(!this.look()){ return; }
		await pace.turn();
		// 地面变透明时的那一套、照片与星座图像的着色器也先编好:等到用时才编,画面会停一下
		this.stage.sample();
		await warmUp(this.renderer, this.scene, { pace, draw: false });
		if(over()){ return; }
		this.stage.swapLand(1);
		try{ await warmUp(this.renderer, this.scene, { pace, draw: false, roots: this.stage.land || [] }); }finally{ this.stage.swapLand(0); }
		await this.nameAll(pace, over);
		if(over()){ return; }
		[this.spare, this.lensLabels.overlay].forEach((o)=>o.centers());
		this.labels.sheet.width('0° ℞', `400 11.5px ${FAMILY}`);      // 逆行记号头一次量要满机器找字体
		if(this.stage.warmAir){ this.stage.warmAir(); }
		// 真画一张小的:贴图、顶点到这时才真的传上去
		await pace.turn();
		if(over()){ return; }
		this.beforeRender({ pass: 'eyes', width: 32, height: 32, pxPerRad: 22 });
		await warmUp(this.renderer, this.scene, { pace, hidden: false });      // 藏着的不传:还没轮到露面的那几档星,顶点就有几兆
	}

	dispose(){
		this.land();
		Array.from(this.user).forEach((u)=>u.dispose());
		this.named.dispose(); this.labels.dispose(); this.lensLabels.dispose();
		this.stage.dispose();
	}

	// 给模拟头显看的:此刻画了些什么
	check(){
		const s = this.stage, scene = this.scn;
		return {
			view: this.view, jd: this.engine.jd, flow: scene ? this.flowOf(scene) : null, held: this.pace.held, limit: s.limit, stars: s.drawnStars, starsOn: s.tierBuf.some((m)=>m && m.visible), milky: s.milky.visible, ground: !!s.groundOn, dome: s.dome.visible, plain: s.plain, room: s.room,
			sunAlt: scene ? scene.sunAlt : null, status: this.engine.state, lensFill: this.lensFill || 0, why: this.why || '', lst: scene ? scene.lst : null, dark: s.dark, air: s.airGain, names: this.labels.count, lines: this.lineBatches.length, photos: s.photoShown.size,
			angle: (id)=>{ const b = scene && scene.bodies[id]; return b ? (b.ang || b.radius) * 2 * R2D : null; }, real: (id)=>{ const b = scene && scene.bodies[id]; return b ? b.radius * 2 * R2D : null; },
		};
	}
}
const NONE = {};
const DOT_VS = `precision highp float;
layout(location=0) in vec3 a_dir;
layout(location=1) in vec4 a_color;
layout(location=2) in vec2 a_size;
uniform float u_dpr;
out vec4 v_c;
out vec2 v_r;
${PROJECT}
void main(){
	vec4 p = project(a_dir);
	float s = max(3.0, a_size.x * u_dpr);
	gl_Position = p.z < 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.xy, g_depth, 1.0);
	gl_PointSize = s + 2.0;
	v_c = vec4(a_color.rgb, a_color.a * p.w);
	v_r = vec2(s, a_size.y);
}`;
const DOT_FS = `precision highp float;
in vec4 v_c;
in vec2 v_r;
out vec4 o;
void main(){
	float r = length(gl_PointCoord - 0.5) * (v_r.x + 2.0), e = v_r.x * 0.5;
	float a = clamp(e - r + 0.5, 0.0, 1.0);
	a = v_r.y > 0.5 ? a * clamp(r - e * 0.72 + 0.5, 0.0, 1.0) : a * (0.72 + 0.28 * smoothstep(e, 0.0, r));
	o = vec4(v_c.rgb * a, a) * v_c.a;
}`;
export { dot };
