// 掌心朝着脸 = 系统菜单的手势(VRC.Quest.Input.8):应用不点星、不按按钮、不转、不缩放;放下来照常。
// 最后走一遍「清除我的资料」:清完跟着退出,存着的只剩界面语言。中英文都能跑
export default async (k)=>{
	const { page, check, must, snap, ev, frames, read, enter, leave, rest, selectStar, panelTap, panel } = k;
	// 右手竖到眼前、掌心转向脸(只改手掌那几处关节,手整个照样由 place 挪)
	await ev(()=>{
		const raw = window.XRFrame.prototype.getJointPose, NAMES = ['index-finger-phalanx-proximal', 'middle-finger-phalanx-proximal', 'pinky-finger-phalanx-proximal'];
		window.__palm = 0;      // 1 = 掌心朝着脸,-1 = 手背朝着脸,0 = 照原样
		window.XRFrame.prototype.getJointPose = function(joint, base){
			const pose = raw.call(this, joint, base), on = window.__palm, n = NAMES.indexOf(joint.jointName);
			if(!on || n < 0 || !pose){ return pose; }
			const src = [...window.__xrdevice.activeSession.inputSources].find((x)=>x.hand && x.handedness === 'right');
			if(!src || src.hand.get(joint.jointName) !== joint){ return pose; }
			const w = raw.call(this, src.hand.get('wrist'), base).transform.position, h = window.__sim.head(), l = Math.hypot(h.x - w.x, h.z - w.z) || 1, e = { x: (h.x - w.x) / l * on, z: (h.z - w.z) / l * on }, s = (1 - n) * 0.03;
			return { transform: new window.XRRigidTransform({ x: w.x + e.z * s, y: w.y + 0.09, z: w.z - e.x * s }, pose.transform.orientation), radius: 0.008 };
		};
	});
	const palm = async (on)=>{ await ev((on)=>{ window.__palm = on; }, on); await frames(6); };
	const pinch = async (hold = 30)=>{ await ev(()=>window.__sim.pinch('right', 1)); await frames(hold); await ev(()=>window.__sim.pinch('right', 0)); await frames(12); await page.waitForTimeout(500); };
	const yaw = async ()=>{ const { q } = await read(); return 2 * Math.atan2(q.y, q.w) * 180 / Math.PI; };

	await enter('天文馆');
	await check('掌心朝着脸:捏住、快快一捏、拇指划都不算数,天不动、卡片不开;翻过去照常点得着', async ()=>{
		const { star } = await selectStar(); await ev(()=>window.__horosaXRProbe.closeCard()); await frames(6);
		const at = await ev((key)=>window.__horosaXRProbe.posOf(key), star.key), aim = ()=>ev(([d, at])=>window.__sim.place('right', d, { at }), [star.dir, at]);
		await aim(); await palm(1); const y = await yaw();
		await pinch(60); await pinch(3);
		await ev(async ()=>{ window.__sim.gesture('right', 'swipe-left', 1); await window.__sim.frames(3); window.__sim.gesture('right', 'swipe-left', 0); }); await page.waitForTimeout(1300);
		const r = await read(); must(!r.selected && !r.held && !r.panel, `还是接了:${JSON.stringify([r.selected, r.held, r.panel])}`); must(Math.abs((await yaw()) - y) < 0.1, '天转了'); must(r.lens === 1, '放大镜动了');
		await palm(-1); await aim(); await frames(6); await pinch(20); must((await read()).selected === star.key, '手背朝着脸时点不着星了');
		await palm(0); await ev(()=>window.__horosaXRProbe.closeCard()); await rest(); return { star: star.key };
	});
	await check('掌心朝着脸:指着菜单上的按钮捏,不按;放下来再捏就按得着', async ()=>{
		await k.openPanel(); await panelTap('tab:home'); await frames(10);
		const at = await ev(()=>window.__horosaXRProbe.panelPoint('tab:more')), aim = ()=>ev((at)=>window.__sim.place('right', { x: 0, y: 0, z: -1 }, { at }), at);
		await aim(); await palm(1); await pinch(30); must((await panel()).tab === 'home', `按到了 ${(await panel()).tab}`);
		await palm(0); await aim(); await frames(6); await pinch(6); must((await panel()).tab === 'more', '放下来也按不着'); await panelTap('close'); await rest();
	});
	await check('「关于」里清除我的资料:第一下只问;再点一下清掉并退出,语言还在;再打开是全新的,照常能用', async ()=>{
		const MARKS = { 'horosa.quest.profiles.v1': '[]', 'horosa.sim.mark': '1', chart3dOpt: 'mark', 'horosa.quest.home.v1': '"mark"' }, left = ()=>ev((m)=>Object.keys(m).filter((x)=>localStorage.getItem(x) === m[x]), MARKS), lang = ()=>ev(()=>localStorage.getItem('horosa.quest.lang.v1'));
		await ev((m)=>Object.entries(m).forEach(([a, b])=>localStorage.setItem(a, b)), MARKS); const was = await lang();
		// 算过的盘在另一个库里(桌面版 utils/idbCacheStore.js):放一条记号进去,也要没了
		const base = (put)=>ev((put)=>new Promise((ok, no)=>{ const q = indexedDB.open('horosa-cache-v1', 1); q.onerror = no; q.onupgradeneeded = ()=>q.result.createObjectStore('kv', { keyPath: 'key' }).createIndex('ts', 'ts'); q.onsuccess = ()=>{ const db = q.result, s = db.transaction('kv', put ? 'readwrite' : 'readonly').objectStore('kv'), r = put ? s.put({ key: 'sim.mark', v: 'mark', ts: 1, bytes: 4 }) : s.get('sim.mark'); r.onerror = no; r.onsuccess = ()=>{ db.close(); ok(put ? true : !!r.result); }; }; }), put);
		await base(true); must(await base(false), '记号没放进去');
		await k.openPanel(); await panelTap('tab:more'); await panelTap('about:open'); await snap('erase-1'); await panelTap('about:erase'); await frames(6); await snap('erase-2');
		must((await left()).length === 4 && await ev(()=>!!window.__xrdevice.activeSession), '一下就清了'); await page.waitForTimeout(700);
		await panelTap('about:wipe').catch(()=>{}); await page.waitForFunction(()=>!window.__xrdevice.activeSession, null, { timeout: 15000 }).catch(()=>{});
		await page.waitForTimeout(1500); await page.waitForSelector('.quest-bar', { timeout: 60000 }); const still = await left(); must(!still.length, `还留着 ${still}`); must(!(await base(false)), '算过的盘那个库没清'); must((await lang()) === was, '语言也丢了'); return { lang: was };
	});
	void leave;
};
