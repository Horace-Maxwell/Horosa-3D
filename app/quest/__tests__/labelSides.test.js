// 站在球心看主限法天球:标点的名牌沿径向往外放,从球心看正压在点上,「东点」与「东 · 升 ↑」叠成一团。
// 沉浸时按名牌自带的 labelSide 改 sprite.center 把它挪到点的上 / 下方;换回从球外看或退出时放回。
import fs from 'fs';
import path from 'path';
import { applyLabelSides } from '../xr/threeXR';

const sprite = (labelSide)=>({
	isSprite: true,
	userData: labelSide ? { labelSide } : {},
	center: { x: 0.5, y: 0.5, set(x, y){ this.x = x; this.y = y; } },
});
const root = (items)=>({ traverse(fn){ items.forEach(fn); } });

test('站在球心:above 的画在点上方(center.y = -gap)、below 的画在点下方(center.y = 1 + gap)、没标的不动', ()=>{
	const up = sprite({ side: 'above', gap: 0.12 });
	const down = sprite({ side: 'below', gap: 0.8 });
	const plain = sprite(null);
	const touched = new Set();
	applyLabelSides(root([up, down, plain]), true, touched);
	expect(up.center).toMatchObject({ x: 0.5, y: -0.12 });
	expect(down.center).toMatchObject({ x: 0.5, y: 1.8 });
	expect(plain.center).toMatchObject({ x: 0.5, y: 0.5 });
	expect(touched.size).toBe(2);
});

test('换回从球外看 / 退出:改过的全部放回 (0.5, 0.5)', ()=>{
	const up = sprite({ side: 'above', gap: 0.12 });
	const touched = new Set();
	applyLabelSides(root([up]), true, touched);
	applyLabelSides(root([up]), false, touched);
	expect(up.center).toMatchObject({ x: 0.5, y: 0.5 });
	expect(touched.size).toBe(0);
});

test('每帧重扫:模块重建后旧名牌不再记着(不越攒越多),新名牌当帧就挪', ()=>{
	const old = sprite({ side: 'above', gap: 0.1 });
	const touched = new Set();
	applyLabelSides(root([old]), true, touched);
	const fresh = sprite({ side: 'below', gap: 0.2 });
	applyLabelSides(root([fresh]), true, touched);
	expect([...touched]).toEqual([fresh]);
	expect(fresh.center.y).toBeCloseTo(1.2, 10);
});

test('负数 / 非数字的 gap 当 0;不是 sprite 的对象不碰', ()=>{
	const neg = sprite({ side: 'above', gap: -3 });
	const junk = { isSprite: false, userData: { labelSide: { side: 'above', gap: 1 } }, center: { x: 0.5, y: 0.5, set: jest.fn() } };
	applyLabelSides(root([neg, junk]), true, new Set());
	expect(neg.center.y === 0).toBe(true);
	expect(junk.center.set).not.toHaveBeenCalled();
});

test('沉浸帧循环每帧调一次、退出还原时放回;主限法天球的点名与方向浮标带着 labelSide', ()=>{
	const xr = fs.readFileSync(path.join(__dirname, '../xr/threeXR.js'), 'utf8');
	expect(xr).toMatch(/place\(\);\n\t\tconst inside = state\.view === VIEW_INSIDE;\n\t\tapplyLabelSides\(scene, inside, sidedLabels\);/);
	expect(xr).toMatch(/scene\.matrixAutoUpdate = saved\.matrixAutoUpdate;\n\t\tapplyLabelSides\(scene, false, sidedLabels\);/);
	const frames = fs.readFileSync(path.join(__dirname, '../../components/astro3d/pdSphere/frames.js'), 'utf8');
	expect(frames).toMatch(/vpLabel\.userData\.labelSide = \{ side: 'above'/);
	expect(frames).toMatch(/label\.userData\.labelSide = \{ side: 'above'/);
	expect(frames).toMatch(/s2\.userData\.labelSide = \{ side: 'below', gap: \(R \* 0\.03\) \/ \(s2\.scale\.y \|\| 1\) \+ 0\.15 \}/);
});

test('场景没有 traverse(不是 three 的场景对象)时什么也不做、不抛(帧循环里抛错会让整个沉浸卡死)', ()=>{
	expect(()=>applyLabelSides({}, true, new Set())).not.toThrow();
	expect(()=>applyLabelSides(null, true, new Set())).not.toThrow();
});
