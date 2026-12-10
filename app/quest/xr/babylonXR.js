// 天文馆的沉浸模式:直接用 Babylon 自带的 WebXR 体验(babylon.js 已含,不另加载)。
// 一进去就站在地表观测者的位置(天球球心、脚下是天文馆自己的地面)。
// 调整都在「调整」面板里:平时只在视线下方露一个小把手,射线(或手势一捏)点它或按 B / Y 打开;面板在视线下方、不挡天空。
import { readSticks, pulse, sessionVisible } from './xrSupport';
import { watchChartScript } from '../../utils/chartDrawGuard';
import {
	PANEL_W, PANEL_H, PANEL_M, HANDLE_W, HANDLE_H, HANDLE_M, HINT_W, HINT_H, HINT_M,
	PANEL_POSE, HANDLE_POSE, HINT_POSE,
	drawPanel, drawHandle, drawHint, hintText, panelPose, yawOfForward, onPanelBody, hitPanel,
} from './xrPanel';
import { createPanelController } from './panelController';

const HINT_SECONDS = 12;
const LABEL_FRAMES = 30;         // 名牌放大每隔这么多帧重算一次(新建的名牌最多晚半秒放大)
const REFRESH_FRAMES = 12;       // 面板内容每隔这么多帧比一次指纹(高倍速播放时不至于每几帧就重传整张贴图)
// 渲染组:天文馆自己用满了 0–3(星名标牌在 2、选中环 / 测距弧在 3),面板放 4、射线放 5,才不会被天文馆的东西压住。
// Babylon 默认只渲染 0–3 组(RenderingManager.MAX_RENDERINGGROUPS = 4,每帧现读):沉浸期间临时放宽到 6,退出放回
const UI_GROUP = 4;              // 面板 / 把手 / 提示 / 手部关节点
const POINTER_GROUP = 5;         // 射线与落点圆点:指着面板时看得见落在哪个按钮上
const GROUPS_NEEDED = 6;
const HEAD_MIN_Y = 0.05;         // 头显位姿还没到(相机还在原点)时不摆把手
const DEFAULT_HEAD_Y = 1.5;      // 位姿还没到时先按这个眼高摆面板,到了再按真头位重摆

// 头显里不能像平面画面那样缩放视野拉近看字:天文馆里星名、二十八宿区间、网格度数这些小字
// 在头显的像素密度下只有零点几度高、糊成一团。沉浸期间按名牌自带的字形高度(labelGlyphHeight)
// 与离眼睛的距离算出视角,小于 LABEL_MIN_DEG 的放大到这么大(最多 LABEL_MAX_BOOST 倍,免得挤成一片);
// 原来的缩放记在 base 里,退出时放回。本来就够大的不动
export const LABEL_MIN_DEG = 0.6;
export const LABEL_MAX_BOOST = 2;
export function legibleLabels(meshes, eye, base){
	if(!eye){
		return 0;
	}
	let n = 0;
	(meshes || []).forEach((m)=>{
		const h = m && m.labelGlyphHeight;
		if(!(h > 0) || !m.scaling || (m.isDisposed && m.isDisposed())){
			return;
		}
		const p = typeof m.getAbsolutePosition === 'function' ? m.getAbsolutePosition() : m.position;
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
		const k = deg > 0 && deg < LABEL_MIN_DEG ? Math.min(LABEL_MAX_BOOST, LABEL_MIN_DEG / deg) : 1;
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
	const repaint = (...args)=>{ paint(g, ...args); tex.update(); };
	repaint();
	mesh.metadata = { questXR: true, repaint };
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

// 手势追踪时的手:每个关节一个不受光的小亮点(不去外网取手模型)
function enableHandJoints(B, scene, xr){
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
		fm.enableFeature(name, 'latest', {
			xrInput: xr.input,
			jointMeshes: { sourceMesh: dot, invisible: false, onHandJointMeshGenerated: (m)=>{ m.renderingGroupId = UI_GROUP; m.isPickable = false; return m; } },
			handMeshes: { disableDefaultMeshes: true },
		}, true, false);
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

export async function enterBabylonXR(scene, { onEnd, panel: app = null } = {}){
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
	try{
		xr = await scene.createDefaultXRExperienceAsync({
		disableDefaultUI: true,
		disableTeleportation: true,
		disableNearInteraction: true,
		renderingGroupId: POINTER_GROUP,   // 射线与落点圆点
		// 两只手都能点:缺省只有「当前那只手」有射线,另一只手扣扳机只是把指针换过去(这一下被吞),
		// 手势追踪(没有手柄)时 Babylon 根本不换,另一只手永远点不了
		pointerSelectionOptions: { enablePointerSelectionOnAllControllers: true },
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
	let pointerObs = null;
	let offRecenter = null;
	let offInputs = null;
	const dispose = ()=>{
		if(disposed){
			return;
		}
		disposed = true;
		if(offScript){ offScript(); }
		if(offRecenter){ offRecenter(); }
		if(offInputs){ offInputs(); }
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
		extras.forEach((o)=>{ try{ o.dispose(); }catch(e){ /* 已随场景释放 */ } });
		restoreLabels(labelBase);
		try{ xr.dispose(); }catch(e){ /* 已随场景释放 */ }
		restoreGroups();
	};
	if(B){
		const joints = enableHandJoints(B, scene, xr);
		if(joints){ extras.push(...joints); }
	}
	try{
		// 手势追踪要在建会话时请求(关了默认按钮时,上面 optionalFeatures 不会转交给会话)
		await exp.enterXRAsync('immersive-vr', 'local-floor', undefined, { optionalFeatures: ['hand-tracking'] });
	}catch(e){
		// 进不去(被拒、不支持 local-floor 等):这一套沉浸体验当场释放,免得每重试一次就多挂一套观察者
		dispose();
		throw e;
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
			exp.camera.minZ = 0.05;   // 面板离眼约 1 米,近裁剪面要够近
		}
		const session = exp.sessionManager.session;
		const ctl = createPanelController({ app, local: { exit } });
		let hands = usingHands(session);
		let panelMesh = null;
		let handleMesh = null;
		let hintMesh = null;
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
				hintMesh = canvasPlane(B, scene, 'quest-xr-hint', HINT_W, HINT_H, HINT_M, (g)=>drawHint(g, hintText({ hands, sticks: false })));
			}
			if(hintMesh){
				hintMesh.isPickable = false;
				meshes.push(hintMesh);
			}
		}
		if(!panelMesh || !handleMesh){
			throw new Error('沉浸面板画不出来');
		}
		offScript = watchChartScript(()=>{
			ctl.dirty.panel = true;
			ctl.dirty.handle = true;
			if(hintMesh){ hintMesh.metadata.repaint(); }
		});

		const cam = ()=>exp.camera;
		const headPos = ()=>{
			const c = cam();
			return c ? (c.globalPosition || c.position) : null;
		};
		const headReady = ()=>{
			const h = headPos();
			return !!(h && h.y > HEAD_MIN_Y);
		};
		let lastYaw = 0;
		const headYaw = ()=>{
			const c = cam();
			if(!c || !c.getDirection || !B){
				return lastYaw;
			}
			const f = c.getDirection(B.Axis.Z);
			if(Math.hypot(f.x, f.z) < 0.2){
				return lastYaw;   // 仰望天顶 / 俯看脚下时水平朝向不稳:沿用上一次的(天文馆里常见)
			}
			lastYaw = yawOfForward(f.x, f.z);
			return lastYaw;
		};
		// 摆到头前、板面正对眼睛(含俯仰、不含横滚);摆好就不再转,低头扫按钮时板不晃。
		// 位姿还没到(进去头一两帧就按了开面板)先按默认眼高摆,免得摆进地里;到了再重摆一次(见帧循环 panelBlind)
		const put = (mesh, yaw, pose)=>{
			const raw = headPos();
			const h = headReady() ? raw : { x: raw ? raw.x : 0, y: DEFAULT_HEAD_Y, z: raw ? raw.z : 0 };
			const p = panelPose(h, yaw, pose);
			mesh.position.set(p.x, p.y, p.z);
			if(mesh.lookAt && B.Vector3 && h){
				// Babylon 的平面正面朝 −Z:让 +Z 指向「从眼睛穿过板心再往外」的那一点,正面就对着眼睛
				mesh.lookAt(new B.Vector3(2 * p.x - h.x, 2 * p.y - h.y, 2 * p.z - h.z));
			}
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
			put(handleMesh, handleYaw, HANDLE_POSE);
			if(!ctl.open && !handleMesh.isEnabled()){
				handleMesh.setEnabled(true);
			}
		};
		let hintLeft = HINT_SECONDS;
		// 两只手各报各的移动:按指针分开记(id → 命中),合起来定悬停(指在按钮上的那只说了算),不让另一只指着天空的手把悬停抹掉
		const hovers = new Map();
		// 作废全部悬停(画面上的悬停框一起去掉):开合变了、或手柄断开 / 换成手(它不会再报「移出」)
		const dropHovers = ()=>{
			if(hovers.size){
				hovers.clear();
				ctl.hoverAt(null, null);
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
			const onInputs = ()=>{
				const next = usingHands(session);
				if(next !== hands){
					hands = next;
					if(hintMesh){
						hintMesh.metadata.repaint();
						if(!ctl.open){ hintLeft = HINT_SECONDS; }
					}
				}
			};
			session.addEventListener('inputsourceschange', onInputs);
			offInputs = ()=>session.removeEventListener('inputsourceschange', onInputs);
		}

		// 这次指针事件来自哪只手柄(取它的输入源做触觉反馈;手势没有震动器,pulse 自己跳过)
		const sourceOf = (id)=>{
			const sel = xr.pointerSelection;
			try{
				const c = sel && typeof sel.getXRControllerByPointerId === 'function' ? sel.getXRControllerByPointerId(id) : null;
				return c ? c.inputSource : null;
			}catch(e){
				return null;
			}
		};
		// 射线点选:Babylon 的 XR 指针把手柄射线(或手势)换成场景指针事件,落在板上就取贴图坐标
		const hitOf = (info)=>{
			const m = info && info.hit ? info.pickedMesh : null;
			if(!m || (m !== panelMesh && m !== handleMesh)){
				return null;
			}
			const uv = info.getTextureCoordinates ? info.getTextureCoordinates() : null;
			if(m === panelMesh && uv && !onPanelBody(ctl.layout, uv.y)){
				return null;
			}
			return { target: m === panelMesh ? 'panel' : 'handle', uv: uv ? { u: uv.x, v: uv.y } : null };
		};
		const onButton = (hit)=>!!(hit && (hit.target === 'handle' || (ctl.layout && hit.uv && hitPanel(ctl.layout, hit.uv.u, hit.uv.v))));
		// 在面板 / 把手上按下的指针:它随后的抬起、轻点、双击一律截下(面板收起后松手,也不会漏成点天空)
		const captured = new Set();
		// 两只手各按各的:每只 XR 指针按下时落在哪个网格(空天区 = null)。Babylon 判「点中」只看全局唯一的 _pickedDownMesh,
		// 且 XR 模拟的按下落在空处时不清它(鼠标路径会清)—— 两手交错按、或上次按在天体上松在别处,抬起时就会漏判 / 误判点中。
		// 抬起前把它对到这只手自己的按下网格;没有对应按下的抬起(Babylon 失去一只手时按它最后的射线补发的「保险抬起」,
		// 按下标记从不复位,点过一次之后每次失追都会补发)直接截下,不当成点了天空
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
					pi.skipOnPointerObservable = true;
					return;
				}
				if(pi.type === T.POINTERMOVE){
					if(hit){ hovers.set(pid, hit); }else{ hovers.delete(pid); }
					let best = null;
					let bestId = null;
					hovers.forEach((h, id)=>{ if(!best || (!onButton(best) && onButton(h))){ best = h; bestId = id; } });
					const was = ctl.hover;
					ctl.hoverAt(best ? best.target : null, best ? best.uv : null);
					if(ctl.hover && ctl.hover !== was){
						pulse(sourceOf(bestId), 0.12, 10);   // 移到新按钮上:轻轻一下(震指着它的那只手,不是这次报移动的那只)
					}
					if(hit){ pi.skipOnPointerObservable = true; }
					return;
				}
				if(pi.type === T.POINTERDOWN){
					if(!hit){
						return;
					}
					captured.add(pid);
					if(ctl.click(hit.target, hit.uv)){
						pulse(sourceOf(pid), 0.45, 28);   // 点中:明显一点的震动
					}
					syncPanel();
					pi.skipOnPointerObservable = true;
					return;
				}
				// 截下抬起,Babylon 就不再为它生成轻点 / 双击(那两样也一并截,保险)
				if(pi.type === T.POINTERUP || pi.type === T.POINTERTAP || pi.type === T.POINTERDOUBLETAP){
					if(captured.has(pid) || hit){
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
				hovers.forEach((h)=>{ if(!best || (!onButton(best) && onButton(h))){ best = h; } });
				ctl.hoverAt(best ? best.target : null, best ? best.uv : null);
			}
		};

		let bWas = false;
		let frames = 0;
		let lastT = null;
		return exp.sessionManager.onXRFrameObservable.add(()=>{
			frames += 1;
			pruneHovers();
			if(panelBlind && headReady() && panelMesh.isEnabled()){
				panelYaw = headYaw();   // 位姿没到时读到的朝向也不作数:连朝向一起按真头位重摆
				putPanel();   // 面板是在位姿到之前按默认眼高摆的:真头位到了,重摆一次
			}
			// 系统菜单盖在上面时不读手柄
			const s = sessionVisible(session) ? readSticks(session) : { x: 0, y: 0, a: false, b: false };
			if(s.b && !bWas){
				ctl.toggle();
				syncPanel();
			}
			bWas = s.b;
			const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
			const dt = lastT === null ? 0 : Math.min(0.1, Math.max(0, (now - lastT) / 1000));
			lastT = now;
			if(recentered){
				recentered = false;
				handleYaw = null;
				if(panelMesh.isEnabled()){
					panelYaw = headYaw();
					putPanel();
				}
			}
			placeHandle();
			if(hintMesh){
				hintLeft -= dt;
				const show = hintLeft > 0 && headReady();
				if(hintMesh.isEnabled() !== show){ hintMesh.setEnabled(show); }
				if(show){ put(hintMesh, handleYaw === null ? headYaw() : handleYaw, HINT_POSE); }
			}
			ctl.tick(dt);
			// 名牌放大:每隔一阵按眼睛位置重算(换时间 / 开图层后新建的名牌、人走动后距离变了都跟上)
			if(frames % LABEL_FRAMES === 1 && headReady()){
				pruneLabelBase(labelBase);
				legibleLabels(scene.meshes, headPos(), labelBase);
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
