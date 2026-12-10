// 沉浸里天文馆的连线 / 网格线换成有宽度的带子,星点放大。
// 为什么:天文馆的线是 1 像素的 GL 细线(WebGL 画不了更宽的线),星点是 1.2 像素的点;头显画面经镜片畸变重采样后,
// 不到一个像素宽的线断成一截一截的虚线,星点忽明忽暗、发糊。平面画面不受影响(本模块只在沉浸期间装上)。
// 做法:每条线(LinesMesh)挂一条带子子网格 —— 随它显隐(setEnabled 经父节点、isVisible 每帧照抄)、随它的父节点变换;带子贴着天球、朝向球心(人站在球心),
//   宽度按视角算(LINE_WIDTH_DEG),远近一样粗;源线只藏不删(layerMask 置 0)。源线顶点一更新(播放 / 换时刻的重投影)带子跟着重算,
//   颜色、透明度每帧照抄源线(网格随视场淡出等)。放大镜里按镜头的放大倍率收窄,不会放大成粗条。
//   退出沉浸时全部拆掉、源线与星点复原。
export const LINE_WIDTH_DEG = 0.1;     // 约 2.5 个屏幕像素(头显原生分辨率下)
export const LINE_ALPHA_GAIN = 1;      // 透明度照抄源线:带子已比细线宽两倍多,再提透明度连线就抢过星星了
export const STAR_POINT_PX = 2.4;      // 星点(像素):过两个像素,重采样后不再忽明忽暗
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
	const PK = B.VertexBuffer.PositionKind;
	const entries = new Map();   // 源线 → { ribbon, mat, dirty, ... }
	const pending = new Set();
	let seq = 0;

	const wanted = (m)=>m instanceof B.LinesMesh && !m.useVertexColor && !(m.metadata && (m.metadata.questXR || m.metadata.questSkyLine))
		&& !(m.isDisposed && m.isDisposed());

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
		try{ e.ribbon.dispose(false, true); }catch(err){ /* 已随源线释放 */ }
		try{ e.mat.dispose(); }catch(err){ /* 已释放 */ }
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

	const adopt = (src)=>{
		if(entries.has(src) || !wanted(src) || !src.getTotalVertices || src.getTotalVertices() < 2){
			return false;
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
		const e = { src, ribbon, mat, dirty: true, count: -1, buf: null, maskWas: src.layerMask, color: null, alpha: NaN, ownUpdate: null, offDispose: null };
		// 源线顶点更新(重投影快 / 慢两条路、CreateLines 复用实例都走这里)→ 带子下一帧重算
		if(Object.prototype.hasOwnProperty.call(src, 'updateVerticesData')){ e.ownUpdate = src.updateVerticesData; }
		const orig = src.updateVerticesData;
		src.updateVerticesData = function(kind, ...rest){
			const out = orig.call(this, kind, ...rest);
			if(kind === PK){ e.dirty = true; }
			return out;
		};
		if(src.onDisposeObservable){
			const ob = src.onDisposeObservable.add(()=>drop(src));
			e.offDispose = ()=>src.onDisposeObservable.remove(ob);
		}
		// 源线只藏不删。不动 isVisible:宿主每帧按「在不在地平以下」改它(天极十字线等),改了会被写回来;
		// 那个 isVisible 反过来每帧照抄给带子(见帧循环)。layerMask 0 = 哪台相机都不画(放大镜的渲染目标同样认它)
		src.layerMask = 0;
		entries.set(src, e);
		return true;
	};

	// 场景里已有的线 + 之后新建的线(开图层、全量刷新重建):新建那一刻顶点还没写,下一帧再收
	scene.meshes.slice().forEach(adopt);
	const addObs = scene.onNewMeshAddedObservable ? scene.onNewMeshAddedObservable.add((m)=>{ if(m instanceof B.LinesMesh){ pending.add(m); } }) : null;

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
		entries.forEach((e)=>{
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
