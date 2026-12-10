// 头显里把细线换粗线:位置与颜色按同一个 drawRange 摊成段,颜色不错位
import { segmentPositions, segmentColors } from '../xr/legible3';

const attr = (arr)=>({ count: arr.length, getX: (i)=>arr[i], getY: (i)=>arr[i] + 0.1, getZ: (i)=>arr[i] + 0.2 });

test('drawRange 从中间开始:颜色与位置取同一批点', ()=>{
	const xs = [0, 1, 2, 3, 4, 5];
	const line = {
		isLineSegments: true,
		material: { vertexColors: true },
		geometry: { drawRange: { start: 2, count: 4 }, attributes: { position: attr(xs), color: attr(xs.map((x)=>x * 10)) } },
	};
	const p = segmentPositions(line);
	const c = segmentColors(line);
	expect(p.filter((_, i)=>i % 3 === 0)).toEqual([2, 3, 4, 5]);
	expect(c.filter((_, i)=>i % 3 === 0)).toEqual([20, 30, 40, 50]);
	expect(c.length).toBe(p.length);
});

test('闭合折线:首尾相接那段两边一致;没开逐点颜色就不取', ()=>{
	const xs = [0, 1, 2];
	const line = { isLineLoop: true, material: { vertexColors: true }, geometry: { attributes: { position: attr(xs), color: attr([7, 8, 9]) } } };
	expect(segmentPositions(line).filter((_, i)=>i % 3 === 0)).toEqual([0, 1, 1, 2, 2, 0]);
	expect(segmentColors(line).filter((_, i)=>i % 3 === 0)).toEqual([7, 8, 8, 9, 9, 7]);
	expect(segmentColors({ ...line, material: {} })).toBe(null);
});
