// 引擎只带 1200–2999 年的星历文件。3000 年以前起头的一段,借着手上那份文件还能往后伸到约 3003 年,再远就整段不给;小行星从 1200-01-01 才有,起点早一点就整段缺。
// 快放时一次要七年:从 2996 年起就要不到了,播不下去。所以要之前先把伸到外面的那一截去掉;到了头也不再往前要。
// 末端取看得到的最后一刻(2999 年底,最西的时区)之后十来天:停着时要看前后一两天,小行星在这以前也都齐(engine/verify/slices.mjs 拿引擎实跑)。
// 一整年的轨迹(SkyEngine.wantYear)不走这里:它要的是前后对称的一整年,短了会画到数据外面去。
import { EphemerisStore, blockPlan } from '../../components/planetarium/sky/ephemeris';

export const DATA_FROM = 2159357.52, DATA_TO = 2816799;

/** 把一段收进星历的起讫里;整段都在外面 = null。长度取五天和步长的公倍数,仍旧切得准(见 ephemSlices.js)。
 *  still = 停着时要的短段:起点不动,去掉一截就盖不满前后一天半,会一直重取 */
export function fitPlan({ from, to, step }, still = false){
	if(!(from < DATA_TO) || !(to > DATA_FROM)){ return null; }
	const start = from < DATA_FROM && !still ? DATA_FROM : from;
	if(start === from && to <= DATA_TO){ return { from, to, step }; }
	const unit = step > 1 ? 5 * step : 5, room = Math.floor((DATA_TO - start) / unit) * unit;
	const span = Math.min(room, Math.ceil((Math.min(to, DATA_TO) - start) / unit) * unit);
	return span > 0 ? { from: start, to: start + span, step } : null;
}

/** 桌面版的星历存货照这两头要;返回拆除函数 */
export function installEphemEdge(){
	const own = EphemerisStore.prototype, { load, ensure } = own;
	own.load = function(plan){ const fit = fitPlan(plan, !this.rolling); return load.call(this, fit ? { ...plan, ...fit } : plan); };
	// 手上够细的一段已经一直到头了:再要也没有更多。在路上的那段到头也一样 —— 它剩下的天数永远「不够」,不认它就会一帧作废重取一次
	own.ensure = function(jd, rate = 0){
		this.rolling = !!rate;
		if(rate){
			const { step } = blockPlan(jd, rate), slack = 5 * Math.max(1, step);
			const last = (s, from, to)=>s <= step && jd >= from && jd <= to && (rate > 0 ? to > DATA_TO - slack : from <= DATA_FROM);
			if(this.blocks.some((b)=>last(b.step, b.jd0, b.end))){ return null; }
			const p = this.pending;
			if(p && !p.first && last(p.step, p.from, p.to)){ return p.promise; }
		}
		return ensure.call(this, jd, rate);
	};
	return ()=>{ own.load = load; own.ensure = ensure; };
}
