// 天文馆的沉浸模式:直接用 Babylon 自带的 WebXR 体验(babylon.js 已含,不另加载)。
// 一进去就站在地表观测者的位置(天球球心、脚下是天文馆自己的地面)。
// 调整都在「调整」面板里:平时只在视线下方露一个小把手,射线(或手势一捏)点它或按 B / Y 打开;面板在视线下方、不挡天空。
//
// 两种视角(A / X 或面板「视角」切换):
//   站在地面(缺省)—— 地表观测者的位置;摇杆左右分段转身、前后是放大镜(眼前一片圆镜,最多 30 倍)
//   从外面看 —— 天文馆切到「天球外观」,人被放大到天球外面,天球(天体那一层)约 0.6 米半径摆在面前;
//              摇杆左右转天球、前后缩放;人走进球里自动回到地面
// 做法:头显相机挂在一个「人」的节点(rig)下,转身 / 锁定 / 从外面看都是改这个节点(旋转、平移),天文馆场景本身不动。
// 人变大(从外面看)用会话管理器的 worldScalingFactor,不给节点加缩放:节点带缩放时相机矩阵也带缩放,
// 天文馆的公告板名牌 / 星点按相机矩阵朝向,会跟着放大上千倍、糊满视野。面板等挂在 rig 下的 ui 节点(带同样的缩放),照旧按米摆
// 指向与查看:射线指着天体 → 准星 + 名牌;扳机 → 旁边展开全息信息卡;连按两下或握把 → 锁定
// (地面:转身把它摆到正前方并一直跟着,放大镜也跟着它;外面:天球转过来让它正对着人)。点空处读出那片天区的坐标。
import { reuseLayerTargets } from './layerTargets';
import { createHandGestures, lensZoom } from './handGestures';
import { readSticks, pulse, sessionVisible, dz, pumpWindowFrames } from './xrSupport';
import { renderScaleFor, createQualityGovernor } from './quality';
import { isRelayedSession, replayInputSources } from './sessionKeeper';
import { createCompLayers, compLayersSupported, quadPoseFromMatrix, babylonToRef } from './compLayers';
import { readLensSize, writeLensSize, lensFactor, lensItems, lensRtSize, LENS_RT_BASE } from './lensPref';
import { readLabelSize, writeLabelSize, labelDeg, labelItems } from './labelPref';
import { installEnabledCandidates } from './meshCandidates';
import { cachedPick, angularPick } from './paneInspect';
import { createPluck, createBallFlight } from './pluck';
import { createAngleDrag, skyPointDir, sunHours, moonDays, shiftText } from './skyDrag';
import { mansionFigures, createTrace, pickFigure } from './mansionTrace';
import { babylonTraceView } from './traceView';
import { createOrrery } from './orrery';
import { STEADY_FRAMES, roomSteady } from './roomView';
import { createAmbience, readAmbience, writeAmbience } from './ambience';
import { babylonHands } from './handShape';
import { ERAS, FLY_LY } from './deepStars';
import { bodyLabel } from './skyEvents';
import { createMicroGestures, countMicro, hasMicro, playToggle } from './microGestures';
import { xrProbe, attachProbe, cardProbe } from './xrProbe';
import { magnetPick } from './magnet';
import { createSounds, readSoundPref, writeSoundPref, createFlash, createDust, dustRate, drawGlow, drawRing, DUST_LIFE, traceNote } from './xrFx';
import { watchChartScript } from '../../utils/chartDrawGuard';
import { L, onLangChange, mansionName } from '../questI18n';
import { createInspector } from './inspector';
import { TAG_W, TAG_H, TAG_M, CARD_W, CARD_H, CARD_M, RETICLE_PX, LENS_PX, drawTag, drawCard, drawReticle, drawLensRim, onCardBody, cardStopsToss } from './holo';
import { hudFrame, reticlePose, tagPose, cardPose, tagSide, cardSide } from './hudLayout';
import { v3, add, sub, dot, scale as vscale, norm, len as vlen, qmul, qnorm, qconj, qrot, qyaw, qarc, qslerp, qangle, qlevel, ease, QI } from './vecMath';
import {
	PANEL_W, PANEL_H, PANEL_M, HANDLE_W, HANDLE_H, HANDLE_M, HINT_W, HINT_H, HINT_M,
	PANEL_POSE, HANDLE_POSE, HINT_POSE,
	drawPanel, drawHandle, drawHint, hintText, microHintText, moreHintText, panelPose, yawOfForward, onPanelBody, hitPanel, gazeNear,
} from './xrPanel';
import { createPanelController } from './panelController';
import { createFade } from './fade';

const HINT_SECONDS = 12;
const FACE_SECONDS = 6;          // 「找星」转过去最多转这么久
const FACE_DONE = 0.004;         // 差这么一点(弧度)就算转到了
const LABEL_FRAMES = 30;         // 名牌放大每隔这么多帧重算一次(新建的名牌最多晚半秒放大)
const REFRESH_FRAMES = 12;       // 面板内容每隔这么多帧比一次指纹(高倍速播放时不至于每几帧就重传整张贴图)
// 渲染组:天文馆自己用满了 0–3(星名标牌在 2、选中环 / 测距弧在 3),面板放 4、射线放 5,才不会被天文馆的东西压住。
// Babylon 默认只渲染 0–3 组(RenderingManager.MAX_RENDERINGGROUPS = 4,每帧现读):沉浸期间临时放宽到 6,退出放回
const UI_GROUP = 4;              // 面板 / 把手 / 提示 / 手部关节点
const POINTER_GROUP = 5;         // 射线与落点圆点:指着面板时看得见落在哪个按钮上
const FADE_GROUP = 6;            // 渐暗 / 渐亮的黑幕:单独最后一组,连射线一起盖住(同组透明件按 alphaIndex 排,射线缺省是最大值,会排在黑幕之后)
const GROUPS_NEEDED = 7;
const HEAD_MIN_Y = 0.05;         // 头显位姿还没到(相机还在原点)时不摆把手
const DEFAULT_HEAD_Y = 1.5;      // 位姿还没到时先按这个眼高摆面板,到了再按真头位重摆
export const VIEW_GROUND = 'ground';
export const VIEW_OUTSIDE = 'outside';
const OUT_BODY_RADIUS = 820;     // 天文馆天体层的半径(场景单位;与天文馆 BODY_RADIUS 同值):从外面看时把它缩成 OUT_RADIUS_M 米
const CLOCK_START_DEG = 3;       // 手柄指着太阳 / 月亮挪过这么多(射线角)才算拖(扣扳机时手柄会晃一两度)
const CLOCK_START_HAND_DEG = 3;  // 空手(已停住抓着之后)挪过这么多才算拖
const CLOCK_HOLD_S = 0.35;       // 空手捏住太阳 / 月亮停这么久 = 抓住
const CLOCK_HOLD_SLOP_COS = Math.cos(2.5 * Math.PI / 180);   // 停的时候手可以抖这么多
const HELD_R = 0.035;            // 摘在手上的星球(太阳 / 月亮 / 行星 / 亮星)半径,米
const TRACE_R = 786;             // 描二十八宿的星与线所在的半径(与天文馆星官那层同,见 planetariumSky.js 的 TRACE_RADIUS)
const TRACE_MIN_ALT = 2;         // 挑要描的宿:地面视角下每颗星至少高出地平线这么多度
const OUT_RADIUS_M = 0.6;
const OUT_MIN_M = 0.25;
const OUT_MAX_M = 1.6;
const OUT_DIST = 1.35;           // 从外面看:天球中心在头前 1.35 米、低 0.2 米
const OUT_DROP = 0.2;
const OUT_CLEAR = 0.3;           // 放大后球面离脸至少留这么远
const WALK_IN = 0.8;             // 头进到球半径的这个比例以内:回到地面(站在球心)
const SNAP = Math.PI / 6;
const SNAP_ON = 0.6;
const SNAP_OFF = 0.3;
const LENS_DIST = 0.8;           // 放大镜:眼前 0.8 米、半径 0.17 米(「中」档;面板「视角」页可换大小)的圆镜
const LENS_R = 0.17;
const lensFov = (factor)=>2 * Math.atan(LENS_R * factor / LENS_DIST);   // 镜面视场:镜子越大,同一倍率下看到的天区越大
const LENS_MAX = 30;
const LENS_DWELL_S = 0.35;   // 放大镜开着:镜心对着一颗星停这么久就选中它
const LENS_RT = LENS_RT_BASE;   // 中档;别的档位见 lensRtSize
const LOCK_TAU = 0.25;
const UNLOCK_TAU = 0.4;

// 头显里不能像平面画面那样缩放视野拉近看字:天文馆里星名、二十八宿区间、网格度数这些小字
// 在头显的像素密度下只有零点几度高、糊成一团。沉浸期间按名牌自带的字形高度(labelGlyphHeight)
// 与离眼睛的距离算出视角,小于 minDeg(面板「名牌」一行选,见 labelPref;缺省 LABEL_MIN_DEG)的放大到这么大
// (最多 LABEL_MAX_BOOST 倍:最小的刻度字也放得到「超大」档);原来的缩放记在 base 里,退出时放回。本来就够大的不动
export const LABEL_MIN_DEG = 1.5;
export const LABEL_MAX_BOOST = 12;
// 名牌中心的世界位置:按父节点矩阵换算,不调 getAbsolutePosition —— 名牌朝着人转,那个会把整个世界矩阵(含朝向)重算一遍,
// 三四百个名牌每隔 LABEL_FRAMES 帧就是几毫秒;沉浸里藏起来的源名牌(图集代画)也不再有人替它算
function labelWorldPos(m){
	const par = m.parent;
	const w = par && typeof par.getWorldMatrix === 'function' ? par.getWorldMatrix() : null;
	const p = m.position;
	if(w && w.m && p){
		const a = w.m;
		return { x: p.x * a[0] + p.y * a[4] + p.z * a[8] + a[12], y: p.x * a[1] + p.y * a[5] + p.z * a[9] + a[13], z: p.x * a[2] + p.y * a[6] + p.z * a[10] + a[14] };
	}
	return typeof m.getAbsolutePosition === 'function' ? m.getAbsolutePosition() : p;
}
export function legibleLabels(meshes, eye, base, minDeg = LABEL_MIN_DEG){
	if(!eye){
		return 0;
	}
	let n = 0;
	(meshes || []).forEach((m)=>{
		const h = m && m.labelGlyphHeight;
		if(!(h > 0) || !m.scaling || (m.isDisposed && m.isDisposed())){
			return;
		}
		const p = labelWorldPos(m);
		if(!p){
			return;
		}
		const d = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
		if(!(d > 0)){
			return;
		}
		if(!base.has(m)){
			base.set(m, { x: m.scaling.x, y: m.scaling.y, z: m.scaling.z });
		}
		const b = base.get(m);
		const deg = Math.atan2(h * Math.abs(b.y), d) * 180 / Math.PI;
		const k = deg > 0 && deg < minDeg ? Math.min(LABEL_MAX_BOOST, minDeg / deg) : 1;
		if(Math.abs(m.scaling.y - b.y * k) > 1e-9){
			m.scaling.x = b.x * k;
			m.scaling.y = b.y * k;
			m.scaling.z = b.z * k;
		}
		if(k > 1){ n += 1; }
	});
	return n;
}
// 已释放的名牌(换时间重建)不再记着,免得沉浸久了越攒越多
function pruneLabelBase(base){
	base.forEach((b, m)=>{ if(!m || (m.isDisposed && m.isDisposed())){ base.delete(m); } });
}
export function restoreLabels(base){
	base.forEach((b, m)=>{
		try{
			if(m && m.scaling && !(m.isDisposed && m.isDisposed())){
				m.scaling.x = b.x; m.scaling.y = b.y; m.scaling.z = b.z;
			}
		}catch(e){ /* 已随场景释放 */ }
	});
	base.clear();
}

// 放大镜的镜头按方形算投影:镜面贴图是方的,而 Babylon 的相机按「当时绑着的画面」取宽高比 ——
// 头显实测取到的是平面画布的 708×508(1.39),镜里的天空左右被压扁约 28%。按镜头当前视场算好方形投影钉住
export function lensSquare(B, scene, lens){
	const cam = lens && lens.cam;
	if(!cam || typeof cam.freezeProjectionMatrix !== 'function' || !B || !B.Matrix){
		return false;
	}
	if(!lens.proj){ lens.proj = new B.Matrix(); }
	const engine = scene && typeof scene.getEngine === 'function' ? scene.getEngine() : null;
	const half = !!(engine && engine.isNDCHalfZRange);
	const rh = !!(scene && scene.useRightHandedSystem);
	const make = rh ? B.Matrix.PerspectiveFovRHToRef : B.Matrix.PerspectiveFovLHToRef;
	make(cam.fov, 1, cam.minZ, cam.maxZ, lens.proj, true, half);
	cam.freezeProjectionMatrix(lens.proj);
	return true;
}

export function findPlanetariumScene(win = typeof window !== 'undefined' ? window : null){
	const B = win && win.BABYLON;
	const engines = (B && B.EngineStore && B.EngineStore.Instances) || [];
	for(const engine of engines){
		const scenes = engine.scenes || [];
		if(scenes.length){
			return scenes[scenes.length - 1];
		}
	}
	return null;
}

// 当前有没有用手(手势追踪的输入源带 hand)
function usingHands(session){
	for(const src of (session && session.inputSources) || []){
		if(src && src.hand){
			return true;
		}
	}
	return false;
}

// 一块贴动态贴图的板(Babylon 的 DynamicTexture 底下就是一张 2D 画布)
function canvasPlane(B, scene, name, w, h, size, paint){
	// updatable:面板要按内容高度改贴图坐标(见 trimmer)
	const mesh = B.MeshBuilder.CreatePlane(name, { width: size.width, height: size.height, sideOrientation: B.Mesh.DOUBLESIDE, updatable: true }, scene);
	const tex = new B.DynamicTexture(`${name}-tex`, { width: w, height: h }, scene, true);
	tex.hasAlpha = true;
	tex.anisotropicFilteringLevel = 4;   // 板在视线下方、斜着看:各向异性过滤让斜看的字不糊
	const mat = new B.StandardMaterial(`${name}-mat`, scene);
	mat.emissiveTexture = tex;            // 不受光:颜色全由贴图给,透明度也取贴图
	mat.opacityTexture = tex;
	mat.disableLighting = true;
	mat.backFaceCulling = false;
	mat.disableDepthWrite = true;
	mesh.material = mat;
	mesh.renderingGroupId = UI_GROUP;
	mesh.isPickable = true;
	// 朝向在摆位时定一次(见 put):不用公告板 —— 公告板按相机朝向逐帧转,低头扫按钮时整块板跟着晃
	let g = null;
	try{ g = tex.getContext(); }catch(e){ g = null; }
	if(!g){
		// 拿不到画布:刚建的三样当场释放,交给调用方按「画不出面板」处理
		[tex, mat, mesh].forEach((o)=>{ try{ o.dispose(); }catch(e){ /* 已释放 */ } });
		return null;
	}
	// 重画:动态贴图重传;交给合成层的(见 compLayers)也标一下,下一帧重传图层贴图
	const repaint = (...args)=>{
		paint(g, ...args);
		tex.update();
		if(mesh.metadata && mesh.metadata.quad){ mesh.metadata.quad.mark(); }
	};
	mesh.metadata = { questXR: true, repaint, canvas: g.canvas || null, geo: { width: size.width, height: size.height }, quad: null };
	repaint();
	return mesh;
}

// 面板只留有内容的那一截(下面透明的部分不成为可点的几何体:天文馆的射线要能穿过去点天空)。
// 板高按比例 r 缩短,贴图坐标同步改成只取画布上面那一截,射线落点的贴图坐标就直接是画布坐标
function trimmer(B, mesh){
	const kind = B.VertexBuffer && B.VertexBuffer.UVKind;
	const base = kind && mesh.getVerticesData ? mesh.getVerticesData(kind) : null;
	if(!base || !mesh.updateVerticesData || !mesh.scaling){
		return null;
	}
	const full = Array.from(base);
	let cur = 1;
	return (r)=>{
		const ratio = Math.min(1, Math.max(0.05, r));
		if(Math.abs(ratio - cur) < 1e-4){
			return false;
		}
		cur = ratio;
		mesh.updateVerticesData(kind, full.map((v, i)=>(i % 2 ? 1 - (1 - v) * ratio : v)));
		mesh.scaling.y = ratio;
		return true;
	};
}

// 手势的声光反馈里要画的(见 xrFx.js):捏合闪光、指尖星尘。哪样建不出来就没有那样。
// 位置一律用挂在 ui 节点下的本地坐标(= 真实房间里的米,左手系):手部关节点也挂在 ui 下(见 enableHandJoints),
// 关节网格的 position 就是这个坐标
const FX_HANDS = ['left', 'right'];
export function babylonFx(B, scene, ui){
	const made = [];
	const tex = (name, size, paint)=>{
		try{
			const t = new B.DynamicTexture(name, { width: size, height: size }, scene, false);
			paint(t.getContext(), size);
			t.hasAlpha = true;
			t.update();
			made.push(t);
			return t;
		}catch(e){
			return null;
		}
	};
	const ALPHA_ADD = (B.Constants && B.Constants.ALPHA_ADD) || 1;
	const ALWAYS = (B.Constants && B.Constants.ALWAYS) || 519;
	const plain = (name, emissive, opacity, addBlend)=>{
		const m = new B.StandardMaterial(name, scene);
		m.disableLighting = true;
		m.emissiveColor = emissive;
		m.diffuseColor = new B.Color3(0, 0, 0);
		m.opacityTexture = opacity;
		m.backFaceCulling = false;
		m.disableDepthWrite = true;
		m.depthFunction = ALWAYS;
		if(addBlend){ m.alphaMode = ALPHA_ADD; }
		made.push(m);
		return m;
	};
	// —— 捏合闪光 ——
	const ringTex = ui && B.MeshBuilder && B.MeshBuilder.CreatePlane ? tex('quest-xr-flash-tex', 128, drawRing) : null;
	const flashes = {};
	FX_HANDS.forEach((h)=>{
		if(!ringTex){
			return;
		}
		try{
			const m = B.MeshBuilder.CreatePlane(`quest-xr-flash-${h}`, { size: 0.028 }, scene);
			m.material = plain(`quest-xr-flash-mat-${h}`, new B.Color3(1, 0.84, 0.54), ringTex, true);
			m.material.alpha = 0;
			// 不挂 ui:Babylon 的公告板缺省不把父节点的旋转算进子节点位置(BillboardUseParentOrientation,全局开关),
			// 人节点一转闪光就离开手指 —— 摆在世界坐标里,位置自己按 ui 换算,大小乘人的缩放
			m.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
			m.renderingGroupId = UI_GROUP;
			m.isPickable = false;
			m.setEnabled(false);
			made.push(m);
			flashes[h] = { mesh: m, anim: createFlash(), local: new B.Vector3(0, 0, 0) };
		}catch(e){ /* 没有闪光 */ }
	});
	// —— 指尖星尘:Babylon 自带的粒子系统,只按指尖速度调撒的快慢 ——
	const glowTex = ui && B.ParticleSystem ? tex('quest-xr-dust-tex', 64, drawGlow) : null;
	const dusts = {};
	FX_HANDS.forEach((h)=>{
		if(!glowTex){
			return;
		}
		try{
			const ps = new B.ParticleSystem(`quest-xr-dust-${h}`, 60, scene);
			ps.particleTexture = glowTex;
			ps.emitter = new B.Vector3(0, 0, 0);
			if(typeof ps.createPointEmitter === 'function'){ ps.createPointEmitter(new B.Vector3(-1, -1, -1), new B.Vector3(1, 1, 1)); }
			ps.color1 = new B.Color4(1, 0.85, 0.55, 1);
			ps.color2 = new B.Color4(1, 0.74, 0.42, 0.85);
			ps.colorDead = new B.Color4(1, 0.6, 0.3, 0);
			ps.minLifeTime = DUST_LIFE * 0.6;
			ps.maxLifeTime = DUST_LIFE;
			ps.blendMode = B.ParticleSystem.BLENDMODE_ADD;
			ps.updateSpeed = 1 / 60;   // 按场景的帧时间比走:寿命 / 速率都按秒算
			ps.emitRate = 0;
			ps.renderingGroupId = UI_GROUP;
			ps.start();
			made.push(ps);
			dusts[h] = { ps, speed: createDust(1), size: -1 };
		}catch(e){ /* 没有星尘 */ }
	});
	const tmp = B.Vector3 ? new B.Vector3() : null;
	// —— 摘下来的星:一颗发光小球(实心核 + 外面一圈光晕),世界坐标,用到才建 ——
	const orbs = {};
	const figs = {};   // 手 → 手上那颗的复制件 { key, mesh, r }
	const orbOf = (id)=>{
		if(orbs[id] !== undefined){
			return orbs[id];
		}
		let o = null;
		try{
			const core = B.MeshBuilder.CreateSphere(`quest-xr-orb-${id}`, { diameter: 1, segments: 12 }, scene);
			core.material = plain(`quest-xr-orb-mat-${id}`, new B.Color3(1, 0.94, 0.78), null, false);
			core.renderingGroupId = UI_GROUP;
			core.isPickable = false;
			core.metadata = { questXR: true };
			core.setEnabled(false);
			made.push(core);
			let glow = null;
			if(glowTex){
				glow = B.MeshBuilder.CreatePlane(`quest-xr-orb-glow-${id}`, { size: 1 }, scene);
				glow.material = plain(`quest-xr-orb-glow-mat-${id}`, new B.Color3(1, 0.8, 0.5), glowTex, true);
				glow.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
				glow.renderingGroupId = UI_GROUP;
				glow.isPickable = false;
				glow.metadata = { questXR: true };
				glow.setEnabled(false);
				made.push(glow);
			}
			o = { core, glow };
		}catch(e){
			o = null;   // 没有小球:摘星照样打开信息卡
		}
		orbs[id] = o;
		return o;
	};
	const flashList = Object.keys(flashes).map((h)=>flashes[h]);
	const dustHands = Object.keys(dusts);
	return {
		// 那只手捏下去:拇指尖与食指尖中间亮一下
		flash(h, hand){
			const f = flashes[h];
			const tip = hand && hand.getJointMesh ? hand.getJointMesh('index-finger-tip') : null;
			const th = hand && hand.getJointMesh ? hand.getJointMesh('thumb-tip') : null;
			if(!f || !tip || tip.parent !== ui){
				return;
			}
			const p = tip.position;
			const q = th && th.parent === ui ? th.position : p;
			f.local.set((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
			ui.computeWorldMatrix(true);
			B.Vector3.TransformCoordinatesToRef(f.local, ui.getWorldMatrix(), f.mesh.position);
			f.anim.start();
		},
		// 摘下来的那颗星的小球:pos = 世界坐标(null = 收起),S = 人的缩放,alpha 0 ~ 1;
		// tint = 这颗星的颜色 {r,g,b}(暗星照它在天上的颜色;null = 缺省的暖白),mag = 星等(越亮小球越大)
		orb(id, pos, S, alpha = 1, tint = null, mag = null){
			const o = pos ? orbOf(id) : orbs[id];
			if(!o){
				return;
			}
			const on = !!pos && alpha > 0.01;
			if(o.core.isEnabled() !== on){ o.core.setEnabled(on); }
			if(o.glow && o.glow.isEnabled() !== on){ o.glow.setEnabled(on); }
			if(!on){
				return;
			}
			const tk = tint ? `${tint.r},${tint.g},${tint.b}` : '';
			if(o.tint !== tk){
				o.tint = tk;
				const c = tint ? new B.Color3(Math.min(1, 0.35 + tint.r), Math.min(1, 0.35 + tint.g), Math.min(1, 0.35 + tint.b)) : new B.Color3(1, 0.94, 0.78);
				o.core.material.emissiveColor = c;
				if(o.glow){ o.glow.material.emissiveColor = tint ? new B.Color3(tint.r, tint.g, tint.b) : new B.Color3(1, 0.8, 0.5); }
			}
			const m = mag === null || mag === undefined || mag === '' ? NaN : Number(mag);
			const k = Math.max(1e-6, S) * (Number.isFinite(m) ? Math.max(0.6, Math.min(1.5, 1.25 - m * 0.1)) : 1);
			o.core.position.set(pos.x, pos.y, pos.z);
			o.core.scaling.set(0.026 * k, 0.026 * k, 0.026 * k);
			o.core.material.alpha = alpha;
			if(o.glow){
				o.glow.position.set(pos.x, pos.y, pos.z);
				o.glow.scaling.set(0.12 * k, 0.12 * k, 0.12 * k);
				o.glow.material.alpha = 0.85 * alpha;
			}
		},
		// 拇指尖与食指尖的中点(世界坐标);没追踪到返回 null
		pinchPoint(hand){
			const tip = hand && hand.getJointMesh ? hand.getJointMesh('index-finger-tip') : null;
			const th = hand && hand.getJointMesh ? hand.getJointMesh('thumb-tip') : null;
			if(!tip || tip.parent !== ui || !tmp){
				return null;
			}
			const p = tip.position;
			const q = th && th.parent === ui ? th.position : p;
			tmp.set((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
			ui.computeWorldMatrix(true);
			const w = B.Vector3.TransformCoordinates(tmp, ui.getWorldMatrix());
			return { x: w.x, y: w.y, z: w.z };
		},
		// 每帧。handOf(h) → Babylon 的 WebXRHand(没追踪到 = null);S = 人的缩放(ui 的缩放,外视角时很大)
		step(dt, handOf, S){
			if(ui){ ui.computeWorldMatrix(true); }   // 这一帧人节点刚转过:按新的换算
			for(let i = 0; i < flashList.length; i += 1){
				const f = flashList[i];
				const s = f.anim.step(dt);
				if(f.mesh.isEnabled() !== s.on){ f.mesh.setEnabled(s.on); }
				if(s.on){
					const k = s.scale * S;
					f.mesh.scaling.set(k, k, k);
					f.mesh.material.alpha = s.alpha;
				}
			}
			for(let i = 0; i < dustHands.length; i += 1){
				const h = dustHands[i];
				const d = dusts[h];
				const hand = handOf(h);
				const tip = hand && hand.getJointMesh ? hand.getJointMesh('index-finger-tip') : null;
				const ok = !!(tip && tip.parent === ui && ui && tmp);
				d.speed.step(dt, ok ? tip.position : null);
				d.ps.emitRate = ok ? dustRate(d.speed.speed) : 0;
				if(ok){
					B.Vector3.TransformCoordinatesToRef(tip.position, ui.getWorldMatrix(), tmp);
					d.ps.emitter.copyFrom(tmp);
				}
				if(d.size !== S){
					// 粒子在世界坐标里:外视角时世界放大了 S 倍,大小、速度、下飘跟着放大
					d.size = S;
					d.ps.minSize = 0.004 * S;
					d.ps.maxSize = 0.008 * S;
					d.ps.minEmitPower = 0.004 * S;
					d.ps.maxEmitPower = 0.012 * S;
					d.ps.gravity = new B.Vector3(0, -0.02 * S, 0);
				}
			}
		},
		// 摘在手上的那颗照天上的样子:太阳 / 月亮 / 行星 / 亮星是天上那颗球(带贴图),复制一份(共用材质)放到手上、慢慢自转。
		// look() → { mesh } | { color, mag } | null。返回 false = 没得复制(调用方画小球,颜色照 look 给的)
		figure(id, key, look, pos, S, dt){
			let f = figs[id];
			if(!pos){
				// 放回了:复制品当场丢掉 —— 不留着下回用(天文馆整场数据重载会释放天上那颗的材质,留着的复制品与它共用材质)
				if(f && f.mesh){ try{ f.mesh.dispose(false, false); }catch(e){ /* 已随场景释放 */ } }
				if(f){ delete figs[id]; }
				return true;
			}
			// 拿着时天上那颗被换掉(换时间 / 换盘重载了天体):按新的重做
			const gone = (m)=>!!(m && typeof m.isDisposed === 'function' && m.isDisposed());
			const stale = !!(f && f.src && (gone(f.src) || f.src.material !== f.mat));
			if(!f || f.key !== key || stale){
				if(f && f.mesh){ try{ f.mesh.dispose(false, false); }catch(e){ /* 已随场景释放 */ } }
				f = { key, mesh: null, r: 1, color: null, mag: null, src: null, mat: null };
				let lk = null;
				try{ lk = look ? look() : null; }catch(e){ lk = null; }
				if(lk && lk.mesh && typeof lk.mesh.clone === 'function' && !gone(lk.mesh)){
					try{
						const c = lk.mesh.clone(`quest-xr-held-${id}`, null, true);
						c.parent = null;
						c.renderingGroupId = UI_GROUP;
						c.layerMask = 0x0FFFFFFF;       // 天上那颗可能正藏着(真实大小时画成一点光)
						c.isPickable = false;
						c.metadata = { questXR: true };
						c.rotationQuaternion = null;
						// 本地包围球半径:复制品没有父节点、缩放整个换成 k,世界半径 = 本地半径 × k
						f.r = Math.max(1e-6, lk.mesh.getBoundingInfo().boundingSphere.radius);
						f.mesh = c;
						f.src = lk.mesh;
						f.mat = lk.mesh.material || null;
					}catch(e){
						f.mesh = null;
					}
				}else if(lk && lk.color){
					f.color = lk.color;
					f.mag = lk.mag;
				}
				figs[id] = f;
			}
			if(!f.mesh){
				return false;
			}
			if(!f.mesh.isEnabled()){ f.mesh.setEnabled(true); }
			f.mesh.position.set(pos.x, pos.y, pos.z);
			const k = HELD_R * Math.max(1e-6, S) / f.r;
			f.mesh.scaling.set(k, k, k);
			f.mesh.rotation.y += (Number(dt) || 0) * 0.5;
			return true;
		},
		figureColor(id){
			const f = figs[id];
			return f && !f.mesh && f.color ? { tint: f.color, mag: f.mag } : null;
		},
		dispose(){
			Object.keys(figs).forEach((k)=>{ const f = figs[k]; if(f && f.mesh){ try{ f.mesh.dispose(false, false); }catch(e){ /* 已随场景释放 */ } } delete figs[k]; });
			made.forEach((o)=>{ try{ o.dispose(); }catch(e){ /* 已随场景释放 */ } });
			made.length = 0;
		},
	};
}

// 手势追踪时的手:每个关节一个不受光的小亮点(不去外网取手模型)。
// 关节网格 Babylon 按会话参考空间里的位姿(米)直接摆在世界里、不挂任何节点;头显相机却挂在「人」节点(rig)下,
// 位置还乘了人的缩放 —— 转过身 / 从外面看时两者对不上。生成的网格记进 track.meshes,搭好 ui 节点后挂到它下面
// (ui 是 rig 的子节点、带同样的缩放:本地坐标 = 米,正与相机一致);特性本身记进 track.feature(按左右手取指尖)
function enableHandJoints(B, scene, xr, track = null){
	try{
		const fm = xr.baseExperience && xr.baseExperience.featuresManager;
		const name = B.WebXRFeatureName && B.WebXRFeatureName.HAND_TRACKING;
		if(!fm || !name || !B.MeshBuilder.CreateIcoSphere){
			return null;
		}
		const dot = B.MeshBuilder.CreateIcoSphere('quest-xr-joint', { radius: 0.5, subdivisions: 2 }, scene);
		const mat = new B.StandardMaterial('quest-xr-joint-mat', scene);
		mat.disableLighting = true;
		mat.emissiveColor = new B.Color3(0.94, 0.89, 0.82);
		mat.alpha = 0.7;
		dot.material = mat;
		dot.isVisible = false;
		dot.isPickable = false;
		dot.renderingGroupId = UI_GROUP;
		// 末两个参数:能挂就挂、不是必需。enableFeature 的「必需」缺省为是,而再开一次会顶掉默认体验里那份「非必需」的 ——
		// 手势追踪就进了会话的必需项,头显里关了手势追踪(或只用手柄)时整个会话会被拒(7.54.3 源码)
		const feat = fm.enableFeature(name, 'latest', {
			xrInput: xr.input,
			jointMeshes: { sourceMesh: dot, invisible: false, onHandJointMeshGenerated: (m)=>{ m.renderingGroupId = UI_GROUP; m.isPickable = false; if(track){ track.meshes.push(m); } return m; } },
			handMeshes: { disableDefaultMeshes: true },
		}, true, false);
		if(track){ track.feature = feat || null; }
		return [dot, mat];
	}catch(e){
		return null;   // 手势关节点只是辅助:开不了不影响点选
	}
}

// opts.panel = 应用给面板的 { getState, act, bindExit }(天文馆自己的时间、播放、图层由应用经组件实例转交)
// 每只 XR 指针各自的「按下落在哪个网格」(空天区 = null)。Babylon 判「点中」只看全局唯一的 _pickedDownMesh(新场景里这个字段
// 起初根本不存在),且 XR 模拟的按下落在空处时不清它 —— 两手交错按、或上次按在天体上松在别处,就会漏判 / 误判点中。
// up(pid, align):没有对应按下 → false(Babylon 失去一只手时按它最后的射线补发的「保险抬起」,调用方截下);
// 否则 align 为真时把全局的按下网格对到这只手自己的(私有字段,升级 Babylon 要复查;真 Babylon 下的效果见单测)
export function xrPressTracker(scene){
	const downs = new Map();
	const input = scene && scene._inputManager && typeof scene._inputManager === 'object' ? scene._inputManager : null;
	return {
		down(pid, info){
			downs.set(pid, info && info.hit ? info.pickedMesh || null : null);
		},
		up(pid, align){
			if(!downs.has(pid)){
				return false;
			}
			const mesh = downs.get(pid);
			downs.delete(pid);
			if(align && input){
				input._pickedDownMesh = mesh;
			}
			return true;
		},
	};
}

// opts.inspect():天文馆交来的「指向与查看」接口(见 planetariumInspect);opts.sceneMode(mode):切天文馆的地表 / 外观场景(不动相机)
const NEAR_M = 0.05;   // 近裁剪面(米)
const RAD = Math.PI / 180;

// 放大镜圆盘的贴图坐标按「离屏渲染图」摆正:Babylon 的 CreateDisc 把圆盘顶端对到 v = 0,
// 而渲染目标的图 v = 0 是画面底边 —— 原样贴上去镜内整幅上下颠倒(天空在下、地面在上)。左右本来就对(u 随 x 增)。
// 这里按每个顶点的位置重写 v = (1 + y / 半径) / 2(顶端 = 画面顶边),与 Babylon 的 UV 朝向开关无关
export function lensDiscUvUpright(B, disc){
	if(!B || !disc || typeof disc.getVerticesData !== 'function'){
		return false;
	}
	const pos = disc.getVerticesData(B.VertexBuffer.PositionKind);
	const uv = disc.getVerticesData(B.VertexBuffer.UVKind);
	if(!pos || !uv || uv.length / 2 !== pos.length / 3){
		return false;
	}
	let r = 0;
	for(let i = 0; i < pos.length; i += 3){ r = Math.max(r, Math.hypot(pos[i], pos[i + 1])); }
	if(!(r > 0)){
		return false;
	}
	const out = new Float32Array(uv.length);
	for(let i = 0, j = 0; i < pos.length; i += 3, j += 2){
		out[j] = (1 + pos[i] / r) / 2;
		out[j + 1] = (1 + pos[i + 1] / r) / 2;
	}
	disc.setVerticesData(B.VertexBuffer.UVKind, out);
	return true;
}

// 渐暗 / 渐亮的黑幕(见 fade.js):挂在头显相机下的背面小球,单独放在最后一组(FADE_GROUP)、深度测试恒通过,
// 盖住天空、面板、射线;不可拾取,放大镜也不画它(questXR)。没有 Babylon / 建不了就返回 null(照旧不渐变)
export function createFadeMesh(B, scene, camera, alpha = 1){
	if(!B || !B.MeshBuilder || typeof B.MeshBuilder.CreateSphere !== 'function' || !camera){
		return null;
	}
	try{
		const mesh = B.MeshBuilder.CreateSphere('quest-xr-fade', { diameter: 0.4, segments: 8, sideOrientation: B.Mesh.BACKSIDE }, scene);
		const fm = new B.StandardMaterial('quest-xr-fade-mat', scene);
		fm.disableLighting = true;
		fm.emissiveColor = new B.Color3(0, 0, 0);
		fm.diffuseColor = new B.Color3(0, 0, 0);
		fm.backFaceCulling = false;
		fm.disableDepthWrite = true;
		fm.depthFunction = (B.Constants && B.Constants.ALWAYS) || 519;
		fm.alpha = alpha;
		fm.transparencyMode = 2;   // 一直按透明件画(MATERIAL_ALPHABLEND)
		mesh.material = fm;
		mesh.renderingGroupId = FADE_GROUP;
		mesh.isPickable = false;
		mesh.metadata = { questXR: true };
		mesh.parent = camera;
		return mesh;
	}catch(e){
		return null;
	}
}

// 投影层(WebXR Layers):合成层(见 compLayers)要求会话开着 layers,开了之后浏览器不再接受 baseLayer ——
// Babylon 默认走 baseLayer,要换成它的 LAYERS 特性(建投影层渲染)。不论这个会话是谁开的都换:
// 会话管家统一请求 layers(见 KEEP_SESSION_INIT),three 有 XRWebGLBinding 就走投影层,同一个会话两边一致。
// 末两个参数:能挂就挂、不是必需(不支持的浏览器照旧走 baseLayer)
function enableProjectionLayers(B, xr){
	const fm = xr && xr.baseExperience && xr.baseExperience.featuresManager;
	const name = B && B.WebXRFeatureName && B.WebXRFeatureName.LAYERS;
	if(!fm || !name || typeof XRWebGLBinding === 'undefined' || !XRWebGLBinding.prototype.createProjectionLayer){
		return false;
	}
	reuseLayerTargets(xr.baseExperience.sessionManager);
	try{
		fm.enableFeature(name, 'latest', {
			preferMultiviewOnInit: false,
			// 按头显屏幕原生分辨率渲染(同 outputCanvasOptions 的取值器:建层那一刻才按会话取)
			projectionLayerInit: {
				get scaleFactor(){
					const sm = xr.baseExperience.sessionManager;
					return renderScaleFor(sm && sm.session);
				},
			},
		}, true, false);
		return true;
	}catch(e){
		return false;
	}
}

// Babylon 建的投影层(没走投影层时为空)
function projectionLayerOf(B, exp){
	const fm = exp && exp.featuresManager;
	const name = B && B.WebXRFeatureName && B.WebXRFeatureName.LAYERS;
	const f = fm && name ? fm.getEnabledFeature(name) : null;
	const w = f && f._existingLayers && f._existingLayers[0];
	const l = w && w.layer;
	return l && typeof XRProjectionLayer !== 'undefined' && l instanceof XRProjectionLayer ? l : null;
}

// opts.sky = 天文馆的天空几何与时钟(见 planetariumSky.js;拖太阳 / 月亮改时间、描二十八宿用),opts.asterisms = 星官数据(描二十八宿)
export async function enterBabylonXR(scene, { onEnd, onEntered = null, onStruggle = null, panel: app = null, inspect = null, sceneMode = null, repaintLabels = null, xr: xrApi = null, sky: skyOpt = null, asterisms = null, guide: guideOpt = null, cosmos = null } = {}){
	const B = (typeof window !== 'undefined' && window.BABYLON) || null;
	const RM = B && B.RenderingManager;
	const groupsWas = RM ? RM.MAX_RENDERINGGROUPS : null;
	if(RM && groupsWas < GROUPS_NEEDED){
		RM.MAX_RENDERINGGROUPS = GROUPS_NEEDED;
	}
	if(typeof scene.setRenderingAutoClearDepthStencil === 'function'){
		// 新加的两组各自先清深度:面板不被天空的深度挡住,射线不被面板挡住
		scene.setRenderingAutoClearDepthStencil(UI_GROUP, true, true, true);
		scene.setRenderingAutoClearDepthStencil(POINTER_GROUP, true, true, true);
		scene.setRenderingAutoClearDepthStencil(FADE_GROUP, true, true, true);
	}
	// Babylon 的指针选择特性挂上时把「每次移动都拾取指针下的网格」打开、卸下时不关:进来前记下,退出放回(平面画面不白做拾取)
	const pickUnderWas = scene.constantlyUpdateMeshUnderPointer;
	const restoreGroups = ()=>{
		if(RM && groupsWas !== null){
			RM.MAX_RENDERINGGROUPS = groupsWas;
		}
		if(!scene.isDisposed){
			scene.constantlyUpdateMeshUnderPointer = pickUnderWas;
		}
	};
	let xr = null;
	// 按头显屏幕原生分辨率渲染(见 nativeFramebufferScale):比例要等会话建好才取得到,
	// 而 Babylon 建层时才读这一项 —— 用取值器,到建层那一刻再按会话取
	const OutOpts = B && B.WebXRManagedOutputCanvasOptions;
	const outputCanvasOptions = OutOpts && typeof OutOpts.GetDefaults === 'function' ? OutOpts.GetDefaults(scene.getEngine()) : null;
	if(outputCanvasOptions && outputCanvasOptions.canvasOptions){
		outputCanvasOptions.canvasOptions = {
			...outputCanvasOptions.canvasOptions,
			get framebufferScaleFactor(){
				const sm = xr && xr.baseExperience && xr.baseExperience.sessionManager;
				return renderScaleFor(sm && sm.session);
			},
		};
	}
	try{
		xr = await scene.createDefaultXRExperienceAsync({
		...(outputCanvasOptions ? { outputCanvasOptions } : {}),
		disableDefaultUI: true,
		disableTeleportation: true,
		disableNearInteraction: true,
		renderingGroupId: POINTER_GROUP,   // 射线与落点圆点
		// 两只手都能点:缺省只有「当前那只手」有射线,另一只手扣扳机只是把指针换过去(这一下被吞),
		// 手势追踪(没有手柄)时 Babylon 根本不换,另一只手永远点不了
		// 射线拾取只认我们的板(面板 / 把手 / 信息卡):天体由角度拾取认(头显里星体太小,网格求交点不中),
		// 天文馆几百个网格也不必每帧跟两条射线求交;从外面看时人被放大,射线要够长
		pointerSelectionOptions: { enablePointerSelectionOnAllControllers: true, maxPointerDistance: 1e7 },
		// 不联网:Babylon 默认会去外网取手柄描述与手柄模型;按键我们直接读手柄原始状态,两样都用不着
		inputOptions: { disableOnlineControllerRepository: true, doNotLoadControllerMeshes: true },
		optionalFeatures: ['hand-tracking'],
		});
	}catch(e){
		restoreGroups();
		throw e;
	}
	if(scene.isDisposed){
		// 等授权 / 初始化的时候天文馆已经关了(换页、卸载):不再往下进
		try{ xr.dispose(); }catch(e){ /* 已随场景释放 */ }
		restoreGroups();
		throw new Error('天文馆已关闭');
	}
	const exp = xr.baseExperience;
	const labelBase = new Map();   // 沉浸期间放大过的名牌原来的缩放(见 legibleLabels)
	let disposed = false;
	const meshes = [];
	const extras = [];
	let offScript = null;
	let offLang = null;
	let cleanup = null;   // setup 里建的东西(人节点、放大镜、信息卡……)的收尾
	let pointerObs = null;
	let offRecenter = null;
	let offInputs = null;
	let gestures = null;       // 空手的动作(双手缩放)
	const handTrack = { meshes: [], feature: null };   // 手部关节点网格与手势追踪特性(见 enableHandJoints):搭好 ui 节点后挂上去
	// 窗口的逐帧回调由头显帧循环代为推进(沉浸时窗口那边不跑;名牌重画、模块补间靠它)
	const winFrames = pumpWindowFrames();
	const dispose = ()=>{
		if(disposed){
			return;
		}
		disposed = true;
		if(winFrames){ winFrames.restore(); }
		if(offScript){ offScript(); }
		if(offLang){ offLang(); }
		if(cleanup){ try{ cleanup(); }catch(e){ /* 已随场景释放 */ } }
		if(offRecenter){ offRecenter(); }
		if(offInputs){ offInputs(); }
		if(gestures){ gestures.dispose(); gestures = null; }
		if(pointerObs && scene.onPrePointerObservable){ scene.onPrePointerObservable.remove(pointerObs); }
		meshes.forEach((m)=>{
			try{
				const mat = m.material;
				if(mat){
					[mat.emissiveTexture, mat.opacityTexture, mat.diffuseTexture]
						.filter((t, i, a)=>t && a.indexOf(t) === i)
						.forEach((t)=>t.dispose());
					mat.dispose();
				}
				m.dispose();
			}catch(e){ /* 已随场景释放 */ }
		});
		// 兜底:setup 挂好人节点后、收尾函数登记前就出错时,头显相机还挂在人节点下 —— 先摘下来,
		// 不然释放人节点会把相机一起递归释放;缩放与近裁剪面也还原
		try{
			const cam = xr && xr.baseExperience && xr.baseExperience.camera;
			if(cam && cam.parent && extras.indexOf(cam.parent) >= 0){ cam.parent = null; }
			const smx = xr && xr.baseExperience && xr.baseExperience.sessionManager;
			if(smx && Number(smx.worldScalingFactor) !== 1){ smx.worldScalingFactor = 1; }
		}catch(e){ /* 已随场景释放 */ }
		extras.forEach((o)=>{ try{ o.dispose(); }catch(e){ /* 已随场景释放 */ } });
		restoreLabels(labelBase);
		try{ xr.dispose(); }catch(e){ /* 已随场景释放 */ }
		restoreGroups();
	};
	if(B){
		const joints = enableHandJoints(B, scene, xr, handTrack);
		if(joints){ extras.push(...joints); }
	}
	try{
		// 手势追踪要在建会话时请求(关了默认按钮时,上面 optionalFeatures 不会转交给会话)。
		// 渲染目标要传默认体验建好的那个(带上面的 outputCanvasOptions):传 undefined 时 Babylon 按缺省选项另建一个,
		// 原生分辨率的取值器根本不会被读
		// 会话管家(见 sessionKeeper.js):应用交来一个「xr」,换模块时交出停在管家手里的同一个会话。
		// Babylon 经会话管理器上的 _xrNavigator.xr 申请(7.54.3 构造时取 navigator;升级 Babylon 要复查)
		if(xrApi && exp.sessionManager && typeof xrApi.requestSession === 'function'){
			exp.sessionManager._xrNavigator = { xr: xrApi };
		}
		enableProjectionLayers(B, xr);
		await exp.enterXRAsync('immersive-vr', 'local-floor', xr.renderTarget, { optionalFeatures: ['hand-tracking'] });
		// 换模块交来的会话:手柄早连上了,Babylon 只认 inputsourceschange —— 补发一次(已认的会跳过)
		if(xrApi && exp.sessionManager && isRelayedSession(exp.sessionManager.session)){ replayInputSources(exp.sessionManager.session); }
	}catch(e){
		// 进不去(被拒、不支持 local-floor 等):这一套沉浸体验当场释放,免得每重试一次就多挂一套观察者
		dispose();
		throw e;
	}
	// 注视点渲染压到轻档(见 XR_FOVEATION):信息卡、星名在视线侧边也清楚;浏览器不支持就照旧。
	// 走投影层时会话管理器的设置项只认 baseLayer(此时没有),直接设在投影层上
	// 力度由帧率保底定(见 quality.js):跑得动 = 0(全幅清楚),掉帧才加
	let tellPlain = null;   // 换成省的画法时说一声(面板那一套搭好后才有)
	const quality = createQualityGovernor({
		session: exp.sessionManager.session,
		setFoveation: (v)=>{
			try{ exp.sessionManager.fixedFoveation = v; }catch(e){ /* 不支持 */ }
			const proj = projectionLayerOf(B, exp);
			if(proj && 'fixedFoveation' in proj){ proj.fixedFoveation = v; }
		},
		onStruggle: ()=>{ if(onStruggle && onStruggle() && tellPlain){ tellPlain(); } },
	});
	// 会话已建好:调用方此时才换沉浸专用的画法(天文馆的带子连线等),等授权那段平面画面不受影响
	if(onEntered){
		try{ onEntered(exp.sessionManager.session); }catch(e){ /* 换不上就照旧画 */ }
	}
	// 退出。Babylon 的 exitXRAsync 只在「已在沉浸」(状态 2)时才关会话,而状态要等第一帧到了才从「进入中」变成 2:
	// 第一帧之前(搭面板出错、应用在会话建好前就卸载)直接让会话管理器结束会话,不然会话根本不关
	let exiting = null;
	const exit = ()=>{
		if(!exiting){
			exiting = Promise.resolve()
				.then(()=>(exp.state === 2 ? exp.exitXRAsync() : exp.sessionManager.exitXRAsync()))
				.catch(()=>{ /* 已在退出中 */ });
		}
		return exiting;
	};
	// 等会话真结束、Babylon 把相机和渲染循环还原完(状态 3)。会话结束不一定在 end() 兑现之前派发,故按状态等;最多等 3 秒
	// 场景已释放(Babylon 清掉了状态观察者,等不到 3)不必等
	const ended = ()=>new Promise((res)=>{
		if(exp.state === 3 || scene.isDisposed){
			res();
			return;
		}
		let o = null;
		let g = null;
		const t = setTimeout(()=>done(), 3000);
		const done = ()=>{
			clearTimeout(t);
			exp.onStateChangedObservable.remove(o);
			if(g && scene.onDisposeObservable){ scene.onDisposeObservable.remove(g); }
			res();
		};
		o = exp.onStateChangedObservable.add((st)=>{
			if(st === 3){
				done();
			}
		});
		if(scene.onDisposeObservable){
			g = scene.onDisposeObservable.addOnce(done);
		}
	});
	if(scene.isDisposed){
		await exit();
		dispose();
		throw new Error('天文馆已关闭');
	}
	// 退出时 Babylon 按进入前的 CSS 尺寸 setSize,丢了设备像素比(平面画面会发虚):按引擎自己的缩放重算一次
	const resizeEngine = ()=>{
		const eng = !scene.isDisposed && typeof scene.getEngine === 'function' ? scene.getEngine() : null;
		if(eng && !eng.isDisposed && typeof eng.resize === 'function'){
			try{ eng.resize(); }catch(e){ /* 画布已摘 */ }
		}
	};
	let obs = null;
	try{
		obs = setup();
	}catch(e){
		// 进去之后搭界面出错:先等会话真退出(相机还原完),再释放,错误交给调用方提示
		// (不把人困在里面,也不让应用以为还在沉浸;退出途中就销毁 XR 体验会让它的收尾落空)
		await exit();
		await ended();
		dispose();
		resizeEngine();
		throw e;
	}
	return new Promise((resolve)=>{
		let done = false;
		let sceneGone = null;
		const finish = ()=>{
			if(done){
				return;
			}
			done = true;
			if(sceneGone && scene.onDisposeObservable){ scene.onDisposeObservable.remove(sceneGone); }
			exp.sessionManager.onXRFrameObservable.remove(obs);
			dispose();
			resizeEngine();
			if(onEnd){ onEnd(); }
			resolve();
		};
		// 收尾一律推迟到当前派发做完之后:状态 3 是在会话 end 事件的处理里同步发的,那段处理接着还要还原引擎
		// (恢复默认帧缓冲、清掉自定义帧请求器、重启桌面渲染循环,都在 if(_engine) 里)。当场释放会先把 _engine 置空,
		// 那几步全被跳过,退出后平面画面永远定格(7.54.3 源码)
		const finishSoon = ()=>{ Promise.resolve().then(finish); };
		// 3 = NOT_IN_XR。会话可能在进入途中就被系统结束(那时还没挂上下面的观察者):进来先看一眼当前状态;
		// 结束得太早(Babylon 还没挂上结束回调)时状态停在「进入中」、再不会变 3,看会话管理器的标志
		if(exp.state === 3 || (exp.sessionManager && exp.sessionManager.inXRSession === false)){
			finishSoon();
			return;
		}
		exp.onStateChangedObservable.add((st)=>{
			if(st === 3){
				finishSoon();
			}
		});
		// 沉浸途中天文馆被关(场景释放时 Babylon 清掉状态观察者,等不到 3):照样收尾,不让调用方一直挂着
		if(scene.onDisposeObservable){
			sceneGone = scene.onDisposeObservable.addOnce(finishSoon);
		}
	});

	function setup(){
		// 起始位置:天球球心 = 地表观测者所在处(地表相机就在原点上方一个眼高)。不跟平面画面的相机走 ——
		// 平面画面若在「天球外观」档,相机远在球外,进沉浸会站到天球外面。local-floor 会叠上真实身高,故高度取 0
		if(exp.camera){
			exp.camera.position.set(0, 0, 0);
			exp.camera.minZ = NEAR_M;   // 面板离眼约 1 米,近裁剪面要够近
		}
		const session = exp.sessionManager.session;
		// 射线只跟我们的板求交(见 pointerSelectionOptions 的说明)
		if(xr.pointerSelection){
			xr.pointerSelection.raySelectionPredicate = (m)=>!!(m && m.metadata && m.metadata.questXR && m.isPickable && m.isEnabled() && m.isVisible);
		}

		// —— 人节点:头显相机、手柄、面板都挂在它下面;它的变换 = 人在天文馆世界里的位置、朝向、大小 ——
		// 世界 = T + R·(S·本地)。rigState.P = 世界原点(天球中心)在人本地坐标里的位置:T = −R·S·P
		const rig = B && B.TransformNode ? new B.TransformNode('quest-xr-rig', scene) : null;
		const ui = rig ? new B.TransformNode('quest-xr-ui', scene) : null;
		if(ui){ ui.parent = rig; }
		// 手部关节点挂到 ui 下(见 enableHandJoints);网格是特性连上手时才生成的,每帧补挂一次(只比一下父节点)
		const parentJoints = ()=>{
			if(ui){ handTrack.meshes.forEach((m)=>{ if(m.parent !== ui){ m.parent = ui; } }); }
		};
		const sm = exp.sessionManager;
		const rs = { view: VIEW_GROUND, q: { ...QI }, S: 1, P: v3(0, 0, 0), lockDir: null, face: null, lens: 1, outM: OUT_RADIUS_M };
		const applyRig = ()=>{
			if(!rig){
				return;
			}
			const t = vscale(qrot(rs.q, vscale(rs.P, rs.S)), -1);
			rig.position.set(t.x, t.y, t.z);
			if(!rig.rotationQuaternion){ rig.rotationQuaternion = new B.Quaternion(); }
			rig.rotationQuaternion.set(rs.q.x, rs.q.y, rs.q.z, rs.q.w);
			const was = Number(sm.worldScalingFactor) || 1;
			if(Math.abs(was - rs.S) > 1e-9 * rs.S){
				// 头显相机与两眼的位置是 Babylon 每帧按「位姿 × 缩放」重设的:这一帧里先按新缩放折算,免得这一帧人在旧位置闪一下
				const k = rs.S / was;
				const c = exp.camera;
				// 只能连同 Babylon 记着的「位姿参考位置」一起折算:它每帧比较相机位置与参考位置,不一致就当成「人挪了」去平移参考空间
				// (单折算相机位置 → 头高被加两次)。参考位置没有(版本不同)就不折算,只闪一帧
				if(c && c.position && typeof c.position.scaleInPlace === 'function' && c._referencedPosition && typeof c._referencedPosition.scaleInPlace === 'function'){
					c.position.scaleInPlace(k);
					c._referencedPosition.scaleInPlace(k);
					(c.rigCameras || []).forEach((rc)=>{ if(rc && rc.position && rc.position.scaleInPlace){ rc.position.scaleInPlace(k); } });
				}
				sm.worldScalingFactor = rs.S;
				// 近裁剪面同比放大:Babylon 只把远裁剪面乘缩放、近裁剪面照旧用 minZ,外视角(×数百)时深度精度掉到几个单位、
				// 球面上叠着的几层线来回闪。同比放大后人感觉到的近裁剪距离仍是 5 厘米
				if(c){ c.minZ = NEAR_M * rs.S; }
			}
			if(ui){ ui.scaling.set(rs.S, rs.S, rs.S); }
			rig.computeWorldMatrix(true);
		};
		if(rig){
			extras.push(ui, rig);   // 板都挂在它们下面:等板与材质先释放完再释放(见 dispose 的顺序)
		}
		if(rig && exp.camera){
			applyRig();
			exp.camera.parent = rig;
		}
		// 世界 ↔ 人本地
		const toLocal = (w)=>{
			const t = vscale(qrot(rs.q, vscale(rs.P, rs.S)), -1);
			return vscale(qrot(qconj(rs.q), sub(w, t)), 1 / rs.S);
		};
		const toWorld = (l)=>add(vscale(qrot(rs.q, vscale(rs.P, rs.S)), -1), qrot(rs.q, vscale(l, rs.S)));
		const dirToLocal = (d)=>norm(qrot(qconj(rs.q), d));

		// 放大镜大小(四档,存本机):镜面与镜框按比例缩放,镜头视场跟着变
		let lensSize = readLensSize();
		let applyLensSize = ()=>{};   // 放大镜建好后换成真的(见 ensureLens)
		const setLensSize = (key)=>{
			lensSize = key;
			writeLensSize(key);
			applyLensSize();
		};
		// 名牌大小(四档,存本机):换了当拍重算一遍,不等下一轮
		let labelSize = readLabelSize();
		let relabel = false;
		const setLabelSize = (key)=>{
			labelSize = key;
			writeLabelSize(key);
			relabel = true;
		};
		// 渐暗 / 渐亮(见 fade.js):挂在头显相机下的黑色小球,画在最上面;换模块时先渐暗再退出
		const fade = createFade();
		extras.push({ dispose: ()=>fade.cancel() });   // 会话被系统结束时撤掉渐暗的兜底定时器
		// 每帧只过开着的网格(见 meshCandidates):天文馆关着的图层不再每帧每只眼过一遍
		const candidates = installEnabledCandidates(scene);
		if(candidates){ extras.push(candidates); }
		const fadeMesh = createFadeMesh(B, scene, exp.camera, fade.alpha);
		if(fadeMesh){ meshes.push(fadeMesh); }
		const stepFade = (dt)=>{
			const a = fade.step(dt);
			if(!fadeMesh){
				return;
			}
			fadeMesh.material.alpha = a;
			fadeMesh.setEnabled(a > 0.002);
			const k = Math.max(1, rs.S);   // 外视角时近裁剪面随缩放放大:球跟着放大,不被裁掉
			if(fadeMesh.scaling.x !== k){ fadeMesh.scaling.set(k, k, k); }
		};
		// 手势音效(面板「显示」页可关);进沉浸这一下先建好声音上下文
		let soundOn = readSoundPref();
		const sounds = createSounds({ enabled: ()=>soundOn });
		let airOn = readAmbience();
		const air = createAmbience({ context: ()=>sounds.context(), enabled: ()=>airOn });
		extras.push(air);
		extras.push(sounds);   // 搭到一半出错也释放(收尾再放一次无妨)
		sounds.prime();
		// 天文馆的天空几何与时钟(拖太阳 / 月亮、描二十八宿);给不出就没有这几样
		let skyApi = null;
		try{
			skyApi = typeof skyOpt === 'function' ? skyOpt() : null;
		}catch(e){
			skyApi = null;
		}
		// 「带路」(找星、天象、观测地点;见 skyGuide):没有天空几何就没有
		let guide = null;
		try{
			guide = skyApi && typeof guideOpt === 'function' ? guideOpt(skyApi) : null;
		}catch(e){
			guide = null;
		}
		if(guide && guide.dispose){ extras.push(guide); }
		// 天转过去、让这一个(单子上的写法,如 body:Mars)到正前方,并打开它的信息卡;刚跳了时刻的等那片天落地再转
		const lookAt = (id)=>{
			if(ins){ ins.unlock(); }
			rs.face = id ? { id, dir: null, left: FACE_SECONDS, shown: false } : null;
		};
		// 带着看一遍:转到一样、说一句,隔十来秒换下一样;打开面板就等着(面板上可以停)
		const tour = { left: 0 };
		const stepTour = (dt)=>{
			if(!guide || !guide.events.touring || ctl.open || rs.face){ return; }
			tour.left -= dt;
			if(tour.left > 0){ return; }
			const it = guide.events.next();
			if(!it){ say(L('今晚就看这些', 'That is tonight\'s sky'), 4); return; }
			lookAt(it.id);
			say(it.text, 10);
			tour.left = 10.5;
			sounds.play('snap');
		};
		tellPlain = ()=>say(L('为了画面流畅,已换成简洁的天空', 'Switched to a simpler sky to keep things smooth'), 7);
		// 白天进来天上没有星:开场提示收起后说一声怎么看到星(每次沉浸一回)
		let dayTold = false;
		const tellDay = ()=>{
			const c = dayTold || hintLeft > 0 || ctl.open ? null : cosmosApi();
			if(!c || !c.on){ return; }
			dayTold = true;
			if(c.night() < 0.15 && !(c.deep && c.deep.active) && rs.view === VIEW_GROUND){
				say(L('现在是白天。想看星星:面板「天象」里的「今晚」,或者在「显示」里关掉大气层', 'It is daytime here. For stars: Menu, Events, Tonight. Or turn off Atmosphere under Show'), 9);
			}
		};
		// 找星、天象、带着看都是对着贴在天上的星说的:正走在星空里、或拨到了别的年代,先回来
		const comeBack = ()=>{ const d = deepNow(); if(d && d.active){ d.reset(); } };
		const guideAct = (id)=>{
			if(/^(find|event|place):|^(find-top|event-place|tour)$/.test(id)){ comeBack(); }
			const cut = id.indexOf(':');
			const key = cut < 0 ? '' : id.slice(cut + 1);
			switch(cut < 0 ? id : id.slice(0, cut)){
			case 'findcat': guide.find.setCat(key); break;
			case 'find': guide.find.go(key); lookAt(key); break;
			case 'find-top': lookAt(guide.find.top()); break;
			case 'find-path': guide.find.path(); break;
			case 'evcat': guide.events.setCat(key); break;
			case 'event': lookAt(guide.events.go(Number(key))); break;
			case 'tour': guide.events.tour(!guide.events.touring); tour.left = 0; if(guide.events.touring){ ctl.toggle(); syncPanel(); } break;
			case 'event-place': lookAt(guide.events.there()); break;
			case 'event-back': guide.events.turn(-1); break;
			case 'event-ahead': guide.events.turn(1); break;
			default: guide.places.go(key);
			}
			sounds.play('select');
		};
		const GUIDE_ID = /^(find|findcat|evcat|event|place):|^(find-top|find-path|event-place|event-back|event-ahead|tour)$/;
		// 描二十八宿(面板「显示」页开关):figs = 二十八宿图形,idx / fig / t = 正在描的那宿与描法,done = 这次沉浸描完的
		const trace = { on: false, figs: null, idx: -1, fig: null, t: null, done: new Set(), pos: [], posVer: 0, jd: null, holdPid: null, hover: null, celebrate: 0, clock: 0 };
		const traceFigs = ()=>{
			if(trace.figs === null){
				try{
					trace.figs = asterisms ? mansionFigures(asterisms) : [];
				}catch(e){
					trace.figs = [];
				}
			}
			return trace.figs;
		};
		const canTrace = ()=>!!(skyApi && asterisms && traceFigs().length);
		// 一行临时说明(拖太阳时挪了多少、描到哪一宿):借提示那块板显示几秒;面板开着时不显示
		let banner = null;
		let bannerLeft = 0;
		const ctlLocal = {
			// 换模块:应用传 { fade: true },先渐暗再退出(帧不走时按墙钟兜底照样退)
			exit: (opts)=>(opts && opts.fade && fadeMesh ? new Promise((res)=>fade.out(()=>{
				res(exit());
				// 暗透了、退出也发了,2 秒后会话还在(退出没生效):渐亮回来,不把人困在黑屏里
				setTimeout(()=>{ if(exp.state !== 3 && !scene.isDisposed){ fade.reveal(); } }, 2000);
			})) : exit()),
			view: ()=>[
				{ id: `view:${VIEW_GROUND}`, label: L('站在地面', 'On the ground'), active: rs.view === VIEW_GROUND },
				{ id: `view:${VIEW_OUTSIDE}`, label: L('从外面看', 'From outside'), active: rs.view === VIEW_OUTSIDE },
				{ id: 'view:reset', label: L('复位', 'Reset'), active: false },
			],
			session: ()=>session,
			lens: ()=>lensItems(lensSize),
			labels: ()=>labelItems(labelSize),
			space: ()=>{
				if(!skyApi || !ui){ return null; }
				const d = deepNow();
				const open = !!(d && d.open);
				const century = (y)=>(y === 0 ? L('现在', 'Now') : L(`${y > 0 ? '+' : '−'}${Math.abs(y) / 10000} 万年`, `${y > 0 ? '+' : '−'}${Math.abs(y) / 1000}k yr`));
				return {
					models: [
						{ id: 'orrery:all', label: L('太阳系', 'Solar system'), active: orreryMode() === 'all' },
						{ id: 'orrery:inner', label: L('内圈与视线', 'Inner planets'), active: orreryMode() === 'inner' },
						{ id: 'orrery:off', label: L('收起', 'Put away'), active: orreryMode() === 'off' },
					],
					stars: d ? [{ id: 'deep:dome', label: L('贴在天上', 'On the sky'), active: !open }, { id: 'deep:open', label: L('真实远近', 'True distances'), active: open }] : [],
					fly: d ? [{ id: 'deep:fwd', label: L('往前飞', 'Forward'), dim: !open }, { id: 'deep:back', label: L('往后退', 'Back'), dim: !open }, { id: 'deep:home', label: L('回到太阳', 'Back to the Sun'), dim: !open }] : [],
					eras: d ? ERAS.map((y)=>({ id: `era:${y}`, label: century(y), active: d.era === y })) : [],
					note: d && d.era !== 0 ? L('每颗星按现在的走向直线推过去,看星座怎么散架', 'Each star keeps its present course: watch the constellations come apart')
						: open ? L(`一米是八光年,现在离太阳 ${Math.round(cosmosApi().away())} 光年。朝着看的方向飞;走两步也算`, `One metre is 8 light-years. You are ${Math.round(cosmosApi().away())} light-years from the Sun. You fly where you look`)
							: L('把太阳系摆在面前,或者走进星空:每颗星退到真实的距离', 'Put the solar system in front of you, or step into the stars at their true distances'),
				};
			},
			toggles: ()=>[
				{ id: 'local:sound', label: L('手势音效', 'Sounds'), on: soundOn },
				{ id: 'local:air', label: L('环境声', 'Ambience'), on: airOn },
				...(canTrace() ? [{ id: 'local:trace', label: L('描二十八宿', 'Trace mansions'), on: trace.on }] : []),
			],
			// 只排看得见的那一页的单子(找星要逐颗算在不在天上);别的页只占住位置
			pages: (tab)=>{
				if(!guide){ return {}; }
				if(tab === 'events'){ guide.events.sync(); }
				const page = (g, on)=>({ cols: g.cols, cats: g.cats(), items: on ? g.items() : [], note: on ? g.note() : '', actions: on ? g.actions() : [] });
				return { find: page(guide.find, tab === 'find'), events: page(guide.events, tab === 'events'), places: guide.places.items() };
			},
			shown: (tab)=>{ if(guide && tab === 'events'){ guide.events.ensure(); } },
			owns: (id)=>(!!guide && GUIDE_ID.test(id)) || id.startsWith('view:') || id.startsWith('lens:') || id.startsWith('label:') || id.startsWith('orrery:') || id.startsWith('deep:') || id.startsWith('era:') || id === 'local:sound' || id === 'local:air' || id === 'local:trace',
			act: (id)=>{
				if(guide && GUIDE_ID.test(id)){
					guideAct(id);
				}else if(id === 'local:trace'){
					setTrace(!trace.on);
				}else if(id === 'local:air'){
					airOn = !airOn;
					writeAmbience(airOn);
				}else if(id === 'local:sound'){
					soundOn = !soundOn;
					writeSoundPref(soundOn);
					sounds.play('toggle');
				}else if(id.startsWith('lens:')){
					setLensSize(id.slice(5));
				}else if(id.startsWith('deep:') || id.startsWith('era:')){
					deepAct(id);
				}else if(id.startsWith('orrery:')){
					setOrrery(id.slice(7));
				}else if(id.startsWith('label:')){
					setLabelSize(id.slice(6));
				}else if(id === 'view:reset'){
					resetView();
				}else{
					setView(id.slice(5));
				}
			},
		};
		// 走进星空(见 deepStars.js):由写实天幕那一套管着,这里只传动作
		const cosmosApi = ()=>{ try{ return typeof cosmos === 'function' ? cosmos() : null; }catch(e){ return null; } };
		const deepNow = ()=>{ const c = cosmosApi(); return c ? c.deep : null; };
		const flyBy = (ly)=>{
			const d = deepNow();
			const g = gazeLocal();
			if(!d || !d.open || !g){ return false; }
			d.fly(qrot(rs.q, norm(v3(g.x, g.y, g.z))), ly);
			sounds.play(ly > 0 ? 'zoomIn' : 'zoomOut');
			return true;
		};
		const deepAct = (id)=>{
			const d = deepNow();
			if(!d){ return; }
			if(id.startsWith('era:')){
				if(guide && guide.events.touring){ guide.events.tour(false); }
				d.travel(Number(id.slice(4)));
				sounds.play('toggle');
			}else if(id === 'deep:fwd' || id === 'deep:back'){
				flyBy(id === 'deep:fwd' ? FLY_LY : -FLY_LY);
			}else if(id === 'deep:home'){
				d.goHome();
				sounds.play('toggle');
			}else{
				if(rs.view !== VIEW_GROUND){ setView(VIEW_GROUND); }
				if(ins){ ins.close(); }
				if(guide && guide.events.touring){ guide.events.tour(false); }
				rs.lens = 1;
				d.spread(id === 'deep:open', toWorld(headV()));
				sounds.play('toggle');
			}
		};
		// 摆在面前的太阳系模型(见 orrery.js):要用时才建
		let orrery = null;
		const orreryMode = ()=>(orrery ? orrery.mode : 'off');
		const setOrrery = (mode)=>{
			if(!orrery){
				if(mode === 'off'){ return; }
				orrery = createOrrery(B, scene, ui, { group: UI_GROUP, plane: (...a)=>canvasPlane(B, scene, ...a), name: (id)=>(id === 'Earth' ? L('地球', 'Earth') : bodyLabel(id)) });
				extras.unshift(orrery);
			}
			const was = orrery.mode;
			orrery.set(mode);
			if(was === 'off' && orrery.mode !== 'off'){
				const f = flatForward();
				orrery.put(headV(), Math.atan2(f.x, f.z));
			}
			orreryText = '';
			orreryAt = 0;
			handleYaw = null;
			sounds.play('toggle');
		};
		let orreryText = '';
		let orreryAt = 0;
		const stepOrrery = (dt)=>{
			const f = orreryMode() === 'off' ? null : skyApi.frame();
			if(!f){ return; }
			const sel = ins && ins.selected ? /^b:(\w+)$/.exec(ins.selected.key) : null;
			if(sel && orrery.aim(sel[1])){ orreryText = ''; }
			orreryAt -= dt;
			if(orreryAt <= 0 || !orreryText){
				orreryAt = 0.25;
				const day = `${(((app && app.getState && app.getState()) || {}).time || {}).current || ''}`.slice(0, 10);
				orreryText = orreryMode() === 'inner'
					? L(`${day}  距离按真实比例  视线:地球 → ${bodyLabel(orrery.target)}`, `${day}   true distances   line of sight: Earth to ${bodyLabel(orrery.target)}`)
					: L(`${day}  次序与方向是真的,距离压缩过`, `${day}   order and directions are real, distances are squeezed`);
			}
			// 从地球看月亮的方向:取天上那颗的赤经赤纬(当日历元),扣掉岁差换到 J2000 黄道
			const m = guide && guide.target ? guide.target('body:Moon') : null;
			const p = m && adapter.position ? adapter.position(m) : null;
			const a = p ? skyApi.angles(p, f) : null;
			let moonDir = null;
			if(a){
				const [x, y, z] = [Math.cos(a.decl * RAD) * Math.cos(a.ra * RAD), Math.cos(a.decl * RAD) * Math.sin(a.ra * RAD), Math.sin(a.decl * RAD)];
				const [ey, ez] = [y * 0.917482 + z * 0.397777, -y * 0.397777 + z * 0.917482];
				const lon = Math.atan2(ey, x) - 1.3969 * RAD * (f.jd - 2451545) / 36525;
				const c = Math.hypot(x, ey);
				moonDir = [Math.cos(lon) * c, Math.sin(lon) * c, ez];
			}
			orrery.tick({ jd: f.jd, moonDir, dt, text: orreryText });
		};
		const ctl = createPanelController({ app, local: ctlLocal });
		let hands = usingHands(session);
		let panelMesh = null;
		let handleMesh = null;
		let hintMesh = null;
		// 提示分两页:先是捏合 / 手柄,头显支持拇指微手势的再接一页微手势(hintPage = 1,每次沉浸一次)
		let hintPage = 0;
		let microHinted = false;
		let microAvail = false;
		const microShown = ()=>{ microAvail = microAvail || [...((session && session.inputSources) || [])].some(hasMicro); return microAvail; };
		let moreHinted = false;
		const hint = ()=>(banner && bannerLeft > 0 ? banner : hintPage === 2 ? moreHintText('planetarium') : hintPage === 1 ? microHintText('play') : hintText({
			hands,
			micro: hands && microShown(),
			sticks: true,
			extra: rs.view === VIEW_GROUND
				? L('摇杆左右转身、前后放大镜 · A / X 从外面看天球', 'Stick ←→ turn, ↑↓ magnifier · A / X: view from outside')
				: L('摇杆左右转天球、前后缩放 · A / X 或走进球里:回到地面', 'Stick ←→ rotate, ↑↓ resize · A / X or walk in: back to the ground'),
		}));
		if(B && B.MeshBuilder && B.DynamicTexture){
			// 建一块记一块:中途哪块建不出来,已建的也都在释放清单里
			panelMesh = canvasPlane(B, scene, 'quest-xr-panel', PANEL_W, PANEL_H, PANEL_M, (g)=>{
				if(ctl.layout){
					drawPanel(g, ctl.state, ctl.layout, ctl.hover, ctl.pressed);
				}
			});
			if(panelMesh){
				meshes.push(panelMesh);
				panelMesh.setEnabled(false);
				handleMesh = canvasPlane(B, scene, 'quest-xr-handle', HANDLE_W, HANDLE_H, HANDLE_M, (g)=>drawHandle(g, ctl.open, ctl.hover === 'handle'));
			}
			if(handleMesh){
				meshes.push(handleMesh);
				handleMesh.setEnabled(false);   // 位姿到了、第一次摆好再显示(不然头一两帧停在脚底原点闪一下)
				hintMesh = canvasPlane(B, scene, 'quest-xr-hint', HINT_W, HINT_H, HINT_M, (g)=>drawHint(g, hint()));
			}
			if(hintMesh){
				hintMesh.isPickable = false;
				meshes.push(hintMesh);
			}
		}
		if(!panelMesh || !handleMesh){
			throw new Error('沉浸面板画不出来');
		}

		// —— 指向与查看:名牌 / 准星 / 信息卡 / 引线 ——
		let adapter = null;
		try{
			adapter = typeof inspect === 'function' ? inspect() : null;
		}catch(e){
			adapter = null;
		}
		// 摘在手上的那颗星:信息卡、准星跟着手上的小球走(key = 哪颗,world = 小球此刻的世界坐标)
		const held = { key: null, world: null };
		const ins = adapter ? createInspector({
			...adapter,
			position: (t)=>(t && held.key && t.key === held.key && held.world ? held.world : (adapter.position ? adapter.position(t) : null)),
			// 从外面看时点空处没有「那片天区」可读(射线不从观测者出发)
			emptyPick: (ray)=>(rs.view === VIEW_GROUND && adapter.emptyPick ? adapter.emptyPick(ray) : null),
		}) : null;
		// 选中那颗在天上的真位置(锁定跟随、放大镜对准用):摘在手上时不按手上的小球算(人转天,手上的球不会跟着到位,会一直转)
		const skySelected = ()=>{
			const s = ins ? ins.selected : null;
			if(s && held.key && s.key === held.key){
				try{
					return adapter && adapter.position ? adapter.position(s) : null;
				}catch(e){
					return null;
				}
			}
			return ins ? ins.selectedPosition() : null;
		};
		const holo = { tag: null, card: null, hoverRet: null, selRet: null, leader: null, selKind: null, cardTrim: null, cardRatio: 1, cardAt: null };
		if(ins && B && B.MeshBuilder){
			holo.tag = canvasPlane(B, scene, 'quest-xr-tag', TAG_W, TAG_H, TAG_M, (g)=>drawTag(g, ins.tag || {}));
			holo.card = canvasPlane(B, scene, 'quest-xr-card', CARD_W, CARD_H, CARD_M, (g)=>{
				if(ins.layout){ drawCard(g, ins.card, ins.layout, ins.cardHover, ins.pressed); }
			});
			holo.hoverRet = canvasPlane(B, scene, 'quest-xr-ret-h', RETICLE_PX, RETICLE_PX, { width: 1, height: 1 }, (g)=>drawReticle(g, 'hover'));
			holo.selRet = canvasPlane(B, scene, 'quest-xr-ret-s', RETICLE_PX, RETICLE_PX, { width: 1, height: 1 }, (g, kind)=>drawReticle(g, kind || 'selected'));
			[holo.tag, holo.card, holo.hoverRet, holo.selRet].forEach((m)=>{
				if(m){
					meshes.push(m);
					m.setEnabled(false);
					if(m !== holo.card){ m.isPickable = false; }
				}
			});
			if(holo.card){ holo.cardTrim = trimmer(B, holo.card); }
			try{
				holo.leader = B.MeshBuilder.CreateLines('quest-xr-leader', { points: [new B.Vector3(0, 0, 0), new B.Vector3(0, 0, 1)], updatable: true }, scene);
				holo.leader.color = new B.Color3(0.43, 0.9, 1);
				holo.leader.alpha = 0.8;
				holo.leader.isPickable = false;
				holo.leader.renderingGroupId = UI_GROUP;
				holo.leader.metadata = { questXR: true };
				holo.leader.setEnabled(false);
				meshes.push(holo.leader);
			}catch(e){
				holo.leader = null;
			}
		}
		// 卡片只留有内容的那一截(同面板的 trimmer)
		const fitCard = ()=>{
			const r = ins && ins.layout ? Math.min(1, Math.max(0.05, ins.layout.height / CARD_H)) : 1;
			if(holo.cardTrim){ holo.cardTrim(r); }
			holo.cardRatio = r;
		};

		// —— 放大镜(站在地面、摇杆前推):镜头相机渲染到贴图,贴在眼前一片圆镜上;只挂在第一只眼的渲染目标里(两眼共用、只渲一次) ——
		const lens = { rtt: null, cam: null, disc: null, rim: null, dir: null, shown: 0, on: false, ok: !!(B && B.RenderTargetTexture && B.TargetCamera) };
		const ensureLens = ()=>{
			if(lens.rtt || !lens.ok){
				return !!lens.rtt;
			}
			try{
				lens.cam = new B.TargetCamera('quest-xr-lens-cam', new B.Vector3(0, 1.5, 0), scene, false);
				lens.cam.minZ = 0.05;
				lens.cam.maxZ = 1e6;
				lens.rtt = new B.RenderTargetTexture('quest-xr-lens-rtt', LENS_RT, scene, false);
				lens.rtt.activeCamera = lens.cam;
				// layerMask 为 0 的(沉浸里换成带子后藏起来的细线)镜子里也不画:有筛选列表时 Babylon 默认不查 layerMask,
				// 所以既在筛选里排除、又打开 forceLayerMaskCheck
				lens.rtt.renderListPredicate = (m)=>!(m.metadata && m.metadata.questXR) && m.renderingGroupId < UI_GROUP && m.layerMask !== 0;
				lens.rtt.forceLayerMaskCheck = true;
				lens.disc = B.MeshBuilder.CreateDisc('quest-xr-lens', { radius: LENS_R, tessellation: 96, sideOrientation: B.Mesh.DOUBLESIDE }, scene);
				lensDiscUvUpright(B, lens.disc);   // 不翻的话镜内上下颠倒(见 lensDiscUvUpright)
				const mat = new B.StandardMaterial('quest-xr-lens-mat', scene);
				mat.emissiveTexture = lens.rtt;
				mat.disableLighting = true;
				mat.backFaceCulling = false;
				lens.disc.material = mat;
				lens.disc.renderingGroupId = UI_GROUP;
				lens.disc.isPickable = false;
				lens.disc.metadata = { questXR: true };
				lens.disc.setEnabled(false);
				meshes.push(lens.disc);
				lens.rim = canvasPlane(B, scene, 'quest-xr-lens-rim', LENS_PX, LENS_PX, { width: LENS_R / 0.455, height: LENS_R / 0.455 }, (g)=>drawLensRim(g, rs.lens, L('放大镜', 'Magnifier')));
				if(lens.rim){
					lens.rim.isPickable = false;
					lens.rim.setEnabled(false);
					meshes.push(lens.rim);
				}
				extras.push(lens.rtt, lens.cam);
				applyLensSize = ()=>{
					const f = lensFactor(lensSize);
					[lens.disc, lens.rim].forEach((m)=>{ if(m && m.scaling){ m.scaling.set(f, f, f); } });
					// 镜面大了贴图跟着加大(见 lensRtSize),特大档不发软
					const px = lensRtSize(f);
					try{
						const cur = lens.rtt.getSize ? lens.rtt.getSize().width : px;
						if(cur !== px && typeof lens.rtt.resize === 'function'){ lens.rtt.resize(px); }
					}catch(err){ /* 换不了就照旧 */ }
				};
				applyLensSize();
			}catch(e){
				lens.ok = false;
				return false;
			}
			return true;
		};
		const lensTargets = ()=>{
			const c = exp.camera;
			return c && c.rigCameras && c.rigCameras[0] ? c.rigCameras[0].customRenderTargets : null;
		};
		const setLensRendering = (on)=>{
			const list = lensTargets();
			if(!list || !lens.rtt){
				return;
			}
			const i = list.indexOf(lens.rtt);
			if(on && i < 0){ list.push(lens.rtt); }
			if(!on && i >= 0){ list.splice(i, 1); }
		};
		[panelMesh, handleMesh, hintMesh].forEach((m)=>{ if(m && ui){ m.parent = ui; } });
		[holo.tag, holo.card, holo.hoverRet, holo.selRet, holo.leader].forEach((m)=>{ if(m && ui){ m.parent = ui; } });

		offScript = watchChartScript(()=>{
			ctl.dirty.panel = true;
			ctl.dirty.handle = true;
			if(hintMesh){ hintMesh.metadata.repaint(); }
			if(ins){ ins.relabel(); }
			if(orrery){ orrery.repaint(); orreryText = ''; }
			if(lens.rim){ lens.rim.metadata.repaint(); }
		});
		offLang = onLangChange(()=>{
			ctl.refresh();
			ctl.dirty.panel = true;
			ctl.dirty.handle = true;
			if(hintMesh){ hintMesh.metadata.repaint(); }
			if(ins){ ins.relabel(); }
			if(orrery){ orrery.repaint(); orreryText = ''; }
			if(lens.rim){ lens.rim.metadata.repaint(); }
			if(typeof repaintLabels === 'function'){ try{ repaintLabels(); }catch(e){ /* 名牌重画失败:退出后按事件再画 */ } }
		});

		const cam = ()=>exp.camera;
		// 头位(人本地坐标 = 真实房间里的米):相机挂在人节点下,它的 position 就是本地头位
		const headPos = ()=>{
			const c = cam();
			if(!c || !c.position){
				return null;
			}
			// 相机位置 = 位姿 × worldScalingFactor(rig 的本地单位);除回去就是真实房间里的米
			const k = Number(sm.worldScalingFactor) || 1;
			return k === 1 ? c.position : v3(c.position.x / k, c.position.y / k, c.position.z / k);
		};
		const headReady = ()=>{
			const h = headPos();
			return !!(h && h.y > HEAD_MIN_Y);
		};
		const headV = ()=>{
			const h = headPos();
			return h ? v3(h.x, h.y, h.z) : v3(0, DEFAULT_HEAD_Y, 0);
		};
		// 眼睛的世界位置(名牌按它到各名牌的距离放大;人被放大 / 挪走时与本地头位不同)
		const eyeWorld = ()=>{
			const c = cam();
			const g = c && c.globalPosition;
			return g && Number.isFinite(g.y) ? g : toWorld(headV());
		};
		// 视线方向(人本地)
		const gazeLocal = ()=>{
			const c = cam();
			if(!c || !c.getDirection || !B){
				return null;
			}
			const f = c.getDirection(B.Axis.Z);
			return dirToLocal(v3(f.x, f.y, f.z));
		};
		let lastYaw = 0;
		const headYaw = ()=>{
			const f = gazeLocal();
			if(!f || Math.hypot(f.x, f.z) < 0.2){
				return lastYaw;   // 仰望天顶 / 俯看脚下时水平朝向不稳:沿用上一次的(天文馆里常见)
			}
			lastYaw = yawOfForward(f.x, f.z);
			return lastYaw;
		};
		// 人正对着的水平方向(单位向量,人本地);仰头看天顶时取上一次的(yawOfForward 的 0 = −Z,故带负号)
		const flatForward = ()=>{
			const g = gazeLocal();
			return g && Math.hypot(g.x, g.z) > 0.2 ? norm(v3(g.x, 0, g.z)) : v3(-Math.sin(lastYaw), 0, -Math.cos(lastYaw));
		};
		// 一块板摆到 p、正面对着眼睛(Babylon 的平面正面朝 −Z:让 +Z 指向「从眼睛穿过板心再往外」的那一点)
		const face = (mesh, p, h)=>{
			mesh.position.set(p.x, p.y, p.z);
			if(mesh.lookAt && B.Vector3 && h){
				mesh.lookAt(new B.Vector3(2 * p.x - h.x, 2 * p.y - h.y, 2 * p.z - h.z));
			}
		};
		// 摆到头前、板面正对眼睛(含俯仰、不含横滚);摆好就不再转,低头扫按钮时板不晃。
		// 位姿还没到(进去头一两帧就按了开面板)先按默认眼高摆,免得摆进地里;到了再重摆一次(见帧循环 panelBlind)
		const put = (mesh, yaw, pose)=>{
			const raw = headPos();
			const h = headReady() ? raw : { x: raw ? raw.x : 0, y: DEFAULT_HEAD_Y, z: raw ? raw.z : 0 };
			const p = panelPose(h, yaw, pose);
			face(mesh, p, h);
		};
		// 面板只留有内容的那一截:缩短后板心往上挪,板顶仍在原处
		const trim = trimmer(B, panelMesh);
		let bodyRatio = 1;
		let panelYaw = 0;
		let panelBlind = false;
		const putPanel = ()=>{
			panelBlind = !headReady();
			put(panelMesh, panelYaw, { ...PANEL_POSE, drop: PANEL_POSE.drop - (1 - bodyRatio) * PANEL_M.height / 2 });
		};
		const fitPanel = ()=>{
			const r = ctl.layout ? ctl.layout.height / PANEL_H : 1;
			if(trim && trim(r)){
				bodyRatio = Math.min(1, Math.max(0.05, r));
				return true;
			}
			return false;
		};
		let handleYaw = null;
		const placeHandle = ()=>{
			if(!headReady()){
				return;   // 头显位姿还没到:先不摆(否则把手会落到地底下、朝向也锁错)
			}
			const yaw = headYaw();
			if(handleYaw === null){
				handleYaw = yaw;
			}
			let d = yaw - handleYaw;
			d = Math.atan2(Math.sin(d), Math.cos(d));
			if(Math.abs(d) > 0.87){
				handleYaw = yaw;   // 转身超过 50° 才把把手挪过去,平时不动、不晃
			}
			put(handleMesh, handleYaw, orreryMode() === 'off' ? HANDLE_POSE : { ...HANDLE_POSE, drop: 0.72 });      // 面前摆着模型:把手让到下面
			if(!ctl.open && !handleMesh.isEnabled()){
				handleMesh.setEnabled(true);
			}
		};
		let hintLeft = HINT_SECONDS;
		const repaintHint = (show)=>{
			if(hintMesh){
				if(show && !ctl.open){ hintPage = 0; hintLeft = HINT_SECONDS; }
				hintMesh.metadata.repaint();
			}
		};
		// 两只手各报各的移动:按指针分开记(id → 命中),合起来定悬停(指在按钮上的那只说了算),不让另一只指着天空的手把悬停抹掉
		const hovers = new Map();
		// 作废全部悬停(画面上的悬停框一起去掉):开合变了、或手柄断开 / 换成手(它不会再报「移出」)
		const dropHovers = ()=>{
			if(hovers.size){
				hovers.clear();
				ctl.hoverAt(null, null);
				if(ins){ ins.cardHoverAt(null); }
			}
		};
		// 打开时摆到当前朝向正前方、视线下方;打开时把手与提示藏起来(面板里有「收起」)
		const syncPanel = ()=>{
			const on = panelMesh.isEnabled();
			if(ctl.open !== on){
				dropHovers();   // 开合变了:各只手的悬停等下一次移动按新的板重算(免得残留指着已藏起来的把手)
			}
			if(ctl.open && !on){
				panelYaw = headYaw();
				fitPanel();
				putPanel();
				hintLeft = 0;
			}
			panelMesh.setEnabled(ctl.open);
			handleMesh.setEnabled(!ctl.open && handleYaw !== null);
		};

		// —— 视角 ——
		const outScale = ()=>OUT_BODY_RADIUS / rs.outM;
		const enterOutside = ()=>{
			const h = headV();
			const fh = flatForward();
			rs.outM = OUT_RADIUS_M;
			rs.S = outScale();
			rs.P = add(add(h, vscale(fh, OUT_DIST)), v3(0, -OUT_DROP, 0));
			if(typeof sceneMode === 'function'){ try{ sceneMode('orbit'); }catch(e){ /* 场景切不过去:照样从外面看 */ } }
		};
		// 从外面看时改天球大小:球心不动;放大到球面离脸只剩 OUT_CLEAR 为止
		const sizeOutside = (k)=>{
			const room = Math.max(OUT_MIN_M, vlen(sub(rs.P, headV())) - OUT_CLEAR);
			rs.outM = Math.min(OUT_MAX_M, room, Math.max(OUT_MIN_M, rs.outM * k));
			rs.S = outScale();
		};
		const enterGround = ()=>{
			rs.S = 1;
			rs.P = v3(0, 0, 0);
			rs.q = qlevel(rs.q);
			if(typeof sceneMode === 'function'){ try{ sceneMode('ground'); }catch(e){ /* 已卸载 */ } }
		};
		const setView = (v)=>{
			if((v !== VIEW_GROUND && v !== VIEW_OUTSIDE) || v === rs.view){
				return;
			}
			if(v === VIEW_OUTSIDE && deepNow()){ deepNow().reset(); }      // 从外面看的是贴着星的那个球
			rs.view = v;
			rs.lens = 1;
			if(ins){ ins.unlock(); }
			if(v === VIEW_OUTSIDE){ enterOutside(); }else{ enterGround(); }
			applyRig();
			handleYaw = null;   // 人被放大 / 挪了位置:把手与面板按新的本地头位重摆
			if(panelMesh.isEnabled()){
				panelYaw = headYaw();
				putPanel();
			}
			ctl.refresh();
			repaintHint(true);
		};
		const resetView = ()=>{
			if(ins){ ins.unlock(); }
			rs.q = qyaw(0);
			rs.lens = 1;
			if(rs.view === VIEW_OUTSIDE){ enterOutside(); }else{ rs.S = 1; rs.P = v3(0, 0, 0); }
			applyRig();
			handleYaw = null;
		};
		// 天球内容在人本地坐标里绕 P 转 D:R' = R·D⁻¹(T 由 applyRig 按 P 重算)
		const turnContent = (D)=>{
			rs.face = null;   // 人自己转了:不再替他转
			rs.q = qnorm(qmul(rs.q, qconj(D)));
		};

		// —— 锁定 ——
		// 地面:只转身(绕竖直轴)把它摆到锁定那一刻的正前方方位,并一直跟着(播放时它在动);不俯仰,地面不歪。放大镜开着就对准它
		// 外面:天球转过来,让它正对着人;解锁后慢慢摆正
		// 「找星」「天象」点了一个:只绕竖直轴转,把它的方位转到正前方就停(锁定才一直跟着)
		const stepFace = (dt)=>{
			const f = rs.face;
			if(!f || !guide.settled()){
				return;
			}
			if(!f.shown){
				f.shown = true;
				const t = guide.target(f.id);
				if(ins && t){ ins.show(t); }
				relabel = true;
			}
			const p = guide.position(f.id);
			if(!p){
				rs.face = null;
				return;
			}
			const outside = rs.view !== VIEW_GROUND;
			if(f.dir === null){
				const g = outside ? sub(headV(), rs.P) : flatForward();   // 从外面看:转到球朝着人的那一面
				f.dir = Math.atan2(g.x, g.z);
			}
			const v = sub(toLocal(p), outside ? rs.P : headV());
			const off = f.dir - Math.atan2(v.x, v.z);
			const turn = Math.atan2(Math.sin(off), Math.cos(off));
			f.left -= dt;
			if(f.left <= 0 || Math.abs(turn) < FACE_DONE || Math.hypot(v.x, v.z) < 1e-6){
				rs.face = null;
				return;
			}
			rs.q = qnorm(qmul(rs.q, qconj(qyaw(turn * ease(dt, LOCK_TAU)))));
		};
		const updateLock = (dt)=>{
			if(!ins){
				return;
			}
			if(ins.locked){ rs.face = null; }
			if(rs.face){
				stepFace(dt);
				return;
			}
			if(!ins.locked){
				rs.lockDir = null;
				if(rs.view === VIEW_OUTSIDE){
					const lv = qlevel(rs.q);
					if(qangle(rs.q, lv) > 1e-4){ rs.q = qnorm(qslerp(rs.q, lv, ease(dt, UNLOCK_TAU))); }
				}
				return;
			}
			const p = skySelected();
			if(!p){
				return;
			}
			const h = headV();
			const sl = toLocal(p);
			let D = null;
			if(rs.view === VIEW_GROUND){
				if(!rs.lockDir){ rs.lockDir = flatForward(); }
				const v = sub(sl, h);
				if(Math.hypot(v.x, v.z) < 1e-6){
					return;
				}
				D = qarc(norm(v3(v.x, 0, v.z)), rs.lockDir);
			}else{
				const v = sub(sl, rs.P);
				const w = sub(h, rs.P);
				if(vlen(v) < 1e-9 || vlen(w) < 1e-9){
					return;
				}
				D = qarc(norm(v), norm(w));
			}
			const goal = qnorm(qmul(rs.q, qconj(D)));
			rs.q = qnorm(qslerp(rs.q, goal, ease(dt, LOCK_TAU)));
		};

		// —— 准星 / 名牌 / 信息卡(人本地坐标里摆;Babylon 是左手系) ——
		let cardAimed = false;
		const show = (m, pos, sx, sy, h)=>{
			face(m, pos, h);
			m.scaling.x = sx;
			m.scaling.y = sy;
			if(!m.isEnabled()){ m.setEnabled(true); }
		};
		const hide = (...ms)=>ms.forEach((m)=>{ if(m && m.isEnabled()){ m.setEnabled(false); } });
		const updateHud = ()=>{
			if(!ins || !holo.tag){
				return;
			}
			if(ins.dirty.tag){
				holo.tag.metadata.repaint();
				ins.dirty.tag = false;
			}
			const h = headV();
			const sel = ins.selected;
			const hpw = ins.hover && (!sel || ins.hover.key !== sel.key) ? ins.hoverPosition() : null;
			if(hpw){
				const f = hudFrame(h, toLocal(hpw), { handed: 'left' });
				const r = reticlePose(f, 3.4);
				show(holo.hoverRet, r.pos, r.size, r.size, h);
				const cardOn = holo.card && holo.card.isEnabled() && holo.cardAt ? holo.cardAt.pos : null;
				const t = tagPose(f, r.size, TAG_M, undefined, tagSide(f, cardOn));
				show(holo.tag, t.pos, t.k, t.k, h);
			}else{
				hide(holo.hoverRet, holo.tag);
			}
			const spw = sel ? ins.selectedPosition() : null;
			if(!spw){
				hide(holo.selRet, holo.card, holo.leader);
				holo.sideKey = null;   // 关了再选同一颗(也许换了只手):重新判边
				return;
			}
			const f = hudFrame(h, toLocal(spw), { handed: 'left' });
			const kind = ins.locked ? 'locked' : 'selected';
			if(holo.selKind !== kind){
				holo.selRet.metadata.repaint(kind);
				holo.selKind = kind;
			}
			const r = reticlePose(f, ins.locked ? 4.4 : 3.8);
			show(holo.selRet, r.pos, r.size, r.size, h);
			if(ins.dirty.card){
				holo.card.metadata.repaint();
				fitCard();
				ins.dirty.card = false;
			}
			if(!ins.layout){
				hide(holo.card, holo.leader);
				return;
			}
			cardSide(holo, sel.key, f, ()=>(lastAimOrigin ? toLocal(lastAimOrigin) : null));
			if(!cardAimed || !holo.card.isEnabled()){
				const cp = cardPose(f, CARD_M, holo.cardRatio, { side: holo.side, over: ctl.open && panelMesh ? { center: panelMesh.position, width: PANEL_M.width, height: PANEL_M.height * bodyRatio } : null });
				// 板高已由 trimmer 缩成 ratio(scaling.y = ratio):这里按 k 等比放大
				show(holo.card, cp.pos, cp.k, cp.k * holo.cardRatio, h);
				holo.cardAt = cp;
			}
			const cp = holo.cardAt;
			if(cp && holo.leader){
				const a = add(r.pos, vscale(f.right, r.size * 0.5 * (holo.side || 1)));
				try{
					B.MeshBuilder.CreateLines('quest-xr-leader', { points: [new B.Vector3(a.x, a.y, a.z), new B.Vector3(cp.to.x, cp.to.y, cp.to.z)], instance: holo.leader });
					if(!holo.leader.isEnabled()){ holo.leader.setEnabled(true); }
				}catch(e){ /* 引线只是辅助 */ }
			}
		};

		// —— 放大镜 ——
		// 放大镜开着:手不点星(镜里的星放大了,手的射线反倒指不准),镜心(视线正前方)对着哪颗停 LENS_DWELL_S 就选中哪颗。
		// 对准的门槛随倍数收紧(倍数越大镜里越细)
		const lensAim = { key: null, t: 0, target: null, lost: 0 };
		const lensOn = ()=>!!(lens.on && lens.dir);
		const stepLensAim = (dt)=>{
			let t = null;
			try{
				t = adapter && lens.dir ? adapter.pick({ origin: toWorld(headV()), direction: norm(qrot(rs.q, lens.dir)) }, Math.max(0.08, 1.5 / rs.lens)) : null;
			}catch(e){
				t = null;
			}
			let key = t ? t.key : null;
			// 镜心在门槛边上一两帧拾不到:0.2 秒内当作还对着刚才那颗(不然计时从头来,关掉的卡片过 0.35 秒又弹回来)
			if(!key && lensAim.key){
				lensAim.lost = (lensAim.lost || 0) + dt;
				if(lensAim.lost < 0.2){
					lensAim.target = null;
					return null;
				}
			}
			lensAim.lost = 0;
			if(key !== lensAim.key){
				lensAim.key = key;
				lensAim.t = 0;
			}else{
				lensAim.t += dt;
			}
			// 镜心这颗已经是选中的(手先选的 / 别处选的):不再计时 —— 不然关掉卡片的下一帧它马上又被选上;视线移开再回来才重新计
			if(ins && ins.selected && ins.selected.key === key){
				lensAim.t = -Infinity;
			}else if(ins && ins.locked){
				lensAim.t = Math.min(lensAim.t, 0);   // 锁定着不计时:解锁后从头停够 0.35 秒才选
			}
			lensAim.target = t;
			if(t && ins && lensAim.t >= LENS_DWELL_S && (!ins.selected || ins.selected.key !== key) && !ins.locked){
				ins.show(t);
				sounds.play('select');
				lensAim.t = -Infinity;   // 这颗选过一次就够:人关了卡片不再自己弹回来,视线移开再回来才重新计时
			}
			return t;
		};
		const updateLens = (dt)=>{
			const on = rs.view === VIEW_GROUND && rs.lens > 1.04 && headReady() && ensureLens();
			if(lens.on !== !!on){
				lens.on = !!on;
				setLensRendering(lens.on);
				if(lens.disc){ lens.disc.setEnabled(lens.on); }
				if(lens.rim){ lens.rim.setEnabled(lens.on); }
				if(!lens.on){ lens.dir = null; }
			}
			if(!lens.on){
				return;
			}
			setLensRendering(true);   // 第一只眼的相机可能是后建的:每帧确认挂着
			const g = gazeLocal();
			if(!g){
				return;
			}
			lens.dir = lens.dir ? norm(add(lens.dir, vscale(sub(g, lens.dir), ease(dt, 0.12)))) : g;
			const h = headV();
			const c = add(h, vscale(lens.dir, LENS_DIST));
			if(lens.disc.parent !== ui && ui){ lens.disc.parent = ui; if(lens.rim){ lens.rim.parent = ui; } }
			face(lens.disc, c, h);
			if(lens.rim){
				face(lens.rim, add(h, vscale(lens.dir, LENS_DIST - 0.002)), h);
				if(Math.abs(lens.shown - rs.lens) > 0.05 * Math.max(1, rs.lens / 4)){
					lens.shown = rs.lens;
					lens.rim.metadata.repaint();
				}
			}
			// 镜头:人眼的世界位置,朝向 = 锁定中就对准锁定的星(望远镜跟踪),否则顺着镜面方向
			const hw = toWorld(h);
			const sp = ins && ins.locked ? skySelected() : null;
			const aim = sp || toWorld(add(h, vscale(lens.dir, 100)));
			lens.cam.position.set(hw.x, hw.y, hw.z);
			lens.cam.fov = lensFov(lensFactor(lensSize)) / rs.lens;
			lensSquare(B, scene, lens);
			lens.cam.setTarget(new B.Vector3(aim.x, aim.y, aim.z));
		};

		// 重新居中(长按系统键):参考空间发 reset(Babylon 不转发,直接听),下一帧把手与已打开的面板跟到新的正前方
		let recentered = false;
		const refSpace = exp.sessionManager.baseReferenceSpace || exp.sessionManager.referenceSpace;
		if(refSpace && typeof refSpace.addEventListener === 'function'){
			const onReset = ()=>{ recentered = true; };
			refSpace.addEventListener('reset', onReset);
			offRecenter = ()=>refSpace.removeEventListener('reset', onReset);
		}
		// 换输入方式(放下手柄用手 / 拿起手柄):提示换成对应的说法,再显示一会儿。
		// 悬停不在这里一刀切(另一只手还稳稳指着按钮,清掉会闪一下、白震一下):走掉的那只手由帧循环按「还在不在」剔除
		if(session && typeof session.addEventListener === 'function'){
			let microWas = false;
			const onInputs = ()=>{
				const next = usingHands(session);
				const m = microShown();
				if(next !== hands){
					hands = next;
					repaintHint(true);
				}else if(m !== microWas && hintPage === 0){
					repaintHint(false);   // 手先连上、微手势按钮后报:「转身环顾」换成「拇指左右划转向」
				}
				microWas = m;
			};
			session.addEventListener('inputsourceschange', onInputs);
			offInputs = ()=>session.removeEventListener('inputsourceschange', onInputs);
		}

		// 这次指针事件来自哪只手柄(取它的输入源做触觉反馈;手势没有震动器,pulse 自己跳过)
		const controllerOf = (id)=>{
			const sel = xr.pointerSelection;
			try{
				return sel && typeof sel.getXRControllerByPointerId === 'function' ? sel.getXRControllerByPointerId(id) : null;
			}catch(e){
				return null;
			}
		};
		const sourceOf = (id)=>{
			const c = controllerOf(id);
			return c ? c.inputSource : null;
		};
		// 一只手柄的世界射线(纯数据)
		const tmpRay = B && B.Ray ? new B.Ray(new B.Vector3(), new B.Vector3(0, 0, 1), 1) : null;
		const rayOf = (c)=>{
			if(!c || !tmpRay || typeof c.getWorldPointerRayToRef !== 'function'){
				return null;
			}
			try{
				c.getWorldPointerRayToRef(tmpRay);
			}catch(e){
				return null;
			}
			const o = tmpRay.origin;
			const d = tmpRay.direction;
			return { origin: v3(o.x, o.y, o.z), direction: norm(v3(d.x, d.y, d.z)) };
		};
		// 每帧瞄准走缓存(见 cachedPick;key = 哪只手),扣扳机那一下照实算
		const pickNow = (ray, w)=>adapter.pick(ray, w) || null;
		const pickAim = cachedPick(pickNow);
		// 吸附(见 magnet.js):每帧瞄准走缓存;扣扳机那一下(fresh)照实算,但同样按这只手吸着的那颗算
		let freshPick = false;
		const magnet = magnetPick((ray, w)=>(freshPick ? pickNow(ray, w) : pickAim(ray, magnetKey, w)));
		let magnetKey = '';
		const aimOf = (ray, key, isHand = false, fresh = false)=>{
			if(!ins || !ray){
				return null;
			}
			try{
				magnetKey = key === undefined ? '' : key;
				freshPick = fresh || key === undefined;
				return magnet(ray, magnetKey, isHand);
			}catch(e){
				return null;
			}finally{
				freshPick = false;
			}
		};
		// 射线点选:Babylon 的 XR 指针把手柄射线(或手势)换成场景指针事件,落在板上就取贴图坐标
		const cardUv = (uv)=>uv;   // 卡片的贴图坐标已由 trimmer 换成画布坐标
		const hitOf = (info)=>{
			const m = info && info.hit ? info.pickedMesh : null;
			if(!m || (m !== panelMesh && m !== handleMesh && m !== holo.card)){
				return null;
			}
			const uv = info.getTextureCoordinates ? info.getTextureCoordinates() : null;
			if(m === panelMesh && uv && !onPanelBody(ctl.layout, uv.y)){
				return null;
			}
			if(m === holo.card && (!uv || !ins || !onCardBody(ins.layout, uv.y))){
				return null;
			}
			return { target: m === panelMesh ? 'panel' : (m === holo.card ? 'card' : 'handle'), uv: uv ? { u: uv.x, v: uv.y } : null };
		};
		const onButton = (hit)=>!!(hit && (hit.target === 'handle' || (hit.target === 'panel' && ctl.layout && hit.uv && hitPanel(ctl.layout, hit.uv.u, hit.uv.v))));
		// 在面板 / 把手 / 卡片上按下的指针:它随后的抬起、轻点、双击一律截下(面板收起后松手,也不会漏成点天空)
		const captured = new Set();
		// 在天空里按下的指针:按下那一刻指着谁(与射线),松手时按它点(交给查看状态机,不交给天文馆自己的点选)
		const skyDowns = new Map();
		let activePid = null;
		// 只认按在天空里的那一捏;按在面板 / 把手 / 卡片上的照旧是点按钮
		gestures = createHandGestures({
			session,
			onSky: (src)=>[...skyDowns.keys()].some((pid)=>sourceOf(pid) === src),
		});
		// 声光反馈(见 xrFx.js 与上面的 babylonFx)
		let fx = null;
		try{
			fx = B ? babylonFx(B, scene, ui) : null;
			if(fx){ extras.unshift(fx); }   // 排在人节点之前释放
		}catch(e){
			fx = null;   // 反馈只是辅助:建不出来照常沉浸
		}
		let gloves = null;
		const handOf = (h)=>{
			const f = handTrack.feature;
			try{
				return f && typeof f.getHandByHandedness === 'function' ? f.getHandByHandedness(h) : null;
			}catch(e){
				return null;
			}
		};
		// 两只手的样子(见 handShape):建不出来就还是引擎自己的关节点
		if(B && ui && B.ShaderMaterial){
			try{ gloves = babylonHands(B, scene, ui, { hands: handOf, group: UI_GROUP }); extras.unshift(gloves); }catch(e){ gloves = null; }
		}
		// 空手捏下去:亮一下、响一声(手没有震动)
		const onPinch = (ev)=>{
			const src = ev && ev.inputSource;
			if(!src || !src.hand){
				return;
			}
			if(fx){ fx.flash(src.handedness, handOf(src.handedness)); }
			sounds.play('pinch');
		};
		const canListen = !!(session && typeof session.addEventListener === 'function');
		if(canListen){
			session.addEventListener('selectstart', onPinch);
			// 搭到一半出错时收尾函数还没登记:摘监听也登记进释放清单(收尾再摘一次无妨)
			extras.unshift({ dispose: ()=>session.removeEventListener('selectstart', onPinch) });
		}
		// 一行临时说明(见上 banner):text = null 收起
		// lazy = 拖动中连着变的数:提示板(大画布 + 合成层重传)最多每 0.1 秒重画一次
		let bannerDirty = false;
		let bannerAge = 1;
		const say = (text, secs = 3, lazy = false)=>{
			banner = text || null;
			bannerLeft = text ? secs : 0;
			if(lazy && bannerAge < 0.1){
				bannerDirty = true;
				return;
			}
			bannerDirty = false;
			bannerAge = 0;
			if(hintMesh){ hintMesh.metadata.repaint(); }
		};
		const stepBanner = (dt)=>{
			bannerAge += dt;
			if(bannerDirty && bannerAge >= 0.1){
				bannerDirty = false;
				bannerAge = 0;
				if(hintMesh){ hintMesh.metadata.repaint(); }
			}
		};
		const xrControllers = ()=>((xr.input && xr.input.controllers) || []);
		// 这个输入源此刻「捏着的那一点」(世界坐标):手 = 拇指尖与食指尖中间,手柄 = 射线起点往前 8 厘米
		const pinchPoint = (src)=>{
			if(!src){
				return null;
			}
			if(src.hand){
				return fx ? fx.pinchPoint(handOf(src.handedness)) : null;
			}
			const c = xrControllers().find((x)=>x && x.inputSource === src);
			const r = c ? rayOf(c) : null;
			return r ? add(r.origin, vscale(r.direction, 0.08 * rs.S)) : null;
		};
		// —— 把星星摘下来(见 pluck.js):小球从星的位置飞到手上,松手飞回去 ——
		const pluck = createPluck({ session });
		extras.push(pluck);
		// 没有 gamepad 的手:Babylon 把「按下 / 抬起」推到下一帧补发,一帧内捏了就松的,补发的按下会晚于系统的松手事件 ——
		// 那时不该再开始摘星 / 抓太阳 / 描星宿(没有之后的松手来收尾)。按系统事件记着哪只手正捏着
		const pressed = new WeakSet();
		const onPress = (ev)=>{ if(ev && ev.inputSource){ pressed.add(ev.inputSource); } };
		const onRelease = (ev)=>{ if(ev && ev.inputSource){ pressed.delete(ev.inputSource); } };
		if(canListen){
			session.addEventListener('selectstart', onPress);
			session.addEventListener('selectend', onRelease);
			extras.push({ dispose(){ session.removeEventListener('selectstart', onPress); session.removeEventListener('selectend', onRelease); } });
		}
		const staleDown = (src)=>!!(canListen && src && src.hand && !src.gamepad && !pressed.has(src));
		const balls = new Map();   // 输入源 → { target, flight, hand(最近一次的手位), slot }
		const starAt = (t)=>{
			try{
				return adapter && adapter.position ? adapter.position(t) : null;   // 天上的真位置(不经过「跟着小球」那层)
			}catch(e){
				return null;
			}
		};
		const stepPluck = (xrFrame, space, dt)=>{
			// 射线正指在面板 / 卡片按钮上的手:拿着星时伸手去点按钮,不当往外抛
			const onUi = (src)=>{
				let yes = false;
				hovers.forEach((h, id)=>{
					// 指在按钮上才算(卡片上空白处不算:往外抛时射线常从卡片上扫过)
					const btn = onButton(h) || (h && h.target === 'card' && ins && h.uv && cardStopsToss(ins.layout, h.uv.u, h.uv.v));
					const c = btn ? controllerOf(id) : null;
					if(c && c.inputSource === src){ yes = true; }
				});
				return yes;
			};
			const evs = pluck.frame(xrFrame, space, { busy: (src)=>!!(gestures && gestures.zooming(src)), onUi });
			for(let i = 0; i < evs.length; i += 1){
				const e = evs[i];
				if(e.type === 'pluck'){
					if(clockDrag && clockDrag.src === e.src){ endClock(false); }
					if(gestures){ gestures.claim(e.src, true); }
					const prev = balls.get(e.src);
					if(prev){ prev.flight.back(); }
					balls.set(e.src, { target: e.target, flight: createBallFlight(), hand: pinchPoint(e.src), slot: e.src.handedness || 'none' });
					held.key = e.target.key;
					held.world = null;
					if(ins){
						const o = pinchPoint(e.src);
						if(o){ lastAimOrigin = o; holo.sideKey = null; }   // 卡片按这只手判边
						ins.show(e.target);
					}
					sounds.play('grab');
					pulse(e.src, 0.5, 30);
				}else if(e.type === 'drop'){
					const b = balls.get(e.src);
					if(b){
						b.flight.back();
						sounds.play('drop');
					}
				}
			}
			balls.forEach((b, src)=>{
				const k = b.flight.step(dt);
				const hand = pinchPoint(src);
				if(hand){ b.hand = hand; }
				const star = starAt(b.target);
				const from = star || b.hand;
				const to = b.hand || star;
				const done = b.flight.phase === 'done' || !from;
				const pos = done ? null : add(from, vscale(sub(to, from), k));
				if(fx){
					// 手上的那颗照天上的样子:天体 / 亮星复制那颗球;暗星画成它自己颜色的小球
					const shaped = adapter && adapter.figure ? fx.figure(b.slot, b.target.key, ()=>adapter.figure(b.target), pos, rs.S, dt) : false;
					const col = shaped ? null : fx.figureColor(b.slot);
					fx.orb(b.slot, shaped ? null : pos, rs.S, 1, col && col.tint, col && col.mag);
				}
				if(held.key === b.target.key){ held.world = pos; }
				if(done){
					balls.delete(src);
					if(fx){ fx.figure(b.slot, null, null, null, rs.S, 0); }
					const still = [...balls.values()].some((o)=>o.target.key === b.target.key);   // 另一只手还拿着同一颗
					if(held.key === b.target.key && !still){
						held.key = null;
						held.world = null;
					}
				}
			});
			if(ins){ ins.setHeld(!!(ins.selected && pluck.heldBy(ins.selected.key))); }   // 卡片上「放回天上」跟着出 / 收
		};
		// —— 拖着太阳 / 月亮走(见 skyDrag.js):沿日周弧拖太阳改时刻、沿黄道拖月亮改日期 ——
		// 在天空里按下时指着太阳 / 月亮:先候着(点一下照旧看详情),手挪过门槛才开始拖;开始拖就停播、预览、松手落定
		let clockDrag = null;
		const clockUsed = new Set();   // 拖过太阳 / 月亮的那些按下(指针 id):松手不点选
		const clockKind = (t)=>(t && t.item && (t.item.id === 'Sun' || t.item.id === 'Moon') ? (t.item.id === 'Sun' ? 'sun' : 'moon') : null);
		const clockAngle = (cd, ray)=>{
			const dir = skyPointDir(ray, OUT_BODY_RADIUS);
			const ang = dir && skyApi ? skyApi.angles(dir, cd.f0) : null;
			if(!ang){
				return NaN;
			}
			return cd.kind === 'sun' ? -ang.ra : (Number.isFinite(ang.lon) ? ang.lon : NaN);
		};
		const armClock = (pid, src, target, ray)=>{
			const kind = clockKind(target);
			if(!kind || !skyApi || !skyApi.clock || clockDrag || !ray){
				return;
			}
			const f0 = skyApi.frame();
			if(!f0){
				return;
			}
			// 门槛按射线在人节点里转过的角度算(不按赤经:天极附近赤经变得飞快;不按世界方向:摇杆转身不算手挪了)
			// 手柄:按住就抓着。空手:捏住太阳 / 月亮先不动停一下(CLOCK_HOLD_S)才抓住 ——
			// 不停就照旧是摘星(往怀里拉)/ 两手缩放 / 点选:往怀里拉时射线也会挪,不先停一下就分不清是摘还是拖
			const hand = !!(src && src.hand);
			const cd = { pid, src, kind, f0, hand, d0: dirToLocal(ray.direction), t0: performance.now() / 1000, grabbed: !hand,
				startCos: Math.cos((hand ? CLOCK_START_HAND_DEG : CLOCK_START_DEG) * Math.PI / 180),
				drag: createAngleDrag({ startDeg: Infinity }), base: null, amount: 0, live: false, label: '', reassert: 0, lost: 0 };
			cd.drag.reset(clockAngle(cd, ray));
			clockDrag = cd;
		};
		const clockName = (kind)=>(kind === 'sun' ? L('太阳', 'Sun') : L('月亮', 'Moon'));
		const stepClock = ()=>{
			const cd = clockDrag;
			if(!cd){
				return;
			}
			if(!sessionVisible(session)){
				endClock(false);   // 系统菜单盖上来:回到原来的时刻
				return;
			}
			// 没 gamepad 的手:系统已经松手、Babylon 的抬起要下一帧才补发 —— 这时不再抓、不再接走这一捏
			const released = cd.hand && canListen && !pressed.has(cd.src);
			if(released && !cd.live){
				clockDrag = null;
				return;
			}
			if(released){
				return;   // 拖着松的手:等补发的抬起落定
			}
			if(!cd.grabbed && gestures && cd.src && gestures.zooming(cd.src)){
				clockDrag = null;   // 先成了两手缩放:不是在拖太阳
				return;
			}
			const ray = rayOf(controllerOf(cd.pid));
			if(!ray){
				cd.lost += 1;
				if(cd.lost > 10){
					endClock(false);   // 手 / 手柄跟丢了:作废(之后补发的保险抬起不当落定)
				}
				return;
			}
			cd.lost = 0;
			const r = cd.drag.move(clockAngle(cd, ray));
			const dn = dirToLocal(ray.direction);
			const moved = dn.x * cd.d0.x + dn.y * cd.d0.y + dn.z * cd.d0.z;
			if(!cd.grabbed){
				if(moved < CLOCK_HOLD_SLOP_COS){
					clockDrag = null;   // 没停住就挪开了:是在摘星 / 点选,不抓
					return;
				}
				if(performance.now() / 1000 - cd.t0 >= CLOCK_HOLD_S){
					cd.grabbed = true;
					cd.d0 = dn;
					if(gestures && cd.src){ gestures.claim(cd.src); }   // 抓住了:这只手不再参加缩放(松手前没拖就仍是点选)
					cd.drag.reset(clockAngle(cd, ray));
					sounds.play('tick');
					say(cd.kind === 'sun' ? L('抓住太阳了 · 沿天空拖:改时刻', 'Holding the Sun · drag along the sky to change the time')
						: L('抓住月亮了 · 沿天空拖:改日期', 'Holding the Moon · drag along the sky to change the date'), 2);
				}
				return;
			}
			if(!cd.live && moved < cd.startCos){
				cd.live = true;
				clockUsed.add(cd.pid);   // 这一按成了拖动:松手不当点选(哪怕拖动中途被作废)
				pluck.forget(cd.src);
				if(gestures && cd.src){ gestures.claim(cd.src, true); }   // 成了拖动:松手不再当点选
				if(ins){ ins.unlock(); }
				cd.base = skyApi.clock.begin();
				cd.amount = null;
				sounds.play('pinch');
			}
			if(!cd.live || !cd.base){
				return;
			}
			const amt = cd.kind === 'sun' ? sunHours(r.total) : moonDays(r.total);
			cd.reassert -= 1;
			if(amt !== cd.amount || cd.reassert <= 0){
				const hours = cd.kind === 'sun' ? amt : amt * 24;
				const label = skyApi.clock.preview(cd.base, hours);
				if(cd.amount !== null && (cd.kind === 'moon' ? amt !== cd.amount : Math.floor(amt) !== Math.floor(cd.amount))){
					sounds.play('tick');   // 每过一个整点 / 一天轻响一下
				}
				if(amt !== cd.amount){
					cd.amount = amt;
					cd.label = label;
					say(`${clockName(cd.kind)} ${shiftText(cd.kind, amt, L)}${label ? ` → ${label}` : ''}`, 2.5, true);
				}
				cd.reassert = 12;   // 天文馆自己的重投影(校准落地)可能盖掉预览:隔一阵再按预览投一次
			}
		};
		// 结束拖动:commit = 松手落定;否则作废、画面回到原来的时刻
		function endClock(commit){
			const cd = clockDrag;
			clockDrag = null;
			if(!cd || !cd.live || !skyApi){
				return;
			}
			if(commit && cd.amount){
				const hours = cd.kind === 'sun' ? cd.amount : cd.amount * 24;
				if(skyApi.clock.commit(hours)){
					sounds.play('select');
					say(`${clockName(cd.kind)} ${shiftText(cd.kind, cd.amount, L)}${cd.label ? ` → ${cd.label}` : ''}`, 2.5);
					if(ctl.open){ ctl.refresh(); }
					return;
				}
			}
			skyApi.clock.cancel();
		}
		// —— 描二十八宿(见 mansionTrace.js、traceView.js) ——
		let traceView = null;
		const traceNow = ()=>{
			const f = skyApi ? skyApi.frame() : null;
			if(!trace.fig || !f){
				return f;
			}
			// 天每 0.00008 天(约 7 秒)转 0.03°:没挪过这么多、观测点没换就不重投影、不重摆连线(播放时每帧都在变)
			const obsKey = f.obs ? `${f.obs.lat},${f.obs.lon}` : '';
			if(trace.jd === null || Math.abs(f.jd - trace.jd) > 8e-5 || obsKey !== trace.obsKey){
				trace.jd = f.jd;
				trace.obsKey = obsKey;
				trace.pos = trace.fig.stars.map((st)=>skyApi.project(st, f));
				trace.posVer += 1;
			}
			return f;
		};
		const hideBelow = ()=>rs.view === VIEW_GROUND;
		const traceStarAt = (ray)=>{
			if(!ray || !trace.fig){
				return -1;
			}
			const items = [];
			trace.pos.forEach((p, i)=>{ if(p && !(hideBelow() && p.alt < -0.3)){ items.push({ key: i, pos: p }); } });
			const hit = angularPick(ray, items, 2.8);
			return hit ? hit.key : -1;
		};
		// 这一宿在人的哪边(给开头那句说明):正前方 / 左 / 右 / 身后 / 还在地平线下
		const whereIs = (fig)=>{
			const f = skyApi ? skyApi.frame() : null;
			const pts = f ? fig.stars.map((st)=>skyApi.project(st, f)).filter(Boolean) : [];
			if(!pts.length){
				return '';
			}
			const c = pts.reduce((a, p)=>({ x: a.x + p.x, y: a.y + p.y, z: a.z + p.z, alt: a.alt + p.alt }), { x: 0, y: 0, z: 0, alt: 0 });
			if(c.alt / pts.length < 0 && rs.view === VIEW_GROUND){
				return L('还在地平线下(可以从外面看)', 'below the horizon (try the outside view)');
			}
			const cam = exp.camera;
			if(!cam || typeof cam.getDirection !== 'function' || !B.Axis){
				return '';
			}
			const fw = cam.getDirection(B.Axis.Z);
			const rt = cam.getDirection(B.Axis.X);
			const d = norm(v3(c.x, c.y, c.z));
			const ahead = d.x * fw.x + d.y * fw.y + d.z * fw.z;
			const side = d.x * rt.x + d.y * rt.y + d.z * rt.z;
			if(ahead > 0.75){
				return L('就在前方', 'right ahead');
			}
			if(ahead < -0.35){
				return L('在你身后', 'behind you');
			}
			return side > 0 ? L('在你右边', 'to your right') : L('在你左边', 'to your left');
		};
		const traceIntro = ()=>{
			const fig = trace.fig;
			if(!fig){
				return;
			}
			const where = whereIs(fig);
			say(L(
				`描二十八宿 · ${fig.name}(${fig.symbol})${where ? ` · ${where}` : ''} · 从一闪一闪的那颗起,捏住一颗颗连下去`,
				`Trace the mansions · ${mansionName(fig.name)}${where ? ` · ${where}` : ''} · Start at the twinkling star and pinch from star to star`,
			), 7);
		};
		const nextFigure = ()=>{
			const figs = traceFigs();
			const f = traceNow();
			const cam = exp.camera;
			const fw = cam && typeof cam.getDirection === 'function' && B.Axis ? cam.getDirection(B.Axis.Z) : null;
			const centre = (fig)=>{
				const pts = f ? fig.stars.map((st)=>skyApi.project(st, f)).filter(Boolean) : [];
				const n = pts.length || 1;
				return pts.reduce((a, p)=>({ x: a.x + p.x / n, y: a.y + p.y / n, z: a.z + p.z / n, low: Math.min(a.low, p.alt) }), { x: 0, y: 0, z: 0, low: pts.length ? Infinity : -Infinity });
			};
			const cs = figs.map(centre);
			const idx = pickFigure(figs, trace.done, {
				// 站在地面:每颗都在地平线上 2° 以上才挑(地平线下的点不中,描不完;留 2° 是描的这几分钟里天还在转)
				above: (i)=>rs.view !== VIEW_GROUND || cs[i].low > TRACE_MIN_ALT,
				score: (i)=>{
					const d = norm(v3(cs[i].x, cs[i].y, cs[i].z));
					return fw ? d.x * fw.x + d.y * fw.y + d.z * fw.z : 0;
				},
				after: trace.idx,
			});
			trace.idx = idx;
			trace.fig = idx >= 0 ? figs[idx] : null;
			trace.t = trace.fig ? createTrace(trace.fig) : null;
			trace.jd = null;
			trace.holdPid = null;
			trace.celebrate = 0;
			if(trace.fig){
				traceNow();
				traceIntro();
			}else{
				say(L('二十八宿都描完了', 'All 28 mansions traced'), 4);
			}
		};
		function setTrace(on){
			if(on && !canTrace()){
				return;
			}
			trace.on = !!on;
			trace.holdPid = null;
			if(on){
				if(!traceView){
					try{
						traceView = babylonTraceView(B, scene);
						extras.unshift(traceView);
					}catch(e){
						traceView = null;
					}
				}
				if(trace.done.size >= traceFigs().length){ trace.done.clear(); }   // 全描完了再开:从头再来
				nextFigure();
			}else{
				if(traceView){ traceView.hide(); }
				say(null);
			}
			sounds.play('toggle');
		}
		const traceTouch = (i)=>{
			const ev = trace.t ? trace.t.touch(i) : null;
			if(!ev){
				return;
			}
			if(ev.type === 'start'){
				sounds.note(traceNote(0) / 2, { g: 0.035, t: 0.35 });
			}else if(ev.type === 'segment'){
				sounds.note(traceNote(ev.step - 1));
			}else if(ev.type === 'complete'){
				sounds.note(traceNote(ev.step - 1));
				[0, 2, 3].forEach((k, j)=>sounds.note(traceNote(k + 5), { g: 0.045, t: 1.2, at: 0.18 + j * 0.12 }));
				trace.done.add(trace.fig.name);
				trace.celebrate = 2.6;
				trace.holdPid = null;
				say(L(
					`${trace.fig.name}(${trace.fig.symbol})描好了 · 已描 ${trace.done.size} / ${traceFigs().length}`,
					`${mansionName(trace.fig.name)} done · ${trace.done.size} / ${traceFigs().length}`,
				), 3);
			}
		};
		// 天空里按下:指着这一宿的星就是在描(这一捏不点星);返回是否接下了
		const traceDown = (pid, src, ray)=>{
			if(!trace.on || !trace.fig || trace.celebrate > 0){
				return false;
			}
			traceNow();
			const i = traceStarAt(ray);
			if(i < 0){
				return false;
			}
			trace.holdPid = pid;
			if(gestures && src){ gestures.claim(src, true); }
			traceTouch(i);
			return true;
		};
		const stepTrace = (dt)=>{
			if(!trace.on || !traceView){
				return;
			}
			if(trace.holdPid !== null && !sessionVisible(session)){
				trace.holdPid = null;   // 系统菜单盖上时可能收不到松手:不再连
			}
			trace.clock += dt;
			if(trace.celebrate > 0){
				trace.celebrate -= dt;
				if(trace.celebrate <= 0){
					nextFigure();
				}
			}
			if(!trace.fig){
				traceView.hide();
				return;
			}
			traceNow();
			let ray = null;
			if(trace.holdPid !== null){
				ray = rayOf(controllerOf(trace.holdPid));
				const i = ray ? traceStarAt(ray) : -1;
				if(i >= 0){ traceTouch(i); }
			}
			trace.hover = null;
			if(!trace.fig){
				return;
			}
			traceView.show(trace.fig, trace.pos, trace.posVer, {
				drawn: trace.t.drawn,
				current: trace.t.current,
				next: trace.t.next(),
				hover: trace.hover,
				celebrate: trace.celebrate > 0 ? Math.min(1, trace.celebrate / 2.6) : 0,
				hideBelow: hideBelow(),
				t: trace.clock,
			});
			const cur = trace.t.current;
			const from = trace.holdPid !== null && cur !== null ? trace.pos[cur] : null;
			const dir = from && ray ? skyPointDir(ray, TRACE_R) : null;
			traceView.band(from, dir ? vscale(dir, TRACE_R) : null);
		};
		// 拇指微手势(见 microGestures.js):左右划 = 转一步、前后划 = 放大 / 缩小、点一下 = 播放 / 暂停、点两下 = 开合面板
		const micro = createMicroGestures();
		// 测试探针(见 xrProbe.js):只有离屏模拟头显放了探针对象才挂
		// 面板 / 信息卡上一颗按钮的中心在参考空间的位置(给手去瞄):w × h = 画布上有内容那一截的像素,size = 板的米数
		const buttonAt = (lay, id, mesh, w, h, size)=>{
			const b = lay && mesh && mesh.isEnabled() ? lay.buttons.find((x)=>x.id === id) : null;
			if(!b){ return null; }
			const at = new B.Vector3(((b.x + b.w / 2) / w - 0.5) * size.width, (0.5 - (b.y + b.h / 2) / h) * size.height, 0);
			const v = toLocal(B.Vector3.TransformCoordinates(at, mesh.computeWorldMatrix(true)));
			return { x: v.x, y: v.y, z: -v.z };
		};
		extras.push({ dispose: attachProbe(xrProbe(), {
			engine: 'babylon',
			adapter,
			sounds,
			// 参考空间是右手系,人本地(ui 下、米)是左手系:z 取反
			toWorldRay: (d)=>({ origin: toWorld(headV()), direction: norm(qrot(rs.q, v3(d.x, d.y, -d.z))) }),
			toRefPos: (w)=>{
				const v = toLocal(v3(w.x, w.y, w.z));
				return { x: v.x, y: v.y, z: -v.z };
			},
			head: ()=>{ const h = headV(); return { x: h.x, y: h.y, z: -h.z }; },
			read: ()=>{
				const f = skyApi ? skyApi.frame() : null;
				return {
					view: rs.view, q: { ...rs.q }, lens: rs.lens, S: rs.S,
					held: held.key, selected: ins && ins.selected ? ins.selected.key : null, locked: !!(ins && ins.locked), hover: ins && ins.hover ? ins.hover.key : null,
					clock: clockDrag ? { kind: clockDrag.kind, grabbed: clockDrag.grabbed, live: clockDrag.live, amount: clockDrag.amount } : null,
					jd: f ? f.jd : null,
					banner: banner && bannerLeft > 0 ? banner : '', hintPage, hint: hint(), hands, panel: !!ctl.open,
					trace: { on: trace.on, fig: trace.fig ? trace.fig.name : null, done: trace.done.size, celebrate: trace.celebrate },
					zoom: gestures ? gestures.active : false,
				};
			},
			extra: {
				setTrace: (on)=>setTrace(on),   // 同面板「显示」页「描二十八宿」
				tag: ()=>(ins ? ins.tag : null),   // 指着的那一个的名牌
				meteors: ()=>(guide && guide.meteorState ? guide.meteorState() : null),
				skyPath: ()=>(guide && guide.pathState ? guide.pathState() : null),   // 画着的行星的路
				closeCard: ()=>{ if(ins){ ins.close(); } },   // 同信息卡右上角的 ×
				card: ()=>cardProbe(ins),
				orrery: ()=>(orrery ? orrery.check() : null),
				gloves: ()=>(gloves ? gloves.check() : null),
				lensAim: ()=>lensAim.key,
				handlePoint: ()=>(handleMesh && handleMesh.isEnabled() ? { x: handleMesh.position.x, y: handleMesh.position.y, z: -handleMesh.position.z } : null),
				// 面板此刻的页、按钮与说明;一颗按钮在参考空间的位置(给手去瞄)
				panel: ()=>(ctl.open && ctl.layout ? {
					buttons: ctl.layout.buttons.map((b)=>({ id: b.id, label: b.label, sub: b.sub || '', active: !!b.active, dim: !!b.dim })),
					notes: ctl.layout.labels.filter((l)=>l.note).map((l)=>l.text), height: ctl.layout.height,
				} : null),
				panelPoint: (id)=>(ctl.open ? buttonAt(ctl.layout, id, panelMesh, PANEL_W, PANEL_H * bodyRatio, PANEL_M) : null),
				cardPoint: (id)=>(ins ? buttonAt(ins.layout, id, holo.card, CARD_W, CARD_H * holo.cardRatio, CARD_M) : null),
				targetOf: (key)=>(ins && ins.selected && ins.selected.key === key ? ins.selected : (guide && /^b:/.test(key) ? guide.target(`body:${key.slice(2)}`) : null)),
				face: ()=>(rs.face ? rs.face.id : null),   // 正替人转过去的那一个
				// 手上显示着的:复制来的那颗球(名字、材质)/ 小球(颜色)
				heldShape: ()=>scene.meshes.filter((m)=>m.isEnabled() && /^quest-xr-(held|orb)-/.test(m.name) && !/glow/.test(m.name)).map((m)=>({
					name: m.name,
					material: m.material ? m.material.name : null,
					color: m.material && m.material.emissiveColor ? [m.material.emissiveColor.r, m.material.emissiveColor.g, m.material.emissiveColor.b].map((x)=>+x.toFixed(2)) : null,
					radius: +(m.getBoundingInfo().boundingSphere.radiusWorld).toFixed(3),
				})),
				// 正在描的这一宿:各星的方向(参考空间)、连线、下一颗该连哪颗
				traceInfo: ()=>{
					traceNow();
					if(!trace.fig || !trace.t){
						return null;
					}
					return {
						name: trace.fig.name, lines: trace.fig.lines, drawn: [...trace.t.drawn], current: trace.t.current, next: trace.t.next(),
						dirs: trace.pos.map((p)=>{
							if(!p){
								return null;
							}
							const v = sub(toLocal(v3(p.x, p.y, p.z)), headV());
							const l = Math.hypot(v.x, v.y, v.z) || 1;
							return { x: v.x / l, y: v.y / l, z: -v.z / l, alt: p.alt };
						}),
					};
				},
			},
		}) });
		const LENS_STEP = 1.6;     // 前划一下放大镜放大这么多倍(从关着划一下 = 1.6 倍)
		const OUT_STEP = 1.25;     // 从外面看:前划一下天球放大这么多
		let lastPlaySpeed = 0;     // 上次在播的倍速:点一下停,再点一下按它接着播
		const doMicro = (events)=>{
			if(!events.length){
				return;
			}
			const n = countMicro(events);
			const turns = n.right - n.left;
			if(turns){
				if(ins){ ins.unlock(); }
				// 往右划 = 人往右转一步(与摇杆往右推同向;Babylon 左手系,转的方向反过来);从外面看 = 球往右转
				turnContent(qyaw((rs.view === VIEW_GROUND ? -1 : 1) * turns * SNAP));
				sounds.play('snap');
			}
			const zooms = n.forward - n.backward;
			if(zooms && !flyBy(zooms * FLY_LY)){
				if(rs.view === VIEW_GROUND){
					const next = rs.lens * Math.pow(LENS_STEP, zooms);
					rs.lens = Math.min(LENS_MAX, next < 1.04 ? 1 : next);
				}else{
					sizeOutside(Math.pow(OUT_STEP, zooms));
				}
				sounds.play(zooms > 0 ? 'zoomIn' : 'zoomOut');
			}
			if(n.tap % 2 === 1){
				let pt = null;
				try{
					pt = app && typeof app.getState === 'function' && typeof app.act === 'function' ? playToggle((app.getState() || {}).play, lastPlaySpeed) : null;
				}catch(e){
					pt = null;
				}
				if(pt){
					if(pt.from){ lastPlaySpeed = pt.from; }
					app.act(pt.id);
					ctl.refresh();
					sounds.play(pt.speed ? 'play' : 'pause');
				}else{
					setView(rs.view === VIEW_GROUND ? VIEW_OUTSIDE : VIEW_GROUND);
					sounds.play('toggle');
				}
			}
			if(n.double % 2 === 1){
				ctl.toggle();
				syncPanel();
				sounds.play('toggle');
			}
		};
		const presses = xrPressTracker(scene);
		if(scene.onPrePointerObservable && B && B.PointerEventTypes){
			const T = B.PointerEventTypes;
			pointerObs = scene.onPrePointerObservable.add((pi)=>{
				const info = pi.originalPickingInfo || pi.pickInfo;
				const hit = hitOf(info);
				const pid = pi.event ? pi.event.pointerId : 0;
				const isXr = !!(pi.event && pi.event.pointerType === 'xr');
				if(isXr && pi.type === T.POINTERDOWN){
					presses.down(pid, info);
				}
				// 面板截下的抬起不用对齐(根本不交给 Babylon 判点中)
				if(isXr && pi.type === T.POINTERUP && !presses.up(pid, !(captured.has(pid) || hit))){
					captured.delete(pid);
					skyDowns.delete(pid);
					pi.skipOnPointerObservable = true;
					return;
				}
				if(pi.type === T.POINTERMOVE){
					if(hit){ hovers.set(pid, hit); }else{ hovers.delete(pid); }
					let best = null;
					let bestId = null;
					let card = null;
					hovers.forEach((h, id)=>{
						if(h.target === 'card'){
							if(!card){ card = h; }
							return;
						}
						if(!best || (!onButton(best) && onButton(h))){ best = h; bestId = id; }
					});
					const was = ctl.hover;
					ctl.hoverAt(best ? best.target : null, best ? best.uv : null);
					if(ctl.hover && ctl.hover !== was){
						pulse(sourceOf(bestId), 0.12, 10);   // 移到新按钮上:轻轻一下(震指着它的那只手,不是这次报移动的那只)
					}
					cardAimed = !!card;
					if(ins && ins.cardHoverAt(card ? cardUv(card.uv) : null) && ins.cardHover){
						pulse(sourceOf(pid), 0.1, 8);
					}
					if(hit || isXr){ pi.skipOnPointerObservable = true; }
					return;
				}
				if(pi.type === T.POINTERDOWN){
					if(isXr){ activePid = pid; }
					if(!hit){
						if(isXr && ins){
							// 天空里按下:记下这一刻指着谁(角度拾取),松手时再点
							const dc = controllerOf(pid);
							const ray = rayOf(dc);
							const src = dc ? dc.inputSource : null;
							const late = staleDown(src);   // 晚到的按下:只照常记点选,不开始别的动作
							if(!late && traceDown(pid, src, ray)){   // 描二十八宿:按在这一宿的星上
								pi.skipOnPointerObservable = true;
								return;
							}
							// 放大镜开着:手不点星 —— 这一捏对的是镜心选中的那颗(往怀里拉照样摘),松手不当点选
							const inLens = lensOn();
							const obj = inLens ? lensAim.target : (dc ? aimOf(ray, dc.uniqueId, !!(src && src.hand), true) : aimOf(ray));
							const down = { obj, ray, lens: inLens };
							skyDowns.set(pid, down);
							if(ray){ lastAimOrigin = ray.origin; holo.sideKey = null; }   // 卡片按扣扳机的这只手重新判边
							// 指着星:往怀里一拉就摘下来;指着太阳 / 月亮:沿天空拖就改时间;这只手拿着星:这一捏是把它放回去
							clockUsed.delete(pid);
							if(src && !late && pluck.holding(src)){
								pluck.begin(src, null);
								down.returned = true;
							}else{
								if(src){
									pluck.begin(src, late ? null : obj);   // 晚到的也清掉上一捏「摘过」的记号
								}
								if(src && !late && !inLens){
									armClock(pid, src, obj, ray);
								}
							}
							pi.skipOnPointerObservable = true;
						}
						return;
					}
					captured.add(pid);
					if(hit.target === 'card'){
						const sel = ins ? ins.selected : null;
						const id = ins ? ins.cardClick(cardUv(hit.uv)) : null;
						if(id){ pulse(sourceOf(pid), 0.45, 28); }
						if(id === 'card:return' && sel){ pluck.release(sel.key); }   // 「放回天上」
					}else if(ctl.click(hit.target, hit.uv)){
						pulse(sourceOf(pid), 0.45, 28);   // 点中:明显一点的震动
					}
					syncPanel();
					pi.skipOnPointerObservable = true;
					return;
				}
				if(pi.type === T.POINTERUP && trace.holdPid === pid){
					trace.holdPid = null;   // 描星宿的那一捏松开了
				}
				if(pi.type === T.POINTERUP && isXr && skyDowns.has(pid)){
					const d = skyDowns.get(pid);
					skyDowns.delete(pid);
					pi.skipOnPointerObservable = true;
					if(clockDrag && clockDrag.pid === pid){
						// 拖过太阳 / 月亮:落定新时刻;手 / 手柄是跟丢了才补发的这次抬起:作废;没拖动就照常点选
						const gone = !(session.inputSources && [...session.inputSources].includes(clockDrag.src));
						endClock(!gone);
					}
					if(clockUsed.delete(pid) || d.returned || d.lens){
						return;   // 拖过太阳 / 放回星的那一捏 / 放大镜开着(手不点星)
					}
					const usrc = sourceOf(pid);
					if((gestures && gestures.suppressed(usrc)) || pluck.suppressed(usrc)){   // 这一捏挪远了 / 在缩放 / 摘了星,不是点星
						return;
					}
					const did = ins.trigger(d.obj, d.ray);
					if(did === 'select' || did === 'same' || did === 'close'){ pulse(sourceOf(pid), 0.3, 20); }
					if(did === 'lock' || did === 'unlock'){ pulse(sourceOf(pid), 0.6, 40); }
					if(did === 'select'){ sounds.play('select'); }
					if(did === 'lock' || did === 'unlock'){ sounds.play('toggle'); }
					return;
				}
				// 截下抬起,Babylon 就不再为它生成轻点 / 双击(那两样也一并截,保险);
				// 手柄在天空里的轻点 / 拾取一律截下:点星由上面的查看状态机接管,不再走天文馆自己的点选(免得一次点两处选)
				if(pi.type === T.POINTERUP || pi.type === T.POINTERTAP || pi.type === T.POINTERDOUBLETAP || pi.type === T.POINTERPICK){
					if(captured.has(pid) || hit || (isXr && ins)){
						pi.skipOnPointerObservable = true;
					}
					if(pi.type === T.POINTERUP){
						captured.delete(pid);
					}
				}
			});
		}

		// 走掉的手(放下手柄 / 手移出视野)不再报移动:它的悬停按「还在不在」剔除,剩下的手照旧
		const pruneHovers = ()=>{
			const sel = xr.pointerSelection;
			if(!hovers.size || !sel || typeof sel.getXRControllerByPointerId !== 'function'){
				return;
			}
			let gone = false;
			hovers.forEach((h, id)=>{
				let c = null;
				try{ c = sel.getXRControllerByPointerId(id); }catch(e){ c = null; }
				if(!c){ hovers.delete(id); gone = true; }
			});
			if(gone){
				let best = null;
				let card = null;
				hovers.forEach((h)=>{
					if(h.target === 'card'){ card = card || h; return; }
					if(!best || (!onButton(best) && onButton(h))){ best = h; }
				});
				ctl.hoverAt(best ? best.target : null, best ? best.uv : null);
				cardAimed = !!card;
				if(ins){ ins.cardHoverAt(card ? card.uv : null); }
			}
		};
		let aimedBy = null;   // 这一帧指着星的那只手柄(轻震给它)
		// 定信息卡放哪边用的射线起点(世界坐标):只在扣扳机 / 按握把那一刻按做这个动作的手记下,
		// 不随每帧瞄准改写(不然选中后另一只手扫过别的星,卡片会跳到另一边)
		let lastAimOrigin = null;
		let aimOrigin = null;      // 这一帧指着星的那只手的射线起点(握把选中时用)
		// 每帧:哪只手指着哪颗星(指着板的手不算;按过扳机的那只优先)
		const aimNow = ()=>{
			if(!ins){
				return null;
			}
			const onUi = new Set();
			hovers.forEach((h, id)=>onUi.add(controllerOf(id)));
			let found = null;
			aimedBy = null;
			aimOrigin = null;
			const act = activePid !== null ? controllerOf(activePid) : null;
			((xr.input && xr.input.controllers) || []).forEach((c)=>{
				if(!c || onUi.has(c)){
					return;
				}
				const ray = rayOf(c);
				const t = aimOf(ray, c.uniqueId, !!(c.inputSource && c.inputSource.hand));
				if(t && (!found || c === act)){
					found = t;
					aimedBy = c;
					aimOrigin = ray.origin;
				}
			});
			return found;
		};

		// —— 合成层(见 compLayers):面板、把手、提示、名牌、信息卡交给头显合成器直接采样,字更清楚 ——
		// 投影层里这几块板改成挖洞:Babylon 没有「颜色 ×(1−α)、α 清零」这一档混合,
		// 在绑定材质前(混合档已按材质设好)把混合参数改掉,画完把引擎记着的混合档作废(下一块透明件会重新设)
		const engine = scene.getEngine();
		const gl = engine && engine._gl;
		let comp = null;
		const quadPlanes = [];
		const holeObs = [];
		try{
			const proj = ()=>projectionLayerOf(B, exp);
			if(gl && engine.alphaState && compLayersSupported(session) && proj() && sm.referenceSpace){
				comp = createCompLayers({ session, gl, space: sm.referenceSpace, getProjection: proj });
				[[panelMesh, ()=>bodyRatio], [handleMesh], [hintMesh], [holo.tag], [holo.card, ()=>holo.cardRatio]].forEach(([m, crop])=>{
					const md = m && m.metadata;
					if(!md || !md.canvas || !md.geo){
						return;
					}
					md.quad = comp.add(md.canvas);
					md.hole = false;
					holeObs.push([m.onBeforeBindObservable, m.onBeforeBindObservable.add(()=>{
						if(md.hole){
							engine.alphaState.setAlphaBlendFunctionParameters(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ZERO);
							engine.alphaState.alphaBlend = true;
						}
					})]);
					holeObs.push([m.onAfterRenderObservable, m.onAfterRenderObservable.add(()=>{
						if(md.hole){ engine.setAlphaMode(B.Constants.ALPHA_DISABLE, true); }
					})]);
					quadPlanes.push({ mesh: m, crop });
				});
			}
		}catch(e){
			comp = null;   // 建不起来:照旧画
		}
		const rigInv = B && B.Matrix ? new B.Matrix() : null;
		const syncComp = (xrFrame)=>{
			if(!comp){
				return;
			}
			const live = comp.ok && xrFrame && rigInv;
			if(live){
				comp.setSpace(sm.referenceSpace);   // Babylon 挪人时换成偏移参考空间:图层跟着按新空间重建
				let inv = null;
				if(exp.camera && exp.camera.parent){
					exp.camera.parent.computeWorldMatrix(true).invertToRef(rigInv);
					inv = rigInv.m;
				}
				if(ui){ ui.computeWorldMatrix(true); }
				const k = Number(sm.worldScalingFactor) || 1;
				quadPlanes.forEach(({ mesh, crop })=>{
					const md = mesh.metadata;
					if(!mesh.isEnabled() || !mesh.isVisible){
						md.quad.hide();
						return;
					}
					const e = babylonToRef(Array.from(mesh.computeWorldMatrix(true).m), inv ? Array.from(inv) : null, k);
					md.quad.show(quadPoseFromMatrix(e, md.geo.width, md.geo.height, crop ? crop() : 1));
				});
				comp.frame(xrFrame);
			}
			quadPlanes.forEach(({ mesh })=>{ mesh.metadata.hole = !!(live && comp.ok && mesh.metadata.quad.live); });
		};
		// 在场景开画前同步(所有 XR 帧回调之后):后接上的手柄 / 手的指针回调在我们的帧回调之后跑,
		// 它们改了名牌 / 信息卡,放在帧回调里同步会让洞与图层差一帧
		const syncObs = comp && scene.onBeforeRenderObservable
			? scene.onBeforeRenderObservable.add(()=>{ if(sm.inXRFrameLoop && sm.currentFrame){ syncComp(sm.currentFrame); } })
			: null;

		cleanup = ()=>{
			if(canListen){ session.removeEventListener('selectstart', onPinch); }
			if(clockDrag){ endClock(false); }   // 拖到一半退出:天文馆画面回到原来的时刻
			balls.clear();
			held.key = null;
			micro.reset();
			if(fx){ fx.dispose(); fx = null; }
			sounds.dispose();
			handTrack.meshes.forEach((m)=>{ if(m.parent === ui){ m.parent = null; } });
			// 合成层:只释放图层(换模块时会话管家已换上加载画面的图层)
			holeObs.forEach(([o, h])=>{ try{ o.remove(h); }catch(e){ /* 已随网格释放 */ } });
			if(syncObs){ scene.onBeforeRenderObservable.remove(syncObs); }
			if(comp){ comp.dispose(); comp = null; }
			quadPlanes.forEach(({ mesh })=>{ if(mesh.metadata){ mesh.metadata.quad = null; mesh.metadata.hole = false; } });
			setLensRendering(false);
			if(ins){ ins.dispose(); }
			if(exp.camera && exp.camera.parent === rig){ exp.camera.parent = null; }
			if(Number(sm.worldScalingFactor) !== 1){ sm.worldScalingFactor = 1; }
			if(exp.camera){ exp.camera.minZ = NEAR_M; }
			if(rs.view !== VIEW_GROUND && typeof sceneMode === 'function'){ try{ sceneMode('ground'); }catch(e){ /* 已卸载 */ } }
		};

		let aWas = false;
		let bWas = false;
		let gripWas = false;
		let snapArmed = true;
		let frames = 0;
		let lastT = null;
		return exp.sessionManager.onXRFrameObservable.add((xrFrame)=>{
			frames += 1;
			if(frames === STEADY_FRAMES){ roomSteady(); }
			if(winFrames){ winFrames.tick(performance.now()); }
			quality.frame(performance.now(), xrFrame, sm.referenceSpace);
			pruneHovers();
			if(panelBlind && headReady() && panelMesh.isEnabled()){
				panelYaw = headYaw();   // 位姿没到时读到的朝向也不作数:连朝向一起按真头位重摆
				putPanel();   // 面板是在位姿到之前按默认眼高摆的:真头位到了,重摆一次
			}
			const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
			const dt = lastT === null ? 0 : Math.min(0.1, Math.max(0, (now - lastT) / 1000));
			lastT = now;
			stepFade(dt);
			// 系统菜单盖在上面时不读手柄
			const s = sessionVisible(session) ? readSticks(session) : { x: 0, y: 0, a: false, b: false, squeeze: false, src: null };
			if(s.b && !bWas){
				ctl.toggle();
				syncPanel();
			}
			bWas = s.b;
			if(s.a && !aWas){
				setView(rs.view === VIEW_GROUND ? VIEW_OUTSIDE : VIEW_GROUND);
				pulse(s.src, 0.3, 20);
			}
			aWas = s.a;
			if(s.squeeze && !gripWas && ins){
				if(aimOrigin){ lastAimOrigin = aimOrigin; holo.sideKey = null; }
				const did = ins.grip();
				if(did === 'lock' || did === 'unlock'){ pulse(s.src, 0.6, 40); }
			}
			gripWas = !!s.squeeze;
			if(rs.view === VIEW_GROUND){
				// 分段转身:推过阈值转一步并轻震一下,回中后才能再转(锁定中转身 = 解除锁定)
				if(!snapArmed && Math.abs(s.x) < SNAP_OFF){
					snapArmed = true;
				}
				if(snapArmed && Math.abs(s.x) > SNAP_ON){
					if(ins){ ins.unlock(); }
					turnContent(qyaw(-Math.sign(s.x) * SNAP));   // 往右推 = 人往右转(天空相对人往左挪)
					snapArmed = false;
					pulse(s.src, 0.2, 14);
				}
				if(dz(s.y) && deepNow() && deepNow().open){
					const g = gazeLocal();
					if(g){ deepNow().fly(qrot(rs.q, norm(v3(g.x, g.y, g.z))), -dz(s.y) * dt * 36); }      // 走进星空时:前推 = 往前飞
				}else if(dz(s.y)){
					const before = rs.lens;
					rs.lens = Math.min(LENS_MAX, Math.max(1, rs.lens * Math.exp(-dz(s.y) * dt * 2)));
					if(before <= 1.04 && rs.lens > 1.04){ pulse(s.src, 0.15, 12); }
				}
			}else{
				if(dz(s.x)){
					if(ins){ ins.unlock(); }
					turnContent(qyaw(dz(s.x) * dt * 1.6));
				}
				if(dz(s.y)){
					sizeOutside(Math.exp(-dz(s.y) * dt * 1.2));   // 前推放大
				}
				// 人走进球里:回到地面(站在天球中心)
				if(headReady() && vlen(sub(headV(), rs.P)) < rs.outM * WALK_IN){
					setView(VIEW_GROUND);
					pulse(s.src, 0.4, 30);
				}
			}
			// 空手的动作(双手缩放)
			const g = gestures ? gestures.frame(xrFrame, sm.baseReferenceSpace || sm.referenceSpace, dt) : null;
			doMicro(micro.frame(session, now));
			if(g && g.zoom !== 1){
				if(rs.view === VIEW_GROUND){
					rs.lens = Math.min(LENS_MAX, Math.max(1, rs.lens * lensZoom(g.zoom)));
				}else{
					sizeOutside(g.zoom);
				}
			}
			if(recentered){
				recentered = false;
				handleYaw = null;
				if(rs.view === VIEW_OUTSIDE){ enterOutside(); }
				if(panelMesh.isEnabled()){
					panelYaw = headYaw();
					putPanel();
				}
			}
			updateLock(dt);
			applyRig();
			placeHandle();
			parentJoints();
			const space = sm.baseReferenceSpace || sm.referenceSpace;
			stepPluck(xrFrame, space, dt);
			stepClock();
			stepTrace(dt);
			stepBanner(dt);
			stepOrrery(dt);
			stepTour(dt);
			tellDay();
			const mood = cosmosApi();
			air.tick(dt, { night: mood && mood.night ? mood.night() : 0, ground: rs.view === VIEW_GROUND, space: mood && mood.deep ? mood.deep.amount : 0, on: sessionVisible(session) });
			if(gloves){ gloves.tick(dt); }
			if(fx){ fx.step(dt, handOf, rs.S); }
			if(hintMesh){
				const hintWas = hintLeft;
				hintLeft -= dt;
				// 捏合那页自己显示完(不是开面板收掉的),头显支持微手势的再接一页微手势;之后再接一页招牌动作(各每次沉浸一次)
				if(hintWas > 0 && hintLeft <= 0 && !ctl.open){
					if(hintPage === 0 && !microHinted && hands && microShown()){
						microHinted = true;
						hintPage = 1;
						hintLeft = HINT_SECONDS;
						hintMesh.metadata.repaint();
					}else if(hintPage < 2 && !moreHinted){
						moreHinted = true;
						hintPage = 2;
						hintLeft = HINT_SECONDS;
						hintMesh.metadata.repaint();
					}
				}
				if(bannerLeft > 0){
					bannerLeft -= dt;
					if(bannerLeft <= 0){
						banner = null;
						hintMesh.metadata.repaint();   // 说明收起:提示板换回原来那页(还在显示的话)
					}
				}
				const vis = (hintLeft > 0 || (bannerLeft > 0 && !ctl.open)) && headReady();
				if(hintMesh.isEnabled() !== vis){ hintMesh.setEnabled(vis); }
				if(vis){ put(hintMesh, handleYaw === null ? headYaw() : handleYaw, orreryMode() === 'off' ? HINT_POSE : { ...HINT_POSE, drop: 0.62 }); }
			}
			// 「调整」把手:人没看着它时点不中(射线穿过它照样落到后面的卡片 / 天空上)
			if(handleMesh){ handleMesh.isPickable = !!gazeNear(gazeLocal(), headV(), handleMesh.position); }
			ctl.tick(dt);
			if(ins){
				// 两手正在缩放:不沿途点亮名牌;放大镜开着:镜心对着的那颗当「指着」(停一会儿就选中),手不指星
				if(lensOn()){ aimedBy = null; }else if(lensAim.key !== null || lensAim.target){ lensAim.key = null; lensAim.t = 0; lensAim.target = null; }
				const t = lensOn() ? stepLensAim(dt) : (g && g.mode ? null : aimNow());
				if(ins.aim(t) && t){
					pulse(aimedBy && aimedBy.inputSource, 0.08, 8);   // 震指着它的那只手(还没按过扳机也震)
				}
				ins.tick(dt);
				updateHud();
			}
			updateLens(dt);
			// 名牌放大:每隔一阵按眼睛位置重算(换时间 / 开图层后新建的名牌、人走动后距离变了都跟上)
			if((relabel || frames % LABEL_FRAMES === 1) && headReady()){
				relabel = false;
				pruneLabelBase(labelBase);
				legibleLabels(scene.meshes, eyeWorld(), labelBase, labelDeg(labelSize));
			}
			if(ctl.open && frames % REFRESH_FRAMES === 0){
				ctl.refresh();
			}
			if(ctl.dirty.panel && ctl.open){
				if(fitPanel()){
					putPanel();   // 内容行数变了(换了模块 / 命盘数):板高跟着变,板顶留在原处
				}
				panelMesh.metadata.repaint();
				ctl.dirty.panel = false;
			}
			if(ctl.dirty.handle){
				handleMesh.metadata.repaint();
				ctl.dirty.handle = false;
			}
		});
	}
}
