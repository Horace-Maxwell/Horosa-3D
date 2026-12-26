// 头一帧要画的先备好:着色器编好、连好,贴图与顶点传上显卡,再照头显那样的画布真画一回。
// 全放在加载画面后面、照它的节拍一小步一小步做(见 pace.js)。不备的话,这些全挤在换好模块的头一帧里:头显实测停两三百毫秒。
import * as THREE from 'three';
import { createPace } from './pace';

const LINK_MS = 1000, POLL_MS = 16;
const BRISK_MS = 600;                   // 没有加载画面 = 从平面上点进来的:浏览器只认刚点的那几秒,等不起
const GROUPS = 4, MOST = 24;            // 分几回画,一回最多几样
const HUGE = 1024 * 1024;               // 像素。眼下藏着的东西带着这么大的贴图:只编着色器,贴图等用到再传(显存)
const LAYER = 30;                       // 只画这一组:借一个没人用的图层(31 归「藏着的原线」用)
const SIDE = 32;

// ---------- 着色器出错要不要逐个问 ----------
// three 每个着色器头一回用时要问三份日志,头显上问一回就等显卡一回。编没编成由下面的 warmUp 问一句就够。地址带 ?shaderlog=1 照旧全问(查错用)
const wantsLog = ()=>{ try{ return new URLSearchParams(window.location.search).has('shaderlog'); }catch(e){ return false; } };
/** 返回放回去的函数 */
export function quietShaders(renderer){
	const d = renderer && renderer.debug;
	if(!d){ return ()=>{}; }
	if(wantsLog()){ d.checkShaderErrors = true; return ()=>{}; }      // 桌面版的引擎在正式版里自己关着
	const was = d.checkShaderErrors;
	d.checkShaderErrors = false;
	return ()=>{ d.checkShaderErrors = was; };
}

// ---------- 各向异性最多几倍 ----------
// 同一台机器答案不变,头显上问一回却要等显卡近十毫秒,而每个模块各有各的渲染器、各问一回:整页只问一次
let aniso = 0;
export function maxAniso(renderer){
	const cap = renderer && renderer.capabilities;
	if(!cap || typeof cap.getMaxAnisotropy !== 'function'){ return 1; }
	if(!aniso){ aniso = cap.getMaxAnisotropy() || 0; } else { const n = aniso; cap.getMaxAnisotropy = ()=>n; }
	return aniso || 1;
}

// ---------- 备料 ----------
const drawable = (o)=>!!(o.isMesh || o.isPoints || o.isLine || o.isSprite) && !!o.material && !!o.geometry;
const matsOf = (o)=>(Array.isArray(o.material) ? o.material : [o.material]);
const sizeOf = (t)=>{ const i = t.image; return i ? (i.width || 0) * (i.height || 0) : 0; };
function texturesOf(m){
	const out = [], add = (t)=>{ if(t && t.isTexture && !t.isRenderTargetTexture && !t.isExternalTexture && t.image){ out.push(t); } };
	Object.keys(m).forEach((k)=>add(m[k]));
	if(m.uniforms){ Object.values(m.uniforms).forEach((u)=>{ const v = u && u.value; if(Array.isArray(v)){ v.forEach(add); } else { add(v); } }); }
	return out;
}
// 要画的都列出来,藏着的也算(on = 此刻露着)。换了图层藏起来的不算:那些是被别的画法顶替掉的
function listOf(roots){
	const out = [], lights = [];
	const visit = (o, shown)=>{
		const on = shown && o.visible !== false;
		if(o.isLight && on){ lights.push(o); }
		if(drawable(o) && (!o.layers || o.layers.mask & 1)){ out.push({ o, on }); }
		(o.children || []).forEach((c)=>visit(c, on));
	};
	roots.forEach((r)=>{ let on = true; for(let p = r.parent; p; p = p.parent){ on = on && p.visible !== false; } visit(r, on); });
	return { items: out, lights };
}

// 与头显那张画布同一个样子:三维库认它当头显的(颜色在着色器里换算,不靠显卡),四次采样、带深度。样子不同,驱动到头一帧还得重配一遍
export function xrLikeTarget(renderer, side = SIDE){
	const rt = new THREE.WebGLRenderTarget(side, side, { samples: 4, depthBuffer: true });
	rt.isXRRenderTarget = true;
	rt.texture.colorSpace = renderer.outputColorSpace || THREE.SRGBColorSpace;
	rt.texture.internalFormat = 'RGBA8';
	return rt;
}

const NOTHING = ()=>{};
// 备着的工夫里被删掉的着色器(three 删的时候把 program 抹掉):再问它「编好没有」永远是没有,白等到时限,还惹显卡报错
const gone = (p)=>'program' in p && !p.program;
// 改几样、做一件事、原样放回(出错也放回)
function lend(changes, run){
	const kept = [], set = (o, k, v)=>{ if(o[k] !== v){ kept.push([o, k, o[k]]); o[k] = v; } };
	try{ changes(set); return run(); }finally{ for(let i = kept.length - 1; i >= 0; i -= 1){ const [o, k, v] = kept[i]; o[k] = v; } }
}

//   scene = 拿来画的场景;roots = 只备其中这几样(不给 = 整个场景)
//   pace = 节拍;linkMs = 着色器最多等多久;limit = 总共最多多久(到点就收手,没备完的留给头一帧)
//   strict = 有着色器编不成、画的时候出错就抛出来(3D 星盘会换另一种画法);不然只记一笔照样进:顶多那一样画不出来、头一帧慢一点
//   bare = 沉浸里不要底色与雾的场景(见 three/sceneCare):雾进着色器,得照没有雾的编
//   draw = false 只编不画;hidden = false 藏着的只编、不传不画
// 返回 { programs, late(到点还没连好的), done }
export async function warmUp(renderer, scene, opts = {}){
	try{ return await prepare(renderer, scene, opts); }catch(e){
		if(opts.strict){ throw e; }
		console.error('[沉浸] 备料', e);
		return { programs: 0, late: 0, done: false };
	}
}

async function prepare(renderer, scene, { roots = [scene], pace = createPace(), linkMs = pace.shown ? LINK_MS : BRISK_MS, limit = Infinity, strict = false, bare = false, draw = true, hidden = true }){
	const out = { programs: 0, late: 0, done: false };
	if(!renderer || typeof renderer.compile !== 'function' || !scene || typeof scene.traverse !== 'function'){ return out; }
	const t0 = performance.now(), left = ()=>limit - (performance.now() - t0), quit = ()=>pace.gone() || left() <= 0;
	const camera = new THREE.PerspectiveCamera(90, 1, 0.05, 1000), strip = (set)=>{ if(bare){ set(scene, 'fog', null); set(scene, 'background', null); } };
	const props = renderer.properties, gl = typeof renderer.getContext === 'function' ? renderer.getContext() : null, seen = new Set(), programs = new Set();
	maxAniso(renderer);
	const canDraw = draw && typeof renderer.setRenderTarget === 'function' && typeof renderer.getRenderTarget === 'function' && typeof renderer.render === 'function' && !!THREE.WebGLRenderTarget;
	const presenting = ()=>!!(renderer.xr && renderer.xr.isPresenting), own = Object.prototype.hasOwnProperty.call(scene, 'onBeforeRender');
	camera.updateMatrixWorld();
	// 把场景画进一张小画布;借用的都在 lend 里放回
	const paint = (rt, borrow)=>lend((set)=>{ strip(set); borrow(set); }, ()=>{
		const was = renderer.getRenderTarget();
		camera.layers.set(LAYER);
		renderer.setRenderTarget(rt);
		try{ renderer.render(scene, camera); }finally{ renderer.setRenderTarget(was); camera.layers.set(0); }
	});
	// 场景自己挂了「开画之前」的活(主限法天球在那时把宿主的字牌换成自己的一批):先空画一遍让它做完,再清点有哪些要备。
	// 后面真画时不让它再跑:那时有几样东西的图层是借走的,它会把借来的当成原来的记下
	if(own && canDraw && !presenting()){
		const rt = xrLikeTarget(renderer);
		try{ paint(rt, ()=>{}); }finally{ rt.dispose(); }
		await pace.turn();
		if(quit()){ return out; }
	}
	const { items, lights } = listOf(roots);
	// 一步编一样。同一份材质用在几样东西上只编一回(实例化的、带顶点色的是另一份着色器,分开算)
	const todo = items.filter(({ o })=>matsOf(o).some((m)=>{
		const g = o.geometry, k = [m.uuid || m.id, o.isInstancedMesh ? 1 : 0, o.instanceColor ? 1 : 0, o.isSkinnedMesh ? 1 : 0, Object.keys(g.attributes || {}).length].join('|');
		if(seen.has(k)){ return false; }
		seen.add(k); return true;
	}));
	let i = 0;
	await pace.until(()=>{
		if(i >= todo.length || quit()){ return true; }
		const { o } = todo[i];
		i += 1;
		const mats = lend(strip, ()=>renderer.compile({ traverse: (f)=>f(o), traverseVisible: ()=>{} }, camera, scene));
		if(props && mats && mats.forEach){ mats.forEach((m)=>{ const p = props.get(m); if(p.programs && p.programs.forEach){ p.programs.forEach((x)=>programs.add(x)); } else if(p.currentProgram){ programs.add(p.currentProgram); } }); }
		return false;
	});
	out.programs = programs.size;
	// 显卡在后台连:隔一会儿问一次,这段时间加载画面照样在动
	const wait = performance.now() + linkMs, busy = new Set(programs);
	for(;;){
		busy.forEach((p)=>{ if(gone(p) || !p.isReady || p.isReady()){ busy.delete(p); } });
		if(!busy.size || quit() || performance.now() > wait){ break; }
		await pace.nap(POLL_MS);      // eslint-disable-line no-await-in-loop
	}
	out.late = busy.size;
	if(quit() || (busy.size && !pace.shown)){ return out; }      // 没连好就问,主线程要停着等:有加载画面时在这里等,没有就留到进去以后
	// 编没编成问一句;取它的参数表 —— 头一回用时 three 才取,要等显卡答
	const ready = Array.from(programs);
	let bad = null;
	await pace.until(()=>{
		const p = ready.pop();
		if(!p || quit()){ return true; }
		if(gone(p)){ return false; }
		if(gl && p.program && gl.getProgramParameter(p.program, gl.LINK_STATUS) === false){
			const e = new Error(`shader ${p.name || p.type || ''}: ${(gl.getProgramInfoLog(p.program) || '').trim()}`);
			if(strict){ bad = e; return true; }
			console.error('[沉浸] 着色器没编成', e);
			return false;
		}
		if(p.getUniforms){ p.getUniforms(); }
		if(p.getAttributes){ p.getAttributes(); }
		return false;
	});
	if(bad){ throw bad; }
	if(quit()){ return out; }
	if(!canDraw || presenting()){ out.done = true; return out; }
	// 贴图一步传一张
	const maps = new Set(), shows = items.filter(({ o, on })=>{
		const list = [].concat(...matsOf(o).map(texturesOf));
		if(!on && (!hidden || list.some((t)=>sizeOf(t) > HUGE))){ return false; }
		list.forEach((t)=>maps.add(t));
		return true;
	});
	const send = typeof renderer.initTexture === 'function' ? Array.from(maps) : [];
	await pace.until(()=>{ const t = send.pop(); if(!t || quit()){ return true; } renderer.initTexture(t); return false; });
	// 真画几回小的:顶点到这时才传上去,驱动也到这时才把管线配齐
	const rt = xrLikeTarget(renderer), size = Math.min(MOST, Math.max(1, Math.ceil(shows.length / GROUPS)));
	try{
		await pace.until(()=>{
			const some = shows.splice(0, size);
			if(!some.length || quit()){ return true; }
			paint(rt, (set)=>{
				if(own){ set(scene, 'onBeforeRender', NOTHING); }
				lights.forEach((o)=>set(o.layers, 'mask', o.layers.mask | (1 << LAYER)));
				some.forEach(({ o })=>{ set(o.layers, 'mask', 1 << LAYER); set(o, 'frustumCulled', false); for(let p = o; p; p = p.parent){ set(p, 'visible', true); } });
			});
			return false;
		});
	}finally{ rt.dispose(); }
	out.done = !quit();
	return out;
}
