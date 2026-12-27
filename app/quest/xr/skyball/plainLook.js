// 3D 星盘「简洁」画法进头显:桌面版自己的 three.js 场景(Astro3D 实例 a),沉浸期间停掉它跟着平面镜头走的那几样。
import { shadowMethods } from '../xrSupport';
import { chart3dInspect, chart3dInsideHide } from '../paneInspect';
import { chartAspects } from '../aspectStrum';
import { repaintTextSprites } from '../../../components/astro3d/labelSprite';
import { PlainLight } from './plainLight';

const own = (o, k)=>Object.prototype.hasOwnProperty.call(o, k);

// 沉浸期间:
// · render 不跑(头显的帧循环每帧照画);换时间不走补间(补间中途相位线是撤下的),直接按新盘重建
// · 名牌「大小不随远近变」是绘制前改世界矩阵做的,两只眼各改一次,第二只眼就乘了两遍:整个撤掉
// · 排版把压着的字退淡过、把名牌推开过,都按平面镜头算的:放回原位、原浓淡
// · 雾的远近按模块单位给,头显里一单位成了一米,4 米外的球会整个淡没;底色会盖住看房间的画面:都不要。重建时它会再设一遍,所以连方法一起盖住
// onBack(底色, 雾) = 它此刻要的底色:浅色主题的盘字是深的,配黑底看不见,得让会话把四周换成同一个底
export function suspendPlain(a, onBack = null){
	const made = new Set();
	const off = ()=>{ if(a.scene){ if(onBack && a.scene.background){ onBack(a.scene.background, a.scene.fog); } a.scene.background = null; a.scene.fog = null; } };
	const setBack = a.applyBackground, turnTo = a.startCenterTransition, putLabel = a.placeLabel;
	// 名牌一律竖在星的上方(平面上从正上方看时它往圆心收,重画的那几块会照着收);引线平时由平面那一套排版拉长,这里跟着名牌拉
	const upright = (grp)=>{
		putLabel.call(a, grp, 0);
		const t = grp.userData.tag, pos = t && t.stem && t.stem.geometry && t.stem.geometry.getAttribute('position');
		if(pos){ const p = t.badge.position; pos.setXYZ(1, p.x * 0.55, p.y * 0.45, p.z * 0.55); pos.needsUpdate = true; }
	};
	// 换中心时星体从旧位飞到新位,两头按世界坐标算;沉浸里这套场景装在缩过、摆过的壳里,算出来全挤到中心:算的那一下先把它拿出来
	const bare = (f)=>{ const p = a.scene && a.scene.parent; if(p){ p.remove(a.scene); } try{ a.scene.updateMatrixWorld(true); return f(); }finally{ if(p){ p.add(a.scene); a.scene.updateMatrixWorld(true); } } };
	const undo = shadowMethods(a, {
		render: ()=>{}, canMorph: ()=>false, layoutLabels: ()=>{}, applyBackground: ()=>{ if(typeof setBack === 'function'){ setBack.call(a); } off(); },
		steady: (sprite)=>{ made.add(sprite); return sprite; },
		...(typeof putLabel === 'function' ? { placeLabel: upright } : {}),
		...(typeof turnTo === 'function' ? { startCenterTransition: (...x)=>bare(()=>turnTo.apply(a, x)) } : {}),
	});
	const scene = a.scene;
	const saved = { background: scene.background, fog: scene.fog };
	scene.traverse((o)=>{ if(o.isSprite && own(o, 'onBeforeRender')){ made.add(o); delete o.onBeforeRender; } });
	[a.wheelGroup, a.houseGroup, a.realGroup, a.horizonGroup].forEach((g)=>{ if(g){ g.traverse((o)=>{ if(o.isSprite && o.material){ o.material.opacity = 1; } }); } });
	if(a.planetMap && typeof a.placeLabel === 'function'){ a.planetMap.forEach((g)=>a.placeLabel(g, 0)); }
	off();
	return ()=>{
		undo();
		if(a.disposed || a.scene !== scene){ return; }
		scene.background = saved.background;   // 先放回:下面那句会把现有的底图释放掉再建新的
		scene.fog = saved.fog;
		if(typeof a.applyBackground === 'function'){ a.applyBackground(); }
		if(typeof a.steady === 'function'){ made.forEach((s)=>{ if(s.parent){ a.steady(s); } }); }
	};
}

// 站在球心时黄道盘上的度数、星座、宫号都落在同一条线上,一个压一个:各排一行挂到线下面(gap = 字高的几倍),线上面留给星体与四轴的名牌。
// 从外面看时照旧(见 three/sceneCare 的 applyLabelSides)。盘重建后组就换了:换过才重标
const ROWS = { number: { side: 'below', gap: 0.35 }, sign: { side: 'below', gap: 1.1 }, house: { side: 'below', gap: 3.2 }, axis: { side: 'above', gap: 0.12 } };
export function rowLabels(a, seen){
	const w = a.wheelGroup, h = a.houseGroup, x = a.axesGroup;
	if(seen.w === w && seen.h === h && seen.x === x){ return; }
	seen.w = w; seen.h = h; seen.x = x;
	const mark = (g, kind)=>{ if(g){ g.traverse((o)=>{ if(o.isSprite && !o.userData.labelSide){ o.userData.labelSide = kind(o); } }); } };
	mark(w, (o)=>(o.name === 'ringNumber' ? ROWS.number : ROWS.sign));
	mark(h, ()=>ROWS.house);
	mark(x, ()=>ROWS.axis);
}

// 相位符号本来放在连线正中。对冲、一百五十度的连线从球心旁边过,人站在球心,符号就糊在眼前、大得吓人:这几个往一头挪到连线的三成处。
// 盘重画后符号就换了:换过才重看。退出沉浸时放回正中
const NEAR_MID = 0.4;
export function asideMarks(a, seen){
	const g = a.aspectGroup, last = g && g.children.length ? g.children[g.children.length - 1] : null;
	if(seen.g === g && seen.last === last){ return; }
	seen.g = g; seen.last = last;
	(g ? g.children : []).forEach((grp)=>{
		const mark = grp.children.find((o)=>o.name === 'aspectMark'), pair = (grp.userData.pair || []).map((id)=>a.planetMap && a.planetMap.get(id));
		if(!mark || mark.userData.mid || !pair[0] || !pair[1] || mark.position.length() > NEAR_MID * (Number(a.radius) || 100)){ return; }
		mark.userData.mid = mark.position.clone();
		mark.position.copy(pair[0].position).multiplyScalar(0.7).addScaledVector(pair[1].position, 0.3);
	});
}
export function marksBack(a){
	(a.aspectGroup ? a.aspectGroup.children : []).forEach((grp)=>grp.children.forEach((o)=>{ if(o.userData.mid){ o.position.copy(o.userData.mid); delete o.userData.mid; } }));
}

export function plainTarget(a, alive, onBack = null){
	const light = new PlainLight(a);
	return {
		light,
		renderer: a.renderer, scene: a.scene, camera: a.camera, radius: a.radius, wake: (n)=>a.wake && a.wake(n),
		alive,
		// 先停平面那几样,再接手改设置;退出时反过来
		suspend: ()=>{ const undo = suspendPlain(a, onBack); light.begin(); return ()=>{ light.end(); undo(); }; },
		step: ()=>light.step(),                  // 每帧:改过显示设置、积着的字图画几块
		// 指向星体看详情 / 锁定(桌面版提示卡同一出处)。恒星的光点合成一次画了,摘到手上另拼一份
		inspect: (o)=>{ const base = chart3dInspect(a, o); return { ...base, figure: (t)=>{ const f = base.figure(t); return (f && light.stars.figure(f)) || f; } }; },
		strings: ()=>chartAspects(a),            // 拨响相位线
		legible: { widthPx: 2.6, opacityFloor: 0.5 },
		insideHide: ()=>chart3dInsideHide(a),
		// 沉浸里换语言:窗口的逐帧回调可能不走(经事件的重画要等退出),当场重画名牌
		repaintLabels: ()=>{ repaintTextSprites(); light.stars.names(); },
	};
}
