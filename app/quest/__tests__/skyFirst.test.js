// 天文馆的第一片天空:提前发的请求与天文馆自己发的逐键相同(答案才对得上);放进它的缓存后它直接用,星表不另抄
class Color3{ constructor(r, g, b){ Object.assign(this, { r, g, b }); } }
window.BABYLON = { Color3, Color4: Color3, Vector3: class { constructor(x, y, z){ Object.assign(this, { x, y, z }); } } };
const scene = require('../../components/planetarium/babylon/sceneParams');
const { skyRequest, askSky } = require('../panes/skyFirst');
const { profileToFields, patchFields } = require('../questProfile');

const place = { name: '北京', region: '中国', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 };
const profiles = [
	{ id: 'a', name: '甲', date: '1990-01-01', time: '12:00:00', zone: '+08:00', place },
	{ id: 'b', name: '', date: '2026-02-28', time: '23:59:59', zone: '-05:30', place: { ...place, name: '', lat: '33s52', lon: '151w12', gpsLat: -33.87, gpsLon: -151.2 } },
	{ id: 'c', name: 'Q', date: '1200-03-01', time: '00:00:00', zone: '+00:00', place },
];

test.each(profiles)('$date $time:与天文馆的整场请求逐键相同', (p)=>{
	const fields = profileToFields(p);
	const theirs = scene.buildRequestParams(fields, scene.buildObservationTime(fields), { includeRiseSet: 1, starLimit: 9000 });
	expect(skyRequest(fields)).toEqual(theirs);
});

test('放进天文馆的缓存:它认这份就是当前时刻地点的,星表各份共用、其余互不相干', ()=>{
	const fields = profileToFields(profiles[0]);
	const time = scene.buildObservationTime(fields);
	const catalog = [{ id: 'bsc5-1', ra: 1, decl: 2, mag: 0 }];
	const data = { observer: { jd: time.jdn || time.calcJdn(), lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 }, bodies: [{ id: 'Sun' }], stars: { catalog, fixed: [] }, meta: { renderedCatalogCount: 8404 } };
	scene.cachePlanetariumState(data);
	const got = scene.getCachedPlanetariumState();
	expect(got).toEqual(data);
	expect(got.stars.catalog).toBe(catalog);
	expect(got.bodies[0]).not.toBe(data.bodies[0]);
	expect(data.stars.catalog).toBe(catalog);
	expect(scene.cachedStateMatches(got, time, fields)).toBe(true);
	const later = patchFields ? profileToFields({ ...profiles[0], time: '12:05:00' }) : fields;
	expect(scene.cachedStateMatches(got, scene.buildObservationTime(later), later)).toBe(false);
});

test('算不出来就给 null,不拦着天文馆自己来', async ()=>{
	const fields = profileToFields(profiles[0]);
	expect(await askSky(fields, ()=>null)).toBeNull();
	expect(await askSky(fields, ()=>async ()=>{ throw new Error('x'); })).toBeNull();
	const handler = jest.fn(async ()=>({ ok: 1 }));
	expect(await askSky(fields, ()=>handler)).toEqual({ ok: 1 });
	expect(handler.mock.calls[0][0]).toEqual(skyRequest(fields));
});
