// 天文馆的时刻与地点:拨到某一刻、换时区、选城市、写经纬度、天空读数、半等星与一万倍播放、用正看着的天起盘、星历取不到时怎么说。
// 都是真的瞄着按钮捏;页面看着怎么样,凑近了拍一张。中英文都能跑
import { skyHands } from './lib/sky.mjs';

export default async (k)=>{
	const { page, check, must, snap, ev, frames, until, enter, leave, panelTap, openPanel, panel, has, waitButton, tapAll } = k;
	const { zh, keep, board, busy, typeWhen, goWhen, listen, heard, sky, texts, line, button } = skyHands(k);
	const mine = async ()=>{ await panelTap('tab:chart'); const b = await button('chart:when'); return `${b.label} ${b.sub}`; };      // 命盘是哪一刻的:三个模块的「生日与命盘」页上都写着
	const saved = ()=>ev(()=>localStorage.getItem('horosa.quest.profiles.v1') || '[]');
	// 记下应用向引擎要了什么;__ephemOff 开着时星历一律当场回「没算出来」
	await ev(()=>{
		const raw = Worker.prototype.postMessage;
		window.__asked = []; window.__ephemOff = false;
		Worker.prototype.postMessage = function(m, ...a){
			if(m && m.type === 'call'){
				window.__asked.push(m.path);
				if(window.__ephemOff && /ephem/.test(m.path)){ setTimeout(()=>this.onmessage({ data: { type: 'result', id: m.id, ok: false, error: 'sim: offline' } }), 5); return undefined; }
			}
			return raw.call(this, m, ...a);
		};
	});
	const asked = (re)=>ev((s)=>window.__asked.filter((p)=>new RegExp(s).test(p)).length, re.source);

	await keep();
	await enter('天文馆');
	await ev(()=>{ window.__s0 = window.__xrdevice.activeSession; });
	const me = await mine();

	await check('拨到某一刻:一格一格敲,点「拨过去」天就到那一刻,小页收起,命盘不动', async ()=>{
		await panelTap('tab:time');
		await board('time-page');
		const open = await busy('打开「拨到某一刻」', async ()=>{ await panelTap('sky-at:when'); });
		await board('when-open');
		await typeWhen('19870223073541');
		await board('when-filled');
		must((await button('sky-at:f:second')).label === '41', `秒写的是 ${(await button('sky-at:f:second')).label}`);
		const t0 = Date.now();
		await panelTap('sky-at:go');
		const r = await until((x)=>Math.abs(x.jd - 2446849.94144) < 0.6, 8000, '拨过去');
		must(!(await has('sky-at:go')), '小页没收起');
		must(await line(/1987-02-23 07:35/), `时刻写的是 ${await line(/\d{4}-\d\d-\d\d/)}`);
		must((await mine()) === me, `命盘变了:${await mine()} ← ${me}`);
		return { open, jd: r.jd, ms: Date.now() - t0, status: (await sky()).status };
	});
	await check('拨到某一刻:换成东九区,钟面不变、换的是哪一刻', async ()=>{
		const was = await sky(), zoneWas = (await (async ()=>{ await panelTap('sky-at:when'); return (await button('sky-at:zone')).label; })());
		await panelTap('sky-at:zone');
		await board('when-zone');
		await panelTap('sky-at:zhour:9');
		await panelTap('sky-at:back');
		must((await button('sky-at:zone')).label === 'UTC+09:00', `时区写的是 ${(await button('sky-at:zone')).label}`);
		await panelTap('sky-at:go');
		await page.waitForTimeout(800);
		const now = await sky(), h = Number(zoneWas.slice(3, 6));
		must(await line(/1987-02-23 07:35/), `钟面变了:${await line(/\d{4}-\d\d-\d\d/)}`);
		must(Math.abs((now.jd - was.jd) * 24 - (h - 9)) < 0.01, `挪了 ${((now.jd - was.jd) * 24).toFixed(3)} 小时,该是 ${h - 9}`);
		return { from: zoneWas, hours: +((now.jd - was.jd) * 24).toFixed(3) };
	});
	await check('拨到某一刻:出了可看的年代不收,说是哪几年;敲不出来的日子不去', async ()=>{
		const was = await sky();
		await panelTap('sky-at:when');
		await typeWhen('3');
		const said = (await panel()).notes.join('');
		must(/1200.2999/.test(said), `没说年代:${said}`);
		await board('when-year');
		await typeWhen('12000101');
		await typeWhen('0000');
		await panelTap('sky-at:go');
		await page.waitForTimeout(500);
		must(await has('sky-at:go'), '没去成却收起了');
		const why = (await panel()).notes.join('');
		must(why.length > 4, '没说为什么');
		await board('when-refused');
		must(Math.abs((await sky()).jd - was.jd) < 1e-6, '时刻动了');
		await panelTap('sky-at:back');
		return { said, why };
	});
	await check('选地点:写经纬度换到南半球,还是这一刻', async ()=>{
		await panelTap('tab:view');
		await board('view-page');
		const was = await sky();
		await panelTap('sky-at:place');
		await board('place-open');
		await panelTap('sky-at:coords');
		await board('place-coords');
		await panelTap('sky-at:half:s');
		await panelTap('sky-at:coords-ok');
		await page.waitForTimeout(1200);
		const now = await sky();
		must(!(await has('sky-at:coords-ok')), '小页没收起');
		must(Math.abs(now.jd - was.jd) < 1e-6, '时刻动了');
		await panelTap('tab:time');
		await panelTap('sky-read');
		const spot = await line(/^S \d+°/);
		must(spot, `纬度没换:${await texts()}`);
		await board('readings');
		return { spot };
	});
	await check('天空读数:夜里八样都有值(白天没有星可数,少一样);返回、收起再打开都回到平常那一页', async ()=>{
		if(await has('sky-read:back')){ await panelTap('sky-read:back'); }
		await goWhen('198702230300');
		await panelTap('sky-read');
		await board('readings-night');
		const t = await texts(), want = zh ? ['天色', '太阳高度', '月相', '月龄', '儒略日', '本地恒星时', '黄赤交角', '画出的恒星'] : ['Sky', 'Sun altitude', 'Moon phase', 'Moon’s age', 'Julian Day', 'Sidereal time', 'Obliquity', 'Stars drawn'];
		const lost = want.filter((w)=>!t.includes(w));
		must(!lost.length, `少了 ${lost}:${t}`);
		await panelTap('sky-read:back');
		must(await has('sky-read'), '没返回');
		await panelTap('sky-read');
		await panelTap('close');
		await openPanel();
		must(await has('sky-read:back'), '收一下再打开,读数页没了(只有收起久了回首页才收)');
		await panelTap('sky-read:back');
		return { rows: t.slice(-18) };
	});
	await check('选地点:敲 syd 找到悉尼,点它换过去;同一刻、钟面换成那里的;边敲边查不顿', async ()=>{
		await panelTap('tab:view');
		const was = await sky();
		let hit = null;
		const ms = await busy('选地点', async ()=>{
			await panelTap('sky-at:place');
			await tapAll(['sky-at:k:s', 'sky-at:k:y', 'sky-at:k:d']);
			hit = await waitButton(/^sky-at:hit:-33\./, 40000);
		});
		await board('place-sydney');
		await panelTap(hit.id);
		await page.waitForTimeout(1200);
		const now = await sky();
		must(!(await has('sky-at:k:s')), '小页没收起');
		must(Math.abs(now.jd - was.jd) < 1e-6, '时刻动了');
		must(Math.abs(now.lst - was.lst) > 1, `恒星时没变:${was.lst} → ${now.lst}`);
		await board('view-away');
		await panelTap('tab:time');
		const clock = await line(/\d{4}-\d\d-\d\d/);
		await panelTap('sky-read');
		const spot = await line(/^S 33°/);
		must(/UTC\+1[01]:00/.test(spot), `不是悉尼的钟:${await texts()}`);
		await board('readings-sydney');
		await panelTap('sky-read:back');
		return { ms, hit: `${hit.label} ${hit.sub}`, clock, spot };
	});
	await check('半等星:加半等多出星来,去掉又少;一万倍播放一秒走两小时四十七分', async ()=>{
		await goWhen('202612242330');
		await panelTap('tab:show');
		const on = async (id)=>{ await panelTap(id); await page.waitForTimeout(1500); return (await sky()).stars; };
		const six = await on('mag:6'), half = await on('mag:6.5'), back = await on('mag:6.0');
		must(half > six * 1.2 && back === six, `六等 ${six}、六等半 ${half}、去掉 ${back}`);
		await board('show-page');
		await panelTap('tab:time');
		must(await has('play:10000'), `没有这一档:${(await panel()).buttons.filter((b)=>/^play/.test(b.id)).map((b)=>b.id)}`);
		await panelTap('play:10000');
		const spot = ()=>ev(()=>({ jd: window.__horosaXRProbe.sky().jd, t: performance.now() }));
		await page.waitForTimeout(400);
		const a = await spot();
		await page.waitForTimeout(2500);
		const b = await spot();
		await panelTap('play:0');
		const rate = (b.jd - a.jd) / ((b.t - a.t) / 1000);
		must(Math.abs(rate - 10000 / 86400) < 0.008, `一秒走 ${rate} 天`);
		return { six, half, rate: +rate.toFixed(4) };
	});

	await check('星历取不到:先说正在取,自己再要两回还不行就说没取到;「时间」页给「再试一次」,点了就好、按钮收走', async ()=>{
		await ev(()=>{ window.__ephemOff = true; });
		await listen();
		await panelTap('tab:time');
		await panelTap('sky-at:when');
		await typeWhen('165003040500');
		await panelTap('sky-at:go');
		await panelTap('close');
		await page.waitForFunction(()=>window.__horosaXRProbe.sky().status === 'failed', null, { timeout: 8000 });
		const fail = await until((r)=>/没取到|did not load/.test(r.banner), 12000, '说没取到');
		await snap('sky-failed');
		const said = await heard();
		must(said.some((t)=>/正在取|Loading the sky/.test(t)), `没说正在取:${said}`);
		await openPanel();
		must(await has('sky-retry'), '没有「再试一次」');
		await board('time-failed');
		await panelTap('sky-read');
		await board('readings-failed');
		must(await has('sky-retry'), '读数页上没有「再试一次」');
		const rows = (await texts()).join(' | ');
		must(/1650-03-04 05:00/.test(rows) && !/20\d\d-\d\d-\d\d|儒略日|Julian/.test(rows), `没取到时读数页写着别的时刻的数:${rows}`);
		await panelTap('sky-read:back');
		await ev(()=>{ window.__ephemOff = false; });
		await panelTap('sky-retry');
		await page.waitForFunction(()=>window.__horosaXRProbe.sky().status === 'ready', null, { timeout: 15000 });
		await frames(20);
		must(!(await has('sky-retry')), '好了按钮还在');
		must((await sky()).jd < 2324000, `没到 1650 年:${(await sky()).jd}`);
		return { said, fail: fail.banner };
	});

	await ev(()=>{ window.__ephemOff = false; });      // 上一项半路断了也别连累后面的

	// 起盘:人不离开头显,新盘就是正看着的这片天,存着的不动
	const cast = async (key, probe)=>{
		await panelTap('tab:time');
		await panelTap(`cast:${key}`);
		await page.waitForFunction((p)=>{ const P = window.__horosaXRProbe; return !!P.engine && typeof P.read === 'function' && (typeof P[p] === 'function' || !!P.read()[p]); }, probe, { timeout: 60000 });
		await frames(60);
		must(await ev(()=>window.__xrdevice.activeSession === window.__s0), '沉浸会话换过了');
	};
	const home = async ()=>{
		await panelTap('tab:more');
		await panelTap('module:planetarium');
		await page.waitForFunction(()=>{ const P = window.__horosaXRProbe; return !!P.engine && typeof P.sky === 'function'; }, null, { timeout: 60000 });
		await frames(60);
	};
	await check('时刻没挪过时起 3D 星盘:只是换过去,还是那张命盘', async ()=>{
		await panelTap('tab:view');
		await panelTap('place:home');
		await panelTap('tab:time');
		await panelTap('time:home');
		await page.waitForTimeout(800);
		await cast('chart3d', 'chart');
		must((await mine()) === me, `命盘变了:${await mine()} ← ${me}`);
		await home();
		return { profile: me };
	});
	for(const [key, probe] of [['chart3d', 'chart'], ['pdsphere', 'pd']]){
		await check(`往后挪一个月起${key === 'chart3d' ? ' 3D 星盘' : '主限天球'}:换过去还在头显里,盘就是那一刻的,写着还没保存;存着的命盘没多`, async ()=>{
			await panelTap('tab:time');
			await panelTap('time:home');
			await panelTap('time:+1mo');
			await page.waitForTimeout(600);
			const want = (await line(/\d{4}-\d\d-\d\d \d\d:\d\d/)).match(/\d{4}-\d\d-\d\d \d\d:\d\d/)[0], kept = await saved(), n0 = await asked(/^\/$/);
			await cast(key, probe);
			await page.waitForTimeout(1500);
			const n1 = await asked(/^\/$/);
			await panelTap('tab:chart');
			await board(`cast-${key}`);
			const all = [...await texts(), ...(await panel()).buttons.map((b)=>`${b.label} ${b.sub}`)].join(' | ');
			must(all.includes(want), `命盘页上没有 ${want}:${all.slice(0, 400)}`);
			must((zh ? /还没保存/ : /Not saved yet/).test(all), `没写还没保存:${all.slice(0, 400)}`);
			must((await saved()) === kept, '存着的命盘变了');
			must(n1 - n0 === 1, `换过去算了 ${n1 - n0} 回盘`);
			await home();
			return { want, charts: n1 - n0 };
		});
	}
	await leave();
};
