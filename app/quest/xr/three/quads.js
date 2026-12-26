// 合成层(见 compLayers):面板、把手、提示、名牌、信息卡交给头显合成器直接采样,字更清楚。
// 浏览器不支持、会话没开 layers、建层出错:照旧画进投影层(板的网格一直在,射线照旧打在它上面)
import * as THREE from 'three';
import { createCompLayers, compLayersSupported, quadPoseFromMatrix } from '../compLayers';
import { holeMaterial } from './planes';

// planes = [[网格, 裁剪比例函数?], …];建不起来 = null
export function createQuads({ session, renderer, refSpace, camera, overlay, planes }){
	const projLayer = ()=>{
		const l = renderer.xr.getBaseLayer ? renderer.xr.getBaseLayer() : null;
		return l && !(typeof XRWebGLLayer !== 'undefined' && l instanceof XRWebGLLayer) ? l : null;
	};
	const list = [];
	const punch = (m, on)=>{
		const want = on ? m.userData.holeMat : m.userData.flatMat;
		if(want && m.material !== want){ m.material = want; }
	};
	const flat = ()=>list.forEach((q)=>punch(q.mesh, false));
	let comp = null;
	const dispose = ()=>{
		if(comp){ comp.dispose(); comp = null; }
		list.forEach(({ mesh })=>{
			if(mesh.userData.flatMat){ mesh.material = mesh.userData.flatMat; }
			if(mesh.userData.holeMat){ mesh.userData.holeMat.dispose(); }
			mesh.userData.quad = null;
			mesh.userData.holeMat = null;
		});
		list.length = 0;
	};
	try{
		if(!refSpace || !compLayersSupported(session) || !projLayer() || typeof renderer.getContext !== 'function'){
			return null;
		}
		comp = createCompLayers({ session, gl: renderer.getContext(), space: refSpace, getProjection: projLayer, onError: flat });
		planes.forEach(([m, crop])=>{
			const map = m && m.material && m.material.map;
			if(!map || !map.image || !m.geometry || !m.geometry.parameters){
				return;
			}
			m.userData.quad = comp.add(map.image);
			m.userData.flatMat = m.material;
			m.userData.holeMat = holeMaterial(map);
			list.push({ mesh: m, crop });
		});
	}catch(e){
		dispose();
		return null;   // 建不起来:照旧画
	}
	const tmp = new THREE.Matrix4();
	const parentInv = new THREE.Matrix4();
	return {
		// 每帧画之前:板的位姿(参考空间里;相机挂在父节点下时先回到父节点里)交给合成层,live 的板改挖洞
		sync(xrFrame){
			if(!comp.ok || !xrFrame){
				flat();
				return;
			}
			const parent = camera.parent || null;
			if(parent){
				parent.updateMatrixWorld();
				parentInv.copy(parent.matrixWorld).invert();
			}
			for(let i = 0; i < list.length; i += 1){
				const { mesh, crop } = list[i];
				const h = mesh.userData.quad;
				if(!mesh.visible){
					h.hide();
					continue;
				}
				mesh.updateMatrixWorld();
				const e = parent ? tmp.multiplyMatrices(parentInv, mesh.matrixWorld).elements : mesh.matrixWorld.elements;
				const g = mesh.geometry.parameters;
				h.show(quadPoseFromMatrix(e, g.width, g.height, crop ? crop() : 1));
			}
			comp.frame(xrFrame);
			for(let i = 0; i < list.length; i += 1){ punch(list[i].mesh, comp.ok && list[i].mesh.userData.quad.live); }
		},
		dispose,
	};
}
