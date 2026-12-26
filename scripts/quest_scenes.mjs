// 真头显上量哪些场景(scripts/quest_bench.mjs 挨个跑)。按钮编号同面板
const NAMES = { planetarium: '天文馆', chart3d: '3D 星盘', pdsphere: '主限天球' };

// 只量换模块:QUEST_SWITCH=换走的留几个(0 / 1 / 2,见 app/quest/paneShelf.js)。QUEST_SWITCHES=一共换几次(缺省 45)。
// 每换一次记:点下去到全黑、到新模块头一帧、到全亮各多少毫秒,这当中最长隔多久才有人画一帧;第 1、10、45 次以后各记一回显卡进程占多少内存
export const switches = async ({ ev, sleep, ready, adb, note }, keep)=>{
	const KEY = 'horosa.quest.keep.v1', ROUTE = ['chart3d', 'pdsphere', 'chart3d', 'planetarium'], total = Number(process.env.QUEST_SWITCHES || 45), rows = [];
	const mid = (a)=>{ const s = a.filter((x)=>typeof x === 'number').sort((x, y)=>x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
	const memory = (at)=>{
		let text = '';
		try{ const pid = adb('shell', 'pidof', 'com.oculus.browser:privileged_process0').trim().split(/\s+/)[0]; text = pid ? adb('shell', 'dumpsys', 'meminfo', pid) : ''; }catch(e){ /* 没有这个进程 */ }
		const of = (re)=>{ const m = text.match(re); return m ? Math.round(Number(m[1]) / 1024) : null; }, row = { name: `显卡进程内存 · 第 ${at} 次以后`, keep, total: of(/TOTAL PSS:\s+(\d+)/) || of(/TOTAL\s+(\d+)/), graphics: of(/Graphics:\s+(\d+)/), gl: of(/GL mtrack\s+(\d+)/), egl: of(/EGL mtrack\s+(\d+)/) };
		note(row); console.log(`${row.name}:共 ${row.total} MB · 图形 ${row.graphics} · GL ${row.gl} · EGL ${row.egl}`);
	};
	const leg = (id)=>ev(async (id)=>{
		const wait = (ms)=>new Promise((r)=>setTimeout(r, ms)), P = ()=>window.__horosaXRProbe;
		P().openPanel(true); await wait(400);
		if(P().long){ P().long(true); } window.__frames.length = 0;
		const was = P().press, t0 = performance.now(), got = was(`module:${id}`); let black = null, seen = null, clear = null;
		if(got !== `module:${id}`){ return { lost: got }; }
		while(performance.now() - t0 < 15000){
			const p = P(), t = performance.now() - t0;
			if(p.press === was){ if(black === null && p.dark && p.dark() > 0.98){ black = t; } }
			else if(typeof p.press === 'function'){ if(seen === null){ seen = t; } if(p.dark() < 0.02){ clear = t; break; } }
			await wait(4);
		}
		const f = window.__frames.map((x)=>x[0]).filter((x)=>x >= t0), long = P().long ? P().long() : { pictures: [], calls: [] }, first = long.calls.find((x)=>x.n === 1), r = (x)=>(x === null || x === undefined ? null : Math.round(x)), m = performance.memory;
		return { black: r(black), seen: r(seen), clear: r(clear), hole: r(Math.max(0, ...f.slice(1).map((x, i)=>x - f[i]))), pictures: long.pictures.reduce((n, x)=>n + x.frames, 0), first: first ? first.ms : null, slots: document.querySelectorAll('.quest-slot').length, heap: m ? Math.round(m.usedJSHeapSize / 1e6) : null };
	}, id);
	const had = await ev(([k, v])=>{ const was = localStorage.getItem(k); localStorage.setItem(k, v); return was; }, [KEY, `${keep}`]);
	try{
		// 应用记得上回停在哪一页:不在天文馆就先回去,不然头一段是「换到眼前这一页」,什么都不会发生
		if(await ev(()=>JSON.parse(localStorage.getItem('horosa.quest.session.v1') || '{}').module || 'planetarium') !== 'planetarium'){ await ev(()=>{ window.__horosaXRProbe.openPanel(true); }); await sleep(400); await ev(()=>window.__horosaXRProbe.press('module:planetarium')); await sleep(1500); await ready(); await sleep(3000); }
		for(let i = 0; i < total; i += 1){
			const id = ROUTE[i % ROUTE.length], row = { name: `换 ${i + 1} · 到${NAMES[id]}`, keep, round: Math.floor(i / ROUTE.length), leg: i % ROUTE.length, to: id, ...(await leg(id)) };
			await ready(); rows.push(row); note(row);
			console.log(`${row.name}:全黑 ${row.black} · 头一帧 ${row.seen} · 全亮 ${row.clear} ms · 最长 ${row.hole} ms 没人画 · 加载画面 ${row.pictures} 帧 · 页面上 ${row.slots} 页 · 网页内存 ${row.heap} MB`);
			if(row.clear === null){ throw new Error(`第 ${i + 1} 次没亮起来:${JSON.stringify(row)}`); }
			await sleep(2500);      // 过一阵子才拆多出来的,也让人看得过来
			if([1, 10, 45].includes(i + 1)){ memory(i + 1); }
		}
	}finally{ await ev(([k, v])=>{ if(v === null){ localStorage.removeItem(k); }else{ localStorage.setItem(k, v); } }, [KEY, had]).catch(()=>{}); }
	// 头一圈要取文件、编着色器,不算
	ROUTE.forEach((id, i)=>{ const at = rows.filter((x)=>x.leg === i && x.round > 0), row = { name: `中位数 · 第 ${i + 1} 段到${NAMES[id]}`, keep, times: at.length, ...Object.fromEntries(['black', 'seen', 'clear', 'hole', 'first'].map((k)=>[k, mid(at.map((x)=>x[k]))])) }; note(row); console.log(`留 ${keep} 个 · ${row.name}(${row.times} 次):全黑 ${row.black} · 头一帧 ${row.seen} · 全亮 ${row.clear} · 最长 ${row.hole} ms 没人画`); });
};

export const scenes = async (bench)=>{
	if(process.env.QUEST_SWITCH !== undefined){ await switches(bench, Number(process.env.QUEST_SWITCH) || 0); return; }
	const { ev, cost, press, shut, sleep, ready } = bench;
	const go = async (id)=>{ await press(`module:${id}`, 50); await ready(); };
	const play = async (v, name)=>{ await press(`play:${v}`); await shut(); await cost(name); await press('local:play'); await shut(); };      // 停下 = 再按一下播放那颗
	// 化成平面盘:从按下去量起(过场里要是顿,看「超过两帧」与主线程最多一帧),落定用时另打一行;看着不动、再放回去各量一次
	const flats = async (where, list)=>{
		const phase = ()=>ev(()=>window.__horosaXRProbe.flat()), till = async (p)=>{ const t = Date.now(); while((await phase()).phase !== p){ if(Date.now() - t > 25000){ throw new Error(`平面盘没到 ${p}:${JSON.stringify(await phase())}`); } await sleep(30); } return Date.now() - t; };
		await press('tab:home'); await sleep(4000);      // 菜单首页开着时悄悄备着
		for(const [id, name] of list){
			let ms = 0; await cost(`${where} · 化成${name}那几秒`, 3500, async ()=>{ await press(id, 0); await shut(); ms = await till('landed'); }); console.log(`  落定用时 ${ms} ms(含画面演完 1.6 秒)`);
			await cost(`${where} · 看着${name}`);
			await cost(`${where} · 从${name}放回那几秒`, 1500, async ()=>{ await press('flat:back', 0); await shut(); await till('off'); });
		}
	};
	await go('planetarium'); await sleep(2500);      // 上回停在哪个模块就开在哪个
	await shut();
	await cost('天文馆 · 静看');
	// 菜单开在首页:停着、走着各量一次(走着时它一秒至多重画两回)
	await press('tab:home'); await cost('天文馆 · 菜单开着');
	await press('play:600'); await press('tab:home'); await cost('天文馆 · 600 倍,菜单开在首页');
	await press('local:play'); await shut();
	for(const [v, n] of [[600, '600 倍'], [3600, '3600 倍'], [10000, '一万倍'], [86400, '一秒一天'], [604800, '一秒一周'], [2592000, '一秒一月'], [31536000, '一秒一年']]){ await play(v, `天文馆 · ${n}`); }
	await flats('天文馆', [['flat:astro', '占星盘'], ['flat:guolao', '七政四余'], ['flat:india', '印度盘']]);
	// 手上拿着的:头显搁在桌上没有手,用探针摆在眼前四十厘米(最后一项贴到十五厘米,最费的一种)
	const hold = (id, near, slot)=>ev(([id, near, slot])=>window.__horosaXRProbe.pretend(id, near, slot), [id, near, slot]);
	for(const [n, near, ...ids] of [['月亮', 0.4, 'body:Moon'], ['火星', 0.4, 'body:Mars'], ['太阳', 0.4, 'body:Sun'], ['参宿四', 0.4, 'star:27989'], ['月亮与土星,一手一颗', 0.4, 'body:Moon', 'body:Saturn'], ['太阳贴到眼前', 0.15, 'body:Sun']]){
		for(const [i, id] of ids.entries()){ if(!(await hold(id, near, i))){ throw new Error(`摆不出 ${id}`); } }
		await sleep(3500); await cost(`手上 · ${n}`);
		for(const i of ids.keys()){ await hold(null, near, i); } await sleep(700);
	}
	await ev(()=>{ window.__frames.length = 0; });
	await go('chart3d');
	await cost('切到 3D 星盘那几秒');
	await shut(); await cost('3D 星盘 · 静看');
	await flats('3D 星盘', [['flat:open', '平面盘']]);
	await go('pdsphere');
	await cost('切到主限天球那几秒');
	await go('planetarium');
	await cost('切回天文馆那几秒');
	await sleep(200);
	// 来回换:每换一次单独记没赶上的帧、加载画面最长隔多久、新模块头一帧几毫秒(头一轮要取文件、编着色器,这一轮是再次进来)
	for(const [i, id] of ['chart3d', 'pdsphere', 'chart3d', 'planetarium', 'chart3d'].entries()){ await cost(`来回换 ${i + 1} · 到${NAMES[id]}`, 5000, ()=>go(id)); }
};
