// 「进入天球」入口:反复开新页面、一露面就点「先在平面里看看」,一下就关得掉;准备好以前和以后,那颗按钮待在原地不挪
// (以前「进入天球」一能点就变宽,把它推开一百多像素:正好那一刻按下去就落空,或者点成了「进入天球」。机器忙时更容易碰上:把主线程放慢几倍来试)
import fs from 'node:fs';
import path from 'node:path';

const watch = ()=>{
	window.__at = [];
	const place = ()=>{ const b = [...document.querySelectorAll('.quest-entry button')].pop(), r = b && b.getBoundingClientRect(), s = r ? [r.x, r.y, r.width, r.height].map(Math.round).join() : ''; if(s && !window.__at.includes(s)){ window.__at.push(s); } requestAnimationFrame(place); };
	requestAnimationFrame(place);
	window.__clicks = [];
	['mousedown', 'mouseup', 'click'].forEach((t)=>window.addEventListener(t, (e)=>window.__clicks.push([t, `${(e.target && e.target.textContent) || ''}`.slice(0, 8)]), true));
};

export default async (k)=>{
	const { check, must, page, LANG } = k;
	const browser = page.context().browser(), url = page.url().split('#')[0], iwer = fs.readFileSync(path.join(process.argv[4], 'build/iwer.min.js'), 'utf8');
	const open = async (slow)=>{
		const c = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' }), p = await c.newPage();
		await p.addInitScript((lang)=>{ try{ localStorage.setItem('horosa.quest.lang.v1', lang); }catch(e){ /* 没有存储 */ } }, LANG);
		await p.addInitScript(iwer);
		await p.addInitScript((device)=>{ const d = new window.IWER.XRDevice(window.IWER[device], { stereoEnabled: false }); d.installRuntime({ forceInstall: true }); }, k.DEVICE);
		await p.addInitScript(watch);
		if(slow > 1){ await (await c.newCDPSession(p)).send('Emulation.setCPUThrottlingRate', { rate: slow }); }
		await p.goto(url);
		return { c, p, stay: p.getByRole('button', { name: LANG === 'en' ? 'Stay in 2D for now' : '先在平面里看看' }) };
	};
	await check('入口:「进入天球」从不能点到能点,旁边的「先在平面里看看」待在原地', async ()=>{
		const { c, p, stay } = await open(4);
		try{
			await stay.waitFor({ timeout: 60000 });
			await p.waitForFunction(()=>!!document.querySelector('.quest-entry-go:not([disabled])'), null, { timeout: 90000 });
			await p.waitForTimeout(500);
			const at = await p.evaluate(()=>window.__at);
			await p.screenshot({ path: path.join(process.argv[6], 'entry-ready.png') });
			// 说明那行字有没有、整块差半个像素:取整后可能差 1,不算挪
			const far = Math.max(...at.map((a)=>Math.max(...a.split(',').map((x, i)=>Math.abs(x - at[0].split(',')[i])))));
			must(at.length && far <= 1, `挪过:${at.join(' → ')}`);
			return { at: at[0], far };
		}finally{ await c.close(); }
	});
	for(const [slow, early, n] of [[1, false, 6], [6, false, 4], [4, true, 4]]){
		await check(`入口:${early ? '一露面' : '引擎一好'}就点「先在平面里看看」${n} 回(主线程慢 ${slow} 倍),回回一下就关`, async ()=>{
			const bad = [];
			for(let i = 0; i < n; i += 1){
				const { c, p, stay } = await open(slow);
				try{
					if(!early){ await p.waitForFunction(()=>!!document.querySelector('.quest-bar') && !document.querySelector('.quest-boot'), null, { timeout: 90000 }); }
					await stay.waitFor({ timeout: 60000 });
					await stay.click();
					await p.waitForTimeout(500);
					if(await p.locator('.quest-entry').count()){ bad.push(await p.evaluate(()=>window.__clicks)); }
				}finally{ await c.close(); }
			}
			must(!bad.length, `${bad.length} / ${n} 回没关:${JSON.stringify(bad)}`);
			return { n };
		});
	}
};
