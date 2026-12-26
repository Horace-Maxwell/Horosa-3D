// 起盘的缓存(补丁里的 utils/requestDedupe、services/astro):只看一眼不会惊动计算;空盘不当结果记;存到本机的那一层认是哪一版站点算的。
const mockStore = new Map();
jest.mock('../../utils/idbCacheStore', ()=>({ idbGet: (k)=>Promise.resolve(mockStore.get(k)), idbScheduleWrite: (k, make)=>{ mockStore.set(k, make()); } }));

const params = (n)=>({ date: `1985/03/${n}`, time: '14:20:00' });
const chart = (n)=>({ params: { n }, objects: [] });
let astro, local, asked, answer;
// 重新打开一次:内存里的都没了,本机存着的还在
const reopen = (code)=>{
	window.__horosaBuild = code ? { code, engine: 'e' } : undefined;
	jest.isolateModules(()=>{ astro = require('../../services/astro'); local = require('../../utils/localCompute'); });      // eslint-disable-line global-require
	local.registerLocalComputeRoute('/chart', (body)=>{ asked.push(body.date); return answer(body); });
};
beforeEach(()=>{ mockStore.clear(); asked = []; answer = (b)=>chart(b.date); reopen('v1'); });
afterEach(()=>{ delete window.__horosaBuild; });

test('没算过:看一眼是空的,也不去算;算过的,再打开也看得见', async ()=>{
	expect(await astro.cachedChart(params(1))).toBe(undefined); expect(asked).toEqual([]);
	await astro.fetchChart(params(1), { silent: true });
	expect((await astro.cachedChart(params(1))).Result.params.n).toBe('1985/03/1');
	reopen('v1');
	const again = await astro.cachedChart(params(1));
	expect(again.Result.params.n).toBe('1985/03/1'); expect(asked).toHaveLength(1);
	again.Result.params.n = '改过';      // 各拿各的
	expect((await astro.cachedChart(params(1))).Result.params.n).toBe('1985/03/1');
});
test('还没开始排盘时给的空盘不记:过一会儿再问照样去算', async ()=>{
	answer = ()=>null;
	expect((await astro.fetchChart(params(2), { silent: true })).Result).toBe(null);
	answer = (b)=>chart(b.date);
	expect((await astro.fetchChart(params(2), { silent: true })).Result.params.n).toBe('1985/03/2');
	expect(asked).toHaveLength(2);
});
test('换了一版站点就当没有;认得版本的留三十天,认不出的只留一天', async ()=>{
	const real = Date.now, later = (d)=>{ Date.now = ()=>real() + d * 86400000; };
	try{
		await astro.fetchChart(params(3), { silent: true });
		reopen('v2'); expect(await astro.cachedChart(params(3))).toBe(undefined);
		reopen('v1'); later(29); expect(await astro.cachedChart(params(3))).toBeTruthy();
		reopen('v1'); later(31); expect(await astro.cachedChart(params(3))).toBe(undefined);
		Date.now = real; mockStore.clear(); reopen(null); await astro.fetchChart(params(4), { silent: true });
		reopen(null); expect(await astro.cachedChart(params(4))).toBeTruthy();
		reopen(null); later(2); expect(await astro.cachedChart(params(4))).toBe(undefined);
	}finally{ Date.now = real; }
});
