// 3D 星盘 / 主限法天球的沉浸模式:同一个 three.js 场景,不复制、不改桌面版组件。
// 一进去就站在球心,脚下是一片半透明的地面(地平以下的天球隔着它照样看得见、只是暗一些)。
// 两种视角(A 或 X 键切换,也可在面板「视角」里点):
//   站在球心(默认):天球放大成半径约 4 米、球心对准使用者的头;
//   捧在面前:天球缩成约 1.1 米直径,悬在当前朝向的正前方、略低于视线,看整体结构。
// 调整都在「调整」面板里:平时只在视线下方露一个小把手,扳机(或手势一捏)点它或按 B / Y 打开,面板在视线下方、不挡天空。
// 摇杆:站在球心时左右一推转 30°(分段转向,整片天空连续转动易晕),捧在面前时平滑转;上下缩放。
// 退出(面板里「退出沉浸」点两下)后场景变换与渲染状态原样还原。
//
// 指向与查看(模块交 target.inspect() 时):射线指着星体 → 准星 + 名牌;扳机 → 旁边展开全息信息卡(全部数据);
// 同一颗连按两下扳机或按握把 → 锁定:整个天球转过来,把它摆在视野正中央并一直跟着(播放时它动,天球跟着转);再按解除。
// 放大镜(站在球心时):摇杆前推,眼前浮出一片圆形镜面,里面是放大的天空(最多 8 倍),拉回关掉。
// 走进捧在面前的球里(头进到球内):自动换成站在球心。
// 头显里看得清(模块交 target.legible 时):1 像素的细线换成按像素定宽的粗线、淡线托亮、小字放大。
import * as THREE from 'three';
import { createHandGestures, lensZoom } from './handGestures';
import { createMicroGestures, countMicro, hasMicro } from './microGestures';
import { xrProbe, attachProbe, cardProbe } from './xrProbe';
import { magnetPick } from './magnet';
import { createPluck, createBallFlight } from './pluck';
import { pickAspect } from './aspectStrum';
import { createStrings } from './strings3';
import { createSounds, readSoundPref, writeSoundPref, createFlash, createDust, drawGlow, drawRing } from './xrFx';
import { readSticks, dz, pulse, sessionVisible, pumpWindowFrames, XR_FOVEATION } from './xrSupport';
import { renderScaleFor, createQualityGovernor } from './quality';
import { isRelayedSession, replayInputSources } from './sessionKeeper';
import { createCompLayers, compLayersSupported, quadPoseFromMatrix } from './compLayers';
import { readLensSize, writeLensSize, lensFactor, lensItems, lensRtSize, LENS_RT_BASE } from './lensPref';
import { L, onLangChange } from '../questI18n';
import { createInspector } from './inspector';
import { TAG_W, TAG_H, TAG_M, CARD_W, CARD_H, CARD_M, RETICLE_PX, LENS_PX, drawTag, drawCard, drawReticle, drawLensRim, onCardBody, cardStopsToss } from './holo';
import { threeHands } from './handShape';
import { STEADY_FRAMES, canSeeRoom, roomSteady, roomVeil } from './roomView';
import { hudFrame, reticlePose, tagPose, cardPose, tagSide, cardSide } from './hudLayout';
import { v3, sub, add, dot, scale as vscale, norm, len as vlen, qmul, qnorm, qyaw, qarc, qslerp, qangle, qlevel, ease, QI } from './vecMath';
import { createLegibility } from './legible3';
import { watchChartScript } from '../../utils/chartDrawGuard';
import {
	PANEL_W, PANEL_H, PANEL_M, HANDLE_W, HANDLE_H, HANDLE_M, HINT_W, HINT_H, HINT_M,
	PANEL_POSE, HANDLE_POSE, HINT_POSE,
	drawPanel, drawHandle, drawHint, hintText, microHintText, moreHintText, panelPose, yawOfForward, onPanelBody, hitPanel, gazeNear,
} from './xrPanel';
import { createPanelController } from './panelController';
import { createFade } from './fade';

export const VIEW_INSIDE = 'inside';
export const VIEW_ORB = 'orb';
const VIEWS = {
	[VIEW_INSIDE]: { radiusM: 4, scaleMin: 0.5, scaleMax: 2.5, label: ()=>L('站在球心', 'Stand inside') },
	[VIEW_ORB]: { radiusM: 0.55, scaleMin: 0.35, scaleMax: 3.5, label: ()=>L('捧在面前', 'Globe in front') },
};
// 放大镜:眼前 0.8 米一片半径 0.17 米(「中」档;面板「视角」页可换大小)的圆镜(约 24° 视场),镜里是同一方向放大 lens 倍的天空
const LENS_DIST = 0.8;
const LENS_R = 0.17;
const LENS_DWELL_S = 0.35;   // 放大镜开着:镜心对着一颗星停这么久就选中它
const lensFov = (factor)=>2 * Math.atan(LENS_R * factor / LENS_DIST) * 180 / Math.PI;   // 镜面视场(度):镜子越大,同一倍率下看到的天区越大
const LENS_MAX = 8;
const LENS_RT = LENS_RT_BASE;   // 中档;别的档位见 lensRtSize
const LOCK_TAU = 0.2;        // 锁定时天球转过来的快慢(秒,指数趋近)
const UNLOCK_TAU = 0.35;     // 解锁后回正
const WALK_IN = 0.75;        // 头进到球半径的这个比例以内:换成站在球心
const BLEND_SECONDS = 0.9;   // 走进球里时,球从捧着的大小胀到四周的过渡
const LEGIBLE_FRAMES = 20;   // 粗线 / 名牌放大多久对一次账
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
	// 重画:投影层里那份贴图要重传;交给合成层的(见 compLayers)也标一下,下一帧重传图层贴图
	const repaint = (...args)=>{ paint(g, ...args); tex.needsUpdate = true; if(mesh.userData.quad){ mesh.userData.quad.mark(); } };
	repaint();
	mesh.userData.repaint = repaint;
	return mesh;
}

// 挖洞的画法(见 compLayers):板交给合成层显示时,投影层里这块板的位置按板贴图的 α 挖空 ——
// 颜色 ×(1−α)、α 清零,合成器叠图层时透出下面的板;颜色本身不写(源因子为 0)
function holeMaterial(map){
	return new THREE.MeshBasicMaterial({
		map,
		transparent: true,
		depthTest: false,
		depthWrite: false,
		blending: THREE.CustomBlending,
		blendEquation: THREE.AddEquation,
		blendSrc: THREE.ZeroFactor,
		blendDst: THREE.OneMinusSrcAlphaFactor,
		blendSrcAlpha: THREE.ZeroFactor,
		blendDstAlpha: THREE.ZeroFactor,
	});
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

// 手势追踪时的手:每个关节一个小亮点(不联网、不需要灯光;放下手柄改用手时看得见自己的手)。
// 一只手 25 个点合成一次绘制(每点一个网格的话两手两眼每帧一百次,占 3D 星盘绘制的四成)。
const HAND_JOINTS = 25;
export function handDots(){
	const geo = new THREE.SphereGeometry(1, 10, 8);
	// 手伸到面板前面时关节点要画在面板之上(面板关了深度测试、排在后画)
	const mat = new THREE.MeshBasicMaterial({ color: 0xefe4d2, transparent: true, opacity: 0.7, depthTest: false });
	const made = new Map();   // 手 → 这只手的点
	let m = null;
	let k = null;
	return {
		update(hand){
			const joints = hand && hand.joints;
			if(!joints){
				return;
			}
			let dots = made.get(hand);
			if(!dots){
				dots = new THREE.InstancedMesh(geo, mat, HAND_JOINTS);
				dots.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
				dots.renderOrder = 10002;
				dots.frustumCulled = false;   // 点随手走,包围球按第一帧算会误剔
				hand.add(dots);
				made.set(hand, dots);
				m = m || new THREE.Matrix4();
				k = k || new THREE.Vector3();
			}
			let n = 0;
			for(const name in joints){
				const j = joints[name];
				if(!j || !j.visible || n >= HAND_JOINTS){
					continue;   // 这一帧没追到的关节不画
				}
				const r = Number(j.jointRadius) > 0 ? j.jointRadius : 0.008;
				dots.setMatrixAt(n, m.copy(j.matrix).scale(k.setScalar(Math.max(0.0035, r * 0.75))));
				n += 1;
			}
			dots.count = n;
			dots.instanceMatrix.needsUpdate = true;
		},
		dispose(){
			made.forEach((dots, hand)=>{
				hand.remove(dots);
				dots.dispose();
			});
			made.clear();
			geo.dispose();
			mat.dispose();
		},
	};
}

// 小方贴图(闪光环 / 星尘光点),画一次不再改
function paintedTexture(size, paint){
	try{
		const c = document.createElement('canvas');
		c.width = size;
		c.height = size;
		const g = c.getContext('2d');
		if(!g){
			return null;
		}
		paint(g, size);
		return new THREE.CanvasTexture(c);
	}catch(e){
		return null;
	}
}

const FX_GOLD = { r: 1, g: 0.82, b: 0.5 };
const TIP = 'index-finger-tip';
const THUMB = 'thumb-tip';

// 手势的声光反馈里要画的(见 xrFx.js):捏合闪光、指尖星尘。哪样建不出来就没有那样,不影响别的
function handFx(overlay){
	const made = [];
	const tmp = new THREE.Vector3();
	const tmp2 = new THREE.Vector3();
	const jointPos = (hand, name, out)=>{
		const j = hand && hand.joints && hand.joints[name];
		if(!j || j.visible === false || typeof j.getWorldPosition !== 'function'){
			return null;
		}
		return j.getWorldPosition(out);
	};
	// —— 捏合闪光:每只手一枚,捏下去在拇指与食指尖中间亮一下 ——
	let ringTex = null;
	const flashes = [0, 1].map(()=>{
		if(!ringTex){ ringTex = paintedTexture(128, drawRing); }
		if(!ringTex || !THREE.AdditiveBlending){
			return null;
		}
		const m = new THREE.Mesh(new THREE.PlaneGeometry(0.028, 0.028), new THREE.MeshBasicMaterial({
			map: ringTex, color: 0xffd58a, transparent: true, opacity: 0, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
		}));
		m.renderOrder = 10003;
		m.visible = false;
		m.frustumCulled = false;
		overlay.add(m);
		made.push(m);
		return { mesh: m, anim: createFlash() };
	});
	// —— 指尖星尘:每只手一个点云 ——
	const glowTex = THREE.Points && THREE.BufferAttribute ? paintedTexture(64, drawGlow) : null;
	const dusts = [0, 1].map(()=>{
		if(!glowTex){
			return null;
		}
		const pool = createDust();
		const geo = new THREE.BufferGeometry();
		const posAttr = new THREE.BufferAttribute(pool.pos, 3);
		const colArr = new Float32Array(pool.cap * 3);
		const colAttr = new THREE.BufferAttribute(colArr, 3);
		geo.setAttribute('position', posAttr);
		geo.setAttribute('color', colAttr);
		const pts = new THREE.Points(geo, new THREE.PointsMaterial({
			size: 0.007, map: glowTex, vertexColors: true, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
		}));
		pts.renderOrder = 10003;
		pts.frustumCulled = false;
		pts.visible = false;
		overlay.add(pts);
		made.push(pts);
		return { pool, pts, posAttr, colAttr, colArr };
	});
	const orbs = {};
	return {
		// 第 i 只手捏下去
		flash(i, hand){
			const f = flashes[i];
			const a = jointPos(hand, TIP, tmp);
			const b = a ? jointPos(hand, THUMB, tmp2) : null;
			if(!f || !a){
				return;
			}
			if(b){ a.add(b).multiplyScalar(0.5); }
			f.mesh.position.copy(a);
			f.anim.start();
		},
		// 每帧:hands = 两只手的 three 手部对象;head = 头位
		step(dt, hands, head){
			flashes.forEach((f)=>{
				if(!f){
					return;
				}
				const s = f.anim.step(dt);
				f.mesh.visible = s.on;
				if(s.on){
					f.mesh.scale.setScalar(s.scale);
					f.mesh.material.opacity = s.alpha;
					f.mesh.lookAt(head.x, head.y, head.z);
				}
			});
			dusts.forEach((d, i)=>{
				if(!d){
					return;
				}
				const tip = jointPos(hands[i], TIP, tmp);
				const alive = d.pool.step(dt, tip ? { x: tip.x, y: tip.y, z: tip.z } : null);
				d.pts.visible = alive;
				if(alive){
					for(let k = 0; k < d.pool.cap; k += 1){
						const l = d.pool.life[k];
						d.colArr[k * 3] = FX_GOLD.r * l;   // 叠加混合:颜色越暗越透明
						d.colArr[k * 3 + 1] = FX_GOLD.g * l;
						d.colArr[k * 3 + 2] = FX_GOLD.b * l;
					}
					d.posAttr.needsUpdate = true;
					d.colAttr.needsUpdate = true;
				}
			});
		},
		// 拇指尖与食指尖的中点(世界坐标);没追踪到返回 null
		pinchPoint(hand){
			const a = jointPos(hand, TIP, tmp);
			if(!a){
				return null;
			}
			const b = jointPos(hand, THUMB, tmp2);
			if(b){ a.add(b).multiplyScalar(0.5); }
			return { x: a.x, y: a.y, z: a.z };
		},
		// 摘下来的星的小球(第 i 只手):pos = 世界坐标(null = 收起)
		orb(i, pos, alpha = 1){
			let o = orbs[i];
			if(o === undefined && !pos){
				return;   // 还没建过、也不用显示:等真要显示时再建
			}
			if(o === undefined){
				o = null;
				if(THREE.SphereGeometry && THREE.Sprite && THREE.SpriteMaterial){
					try{
						const core = new THREE.Mesh(new THREE.SphereGeometry(0.013, 16, 12), new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 1, depthTest: false, depthWrite: false }));
						core.renderOrder = 10004;
						core.frustumCulled = false;
						const glow = glowTex ? new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffcc80, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending })) : null;
						if(glow){
							glow.scale.set(0.12, 0.12, 1);
							glow.renderOrder = 10003;
							glow.frustumCulled = false;
							overlay.add(glow);
							made.push(glow);
						}
						overlay.add(core);
						made.push(core);
						o = { core, glow };
					}catch(e){
						o = null;   // 没有小球:摘星照样打开信息卡
					}
				}
				orbs[i] = o;
			}
			if(!o){
				return;
			}
			const on = !!pos && alpha > 0.01;
			o.core.visible = on;
			if(o.glow){ o.glow.visible = on; }
			if(on){
				o.core.position.set(pos.x, pos.y, pos.z);
				o.core.material.opacity = alpha;
				if(o.glow){
					o.glow.position.set(pos.x, pos.y, pos.z);
					o.glow.material.opacity = 0.85 * alpha;
				}
			}
		},
		dispose(){
			// Sprite 的几何是所有 Sprite 共用的一份(星盘的文字标签也用):不释放
			made.forEach((m)=>{ if(m.parent){ m.parent.remove(m); } if(m.geometry && !m.isSprite){ m.geometry.dispose(); } if(m.material){ m.material.dispose(); } });
			[ringTex, glowTex].forEach((t)=>{ if(t){ t.dispose(); } });
			made.length = 0;
		},
	};
}

// 摘在手上的那颗星长什么样:模块交出它在天上的那一件(3D 星盘 / 主限法天球是占星字形精灵,或行星模型),
// 复制一份放到手上 —— 几何与贴图共用,材质另复制一份(手上的不做深度测试、不改动天上那件);按字形高度缩到 HELD_SIZE 米
export const HELD_SIZE = 0.075;
export function heldFigures(overlay){
	const slots = {};
	// 字形高度:子孙里精灵(光晕除外)的世界纵向缩放;没有精灵(行星模型)按包围盒
	const measure = (root)=>{
		root.updateMatrixWorld(true);
		let best = 0;
		root.traverse((o)=>{
			if(o.isSprite && !/halo/i.test(o.name || '')){
				const e = o.matrixWorld.elements;
				best = Math.max(best, Math.hypot(e[4], e[5], e[6]));
			}
		});
		if(best > 0){
			return best;
		}
		const size = new THREE.Box3().setFromObject(root).getSize(new THREE.Vector3());
		return Math.max(size.x, size.y, size.z);
	};
	const free = (s)=>{
		if(!s){
			return;
		}
		if(s.root.parent){ s.root.parent.remove(s.root); }
		s.mats.forEach((m)=>m.dispose());   // 只放复制出来的材质;贴图、几何是天上那件的
	};
	const build = (src)=>{
		const root = src.clone(true);
		const mats = [];
		root.traverse((o)=>{
			o.frustumCulled = false;
			o.renderOrder = 10004;
			if(o.material){
				const list = Array.isArray(o.material) ? o.material : [o.material];
				const cl = list.map((m)=>{
					const c = m.clone();
					c.depthTest = false;
					c.depthWrite = false;
					c.transparent = true;
					mats.push(c);
					return c;
				});
				o.material = Array.isArray(o.material) ? cl : cl[0];
			}
		});
		root.position.set(0, 0, 0);
		root.visible = true;
		const size = measure(root);
		if(size > 0 && Number.isFinite(size)){ root.scale.multiplyScalar(HELD_SIZE / size); }
		overlay.add(root);
		return { root, mats };
	};
	return {
		// 第 i 只手上:key 这颗,figure() 交出天上那件;pos = 世界坐标(null = 收起)。返回 false = 没得复制(调用方改画小球)
		show(i, key, figure, pos){
			let s = slots[i];
			if(!pos){
				if(s){ s.root.visible = false; }
				return true;
			}
			if(!s || s.key !== key){
				free(s);
				slots[i] = null;
				let src = null;
				try{ src = figure ? figure() : null; }catch(e){ src = null; }
				if(!src || typeof src.clone !== 'function'){
					return false;
				}
				try{
					s = { key, ...build(src) };
				}catch(e){
					return false;   // 复制不了(自定义对象):画小球
				}
				slots[i] = s;
			}
			s.root.visible = true;
			s.root.position.set(pos.x, pos.y, pos.z);
			return true;
		},
		// 测试探针用:各只手上显示着的那件(字形 / 模型、字高、手上那份材质深度测试关了没有)
		info(){
			return Object.keys(slots).filter((k)=>slots[k] && slots[k].root.visible).map((k)=>{
				const s = slots[k];
				let sprite = false;
				s.root.traverse((o)=>{ if(o.isSprite){ sprite = true; } });
				return { slot: k, key: s.key, sprite, size: measure(s.root), depthTest: s.mats.some((m)=>m.depthTest) };
			});
		},
		dispose(){
			Object.keys(slots).forEach((k)=>{ free(slots[k]); delete slots[k]; });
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
	const session = await xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking', 'layers'] });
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
	// 窗口的逐帧回调由头显帧循环代为推进(播放方向的补间、名牌重画靠它;沉浸时窗口那边不跑)
	const winFrames = pumpWindowFrames();
	const state = {
		view: VIEWS[view] ? view : VIEW_INSIDE, userScale: 1, ground: true, orbHead: null, orbYaw: 0,
		q: { ...QI },       // 天球朝向(四元数):平时只有偏航;锁定时整个转过来把选中的星摆到视野中央,解锁后慢慢摆正
		lockDir: null,      // 锁定时星要待的方向(站在球心:锁定那一刻的视线方向)
		lens: 1,            // 放大镜倍数(1 = 关)
		blend: null,        // 走进球里的过渡 { pos, scale, t }
	};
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
		const y = yawOfHead();
		state.q = qyaw(y);
		state.orbYaw = y;
		const h = headNow();
		state.orbHead = new THREE.Vector3(h.x, h.y, h.z);
	};
	// 头位改成现在的位置(走动过之后再站到球心:球心回到头上)
	const remeasureHead = ()=>{
		const cam = renderer.xr.getCamera && renderer.xr.getCamera();
		if(headMeasured && cam && cam.position && cam.position.y > 0.05){
			head.set(cam.position.x, cam.position.y, cam.position.z);
		}
	};
	const setView = (v, { keepRotation = false } = {})=>{
		if(VIEWS[v] && v !== state.view){
			state.view = v;
			state.userScale = 1;
			state.lens = 1;
			state.blend = null;
			if(v === VIEW_INSIDE){ remeasureHead(); }
			if(keepRotation){
				const h = headNow();
				state.orbHead = new THREE.Vector3(h.x, h.y, h.z);
			}else{
				faceUser();
			}
			if(ins){ ins.unlock(); }
			repaintHint(true);
		}
	};
	// 走进捧在面前的球里:换成站在球心,球从现在的大小与位置胀到四周(不跳)
	const walkIn = ()=>{
		const from = { pos: v3(scene.position.x, scene.position.y, scene.position.z), scale: scene.scale.x, t: 0 };
		setView(VIEW_INSIDE, { keepRotation: true });
		state.blend = from;
		placeHandle(true);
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
	let lensSize = readLensSize();   // 放大镜大小(四档,存本机)
	// 渐暗 / 渐亮(见 fade.js):叠画层里套在头上的黑色小球,画在最上面;换模块时先渐暗再退出
	const fade = createFade();
	// 手势音效(面板「显示」页可关);进沉浸这一下先建好声音上下文
	let soundOn = readSoundPref();
	const sounds = createSounds({ enabled: ()=>soundOn });
	sounds.prime();
	let fadeMesh = null;
	if(THREE.SphereGeometry && THREE.MeshBasicMaterial && THREE.Mesh){
		fadeMesh = new THREE.Mesh(
			// 半径取大(关了深度测试、最后画,多大都盖满):开场头一帧头显位姿还没写进相机,按缺省头位摆也罩得住坐着的人
			new THREE.SphereGeometry(20, 16, 12),
			new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: fade.alpha, side: THREE.BackSide !== undefined ? THREE.BackSide : 1, depthTest: false, depthWrite: false }),
		);
		fadeMesh.renderOrder = 1e9;
		fadeMesh.frustumCulled = false;
		overlay.add(fadeMesh);
	}
	const stepFade = (dt)=>{
		const a = fade.step(dt);
		if(!fadeMesh){
			return;
		}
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
		backdrop = new THREE.Mesh(new THREE.SphereGeometry(0.6, 16, 12), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, blending: THREE.NoBlending, depthTest: false, depthWrite: false }));
		backdrop.renderOrder = -1e6;
		backdrop.frustumCulled = false;
		under = new THREE.Scene();      // 单独一层先画:模块自己的场景会缩放、转动
		under.add(backdrop);
	}
	const stepBackdrop = ()=>{
		if(!backdrop){ return; }
		const v = roomVeil(session);
		backdrop.visible = v !== 0;
		backdrop.material.opacity = v === null ? 1 : v;
		const h = headNow();
		if(h){ backdrop.position.set(h.x, h.y, h.z); }
	};
	const ctl = createPanelController({
		app,
		local: {
			view: ()=>[
				...Object.keys(VIEWS).map((k)=>({ id: `view:${k}`, label: VIEWS[k].label(), active: state.view === k })),
				{ id: 'view:reset', label: L('复位', 'Reset'), active: false },
			],
			toggles: ()=>[{ id: 'local:ground', label: L('脚下地面', 'Floor'), on: state.ground }, { id: 'local:sound', label: L('手势音效', 'Sounds'), on: soundOn }],
			session: ()=>session,
			lens: ()=>lensItems(lensSize),
			owns: (id)=>id.startsWith('view:') || id.startsWith('local:') || id.startsWith('lens:'),
			act: (id)=>{
				if(id.startsWith('lens:')){
					lensSize = id.slice(5);   // 镜面与镜框的缩放在帧循环里按档套
					writeLensSize(lensSize);
				}else if(id === 'view:reset'){
					resetView();
				}else if(id.startsWith('view:')){
					setView(id.slice(5));
				}else if(id === 'local:ground'){
					state.ground = !state.ground;
				}else if(id === 'local:sound'){
					soundOn = !soundOn;
					writeSoundPref(soundOn);
					sounds.play('toggle');
				}
			},
			// 换模块:应用传 { fade: true },先渐暗再退出(帧不走时按墙钟兜底照样退)
			exit: (opts)=>(opts && opts.fade && fadeMesh ? new Promise((res)=>fade.out(()=>{
				res(endSession());
				// 暗透了、退出也发了,2 秒后会话还在(退出没生效):渐亮回来,不把人困在黑屏里
				setTimeout(()=>{ if(!ended){ fade.reveal(); } }, 2000);
			})) : endSession()),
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
	// 提示分两页:先是捏合手势,头显支持拇指微手势的再接一页微手势(hintPage = 1)
	let hintPage = 0;
	let microHinted = false;
	let microAvail = false;
	const microShown = ()=>{ microAvail = microAvail || (session.inputSources ? [...session.inputSources].some(hasMicro) : false); return microAvail; };
	let moreHinted = false;
	const stringsOf = typeof target.strings === 'function' ? target.strings : null;   // 3D 星盘:相位线(拨响用)
	const hintNow = ()=>(hintPage === 2 ? moreHintText(stringsOf ? 'chart3d' : '') : hintPage === 1 ? microHintText('view') : hintText({ hands, micro: hands && microShown(), sticks: true, inside: state.view === VIEW_INSIDE }));
	const hintMesh = canvasPlane(HINT_W, HINT_H, HINT_M, (g)=>drawHint(g, hintNow()), aniso);
	// 提示换了说法(换输入方式 / 换视角 / 换语言)就重画;show = 再显示一会儿
	function repaintHint(show){
		if(!hintMesh){
			return;
		}
		if(show && !ctl.open){ hintPage = 0; hintLeft = HINT_SECONDS; }
		hintMesh.userData.repaint();
	}
	const uiOk = !!(panelMesh && handleMesh);
	if(panelMesh){ panelMesh.visible = false; overlay.add(panelMesh); }
	if(handleMesh){ overlay.add(handleMesh); }
	if(hintMesh){ overlay.add(hintMesh); }
	// 界面简繁切换:画布上的字是画那一刻定下的,切换后重画(与桌面版画字的地方同一条规矩)
	const offScript = watchChartScript(()=>{
		ctl.dirty.panel = true;
		ctl.dirty.handle = true;
		if(hintMesh){ hintMesh.userData.repaint(); }
		if(ins){ ins.relabel(); }
		if(lens.rim){ lens.rim.userData.repaint(); }
	});
	// 换语言:面板整板重排、把手 / 提示 / 名牌 / 信息卡按新语言重画;场景名牌由宿主当场重画(窗口逐帧回调沉浸时未必跑)
	const offLang = onLangChange(()=>{
		ctl.refresh();
		ctl.dirty.panel = true;
		ctl.dirty.handle = true;
		repaintHint(false);
		if(ins){ ins.relabel(); }
		if(lens.rim){ lens.rim.userData.repaint(); }
		if(typeof target.repaintLabels === 'function'){ try{ target.repaintLabels(); }catch(e){ /* 名牌重画失败:退出后按事件再画 */ } }
	});

	// 手柄 / 手势射线:three 的 controller 对象随输入源位姿更新,扳机(或捏合)发 selectstart / select
	const raycaster = new THREE.Raycaster();
	const onConnected = (ev)=>{ if(ev && ev.target){ ev.target.userData.src = ev.data || null; } };
	const strumBy = new Map();   // 正捏着扫弦(拨相位线)的手柄 → 上一条拨过的相位线 key
	const onDisconnected = (ev)=>{ if(ev && ev.target){ ev.target.userData.src = null; ev.target.userData.down = null; strumBy.delete(ev.target); } };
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
	const dots = threeHands(THREE) || handDots();
	const fx = handFx(overlay);
	const fxHands = [0, 1].map((i)=>(renderer.xr.getHand ? renderer.xr.getHand(i) : null));

	// —— 指向与查看:准星 / 名牌 / 信息卡 / 引线 ——
	let adapter = null;
	try{
		adapter = typeof target.inspect === 'function' ? target.inspect() : null;
	}catch(e){
		adapter = null;   // 模块给不出查看接口:沉浸照常,只是不能点星
	}
	// 摘在手上的那颗星:信息卡、准星跟着手上的小球走(key = 哪颗,world = 小球此刻的世界坐标)
	const held = { key: null, world: null };
	const ins = adapter ? createInspector({
		...adapter,
		position: (t)=>(t && held.key && t.key === held.key && held.world ? held.world : (adapter.position ? adapter.position(t) : null)),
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
	// 指向吸附(见 magnet.js):指到星附近就算,稍偏开一点也不丢
	const magnet = magnetPick((ray, w)=>(adapter ? adapter.pick(ray, w) : null));
	const holo = { tag: null, card: null, hoverRet: null, selRet: null, leader: null, cardRatio: 1, cardPose: null, selKind: null };
	if(ins){
		holo.tag = canvasPlane(TAG_W, TAG_H, TAG_M, (g)=>drawTag(g, ins.tag || {}), aniso);
		holo.card = canvasPlane(CARD_W, CARD_H, CARD_M, (g)=>{
			if(ins.layout){ drawCard(g, ins.card, ins.layout, ins.cardHover, ins.pressed); }
		}, aniso);
		holo.hoverRet = canvasPlane(RETICLE_PX, RETICLE_PX, { width: 1, height: 1 }, (g)=>drawReticle(g, 'hover'), aniso);
		holo.selRet = canvasPlane(RETICLE_PX, RETICLE_PX, { width: 1, height: 1 }, (g, kind)=>drawReticle(g, kind || 'selected'), aniso);
		const lgeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]);
		holo.leader = new THREE.Line(lgeo, new THREE.LineBasicMaterial({ color: 0x6ee6ff, transparent: true, opacity: 0.75, depthTest: false }));
		holo.leader.renderOrder = 9998;
		[holo.tag, holo.card, holo.hoverRet, holo.selRet, holo.leader].forEach((m)=>{
			if(m){ m.visible = false; overlay.add(m); }
		});
	}
	// 卡片只显示有内容的那一截:板按比例缩短、贴图只取画布上面那一截(射线落点的 v 换回画布坐标见 cardUv)
	const fitCard = ()=>{
		const r = ins && ins.layout ? Math.min(1, Math.max(0.05, ins.layout.height / CARD_H)) : 1;
		holo.cardRatio = r;
		const tex = holo.card && holo.card.material && holo.card.material.map;
		if(tex && tex.repeat && tex.offset){
			tex.repeat.set(1, r);
			tex.offset.set(0, 1 - r);
		}
	};
	const cardUv = (uv)=>(uv ? { u: uv.u, v: 1 - (1 - uv.v) * holo.cardRatio } : null);

	// —— 放大镜(站在球心时,摇杆前推):渲染到贴图、贴在眼前一片圆镜上 ——
	const lens = { rt: null, cam: null, disc: null, rim: null, dir: null, shown: 1, ok: !!(THREE.WebGLRenderTarget && typeof renderer.setRenderTarget === 'function' && typeof renderer.getRenderTarget === 'function') };
	const ensureLens = ()=>{
		if(lens.rt || !lens.ok){
			return !!lens.rt;
		}
		try{
			lens.rt = new THREE.WebGLRenderTarget(LENS_RT, LENS_RT);
			lens.cam = new THREE.PerspectiveCamera(lensFov(1), 1, XR_NEAR, XR_FAR);
			lens.disc = new THREE.Mesh(new THREE.CircleGeometry(LENS_R, 96), new THREE.MeshBasicMaterial({ map: lens.rt.texture, depthTest: false }));
			lens.disc.renderOrder = 9990;
			lens.rim = canvasPlane(LENS_PX, LENS_PX, { width: LENS_R / 0.455, height: LENS_R / 0.455 }, (g)=>drawLensRim(g, state.lens, L('放大镜', 'Magnifier')), aniso);
			if(lens.rim){ lens.rim.renderOrder = 9991; overlay.add(lens.rim); }
			overlay.add(lens.disc);
			lens.disc.visible = false;
			if(lens.rim){ lens.rim.visible = false; }
		}catch(e){
			lens.ok = false;
			return false;
		}
		return true;
	};

	// —— 头显里看得清:粗线 / 淡线托亮 / 小字放大 ——
	let legible = null;
	try{
		legible = target.legible ? createLegibility(scene, target.legible) : null;
	}catch(e){
		legible = null;
	}
	// 站在球心时藏起来的东西(球心附近的地球、轴线,站进去会糊在脸上):离开球心 / 退出时放回
	const hiddenInside = new Map();
	const applyInsideHide = (inside)=>{
		if(inside && typeof target.insideHide === 'function'){
			let list = [];
			try{ list = target.insideHide() || []; }catch(e){ list = []; }
			list.forEach((o)=>{
				if(o && !hiddenInside.has(o)){
					hiddenInside.set(o, o.visible);
					o.visible = false;
				}
			});
		}else if(!inside && hiddenInside.size){
			hiddenInside.forEach((v, o)=>{ o.visible = v; });
			hiddenInside.clear();
		}
	};

	const pickTargets = ()=>[
		handleMesh && handleMesh.visible && gazeNear(gazeDir(), headNow(), handleMesh.position) ? handleMesh : null,   // 没看着「调整」:射线从它跟前穿过也不算
		panelMesh && panelMesh.visible ? panelMesh : null,
		holo.card && holo.card.visible ? holo.card : null,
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
		const which = h.object === panelMesh ? 'panel' : (h.object === holo.card ? 'card' : 'handle');
		return { target: which, uv: h.uv ? { u: h.uv.x, v: h.uv.y } : null, distance: h.distance, point: h.point || null };
	};
	// 这只手柄的射线(世界坐标;pick 之后 raycaster 里就是它)
	const rayOf = ()=>{
		const r = raycaster.ray;
		return r && r.origin && r.direction ? { origin: v3(r.origin.x, r.origin.y, r.origin.z), direction: v3(r.direction.x, r.direction.y, r.direction.z) } : null;
	};
	// 射线没落在板上时,它指着哪颗星(模块按自己的对象拾取)
	// 定信息卡放哪边用的射线起点:只在扣扳机 / 按握把那一刻按做这个动作的手记下,不随每帧瞄准改写
	let lastAimOrigin = null;
	let aimOrigin = null;      // 这一帧指着星的那只手的射线起点(握把选中时用)
	const aimAt = (c)=>{
		if(!ins || !c || !c.matrixWorld || c.visible === false){
			return null;
		}
		const ray = rayOf();
		c.userData.ray = ray;
		if(!ray){
			return null;
		}
		try{
			return magnet(ray, controllers.indexOf(c), !!(c.userData.src && c.userData.src.hand));
		}catch(e){
			return null;
		}
	};
	// 落在按钮(或把手)上,而不只是面板的空白处
	const onButton = (hit)=>!!(hit && (hit.target === 'handle' || (ctl.layout && hit.uv && hitPanel(ctl.layout, hit.uv.u, hit.uv.v))));
	// 按下那一刻记住指着什么,松开时按它点(手势一捏、扳机一扣时射线常会往下一滑,滑到别的按钮上)
	const onSelectStart = (ev)=>{
		const c = ev && ev.target;
		if(c){
			const hit0 = pick(c);
			const hit = hit0 && hit0.target === 'card' && !(ins && onCardBody(ins.layout, cardUv(hit0.uv).v)) ? null : hit0;
			// 没落在板上:记下按下这一刻指着的星(与射线),松手时按它点。
			// 放大镜开着:手不点星 —— 这一捏对的是镜心选中的那颗(往怀里拉照样摘),松手不当点选
			const inLens = lensOn();
			let down = hit || { target: 'sky', obj: ins ? (inLens ? lensAim.target : aimAt(c)) : null, ray: c.userData.ray || null, lens: inLens };
			const src = c.userData.src;
			if(!hit && src && pluck.holding(src)){
				pluck.begin(src, null);   // 这只手拿着星:这一捏是把它放回去
				down.returned = true;
			}else if(!hit && src){
				// 没指着星、指着一条相位线:拨响它(这一捏不点星);指着星:往怀里一拉就摘下来
				if(!down.obj && !inLens && strumDown(c, src, down.ray)){
					down.strum = true;   // 仍算按在天空里:照常参加两手缩放(扫弦随之停),松手不当点选
				}else{
					pluck.begin(src, down.obj);
				}
			}
			c.userData.down = down;
			activeHand = c;
			if(src && src.hand){
				// 空手没有震动:捏下去亮一下、响一声
				const i = controllers.indexOf(c);
				fx.flash(i, renderer.xr.getHand ? renderer.xr.getHand(i) : null);
				sounds.play('pinch');
			}
			if(!hit && c.userData.ray){ lastAimOrigin = c.userData.ray.origin; holo.sideKey = null; }   // 卡片按扣扳机的这只手重新判边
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
		if(hit.strum || hit.returned || hit.lens){
			return;   // 拨相位线的那一捏 / 放回星的那一捏 / 放大镜开着(手不点星)
		}
		if(hit.target === 'sky'){
			if(!ins || gestures.suppressed(c.userData.src) || pluck.suppressed(c.userData.src)){   // 这一捏挪远了 / 在缩放 / 摘了星,不是点星
				return;
			}
			const did = ins.trigger(hit.obj, hit.ray);
			if(did === 'select' || did === 'same' || did === 'close'){ pulse(c.userData.src, 0.3, 20); }
			if(did === 'lock' || did === 'unlock'){ pulse(c.userData.src, 0.6, 40); }
			if(did === 'select'){ sounds.play('select'); }
			if(did === 'lock' || did === 'unlock'){ sounds.play('toggle'); }
			return;
		}
		if(hit.target === 'card'){
			const sel = ins ? ins.selected : null;
			const id = ins ? ins.cardClick(cardUv(hit.uv)) : null;
			if(id){
				pulse(c.userData.src, 0.45, 28);
			}
			if(id === 'card:return' && sel){
				pluck.release(sel.key);   // 「放回天上」
			}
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
			strumBy.delete(ev.target);
		}
	};
	const forgetDowns = ()=>controllers.forEach((c)=>{ c.userData.down = null; });
	let activeHand = null;   // 最近按过扳机的那只手:两只手都指着星时,它指的说了算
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

	// 捧在面前:球心在切换那一刻的正前方;放大后往外推,球面离脸始终留 ORB_CLEARANCE
	const orbCentre = ()=>{
		const a = state.orbHead || head;
		const d = Math.max(ORB_DIST, VIEWS[VIEW_ORB].radiusM * state.userScale + ORB_CLEARANCE);
		return v3(a.x - Math.sin(state.orbYaw) * d, a.y - ORB_DROP, a.z - Math.cos(state.orbYaw) * d);
	};
	const place = ()=>{
		const v = VIEWS[state.view];
		if(state.view === VIEW_INSIDE){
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
		// 地面在真实地板上(local-floor 的 y = 0),中心在人脚下
		ground.position.set(head.x, 0, head.z);
		ground.visible = state.ground && !(roomVeil(session) !== null);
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
			if(hintMesh){
				if(!ctl.open){ hintPage = 0; hintLeft = HINT_SECONDS; }
				hintMesh.userData.repaint();
			}
		}else if(m !== microWas && hintMesh && hintPage === 0){
			hintMesh.userData.repaint();   // 手先连上、微手势按钮后报:「转身环顾」换成「拇指左右划转向」
		}
		microWas = m;
	};
	session.addEventListener('inputsourceschange', onInputsChange);
	// 空手的动作(双手拉开 / 合拢缩放):只认按在天空里的那一捏,按在面板上的照旧是点按钮
	const gestures = createHandGestures({
		session,
		onSky: (src)=>controllers.some((c)=>c.userData.src === src && c.userData.down && c.userData.down.target === 'sky'),
	});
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
	const pinchPoint = (src)=>{
		const i = src ? controllers.findIndex((c)=>c.userData.src === src) : -1;
		if(i < 0){
			return null;
		}
		if(src.hand){
			return fx.pinchPoint(renderer.xr.getHand ? renderer.xr.getHand(i) : null);
		}
		const r = rayFor(controllers[i]);
		return r ? add(r.origin, vscale(norm(r.direction), 0.08)) : null;
	};
	// —— 把星星摘下来(见 pluck.js):小球从星的位置飞到手上,松手飞回去 ——
	const pluck = createPluck({ session });
	const balls = new Map();   // 输入源 → { target, flight, hand, slot }
	const figures = heldFigures(overlay);   // 手上的那颗照天上的样子(字形 / 模型);模块给不出就画小球
	const starAt = (t)=>{
		try{
			return adapter && adapter.position ? adapter.position(t) : null;   // 天上的真位置(不经过「跟着小球」那层)
		}catch(e){
			return null;
		}
	};
	const stepPluck = (xrFrame, dt)=>{
		const evs = pluck.frame(xrFrame, refSpace, { busy: (src)=>gestures.zooming(src), onUi: (src)=>uiHands.has(src) });
		for(let i = 0; i < evs.length; i += 1){
			const e = evs[i];
			if(e.type === 'pluck'){
				gestures.claim(e.src, true);
				const prev = balls.get(e.src);
				if(prev){ prev.flight.back(); }
				const slot = Math.max(0, controllers.findIndex((c)=>c.userData.src === e.src));
				balls.set(e.src, { target: e.target, flight: createBallFlight(), hand: pinchPoint(e.src), slot });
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
			const shaped = adapter && adapter.figure ? figures.show(b.slot, b.target.key, ()=>adapter.figure(b.target), pos) : false;
			fx.orb(b.slot, shaped ? null : pos, 1);
			if(held.key === b.target.key){ held.world = pos; }
			if(done){
				balls.delete(src);
				figures.show(b.slot, null, null, null);
				const still = [...balls.values()].some((o)=>o.target.key === b.target.key);   // 另一只手还拿着同一颗
				if(held.key === b.target.key && !still){
					held.key = null;
					held.world = null;
				}
			}
		});
		if(ins){ ins.setHeld(!!(ins.selected && pluck.heldBy(ins.selected.key))); }   // 卡片上「放回天上」跟着出 / 收
	};
	// —— 拨响相位线(见 aspectStrum.js、strings3.js;只有 3D 星盘给了相位线) ——
	const stringFx = stringsOf ? createStrings(overlay, ()=>[eyeW, eyeH]) : null;
	let aspects = { at: -1e9, list: [] };
	let strumFrames = 0;
	const aspectsNow = (fresh)=>{
		if(!stringsOf){
			return [];
		}
		if(fresh || strumFrames - aspects.at > 15){
			let list = [];
			try{
				list = stringsOf() || [];
			}catch(e){
				list = [];
			}
			aspects = { at: strumFrames, list };
		}
		return aspects.list;
	};
	const STRUM_DEG = 1.2;   // 站在球心时相位线都投在黄道带上:门槛放窄,少误拨
	const ring = (it)=>{
		if(stringFx){ stringFx.pluck(it, headNow()); }
		sounds.strum(it.freqs, it.key);
	};
	// 按下时没指着星:指着相位线就拨响它;返回是否接下了这一捏
	const strumDown = (c, src, ray0)=>{
		if(!stringsOf){
			return false;
		}
		const ray = ray0 || rayFor(c);
		const it = ray ? pickAspect(ray, aspectsNow(true), STRUM_DEG) : null;
		if(!it){
			return false;
		}
		strumBy.set(c, it.key);   // 不接走这一捏:另一只手也捏住(两手缩放)就不再扫弦,归手势
		ring(it);
		return true;
	};
	// 捏着扫:射线扫到另一条就拨那一条(离开所有线再回来,同一条也再响)
	const stepStrum = (dt)=>{
		strumFrames += 1;
		if(strumBy.size && !sessionVisible(session)){
			strumBy.clear();   // 系统菜单盖上时可能收不到松手:不再扫
		}
		strumBy.forEach((last, c)=>{
			if(c.userData.src && gestures.zooming(c.userData.src)){
				strumBy.delete(c);   // 成了两手缩放:不再扫
				return;
			}
			const ray = rayFor(c);
			if(!ray){
				return;   // 这只手跟丢了:这一帧不扫
			}
			const it = ray ? pickAspect(ray, aspectsNow(false), STRUM_DEG) : null;
			if(it && it.key !== last){
				ring(it);
			}
			strumBy.set(c, it ? it.key : null);
		});
		if(stringFx){ stringFx.step(dt); }
	};
	// 拇指微手势(见 microGestures.js):左右划 = 转一步、前后划 = 放大 / 缩小、点一下 = 换视角、点两下 = 开合面板
	const micro = createMicroGestures();
	// 测试探针(见 xrProbe.js):只有离屏模拟头显放了探针对象才挂。three 的世界坐标就是会话参考空间
	const detachProbe = attachProbe(xrProbe(), {
		engine: 'three',
		adapter,
		sounds,
		toWorldRay: (d)=>{ const h = headNow(); return { origin: v3(h.x, h.y, h.z), direction: norm(v3(d.x, d.y, d.z)) }; },
		toRefPos: (w)=>({ x: w.x, y: w.y, z: w.z }),
		head: ()=>{ const h = headNow(); return { x: h.x, y: h.y, z: h.z }; },
		read: ()=>({
			view: state.view, q: { ...state.q }, lens: state.lens,
			held: held.key, selected: ins && ins.selected ? ins.selected.key : null, locked: !!(ins && ins.locked), hover: ins && ins.hover ? ins.hover.key : null,
			hintPage, hint: hintNow(), hands, panel: !!ctl.open, strumming: strumBy.size, zoom: gestures.active,
		}),
		extra: {
			closeCard: ()=>{ if(ins){ ins.close(); } },   // 同信息卡右上角的 ×
			card: ()=>cardProbe(ins),
			// 信息卡上某个按钮的中心在参考空间的位置(模拟头显用手瞄着它捏,真点一下)
			cardPoint: (id)=>{
				const b = ins && ins.layout ? ins.layout.buttons.find((x)=>x.id === id) : null;
				const m = holo.card;
				if(!b || !m || !m.visible || !m.geometry){
					return null;
				}
				m.updateMatrixWorld(true);
				if(!m.geometry.boundingBox){ m.geometry.computeBoundingBox(); }
				const bb = m.geometry.boundingBox;
				const u = (b.x + b.w / 2) / CARD_W;
				const v = 1 - ((b.y + b.h / 2) / CARD_H) / holo.cardRatio;   // 画布坐标 → 板上贴图坐标(板只显示画布上面那一截)
				const w = new THREE.Vector3(bb.min.x + u * (bb.max.x - bb.min.x), bb.min.y + v * (bb.max.y - bb.min.y), 0).applyMatrix4(m.matrixWorld);
				return { x: w.x, y: w.y, z: w.z };
			},
			heldShape: ()=>figures.info(),
			handlePoint: ()=>(handleMesh && handleMesh.visible ? { x: handleMesh.position.x, y: handleMesh.position.y, z: handleMesh.position.z } : null),
			lensAim: ()=>lensAim.key,
			// 3D 星盘的相位线:各线中点的方向(参考空间)与 key(拨弦测试瞄准用)
			aspectInfo: ()=>{
				const h = headNow();
				return aspectsNow(false).map((it)=>{
					const m = { x: (it.a.x + it.b.x) / 2 - h.x, y: (it.a.y + it.b.y) / 2 - h.y, z: (it.a.z + it.b.z) / 2 - h.z };
					const l = Math.hypot(m.x, m.y, m.z) || 1;
					return { key: it.key, asp: it.asp, dir: { x: m.x / l, y: m.y / l, z: m.z / l }, mid: { x: m.x + h.x, y: m.y + h.y, z: m.z + h.z } };
				});
			},
		},
	});
	const LENS_STEP = 1.6;    // 前划一下放大镜放大这么多倍(从关着划一下 = 1.6 倍)
	const ORB_STEP = 1.25;    // 从外面看:前划一下球放大这么多
	const doMicro = (events)=>{
		if(!events.length){
			return;
		}
		const n = countMicro(events);
		const v = VIEWS[state.view];
		const turns = n.right - n.left;
		if(turns){
			if(ins){ ins.unlock(); }
			// 往右划 = 人往右转一步(与摇杆往右推同向);从外面看 = 球往右转
			const a = (state.view === VIEW_INSIDE ? 1 : -1) * turns * SNAP;
			state.q = qnorm(qmul(qyaw(a), state.q));
			sounds.play('snap');
		}
		const zooms = n.forward - n.backward;
		if(zooms){
			if(state.view === VIEW_INSIDE){
				const next = state.lens * Math.pow(LENS_STEP, zooms);
				state.lens = Math.min(LENS_MAX, next < 1.04 ? 1 : next);
			}else{
				state.userScale = Math.min(v.scaleMax, Math.max(v.scaleMin, state.userScale * Math.pow(ORB_STEP, zooms)));
			}
			sounds.play(zooms > 0 ? 'zoomIn' : 'zoomOut');
		}
		if(n.tap % 2 === 1){
			setView(state.view === VIEW_INSIDE ? VIEW_ORB : VIEW_INSIDE);
			ctl.refresh();
			sounds.play('toggle');
		}
		if(n.double % 2 === 1){
			forgetDowns();
			setPanelOpen(!ctl.open);
			sounds.play('toggle');
		}
	};

	// —— 锁定 / 准星 / 信息卡 / 放大镜:每帧 ——
	const camV = ()=>{ const h = headNow(); return v3(h.x, h.y, h.z); };
	const gazeDir = ()=>{
		const cam = renderer.xr.getCamera && renderer.xr.getCamera();
		if(!cam || !cam.getWorldDirection){
			return null;
		}
		const f = cam.getWorldDirection(FWD);
		return norm(v3(f.x, f.y, f.z));
	};
	// 放大镜开着:手不点星(镜里的星放大了,手的射线反倒指不准),镜心(视线正前方)对着哪颗停 LENS_DWELL_S 就选中哪颗。
	// 对准的门槛随倍数收紧(倍数越大镜里越细,门槛 = 平常的 1 / 倍数)
	const lensAim = { key: null, t: 0, target: null, lost: 0 };
	const uiHands = new Set();   // 这一帧射线指在面板 / 卡片 / 把手的按钮上的输入源(拿着星时伸手去点按钮,不当往外抛)
	const lensOn = ()=>!!(lens.disc && lens.disc.visible && lens.dir);
	const stepLensAim = (dt)=>{
		let t = null;
		try{
			t = adapter && lens.dir ? adapter.pick({ origin: camV(), direction: lens.dir }, Math.max(0.05, 1 / state.lens)) : null;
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
		if(t && lensAim.t >= LENS_DWELL_S && (!ins.selected || ins.selected.key !== key) && !ins.locked){
			ins.show(t);
			sounds.play('select');
			lensAim.t = -Infinity;   // 这颗选过一次就够:人关了卡片不再自己弹回来,视线移开再回来才重新计时
		}
		return t;
	};
	// 锁定:天球转过来,让选中的星待在锁定那一刻的视线正中(站在球心)/ 球面正对着人(捧在面前);播放时星在动,天球一直跟着转。
	// 解锁:慢慢摆正(去掉俯仰与横滚,保留朝向)
	const updateLock = (dt)=>{
		if(!ins){
			return;
		}
		if(!ins.locked){
			state.lockDir = null;
			const lv = qlevel(state.q);
			if(qangle(state.q, lv) > 1e-4){
				state.q = qnorm(qslerp(state.q, lv, ease(dt, UNLOCK_TAU)));
			}
			return;
		}
		if(!state.lockDir){
			state.lockDir = gazeDir() || v3(-Math.sin(lastYaw), 0, -Math.cos(lastYaw));
		}
		const p = skySelected();
		if(!p){
			return;
		}
		const c = v3(scene.position.x, scene.position.y, scene.position.z);
		const cur = sub(p, c);
		if(vlen(cur) < 1e-6){
			return;
		}
		const want = state.view === VIEW_INSIDE ? state.lockDir : norm(sub(camV(), c));
		const goal = qmul(qarc(norm(cur), want), state.q);
		state.q = qnorm(qslerp(state.q, goal, ease(dt, LOCK_TAU)));
	};
	const showPlane = (m, pos, sx, sy, h)=>{
		m.position.set(pos.x, pos.y, pos.z);
		m.scale.set(sx, sy, 1);
		m.lookAt(h.x, h.y, h.z);
		m.visible = true;
		if(m.updateMatrixWorld){ m.updateMatrixWorld(); }
	};
	const hideHolo = (...ms)=>ms.forEach((m)=>{ if(m){ m.visible = false; } });
	let cardAimed = false;   // 手正指着信息卡:卡片原地不动(按钮不会从射线下跑掉)
	const updateHud = ()=>{
		if(!ins){
			return;
		}
		if(ins.dirty.tag && holo.tag){
			holo.tag.userData.repaint();
			ins.dirty.tag = false;
		}
		const h = camV();
		const sel = ins.selected;
		const hp = ins.hover && (!sel || ins.hover.key !== sel.key) ? ins.hoverPosition() : null;
		if(hp && holo.hoverRet && holo.tag){
			const f = hudFrame(h, hp);
			const r = reticlePose(f, 3.4);
			showPlane(holo.hoverRet, r.pos, r.size, r.size, h);
			const cardOn = holo.card && holo.card.visible ? holo.card.position : null;
			const t = tagPose(f, r.size, TAG_M, undefined, tagSide(f, cardOn));
			showPlane(holo.tag, t.pos, t.k, t.k, h);
		}else{
			hideHolo(holo.hoverRet, holo.tag);
		}
		const sp = sel ? ins.selectedPosition() : null;
		if(!sp || !holo.selRet || !holo.card){
			hideHolo(holo.selRet, holo.card, holo.leader);
			holo.sideKey = null;   // 关了再选同一颗(也许换了只手):重新判边
			return;
		}
		const f = hudFrame(h, sp);
		const kind = ins.locked ? 'locked' : 'selected';
		if(holo.selKind !== kind){
			holo.selRet.userData.repaint(kind);
			holo.selKind = kind;
		}
		const r = reticlePose(f, ins.locked ? 4.4 : 3.8);
		showPlane(holo.selRet, r.pos, r.size, r.size, h);
		if(ins.dirty.card){
			holo.card.userData.repaint();
			fitCard();
			ins.dirty.card = false;
		}
		if(!ins.layout){
			hideHolo(holo.card, holo.leader);
			return;
		}
		cardSide(holo, sel.key, f, ()=>lastAimOrigin);
		if(!cardAimed || !holo.card.visible){
			const cp = cardPose(f, CARD_M, holo.cardRatio, { side: holo.side, over: ctl.open && panelMesh ? { center: panelMesh.position, width: PANEL_M.width, height: PANEL_M.height } : null });
			showPlane(holo.card, cp.pos, cp.k, cp.k * holo.cardRatio, h);
			holo.cardPose = cp;
		}
		const cp = holo.cardPose;
		if(cp && holo.leader){
			const a = add(r.pos, vscale(f.right, r.size * 0.5 * (holo.side || 1)));
			const pos = holo.leader.geometry.attributes.position;
			pos.setXYZ(0, a.x, a.y, a.z);
			pos.setXYZ(1, cp.to.x, cp.to.y, cp.to.z);
			pos.needsUpdate = true;
			holo.leader.geometry.computeBoundingSphere();
			holo.leader.visible = true;
		}
	};
	// 放大镜:站在球心、摇杆前推时;镜面在视线正前方 0.8 米(略带滞后跟着头,不抖),镜里按同一方向、窄视场渲染天球
	const updateLens = (dt)=>{
		const on = state.view === VIEW_INSIDE && !state.blend && state.lens > 1.04 && ensureLens();
		if(!lens.disc){
			return;
		}
		lens.disc.visible = !!on;
		if(lens.rim){ lens.rim.visible = !!on; }
		if(!on){
			lens.dir = null;
			return;
		}
		const g = gazeDir();
		if(!g){
			return;
		}
		lens.dir = lens.dir ? norm(add(lens.dir, vscale(sub(g, lens.dir), ease(dt, 0.12)))) : g;
		const h = camV();
		const c = add(h, vscale(lens.dir, LENS_DIST));
		const lf = lensFactor(lensSize);
		lens.disc.scale.set(lf, lf, lf);
		if(lens.rim){ lens.rim.scale.set(lf, lf, lf); }
		lens.disc.position.set(c.x, c.y, c.z);
		lens.disc.lookAt(h.x, h.y, h.z);
		lens.disc.updateMatrixWorld();
		if(lens.rim){
			const c2 = add(h, vscale(lens.dir, LENS_DIST - 0.002));
			lens.rim.position.set(c2.x, c2.y, c2.z);
			lens.rim.lookAt(h.x, h.y, h.z);
			lens.rim.updateMatrixWorld();
			if(Math.abs(lens.shown - state.lens) > 0.05){
				lens.shown = state.lens;
				lens.rim.userData.repaint();
			}
		}
		lens.cam.fov = lensFov(lensFactor(lensSize)) / state.lens;
		lens.cam.updateProjectionMatrix();
		lens.cam.position.set(h.x, h.y, h.z);
		lens.cam.up.set(0, 1, 0);
		lens.cam.lookAt(c.x, c.y, c.z);
		lens.cam.updateMatrixWorld();
		// 渲染到贴图:头显渲染期间要先关掉 XR(否则 three 换成头显相机)、记下并放回头显的渲染目标
		const prev = renderer.getRenderTarget();
		const xrOn = renderer.xr.enabled;
		try{
			renderer.xr.enabled = false;
			// 镜面大了贴图跟着加大(见 lensRtSize),特大档不发软
			const px = lensRtSize(lensFactor(lensSize));
			if(lens.rt.width !== px && typeof lens.rt.setSize === 'function'){ lens.rt.setSize(px, px); }
			if(legible){ legible.setResolution(px, px); }
			renderer.setRenderTarget(lens.rt);
			renderer.autoClear = true;
			renderer.render(scene, lens.cam);
		}catch(e){
			lens.ok = false;
		}finally{
			renderer.setRenderTarget(prev);
			renderer.xr.enabled = xrOn;
			eyeResolution();
		}
	};
	// 粗线按像素定宽:每只眼的像素尺寸
	let eyeW = 0;
	let eyeH = 0;
	const eyeResolution = ()=>{
		if(!legible){
			return;
		}
		const xc = renderer.xr.getCamera && renderer.xr.getCamera();
		const vp = xc && xc.cameras && xc.cameras[0] && xc.cameras[0].viewport;
		if(vp && vp.z > 0 && vp.w > 0){
			eyeW = vp.z;
			eyeH = vp.w;
		}
		if(eyeW > 0){
			legible.setResolution(eyeW, eyeH);
		}
	};
	let lastInside = null;
	let comp = null;          // 合成层(会话建好后才建,见下)
	const quadPlanes = [];    // 交给合成层的板:{ mesh, crop }
	// 还原只做一次:会话正常结束、开场失败、开场途中被系统结束,三条路都走这里
	let ended = false;
	let threw = false;
	const restore = ()=>{
		if(ended){
			return;
		}
		ended = true;
		renderer.setAnimationLoop(null);
		if(winFrames){ winFrames.restore(); }
		renderer.xr.enabled = saved.xrEnabled;
		renderer.autoClear = saved.autoClear;
		if(stringFx){ stringFx.clear(); }   // 正抖着的相位线:原线放回来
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
		pluck.dispose();
		figures.dispose();
		balls.clear();
		strumBy.clear();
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
		if(comp){ comp.dispose(); comp = null; }
		quadPlanes.forEach(({ mesh })=>{
			if(mesh.userData.flatMat){ mesh.material = mesh.userData.flatMat; }
			if(mesh.userData.holeMat){ mesh.userData.holeMat.dispose(); }
			mesh.userData.quad = null;
			mesh.userData.holeMat = null;
		});
		[panelMesh, handleMesh, hintMesh, holo.tag, holo.card, holo.hoverRet, holo.selRet, holo.leader, lens.disc, lens.rim, fadeMesh].forEach(disposeMesh);
		fade.cancel();
		if(lens.rt){ lens.rt.dispose(); lens.rt = null; }
		if(legible){ legible.restore(); }
		applyInsideHide(false);
		offLang();
		if(ins){ ins.dispose(); }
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
		// 按头显屏幕原生分辨率渲染、注视点压到轻档(见 xrSupport):要在 setSession 之前设
		if(typeof renderer.xr.setFramebufferScaleFactor === 'function'){ renderer.xr.setFramebufferScaleFactor(renderScaleFor(session)); }
		if(typeof renderer.xr.setFoveation === 'function'){ renderer.xr.setFoveation(XR_FOVEATION); }
		await renderer.xr.setSession(session);
		if(isRelayedSession(session)){ replayInputSources(session); }   // 换模块交来的会话:手柄早连上了,补发一次让 three 认上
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

	// —— 合成层(见 compLayers):面板、把手、提示、名牌、信息卡交给头显合成器直接采样,字更清楚 ——
	// 浏览器不支持、会话没开 layers、建层出错:照旧画进投影层(板的网格一直在,射线照旧打在它上面)
	const projLayer = ()=>{
		const l = renderer.xr.getBaseLayer ? renderer.xr.getBaseLayer() : null;
		return l && !(typeof XRWebGLLayer !== 'undefined' && l instanceof XRWebGLLayer) ? l : null;
	};
	const useHole = (m, on)=>{
		const want = on ? m.userData.holeMat : m.userData.flatMat;
		if(want && m.material !== want){ m.material = want; }
	};
	try{
		if(refSpace && compLayersSupported(session) && projLayer() && typeof renderer.getContext === 'function'){
			comp = createCompLayers({
				session,
				gl: renderer.getContext(),
				space: refSpace,
				getProjection: projLayer,
				onError: ()=>quadPlanes.forEach((q)=>useHole(q.mesh, false)),
			});
			[[panelMesh], [handleMesh], [hintMesh], [holo.tag], [holo.card, ()=>holo.cardRatio]].forEach(([m, crop])=>{
				const map = m && m.material && m.material.map;
				if(!map || !map.image || !m.geometry || !m.geometry.parameters){
					return;
				}
				m.userData.quad = comp.add(map.image);
				m.userData.flatMat = m.material;
				m.userData.holeMat = holeMaterial(map);
				quadPlanes.push({ mesh: m, crop });
			});
		}
	}catch(e){
		comp = null;   // 建不起来:照旧画
	}
	const quadTmp = comp ? new THREE.Matrix4() : null;
	const parentInv = comp ? new THREE.Matrix4() : null;
	// 每帧画之前:板的位姿(参考空间里;相机挂在父节点下时先回到父节点里)交给合成层,live 的板改挖洞
	function syncComp(xrFrame){
		if(!comp){
			return;
		}
		if(!comp.ok || !xrFrame){
			quadPlanes.forEach((q)=>useHole(q.mesh, false));
			return;
		}
		overlay.updateMatrixWorld();
		const parent = camera.parent || null;
		if(parent){
			parent.updateMatrixWorld();
			parentInv.copy(parent.matrixWorld).invert();
		}
		quadPlanes.forEach(({ mesh, crop })=>{
			const h = mesh.userData.quad;
			if(!mesh.visible){
				h.hide();
				return;
			}
			const e = parent ? quadTmp.multiplyMatrices(parentInv, mesh.matrixWorld).elements : mesh.matrixWorld.elements;
			const g = mesh.geometry.parameters;
			h.show(quadPoseFromMatrix(e, g.width, g.height, crop ? crop() : 1));
		});
		comp.frame(xrFrame);
		quadPlanes.forEach((q)=>useHole(q.mesh, comp.ok && q.mesh.userData.quad.live));
	}

	// 帧率保底(见 quality.js):掉帧就自动降清晰度
	const quality = createQualityGovernor({ session, setFoveation: (v)=>{ if(typeof renderer.xr.setFoveation === 'function'){ renderer.xr.setFoveation(v); } } });
	let last = null;   // 第一帧不动:帧时间戳与 performance.now() 未必同一起点,拿它当基准会算出负的时间步
	let aWas = false;
	let bWas = false;
	let gripWas = false;
	let snapArmed = true;
	let frames = 0;
	let measureFrom = 2;      // 开场头两帧 XR 相机位姿还没更新
	let alignYaw = true;      // 头位第一次测到时把天球正面转到人面前(开场与重新居中各一次)
	let poseLive = false;     // 重新居中时位姿早已在更新:新头位多低都照实采信(只有开场那几帧的低值才可能是还没更新)
	renderer.setAnimationLoop((t, xrFrame)=>{
		// 只跑头显的帧:three 的 setAnimationLoop 同时在窗口上挂了一份(沉浸时本不该跑),
		// 而我们代为推进窗口逐帧回调(winFrames)会把它也推起来 —— 不拦的话每帧整套逻辑跑两遍、场景画两遍
		// (头显实测:3D 星盘每帧多 2–3 毫秒、每秒 6 帧赶不上;放大镜跟着闪)
		if(!xrFrame || ended || ending){
			return;
		}
		const now = typeof t === 'number' ? t : performance.now();
		if(winFrames){ winFrames.tick(now); }
		quality.frame(now, xrFrame, refSpace);
		const dt = last === null ? 0 : Math.max(0, Math.min(0.1, (now - last) / 1000));
		last = now;
		stepFade(dt);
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
		const s = sessionVisible(session) ? readSticks(session) : { x: 0, y: 0, a: false, b: false, squeeze: false, src: null };
		// 握把:锁定 / 解锁(没选中但指着一颗:选中并锁定)
		if(s.squeeze && !gripWas && ins){
			if(aimOrigin){ lastAimOrigin = aimOrigin; holo.sideKey = null; }
			const did = ins.grip();
			if(did === 'lock' || did === 'unlock'){ pulse(s.src, 0.6, 40); }
		}
		gripWas = s.squeeze;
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
			// 分段转向:推过阈值转一步并轻震一下,回中后才能再转(锁定中转身 = 解除锁定)
			if(!snapArmed && Math.abs(s.x) < SNAP_OFF){
				snapArmed = true;
			}
			if(snapArmed && Math.abs(s.x) > SNAP_ON){
				if(ins){ ins.unlock(); }
				state.q = qnorm(qmul(qyaw(Math.sign(s.x) * SNAP), state.q));   // 往右推 = 人往右转一步(天球相对人往左挪),与头显上通行的分段转向同向
				snapArmed = false;
				pulse(s.src, 0.2, 14);
			}
			// 上下:放大镜(前推放大、后拉缩小,拉回 1 倍就收起)。站在球心时缩放整个天球角度不变、看不出变化,所以这里换成放大镜
			if(dz(s.y)){
				const before = state.lens;
				state.lens = Math.min(LENS_MAX, Math.max(1, state.lens * Math.exp(-dz(s.y) * dt * 1.6)));
				if(before <= 1.04 && state.lens > 1.04){ pulse(s.src, 0.15, 12); }
			}
		}else{
			if(dz(s.x)){
				if(ins){ ins.unlock(); }
				state.q = qnorm(qmul(qyaw(-dz(s.x) * dt * 1.6), state.q));
			}
			state.userScale = Math.min(v.scaleMax, Math.max(v.scaleMin, state.userScale * (1 - dz(s.y) * dt * 1.2)));
		}
		const g = gestures.frame(xrFrame, refSpace, dt);
		doMicro(micro.frame(session, now));
		if(g.zoom !== 1){
			if(state.view === VIEW_INSIDE){
				state.lens = Math.min(LENS_MAX, Math.max(1, state.lens * lensZoom(g.zoom)));
			}else{
				state.userScale = Math.min(v.scaleMax, Math.max(v.scaleMin, state.userScale * g.zoom));
			}
		}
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
					state.q = qyaw(yawOfHead());   // 天球正面对着人(测到得晚也照样对上)
				}
			}
		}
		frames += 1;
		if(frames === STEADY_FRAMES){ roomSteady(); }
		// 捧在面前时人走进球里:换成站在球心。量到球「应在」的位置(本帧 place 之前 scene 还停在上一帧:
		// 刚按 A 换过来的那一帧它还在头上,按它量会当场判成走进去、立刻弹回站在球心)
		if(state.view === VIEW_ORB && headMeasured && !state.blend){
			const hn = headNow();
			const rr = VIEWS[VIEW_ORB].radiusM * state.userScale;
			if(vlen(sub(v3(hn.x, hn.y, hn.z), orbCentre())) < rr * WALK_IN){
				walkIn();
				ctl.refresh();
				pulse(s.src, 0.4, 30);
			}
		}
		if(state.blend){
			state.blend.t += dt;
			if(state.blend.t >= BLEND_SECONDS){ state.blend = null; }
		}
		updateLock(dt);
		place();
		const inside = state.view === VIEW_INSIDE;
		applyLabelSides(scene, inside, sidedLabels);
		if(inside !== lastInside){
			lastInside = inside;
			applyInsideHide(inside);
		}
		if(legible && frames % LEGIBLE_FRAMES === 1){
			try{
				eyeResolution();
				legible.syncLines();
				legible.syncSprites(headNow());
			}catch(e){
				legible = null;   // 某个模块的线对不上:放弃加粗,不影响沉浸
			}
		}
		stepBackdrop();
		handGroups.forEach((h)=>dots.update(h));
		stepPluck(xrFrame, dt);
		stepStrum(dt);
		fx.step(dt, fxHands, headNow());
		placeHandle(false);   // 先定把手朝向,提示跟着它摆(同一帧里两者朝向一致)
		// 提示:开场几秒、在把手上方,之后收起
		if(hintMesh){
			const hintWas = hintLeft;
			hintLeft -= dt;
			// 捏合那页自己显示完(不是开面板收掉的),头显支持微手势的再接一页微手势;之后再接一页招牌动作(各每次沉浸一次)
			if(hintWas > 0 && hintLeft <= 0 && !ctl.open){
				if(hintPage === 0 && !microHinted && hands && microShown()){
					microHinted = true;
					hintPage = 1;
					hintLeft = HINT_SECONDS;
					hintMesh.userData.repaint();
				}else if(hintPage < 2 && !moreHinted){
					moreHinted = true;
					hintPage = 2;
					hintLeft = HINT_SECONDS;
					hintMesh.userData.repaint();
				}
			}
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
		let aimed = null;
		let aimedBy = null;
		let cardHit = null;
		uiHands.clear();
		aimOrigin = null;
		controllers.forEach((c)=>{
			const hit0 = pick(c);
			// 射线落在卡片透明的下半截:不算点在卡上(穿过去照样指星)
			const hit = hit0 && hit0.target === 'card' && !(ins && onCardBody(ins.layout, cardUv(hit0.uv).v)) ? null : hit0;
			// 没落在板上:看它指着哪颗星(按过扳机的那只手优先)
			const star = !hit && !g.mode && !lensOn() ? aimAt(c) : null;   // 两手正在缩放 / 放大镜开着:手不指星
			if(star && (!aimed || c === activeHand)){
				aimed = star;
				aimedBy = c;
				aimOrigin = c.userData.ray ? c.userData.ray.origin : null;
			}
			if(hit && hit.target === 'card' && !cardHit){
				cardHit = hit;
			}
			const onUiBtn = hit && (hit.target === 'card'
				? !!(ins && hit.uv && cardStopsToss(ins.layout, cardUv(hit.uv).u, cardUv(hit.uv).v))   // 卡片按 cardHoverAt 同一套坐标
				: onButton(hit));
			if(c.userData.src && onUiBtn){
				uiHands.add(c.userData.src);   // 指在按钮上(卡片上空白处不算:往外抛时射线常从卡片上扫过)
			}
			const line = c.userData.line;
			if(line){
				line.scale.z = hit ? Math.max(0.05, hit.distance) : (star ? 2.4 : RAY_IDLE.length);
				line.material.opacity = hit || star ? RAY_AIM.opacity : RAY_IDLE.opacity;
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
			if(hit && hit.target !== 'card' && (!hover || (!onButton(hover) && onButton(hit)))){
				hover = hit;
				hoverBy = c;
			}
		});
		if(ins && lensOn()){
			aimed = stepLensAim(dt);   // 放大镜:镜心对着的那颗当「指着」,停一会儿就选中
			aimedBy = null;
		}else if(lensAim.key !== null || lensAim.target){
			lensAim.key = null; lensAim.t = 0; lensAim.target = null;   // 镜子收了:下次打开从头计,不拿上回镜心那颗
		}
		if(ins){
			if(ins.aim(aimed)){
				if(aimed){ pulse(aimedBy && aimedBy.userData.src, 0.08, 8); }   // 震指着它的那只手(还没按过扳机也震)
			}
			cardAimed = !!cardHit;
			if(ins.cardHoverAt(cardHit ? cardUv(cardHit.uv) : null) && ins.cardHover){
				pulse(activeHand && activeHand.userData.src, 0.1, 8);
			}
			ins.tick(dt);
			updateHud();
		}
		updateLens(dt);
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
		syncComp(xrFrame);
		renderer.autoClear = true;
		if(under && backdrop.visible){
			renderer.render(under, camera);
			renderer.autoClear = false;
		}
		renderer.render(scene, camera);
		renderer.autoClear = false;
		renderer.render(overlay, camera);
		renderer.autoClear = saved.autoClear;
	});
	return finished;
}
