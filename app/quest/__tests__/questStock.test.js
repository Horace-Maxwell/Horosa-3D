// 天空的存货:换了引擎版本、出了那段日子、存坏了都不认;认得的不再问引擎;闲下来补足,并给启动脚本记一笔。
import { registerLocalComputeRoute } from '../../utils/localCompute';
import { nowProfile, profileToFields } from '../questProfile';
import { ephemerisOf } from './helpers/skyPage';

jest.mock('../../components/planetarium/sky/warm', ()=>({ loadPage: ()=>Promise.resolve({}), loadedPage: ()=>null }));
jest.mock('../../components/planetarium/sky/catalog', ()=>({ sharedCatalog: ()=>({ loadCore: ()=>Promise.resolve() }) }));
jest.mock('../xr/sky/flatSky', ()=>({ installFlatSky: ()=>{} }));

const place = { name: '北京', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 };
const at = (date)=>profileToFields({ id: 'a', name: '甲', date, time: '12:00:00', zone: '+08:00', place });
const nowFields = ()=>profileToFields(nowProfile());
let asked, off, S, F;
// 重新打开一次:本机存储留着,模块都是新的
const reopen = ()=>{ jest.isolateModules(()=>{ S = require('../questStock'); F = require('../panes/skyFirst'); }); };      // eslint-disable-line global-require
beforeEach(()=>{
	localStorage.clear(); asked = [];
	window.__horosaBuild = { engine: 'e1', code: 'c1' };
	jest.doMock('../../utils/localCompute', ()=>({ matchLocalComputeRoute: (p)=>(p === '/planetarium/ephem' ? async (b)=>{ asked.push(b); return ephemerisOf(b); } : null) }));
	off = registerLocalComputeRoute('/planetarium/ephem', (b)=>ephemerisOf(b));
	reopen();
});
afterEach(()=>{ off(); delete window.__horosaBuild; });
const next = ()=>JSON.parse(localStorage.getItem('horosa.quest.nextOpen.v1'));

test('「此刻」的盘:存往后四十天,下次打开不问引擎;还剩不到二十天才续', async ()=>{
	expect(S.stocked(nowFields())).toBe(false);
	await F.refill({ fields: nowFields(), live: true });
	expect(asked).toHaveLength(1); expect(asked[0].to - asked[0].from).toBe(40); expect(asked[0].step).toBe(0.25);
	reopen();
	expect(S.stocked(nowFields())).toBe(true); expect(S.stocked(at('1990-01-01'))).toBe(false);
	await F.preload(nowFields());
	await F.refill({ fields: nowFields(), live: true });
	expect(asked).toHaveLength(1);
	const real = Date.now;
	Date.now = ()=>real() + 21 * 86400000;
	try{ await F.refill({ fields: nowFields(), live: true }); expect(asked).toHaveLength(2); }finally{ Date.now = real; }
	expect(S.stockBlocks()).toHaveLength(1);
});
test('看某一刻的盘:只存那几天,「此刻」那段还在;再换一盘就换掉它', async ()=>{
	await F.refill({ fields: nowFields(), live: true });
	await F.refill({ fields: at('1990-01-01'), live: false });
	await F.refill({ fields: at('1985-05-05'), live: false });
	expect(S.stocked(nowFields())).toBe(true); expect(S.stocked(at('1985-05-05'))).toBe(true); expect(S.stocked(at('1990-01-01'))).toBe(false);
	expect(S.stockBlocks()).toHaveLength(2);
	await F.refill({ fields: at('1985-05-05'), live: false });
	expect(asked).toHaveLength(3);
});
test('换了一版引擎、存坏了、不是装配好的站点:都当没有', async ()=>{
	await F.refill({ fields: nowFields(), live: true });
	window.__horosaBuild.engine = 'e2'; expect(S.stocked(nowFields())).toBe(false);
	window.__horosaBuild.engine = 'e1'; reopen(); expect(S.stocked(nowFields())).toBe(true);
	localStorage.setItem(S.STOCK_KEY, '{"engine":"e1","blocks":[{}]}'); reopen(); expect(S.stocked(nowFields())).toBe(false);
	localStorage.setItem(S.STOCK_KEY, '{坏'); reopen(); expect(S.stocked(nowFields())).toBe(false);
	delete window.__horosaBuild; reopen(); expect(S.stocked(nowFields())).toBe(false);
	expect(await F.refill({ fields: nowFields(), live: true })).toBe(false);
});
test('给启动脚本记的一笔:同一页同一盘、在哪段日子里;盘在请求缓存里的只记是哪一盘', async ()=>{
	localStorage.setItem('horosa.quest.session.v1', '{"profileId":"now","module":"planetarium"}');
	await F.refill({ fields: nowFields(), live: true });
	expect(next()).toMatchObject({ engine: 'e1', live: true, session: '{"profileId":"now","module":"planetarium"}' });
	expect(next().to - next().from).toBeCloseTo(40, 6);
	localStorage.setItem('horosa.quest.session.v1', '{"profileId":"a","module":"chart3d"}');
	expect(S.noteChart()).toBe(true);
	expect(next()).toMatchObject({ engine: 'e1', live: false, session: '{"profileId":"a","module":"chart3d"}' });
	expect(S.noteNext({ live: true, blocks: [] })).toBe(true); expect(next()).toBe(null);
});
test('没进头显时画不出那片天:上一笔里的还作数就接着用;盘、地点、显示设置、城市变了就不用', async ()=>{
	const plant = (more = {})=>{ const n = next(); n.sky = { jd: null, lat: 39.9042, lon: 116.4074, set: null, n: 5, ...more }; localStorage.setItem(S.NEXT_KEY, JSON.stringify(n)); };
	const again = async (fields = nowFields(), live = true)=>{ await F.refill({ fields, live }); return next().sky; };
	expect(await again()).toBe(null);
	plant(); expect(await again()).toMatchObject({ n: 5 });
	plant({ lat: 40 }); expect(await again()).toBe(null);
	plant(); localStorage.setItem('horosa.planetarium.settings.v1', '{}'); expect(await again()).toBe(null);
	localStorage.removeItem('horosa.planetarium.settings.v1'); plant(); localStorage.setItem('horosa.quest.home.v1', '{}'); expect(await again()).toBe(null);
	plant(); expect(await again(at('1985-05-05'), false)).toBe(null);
});
