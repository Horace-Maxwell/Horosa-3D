// 3D 星盘(简洁画法)交给头显「指向与查看」的接口(见 inspector.js 的 adapter)。只读桌面版组件已有的数据与详情出口,不另算一份。
import { L, trTerm, trRows, englishName, getLang } from '../questI18n';
import { sph } from '../../components/astro3d/sphMath';
import * as AstroHelper from '../../components/astro/AstroHelper';
import { createFacts } from './skyball/bodyFacts';
import { faces, createFaces, MORE } from './skyball/cardFaces';
import { nameOf } from './skyball/readTree';

const DEG = Math.PI / 180;

// 角度拾取:与射线夹角最小、不超过 maxDeg 的那一个(头显里星体很小,不靠网格求交)。
// items: [{ key, pos:{x,y,z} }];返回 item 或 null
export function angularPick(ray, items, maxDeg = 3){
	if(!ray || !ray.origin || !ray.direction){
		return null;
	}
	const d = ray.direction;
	const dl = Math.hypot(d.x, d.y, d.z);
	if(!(dl > 0)){
		return null;
	}
	let best = null;
	let bestCos = Math.cos(maxDeg * DEG);
	(items || []).forEach((it)=>{
		const p = it && it.pos;
		if(!p){
			return;
		}
		const vx = p.x - ray.origin.x;
		const vy = p.y - ray.origin.y;
		const vz = p.z - ray.origin.z;
		const l = Math.hypot(vx, vy, vz);
		if(!(l > 0)){
			return;
		}
		const c = (vx * d.x + vy * d.y + vz * d.z) / (l * dl);
		if(c > bestCos){
			bestCos = c;
			best = it;
		}
	});
	return best;
}

function worldPos(obj){
	if(!obj){
		return null;
	}
	if(typeof obj.updateWorldMatrix === 'function'){
		obj.updateWorldMatrix(true, false);
	}
	const e = obj.matrixWorld && obj.matrixWorld.elements;
	return e && e.length >= 15 ? { x: e[12], y: e[13], z: e[14] } : null;
}

// —— 3D 星盘(Astro3D 实例) ——
// 星体对象:getPlanetsAry() 里每个对象(或其父链)带 planet;同一颗星可能有本体、光晕、名牌几件,按 id 去重取本体
function chartBodies(a){
	const out = new Map();
	let list = [];
	try{
		list = typeof a.getPlanetsAry === 'function' ? a.getPlanetsAry() || [] : [];
	}catch(e){
		list = [];
	}
	list.forEach((o)=>{
		if(!o || o.visible === false){
			return;
		}
		const planet = typeof a.planetOfNode === 'function' ? a.planetOfNode(o) : null;
		if(!planet || planet.id === undefined || planet.id === null){
			return;
		}
		const k = `p:${planet.id}`;
		if(!out.has(k) || (!o.isSprite && out.get(k).obj.isSprite)){
			out.set(k, { key: k, id: planet.id, planet, obj: o });
		}
	});
	axisBadges(a).forEach((b)=>{ if(!out.has(b.key)){ out.set(b.key, b); } });
	return out;
}

// 四轴在盘上只有一块名牌(没有星体那样的本体):按黄经找到各自那一块,照样能指、能看详情
const AXIS_IDS = ['Asc', 'MC', 'Desc', 'IC'];
function axisBadges(a){
	const g = a && a.axesGroup;
	if(!g || !g.children || g.visible === false || (a.chartMode && a.chartMode !== 'geo')){
		return [];
	}
	const objects = (a.chartObj && a.chartObj.chart && a.chartObj.chart.objects) || [];
	const tags = g.children.filter((o)=>o && o.isSprite && o.visible !== false);
	return AXIS_IDS.map((id)=>{
		const planet = objects.find((x)=>x && x.id === id);
		if(!planet || !Number.isFinite(Number(planet.lon)) || !tags.length){
			return null;
		}
		const d = sph(Number(planet.lon), 0, 1);
		let best = null;
		let cos = 0.999;
		tags.forEach((o)=>{
			const p = (o.userData && o.userData.questHome) || o.position;      // 让开别的字挪过的,照原处认(见 skyball/plainHeld)
			const l = Math.hypot(p.x, p.y, p.z) || 1;
			const c = (p.x * d.x + p.y * d.y + p.z * d.z) / l;
			if(c > cos){ cos = c; best = o; }
		});
		return best ? { key: `p:${id}`, id, planet: planet.signlon === undefined ? null : planet, obj: best } : null;
	}).filter((x)=>x && x.planet);
}

// 摘到手上的那一件:小球 + 名牌,另拼一份干净的。整组照抄会把名牌连画布一起转成文字(组上记着它),一摘就卡一下
function heldFigure(a, obj){
	const tag = obj && obj.userData && obj.userData.tag;
	const badge = tag && tag.badge;
	if(!badge || typeof badge.clone !== 'function' || typeof obj.constructor !== 'function'){
		return obj;
	}
	const root = new obj.constructor();
	const orb = (obj.children || []).find((o)=>o && o.isMesh && o.geometry && o.geometry.parameters && o.geometry.parameters.radius);
	const name = badge.clone();
	root.add(name);
	if(!orb){
		name.position.set(0, 0, 0);
		return root;
	}
	const ball = orb.clone();
	const h = name.scale.y;
	ball.position.set(0, 0, 0);
	ball.scale.setScalar(h * 0.3 / orb.geometry.parameters.radius);
	name.position.set(0, h * 0.85, 0);
	root.add(ball);
	return root;
}

const chartName = (id, title)=>(getLang() === 'zh' ? title : englishName(id, title));

/** turn(天上的记号) = 转过去看(信息卡里点了与它成相位的一颗) */
export function chart3dInspect(a, { turn = null } = {}){
	const facts = createFacts(), turned = createFaces(), geo = ()=>!a.chartMode || a.chartMode === 'geo';
	// 解盘页、信息卡的名单叫它 b:Sun / x:Asc,指着的叫 p:Sun
	const idOf = (t)=>(t.id !== undefined ? t.id : `${t.ref || t.key}`.replace(/^[bpx]:/, ''));
	const find = (t)=>(t ? chartBodies(a).get(`p:${idOf(t)}`) || null : null);
	// 盘里有、这会儿没画出来的(显示里没勾):照样有卡片
	const known = (t)=>{
		const b = find(t), id = t && idOf(t), planet = b || !t || !a.chartObj || !geo() ? null : AstroHelper.getObject(a.chartObj, id);
		return b || (planet && Number.isFinite(Number(planet.signlon)) ? { id, planet, hidden: true } : null);
	};
	const titleOf = (b, d)=>(b.hidden ? nameOf(b.id) : chartName(b.id, d.title));
	return {
		pick(ray, widen = 1){
			const items = [];
			chartBodies(a).forEach((b)=>{ items.push({ ...b, pos: worldPos(b.obj) }); });
			const hit = angularPick(ray, items, 3 * (Number(widen) > 0 ? Number(widen) : 1));
			return hit ? { key: hit.key, id: hit.id } : null;
		},
		label(t){
			const b = known(t);
			if(!b){
				return { title: t.ref ? nameOf(idOf(t)) : t.key };
			}
			const d = a.planetDetail(b.planet);
			return { title: titleOf(b, d), kicker: trTerm(d.degLine) };
		},
		detail(t){
			const b = known(t);
			if(!b){
				return t && t.ref ? { kicker: L('3D 星盘', '3D chart'), title: nameOf(idOf(t)), subtitle: L('此刻没有它的位置', 'No position for it now'), rows: [] } : null;
			}
			// 宫位、速度、禀赋、古典、相位都是地心盘的。正北的方位后面桌面版留着一个逗号(「360º，」):去掉
			const d = a.planetDetail(b.planet), more = geo() ? facts.of(a.chartObj, b.id) : { base: [], worth: [], classical: [] }, items = geo() ? facts.aspects(a.chartObj, b.id, a.planetDisp) : [];
			return faces({
				kicker: L('3D 星盘 · 天体', '3D chart · body'),
				title: titleOf(b, d),
				subtitle: [trTerm(d.degLine), b.hidden ? L('盘上没有画它', 'not drawn on the chart') : ''].filter(Boolean).join(' · '),
				list: items.length ? { title: L('与谁成相位', 'Aspects to Others'), items } : null,
			}, [...more.base, ...more.worth, ...trRows(d.rows).map(([k, v])=>[k, `${v}`.replace(/[，,]\s*$/, '')])], more.classical, turned.at(idOf(t)));
		},
		// 名单里点了一行:翻到下一面,或转过去看那一颗
		act(id, t){ if(id === MORE){ if(t){ turned.next(idOf(t)); } return; } turned.back(); if(turn){ turn(id); } },
		position(t){
			const b = find(t);
			if(!b){ return null; }
			const home = b.obj.userData && b.obj.userData.questHome;      // 四轴的字让开了:转过去看的还是轴的那一头
			if(!home || !b.obj.parent){ return worldPos(b.obj); }
			const v = b.obj.parent.localToWorld(home.clone());
			return { x: v.x, y: v.y, z: v.z };
		},
		// 选中一颗:只突出它的相位线(与平面里点它一样);关掉卡片全部回来
		select(t){
			if(typeof a.applyFocus !== 'function' || (a.chartMode && a.chartMode !== 'geo')){
				return;
			}
			const at = t ? idOf(t) : null, id = at !== null && a.planetMap && a.planetMap.has(at) ? at : null;
			if(a.focusId !== id){
				a.focusId = id;
				a.applyFocus();
			}
		},
		// 摘到手上时照天上那件的样子
		figure(t){
			const b = find(t);
			return b ? heldFigure(a, b.obj) : null;
		},
	};
}

// 站在球心时藏起来的:球心的地球、贴着它的一圈小星、穿过球心的升降轴与天顶天底轴(人站进去会糊在脸上)
export function chart3dInsideHide(a){
	if(!a){
		return [];
	}
	const rods = a.axesGroup && a.axesGroup.children ? a.axesGroup.children.filter((o)=>!o.isSprite) : [];
	const near = a.planetEarthMap && typeof a.planetEarthMap.values === 'function' ? Array.from(a.planetEarthMap.values()) : [];
	return [a.earthGroup, ...rods, ...near].filter(Boolean);
}
