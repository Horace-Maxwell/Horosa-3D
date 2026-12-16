// 沉浸里天文馆的名牌一组合成一次绘制。
// 为什么:宿主的名牌一个一张画布贴图、一个材质、一个网格(createTextPlane)—— 开着星官就是三百一十二个名牌,
// 每只眼每帧各一次绘制;头显实测:缺省图层 88 帧,开星官掉到 66–70 帧(主线程上的 GL 提交,显卡并不忙)。
// 做法:同一个父节点(图层组)下、同一渲染组里的名牌到 LABEL_BUNDLE_MIN 个,就把它们的画布逐个拷进共用的图集页
// (ATLAS_SIZE 见方,一页一个网格、一次绘制),每个名牌一个四边形,顶点着色器在视空间里按名牌中心铺开
// (= Babylon 的 BILLBOARDMODE_ALL:牌面始终正对眼睛、与眼睛的上方向对齐)。
//   - 宿主照旧管名牌:位置(播放时逐步重投影)、缩放(沉浸里按视角放大)、开关(图层 setEnabled、地平以下 isVisible)、
//     透明度,这里每帧照抄;字重画(简繁切换)/ 换贴图(字变宽)时重新拷进图集。
//   - 源名牌只藏不删(layerMask 0,放大镜的离屏渲染同样认它),而且等它在图集里那一块传上显卡之后才藏 —— 不会空一下。
//   - 颜色与宿主的材质同算法(Babylon 7.54 标准材质着色器):关光照时 diffuseBase = 0,
//     颜色 = clamp(自发光贴图) × 漫反射贴图 = 贴图色²;透明度 = 材质透明度 × 网格 visibility × 贴图 α²
//     (useAlphaFromDiffuseTexture 与 opacityTexture 各乘一次 α)。原先只取贴图色、比宿主亮一截。
//   - 宿主名牌的父节点(图层组)都是单位变换;Babylon 朝人转的网格不计父节点旋转,这里与 legibleLabels 都按整个父矩阵算,
//     父节点要是转了会对不上。右手坐标系的场景(Babylon 另有镜像换算)不装。
//   - 显存不翻倍:名牌在图集里就位后,源名牌那张贴图的显卡副本先释放(画布留着);要它自己画时(拆下、换块的空当)
//     按画布重建再传。图集页大小按这组名牌的总面积挑(256–2048 见方),零星几个名牌的组不占一整张 2048。
//   - 不到这个数的组(四方位牌、天极名等)照旧一个一个画。退出沉浸全部拆掉、源名牌复原。
export const LABEL_BUNDLE_MIN = 8;
export const ATLAS_SIZE = 2048;
// 块与块之间不另留空:宿主裁出来的名牌画布四周本就留着透明边(描边宽 + 8 倍纹理像素),低层 mipmap 串过去的也只是透明;
// 留空反倒让两块 1024 宽的(方位、黄道、天体名)排不进同一行,一页只装一半
export const ATLAS_PAD = 0;
// 一组名牌数目连续这么多帧不变才合成(开图层时名牌分批建、一秒左右才建完;建完一次按高矮排好装进图集,
// 不边建边装 —— 那样页数多出一倍)。等的这段时间宿主照旧一个一个画
export const STABLE_FRAMES = 20;
export const UPLOAD_EVERY = 3;         // 图集最多每这么多帧传一次(开图层时名牌分批建好,不每帧整页上传)

const SHADER = 'questLabelBundle';
const VERT = `precision highp float;
attribute vec3 position;
attribute vec2 corner;
attribute vec2 uv;
attribute float alpha;
uniform mat4 world;
uniform mat4 view;
uniform mat4 projection;
uniform float parentScale;
varying vec2 vUV;
varying float vA;
void main(void){
	vec4 c = view * world * vec4(position, 1.0);
	c.xy += corner * parentScale;
	vUV = uv;
	vA = alpha;
	gl_Position = projection * c;
}`;
const FRAG = `precision highp float;
uniform sampler2D atlas;
varying vec2 vUV;
varying float vA;
void main(void){
	vec4 t = texture2D(atlas, vUV);
	float a = t.a * t.a * vA;
	if(a < 0.002){ discard; }
	gl_FragColor = vec4(t.rgb * t.rgb, a);
}`;

const srcCanvasOf = (tex)=>{
	if(!tex){ return null; }
	try{
		const ctx = typeof tex.getContext === 'function' ? tex.getContext() : null;
		if(ctx && ctx.canvas){ return ctx.canvas; }
	}catch(e){ /* 已释放 */ }
	return tex._canvas || null;
};

// 缺省的图集页:一张带 mipmap 的动态贴图(三线性 + 各向异性,与宿主名牌一致)
function defaultAtlas(B, scene, size, n){
	// size:这一页的边长
	const texture = new B.DynamicTexture(`quest-label-atlas-${n}`, { width: size, height: size }, scene, true, B.Texture.TRILINEAR_SAMPLINGMODE);
	texture.hasAlpha = true;
	texture.anisotropicFilteringLevel = 8;
	texture.wrapU = B.Texture.CLAMP_ADDRESSMODE;
	texture.wrapV = B.Texture.CLAMP_ADDRESSMODE;
	const ctx = texture.getContext();
	return {
		texture,
		ctx,
		upload(){ texture.update(true); },
		dispose(){ texture.dispose(); },
	};
}

export function installLabelBundles(B, scene, { min = LABEL_BUNDLE_MIN, size = ATLAS_SIZE, pad = ATLAS_PAD, uploadEvery = UPLOAD_EVERY, stableFrames = STABLE_FRAMES, makeAtlas = null } = {}){
	if(!B || !scene || !B.ShaderMaterial || !B.Mesh || !B.Effect || !scene.onBeforeRenderObservable || !Array.isArray(scene.meshes)){
		return null;
	}
	if(scene.useRightHandedSystem){
		return null;
	}
	B.Effect.ShadersStore[`${SHADER}VertexShader`] = VERT;
	B.Effect.ShadersStore[`${SHADER}FragmentShader`] = FRAG;
	const PK = B.VertexBuffer.PositionKind;
	const UVK = B.VertexBuffer.UVKind;
	const BILL = B.Mesh.BILLBOARDMODE_ALL;
	const atlasOf = makeAtlas || ((n, side)=>defaultAtlas(B, scene, side, n));
	const padded = (w, h)=>(w + 2 * pad) * (h + 2 * pad);
	// 新一页的边长:按这组还没摆进去的名牌总面积挑(装得下、留四成余量的最小一档);
	// 组建好以后陆续新建的(开图层时名牌分批建)超出了当初的总面积,就一律用最大的
	const sideFor = (g, w, h)=>{
		const left = (g.hint || 0) - (g.placed || 0);
		if(g.pages.length && !(left > 0)){
			return size;
		}
		const need = Math.max(left, padded(w, h)) * 1.4;
		let side = 256;
		while(side < size && (side * side < need || side < Math.max(w, h) + 2 * pad)){ side *= 2; }
		return Math.min(side, size);
	};
	const moved = [];
	const groups = new Map();    // 父节点 → { parent, rg, pages: [], members: Set }
	const entries = new Map();   // 源名牌 → 条目
	const pending = new Set();
	const waiting = new Map();   // 还没合成的父节点 → { rg, n(名牌数), at(数目最后一次变的那一帧) }
	let pageSeq = 0;
	let frame = 0;

	const isLabel = (m)=>!!m && m.labelGlyphHeight > 0 && m.billboardMode === BILL && !!m.parent
		&& !(m.metadata && (m.metadata.questXR || m.metadata.questLabelBundle))
		&& !!(m.material && srcCanvasOf(m.material.diffuseTexture))
		&& !(m.isDisposed && m.isDisposed());
	const siblingsOf = (parent, rg)=>(typeof parent.getChildMeshes === 'function' ? parent.getChildMeshes(true) : [])
		.filter((m)=>isLabel(m) && m.renderingGroupId === rg);

	// ---- 图集页:按行(shelf)摆块 ----
	const newPage = (g, side)=>{
		pageSeq += 1;
		const atlas = atlasOf(pageSeq, side);
		const mat = new B.ShaderMaterial(`quest-label-bundle-mat-${pageSeq}`, scene, SHADER, {
			attributes: [PK, 'corner', UVK, 'alpha'],
			uniforms: ['world', 'view', 'projection', 'parentScale'],
			samplers: ['atlas'],
			needAlphaBlending: true,
		});
		mat.backFaceCulling = false;
		mat.disableDepthWrite = true;
		// 深度:与宿主名牌一样(照常深度测试、不写深度;渲染组 2 里没有写深度的)
		mat.setTexture('atlas', atlas.texture);
		mat.setFloat('parentScale', 1);
		const mesh = new B.Mesh(`quest-label-bundle-${pageSeq}`, scene);
		mesh.metadata = { questLabelBundle: true };
		mesh.isPickable = false;
		mesh.material = mat;
		mesh.parent = g.parent;
		mesh.renderingGroupId = g.rg;
		mesh.alwaysSelectAsActiveMesh = true;   // 铺满半个天空,不做视锥剔除
		mesh.isVisible = false;
		const page = { g, side, atlas, mat, mesh, shelves: [], nextY: 0, members: [], live: 0, texDirty: false, geoDirty: true, dynDirty: false, arrays: null, scale: 1 };
		g.pages.push(page);
		return page;
	};
	const dropPage = (page)=>{
		const g = page.g;
		g.pages = g.pages.filter((p)=>p !== page);
		try{ page.mesh.dispose(false, true); }catch(e){ /* 已随父节点释放 */ }
		try{ page.mat.dispose(); }catch(e){ /* 已释放 */ }
		try{ page.atlas.dispose(); }catch(e){ /* 已释放 */ }
	};
	const place = (page, w, h)=>{
		const W = w + 2 * pad;
		const H = h + 2 * pad;
		const side = page.side;
		if(W > side || H > side){
			return null;
		}
		for(let i = 0; i < page.shelves.length; i += 1){
			const s = page.shelves[i];
			if(H <= s.h && H >= s.h * 0.6 && s.x + W <= side){
				const slot = { x: s.x + pad, y: s.y + pad, w, h };
				s.x += W;
				return slot;
			}
		}
		if(page.nextY + H > side){
			return null;
		}
		const s = { y: page.nextY, h: H, x: W };
		page.shelves.push(s);
		page.nextY += H;
		return { x: pad, y: s.y + pad, w, h };
	};
	const allocate = (g, w, h)=>{
		for(let i = 0; i < g.pages.length; i += 1){
			const slot = place(g.pages[i], w, h);
			if(slot){ return { page: g.pages[i], slot }; }
		}
		const page = newPage(g, sideFor(g, w, h));
		const slot = place(page, w, h);
		if(!slot){
			if(!page.live){ dropPage(page); }
			return null;
		}
		return { page, slot };
	};

	// ---- 条目 ----
	const release = (e)=>{
		const page = e.page;
		if(!page){
			return;
		}
		e.page = null;
		page.members = page.members.filter((x)=>x !== e);
		page.live -= 1;
		page.geoDirty = true;
		if(page.live <= 0){ dropPage(page); }
	};
	const copyIn = (e)=>{
		const page = e.page;
		const c = srcCanvasOf(e.tex);
		const ctx = page.atlas.ctx;
		ctx.clearRect(e.slot.x - pad, e.slot.y - pad, e.slot.w + 2 * pad, e.slot.h + 2 * pad);
		if(c){ ctx.drawImage(c, e.slot.x, e.slot.y); }
		e.copied = !!c;
		page.texDirty = true;
	};
	// 源名牌贴图的显卡副本:图集里就位后释放(画布留着,重画照旧画在画布上,我们拷走);要它自己画时按画布重建再传
	const releaseHost = (e)=>{
		const t = e.tex;
		if(e.released || !t || !t._texture || typeof t.releaseInternalTexture !== 'function' || typeof t._getEngine !== 'function'){
			return;
		}
		t.releaseInternalTexture();
		e.released = true;
	};
	const restoreHost = (e)=>{
		if(!e.released){
			return;
		}
		e.released = false;
		const t = e.tex;
		const c = srcCanvasOf(t);
		if(!t || !c){
			return;
		}
		try{
			t._texture = t._getEngine().createDynamicTexture(c.width, c.height, t._generateMipMaps, t.samplingMode);
			(e.origUpdate || t.update).call(t, true);
		}catch(err){ /* 贴图已释放 */ }
	};
	// 换到新的一块:那块还没传上显卡之前图集里是空的 —— 这期间让源名牌照旧画
	const unseat = (e)=>{
		e.uploaded = false;
		restoreHost(e);
		if(e.hidden){
			e.hidden = false;
			e.src.layerMask = e.maskWas;
		}
	};
	// 把这个名牌(现在的贴图)摆进图集:尺寸没变就原块重拷,变了换一块
	const seat = (e)=>{
		const c = srcCanvasOf(e.tex);
		const w = c ? Number(c.width) || 0 : 0;
		const h = c ? Number(c.height) || 0 : 0;
		if(!(w > 0 && h > 0)){
			return false;
		}
		if(e.page && e.slot && e.slot.w === w && e.slot.h === h){
			copyIn(e);   // 原块重拷:传上去之前显卡里还是旧字,照旧画
			return true;
		}
		release(e);
		unseat(e);
		const got = allocate(e.g, w, h);
		if(!got){
			return false;
		}
		e.page = got.page;
		e.slot = got.slot;
		e.g.placed = (e.g.placed || 0) + padded(w, h);
		got.page.members.push(e);
		got.page.live += 1;
		got.page.geoDirty = true;
		e.verts = null;
		copyIn(e);
		return true;
	};
	const wrapTex = (e)=>{
		const tex = e.src.material && e.src.material.diffuseTexture;
		if(e.tex === tex){
			return;
		}
		if(e.tex && e.unwrapTex){ e.unwrapTex(); }
		e.released = false;   // 换下来的那张宿主已经释放了,不用(也不能)再重建
		e.tex = tex;
		e.unwrapTex = null;
		e.origUpdate = null;
		if(tex && typeof tex.update === 'function'){
			const had = Object.prototype.hasOwnProperty.call(tex, 'update');
			const orig = tex.update;
			e.origUpdate = orig;
			// 宿主重画后上传:记下要重拷;显卡副本已释放时不传(图集里那份就是要画的)
			tex.update = function update(...args){
				e.repaint = true;
				if(e.released){
					return undefined;
				}
				return orig.apply(this, args);
			};
			e.unwrapTex = ()=>{ if(had){ tex.update = orig; }else{ delete tex.update; } };
		}
	};
	const drop = (src)=>{
		const e = entries.get(src);
		if(!e){
			return;
		}
		entries.delete(src);
		if(e.unwrapTex){ e.unwrapTex(); }
		if(e.offDispose){ e.offDispose(); }
		if(!(src.isDisposed && src.isDisposed())){
			restoreHost(e);
			src.layerMask = e.maskWas;
		}
		e.g.members.delete(e);
		release(e);
		if(!e.g.members.size){
			e.g.pages.slice().forEach(dropPage);
			groups.delete(e.g.parent);
		}
	};
	const groupFor = (parent, rg)=>{
		let g = groups.get(parent);
		if(!g){
			g = { parent, rg, pages: [], members: new Set() };
			groups.set(parent, g);
		}
		return g;
	};
	const join = (src, g)=>{
		if(entries.has(src)){
			return;
		}
		const e = { src, g, page: null, slot: null, tex: null, unwrapTex: null, origUpdate: null, released: false, repaint: false, uploaded: false, copied: false, hidden: false,
			verts: null, seen: null, maskWas: src.layerMask, offDispose: null };
		wrapTex(e);
		if(src.onDisposeObservable){
			const ob = src.onDisposeObservable.add(()=>drop(src));
			e.offDispose = ()=>src.onDisposeObservable.remove(ob);
		}
		entries.set(src, e);
		g.members.add(e);
		seat(e);
	};
	const adopt = (src)=>{
		if(entries.has(src) || !isLabel(src)){
			return false;
		}
		const rg = src.renderingGroupId;
		const had = groups.get(src.parent);
		if(had){
			if(had.rg !== rg){ return false; }
			join(src, had);
			return true;
		}
		if(!waiting.has(src.parent)){ waiting.set(src.parent, { rg, n: -1, at: frame }); }
		return true;
	};
	// 等着的组:数目稳住了、够数就合成;稳住了还不够数就不等了(之后再建名牌会重新排进来)
	const settle = ()=>{
		waiting.forEach((w, parent)=>{
			if(parent.isDisposed && parent.isDisposed()){
				waiting.delete(parent);
				return;
			}
			// 整组还关着:可能是天文馆正一片一片地建(星官几百个名牌,建完才露出)。这时按「数目稳住了」去合并会合早 ——
			// 之后每来一个名牌就重传一次整张大图,显卡队列堵上几十秒(头显实测只剩一两帧)。露出来了再从头数
			if(typeof parent.isEnabled === 'function' && !parent.isEnabled()){
				w.n = -1;
				w.at = frame;
				return;
			}
			const sib = siblingsOf(parent, w.rg);
			if(sib.length !== w.n){
				w.n = sib.length;
				w.at = frame;
			}
			if(frame - w.at < stableFrames){
				return;
			}
			waiting.delete(parent);
			if(sib.length >= min){ form(parent, w.rg, sib); }
		});
	};
	const form = (parent, rg, sib)=>{
		const g = groupFor(parent, rg);
		g.hint = sib.reduce((t, m)=>{
			const c = srcCanvasOf(m.material.diffuseTexture);
			return t + (c ? padded(Number(c.width) || 0, Number(c.height) || 0) : 0);
		}, 0);
		// 高的先摆:同一行(shelf)里高矮相近,空得少
		const hOf = (m)=>{ const c = srcCanvasOf(m.material.diffuseTexture); return c ? Number(c.height) || 0 : 0; };
		sib.slice().sort((a, b)=>hOf(b) - hOf(a)).forEach((m)=>join(m, g));
	};

	// ---- 几何:一页一个网格,一个名牌四个顶点 ----
	const readVerts = (e)=>{
		const pos = e.src.getVerticesData ? e.src.getVerticesData(PK) : null;
		const uv = e.src.getVerticesData ? e.src.getVerticesData(UVK) : null;
		const idx = e.src.getIndices ? e.src.getIndices() : null;
		if(!pos || pos.length < 12 || !uv || uv.length < 8 || !idx || idx.length < 6){
			return null;
		}
		return { pos: Array.from(pos).slice(0, 12), uv: Array.from(uv).slice(0, 8), idx: Array.from(idx).slice(0, 6) };
	};
	const rebuildGeo = (page)=>{
		page.geoDirty = false;
		page.members.forEach((e)=>{ if(!e.verts){ e.verts = readVerts(e); } });
		const list = page.members.filter((e)=>e.verts);
		const n = list.length;
		page.list = list;
		if(!n){
			page.mesh.isVisible = false;
			page.arrays = null;
			return;
		}
		const center = new Float32Array(n * 12);
		const corner = new Float32Array(n * 8);
		const uv = new Float32Array(n * 8);
		const alpha = new Float32Array(n * 4);
		const idx = n * 4 <= 65535 ? new Uint16Array(n * 6) : new Uint32Array(n * 6);
		list.forEach((e, k)=>{
			const { slot } = e;
			for(let v = 0; v < 4; v += 1){
				const u0 = e.verts.uv[v * 2];
				const v0 = e.verts.uv[v * 2 + 1];
				// 图集按 invertY 上传:画布 y 向下、贴图 v 向上
				uv[(k * 4 + v) * 2] = (slot.x + u0 * slot.w) / page.side;
				uv[(k * 4 + v) * 2 + 1] = 1 - (slot.y + (1 - v0) * slot.h) / page.side;
			}
			for(let j = 0; j < 6; j += 1){ idx[k * 6 + j] = k * 4 + e.verts.idx[j]; }
			e.seen = null;
		});
		page.arrays = { center, corner, uv, alpha };
		list.forEach((e, k)=>{ writeDyn(page, e, k); });
		page.mesh.setVerticesData(PK, center, true, 3);
		page.mesh.setVerticesData('corner', corner, true, 2);
		page.mesh.setVerticesData(UVK, uv, false, 2);
		page.mesh.setVerticesData('alpha', alpha, true, 1);
		page.mesh.setIndices(idx);
		page.dynDirty = false;
		page.mesh.isVisible = true;
	};
	// 这个名牌此刻的样子:开着没有、中心、缩放、透明度;没变返回 false
	const look = (e)=>{
		const s = e.src;
		const m = s.material;
		const on = !!(e.uploaded && s.isEnabled() && s.isVisible);
		const a = on ? (Number.isFinite(m && m.alpha) ? m.alpha : 1) * (Number.isFinite(s.visibility) ? s.visibility : 1) : 0;
		const p = s.position;
		const sc = s.scaling;
		const o = e.seen;
		if(o && o.a === a && o.x === p.x && o.y === p.y && o.z === p.z && o.sx === sc.x && o.sy === sc.y){
			return false;
		}
		e.seen = { a, x: p.x, y: p.y, z: p.z, sx: sc.x, sy: sc.y };
		return true;
	};
	const writeDyn = (page, e, k)=>{
		if(!e.seen){ look(e); }
		const { center, corner, alpha } = page.arrays;
		const s = e.seen;
		for(let v = 0; v < 4; v += 1){
			const q = k * 4 + v;
			center[q * 3] = s.x; center[q * 3 + 1] = s.y; center[q * 3 + 2] = s.z;
			corner[q * 2] = e.verts.pos[v * 3] * s.sx;
			corner[q * 2 + 1] = e.verts.pos[v * 3 + 1] * s.sy;
			alpha[q] = s.a;
		}
	};

	scene.meshes.slice().forEach(adopt);
	const addObs = scene.onNewMeshAddedObservable ? scene.onNewMeshAddedObservable.add((m)=>{ pending.add(m); }) : null;

	const frameObs = scene.onBeforeRenderObservable.add(()=>{
		frame += 1;
		if(pending.size){
			// 新建的名牌:建好那一刻贴图、父节点、标记都还没挂上,下一帧再看;一帧后仍不是名牌的不再看
			Array.from(pending).forEach((m)=>{
				if(m.__questLabelSeen){
					pending.delete(m);
					adopt(m);
					return;
				}
				m.__questLabelSeen = true;
			});
		}
		if(waiting.size){ settle(); }
		groups.forEach((g)=>{
			if(!g.parent.isEnabled()){
				return;
			}
			g.members.forEach((e)=>{
				if(e.src.parent !== g.parent){ moved.push(e.src); return; }
				// 换了贴图(字变宽)/ 重画了:重新拷进图集;换贴图时牌面顶点也换了
				const tex = e.src.material && e.src.material.diffuseTexture;
				if(tex !== e.tex){
					wrapTex(e);
					e.verts = null;
					if(e.page){ e.page.geoDirty = true; }
					e.repaint = true;
				}
				if(e.repaint){
					e.repaint = false;
					seat(e);
				}
			});
			g.pages.forEach((page)=>{
				// 图集最多每 uploadEvery 帧传一次;传完了,这一页上新拷进去的名牌才算就位,源名牌这时才藏
				if(page.texDirty && frame - (page.lastUpload || -1e9) >= uploadEvery){
					page.texDirty = false;
					page.lastUpload = frame;
					page.atlas.upload();
					page.members.forEach((e)=>{
						if(!e.uploaded && e.copied){
							e.uploaded = true;
							e.seen = null;
							page.dynDirty = true;
						}
					});
				}
				if(page.geoDirty){ rebuildGeo(page); }
				// 源名牌要等这页真能画了才藏:图集那块已传、牌面顶点拿到了、着色器编译好了(头显上并行编译要好几帧,
				// 不等就整组空几帧)
				if(page.arrays && page.members.some((e)=>!e.hidden && e.uploaded && e.verts)
					&& (typeof page.mat.isReady !== 'function' || page.mat.isReady(page.mesh))){
					page.members.forEach((e)=>{
						if(!e.hidden && e.uploaded && e.verts){
							e.hidden = true;
							e.src.layerMask = 0;
							releaseHost(e);
						}
					});
				}
				if(!page.arrays){
					return;
				}
				page.list.forEach((e, k)=>{ if(look(e)){ writeDyn(page, e, k); page.dynDirty = true; } });
				if(page.dynDirty){
					page.dynDirty = false;
					page.mesh.updateVerticesData(PK, page.arrays.center, false, false);
					page.mesh.updateVerticesData('corner', page.arrays.corner, false, false);
					page.mesh.updateVerticesData('alpha', page.arrays.alpha, false, false);
				}
			});
			// 父节点的缩放(Babylon 朝人转的名牌照样乘父节点缩放)
			const w = typeof g.parent.getWorldMatrix === 'function' ? g.parent.getWorldMatrix() : null;
			const k = w && w.m ? Math.hypot(w.m[0], w.m[1], w.m[2]) || 1 : 1;
			g.pages.forEach((page)=>{ if(page.scale !== k){ page.scale = k; page.mat.setFloat('parentScale', k); } });
		});
		// 名牌换了父节点(播放时把随天转的与固定的分开,见 skyTurn):按新父节点重新合并
		if(moved.length){ moved.splice(0).map((m)=>{ drop(m); return m; }).forEach(adopt); }
	});

	return {
		get count(){ return entries.size; },
		get groupCount(){ return groups.size; },
		get pageCount(){ let n = 0; groups.forEach((g)=>{ n += g.pages.length; }); return n; },
		dispose(){
			scene.onBeforeRenderObservable.remove(frameObs);
			if(addObs){ scene.onNewMeshAddedObservable.remove(addObs); }
			pending.forEach((m)=>{ try{ delete m.__questLabelSeen; }catch(e){ /* 已释放 */ } });
			pending.clear();
			waiting.clear();
			Array.from(entries.keys()).forEach(drop);
		},
	};
}
