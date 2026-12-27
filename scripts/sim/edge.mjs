// 改到一半的命盘退出应用以后还在;时间一直放到 2999 年底:星历一路不断,停在头上说一声。中英文都能跑
import { skyHands } from './lib/sky.mjs';

const LAST = 2816788.2;      // 2999 年底(最西的时区)
export default async (k)=>{
	const { page, check, must, snap, ev, boot, enter, panelTap, has, digits } = k;
	const { keep, goWhen, listen, heard, sky, button, board } = skyHands(k);
	const DRAFT = ()=>ev(()=>localStorage.getItem('horosa.quest.draft.v1'));
	const when = async ()=>{ await panelTap('tab:chart'); return `${(await button('chart:when')).label} ${(await button('chart:when')).sub}`; };

	await keep();
	await enter('天文馆');
	await check('命盘改到一半就退出应用:再打开,敲过的还在,没有自己起盘;点「不改了」就清掉', async ()=>{
		const mine = await when();
		await panelTap('chart:new'); must((await DRAFT()) === null, '一格没动就存了');
		await digits('19870223'); await board('draft-typed');
		must(/1987-02-23/.test(await DRAFT()), `没存下来:${await DRAFT()}`);
		// 不退小页、不点别的,整个应用没了(系统手势)
		await boot(); await keep(); await enter('天文馆');
		const back = await when(); await board('draft-back');
		must(/1987-02-23/.test(back), `再打开写的是 ${back}`);
		must(Math.abs((await sky()).jd - 2446849.5) > 1000, '没点「起盘」就把天换过去了');
		await panelTap('chart:undo');
		const left = await when();
		must((await DRAFT()) === null && left === mine, `清掉以后写的是 ${left},原来是 ${mine}`);
		return { back, left };
	});
	await check('一年一秒放到 2999 年底:最后几年每一帧都有行星,停在头上、说一声可看的年代', async ()=>{
		await goWhen('299506010000'); await listen();
		await panelTap('tab:time'); await panelTap('play:31536000'); await panelTap('close');
		const log = await ev((last)=>new Promise((ok)=>{
			const P = window.__horosaXRProbe, out = { n: 0, bad: [], from: P.sky().jd, jd: 0 }, t0 = performance.now(); let was = 0, still = 0;
			const f = ()=>{ const s = P.sky(); out.n += 1; out.jd = s.jd; if(s.status !== 'ready'){ out.bad.push([+s.jd.toFixed(0), s.status]); } still = s.jd === was ? still + 1 : 0; was = s.jd; if((s.jd > last - 2 && still > 30) || performance.now() - t0 > 20000){ out.ms = performance.now() - t0; ok(out); }else{ window.__xrdevice.activeSession.requestAnimationFrame(f); } };
			window.__xrdevice.activeSession.requestAnimationFrame(f);
		}), LAST);
		await snap('edge-2999');
		must(log.jd > LAST - 2 && log.jd < LAST, `停在 ${log.jd},该到 ${LAST}`);
		must(!log.bad.length, `有 ${log.bad.length} 帧没有星历:${JSON.stringify(log.bad.slice(0, 6))}`);
		const said = (await heard()).filter((t)=>/2999/.test(t)); must(said.length, `到头没说:${await heard()}`);
		await page.waitForTimeout(1500); must((await sky()).status === 'ready', `停下来以后:${(await sky()).status}`);
		await panelTap('tab:time'); must(!(await has('sky-retry')), '面板还在说没取到');
		return { frames: log.n, ms: Math.round(log.ms), jd: log.jd, said: said[0] };
	});
};
