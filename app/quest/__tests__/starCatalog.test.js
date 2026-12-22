// 静态星表:解得开、补得对、取不到时引擎照旧自己带;桌面版启动那一盘在应用自己排盘之前不进引擎
jest.mock('dva', ()=>({ fetch: jest.fn(()=>Promise.reject(new Error('network must not be touched'))) }));
import fs from 'fs';
import path from 'path';
import { decodeStars, fillStars, starLoader } from '../engine/starCatalog';
import { QUEST_ROUTES, installQuestRoutes, makeHandler, startAppCharts } from '../engine/routes';
import { matchLocalComputeRoute, resetLocalCompute } from '../../utils/localCompute';

const FILE = {
	fields: ['id', 'name', 'ra', 'decl', 'mag', 'kind'],
	columns: [['bsc5-1', 'bsc5-2', 'bsc5-3'], ['α', 'β', 'γ'], [10.5, 20, 30], [-1, 2, 3], [0.1, 1, 4.2], ['catalogStar', 'catalogStar', 'catalogStar']],
	counts: { catalogCount: 3, bsc5CatalogCount: 3, swissFixedStarCount: 7 },
};
const BIRTH = { date: '1990/01/01', time: '12:00:00', zone: '+08:00', lat: '39n54', lon: '116e24' };
const bare = ()=>({ stars: { catalog: [], fixed: [], epoch: 'J2000' }, meta: { catalogCount: 0, bsc5CatalogCount: 0, swissFixedStarCount: 0, renderedCatalogCount: 0, lightweight: true, hsys: 'x' } });

afterEach(()=>{ resetLocalCompute(); startAppCharts(); });

test('按列的文件 → 一颗一颗;缺列、长短不一、空文件一律不认', ()=>{
	const { catalog, counts } = decodeStars(FILE);
	expect(catalog[1]).toEqual({ id: 'bsc5-2', name: 'β', ra: 20, decl: 2, mag: 1, kind: 'catalogStar' });
	expect(Object.keys(catalog[0])).toEqual(FILE.fields);
	expect(counts.swissFixedStarCount).toBe(7);
	expect(decodeStars(null)).toBeNull();
	expect(decodeStars({ ...FILE, columns: FILE.columns.slice(1) })).toBeNull();
	expect(decodeStars({ ...FILE, columns: FILE.columns.map((c, i)=>(i ? c : c.slice(1))) })).toBeNull();
	expect(decodeStars({ ...FILE, counts: undefined })).toBeNull();
});

test('补上星表:条数截断、计数、「轻量」口径同计算服务', ()=>{
	const stars = decodeStars(FILE);
	const all = fillStars(bare(), { starLimit: 9000 }, stars);
	expect(all.stars.catalog).toHaveLength(3);
	expect(all.meta).toMatchObject({ catalogCount: 3, bsc5CatalogCount: 3, swissFixedStarCount: 7, renderedCatalogCount: 3, lightweight: false, hsys: 'x' });
	const two = fillStars(bare(), { starLimit: 2, includeOverlays: false }, stars);
	expect(two.stars.catalog.map((s)=>s.id)).toEqual(['bsc5-1', 'bsc5-2']);
	expect(two.meta).toMatchObject({ catalogCount: 3, renderedCatalogCount: 2, lightweight: true });
	const none = bare();
	expect(fillStars(none, { starLimit: 0 }, stars)).toEqual(bare());
	// 照抄的那几行口径还在原处(改了这里要跟着改)
	const py = fs.readFileSync(path.resolve(__dirname, '../../../../astropy/websrv/webplanetariumsrv.py'), 'utf8');
	expect(py).toContain('include_catalog = catalog_limit != 0');
	expect(py).toContain('if limit and len(stars) > limit:');
	expect(py).toContain('"lightweight": not include_catalog or not include_overlays or not include_traditions,');
});

describe('取天象', ()=>{
	const run = async (body, stars)=>{
		const engine = { call: jest.fn(async ()=>bare()) };
		const res = await makeHandler(engine, QUEST_ROUTES['/planetarium/state'], '/planetarium/state', { stars })({ ...BIRTH, ...body });
		return { args: engine.call.mock.calls[0][1], res };
	};
	test('有静态星表:引擎只算会动的,星表补上;要几颗都是同一个引擎请求', async ()=>{
		const stars = jest.fn(async ()=>decodeStars(FILE));
		const a = await run({ starLimit: 2 }, stars);
		const b = await run({ starLimit: 9000 }, stars);
		expect(a.args.starLimit).toBe(0);
		expect(a.args).toEqual(b.args);
		expect(a.res.stars.catalog).toHaveLength(2);
		expect(b.res.stars.catalog).toHaveLength(3);
	});
	test('本就不要星表的(播放校准):不去取星表', async ()=>{
		const stars = jest.fn(async ()=>decodeStars(FILE));
		const r = await run({ starLimit: 0 }, stars);
		expect(stars).not.toHaveBeenCalled();
		expect(r.res).toEqual(bare());
	});
	test('星表没取到:引擎照旧自己带', async ()=>{
		expect((await run({ starLimit: 800 }, async ()=>null)).args.starLimit).toBe(800);
		expect((await run({ starLimit: 800 })).args.starLimit).toBe(800);
	});
});

test('星表只取一次;没取到(断网 / 错误页 / 坏文件)给 null,下次再取', async ()=>{
	const get = jest.fn()
		.mockRejectedValueOnce(new Error('offline'))
		.mockResolvedValueOnce({ ok: false })
		.mockResolvedValueOnce({ ok: true, json: async ()=>({ fields: [] }) })
		.mockResolvedValue({ ok: true, json: async ()=>FILE });
	const load = starLoader('./engine/stars.json', get);
	expect(await load()).toBeNull();
	expect(await load()).toBeNull();
	expect(await load()).toBeNull();
	const [a, b] = await Promise.all([load(), load()]);
	expect(a.catalog).toHaveLength(3);
	expect(b).toBe(a);
	expect(get).toHaveBeenCalledTimes(4);
});

test('桌面版启动时的那一盘不进引擎;应用自己开始排盘之后照常', async ()=>{
	const engine = { call: jest.fn(async ()=>({ params: {}, chart: {} })) };
	installQuestRoutes(engine, { holdCharts: true });
	const chart = matchLocalComputeRoute('/chart');
	expect(await chart(BIRTH)).toBeNull();
	expect(engine.call).not.toHaveBeenCalled();
	await matchLocalComputeRoute('/chart3d/state')(BIRTH);
	expect(engine.call).toHaveBeenCalledTimes(1);
	startAppCharts();
	expect((await chart(BIRTH)).params).toBeTruthy();
	expect(engine.call).toHaveBeenCalledTimes(2);
});
