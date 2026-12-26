// 天上的圈与格合成一次画:每一段记着自己是第几批,各批的方位、颜色、粗细都对;没换的批次不重传;超过一条装得下的就接第二条。
import * as THREE from 'three';
import { SegmentList } from '../../components/planetarium/sky/gl';
import { LineWeb } from '../xr/sky/LineWeb';
import { WEB_SETS, WEB_VS, LINE_VS } from '../xr/sky/glsl';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);
	return m.exports;
});

function world(){
	const made = [];
	const make = (u)=>{ const m = new THREE.Mesh(new THREE.InstancedBufferGeometry(), { uniforms: u }); m.visible = false; made.push(m); return m; };
	make.rank = jest.fn();
	return { web: new LineWeb(make), made, make };
}
const batch = (n, o = {})=>{ const list = new SegmentList(4); for(let i = 0; i < n; i += 1){ list.add([i, o.tag || 0, 1], [i, o.tag || 0, 2], [9, 8, 7], 0.5); } return { list, frame: [2, 0, 0, 0, 2, 0, 0, 0, 2], color: [255, 51, 0], alpha: 0.8, width: 1.5, bend: true, top: false, ...o }; };
const sets = (m)=>Array.from(m.geometry.attributes.a_set.array.slice(0, m.geometry.instanceCount));
const sent = (m)=>{ const x = m.geometry.attributes.a_a, r = x.updateRanges.map((y)=>[y.start / 3, y.count / 3]); x.clearUpdateRanges(); Object.values(m.geometry.attributes).forEach((y)=>y.clearUpdateRanges()); return r; };

test('几批线接成一长条:次序、内容、批号都对;方位颜色粗细进小数组', ()=>{
	const { web, made } = world(), list = [batch(3, { tag: 1 }), batch(0), batch(5, { tag: 2, bend: false, color: null, frame: null, width: 2 })];
	web.set(list); web.style(0.5, true);
	expect(made).toHaveLength(1);
	expect(sets(made[0])).toEqual([0, 0, 0, 2, 2, 2, 2, 2]);
	const a = made[0].geometry.attributes, u = made[0].material.uniforms;
	expect(Array.from(a.a_a.array.slice(9, 15))).toEqual([0, 2, 1, 1, 2, 1]);
	expect(Array.from(a.a_b.array.slice(9, 12))).toEqual([0, 2, 2]);
	expect(Array.from(a.a_style.array.slice(12, 16))).toEqual([9, 8, 7, 128]);
	const tone = (k)=>u.u_tones.value[k].toArray().map((x)=>+x.toFixed(3));
	expect([tone(0), tone(1)[3], tone(2)]).toEqual([[1, 0.2, 0, 0.4], 0, [0.784, 0.706, 0.549, 0.4]]);
	expect([u.u_hows.value[0].toArray(), u.u_hows.value[2].toArray()]).toEqual([[1.5, 1], [2, 0]]);
	expect(u.u_frames.value[0].elements[0]).toBe(2);
	expect(u.u_frames.value[2].elements[0]).toBe(1);
	expect(made[0].visible).toBe(true);
	web.style(0, true);
	expect(made[0].visible).toBe(false);
	web.set([]); web.style(1, true);
	expect([made[0].visible, made[0].geometry.instanceCount]).toEqual([false, 0]);
});

test('只重传换了的那几批;说没换而其实换了的照样重传;没轮到传的不丢', ()=>{
	const { web, made } = world(), a = batch(4, { tag: 1 }), b = batch(6, { tag: 2 }), c = batch(2, { tag: 3 });
	web.set([a, b, c]); sent(made[0]);
	web.set([a, b, batch(3, { tag: 4 })], 2);
	expect(sent(made[0])).toEqual([[10, 3]]);
	expect(sets(made[0])).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2]);
	web.set([a, batch(5, { tag: 5 }), c], 3);
	expect(sent(made[0])).toEqual([[4, 7]]);
	web.set([a, batch(5, { tag: 6 }), c], 1); web.set([a, web.parts[0].sets[1], batch(1, { tag: 7 })], 2);
	expect(sent(made[0])).toEqual([[4, 6]]);
	web.set([a], 1);
	expect([sent(made[0]), made[0].geometry.instanceCount]).toEqual([[], 4]);
});

test('装满一条接第二条;压在最上面的另成一条;多出来的收起;装不下时换大的、内容不丢', ()=>{
	const { web, made, make } = world(), many = Array.from({ length: WEB_SETS + 3 }, (x, i)=>batch(1, { tag: i }));
	web.set(many.concat(batch(2, { top: true }))); web.style(1, true);
	expect(made.map((m)=>[m.geometry.instanceCount, m.visible])).toEqual([[WEB_SETS, true], [3, true], [2, true]]);
	expect(make.rank.mock.calls.map((x)=>x[1])).toEqual([false, false, true]);
	expect(sets(made[1])).toEqual([0, 1, 2]);
	web.set([batch(1), batch(3000, { tag: 9 })]); web.style(1, true);
	expect(made.map((m)=>m.visible)).toEqual([true, false, false]);
	expect(made[0].geometry.attributes.a_set.count).toBeGreaterThanOrEqual(3001);
	expect(made[0].geometry.attributes.a_a.array[3000 * 3]).toBe(2999);
});

test('着色器:只有取数的那几行不同,正文与一批批画的那份一样;小数组放得进顶点着色器', ()=>{
	const body = (s)=>s.slice(s.indexOf('vec2 q = '));
	expect(body(WEB_VS)).toBe(body(LINE_VS));
	expect(WEB_VS).not.toMatch(/uniform (mat3 u_enu|vec4 u_proj|vec4 u_color|float u_width)/);
	expect(WEB_VS).not.toContain('u_proj.z');
	expect(WEB_SETS * 5).toBeLessThan(220);
});
