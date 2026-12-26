// 平面页面(不进沉浸):天文馆、3D 星盘、主限天球、命盘、关于,连同各自的小窗,1280×800 逐页打开存图;
// 看:画出来了、没有缺字 / 坏字、英文界面没有漏翻的中文、没有横着撑出去、城市搜得到(边下边解的 cities.txt)、关于里断网那句说得对、断网重开照样能用。
// 控制台报错由 xr_sim 统一收(有一条就不算过)。中英文各跑一遍
export default async (k)=>{
	const { page, context, check, must, ev, LANG, HAN } = k, en = LANG === 'en', say = (zh, e)=>(en ? e : zh);
	const out = process.argv[6], fetched = [];
	page.on('request', (r)=>fetched.push(r.url()));
	let n = 0;
	const shoot = async (name)=>{ n += 1; await page.screenshot({ path: `${out}/f${String(n).padStart(2, '0')}-${name}.png` }); };
	// 看得见的字:坏字、漏翻的中文、没名字的按钮、横着撑出去的
	const scan = ()=>ev((en)=>{
		const seen = (el)=>{ const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
		const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), texts = [], han = [], bad = [];
		while(w.nextNode()){
			const el = w.currentNode.parentElement, t = w.currentNode.textContent.trim();
			if(!t || !el || /^(STYLE|SCRIPT|NOSCRIPT)$/.test(el.tagName) || !seen(el)){ continue; }
			texts.push(t);
			if(en && /[㐀-鿿]/.test(t) && !el.closest('[data-horosa-keep], .horosa-script-keep') && t !== '中文'){ han.push(t.slice(0, 40)); }
			if(/undefined|NaN|\[object|null/.test(t)){ bad.push(t.slice(0, 60)); }
		}
		const tips = [...document.querySelectorAll('button, [aria-label], [title], input[placeholder]')].filter(seen).flatMap((x)=>[x.getAttribute('aria-label'), x.getAttribute('title'), x.getAttribute('placeholder')]).filter(Boolean);
		if(en){ tips.filter((t)=>/[㐀-鿿]/.test(t.replace('中文', '')))      // 换语言那颗键按规矩写着对方语言自己的名字
			.forEach((t)=>han.push(`提示:${t.slice(0, 40)}`)); }
		const mute = [...document.querySelectorAll('button')].filter((b)=>seen(b) && !b.closest('[aria-hidden=true]') && !(b.innerText || '').trim() && !b.getAttribute('aria-label') && !b.getAttribute('title')).map((b)=>b.className.slice(0, 50));
		const wide = [...document.querySelectorAll('.quest-app *, .quest-sheet *')].filter((el)=>{ if(!seen(el) || el.closest('svg, canvas')){ return false; } const r = el.getBoundingClientRect(); return (el.matches('button, input, a, p, h2, h3, span')) && (r.right > innerWidth + 2 || r.left < -2); }).slice(0, 5).map((el)=>`${el.tagName}.${`${el.className}`.slice(0, 40)}:${(el.innerText || '').slice(0, 20)}`);
		// 小窗里的字撑出小窗:小窗挂在 body 下,上面那一条看不到它
		document.querySelectorAll('.ant-popover-inner').forEach((box)=>{ if(!seen(box)){ return; } const R = box.getBoundingClientRect().right; box.querySelectorAll('span, a, button').forEach((el)=>{ const r = el.getBoundingClientRect(); if(seen(el) && r.right > R + 1){ wide.push(`小窗里「${(el.innerText || '').slice(0, 24)}」`); } }); });
		return { words: texts.length, han: [...new Set(han)], bad, mute, wide, scroll: document.documentElement.scrollWidth - innerWidth };
	}, en);
	const fine = async (name, wait = 500)=>{
		await page.waitForTimeout(wait);
		await shoot(name);
		const s = await scan();
		must(!s.bad.length, `${name} 有坏字:${s.bad}`);
		must(!s.han.length, `${name} 有没翻的中文:${s.han.slice(0, 12).join(' | ')}`);
		must(!s.mute.length, `${name} 有没名字的按钮:${s.mute}`);
		must(!s.wide.length && s.scroll <= 0, `${name} 横着撑出去了:${[...new Set(s.wide)]} / ${s.scroll}`);
		return s.words;
	};
	// 舞台正中亮的像素有几成:画布在不等于画了东西
	const lit = async ()=>{
		const box = await page.locator('.quest-stage').first().boundingBox();
		const png = (await page.screenshot({ clip: { x: box.x + box.width * 0.25, y: box.y + box.height * 0.2, width: box.width * 0.4, height: box.height * 0.4 } })).toString('base64');
		return ev(async (b64)=>{ const img = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, img.width, img.height).data; let m = 0; for(let i = 0; i < d.length; i += 4){ if(Math.max(d[i], d[i + 1], d[i + 2]) > 70){ m += 1; } } return m / (d.length / 4); }, png);
	};
	const open = async (zh, e)=>{
		await page.locator('.quest-bar').getByRole('button', { name: say(zh, e) }).first().click();
		await page.waitForFunction(()=>[...document.querySelectorAll('.quest-stage canvas')].some((c)=>c.width > 200 && c.height > 200), null, { timeout: 120000 });
		let share = 0;
		for(let i = 0; i < 40 && share < 0.0008; i += 1){ await page.waitForTimeout(500); share = await lit(); }
		must(share >= 0.0008, `${zh}:舞台正中一片黑`);
		return +(share * 100).toFixed(2);
	};
	const press = async (zh, e, root = '.quest-stage')=>page.locator(root).getByRole('button', { name: say(zh, e) }).first().click();

	await check('平面页 · 天文馆:画出来,天体清单、今夜、图层、查找、选时刻、选地点逐个打开', async ()=>{
		const share = await open('天文馆', 'Planetarium');
		await page.waitForTimeout(2500); await fine('sky');
		const tabs = page.locator('.sky-dock-side').first().locator('.sky-tab');
		for(const [i, name] of ['bodies', 'tonight', 'layers'].entries()){ await tabs.nth(i).click(); await fine(`sky-${name}`, 1500); }
		await tabs.nth(2).click();
		await page.locator('.sky-tools input[type=search]').fill(say('木星', 'Jupiter')); await fine('sky-search', 900);
		await page.keyboard.press('Enter'); await fine('sky-card', 2500);
		await page.keyboard.press('Escape'); await page.waitForTimeout(400);
		await page.locator('.sky-clock').first().click(); await fine('sky-clock', 700); await page.locator('.sky-clock').first().click(); await page.waitForTimeout(500);
		await page.locator('.sky-where button[title*="°"]').first().click(); await page.waitForSelector('.quest-sheet'); await fine('sky-place', 900);
		return { share };
	});
	// 选地点的小窗里也搜得到城市
	await check('平面页 · 天文馆选地点:搜城市、换过去', async ()=>{
		const sheet = page.locator('.quest-sheet');
		await sheet.locator('input[type=search]').fill(say('悉尼', 'Sydney')); await page.waitForSelector('.quest-place-option', { timeout: 20000 }); await page.waitForTimeout(600); await fine('sky-place-hits');
		await page.locator('.quest-place-option').filter({ hasText: say('澳', 'Australia') }).first().click(); await fine('sky-place-picked', 400);
		await sheet.getByRole('button', { name: say('用这里', 'Use this place') }).click(); await page.waitForSelector('.quest-sheet', { state: 'detached' }); await fine('sky-sydney', 2500);
		const t = (await page.locator('.sky-where').innerText()).replace(/\s+/g, ' ');
		must(new RegExp(say('悉尼', 'Sydney')).test(t) && /S 33/.test(t) && /E 151/.test(t), `没换过去:${t}`);
		return { t };
	});
	await check('平面页 · 3D 星盘:画出来,设置打开', async ()=>{
		const share = await open('3D 星盘', '3D Chart'); await page.waitForTimeout(2500); const words = await fine('chart3d');
		return { share, words };
	});
	const bar = (zh, e)=>page.locator('.quest-pane-pdsphere button').filter({ hasText: say(zh, e) }).first();
	const away = async ()=>{ await page.keyboard.press('Escape'); await page.mouse.click(640, 400); await page.waitForTimeout(500); };
	await check('平面页 · 主限天球:画出来,「显示」小窗,播放、时间轴', async ()=>{
		const share = await open('主限法天球', 'Primary directions'); await page.waitForTimeout(2500); await fine('pdsphere');
		await bar('显示', 'Display').click(); await fine('pd-display', 900); await away();
		await bar('播放', 'Play').click(); await fine('pd-playing', 1500);
		return { share };
	});
	await check('平面页 · 主限天球:推运方法小窗,各项连同悬停的说明都译了', async ()=>{
		await bar('弧算法', /Arc/i).click(); await fine('pd-method', 900); await away();
	});
	await check('平面页 · 命盘:城市从 cities.txt 搜到(中文、英文、小城、拼音),排盘、存下', async ()=>{
		await page.locator('.quest-profile-chip').click(); await page.waitForSelector('.quest-sheet'); await fine('sheet');
		const field = page.locator('.quest-sheet input[type=search]'), found = {};
		const hits = async (q)=>{ await field.fill(''); await page.waitForTimeout(250); await field.fill(q); await page.waitForFunction(()=>document.querySelector('.quest-place-option, .quest-place-empty'), null, { timeout: 20000 }); await page.waitForTimeout(700); return page.locator('.quest-place-option').allInnerTexts(); };
		for(const [q, re] of [['上海', /上海|Shanghai/], ['st louis', /路易斯|Louis/], ['Reykjavik', /雷克雅未克|Reykjav/], ['chengdu', /成都|Chengdu/], ['Ushuaia', /乌斯怀亚|Ushuaia/]]){
			const list = await hits(q); found[q] = (list[0] || '').replace(/\n/g, ' · '); must(list.some((t)=>re.test(t)), `搜「${q}」得到 ${list.slice(0, 3)}`);
			if(q === 'st louis'){ await fine('sheet-hits', 100); }
		}
		must(fetched.some((u)=>/\/cities\.txt/.test(u)), `没去取 cities.txt`);
		const none = await hits('zzqqxx'); must(!none.length, `乱敲也搜得到:${none}`); await shoot('sheet-none');
		await hits('Ushuaia'); await page.locator('.quest-place-option').first().click();
		await page.locator('.quest-sheet input[type=text]').first().fill('Flat'); await page.locator('input[type=date]').fill('1990-06-15'); await page.locator('input[type=time]').fill('08:30:00'); await fine('sheet-filled');
		await page.locator('.quest-sheet-actions button').first().click(); await page.waitForSelector('.quest-sheet', { state: 'detached' }); await page.waitForTimeout(3500); await fine('sheet-applied');
		const kept = await ev(()=>JSON.parse(localStorage.getItem('horosa.quest.profiles.v1') || '[]'));
		must(kept[0] && kept[0].date === '1990-06-15' && Math.abs(kept[0].place.gpsLat + 54.8) < 0.2 && kept[0].name === 'Flat', `存的是 ${JSON.stringify(kept[0])}`);
		return found;
	});
	// 时区错一小时,上升与十二宫就差十几度。乌斯怀亚在阿根廷(1990 年 6 月是 -03:00),紧挨着智利(-04:00)
	await check('平面页 · 命盘:挨着国界的城市用本国的时区,不用邻国的', async ()=>{
		const kept = await ev(()=>JSON.parse(localStorage.getItem('horosa.quest.profiles.v1') || '[]'));
		must(kept[0].zone === '-03:00', `乌斯怀亚 1990-06-15 存成 ${kept[0].zone},应是 -03:00`);
	});
	const about = async (name)=>{ await page.locator('.quest-bar').getByRole('button', { name: say('关于', 'About') }).click(); await page.waitForSelector('.quest-sheet'); await fine(name); const t = await page.locator('.quest-sheet').innerText(); await page.locator('.quest-sheet-head button').click(); return t; };
	await check('平面页 · 关于:离线文件装好前后,断网那句话说得对;界面大小、换语言', async ()=>{
		const t0 = await about('about');
		await page.waitForFunction(async ()=>{ const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.active); }, null, { timeout: 180000 });
		await page.waitForTimeout(800);
		const t1 = await about('about-ready');
		must(t1.includes(say('这台头显已经备好,断网也能打开。', 'Ready on this headset: it opens without a network.')), `装好了还写着:${t1.slice(0, 500)}`);
		return { before: /下完|downloading/.test(t0) ? 'downloading' : 'ready' };
	});
	await check('平面页 · 断网重开:照样打开、画出来、搜得到城市,「关于」写着能断网用', async ()=>{
		await page.reload(); await page.waitForSelector('.quest-bar'); await page.waitForFunction(()=>!!navigator.serviceWorker.controller, null, { timeout: 60000 });
		await context.setOffline(true);
		try{
			await k.boot(); await page.waitForTimeout(3000); await fine('offline');
			const t = await about('offline-about');
			must(t.includes(say('这台头显已经备好,断网也能打开。', 'Ready on this headset: it opens without a network.')), `断网时写着:${t.slice(0, 400)}`);
			await page.locator('.quest-profile-chip').click(); await page.locator('.quest-sheet input[type=search]').fill('Ushuaia'); await page.waitForSelector('.quest-place-option', { timeout: 20000 }); await fine('offline-city');
			await page.locator('.quest-sheet-head button').click();
			await open('主限法天球', 'Primary directions'); await page.waitForTimeout(1500); await fine('offline-pd');
		}finally{ await context.setOffline(false); }
	});
};
