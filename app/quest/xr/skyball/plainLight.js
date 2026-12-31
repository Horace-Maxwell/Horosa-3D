// 3D 星盘「简洁」画法在头显里改显示设置。桌面版改哪颗星体要画、改颜色、改盘面选项都整场重建:几十块字图重画、地球贴图重描,
// 头显里画面会停住好几帧。沉浸期间换成只动变了的那几样:撤哪颗、添哪颗、哪几条连线、哪几块名牌,字图一帧画几块。
// 画出来的与桌面版整场重建的一样(单测拿真的 Astro3D 对着比);认不准的(换了时刻、换了主题)照旧交给桌面版。
//   begin() / end()      进来接手 / 退出放回(没画完的一口气画完)
//   step(ctx)            每帧:画几块积着的字图;名牌该让的让开(ctx = 会话给的那一份,认得出人在球里还是球外、眼睛在哪)
//   a.applyOption        同桌面版;a.tryOption(键, 值) 拖着杆时试看,不存
import * as THREE from 'three';
import * as AstroConst from '../../../constants/AstroConst';
import { safeLocalStorageSet } from '../../../utils/safeStorage';
import { ChartOptKey, RING, defaultChartOpt, styleOf } from '../../../components/astro3d/astro3dMain/sceneConst';
import { skyPalette } from '../../../components/astro3d/astro3dMain/skyPalette';
import { shadowMethods } from '../xrSupport';
import { PlainStars } from './plainStars';
import { PlainHeld } from './plainHeld';
import { tagLaps } from './plainTags';

const SLICE_MS = 2;                         // 画积着的字图:一帧最多这么久
const ANGLES = [AstroConst.ASC, AstroConst.DESC, AstroConst.MC, AstroConst.IC];
const { CHART_ASP_LINES: LINES, CHART_PLANETCOLORWITHSIGN: BY_SIGN, CHART_ANGLELINE: AXES, CHART_THREEPLANETASP: THREE_ASP, CHART_GLYPH_ONLY: GLYPH } = AstroConst;
const D = Math.PI / 180;
const clock = ()=>(typeof performance !== 'undefined' ? performance.now() : Date.now());
const same = (p, q)=>p === q || (!!p && !!q && p.size === q.size && Array.from(p).every((x)=>q.has(x)));
const objectsOf = (c)=>(c && c.chart && c.chart.objects) || [];
const tableOf = (c)=>(c && c.aspects && c.aspects.normalAsp) || {};
const itemsOf = (row)=>[].concat(row.Exact || [], row.Separative || [], row.Applicative || []);
const pairKey = (p, q, asp)=>`${[p, q].sort().join('|')}|${asp}`;

// 两份排盘说的是不是同一片天:只有相位不同(换了容许度)就不必重建
const said = (c)=>{ const { orbs, orbScale, name, pos, ...rest } = (c && c.params) || {}; return JSON.stringify(rest); };   // eslint-disable-line no-unused-vars
const spots = (list, keys)=>(list || []).map((o)=>`${o.id}:${keys.map((k)=>o[k]).join()}`).join(';');
export function sameSky(p, q){
	return !!p && !!q && !!p.chart && !!q.chart && said(p) === said(q)
		&& spots(p.chart.objects, ['lon', 'lat', 'signlon', 'lonspeed']) === spots(q.chart.objects, ['lon', 'lat', 'signlon', 'lonspeed']) && spots(p.chart.houses, ['lon', 'size']) === spots(q.chart.houses, ['lon', 'size']);
}

// 选项 → 要重做哪几样
const EFFECT = {
	'黄道盘': 'wheel', '经纬网': 'grid', '宫位线': 'houses', '地平圈': 'circles', '赤道圈': 'circles', '子午圈': 'circles', '卯酉圈': 'circles', '天顶朝上': 'tilt', '星名': 'names',
	'地球自转轴': 'earth', '隐藏地球': 'earth', '隐藏地球附近星体': 'earth', '星盘背景': 'back', '天球线条颜色': 'line', '文本颜色': 'text', '太阳光颜色': 'halo', '太阳光强度': 'halo',
	'环境光颜色': 'light', '环境光强度': 'light', '恒星距离行星圈': 'stars', '恒星半径': 'stars', '使用虚拟28宿': 'layers', '隐藏28宿距星': 'layers', '隐藏北极和北斗': 'layers', '隐藏其它恒星': 'layers', '显示斗柄连线': 'layers',
	'摄像机视野': 'camera', '摄像机天球经度': 'camera', '摄像机天球纬度': 'camera', '摄像机与球心距离': 'camera',
};
const ORDER = ['circles', 'wheel', 'grid', 'houses', 'tilt', 'earth', 'names', 'stars', 'layers', 'light', 'halo', 'line', 'text', 'back', 'camera'];
const TRIED = new Set(['light', 'stars']);      // 拖着杆就看得到变化的

export class PlainLight{
	constructor(a){
		this.a = a; this.stars = new PlainStars(a); this.held = this.stars.held = new PlainHeld(a, this.stars);
		this.todo = []; this.stale = new Set(); this.staleNear = new Set();      // 积着的活;名牌要重画的星体(天球上的 / 贴着地球的)
		this.live = false; this.undo = null;
	}

	begin(){
		const { a } = this, real = {}, over = {};
		['setParams', 'applyOption', 'resetOptions', 'rebuildAll', 'applyStarVisibility'].forEach((k)=>{ if(typeof a[k] === 'function'){ real[k] = a[k]; } });
		this.real = real;
		// 桌面版整场重建过:积着的活作废;粗线、收起来的轴当场重清点(见 poke)
		const whole = (f)=>(...x)=>{ const g = a.group, out = f.apply(a, x); if(a.group !== g){ this.forget(); this.stars.names(); this.poke(); } return out; };      // 星名排的时候整盘还没立好:再排一遍
		if(real.setParams){ const full = whole(real.setParams); over.setParams = (o)=>{ if(!this.light(o)){ full(o); } }; }
		if(real.rebuildAll){ over.rebuildAll = whole(real.rebuildAll); }
		if(real.applyOption){
			over.applyOption = (key, val)=>this.option(key, val);
			over.tryOption = (key, val)=>this.attempt(key, val);
		}
		if(real.resetOptions){ over.resetOptions = ()=>this.reset(); }
		if(real.applyStarVisibility){ over.applyStarVisibility = ()=>{ real.applyStarVisibility.call(a); this.stars.sync(); }; }      // 恒星层每回重建完都要走这一步
		this.undo = shadowMethods(a, over);
		if(a.orbits){ a.orbits.autoRotate = false; }      // 平面的镜头不跟着转:头显里转的是这颗球(见 chartTarget.js)
		this.stars.sync();
		if(!this.stars.up){ this.stars.names(); }      // 盘里一颗恒星都没有:名牌照样排
		return this;
	}

	end(){
		if(!this.undo){ return; }
		this.held.leave();
		this.finish();
		this.undo(); this.undo = null;
		this.stars.drop();
		if(this.mark && this.mark.parent){ this.mark.parent.remove(this.mark); }
		const { a } = this;
		if(a.orbits && a.chartOpt && !a.disposed){ a.orbits.autoRotate = !!a.chartOpt['摄像机旋转']; }
	}

	forget(){ this.todo = []; this.stale.clear(); this.staleNear.clear(); }
	finish(){ if(!this.a.disposed && this.todo.length){ while(this.todo.length){ this.todo.shift()(); } this.stars.names(); } this.forget(); }

	// 粗线、放大的字牌、站在球心时收起来的轴,都是会话隔一阵清点一次才跟上(见 sceneCare),最上面两层换了人就当帧清点:换一个空的占位,让它马上来
	poke(){
		const shell = this.a.scene && this.a.scene.parent;
		if(!shell){ return; }
		if(this.mark && this.mark.parent){ this.mark.parent.remove(this.mark); }
		this.mark = new THREE.Object3D();
		shell.add(this.mark);
	}

	step(ctx){
		this.live = true;
		if(!this.a.disposed){
			const out = !!ctx && !!ctx.head && ctx.mode !== 'inside';
			if(!out && this.held.on){ this.held.leave(); this.stars.names(); this.poke(); }      // 走进球里:名牌先回到照球心排的地方
			if(!out && this.stars.settle()){ this.poke(); }      // 名牌挪了:粗引线当帧跟上
			this.draw();
			if(out){ this.held.step(ctx); }      // 排在画字图后面:这一帧刚画的名牌当帧就放好
		}
	}

	draw(){
		if(!this.todo.length){ return; }
		const until = clock() + SLICE_MS;
		do{ this.todo.shift()(); }while(this.todo.length && clock() < until);
		if(!this.todo.length){ this.stars.names(); this.poke(); }      // 行星名牌换了地方:星名跟着让
	}

	// ---------- 哪些星体、盘面选项、容许度 ----------
	/** 只动变了的;返回办成没有(没有 = 交给桌面版) */
	light(o){
		const { a } = this, next = o.chartObj || a.chartObj, swap = next !== a.chartObj, disp = o.planetDisp || a.planetDisp, num = o.chartDisp ? o.chartDisp.reduce((n, x)=>n + x, 0) : a.chartDispNum, flags = num ^ a.chartDispNum;
		if(a.disposed || !a.skyGroup || !a.aspectGroup || !a.planetMap || !a.planetDisp || a.pal !== skyPalette() || !next || !next.chart){ return false; }
		if((!swap && !flags && same(disp, a.planetDisp)) || (swap && !sameSky(a.chartObj, next))){ return false; }
		this.tag();      // 眼前的连线各是哪一条:照换之前的那张表认
		a.hide = false;
		if(o.fields){ a.fields = o.fields; }
		a.chartObj = next; a.chartDisp = o.chartDisp || a.chartDisp; a.chartDispNum = num; a.planetDisp = disp; a.keyPlanets = o.keyPlanets;
		if(swap){ const by = new Map(objectsOf(next).map((x)=>[x.id, x])); [a.planetMap, a.planetEarthMap].forEach((m)=>m.forEach((g, id)=>{ if(by.has(id)){ g.planet = by.get(id); } })); }
		if(flags & AXES){ a.initAxesLines(); }
		if(flags & (BY_SIGN | GLYPH)){ a.planetMap.forEach((g, id)=>this.stale.add(id)); }
		if(flags & BY_SIGN){ a.planetEarthMap.forEach((g, id)=>this.staleNear.add(id)); }
		this.plan();
		if(a.wake){ a.wake(2); }
		return true;
	}

	/** 眼前有的与该有的比一遍:多的当场撤,缺的、要重画的排进去一帧画几块 */
	plan(){
		const { a } = this, three = !!(a.chartDispNum & THREE_ASP), axes = !!(a.chartDispNum & AXES), objs = objectsOf(a.chartObj), want = objs.filter((x)=>a.planetDisp.has(x.id) && !(axes && ANGLES.includes(x.id))), keep = new Set(want.map((x)=>x.id));
		const drop = (map, ids)=>map.forEach((g, id)=>{ if(!ids.has(id)){ a.disposeGroupDeep(g); if(g.parent){ g.parent.remove(g); } map.delete(id); } });
		const near = want.filter((x)=>!ANGLES.includes(x.id)), nearIds = new Set(near.map((x)=>x.id));
		drop(a.planetMap, keep); drop(a.planetEarthMap, nearIds);
		const lost = !!a.focusId && !keep.has(a.focusId);      // 正突出着的那颗撤掉了:别的线不必再压暗
		if(lost){ a.focusId = null; }
		this.todo = [];
		const spot = a.labelSpots();
		// 添星体:还是桌面版那一段来画,只是这一回只让它画这一颗
		const only = (id, f)=>{ const all = a.planetDisp, undo = shadowMethods(a, { labelSpots: ()=>spot }); a.planetDisp = new Set([id]); try{ f(); }finally{ a.planetDisp = all; undo(); } };
		want.forEach((x)=>{ if(!a.planetMap.has(x.id)){ this.stale.delete(x.id); this.todo.push(()=>only(x.id, ()=>a.initPlanets(a.radius, a.planetMap, false))); } });
		// 连线:留着还成立的,撤掉不该有的,缺的一颗星一颗星地补
		const table = tableOf(a.chartObj), on = !!(a.chartDispNum & LINES), seen = new Set(), fits = new Set();
		if(on){ Object.keys(table).forEach((id)=>{ if(keep.has(id)){ itemsOf(table[id]).forEach((x)=>{ if(keep.has(x.id) && (three || !(AstroConst.THREE_PLANETS.has(id) && AstroConst.THREE_PLANETS.has(x.id)))){ fits.add(pairKey(id, x.id, x.asp)); } }); } }); }
		a.aspectGroup.children.slice().forEach((g)=>{ const key = g.userData.questKey; if(fits.has(key) && !seen.has(key)){ seen.add(key); } else { a.disposeGroupDeep(g); a.aspectGroup.remove(g); } });
		if(lost){ a.applyFocus(); }
		Object.keys(table).forEach((id)=>{
			if(!keep.has(id) || !itemsOf(table[id]).some((x)=>{ const k = pairKey(id, x.id, x.asp); return fits.has(k) && !seen.has(k); })){ return; }
			this.todo.push(()=>{ a.initAspect({ id }, table[id], seen); this.tag(); if(a.focusId){ a.applyFocus(); } });
		});
		// 名牌:错开的位置变了、或要换写法的,重画那几块
		want.forEach((x)=>{
			const g = a.planetMap.get(x.id), t = g && g.userData.tag, s = spot[x.id] || { dLon: 0, level: 0 };
			if(g && (this.stale.has(x.id) || !t || t.level !== s.level || Math.abs(t.turn - s.dLon * D) > 1e-9)){ this.todo.push(()=>{ this.stale.delete(x.id); if(a.planetMap.get(x.id) === g){ a.dressPlanet(g, g.planet, s, false); } }); }
		});
		// 贴着地球的那一圈小星
		const peer = Array.from(a.planetEarthMap.values())[0], opt = a.chartOpt || {}, shown = peer ? peer.visible : !opt['隐藏地球'] && !opt['隐藏地球附近星体'];
		near.forEach((x)=>{
			const g = a.planetEarthMap.get(x.id);
			if(!g){ this.staleNear.delete(x.id); this.todo.push(()=>only(x.id, ()=>{ a.initPlanets(a.radius * RING.earth * 1.02, a.planetEarthMap, true); const made = a.planetEarthMap.get(x.id); if(made){ made.visible = shown; } })); }
			else if(this.staleNear.has(x.id)){ this.todo.push(()=>{ this.staleNear.delete(x.id); if(a.planetEarthMap.get(x.id) === g){ a.dressPlanet(g, g.planet, null, true); } }); }
		});
		if(!this.todo.length){ this.stars.names(); }      // 只撤不添:让出来的地方星名补上
		this.poke();
		if(!this.live){ this.finish(); }      // 没人每帧来叫:当场画完
	}

	// 连线各记着自己是哪一条
	tag(){
		const { a } = this, table = tableOf(a.chartObj);
		a.aspectGroup.children.forEach((g)=>{
			if(g.userData.questKey){ return; }
			const [p, q] = g.userData.pair || [], find = (x, y)=>table[x] && itemsOf(table[x]).find((i)=>i.id === y), hit = find(p, q) || find(q, p);
			g.userData.questKey = hit ? pairKey(p, q, hit.asp) : `?${g.id}`;
		});
	}

	// ---------- 显示设置 ----------
	keep(){ safeLocalStorageSet(ChartOptKey, JSON.stringify(this.a.chartOpt)); }

	option(key, val){
		const { a, real } = this;
		if(!EFFECT[key] && key !== '摄像机旋转'){ real.applyOption.call(a, key, val); return; }      // 换画法之类:桌面版自己办
		a.chartOpt[key] = val;
		this.keep();
		this.redo([key]);
	}

	/** 拖着杆:照这个数看一眼,不存也不算数 */
	attempt(key, val){ if(TRIED.has(EFFECT[key])){ this.stars.show({ ...this.a.chartOpt, [key]: val }); } }

	reset(){
		const { a } = this, was = a.chartOpt;
		a.chartOpt = defaultChartOpt(styleOf(was));
		this.keep();
		this.redo(Object.keys(EFFECT).filter((k)=>was[k] !== a.chartOpt[k]), false);
	}

	// aim = 平面的镜头要不要跟着摆(全部恢复默认时桌面版让镜头留在原处)
	redo(keys, aim = true){
		const { a } = this, want = new Set(keys.map((k)=>EFFECT[k])), R = a.radius;
		const drop = (g)=>{ if(g){ a.disposeGroupDeep(g); if(g.parent){ g.parent.remove(g); } } };
		const paint = (g, hex)=>{ if(g){ g.traverse((o)=>{ if((o.isLine || o.isLineSegments2 || o.isLine2) && o.material && o.material.color){ o.material.color.set(hex); } }); } };
		const grid = ()=>a.skyGroup.children.find((o)=>o.name === 'lonTicksMerged');
		const work = {
			circles: ()=>{ a.initRealCircles(); if(keys.includes('地平圈')){ a.hideEarth(); } },
			wheel: ()=>{ drop(a.wheelGroup); a.initWheel(R); },
			grid: ()=>{ drop(grid()); a.initGraticule(R); },
			houses: ()=>a.initHouses(R),
			tilt: ()=>{ a.updateTilt(); if(aim){ a.setupCameraPos(); } },
			earth: ()=>a.hideEarth(),
			names: ()=>a.rebuildStars(),
			stars: ()=>this.stars.place(a.chartOpt),
			layers: ()=>a.applyStarVisibility(),
			light: ()=>a.starGroups().forEach((g)=>g.traverse((o)=>{ if(o.isSprite){ a.applyAmbientToSprite(o); } })),
			halo: ()=>a.planetMap.forEach((g)=>g.children.forEach((o)=>{ if(o.name === 'SunHalo' && o.material){ a.tintSunHalo(o); } })),
			line: ()=>[a.plain() ? a.wheelGroup : null, a.houseGroup, grid()].forEach((g)=>paint(g, a.lineColor())),
			text: ()=>{ a.initAxesLines(); a.planetMap.forEach((g, id)=>this.stale.add(id)); this.tag(); this.plan(); },
			back: ()=>a.applyBackground(),
			camera: ()=>{ a.camera.fov = a.chartOpt['摄像机视野']; a.camera.updateProjectionMatrix(); if(aim){ a.setupCameraPos(); } },
		};
		ORDER.forEach((k)=>{ if(want.has(k)){ work[k](); } });
		this.stars.show(a.chartOpt);
		this.poke();
		if(a.wake){ a.wake(2); }
	}

	info(){ return { stars: this.stars.items.length, waiting: this.todo.length, laps: this.held.on ? this.held.laps() : tagLaps(this.a, this.stars.hang), held: this.held.on }; }
}
