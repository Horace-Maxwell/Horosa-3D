// 沉浸里每帧要过一遍的网格只给开着的:Babylon 每台相机(头显两只眼各一台)每帧都把 scene.meshes 整个过一遍,
// 而且先调 isReady 再看 isEnabled —— 天文馆关着的图层(星官一层就两千多个网格:线、名牌、沉浸加的带子)照样每帧每只眼过一遍。
// 头显实测:开过「对标专业星图」+ 星官后再关掉星官,三千多个网格里只开着六百多个,照样掉到 34 帧。
// 做法:换掉这个场景的候选来源(Babylon 留的口子 getActiveMeshCandidates,八叉树也走它),只给开着的、有相机会画的
// (layerMask 不为 0;沉浸把天文馆的细线换成带子后,源线的 layerMask 就是 0)。
// 每帧(两只眼共用一份)重算一次:isEnabled 在 Babylon 7 只是读两个缓存的标记,三千多个网格过一遍不到零点一毫秒,
// 远比每只眼对每个网格调 isReady 便宜;每帧重算才不会让刚开的网格(信息卡、名牌、面板、刚开的图层、
// 同数量重建的亮星)晚几帧出现(独立审查指出:隔 10 帧重算时信息卡每次都晚约 0.1 秒冒出来)。网格增删时当拍也重算。
// 再按这只眼的视锥先筛一遍(cull,缺省开):Babylon 是先 isReady、后视锥,一个 isReady 约 4 微秒 —— 星官开着时
// 开着的五百多个网格每只眼都要过,真正在视野里的只有九十来个(头显实测:星官开 63 帧、关 88 帧)。Babylon 取候选之前
// 已按这台相机更新好 scene._frustumPlanes(_renderForCamera:updateTransformMatrix → _evaluateActiveMeshes);
// 视锥外的它本来也不画,先筛掉只省掉 isReady。alwaysSelectAsActiveMesh 的(合并的带子)照旧给。
// 朝着人转的(billboardMode,天文馆的名牌全是)Babylon 每帧都重算世界矩阵(一个约 10 微秒,星官开着时四百来个,
// 头显实测每帧 3.9 毫秒,视野外的也算):朝向变了中心不变 —— 自己、父节点都没动过时,拿上次算好的包围球判视锥,
// 视野外的就不算了;动过(位置 / 缩放 / 旋转改了、换了父节点、父节点矩阵变了)照旧先算。
// 场景挂了八叉树(它自己按视锥挑候选)时不动。退出沉浸拆掉,放回原来的那个(Babylon 7 缺省的也挂在场景实例上)。
export const CANDIDATE_EVERY = 1;

export function installEnabledCandidates(scene, { every = CANDIDATE_EVERY, cull = true } = {}){
	if(!scene || typeof scene.getActiveMeshCandidates !== 'function' || !scene.onBeforeRenderObservable || !Array.isArray(scene.meshes)){
		return null;
	}
	if(scene._selectionOctree){
		return null;
	}
	const had = Object.prototype.hasOwnProperty.call(scene, 'getActiveMeshCandidates');
	const prev = scene.getActiveMeshCandidates;
	const list = { data: [], length: 0 };
	let left = 0;
	let seen = -1;
	let removed = false;
	const out = [];   // 复用同一个数组(每帧重算,不逐帧分配)
	const refresh = ()=>{
		out.length = 0;
		const all = scene.meshes;
		for(let i = 0; i < all.length; i += 1){
			const m = all[i];
			if(m && m.layerMask !== 0 && !(m.isDisposed && m.isDisposed()) && m.isEnabled()){
				out.push(m);
			}
		}
		list.data = out;
		list.length = out.length;
		seen = all.length;
		left = every;
	};
	const parentFlag = (m)=>{
		const p = m.parent;
		return p && typeof p.getWorldMatrix === 'function' ? p.getWorldMatrix().updateFlag : 0;
	};
	const still = (m)=>(m.billboardMode && m._currentRenderId >= 0 && !m._isDirty
		&& !(m._position && m._position._isDirty) && !(m._scaling && m._scaling._isDirty) && !(m._rotation && m._rotation._isDirty)
		&& !(m._rotationQuaternion && m._rotationQuaternion._isDirty)
		&& m._cache && m._cache.parent === m._parentNode && m.__questParentFlag === parentFlag(m));
	const seenOut = [];
	const view = { data: seenOut, length: 0 };
	const inView = (planes)=>{
		seenOut.length = 0;
		for(let i = 0; i < out.length; i += 1){
			const m = out[i];
			if(m.alwaysSelectAsActiveMesh || m.infiniteDistance){
				seenOut.push(m);
				continue;
			}
			if(still(m)){
				const bi = m.getBoundingInfo();
				if(bi.boundingSphere.isInFrustum(planes)){
					seenOut.push(m);
				}
				continue;
			}
			m.computeWorldMatrix();   // Babylon 紧接着也要算;没变时只是读缓存
			m.__questParentFlag = parentFlag(m);
			if(m.isInFrustum(planes)){
				seenOut.push(m);
			}
		}
		view.length = seenOut.length;
		return view;
	};
	scene.getActiveMeshCandidates = function getActiveMeshCandidates(){
		if(left <= 0 || scene.meshes.length !== seen){
			refresh();
		}
		const planes = cull ? scene._frustumPlanes : null;
		return planes && planes.length === 6 ? inView(planes) : list;
	};
	const obs = scene.onBeforeRenderObservable.add(()=>{ left -= 1; });
	return {
		refresh,
		get count(){ return list.length; },
		dispose(){
			if(removed){
				return;
			}
			removed = true;
			scene.onBeforeRenderObservable.remove(obs);
			if(had){ scene.getActiveMeshCandidates = prev; }else{ delete scene.getActiveMeshCandidates; }
			out.length = 0;
			seenOut.length = 0;
			list.length = 0;
			view.length = 0;
		},
	};
}
