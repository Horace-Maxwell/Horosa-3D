// 3D 星盘进沉浸:浑天仪(立体)与「简洁」两种画法共用一场会话。装好的应用里会话一断整个应用就关了,所以换画法不结束会话:
// 用我们自己的渲染器和一个空场景当壳,里头放哪一种的内容,各样接口就转给哪一种。
//   main = 桌面版 AstroChartMain3D 实例;renderer = 这一场用的渲染器(两种画法共用,与平面那两张画布无关)
import { axesFrom, ballSource } from '../flat/source';
import * as THREE from 'three';
import { setOfLayers } from '../../../components/astro3d/skyball/settings';
import { STYLE_ARMILLARY, STYLE_PLAIN } from '../../../components/astro3d/astro3dMain/sceneConst';
import { rememberLook } from '../../../components/astro3d/skyball/look';
import { degMin } from '../../../components/astro3d/skyball/angles';
import { gapBetween } from '../../../components/astro3d/skyball/brush';
import { offsetText } from '../../../components/astro3d/skyball/SkyBall';
import { skyPoint } from '../../../components/astro3d/skyball/refs';
import { apply } from '../../../components/planetarium/sky/vec';
import { L, getLang } from '../../questI18n';
import { yearLimitText } from '../../questProfile';
import { createHeld, FILL } from '../skyHeld';
import { resolveViews, wrapPi } from '../three/views';
import { createPace } from '../pace';
import { warmUp } from '../warmUp';
import { Armillary } from './armillary';
import { Drive, leaping } from './clock';
import { Finder, armillaryInspect } from './inspect';
import { measured } from './moving';
import { plainTarget, rowLabels, asideMarks, marksBack } from './plainLook';
import { NumberBatch } from './numberBatch';
import { FRAME } from './frames';
import { ClockPlate } from './clockPlate';
import { createBodyDrag } from './bodyDrag';
import { Stand, eyeOf, presetOf, plainPreset, plainDir, plainLon, plainAz, azOfLon, viewsOf, FLY_MS, TOUCH_MS } from './viewpoints';
import { createBallPanel, speedText } from './panel';

const SWAP_S = 8;            // 换画法最多等这么久
const READY_S = 2.5;         // 着色器最多等这么久
const CENTRE_S = 20;         // 换中心:服务算不出来时宿主自己退回地心
const AGAIN_MS = 600;        // 量角:这么快又点在同一处不算第二处
const SPIN = 9 * Math.PI / 180;      // 慢慢转:一秒几度(浑天仪同)
const HURRY_OPEN = 4, HURRY_LIVE = 2;      // 备料一小段做多少毫秒:加载画面后面 / 会话里换画法(与画面同一帧)
const SETTLE_MS = 500, OFF_M = 0.02;      // 刚进来时球心离头多远算还没摆好(米),最多等多久
const PICTURE_MS = 300;      // 开场等银河与海岸线那两张照片最多多久:来得晚的进来以后再换上
export const engineOf = (main)=>(main && main.chart3dRef && main.chart3dRef.astro3d) || null;
const isBall = (x)=>!!(x && x.setCenterMode && x.brush && x.store);
/** 这种画法此刻能不能搬进头显 */
export function lookReady(main, look){
	const x = engineOf(main);
	return look === STYLE_ARMILLARY ? !!(isBall(x) && x.alive && x.sky && x.now) : !!(x && !isBall(x) && x.renderer && !x.disposed && x.scene && x.chartObj);
}
// 浑天仪自己有地面:锁住一颗星时只左右转,不把地面转歪
const BALL_VIEWS = { inside: { mode: 'inside', lock: 'yaw', label: ()=>L('站在球心', 'Stand inside') }, orb: { mode: 'orb', label: ()=>L('捧在面前', 'Globe in front') } };
export const otherLook = (look)=>(look === STYLE_ARMILLARY ? STYLE_PLAIN : STYLE_ARMILLARY);

// 着色器交给显卡后台编:每帧问一次返回的函数,true = 都编好了。没编好就画,那一帧要停着等。一直不说编好的,过了 READY_S 照画
// object = 只编场景里的这一个(整个场景一起编时不给:灯会数两遍)
// lax = 编不成也照画(已经是换回来的那一种,再没有别的可换)
function compiling(renderer, scene, camera, object, lax = false){
	const left = renderer.compile ? (object ? renderer.compile(object, camera, scene) : renderer.compile(scene, camera)) : null, until = performance.now() + READY_S * 1000;
	const gl = renderer.getContext ? renderer.getContext() : null, linked = gl && gl.getProgramParameter ? (p)=>!p || gl.getProgramParameter(p, gl.LINK_STATUS) !== false : null;
	return ()=>{
		if(!left || !renderer.properties || performance.now() > until){ return true; }
		left.forEach((m)=>{
			const p = renderer.properties.get(m).currentProgram;
			if(p && !p.isReady()){ return; }
			left.delete(m);
			if(p && !lax && linked && !linked(p.program)){ throw new Error('着色器没编成'); }      // 换画法那头接住,换回原来的
		});
		return !left.size;
	};
}

// ---------- 浑天仪 ----------
// 星历几回都没取到:播放着、停着(这一刻的行星画不出来)、卡片上当天的升落
const FAILED = {
	play: ()=>L('星历没取到,停在这一刻', 'Could not load positions; stopped here'),
	still: ()=>L('行星位置没取到,换个时刻再试', 'Could not load the planets; try another time'),
	day: ()=>L('这一天的升落没取到', 'Could not load rise and set times'),
	stars: ()=>L('星表没取到,只画得出行星。菜单「找星」的「亮星」里可以重试', 'Could not load the stars, so only the planets are drawn. To retry: Menu, Find, Stars'),
	years: ()=>yearLimitText(),
};
// 春分点:桌面版没有它的卡片,借「星空里的一点」那一份,换上名字
const VERNAL = 'p:ve';
function withVernal(inner, arm){
	const { e } = arm, is = (t)=>!!t && t.ref === VERNAL && !arm.away && !!e.now;
	const spot = (t)=>{ const ref = skyPoint(e.now, apply(e.now.eclToHor, [1, 0, 0])); return { ...t, key: ref, ref }; }, name = ()=>L('春分点', 'Vernal point');
	return {
		...inner,
		label: (t)=>(is(t) ? { ...inner.label(spot(t)), title: name() } : inner.label(t)),
		detail(t){ const d = is(t) ? inner.detail(spot(t)) : null; return d ? { ...d, title: name(), subtitle: L('黄道由南向北穿过天赤道的地方,回归黄经从这里量起', 'The March equinox point; tropical longitude starts here') } : inner.detail(t); },
		holds: (t)=>is(t) || inner.holds(t),
		position(t){ if(!is(t)){ return inner.position(t); } const p = arm.at(FRAME.trop, [1, 0, 0]); return { x: p[0], y: p[1], z: p[2] }; },
		select: (t)=>inner.select(is(t) ? spot(t) : t),
		act: (id, t)=>inner.act(id, is(t) ? spot(t) : t),
	};
}
function mountBall(engine, { renderer, scene, chart, later }){
	const drive = new Drive(engine).begin();
	let arm = null;
	try{ arm = new Armillary(engine, renderer, { later }); }catch(e){ drive.end(); throw e; }
	const held = createHeld({ renderer, fill: ()=>(arm.veil === null || arm.veil === undefined ? 0 : FILL) }), finder = new Finder(arm);
	arm.face(engine);
	scene.background = new THREE.Color(0); scene.fog = null;      // 上一种画法可能换过底色
	scene.add(arm.root);
	const lensAt = { dir: null }, outsideNow = ()=>chart.outside(), adapter = withVernal(armillaryInspect(arm, finder, { turn: chart.turn, measuring: chart.measuring, mark: chart.mark, held }), arm);
	const plate = new ClockPlate(), drag = createBodyDrag({ arm, drive, services: chart.services });
	const words = ()=>({
		top: engine.clock().format(leaping(engine) ? 'YYYY-MM-DD' : 'YYYY-MM-DD HH:mm'),
		sub: [engine.playing ? `${engine.back < 0 ? L('倒退 ', 'Back ') : ''}${speedText(engine.set.speed)}` : '', Math.abs(engine.offset) > 1e-6 ? offsetText(engine.offset) : ''].filter(Boolean).join(' · '),
	});
	drive.onFail = (what)=>chart.say(FAILED[what](), 6, true);
	drive.dip = chart.dip;
	let again = false, settled = 0, { sky } = engine, todo = null, ready = [];
	return {
		look: STYLE_ARMILLARY, engine, arm, drive, alive: ()=>engine.alive, adapter,
		strings: ()=>arm.strings(), insideHide: ()=>[], repaint: ()=>{ arm.relabel(); plate.repaint(); }, still: ()=>leaping(engine),
		// 会话开着时按人此刻的位置备(换画法);还没开场就当站在球心
		warm(camera){ const t = performance.now(); drive.advance(0, t); arm.setInside(!outsideNow()); if(chart.at){ scene.updateMatrixWorld(true); arm.pose(chart.at); } arm.warm(t, renderer, scene, camera); },
		// 一次备一小段(部件 → 线与字 → 字图上显卡 → 着色器),都齐了才露面。返回备齐没有。
		// 会话开着时换进来:一帧一段。ctx = null:还没开场,在加载画面后面备(见 open)—— 没有头位可用,着色器另有人编(见 warmUp)
		prepare(ctx, camera, _r, lax = false){
			arm.root.visible = false;
			if(arm.build()){ return false; }
			if(!todo || arm.pending){
				const now = ctx ? ctx.now : performance.now();
				todo = arm.root.children.slice(); arm.hurry(ctx ? HURRY_LIVE : HURRY_OPEN);
				if(!ctx){ scene.scale.setScalar(resolveViews(BALL_VIEWS).inside.radiusM); }      // 进来时球就这么大:照这个大小排的字,头一帧不用重排
				arm.setInside(ctx ? ctx.mode === 'inside' : !outsideNow()); arm.update(drive.advance(0, now), now, 0); scene.updateMatrixWorld(true);
				if(ctx){ arm.pose(ctx); } else { arm.centre(); }
				arm.layout(now);
				if(!arm.pending){ arm.letters.send(); }
				return false;
			}
			if(!ctx){ todo = null; arm.hurry(0); arm.root.visible = true; return true; }
			if(todo.length){ ready.push(compiling(renderer, scene, camera, todo.pop(), lax)); return false; }
			ready = ready.filter((done)=>!done());
			if(ready.length){ return false; }
			arm.hurry(0); arm.root.visible = true;
			return true;
		},
		build(){ arm.root.visible = false; return arm.build(); }, pictures: ()=>arm.pictures(),
		beforeFrame(ctx){
			const inside = ctx.mode === 'inside';
			if(chart.fresh){ arm.begin(ctx.now); chart.fresh = false; again = arm.inside !== inside; settled = ctx.now + SETTLE_MS; }
			arm.setInside(inside); drive.inside = inside; arm.update(drive.advance(ctx.dt, ctx.now), ctx.now, ctx.dt);
			if(again){ arm.weave(); }
			if(engine.sky !== sky && !engine.slide){ sky = engine.sky; chart.check(); }      // 换了命盘(转到位了再看)
		},
		afterPlace(ctx){
			arm.held = chart.locked();
			arm.pose(ctx);
			// 头一两帧球还摆在缺省的高度,量出头有多高才挪到头那里。照头一帧排,字会挪一遍、之后就留在挪到的地方:等球心对上头再排
			if(!(arm.inside && ctx.now < settled && arm.centreDist() > OFF_M)){
				arm.layout(ctx.now, again);      // 备的是另一种站法才一口气重排;平时头挪了、天转了都一小段一小段补
				again = false;
			}
			arm.layoutLens(ctx.now, ctx.lens > 1.04 ? lensAt.dir || ctx.gaze : null);
			if(ctx.lens <= 1.04){ lensAt.dir = null; }
			arm.tick(ctx.now);
		},
		beforeRender(p){
			if(p.pass === 'lens'){ lensAt.dir = p.dir; }
			arm.pass(p);
			if(p.pass === 'eyes' && chart.at){ const s = chart.services(); plate.step(chart.at.now, s && s.handle ? s.handle() : null, !!engine.sky && (engine.playing || Math.abs(engine.offset) > 1e-6), words); }
		},
		room: (veil)=>arm.room(veil),
		close(){ drag.cancel(); plate.drop(); drive.end(); arm.dispose(); held.dispose(); },
		// 换走了、留着不拆(见 keep.js):放回刚打开时的样子 —— 起盘那一刻、停着、没在量角、说的是太阳;引擎照旧由这里的钟管着,平面那边一笔不画
		rest(){
			drag.cancel(); plate.drop();
			engine.stop();
			if(engine.offset || engine.slide){ engine.setOffset(0); }
			Object.assign(engine, { back: 1, measure: null, pick: 'b:Sun', focus: false, hover: null });
			engine.moment(true);
			drive.goal = null; drive.inside = false; drive.stale = true;
			arm.spin = 0; arm.held = false; arm.lens = 1; arm.layoutLens(0, null); arm.home(); arm.stale = true;
			todo = null; ready = []; again = false;
		},
		// —— 捧在面前时怎么看 ——
		home: ()=>arm.home(),
		view(key){
			const to = presetOf(engine, key);
			if(!to){ return; }
			if(to.up !== engine.set.up){ chart.save({ up: to.up }); }      // 同桌面版:有几个看法连「哪头朝上」一起换
			arm.aim(to);
		},
		look3: ()=>({ pitch: arm.pose3().pitch, lon: arm.longitude }),
		lean(patch, ms){ if(patch.lon !== undefined){ arm.aimLon(patch.lon, ms); } else { arm.aim({ pitch: patch.pitch }, ms); } },
		face: (p)=>arm.aimAt(p),
		level: ()=>arm.flatten(),
		// —— 时刻 ——
		skyDown: (press)=>drag.down(press),
		tap(){ if(!engine.playing){ return false; } engine.stop(); return true; },
		settle(){ drag.cancel(); if(drive.seeking !== null){ drive.seek(drive.seeking, true); } },
		info: ()=>({ plate: !!(plate.mesh && plate.mesh.visible), plateText: plate.words.top, painted: plate.painted, dragging: drag.live }),
	};
}

// ---------- 简洁 ----------
function mountPlain(a, { scene, chart }){
	// 它要的底色挂到壳上:会话每帧来取,四周换成同一个底(见 three/sceneCare)
	const seen = {}, t = plainTarget(a, ()=>!a.disposed, (bg, fog)=>{ scene.background = bg; scene.fog = fog; }), undo = t.suspend(), shell = new THREE.Group();
	shell.scale.setScalar(1 / (Number(a.radius) || 100));
	shell.add(a.scene);
	scene.add(shell);
	const numbers = new NumberBatch(a, shell), adapter = t.inspect({ turn: chart.turn }), stand = new Stand(), V = new THREE.Vector3(), W = new THREE.Quaternion();
	let ready = null, turn = 0, head = null, spots = null;
	const eye = ()=>eyeOf(head || scene.position, scene.position, stand.psi), az = ()=>stand.facing(eye(), turn);
	const put = ()=>stand.write(shell.quaternion, turn);
	const aim = (pitch, to, ms)=>{ W.copy(shell.quaternion); turn = stand.look(eye(), pitch, to); if(ms){ stand.t = 1; stand.fly(W.clone(), stand.write(new THREE.Quaternion(), turn), ms); } put(); };
	const reach = (dir)=>V.set(dir[0], dir[1], dir[2]).applyQuaternion(shell.quaternion).applyQuaternion(scene.quaternion).multiplyScalar(scene.scale.x).add(scene.position);
	const POINTS = [['pn', 'pole', '北天极', 'Celestial pole'], ['en', 'ecliptic', '黄道极', 'Ecliptic pole'], ['ve', 'vernal', '春分点', 'Vernal point']];
	const pointOf = (ref)=>{ const row = POINTS.find((x)=>`p:${x[0]}` === ref), at = row && chart.centre() === 'geo' ? plainPreset(a, row[1]) : null; return at ? plainDir(at) : null; };
	const tidy = ()=>{ rowLabels(a, seen); asideMarks(a, seen); numbers.step(); };
	tidy();
	return {
		look: STYLE_PLAIN, engine: a, alive: ()=>!a.disposed, adapter, strings: t.strings, insideHide: t.insideHide, repaint: t.repaintLabels,
		warm(camera, renderer){ if(renderer.compile){ renderer.compile(scene, camera); } },
		// 灯要露着才算得进着色器:编的那一刻不藏
		prepare(ctx, camera, renderer, lax = false){
			if(!ctx){ return true; }
			if(!ready){ ready = compiling(renderer, scene, camera, undefined, lax); shell.visible = false; return false; }
			shell.visible = ready();
			return shell.visible;
		},
		beforeFrame(ctx){ tidy(); t.step(ctx); },
		// 春分点与黄道极此刻在哪边(化成平面盘从这里起)
		frame(){
			const at = (key)=>{ const p = plainPreset(a, key), d = p ? plainDir(p) : null; if(!d){ return null; } const v = reach(d); return { x: v.x - scene.position.x, y: v.y - scene.position.y, z: v.z - scene.position.z }; }, x = at('vernal'), z = at('ecliptic');
			return x && z ? axesFrom({ x: scene.position.x, y: scene.position.y, z: scene.position.z }, x, z, scene.scale.x) : null;
		},
		info: ()=>t.light.info(),
		afterPlace(ctx){
			head = ctx.head;
			if(ctx.mode === 'inside'){ stand.level(); if(turn || shell.quaternion.w !== 1){ turn = 0; put(); } return; }
			const held = chart.locked();
			stand.step(scene.quaternion, held, ctx.dt);
			if(!held && a.chartOpt && a.chartOpt['摄像机旋转']){ turn = wrapPi(turn + ctx.dt * SPIN); }      // 桌面版的「自动旋转」:头显里转的是这颗球
			if(stand.tilt || turn || stand.t < 1 || shell.quaternion.w !== 1){ put(); }
		},
		// —— 捧在面前时怎么看(同浑天仪,转的是这层壳)——
		home(){ stand.level(); turn = 0; put(); },
		view(key){ const to = plainPreset(a, key); if(to){ aim(to.lat, azOfLon(to.lon), FLY_MS); } },
		look3: ()=>({ pitch: Math.max(-90, Math.min(90, stand.pitch(eye()))), lon: plainLon(a, az()) }),
		lean(patch, ms){ if(patch.lon !== undefined){ aim(stand.pitch(eye()), plainAz(a, patch.lon), ms); } else { aim(patch.pitch, az(), ms); } },
		level(){ aim(eye().eps * 180 / Math.PI, az(), FLY_MS); },
		face(p){
			W.copy(scene.quaternion).multiply(shell.quaternion).invert();
			V.set(p[0], p[1], p[2]).sub(scene.position).applyQuaternion(W).normalize();
			aim(Math.max(-80, Math.min(80, Math.asin(Math.max(-1, Math.min(1, V.y))) * 180 / Math.PI)), Math.atan2(V.x, V.z), FLY_MS);
			return true;
		},
		// 「找」里点的(b: 星体、x: 四轴)→ 它自己认的那一套;极与春分点没有本体,只转过去
		spot: (ref)=>(/^[bx]:/.test(ref) ? { key: `p:${ref.slice(2)}`, id: ref.slice(2) } : null),
		point(ref){ const d = pointOf(ref); return d ? ()=>{ const v = reach(pointOf(ref) || d); return { x: v.x, y: v.y, z: v.z }; } : null; },
		spots(){
			const stamp = [a.chartObj, a.chartMode, getLang(), a.planetMap && a.planetMap.size, a.planetDisp, a.pctrMode].map((x)=>x || null);
			if(!spots || stamp.some((x, i)=>x !== spots.stamp[i])){
				// 换了中心,画着的是覆盖组里那几颗;地心时是命盘自己的星体(恒星不列:它的名牌指着就看得到)
				const seen = new Set(), name = (id)=>adapter.label({ key: `p:${id}`, id }).title, drawn = a.chartMode && a.chartMode !== 'geo' && a.pctrMode ? a.pctrMode.getPickables() : Array.from(a.planetMap ? a.planetMap.values() : []);
				drawn.forEach((o)=>{ const p = o && o.visible !== false && typeof a.planetOfNode === 'function' ? a.planetOfNode(o) : null; if(p && p.id !== undefined && p.id !== null){ seen.add(p.id); } });
				const axes = ['Asc', 'Desc', 'MC', 'IC'].filter((id)=>adapter.position({ key: `p:${id}`, id }));
				spots = { stamp, body: Array.from(seen).filter((id)=>!axes.includes(id)).map((id)=>({ ref: `b:${id}`, name: name(id) })), angle: axes.map((id)=>({ ref: `x:${id}`, name: name(id) })), point: POINTS.filter((x)=>pointOf(`p:${x[0]}`)).map(([id, , zh, en])=>({ ref: `p:${id}`, name: L(zh, en) })) };
			}
			return spots;
		},
		close(){ numbers.drop(); marksBack(a); shell.remove(a.scene); scene.remove(shell); undo(); if(a.wake && !a.disposed){ a.wake(2); } },
	};
}

export function createChartTarget({ main, renderer, alive = ()=>true }){
	const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(90, 1, 0.05, 1000);
	let cur = null, services = null, swap = null, centring = null, veil = null, outside = false, marked = -1e9, seat = null, stay = null;
	const chart = {
		fresh: true, at: null,
		look: ()=>(cur ? cur.look : (swap ? swap.to : main.state.look)),
		engine: ()=>(cur && cur.look === STYLE_ARMILLARY ? cur.engine : null),
		plain: ()=>(cur && cur.look === STYLE_PLAIN ? cur.engine : null),
		centre: ()=>(centring ? centring.to : main.state.centerMode || 'geo'),
		outside: ()=>outside,
		services: ()=>services,
		locked: ()=>!!(services && services.locked && services.locked()),
		picked: ()=>{ const s = services && services.selected ? services.selected() : null; return s ? s.key : null; },
		/** 桌面版组件本身;它手里那张盘(「解盘」页读的) */
		main: ()=>main,
		reply(){ const e = chart.engine(), a = chart.plain(); return (main.props && main.props.value) || (e && e.sky && e.sky.chartObj) || (a && a.chartObj) || null; },
		save: (patch)=>panel.save(patch),
		// —— 捧在面前时怎么看(见 viewpoints.js)——
		views: ()=>(cur ? viewsOf({ engine: chart.engine(), plain: chart.plain(), centre: chart.centre() }) : []),
		view(key){ if(cur && cur.view && outside){ free(); cur.view(key); } },
		pose: ()=>(cur && cur.look3 ? cur.look3() : null),
		lean(patch, first = false){ if(cur && cur.lean && outside){ if(first){ free(); } cur.lean(patch, first ? TOUCH_MS : 0); } },
		level(){ if(cur && cur.level && outside){ free(); cur.level(); } },
		// —— 时刻 ——
		seek(h, done){ if(cur && cur.drive){ cur.drive.seek(h, done); } },
		seeking: ()=>(cur && cur.drive ? cur.drive.seeking : null),
		lost: ()=>(cur && cur.drive ? cur.drive.lost : null),
		swapping: ()=>!!swap,
		retry(){ if(cur && cur.drive){ cur.drive.again(); } },
		/** 简洁画法「找」里有的 */
		spots: ()=>(cur && cur.spots ? cur.spots() : null),
		// 要一下子转过很多:先请画面暗一下(见 threeXR 的 dip);没有这一项就当场换
		dip: ()=>!services || !services.dip || services.dip(),
		say: (text, s = 4, redraw = false)=>{ if(services){ services.say(text, s); if(redraw){ services.refreshPanel(); } } },
		// 出了岔子要人知道的:菜单开着时提示板看不见,写在菜单最上面那一行
		tell: (text, s = 8)=>{ if(services){ (services.tell || services.say)(text, s); } },
		measuring: ()=>!!(chart.engine() && chart.engine().measure),
		setMeasure(on){ const e = chart.engine(); if(!e){ return; } if(services){ services.close(); } e.setMeasure(on); cur.arm.stale = true; if(on){ chart.say(L('点天上两处,量它们相距多少度', 'Pick two points to measure the angle between them'), 6); } },
		mark(ref){
			const e = chart.engine(), now = chart.at ? chart.at.now : 0;
			// 量角不开卡片;点过的放开,接着从它量起、再点它都行
			if(services){ services.close(); }
			if(!e || !e.measure || !e.where(ref)){ return; }
			const had = e.measure, last = had[had.length - 1], was = last ? e.where(last) : null;
			if((had.length < 2 && last === ref) || (was && now - marked < AGAIN_MS && gapBetween(was, e.where(ref)) < 0.5)){ return; }      // 同一处;或扳机抖成了两下
			marked = now;
			e.measure = (had.length > 1 ? [] : had).concat([ref]);
			cur.arm.stale = true;
			const m = measured(e);
			chart.say(m.length > 1 ? L(`相距 ${degMin(gapBetween(m[0], m[1]))}`, `${degMin(gapBetween(m[0], m[1]))} apart`) : L('再点一处', 'Now pick the second point'), 6);
		},
		// 开着的卡片说的是上一张盘里的一样东西,这张盘没有:收起来
		check(){ const t = services && services.selected ? services.selected() : null; if(t && cur && cur.adapter.holds && !cur.adapter.holds(t)){ services.close(); } },
		// 转过去看:打开它的卡片,把它转到面前。图上没画它 → false
		turn(ref){
			if(!cur || !services){ return true; }
			const far = cur.point ? cur.point(ref) : null, t = far ? null : (cur.spot ? cur.spot(ref) : { key: ref, ref }), where = far || (()=>(cur && t ? cur.adapter.position(t) : null)), at = where();
			if(!at && cur.spot){ chart.say(L('这张图上没有画它', 'It is not drawn on this chart')); return false; }
			if(t){ services.show(t); } else { services.close(); }
			if(!at){ return true; }
			// 从外面看:只有球在动,俯仰一起转到正对着人(桌面版也这样);站在里头天地不许歪,只左右转
			if(outside){ free(); if(cur.face([at.x, at.y, at.z])){ return true; } }
			services.lookAt(where);
			return true;
		},
		setLook(to){ if(!swap && (!cur || cur.look !== to)){ begin(to, null); } },      // cur 空着 = 换过去、换回来都没成:两颗都还能再点
		setCentre(key){
			if(key === chart.centre()){ return; }
			if(chart.measuring()){ chart.setMeasure(false); }
			if(services){ services.close(); }
			main.changeCenterMode(key);
			centring = { to: key, t: 0 };
		},
	};

	const free = ()=>{ if(services && services.unlock){ services.unlock(); } };      // 还锁着的话,转过去的下一帧又被转走
	const make = (look, later = false)=>{ const x = engineOf(main); return look === STYLE_ARMILLARY ? mountBall(x, { renderer, scene, chart, later }) : mountPlain(x, { scene, chart }); };
	// made = 会话开着时一段一段备好的那一份(见 stepSwap);没有 = 还没开场,一口气备好
	const mount = (look, made = null)=>{
		cur = made || make(look);
		chart.fresh = true;
		if(!made){ cur.warm(camera, renderer); }
		if(cur.room){ cur.room(veil); }      // 备着的工夫里房间那一档可能换过
		// 浑天仪自己画地面与远山,脚下那块半透明的板收起来;简洁画法照旧要它
		if(services && services.state){ services.state.ground = look === STYLE_PLAIN; }
	};
	// 开场:在加载画面后面一小步一小步备好,连着色器带贴图(见 pace、warmUp)。装不起来就抛错;半路不要了(模块关了、会话没了)也抛错 —— 备到一半的收干净
	const open = async (look, pace = createPace())=>{
		const next = make(look, true);
		try{
			if(next.room){ next.room(veil); }
			if(next.pictures){
				await pace.until(()=>!next.build());
				if(pace.shown && !pace.gone()){ await pace.hold(next.pictures(), PICTURE_MS); }
			}
			await pace.until(()=>!next.alive() || next.prepare(null, camera, renderer));
			pace.check();
			if(!next.alive()){ throw new Error(L('3D 星盘还没画好', 'the 3D chart isn’t ready yet')); }
		}catch(e){ next.close(); throw e; }
		mount(look, next);
		await warmUp(renderer, scene, { pace, strict: true, bare: true });
		pace.check();
	};
	const unmount = ()=>{ const c = cur; cur = null; if(c){ c.close(); } };
	const giveUp = ()=>{ const next = swap && swap.next; swap = null; if(next){ next.close(); } };
	const begin = (to, why)=>{
		if(services){ services.close(); }
		unmount();
		swap = { to, t: 0, back: !!why };
		centring = null;
		main.changeLook(to);
		if(why){ chart.tell(why, SWAP_S + 4); return; }
		chart.say(to === STYLE_ARMILLARY ? L('正在换成浑天仪…', 'Switching to the armillary sphere…') : L('正在换成简洁画法…', 'Switching to the plain look…'), SWAP_S);
	};
	// 换画法:宿主把旧的撤掉、新的挂上要几拍;到了就装进来,装不上就换回去
	const stepSwap = (dt)=>{
		swap.t += dt;
		const { to, back, wait } = swap;
		if(swap.next && !swap.next.alive()){ swap.next.close(); swap.next = null; }      // 备到一半宿主又换了引擎:从头备
		if(lookReady(main, to)){
			try{
				if(!swap.next){ swap.next = make(to, true); if(swap.next.room){ swap.next.room(veil); } }
				const { next } = swap;
				if(!next.prepare(chart.at, camera, renderer, back)){ return; }
				swap = null;
				mount(to, next); if(!back){ chart.say('', 0); } if(services){ services.refreshPanel(); }      // 换回来的:原因留着让人看完
			}catch(e){
				console.error('[沉浸] 换画法', e);
				giveUp(); unmount();
				if(!back){ begin(otherLook(to), failText(to)); }else{ chart.tell(STUCK()); if(services){ services.refreshPanel(); } }
			}
		}else if(swap.t > SWAP_S){ if(back || wait){ swap.t = 0; chart.tell(STUCK()); }else{ swap = null; begin(otherLook(to), failText(to)); } }
	};
	const STUCK = ()=>L('星盘画不出来:再点一次画法,或换到别的模块再回来', 'The chart will not draw. Tap a look again, or go to another module and back');
	const failText = (look)=>(look === STYLE_ARMILLARY ? L('浑天仪没能打开,换回简洁画法', 'The armillary sphere could not open; back to the plain look') : L('简洁画法没能打开,换回浑天仪', 'The plain look could not open; back to the armillary sphere'));
	const stepCentre = (dt)=>{
		centring.t += dt;
		const { to } = centring, x = engineOf(main), at = x && (x.getCenterMode ? x.getCenterMode() : x.chartMode) || 'geo';
		if(at === to){ centring = null; if(cur && cur.arm){ cur.arm.all = true; } if(services){ services.refreshPanel(); } return; }
		if((main.state.centerMode || 'geo') !== to && centring.t > 0.3 || centring.t > CENTRE_S){ centring = null; chart.tell(L('这个中心没算出来,仍看地心', 'That center could not be computed; staying with Earth')); if(services){ services.refreshPanel(); } }
	};

	let panel = createBallPanel(chart);
	// 停得住吗:只有浑天仪、看地心、没在换画法,画着的就是宿主手里那张盘
	const canRest = ()=>!!cur && cur.look === STYLE_ARMILLARY && cur.alive() && !swap && !centring && chart.centre() === 'geo' && cur.engine.centreKey === 'geo' && !!cur.engine.now && !!cur.engine.sky && cur.engine.sky.chartObj === chart.reply();
	const rest = ()=>{ services = null; cur.rest(); outside = false; seat = null; marked = -1e9; chart.at = null; panel = createBallPanel(chart); };
	// 叫醒以后:像刚装上那样再走一遍备料。线、字、着色器都在,多半两步就齐
	const rouse = async (pace = createPace())=>{
		chart.fresh = true;
		await pace.until(()=>!cur.alive() || cur.prepare(null, camera, renderer));
		pace.check();
		if(!cur.alive()){ throw new Error(L('3D 星盘还没画好', 'the 3D chart isn’t ready yet')); }
	};
	const ask = (name, none)=>(...a)=>(cur && cur.adapter[name] ? cur.adapter[name](...a) : none);
	const run = (name)=>(a)=>{ if(cur && cur[name]){ cur[name](a); } };
	return {
		chart,
		mount, open, close: ()=>{ giveUp(); unmount(); },
		canRest, rest, rouse, stayBy(s){ stay = s; },
		target: {
			get views(){ return cur && cur.look === STYLE_ARMILLARY ? BALL_VIEWS : null; },
			renderer, scene, camera, radius: 1, alive: ()=>alive() && (!cur || cur.alive() || !!swap),
			legible: { widthPx: 2.6, opacityFloor: 0.5 },
			wake: ()=>{}, suspend: ()=>(how)=>{ if(stay && stay.leave(how)){ return; } giveUp(); services = null; unmount(); },
			staying: ()=>!!stay && stay.staying(),
			inspect: ()=>({ pick: ask('pick', null), label: ask('label', { title: '' }), detail: ask('detail', null), position: ask('position', null), emptyPick: ask('emptyPick', null), select: ask('select'), act: ask('act'), figure: ask('figure', null), samples: ask('samples', null) }),
			strings: ()=>(cur ? cur.strings() : []),
			insideHide: ()=>(cur ? cur.insideHide() : []),
			repaintLabels: ()=>{ if(cur){ cur.repaint(); } },
			beforeFrame(ctx){
				outside = ctx.mode !== 'inside'; chart.at = ctx;
				if(swap){ stepSwap(ctx.real); }
				if(centring){ stepCentre(ctx.real); }
				// 宿主自己换掉了引擎(换命盘不会,出错重挂会):按当前的重新装
				if(cur && !cur.alive()){ const { look } = cur; unmount(); swap = { to: look, t: 0, wait: true }; }
				if(cur && cur.beforeFrame){ cur.beforeFrame(ctx); }
			},
			afterPlace(ctx){
				// 复位、换视角、重新居中都会重新认一次人在哪:球跟着摆平、正面朝人
				const now = (services && services.state && services.state.orbHead) || null;
				if(now !== seat){ seat = now; if(cur && cur.home){ cur.home(); } }
				if(cur && cur.afterPlace){ cur.afterPlace(ctx); }
			},
			beforeRender: run('beforeRender'),
			// 拇指点一下:走着就停住;没在走照旧换视角
			tap(){ if(!cur || !cur.tap || !cur.tap()){ return false; } if(services){ if(services.sounds){ services.sounds.play('pause'); } services.refreshPanel(); } return true; },
			hints: { get micro(){ const e = chart.engine(); return e && e.playing ? 'play' : 'view'; }, get more(){ return cur && !cur.skyDown ? 'plain' : 'chart3d'; } },      // 手势提示照实写
			skyDown: (press)=>(cur && cur.skyDown && !swap && !centring ? cur.skyDown(press) : null),
			onAway(){ if(cur && cur.settle){ cur.settle(); } },
			room(v){ veil = v; if(cur && cur.room){ cur.room(v); } },
			// 快放中,天钉着不动:锁定着的也先不跟(见 threeXR)
			still: ()=>!!(cur && cur.still && cur.still()),
			onStart(s){ services = s; if(s.state && cur){ s.state.ground = cur.look === STYLE_PLAIN; } },
			onView(id){ outside = id !== 'inside'; if(cur && cur.settle){ cur.settle(); } },
			get panel(){ return panel; },
			flat: ballSource(chart, ()=>cur),
			probe: { chartNames: ()=>(cur && cur.arm ? cur.arm.placed.map((h)=>`${h.g.id}|${h.a}|${h.s}`) : []), chart: ()=>({ look: chart.look(), centre: chart.centre(), swapping: !!swap, ...(chart.engine() ? { jd: chart.engine().jd, offset: chart.engine().offset, playing: !!chart.engine().playing, preset: chart.engine().set ? setOfLayers(chart.engine().set.layers) : null } : {}), ...(cur && cur.arm ? cur.arm.info() : {}), ...(cur && cur.info ? cur.info() : {}), ...(cur && cur.look3 && outside ? { pose: cur.look3() } : {}) }) },
		},
	};
}
export { rememberLook, STYLE_ARMILLARY, STYLE_PLAIN };
