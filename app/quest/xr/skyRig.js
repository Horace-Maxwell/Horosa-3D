// 天文馆在头显里「天空以外」的那些:拖太阳 / 月亮改时间、描二十八宿、量角度、太阳系模型、走进星空、找星 / 天象 / 地点与带着看、
// 拇指点一下播放 / 暂停、环境声、白天进来说怎么看星、撑不住帧率时换简洁的天空。画天空、挑星、镜子、手与面板都不在这里。
// 由 skyTarget 并进 threeXR 的 target:每个成员就是那边的同名钩子(onStart 之前别的都不会被叫到)。
//   方向:天上一律 [东, 北, 天顶];world = 头显的 local-floor(米,右手系)。
import { flatAct, flatItems, isFlatId } from './flatDoor';
import { skySource } from './flat/source';
import { watchChartScript } from '../../utils/chartDrawGuard';
import { L, onLangChange } from '../questI18n';
import { createAmbience, readAmbience, writeAmbience } from './ambience';
import { createDeepStars, FLY_LY } from './deepStars';
import { labelDeg, labelItems, readLabelSize, writeLabelSize } from './labelPref';
import { createMeteors } from './meteorView';
import { createOrrery } from './orrery';
import { createMomentPage } from './momentPage';
import { planetariumClock } from './planetariumSky';
import { roomVeil } from './roomView';
import { skyGuide } from './skyGuide';
import { createSkyPath } from './skyPath';
import { createClockDrag } from './skyRigClock';
import { createGuiding } from './skyRigGuide';
import { createNotices } from './skyNotice';
import { createSkyPages } from './skyPages';
import { createMeasure } from './skyRigMeasure';
import { createPlayMemory } from './skyRigPlay';
import { createProbe } from './skyRigProbe';
import { createSpace, orreryName } from './skyRigSpace';
import { noOrbit } from './skyWords';
import { speedWords } from '../panes/skyPanel';
import { createTracing } from './skyRigTrace';
import { createTraceView } from './traceView';
import { norm } from './vecMath';

const FORWARD = Object.freeze({ x: 0, y: 0, z: -1 });
const UP = Object.freeze({ x: 0, y: 1, z: 0 });
const ORIGIN = Object.freeze({ x: 0, y: 0, z: 0 });
const FACE_DEG = 35;                    // 离正前方不到这么多就不转:还看得见
const LOCAL_ID = /^(label:|local:(air|trace|measure|play)$)/;

const MAKERS = {
	clock: (sky)=>planetariumClock(sky),
	guide: (sky, o)=>skyGuide(sky, o),
	path: (sky, o)=>createSkyPath(sky, o),
	meteors: (sky, o)=>createMeteors(sky, o),
	traceView: (sky)=>createTraceView(sky),
	deepStars: (sky)=>createDeepStars(sky),
	orrery: (o)=>createOrrery(o),
	ambience: (o)=>createAmbience(o),
	moment: ()=>createMomentPage(),
};

//   sky = 天空;bridge = 页面那边;app = 应用的面板对象 { getState(), act(id), … };asterisms = 星官数据(缺省用星表里那份);parts = 各样东西的做法(测试可换)
export function createSkyRig({ sky, bridge = null, app = null, asterisms = null, parts = {} }){
	const make = { ...MAKERS, ...parts };
	const attempt = (f)=>{ try{ return f(); }catch(e){ return null; } };
	const data = asterisms || { asterisms: (sky.catalog && sky.catalog.asterisms) || [] };
	let svc = null;
	let ctx = null;                // 这一帧的(引擎那边一直是同一个对象)
	let note = { text: '', left: 0 };
	let airOn = readAmbience();
	let air = null;
	let guide = null;
	let guiding = null;
	let path = null;
	let meteors = null;
	let plainDue = false, gone = '';
	let dayTold = false;
	let offs = [];

	const vec = (a)=>(Array.isArray(a) ? a : (a && (a.h || a.enu)) || null);
	const rig = {
		sky, bridge, app, geo: null,
		get svc(){ return svc; },
		view: ()=>sky.view,
		frame: ()=>(rig.geo ? rig.geo.frame() : null),
		head: ()=>(svc && svc.headNow()) || ORIGIN,      // 模拟头显的读数在开场之前就会来问
		gaze: ()=>svc.gazeNow() || FORWARD,
		// 放大镜的镜心对着哪里(锁着一颗星时镜头跟着它)
		lensRay: ()=>(svc.lensRay && svc.lensRay()) || { origin: rig.head(), direction: rig.gaze() },
		headUp: ()=>(ctx && ctx.headUp) || UP,
		ball: ()=>(ctx && ctx.ball) || null,
		lensOn: ()=>!!svc.lensOn(),
		rayOf: (i)=>(i === null || i === undefined ? null : svc.rayFor(i)),
		panelOpen: ()=>!!svc.panelOpen(),
		selected: ()=>(svc ? svc.selected() : null),
		sound: (k)=>svc.sounds.play(k),
		refresh: ()=>svc.refreshPanel(),
		// 射线(或放大镜的镜心)此刻点得到谁:与指着、点开同一套
		pick: (ray, lens)=>(svc.pick ? svc.pick(ray, lens) : sky.pick(ray, 1, { lens })),
		// 一行临时说明,借提示那块板显示几秒;text = null 收起。lazy = 拖动中连着变的数
		say(text, seconds = 3, lazy = false){ note = { text: text || '', left: text ? seconds : 0 }; svc.say(text || null, seconds, lazy); },
		banner: ()=>(note.left > 0 ? note.text : ''),
		// 模块认的对象 → 天空引擎认的
		host: (t)=>(t ? (t.kind ? t : t.target || t.item || null) : null),
		// 一颗星(赤经赤纬,J2000)此刻在天上哪里:{ h, alt(度) }
		project(star, f){
			const p = rig.geo.project(star, f);
			const h = vec(p);
			return h ? { h, alt: Number.isFinite(p.alt) ? p.alt : Math.asin(Math.max(-1, Math.min(1, h[2] / (Math.hypot(...h) || 1)))) * 180 / Math.PI } : null;
		},
		enuOf: vec,
		// 天上的方向 → 场景里的位置(已经是位置的照旧)
		placeOf: (p)=>{ const h = vec(p); return h ? sky.worldAt(h) : (p && Number.isFinite(p.x) ? p : null); },
		// 射线指着天上哪里。从外面看、没碰到球:取球上离它最近的那点(拖着太阳滑出球边也接得上);far = 穿过去指着球的另一面
		skyDir(ray, far = false){
			if(!ray || !ray.direction){ return null; }
			const b = rig.ball();
			if(sky.view === 'ground' || !b){ return sky.enuOf(norm(ray.direction)); }
			const hit = sky.rayEnu(ray, far);
			if(hit){ return hit; }
			const d = norm(ray.direction);
			const o = { x: ray.origin.x - b.x, y: ray.origin.y - b.y, z: ray.origin.z - b.z };
			const t = Math.max(0, -(o.x * d.x + o.y * d.y + o.z * d.z));
			return sky.enuOf(norm({ x: o.x + d.x * t, y: o.y + d.y * t, z: o.z + d.z * t }));
		},
		// 从外面看时,天上的 at(东北天)在射线穿过去的那一面吗:往后都按那一面算,不然拖着是反的
		behind(at, ray){
			const near = rig.ball() && at ? rig.skyDir(ray) : null, far = near ? rig.skyDir(ray, true) : null, by = (h)=>h[0] * at[0] + h[1] * at[1] + h[2] * at[2];
			return !!far && by(far) > by(near);
		},
		day: ()=>`${((attempt(()=>app.getState()) || {}).time || {}).current || ''}`.slice(0, 10),
		deepActive: ()=>space.active,
		comeBack: ()=>space.reset(),
		stopTour: ()=>{ if(guiding){ guiding.stopTour(); } },
		stopMeasure(){ measure.drop(); sky.engine.measure = null; },      // 卡片上「从这里量角度」拉的那道弧也一起收
		stopTrace: ()=>trace.stop(),
	};

	const clock = createClockDrag(rig);
	const trace = createTracing(rig, { data, makeView: ()=>make.traceView(sky) });
	const measure = createMeasure(rig);
	const play = createPlayMemory(rig);
	const notices = createNotices(rig);
	const subs = createSkyPages(rig, { moment: make.moment(), notices });
	const space = createSpace(rig, {
		makeOrrery: ()=>{
			const renderer = sky.renderer || (sky.stage && sky.stage.renderer) || null;
			const caps = renderer && renderer.capabilities;
			return make.orrery({ overlay: svc.overlay, renderer, anisotropy: caps && caps.getMaxAnisotropy ? caps.getMaxAnisotropy() : 1, name: orreryName });
		},
		makeDeep: ()=>make.deepStars(sky),
	});
	const roomSeen = ()=>roomVeil(svc.session || null) !== null;
	// 换成简洁的天空。正走在星空里、正看着房间:省不了(那时画的不是这一套),返回 false,引擎以后还会再问
	const ease = ()=>!space.active && !roomSeen() && !sky.plain && !!sky.ease();

	// 开着面板时提示板不显:等面板收起再说
	const stepPlain = ()=>{
		if(!plainDue || rig.panelOpen()){ return; }
		plainDue = false;
		rig.say(L('为了画面流畅,已换成简洁的天空', 'Switched to a simpler sky to keep things smooth'), 7);
	};
	// 选中的彗星拨出了它有轨道数据的年代:天上没有它,信息卡没处摆。收掉(锁定一起放开),面板收起后说一声。正拿在手上的不动,卡片在手边照说
	const stepLost = ()=>{
		const { ins } = svc, t = ins && !ins.held && !space.active && sky.scn ? ins.selected : null, h = t && t.target;
		if(h && h.kind === 'body' && !sky.scn.bodies[h.id]){ gone = h.id; svc.close(); }
		if(!gone || rig.panelOpen()){ return; }
		if(!sky.scn || !sky.scn.bodies[gone]){ rig.say(noOrbit(gone), 6); }
		gone = '';
	};
	// 白天进来天上没有星:开场提示收起后说一声怎么看到星(每次沉浸一回)
	const tellDay = ()=>{
		if(dayTold || svc.hintUp() || rig.panelOpen() || !sky.scn || (svc.flat && svc.flat.on)){ return; }
		dayTold = true;
		if(sky.night() < 0.15 && !sky.starry() && !space.active && sky.view === 'ground'){
			rig.say(L('现在是白天。想看星星:菜单「天象」里的「今晚」,或者在「显示」的「天空」里关掉「大气与天光」', 'It is daytime here. For stars: Menu, Events, Tonight. Or turn off Atmosphere under Display, Sky'), 9);
		}
	};
	const relabel = ()=>{
		[path, meteors].forEach((x)=>{ if(x && x.repaint){ x.repaint(); } });
	};
	const setMeasure = (on)=>{
		if(on){
			rig.stopTour();
			space.reset();
			trace.stop();        // 两样都要占住捏的那一下
			svc.closePanel();
		}
		measure.set(on);
	};
	const setTrace = (on)=>{
		if(on){
			rig.stopTour();      // 带着看会隔十来秒把天转走,描不下去
			rig.stopMeasure();
			space.reset();       // 正走在星空里、拨到了别的年代:星不在天上那个位置,先回来
			svc.closePanel();    // 开着的板正挡着要描的那片天,提示板也让它遮住(同量角度)
		}
		trace.set(on);
	};

	const panel = {
		toggles: ()=>[
			{ id: 'local:air', label: L('环境声', 'Ambience'), on: airOn },
			...(trace.can() ? [{ id: 'local:trace', label: L('描二十八宿', 'Trace mansions'), on: trace.on }] : []),
			{ id: 'local:measure', label: L('量角度', 'Measure'), on: measure.on },
		],
		labels: ()=>labelItems(readLabelSize()),
		space: ()=>(rig.geo ? space.page() : null),
		session: ()=>(sky.plain ? null : (svc && svc.session) || null),      // 换成简洁的天空后看不了房间:只留「下次打开时」那一颗
		// 各处都可能临时占住某一页(over):并在一起。base = 应用给的那份状态(播放那一排在里头)
		pages(tab, base = {}){
			if(!svc){ return {}; }
			const out = guiding ? guiding.pages(tab) : {}, over = subs.over(tab), run = play.look(base.play, base.speed);
			if(over || out.over){ out.over = { ...(out.over || {}), ...(over || {}) }; }
			if(out.places){ out.places = [...out.places, ...subs.placeItem(!out.places.some((x)=>x.active))]; out.viewNote = L('时刻不变,换个地方看同一片天', 'The moment stays the same; only the place changes'); }
			return { ...out, ...subs.cards(), flat: svc.flat ? flatItems(svc.flat) : null, sky: subs.sky(), run: run ? { on: run.on, text: speedWords(run.speed, run.back), pick: `play:${Math.abs(run.speed)}` } : null };
		},
		shown: (tab)=>{ if(tab === 'home' && svc && svc.flat){ svc.flat.warm(); } if(tab === 'space'){ space.warm(); } if(guiding){ guiding.shown(tab); } },
		fresh(){ subs.drop(); if(guiding){ guiding.fresh(); } },      // 菜单回了首页:小页、键盘都收起
		typing: ()=>subs.typing(),
		owns: (id)=>LOCAL_ID.test(id) || isFlatId(id) || subs.owns(id) || space.owns(id) || (!!guiding && guiding.owns(id)),
		act(id){
			if(isFlatId(id)){ flatAct(svc && svc.flat, id); }
			else if(subs.owns(id)){ subs.act(id); }
			else if(space.owns(id)){ space.act(id); }
			else if(guiding && guiding.owns(id)){ guiding.act(id); }
			else if(id === 'local:play'){ play.tap(); }
			else if(id === 'local:trace'){ setTrace(!trace.on); }
			else if(id === 'local:measure'){ setMeasure(!measure.on); }
			else if(id === 'local:air'){ airOn = !airOn; writeAmbience(airOn); }
			else if(id.startsWith('label:')){
				writeLabelSize(id.slice(6));
				sky.setLabelScale(labelDeg(readLabelSize()));      // 一个字占几度
			}
		},
	};

	const out = {
		panel,
		// 化成平面盘:先把占着手与眼前的几样收了
		flat: skySource(sky, { bridge, play, before(){ rig.stopTour(); rig.stopMeasure(); trace.stop(); clock.cancel(); space.reset(); if(space.orreryOpen()){ space.act('orrery:off'); } } }),
		hints: {
			extra: ()=>(sky.view === 'ground' ? L('摇杆左右转身、前后放大镜 · A / X 从外面看天球', 'Stick ←→ turn, ↑↓ magnifier · A / X: view from outside')
				: L('摇杆左右转天球、前后缩放 · A / X 或走进球里:回到地面', 'Stick ←→ rotate, ↑↓ resize · A / X or walk in: back to the ground')),
			micro: 'play',
			more: 'planetarium',
		},
		probe: createProbe(rig, { clock, trace, measure, space, get guide(){ return guide; }, get guiding(){ return guiding; }, setTrace, ease }),
		tap: ()=>play.tap(),
		stick: ({ y = 0, dt = 0 } = {})=>space.stick(y, dt),
		// 走进星空时拇指前后划 = 飞(不在星空里 = 照旧缩放)
		micro: (ev)=>(ev && (ev.type === 'forward' || ev.type === 'backward') ? space.flyBy(ev.type === 'forward' ? FLY_LY : -FLY_LY) : false),
		// 在天空里按下:描星宿 → 量角度 → 拖太阳 / 月亮(谁也不要 = 照旧点选 / 摘星)。手里拿着星的那只手:这一捏是放回去
		skyDown(press){
			const drawn = trace.down(press);
			if(drawn || (svc.pluck && svc.pluck.held(press.i))){ return drawn; }
			return measure.down(press) || clock.down(press);
		},
		orreryOpen: ()=>space.orreryOpen(),
		// 信息卡那边要借的:出一声;在高度曲线上拨到另一刻以后,那颗星多半已经转到别处,替人转回眼前(锁着的由锁定自己跟)
		card: {
			hear: (k)=>{ if(svc){ rig.sound(k); } },
			face(t){
				if(!svc || !t || space.active || (svc.ins && svc.ins.locked)){ return; }
				const h = sky.seen(t.target), g = sky.enuOf(rig.gaze()), wide = h && Math.abs(((Math.atan2(h[0], h[1]) - Math.atan2(g[0], g[1])) * 180 / Math.PI + 540) % 360 - 180);
				if(h && (sky.view !== 'ground' || wide > FACE_DEG)){ svc.lookAt(()=>rig.placeOf(sky.seen(t.target))); }
			},
		},

		beforeFrame(c){
			ctx = c;
		},
		// 天空已经摆好、还没画:这里定下的明暗与位置这一帧就用上
		afterPlace(c){
			ctx = c;
			const { dt } = c;
			if(note.left > 0){ note.left -= dt; }
			space.tickDeep(dt, c.head);
			if(path){ path.tick(dt); }
			if(meteors){ meteors.tick(dt); }
			trace.step(dt);
			measure.step(dt);
			if(guiding){ guiding.stepFace(dt); }
			space.stepOrrery(dt);
			if(guiding && dt){ guiding.stepTour(dt); }
			stepPlain();
			stepLost();
			tellDay();
			notices.step(dt, c.lens);
			if(air){ air.tick(c.real, { night: sky.night(), ground: sky.view === 'ground', space: space.amount, on: !c.away }); }
		},

		onView(id){
			clock.cancel();
			trace.moved();
			if(id !== 'ground'){ space.reset(); }        // 从外面看的是贴着星的那个球
		},
		// 系统菜单盖上来:正拖着的作废,播放停住,流星停在半空
		onAway(){
			clock.cancel();
			trace.release();
			if(guide && guide.hold){ guide.hold(true); }
			play.away();
		},
		onBack(){
			if(guide && guide.hold){ guide.hold(false); }
			play.back();
		},
		onStruggle(){
			const p = typeof window !== 'undefined' ? window.__horosaXRProbe : null;
			if((p && p.keepSky) || !ease()){ return false; }
			plainDue = true;
			return true;
		},

		onStart(services){
			svc = services;
			dayTold = false; plainDue = false; gone = ''; note = { text: '', left: 0 };
			rig.geo = attempt(()=>make.clock(sky));
			space.start();
			guide = rig.geo ? attempt(()=>make.guide(sky, {
				asterisms: data, clock: rig.geo, bridge,
				makePath: (o)=>{ path = make.path(sky, o); return path; },
				makeMeteors: (o)=>{ meteors = make.meteors(sky, o); return meteors; },
			})) : null;
			guiding = guide ? createGuiding(rig, guide) : null;
			air = attempt(()=>make.ambience({ context: ()=>svc.sounds.context(), enabled: ()=>airOn }));
			if(bridge){ bridge.note = (text)=>rig.say(text, 4); }      // 页面那边要说的(出了可看的年代)也写在提示板上
			offs = [onLangChange(relabel), watchChartScript(relabel)];
		},
		onEnd(){
			clock.cancel();
			subs.drop();
			measure.drop();
			if(bridge){ bridge.note = null; }
			if(guiding){ guiding.stopTour(); guiding.drop(); }
			offs.forEach((f)=>{ if(typeof f === 'function'){ attempt(f); } });
			offs = [];
			if(guide){ attempt(()=>guide.dispose()); }
			attempt(()=>trace.dispose());
			attempt(()=>space.dispose());
			if(air){ attempt(()=>air.dispose()); }
			guide = null; guiding = null; path = null; meteors = null; air = null; rig.geo = null; ctx = null; svc = null;
		},
		// 会话没开成、半路出错:引擎那边来不及叫 onEnd
		dispose(){ if(svc){ out.onEnd(); } },
	};
	return out;
}
