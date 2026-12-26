// three.js 场景在头显里的「看得清」:
//   ① 细线加粗 —— 桌面版的线全是 1 像素的 THREE.Line / LineSegments,头显的像素密度下又细又闪、几乎看不见。
//      沉浸期间给每条线配一条同形的粗线(LineSegments2,按像素定宽),原线挪到相机看不见的图层;退出原样放回。
//      线是会变的(选中链、播放轨迹逐帧改顶点、换盘整组重建):每隔几帧按顶点版本号对一次账,新线补上、删掉的跟着删。
//      桌面版本来就按像素定宽的(Line2,如相位线)不必另配,只把太细的加宽。
//   ② 透明度托底 —— 天球网格之类原本 0.16 的淡线在头显里看不出来,托到 floor 以上。
//   ③ 名牌放大 —— 小于 minDeg 视角的精灵字放大到 minDeg(最多 maxBoost 倍),原缩放记着、退出放回;
//      模块自己改了缩放(视角档切换)就以模块的新值为准。
import * as THREE from 'three';
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2';
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial';
import { fitFatLine } from './three/fatLines';

export const HIDDEN_LAYER = 31;

// 按线的画法(分段 / 折线 / 闭合)与 drawRange 把某个逐点属性摊成「每段两个端点」;位置与颜色必须同一个范围,否则颜色错位
function segmentAttr(line, attr){
	const pos = line.geometry && line.geometry.attributes && line.geometry.attributes.position;
	if(!attr || !pos || !pos.count){
		return null;
	}
	const range = line.geometry.drawRange || { start: 0, count: Infinity };
	const start = Math.max(0, range.start || 0);
	const end = Math.min(pos.count, start + (Number.isFinite(range.count) ? range.count : pos.count));
	const out = [];
	const push = (i)=>{ out.push(attr.getX(i), attr.getY(i), attr.getZ(i)); };
	if(line.isLineSegments){
		for(let i = start; i + 1 < end; i += 2){ push(i); push(i + 1); }
	}else{
		for(let i = start; i + 1 < end; i += 1){ push(i); push(i + 1); }
		if(line.isLineLoop && end - start > 2){ push(end - 1); push(start); }
	}
	return out.length ? out : null;
}

export function segmentPositions(line){
	return segmentAttr(line, line.geometry && line.geometry.attributes && line.geometry.attributes.position);
}

export function segmentColors(line){
	const col = line.geometry && line.geometry.attributes && line.geometry.attributes.color;
	if(!col || !line.material || !line.material.vertexColors){
		return null;
	}
	return segmentAttr(line, col);
}

// 透明度托底;模块有意淡到看不见的(≈0)照旧看不见
export function liftOpacity(op, floor){
	const v = Number(op);
	if(!(v >= 0)){
		return 1;
	}
	return v <= 0.02 ? v : Math.max(floor, v);
}

// 桌面版自己的粗线:平时多淡记在 userData.base(没记 = 就是现在这样)。指着一颗星时别的线会压暗 —— 先托平时的,再按同样的比例压
export function fatOpacity(op, base, floor){
	const now = Number(op);
	if(!(now >= 0)){ return 1; }
	const full = Number(base) > 0 ? Number(base) : now;
	return full > 0 ? Math.min(1, liftOpacity(full, floor) * now / full) : 0;
}

// 按像素定宽的粗线每一段两头各带半个圆帽,半透明的折线在接头处叠成一串珠子:帽子收成零长(相邻两段转得很小,看不出缺口)。
// 返回原来的着色器(退出时放回),没改 = null
export function noCaps(mat){
	const was = mat && mat.vertexShader;
	const next = typeof was === 'string' ? was.replace('offset += - dir;', '').replace('offset += dir;', '') : was;
	if(next === was){ return null; }
	mat.vertexShader = next;
	mat.needsUpdate = true;
	return was;
}

function versionOf(line){
	const g = line.geometry;
	const pos = g && g.attributes && g.attributes.position;
	const r = g && g.drawRange;
	return `${pos ? pos.version : 0}:${pos ? pos.count : 0}:${r ? r.start : 0}:${r ? r.count : 0}`;
}

// opts = { widthPx, opacityFloor, minDeg, maxBoost }
export function createLegibility(root, { widthPx = 3, opacityFloor = 0.5, minDeg = 0.85, maxBoost = 2.2 } = {}){
	const fat = new Map();      // 原线 → { mesh, mat, ver, layersMask }
	const wide = new Map();     // 桌面版自己的粗线材质 → { width, opacity(模块要的), w, o(我们写上去的) }
	const sprites = new Map();  // 精灵 → { base: {x,y}, applied: {x,y} }
	// 清点场景:调用方已经走过一遍的(sceneCare 的 lists)直接用,不再走第二遍
	const each = (list, fn)=>{
		if(list){ list.forEach(fn); return true; }
		if(!root || typeof root.traverse !== 'function'){ return false; }
		root.traverse(fn);
		return true;
	};
	const ok = typeof LineSegments2 === 'function' && typeof LineMaterial === 'function';

	const makeFat = (line)=>{
		const segs = segmentPositions(line);
		if(!segs){
			return null;
		}
		const src = line.material || {};
		const geo = new LineSegmentsGeometry();
		geo.setPositions(segs);
		const colors = segmentColors(line);
		if(colors){ geo.setColors(colors); }
		const mat = new LineMaterial({
			color: src.color ? src.color.getHex() : 0xffffff,
			linewidth: widthPx * (src.userData && src.userData.xrWidth ? src.userData.xrWidth : 1),
			transparent: true,
			opacity: liftOpacity(src.opacity, opacityFloor),
			depthTest: src.depthTest !== false,
			depthWrite: false,
			vertexColors: !!colors,
			dashed: !!src.isLineDashedMaterial,
			dashSize: src.dashSize || 1,
			gapSize: src.gapSize || 1,
			worldUnits: false,
		});
		mat.resolution.set(2000, 2000);      // 真的数每只眼、每面镜子画之前各填各的(见 fatLines)
		noCaps(mat);
		const mesh = new LineSegments2(geo, mat);
		if(src.isLineDashedMaterial && typeof mesh.computeLineDistances === 'function'){
			mesh.computeLineDistances();
		}
		mesh.renderOrder = line.renderOrder;
		mesh.frustumCulled = false;
		mesh.userData.questFat = true;
		fitFatLine(mesh);
		mesh.raycast = ()=>{};   // 粗线只是画法:拾取照旧按模块自己的对象
		return { mesh, mat, geo };
	};

	const attach = (line)=>{
		const f = makeFat(line);
		if(!f){
			return;
		}
		const layersMask = line.layers.mask;
		line.add(f.mesh);   // 跟着原线的变换与显隐走(原线被藏 / 删,粗线一起)
		line.layers.set(HIDDEN_LAYER);
		fat.set(line, { ...f, ver: versionOf(line), layersMask });
	};

	const detach = (line, entry)=>{
		if(entry.mesh.parent){ entry.mesh.parent.remove(entry.mesh); }
		entry.geo.dispose();
		entry.mat.dispose();
		if(line.layers){ line.layers.mask = entry.layersMask; }
		fat.delete(line);
	};

	// 对一次账:新线配粗线、顶点变了的重建、已离开场景的收掉;返回新配的条数
	const syncLines = (list)=>{
		if(!ok){
			return 0;
		}
		let added = 0;
		const seen = new Set();
		const walked = each(list, (o)=>{
			if(!o.isLine || o.userData.questFat || o.isLineSegments2 || o.isLine2){
				return;
			}
			seen.add(o);
			const e = fat.get(o);
			if(!e){
				attach(o);
				added += 1;
				return;
			}
			// 颜色 / 透明度随模块改(选中高亮、淡入淡出):跟上
			const src = o.material || {};
			if(src.color){ e.mat.color.copy(src.color); }
			const op = liftOpacity(src.opacity, opacityFloor);
			if(Math.abs(e.mat.opacity - op) > 1e-3){ e.mat.opacity = op; }
			e.mat.visible = src.visible !== false;
			const v = versionOf(o);
			if(v !== e.ver){
				const segs = segmentPositions(o);
				if(segs){
					e.geo.dispose();
					const geo = new LineSegmentsGeometry();
					geo.setPositions(segs);
					const colors = segmentColors(o);
					if(colors){ geo.setColors(colors); }
					e.mesh.geometry = geo;
					e.geo = geo;
					if(src.isLineDashedMaterial && typeof e.mesh.computeLineDistances === 'function'){ e.mesh.computeLineDistances(); }
				}
				e.ver = v;
			}
		});
		if(!walked){ return 0; }
		fat.forEach((e, line)=>{
			if(!seen.has(line)){
				detach(line, e);
			}
		});
		return added;
	};

	// 桌面版自己的粗线:太细的加宽、太淡的托亮。模块随时会重写线宽与透明度,写过的就以它的新值为准再托一次
	const syncWide = (list)=>{
		const seen = new Set();
		const walked = each(list, (o)=>{
			const m = (o.isLineSegments2 || o.isLine2) && !(o.userData && o.userData.questFat) ? o.material : null;
			if(!m || seen.has(m)){
				return;
			}
			seen.add(m);
			let e = wide.get(m);
			if(!e){ e = { width: m.linewidth, opacity: m.opacity, w: NaN, o: NaN, vert: noCaps(m) }; wide.set(m, e); }
			if(m.linewidth !== e.w){ e.width = m.linewidth; }
			if(m.opacity !== e.o){ e.opacity = m.opacity; }
			const data = m.userData || {};
			m.linewidth = Math.max(Number(e.width) || 0, widthPx * (data.xrWidth || 1));
			m.opacity = fatOpacity(e.opacity, data.base, opacityFloor);
			e.w = m.linewidth;      // 读回来的:材质里存的可能与写进去的差一点点
			e.o = m.opacity;
		});
		if(walked){ wide.forEach((e, m)=>{ if(!seen.has(m)){ wide.delete(m); } }); }
		return wide.size;
	};

	const syncSprites = (eye, list)=>{
		if(!eye){
			return 0;
		}
		let n = 0;
		const wp = new THREE.Vector3();
		const ws = new THREE.Vector3();
		const seen = new Set();
		const walked = each(list, (o)=>{
			if(!o.isSprite || !o.scale){
				return;
			}
			seen.add(o);
			if(!o.visible){
				return;
			}
			let e = sprites.get(o);
			if(!e || Math.abs(o.scale.x - e.applied.x) > 1e-9 || Math.abs(o.scale.y - e.applied.y) > 1e-9){
				// 第一次见,或模块自己改过缩放:以当前值为底
				e = { base: { x: o.scale.x, y: o.scale.y }, applied: { x: o.scale.x, y: o.scale.y } };
				sprites.set(o, e);
			}
			o.getWorldPosition(wp);
			o.getWorldScale(ws);
			const d = wp.distanceTo(eye);
			if(!(d > 0)){
				return;
			}
			// 世界里的字高 = 当前世界缩放 y;按底值折算出不放大时的字高
			const k0 = o.scale.y !== 0 ? e.base.y / o.scale.y : 1;
			const h0 = Math.abs(ws.y * k0);
			const deg = Math.atan2(h0, d) * 180 / Math.PI;
			const k = deg > 0 && deg < minDeg ? Math.min(maxBoost, minDeg / deg) : 1;
			const nx = e.base.x * k;
			const ny = e.base.y * k;
			if(Math.abs(o.scale.x - nx) > 1e-9 || Math.abs(o.scale.y - ny) > 1e-9){
				o.scale.x = nx;
				o.scale.y = ny;
			}
			e.applied = { x: nx, y: ny };
			if(k > 1){ n += 1; }
		});
		if(walked){ sprites.forEach((e, o)=>{ if(!seen.has(o)){ sprites.delete(o); } }); }
		return n;
	};

	const restore = ()=>{
		fat.forEach((e, line)=>detach(line, e));
		sprites.forEach((e, o)=>{
			if(o.scale && Math.abs(o.scale.x - e.applied.x) < 1e-9 && Math.abs(o.scale.y - e.applied.y) < 1e-9){
				o.scale.x = e.base.x;
				o.scale.y = e.base.y;
			}
		});
		sprites.clear();
		wide.forEach((e, m)=>{
			if(m.linewidth === e.w){ m.linewidth = e.width; }
			if(m.opacity === e.o){ m.opacity = e.opacity; }
			if(e.vert){ m.vertexShader = e.vert; m.needsUpdate = true; }
		});
		wide.clear();
	};

	return { syncLines, syncWide, syncSprites, restore, get count(){ return fat.size; } };
}
