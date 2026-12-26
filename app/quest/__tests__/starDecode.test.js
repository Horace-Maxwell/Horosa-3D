// 暗星解码:后台那一段算式与主仓逐位相同;没有后台线程时分段算,结果也相同
import { decodeStars } from '../../components/planetarium/sky/catalog';
import { decodeJob, decodeTier } from '../xr/sky/starDecode';

const make = (count, stride)=>{
	const buf = new ArrayBuffer(count * stride), v = new DataView(buf);
	let s = 7;
	const rnd = ()=>{ s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s; };
	for(let i = 0; i < count; i += 1){
		const o = i * stride;
		v.setUint32(o, rnd(), true); v.setInt32(o + 4, rnd() | 0, true); v.setInt16(o + 8, rnd() >> 16, true); v.setInt16(o + 10, rnd() >> 16, true); v.setInt16(o + 12, rnd() >> 18, true); v.setInt8(o + 14, rnd() >> 24);
		if(stride >= 32){ v.setUint32(o + 16, i % 3 ? i + 1 : 0, true); v.setUint16(o + 20, rnd() >>> 16, true); v.setInt16(o + 22, rnd() >> 16, true); }
	}
	return buf;
};
const same = (a, b)=>{ expect(a.length).toBe(b.length); for(let i = 0; i < a.length; i += 1){ if(a[i] !== b[i]){ throw new Error(`第 ${i} 个:${a[i]} ≠ ${b[i]}`); } } };

test.each([[32, 5300], [16, 5300]])('每颗 %i 字节:三种算法逐位相同,编号表也一样', async (stride, count)=>{
	const buf = make(count, stride), tier = { stride, count, cells: [0, count], from: 6, to: 8 }, want = decodeStars(buf, tier), hip = new Map([[5, [0, 99]]]);
	// 后台线程里没有外面的名字:从文字重新造一个函数出来跑
	const job = new Function(`return (${decodeJob.toString()});`)()(buf, stride, count);
	const sliced = await decodeTier(buf, tier, 2, hip);
	['pos', 'move', 'mag', 'bv'].forEach((k)=>{ same(job[k], want[k]); same(sliced[k], want[k]); });
	expect({ count: sliced.count, stride: sliced.stride, detailed: sliced.detailed, cells: sliced.cells, from: sliced.from, to: sliced.to }).toEqual({ count, stride, detailed: stride >= 32, cells: [0, count], from: 6, to: 8 });
	expect(sliced.view.getUint32(stride, true)).toBe(want.view.getUint32(stride, true));
	expect(hip.size).toBe(stride >= 32 ? Array.from({ length: count }, (x, i)=>i).filter((i)=>i % 3).length : 1);
	expect(hip.get(5)).toEqual([0, 99]);      // 亮的那几档先登记的不改
});
