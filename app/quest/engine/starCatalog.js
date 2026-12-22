// 亮星星表:八千多颗星的坐标固定在 J2000,不随时刻地点变 —— 构建引擎时就按列导成一个静态文件(engine/stars.json,
// 见 horosa_engine.export_stars),这里读一次、整个应用共用。天文馆取天象时引擎只算会动的那部分,星表由这里补上:
// 一次请求从 3.9 MB 降到一百多 KB,引擎少算一多半,主线程也不用每次重新解析八千多颗星。
//
// 与引擎自己带星表时的差别只有一处:每颗星少了「这一刻」的地平坐标与可见性(azimuth / altitude* / visible / horizonState…)。
// 天文馆画星、点选、详情都按 J2000 坐标现算,不读这几项(planetariumStars.test.js 看着)。
export function decodeStars(file){
	const { fields, columns, counts } = file || {};
	if(!Array.isArray(fields) || !Array.isArray(columns) || columns.length !== fields.length || !columns.length || !counts){
		return null;
	}
	const n = columns[0].length;
	if(!n || columns.some((c)=>c.length !== n)){
		return null;
	}
	const catalog = new Array(n);
	for(let i = 0; i < n; i += 1){
		const star = {};
		for(let k = 0; k < fields.length; k += 1){ star[fields[k]] = columns[k][i]; }
		catalog[i] = star;
	}
	return { catalog, counts };
}

// 取不到、看不懂:给 null(引擎照旧自己带星表),下次再取
export function starLoader(url, get = (u)=>fetch(u)){
	let pending = null;
	return ()=>{
		if(!pending){
			pending = Promise.resolve()
				.then(()=>get(url))
				.then((r)=>(r.ok ? r.json() : null))
				.then(decodeStars)
				.catch(()=>null)
				.then((stars)=>{ if(!stars){ pending = null; } return stars; });
		}
		return pending;
	};
}

// 引擎没带星表的回包 → 与带着星表的同样(条数口径照抄 webplanetariumsrv.state)
export function fillStars(res, params, stars){
	const limit = params.starLimit;
	if(!res || !res.stars || !res.meta || !limit){
		return res;
	}
	const { catalog, counts } = stars;
	const shown = catalog.length > limit ? catalog.slice(0, limit) : catalog;
	res.stars.catalog = shown;
	Object.assign(res.meta, counts, {
		renderedCatalogCount: shown.length,
		lightweight: params.includeOverlays === false || params.includeTraditions === false,
	});
	return res;
}
