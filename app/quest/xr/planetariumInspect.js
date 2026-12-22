// 天文馆交给头显「指向与查看」的接口(见 inspector.js 的 adapter;Babylon 世界坐标)。
// 详情、天区读数、选中同步一律走平面画面组件已有的出口(selectionDetail / skyReadoutRows / skyPositionOf),不另算一份
import { L, trTerm, trRows, getLang, mansionName, starCode } from '../questI18n';
import { bodyName, bodyEnglishName } from '../../components/planetarium/babylon/itemText';
import { starDisplayLabel, starProperName } from '../../components/planetarium/planetariumStarSearch';
import { angularPick } from './paneInspect';
import { starColor } from './skyStars';
import { DEEP_SKY, deepFact, deepName } from './tonight';
import { planetariumSky } from './planetariumSky';

const DEG = Math.PI / 180;
export const PICK_MAG = 4.2;      // 不开放大镜时,点得到几等以内的暗星(约六百颗)

// —— 天文馆(PlanetariumBabylon 组件 inst,渲染器 inst.renderer;Babylon 世界坐标) ——

// 星表里排第几(按编号;星表换了重建索引)
const books = new WeakMap();
const indexOf = (r, item)=>{
	const cat = r.starFullCatalog;
	if(!cat || !item || !item.id){ return -1; }
	if(!books.has(cat)){ books.set(cat, new Map(cat.map((s, i)=>[s.id, i]))); }
	const i = books.get(cat).get(item.id);
	return i === undefined ? -1 : i;
};
export const lightYears = (ly)=>(ly < 100 ? ly.toFixed(1) : `${Math.round(ly / (ly < 1000 ? 1 : 10)) * (ly < 1000 ? 1 : 10)}`);

const BAB = ()=>(typeof window !== 'undefined' && window.BABYLON) || null;
const plain = (p)=>(p ? { x: p.x, y: p.y, z: p.z } : null);

// 天文馆星体名:中文界面用桌面版的中文名;英文界面用英文名(行星 / 月亮等有英文表,恒星用星表名)
export function planetariumName(item){
	if(item && item.kind === 'deepSky'){ return deepName(item); }
	if(!item){
		return '';
	}
	if(getLang() === 'zh'){
		return bodyName(item);
	}
	const named = item.kind === 'catalogStar' ? starProperName(item) : null;   // 有专名的亮星写专名,不写星表编号
	if(named && named.proper){
		return named.proper;
	}
	if(item.layer === 'su28'){
		return mansionName(bodyName(item));
	}
	const en = bodyEnglishName(item);
	if(en && en !== '--' && !/[㐀-鿿]/.test(en)){
		return en;
	}
	const cand = [item.properName, item.name, item.bayer, item.id].find((x)=>x && !/[㐀-鿿]/.test(`${x}`));
	return cand ? starCode(cand) : trTerm(bodyName(item), true);
}

// 两个方向(从天球中心看)相距几度;哪个没有位置 = null
export function apart(a, b){
	const la = a ? Math.hypot(a.x, a.y, a.z) : 0;
	const lb = b ? Math.hypot(b.x, b.y, b.z) : 0;
	if(!(la > 0 && lb > 0)){
		return null;
	}
	const u = [a.x / la, a.y / la, a.z / la];
	const v = [b.x / lb, b.y / lb, b.z / lb];
	const cross = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]);
	return Math.atan2(cross, u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / DEG;
}

export function planetariumInspect(inst){
	const R = ()=>(inst && !inst._isUnmounted ? inst.renderer : null);
	const geo = planetariumSky(inst);
	// 地表观测、开着地面时,地平线下的看不见,也不让点中(射线朝地面指不会选到脚底下的星)
	const hidesBelow = (r)=>r.viewMode !== 'orbit' && !(r.layers && r.layers.ground === false);
	const nameOf = planetariumName;
	return {
		// widen = 角度门槛的倍数(吸附放宽用,见 magnet.js)
		pick(ray, widen = 1){
			const w = Number(widen) > 0 ? Number(widen) : 1;
			const r = R();
			const B = BAB();
			if(!r || !ray || !B){
				return null;
			}
			// 走进星空时(见 deepStars):各星不在天球上,按真位置认
			if(r._questDeep){
				const i = r._questDeep.pick(ray, w);
				const star = i >= 0 ? (r.starFullCatalog || [])[i] : null;
				if(!star){ return null; }
				const c = starColor(star.colorTemperature);
				const item = { ...star, kind: 'catalogStar', layer: 'stars', tint: { r: c[0], g: c[1], b: c[2] } };
				const label = starDisplayLabel(star);
				if(label){ item.displayName = label; }
				return { key: `s:${star.hipId != null ? star.hipId : (star.name || i)}`, item };
			}
			const below = hidesBelow(r);
			const items = [];
			// 星团、星云、星系(肉眼看得见的那几处):天够黑时认
			const fr = r.layers && r.layers.stars !== false && !(r._questStarLimit < 4) ? geo.frame() : null;
			if(fr){
				DEEP_SKY.forEach((o)=>{
					const p = geo.project(o, fr, 800);
					if(p && !(below && p.y < -4)){ items.push({ key: `n:${o.id}`, item: { ...o, kind: 'deepSky' }, pos: { x: p.x, y: p.y, z: p.z } }); }
				});
			}
			const seen = new Set();
			const meshes = r.bodyMeshes || {};
			Object.keys(meshes).forEach((k)=>{
				const m = meshes[k];
				if(!m || seen.has(m)){
					return;
				}
				seen.add(m);
				const body = m.metadata && m.metadata.body;
				if(!body || (m.isDisposed && m.isDisposed()) || (m.isEnabled && !m.isEnabled()) || m.isVisible === false){
					return;
				}
				const p = m.getAbsolutePosition();
				if(below && p.y < -0.005 * Math.hypot(p.x, p.y, p.z)){
					return;
				}
				if(/^bright-star-/.test(m.name || '') && Number.isFinite(r._questStarLimit) && Number(body.mag) > r._questStarLimit){ return; }
				items.push({ key: `b:${body.id || body.name || k}`, item: body, pos: plain(p) });
			});
			// 从外面看(天球心在世界原点、人在球外):透明的球前后两半的星可能挨在准星两侧,朝着人的那半优先;
			// 那半边没有才看背面(隔着球也能选到背面的星)
			const outside = r.viewMode === 'orbit';
			const facing = (p)=>p.x * ray.origin.x + p.y * ray.origin.y + p.z * ray.origin.z >= 0;
			const near = outside ? items.filter((it)=>facing(it.pos)) : items;
			const hb = angularPick(ray, near, 2.2 * w) || (outside && near.length < items.length ? angularPick(ray, items, 2.2 * w) : null);
			if(hb){
				return { key: hb.key, item: hb.item };
			}
			// 暗星:粒子云里按星表序号;射线换到星云网格的本地坐标里比夹角(不为每颗星新建向量)
			if(r.layers && r.layers.stars === false){
				return null;
			}
			const cat = r.starCatalog || [];
			const parts = r.starPcs && r.starPcs.particles;
			if(!cat.length || !parts || !r.starMesh){
				return null;
			}
			const inv = r.starMesh.getWorldMatrix().clone().invert();
			const o = B.Vector3.TransformCoordinates(new B.Vector3(ray.origin.x, ray.origin.y, ray.origin.z), inv);
			const d = B.Vector3.TransformNormal(new B.Vector3(ray.direction.x, ray.direction.y, ray.direction.z), inv).normalize();
			const wm = r.starMesh.getWorldMatrix();
			const cosMax = Math.cos(1.6 * w * DEG);
			// 天色里看不见的不点(见 realSky);满天是星时随手一指总挨着一颗暗的,名牌乱跳、也点不到空处:
			// 平时只认亮一些的,放大镜里(拾取收窄)越放大认得越暗
			const seen0 = Math.min(Number.isFinite(r._questStarLimit) ? r._questStarLimit : 99, PICK_MAG + 2.2 * Math.max(0, Math.log2(1 / w)));
			let best = -1;
			let bestScore = Infinity;
			for(let i = 0; i < cat.length && i < parts.length; i += 1){
				const p = parts[i] && parts[i].position;
				if(!p || Number(cat[i].mag) > seen0){
					continue;
				}
				const vx = p.x - o.x;
				const vy = p.y - o.y;
				const vz = p.z - o.z;
				const l = Math.hypot(vx, vy, vz);
				const c = l > 0 ? (vx * d.x + vy * d.y + vz * d.z) / l : -1;
				if(c < cosMax){
					continue;
				}
				const ang = Math.acos(Math.min(1, c)) / DEG;
				const mag = Number(cat[i].mag);
				let score = ang + 0.12 * (Number.isFinite(mag) ? mag : 6);   // 同样近时亮星优先
				if(outside){
					const w = B.Vector3.TransformCoordinates(p, wm);
					if(!facing(w)){ score += 3; }   // 背面的星:同样近时让给朝着人的那半
				}
				if(score < bestScore){
					if(below){
						const w = B.Vector3.TransformCoordinates(p, wm);
						if(w.y < -0.005 * w.length()){
							continue;
						}
					}
					bestScore = score;
					best = i;
				}
			}
			if(best < 0){
				return null;
			}
			const star = cat[best];
			const item = { ...star, kind: 'catalogStar', layer: 'stars' };
			const pc = parts[best].color;
			if(pc && Number.isFinite(pc.r)){ item.tint = { r: pc.r, g: pc.g, b: pc.b }; }   // 摘到手上时照它在天上的颜色
			const label = starDisplayLabel(star);
			if(label){ item.displayName = label; }
			return { key: `s:${star.hipId != null ? star.hipId : (star.name || best)}`, item };
		},
		// 开着一颗星的信息卡、又指向另一颗:顺手写上两者相距几度(从人这里看过去的角距)
		label(t, from){
			const gap = from ? apart(this.position(t), this.position(from)) : null;
			const far = gap === null ? '' : L(`距${from.readout ? '选中处' : nameOf(from.item)} ${gap.toFixed(1)}°`, `${gap.toFixed(1)}° from ${from.readout ? 'the chosen spot' : nameOf(from.item)}`);
			if(t.readout){
				return { title: L('这片天区', 'Sky position'), kicker: far };
			}
			if(t.item && t.item.kind === 'deepSky'){ return { title: deepName(t.item), kicker: [t.item.cat, far].filter(Boolean).join(' · ') }; }
			const mag = Number(t.item && t.item.mag);
			return {
				title: nameOf(t.item),
				kicker: [Number.isFinite(mag) ? L(`星等 ${mag.toFixed(1)}`, `mag ${mag.toFixed(1)}`) : '', far].filter(Boolean).join(' · '),
			};
		},
		detail(t){
			if(t.readout){
				return {
					kicker: L('天文馆 · 天区读数', 'Planetarium · sky readout'),
					title: L('这片天区', 'Sky position'),
					rows: trRows(typeof inst.skyReadoutRows === 'function' ? inst.skyReadoutRows(t.readout) : []),
				};
			}
			if(t.item && t.item.kind === 'deepSky'){
				const f = geo.frame();
				const p = f ? geo.project(t.item, f) : null;
				const h = (v)=>`${Math.floor(v / 15)}h ${String(Math.round((v / 15 % 1) * 60)).padStart(2, '0')}m`;
				return {
					kicker: L('天文馆', 'Planetarium'), title: deepName(t.item), subtitle: t.item.cat,
					rows: [
						[L('说明', 'About'), deepFact(t.item)],
						...(p ? [[L('地平坐标', 'Horizontal'), L(`高度 ${p.alt.toFixed(1)}°`, `Alt ${p.alt.toFixed(1)}°`)]] : []),
						[L('赤道坐标', 'Equatorial'), L(`赤经 ${h(t.item.ra)} · 赤纬 ${t.item.decl.toFixed(1)}°`, `RA ${h(t.item.ra)} · Dec ${t.item.decl.toFixed(1)}°`)],
					],
				};
			}
			if(typeof inst.selectionDetail !== 'function'){
				return null;
			}
			// 播放中页面状态里的时刻一秒才写一次(见 holdPlaybackState):详情按画面上这一帧的时刻算,和面板上的时刻一致
			const live = inst.playbackLastFrameTime;
			const at = live && inst.state && live !== inst.state.time ? Object.create(inst, { state: { value: { ...inst.state, time: live } } }) : inst;
			const d = at.selectionDetail(t.item);
			const title = nameOf(d.item);
			const idText = (x)=>`${x === undefined || x === null ? '' : x}`.split(' / ').map(starCode).join(' / ');
			const full = idText(d.subtitle).replace(/ \/ [㐀-鿿]$/, '');
			const sub = getLang() === 'zh' || (full !== title && !/[㐀-鿿]/.test(full)) ? full : '';
			// 标题、副题已经写了的行不再重复一遍
			const kind = (d.rows.find((r)=>r[0] === '类型') || [])[1];
			const rows = d.rows.filter((r)=>r[0] !== '具体名称' && !(r[0] === '图层' && r[1] === kind) && !(r[0] === '编号/别名' && (idText(r[1]) === sub || idText(r[1]) === full || d.item.layer === 'su28')));
			const out = trRows(rows.map((r)=>[r[0], idText(r[1])]));
			// 恒星有多远(依巴谷 / 盖亚的视差,见 deepStars)
			const r = R();
			const i = r && r._questLight ? indexOf(r, d.item) : -1;
			const ly = i >= 0 ? r._questLight(i) : null;
			if(ly){ out.splice(Math.min(3, out.length), 0, [L('距离', 'Distance'), L(`${lightYears(ly)} 光年`, `${lightYears(ly)} light-years`)]); }
			return { kicker: L('天文馆', 'Planetarium'), title, subtitle: sub, rows: out };
		},
		position(t){
			const r = R();
			if(!r){
				return null;
			}
			if(t.readout){
				const v = t.readout.vector;
				return v ? { x: v.x * 760, y: v.y * 760, z: v.z * 760 } : null;
			}
			if(t.item && t.item.kind === 'deepSky'){
				const f = geo.frame();
				return f ? plain(geo.project(t.item, f, 800)) : null;
			}
			if(r._questDeep){
				const i = indexOf(r, t.item);
				const p = i >= 0 ? r._questDeep.position(i) : null;
				if(p){ return { x: p[0], y: p[1], z: p[2] }; }
			}
			return plain(typeof r.skyPositionOf === 'function' ? r.skyPositionOf(t.item) : null);
		},
		// 摘到手上时的样子:太阳 / 月亮 / 行星 / 亮星交出天上那颗球(带贴图);暗星交出它在天上的颜色与星等
		figure(t){
			const r = R();
			if(!r || !t || !t.item){
				return null;
			}
			const meshes = r.bodyMeshes || {};
			const m = (t.item.id && meshes[t.item.id]) || (t.item.name && meshes[t.item.name]) || null;
			if(m && !(m.isDisposed && m.isDisposed())){
				if(/^bright-star-/.test(m.name || '')){      // 恒星就是一点光,不拿那颗示意的小球
					const c = starColor(t.item.colorTemperature);
					return { color: { r: c[0], g: c[1], b: c[2] }, mag: Number(t.item.mag) };
				}
				return { mesh: m };
			}
			return t.item.tint ? { color: t.item.tint, mag: Number(t.item.mag) } : null;
		},
		// 点空处:读出那个方向的天区坐标(与平面画面点空白处同一套)
		emptyPick(ray){
			const r = R();
			if(r && r._questDeep){ return null; }
			const B = BAB();
			if(!r || !B || !ray || typeof r.skyReadoutFromVector !== 'function'){
				return null;
			}
			const rd = r.skyReadoutFromVector(new B.Vector3(ray.direction.x, ray.direction.y, ray.direction.z));
			if(!rd){
				return null;
			}
			return { key: `sky:${Math.round((rd.ra || 0) * 20)}:${Math.round((rd.decl || 0) * 20)}`, readout: rd, lockable: false };
		},
		// 选中同步到平面画面(详情卡、选中环跟着);天区读数走平面画面的读数卡
		select(t){
			if(!inst || inst._isUnmounted){
				return;
			}
			if(t && t.item && t.item.kind !== 'deepSky'){      // 星团星云平面画面里没有
				inst.setState({ selected: t.item, skyReadout: null });
			}else if(t && t.readout){
				inst.setState({ selected: null, skyReadout: t.readout });
			}else{
				inst.setState({ selected: null, skyReadout: null });
			}
		},
	};
}
