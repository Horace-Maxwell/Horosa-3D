// 有名字的恒星那一份:分小段建出来的与主仓标注层一口气建的逐条相同;没建好之前照用上一份;眼睛与放大镜共用
import { Overlay } from '../../components/planetarium/sky/overlay';
import { NamedStars } from '../xr/sky/namedStars';
import { loadCatalog } from './helpers/skyWorld';

jest.mock('three', ()=>{
	const file = jest.requireActual('path').join(process.cwd(), 'node_modules/three/build/three.cjs'), m = { exports: {} };
	new Function('module', 'exports', jest.requireActual('fs').readFileSync(file, 'utf8'))(m, m.exports);      // 转换器把 .cjs 当成图片,只能自己读
	return m.exports;
});
const until = async (f)=>{ for(let i = 0; i < 4000 && !f(); i += 1){ await new Promise((r)=>{ setTimeout(r, 0); }); } expect(f()).toBe(true); };      // eslint-disable-line no-await-in-loop

test('逐条相同、次序相同;第二档到了接着用旧的,建好才换,并说一声;两层标注用同一份', async ()=>{
	const cat = await loadCatalog(), ready = jest.fn(), mine = new NamedStars(cat, ready), eye = mine.serve(new Overlay(cat)), lens = mine.serve(new Overlay(cat));
	expect(eye.namedStars()).toEqual([]);
	await until(()=>ready.mock.calls.length === 1);
	const few = eye.namedStars();
	expect(few.length).toBeGreaterThan(1000);
	expect(few).toEqual(new Overlay(cat).namedStars());
	expect(lens.namedStars()).toBe(few);
	await cat.loadTier(1);
	expect(eye.namedStars()).toBe(few);
	expect(lens.namedStars()).toBe(few);
	await until(()=>ready.mock.calls.length === 2);
	const all = lens.namedStars();
	expect(all.length).toBeGreaterThan(few.length);
	expect(all).toEqual(new Overlay(cat).namedStars());
	expect(eye.namedStars()).toBe(all);
	expect(ready).toHaveBeenCalledTimes(2);
});
test('星表还没到不建;半路收场就不再叫人', async ()=>{
	const none = { tiers: [null, null], names: new Map() }, idle = new NamedStars(none, jest.fn());
	expect(idle.get()).toEqual([]);
	expect(idle.tier).toBeNull();
	const cat = await loadCatalog(), ready = jest.fn(), mine = new NamedStars(cat, ready);
	mine.get();
	mine.dispose();
	await new Promise((r)=>{ setTimeout(r, 80); });
	expect(ready).not.toHaveBeenCalled();
	expect(mine.list).toEqual([]);
});
