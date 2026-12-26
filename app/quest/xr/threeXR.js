// 沉浸模式:三个模块共用的一套头显会话 —— 手与手柄、放大镜、指向与信息卡、摘星、菜单面板、提示。内容(星盘、天球、天空)由模块给。
//
// 两种内容(target.kind):
//   'ball'(缺省)3D 星盘 / 主限法天球:同一个 three.js 场景,不复制、不改桌面版组件。整个场景由这里缩放、转动、挪位,退出原样还原。
//     站在球心(默认):天球放大成半径约 4 米、球心对准使用者的头,脚下一片半透明的地面;
//     捧在面前:天球缩成约 1.1 米直径,悬在当前朝向的正前方、略低于视线,看整体结构。
//   'sky' 天文馆:真实大小的地面与无穷远的天空,这里不碰场景,每帧把「该怎么摆」(pose)交给 target.place。
//     站在地面:转身 = 内容绕着头转,脚边那块地钉在房间里不动;从外面看:面前一颗天球。
//
// 换视角:A 或 X 键,也可在面板「视角」里点;走进面前的球里也会换成站在里头。
// 要改什么都在「菜单」面板里:平时只在视线下方露一个小把手,扳机(或手势一捏)点它或按 B / Y 打开,面板在视线下方、不挡天空。
// 摇杆:站在里头时左右一推转 30°(分段转向,整片天空连续转动易晕),从外面看时平滑转;上下 = 放大镜 / 球的大小。
// 指向与查看(模块交 target.inspect() 时):射线指着星体 → 准星 + 名牌;扳机 → 旁边展开全息信息卡(全部数据);
// 同一颗连按两下扳机 → 锁定:转过去把它摆在视野正中央并一直跟着(播放时它动,跟着转);再按解除。
// 退出(面板里「退出沉浸」点两下)后渲染状态原样还原。
//
// target(除 renderer / scene / camera 外都可以不给):
//   { renderer, scene, camera, radius, kind, suspend?(), wake?(n), alive?(), inspect?(), strings?(), legible?, insideHide?(), repaintLabels?() }
//   views:{ [id]: 见 three/views.js },firstView,startYaw:'head' | 'fixed'(进来时要不要把正面转到人面前),floor:脚下那片圆地面
//   place(pose):kind 'sky' 必给。pose = { view, mode, yaw, q, origin:{x,z}, head:{x,y,z}, ball:{x,y,z,r} | null }(米,逐帧同一个对象)
//   每帧:beforeFrame(ctx)(走时刻)→ place → afterPlace(ctx)(摆好、还没挑星)→ beforeRender / afterRender(pass)(镜子、两眼各一次)
//     ctx = { now, dt, real, away, xrFrame, refSpace, head, gaze, headUp, view, mode, yaw, q, origin, ball, lens, frames }
//     pass = { pass:'lens' | 'eyes', width, height, pxPerRad, fovDeg, dir, up, lens, camera }
//   onStart(services)、onEnd()、onView(id, prev)、onAway()、onBack()、onStruggle()、room(veil)(看不看房间变了:null / .62 / 0)
//   still() —— true = 快放中,星空钉着不动(锁定着也先不跟着转)
//   flat(化成平面盘要的那一片天,见 flat/source.js;有它,services.flat 就开得了盘)、
//   tap()(拇指点一下)、micro(ev)、stick({ x, y, dt }) —— 返回 true = 接下了;orreryOpen() —— 面前摆着模型,把手与提示让到下面
//   skyDown(press) → null | { claim?, move(ray, dt, point), up(cancelled) → 松手不再当点选 }
//   panel:{ toggles, labels, space, session, pages, shown, owns, act, slide(见 panelController) },hints:{ extra(), micro, more },probe:{ read(), … }
import * as THREE from 'three';
import { createHandGestures, lensZoom } from './handGestures';
import { createMicroGestures, countMicro, hasMicro } from './microGestures';
import { createPalmGuard } from './palmGuard';
import { createThumbSlide } from './thumbSlide';
import { xrProbe, attachProbe, cardProbe } from './xrProbe';
import { magnetPick } from './magnet';
import { createSounds, readSoundPref, writeSoundPref } from './xrFx';
import { readSticks, dz, pulse, sessionVisible, pumpWindowFrames, XR_FOVEATION } from './xrSupport';
import { watchFocus } from './focus';
import { renderScaleFor, createQualityGovernor } from './quality';
import { isRelayedSession, replayInputSources } from './sessionKeeper';
import { createPace } from './pace';
import { maxAniso, warmUp } from './warmUp';
import { pinPrograms } from './keep';
import { timed } from './slowLog';
import { hintClear } from './hudLayout';
import { lensFactor, readLensSize, writeLensSize, lensItems } from './lensPref';
import { L, onLangChange } from '../questI18n';
import { createInspector } from './inspector';
import { CARD_M, CARD_W, CARD_H, cardStopsToss, hitCard } from './holo';
import { threeHands } from './handShape';
import { STEADY_FRAMES, canSeeRoom, roomSteady, roomVeil } from './roomView';
import { v3, sub, add, scale as vscale, norm, len as vlen, cross, dot, qmul, qnorm, qyaw, qarc, qslerp, qangle, qlevel, ease, QI } from './vecMath';
import { createLegibility } from './legible3';
import { watchChartScript } from '../../utils/chartDrawGuard';
import {
	PANEL_W, PANEL_H, PANEL_M, HANDLE_W, HANDLE_H, HANDLE_M, HINT_W, HINT_H, HINT_M,
	PANEL_POSE, HANDLE_POSE, HINT_POSE,
	drawPanel, drawHandle, drawHint, hintText, microHintText, moreHintText, panelPose, yawOfForward, onPanelBody, hitPanel, gazeNear, TURN_ID, GRAB_ID, BAR,
} from './xrPanel';
import { createPanelController } from './panelController';
import { createFade, WARM_HOLD, WARM_IN, WARM_OUT } from './fade';
import { blackBall, canvasPlane, castRay, disposeMesh, groundDisc, putDot, rayLine, reticle, skyDot } from './three/planes';
import { createFistTurn, createTurnGlide, curl } from './turning';
import { armRay, createPanelDrag, stayAt, stayOf } from './panelDrag';
import { handDots, handFx } from './three/handFx';
import { createHolding } from './three/holding';
import { createHud } from './three/hud';
import { createLens, lensFov } from './three/lens';
import { createLensAim } from './three/lensAim';
import { createFlatDoor, calmMotion } from './flatDoor';
import { createQuads } from './three/quads';
import { createSceneCare } from './three/sceneCare';
import { createStrum } from './three/strum';
import { readEyes } from './three/eyes';
import { pickCache } from './three/pickCache';
import { VIEW_INSIDE, ballAt, headingOf, otherView, outsideRadius, pivotOrigin, resolveViews, wrapPi } from './three/views';

export { VIEW_INSIDE, VIEW_ORB } from './three/views';
export { handDots } from './three/handFx';
export { HELD_SIZE, heldFigures } from './three/heldFigures';
export { applyLabelSides } from './three/sceneCare';

const BLEND_SECONDS = 0.5;   // 走进球里时,球从捧着的大小胀到四周的过渡
const LEGIBLE_FRAMES = 20;   // 粗线 / 名牌放大多久对一次账
const WARM_MS = 500;         // 换模块:面板、手、射线这些进来之前最多备这么久(加载画面还画着)
const DEFAULT_HEAD = new THREE.Vector3(0, 1.5, 0);   // local-floor:原点在开场时脚下,站姿视线约 1.5 米;首帧后换成实测头位
const HEAD_MIN_Y = 0.5;          // 头位低于这个高度先不采信(还没戴好、位姿没更新);坐姿视线也在 1 米上下
const HEAD_FALLBACK_FRAMES = 90; // 等了这么多帧(约 1 秒)头位还是很低(席地而坐等):照实采信,不让球心一直悬在默认高度
const FWD = new THREE.Vector3(); // 每帧取朝向用的临时向量(不在帧循环里反复新建)
const SNAP = Math.PI / 6;        // 分段转向一步 30°
const BALL_BRISK = 1.8;          // 从外面看:转的是面前一颗球,不带着人转,握拳转它可以比站在里头快这么多倍
const SNAP_ON = 0.6;
const SNAP_OFF = 0.3;
const LENS_STEP = 1.6;           // 拇指前划一下放大镜放大这么多倍(从关着划一下 = 1.6 倍)
const BALL_STEP = 1.25;          // 从外面看:前划一下球放大这么多
const FACE_TAU = 0.11;           // 替人转过去(找到一颗星)的快慢
const FACE_SECONDS = 6;
const FACE_DONE = 0.004;         // 弧度:差这么点就算到了
const DIP_TURN = Math.PI / 6;    // 替人转的超过这么多:暗一下、当场转到(见 turnShare)
const DIP_GAP_S = 1;             // 锁定跟随:暗过一次,要安稳跟上这么久才许再暗
const FADE_ORDER = 1e9;          // 进出沉浸的黑盖住一切
const DIP_ORDER = 9995;          // 转之前的那一下只盖天地与放大镜:信息卡、面板、射线、手(9998 起)留着,眼前有东西不动才不晕
const HOLD_LOST_FRAMES = 10;     // 捏着的手连着这么多帧跟不到:这一捏作废
const HINT_SECONDS = 12;
const AWAY_TURN = 50 * Math.PI / 180, BACK_TURN = 40 * Math.PI / 180;      // 板在身后:水平转开这么多算走开,转回这么多以内算又在眼前(两个数隔开,不来回跳)
const AWAY_FAR = 1.8, BACK_FAR = 1.6, AWAY_SHOW_S = 0.5;
const REFRESH_FRAMES = 12;       // 面板内容每隔这么多帧比一次指纹(高倍速播放时不至于每几帧就重传整张贴图)
const RUN_REFRESH_FRAMES = 36;   // 时间走着:一秒两回就够看,字一直在跳反而看不清
const BANNER_GAP_S = 0.1;        // 拖动中连着变的说明:提示板(大画布 + 合成层重传)最多隔这么久重画一次
const LENS_PICK_S = 0.028;       // 天文馆:镜心对着谁,隔这么久才挑一次(一次要比整张星表)
const XR_NEAR = 0.05;
const XR_FAR = 1000;
const ORRERY_HANDLE = { ...HANDLE_POSE, drop: 0.72 };      // 面前摆着模型:把手与提示让到下面
const AIM_REST_S = 0.2;
const OPENED_M = 0.055;         // 拇指尖与食指尖分到这么开 = 手张开过
const FIST_LATE_MS = 600;       // 点开一张卡以后这么快就认出是攥拳:卡片收回
const SLOP_PINCH = Math.cos(3.5 * Math.PI / 180), SLOP_FIST = Math.cos(2 * Math.PI / 180);      // 空手抓菜单:捏下、攥紧时射线自己会滑一点,滑过这么多才算在挪
const LAND_S = 0.3;
const PANEL_FAR = 1.2;           // 菜单原来摆在多远
const FIST_BOARD_MS = 500;       // 攥拳前这么久以内射线还落在菜单上:抓的是菜单
const PRESS_SOON_S = 0.06;      // 空手点星:捏下后等这么久才办
const PAST_COS = Math.cos(3 * Math.PI / 180);      // 射线离选中的那颗这么近:卡片按钮挡在中间也算指着星
const PRESS_LOOK_S = 0.4;       // 按下时往回看这么久:这段里指着最久的那颗才是人要的……
const PRESS_JERK_S = 0.06;      // ……最后这一点已经被捏合带歪了……
const PRESS_EMPTY_S = 0.14;     // ……离开它这么久、什么也没指着 = 就是要点空处
const PRESS_STEADY_S = 0.07;    // ……至少指过这么久……
const PRESS_SLIP_HAND = Math.cos(12 * Math.PI / 180);      // ……射线离它没过这么多(空手 / 手柄)
const PRESS_SLIP = Math.cos(5 * Math.PI / 180);
const LENS_CARD_GAP = 1.5;      // 放大镜开着:信息卡让到镜框外头再空几度;镜子再大也不让到眼角外去
const LENS_CARD_MAX = 20;
const ORRERY_HINT = { ...HINT_POSE, drop: 0.62 };

// 当前有没有用手(手势追踪的输入源带 hand)
export function usingHands(session){
	for(const src of (session && session.inputSources) || []){
		if(src && src.hand){
			return true;
		}
	}
	return false;
}

// opts.warm = 这一套刚叫醒(见 keep.js):贴图、着色器都在,不必照加载画面的节拍慢慢备,渐亮也短
// opts.view 开场视角(缺省 = target.firstView,再缺省 = 站在球心);opts.panel = 应用给面板的 { getState, act, bindExit }(没有就只有视角 / 地面 / 复位 / 退出)
export async function enterThreeXR(target, { xr = navigator.xr, onEnd, onStarted = null, notice = '', view = null, warm = false, panel: app = null } = {}){
	const { renderer, scene, camera } = target;
	const radius = Number(target.radius) > 0 ? Number(target.radius) : 300;
	const sky = target.kind === 'sky';
	let viewsGiven = target.views, VIEWS = resolveViews(viewsGiven);
	const startYawFixed = target.startYaw ? target.startYaw === 'fixed' : sky;
	const hasFloor = target.floor === undefined ? !sky : !!target.floor;
	const alive = ()=>typeof target.alive !== 'function' || !!target.alive();
	if(!alive()){
		throw new Error(L('模块已关闭', 'this page was closed'));
	}
	const session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'layers'] });
	if(!alive()){
		// 等授权的时候模块已被卸掉(渲染器释放、上下文丢了):会话关掉,不往一个死渲染器上挂
		try{ await session.end(); }catch(e){ /* 已结束 */ }
		throw new Error(L('模块已关闭', 'this page was closed'));
	}
	// 模块的钩子:出错只记一次、不影响会话(装好的应用里会话一断,整个应用就关了)
	const failed = new Set();
	const hook = (name, a, b)=>{
		const f = target[name];
		if(typeof f !== 'function'){
			return undefined;
		}
		try{
			return f.call(target, a, b);
		}catch(e){
			if(!failed.has(name)){ failed.add(name); console.error(`[沉浸] ${name}`, e); }
			return undefined;
		}
	};
	const mine = target.panel || null;      // 模块自己的面板项
	const ask = (key, fallback, arg)=>(mine && typeof mine[key] === 'function' ? mine[key](arg) : fallback);
	const saved = {
		position: scene.position.clone(),
		quaternion: scene.quaternion.clone(),
		scale: scene.scale.clone(),
		matrixAutoUpdate: scene.matrixAutoUpdate,
		xrEnabled: renderer.xr.enabled,
		autoClear: renderer.autoClear,
		clear: null,        // 底色(模块换过底色才动,见 paintBack)
		// three 的 setSession 在记下画布尺寸之前就挂上了自己的结束处理:开场在那之前失败(显卡上下文切不过去),
		// 它收尾时会 setPixelRatio(null)、setSize(0, 0) —— 退回平面后画布是 0×0。开场失败时按这里的值放回
		pixelRatio: typeof renderer.getPixelRatio === 'function' ? renderer.getPixelRatio() : null,
		size: typeof renderer.getSize === 'function' ? renderer.getSize({ x: 0, y: 0, set(x, y){ this.x = x; this.y = y; return this; } }) : null,
		// XR 每帧把头显位姿与投影写进模块相机(three 的 updateUserCamera),近远裁剪面也从它读:退出时原样放回
		cam: {
			position: camera.position.clone(),
			quaternion: camera.quaternion.clone(),
			fov: camera.fov,
			zoom: camera.zoom,
			aspect: camera.aspect,
			near: camera.near,
			far: camera.far,
		},
	};
	// 近裁剪面:模块相机按平面画面定(主限法天球 ≥ 0.5,随球半径到数米),头显里面板 / 把手 / 天球都在几米内会被裁掉
	camera.near = XR_NEAR;
	camera.far = XR_FAR;
	// 模块自己的渲染循环与补间在沉浸时停下(头显的帧循环每帧照画;窗口的 rAF 在沉浸时未必跑)
	const resume = typeof target.suspend === 'function' ? target.suspend() : null;
	// 窗口的逐帧回调由头显帧循环代为推进(播放方向的补间、名牌重画靠它;沉浸时窗口那边不跑)
	const winFrames = pumpWindowFrames();
	// 系统菜单盖上来:手与射线 three 自己会藏;正播着的一段停住、正捏着的作废,收掉以后接着走
	let started = false;         // onStart 叫过了
	let awayTold = false;
	const tellAway = (away)=>{
		if(winFrames){ winFrames.hold(away); }
		if(!started || away === awayTold){ return; }
		awayTold = away;
		if(away){ cancelHolds(); forgetDowns(); }
		hook(away ? 'onAway' : 'onBack');
	};
	const focus = watchFocus(session, { onAway: ()=>tellAway(true), onBack: ()=>tellAway(false) });
	const firstView = VIEWS[view] ? view : (VIEWS[target.firstView] ? target.firstView : (VIEWS[VIEW_INSIDE] ? VIEW_INSIDE : Object.keys(VIEWS)[0]));
	const state = {
		view: firstView, userScale: 1, ground: hasFloor, orbHead: null, orbYaw: 0,
		q: { ...QI },       // 内容朝向(四元数):平时只有偏航;锁定时整个转过来把选中的星摆到视野中央,解锁后慢慢摆正
		lockDir: null,      // 锁定时星要待的方向(站在里头:锁定那一刻的视线方向)
		lens: 1,            // 放大镜倍数(1 = 关)
		blend: null,        // 走进球里的过渡 { pos, scale, t }
		face: null,         // 正替人转过去的那一个 { at, done, dir, left }
		// 只有 sky 用:yaw = q 绕竖直轴的那一份,origin = 脚边那块地钉在房间里的哪一点,ball = 从外面看时那颗球(米)
		yaw: 0, origin: { x: 0, z: 0 }, ball: null,
	};
	let stay = null;        // 菜单被人挪过:下回打开、叫过来都照这个摆(相对人面对的方向,见 panelDrag)
	const viewNow = ()=>VIEWS[state.view];
	// 模块半路换了一套站法(星盘的两种画法锁定办法不同):跟着换;原来站的那种没有了,就站到里头
	const syncViews = ()=>{
		const given = target.views;
		if(given === viewsGiven){ return; }
		viewsGiven = given;
		VIEWS = resolveViews(given);
		state.lockDir = null;
		if(!VIEWS[state.view]){
			const ids = Object.keys(VIEWS);
			setView(ids.find((k)=>VIEWS[k].near) || ids[0]);
		}
		ctl.refresh();
	};
	const head = DEFAULT_HEAD.clone();
	let headMeasured = false;
	let ending = false;
	let closing = null;
	const endSession = ()=>{
		if(!ending){
			ending = true;
			closing = Promise.resolve().then(()=>session.end()).catch(()=>{ /* 已在结束中 */ });
			// 2 秒后会话还在(退出没生效):画面接着走、渐亮回来,不把人困在停住的画面或黑屏里
			setTimeout(()=>{ if(!ended){ ending = false; fade.reveal(); } }, 2000);
		}
		return closing || Promise.resolve();
	};
	// 开场失败要报错交还时:先等会话真关掉、结束事件派发完(最多 1 秒),免得调用方立刻再进时旧会话还没结束、新请求被拒;
	// 结束事件里 three 自己的收尾(改画布尺寸)排在我们的监听之后 —— 浏览器原生派发时每个监听返回后都清一遍微任务,
	// 微任务会插在我们的监听与 three 的之间:要等「整次派发」完,只能隔一拍宏任务(end() 兑现也可能早于结束事件)
	let gaveUpWaiting = false;
	const nextTask = ()=>new Promise((r)=>{ setTimeout(r, 0); });
	const endAndWait = ()=>{
		let t = null;
		return Promise.race([Promise.all([endSession(), finished]).then(nextTask), new Promise((r)=>{ t = setTimeout(()=>{ gaveUpWaiting = true; r(); }, 1000); })]).then(()=>clearTimeout(t));
	};
	// 开场失败、会话收完尾之后:画布尺寸放回进入前(见 saved.pixelRatio)
	const restoreCanvas = ()=>{
		if(renderer.xr.isPresenting || !alive()){
			return;
		}
		if(saved.pixelRatio && typeof renderer.setPixelRatio === 'function'){
			renderer.setPixelRatio(saved.pixelRatio);
		}
		if(saved.size && saved.size.x > 0 && saved.size.y > 0 && typeof renderer.setSize === 'function'){
			renderer.setSize(saved.size.x, saved.size.y, false);
		}
		// 改画布尺寸会清掉画面:按需渲染的模块此时已停帧,补画两帧
		if(typeof target.wake === 'function'){
			target.wake(2);
		}
	};

	// —— 头 ——
	const xrCam = ()=>(renderer.xr.getCamera ? renderer.xr.getCamera() : null);
	let lastYaw = 0;
	const yawOfHead = ()=>{
		const cam = xrCam();
		if(!cam || !cam.getWorldDirection){
			return lastYaw;
		}
		const f = cam.getWorldDirection(FWD);
		if(Math.hypot(f.x, f.z) < 0.2){
			return lastYaw;   // 仰望天顶 / 俯看脚下时水平朝向不稳:沿用上一次的
		}
		lastYaw = yawOfForward(f.x, f.z);
		return lastYaw;
	};
	// 两眼正中(three 的头显相机在开画之前停在左眼上,差三厘米:镜子与名牌会偏一点)
	const mid = { x: 0, y: 0, z: 0 };
	const eyeMid = ()=>{
		const cam = xrCam();
		if(!cam || !cam.position){
			return null;
		}
		const c = cam.cameras;
		if(c && c.length === 2 && c[0].position && c[1].position){
			const a = c[0].position;
			const b = c[1].position;
			mid.x = (a.x + b.x) / 2; mid.y = (a.y + b.y) / 2; mid.z = (a.z + b.z) / 2;
			return mid;
		}
		return cam.position;
	};
	const headNow = ()=>{
		const p = eyeMid();
		return p && p.y > HEAD_MIN_Y ? p : head;
	};
	const camV = ()=>{ const h = headNow(); return v3(h.x, h.y, h.z); };
	const gazeDir = ()=>{
		const cam = xrCam();
		if(!cam || !cam.getWorldDirection){
			return null;
		}
		const f = cam.getWorldDirection(FWD);
		return norm(v3(f.x, f.y, f.z));
	};
	// 水平朝着哪里(单位向量)
	const flatGaze = ()=>{ const y = yawOfHead(); return v3(-Math.sin(y), 0, -Math.cos(y)); };
	const poseReady = ()=>!sky || headMeasured;      // 天文馆:位姿没到之前把手与提示先不出(不在脚底原点闪一下)

	// —— 视角与朝向 ——
	const endFace = (ok)=>{
		const f = state.face;
		state.face = null;
		if(f && f.done){ try{ f.done(ok); }catch(e){ /* 模块那边的事 */ } }
	};
	const turnBy = (a)=>{ state.q = qnorm(qmul(qyaw(a), state.q)); };
	// 人自己转(摇杆、拇指划、面板):解除锁定,不再替他转
	const turnByHand = (a)=>{
		if(flatOn()){ return; }      // 面前开着平面盘:天在后头暗着,转它看不见
		endFace(false);
		if(ins){ ins.unlock(); }
		turnBy(a);
	};
	// 一格一格转(拇指划、菜单里的左转右转):慢慢转过去,不是一跳
	const glide = createTurnGlide();
	const turnSoft = (a)=>{
		endFace(false);
		if(ins){ ins.unlock(); }
		glide.add(a);
	};
	// 往哪边转一格:dir 1 = 人往右转(与摇杆往右推同向);从外面看 = 球往右转
	const turnStep = (dir)=>{ if(flatOn()){ return; } turnSoft((viewNow().near ? 1 : -1) * dir * SNAP); sounds.play('snap'); };
	// 换视角 / 复位:天球朝向对准人当前面对的方向(转过身再切视角,星盘的正面仍在面前);捧在面前的球摆到当前正前方
	const faceUser = ()=>{
		const y = yawOfHead();
		state.q = qyaw(y);
		state.orbYaw = y;
		const h = headNow();
		state.orbHead = new THREE.Vector3(h.x, h.y, h.z);
	};
	// 头位改成现在的位置(走动过之后再站到球心:球心回到头上)
	const remeasureHead = ()=>{
		const p = eyeMid();
		if(headMeasured && p && p.y > 0.05){
			head.set(p.x, p.y, p.z);
		}
	};
	// 从外面看的那颗球摆到人面前、恢复原来大小(只有 sky)
	const putBall = ()=>{
		const v = viewNow();
		const c = ballAt(headNow(), yawOfHead(), v.dist, v.drop);
		state.ball = { x: c.x, y: c.y, z: c.z, r: v.radiusM };
	};
	const sizeBall = (k)=>{
		const v = viewNow();
		if(state.ball){
			state.ball.r = outsideRadius(v, state.ball.r * k, vlen(sub(state.ball, headNow())));
		}else{
			state.userScale = Math.min(v.scaleMax, Math.max(v.scaleMin, state.userScale * k));
		}
	};
	const zoomLens = (f)=>{
		const { lens: cfg } = viewNow();
		state.lens = cfg ? Math.min(lensTop(cfg), Math.max(1, f)) : 1;
	};
	// 放大镜能开到多大:一个数,或逐帧问(锁着一颗行星时能一直推到看得清圆面;松开了就慢慢退回来)
	const lensTop = (cfg)=>(typeof cfg.max === 'function' ? cfg.max() : cfg.max);
	const stepLensTop = (dt)=>{ const { lens: cfg } = viewNow(); if(cfg && typeof cfg.max === 'function' && state.lens > lensTop(cfg)){ state.lens = Math.max(lensTop(cfg), state.lens * Math.exp(-dt * 5)); } };
	const setView = (v, { keepRotation = false } = {})=>{
		if(!VIEWS[v] || v === state.view){
			return;
		}
		const prev = state.view;
		endFace(false); glide.stop();      // 还没转完的那一格作罢:不然摆正了又接着转
		state.view = v;
		state.userScale = 1;
		state.lens = 1;
		state.blend = null;
		if(sky){
			state.q = qyaw(headingOf(state.q));
			state.ball = null;
			if(!viewNow().near){ putBall(); }
		}else{
			if(viewNow().near){ remeasureHead(); }
			if(keepRotation){
				const h = headNow();
				state.orbHead = new THREE.Vector3(h.x, h.y, h.z);
			}else{
				faceUser();
			}
		}
		if(ins){ ins.unlock(); }
		repaintHint(true);
		hook('onView', v, prev);
	};
	const swapView = ()=>{
		if(flatOn()){ flat.back(); return; }      // 看着平面盘时,A / X 与拇指点一下是「回去」
		setView(otherView(VIEWS, state.view));
		ctl.refresh();
	};
	// 走进面前的球里:换成站在里头。星盘与天球从现在的大小与位置胀到四周(不跳)
	const walkIn = ()=>{
		const from = sky ? null : { pos: v3(scene.position.x, scene.position.y, scene.position.z), scale: scene.scale.x, t: 0 };
		setView(otherView(VIEWS, state.view), { keepRotation: true });
		state.blend = from;
		placeHandle(true);
	};
	const anchorFloor = ()=>{ const h = headNow(); state.origin.x = h.x; state.origin.z = h.z; };
	const resetView = ()=>{
		endFace(false); glide.stop();
		stay = null;      // 菜单也回原来的地方
		if(flatOn()){ flat.recenter(); }
		if(ins){ ins.unlock(); }      // 还锁着的话,摆正的下一帧又被转走
		state.userScale = 1;
		state.lens = 1;
		if(!sky){
			headMeasured = false;   // 头位重测(走动过、坐下站起后,球心回到头上)
			faceUser();
			return;
		}
		state.yaw = startYawFixed ? 0 : yawOfHead();
		state.q = qyaw(state.yaw);
		anchorFloor();
		if(!viewNow().near){ putBall(); }
	};

	// 不随天球缩放的东西(面板、射线、手、提示)放在与 scene 平级的根里,渲染时叠画
	const overlay = new THREE.Scene();
	// 脚下的地面例外:它要被球上的东西挡住,得与场景在同一遍里画(两遍之间深度不留,见画帧那里)。摆在哪自己定,不跟着场景缩放转动
	const ground = groundDisc();
	ground.renderOrder = 1e6;      // 场景里别的都画完了再画它
	ground.matrixWorldAutoUpdate = false;
	if(hasFloor){ scene.add(ground); }
	let lensSize = readLensSize();   // 放大镜大小(四档,存本机)
	// 渐暗 / 渐亮(见 fade.js):叠画层里套在头上的黑色小球,画在最上面;换模块时先渐暗再退出
	const fade = createFade(warm ? { hold: WARM_HOLD, fadeIn: WARM_IN } : {});
	// 手势音效(面板可关);进沉浸这一下先建好声音上下文
	let soundOn = readSoundPref();
	const sounds = createSounds({ enabled: ()=>soundOn });
	sounds.prime();
	let fadeMesh = null;
	if(THREE.SphereGeometry && THREE.MeshBasicMaterial && THREE.Mesh){
		// 半径取大(关了深度测试、最后画,多大都盖满):开场头一帧头显位姿还没写进相机,按缺省头位摆也罩得住坐着的人
		fadeMesh = blackBall(20, { transparent: true, opacity: fade.alpha }, FADE_ORDER);
		overlay.add(fadeMesh);
	}
	let dip = false;                 // 上一帧有人要暗着(见 turnShare)
	const stepFade = (dt)=>{
		const a = fade.step(dt, dip, !warm || headMeasured);
		dip = false;
		if(!fadeMesh){
			return;
		}
		fadeMesh.renderOrder = a > fade.alpha ? DIP_ORDER : FADE_ORDER;
		fadeMesh.material.opacity = a;
		fadeMesh.visible = a > 0.002;
		const h = headNow();
		if(h && fadeMesh.position && fadeMesh.position.set){ fadeMesh.position.set(h.x, h.y, h.z); }
	};
	// 能透视的会话里 three 的底色总是透明的:先垫一层黑 —— 不看房间 = 全黑,压暗 = 半透,全亮 = 不垫(见 roomView)。
	// 不走混合、直接写颜色与透明度,排在所有东西之前
	let backdrop = null;
	let under = null;
	if(canSeeRoom(session) && THREE.NoBlending !== undefined){
		backdrop = blackBall(0.6, { blending: THREE.NoBlending }, -1e6);
		under = new THREE.Scene();      // 单独一层先画:模块自己的场景会缩放、转动
		under.add(backdrop);
	}
	let veilTold;                    // 上回告诉模块的(undefined = 还没说过)
	const stepBackdrop = ()=>{
		const v = roomVeil(session);
		if(v !== veilTold){
			veilTold = v;
			hook('room', v);
		}
		if(!backdrop){ return; }
		backdrop.visible = v !== 0;
		backdrop.material.opacity = v === null ? 1 : v;
		const h = headNow();
		if(h){ backdrop.position.set(h.x, h.y, h.z); }
	};
	// 模块换了底色:沉浸里没有「底图」,纯色照用;渐变底图只在浅色时取雾的颜色(深色字配黑底看不见),深色就是黑
	const paintBack = (bg, fog)=>{
		const c = bg.isColor ? bg : (fog && fog.color);
		if(!c || typeof renderer.setClearColor !== 'function' || !THREE.Color){ return; }
		if(!bg.isColor && 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b < 0.1){ return; }
		if(!saved.clear && renderer.getClearColor){ saved.clear = { color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha() }; }
		renderer.setClearColor(c, 1);
		if(backdrop){ backdrop.material.color.copy(c); }
	};
	const ctl = createPanelController({
		app,
		local: {
			view: ()=>[
				...Object.keys(VIEWS).map((k)=>({ id: `view:${k}`, label: VIEWS[k].label(), active: state.view === k })),
				{ id: 'view:reset', label: L('复位', 'Reset'), active: false },
			],
			toggles: ()=>[
				...(hasFloor ? [{ id: 'local:ground', label: L('脚下地面', 'Floor'), on: state.ground }] : []),
				{ id: 'local:sound', label: L('手势音效', 'Sounds'), on: soundOn },
				...(ask('toggles') || []),
			],
			...(mine && mine.labels ? { labels: ()=>mine.labels() } : {}),
			...(mine && mine.space ? { space: ()=>mine.space() } : {}),
			...(mine && mine.pages ? { pages: (tab, base)=>mine.pages(tab, base) } : {}),
			...(mine && mine.shown ? { shown: (tab, again)=>mine.shown(tab, again) } : {}),
			...(mine && mine.fresh ? { fresh: ()=>mine.fresh() } : {}),
			...(mine && mine.typing ? { typing: ()=>mine.typing() } : {}),
			...(mine && mine.slide ? { slide: (id, v, phase)=>{ if(phase === 'start' && flat){ flat.yields(id, ()=>{}); } mine.slide(id, v, phase); } } : {}),
			session: ()=>ask('session', session),
			lens: ()=>lensItems(lensSize),
			owns: (id)=>id.startsWith('view:') || id.startsWith('lens:') || !!ask('owns', false, id) || id.startsWith('local:'),
			act: function go(id){
				// 面前开着平面盘:要用天空的那几样先放回天空再办
				if(flat && flat.yields(id, ()=>{ go(id); ctl.refresh(); })){ return; }
				if(ask('owns', false, id)){
					mine.act(id);
				}else if(id.startsWith('lens:')){
					lensSize = id.slice(5);   // 镜面与镜框的缩放在帧循环里按档套
					writeLensSize(lensSize);
				}else if(id === 'view:reset'){
					const moved = !!stay;
					resetView();
					if(moved && ctl.open){ land(panelHome()); }      // 挪过的菜单也滑回原处
				}else if(id.startsWith('view:')){
					setView(id.slice(5));
				}else if(id === 'local:ground'){
					state.ground = !state.ground;
				}else if(id === 'local:sound'){
					soundOn = !soundOn;
					writeSoundPref(soundOn);
					sounds.play('toggle');
				}else if(id.startsWith(TURN_ID)){
					turnStep(id === `${TURN_ID}left` ? -1 : 1);
				}else if(id === 'local:help'){
					replayHints();
				}
			},
			help: true,
			// 换模块:应用传 { fade: true },先渐暗再退出(帧不走时按墙钟兜底照样退);quick = 换去的那一页还留着,暗得快一点
			exit: (opts)=>(opts && opts.fade && fadeMesh ? new Promise((res)=>fade.out(()=>res(endSession()), opts.quick ? WARM_OUT : undefined)) : endSession()),
		},
	});
	const aniso = Math.min(8, maxAniso(renderer));
	const panelMesh = canvasPlane(PANEL_W, PANEL_H, PANEL_M, (g)=>{
		if(ctl.layout){
			drawPanel(g, ctl.state, ctl.layout, ctl.hover, ctl.pressed);
		}
	}, aniso);
	const handleMesh = canvasPlane(HANDLE_W, HANDLE_H, HANDLE_M, (g)=>drawHandle(g, ctl.hover === 'handle'), aniso);

	// —— 提示板:开场几页怎么操作;模块也借它显示一行临时说明(say) ——
	let hands = usingHands(session);
	// 先是捏合手势,头显支持拇指微手势的再接一页微手势,最后一页招牌动作
	let hintPage = 0;
	let microHinted = false;
	let microAvail = false;
	const microShown = ()=>{ microAvail = microAvail || (session.inputSources ? [...session.inputSources].some(hasMicro) : false); return microAvail; };
	let moreHinted = false;
	const stringsOf = typeof target.strings === 'function' ? target.strings : null;   // 3D 星盘:相位线(拨响用)
	const hints = target.hints || {};
	const hintNow = ()=>{
		if(hintPage === 2){ return moreHintText(hints.more !== undefined ? hints.more : (stringsOf ? 'chart3d' : ''), hands); }
		if(hintPage === 1){ return microHintText(hints.micro || 'view'); }
		return hintText({ hands, sticks: true, inside: viewNow().near, extra: hints.extra ? hints.extra() : '' });
	};
	const banner = { text: '', left: 0, dirty: false, age: 1 };
	const bannerOn = ()=>banner.left > 0 && !!banner.text;
	let hintWide = HINT_W;       // 底板这回画了多宽(像素)
	let hintSide = 0;            // 正往信息卡哪边让着
	const hintMesh = canvasPlane(HINT_W, HINT_H, HINT_M, (g)=>{ hintWide = drawHint(g, bannerOn() ? banner.text : hintNow()) || HINT_W; }, aniso);
	const paintHint = ()=>{
		banner.dirty = false;
		banner.age = 0;
		if(hintMesh){ hintMesh.userData.repaint(); }
	};
	// 提示换了说法(换输入方式 / 换视角 / 换语言)就重画;show = 再显示一会儿
	function repaintHint(show){
		if(show && !ctl.open){ hintPage = 0; hintLeft = HINT_SECONDS; }
		paintHint();
	}
	// 菜单上点了「怎么操作」:几页提示从头再放一遍
	function replayHints(){ microHinted = false; moreHinted = false; hintPage = 0; hintLeft = HINT_SECONDS; paintHint(); }
	// 一行临时说明显示几秒;text 空 = 收起。lazy = 拖动中连着变的数
	const say = (text, seconds = 3, lazy = false)=>{
		if(text && flat && flat.landed){ flat.note(text, seconds); return; }      // 看着平面盘:提示板会压住盘下的按钮,写在按钮带上
		banner.text = text || '';
		banner.left = text ? seconds : 0;
		if(lazy && banner.age < BANNER_GAP_S){
			banner.dirty = true;
		}else{
			paintHint();
		}
	};
	const tell = (text, seconds = 8)=>{ say(text, seconds); ctl.tell(text, seconds); };      // 要人知道的:提示板与菜单两处都写
	const uiOk = !!(panelMesh && handleMesh);
	if(panelMesh){ panelMesh.visible = false; overlay.add(panelMesh); }
	if(handleMesh){ handleMesh.visible = poseReady(); overlay.add(handleMesh); }
	if(hintMesh){ hintMesh.visible = poseReady(); overlay.add(hintMesh); }
	const repaintAll = ()=>{
		ctl.dirty.panel = true;
		ctl.dirty.handle = true;
		paintHint();
		if(ins){ ins.relabel(); }
		lens.repaint();
	};
	// 界面简繁切换:画布上的字是画那一刻定下的,切换后重画(与桌面版画字的地方同一条规矩)
	const offScript = watchChartScript(repaintAll);
	// 换语言:面板整板重排、把手 / 提示 / 名牌 / 信息卡按新语言重画;场景名牌由宿主当场重画(窗口逐帧回调沉浸时未必跑)
	const offLang = onLangChange(()=>{
		ctl.refresh();
		repaintAll();
		if(typeof target.repaintLabels === 'function'){ try{ target.repaintLabels(); }catch(e){ /* 名牌重画失败:退出后按事件再画 */ } }
	});

	// 手柄 / 手势射线:three 的 controller 对象随输入源位姿更新,扳机(或捏合)发 selectstart / select
	const raycaster = new THREE.Raycaster();
	const holds = new Map();         // 手柄 → 模块接下的这一捏 { take, lost }
	// 这一捏完了:交给模块了结;返回松手还要不要当点选(true = 模块已经用掉)
	const endHold = (c, cancelled)=>{
		const h = holds.get(c);
		if(!h){
			return false;
		}
		holds.delete(c);
		try{ return !!h.take.up(cancelled); }catch(e){ return true; }
	};
	const cancelHold = (c)=>{ if(endHold(c, true) && c.userData.down){ c.userData.down.returned = true; } };
	function cancelHolds(){ [...holds.keys()].forEach(cancelHold); }
	const onConnected = (ev)=>{ if(ev && ev.target){ ev.target.userData.src = ev.data || null; ev.target.userData.grip = undefined; } };      // 抓起手柄时手指常正压着握把键:头一帧只记着
	const onDisconnected = (ev)=>{
		if(ev && ev.target){
			endHold(ev.target, true);
			if(ev.target.userData.src){ fist.drop(ev.target.userData.src); palms.drop(ev.target.userData.src); }      // 正抓着天的手换成了手柄:不放开的话往后怎么攥都转不动
			ev.target.userData.src = null;
			dropSlide(ev.target);
			letPanel(ev.target);
			unpress(ev.target);
			if(strum){ strum.drop(ev.target); }
		}
	};
	const controllers = [0, 1].map((i)=>{
		const c = renderer.xr.getController(i);
		['ray', 'grip', 'press', 'aimed'].forEach((k)=>{ delete c.userData[k]; });      // 留着没拆的渲染器:上一回记的不作数
		const line = rayLine();
		c.add(line);
		overlay.add(c);
		c.userData.line = line;
		c.userData.reticle = reticle();
		overlay.add(c.userData.reticle);
		c.userData.dot = skyDot();
		overlay.add(c.userData.dot);
		c.userData.aimed = [];      // 最近 PRESS_LOOK_S 秒指过谁:[{ t 目标, s 多久以前 }]
		c.addEventListener('connected', onConnected);
		c.addEventListener('disconnected', onDisconnected);
		return c;
	});
	const fxHands = [0, 1].map((i)=>(renderer.xr.getHand ? renderer.xr.getHand(i) : null));
	const handGroups = fxHands.filter(Boolean);
	handGroups.forEach((h)=>overlay.add(h));
	const dots = threeHands(THREE) || handDots();
	const fx = handFx(overlay);
	const sideOf = (i)=>{ const src = controllers[i].userData.src; return (src && src.handedness) || (i === 0 ? 'right' : 'left'); };

	// —— 指向与查看:准星 / 名牌 / 信息卡 / 引线 ——
	let adapter = null;
	try{
		adapter = typeof target.inspect === 'function' ? target.inspect() : null;
	}catch(e){
		adapter = null;   // 模块给不出查看接口:沉浸照常,只是不能点星
	}
	// —— 化成平面盘(见 flat/stage):挂在叠画层里,原来的天空在后头暗着;那一套单独一个分包,头一回用到才取 ——
	let flat = null;
	const flatOn = ()=>!!flat && flat.on;
	if(target.flat && adapter){
		flat = createFlatDoor({
			source: target.flat, overlay, renderer, aniso, calm: calmMotion(),
			head: camV, look: ()=>gazeDir() || flatGaze(), veil: ()=>roomVeil(session), say: (text)=>tell(text, 6),
			// 开盘以前:手上的星放回去,镜子收起,不再替人转
			before(){
				endFace(false); glide.stop(); cancelHolds(); fist.reset(); say('');      // 攥着天的、捏着星还没拽的那只手也放开;还亮着的说明收起(会压住按钮带)
				controllers.forEach((c)=>{ if(c.userData.src){ pluck.forget(c.userData.src); } if(c.userData.down && c.userData.down.target === 'sky'){ c.userData.down = null; } });
				if(ins){ ins.unlock(); }
				zoomLens(1); state.lens = 1;
				controllers.forEach((c)=>{ const b = c.userData.src ? holding.of(c.userData.src) : null; if(b){ pluck.release(b.target.key); } });
			},
			sound: (k)=>sounds.play(k), close: ()=>{ if(ins){ ins.close(); } }, show: (t)=>{ if(ins){ ins.show(t); } }, renew: ()=>{ if(ins){ ins.relabel(); } }, changed: ()=>ctl.refresh(),
		});
		adapter = flat.wrap(adapter);
	}
	const ins = adapter ? createInspector({
		...adapter,
		hands: ()=>hands,
		// 摘在手上的那颗:准星与卡片跟着手上的小球走
		position: (t)=>(t && holding.held.key && t.key === holding.held.key && holding.held.world ? holding.held.world : (adapter.position ? adapter.position(t) : null)),
		// 点空处报「这片天区」只在站在里头时有意义(从外面看是点在球外)
		...(adapter.emptyPick ? { emptyPick: (ray)=>(viewNow().near ? adapter.emptyPick(ray) : null) } : {}),
	}) : null;
	// 选中那颗在天上的真位置(锁定跟随、放大镜对准用):摘在手上时不按手上的小球算(人转天,手上的球不会跟着到位,会一直转)
	const skySelected = ()=>{
		const s = ins ? ins.selected : null;
		return s ? holding.starAt(s) : null;
	};
	// 指向吸附(见 magnet.js):指到星附近就算,稍偏开一点也不丢。天文馆一挑要比整张星表:每帧瞄准走缓存,按下那一刻照实算
	const aimCache = sky && adapter ? pickCache((ray, w)=>adapter.pick(ray, w) || null) : null;
	let aimKey = 0;
	let aimFresh = true;
	const magnet = magnetPick((ray, w)=>(!adapter ? null : (aimCache && !aimFresh ? aimCache(ray, aimKey, w) : adapter.pick(ray, w))));
	const hud = ins ? createHud({ overlay, ins, aniso }) : null;
	const cardUv = (uv)=>hud.cardUv(uv);

	// —— 放大镜(站在里头时,摇杆前推) ——
	const lens = createLens({ renderer, overlay, aniso, near: XR_NEAR, far: XR_FAR });
	const lensOn = ()=>lens.on && !!viewNow().lens;      // 刚换到外面的那一帧镜片还没收起来:外面那几种站法没有放大镜
	// 镜心对着哪里:锁着一颗星时镜头跟着它,不是脸朝着的方向 —— 挑、量、摘都按镜子里看见的正中算
	const lensRay = ()=>{ const at = lockedLensAim(), o = camV(), d = at ? norm(sub(at, o)) : lens.dir; return d ? { origin: o, direction: d } : null; };
	const throughLens = (widen)=>{ const ray = adapter ? lensRay() : null; return ray ? adapter.pick(ray, widen, { lens: true }) : null; };
	const lensAim = createLensAim({
		pick: throughLens,
		ins,
		onShow: ()=>sounds.play('select'),
		every: sky ? LENS_PICK_S : 0,
	});

	// —— 模块自己的场景:底色与雾、字牌的钩子、粗线、挪开压在点上的名牌(见 sceneCare);粗线 / 淡线托亮 / 小字放大(见 legible3) ——
	const care = sky ? null : createSceneCare(scene, { every: LEGIBLE_FRAMES, onBackground: paintBack });
	let legible = null;
	try{
		legible = target.legible ? createLegibility(scene, target.legible) : null;
	}catch(e){
		legible = null;
	}
	// 站在球心时藏起来的东西(球心附近的地球、轴线,站进去会糊在脸上):离开球心 / 退出时放回。模块重建后换了新的:清点时再藏
	const hiddenInside = new Map();
	const applyInsideHide = (inside)=>{
		if(inside && typeof target.insideHide === 'function'){
			let list = [];
			try{ list = target.insideHide() || []; }catch(e){ list = []; }
			hiddenInside.forEach((v, o)=>{ if(list.indexOf(o) < 0){ hiddenInside.delete(o); } });
			list.forEach((o)=>{
				if(o && (!hiddenInside.has(o) || o.visible)){
					hiddenInside.set(o, o.visible);
					o.visible = false;
				}
			});
		}else if(!inside && hiddenInside.size){
			hiddenInside.forEach((v, o)=>{ o.visible = v; });
			hiddenInside.clear();
		}
	};
	const careFor = (inside)=>{
		const lists = care.scan(inside);
		if(inside){ applyInsideHide(true); }
		if(!legible){
			return;
		}
		try{
			scene.updateMatrixWorld();      // 量字有多大要用这一帧的位置(刚进来时场景才缩放过)
			legible.syncLines(lists.lines);
			legible.syncWide(lists.fats);
			legible.syncSprites(headNow(), lists.sprites);
		}catch(e){
			legible = null;   // 某个模块的线对不上:放弃加粗,不影响沉浸
		}
	};

	const targets = [];
	const pickTargets = ()=>{
		targets.length = 0;
		if(handleMesh && handleMesh.visible && gazeNear(gazeDir(), headNow(), handleMesh.position)){ targets.push(handleMesh); }   // 没看着「菜单」:射线从它跟前穿过也不算
		if(panelMesh && panelMesh.visible){ targets.push(panelMesh); }
		if(hud && hud.card && hud.card.visible){ targets.push(hud.card); }
		if(flat && flat.bar){ targets.push(flat.bar); }
		return targets;
	};
	const pick = (c)=>{
		if(!uiOk || !c || !c.matrixWorld || c.visible === false){   // 失去追踪的手柄停在旧位姿上,不再悬停 / 点选
			return null;
		}
		// 手柄的射线节点不自动更新矩阵,要到画这一帧时才更新;取射线前先更新(连同父节点),不然拾取用的是上一帧的位姿
		if(typeof c.updateWorldMatrix === 'function'){
			c.updateWorldMatrix(true, false);
		}
		if(typeof raycaster.setFromXRController === 'function'){
			raycaster.setFromXRController(c);
		}
		const hits = raycaster.intersectObjects(pickTargets(), false) || [];
		// 信息卡压在「菜单」前头画(见 hud.js),点也先算点在卡上
		const onCard = ins && hud && hud.card ? hits.find((x)=>x.object === hud.card && x.uv && hud.onBody({ u: x.uv.x, v: x.uv.y })) : null;
		const first = hits.find((x)=>x.object !== panelMesh || !x.uv || onPanelBody(ctl.layout, x.uv.y, x.uv.x));
		const h = onCard && first && first.object === handleMesh ? onCard : first;
		if(!h){
			return null;
		}
		const which = h.object.userData.flat ? 'flat' : h.object === panelMesh ? 'panel' : (hud && h.object === hud.card ? 'card' : 'handle');
		const uv = h.uv ? { u: h.uv.x, v: h.uv.y } : null;
		if(which === 'card' && !(ins && uv && hud.onBody(uv))){
			return null;   // 落在卡片透明的下半截:不算点在卡上(穿过去照样指星)
		}
		return { target: which, uv, distance: h.distance, point: h.point || null };
	};
	// 这只手柄的射线(世界坐标;pick 之后 raycaster 里就是它)
	const rayOf = ()=>{
		const r = raycaster.ray;
		return r && r.origin && r.direction ? { origin: v3(r.origin.x, r.origin.y, r.origin.z), direction: v3(r.direction.x, r.direction.y, r.direction.z) } : null;
	};
	// 这只手柄此刻的射线;跟丢了(不显示)返回 null —— 不拿上一只手柄留在拾取器里的射线顶替
	const rayFor = (c)=>{
		if(!c || c.visible === false || !c.matrixWorld){
			return null;
		}
		if(typeof c.updateWorldMatrix === 'function'){ c.updateWorldMatrix(true, false); }
		if(typeof raycaster.setFromXRController === 'function'){ raycaster.setFromXRController(c); }
		return rayOf();
	};
	// 这个输入源此刻「捏着的那一点」(世界坐标):手 = 拇指尖与食指尖中间,手柄 = 射线起点往前 8 厘米
	const slotOf = (src)=>(src ? controllers.findIndex((c)=>c.userData.src === src) : -1);
	const pinchPoint = (src)=>{
		const i = slotOf(src);
		if(i < 0){
			return null;
		}
		if(src.hand){
			return fx.pinchPoint(fxHands[i]);
		}
		const r = rayFor(controllers[i]);
		return r ? add(r.origin, vscale(norm(r.direction), 0.08)) : null;
	};
	// 射线没落在板上时,它指着哪颗星(模块按自己的对象拾取)
	// 定信息卡放哪边用的射线起点:只在扣扳机 / 按握把那一刻按做这个动作的手记下,不随每帧瞄准改写
	let lastAimOrigin = null;
	let aimOrigin = null;      // 这一帧指着星的那只手的射线起点(握把选中时用)
	const takeSide = (o)=>{ if(o){ lastAimOrigin = o; if(hud){ hud.reside(); } } };   // 信息卡按这只手重新判边
	const aimAt = (c, i, fresh = false)=>{
		if(!ins || !c || !c.matrixWorld || c.visible === false){
			return null;
		}
		const ray = rayOf();
		c.userData.ray = ray;
		if(!ray){
			return null;
		}
		aimKey = i;
		aimFresh = fresh;
		try{
			return magnet(ray, i, !!(c.userData.src && c.userData.src.hand));
		}catch(e){
			return null;
		}
	};
	// 按下那一刻指着谁。捏合时手会带一下,射线常在捏上的那一瞬滑开,而且往哪边滑没准:看最近这一小段里指着哪颗最久
	// (越近越算数;最后几十毫秒已经带歪了,只算三成);它离射线太远就不算,免得把早先扫过的星摘下来
	const settled = (list, now)=>{
		if(!now){ return !list.length || list[0].s >= PRESS_EMPTY_S; }
		let k = 0;
		while(k < list.length && list[k].t.key === now.key){ k += 1; }
		return k > 0 && list[k - 1].s >= PRESS_JERK_S + 0.015;
	};
	const aimPress = (c, i, src)=>{
		const now = aimAt(c, i, true), ray = c.userData.ray, votes = new Map();
		if(!src || !ray){ return now; }
		c.userData.aimed.forEach((x, k, all)=>{ const v = votes.get(x.t.key) || { t: x.t, w: 0 }; v.t = x.t; v.w += (x.s < PRESS_JERK_S ? 0.3 : 1 - 0.7 * x.s / PRESS_LOOK_S) * Math.min(0.03, (k + 1 < all.length ? all[k + 1].s : PRESS_LOOK_S) - x.s); votes.set(x.t.key, v); });
		let best = null;
		votes.forEach((v)=>{ if(!best || v.w > best.w){ best = v; } });
		// 手快的人移过去停不到一两百毫秒就捏:在带歪以前已经指着眼前这颗(或已经移到空处)了,就是它
		if(settled(c.userData.aimed, now)){ return now; }
		if(!best || best.w < PRESS_STEADY_S || (now && (now.key === best.t.key || (votes.get(now.key) || { w: 0 }).w * 1.5 > best.w))){ return now; }
		const at = holding.starAt(best.t);
		return at && dot(norm(sub(at, ray.origin)), norm(ray.direction)) > (src.hand ? PRESS_SLIP_HAND : PRESS_SLIP) ? best.t : now;
	};
	// 落在按钮(或把手)上,而不只是面板的空白处
	const onButton = (hit)=>!!(hit && (hit.target === 'handle' || hit.target === 'flat' || (ctl.layout && hit.uv && hitPanel(ctl.layout, hit.uv.u, hit.uv.v))));
	const uiHands = new Set();   // 这一帧射线指在面板 / 卡片 / 把手的按钮上的输入源(拿着星时伸手去点按钮,不当往外抛)

	// 空手的动作(双手拉开 / 合拢缩放):只认按在天空里的那一捏,按在面板上的照旧是点按钮
	const palms = createPalmGuard();      // 掌心朝着脸的手让给系统
	// 眼睛取此刻真的位置(headNow 低于半米时给的是开场的头位:躺在地上看天,掌心朝哪就算错了)
	const lookPalm = (i)=>{
		const { src } = controllers[i].userData, j = src && src.hand && fxHands[i] && fxHands[i].joints;
		return !!j && palms.look(src, (n)=>(j[n] && j[n].visible !== false ? j[n].position : null), src.handedness, eyeMid() || head, performance.now());
	};
	const gestures = createHandGestures({
		session, yields: (src)=>palms.facing(src),
		onSky: (src)=>controllers.some((c)=>c.userData.src === src && c.userData.down && c.userData.down.target === 'sky'),
	});
	// —— 把星星摘下来(见 three/holding) ——
	const holding = createHolding({
		session, overlay, adapter, ins, fx, slotOf, pinchPoint, head: headNow, renderer,
		busy: (src)=>gestures.zooming(src),
		onUi: (src)=>uiHands.has(src),
		onPluck(src, t, at){
			endHold(controllers[slotOf(src)], true);      // 这一捏成了摘星:模块那边候着的(拖太阳)作罢
			gestures.claim(src, true, true);
			if(ins){
				takeSide(at);
				ins.show(t);
			}
			tuckPanel(src);
			sounds.play('grab');
			pulse(src, 0.5, 30);
		},
		onDrop: ()=>sounds.play('drop'),
	});
	// 拿起星时开着的「菜单」先收起来(它正好挡在手与卡片的地方),都放回去了再摆回原处;这中间人自己开关过就不管了
	let tucked = null;
	const tuckPanel = (src)=>{
		if(!ctl.open || !panelMesh || ctl.sliding || drag.on){ return; }
		const p = panelMesh.position, q = panelMesh.quaternion;
		tucked = { p: v3(p.x, p.y, p.z), q: { x: q.x, y: q.y, z: q.z, w: q.w } };
		controllers.forEach((c)=>{ const d = c.userData.down; if(d && c.userData.src !== src && (d.target === 'panel' || d.target === 'handle')){ c.userData.down = null; } });
		ctl.setOpen(false);
		syncPanel();
	};
	const untuckPanel = ()=>{
		if(!tucked || holding.any){ return; }
		const was = tucked, g = gazeDir(), h = headNow(), d = was.p ? sub(was.p, h) : null;
		tucked = null;
		if(ctl.open){ return; }
		setPanelOpen(true, true);      // 还是原来那一页,不管星在手上拿了多久
		if(d && g && Math.cos(Math.atan2(g.x, -g.z) - Math.atan2(d.x, -d.z)) > 0.5 && vlen(d) < 2){      // 人没转开也没走开:摆回原处;不然摆在眼前
			panelMesh.position.set(was.p.x, was.p.y, was.p.z);
			panelMesh.quaternion.set(was.q.x, was.q.y, was.q.z, was.q.w);
			if(panelMesh.updateMatrixWorld){ panelMesh.updateMatrixWorld(); }
		}
	};
	const { pluck, held } = holding;
	const strum = stringsOf ? createStrum({
		session, overlay, read: stringsOf, sounds, head: headNow, rayFor,
		eyePixels: ()=>[eyes.width, eyes.height],
		zooming: (src)=>gestures.zooming(src),
	}) : null;

	// 天空里按下,没落在板上。谁先要:模块的描星宿 / 量角(claim)→ 手里拿着星就是放回去 → 拨相位线 → 摘星(与模块的拖太阳一起候着,看手往哪边走)
	const skyDown = (c, i, src)=>{
		// 放大镜开着:手不点星 —— 这一捏对的是镜心选中的那颗(往怀里拉照样摘),松手不当点选
		const inLens = lensOn();
		const down = { target: 'sky', obj: ins ? (inLens ? lensAim.target : aimPress(c, i, src)) : null, ray: (inLens ? rayFor(c) : c.userData.ray) || null, lens: inLens };      // 放大镜开着时不逐帧瞄,记着的那条是开镜子以前的
		if(!src){
			return down;
		}
		if(flatOn()){      // 面前是平面盘:只点盘上的星(与两手拉开);正演着就直接到头
			down.flat = true;
			pluck.anew(src);
			if(flat.skip()){ down.returned = true; }
			return down;
		}
		let take = null;
		if(typeof target.skyDown === 'function'){
			const seen = c.visible !== false;
			take = hook('skyDown', { i, src, ray: seen ? down.ray || rayFor(c) : null, obj: down.obj, hand: !!src.hand, lens: inLens, late: false, holding: pluck.holding(src), point: seen ? pinchPoint(src) : null }) || null;
		}
		if(take && take.claim){
			holds.set(c, { take, lost: 0 });
			down.returned = true;
			return down;
		}
		if(pluck.holding(src)){
			pluck.begin(src, null);
			down.returned = true;
			if(take){ holds.set(c, { take, lost: 0 }); endHold(c, true); }
			return down;
		}
		if(!down.obj && !inLens && strum && strum.down(c, down.ray)){
			down.strum = true;   // 仍算按在天空里:照常参加两手缩放(扫弦随之停),松手不当点选
		}else{
			pluck.begin(src, down.obj, down.ray && !inLens ? norm(down.ray.direction) : null);
		}
		if(take){ holds.set(c, { take, lost: 0 }); down.take = take; }
		return down;
	};
	// 按下那一刻指着什么就办什么(手势一捏、扳机一扣时射线常会往下一滑,滑到别的按钮上)
	const folded = {};
	const folding = (i)=>{ const j = fxHands[i] && fxHands[i].joints, k = j ? curl((n)=>(j[n] && j[n].visible !== false ? j[n].position : null), folded) : null; return !!k && k.shut >= 2; };
	const pressBoard = (c, hit, src)=>{
		if(hit.target === 'handle' || hit.target === 'flat' || (hit.target === 'panel' && ctl.pressDown(hit.uv)) || hit.target === 'card'){ sounds.play('tick'); }else if(src && src.hand){ sounds.play('pinch'); }
		c.userData.down = { target: 'done' };
		const from = hit.target === 'panel' ? rayOf() : null;
		if(from){ lastAimOrigin = from.origin; }      // 从菜单里点出来的星:它的卡片也背着这只手放
		tapBoard(hit, src);
	};
	const onSelectStart = (ev)=>{
		const c = ev && ev.target;
		if(!c){
			return;
		}
		const i = controllers.indexOf(c);
		const src = c.userData.src;
		endHold(c, true);      // 上一捏没收到松手
		dropSlide(c);
		c.userData.down = null;
		if(src && src.hand && (lookPalm(i) || palms.fresh(src))){ gestures.claim(src, true, true); return; }      // 掌心朝着脸:系统菜单的手势。照捏下这一刻的手看,不等下一帧
		if(src && src.hand && fist.closed(src)){ return; }      // 攥着拳转天:头显常把攥拳也报成捏合
		if(controllers.some((x)=>slideOf(x))){ return; }      // 另一只手正拖着杆 / 曲线:两只手都拨同一个时刻会来回跳,只认先捏的那只
		const hit = pastCard(c, i, pick(c));
		c.userData.down = hit || skyDown(c, i, src);
		// 捏在拖杆 / 高度曲线上:从这一刻起逐帧跟着手,松手定下
		const to = hit && hit.target === 'panel' ? ctl : (hit && hit.target === 'card' ? ins : null);
		if(to && to.slideStart(to === ins ? cardUv(hit.uv) : hit.uv, cancelHolds)){ c.userData.down = { target: 'slide', to, which: hit.target }; }      // 另一只手正捏着太阳 / 月亮:那一捏作废
		activeHand = c;
		if(src && src.hand){ fx.flash(i, fxHands[i]); }      // 空手没有震动:捏下去亮一下、响一声
		if(hit && hit.target === 'panel' && c.userData.down.target !== 'slide' && grabPanel(c, hit, 'select')){ return; }
		// 捏下就办,不等松手:空手松手要等指尖分开、再过一道防抖,真人手上从捏下到办事中位 270 毫秒。
		// 松手也从来不管射线滑没滑开(按下时指的说了算),所以早办晚办是同一件事
		const at = c.userData.down;
		if(hit && at.target !== 'slide'){
			// 另外三根手指已经收拢:多半是在攥拳,拇指先碰着了食指。等松手再办;这中间认出是拳,就作废(见 stepTurns)
			if(src && src.hand && folding(i)){ c.userData.down = { target: 'late', hit }; return; }
			pressBoard(c, hit, src);
			return;
		}
		if(src && src.hand){ sounds.play('pinch'); }
		if(!hit && c.userData.ray){ takeSide(c.userData.ray.origin); }
		// 点星也是捏下就办。空手先等 PRESS_SOON_S:可能是两只手一起捏住要缩放、或者正在攥拳
		if(at.target === 'sky' && at.obj && ins && src && !at.strum && !at.returned && !at.lens && (!at.take || at.take.click)){
			// 连捏两下的第二下、锁着一颗时点别的、正量着角度:办了不好收回,等松手看清没在拽、没在缩放再办
			at.twice = ins.twice(at.obj);
			if(at.twice || (src.hand && (ins.locked || !!(ins.tag && ins.tag.marks)))){ return; }
			if(src.hand){ at.soon = PRESS_SOON_S; }else{ tapStar(c, at); }
		}
	};
	const tapStar = (c, down)=>{
		const { src } = c.userData, was = ins.selected, lock = ins.locked;
		down.soon = null; down.fired = true;
		if(pluck.suppressed(src)){ return; }
		const did = ins.trigger(down.obj, down.ray, !!down.twice);
		if(did === 'select'){ down.at = ctx.now; c.userData.lately = down; down.undo = ()=>{ if(was){ ins.show(was); if(lock && !ins.locked){ ins.toggleLock(); } }else{ ins.close(); } }; }
		if(did === 'select' || did === 'same' || did === 'close'){ pulse(src, 0.3, 20); }
		if(did === 'lock' || did === 'unlock'){ pulse(src, 0.6, 40); }
		if(did === 'select'){ sounds.play('select'); }
		if(did === 'lock' || did === 'unlock'){ sounds.play('toggle'); }
	};
	// 捏着没松的:等够了就点;点完才看出是要缩放、要拖太阳,就把刚打开的卡片收回去
	const stepPresses = (dt)=>controllers.forEach((c)=>{
		const { src, down } = c.userData;
		if(!down || down.target !== 'sky' || !src){ return; }
		const other = gestures.zooming(src) || !!(down.take && down.take.live);
		if(down.soon !== null && down.soon !== undefined){
			if(other || fist.closed(src)){ down.soon = null; down.returned = true; return; }
			down.soon -= dt;
			if(down.soon <= 0){ tapStar(c, down); }
		}else if(other && down.undo){ down.undo(); down.undo = null; }
	});
	// 点在板上:信息卡 / 把手 / 菜单
	const tapBoard = (hit, src)=>{
		if(hit.target === 'flat'){ if(flat.press(hit.uv)){ pulse(src, 0.45, 28); } return; }
		if(hit.target === 'card'){
			const sel = ins ? ins.selected : null;
			const id = ins ? ins.cardClick(cardUv(hit.uv)) : null;
			if(id){
				pulse(src, 0.45, 28);
			}
			if(id === 'card:return' && sel){
				pluck.release(sel.key);   // 「放回天上」
			}
			return;
		}
		if(hit.target === 'handle'){ pulse(src, 0.45, 28); bring(); return; }
		const wasOpen = ctl.open;
		const id = ctl.click(hit.target, hit.uv);
		if(ctl.open !== wasOpen){ tucked = null; }
		if(id){
			pulse(src, 0.45, 28);   // 点中:明显一点的震动
		}
		if(ctl.open !== wasOpen){
			forgetDowns();   // 开合变了:另一只手按着的(拖杆……)作废
		}
		syncPanel();   // 点把手 / 「收起」改了开合:板的显隐与摆位跟上
	};
	const onSelect = (ev)=>{
		const c = ev && ev.target;
		if(!c){
			return;
		}
		letPanel(c, 'select');
		const used = endHold(c, false);
		const hit = c.userData.down || null;
		c.userData.down = null;
		if(!hit || used){
			return;
		}
		const src = c.userData.src;
		if(hit.target === 'slide'){
			hit.to.slideEnd();
			pulse(src, 0.45, 28);
			return;
		}
		if(hit.target === 'late'){ if(hit.hit.target !== 'panel' || ctl.open){ activeHand = c; pressBoard(c, hit.hit, src); c.userData.down = null; } return; }
		// 板上的、点着星的,捏下那一刻已经办了;拨相位线的那一捏 / 放回星的那一捏 / 放大镜开着(手不点星)松手也没有事
		if(hit.target !== 'sky' || hit.fired || hit.strum || hit.returned || hit.lens){ return; }
		// 剩下的是点空处(收起卡片、报这片天区)与一碰就松的:这一捏挪远了 / 在缩放 / 摘了星,不是点星
		if(!ins || gestures.suppressed(src) || pluck.suppressed(src) || pluck.going(src)){ return; }
		tapStar(c, hit);
	};
	// 松手但没成「点选」(被系统打断、追踪丢失):按下时记的命中作废(规范里 select 先于 selectend,正常点选不受影响)
	const onSelectEnd = (ev)=>{
		if(ev && ev.target){
			endHold(ev.target, true);
			dropSlide(ev.target);
			letPanel(ev.target, 'select');
			unpress(ev.target);
			if(strum){ strum.drop(ev.target); }
		}
	};
	const unpress = (c)=>{ c.userData.down = null; };
	const forgetDowns = ()=>{ dropPanel(true); controllers.forEach((c)=>{ dropSlide(c); unpress(c); }); };
	const slideOf = (c)=>{ const d = c.userData.down; return d && d.target === 'slide' ? d : null; };
	const dropSlide = (c)=>{ const d = slideOf(c); if(d){ d.to.slideEnd(true); } };
	const stepSlides = ()=>controllers.forEach((c)=>{
		const d = slideOf(c);
		if(!d){ return; }
		const h = pick(c);      // 射线出了板:停在最后那一处
		if(h && h.target === d.which && h.uv){ d.to.slideMove(d.to === ins ? cardUv(h.uv) : h.uv); }
	});
	let activeHand = null;   // 最近按过扳机的那只手:两只手都指着星时,它指的说了算
	controllers.forEach((c)=>{
		c.addEventListener('selectstart', onSelectStart);
		c.addEventListener('select', onSelect);
		c.addEventListener('selectend', onSelectEnd);
	});
	const stepHolds = (dt)=>{
		if(!holds.size){
			return;
		}
		holds.forEach((h, c)=>{
			const ray = rayFor(c);
			h.lost = ray ? 0 : h.lost + 1;
			if(h.lost > HOLD_LOST_FRAMES){
				cancelHold(c);
				return;
			}
			try{ h.take.move(ray, dt, ray ? pinchPoint(c.userData.src) : null); }catch(e){ cancelHold(c); }
		});
	};

	// —— 抓着板挪(见 panelDrag.js):捏住 / 扣住空白处,或用握把键、拳头抓住板上随便哪一处 ——
	const drag = createPanelDrag();
	let dragBy = null;           // { c 哪只手, how 'select' | 'grip' | 'fist' }
	// 攥着拳的那只手:肩膀 → 手掌;手没了 = null
	const fistRay = (c)=>{
		const { src } = c.userData, hand = fxHands[controllers.indexOf(c)], j = hand && hand.joints, w = j && j.wrist, k = j && j['middle-finger-phalanx-proximal'], y = yawOfHead();
		return src && w && k && w.visible !== false && k.visible !== false ? armRay(camV(), v3(Math.cos(y), 0, -Math.sin(y)), vscale(add(w.position, k.position), 0.5), src.handedness === 'left' ? -1 : 1) : null;
	};
	const dragRay = (c, how)=>(how === 'fist' ? fistRay(c) : rayFor(c));
	let landing = null;          // 松手以后还差的那一点(位置、朝向)慢慢归位:{ p, left 还有几秒 }
	const setPanelAt = (p)=>{
		landing = null;
		const h = headNow();
		panelMesh.position.set(p.x, p.y, p.z);
		panelMesh.lookAt(h.x, h.y, h.z);
		if(panelMesh.updateMatrixWorld){ panelMesh.updateMatrixWorld(); }      // 射线检测读的是世界矩阵:挪过当拍就更新
	};
	// 挪着的时候:位置照给的,朝向慢慢转正 —— 打开以后人挪过身子的,一抓不会整块板猛地一拧
	const easePanel = (p, dt)=>{
		const was = panelMesh.quaternion.clone(), keep = landing;
		setPanelAt(p); landing = keep;
		panelMesh.quaternion.copy(was.slerp(panelMesh.quaternion, 1 - Math.exp(-dt / 0.08)));
		if(panelMesh.updateMatrixWorld){ panelMesh.updateMatrixWorld(); }
	};
	const land = (p)=>{ landing = { p, left: LAND_S }; };
	function grabPanel(c, hit, how){
		if(drag.on || ctl.sliding || !ctl.open || !hit || !hit.point || (how === 'select' && !ctl.blank(hit.uv))){ return false; }
		const ray = dragRay(c, how), p = panelMesh.position;
		if(!ray){ return false; }
		drag.begin(ray, camV(), v3(p.x, p.y, p.z), how === 'fist' ? null : v3(hit.point.x, hit.point.y, hit.point.z), how === 'grip' || !c.userData.src.hand ? undefined : (how === 'fist' ? SLOP_FIST : SLOP_PINCH));
		landing = null;
		dragBy = { c, how };
		c.userData.down = { target: 'drag' };
		ctl.grab(true);
		sounds.play('tick');
		pulse(c.userData.src, 0.3, 18);
		return true;
	}
	function dropPanel(cancelled){
		if(!drag.on){ return; }
		const { c, how } = dragBy, end = drag.end();
		dragBy = null;
		if(c.userData.down && c.userData.down.target === 'drag'){ c.userData.down = null; }
		ctl.grab(false);
		if(!end.moved){ return; }
		// 往回找补那一点只给空手捏的:手指一松射线才会跳
		const at = panelMesh.position, p = !cancelled && how === 'select' && c.userData.src && c.userData.src.hand ? end.p : v3(at.x, at.y, at.z);
		stay = stayOf(camV(), yawOfHead(), p);      // 另一只手点「收起」关掉的也记着
		if(!ctl.open){ return; }
		land(p);
		pulse(c.userData.src, 0.2, 14);
	}
	// 这只手松开了(how 不给 = 手没了)
	function letPanel(c, how = null){ if(dragBy && dragBy.c === c && (!how || dragBy.how === how)){ dropPanel(false); } }
	const stepDrag = (dt)=>{
		if(!drag.on){
			if(!landing || !(dt > 0)){ return; }
			landing.left -= dt;
			if(landing.left <= 0){ setPanelAt(landing.p); return; }
			const a = panelMesh.position; easePanel(add(v3(a.x, a.y, a.z), vscale(sub(landing.p, a), 1 - Math.exp(-dt / 0.05))), dt);
			return;
		}
		if(dragBy.how === 'fist' && !fist.closed(dragBy.c.userData.src)){ letPanel(dragBy.c); return; }      // 松开了拳头
		const p = drag.step(dragRay(dragBy.c, dragBy.how), camV(), dt);
		if(drag.moving){ easePanel(p, dt); }
	};

	// —— 把手与面板摆在哪 ——
	const orreryOpen = ()=>flatOn() || (typeof target.orreryOpen === 'function' && !!hook('orreryOpen'));
	let handleYaw = 0;
	let handleSide = 0;          // 正往信息卡哪边让着
	const placeHandle = (force)=>{
		if(!handleMesh){
			return;
		}
		// 把手跟着朝向慢慢转:转身超过 50° 才挪过去,平时不动、不晃
		const yaw = yawOfHead();
		if(force || Math.abs(wrapPi(yaw - handleYaw)) > 0.87){
			handleYaw = yaw;
		}
		const h = headNow();
		// 手上那颗的信息卡正好停在这儿:往旁边让一让,不然没有手柄的人找不回「菜单」
		const at = orreryOpen() ? ORRERY_HANDLE : HANDLE_POSE, card = hud && hud.card && hud.card.visible ? hud.card : null;
		const clear = hintClear(h, handleYaw, { ...at, width: HANDLE_M.width, height: HANDLE_M.height }, card ? { center: card.position, width: CARD_M.width * card.scale.x, height: CARD_M.height * card.scale.y } : null, handleSide);
		handleSide = clear.side;
		const p = panelPose(h, clear.yaw, at);
		handleMesh.position.set(p.x, p.y, p.z);
		handleMesh.lookAt(h.x, h.y, h.z);
		// 射线检测读的是世界矩阵,渲染时才会更新:挪过位置当拍就更新,免得这一帧还按旧位置命中
		if(handleMesh.updateMatrixWorld){ handleMesh.updateMatrixWorld(); }
	};
	const panelHome = ()=>(stay ? stayAt(camV(), yawOfHead(), stay) : panelPose(headNow(), yawOfHead(), PANEL_POSE));
	const placePanel = ()=>{
		if(!panelMesh){
			return;
		}
		dropPanel(true);
		setPanelAt(panelHome());
	};
	let hintLeft = HINT_SECONDS;
	let away = false, awayFor = 0;      // 板开着却不在眼前(见 stepAway):走开多久了
	// 板的显隐跟控制器的开合走;刚打开时摆到当前朝向正前方、视线下方;打开时把手与提示藏起来(面板里有「收起」),板落到身后了把手才又出来
	function syncPanel(){
		if(panelMesh){
			if(ctl.open && !panelMesh.visible){
				placePanel();
				hintLeft = 0;
			}
			panelMesh.visible = ctl.open;
		}
		if(!ctl.open){ away = false; awayFor = 0; dropPanel(true); }
		if(handleMesh){
			handleMesh.visible = (!ctl.open || awayFor > AWAY_SHOW_S) && poseReady();
		}
	}
	// 板开着、人却转开了或走开了:板不自己动,眼前露出「菜单」把手,点它(或按 B / Y、拇指点两下)把板挪回眼前。只看水平朝向 —— 抬头看星不算走开
	const stepAway = (dt)=>{
		if(!ctl.open || !panelMesh || drag.on){ return; }
		const d = sub(panelMesh.position, headNow()), turn = Math.abs(wrapPi(yawOfHead() - yawOfForward(d.x, d.z))), far = vlen(d), was = awayFor > AWAY_SHOW_S;
		const give = stay ? Math.max(0, stay.dist - PANEL_FAR) : 0;      // 人自己把板推远了:不算走开
		away = away ? turn > BACK_TURN || far > BACK_FAR + give : turn > AWAY_TURN || far > AWAY_FAR + give;
		awayFor = away ? awayFor + dt : 0;
		if((awayFor > AWAY_SHOW_S) !== was){ if(!was){ placeHandle(true); } syncPanel(); }
	};
	const setPanelOpen = (v, keep = false)=>{
		tucked = null;
		ctl.setOpen(v, keep);
		syncPanel();
	};
	// 叫到眼前:没开就打开,开着就把板挪过来
	const bring = ()=>{
		forgetDowns();
		if(!ctl.open){ setPanelOpen(true); return; }
		tucked = null; away = false; awayFor = 0;
		placePanel();
		syncPanel();
	};
	// B / Y 与拇指点两下:不在眼前就叫过来,在眼前就收起
	const summon = ()=>{ if(ctl.open && !away){ forgetDowns(); setPanelOpen(false); }else{ bring(); } };

	// 捧在面前:球心在切换那一刻的正前方;放大后往外推,球面离脸始终留一截
	const orbCentre = ()=>{
		const v = viewNow();
		return ballAt(state.orbHead || head, state.orbYaw, Math.max(v.dist, v.radiusM * state.userScale + v.clear), v.drop);
	};
	const ballCentre = ()=>(state.ball ? v3(state.ball.x, state.ball.y, state.ball.z) : orbCentre());
	const ballRadius = ()=>(state.ball ? state.ball.r : viewNow().radiusM * state.userScale);
	const pose = { view: state.view, mode: '', yaw: 0, q: state.q, origin: state.origin, head: v3(), ball: null };
	const placeSky = ()=>{
		const h = headNow();
		const yaw = headingOf(state.q);
		const turned = wrapPi(yaw - state.yaw);
		if(turned){
			pivotOrigin(state.origin, h, turned);
			state.yaw = yaw;
		}
		pose.view = state.view;
		pose.mode = viewNow().mode;
		pose.yaw = yaw;
		pose.q = state.q;
		pose.head.x = h.x; pose.head.y = h.y; pose.head.z = h.z;
		pose.ball = state.ball;
		hook('place', pose);
	};
	const place = ()=>{
		if(hasFloor){
			// 地面在真实地板上(local-floor 的 y = 0),中心在人脚下
			ground.matrixWorld.setPosition(head.x, 0, head.z);
		}
		ground.visible = state.ground && roomVeil(session) === null;
		if(sky){
			placeSky();
			return;
		}
		const v = viewNow();
		if(v.near){
			scene.position.copy(head);
		}else{
			const c = orbCentre();
			scene.position.set(c.x, c.y, c.z);
		}
		let sc = (v.radiusM / radius) * state.userScale;
		if(state.blend){
			// 走进球里:位置与大小从走进那一刻平滑过渡到站在球心(缓入缓出)
			const t = Math.min(1, state.blend.t / BLEND_SECONDS);
			const k = t * t * (3 - 2 * t);
			const b = state.blend.pos;
			scene.position.set(b.x + (scene.position.x - b.x) * k, b.y + (scene.position.y - b.y) * k, b.z + (scene.position.z - b.z) * k);
			sc = state.blend.scale + (sc - state.blend.scale) * k;
		}
		scene.scale.setScalar(sc);
		scene.quaternion.set(state.q.x, state.q.y, state.q.z, state.q.w);
		scene.matrixAutoUpdate = true;
	};
	// 重新居中(长按系统键):参考空间原点挪到人现在的位置,头位要重测、把手与面板跟到新的正前方
	let refSpace = null;
	let recentered = false;
	const onRecenter = ()=>{ recentered = true; };
	// 换输入方式(放下手柄用手 / 拿起手柄):提示改成对应的说法,再显示一会儿
	let microWas = false;
	const onInputsChange = ()=>{
		const next = usingHands(session);
		const m = microShown();
		if(next !== hands){
			hands = next;
			repaintHint(true);
		}else if(m !== microWas && hintPage === 0){
			repaintHint(false);   // 手先连上、微手势按钮后报:那一页的说法跟着换
		}
		microWas = m;
	};
	session.addEventListener('inputsourceschange', onInputsChange);

	// —— 锁定、替人转过去 ——
	// 内容绕着谁转:从外面看 = 球心,站在里头 = 天空的中心(星盘是球心,天文馆就是头)
	const pivotNow = ()=>(viewNow().near ? (sky ? camV() : v3(scene.position.x, scene.position.y, scene.position.z)) : ballCentre());
	const azOf = (v)=>Math.atan2(v.x, v.z);
	// 替人转还差 a 弧度,这一帧转几成。站在里头又差得多,平滑转就是整片天地从身边扫过去,会晕:先暗下去,全黑那一帧一次转到,再亮回来。
	// 暗着这件事每帧重新开口(见 fade.js):人自己转了、换了视角、位置没了、系统菜单盖上来(dt = 0),没人再要就自己亮。
	// 看得见自己的房间时不暗:四周不动,不晕,直接转到
	// 四周要大变样时逐帧来问:true = 这一帧看不见(或用不着遮),现在就变;false = 正在暗下去,下一帧再问
	const unseen = ()=>{
		if(!viewNow().near || fade.dark || roomVeil(session) !== null){ return true; }
		dip = true;
		return false;
	};
	const turnShare = (a, tau, dt)=>{
		if(!dt || !viewNow().near || Math.abs(a) < DIP_TURN){ return ease(dt, tau); }
		return unseen() ? 1 : 0;
	};
	// 锁定时跟着转、解锁后摆正。高倍速播放时锁着的星一直甩在后面,接连地暗就成了闪:暗过一次要等它安稳一会儿
	let calm = 0;
	const followShare = (a, tau, dt)=>{
		if(Math.abs(a) < DIP_TURN){
			calm += dt;
		}else if(calm >= DIP_GAP_S){
			const k = turnShare(a, tau, dt);
			if(k === 1){ calm = 0; }
			return k;
		}else{
			calm = 0;
		}
		return ease(dt, tau);
	};
	// 找星 / 天象点了一个:只绕竖直轴转,把它的方位转到正前方(从外面看:转到朝着人的那一面)就停
	const stepFace = (dt)=>{
		const f = state.face;
		let p = null;
		try{ p = f.at(); }catch(e){ p = null; }
		f.left -= dt;
		if(p === undefined && f.left > 0){
			return;   // 位置还没算出来:等一等
		}
		const c = p ? pivotNow() : null;
		const v = p ? sub(p, c) : null;
		if(!v || Math.hypot(v.x, v.z) < 1e-6){
			endFace(!!v);
			return;
		}
		// 黑着的时候人可能转过头去了:转到他此刻面对的方向
		if(f.dir === null || (viewNow().near && fade.dark)){ f.dir = azOf(viewNow().near ? flatGaze() : sub(headNow(), c)); }
		const turn = wrapPi(f.dir - azOf(v));
		if(f.left <= 0 || Math.abs(turn) < FACE_DONE){
			endFace(true);
			return;
		}
		const k = turnShare(turn, FACE_TAU, dt);
		turnBy(turn * k);
		if(k === 1){ endFace(true); }
	};
	// 锁定:转过来,让选中的星待在锁定那一刻的视线正中(站在里头)/ 球面正对着人(从外面看);播放时星在动,一直跟着转。
	// 站在地上只转身、不俯仰(地面不能歪)。解锁:慢慢摆正(去掉俯仰与横滚,保留朝向)
	const updateLock = (dt)=>{
		if(state.face && ins && ins.locked){ endFace(false); }
		if(state.face){
			stepFace(dt);
			return;
		}
		if(!ins){
			return;
		}
		const v = viewNow();
		if(ins.locked !== !!state.lockDir){ calm = DIP_GAP_S; }      // 刚锁上、刚解开:头一下差得多可以暗
		// 快放时星空钉着不动,只有日月行星一步步跳(见 target.still):跟着锁定的月亮就是整片天一下一下地甩。先不跟,停下来再转回去
		if(ins.locked && hook('still')){ calm = DIP_GAP_S; return; }
		if(!ins.locked){
			state.lockDir = null;
			if(v.mode === 'ground'){ return; }
			const lv = qlevel(state.q);
			const off = qangle(state.q, lv);
			if(off > 1e-4){
				state.q = qnorm(qslerp(state.q, lv, followShare(off, v.unlockTau, dt)));
			}
			return;
		}
		if(!state.lockDir){
			state.lockDir = v.lock === 'yaw' ? flatGaze() : (gazeDir() || v3(-Math.sin(lastYaw), 0, -Math.cos(lastYaw)));
		}
		const p = skySelected();
		if(!p){
			return;
		}
		const c = pivotNow();
		const cur = sub(p, c);
		if(v.lock === 'yaw'){
			if(Math.hypot(cur.x, cur.z) > 1e-6){
				const turn = wrapPi(azOf(state.lockDir) - azOf(cur));
				turnBy(turn * followShare(turn, v.lockTau, dt));
			}
			return;
		}
		if(vlen(cur) < 1e-6){
			return;
		}
		const want = v.near ? state.lockDir : norm(sub(camV(), c));
		const goal = qmul(qarc(norm(cur), want), state.q);
		state.q = qnorm(qslerp(state.q, goal, followShare(qangle(state.q, goal), v.lockTau, dt)));
	};
	const lookAt = (at, done)=>{
		endFace(false);
		if(typeof at !== 'function'){
			return;
		}
		if(ins){ ins.unlock(); }
		glide.stop();
		state.face = { at, done: typeof done === 'function' ? done : null, dir: null, left: FACE_SECONDS };
	};

	// 拇指微手势(见 microGestures.js):左右划 = 转一步、前后划 = 放大 / 缩小、点一下 = 换视角(模块可另作他用)、点两下 = 开合面板
	const micro = createMicroGestures();
	const doMicro = (events)=>{
		if(!events.length || drag.on){      // 正抓着菜单挪:拇指蹭到的不算
			return;
		}
		const n = countMicro(typeof target.micro === 'function' && !flatOn() ? events.filter((e)=>!hook('micro', e)) : events);
		const turns = n.right - n.left;
		if(turns){
			turnStep(turns);      // 往右划 = 人往右转
		}
		const zooms = n.forward - n.backward;
		if(zooms){
			if(flatOn()){ flat.zoom(Math.pow(BALL_STEP, zooms)); }else if(viewNow().near){
				const next = state.lens * Math.pow(LENS_STEP, zooms);
				zoomLens(next < 1.04 ? 1 : next);
			}else{
				sizeBall(Math.pow(BALL_STEP, zooms));
			}
			sounds.play(zooms > 0 ? 'zoomIn' : 'zoomOut');
		}
		if(n.tap % 2 === 1 && (flatOn() || !hook('tap'))){
			swapView();
			sounds.play('toggle');
		}
		if(n.double % 2 === 1){
			summon();
			sounds.play('toggle');
		}
	};

	// 系统报的微手势,加上自己从关节认出来的左右划(系统常常不报,见 thumbSlide.js);两边都认出来的那一下只算一次
	const thumb = createThumbSlide();
	const thumbRight = v3(1, 0, 0);
	const fist = createFistTurn();
	let fistTold = 0;
	// 攥着拳横着挪:天跟着手走(从外面看 = 球的正面跟着手走);一格一格的转也在这儿往前走
	const stepTurns = (now, dt)=>{
		const away = session.visibilityState && session.visibilityState !== 'visible';
		const plate = flatOn();      // 看着平面盘:没有什么可转的,只认拳头 —— 攥着的那只手照样不算捏
		if(away || !hands){ fist.reset(); }
		else{
			fxHands.forEach((hand, i)=>{
				const c = controllers[i], { src, down } = c.userData, j = hand && hand.joints;
				if(!src || !src.hand || !j){ return; }
				if(palms.facing(src)){ fist.drop(src); return; }
				const d = fist.step(src, (n)=>(j[n] && j[n].visible !== false ? j[n].position : null), thumbRight, { now, dt, look: plate, brisk: viewNow().near ? 1 : BALL_BRISK, pressed: !!down && (down.target === 'sky' || down.target === 'late'), free: !pluck.holding(src) && !((pluck.armed(src) || { k: 0 }).k > 0.25) && (!down || down.target === 'late' || (down.target === 'sky' && !down.strum && !down.returned)) });
				if(fist.gap > OPENED_M){ c.userData.lately = null; }      // 捏过以后手张开过:那张卡是人要看的
				if(fist.started){
					// 慢慢攥拳,拇指先碰着食指:已经点开的那张卡收回去(头显有时在认出拳以前就报松手了)
					const lately = down && down.undo ? down : c.userData.lately;
					if(lately && lately.undo && ctx.now - lately.at < FIST_LATE_MS){ lately.undo(); lately.undo = null; }
					endHold(c, true); c.userData.down = null; pluck.forget(src); gestures.claim(src, true, true);
					// 指着菜单攥的拳:抓住的是菜单,天不动
					const over = c.userData.board;
					if(over && ctx.now - over.at < FIST_BOARD_MS && grabPanel(c, over.hit, 'fist')){ return; }
					endFace(false); glide.stop(); if(ins){ ins.unlock(); }
					sounds.play('pinch');
					if(fistTold < 2){ fistTold += 1; say(L('抓住了 · 左右挪手转动,松开就停', 'Got it · Move your fist left or right, let go to stop'), 2.5); }
				}
				if(d && !(dragBy && dragBy.c === c)){ turnBy(viewNow().near ? -d : d); }
			});
		}
		const g = glide.step(dt);
		if(g){ turnBy(g); }
	};
	const handWords = (now)=>{
		const list = micro.frame(session, now, palms.facing).filter((e)=>{
			const dir = e.type === 'right' ? 1 : (e.type === 'left' ? -1 : 0);
			if(!dir){ return true; }
			if(thumb.recent(e.src, now)){ return false; }
			thumb.heard(e.src, dir, now);
			return true;
		});
		if(session.visibilityState && session.visibilityState !== 'visible'){ thumb.reset(); return list; }
		const cam = xrCam(), m = cam && cam.matrixWorld && cam.matrixWorld.elements;
		if(m){ const l = Math.hypot(m[0], m[2]) || 1; thumbRight.x = m[0] / l; thumbRight.z = m[2] / l; }
		fxHands.forEach((hand, i)=>{
			const src = controllers[i].userData.src;
			if(!src || !src.hand){ return; }
			// 攥着拳、掌心朝着脸:当成捏着 —— 划到一半的作废,手放下来那一阵拇指挪的也不算
			const bt = src.gamepad && src.gamepad.buttons, busy = fist.closed(src) || palms.facing(src), dir = thumb.hand(src, src.handedness, hand, thumbRight, busy || !!(bt && bt[0] && bt[0].pressed), now);
			if(dir){ list.push({ type: dir > 0 ? 'right' : 'left', src }); }
		});
		return list;
	};

	// —— 每帧交给模块的(同一个对象) ——
	const eyes = { pass: 'eyes', width: 0, height: 0, pxPerRad: 0, fovDeg: 100, dir: v3(0, 0, -1), up: v3(0, 1, 0), lens: 1, camera: null };
	const lensPass = { pass: 'lens', width: 0, height: 0, pxPerRad: 0, fovDeg: 1, dir: v3(0, 0, -1), up: v3(0, 1, 0), lens: 1, camera: null };
	const ctx = {
		now: 0, dt: 0, real: 0, away: false, xrFrame: null, refSpace: null, head: v3(), gaze: v3(0, 0, -1), headUp: v3(0, 1, 0),
		view: state.view, mode: '', yaw: 0, q: state.q, origin: state.origin, ball: null, lens: 1, frames: 0,
	};
	const axisOf = (m, k, sign, out)=>{      // 矩阵的第 k 列(0 右、1 上、2 后)
		out.x = m[k * 4] * sign; out.y = m[k * 4 + 1] * sign; out.z = m[k * 4 + 2] * sign;
	};
	const fillCtx = ()=>{
		const h = headNow();
		ctx.head.x = h.x; ctx.head.y = h.y; ctx.head.z = h.z;
		const cam = xrCam();
		const g = gazeDir();
		if(g){ ctx.gaze.x = g.x; ctx.gaze.y = g.y; ctx.gaze.z = g.z; }
		const m = cam && cam.matrixWorld && cam.matrixWorld.elements;
		if(m){ axisOf(m, 1, 1, ctx.headUp); }
		ctx.view = state.view;
		ctx.mode = viewNow().mode;
		ctx.yaw = sky ? state.yaw : headingOf(state.q);
		ctx.q = state.q;
		ctx.ball = state.ball;
		ctx.lens = state.lens;
		ctx.frames = frames;
		return ctx;
	};

	const lockedLensAim = ()=>{
		const cfg = viewNow().lens;
		return cfg && cfg.followLocked && ins && ins.locked ? skySelected() : null;      // 锁定中就对准锁定的星(望远镜跟踪)
	};
	const updateLens = (dt)=>{
		const v = viewNow();
		const want = v.near && !!v.lens && !state.blend && state.lens > 1.04 && poseReady();
		if(!want && !lens.cam){
			return;
		}
		if(!lens.aim({ want, gaze: gazeDir(), head: camV(), z: state.lens, size: lensSize, at: lockedLensAim(), pxPerRad: eyes.pxPerRad, dt })){
			return;
		}
		const floor = ground.visible;
		ground.visible = false;      // 镜子里不画脚下的地面
		lens.render(scene, ()=>{
			const { cam } = lens;
			lensPass.width = lens.size;
			lensPass.height = lens.size;
			lensPass.fovDeg = cam.fov;
			lensPass.pxPerRad = lens.size / 2 / Math.tan(cam.fov * Math.PI / 360);
			axisOf(cam.matrixWorld.elements, 2, -1, lensPass.dir);
			axisOf(cam.matrixWorld.elements, 1, 1, lensPass.up);
			lensPass.lens = state.lens;
			lensPass.camera = cam;
			hook('beforeRender', lensPass);
		}, ()=>hook('afterRender', lensPass));
		ground.visible = floor;
	};

	// —— 交给模块的服务(onStart) ——
	const controllerOf = (who)=>(typeof who === 'number' ? controllers[who]
		: controllers.find((c, i)=>c.userData.src === who || (typeof who === 'string' && c.userData.src && sideOf(i) === who))) || null;
	const srcOf = (i)=>(controllers[i] ? controllers[i].userData.src : null);
	const services = {
		say, tell,
		lookAt,
		turn: (steps)=>turnByHand((viewNow().near ? 1 : -1) * steps * SNAP),
		setView: (id)=>{ setView(id); ctl.refresh(); },
		show: (t)=>(ins && t ? ins.show(t) : 'none'),
		close: ()=>{ if(ins){ ins.close(); } },
		unlock: ()=>(ins ? ins.unlock() : false),
		sounds,
		pulse,
		overlay,
		handle: ()=>handleMesh,
		session,
		state,
		ins,
		gestures,
		fx,
		refreshPanel: ()=>ctl.refresh(),
		panelOpen: ()=>!!ctl.open,
		openPanel: (on = true)=>{ if(!!on !== !!ctl.open){ forgetDowns(); setPanelOpen(!!on); } },
		closePanel: ()=>services.openPanel(false),
		endSession,
		flat,
		hintUp: ()=>hintLeft > 0 && !flatOn(),
		rayFor: (who)=>rayFor(controllerOf(who)),
		pinchPoint: (who)=>pinchPoint(typeof who === 'number' ? srcOf(who) : who),
		eyePixels: ()=>[eyes.width, eyes.height],
		lensOn,
		setLens: (f)=>zoomLens(Number(f) || 1),
		headNow: camV,
		gazeNow: gazeDir,
		lensRay: ()=>(lensOn() ? lensRay() : null),
		dip: ()=>unseen(),
		// 这条射线(或镜心)此刻点得到谁,同指着、点开的那一套
		pick: (ray, inLens)=>(inLens && lensOn() ? throughLens(viewNow().lens.aimWiden(state.lens)) : (adapter && ray ? adapter.pick(ray, 1) : null)),
		hover: ()=>(ins ? ins.hover : null),
		selected: ()=>(ins ? ins.selected : null),
		locked: ()=>!!(ins && ins.locked),
		pluck: {
			held: (i)=>!!srcOf(i) && pluck.holding(srcOf(i)),
			forget: (i)=>pluck.forget(srcOf(i)),
			pull: (i)=>{ const a = pluck.armed(srcOf(i)); return a ? a.k : 0; },
			drop: (i)=>{ const b = holding.of(srcOf(i)); return b ? pluck.release(b.target.key) : 0; },
		},
	};

	// —— 测试探针(见 xrProbe.js):只有离屏模拟头显放了探针对象才挂。three 的世界坐标就是会话参考空间 ——
	const theirs = target.probe || {};
	const plain = (p)=>({ x: p.x, y: p.y, z: p.z });
	// 板上一颗按钮的中心在参考空间的位置(给手去瞄):x、y = 画布上的位置占整块板的比例
	const pointOn = (mesh, size, x, y)=>{
		mesh.updateMatrixWorld(true);
		return plain(new THREE.Vector3((x - 0.5) * size.width, (0.5 - y) * size.height, 0).applyMatrix4(mesh.matrixWorld));
	};
	const detachProbe = attachProbe(xrProbe(), {
		engine: 'three',
		adapter,
		sounds,
		toWorldRay: (d)=>({ origin: camV(), direction: norm(v3(d.x, d.y, d.z)) }),
		toRefPos: plain,
		head: ()=>plain(headNow()),
		read: ()=>({
			view: state.view, q: { ...state.q }, lens: state.lens, S: 1,
			held: held.key, selected: ins && ins.selected ? ins.selected.key : null, locked: !!(ins && ins.locked), hover: ins && ins.hover ? ins.hover.key : null,
			banner: bannerOn() ? banner.text : '', hintPage, hint: hintNow(), hands, panel: !!ctl.open, strumming: strum ? strum.size : 0, zoom: gestures.active,
			...(typeof theirs.read === 'function' ? theirs.read() : {}),
		}),
		extra: {
			tag: ()=>(ins ? ins.tag : null),             // 指着的那一个的名牌
			closeCard: ()=>{ if(ins){ ins.close(); } },   // 同信息卡右上角的 ×
			card: ()=>cardProbe(ins),
			onCard: ()=>!!aim.card,             // 有一只手正指着信息卡
			// 信息卡上某个按钮的中心在参考空间的位置(模拟头显用手瞄着它捏,真点一下)
			cardPoint: (id, f = 0.5)=>{
				const b = ins && ins.layout ? ins.layout.buttons.find((x)=>x.id === id) : null;
				return b && hud.card && hud.card.visible ? pointOn(hud.card, CARD_M, (b.x + b.w * f) / CARD_W, (b.y + b.h / 2) / CARD_H / hud.ratio) : null;      // 板只显示画布上面那一截
			},
			// 面板此刻的页、按钮与说明;一颗按钮在参考空间的位置
			panel: ()=>(ctl.open && ctl.layout ? {
				buttons: ctl.layout.buttons.map((b)=>({ id: b.id, label: b.label, sub: b.sub || '', active: !!(b.active || b.on), dim: !!b.dim, off: !!b.off, primary: !!b.primary, box: [b.x, b.y, b.w, b.h], ...(b.track ? { value: b.track.value } : {}) })),
				notes: ctl.layout.labels.filter((l)=>l.note).map((l)=>l.text), texts: ctl.layout.labels.map((l)=>l.text).filter(Boolean), height: ctl.layout.height, tab: ctl.layout.tab, tabs: ctl.layout.tabs, back: ctl.layout.back, title: ctl.layout.title, lit: ctl.pressed, away, draws: panelDraws,
			} : null),
			panelPoint: (id, f = 0.5)=>{      // f:从左到右的几成(拖杆两头各让出一点,见 trackValue)
				if(id === GRAB_ID){ return ctl.open ? pointOn(panelMesh, PANEL_M, 0.5, BAR.y / PANEL_H) : null; }      // 板底下的横条
				const b = ctl.open && ctl.layout ? ctl.layout.buttons.find((x)=>x.id === id) : null;
				const pad = b && b.track ? b.track.pad : 0;
				return b ? pointOn(panelMesh, PANEL_M, (b.x + pad + (b.w - pad * 2) * f) / PANEL_W, (b.y + b.h / 2) / PANEL_H) : null;
			},
			// 真机上没有手可摆(scripts/quest_bench.mjs):照按钮正中点一下,走的是与手点一样的那条路
			press: (id)=>{
				setPanelOpen(true);
				for(let i = 0; i < 8; i += 1){
					const at = ctl.route(id), b = at && ctl.layout.buttons.find((x)=>x.id === at);
					if(!b){ return null; }
					ctl.click('panel', { u: (b.x + b.w / 2) / PANEL_W, v: 1 - (b.y + b.h / 2) / PANEL_H }, at);
					syncPanel();
					if(at === id){ return id; }
				}
				return null;
			},
			route: (id)=>(ctl.open ? ctl.route(id) : null),      // 要点到它,这会儿先点哪一颗(在这一页上 = 它自己)
			openPanel: (v)=>setPanelOpen(v),
			heldShape: ()=>holding.info(),
			setLens: (f)=>zoomLens(Number(f) || 1),      // 真机上没有两只手可比划:直接开到几倍
			// 眼前 near 米、偏右下一点,摆一颗当作拿在手上(t = 引擎的那颗;不给 = 收走)。只供在头显上量显卡
			pretend: (id, near = 0.4, slot = 0)=>{
				const h = headNow(), g = gazeDir(), t = id && adapter && adapter.target ? adapter.target(id) : null, r = g ? norm(cross(g, v3(0, 1, 0))) : null;
				if(!h || !g){ return false; }
				holding.pretend(t, t ? add(h, add(vscale(g, near), vscale(r, near * (slot ? -0.3 : 0.12)))) : null, slot);
				return !!t;
			},
			gloves: ()=>{ const { spare, ...on } = dots.check(); return on; },
			raysOn: ()=>controllers.some((c)=>c.visible !== false && !!c.userData.src && !!c.userData.line && c.userData.line.visible !== false),
			handlePoint: ()=>(handleMesh && handleMesh.visible ? plain(handleMesh.position) : null),
			// 圈此刻画在哪儿(指着的 / 选中的)、哪只手攥着
			rings: ()=>({ hover: hud && hud.hoverRet && hud.hoverRet.visible ? plain(hud.hoverRet.position) : null, picked: hud && hud.selRet && hud.selRet.visible ? plain(hud.selRet.position) : null }),
			fist: ()=>(fist.key ? fist.key.handedness : null),
			pull: ()=>{ const a = controllers.map((c)=>(c.userData.src ? pluck.armed(c.userData.src) : null)).find(Boolean); return a ? a.k : null; },      // 正拽着的那颗拽了几成
			lensAim: ()=>lensAim.key,
			// 平面盘演到哪儿了;盘上一颗星、按钮带上一颗按钮在哪儿
			flat: ()=>(flat ? flat.probe() : null),
			flatPoint: (id)=>{ const p = flat && flat.pointOf(id); return p ? plain(p) : null; },
			flatButton: (id)=>{ const p = flat && flat.barPoint(id); return p ? plain(p) : null; },
			// 信息卡现在在哪儿(离头多远、偏哪个方向,度)、动没动;看得全不全由调用方按视野算
			cardAt: ()=>{
				const p = hud && hud.pose, h = headNow();
				if(!p){ return null; }
				const d = sub(p.pos, h), r = vlen(d);
				return { yaw: Math.atan2(d.x, -d.z) * 180 / Math.PI, alt: Math.asin(d.y / r) * 180 / Math.PI, r, wide: 2 * Math.atan(p.w / 2 / r) * 180 / Math.PI, tall: 2 * Math.atan(p.h / 2 / r) * 180 / Math.PI };
			},
			cardFit: ()=>(hud && hud.card && hud.card.visible ? hud.card.scale.y / (hud.card.scale.x * hud.ratio) : null),      // 卡片上的字竖着拉长压扁了几成:1 = 没变形
			face: ()=>!!state.face,
			dark: ()=>(fadeMesh && fadeMesh.visible ? fadeMesh.material.opacity : 0),      // 眼前罩着的黑有多浓
			targetOf: (key)=>(ins && ins.selected && ins.selected.key === key ? ins.selected : null),
			// 3D 星盘的相位线:各线中点的方向(参考空间)与 key(拨弦测试瞄准用)
			aspectInfo: ()=>{
				const h = headNow();
				return (strum ? strum.lines(false) : []).map((it)=>{
					const at = vscale(add(it.a, it.b), 0.5);
					return { key: it.key, asp: it.asp, dir: norm(sub(at, h)), mid: at };
				});
			},
			...Object.fromEntries(Object.entries(theirs).filter(([k])=>k !== 'read')),
		},
	});

	let lastInside = null;
	let quads = null;         // 合成层(会话建好后才建,见 three/quads)
	// 还原只做一次:会话正常结束、开场失败、开场途中被系统结束,三条路都走这里
	let ended = false;
	let threw = false;
	let lastRt = null;       // three 给头显配的那张画布:会话一结束它只是撒手、不释放,留着渲染器的模块得自己收(见 keep.js)
	const tidy = ()=>{
		renderer.setAnimationLoop(null);
		// 这一套要留着(见 keep.js):手、面板、加粗线的着色器各留一份,下回进来不必重编
		if(hook('staying')){ try{ pinPrograms(renderer, [overlay, under, ground, lens.glass]); pinPrograms(renderer, [scene], (o)=>!!(o.userData && o.userData.questFat)); }catch(e){ console.error('[沉浸] 留着色器', e); } }
		focus.dispose();
		cancelHolds();
		endFace(false);
		if(started){ hook('onEnd'); }
		if(winFrames){ winFrames.restore(); }
		renderer.xr.enabled = saved.xrEnabled;
		renderer.autoClear = saved.autoClear;
		if(saved.clear){ renderer.setClearColor(saved.clear.color, saved.clear.alpha); }
		if(strum){ strum.clear(); }   // 正抖着的相位线:原线放回来
		if(!sky){
			scene.position.copy(saved.position);
			scene.quaternion.copy(saved.quaternion);
			scene.scale.copy(saved.scale);
			scene.matrixAutoUpdate = saved.matrixAutoUpdate;
		}
		camera.position.copy(saved.cam.position);
		camera.quaternion.copy(saved.cam.quaternion);
		camera.fov = saved.cam.fov;
		camera.zoom = saved.cam.zoom;
		if(saved.cam.aspect !== undefined){ camera.aspect = saved.cam.aspect; }
		camera.near = saved.cam.near;
		camera.far = saved.cam.far;
		if(typeof camera.updateProjectionMatrix === 'function'){ camera.updateProjectionMatrix(); }
		offScript();
		holding.dispose();
		fx.dispose();
		sounds.dispose();
		micro.reset();
		detachProbe();
		session.removeEventListener('inputsourceschange', onInputsChange);
		gestures.dispose();
		if(refSpace && refSpace.removeEventListener){ refSpace.removeEventListener('reset', onRecenter); }
		controllers.forEach((c)=>{
			c.removeEventListener('selectstart', onSelectStart);
			c.removeEventListener('select', onSelect);
			c.removeEventListener('selectend', onSelectEnd);
			c.removeEventListener('connected', onConnected);
			c.removeEventListener('disconnected', onDisconnected);
			if(c.userData.reticle){
				overlay.remove(c.userData.reticle);
				disposeMesh(c.userData.reticle);
				c.userData.reticle = null;
				overlay.remove(c.userData.dot);
				disposeMesh(c.userData.dot);
				c.userData.dot = null;
			}
			c.userData.src = null;
			c.userData.down = null;
			if(c.parent){ c.parent.remove(c); }
			disposeMesh(c.userData.line);
			c.remove(c.userData.line);
			c.userData.line = null;
		});
		handGroups.forEach((h)=>{ if(h.parent){ h.parent.remove(h); } });
		dots.dispose();
		disposeMesh(backdrop);
		// 合成层:只释放图层(换模块时会话管家已换上加载画面的图层),板换回原材质,挖洞材质释放
		if(quads){ quads.dispose(); quads = null; }
		[panelMesh, handleMesh, hintMesh, fadeMesh, ...(hud ? [hud.tag, hud.card, hud.hoverRet, hud.selRet, hud.leader] : [])].forEach(disposeMesh);
		fade.cancel();
		lens.dispose();
		if(legible){ legible.restore(); }
		if(care){ care.restore(); }
		applyInsideHide(false);
		offLang();
		if(flat){ flat.dispose(); }
		if(ins){ ins.dispose(); }
		scene.remove(ground);
		ground.children.forEach(disposeMesh);
	};
	const restore = ()=>{
		if(ended){
			return;
		}
		ended = true;
		// 收尾中途哪一步抛了错,后面这几步照做:模块、应用都得知道这一场结束了 —— 不然应用以为人还在这一页,会话停着没人接,最后整个应用被关掉
		const step = (f)=>{ try{ f(); return true; }catch(e){ console.error('[沉浸] 收尾', e); return false; } };
		const ok = step(tidy);
		if(!ok && winFrames){ winFrames.restore(); }
		if(resume){ step(()=>resume({ ok: ok && started && !threw, rt: lastRt })); }      // 排在最后:天文馆在这里连渲染器一起收掉(或停好,见 keep.js)
		// 开场失败的:会话收完尾、画布尺寸放回后由 restoreCanvas 统一补画;模块已卸掉的不碰
		if(!threw && alive() && typeof target.wake === 'function'){ step(()=>target.wake(2)); }
	};
	// 会话一拿到就挂结束监听:开场途中被系统结束(摘头显、按系统键)也能还原、也能通知调用方。
	// 开场已经以报错交还调用方的(threw),之后会话真正结束时不再通知,免得把调用方随后新开的会话也当成结束了
	// 开场(setSession)途中会话就结束了:先不通知,等开场的结果 —— 开场报错就只以报错交还,开场成功才补一次「结束」
	// (否则同一次进入既「结束」又报错,调用方两头处理)
	let settingUp = true;
	let endedInSetup = false;
	const finished = new Promise((resolve)=>{
		session.addEventListener('end', ()=>{
			restore();
			if(threw && gaveUpWaiting){
				// 开场失败、等不到 1 秒先报错走了的:结束事件晚到,three 的收尾(同一次派发里排在后面)跑完再放回画布
				setTimeout(restoreCanvas, 0);   // 隔一拍宏任务(微任务会插在两个监听之间,见 endAndWait)
			}
			if(onEnd && !threw){
				if(settingUp){
					endedInSetup = true;
				}else{
					onEnd();
				}
			}
			resolve();
		}, { once: true });
	});

	if(!uiOk){
		// 画不出面板(拿不到画布):进去了也没法调整、用手时也没法退出 —— 不进,交给调用方提示
		threw = true;
		restore();
		await endAndWait();
		restoreCanvas();
		throw new Error(L('沉浸面板画不出来', 'the menu could not be drawn'));
	}
	// 会话里的加粗线、手与面板、房间的黑底也先备好(模块自己的那些由各模块在这之前备过)。换模块交来的会话,加载画面一直画到新图层换上:
	// 趁这时候慢慢备。新开的会话没有东西遮着:只交代显卡去编,不等
	const warmHere = async ()=>{
		if(typeof renderer.compile !== 'function'){ return; }
		// 手的样子要等头显报出关节才建(进来几帧以后):先拿一只空手建一份、藏着,着色器这时就编好
		if(THREE.RawShaderMaterial && THREE.Group){ const spare = new THREE.Group(); spare.joints = {}; dots.update(spare, 'spare'); overlay.add(spare); }
		if(warm){
			[overlay, under].forEach((r)=>{ if(r){ try{ renderer.compile(r, camera); }catch(e){ /* 头一帧再编 */ } } });
			if(care){ care.clear(); careFor(viewNow().near); }
			return;
		}
		if(!isRelayedSession(session)){
			try{ renderer.compile(overlay, camera); }catch(e){ /* 头一帧再编 */ }
			return;
		}
		const pace = createPace({ xr, gone: ()=>ended || !alive() }), until = performance.now() + WARM_MS, rest = ()=>({ pace, limit: Math.max(0, until - performance.now()) });
		await warmUp(renderer, overlay, rest());
		if(under){ await warmUp(renderer, under, rest()); }
		if(care && !pace.gone()){
			care.clear();
			careFor(viewNow().near);
			await pace.turn();
			await warmUp(renderer, scene, rest());
		}
	};
	try{
		await warmHere();
		// 备的时候会话没了、模块关了:不往下挂,后面照「开场途中」的两种收场
		if(!ended && alive()){
			renderer.xr.enabled = true;
			renderer.xr.setReferenceSpaceType('local-floor');
			// 按头显屏幕原生分辨率渲染、注视点压到轻档(见 xrSupport):要在 setSession 之前设
			if(typeof renderer.xr.setFramebufferScaleFactor === 'function'){ renderer.xr.setFramebufferScaleFactor(renderScaleFor(session)); }
			if(typeof renderer.xr.setFoveation === 'function'){ renderer.xr.setFoveation(XR_FOVEATION); }
			await renderer.xr.setSession(session);
			if(isRelayedSession(session)){ replayInputSources(session); }   // 换模块交来的会话:手柄早连上了,补发一次让 three 认上
		}
	}catch(e){
		// 开场失败(参考空间不支持、显卡上下文切不过去等):场景与渲染器原样还原,会话关掉,错误交给调用方提示
		threw = true;
		settingUp = false;
		restore();
		await endAndWait();
		restoreCanvas();
		throw e;
	}
	settingUp = false;
	if(!ended && !alive()){
		// 开场途中模块被卸掉(渲染器已释放):不往死渲染器上挂帧循环,还原、关会话
		threw = true;
		restore();
		await endAndWait();
		restoreCanvas();
		throw new Error(L('模块已关闭', 'this page was closed'));
	}
	if(ended){
		if(endedInSetup && onEnd){ onEnd(); }
		return finished;
	}
	refSpace = renderer.xr.getReferenceSpace ? renderer.xr.getReferenceSpace() : null;
	if(refSpace && refSpace.addEventListener){ refSpace.addEventListener('reset', onRecenter); }
	started = true;
	if(typeof onStarted === 'function'){ onStarted(); }      // 应用从这里起才算「进去了」:这个函数要到会话结束才返回
	hook('onStart', services);
	if(notice){ tell(notice, 10); }      // 上一页没进成,回到这里的:说一声为什么
	if(focus.away){ tellAway(true); }      // 一进来就盖着系统菜单
	if(sky && !viewNow().near){ putBall(); }
	place();
	quads = createQuads({
		session, renderer, refSpace, camera, overlay,
		planes: [[panelMesh], [handleMesh], [hintMesh], ...(hud ? [[hud.tag], [hud.card, ()=>hud.ratio]] : [])],
	});

	// 帧率保底(见 quality.js):掉帧就自动降清晰度;降到底还不够,请模块换省的画法
	const quality = createQualityGovernor({
		session,
		setFoveation: (v)=>{ if(typeof renderer.xr.setFoveation === 'function'){ renderer.xr.setFoveation(v); } },
		onStruggle: typeof target.onStruggle === 'function' ? ()=>hook('onStruggle') : null,
	});
	let last = null;   // 第一帧不动:帧时间戳与 performance.now() 未必同一起点,拿它当基准会算出负的时间步
	let aWas = false;
	let bWas = false;
	let reeling = false;
	let snapArmed = true;
	let frames = 0;
	let measureFrom = 2;      // 开场头两帧 XR 相机位姿还没更新
	let alignYaw = !startYawFixed;   // 头位第一次测到时把天球正面转到人面前(开场与重新居中各一次)
	let poseLive = false;     // 重新居中时位姿早已在更新:新头位多低都照实采信(只有开场那几帧的低值才可能是还没更新)
	let posed = !warm;        // 叫醒的渲染器手里还是上一回的头位,位姿没到时 three 不改它:等到真有这一帧的位姿再画,画了就照实采信
	// 模块的钩子可能动过渲染器(传贴图、画别的目标):three 只在回调之前绑一次头显的目标,画之前绑回去
	const targetNow = ()=>(typeof renderer.getRenderTarget === 'function' ? renderer.getRenderTarget() : undefined);
	// 头显浏览器里 three 每画完一遍就把深度作废(updateMultisampleRenderTarget 里的 invalidateFramebuffer),下一遍读到什么没准:
	// 每一遍都从干净的深度画起
	const clearDepth = ()=>{ if(typeof renderer.clearDepth === 'function'){ renderer.clearDepth(); } };
	const rebind = (rt)=>{ if(rt !== undefined && renderer.getRenderTarget() !== rt){ renderer.setRenderTarget(rt); } };

	// 头位第一次测到(开场、复位、重新居中之后)
	const headArrived = ()=>{
		headMeasured = true;
		if(hud){ hud.recenter(); }
		if(flat){ flat.recenter(); }
		if(tucked){ tucked.p = null; }
		state.lockDir = null;      // 重新居中后正前方换了:锁着的、正转过去的都按新的算
		if(state.face){ state.face.dir = null; }
		placeHandle(true);
		syncPanel();
		if(panelMesh && panelMesh.visible){
			if(landing){ land(panelHome()); }else{ placePanel(); }   // 位姿没到时面板按默认眼高 / 旧头位摆过,测到新头位再按它摆正;正滑回去的接着滑
		}
		if(!state.orbHead){
			state.orbHead = head.clone();
			state.orbYaw = yawOfHead();
		}
		if(sky){
			anchorFloor();
			if(!viewNow().near){ putBall(); }
		}
		if(alignYaw){
			alignYaw = false; glide.stop();
			state.q = qyaw(yawOfHead());   // 天球正面对着人(测到得晚也照样对上)
			state.yaw = headingOf(state.q);
		}
	};
	// 头位:开场头两帧 XR 相机位姿还没更新,之后取一次实测值(坐着用也能正好在球心),只取一次,免得球跟着头晃
	const measureHead = ()=>{
		if(headMeasured || frames < measureFrom || !renderer.xr.getCamera){
			return;
		}
		const p = eyeMid();
		const y = p ? p.y : 0;
		if(y > HEAD_MIN_Y || (y > 0.05 && (poseLive || frames - measureFrom >= HEAD_FALLBACK_FRAMES))){
			head.set(p.x, p.y, p.z);
			headArrived();
		}
	};
	// 摇杆、按键、拇指划、两手拉开
	// 握把键:指着星 = 摘到手上,手上拿着 = 放回去;没指着星 = 锁定 / 解锁开着卡片的那颗
	const stepGrip = (c, i)=>{
		const { src } = c.userData, gp = src && !src.hand && src.gamepad, on = !!(gp && gp.buttons && gp.buttons[1] && gp.buttons[1].pressed), was = c.userData.grip;
		c.userData.grip = on;
		if(!on && was){ letPanel(c, 'grip'); }
		if(!on || was || was === undefined){ return; }
		const hit = pastCard(c, i, pick(c));
		if(!pluck.holding(src) && hit && hit.target === 'panel' && !c.userData.down && grabPanel(c, hit, 'grip')){ return; }
		if(flatOn()){ return; }
		activeHand = c;
		if(pluck.holding(src)){ pluck.begin(src, null); pulse(src, 0.4, 24); return; }
		if(hit){ return; }
		const star = lensOn() ? lensAim.target : aimPress(c, i, src);
		if(star && pluck.take(src, star)){ return; }
		takeSide(c.userData.ray ? c.userData.ray.origin : aimOrigin);
		const did = ins.grip();
		if(did === 'lock' || did === 'unlock'){ pulse(src, 0.6, 40); }
	};
	const readInputs = (xrFrame, now, dt)=>{
		// 系统菜单盖在上面时不读手柄(键松开前的状态也清掉,回来不会误触发)
		const s = sessionVisible(session) ? readSticks(session) : { x: 0, y: 0, a: false, b: false, squeeze: false, src: null };
		if(ins && !focus.away){ controllers.forEach(stepGrip); }
		if(s.b && !bWas){
			summon();   // 扣着扳机指着把手时按 B:松手不再按把手再开合一次(按下时记的命中作废)
		}
		bWas = s.b;
		if(s.a && !aWas){
			swapView();
			if(sky){ pulse(s.src, 0.3, 20); }
		}
		aWas = s.a;
		const v = viewNow();
		// 扣着扳机指着一颗星、把摇杆往回拉:拽到手上。这一推用掉了,回中以前不拿它缩放、转身
		if(reeling && Math.hypot(s.x, s.y) < SNAP_OFF){ reeling = false; }
		if(!reeling && s.y > SNAP_ON && Math.abs(s.x) < s.y){
			controllers.forEach((c)=>{
				const { src } = c.userData, a = src && !src.hand ? pluck.armed(src) : null;
				if(a){ reeling = pluck.take(src, a.target) || reeling; }
			});
		}
		const sx = reeling ? 0 : dz(s.x);
		const sy = reeling ? 0 : dz(s.y);
		if(drag.on){
			drag.push(-dz(s.y) * dt * 0.9);      // 抓着板:摇杆前后只推远拉近,不转身、不缩放。松开板时摇杆还推着:这一推用掉了,回中以前不算数
			snapArmed = false;
			reeling = Math.hypot(s.x, s.y) >= SNAP_OFF;
		}else if(flatOn()){
			if(sy){ flat.zoom(Math.exp(-sy * dt * 1.2)); }
		}else if(v.near){
			// 分段转向:推过阈值转一步并轻震一下,回中后才能再转(锁定中转身 = 解除锁定)
			if(!snapArmed && Math.abs(s.x) < SNAP_OFF){
				snapArmed = true;
			}
			if(snapArmed && !reeling && Math.abs(s.x) > SNAP_ON){
				turnByHand(Math.sign(s.x) * SNAP);   // 往右推 = 人往右转一步(天球相对人往左挪),与头显上通行的分段转向同向
				snapArmed = false;
				pulse(s.src, 0.2, 14);
			}
			// 上下:放大镜(前推放大、后拉缩小,拉回 1 倍就收起)。站在球心时缩放整个天球角度不变、看不出变化,所以这里换成放大镜
			if(sy && !(typeof target.stick === 'function' && hook('stick', { x: sx, y: sy, dt })) && v.lens){
				const before = state.lens;
				zoomLens(state.lens * Math.exp(-sy * dt * v.lens.stickRate));
				if(before <= 1.04 && state.lens > 1.04){ pulse(s.src, 0.15, 12); }
			}
		}else{
			if(sx){ turnByHand(-sx * dt * 1.6); }
			if(sy){ sizeBall(sky ? Math.exp(-sy * dt * 1.2) : 1 - sy * dt * 1.2); }
		}
		controllers.forEach((c, i)=>{ lookPalm(i); if(c.userData.src){ palms.met(c.userData.src); } });
		const g = gestures.frame(xrFrame, refSpace, dt);
		doMicro(handWords(now));
		stepTurns(now, dt);
		if(g.zoom !== 1){
			if(flatOn()){ flat.zoom(g.zoom); }else if(viewNow().near){ zoomLens(state.lens * lensZoom(g.zoom)); }else{ sizeBall(g.zoom); }
		}
		return { g, src: s.src };
	};
	// 提示:开场几秒、在把手上方,之后收起;模块的临时说明也在这块板上
	const stepHint = (dt)=>{
		if(!hintMesh){
			return;
		}
		const was = hintLeft, plate = flatOn();
		if(!plate){ hintLeft -= dt; }      // 看着平面盘:那几页说的手势都用不上,又会压住盘下的按钮 —— 先停着,回到天空再接着放
		banner.age += dt;
		// 捏合那页自己显示完(不是开面板收掉的),头显支持微手势的再接一页微手势;之后再接一页招牌动作(各每次沉浸一次)
		if(was > 0 && hintLeft <= 0 && !ctl.open){
			if(hintPage === 0 && !microHinted && hands && microShown()){
				microHinted = true;
				hintPage = 1;
				hintLeft = HINT_SECONDS;
				paintHint();
			}else if(hintPage < 2 && !moreHinted){
				moreHinted = true;
				hintPage = 2;
				hintLeft = HINT_SECONDS;
				paintHint();
			}
		}
		if(banner.left > 0){
			banner.left -= dt;
			if(banner.left <= 0){
				banner.text = '';
				if(hintLeft > 0){ paintHint(); }      // 说明收起:提示板换回原来那页
			}
		}
		if(banner.dirty && banner.age >= BANNER_GAP_S){ paintHint(); }
		hintMesh.visible = ((hintLeft > 0 && !plate) || (bannerOn() && !ctl.open)) && poseReady();
		if(hintMesh.visible){
			const h = headNow();
			const at = orreryOpen() ? ORRERY_HINT : HINT_POSE;
			const card = hud && hud.card && hud.card.visible ? hud.card : null;
			const clear = hintClear(h, handleYaw, { ...at, width: HINT_M.width * hintWide / HINT_W, height: HINT_M.height }, card ? { center: card.position, width: CARD_M.width * card.scale.x, height: CARD_M.height * card.scale.y } : null, hintSide);
			hintSide = clear.side;
			const p = panelPose(h, clear.yaw, at);
			hintMesh.position.set(p.x, p.y, p.z);
			hintMesh.lookAt(h.x, h.y, h.z);
		}else{
			hintSide = 0;
		}
	};
	// 射线:落到板上就截短到落点、变亮并在落点亮一个小圈;两只手都指着板时,指在按钮上的那只说了算
	const aim = { hover: null, hoverBy: null, star: null, starBy: null, card: null, pull: null, blocked: null };
	let aimDt = 0;
	// 新的在前
	const noteAim = (c, star, dt)=>{
		const list = c.userData.aimed;
		for(let k = list.length - 1; k >= 0; k -= 1){ list[k].s += dt; if(list[k].s > PRESS_LOOK_S){ list.length = k; } }
		if(star){ list.unshift({ t: star, s: 0 }); }
	};
	// 射线与天上的光点。指着星:线一直连到那颗星(吸附时手其实偏开一点,光点仍照手真正指的地方画,看得出偏了多少)
	const rayEnd = new THREE.Vector3();
	const SKY_M = 100;
	const drawRay = (c, line, spot, hit, star, aims, closed)=>{
		if(!line){ return; }
		line.visible = !closed;
		if(spot){ spot.visible = false; }
		if(closed){ return; }
		if(hit){ castRay(line, 0, 0, -Math.max(0.05, hit.distance), 'panel'); return; }
		const ray = c.visible === false || !aims ? null : c.userData.ray, at = star ? holding.starAt(star) : null;
		const p = ray && spot ? skyPoint(ray, at) : null;
		if(p){ putDot(spot, headNow(), p); }
		const to = at || p;
		if(!to){ castRay(line, 0, 0, -1.5, 'idle'); return; }
		rayEnd.set(to.x, to.y, to.z);
		c.worldToLocal(rayEnd);
		castRay(line, rayEnd.x, rayEnd.y, rayEnd.z, at ? 'star' : 'idle');
	};
	// 射线落在天上(球面上)哪一处,与那儿的星一样远;从外面看、没碰着球 = null
	const skyPoint = (ray, at)=>{
		if(flatOn()){ return flat.spot(ray); }
		const { origin: o } = ray, d = norm(ray.direction), h = headNow();
		if(viewNow().near && (sky || !(ballRadius() > 0))){ const r = at ? vlen(sub(at, h)) : SKY_M; return add(h, vscale(d, r)); }
		const c = viewNow().near ? v3(scene.position.x, scene.position.y, scene.position.z) : ballCentre(), r = at ? vlen(sub(at, c)) : ballRadius(), v = sub(o, c), b = dot(v, d), k = b * b - (dot(v, v) - r * r);
		if(k < 0){ return null; }
		const t = dot(v, v) < r * r ? -b + Math.sqrt(k) : (at && dot(sub(at, c), d) > 0 ? -b + Math.sqrt(k) : -b - Math.sqrt(k));
		return t > 0 ? add(o, vscale(d, t)) : null;
	};
	// 信息卡只是挡在手与星之间:卡上那一处没有可点的,眼睛里这颗星又没被卡遮着 —— 人指的是星(选中一颗以后,它自己的卡常常这样挡着,怎么捏都捏不到它)
	const eyeRay = new THREE.Vector3(), eyeAt = new THREE.Vector3();
	const pastCard = (c, i, hit)=>{
		if(!hit || hit.target !== 'card' || lensOn()){ return hit; }
		const uv = cardUv(hit.uv), star = aimAt(c, i), at = star ? holding.starAt(star) : null, h = headNow(), own = !!at && !!ins.selected && ins.selected.key === star.key;
		if(!at){ return hit; }
		// 那一处有按钮、有曲线:只有正正地对着选中的那颗时才算指星
		if(hitCard(ins.layout, uv.u, uv.v)){ const { origin: o, direction: d } = c.userData.ray; if(!own || dot(norm(sub(at, o)), norm(d)) < PAST_COS){ return hit; } }
		raycaster.set(eyeAt.set(h.x, h.y, h.z), eyeRay.set(at.x - h.x, at.y - h.y, at.z - h.z).normalize());
		const over = raycaster.intersectObjects([hud.card], false).some((x)=>x.uv && hud.onBody({ u: x.uv.x, v: x.uv.y }));
		if(typeof raycaster.setFromXRController === 'function'){ raycaster.setFromXRController(c); }      // 后面还要照这只手的射线挑星
		if(over){ return hit; }
		if(own && (c === activeHand || !activeHand)){ aim.blocked = c.userData.ray.origin; }      // 卡片换到这只手够不着的那一边去。只听最近按过的那只:两只手都指着它时,一边让一次会来回甩
		return null;
	};
	const aimHand = (c, i, zooming)=>{
		const { src } = c.userData, closed = !!src && !!src.hand && fist.closed(src), hit = closed ? null : pastCard(c, i, pick(c));
		// 没落在板上:看它指着哪颗星(按过扳机的那只手优先);两手正在缩放 / 放大镜开着 / 攥着拳:手不指星。
		// 正捏着一颗往回拽:一直算指着它 —— 手一收射线就扫开了,名牌不跟着乱跳
		if(hit && hit.target === 'panel'){ c.userData.board = { hit, at: ctx.now }; }else if(!closed){ c.userData.board = null; }
		const armed = src ? pluck.armed(src) : null, aims = !hit && !zooming && !closed && !lensOn();
		const star = aims ? (armed ? armed.target : aimAt(c, i)) : null;
		noteAim(c, star, aimDt);
		if(star && (!aim.star || c === activeHand)){
			aim.star = star;
			aim.starBy = c;
			aimOrigin = c.userData.ray ? c.userData.ray.origin : null;
		}
		const onCard = !!hit && hit.target === 'card';
		if(onCard && !aim.card){ aim.card = hit; }
		if(hit && c.userData.src){
			let onUi = false;
			if(onCard){
				const uv = cardUv(hit.uv);
				onUi = cardStopsToss(ins.layout, uv.u, uv.v);
			}else{
				onUi = onButton(hit);
			}
			if(onUi){ uiHands.add(c.userData.src); }   // 指在按钮上(卡片上空白处不算:往外抛时射线常从卡片上扫过)
		}
		const { line, reticle: r, dot: spot } = c.userData;
		drawRay(c, line, spot, hit, star, aims, closed);
		if(r){
			r.visible = !!(hit && hit.point);
			if(r.visible){
				const h = headNow();
				r.position.copy(hit.point);
				r.lookAt(h.x, h.y, h.z);
			}
		}
		if(hit && !onCard && (!aim.hover || (!onButton(aim.hover) && onButton(hit)))){
			aim.hover = hit;
			aim.hoverBy = c;
		}
	};
	const aimHands = (zooming, dt)=>{
		aim.hover = null; aim.hoverBy = null; aim.star = null; aim.starBy = null; aim.card = null; aim.pull = null; aim.blocked = null;
		aimDt = dt;
		uiHands.clear();
		aimOrigin = null;
		for(let i = 0; i < controllers.length; i += 1){ aimHand(controllers[i], i, zooming); }
		if(flat && flat.hoverBar(aim.hover && aim.hover.target === 'flat' ? aim.hover.uv : null)){ pulse(aim.hoverBy && aim.hoverBy.userData.src, 0.12, 10); }
		if(!ins){
			return;
		}
		controllers.forEach((c)=>{ const a = c.userData.src ? pluck.armed(c.userData.src) : null; if(a && a.k > 0.08){ aim.pull = { key: a.target.key, k: a.k }; } });
		if(lensOn()){
			aim.star = lensAim.step(dt, viewNow().lens.aimWiden(state.lens));   // 放大镜:镜心对着的那颗当「指着」,停一会儿就选中
			aim.starBy = null;
		}else{
			lensAim.drop();
		}
		if(ins.aim(calmAim(aim.star, dt)) && ins.hover){
			pulse(aim.starBy && aim.starBy.userData.src, 0.08, 8);   // 震指着它的那只手(还没按过扳机也震)
		}
		const moved = ins.cardHoverAt(aim.card ? cardUv(aim.card.uv) : null);
		if(moved && ins.cardHover){
			pulse(activeHand && activeHand.userData.src, 0.1, 8);
		}
		ins.tick(dt);
		if(aim.blocked){ takeSide(aim.blocked); }
		hud.update({ wall: flat && flat.landed ? flat.board() : null, h: camV(), aimOrigin: ()=>lastAimOrigin, blocked: !!aim.blocked, aimed: !!aim.card, panel: ctl.open ? panelMesh : null, gaze: gazeDir(), gazeYaw: -yawOfHead() * 180 / Math.PI, anchor: holding.any && !ins.held ? skySelected() : null, through: lensOn() ? lens.through : null, pull: aim.pull, bare: typeof target.swift === 'function' && target.swift(ins.selected), dt, held: ins.held ? holding.grip(ins.selected.key) : null,
			press: moved || controllers.some((c)=>c.userData.down && c.userData.down.target === 'card'), gap: lensOn() ? Math.min(LENS_CARD_MAX, lensFov(lensFactor(lensSize)) / 2 + LENS_CARD_GAP) : undefined });
	};
	// 天在飞快地走时星一颗接一颗从手指前头掠过:停住 AIM_REST_S 才报名字、才震(捏下去照样立刻选中此刻指着的那颗)
	const passing = { key: null, t: 0 };
	const calmAim = (star, dt)=>{
		if(!star || lensOn() || !(typeof target.hurry === 'function' && target.hurry(star)) || (ins.hover && ins.hover.key === star.key)){ passing.key = null; return star; }
		if(passing.key !== star.key){ passing.key = star.key; passing.t = 0; return null; }
		passing.t += dt;
		return passing.t >= AIM_REST_S ? star : null;
	};
	let panelWaits = false, panelDraws = 0;
	const stepPanel = (dt)=>{
		const was = ctl.hover;
		if(!drag.on){ ctl.hoverAt(aim.hover ? aim.hover.target : null, aim.hover ? aim.hover.uv : null); }      // 抓着板:板追着射线走,射线会从按钮上扫过
		if(ctl.hover && ctl.hover !== was && aim.hoverBy){
			pulse(aim.hoverBy.userData.src, 0.12, 10);   // 移到新按钮上:轻轻一下
		}
		ctl.tick(dt);
		// 面板内容跟着应用状态走(时间、命盘、显示项……):每隔几帧比一次指纹,变了才重画
		if(ctl.open && frames % (ctl.running ? RUN_REFRESH_FRAMES : REFRESH_FRAMES) === 0){
			ctl.refresh();
		}
		// 信息卡这一帧刚重画过:面板晚一帧,两块大板不挤在同一帧里传
		panelWaits = ctl.dirty.panel && !!(hud && hud.painted) && !panelWaits;
		if(ctl.dirty.panel && ctl.open && !panelWaits){
			panelMesh.userData.repaint();
			panelDraws += 1;
			ctl.dirty.panel = false;
		}
		if(ctl.dirty.handle){
			handleMesh.userData.repaint();
			ctl.dirty.handle = false;
		}
	};
	renderer.setAnimationLoop(timed(`${(ctl.state && ctl.state.module) || target.kind || ''}`, (t, xrFrame)=>{
		// 只跑头显的帧:three 的 setAnimationLoop 同时在窗口上挂了一份(沉浸时本不该跑),
		// 而我们代为推进窗口逐帧回调(winFrames)会把它也推起来 —— 不拦的话每帧整套逻辑跑两遍、场景画两遍
		// (头显实测:3D 星盘每帧多 2–3 毫秒、每秒 6 帧赶不上;放大镜跟着闪)
		if(!xrFrame || ended || ending){
			return;
		}
		if(!posed){
			if(refSpace && typeof xrFrame.getViewerPose === 'function' && !xrFrame.getViewerPose(refSpace)){ return; }
			posed = true; measureFrom = 0; poseLive = true;
		}
		const now = typeof t === 'number' ? t : performance.now();
		const rt = targetNow();
		if(rt && rt.isXRRenderTarget){ lastRt = rt; }
		focus.look();
		if(winFrames){ winFrames.tick(now); }
		quality.frame(now, xrFrame, refSpace);
		const real = last === null ? 0 : Math.max(0, Math.min(0.1, (now - last) / 1000));
		const dt = focus.away ? 0 : real;      // 系统菜单盖着:会自己走的都停
		last = now;
		stepFade(real);
		if(recentered){
			recentered = false;
			headMeasured = false;
			measureFrom = frames + 1;   // 下一帧起位姿已在新参考空间里
			poseLive = true;
			alignYaw = !startYawFixed;  // 重新居中 = 「我现在面对的就是正前方」:天球正面再对一次
			if(hud){ hud.recenter(); }
			if(tucked){ tucked.p = null; }
			state.orbHead = null;   // 捧在面前的球回到重新居中后的正前方
			state.orbYaw = 0;
			if(panelMesh && panelMesh.visible){ placePanel(); }
		}
		ctx.now = now; ctx.dt = dt; ctx.real = real; ctx.away = focus.away; ctx.xrFrame = xrFrame; ctx.refSpace = refSpace;
		if(target.beforeFrame){ hook('beforeFrame', fillCtx()); }
		syncViews();
		const { g, src } = readInputs(xrFrame, now, dt);
		measureHead();
		frames += 1;
		if(frames === STEADY_FRAMES){ roomSteady(); }
		// 从外面看时人走进球里:换成站在里头。量到球「应在」的位置(本帧 place 之前 scene 还停在上一帧:
		// 刚按 A 换过来的那一帧它还在头上,按它量会当场判成走进去、立刻弹回站在球心)
		if(!viewNow().near && headMeasured && !state.blend && !flatOn() && vlen(sub(headNow(), ballCentre())) < ballRadius() * viewNow().walkIn){
			walkIn();
			ctl.refresh();
			pulse(src, 0.4, 30);
		}
		if(state.blend){
			state.blend.t += dt;
			if(state.blend.t >= BLEND_SECONDS){ state.blend = null; }
		}
		updateLock(dt);
		place();
		const inside = viewNow().near;
		if(care){
			care.clear();
			if(care.due()){
				careFor(inside);
			}else if(inside !== lastInside){
				care.sides(inside);
			}
			if(inside !== lastInside){
				lastInside = inside;
				applyInsideHide(inside);
			}
		}
		stepBackdrop();
		for(let i = 0; i < fxHands.length; i += 1){ if(fxHands[i]){ dots.update(fxHands[i], sideOf(i)); } }
		if(target.afterPlace){ hook('afterPlace', fillCtx()); }
		if(flat){ flat.step({ dt, head: camV(), look: gazeDir(), busy: ctl.open }); }
		holding.step(xrFrame, refSpace, dt);
		if(tucked){ untuckPanel(); }
		stepHolds(dt);
		stepPresses(dt);
		stepSlides();
		stepDrag(dt);
		stepLensTop(dt);
		if(strum){ strum.step(dt); }
		fx.step(dt, fxHands, headNow());
		stepAway(dt);
		placeHandle(false);   // 先定把手朝向,提示跟着它摆(同一帧里两者朝向一致)
		stepHint(dt);
		aimHands(!!g.mode, dt);
		readEyes(xrCam(), eyes);
		updateLens(dt);
		stepPanel(dt);
		if(quads){ quads.sync(xrFrame); }
		if(target.beforeRender){
			eyes.lens = state.lens;
			eyes.camera = xrCam();
			eyes.dir = ctx.gaze;
			eyes.up = ctx.headUp;
			hook('beforeRender', eyes);
		}
		if(rt !== undefined){ rebind(rt); }
		renderer.autoClear = true;
		if(under && backdrop.visible){
			renderer.render(under, camera);
			renderer.autoClear = false;
			clearDepth();
		}
		// 看得见房间、面前又是平面盘:原来的天空让开(只清画面不画)
		const cover = !!flat && flat.covers, shown = scene.visible;
		if(cover){ scene.visible = false; }
		renderer.render(scene, camera);
		if(cover){ scene.visible = shown; }
		if(target.afterRender){ hook('afterRender', eyes); }
		renderer.autoClear = false;
		clearDepth();
		renderer.render(overlay, camera);
		renderer.autoClear = saved.autoClear;
	}));
	return finished;
}
