// 天文馆露面之前先备好:页面、星表缺一不可(取不到就整个重来),星历取不到不挡路;要的就是这一盘那几天。
import { registerLocalComputeRoute } from '../../utils/localCompute';
import { profileToFields } from '../questProfile';
import { ephemerisOf, skyFiles } from './helpers/skyPage';

let mockPage = ()=>Promise.resolve({ default: ()=>null });
jest.mock('../../components/planetarium/sky/warm', ()=>({ loadPage: ()=>mockPage(), loadedPage: ()=>null }));

const { preload } = require('../panes/skyFirst');
const { sharedCatalog } = require('../../components/planetarium/sky/catalog');

const place = { name: '北京', lat: '39n54', lon: '116e24', gpsLat: 39.9042, gpsLon: 116.4074 };
const fieldsOf = (date)=>profileToFields({ id: 'a', name: '甲', date, time: '12:00:00', zone: '+08:00', place });
const deferred = ()=>{ let go; const p = new Promise((r)=>{ go = r; }); return { p, go }; };
let asked, off, answer;
beforeEach(()=>{
	asked = [];
	answer = async (b)=>ephemerisOf(b);
	off = registerLocalComputeRoute('/planetarium/ephem', (b)=>{ asked.push(b); return answer(b); });
	mockPage = ()=>Promise.resolve({});
	global.fetch = jest.fn(skyFiles);
});
afterEach(()=>{ off(); });

test('星表断在半路:这一回不算备好,下一回重新取得到', async ()=>{
	global.fetch = jest.fn(()=>Promise.reject(new Error('断网')));
	await expect(preload(fieldsOf('1990-01-01'))).rejects.toThrow('断网');
	global.fetch = jest.fn(skyFiles);
	await preload(fieldsOf('1990-01-01'));
	expect(sharedCatalog().tiers[0].count).toBeGreaterThan(1000);
});

test('等命盘定下来再要它那几天的星历;要到了才算备好,同一段不再要', async ()=>{
	const later = deferred(), data = deferred();
	let done = false;
	answer = async (b)=>{ await data.p; return ephemerisOf(b); };
	const ready = preload(later.p).then(()=>{ done = true; });
	await new Promise((r)=>setTimeout(r, 20));
	expect(asked).toHaveLength(0);
	const fields = fieldsOf('1884-05-06');
	later.go(fields);
	await new Promise((r)=>setTimeout(r, 20));
	const jd = fields.time.value.jdn;
	expect(asked).toHaveLength(1);
	expect(asked[0].from).toBeLessThan(jd);
	expect(asked[0].to).toBeGreaterThan(jd);
	expect(done).toBe(false);
	data.go();
	await ready;
	await preload(fields);
	expect(asked).toHaveLength(1);
});

test('星历算不出来、命盘没等到:都不挡着页面露面;页面脚本取不到才算没成', async ()=>{
	answer = async ()=>{ throw new Error('x'); };
	await preload(fieldsOf('1500-01-01'));
	await preload(Promise.reject(new Error('没定下来')));
	await preload();
	mockPage = ()=>Promise.reject(new Error('没下载下来'));
	await expect(preload(fieldsOf('1990-01-01'))).rejects.toThrow('没下载下来');
});
