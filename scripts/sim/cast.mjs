// 起盘:天文馆拨到别的日子直接起成 3D 星盘 / 主限天球;「命盘」页的秒、手写经纬度、地点,南半球盘怎么排星座
import { chartHands } from './lib/chart.mjs';

const Z = [['白羊', 'Aries'], ['金牛', 'Taurus'], ['双子', 'Gemini'], ['巨蟹', 'Cancer'], ['狮子', 'Leo'], ['处女', 'Virgo'], ['天秤', 'Libra'], ['天蝎', 'Scorpio'], ['射手', '人马', 'Sagittarius'], ['摩羯', '山羊', 'Capricorn'], ['水瓶', '宝瓶', 'Aquarius'], ['双鱼', 'Pisces']];

export default async (k)=>{
	const { check, must, ev, frames, panelTap, panel, enter, leave, read, has, snap, page, digits, LANG } = k;
	const h = chartHands(k), { chart, close } = h, en = LANG === 'en';
	await h.keepBoards();
	const saved = ()=>ev(()=>localStorage.getItem('horosa.quest.profiles.v1') || '');
	const where = ()=>ev(()=>({ session: window.__horosaXRProbe.session || null, on: !!window.__xrdevice.activeSession, module: JSON.parse(localStorage.getItem('horosa.quest.session.v1') || '{}').module, profile: JSON.parse(localStorage.getItem('horosa.quest.session.v1') || '{}').profileId }));
	const texts = async ()=>{ const p = await panel(); return [...(p.notes || []), ...(p.texts || []), ...p.buttons.flatMap((b)=>[b.label, b.sub])].filter(Boolean).map(String); };
	const top = async ()=>{ await panelTap('tab:chart'); for(let i = 0; i < 4 && await has('chart:back'); i += 1){ await panelTap('chart:back'); } };
	const info = async (cat = 'info')=>{ await panelTap('tab:read'); await panelTap(`read:cat:${cat}`); await page.waitForTimeout(1500); return texts(); };
	const sunSign = async ()=>{ await info('planet'); return (await panel()).buttons.find((b)=>b.id === 'read:open:Sun').sub; };
	const module = (id)=>page.waitForFunction((id)=>JSON.parse(localStorage.getItem('horosa.quest.session.v1') || '{}').module === id && !!window.__horosaXRProbe.engine && window.__horosaXRProbe.dark() < 0.05, id, { timeout: 60000 });

	await enter('天文馆');
	await check('天文馆拨快一个月,起成 3D 星盘:同一个会话、命盘页是那个日子、写着还没保存、存着的盘没动', async ()=>{
		const list = await saved(), s0 = await ev(()=>{ window.__sess = window.__xrdevice.activeSession; return true; });
		await panelTap('tab:time'); await panelTap('time:+1mo'); await page.waitForTimeout(1500);
		const jd = (await read()).jd;
		await h.board('panel', 'planetarium-time');
		await panelTap('cast:chart3d'); await module('chart3d'); await page.waitForTimeout(1500);
		must(s0 && await ev(()=>window.__sess === window.__xrdevice.activeSession), '会话断了重开');
		await panelTap('tab:chart'); await frames(20);
		const w = await texts(); await h.board('panel', 'cast-chart-page');
		must(w.some((x)=>/还没保存|not saved|unsaved/i.test(x)), `没说还没保存:${w.slice(0, 12)}`);
		must((await saved()) === list, '存着的盘被改了');
		await close(); await snap('cast-chart3d');
		return { jd, date: w.find((x)=>/\d{4}-\d{2}-\d{2}/.test(x)) };
	});
	await check('从 3D 星盘回天文馆,再起成主限天球', async ()=>{
		const list = await saved();
		await panelTap('tab:more'); await panelTap('module:planetarium'); await module('planetarium'); await page.waitForTimeout(1500);
		await panelTap('tab:time'); await panelTap('time:+1mo'); await page.waitForTimeout(1200);
		await panelTap('cast:pdsphere'); await module('pdsphere'); await page.waitForTimeout(2500);
		must((await saved()) === list, '存着的盘被改了');
		await close(); await snap('cast-pdsphere');
		return await where();
	});
	await check('回到本来那一刻再起盘:只换模块,还是原来那张盘', async ()=>{
		await panelTap('tab:more'); await panelTap('module:planetarium'); await module('planetarium'); await page.waitForTimeout(1500);
		await panelTap('tab:time'); await panelTap('time:home'); await page.waitForTimeout(1200);
		const a = await where(); await panelTap('cast:chart3d'); await module('chart3d'); await page.waitForTimeout(1200);
		const b = await where(); must(a.profile === b.profile, `换成了 ${b.profile}`);
		return { profile: b.profile };
	});
	await check('命盘页:时间敲到秒', async ()=>{
		await panelTap('tab:chart'); await panelTap('chart:when'); await h.board('panel', 'chart-when');
		await panelTap('chart:f:second'); await digits('45'); await h.board('panel', 'chart-when-second');
		await panelTap('chart:back');
		const t = (await texts()).find((x)=>/\d{1,2}:\d{2}:45/.test(x)); must(t, `没有 :45:${(await texts()).slice(0, 12)}`);
		return { t };
	});
	await check('命盘页:手写经纬度(南纬)起盘,算出来的盘就在那里', async ()=>{
		must(!(await has('chart:south')), '北半球的盘也有南半球那一项');
		await panelTap('chart:place'); await h.board('panel', 'chart-place');
		await panelTap('chart:coords'); await h.board('panel', 'chart-coords');
		await digits('335215112'); await panelTap('chart:half:s'); await panelTap('chart:half:e'); await h.board('panel', 'chart-coords-typed');
		await panelTap('chart:coords-ok'); await frames(20); await h.board('panel', 'chart-place-coords-ok');
		if(!(await has('chart:cast'))){ await panelTap('chart:back'); }
		await panelTap('chart:cast'); await page.waitForTimeout(5000);
		// 算好的盘自己写着按哪里算的
		const w = await info(), at = w.find((x)=>/33s52/i.test(x)); await h.board('panel', 'south-info');
		must(at && /151e12/i.test(at), `盘上写的经纬度:${w.slice(0, 14)}`);
		await panelTap('tab:chart'); await h.board('panel', 'chart-south-cast');
		return { at };
	});
	await check('南半球盘:换成「星座南北对调」,经度整个差 180 度、天上的星没动;挪时刻还留着;换得回来', async ()=>{
		await top();
		must(await has('chart:south'), `没有南半球这一项:${(await panel()).buttons.map((b)=>b.id)}`);
		const was = await sunSign();
		await panelTap('tab:find'); await panelTap('ball:findcat:body'); await panelTap('ball:find:b:Sun'); await h.faced('b:Sun');
		const high = ()=>ev(()=>Math.asin(window.__horosaXRProbe.dirOf('b:Sun').y) * 180 / Math.PI), a = await high();
		await ev(()=>window.__horosaXRProbe.pick(window.__horosaXRProbe.dirOf('b:Sun'), 1));      // 探针认得它了:换盘以后还问得到
		const pick = async (id)=>{ await top(); await panelTap('chart:south'); await h.board('panel', `chart-south-${id}`); await panelTap(`chart:s:${id}`); await page.waitForTimeout(4500); };
		await pick(1); const b = await high(), on = await sunSign(); await h.board('panel', 'south-on-planets');
		await panelTap('tab:time'); await panelTap('time:+ball:hour'); await page.waitForTimeout(1500);
		await top(); await panelTap('chart:south'); const kept = (await panel()).buttons.find((x)=>x.id === 'chart:s:1').active; await h.board('panel', 'chart-south-on');
		await panelTap('tab:time'); await panelTap('ball:play:origin'); await page.waitForTimeout(1200);
		await pick(0); const back = await sunSign(); await close(); await snap('chart-south-back');
		const sign = (t)=>Z.findIndex((z)=>z.some((x)=>t.startsWith(x)));
		must((sign(was) + 6) % 12 === sign(on), `太阳 ${was} → ${on},不是对面那个星座`);
		must(Math.abs(a - b) < 0.3, `天上的太阳从 ${a.toFixed(2)}° 挪到 ${b.toFixed(2)}°`); must(kept, '挪了时刻就不作数了'); must(back === was, `换不回来:${was} → ${back}`);
		return { was, on, high: +a.toFixed(2) };
	});
	await check('命盘页几张小页一样高,没有越出去的', async ()=>{
		const out = {};
		await top();
		const subs = (await panel()).buttons.map((b)=>b.id).filter((x)=>/^chart:(when|place|zone|houses|zodiac|saved|south|new)$/.test(x) && x !== 'chart:new').map((x)=>x.slice(6));
		must(subs.length >= 5, `命盘页上只有 ${subs}`);
		for(const v of subs){
			await panelTap(`chart:${v}`); await frames(10); out[v] = (await panel()).height; await h.board('panel', `chart-sub-${v}`);
			await top();
		}
		must(new Set(Object.values(out)).size === 1 && Object.values(out)[0] <= 1000, JSON.stringify(out));
		return out;
	});
	await leave();
	return { en };
};
