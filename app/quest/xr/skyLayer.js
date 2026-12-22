// 头显版自己往天文馆里加的一层(行星走过的路、流星雨的辐射点):建在天文馆的图层组里、登记给它的投影,
// 随天转、换语言重画、沉浸里合批都由现成的机制管。这里只管开一层、收干净一层。
export function openLayer(r, name){
	return { r, group: r.makeGroup(name), mats: [] };
}
// 天文馆换盘会清掉所有图层、换渲染器也得重来
export const layerGone = (layer, r)=>!layer || layer.r !== r || !!(layer.group.isDisposed && layer.group.isDisposed());
export function eraseLayer(layer){
	if(!layer){ return; }
	const { r, group, mats } = layer;
	if(!(group.isDisposed && group.isDisposed())){
		const mine = new Set(group.getChildMeshes());
		['projectableLines', 'projectableMeshes'].forEach((k)=>{ if(Array.isArray(r[k])){ r[k] = r[k].filter((it)=>!(it && mine.has(it.mesh))); } });
		if(Array.isArray(r.groups)){ r.groups = r.groups.filter((g)=>g !== group); }
		try{ group.dispose(false, true); }catch(e){ /* 已随场景释放 */ }
	}
	mats.forEach((m)=>{ try{ m.dispose(); }catch(e){ /* 已随组释放 */ } });
}
