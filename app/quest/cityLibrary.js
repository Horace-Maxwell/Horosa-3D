// 地名大库(五万座城、四兆):随站点放成一份文本 cities.txt(scripts/assemble_site.py 写的),一行一小把城。
// 整份当脚本装进来,头显里要一口气解上一百多毫秒,画面顿十来帧;改成边下边解,干一小会儿就让一让。
const URL_ = 'cities.txt';
const breathe = ()=>new Promise((r)=>{ setTimeout(r, 0); });
// due() = 该让一让了;rest() 让出来,回来时说是不是已经不用查了
export function pacer(slice, gone = ()=>false){
	let since = performance.now();
	return { due: ()=>performance.now() - since > slice, rest: async ()=>{ await breathe(); since = performance.now(); return gone(); } };
}

// 一段段字节 → 一座座城。一个汉字可能劈在两段里,一行也可能:没完的留到下一段
export async function readCities(reader, slice){
	const pace = pacer(slice), dec = new TextDecoder(), out = [];
	let tail = '';
	const take = (line)=>{ if(line){ JSON.parse(line).forEach((c)=>out.push(c)); } };
	for(;;){
		const { done, value } = await reader.read();
		const lines = (tail + (done ? dec.decode() : dec.decode(value, { stream: true }))).split('\n');
		tail = done ? '' : lines.pop();
		for(const line of lines){
			if(pace.due()){ await pace.rest(); }
			take(line);
		}
		if(done){ return out; }
	}
}

let asked = null;
// 没取到:这次只查小库,下次再取
export function loadCities(slice){
	if(!asked){
		asked = (process.env.NODE_ENV === 'test'
			? import('../data/citiesFull.json').then((m)=>(Array.isArray(m) ? m : (m && m.default) || []))
			: fetch(URL_).then((r)=>{ if(!r.ok || !r.body){ throw new Error(URL_); } return readCities(r.body.getReader(), slice); })
		).catch(()=>{ asked = null; return []; });
	}
	return asked;
}
