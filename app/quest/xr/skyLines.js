// 沉浸里天文馆的连线 / 网格线换成有宽度的带子,星点放大。
// 为什么:天文馆的线是 1 像素的 GL 细线(WebGL 画不了更宽的线),星点是 1.2 像素的点;头显画面经镜片畸变重采样后,
// 不到一个像素宽的线断成一截一截的虚线,星点忽明忽暗、发糊。平面画面不受影响(本模块只在沉浸期间装上)。
// 做法:每条线(LinesMesh)挂一条带子子网格 —— 随它显隐(setEnabled 经父节点、isVisible 每帧照抄)、随它的父节点变换;带子贴着天球、朝向球心(人站在球心),
//   宽度按视角算(LINE_WIDTH_DEG),远近一样粗;源线只藏不删(layerMask 置 0)。源线顶点一更新(播放 / 换时刻的重投影)带子跟着重算,
//   颜色、透明度每帧照抄源线(网格随视场淡出等)。放大镜里按镜头的放大倍率收窄,不会放大成粗条。
//   退出沉浸时全部拆掉、源线与星点复原。
import { XR_RENDER_SCALE } from './xrSupport';

export const LINE_WIDTH_DEG = 0.1;     // 约 2.5 个屏幕像素(头显原生分辨率下)
export const LINE_ALPHA_GAIN = 1;      // 透明度照抄源线:带子已比细线宽两倍多,再提透明度连线就抢过星星了
// 星点(渲染像素):屏幕上约 2.4 个像素,重采样后不再忽明忽暗。沉浸按 XR_RENDER_SCALE 超采样渲染,
// 点的像素数跟着乘上去(不乘的话超采样后星点反而缩到 1.6 个屏幕像素,更难看清)
export const STAR_POINT_PX = 2.4 * XR_RENDER_SCALE;
// 放大镜收窄的基准:镜头视场窄于 20° 才开始按倍率收窄(头显的眼睛相机视场远大于此,不受影响)
export const LENS_REF_P11 = 1 / Math.tan(10 * Math.PI / 180);

const SHADER = 'questSkyLine';
const VERT = `precision highp float;
attribute vec3 position;
attribute vec3 side;
uniform mat4 world;
uniform mat4 view;
uniform mat4 projection;
uniform float refP11;
void main(void){
	float k = min(1.0, refP11 / max(projection[1][1], 1e-4));
	gl_Position = projection * view * world * vec4(position + side * k, 1.0);
}`;
const FRAG = `precision highp float;
uniform vec3 color;
uniform float alpha;
void main(void){
	gl_FragColor = vec4(color, alpha);
}`;
// 合并的带子(一组线一个网格):颜色、透明度逐顶点带着
const SHADER_MERGED = 'questSkyLineMerged';
const VERT_MERGED = `precision highp float;
attribute vec3 position;
attribute vec3 side;
attribute vec4 rgba;
uniform mat4 world;
uniform mat4 view;
uniform mat4 projection;
uniform float refP11;
varying vec4 vRgba;
void main(void){
	float k = min(1.0, refP11 / max(projection[1][1], 1e-4));
	vRgba = rgba;
	gl_Position = projection * view * world * vec4(position + side * k, 1.0);
}`;
const FRAG_MERGED = `precision highp float;
varying vec4 vRgba;
void main(void){
	gl_FragColor = vRgba;
}`;
// 同一个父节点下的线到这么多条就合成一个网格画(一条线一个网格 = 每只眼一次绘制调用:
// 天文馆「星官」一层一千一百多条单段线,头显实测开着只剩 30 帧)。少于这个数(参考圈、天极十字线这类)照旧一条一个
export const BUNDLE_MIN = 8;

// 一段线(a → b,a / b 是 positions 里的顶点序号)的带子四个顶点:位置 + 侧向偏移
// (贴着以原点为心的球面、垂直于线段;半宽按视角 × 到球心的距离)。直接写进 out / sides 的第 o 位起,不另分配
export function ribbonSegment(positions, a, b, halfAngle, out, sides, o){
	const ax = positions[a * 3], ay = positions[a * 3 + 1], az = positions[a * 3 + 2];
	const bx = positions[b * 3], by = positions[b * 3 + 1], bz = positions[b * 3 + 2];
	const mx = (ax + bx) / 2, my = (ay + by) / 2, mz = (az + bz) / 2;
	const dx = bx - ax, dy = by - ay, dz = bz - az;
	// 侧向 = 线段方向 × 径向;径向线(从球心看过去只是一个点)退而取线段方向 × 竖直,竖直的径向线再取 × 东西向
	let sx = dy * mz - dz * my;
	let sy = dz * mx - dx * mz;
	let sz = dx * my - dy * mx;
	let sl = Math.hypot(sx, sy, sz);
	if(sl < 1e-9){
		sx = -dz; sy = 0; sz = dx;
		sl = Math.hypot(sx, sz);
	}
	if(sl < 1e-9){
		sx = dy; sy = -dx; sz = 0;
		sl = Math.hypot(sx, sy);
	}
	const half = sl > 1e-9 ? Math.tan(halfAngle) * Math.hypot(mx, my, mz) / sl : 0;
	sx *= half; sy *= half; sz *= half;
	for(let i = 0; i < 4; i += 1){
		const q = o + i * 3;
		const end = i < 2 ? 0 : 1;
		const sg = i % 2 === 0 ? 1 : -1;
		out[q] = end ? bx : ax;
		out[q + 1] = end ? by : ay;
		out[q + 2] = end ? bz : az;
		sides[q] = sx * sg;
		sides[q + 1] = sy * sg;
		sides[q + 2] = sz * sg;
	}
}

// 源线的顶点 + 索引(成对:每两个一段)→ 带子的 { positions, sides, indices }。
// 传 into(上次的结果,段数相同)就原地重算、不另分配 —— 播放时每帧都重投影,几百条线逐帧分配会卡
export function buildRibbon(positions, indices, widthDeg = LINE_WIDTH_DEG, into = null){
	const segs = Math.floor((indices ? indices.length : 0) / 2);
	const reuse = into && into.positions && into.positions.length === segs * 12;
	const pos = reuse ? into.positions : new Float32Array(segs * 12);
	const sides = reuse ? into.sides : new Float32Array(segs * 12);
	let idx = reuse ? into.indices : null;
	const halfAngle = widthDeg / 2 * Math.PI / 180;
	for(let k = 0; k < segs; k += 1){
		ribbonSegment(positions, indices[k * 2], indices[k * 2 + 1], halfAngle, pos, sides, k * 12);
	}
	if(!idx){
		idx = segs * 4 <= 65535 ? new Uint16Array(segs * 6) : new Uint32Array(segs * 6);
		for(let k = 0; k < segs; k += 1){
			const v = k * 4, j = k * 6;
			idx[j] = v; idx[j + 1] = v + 1; idx[j + 2] = v + 2;
			idx[j + 3] = v + 2; idx[j + 4] = v + 1; idx[j + 5] = v + 3;
		}
	}
	return { positions: pos, sides, indices: idx };
}

// 装上;返回 { dispose() } 或 null(没有 Babylon / 着色器不可用 —— 那就照旧细线)
//   getStarMesh():当前星点云网格(会重建,每帧取)
export function installSkyLines(B, scene, { getStarMesh = null, widthDeg = LINE_WIDTH_DEG, alphaGain = LINE_ALPHA_GAIN, pointPx = STAR_POINT_PX } = {}){
	if(!B || !scene || !B.ShaderMaterial || !B.Mesh || !B.LinesMesh || !B.Effect || !scene.onBeforeRenderObservable){
		return null;
	}
	B.Effect.ShadersStore[`${SHADER}VertexShader`] = VERT;
	B.Effect.ShadersStore[`${SHADER}FragmentShader`] = FRAG;
	B.Effect.ShadersStore[`${SHADER_MERGED}VertexShader`] = VERT_MERGED;
	B.Effect.ShadersStore[`${SHADER_MERGED}FragmentShader`] = FRAG_MERGED;
	const PK = B.VertexBuffer.PositionKind;
	const entries = new Map();   // 源线 → { ribbon, mat, dirty, ... }(合并的:{ bundle, ... },没有自己的 ribbon / mat)
	const bundles = new Map();   // 父节点 → { parent, mesh, mat, members: Set<entry>, dirty, quads }
	const pending = new Set();
	let seq = 0;

	const wanted = (m)=>m instanceof B.LinesMesh && !m.useVertexColor && !(m.metadata && (m.metadata.questXR || m.metadata.questSkyLine))
		&& !(m.isDisposed && m.isDisposed());

	const dropBundle = (b)=>{
		bundles.delete(b.parent);
		try{ b.mesh.dispose(false, true); }catch(err){ /* 已随父节点释放 */ }
		try{ b.mat.dispose(); }catch(err){ /* 已释放 */ }
	};
	const drop = (src)=>{
		const e = entries.get(src);
		if(!e){
			return;
		}
		entries.delete(src);
		if(e.ownUpdate){ src.updateVerticesData = e.ownUpdate; }else{ delete src.updateVerticesData; }
		if(e.offDispose){ e.offDispose(); }
		if(!(src.isDisposed && src.isDisposed())){
			src.layerMask = e.maskWas;
		}
		if(e.bundle){
			e.bundle.members.delete(e);
			e.bundle.dirty = true;
			e.bundle.geo = true;
			if(!e.bundle.members.size){ dropBundle(e.bundle); }
			return;
		}
		try{ e.ribbon.dispose(false, true); }catch(err){ /* 已随源线释放 */ }
		try{ e.mat.dispose(); }catch(err){ /* 已释放 */ }
	};

	// 能合并的线:挂在父节点下、自身没有变换(顶点就是父节点坐标)、不是宿主按标记单独开关的天极十字线
	const mergeable = (src)=>{
		const p = src.position;
		const sc = src.scaling;
		const q = src.rotationQuaternion;
		const r = src.rotation;
		return !!src.parent && !(src.metadata && src.metadata.poleId)
			&& (!p || (p.x === 0 && p.y === 0 && p.z === 0))
			&& (!sc || (sc.x === 1 && sc.y === 1 && sc.z === 1))
			&& (!q || (q.x === 0 && q.y === 0 && q.z === 0))
			&& (!r || (r.x === 0 && r.y === 0 && r.z === 0));
	};
	// 合成一个网格只能在一个渲染组里画:只并同组的(组不同的照旧一条一个)
	const siblingsOf = (parent, rg)=>(typeof parent.getChildMeshes === 'function' ? parent.getChildMeshes(true) : []).filter((m)=>wanted(m) && mergeable(m) && m.renderingGroupId === rg);
	const bundleFor = (parent, rg)=>{
		let b = bundles.get(parent);
		if(b){
			return b;
		}
		seq += 1;
		const mat = new B.ShaderMaterial(`quest-skyline-bundle-mat-${seq}`, scene, SHADER_MERGED, {
			attributes: [PK, 'side', 'rgba'],
			uniforms: ['world', 'view', 'projection', 'refP11'],
			needAlphaBlending: true,
		});
		mat.backFaceCulling = false;
		mat.disableDepthWrite = true;
		mat.setFloat('refP11', LENS_REF_P11);
		const mesh = new B.Mesh(`quest-skyline-bundle-${seq}`, scene);
		mesh.metadata = { questSkyLine: true, bundle: true };
		mesh.isPickable = false;
		mesh.material = mat;
		mesh.parent = parent;
		mesh.alwaysSelectAsActiveMesh = true;   // 铺满半个天空,不做视锥剔除(省得每次重算包围盒)
		mesh.renderingGroupId = rg;
		// geo:有线的顶点变了 / 有线开关了(要重拼位置);只有颜色透明度变了时只重写逐顶点颜色
		b = { parent, rg, mesh, mat, members: new Set(), dirty: true, geo: true, quads: -1, pos: null, sides: null, rgba: null };
		bundles.set(parent, b);
		return b;
	};
	// 把一组线拼成一个网格:只拼开着、看得见的;每条线的带子先按自己的顶点算(没变的沿用上次的)。
	// 段数不变就原地改写同一份数组(播放时每一步都重投影,不逐步分配);只是颜色 / 透明度变了只重写逐顶点颜色
	const fillRgba = (b, parts)=>{
		let o = 0;
		parts.forEach((e)=>{
			const { r, g, bl, a } = e.seen;
			const n = e.buf.positions.length / 3;
			for(let i = 0; i < n; i += 1){
				const q = (o + i) * 4;
				b.rgba[q] = r; b.rgba[q + 1] = g; b.rgba[q + 2] = bl; b.rgba[q + 3] = a;
			}
			o += n;
		});
	};
	const rebuildBundle = (b)=>{
		b.dirty = false;
		const parts = [];
		let quads = 0;
		b.members.forEach((e)=>{
			if(!e.seen || !e.seen.on){
				return;
			}
			if(e.dirty || !e.buf){
				e.dirty = false;
				e.buf = buildRibbon(e.src.getVerticesData(PK) || [], e.src.getIndices() || [], widthDeg, e.buf);
			}
			parts.push(e);
			quads += e.buf.positions.length / 12;
		});
		const resized = quads !== b.quads;
		if(resized){
			b.pos = new Float32Array(quads * 12);
			b.sides = new Float32Array(quads * 12);
			b.rgba = new Float32Array(quads * 16);
		}
		const geo = b.geo || resized;
		b.geo = false;
		if(geo){
			let o = 0;
			parts.forEach((e)=>{
				b.pos.set(e.buf.positions, o);
				b.sides.set(e.buf.sides, o);
				o += e.buf.positions.length;
			});
		}
		fillRgba(b, parts);
		if(resized){
			b.quads = quads;
			const idx = quads * 4 <= 65535 ? new Uint16Array(quads * 6) : new Uint32Array(quads * 6);
			for(let k = 0; k < quads; k += 1){
				const v = k * 4, j = k * 6;
				idx[j] = v; idx[j + 1] = v + 1; idx[j + 2] = v + 2;
				idx[j + 3] = v + 2; idx[j + 4] = v + 1; idx[j + 5] = v + 3;
			}
			b.mesh.setVerticesData(PK, b.pos, true);
			b.mesh.setVerticesData('side', b.sides, true, 3);
			b.mesh.setVerticesData('rgba', b.rgba, true, 4);
			b.mesh.setIndices(idx);
		}else if(quads){
			if(geo){
				b.mesh.updateVerticesData(PK, b.pos, false, false);
				b.mesh.updateVerticesData('side', b.sides, false, false);
			}
			b.mesh.updateVerticesData('rgba', b.rgba, false, false);
		}
		b.mesh.isVisible = quads > 0;
	};
	// 一条线现在的样子(开没开、看不看得见、颜色、透明度);与上次不同 → 这组要重拼
	const look = (e)=>{
		const src = e.src;
		const c = src.color;
		const on = src.isEnabled() && src.isVisible !== false;
		const r = c ? c.r : 1;
		const g = c ? c.g : 1;
		const bl = c ? c.b : 1;
		const a = Math.min(1, (Number.isFinite(src.alpha) ? src.alpha : 1) * alphaGain);
		const s0 = e.seen;
		if(s0 && s0.on === on && s0.r === r && s0.g === g && s0.bl === bl && s0.a === a){
			return false;
		}
		if(!s0 || s0.on !== on){ e.bundle.geo = true; }   // 开关变了:段数 / 位置要重拼
		e.seen = { on, r, g, bl, a };
		return true;
	};
	// 已经一条一个挂了带子的兄弟线,这组够数了:并进来(拆掉各自的带子)
	const joinBundle = (e, b)=>{
		if(e.ribbon){
			try{ e.ribbon.dispose(false, true); }catch(err){ /* 已释放 */ }
			try{ e.mat.dispose(); }catch(err){ /* 已释放 */ }
			e.ribbon = null;
			e.mat = null;
			e.buf = null;
			e.dirty = true;
		}
		e.bundle = b;
		e.seen = null;
		b.members.add(e);
		b.dirty = true;
		b.geo = true;
	};

	const rebuild = (e)=>{
		e.dirty = false;
		const pos = e.src.getVerticesData(PK);
		const idx = e.src.getIndices();
		const r = buildRibbon(pos || [], idx || [], widthDeg, e.buf);
		const n = r.positions.length / 3;
		const fresh = !e.buf || r.positions !== e.buf.positions;   // 段数变了才另分配(要重设顶点缓冲与索引)
		if(fresh){
			e.count = n;
			e.ribbon.setVerticesData(PK, r.positions, true);
			e.ribbon.setVerticesData('side', r.sides, true, 3);
			e.ribbon.setIndices(r.indices);
		}else if(n){
			e.ribbon.updateVerticesData(PK, r.positions, true, false);
			e.ribbon.updateVerticesData('side', r.sides, false, false);
		}
		e.buf = r;
	};

	const hook = (src, e)=>{
		// 源线顶点更新(重投影快 / 慢两条路、CreateLines 复用实例都走这里)→ 带子下一帧重算
		if(Object.prototype.hasOwnProperty.call(src, 'updateVerticesData')){ e.ownUpdate = src.updateVerticesData; }
		const orig = src.updateVerticesData;
		src.updateVerticesData = function(kind, ...rest){
			const out = orig.call(this, kind, ...rest);
			if(kind === PK){
				e.dirty = true;
				if(e.bundle){ e.bundle.dirty = true; e.bundle.geo = true; }
			}
			return out;
		};
		if(src.onDisposeObservable){
			const ob = src.onDisposeObservable.add(()=>drop(src));
			e.offDispose = ()=>src.onDisposeObservable.remove(ob);
		}
		src.layerMask = 0;
		entries.set(src, e);
	};

	const adopt = (src)=>{
		if(entries.has(src) || !wanted(src) || !src.getTotalVertices || src.getTotalVertices() < 2){
			return false;
		}
		if(mergeable(src)){
			// 这组已经合并了:直接并进来;还没有:够数了就建组,并把先前一条一个挂上的兄弟线也并进来
			const rg = src.renderingGroupId;
			const had = bundles.get(src.parent);
			const sib = had ? null : siblingsOf(src.parent, rg);
			if((had && had.rg === rg) || (!had && sib.length >= BUNDLE_MIN)){
				const b = bundleFor(src.parent, rg);
				const e = { src, bundle: null, ribbon: null, mat: null, dirty: true, buf: null, seen: null, maskWas: src.layerMask, ownUpdate: null, offDispose: null };
				hook(src, e);
				joinBundle(e, b);
				(sib || []).forEach((m)=>{ const o = entries.get(m); if(o && !o.bundle){ joinBundle(o, b); } });
				return true;
			}
		}
		seq += 1;
		const mat = new B.ShaderMaterial(`quest-skyline-mat-${seq}`, scene, SHADER, {
			attributes: [PK, 'side'],
			uniforms: ['world', 'view', 'projection', 'color', 'alpha', 'refP11'],
			needAlphaBlending: true,
		});
		mat.backFaceCulling = false;
		mat.disableDepthWrite = true;
		mat.setFloat('refP11', LENS_REF_P11);
		const ribbon = new B.Mesh(`quest-skyline-${seq}`, scene);
		// 天极十字线:宿主按 poleId(没有就按名字)分天赤极 / 黄极 / 银极开关整组子网格,带子也在里面 —— 带上同一个标记
		const poleTag = (src.metadata && src.metadata.poleId) || src.name || '';
		ribbon.metadata = { questSkyLine: true, poleId: poleTag };
		ribbon.isPickable = false;
		ribbon.material = mat;
		ribbon.parent = src;   // 随源线的变换与显隐(setEnabled 由父节点传下来)
		const e = { src, bundle: null, ribbon, mat, dirty: true, count: -1, buf: null, maskWas: src.layerMask, color: null, alpha: NaN, ownUpdate: null, offDispose: null };
		// 源线只藏不删。不动 isVisible:宿主每帧按「在不在地平以下」改它(天极十字线等),改了会被写回来;
		// 那个 isVisible 反过来每帧照抄给带子(见帧循环)。layerMask 0 = 哪台相机都不画(放大镜的渲染目标同样认它)
		hook(src, e);
		return true;
	};

	// 场景里已有的线 + 之后新建的线(开图层、全量刷新重建):新建那一刻顶点还没写,下一帧再收
	scene.meshes.slice().forEach(adopt);
	const addObs = scene.onNewMeshAddedObservable ? scene.onNewMeshAddedObservable.add((m)=>{ if(m instanceof B.LinesMesh){ pending.add(m); } }) : null;

	const moved = [];
	const pointWas = new Map();   // 星点材质 → 原来的点大小
	const frameObs = scene.onBeforeRenderObservable.add(()=>{
		if(pending.size){
			Array.from(pending).forEach((m)=>{
				// 收下了 / 已释放 / 不归我们管(带顶点色、沉浸自己的线 —— 标记在建好后当拍就写上了)的都不再看;
			// 归我们管但顶点还没写的留到下一帧
			// (装上时已收的线,Babylon 晚到的「新网格」通知也会把它送进来 —— 一并移出)
			if(entries.has(m) || adopt(m) || !wanted(m)){ pending.delete(m); }
			});
		}
		// 合并的组:父节点关着整组跳过;开着就逐条看样子变没变,变了(或顶点更新了)整组重拼一次
		bundles.forEach((b)=>{
			if(!b.parent.isEnabled()){
				return;
			}
			b.members.forEach((e)=>{ if(e.src.parent !== b.parent){ moved.push(e.src); }else if(look(e)){ b.dirty = true; } });
			if(b.dirty){ rebuildBundle(b); }
		});
		// 线换了父节点(播放时把随天转的与固定的分开,见 skyTurn):按新父节点重新合并
		if(moved.length){ moved.splice(0).map((m)=>{ drop(m); return m; }).forEach((m)=>{ if(!adopt(m)){ pending.add(m); } }); }
		entries.forEach((e)=>{
			// 关着的图层不重算不照抄:dirty 留着,开回来那一帧补上
			if(e.bundle || !e.src.isEnabled()){
				return;
			}
			if(e.dirty){ rebuild(e); }
			const c = e.src.color;
			if(c && (!e.color || !e.color.equals(c))){
				e.color = c.clone();
				e.mat.setColor3('color', c);
			}
			const a = Math.min(1, (Number.isFinite(e.src.alpha) ? e.src.alpha : 1) * alphaGain);
			if(a !== e.alpha){
				e.alpha = a;
				e.mat.setFloat('alpha', a);
			}
			if(e.ribbon.renderingGroupId !== e.src.renderingGroupId){ e.ribbon.renderingGroupId = e.src.renderingGroupId; }
			if(e.ribbon.isVisible !== e.src.isVisible){ e.ribbon.isVisible = e.src.isVisible; }
		});
		const sm = getStarMesh ? getStarMesh() : null;
		const m = sm && sm.material;
		if(m && Number.isFinite(m.pointSize) && m.pointSize !== pointPx){
			if(!pointWas.has(m)){ pointWas.set(m, m.pointSize); }
			m.pointSize = pointPx;
		}
	});

	return {
		get count(){ return entries.size; },
		get bundleCount(){ return bundles.size; },
		get pendingCount(){ return pending.size; },
		dispose(){
			scene.onBeforeRenderObservable.remove(frameObs);
			if(addObs){ scene.onNewMeshAddedObservable.remove(addObs); }
			pending.clear();
			Array.from(entries.keys()).forEach(drop);
			pointWas.forEach((v, m)=>{ try{ m.pointSize = v; }catch(e){ /* 已释放 */ } });
			pointWas.clear();
		},
	};
}
