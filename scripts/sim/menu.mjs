// 「菜单」面板:三个模块每一页都翻一遍(板面原样存图)、首页每颗按钮真捏一回、按下就亮而手丢了什么也不办、
// 人转开了找得回来(空手点把手 / 点两下、手柄按 B)、抬头看天不算走开、放着走时一秒至多重画两回、收起一分钟以后回首页。
// 中英文各跑一遍(XR_SIM_LANG=en);「看见房间」那一趟在末尾自己开
import { skyHands } from './lib/sky.mjs';

const MODULES = [['planetarium', '天文馆'], ['chart3d', '3D 星盘'], ['pdsphere', '主限法天球']];
const LOOKS = /^tab:(looks|show|marks|circles|text|style)$/;
// 点过以后怎么收拾:不收拾的话后面几颗试不到(在别处看、正带着看、模型摆着)
const UNDO = { tour: 'tour', 'orrery:all': 'orrery:off', 'view:outside': 'view:ground', 'local:measure': 'local:measure', 'local:trace': 'local:trace', 'view:inside': 'view:orb', 'view:orb': 'view:inside', 'local:play': 'play:0', 'play:1': 'play:1', 'flat:india': 'flat:back', 'flat:open': 'flat:back' };

export default async (k)=>{
	const { page, must, check, snap, ev, frames, read, until, rest, enter, leave, openPanel, panelTap, panel, has } = k;
	const { keep, board } = skyHands(k);
	const press = async (hand = 'right', n = 3)=>{ await ev((h)=>window.__sim.pinch(h, 1), hand); await frames(n); await ev((h)=>window.__sim.pinch(h, 0), hand); await frames(10); };
	const aim = async (at)=>{ await ev((at)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at }), at); await frames(4); };
	const look = (yaw, pitch)=>ev(([y, p])=>window.__sim.look(window.__sim.dirOf(y, p)), [yaw, pitch]);
	const alive = ()=>ev(()=>!!window.__xrdevice.activeSession);
	const twice = async ()=>{ await page.waitForTimeout(500); for(let i = 0; i < 2; i += 1){ await ev(()=>window.__sim.gesture('right', 'tap', 1)); await frames(1); await ev(()=>window.__sim.gesture('right', 'tap', 0)); await frames(1); } await page.waitForTimeout(350); await frames(6); };      // 点完第二下还要等一小会儿(CONFIRM_MS)看有没有捏合跟来
	// 板的正中在人眼前偏左右多少度(人朝 yaw 看)
	const offBoard = (yaw)=>ev((yaw)=>{ const h = window.__sim.head(), at = window.__horosaXRProbe.panelPoint('tab:time') || window.__horosaXRProbe.panelPoint('close'); if(!at){ return null; } const d = Math.atan2(at.x - h.x, -(at.z - h.z)) * 180 / Math.PI - yaw; return Math.abs((d % 360 + 540) % 360 - 180); }, yaw);
	const pads = async (on)=>{
		await ev((on)=>{
			const d = window.__xrdevice, h = window.__sim.head();
			d.primaryInputMode = on ? 'controller' : 'hand';
			if(on){ ['left', 'right'].forEach((s)=>{ const c = d.controllers[s], q = window.IWER.lookRotation({ x: 0, y: -0.8, z: -0.6 }); c.position.set(h.x + (s === 'right' ? 0.25 : -0.25), h.y - 0.45, h.z - 0.2); c.quaternion.set(q.x, q.y, q.z, q.w); }); }
		}, on);
		await frames(12);
	};
	const buttonB = async ()=>{ await ev(()=>window.__xrdevice.controllers.right.updateButtonValue('b-button', 1)); await frames(4); await ev(()=>window.__xrdevice.controllers.right.updateButtonValue('b-button', 0)); await frames(10); };

	// 一页一页翻:板面存图,每页至多一颗米色的主要按钮;小页有「返回」、没有页签
	const pages = async (name)=>{
		await openPanel();
		await panelTap('tab:home');
		const p0 = await panel(), tabs = p0.tabs || [], seen = [];
		must(tabs.length === 7 && tabs[0] === 'home' && tabs[1] === 'time' && tabs[5] === 'look' && tabs[6] === 'more', `页签:${tabs}`);
		must(!p0.buttons.some((b)=>b.id === 'exit'), '首页上有「退出沉浸」');
		must(p0.buttons.some((b)=>/^module:/.test(b.id)), '首页没有换模块');
		const one = async (id)=>{
			await panelTap(id);
			await page.waitForTimeout(400);
			const p = await panel(), first = p.buttons.filter((b)=>b.primary).map((b)=>b.id);
			must(first.length <= 1, `${id}:主要按钮有 ${first}`);
			must(p.buttons.length > 1, `${id}:空的`);
			seen.push(p.tab);
			await board(`${name}-${id.replace(/\W+/g, '-')}`);
			return p;
		};
		for(const t of tabs.filter((x)=>x !== 'look')){ await one(`tab:${t}`); }
		must(await has('exit'), '「更多」里没有「退出沉浸」');
		await panelTap('tab:look');
		for(const id of (await panel()).buttons.map((b)=>b.id).filter((x)=>LOOKS.test(x))){ await one(id); }
		for(const t of ['view', ...(tabs.includes('chart') ? [] : ['chart'])]){
			const p = await one(`tab:${t}`);
			must(p.back && p.title && !p.buttons.some((b)=>b.id === 'tab:home'), `${t}:小页该有「返回」与名字、没有页签:${JSON.stringify([p.back, p.title])}`);
			await panelTap(p.back);
		}
		await panelTap('tab:look');
		must(LOOKS.test(`tab:${(await panel()).tab}`), `「显示」没回到上回那一小页:${(await panel()).tab}`);
		return seen;
	};
	// 首页每颗真捏一回:不断会话、收拾干净、回得到首页
	const home = async ()=>{
		await panelTap('tab:home');
		const ids = (await panel()).buttons.filter((b)=>!b.off && !/^(tab:(?!view)|close$|module:|play:(3|4)$)/.test(b.id)).map((b)=>b.id), done = [];
		for(const id of ids){
			await panelTap('tab:home');
			if(!(await has(id))){ continue; }      // 前一颗换了它(播放 → 暂停、捧着 → 球心)
			await panelTap(id);
			await page.waitForTimeout(/^(profile|chart):/.test(id) ? 2500 : 900);
			must(await alive(), `点了 ${id},沉浸断了`);
			if(UNDO[id]){ await panelTap(UNDO[id]); await page.waitForTimeout(400); }
			done.push(id);
		}
		await panelTap('tab:home');
		must((await panel()).tab === 'home', '回不到首页');
		return done;
	};
	// 按住:亮的是它、事情没办;手丢了:灭掉、还是没办
	const held = async ()=>{
		await openPanel(); await panelTap('tab:home');
		await aim(await ev(()=>window.__horosaXRProbe.panelPoint('tab:time')));
		await ev(()=>window.__sim.pinch('right', 1)); await frames(4);
		const down = await panel();
		must(down.lit === 'tab:time' && down.tab === 'time', `捏下四帧以后:${JSON.stringify([down.lit, down.tab])}`);
		await ev(()=>{ window.__xrdevice.hands.right.connected = false; }); await frames(20);
		const lost = await panel();
		await ev(()=>{ window.__sim.pinch('right', 0); window.__xrdevice.hands.right.connected = true; }); await frames(20);
		must(!lost.lit && lost.tab === 'time' && (await panel()).tab === 'time', `手丢了以后:${JSON.stringify([lost.lit, lost.tab])}`);
		await panelTap('tab:home');
		must((await panel()).tab === 'home', '再捏一下没换过去');
		return { lit: down.lit };
	};
	// 人转开九十度:露出把手,点它把板叫到眼前;再转回来,点两下也叫得过来;在眼前时点两下 = 收起
	const find = async ()=>{
		await openPanel(); await panelTap('tab:time');
		must(!(await panel()).away, '刚打开就说不在眼前');
		await look(90, -10); await rest(); await page.waitForTimeout(1200);
		const hp = await ev(()=>window.__horosaXRProbe.handlePoint()), gone = await panel();
		must(gone.away && hp, `转开以后没露出把手:${JSON.stringify([gone.away, hp])}`);
		await ev((hp)=>{ const h = window.__sim.head(); window.__sim.look({ x: hp.x - h.x, y: hp.y - h.y, z: hp.z - h.z }); }, hp); await frames(8);
		await snap('menu-away-handle');
		await aim(hp); await press();
		const back = await panel(), off = await offBoard(90);
		must(back && !back.away && back.tab === 'time', `点了把手:${JSON.stringify(back && [back.away, back.tab])}`);
		must(off < 45, `板没挪到眼前:偏 ${off}°`);
		await look(90, -25); await frames(10); await snap('menu-back');
		await look(0, -10); await rest(); await page.waitForTimeout(1200);
		must((await panel()).away, '转回来以后没算走开');
		await twice();
		const again = await panel(), off2 = await offBoard(0);
		must(again && !again.away && off2 < 45, `点两下没叫过来:${JSON.stringify([again && again.away, off2])}`);
		await twice();
		await until((r)=>!r.panel, 3000, '板在眼前时点两下收起');
		await ev(()=>window.__sim.look(null)); await rest();
		return { handle: off, taps: off2 };
	};
	// 抬头六十度看天:板还算在眼前,B 键一下就收起;把手不露
	const up = async ()=>{
		await openPanel();
		await pads(true);
		try{
			await look(0, 60); await page.waitForTimeout(1200);
			const p = await panel();
			must(p && !p.away && !(await ev(()=>window.__horosaXRProbe.handlePoint())), `抬头看天被当成走开:${JSON.stringify(p && p.away)}`);
			await buttonB();
			must(!(await read()).panel, '按 B 没收起');
			await look(0, -10); await page.waitForTimeout(400); await buttonB();
			must((await read()).panel, '再按 B 没打开');
			await look(-60, -10); await page.waitForTimeout(1200); await buttonB();
			const off = await offBoard(-60);
			must((await read()).panel && off < 45, `转开以后按 B 没叫过来:${off}`);
			await buttonB();
			must(!(await read()).panel, '叫过来以后再按 B 没收起');
		}finally{ await pads(false); await ev(()=>window.__sim.look(null)); await rest(); }
		return {};
	};

	await keep();
	for(const [id, name] of MODULES){
		await enter(name);
		await check(`菜单 · ${name}:头一次打开在首页;七个页签与每一小页都出得来、板面排得下、主要按钮至多一颗`, async ()=>{
			await openPanel();
			must((await panel()).tab === 'home', `头一次打开在 ${(await panel()).tab}`);
			await snap(`menu-${id}`);
			return { pages: await pages(id) };
		});
		await check(`菜单 · ${name}:首页每颗按钮真捏一回,会话不断、都收得回来`, async ()=>({ pressed: await home() }));
		await check(`菜单 · ${name}:捏下就亮、当场就办;捏着手丢了,不多办一回`, held);
		await check(`菜单 · ${name}:转开九十度,点把手把板叫到眼前;转回来点两下也行;在眼前时点两下收起`, find);
		await check(`菜单 · ${name}:抬头看天不算走开,按 B 收起;转开六十度按 B 是叫过来`, up);
		if(id === 'planetarium'){
			await check('菜单:放着走、首页开着,五秒里至多重画十一回;数字还在走', async ()=>{
				await panelTap('tab:time'); await panelTap('play:600'); await panelTap('tab:home'); await rest(); await page.waitForTimeout(800);
				const a = await panel(); await page.waitForTimeout(5000); const b = await panel();
				await panelTap('play:0');
				must(b.draws - a.draws <= 11 && b.draws - a.draws >= 3, `五秒重画了 ${b.draws - a.draws} 回`);
				must(JSON.stringify(a.texts) !== JSON.stringify(b.texts), '首页的时刻没走');
				return { draws: b.draws - a.draws };
			});
			await check('菜单:每秒一天的时候停下再放,还是每秒一天', async ()=>{
				await panelTap('tab:time'); await panelTap('play:86400'); await page.waitForTimeout(400);
				await panelTap('play:0'); await panelTap('tab:home'); await panelTap('local:play'); await page.waitForTimeout(400);
				await panelTap('tab:time');
				const on = (await panel()).buttons.filter((b)=>/^play:\d/.test(b.id) && b.active).map((b)=>b.id);
				await panelTap('play:0'); await panelTap('now');
				must(on.join() === 'play:86400', `接着走的是 ${on}`);
				return { on };
			});
			await check('菜单:放大镜开着时、系统菜单盖过以后,转开了照样叫得回来', async ()=>{
				await panelTap('close'); await page.waitForTimeout(500);      // 刚捏完的一小会儿有意不认拇指划
				must((await ev(()=>window.__horosaXRProbe.flat().phase)) === 'off', '平面盘还开着');
				for(let i = 0; i < 2; i += 1){ await ev(()=>window.__sim.gesture('right', 'swipe-forward', 1)); await frames(2); await ev(()=>window.__sim.gesture('right', 'swipe-forward', 0)); await frames(2); }
				const lens = (await until((r)=>r.lens > 1.5, 3000, '放大镜打开')).lens;
				const one = await find();
				for(let i = 0; i < 6 && (await read()).lens > 1; i += 1){ await ev(()=>window.__sim.gesture('right', 'swipe-backward', 1)); await frames(2); await ev(()=>window.__sim.gesture('right', 'swipe-backward', 0)); await frames(6); }
				await ev(()=>window.__xrdevice.updateVisibilityState('visible-blurred')); await page.waitForTimeout(800);
				await ev(()=>window.__xrdevice.updateVisibilityState('visible')); await page.waitForTimeout(400);
				return { lens, magnified: one, covered: await find() };
			});
			await check('菜单:收起马上再开还在原来那一页;收起一分钟以后回首页', async ()=>{
				await panelTap('tab:find'); await panelTap('close'); await rest(); await openPanel();
				must((await panel()).tab === 'find', `马上再开在 ${(await panel()).tab}`);
				await panelTap('close'); await rest(); await page.waitForTimeout(63000); await openPanel();
				must((await panel()).tab === 'home', `一分钟以后在 ${(await panel()).tab}`);
				await panelTap('close'); await rest();
			});
		}
		await leave();
	}
	// 看见房间:同一套找法
	const kept = await ev(()=>[localStorage.getItem('horosa.quest.room.v1'), localStorage.getItem('horosa.quest.roomLook.v1')]);
	await ev(()=>{ localStorage.setItem('horosa.quest.room.v1', '1'); localStorage.setItem('horosa.quest.roomLook.v1', 'dim'); });
	try{
		await enter('天文馆');
		await check('菜单 · 看见房间:首页、转开了找回来、抬头按 B', async ()=>{
			await panelTap('room:dim'); await panelTap('tab:home'); await snap('menu-room');      // 页面开着时看法是记在手里的:照人的做法点一下
			const out = { find: await find(), up: await up() };
			await panelTap('room:off'); await panelTap('close'); await rest();
			return out;
		});
		await leave();
	}finally{ await ev((kept)=>{ ['horosa.quest.room.v1', 'horosa.quest.roomLook.v1'].forEach((key, i)=>{ if(kept[i] === null){ localStorage.removeItem(key); }else{ localStorage.setItem(key, kept[i]); } }); }, kept); }
};
