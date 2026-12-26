// 沉浸画面里不随内容缩放的零件:贴画布的板、脚下的地面、射线、落点圈、套在头上的黑球。
// 透明又两面都画的材质一律 forceSinglePass:three 缺省把它们先画背面再画正面,每画一次还作废两回着色器参数(每帧重算)。
import * as THREE from 'three';

// 一块贴画布的板(画布拿不到 2D 上下文时返回 null:那就不显示这块板)
export function canvasPlane(w, h, size, paint, anisotropy = 1){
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
export function holeMaterial(map){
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

export function disposeMesh(m){
	if(!m){
		return;
	}
	if(m.geometry){ m.geometry.dispose(); }
	if(m.material){
		if(m.material.map){ m.material.map.dispose(); }
		m.material.dispose();
	}
}

const FLOOR_R = 3.7;
const DISC_RGBA = [0x0f, 0x0e, 0x0c, 0.55];
const RING_RGBA = [0xd8, 0xab, 0x52, 0.28];
const RING_HALF = 0.006;
const linear = (c)=>{ const v = c / 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };

// 圆盘与几道圈的顶点(同一平面,先盘后圈:一次画完,次序不变)
export function floorArrays(rings = [1, 2, 3], seg = 128){
	const pos = [];
	const col = [];
	const idx = [];
	const strip = (r0, r1, rgba)=>{
		const base = pos.length / 3;
		const c = [linear(rgba[0]), linear(rgba[1]), linear(rgba[2]), rgba[3]];
		for(let i = 0; i <= seg; i += 1){
			const a = i / seg * Math.PI * 2;
			[r0, r1].forEach((r)=>{ pos.push(Math.cos(a) * r, 0, Math.sin(a) * r); col.push(...c); });
			if(i < seg){ const k = base + i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
		}
	};
	strip(0, FLOOR_R, DISC_RGBA);
	rings.forEach((r)=>strip(r - RING_HALF, r + RING_HALF, RING_RGBA));
	return { pos, col, idx };
}

// 脚下的地面:暗色半透明圆盘 + 几道淡金色同心圈(1 / 2 / 3 米),人站在圆心
export function groundDisc(){
	const g = new THREE.Group();
	if(typeof THREE.Float32BufferAttribute !== 'function'){
		return g;
	}
	const { pos, col, idx } = floorArrays();
	const geo = new THREE.BufferGeometry();
	geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
	geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
	geo.setIndex(idx);
	g.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true })));
	return g;
}

// 射线:指着面板 = 伸到落点、一样亮;指着星 = 一直连到那颗星上,近手处亮、往远处淡下去;都没指着 = 很淡的一截,尽头另有光点(skyDot)
// 射线从手上出发、眼睛在头上:线只画两三米的话,线头落在离星好几度的地方,人照着线头去对就怎么也对不准
export const RAY_STEPS = [0, 0.12, 0.35, 0.9, 2.5, 8];      // 米;最后再接到尽头
const FADES = { panel: [0.85, 0.85, 0.85, 0.85, 0.85, 0.85, 0.85], star: [0.9, 0.8, 0.62, 0.45, 0.34, 0.28, 0.24], idle: [0.24, 0.2, 0.13, 0.08, 0.05, 0.03, 0.02] };
export function rayLine(){
	const n = RAY_STEPS.length + 1, geo = new THREE.BufferGeometry(), color = new Float32Array(n * 4).fill(1);
	geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
	geo.setAttribute('color', new THREE.BufferAttribute(color, 4));
	const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xd8ab52, vertexColors: true, transparent: true, depthTest: false }));
	line.renderOrder = 10000;   // 射线与落点圈画在面板之上(面板不做深度测试,不压过它们)
	line.frustumCulled = false;
	line.userData.kind = null;
	castRay(line, 0, 0, -8, 'idle');
	return line;
}
// 从手上连到 (x, y, z)(手柄自己的坐标);kind 见 FADES
export function castRay(line, x, y, z, kind){
	const { position, color } = line.geometry.attributes, far = Math.hypot(x, y, z) || 1, n = RAY_STEPS.length;
	for(let i = 0; i <= n; i += 1){
		const k = i === n ? 1 : (far > 10 ? RAY_STEPS[i] / far : i / n);
		position.setXYZ(i, x * k, y * k, z * k);
	}
	position.needsUpdate = true;
	line.userData.far = far;
	if(line.userData.kind !== kind){
		line.userData.kind = kind;
		FADES[kind].forEach((a, i)=>color.setW(i, a));
		color.needsUpdate = true;
	}
}

// 手此刻真正指着天上哪一处:一个小光点,画在与星一样远的地方(近了两只眼睛看过去各偏一边)
const DOT_DEG = 0.3;
export function skyDot(){
	const m = new THREE.Mesh(
		new THREE.CircleGeometry(1, 20),
		new THREE.MeshBasicMaterial({ color: 0xf6dfae, transparent: true, opacity: 0.85, depthTest: false, depthWrite: false }),
	);
	m.renderOrder = 10001;
	m.frustumCulled = false;
	m.visible = false;
	return m;
}
export function putDot(m, head, p){
	const r = Math.hypot(p.x - head.x, p.y - head.y, p.z - head.z), s = r * Math.tan(DOT_DEG / 2 * Math.PI / 180);
	m.position.set(p.x, p.y, p.z);
	m.scale.set(s, s, s);
	m.lookAt(head.x, head.y, head.z);
	m.visible = true;
}

// 落点光标:射线落在面板 / 把手上时,落点处一个小亮圈,一眼看出指在哪个按钮上
export function reticle(){
	const m = new THREE.Mesh(
		new THREE.RingGeometry(0.0055, 0.009, 32),
		new THREE.MeshBasicMaterial({ color: 0xf0cf86, transparent: true, opacity: 0.95, depthTest: false, side: THREE.DoubleSide, forceSinglePass: true }),
	);
	m.renderOrder = 10001;
	m.visible = false;
	return m;
}

// 套在头上、从里面看的黑球(渐暗渐亮用一个,透视会话垫底用一个)
export function blackBall(radius, material, order){
	const m = new THREE.Mesh(
		new THREE.SphereGeometry(radius, 16, 12),
		new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide !== undefined ? THREE.BackSide : 1, depthTest: false, depthWrite: false, ...material }),
	);
	m.renderOrder = order;
	m.frustumCulled = false;
	return m;
}

// 小方贴图(闪光环 / 星尘光点),画一次不再改
export function paintedTexture(size, paint){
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
