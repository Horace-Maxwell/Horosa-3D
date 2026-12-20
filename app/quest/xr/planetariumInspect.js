// 天文馆交给头显「指向与查看」的接口(见 inspector.js 的 adapter;Babylon 世界坐标)。
// 详情、天区读数、选中同步一律走平面画面组件已有的出口(selectionDetail / skyReadoutRows / skyPositionOf),不另算一份
import { L, trTerm, trRows, getLang } from '../questI18n';
import { bodyName, bodyEnglishName } from '../../components/planetarium/babylon/itemText';
import { starDisplayLabel } from '../../components/planetarium/planetariumStarSearch';
import { angularPick } from './paneInspect';

const DEG = Math.PI / 180;

// —— 天文馆(PlanetariumBabylon 组件 inst,渲染器 inst.renderer;Babylon 世界坐标) ——

const BAB = ()=>(typeof window !== 'undefined' && window.BABYLON) || null;
const plain = (p)=>(p ? { x: p.x, y: p.y, z: p.z } : null);

// 天文馆星体名:中文界面用桌面版的中文名;英文界面用英文名(行星 / 月亮等有英文表,恒星用星表名)
export function planetariumName(item){
	if(!item){
		return '';
	}
	if(getLang() === 'zh'){
		return bodyName(item);
	}
	const en = bodyEnglishName(item);
	if(en && en !== '--' && !/[㐀-鿿]/.test(en)){
		return en;
	}
	const cand = [item.properName, item.name, item.bayer, item.id].find((x)=>x && !/[㐀-鿿]/.test(`${x}`));
	return cand ? `${cand}` : trTerm(bodyName(item), true);
}

export function planetariumInspect(inst){
	const R = ()=>(inst && !inst._isUnmounted ? inst.renderer : null);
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
			const below = hidesBelow(r);
			const items = [];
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
			let best = -1;
			let bestScore = Infinity;
			for(let i = 0; i < cat.length && i < parts.length; i += 1){
				const p = parts[i] && parts[i].position;
				if(!p){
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
		label(t){
			if(t.readout){
				return { title: L('这片天区', 'Sky position') };
			}
			const mag = Number(t.item && t.item.mag);
			return {
				title: nameOf(t.item),
				kicker: Number.isFinite(mag) ? L(`星等 ${mag.toFixed(1)}`, `mag ${mag.toFixed(1)}`) : '',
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
			if(typeof inst.selectionDetail !== 'function'){
				return null;
			}
			// 播放中页面状态里的时刻一秒才写一次(见 holdPlaybackState):详情按画面上这一帧的时刻算,和面板上的时刻一致
			const live = inst.playbackLastFrameTime;
			const at = live && inst.state && live !== inst.state.time ? Object.create(inst, { state: { value: { ...inst.state, time: live } } }) : inst;
			const d = at.selectionDetail(t.item);
			const title = nameOf(d.item);
			const sub = getLang() === 'zh' ? d.subtitle : (d.subtitle && d.subtitle !== title && !/[㐀-鿿]/.test(d.subtitle) ? d.subtitle : '');
			return { kicker: L('天文馆', 'Planetarium'), title, subtitle: sub, rows: trRows(d.rows) };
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
				return { mesh: m };
			}
			return t.item.tint ? { color: t.item.tint, mag: Number(t.item.mag) } : null;
		},
		// 点空处:读出那个方向的天区坐标(与平面画面点空白处同一套)
		emptyPick(ray){
			const r = R();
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
			if(t && t.item){
				inst.setState({ selected: t.item, skyReadout: null });
			}else if(t && t.readout){
				inst.setState({ selected: null, skyReadout: t.readout });
			}else{
				inst.setState({ selected: null, skyReadout: null });
			}
		},
	};
}
