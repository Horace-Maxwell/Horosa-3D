// 浑天仪(立体)· 整座仪器:把各层装在一起,跟着页面引擎的天空走。半径 1 的球,摆在哪、多大、朝哪由 threeXR 定。
// 分两拨:静止的(圈、网、连线、铜件、底色、星)只在换图层、换盘、换配色时重做,换时刻只换八个矩阵;
// 跟着时刻走的(宫界、四轴、相位线、星体、名牌)每走一步重写几块小缓冲。字的避让切成小段,一帧只做零点几毫秒。
import * as THREE from 'three';
import { clamp } from '../../../components/planetarium/sky/vec';
import { dayness } from '../../../components/astro3d/skyball/ground';
import { timeAt } from '../../../components/planetarium/sky/observer';
import { bodyColor } from '../../../components/astro3d/skyball/palette';
import { gapBetween } from '../../../components/astro3d/skyball/brush';
import { degMin } from '../../../components/astro3d/skyball/angles';
import { getLang } from '../../questI18n';
import { aspectFreqs } from '../aspectStrum';
import { FRAME, FRAMES, Frames, toObject, fromObject, triple } from './frames';
import { ORDER } from './glsl';
import { LineBag, LineBatch } from './lines';
import { staticLayers, disc, RING_IN, RING_OUT } from './drawings';
import { Brass } from './brass';
import { Glass } from './glass';
import { StarCloud } from './starCloud';
import { EarthBall, SIZE } from './earthBall';
import { Beads } from './beads';
import { Letters } from './letters';
import { Board } from './board';
import { leaping } from './clock';
import { Signs } from './signs';
import { Script, fixedWords, movingWords, centreWords, pathWords, measureWords } from './writing';
import { chordsOf, writeLines, writeChords, beadsOf, sizeOf, fixedMarks, movingMarks, measured, TrailJob, AnalemmaJob, trailHalf, trailAt, pathDots, LOOP_DAY } from './moving';
import { Stand, eyeOf, uprightOf, twistOf, aimOf, lonOf, yawOf, FLY_MS } from './viewpoints';
import { placesOf, writeOrbits, awayChords, writeDrops, awayBeads, awayMarks, awaySize } from './orbits';

const UNIT = { out: 0.0028, in: 0.0016 };       // 一个桌面像素合半径的几成(星体大小用)
const LINE = { in: 0.00125, min: 0.0007, max: 0.0016 };       // 线:一个桌面像素合多少弧度
const TEXT = { in: 0.00148, min: 0.0012, max: 0.0016 };
const LOWER = 0.2;                              // 换中心看、人站在里头:盘面放低到腰间
const TILT = 38 * Math.PI / 180;                // 换中心看、捧在面前:盘面朝人斜过来
const DATED = 183;                              // 天。日行迹上写的年月离此刻太远(快放时)就不写,免得写着去年
const RIM = 0.02;                               // 地平环连边框的半个厚度
const SLICE_MS = 0.6;                           // 排字、拼线:一帧最多做这么久
const LIT_S = 0.4;                              // 快放时天光隐去、停下来再亮回来,各化这么久
const LINES_MS = 0.4, LEAST_MS = 0.25;
const clockNow = ()=>(typeof performance !== 'undefined' ? performance.now() : Date.now());
const hexNumber = (h)=>parseInt(`${h || '#ffffff'}`.slice(1), 16);
const UP = new THREE.Vector3(0, 1, 0);

export class Armillary{
	/** later = 各部件先不造,由外头一帧叫一次 build():会话开着时换画法,一口气造完画面要停好几帧 */
	constructor(engine, renderer, { letters = null, later = false } = {}){
		this.e = engine;
		this.root = new THREE.Group();
		this.root.name = 'quest-skyball';
		this.frames = new Frames();
		const v = (x)=>({ value: x });
		this.u = { u_frames: v(this.frames.data), u_look: v(new THREE.Vector4(LINE.in, 1, 1200, TEXT.in)), u_flat: v(0), u_headAt: v(new THREE.Vector3(0, 1.5, 0)), u_headUp: v(new THREE.Vector3(0, 1, 0)), u_toBall: v(new THREE.Vector4(0, 0, -1, 0)) };
		const u = this.u;
		this.parts = [
			()=>{ this.glass = new Glass(u, { later: true }); this.glass.load(); },
			()=>{ this.glass.forge(); },
			()=>{ this.glass.forge(); },
			()=>{ this.brass = new Brass(u); },
			()=>{ this.earth = new EarthBall(u, renderer); this.earth.load(); },
			()=>{ this.beads = new Beads(u); },
			()=>{ this.still = new LineBatch(u, ORDER.line, { max: 12000 }); this.live = new LineBatch(u, ORDER.live, { max: 400 }); },
			()=>{ this.stars = new StarCloud(u); if(later && engine.now){ this.stars.fill(engine.field, (engine.now.jd - 2451545) / 365.25); } },
			()=>{ this.letters = letters || new Letters(renderer); },
			()=>{
				this.fixed = new Signs(u, this.letters, { max: 5200 }); this.moving = new Signs(u, this.letters, { max: 1100, pull: 0.97 }); this.inLens = new Signs(u, this.letters, { max: 2600 });
				this.root.add(...this.glass.meshes, this.brass.mesh, this.earth.mesh, this.still.mesh, this.live.mesh, this.stars.mesh, ...this.beads.meshes, this.fixed.mesh, this.moving.mesh, this.inLens.mesh);
			},
		];
		this.board = new Board(); this.lensBoard = new Board();
		this.bag = new LineBag();
		this.hidden = new Set();                     // 正抖着的相位线:原线先不画
		this.prints = new Map(); this.fresh = new Map();      // 画着的各层线的指纹;指纹变了、正在重拼的
		this.slice = SLICE_MS; this.spent = 0;
		this.inside = true;
		this.spin = 0; this.turnIn = 0; this.turnOut = 0; this.turnHome = 0;
		this.stand = new Stand(); this.held = false;      // 捧在面前时怎么斜、怎么转(见 viewpoints.js);正锁着一颗吗
		this.up = 'zenith'; this.twist = 0; this.base = new THREE.Quaternion(); this.leanBy = TILT;
		this.head = { x: 0, y: 1.5, z: 0 }; this.headUp = { x: 0, y: 1, z: 0 };
		this.veil = null;
		this.lens = 1; this.gaze = { x: 0, y: 0, z: -1 };
		this.jobs = {}; this.paths = {}; this.tried = {};
		this.world = new Float64Array(16); this.scale = 1;
		this.words = { state: 'idle', at: -1e9, marks: new Float32Array(FRAMES * 9 + 11) };
		this.lensWords = { state: 'idle', at: -1e9, dir: null, zoom: 1 };
		this.lit = 1; this.fast = false;             // 天光留几成;正在快放吗
		this.era = 0;                                // 换中心看的那一份换过几回
		this.stats = { layout: 0, moment: 0 };
		this.lang = getLang();
		if(!later){ while(this.build()){ /* 一口气造完 */ } }
	}

	/** 造下一个部件;返回还有没有 */
	build(){ const make = this.parts.shift(); if(make){ make(); } return this.parts.length > 0; }
	/** 备着、还没露面的时候眼前是空的(或是加载画面):一小段可以多做一点,做 ms 毫秒;0 = 照平时 */
	hurry(ms){ this.slice = ms || SLICE_MS; }
	/** 两张照片(银河、海岸线)都来了。取不到也算完 */
	pictures(){ return Promise.all([this.glass.load(), this.earth.load()]); }
	/** 线还没拼完,或字还一回都没排过 */
	get pending(){ return this.fresh.size > 0 || !this.stats.layout; }

	get away(){ return this.e.centreKey !== 'geo' && !!this.e.around; }

	/** 进来时朝哪一面:平面上正看着哪边,进来面前就是哪边 */
	face(engine){
		const c = engine.cam, rad = Math.PI / 180;
		this.turnIn = (c.az || 0) * rad;
		this.turnOut = this.turnHome = -((this.away ? engine.orbit : c).yaw || 0) * rad;
	}

	/** 站在球心(true)还是从外面看 */
	setInside(on){ if(this.inside !== on){ this.inside = on; this.all = true; if(on){ this.stand.level(); } } }

	// ---------- 捧在面前:换个看法 ----------
	/** 人此刻在球的哪一边 */
	eye(){ const m = this.world; return eyeOf(this.head, { x: m[12], y: m[13], z: m[14] }, this.stand.psi); }

	/** 此刻的俯角与经度(度),同桌面版两根拖杆上的数 */
	pose3(){
		const eye = this.eye(), yaw = this.stand.facing(eye, this.turnOut + this.spin + this.twist) * 180 / Math.PI;
		return { yaw, pitch: clamp(this.away ? (this.leanBy + eye.eps) * 180 / Math.PI : this.stand.pitch(eye), -90, 90) };
	}
	get longitude(){ return lonOf(this.e, this.pose3().yaw); }

	/** 换看法:yaw、pitch = 桌面版镜头的那两个角(度),没给的照旧。ms = 转多久;0 = 当场跟手(拖杆) */
	aim({ yaw, pitch }, ms = FLY_MS){
		const { stand, root, e } = this, now = this.pose3(), eye = this.eye(), was = Q2.copy(root.quaternion), to = { yaw: yaw === undefined ? now.yaw : yaw, pitch: pitch === undefined ? now.pitch : pitch };
		this.upright(this.away ? 'zenith' : e.set.up);
		if(this.away){ this.leanBy = to.pitch * Math.PI / 180 - eye.eps; }      // 盘面自己斜(见 tilt),整座仪器只左右转
		this.turnOut = stand.look(eye, this.away ? eye.eps * 180 / Math.PI : to.pitch, to.yaw * Math.PI / 180) - this.spin - this.twist;
		if(ms){ stand.t = 1; stand.fly(was, stand.write(Q1, this.turnOut + this.spin, this.up === 'zenith' ? null : this.base), ms); }
		this.settle();
	}

	/** 换看法:世界里的这一点转到面前(同桌面版「转过去看」) */
	aimAt(p){
		if(this.away){ return false; }      // 换了中心看的是一张盘,照旧只左右转
		const v = this.toLocal(p), l = Math.hypot(v[0], v[1], v[2]);
		if(l > 0.3){ this.aim(aimOf(this.e, fromObject(v.map((x)=>x / l)))); }      // 脚下的地球、穿过球心的线:没有哪一面可转
		return true;
	}
	aimLon(lon, ms){ this.aim({ yaw: yawOf(this.e, lon) }, ms); }

	/** 摆正:竖轴立直,朝着人的那一面不变(换中心看的盘面回到平常那么斜) */
	flatten(){ if(this.away){ this.leanBy = TILT; this.settle(); } else { this.aim({ pitch: this.eye().eps * 180 / Math.PI }); } }

	/** 复位、换视角:摆平,开场朝着人的那一面回到面前 */
	home(){ this.stand.level(); this.turnOut = this.turnHome; this.leanBy = TILT; }

	// 哪头朝上。刚换的那一刻只把那一头扶到正上方,不左右转
	upright(up){
		const { e } = this;
		if(up === 'zenith' || !e.now){ this.up = 'zenith'; this.twist = 0; return null; }
		uprightOf(e, up, this.base);
		if(up !== this.up){ this.up = up; this.twist = twistOf(this.base); }
		if(this.twist){ this.base.premultiply(Q1.setFromAxisAngle(UP, this.twist)); }
		return this.base;
	}

	// 没变就不动:会话头一帧总要告诉一遍,那一遍不必把整座仪器重排一回
	room(veil){ const v = veil === undefined ? null : veil; if(v === this.veil){ return; } this.veil = v; this.all = true; }

	relabel(){ this.lang = getLang(); this.all = true; if(this.e.field){ this.e.field.xrNames = null; } }

	// ---------- 每帧 ----------
	/** 天空换了(changed)或设置动过:该重做的重做 */
	update(changed, nowMs, dt){
		const { e } = this;
		if(!e.now){ return; }
		if(e.set.spin && !this.inside && !this.away && !this.holdSpin){ this.spin += dt * 9 * Math.PI / 180; }
		if(e.centreState !== this.stateWas){ this.stateWas = e.centreState; this.era += 1; }
		const fast = leaping(e);
		if(fast !== this.fast){ this.fast = fast; this.words.dirty = true; }
		const key = this.keyOf();
		if(key !== this.key || this.all){ this.key = key; this.all = false; this.rebuild(); this.words.dirty = true; changed = true; }
		this.spent = 0;
		if(changed || this.stale){ this.stale = false; this.moment(nowMs); this.spent = this.stats.moment; }
		if(this.lit !== (fast ? 0 : 1)){ this.lit = clamp(this.lit + (fast ? -dt : dt) / LIT_S, 0, 1); this.daylight(); }
		this.weave(clockNow() + LINES_MS * this.slice / SLICE_MS);
		this.runPaths(nowMs);
	}

	// 「按星座」上色时轨道跟着行星换色。快放里几帧就换一个星座:照停下来以前的画,停了再换
	orbitSigns(){
		const { e } = this;
		if(!this.away || e.set.bodyColor !== 'sign'){ this.signs = ''; } else if(!this.fast || !this.signs){ this.signs = e.around.bodies.map((x)=>x.sign).join('.'); }
		return this.signs;
	}

	keyOf(){
		const { e } = this, s = e.set;
		return [this.orbitSigns(), e.pal === this.pal ? 1 : 0, Object.values(s.layers).map((x)=>(x ? 1 : 0)).join(''), s.textSize, s.starLimit, s.starSize, s.starLight, s.starShell, s.glow, s.bodySize, s.houseLabel, s.up, s.spread, s.bodyColor, !!e.field, this.glass.ready ? 1 : 0, (e.catalog.dso || []).length, e.centreKey, this.away ? 1 : 0, this.inside ? 1 : 0, e.now.cusps ? 1 : 0, e.sky ? e.sky.jd : 0, this.era, (e.mansions || []).length ? e.mansions[0].ra.toFixed(1) : '', e.now.eps.toFixed(2), Math.round(e.now.jd / 3652), this.away ? e.pick : '', this.lang].join('|');
	}

	rebuild(){
		const { e } = this, { pal, set } = e, L = set.layers, inside = this.inside, away = this.away;
		if(pal !== this.pal){
			this.pal = pal; this.prints.clear(); this.glass.color(pal); this.brass.color(pal); this.earth.color(pal);
			[this.fixed, this.moving, this.inLens].forEach((s)=>{ s.pad = triple(pal.pad); });
			this.beads.u.u_glow.value = pal.dark ? 0.35 : 1; this.beads.u.u_dim.value = pal.dark ? 1 : 0.6;
			this.palette = (this.palette || 0) + 1;
		}
		this.year = timeAt(e.now.jd, e.sky.base).year;
		// 静止的线:指纹变了的层才重拼(见 weave);正拼着又变了的,拼好的那几层只要指纹没再变就留着
		const had = this.fresh;
		this.fresh = new Map();
		const put = (name, on, make, print)=>{ const p = on ? `${this.palette}|${print}` : '', old = had.get(name); if(this.prints.get(name) !== p){ this.fresh.set(name, old && old.p === p ? old : { p, make: on ? make : null, data: undefined }); } };
		const o = { pal, layers: L, mansions: e.mansions, eps: e.now.eps, field: e.field, inside, cusps: e.now.cusps, key: '' };
		staticLayers(o).forEach(([name, on, make, print])=>put(name, !away && !!on, make, print));
		put('disc', away, ()=>disc(pal, e.around.shift), away ? e.around.shift.toFixed(2) : '');
		put('orbits', away, ()=>{ const g = new LineBag(); writeOrbits(g, e.around, pal, set.spread, e.pick, set.bodyColor); return g.done(); }, `${this.era}|${set.spread}|${e.pick}|${set.bodyColor}|${this.orbitSigns()}`);      // 轨道写在那一份里:换了命盘、中心没变,也要跟着换
		// 换了中心:原来那套线摆在新地方是错的,新的拼齐以前不画(拼到一半又换回去的,没有要拼的了,当场放回)
		if(!this.fresh.size){ this.veiled = false; } else if(this.wasAway !== away){ this.veiled = true; }
		this.uncover();
		// 又选中心:盘面朝人此刻站的那一侧斜,不照上一回的
		if(this.wasAway !== away || this.centreWas !== e.centreKey){ this.lean = null; if(this.wasAway !== undefined){ this.leanBy = TILT; this.stand.level(); } }
		this.wasAway = away; this.centreWas = e.centreKey;
		this.glass.layers(L, inside, away);
		this.glass.bands({ pal, layers: L, mansions: e.mansions, inside, disc: away, shift: away ? e.around.shift : 0, room: this.veil !== null }, [this.palette, inside, away, this.veil !== null, L.horizon, L.zodiac, L.land, L.mansions && (e.mansions || []).map((m)=>m.ra.toFixed(1)).join(), away && e.around.shift.toFixed(2)].join('|'));
		this.glass.room(this.veil);
		this.brass.reveal(L, { inside, disc: away, tilted: set.up !== 'zenith' });
		this.earth.place(inside);
		this.earth.mesh.visible = !away && !!L.earth;
		this.stars.mesh.visible = !away && !!L.stars && this.stars.fill(e.field, (e.now.jd - 2451545) / 365.25);
		this.beads.u.u_size.value = inside ? UNIT.in : UNIT.out;
		this.beads.u.u_sunGlow.value = clamp(0.66 * set.glow, 0, 1);
		this.fixMarks = away ? [] : fixedMarks(e, { year: this.year }); this.marksNew = true;
		this.root.position.y = away && inside ? -LOWER : 0;
		this.u.u_flat.value = away ? 1 : 0;
		this.fixed.pull = inside ? 0.975 : 0.945; this.moving.pull = inside ? 0.97 : 0.94; this.inLens.pull = 0.97;      // 从外面看:字浮在圈与环前面一点,不被铜圈切断
	}

	/** 要重拼的线一帧拼几层,齐了一起换上:一键搭配要动十几层,一口气拼完画面会顿一下。until = 拼到几时为止 */
	weave(until = Infinity){
		if(!this.fresh.size){ return; }
		const left = Array.from(this.fresh.values()).filter((x)=>x.data === undefined);
		for(let i = 0; i < left.length; i += 1){ const x = left[i]; x.data = x.make ? x.make() : null; if(clockNow() > until){ return; } }
		this.fresh.forEach((x, name)=>{ this.prints.set(name, x.p); this.still.put(name, x.data); });
		this.fresh.clear(); this.veiled = false;
		this.commit();
	}

	// 静止的线换上去。换中心、新的还没拼齐:别处(走过的路、日行迹)来换的也先不露
	commit(){ this.still.commit(); this.uncover(); }
	uncover(){ this.still.mesh.visible = !this.veiled && this.still.count > 0; }

	/** 时刻走了一步 */
	moment(nowMs){
		const t0 = clockNow(), { e } = this, { now, pal, set } = e, away = this.away, inside = this.inside, unit = inside ? UNIT.in : UNIT.out;
		const loop = this.paths.analemma, days = loop && loop.all ? e.jd - loop.jd : 0;
		this.frames.set(now, days * LOOP_DAY);
		if(loop && loop.all && (Math.abs(days) <= DATED) !== loop.dated){ loop.dated = !loop.dated; this.repath(); }
		this.settle();
		this.bag.f.length = 0;
		if(away){
			this.place = placesOf(e.around, set.spread);
			this.chords = awayChords(e, this.place);
			writeChords(this.bag, FRAME.disc, this.chords, this.hidden);
			writeDrops(this.bag, e, this.place);
			const b = awayBeads(e, this.place, (v)=>this.frames.at(FRAME.disc, v));
			this.beads.write(b.balls, []);
			this.beads.marks(awayMarks(e, this.place, unit));
		}else{
			this.chords = chordsOf(e);
			writeLines(this.bag, e, this.chords, this.hidden);
			const b = beadsOf(e, inside, unit), sun = now.byId.Sun;
			this.beads.write(b.balls, b.gems);
			if(sun){ this.beads.u.u_sunAt.value.fromArray(toObject(sun.hor)); }
			this.beads.marks(movingMarks(e, { inside, unit }));
			this.earth.sun(sun);
			this.padScale = inside && set.layers.air && !this.fast ? 1 - 0.6 * dayness(sun) : 1;
			if(set.layers.stars && e.field){ this.stars.fill(e.field, (now.jd - 2451545) / 365.25); }
		}
		if(this.marksNew){ this.marksNew = false; this.beads.settle(away ? [] : this.fixMarks.concat(this.pathMarks || [])); }
		this.daylight();
		this.live.write(this.bag);
		this.style();
		this.moved = this.wordsNow(this.movedFor = this.text());
		this.moving.pad = triple(pal.pad); this.moving.padScale = this.padScale || 1; this.fixed.padScale = this.moving.padScale; this.inLens.padScale = this.moving.padScale;
		this.moving.write((g)=>this.moved.get(g.id));
		this.stats.moment = clockNow() - t0;
	}

	// 快放时天光一直收着:天钉住不动,太阳却在走,照实画就是昼夜忽明忽暗。暗下去的那一会儿照按下时的太阳画
	daylight(){
		const { e } = this;
		if(!this.fast){ this.sunWas = e.now.byId.Sun; }
		if(this.away){ this.glass.day(null, false); } else { this.glass.day(this.sunWas, this.inside && !!e.set.layers.air, this.lit); }
	}

	style(){
		const { set, pal } = this.e;
		this.stars.style({ set, pal, inside: this.inside, more: 0 });
		this.starCount = this.stars.count;
	}

	wordsNow(textRad, { more = 0 } = {}){
		const { e } = this, s = new Script(this.letters, e.set.textSize), dist = Math.max(0.2, this.centreDist()), unit = this.inside ? UNIT.in : UNIT.out, k = this.inside ? unit / textRad : unit * this.scale / dist / textRad;
		if(this.away){ centreWords(s, e, this.place); s.list.forEach((g)=>{ if(g.id.charAt(0) === 'b' || g.id.charAt(0) === 'B' || g.id.charAt(0) === 'q'){ g.gap = awaySize(g.id.slice(1), e.set) * k + 3; } }); }
		else {
			movingWords(s, e, { inside: this.inside, sizeOf: (x)=>sizeOf(x, e.set) * k });
			const m = measured(e);
			if(m.length){ measureWords(s, e, m, m.length > 1 ? degMin(gapBetween(m[0], m[1])) : ''); }
			Object.values(this.paths).forEach((p)=>{ if(p && p.marks){ pathWords(s, p.marks, p.color, p.name, p.frame); } });
		}
		const out = new Map();
		s.list.forEach((g)=>{ g.live = true; g.more = more; out.set(g.id, g); });
		return out;
	}

	// ---------- 走过的路与日行迹 ----------
	// 前后一年的星历是一段一段到的:每条路从手上那一段里截最靠近此刻的,只要那颗星还在上头就留着,不忽有忽无
	runPaths(nowMs){
		const { e } = this, L = e.set.layers, civil = (jd)=>timeAt(jd, e.sky.base), id = trailAt(e);
		const one = (name, on, tag, drift, make, color)=>{
			let p = this.paths[name];
			if(!on || (p && p.half && Math.abs(e.jd - p.jd) >= p.half)){ if(p){ delete this.paths[name]; this.still.put(name, null); this.commit(); this.repath(); p = undefined; } if(!on){ delete this.jobs[name]; return; } }
			if(!e.year){ return; }
			const want = !p || p.tag !== tag || p.color !== color || Math.abs(p.split - e.jd) > drift || p.year !== e.year;
			let job = this.jobs[name];
			if(want && !job && nowMs - (this.tried[name] === undefined ? -1e9 : this.tried[name]) > 280){ job = make(); this.tried[name] = nowMs; job.tag = tag; job.forYear = e.year; job.split = e.jd; this.jobs[name] = job; }
			if(!job){ return; }
			if(job.tag !== tag || job.forYear !== e.year){ delete this.jobs[name]; return; }
			if(!job.step(14)){ return; }
			delete this.jobs[name];
			// 手上这一段离此刻太远,截不出来:还盖着它的那条留着,等新的一段;刚换了一颗星的,旧的那条收掉
			if(job.failed){ if(p && p.tag === tag){ p.split = e.jd; p.year = e.year; } else if(p){ delete this.paths[name]; this.still.put(name, null); this.commit(); this.repath(); } return; }
			p = { name, tag, color, jd: job.jd, split: job.split, half: job.half, year: e.year, all: job.marks, dated: name === 'trail' || Math.abs(e.jd - job.jd) <= DATED, frame: job.frame };
			this.paths[name] = p;
			const g = new LineBag(); job.draw(g, color); this.still.put(name, g.done());
			this.commit();
			this.repath();
		};
		const b = id && e.now.byId[id], half = id ? trailHalf(id) : 0;
		one('trail', !this.away && L.trail && !!b, `${id}`, this.fast ? half / 4 : half / 144, ()=>new TrailJob(e, id, civil), b ? bodyColor(e.pal, b, e.set.bodyColor) : '');
		one('analemma', !this.away && L.analemma, 'sun', Infinity, ()=>new AnalemmaJob(e, civil), e.pal.sun);      // 一段星历算一回:之后跟着日子转(见 frames 的 loop)
	}

	repath(){ Object.values(this.paths).forEach((p)=>{ if(p.all){ p.marks = p.dated ? p.all : []; } }); this.pathMarks = [].concat(...Object.values(this.paths).map((p)=>pathDots({ marks: p.marks, frame: p.frame }, p.color))); this.words.dirty = true; this.marksNew = true; this.stale = true; }

	// ---------- 摆位 ----------
	/** 这一帧球在哪(threeXR 摆好之后)、头在哪 */
	pose(ctx){
		this.head = ctx.head; this.gaze = ctx.gaze; this.lens = ctx.lens || 1;
		this.u.u_headAt.value.set(ctx.head.x, ctx.head.y, ctx.head.z);
		// 头摆得正正的时候,正头顶上的字没有左右可言(两个方向叠成一条):往后仰一丝,就是仰头去看时的那个样子
		this.headUp = this.u.u_headUp.value.set(ctx.headUp.x - ctx.gaze.x * 0.02, ctx.headUp.y - ctx.gaze.y * 0.02, ctx.headUp.z - ctx.gaze.z * 0.02).normalize();
		this.stand.step(this.root.parent ? this.root.parent.quaternion : LEVEL, this.held, ctx.dt || 0);
		this.settle();
	}

	/** 还没有头显的画面(备料时):人就在球心,平视前方。进来的头一帧正是这样,字才不用重排 —— 缺省的头位在球外头,照它排的字一进来全要挪 */
	centre(){
		this.settle();
		const m = this.world;
		this.head = { x: m[12], y: m[13], z: m[14] };
		this.u.u_headAt.value.set(m[12], m[13], m[14]);
		this.headUp = this.u.u_headUp.value.set(0, 1, 0.02).normalize();
		this.settle();
	}

	// 竖轴朝哪(头顶 / 北天极 / 黄极)、慢转,换中心看时盘面朝人斜多少;再把整座仪器的世界矩阵取下来
	settle(){
		const { e, root, inside } = this, base = this.upright(!inside && !this.away ? e.set.up : 'zenith');
		if(inside){ root.quaternion.setFromAxisAngle(UP, this.turnIn); } else { this.stand.write(root.quaternion, this.turnOut + this.spin, base); }
		root.updateMatrix();
		if(root.parent){ root.parent.updateWorldMatrix(true, false); root.matrixWorld.multiplyMatrices(root.parent.matrixWorld, root.matrix); } else { root.matrixWorld.copy(root.matrix); }
		const m = root.matrixWorld.elements;
		this.world = m;
		this.scale = Math.hypot(m[0], m[1], m[2]) || 1;
		if(this.away){ this.tilt(inside ? 0 : this.leanBy); }
		const to = this.glass.d.u_ballAt.value.set(m[12] - this.head.x, m[13] - this.head.y, m[14] - this.head.z).normalize();
		this.u.u_toBall.value.set(to.x, to.y, to.z, inside ? 0 : 1);
	}

	// 盘面斜向人:人在哪一侧在换进来的那一刻定下,之后转球 = 盘在这个斜面里转,不跟着头晃
	tilt(angle){
		const m = this.world, k = this.scale;
		if(!angle){ this.lean = null; this.frames.list[FRAME.disc] = FLAT; this.frames.set(null); return; }
		const far = Math.hypot(this.head.x - m[12], this.head.z - m[14]);
		if(!this.lean || (this.leanAt && Math.hypot(m[12] - this.leanAt[0], m[14] - this.leanAt[1]) > 0.05)){ this.lean = far > 1e-3 ? [(this.head.x - m[12]) / far, (this.head.z - m[14]) / far] : [0, 1]; this.leanAt = [m[12], m[14]]; }
		// 绕「人看过去的左右轴」把近的一侧压低
		const axis = V1.set(this.lean[1], 0, -this.lean[0]);
		Q1.setFromAxisAngle(axis, angle);
		const col = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map((v)=>{
			const o = toObject(v);
			V2.set((m[0] * o[0] + m[4] * o[1] + m[8] * o[2]) / k, (m[1] * o[0] + m[5] * o[1] + m[9] * o[2]) / k, (m[2] * o[0] + m[6] * o[1] + m[10] * o[2]) / k).applyQuaternion(Q1);
			return fromObject([(m[0] * V2.x + m[1] * V2.y + m[2] * V2.z) / k, (m[4] * V2.x + m[5] * V2.y + m[6] * V2.z) / k, (m[8] * V2.x + m[9] * V2.y + m[10] * V2.z) / k]);
		});
		this.frames.list[FRAME.disc] = [col[0][0], col[1][0], col[2][0], col[0][1], col[1][1], col[2][1], col[0][2], col[1][2], col[2][2]];
		this.frames.set(null);
	}

	/** 物体坐标 → 世界;世界 → 物体坐标 */
	toWorld(p){ const m = this.world; return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]]; }
	toLocal(w, direction = false){ const m = this.world, k = this.scale * this.scale, x = w[0] - (direction ? 0 : m[12]), y = w[1] - (direction ? 0 : m[13]), z = w[2] - (direction ? 0 : m[14]); return [(m[0] * x + m[1] * y + m[2] * z) / k, (m[4] * x + m[5] * y + m[6] * z) / k, (m[8] * x + m[9] * y + m[10] * z) / k]; }
	at(frame, v){ return this.toWorld(this.frames.at(frame, v)); }
	centreDist(){ const m = this.world; return Math.hypot(m[12] - this.head.x, m[13] - this.head.y, m[14] - this.head.z); }

	/** 这一遍画给谁看(两眼 / 放大镜):线宽、字大小按角度定,倍数越大相应越细 */
	pass(p){
		const look = this.u.u_look.value, lens = p.pass === 'lens' ? Math.max(1, p.lens || 1) : 1, inside = this.inside;
		const ratio = inside ? 0 : UNIT.out * this.scale / Math.max(0.2, this.centreDist());
		const line = inside ? LINE.in : clamp(ratio, LINE.min, LINE.max), text = inside ? TEXT.in : clamp(ratio, TEXT.min, TEXT.max);
		look.set(line / lens ** 0.82, inside ? 1 : 0, p.pxPerRad || 1200, text / lens);
		this.textRad = text;
		const lensed = lens > 1;
		this.fixed.mesh.visible = !lensed && this.fixed.geometry.instanceCount > 0;
		this.moving.mesh.visible = !lensed && this.moving.geometry.instanceCount > 0;
		this.inLens.mesh.visible = lensed && this.inLens.geometry.instanceCount > 0;
		if(lensed !== !!this.lensed && this.stars.mags && !this.away){ this.lensed = lensed; this.stars.style({ set: this.e.set, pal: this.e.pal, inside, more: lensed ? Math.min(1.2, Math.log2(lens) * 0.5) : 0 }); }
	}

	// ---------- 字 ----------
	text(){ const inside = this.inside; return inside ? TEXT.in : clamp(UNIT.out * this.scale / Math.max(0.2, this.centreDist()), TEXT.min, TEXT.max); }

	view(unit){
		const m = this.world, k = this.scale, h = this.head, o = this.toLocal([h.x, h.y, h.z]), L = this.e.set.layers, solidPlate = !this.inside && !this.away && L.horizon, globe = !this.inside && !this.away && L.earth;
		return {
			head: [h.x, h.y, h.z], headUp: [this.headUp.x, this.headUp.y, this.headUp.z], center: [m[12], m[13], m[14]], unit, inside: this.inside, at: (f, v)=>this.at(f, v), axis: this.inside ? null : AXIS(this.u.u_toBall.value),
			// 被地平环的宽边、被地球挡在后面的地方不写
			plate: solidPlate || globe ? (d, far)=>{
				const v = this.toLocal(d, true).map((x)=>x * k), reach = far / k * 0.97;
				if(solidPlate && Math.abs(v[1]) > 1e-4){
					// 上下两面都算:近处那道边有厚度,字贴着它下沿也会被切
					for(let q = -1; q <= 1; q += 2){ const t = (q * RIM - o[1]) / v[1]; if(t > 0 && t < reach){ const r = Math.hypot(o[0] + v[0] * t, o[2] + v[2] * t); if(r > RING_IN - 0.012 && r < RING_OUT + 0.012){ return true; } } }
				}
				if(globe){ const b = o[0] * v[0] + o[1] * v[1] + o[2] * v[2], h2 = b * b - (o[0] * o[0] + o[1] * o[1] + o[2] * o[2] - SIZE * SIZE * 1.1); if(h2 > 0 && -b - Math.sqrt(h2) > 0 && -b - Math.sqrt(h2) < reach){ return true; } }
				return false;
			} : null,
		};
	}

	blocks(){
		const { e } = this, k = this.scale * (this.inside ? UNIT.in : UNIT.out);
		if(this.away){ return e.around.bodies.map((x)=>({ at: this.at(FRAME.disc, this.place[x.id]), r: awaySize(x.id, e.set) * k })).concat([{ at: this.at(FRAME.disc, [0, 0, 0]), r: 13 * k }]); }
		return (e.bodies || []).map((x)=>({ at: this.at(FRAME.hor, x.hor), r: sizeOf(x, e.set) * k }));
	}

	// 上一回排字以来天转过多少、球与头挪了多少(弧度级)
	drift(){
		const a = this.frames.data, m = this.world, k = this.scale, w = this.words.marks;
		let d = 0;
		for(let i = 0; i < a.length; i += 1){ d = Math.max(d, Math.abs(a[i] - w[i])); }
		const n = a.length, far = Math.max(0.3, this.inside ? k : this.centreDist()), extra = [m[0] / k, m[2] / k, m[4] / k, m[5] / k, m[6] / k, (m[12] - this.head.x) / far, (m[13] - this.head.y) / far, (m[14] - this.head.z) / far, Math.log(k), this.headUp.x * 0.05, this.headUp.z * 0.05];
		for(let i = 0; i < extra.length; i += 1){ d = Math.max(d, Math.abs(extra[i] - w[n + i])); }
		return { d: Math.max(d, this.strayed()), extra };
	}

	// 星体自己挪了多少:快放、一次推一个恒星日、换中心看时天不转,只有它们在走。keep = 记下此刻的位置
	strayed(keep = false){
		const { e, away, words: W } = this, list = (away ? e.around.bodies : e.bodies) || [], n = list.length * 3;
		if(!W.spots || W.spots.length !== n){ if(!keep){ return n ? 1 : 0; } W.spots = new Float32Array(n); }
		let d = 0;
		for(let i = 0; i < list.length; i += 1){
			const v = away ? this.place[list[i].id] : list[i].hor;
			for(let k = 0; k < 3; k += 1){ const j = i * 3 + k, x = v ? v[k] : 0; if(keep){ W.spots[j] = x; } else { d = Math.max(d, Math.abs(x - W.spots[j])); } }
		}
		return d;
	}

	/** 排字的一小段;budget 毫秒。all = 一口气排完(进来的那一刻) */
	layout(nowMs, all = false){
		const { e, words: W } = this;
		if(!e.now || !this.pal){ return; }
		if(W.state === 'idle'){
			const { d, extra } = this.drift();
			if(!all && !W.dirty && (d < 0.012 || nowMs - W.at < 170)){ return; }
			W.dirty = false; W.at = nowMs; W.marks.set(this.frames.data); W.marks.set(extra, this.frames.data.length); this.strayed(true);
			W.unit = this.text();
			W.state = 'gather';
			if(!all){ return; }
		}
		const until = all ? Infinity : clockNow() + Math.max(LEAST_MS, this.slice - this.spent);      // 天正走着的那几帧少排一点
		if(W.state === 'gather'){
			if(!W.list || W.key !== this.key){ W.key = this.key; const s = new Script(this.letters, e.set.textSize); W.list = this.away ? [] : fixedWords(s, e, { inside: this.inside }); if(!all){ return; } }
			if(this.movedFor !== W.unit){ this.moved = this.wordsNow(this.movedFor = W.unit); }      // 走着的时候这一刻的刚排过
			this.board.begin(this.view(W.unit), W.list.concat(Array.from(this.moved.values())), this.blocks());
			W.state = 'place';
			if(!all){ return; }
		}
		if(W.state === 'place'){ if(!this.board.step(until, clockNow)){ return; } W.state = 'ink'; if(!all){ return; } }
		if(W.state === 'ink'){
			if(!this.fixed.ready(this.board.out, until, clockNow)){ return; }
			W.dirty = W.dirty || this.fixed.short;      // 有字没地方写:旧的淡掉、腾出地方再排一回
			const t = this.moving.u.u_time.value = this.fixed.u.u_time.value = this.seconds(nowMs);
			this.fixed.show(this.board.out.filter((h)=>!h.g.live), t); this.fixed.write();
			W.state = 'last';
			if(!all){ return; }
		}
		// 跟着时刻走的那一批下一帧再写:两批挨着写一帧要多花一倍
		if(W.state === 'last'){
			W.state = 'idle';
			this.moving.show(this.board.out.filter((h)=>h.g.live), this.moving.u.u_time.value = this.seconds(nowMs)); this.moving.write((g)=>this.moved.get(g.id));
			this.placed = this.board.out.slice();
			this.stats.layout += 1;
		}
	}

	/** 放大镜里另排一份:只排镜子朝着的那一片,倍数越大写得越多 */
	layoutLens(nowMs, dir){
		const W = this.lensWords, zoom = this.lens;
		if(!(zoom > 1.04) || !this.inside || !dir || !this.e.now){ if(W.on){ W.on = false; W.state = 'idle'; W.dir = null; this.inLens.clear(); } return; }
		const { e } = this;
		if(W.state === 'idle'){
			const turned = W.dir ? 1 - (W.dir[0] * dir.x + W.dir[1] * dir.y + W.dir[2] * dir.z) : 1, half = 0.42 / zoom;
			if(W.on && turned < (half * 0.3) ** 2 && Math.abs(Math.log(zoom / W.zoom)) < 0.12 && nowMs - W.at < (e.playing ? 220 : 1500)){ return; }
			if(nowMs - W.at < 120){ return; }
			W.on = true; W.at = nowMs; W.dir = [dir.x, dir.y, dir.z]; W.zoom = zoom; W.unit = TEXT.in / zoom; W.half = half; W.state = 'gather';
			return;
		}
		const until = clockNow() + this.slice, more = Math.log2(zoom);
		if(W.state === 'gather'){
			if(!W.list || W.key !== `${this.key}|${Math.round(more * 2)}`){ W.key = `${this.key}|${Math.round(more * 2)}`; const s = new Script(this.letters, e.set.textSize); W.list = this.away ? [] : fixedWords(s, e, { inside: true, more }); return; }
			const live = this.wordsNow(W.unit);
			this.lensBoard.begin({ ...this.view(W.unit), plate: null, cone: { dir: W.dir, cos: Math.cos(W.half * 1.5) } }, W.list.concat(Array.from(live.values())), this.blocks());
			W.live = live; W.state = 'place';
			return;
		}
		if(W.state === 'place'){ if(this.lensBoard.step(until, clockNow)){ W.state = 'ink'; } return; }
		if(!this.inLens.ready(this.lensBoard.out, until, clockNow)){ return; }
		W.state = 'idle';
		const t = this.inLens.u.u_time.value = this.seconds(nowMs);
		this.inLens.show(this.lensBoard.out, t); this.inLens.write((g)=>(g.live ? W.live.get(g.id) : null));
	}

	seconds(nowMs){ if(this.t0 === undefined){ this.t0 = nowMs; } return (nowMs - this.t0) / 1000; }
	tick(nowMs){ const t = this.seconds(nowMs); [this.fixed, this.moving, this.inLens].forEach((s)=>{ s.u.u_time.value = t; }); }

	// ---------- 相位线(拨弦) ----------
	strings(){
		const f = this.away ? FRAME.disc : FRAME.hor, point = (v)=>{ const w = this.at(f, v); return { x: w[0], y: w[1], z: w[2] }; };
		return (this.chords || []).map((c)=>({
			key: c.key, ids: [c.a, c.b], asp: c.asp, freqs: aspectFreqs(c.asp), a: point(c.from), b: point(c.to), color: hexNumber(c.color),
			ends: ()=>{ const now = (this.chords || []).find((x)=>x.key === c.key) || c; return { a: point(now.from), b: point(now.to) }; },
			hide: (on)=>{ if(on){ this.hidden.add(c.key); } else { this.hidden.delete(c.key); } this.stale = true; },
		}));
	}

	/** 头一帧:备好时写下的字算早就在了,不从透明再化出来一遍(备好与头一帧用的不一定是同一只钟)。
	    只在头一回进来时对钟:换走留着、又换回来的(见 keep.js),上一回每块字几时出现、几时收起都是照原来那只钟记的,
	    往回拨的话,待久了才出现的字要隐身到追上那个时候,刚收起的反倒亮回来 */
	begin(nowMs){
		if(!this.begun){ this.begun = true; this.t0 = nowMs - 1000; }
		this.words.at = nowMs - 1000; this.tick(nowMs);
	}

	/** 开场前把字图、星、贴图都备好:头一帧就齐 */
	warm(nowMs, renderer, scene, camera){
		this.update(true, nowMs, 0);
		this.weave();
		this.layout(nowMs, true);
		this.letters.send();
		if(renderer && renderer.compile && scene && camera){ renderer.compile(scene, camera); }
	}

	info(){ return { inside: this.inside, away: this.away, words: this.fixed.shown.size + this.moving.shown.size, lines: this.still.count + this.live.count, stars: this.starCount || 0, fast: this.fast, daylight: Math.round(this.glass.d.u_day.value.x * 100) / 100, marks: this.beads.still.g.instanceCount + this.beads.spots.g.instanceCount, layout: this.stats.layout, moment: this.stats.moment, letters: Math.round(this.letters.used() * 100) / 100, inked: this.letters.made }; }

	dispose(){
		[this.glass, this.brass, this.earth, this.still, this.live, this.stars, this.beads, this.fixed, this.moving, this.inLens, this.letters].forEach((x)=>{ if(x){ x.dispose(); } });
		if(this.root.parent){ this.root.parent.remove(this.root); }
		this.jobs = {}; this.paths = {};
	}
}
const AXIS = (v)=>[v.x, v.y, v.z];
const V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), LEVEL = new THREE.Quaternion();
const FLAT = [1, 0, 0, 0, 1, 0, 0, 0, 1];
