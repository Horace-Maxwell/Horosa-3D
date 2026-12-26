// 沉浸期间照看模块自己的场景:底色与雾拿下、字牌的绘制钩子歇着、粗线按当下这只眼的画布定宽、淡线托亮,退出原样放回
import * as THREE from 'three';
import { createSceneCare, sceneStamp } from '../xr/three/sceneCare';
import { fitFatLine, lensPixels } from '../xr/three/fatLines';
import { createLegibility, fatOpacity } from '../xr/legible3';

// 测试环境把 three 换成了万能空壳;这里要真的场景树
jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});

// 桌面版的 Line2(真的那一份进不了测试环境):原型上带着 three 自己的绘制钩子
const protoHook = jest.fn();
class FatLine extends THREE.Mesh{
	constructor(material){ super(new THREE.BufferGeometry(), material); this.isLineSegments2 = true; this.isLine2 = true; }
}
FatLine.prototype.onBeforeRender = function hook(...a){ protoHook(...a); };
const fatMat = (o)=>({ linewidth: 1.2, opacity: 0.16, transparent: true, userData: {}, uniforms: { resolution: { value: new THREE.Vector2(9, 9) } }, dispose(){}, ...o });
const eye = (w, h)=>({ viewport: { x: 0, y: 0, z: w, w: h } });

describe('底色与雾', ()=>{
	test('每次重建都会再设一遍:每帧拿下来;换下的旧贴图当场释放;退出放回模块最后要的那份', ()=>{
		const scene = new THREE.Scene();
		const seen = [];
		const care = createSceneCare(scene, { onBackground: (b, f)=>seen.push([b, f]) });
		const t1 = new THREE.Texture();
		const t2 = new THREE.Texture();
		const gone = [];
		t1.addEventListener('dispose', ()=>gone.push('t1'));
		t2.addEventListener('dispose', ()=>gone.push('t2'));
		const f1 = new THREE.Fog(0x112233, 1, 10);
		const f2 = new THREE.Fog(0x445566, 1, 10);
		scene.background = t1; scene.fog = f1;
		care.clear();
		expect([scene.background, scene.fog]).toEqual([null, null]);
		care.clear();
		expect(seen).toEqual([[t1, f1]]);
		scene.background = t2; scene.fog = f2;
		care.clear();
		expect(gone).toEqual(['t1']);
		expect(seen[1]).toEqual([t2, f2]);
		care.restore();
		expect(scene.background).toBe(t2);
		expect(scene.fog).toBe(f2);
		expect(gone).toEqual(['t1']);
	});
	test('换了底色却没再设雾:退出时不把旧的雾塞回去', ()=>{
		const scene = new THREE.Scene();
		const care = createSceneCare(scene);
		scene.background = new THREE.Color(0); scene.fog = new THREE.Fog(0, 1, 10);
		care.clear();
		scene.background = new THREE.Color(1, 1, 1);
		care.clear();
		care.restore();
		expect(scene.fog).toBeNull();
		expect(scene.background.r).toBe(1);
	});
	test('什么都没有的场景(甚至不是 three 的场景):不出错', ()=>{
		const care = createSceneCare({ children: [] });
		expect(()=>{ care.clear(); care.due(); care.scan(true); care.restore(); }).not.toThrow();
		expect(()=>{ const c = createSceneCare(null); c.clear(); c.due(); c.scan(true); c.restore(); }).not.toThrow();
	});
});

describe('清点', ()=>{
	test('平时隔二十帧一次;最上面两层换过人当帧就清点', ()=>{
		const scene = new THREE.Scene();
		const group = new THREE.Group();
		scene.add(group);
		const care = createSceneCare(scene, { every: 20 });
		expect(care.due()).toBe(true);
		const quiet = Array.from({ length: 19 }, ()=>care.due());
		expect(quiet.every((v)=>v === false)).toBe(true);
		expect(care.due()).toBe(true);
		group.add(new THREE.Object3D());
		expect(care.due()).toBe(true);
		expect(care.due()).toBe(false);
		const was = sceneStamp(scene);
		scene.remove(group);
		scene.add(new THREE.Group());      // 个数没变、换了人
		expect(sceneStamp(scene)).not.toBe(was);
		expect(care.due()).toBe(true);
	});
	test('线、粗线、字牌各归各的;我们自己换上的粗线不算', ()=>{
		const scene = new THREE.Scene();
		const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
		const fat = new FatLine(fatMat());
		const ours = new FatLine(fatMat());
		ours.userData.questFat = true;
		const sign = new THREE.Sprite(new THREE.SpriteMaterial());
		scene.add(line, fat, ours, sign);
		const { lists } = createSceneCare(scene);
		const care = createSceneCare(scene);
		care.scan(false);
		expect(care.lists.lines).toEqual([line]);
		expect(care.lists.fats).toEqual([fat]);
		expect(care.lists.sprites).toEqual([sign]);
		expect(lists.lines).toEqual([]);
	});
	test('字牌自己挂的绘制钩子:沉浸期间歇着(两只眼不各叠一次),退出照旧;标了 xr 的留着', ()=>{
		const scene = new THREE.Scene();
		const a = new THREE.Sprite(new THREE.SpriteMaterial());
		const b = new THREE.Sprite(new THREE.SpriteMaterial());
		const before = jest.fn();
		const after = jest.fn();
		const mine = jest.fn();
		mine.xr = true;
		a.onBeforeRender = before; a.onAfterRender = after;
		b.onBeforeRender = mine;
		scene.add(a, b);
		const care = createSceneCare(scene);
		care.scan(false);
		care.scan(false);
		a.onBeforeRender(); a.onAfterRender(); b.onBeforeRender();
		expect(before).not.toHaveBeenCalled();
		expect(after).not.toHaveBeenCalled();
		expect(mine).toHaveBeenCalledTimes(1);
		care.restore();
		expect(a.onBeforeRender).toBe(before);
		expect(a.onAfterRender).toBe(after);
		expect(b.onBeforeRender).toBe(mine);
	});
	test('沉浸途中被模块拿出场景、退出后又放回来的字牌:钩子照样好使', ()=>{
		const scene = new THREE.Scene();
		const a = new THREE.Sprite(new THREE.SpriteMaterial());
		const before = jest.fn();
		a.onBeforeRender = before;
		scene.add(a);
		const care = createSceneCare(scene);
		care.scan(false);
		scene.remove(a);
		care.restore();
		scene.add(a);
		a.onBeforeRender(1, 2);
		expect(before).toHaveBeenCalledWith(1, 2);
	});
	test('站在球心挪开压在点上的名牌,换回来放回原处', ()=>{
		const scene = new THREE.Scene();
		const s = new THREE.Sprite(new THREE.SpriteMaterial());
		s.userData.labelSide = { side: 'above', gap: 0.12 };
		scene.add(s);
		const care = createSceneCare(scene);
		care.scan(true);
		expect(s.center.y).toBeCloseTo(-0.12, 10);
		care.sides(false);
		expect(s.center.y).toBe(0.5);
		care.sides(true);
		expect(s.center.y).toBeCloseTo(-0.12, 10);
		care.restore();
		expect(s.center.y).toBe(0.5);
	});
	test('两面都画的透明平片改成一遍画完(three 缺省画两遍);球、不透明的不动', ()=>{
		const scene = new THREE.Scene();
		const mk = (g, o)=>{ const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, ...o })); scene.add(m); return m.material; };
		const ring = mk(new THREE.RingGeometry(1, 2, 8));
		const ball = mk(new THREE.SphereGeometry(1, 8, 8));
		const solid = mk(new THREE.PlaneGeometry(1, 1), { transparent: false });
		createSceneCare(scene).scan(false);
		expect([ring, ball, solid].map((m)=>m.forceSinglePass)).toEqual([true, false, false]);
	});
});

describe('粗线的画布大小', ()=>{
	test('每只眼按自己那一块;放大镜按镜子的贴图;都不是(退出以后)走 three 自带的', ()=>{
		const line = new FatLine(fatMat());
		fitFatLine(line);
		const hook = line.onBeforeRender;
		fitFatLine(line);
		expect(line.onBeforeRender).toBe(hook);
		const { value } = line.material.uniforms.resolution;
		line.onBeforeRender(null, null, eye(1680, 1760));
		expect([value.x, value.y]).toEqual([1680, 1760]);
		lensPixels(1024);
		line.onBeforeRender(null, null, {});
		expect([value.x, value.y]).toEqual([1024, 1024]);
		lensPixels(0);
		expect(protoHook).not.toHaveBeenCalled();
		line.onBeforeRender('r', 's', {});
		expect(protoHook).toHaveBeenCalledTimes(1);
		expect(protoHook.mock.calls[0].slice(0, 2)).toEqual(['r', 's']);
	});
});

describe('桌面版自己的粗线(Line2)', ()=>{
	const setup = (mats)=>{
		const scene = new THREE.Scene();
		mats.forEach((m)=>scene.add(new FatLine(m)));
		const care = createSceneCare(scene);
		const leg = createLegibility(scene, { widthPx: 3, opacityFloor: 0.5 });
		return { sync: ()=>leg.syncWide(care.scan(true).fats), leg };
	};
	test('太细的加宽、本来就宽的不动;太淡的托亮;xrWidth 照样算;退出放回', ()=>{
		const thin = fatMat();
		const wide = fatMat({ linewidth: 6, opacity: 0.9 });
		const bold = fatMat({ userData: { xrWidth: 1.5 } });
		const { sync, leg } = setup([thin, wide, bold]);
		sync(); sync();
		expect(thin.linewidth).toBe(3);
		expect(thin.opacity).toBeGreaterThanOrEqual(0.5);
		expect([wide.linewidth, wide.opacity]).toEqual([6, 0.9]);
		expect(bold.linewidth).toBe(4.5);
		leg.restore();
		expect([thin.linewidth, thin.opacity]).toEqual([1.2, 0.16]);
		expect(bold.linewidth).toBe(1.2);
	});
	test('指着一颗星时别的线压暗:先托平时的,压暗的比例照旧;模块写了新值就以新值为准', ()=>{
		const m = fatMat({ opacity: 0.4, userData: { base: 0.4 } });
		const { sync } = setup([m]);
		sync();
		const full = m.opacity;
		expect(full).toBeGreaterThanOrEqual(0.5);
		m.opacity = 0.1;      // 模块压暗到四分之一
		sync();
		expect(m.opacity).toBeCloseTo(full / 4, 6);
		m.opacity = 0.4;
		sync();
		expect(m.opacity).toBeCloseTo(full, 6);
		m.linewidth = 5;
		sync();
		expect(m.linewidth).toBe(5);
	});
	test('接头处的圆帽收掉(半透明的折线不成一串珠子),退出放回原来的着色器', ()=>{
		const vertexShader = 'if(a){ offset += - dir; }else{ offset += dir; }';
		const m = fatMat({ vertexShader });
		const { sync, leg } = setup([m]);
		sync();
		expect(m.vertexShader).toBe('if(a){  }else{  }');
		expect(m.needsUpdate).toBe(true);
		leg.restore();
		expect(m.vertexShader).toBe(vertexShader);
		// 用的真是 three 里的这两句
		const src = jest.requireActual('fs').readFileSync(jest.requireActual('path').join(process.cwd(), 'node_modules/three/examples/jsm/lines/LineMaterial.js'), 'utf8');
		expect(src.split('offset += - dir;').length).toBe(2);
		expect(src.split('offset += dir;').length).toBe(2);
	});
	test('全透明的还是全透明;没记平时多淡就按现在的托', ()=>{
		expect(fatOpacity(0, 0.4, 0.5)).toBe(0);
		expect(fatOpacity(0.1, undefined, 0.5)).toBeGreaterThanOrEqual(0.5);
		expect(fatOpacity(0.95, 0.95, 0.5)).toBeCloseTo(0.95, 6);
	});
});
