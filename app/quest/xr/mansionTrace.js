// 描二十八宿(天文馆):一宿的星在天上亮起来,用手(或手柄射线)一颗颗连 —— 连对一段升一个音,连完整宿亮起、换下一宿。
// 这里只管星宿的图形与「连到哪了」,与引擎无关;星宿数据就是天文馆画星官用的那份(chineseAsterisms.json,J2000 赤经赤纬 + 连线;
// hip = 依巴谷编号,画的时候凭它对到星表里那一颗)。
export const SU28_ORDER = '角亢氐房心尾箕斗牛女虚危室壁奎娄胃昴毕觜参井鬼柳星张翼轸'.split('');

// 星官数据 → 二十八宿的图形(按角亢氐房…的次序);星的坐标不全的连线去掉,连线全没了的宿不要
export function mansionFigures(data){
	const list = (data && data.asterisms) || [];
	const byName = new Map();
	list.forEach((a)=>{
		if(a && a.mansion && a.mansion === a.name){
			byName.set(a.name, a);
		}
	});
	const out = [];
	SU28_ORDER.forEach((ch, order)=>{
		const a = byName.get(`${ch}宿`);
		if(!a){
			return;
		}
		const stars = (a.stars || []).map((s)=>({ ra: Number(s.ra), decl: Number(s.decl), mag: Number(s.mag), hip: Number(s.hip) || 0 }));
		const ok = (i)=>stars[i] && Number.isFinite(stars[i].ra) && Number.isFinite(stars[i].decl);
		const lines = (a.lines || []).filter((l)=>Array.isArray(l) && l.length >= 2 && l[0] !== l[1] && ok(l[0]) && ok(l[1])).map((l)=>[l[0], l[1]]);
		if(!lines.length){
			return;
		}
		out.push({ name: a.name, order, symbol: a.symbol || '', group: a.group || '', english: a.english || '', pinyin: a.pinyin || '', stars, lines });
	});
	return out;
}

// 连线的起点:第一条线的头一颗(数据里的连线次序就是习惯的描法)
export const startStar = (fig)=>(fig && fig.lines.length ? fig.lines[0][0] : 0);

// 一宿的描法。touch(i) = 手此刻点到 / 扫到第 i 颗星;返回这一下发生了什么(没变化 = null):
//   { type: 'start', star }                  从这颗起笔(第一下,或跳到不相连的一颗另起)
//   { type: 'segment', line, step, star }    连上一段(step = 已连段数,从 1 起)
//   { type: 'move', star }                   沿已连过的线走到相邻那颗(不加分,接着从那里连)
//   { type: 'complete', line, step, star }   最后一段连上:整宿描完
export function createTrace(fig){
	const drawn = new Set();
	let current = null;
	const lineOf = (a, b)=>fig.lines.findIndex((l)=>(l[0] === a && l[1] === b) || (l[0] === b && l[1] === a));
	return {
		get current(){ return current; },
		get drawn(){ return drawn; },
		get done(){ return drawn.size >= fig.lines.length; },
		touch(i){
			if(!Number.isInteger(i) || i < 0 || i >= fig.stars.length || drawn.size >= fig.lines.length){
				return null;
			}
			if(current === null){
				current = i;
				return { type: 'start', star: i };
			}
			if(i === current){
				return null;
			}
			const li = lineOf(current, i);
			current = i;
			if(li < 0){
				return { type: 'start', star: i };
			}
			if(drawn.has(li)){
				return { type: 'move', star: i };
			}
			drawn.add(li);
			return { type: drawn.size >= fig.lines.length ? 'complete' : 'segment', line: li, step: drawn.size, star: i };
		},
		// 下一步该连哪颗(给引导光圈):从当前这颗出发、还没连的线的另一头;没有就是还没连的线里第一条的起点
		next(){
			if(drawn.size >= fig.lines.length){
				return null;
			}
			if(current !== null){
				for(let li = 0; li < fig.lines.length; li += 1){
					if(drawn.has(li)){
						continue;
					}
					const [a, b] = fig.lines[li];
					if(a === current){ return b; }
					if(b === current){ return a; }
				}
			}
			for(let li = 0; li < fig.lines.length; li += 1){
				if(!drawn.has(li)){
					return fig.lines[li][0];
				}
			}
			return null;
		},
	};
}

// 挑下一宿:没描过、在地平线上(above(i))的里面,离视线最近的(score(i) 越大越近);都在地平线下就按次序取没描过的下一个
export function pickFigure(figs, done, { above = ()=>true, score = ()=>0, after = -1 } = {}){
	let best = -1;
	let bestScore = -Infinity;
	figs.forEach((f, i)=>{
		if(done.has(f.name) || !above(i)){
			return;
		}
		const s = score(i);
		if(s > bestScore){
			bestScore = s;
			best = i;
		}
	});
	if(best >= 0){
		return best;
	}
	for(let k = 1; k <= figs.length; k += 1){
		const i = (after + k + figs.length) % figs.length;
		if(!done.has(figs[i].name)){
			return i;
		}
	}
	return -1;
}
