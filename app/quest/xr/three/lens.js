// 放大镜:眼前 0.8 米一片半径 0.17 米(「中」档;面板「视角」页可换大小)的圆镜(约 24° 视场),镜里是同一方向放大若干倍的天空。
// 镜里的画面先画进一张贴图再贴到镜面上。贴图照头显眼睛那一层的规矩来(写进去的就是屏幕上的颜色):
//   画眼睛与画镜子用同一批着色器,开镜子不必再编一批、也不必逐帧来回换;半透明叠起来的深浅与眼睛里一样;直接写屏幕颜色的天空也对得上。
import * as THREE from 'three';
import { L } from '../../questI18n';
import { LENS_BADGE, LENS_PX, drawLensBadge, drawLensRim, lensZoomText } from '../holo';
import { LENS_RT_BASE, lensFactor, lensRtSize } from '../lensPref';
import { add, ease, norm, scale, sub } from '../vecMath';
import { compileAhead } from '../sky/compileAhead';
import { lensPixels } from './fatLines';
import { canvasPlane } from './planes';

export const LENS_DIST = 0.8;
export const LENS_R = 0.17;
const RIM_M = LENS_R / 0.455;     // 镜框那块板多大(镜面的边正好落在内圈上)
const FOLLOW_TAU = 0.12;          // 镜面跟着头:略带滞后,不抖
const WARM_MS = 3000;             // 进来这么久、安顿好了,才在后台把镜面的着色器先编好:不拖慢进场,头一回开镜子也不必当场卡着编
export const lensFov = (factor)=>2 * Math.atan(LENS_R * factor / LENS_DIST) * 180 / Math.PI;   // 镜面视场(度):镜子越大,同一倍率下看到的天区越大

// 贴图画多大(像素):镜面在眼睛里占多少,就画两倍 —— 缩到一半贴上去,一个像素正好匀四个,细线与星点不闪;再大只是白画。
// 按 128 取整、封顶照大小档(见 lensRtSize):帧率保底缩小渲染区域时不必老是重建。眼睛的疏密还不知道 = 按大小档的
export function lensTexture(k, pxPerRad){
	const top = lensRtSize(k);
	const seen = pxPerRad > 0 ? pxPerRad * 2 * LENS_R * k / LENS_DIST : 0;
	return { px: seen ? Math.min(top, Math.max(512, Math.ceil(seen * 2 / 128) * 128)) : top, seen: seen ? Math.min(seen, top) : top / 2 };
}

// 镜面自带全套着色器(RawShaderMaterial):别的写法会随场景里的灯光、雾、画到哪儿各编一份,先编好的那份到时候用不上
const FACE_VERT = `precision highp float;
in vec3 position;
in vec2 uv;
uniform mat4 projectionMatrix;
uniform mat4 modelViewMatrix;
out vec2 v_uv;
void main(){ v_uv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FACE_FRAG = `precision highp float;
uniform sampler2D map;
in vec2 v_uv;
out vec4 o;
void main(){ o = vec4(texture(map, v_uv).rgb, 1.0); }`;

export function createLens({ renderer, overlay, aniso, near, far }){
	let ok = !!(THREE.WebGLRenderTarget && typeof renderer.setRenderTarget === 'function' && typeof renderer.getRenderTarget === 'function');
	let rt = null;
	let cam = null;
	let disc = null;
	let rim = null;
	let badge = null;
	let dir = null;
	let zoom = 1;
	let text = '';         // 倍数牌上写着的
	let seen = 0;          // 镜面在眼睛里占多少像素
	let ready = null;      // 镜面的着色器编好没有(见 compileAhead)
	const spot = new THREE.Vector3();
	const word = ()=>lensZoomText(zoom, L('放大镜', 'Magnifier'));
	// 镜面那片玻璃;头一回叫它就交代显卡去编,返回编好没有
	const glass = ()=>{
		if(!disc){
			disc = new THREE.Mesh(new THREE.CircleGeometry(LENS_R, 96), new THREE.RawShaderMaterial({
				glslVersion: THREE.GLSL3, uniforms: { map: { value: null } }, vertexShader: FACE_VERT, fragmentShader: FACE_FRAG, depthTest: false, toneMapped: false,
			}));
			disc.renderOrder = 9990;
			disc.visible = false;
			ready = compileAhead(renderer, disc);
		}
		return ready();
	};
	const later = ok ? setTimeout(()=>{ try{ glass(); }catch(e){ ok = false; } }, WARM_MS) : null;
	const ensure = ()=>{
		if(rt || !ok){
			return !!rt;
		}
		try{
			rt = new THREE.WebGLRenderTarget(LENS_RT_BASE, LENS_RT_BASE);
			rt.isXRRenderTarget = true;
			rt.texture.colorSpace = THREE.SRGBColorSpace;
			rt.texture.internalFormat = 'RGBA8';
			cam = new THREE.PerspectiveCamera(lensFov(1), 1, near, far);
			glass();
			disc.material.uniforms.map.value = rt.texture;
			rim = canvasPlane(LENS_PX, LENS_PX, { width: RIM_M, height: RIM_M }, drawLensRim, aniso);
			const px = RIM_M / LENS_PX;
			badge = rim ? canvasPlane(LENS_BADGE.w, LENS_BADGE.h, { width: LENS_BADGE.w * px, height: LENS_BADGE.h * px }, (g)=>{ text = word(); drawLensBadge(g, text); }, aniso) : null;
			if(rim){ rim.renderOrder = 9991; rim.visible = false; overlay.add(rim); }
			if(badge){ badge.renderOrder = 9992; badge.position.set(0, (LENS_PX / 2 - LENS_BADGE.y) * px, 0); rim.add(badge); }
			overlay.add(disc);
		}catch(e){
			ok = false;
			return false;
		}
		return true;
	};
	const show = (on)=>{
		if(disc){ disc.visible = on; }
		if(rim){ rim.visible = on; }
		if(!on){ dir = null; }
	};
	return {
		get on(){ return !!(disc && disc.visible && dir); },
		get dir(){ return dir; },
		get cam(){ return cam; },
		get glass(){ return disc; },      // 镜面那片玻璃:没开过放大镜时不在画面里,着色器却早编好了
		get size(){ return rt ? rt.width : 0; },
		repaint(){ if(badge){ badge.userData.repaint(); } },
		// 每帧:want = 该不该开;gaze / head = 视线与头位;z = 倍数;size = 大小档;at = 镜头要对准的点(望远镜跟踪;null = 顺着镜面);pxPerRad = 眼睛一弧度多少像素。返回镜子开着没有
		aim({ want, gaze, head, z, size, at, pxPerRad, dt }){
			const on = want && ensure() && glass();      // 着色器还没编好:晚几帧再出来,不当场卡住
			if(!on || !gaze){
				if(!on){ show(false); }
				return false;
			}
			dir = dir ? norm(add(dir, scale(sub(gaze, dir), ease(dt, FOLLOW_TAU)))) : gaze;
			show(true);
			const k = lensFactor(size);
			const c = add(head, scale(dir, LENS_DIST));
			disc.scale.set(k, k, k);
			disc.position.set(c.x, c.y, c.z);
			disc.lookAt(head.x, head.y, head.z);
			disc.updateMatrixWorld();
			if(rim){
				const c2 = add(head, scale(dir, LENS_DIST - 0.002));
				rim.scale.set(k, k, k);
				rim.position.set(c2.x, c2.y, c2.z);
				rim.lookAt(head.x, head.y, head.z);
				rim.updateMatrixWorld();
				zoom = z;
				if(badge && word() !== text){ badge.userData.repaint(); }
			}
			cam.fov = lensFov(k) / z;
			cam.updateProjectionMatrix();
			cam.position.set(head.x, head.y, head.z);
			cam.up.set(0, 1, 0);
			const to = at || c;
			cam.lookAt(to.x, to.y, to.z);
			cam.updateMatrixWorld();
			const t = lensTexture(k, pxPerRad);
			({ seen } = t);
			if(rt.width !== t.px && typeof rt.setSize === 'function'){ rt.setSize(t.px, t.px); }
			return true;
		},
		// 世界里的一点在镜面上显在哪儿(世界坐标);没落在镜子里 = null。镜里是放大过的:离镜心一度的星,五倍时显在五度外
		through(p){
			if(!disc || !disc.visible || !cam){ return null; }
			spot.set(p.x, p.y, p.z).applyMatrix4(cam.matrixWorldInverse.copy(cam.matrixWorld).invert());
			if(!(spot.z < 0)){ return null; }
			const t = LENS_R / Math.tan(cam.fov * Math.PI / 360) / -spot.z, x = spot.x * t, y = spot.y * t;
			if(Math.hypot(x, y) > LENS_R){ return null; }
			spot.set(x, y, 0).applyMatrix4(disc.matrixWorld);
			return { x: spot.x, y: spot.y, z: spot.z };
		},
		// 把 scene 画进镜子。头显渲染期间要先关掉 XR(否则 three 换成头显相机)、记下并放回头显的渲染目标;
		// before 里可能动渲染器的状态(传贴图),所以换目标放在它后面
		render(scene, before, after){
			const prev = renderer.getRenderTarget();
			const xrOn = renderer.xr.enabled;
			try{
				renderer.xr.enabled = false;
				lensPixels(seen);      // 粗线在镜子里与镜子外一样粗
				if(before){ before(); }
				renderer.setRenderTarget(rt);
				renderer.autoClear = true;
				renderer.render(scene, cam);
				if(after){ after(); }
			}catch(e){
				ok = false;
				show(false);
			}finally{
				lensPixels(0);
				renderer.setRenderTarget(prev);
				renderer.xr.enabled = xrOn;
			}
			return ok;
		},
		dispose(){
			clearTimeout(later);
			show(false);
			[badge, disc, rim].forEach((m)=>{
				if(!m){ return; }
				if(m.parent){ m.parent.remove(m); }
				m.geometry.dispose();
				if(m.material.map){ m.material.map.dispose(); }
				m.material.dispose();
			});
			if(rt){ rt.dispose(); }
			rt = null; cam = null; disc = null; rim = null; badge = null;
			ok = false;
		},
	};
}
