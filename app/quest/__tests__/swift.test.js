// 快放时走得太快的几颗:名字、圆面、尾巴怎么收;月亮那圈路上写一句是什么
import golden from '../../components/planetarium/sky/__tests__/fixtures/almanacGolden.json';
import { decodeBlock, sampleBlock } from '../../components/planetarium/sky/ephemeris';
import { angleBetween, R2D } from '../../components/planetarium/sky/vec';
import { setLang } from '../questI18n';
import { Swift, geoAt } from '../xr/sky/swift';

const block = decodeBlock(golden.block), mid = (block.jd0 + block.end) / 2;
const make = ()=>{
	const s = sampleBlock(block, mid), w = { arcs: [], tags: undefined };
	const scene = { jd: mid, toHor: [1, 0, 0, 0, 1, 0, 0, 0, 1], bodies: Object.fromEntries(Object.entries(s.bodies).map(([k, b])=>[k, { ...b, geo: b.pos, pos: [0, 0, 0] }])) };
	const host = { engine: { layers: {}, store: { find: (jd)=>(jd >= block.jd0 && jd <= block.end ? block : null) } }, stage: {}, labels: {}, lensLabels: {}, flowOf: (x)=>x.jd, tags: (id, t)=>{ w.tags = t; }, segments: ()=>({ visible: false, list: { reset(){ w.arcs = []; }, add: (...a)=>w.arcs.push(a) }, commit(){}, dispose(){} }) };
	return { ...w, w, host, scene, swift: new Swift(host) };
};

test('一颗的位置与整套算的一致', ()=>{
	const s = sampleBlock(block, mid + 0.13), j = block.order.indexOf('Moon'), a = geoAt(block, j, mid + 0.13), b = s.bodies.Moon.geo || s.bodies.Moon.pos;
	expect(angleBetween(a.map((x)=>x / Math.hypot(...a)), b.map((x)=>x / Math.hypot(...b))) * R2D).toBeLessThan(0.02);
});
test('一个月一秒:月亮圆面与名字收起、拖尾巴,路上写「月亮的路」;停下来全撤', ()=>{
	const { w, swift, scene, host } = make(); setLang('zh');
	jest.spyOn(performance, 'now').mockReturnValue(5000);
	swift.step(scene, 30, true);
	expect(host.stage.hiddenBodies.has('Moon')).toBe(true); expect(host.labels.muted.has('Moon')).toBe(true); expect(w.arcs.length).toBeGreaterThan(3);
	expect(w.tags[0].text).toBe('月亮的路'); setLang('en');
	swift.step(scene, 0, false); expect(w.tags).toBeNull(); expect(host.stage.hiddenBodies.size).toBe(0); expect(host.labels.muted.size).toBe(0);
	performance.now.mockRestore();
});
test('一天一秒:什么都不收', ()=>{ const { w, swift, scene, host } = make(); swift.step(scene, 1, true); expect(w.tags).toBeUndefined(); expect(w.arcs).toHaveLength(0); expect((host.stage.hiddenBodies || new Set()).size).toBe(0); });
