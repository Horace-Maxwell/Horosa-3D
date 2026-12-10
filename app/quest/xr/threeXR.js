// 3D 星盘 / 主限法天球的沉浸模式:同一个 three.js 场景,不复制、不改桌面版组件。
// 一进去就站在球心,脚下是一片半透明的地面(地平以下的天球隔着它照样看得见、只是暗一些)。
// 两种视角(A 或 X 键切换,也可在面板「视角」里点):
//   站在球心(默认):天球放大成半径约 4 米、球心对准使用者的头;
//   捧在面前:天球缩成约 1.1 米直径,悬在当前朝向的正前方、略低于视线,看整体结构。
// 调整都在「调整」面板里:平时只在视线下方露一个小把手,扳机(或手势一捏)点它或按 B / Y 打开,面板在视线下方、不挡天空。
// 摇杆:站在球心时左右一推转 30°(分段转向,整片天空连续转动易晕),捧在面前时平滑转;上下缩放。
// 退出(面板里「退出沉浸」点两下)后场景变换与渲染状态原样还原。
import * as THREE from 'three';
import { readSticks, dz, pulse, sessionVisible } from './xrSupport';
import { watchChartScript } from '../../utils/chartDrawGuard';
import {
	PANEL_W, PANEL_H, PANEL_M, HANDLE_W, HANDLE_H, HANDLE_M, HINT_W, HINT_H, HINT_M,
	PANEL_POSE, HANDLE_POSE, HINT_POSE,
	drawPanel, drawHandle, drawHint, hintText, panelPose, yawOfForward, onPanelBody, hitPanel,
} from './xrPanel';
import { createPanelController } from './panelController';

export const VIEW_INSIDE = 'inside';
export const VIEW_ORB = 'orb';
const VIEWS = {
	[VIEW_INSIDE]: { radiusM: 4, scaleMin: 0.5, scaleMax: 2.5, label: '站在球心' },
	[VIEW_ORB]: { radiusM: 0.55, scaleMin: 0.35, scaleMax: 3.5, label: '捧在面前' },
};
const DEFAULT_HEAD = new THREE.Vector3(0, 1.5, 0);   // local-floor:原点在开场时脚下,站姿视线约 1.5 米;首帧后换成实测头位
const HEAD_MIN_Y = 0.5;          // 头位低于这个高度先不采信(还没戴好、位姿没更新);坐姿视线也在 1 米上下
const HEAD_FALLBACK_FRAMES = 90; // 等了这么多帧(约 1 秒)头位还是很低(席地而坐等):照实采信,不让球心一直悬在默认高度
const UP = new THREE.Vector3(0, 1, 0);
const FWD = new THREE.Vector3();   // 每帧取朝向用的临时向量(不在帧循环里反复新建)
const ORB_DIST = 1.25;           // 捧在面前:球心在头前 1.25 米、低于视线 0.2 米
const ORB_DROP = 0.2;
const ORB_CLEARANCE = 0.45;      // 放大后球面离脸至少留这么远(球心跟着往外推),不把人和面板吞进去
const SNAP = Math.PI / 6;        // 分段转向一步 30°
const SNAP_ON = 0.6;
const SNAP_OFF = 0.3;
const HINT_SECONDS = 12;
const REFRESH_FRAMES = 12;       // 面板内容每隔这么多帧比一次指纹(高倍速播放时不至于每几帧就重传整张贴图)
const XR_NEAR = 0.05;
const XR_FAR = 1000;

// 一块贴画布的板(画布拿不到 2D 上下文时返回 null:那就不显示这块板)
function canvasPlane(w, h, size, paint, anisotropy = 1){
	const c = document.createElement('canvas');
	c.width = w;
	c.height = h;
	let g = null;
	try{
		g = c.getContext('2d');
	}catch(e){
		g = null;
	}
	if(!g){
		return null;
	}
	const tex = new THREE.CanvasTexture(c);
	tex.colorSpace = THREE.SRGBColorSpace;
	tex.anisotropy = anisotropy;   // 板在视线下方、斜着看:各向异性过滤让斜看的字不糊
	const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size.width, size.height), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false }));
	mesh.renderOrder = 9999;
	const repaint = (...args)=>{ paint(g, ...args); tex.needsUpdate = true; };
	repaint();
	mesh.userData.repaint = repaint;
	return mesh;
}

function disposeMesh(m){
	if(!m){
		return;
	}
	if(m.geometry){ m.geometry.dispose(); }
	if(m.material){
		if(m.material.map){ m.material.map.dispose(); }
		m.material.dispose();
	}
}

// 脚下的地面:暗色半透明圆盘 + 几道淡金色同心圈(1 / 2 / 3 米),人站在圆心
function groundDisc(){
	const g = new THREE.Group();
	const disc = new THREE.Mesh(
		new THREE.CircleGeometry(3.7, 96),
		new THREE.MeshBasicMaterial({ color: 0x0f0e0c, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide }),
	);
	disc.rotation.x = -Math.PI / 2;
	g.add(disc);
	[1, 2, 3].forEach((r)=>{
		const ring = new THREE.Mesh(
			new THREE.RingGeometry(r - 0.006, r + 0.006, 128),
			new THREE.MeshBasicMaterial({ color: 0xd8ab52, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
		);
		ring.rotation.x = -Math.PI / 2;
		ring.position.y = 0.002;
		g.add(ring);
	});
	return g;
}

// 射线:没指着面板时短而淡(看星空时不在眼前划一道金线),指着面板时伸到落点、变亮
const RAY_IDLE = { length: 0.6, opacity: 0.22 };
const RAY_AIM = { opacity: 0.85 };
function rayLine(){
	const geo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
	const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xd8ab52, transparent: true, opacity: RAY_IDLE.opacity, depthTest: false }));
	line.renderOrder = 10000;   // 射线与落点圈画在面板之上(面板不做深度测试,不压过它们)
	line.scale.z = RAY_IDLE.length;
	return line;
}

// 落点光标:射线落在面板 / 把手上时,落点处一个小亮圈,一眼看出指在哪个按钮上
function reticle(){
	const m = new THREE.Mesh(
		new THREE.RingGeometry(0.0055, 0.009, 32),
		new THREE.MeshBasicMaterial({ color: 0xf0cf86, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide }),
	);
	m.renderOrder = 10001;
	m.visible = false;
	return m;
}

// 手势追踪时的手:每个关节一个小亮点(不联网、不需要灯光;放下手柄改用手时看得见自己的手)
function handDots(){
	const geo = new THREE.SphereGeometry(1, 10, 8);
	// 手伸到面板前面时关节点要画在面板之上(面板关了深度测试、排在后画)
	const mat = new THREE.MeshBasicMaterial({ color: 0xefe4d2, transparent: true, opacity: 0.7, depthTest: false });
	const added = [];
	return {
		update(hand){
			const joints = hand && hand.joints;
			if(!joints){
				return;
			}
			Object.keys(joints).forEach((name)=>{
				const j = joints[name];
				if(!j){
					return;
				}
				if(!j.userData.questDot){
					const dot = new THREE.Mesh(geo, mat);
					dot.renderOrder = 10002;
					j.add(dot);
					j.userData.questDot = dot;
					added.push(j);
				}
				const r = Number(j.jointRadius) > 0 ? j.jointRadius : 0.008;
				j.userData.questDot.scale.setScalar(Math.max(0.0035, r * 0.75));
			});
		},
		dispose(){
			added.forEach((j)=>{
				if(j.userData.questDot){
					j.remove(j.userData.questDot);
					delete j.userData.questDot;
				}
			});
			added.length = 0;
			geo.dispose();
			mat.dispose();
		},
	};
}

// 当前有没有用手(手势追踪的输入源带 hand)
export function usingHands(session){
	for(const src of (session && session.inputSources) || []){
		if(src && src.hand){
			return true;
		}
	}
	return false;
}

// 标点的名牌沿径向往外放:从球外看与点错开,站在球心看(视线与径向重合)却正压在点上,
// 两个都标同一个点的(如主限法天球的「东点」与「东 · 升 ↑」)还叠成一团。站在球心时按名牌自带的
// userData.labelSide({ side:'above'|'below', gap:字高倍数 },见 labelSprite)把它挪到点的上 / 下方。
// 只改 sprite.center(位置不动:模块每帧写位置也互不干扰);touched 记这一轮改过的,
// 换回「捧在面前」(从球外看)或退出时放回 (0.5, 0.5)
export function applyLabelSides(root, inside, touched){
	if(!inside){
		touched.forEach((o)=>{ if(o.center){ o.center.set(0.5, 0.5); } });
		touched.clear();
		return;
	}
	touched.clear();
	if(!root || typeof root.traverse !== 'function'){
		return;
	}
	root.traverse((o)=>{
		const ls = o.isSprite && o.center && o.userData ? o.userData.labelSide : null;
		if(!ls){
			return;
		}
		const gap = Math.max(0, Number(ls.gap) || 0);
		const y = ls.side === 'below' ? 1 + gap : -gap;
		if(o.center.x !== 0.5 || o.center.y !== y){
			o.center.set(0.5, y);
		}
		touched.add(o);
	});
}

// target: { renderer, scene, camera, radius, suspend?(), wake?(), alive?() }
// opts.view 开场视角(缺省站在球心);opts.panel = 应用给面板的 { getState, act, bindExit }(没有就只有视角 / 地面 / 复位 / 退出)
export async function enterThreeXR(target, { xr = navigator.xr, onEnd, view = VIEW_INSIDE, panel: app = null } = {}){
	const { renderer, scene, camera } = target;
	const radius = Number(target.radius) > 0 ? Number(target.radius) : 300;
	const alive = ()=>typeof target.alive !== 'function' || !!target.alive();
	if(!alive()){
		throw new Error('模块已关闭');
	}
	const session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'] });
	if(!alive()){
		// 等授权的时候模块已被卸掉(渲染器释放、上下文丢了):会话关掉,不往一个死渲染器上挂
		try{ await session.end(); }catch(e){ /* 已结束 */ }
		throw new Error('模块已关闭');
	}
	const saved = {
		position: scene.position.clone(),
		quaternion: scene.quaternion.clone(),
		scale: scene.scale.clone(),
		matrixAutoUpdate: scene.matrixAutoUpdate,
		xrEnabled: renderer.xr.enabled,
		autoClear: renderer.autoClear,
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
	const state = { view: VIEWS[view] ? view : VIEW_INSIDE, userScale: 1, yaw: 0, ground: true, orbHead: null, orbYaw: 0 };
	const head = DEFAULT_HEAD.clone();
	const sidedLabels = new Set();   // 站在球心时挪过位置的名牌(见 applyLabelSides)
	let headMeasured = false;
	let ending = false;
	let closing = null;
	const endSession = ()=>{
		if(!ending){
			ending = true;
			closing = Promise.resolve().then(()=>session.end()).catch(()=>{ /* 已在结束中 */ });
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

	let lastYaw = 0;
	const yawOfHead = ()=>{
		const cam = renderer.xr.getCamera && renderer.xr.getCamera();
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
	const headNow = ()=>{
		const cam = renderer.xr.getCamera && renderer.xr.getCamera();
		return cam && cam.position && cam.position.y > HEAD_MIN_Y ? cam.position : head;
	};
	// 换视角 / 复位:天球朝向对准人当前面对的方向(转过身再切视角,星盘的正面仍在面前);捧在面前的球摆到当前正前方
	const faceUser = ()=>{
		state.yaw = yawOfHead();
		state.orbYaw = state.yaw;
		const h = headNow();
		state.orbHead = new THREE.Vector3(h.x, h.y, h.z);
	};
	const setView = (v)=>{
		if(VIEWS[v] && v !== state.view){
			state.view = v;
			state.userScale = 1;
			faceUser();
		}
	};
	const resetView = ()=>{
		state.userScale = 1;
		headMeasured = false;   // 头位重测(走动过、坐下站起后,球心回到头上)
		faceUser();
	};

	// 不随天球缩放的东西(地面、面板、射线、手、提示)放在与 scene 平级的根里,渲染时叠画
	const overlay = new THREE.Scene();
	const ground = groundDisc();
	overlay.add(ground);
	const ctl = createPanelController({
		app,
		local: {
			view: ()=>[
				...Object.keys(VIEWS).map((k)=>({ id: `view:${k}`, label: VIEWS[k].label, active: state.view === k })),
				{ id: 'view:reset', label: '复位', active: false },
			],
			toggles: ()=>[{ id: 'local:ground', label: '脚下地面', on: state.ground }],
			owns: (id)=>id.startsWith('view:') || id.startsWith('local:'),
			act: (id)=>{
				if(id === 'view:reset'){
					resetView();
				}else if(id.startsWith('view:')){
					setView(id.slice(5));
				}else if(id === 'local:ground'){
					state.ground = !state.ground;
				}
			},
			exit: endSession,
		},
	});
	const aniso = renderer.capabilities && typeof renderer.capabilities.getMaxAnisotropy === 'function'
		? Math.min(8, renderer.capabilities.getMaxAnisotropy() || 1) : 1;
	const panelMesh = canvasPlane(PANEL_W, PANEL_H, PANEL_M, (g)=>{
		if(ctl.layout){
			drawPanel(g, ctl.state, ctl.layout, ctl.hover, ctl.pressed);
		}
	}, aniso);
	const handleMesh = canvasPlane(HANDLE_W, HANDLE_H, HANDLE_M, (g)=>drawHandle(g, ctl.open, ctl.hover === 'handle'), aniso);
	let hands = usingHands(session);
	const hintMesh = canvasPlane(HINT_W, HINT_H, HINT_M, (g)=>drawHint(g, hintText({ hands, sticks: true })), aniso);
	const uiOk = !!(panelMesh && handleMesh);
	if(panelMesh){ panelMesh.visible = false; overlay.add(panelMesh); }
	if(handleMesh){ overlay.add(handleMesh); }
	if(hintMesh){ overlay.add(hintMesh); }
	// 界面简繁切换:画布上的字是画那一刻定下的,切换后重画(与桌面版画字的地方同一条规矩)
	const offScript = watchChartScript(()=>{
		ctl.dirty.panel = true;
		ctl.dirty.handle = true;
		if(hintMesh){ hintMesh.userData.repaint(); }
	});

	// 手柄 / 手势射线:three 的 controller 对象随输入源位姿更新,扳机(或捏合)发 selectstart / select
	const raycaster = new THREE.Raycaster();
	const onConnected = (ev)=>{ if(ev && ev.target){ ev.target.userData.src = ev.data || null; } };
	const onDisconnected = (ev)=>{ if(ev && ev.target){ ev.target.userData.src = null; ev.target.userData.down = null; } };
	const controllers = [0, 1].map((i)=>{
		const c = renderer.xr.getController(i);
		const line = rayLine();
		c.add(line);
		overlay.add(c);
		c.userData.line = line;
		c.userData.reticle = reticle();
		overlay.add(c.userData.reticle);
		c.addEventListener('connected', onConnected);
		c.addEventListener('disconnected', onDisconnected);
		return c;
	});
	const handGroups = [0, 1].map((i)=>(renderer.xr.getHand ? renderer.xr.getHand(i) : null)).filter(Boolean);
	handGroups.forEach((h)=>overlay.add(h));
	const dots = handDots();

	const pickTargets = ()=>[
		handleMesh && handleMesh.visible ? handleMesh : null,
		panelMesh && panelMesh.visible ? panelMesh : null,
	].filter(Boolean);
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
		const h = hits.find((x)=>x.object !== panelMesh || !x.uv || onPanelBody(ctl.layout, x.uv.y));
		if(!h){
			return null;
		}
		return { target: h.object === panelMesh ? 'panel' : 'handle', uv: h.uv ? { u: h.uv.x, v: h.uv.y } : null, distance: h.distance, point: h.point || null };
	};
	// 落在按钮(或把手)上,而不只是面板的空白处
	const onButton = (hit)=>!!(hit && (hit.target === 'handle' || (ctl.layout && hit.uv && hitPanel(ctl.layout, hit.uv.u, hit.uv.v))));
	// 按下那一刻记住指着什么,松开时按它点(手势一捏、扳机一扣时射线常会往下一滑,滑到别的按钮上)
	const onSelectStart = (ev)=>{
		const c = ev && ev.target;
		if(c){
			c.userData.down = pick(c);
		}
	};
	const onSelect = (ev)=>{
		const c = ev && ev.target;
		if(!c){
			return;
		}
		const hit = c.userData.down || null;
		c.userData.down = null;
		if(!hit){
			return;
		}
		const wasOpen = ctl.open;
		const id = ctl.click(hit.target, hit.uv);
		if(id){
			pulse(c.userData.src, 0.45, 28);   // 点中:明显一点的震动
		}
		if(ctl.open !== wasOpen){
			forgetDowns();   // 开合变了:另一只手按下时记的命中(指着把手或旧的板)作废,不然它一松手又把板开合一次
		}
		syncPanel();   // 点把手 / 「收起」改了开合:板的显隐与摆位跟上
	};
	// 松手但没成「点选」(被系统打断、追踪丢失):按下时记的命中作废(规范里 select 先于 selectend,正常点选不受影响)
	const onSelectEnd = (ev)=>{
		if(ev && ev.target){
			ev.target.userData.down = null;
		}
	};
	const forgetDowns = ()=>controllers.forEach((c)=>{ c.userData.down = null; });
	controllers.forEach((c)=>{
		c.addEventListener('selectstart', onSelectStart);
		c.addEventListener('select', onSelect);
		c.addEventListener('selectend', onSelectEnd);
	});

	let handleYaw = 0;
	const placeHandle = (force)=>{
		if(!handleMesh){
			return;
		}
		// 把手跟着朝向慢慢转:转身超过 50° 才挪过去,平时不动、不晃
		const yaw = yawOfHead();
		let d = yaw - handleYaw;
		d = Math.atan2(Math.sin(d), Math.cos(d));
		if(force || Math.abs(d) > 0.87){
			handleYaw = yaw;
		}
		const h = headNow();
		const p = panelPose(h, handleYaw, HANDLE_POSE);
		handleMesh.position.set(p.x, p.y, p.z);
		handleMesh.lookAt(h.x, h.y, h.z);
		// 射线检测读的是世界矩阵,渲染时才会更新:挪过位置当拍就更新,免得这一帧还按旧位置命中
		if(handleMesh.updateMatrixWorld){ handleMesh.updateMatrixWorld(); }
	};
	const placePanel = ()=>{
		if(!panelMesh){
			return;
		}
		const h = headNow();
		const p = panelPose(h, yawOfHead(), PANEL_POSE);
		panelMesh.position.set(p.x, p.y, p.z);
		panelMesh.lookAt(h.x, h.y, h.z);
		if(panelMesh.updateMatrixWorld){ panelMesh.updateMatrixWorld(); }
	};
	let hintLeft = HINT_SECONDS;
	// 板的显隐跟控制器的开合走;刚打开时摆到当前朝向正前方、视线下方;打开时把手与提示藏起来(面板里有「收起」)
	function syncPanel(){
		if(panelMesh){
			if(ctl.open && !panelMesh.visible){
				placePanel();
				hintLeft = 0;
			}
			panelMesh.visible = ctl.open;
		}
		if(handleMesh){
			handleMesh.visible = !ctl.open;
		}
	}
	const setPanelOpen = (v)=>{
		ctl.setOpen(v);
		syncPanel();
	};

	const place = ()=>{
		const v = VIEWS[state.view];
		if(state.view === VIEW_INSIDE){
			scene.position.copy(head);
		}else{
			// 捧在面前:球心在切换那一刻的正前方;放大后往外推,球面离脸始终留 ORB_CLEARANCE
			const a = state.orbHead || head;
			const d = Math.max(ORB_DIST, v.radiusM * state.userScale + ORB_CLEARANCE);
			scene.position.set(a.x - Math.sin(state.orbYaw) * d, a.y - ORB_DROP, a.z - Math.cos(state.orbYaw) * d);
		}
		scene.scale.setScalar((v.radiusM / radius) * state.userScale);
		scene.quaternion.setFromAxisAngle(UP, state.yaw);
		scene.matrixAutoUpdate = true;
		// 地面在真实地板上(local-floor 的 y = 0),中心在人脚下
		ground.position.set(head.x, 0, head.z);
		ground.visible = state.ground;
	};
	// 重新居中(长按系统键):参考空间原点挪到人现在的位置,头位要重测、把手与面板跟到新的正前方
	let refSpace = null;
	let recentered = false;
	const onRecenter = ()=>{ recentered = true; };
	// 换输入方式(放下手柄用手 / 拿起手柄):提示改成对应的说法,再显示一会儿
	const onInputsChange = ()=>{
		const next = usingHands(session);
		if(next !== hands){
			hands = next;
			if(hintMesh){
				hintMesh.userData.repaint();
				if(!ctl.open){ hintLeft = HINT_SECONDS; }
			}
		}
	};
	session.addEventListener('inputsourceschange', onInputsChange);
	// 还原只做一次:会话正常结束、开场失败、开场途中被系统结束,三条路都走这里
	let ended = false;
	let threw = false;
	const restore = ()=>{
		if(ended){
			return;
		}
		ended = true;
		renderer.setAnimationLoop(null);
		renderer.xr.enabled = saved.xrEnabled;
		renderer.autoClear = saved.autoClear;
		scene.position.copy(saved.position);
		scene.quaternion.copy(saved.quaternion);
		scene.scale.copy(saved.scale);
		scene.matrixAutoUpdate = saved.matrixAutoUpdate;
		applyLabelSides(scene, false, sidedLabels);
		camera.position.copy(saved.cam.position);
		camera.quaternion.copy(saved.cam.quaternion);
		camera.fov = saved.cam.fov;
		camera.zoom = saved.cam.zoom;
		if(saved.cam.aspect !== undefined){ camera.aspect = saved.cam.aspect; }
		camera.near = saved.cam.near;
		camera.far = saved.cam.far;
		if(typeof camera.updateProjectionMatrix === 'function'){ camera.updateProjectionMatrix(); }
		if(resume){ resume(); }
		offScript();
		session.removeEventListener('inputsourceschange', onInputsChange);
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
		[panelMesh, handleMesh, hintMesh].forEach(disposeMesh);
		ground.children.forEach(disposeMesh);
		// 开场失败的:会话收完尾、画布尺寸放回后由 restoreCanvas 统一补画;模块已卸掉的不碰
		if(!threw && alive() && typeof target.wake === 'function'){
			target.wake(2);
		}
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
		throw new Error('沉浸面板画不出来');
	}
	try{
		renderer.xr.enabled = true;
		renderer.xr.setReferenceSpaceType('local-floor');
		await renderer.xr.setSession(session);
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
		throw new Error('模块已关闭');
	}
	if(ended){
		if(endedInSetup && onEnd){ onEnd(); }
		return finished;
	}
	refSpace = renderer.xr.getReferenceSpace ? renderer.xr.getReferenceSpace() : null;
	if(refSpace && refSpace.addEventListener){ refSpace.addEventListener('reset', onRecenter); }
	place();

	let last = null;   // 第一帧不动:帧时间戳与 performance.now() 未必同一起点,拿它当基准会算出负的时间步
	let aWas = false;
	let bWas = false;
	let snapArmed = true;
	let frames = 0;
	let measureFrom = 2;      // 开场头两帧 XR 相机位姿还没更新
	let alignYaw = true;      // 头位第一次测到时把天球正面转到人面前(开场与重新居中各一次)
	let poseLive = false;     // 重新居中时位姿早已在更新:新头位多低都照实采信(只有开场那几帧的低值才可能是还没更新)
	renderer.setAnimationLoop((t)=>{
		if(ended || ending){
			return;
		}
		const now = typeof t === 'number' ? t : performance.now();
		const dt = last === null ? 0 : Math.max(0, Math.min(0.1, (now - last) / 1000));
		last = now;
		if(recentered){
			recentered = false;
			headMeasured = false;
			measureFrom = frames + 1;   // 下一帧起位姿已在新参考空间里
			poseLive = true;
			alignYaw = true;            // 重新居中 = 「我现在面对的就是正前方」:天球正面再对一次
			state.orbHead = null;   // 捧在面前的球回到重新居中后的正前方
			state.orbYaw = 0;
			if(panelMesh && panelMesh.visible){ placePanel(); }
		}
		// 系统菜单盖在上面时不读手柄(键松开前的状态也清掉,回来不会误触发)
		const s = sessionVisible(session) ? readSticks(session) : { x: 0, y: 0, a: false, b: false, src: null };
		if(s.b && !bWas){
			forgetDowns();   // 扣着扳机指着把手时按 B:松手不再按把手再开合一次
			setPanelOpen(!ctl.open);
		}
		bWas = s.b;
		if(s.a && !aWas){
			setView(state.view === VIEW_INSIDE ? VIEW_ORB : VIEW_INSIDE);
			ctl.refresh();
		}
		aWas = s.a;
		const v = VIEWS[state.view];
		if(state.view === VIEW_INSIDE){
			// 分段转向:推过阈值转一步并轻震一下,回中后才能再转
			if(!snapArmed && Math.abs(s.x) < SNAP_OFF){
				snapArmed = true;
			}
			if(snapArmed && Math.abs(s.x) > SNAP_ON){
				state.yaw += Math.sign(s.x) * SNAP;   // 往右推 = 人往右转一步(天球相对人往左挪),与头显上通行的分段转向同向
				snapArmed = false;
				pulse(s.src, 0.2, 14);
			}
		}else{
			state.yaw -= dz(s.x) * dt * 1.6;
		}
		state.userScale = Math.min(v.scaleMax, Math.max(v.scaleMin, state.userScale * (1 - dz(s.y) * dt * 1.2)));
		// 头位:开场头两帧 XR 相机位姿还没更新,之后取一次实测值(坐着用也能正好在球心),只取一次,免得球跟着头晃
		if(!headMeasured && frames >= measureFrom && renderer.xr.getCamera){
			const cam = renderer.xr.getCamera();
			const y = cam && cam.position ? cam.position.y : 0;
			if(y > HEAD_MIN_Y || (y > 0.05 && (poseLive || frames - measureFrom >= HEAD_FALLBACK_FRAMES))){
				head.set(cam.position.x, cam.position.y, cam.position.z);
				headMeasured = true;
				placeHandle(true);
				if(panelMesh && panelMesh.visible){
					placePanel();   // 重新居中后面板当帧按旧头位摆过一次,测到新头位再按它摆正
				}
				if(!state.orbHead){
					state.orbHead = head.clone();
					state.orbYaw = yawOfHead();
				}
				if(alignYaw){
					alignYaw = false;
					state.yaw = yawOfHead();   // 天球正面对着人(测到得晚也照样对上)
				}
			}
		}
		frames += 1;
		place();
		applyLabelSides(scene, state.view === VIEW_INSIDE, sidedLabels);
		handGroups.forEach((h)=>dots.update(h));
		placeHandle(false);   // 先定把手朝向,提示跟着它摆(同一帧里两者朝向一致)
		// 提示:开场几秒、在把手上方,之后收起
		if(hintMesh){
			hintLeft -= dt;
			hintMesh.visible = hintLeft > 0;
			if(hintMesh.visible){
				const h = headNow();
				const p = panelPose(h, handleYaw, HINT_POSE);
				hintMesh.position.set(p.x, p.y, p.z);
				hintMesh.lookAt(h.x, h.y, h.z);
			}
		}
		// 射线:落到板上就截短到落点、变亮并在落点亮一个小圈;两只手都指着板时,指在按钮上的那只说了算
		let hover = null;
		let hoverBy = null;
		controllers.forEach((c)=>{
			const hit = pick(c);
			const line = c.userData.line;
			if(line){
				line.scale.z = hit ? Math.max(0.05, hit.distance) : RAY_IDLE.length;
				line.material.opacity = hit ? RAY_AIM.opacity : RAY_IDLE.opacity;
			}
			const r = c.userData.reticle;
			if(r){
				r.visible = !!(hit && hit.point);
				if(r.visible){
					const h = headNow();
					r.position.copy(hit.point);
					r.lookAt(h.x, h.y, h.z);
				}
			}
			if(hit && (!hover || (!onButton(hover) && onButton(hit)))){
				hover = hit;
				hoverBy = c;
			}
		});
		const wasHover = ctl.hover;
		ctl.hoverAt(hover ? hover.target : null, hover ? hover.uv : null);
		if(ctl.hover && ctl.hover !== wasHover && hoverBy){
			pulse(hoverBy.userData.src, 0.12, 10);   // 移到新按钮上:轻轻一下
		}
		ctl.tick(dt);
		// 面板内容跟着应用状态走(时间、命盘、显示项……):每隔几帧比一次指纹,变了才重画
		if(ctl.open && frames % REFRESH_FRAMES === 0){
			ctl.refresh();
		}
		if(ctl.dirty.panel && ctl.open){
			panelMesh.userData.repaint();
			ctl.dirty.panel = false;
		}
		if(ctl.dirty.handle){
			handleMesh.userData.repaint();
			ctl.dirty.handle = false;
		}
		renderer.autoClear = true;
		renderer.render(scene, camera);
		renderer.autoClear = false;
		renderer.render(overlay, camera);
		renderer.autoClear = saved.autoClear;
	});
	return finished;
}
