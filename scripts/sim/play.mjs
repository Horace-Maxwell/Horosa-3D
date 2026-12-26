// 天文馆的时间放快:一天一秒以上星空按住不动、日月行星一帧不落地滑;停下、加一天、一天一步都不甩;三小时一秒时画面静下来;卡片不跟着月亮绕人转。
// 每个头显帧都记一笔,看的是有没有停住的帧、星空动没动。中英文都能跑
import { skyHands } from './lib/sky.mjs';

const DAY = 0.99726957;
export default async (k)=>{
	const { page, context, check, must, snap, ev, frames, read, until, enter, leave, panelTap, faced, cost } = k;
	const { zh, keep, goWhen, listen, heard, line } = skyHands(k);
	const slow = async (rate)=>{ const cdp = await context.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate }); await cdp.detach(); };
	// 这几秒里每一帧:[毫秒, 日月行星走到哪一刻, 引擎的时刻, 恒星时, 卡片方位, 卡片高低]
	const watch = (ms)=>ev((ms)=>new Promise((ok)=>{
		const s = window.__xrdevice.activeSession, P = window.__horosaXRProbe, out = [], t0 = performance.now();
		const f = ()=>{ const a = P.sky(), c = P.cardAt(); out.push([performance.now() - t0, a.flow, a.jd, a.lst, c && c.yaw, c && c.alt]); if(performance.now() - t0 < ms){ s.requestAnimationFrame(f); }else{ ok(out); } };
		s.requestAnimationFrame(f);
	}), ms);
	const wrap = (x)=>((x % 360) + 540) % 360 - 180;
	const judge = (rows, rate, label)=>{
		const rest = rows.filter((r)=>r[0] > 500), n = rest.length - 1;
		let still = 0, longest = 0, run = 0, drift = 0;
		for(let i = 1; i <= n; i += 1){
			const [a, b] = [rest[i - 1], rest[i]];
			if(Math.abs(b[1] - a[1]) < 1e-9){ still += 1; run += b[0] - a[0]; longest = Math.max(longest, run); }else{ run = 0; }
			drift = Math.max(drift, Math.abs(wrap(b[3] - rest[0][3])));
			const days = (b[2] - rest[0][2]) / DAY;
			must(Math.abs(days - Math.round(days)) < 1e-3, `${label}:引擎的时刻差 ${days} 个恒星日,不是整数`);
			must(Math.abs(b[1] - b[2]) < 0.51, `${label}:日月行星离引擎的时刻 ${b[1] - b[2]} 天`);
		}
		const speed = (rest[n][1] - rest[0][1]) / ((rest[n][0] - rest[0][0]) / 1000);
		must(n > 20, `${label}:只记到 ${n} 帧`);
		must(still / n < 0.02 && longest < 60, `${label}:${n} 帧里 ${still} 帧停着,最长 ${longest.toFixed(0)} 毫秒`);
		must(drift < 0.1, `${label}:星空动了 ${drift.toFixed(3)} 度`);
		must(Math.abs(speed / rate - 1) < 0.12, `${label}:每秒走 ${speed.toFixed(2)} 天,该是 ${rate.toFixed(2)}`);
		return { frames: n, still, drift: +drift.toFixed(4), speed: +speed.toFixed(2) };
	};
	const play = async (v)=>{ await panelTap('tab:time'); await panelTap(`play:${v}`); };

	await keep();
	await enter('天文馆');
	await goWhen('202612232245');
	await panelTap('close');
	await page.waitForTimeout(2500);

	await check('快放:一天、一周、一个月、一年一秒,头显慢五倍时也一帧不停,星空纹丝不动,头一回说一声星空是按住的', async ()=>{
		const out = {};
		// 朝黄道那边看:月亮与行星走过的地方
		await ev(()=>window.__sim.look(window.__horosaXRProbe.dirOf('b:Jupiter')));
		await listen();
		for(const [v, name] of [[86400, 'day'], [604800, 'week'], [2592000, 'month'], [31536000, 'year']]){
			await play(v);
			await panelTap('close');
			await slow(5);
			try{ out[name] = judge(await watch(3000), v === 31536000 ? 365 : v / 86400, name); }finally{ await slow(1); }
			await snap(`play-${name}`);
			if(v === 604800){ await cost(zh ? '一周一秒' : 'a week a second', 2500); }
		}
		await ev(()=>window.__sim.look(null));
		const said = (await heard()).filter((t)=>/按住不动|held still/.test(t));
		must(said.length === 1, `该说一回,说了:${await heard()}`);
		return out;
	});
	await check('快放停下:时刻当场定住,月亮行星滑到位,星空不动', async ()=>{
		await play(604800);
		await page.waitForTimeout(1200);
		const w = watch(1800);
		await ev(()=>window.__horosaXRProbe.press('local:play'));
		const rows = await w, end = rows[rows.length - 1], stop = rows.findIndex((r, i)=>i > 5 && rows.slice(i).every((x)=>x[2] === end[2]));
		must(stop > 0 && end[1] === end[2], `停下后还差 ${end[1] - end[2]} 天`);
		const after = rows.slice(stop), slid = after.find((r)=>r[1] === r[2]);
		must(slid && slid[0] - after[0][0] < 900, `滑到位用了 ${slid ? slid[0] - after[0][0] : '?'} 毫秒`);
		must(rows.every((r)=>Math.abs(wrap(r[3] - rows[0][3])) < 0.1), '停下时星空动了');
		return { settle: Math.round(slid[0] - after[0][0]) };
	});
	await check('快放着按「加一天」:星空转不过一度多,不甩出去', async ()=>{
		await play(604800);
		await page.waitForTimeout(1300);
		const was = await ev(()=>window.__horosaXRProbe.sky());
		await ev(()=>window.__horosaXRProbe.press('time:+1d'));
		await page.waitForTimeout(700);
		const now = await ev(()=>window.__horosaXRProbe.sky());
		must(Math.abs(wrap(now.lst - was.lst)) < 1.2, `星空转了 ${wrap(now.lst - was.lst).toFixed(1)} 度`);
		return { turned: +wrap(now.lst - was.lst).toFixed(2), days: +(now.jd - was.jd).toFixed(2) };
	});
	await check('一天一步:匀着走,一秒五个恒星日', async ()=>{
		await play(430820);
		await panelTap('close');
		return judge(await watch(2500), 5 * DAY, 'step');
	});
	await check('选中月亮再放快:卡片停在一边,不跟着月亮绕着人转;慢下来回到它旁边', async ()=>{
		await play(0);
		await goWhen('202612232245');
		await panelTap('tab:find'); await panelTap('findcat:bodies'); await panelTap('find:body:Moon');
		await faced('b:Moon');
		await panelTap('close');
		await page.waitForTimeout(900);
		await ev(()=>window.__horosaXRProbe.press('play:2592000'));
		await ev(()=>window.__horosaXRProbe.openPanel(false));
		await page.waitForTimeout(1500);
		const rows = await watch(1800), yaws = rows.map((r)=>r[4]).filter((x)=>x !== null);
		must(yaws.length > 20, '卡片没了');
		const swing = Math.max(...yaws.map((y)=>Math.abs(wrap(y - yaws[0]))));
		await snap('play-moon-card');
		must(swing < 12, `卡片挪了 ${swing.toFixed(0)} 度`);
		await play(0);
		await panelTap('close');
		await until((r)=>r.selected === 'b:Moon', 3000, '月亮还选着');
		await ev(()=>window.__horosaXRProbe.closeCard());
		return { swing: +swing.toFixed(1) };
	});
	await check('三小时一秒:天照实转,画面静下来(线淡、恒星名收起),停下后都回来', async ()=>{
		await page.waitForTimeout(1500);
		const names = (await ev(()=>window.__horosaXRProbe.sky())).names;
		await snap('play-3h-before');
		await play(10000);
		await panelTap('close');
		await page.waitForTimeout(1500);
		const a = await ev(()=>window.__horosaXRProbe.sky()), rows = await watch(1500);
		const speed = Math.abs(wrap(rows[rows.length - 1][3] - rows[0][3])) / ((rows[rows.length - 1][0] - rows[0][0]) / 1000);
		await snap('play-3h');
		must(speed > 34 && speed < 50, `天每秒转 ${speed.toFixed(1)} 度,该是 42`);
		must(a.names < names * 0.7, `名字没收:${names} → ${a.names}`);
		await play(0);
		await panelTap('close');
		await page.waitForTimeout(2500);
		const b = await ev(()=>window.__horosaXRProbe.sky());
		must(b.names > names * 0.6, `名字没回来:${names} → ${b.names}`);
		return { speed: +speed.toFixed(1), names: [names, a.names, b.names] };
	});
	await check('宫位线:十二条都交在黄极,放着走时跟着转', async ()=>{
		await panelTap('toggle:houses');
		await panelTap('close');
		await page.waitForTimeout(1200);
		await ev(()=>window.__sim.look(window.__sim.dirOf(0, 62)));
		await frames(20);
		await snap('houses');
		await play(3600);
		await panelTap('close');
		await page.waitForTimeout(2500);
		await snap('houses-later');
		await play(0);
		await ev(()=>window.__sim.look(null));
		return { time: await line(/\d{4}-\d\d-\d\d/) };
	});
	void read; void frames;
	await leave();
};
