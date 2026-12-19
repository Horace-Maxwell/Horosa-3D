// 描二十八宿的画面(Babylon,天文馆):这一宿的星亮成金点、下一颗该连的那颗一闪一闪、
// 已连上的线是一根金色细管、没连的是一道淡淡的虚影;捏着时从当前那颗拉出一根跟着手走的线。
// 全在天球的场景坐标里(与天文馆画星官同一半径),跟着天一起被人节点换算;与天空同在第 3 组画。
const GROUP = 3;
const DOT = 7;          // 星点直径(场景单位;半径 786 处约 0.5°)
const TUBE = 0.9;       // 连线粗细
const GUIDE_ALPHA = 0.16;

export function babylonTraceView(B, scene){
	const made = [];
	const root = new B.TransformNode('quest-xr-trace', scene);
	made.push(root);
	const mat = (name, r, g, b, alpha)=>{
		const m = new B.StandardMaterial(name, scene);
		m.disableLighting = true;
		m.emissiveColor = new B.Color3(r, g, b);
		m.diffuseColor = new B.Color3(0, 0, 0);
		m.alpha = alpha;
		m.backFaceCulling = false;
		made.push(m);
		return m;
	};
	const dotMat = mat('quest-xr-trace-dot', 1, 0.8, 0.42, 0.95);
	const hotMat = mat('quest-xr-trace-hot', 1, 1, 0.86, 1);
	const lineMat = mat('quest-xr-trace-line', 1, 0.76, 0.32, 0.92);
	const guideMat = mat('quest-xr-trace-guide', 1, 0.86, 0.6, GUIDE_ALPHA);
	const doneMat = mat('quest-xr-trace-done', 1, 0.92, 0.64, 1);
	const dots = [];
	const tubes = [];
	let band = null;
	let figKey = null;
	let ver = -1;
	let shown = false;
	const vec = (p)=>new B.Vector3(p.x, p.y, p.z);
	const tube = (name, a, b, inst)=>{
		const path = [vec(a), vec(b)];
		if(inst){
			return B.MeshBuilder.CreateTube(name, { path, radius: TUBE, instance: inst });
		}
		const t = B.MeshBuilder.CreateTube(name, { path, radius: TUBE, tessellation: 6, updatable: true }, scene);
		t.parent = root;
		t.renderingGroupId = GROUP;
		t.isPickable = false;
		made.push(t);
		return t;
	};
	const dotAt = (i)=>{
		while(dots.length <= i){
			const d = B.MeshBuilder.CreateSphere(`quest-xr-trace-dot-${dots.length}`, { diameter: 1, segments: 8 }, scene);
			d.parent = root;
			d.renderingGroupId = GROUP;
			d.isPickable = false;
			d.setEnabled(false);
			made.push(d);
			dots.push(d);
		}
		return dots[i];
	};
	const hideFrom = (list, n)=>{
		for(let i = n; i < list.length; i += 1){
			if(list[i] && list[i].isEnabled()){ list[i].setEnabled(false); }
		}
	};
	return {
		// fig = 星宿图形;pos[i] = 第 i 颗星的场景位置 { x, y, z, alt } 或 null;posVer 变了才重摆连线;
		// st = { drawn: Set(线序号), current, next, hover, celebrate: 0 ~ 1(描完后的余辉), hideBelow, t(秒,给闪烁) }
		show(fig, pos, posVer, st){
			shown = true;
			const key = fig ? fig.name : null;
			if(key !== figKey){
				figKey = key;
				ver = -1;
				tubes.forEach((t)=>{ if(t){ t.setEnabled(false); } });
			}
			if(!fig){
				hideFrom(dots, 0);
				return;
			}
			const vis = (p)=>!!p && !(st.hideBelow && p.alt < -0.3);
			const pulse = 1 + 0.28 * Math.sin((st.t || 0) * 7);
			fig.stars.forEach((s, i)=>{
				const d = dotAt(i);
				const p = pos[i];
				const on = vis(p);
				if(d.isEnabled() !== on){ d.setEnabled(on); }
				if(!on){
					return;
				}
				d.position.set(p.x, p.y, p.z);
				let k = DOT;
				if(i === st.next){ k *= 1.35 * pulse; }else if(i === st.current){ k *= 1.3; }
				if(i === st.hover){ k *= 1.25; }
				d.scaling.set(k, k, k);
				d.material = i === st.next || i === st.current || st.celebrate > 0 ? hotMat : dotMat;
			});
			hideFrom(dots, fig.stars.length);
			const moved = posVer !== ver;
			ver = posVer;
			fig.lines.forEach(([a, b], li)=>{
				const pa = pos[a];
				const pb = pos[b];
				const on = vis(pa) && vis(pb);
				let t = tubes[li];
				if(on && (!t || moved)){
					try{
						t = tube(`quest-xr-trace-line-${li}`, pa, pb, t || null);
						tubes[li] = t;
					}catch(e){
						t = null;   // 管子建不出来:少画这一段
					}
				}
				if(!t){
					return;
				}
				if(t.isEnabled() !== on){ t.setEnabled(on); }
				t.material = st.celebrate > 0 ? doneMat : (st.drawn.has(li) ? lineMat : guideMat);
			});
			hideFrom(tubes, fig.lines.length);
			doneMat.alpha = st.celebrate > 0 ? 0.55 + 0.45 * st.celebrate : 1;
		},
		// 捏着时从当前那颗拉到手指着的地方的那根线;from / to 为 null 收起
		band(from, to){
			if(!from || !to){
				if(band && band.isEnabled()){ band.setEnabled(false); }
				return;
			}
			try{
				band = band ? B.MeshBuilder.CreateTube('quest-xr-trace-band', { path: [vec(from), vec(to)], radius: TUBE * 0.6, instance: band })
					: (()=>{
						const t = B.MeshBuilder.CreateTube('quest-xr-trace-band', { path: [vec(from), vec(to)], radius: TUBE * 0.6, tessellation: 6, updatable: true }, scene);
						t.parent = root;
						t.renderingGroupId = GROUP;
						t.isPickable = false;
						t.material = lineMat;
						made.push(t);
						return t;
					})();
				if(!band.isEnabled()){ band.setEnabled(true); }
			}catch(e){ /* 拉线只是辅助 */ }
		},
		hide(){
			if(!shown){
				return;
			}
			shown = false;
			figKey = null;
			hideFrom(dots, 0);
			hideFrom(tubes, 0);
			if(band && band.isEnabled()){ band.setEnabled(false); }
		},
		dispose(){
			made.slice().reverse().forEach((o)=>{ try{ o.dispose(); }catch(e){ /* 已随场景释放 */ } });
			made.length = 0;
			dots.length = 0;
			tubes.length = 0;
			band = null;
		},
	};
}
