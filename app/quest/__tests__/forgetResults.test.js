// 删掉一个命盘:它算过的结果(按生日、地点、名字记在桌面版的缓存库里)跟着删,以后也不再写回去;别的盘的留着。请求层与缓存库都是真的
import 'fake-indexeddb/auto';
import { __clearDedupe, dedupedRequest } from '../../utils/requestDedupe';
import { forgetResults } from '../eraseAll';

const wait = (ms)=>new Promise((r)=>setTimeout(r, ms)), DB = 'horosa-cache-v1';
const keys = ()=>new Promise((ok, no)=>{ const q = indexedDB.open(DB); q.onerror = no; q.onsuccess = ()=>{ const db = q.result, r = db.transaction('kv').objectStore('kv').getAllKeys(); r.onsuccess = ()=>{ db.close(); ok(r.result); }; }; });
const A = { date: '1990/01/02', time: '03:04:00', zone: '+08:00', lat: '39n54', lon: '116e24', name: '' }, B = { ...A, date: '1985/06/07', name: '乙' }, C = { ...A, date: '1970/02/03', name: '丙' };
const ask = (path, p, ms = 0)=>dedupedRequest(`http://x${path}`, { method: 'POST', body: JSON.stringify(p) }, async ()=>{ await wait(ms); return { Result: { chart: 1 } }; });

test('还没有这个库:不出错,桌面版随后照常存得进、读得出', async ()=>{
	expect(await forgetResults({ ...A, date: '1900/01/01' })).toBe(true); expect(await keys()).toEqual([]);
});
test('存着的、排着还没写的、正在算的、删完又去算的:都不留;别的盘照存', async ()=>{
	await ask('/chart', A); await ask('/chart', B); await wait(1100); expect((await keys()).length).toBe(2);
	await ask('/predict/pd3d', A); const late = ask('/chart', { ...A, hsys: 1 }, 300);      // 一条排着没写、一条在算
	expect(await forgetResults(A)).toBe(true); await late; __clearDedupe(); await ask('/predict/pd3d', { ...A, hsys: 2 }); await ask('/chart', { ...B, hsys: 3 }); await wait(1100);
	const left = await keys(); expect(left.length).toBe(2); expect(left.every((k)=>k.includes(B.date))).toBe(true);
}, 15000);
test('有名字的:挪过时刻算的那些也删', async ()=>{
	await ask('/chart', C); await ask('/chart', { ...C, time: '09:00:00' }); await wait(1100); expect((await keys()).filter((k)=>k.includes(C.name)).length).toBe(2);
	await forgetResults(C); expect((await keys()).filter((k)=>k.includes(C.name))).toEqual([]);
}, 15000);
