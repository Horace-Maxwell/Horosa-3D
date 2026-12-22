// 开机与换模块耗时实测(离屏、不开窗口):冷启动(什么都没缓存)与热启动(离线缓存已就绪)各量若干次,逐项列出
// 引擎各阶段、每次计算、第一个模块能看的时刻、取了哪些文件。改开机链路前后各跑一次,拿数字说话。
// 用法:node boot_bench.mjs <playwright-core 目录> <chrome-headless-shell> <URL> <输出 json> [热启动次数=3]
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [pwDir, exe, url, out, warmN = '3'] = process.argv.slice(2);
if(!out || !/^https?:\/\//.test(url)){
	console.error('用法:node boot_bench.mjs <playwright-core 目录> <chrome-headless-shell> <URL> <输出 json> [热启动次数=3]');
	process.exit(2);
}
const { chromium } = await import(pathToFileURL(path.join(pwDir, 'node_modules/playwright-core/index.mjs')).href);
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
const context = await browser.newContext({ viewport: { width: 2000, height: 1070 }, locale: 'zh-CN' });
await context.addInitScript(()=>{
	try{ localStorage.setItem('horosa.quest.lang.v1', 'zh'); }catch(e){ /* 存不了就用缺省语言 */ }
	const log = window.__bench = { stages: {}, calls: [] };
	const Real = window.Worker;
	window.Worker = function(...a){
		const w = new Real(...a);
		const open = new Map();
		const post = w.postMessage.bind(w);
		w.postMessage = (m, ...r)=>{ if(m && m.type === 'call'){ open.set(m.id, { path: m.path, at: performance.now(), body: m.body }); } return post(m, ...r); };
		w.addEventListener('message', (ev)=>{
			const m = ev.data || {};
			if(m.type === 'stage'){ log.stages[m.stage] = Math.round(performance.now()); }
			if(m.type === 'result' && open.has(m.id)){
				const o = open.get(m.id);
				log.calls.push({ path: o.path, asked: Math.round(o.at), done: Math.round(performance.now()), engineMs: m.ms, bytes: (m.text || '').length });
			}
		});
		return w;
	};
});
const visit = async (label)=>{
	const page = await context.newPage();
	const files = [];
	page.on('response', async (r)=>{ files.push({ url: r.url().replace(url, ''), sw: r.fromServiceWorker(), kb: Math.round(Number(r.headers()['content-length'] || 0) / 1024) }); });
	const t0 = Date.now();
	await page.goto(url);
	await page.waitForFunction(()=>!document.querySelector('.quest-boot, .q-splash') && !!document.querySelector('.quest-stage canvas'), null, { timeout: 240000, polling: 50 });
	const usable = Date.now() - t0;
	await page.waitForFunction(()=>window.__bench.calls.length > 0, null, { timeout: 60000 }).catch(()=>{});
	await page.waitForTimeout(1500);
	const boot = await page.evaluate(()=>JSON.parse(JSON.stringify(window.__bench)));
	const mods = {};
	for(const name of ['3D 星盘', '主限法天球', '天文馆']){
		const s = Date.now();
		const before = await page.evaluate(()=>window.__bench.calls.length);
		await page.getByRole('button', { name, exact: false }).first().click();
		await page.waitForFunction((n)=>window.__bench.calls.length > n, before, { timeout: 2500 }).catch(()=>{});
		mods[name] = Date.now() - s;
		await page.waitForTimeout(1500);
	}
	const all = await page.evaluate(()=>JSON.parse(JSON.stringify(window.__bench)));
	console.log(`${label}: 能用 ${usable} ms · 阶段 ${JSON.stringify(boot.stages)}`);
	all.calls.forEach((c)=>console.log(`   ${c.path} 引擎 ${c.engineMs} ms(发出 ${c.asked} → 回来 ${c.done},${Math.round(c.bytes / 1024)} KB)`));
	return { page, rec: { label, usable, stages: boot.stages, calls: all.calls, mods, files } };
};
const report = [];
const cold = await visit('冷启动');
report.push(cold.rec);
await cold.page.waitForFunction(async ()=>!!(await navigator.serviceWorker.getRegistration())?.active, null, { timeout: 240000 });
await cold.page.close();
for(let i = 1; i <= Number(warmN); i += 1){
	const w = await visit(`热启动 ${i}`);
	report.push(w.rec);
	await w.page.close();
}
fs.writeFileSync(out, JSON.stringify(report, null, 1));
await browser.close();
