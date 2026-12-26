// 离线缓存页面一侧:首装报「可离线」、已有版本时新版本只提示不强切、点更新才发 SKIP_WAITING。
function fakeWorker(){
	const ls = {};
	return {
		state: 'installing',
		posted: [],
		addEventListener(t, fn){ (ls[t] = ls[t] || []).push(fn); },
		postMessage(m){ this.posted.push(m); },
		go(state){ this.state = state; (ls.statechange || []).forEach((fn)=>fn()); },
	};
}
function fakeNav({ controller }){
	const ls = {};
	const reg = { installing: fakeWorker(), waiting: null, active: null, addEventListener(t, fn){ (ls[`reg:${t}`] = ls[`reg:${t}`] || []).push(fn); } };
	return {
		reg,
		fire: (t, e)=>(ls[t] || []).forEach((fn)=>fn(e)),
		serviceWorker: {
			controller,
			addEventListener(t, fn){ (ls[t] = ls[t] || []).push(fn); },
			register: jest.fn(()=>Promise.resolve(reg)),
		},
	};
}

describe('questPwa', ()=>{
	beforeEach(()=>jest.resetModules());

	test('开发服务器下不注册', async ()=>{
		const { registerQuestPwa } = require('../questPwa');
		const nav = fakeNav({ controller: null });
		await registerQuestPwa({ nav, dev: true });
		expect(nav.serviceWorker.register).not.toHaveBeenCalled();
	});

	test('首次安装:装好即报「可离线」,不提示更新', async ()=>{
		const { registerQuestPwa, getPwaState } = require('../questPwa');
		const nav = fakeNav({ controller: null });
		await registerQuestPwa({ nav, dev: false });
		nav.reg.installing.go('installed');
		expect(getPwaState().offlineReady).toBe(true);
		expect(getPwaState().updateReady).toBe(false);
	});

	test('已有版本:新版本装好只提示;点更新才让它接管', async ()=>{
		const { registerQuestPwa, getPwaState, applyPwaUpdate } = require('../questPwa');
		const nav = fakeNav({ controller: {} });
		await registerQuestPwa({ nav, dev: false });
		const w = nav.reg.installing;
		w.go('installed');
		expect(getPwaState().updateReady).toBe(true);
		expect(w.posted).toEqual([]);
		expect(applyPwaUpdate()).toBe(true);
		expect(w.posted).toEqual([{ type: 'SKIP_WAITING' }]);
	});

	test('注册失败留痕不抛', async ()=>{
		const { registerQuestPwa, getPwaState } = require('../questPwa');
		const nav = fakeNav({ controller: null });
		nav.serviceWorker.register = jest.fn(()=>Promise.reject(Object.assign(new Error('insecure'), { name: 'SecurityError' })));
		await expect(registerQuestPwa({ nav, dev: false })).resolves.toBe(null);
		expect(getPwaState().error).toBe('insecure');
	});
});

// —— 离线缓存没装成时重来 ——
describe('装离线缓存时断了网', ()=>{
	beforeEach(()=>{ jest.resetModules(); jest.useFakeTimers(); });
	afterEach(()=>jest.useRealTimers());
	const wait = async (ms)=>{ jest.advanceTimersByTime(ms); for(let i = 0; i < 8; i += 1){ await Promise.resolve(); } };   // eslint-disable-line no-await-in-loop
	// 每回登记都给一份新的(没装成的那份,浏览器连同登记一起丢掉)
	const setup = async ({ controller = null } = {})=>{
		const pwa = require('../questPwa');
		const nav = fakeNav({ controller });
		const regs = [];
		nav.serviceWorker.register = jest.fn(()=>{ const { reg } = fakeNav({ controller }); regs.push(reg); return Promise.resolve(reg); });
		await pwa.registerQuestPwa({ nav, dev: false });
		const last = ()=>regs[regs.length - 1].installing;
		// 离线缓存那边说了缘由、浏览器把这一回作废
		const fail = (why)=>{ if(why){ nav.fire('message', { data: { type: 'NOT_INSTALLED', why } }); } last().go('redundant'); };
		return { ...pwa, nav, regs, last, fail, times: ()=>nav.serviceWorker.register.mock.calls.length };
	};

	test('这一次打开里就重来,越等越久、不放弃;装成了才说能断网用', async ()=>{
		const t = await setup();
		for(let i = 0; i < 9; i += 1){
			t.fail(i % 3 ? null : 'net');                         // 浏览器自己掐断的没有缘由,一样重来
			if(i % 3 === 1){ t.nav.fire('message', { data: { type: 'NOT_INSTALLED', why: 'net' } }); }      // 缘由晚到一步:还是等那么久
			expect(t.getPwaState()).toMatchObject({ offlineReady: false, updateReady: false, error: 'net' });
			const ms = t.INSTALL_RETRY_MS[Math.min(i, t.INSTALL_RETRY_MS.length - 1)];
			await wait(ms - 1);                                   // eslint-disable-line no-await-in-loop
			expect(t.times()).toBe(i + 1);
			await wait(1);                                        // eslint-disable-line no-await-in-loop
			expect(t.times()).toBe(i + 2);
		}
		t.last().go('installed');
		expect(t.getPwaState()).toMatchObject({ offlineReady: true, updateReady: false, error: null });
		t.last().go('activated');
		await wait(3600000);
		expect(t.times()).toBe(10);
		expect(t.INSTALL_RETRY_MS[0]).toBeGreaterThanOrEqual(5000);
	});
	test('存满了:不再试;缘由比作废晚到一步也一样', async ()=>{
		const t = await setup();
		t.fail('full');
		await wait(3600000);
		expect(t.times()).toBe(1);
		expect(t.getPwaState()).toMatchObject({ offlineReady: false, error: 'full' });
		jest.resetModules();
		const u = await setup();
		u.fail();
		u.nav.fire('message', { data: { type: 'NOT_INSTALLED', why: 'full' } });
		await wait(3600000);
		expect(u.times()).toBe(1);
	});
	test('站点正在换新版、文件对不上:隔得久、只试几回', async ()=>{
		const t = await setup();
		for(let i = 0; i < 12; i += 1){
			if(t.last().state === 'installing'){ t.fail('gone'); }
			await wait(599999);                                   // eslint-disable-line no-await-in-loop
			if(!i){ expect(t.times()).toBe(1); }
		}
		expect(t.times()).toBe(1 + t.INSTALL_GONE_MS.length);
	});
	test('「关于」里写的跟得上:还在试 = 连着网多开一会儿;不再试了 = 这次没下成;又装上了就改回来', async ()=>{
		for(const lang of ['zh', 'en']){
			jest.resetModules();
			const t = await setup(), say = (zh, en)=>expect(t.offlineText()).toContain(lang === 'zh' ? zh : en);      // eslint-disable-line no-await-in-loop
			require('../questI18n').setLang(lang);      // eslint-disable-line global-require
			for(let i = 0; i <= t.INSTALL_GONE_MS.length; i += 1){
				say('还没下完', 'still downloading');
				t.fail('gone');
				if(i < t.INSTALL_GONE_MS.length){ say('还没下完', 'still downloading'); await wait(t.INSTALL_GONE_MS[i]); }      // eslint-disable-line no-await-in-loop
			}
			say('这次没下成', 'Reopen the app later'); expect(t.offlineText()).not.toMatch(/多开一会儿|Stay online/);
			await wait(3600000);                                  // eslint-disable-line no-await-in-loop
			expect(t.times()).toBe(1 + t.INSTALL_GONE_MS.length);
			t.last().go('installed');
			say('断网也能打开', 'opens without a network'); expect(t.getPwaState().stopped).toBe(null);
			jest.resetModules();
			const u = await setup();                              // eslint-disable-line no-await-in-loop
			require('../questI18n').setLang(lang);      // eslint-disable-line global-require
			u.fail('full'); expect(u.offlineText()).toContain(lang === 'zh' ? '存储满了' : 'storage is full');
			jest.resetModules();
			const pwa = require('../questPwa'), nav = fakeNav({ controller: null });      // eslint-disable-line global-require
			require('../questI18n').setLang(lang);      // eslint-disable-line global-require
			nav.serviceWorker.register = jest.fn(()=>Promise.reject(Object.assign(new Error('insecure'), { name: 'SecurityError' })));
			await pwa.registerQuestPwa({ nav, dev: false });      // eslint-disable-line no-await-in-loop
			expect(pwa.offlineText()).toContain(lang === 'zh' ? '要连着网用' : 'Keep a network connection');
		}
	});
	test('断网不算停下:一直说还在下', async ()=>{
		const t = await setup();
		require('../questI18n').setLang('zh');      // eslint-disable-line global-require
		for(let i = 0; i < 9; i += 1){ t.fail('net'); expect(t.offlineText()).toContain('还没下完'); expect(t.getPwaState().stopped).toBe(null); await wait(120000); }      // eslint-disable-line no-await-in-loop
	});
	test('登记时就没连上:过一会儿再登记', async ()=>{
		const pwa = require('../questPwa');
		const nav = fakeNav({ controller: null });
		const { reg } = nav;
		let net = false;
		nav.serviceWorker.register = jest.fn(()=>(net ? Promise.resolve(reg) : Promise.reject(new TypeError('unknown error when fetching the script'))));
		await pwa.registerQuestPwa({ nav, dev: false });
		await wait(pwa.INSTALL_RETRY_MS[0]);
		expect(nav.serviceWorker.register).toHaveBeenCalledTimes(2);
		net = true;
		await wait(pwa.INSTALL_RETRY_MS[1]);
		reg.installing.go('installed');
		expect(pwa.getPwaState()).toMatchObject({ offlineReady: true, error: null });
		await wait(3600000);
		expect(nav.serviceWorker.register).toHaveBeenCalledTimes(3);
	});
	test('更新时断了网:在用的一版照旧,叫它再查一回新的;装好了照样只提示', async ()=>{
		const pwa = require('../questPwa');
		const nav = fakeNav({ controller: {} });
		const { reg } = nav;
		reg.active = {};
		reg.update = jest.fn(()=>{ reg.installing = fakeWorker(); return Promise.resolve(reg); });
		await pwa.registerQuestPwa({ nav, dev: false });
		expect(pwa.getPwaState()).toMatchObject({ offlineReady: true, updateReady: false });
		reg.installing.go('redundant');
		expect(pwa.getPwaState()).toMatchObject({ offlineReady: true, updateReady: false });
		await wait(pwa.INSTALL_RETRY_MS[0]);
		expect([reg.update.mock.calls.length, nav.serviceWorker.register.mock.calls.length]).toEqual([1, 1]);
		reg.installing.go('installed');
		expect(pwa.getPwaState()).toMatchObject({ offlineReady: true, updateReady: true, error: null });
		reg.installing.go('redundant');                 // 装好以后又被更新的一版顶掉:不是没装成
		await wait(3600000);
		expect(reg.update).toHaveBeenCalledTimes(1);
	});
	test('计算引擎重起、应用又来登记一回:还是同一份在管', async ()=>{
		const t = await setup();
		await t.registerQuestPwa({ nav: t.nav, dev: false });
		expect(t.times()).toBe(1);
		t.fail('net');
		await wait(t.INSTALL_RETRY_MS[0]);
		expect(t.times()).toBe(2);
	});
});

// —— 在后台补齐用到才取的素材 ——
describe('keepFilling', ()=>{
	const realChannel = global.MessageChannel;
	beforeEach(()=>{ jest.resetModules(); jest.useFakeTimers(); global.MessageChannel = realChannel || function C(){}; });
	afterEach(()=>{ jest.useRealTimers(); global.MessageChannel = realChannel; });
	const flush = async ()=>{ for(let i = 0; i < 6; i += 1){ await Promise.resolve(); } };
	// 站在天球里、画面正摆在眼前
	const inSky = ()=>({ state: 'live', session: { visibilityState: 'visible' } });
	const setup = (answers, delay = 0)=>{
		const pwa = require('../questPwa');
		const posted = [];
		const next = Array.isArray(answers) ? ()=>answers.shift() : answers;
		const ask = jest.fn(()=>(delay ? new Promise((r)=>setTimeout(()=>r(next()), delay)) : Promise.resolve(next())));
		const nav = { serviceWorker: { controller: { postMessage: (m)=>posted.push(m) } } };
		const win = { HorosaXrBoot: inSky(), performance: { getEntriesByType: ()=>[{ name: 'https://x.test/planetarium/sky/figures/ori.webp' }, { name: 'https://x.test/umi.js' }] } };
		return { ...pwa, stop: pwa.keepFilling({ nav, win, ask }), nav, win, ask, posted };
	};
	const wait = async (ms)=>{ jest.advanceTimersByTime(ms); await flush(); };

	test('在头显里看着天空时也一件接一件,补齐就停;先请离线缓存留下这一页自己下过的;同时只有一份在补', async ()=>{
		const t = setup([{ left: 1 }, { left: 0 }]);
		expect(t.posted).toEqual([{ type: 'SEEN', urls: ['https://x.test/planetarium/sky/figures/ori.webp'] }]);
		expect(t.keepFilling({ nav: t.nav, win: t.win, ask: t.ask })).toBeNull();
		await wait(t.FILL_START_MS - 1);
		expect(t.ask).not.toHaveBeenCalled();
		await wait(1);
		expect(t.ask).toHaveBeenCalledTimes(1);
		await wait(t.FILL_GAP_MS);
		expect(t.ask).toHaveBeenCalledTimes(2);
		await wait(600000);
		expect(t.ask).toHaveBeenCalledTimes(2);
	});
	test('头一次打开看十分钟:六百四十四件补得齐,中间换几回模块、断一回网也一样', async ()=>{
		let left = 644;
		let asked = 0;
		const t = setup(()=>{
			asked += 1;
			if(asked % 80 < 4){ return { left, busy: true }; }        // 页面自己在载入
			if(asked > 300 && asked < 305){ return { left, failed: 'net' }; }
			left -= 1;
			return { left };
		}, 200);
		let sec = 0;
		while(left && sec < 3600){ await wait(100); sec += 0.1; }   // eslint-disable-line no-await-in-loop
		expect(sec).toBeGreaterThan(240);           // 不抢网
		expect(sec).toBeLessThan(560);
		t.stop();
	});
	test('页面自己在载入:歇一会儿再问,不算取不到', async ()=>{
		const t = setup([{ left: 9, busy: true }, { left: 8 }, { left: 0 }]);
		await wait(t.FILL_START_MS);
		await wait(t.FILL_GAP_MS);
		expect(t.ask).toHaveBeenCalledTimes(1);
		await wait(t.FILL_BUSY_MS);
		expect(t.ask).toHaveBeenCalledTimes(2);
		t.stop();
	});
	test('断网、离线缓存没回音:越等越久,不放弃;连上了照原来的快慢接着补', async ()=>{
		const t = setup([{ left: 9, failed: 'net' }, null, ...Array(6).fill({ left: 9, failed: 'net' }), { left: 8 }, { left: 0 }]);
		await wait(t.FILL_START_MS);
		for(let i = 0; i < 8; i += 1){
			expect(t.ask).toHaveBeenCalledTimes(i + 1);
			const ms = t.FILL_RETRY_MS[Math.min(i, t.FILL_RETRY_MS.length - 1)];
			await wait(ms - 1);                                   // eslint-disable-line no-await-in-loop
			expect(t.ask).toHaveBeenCalledTimes(i + 1);
			await wait(1);                                        // eslint-disable-line no-await-in-loop
		}
		expect(t.ask).toHaveBeenCalledTimes(9);
		await wait(t.FILL_GAP_MS);
		expect(t.ask).toHaveBeenCalledTimes(10);
	});
	test('存满了当场停;站点换了新版、连着几件都没有了也停', async ()=>{
		const t = setup([{ left: 9 }, { left: 9, full: true }, { left: 9 }]);
		await wait(t.FILL_START_MS);
		await wait(t.FILL_GAP_MS);
		await wait(600000);
		expect(t.ask).toHaveBeenCalledTimes(2);
		jest.resetModules();
		const u = setup([...Array(3).fill({ left: 9, failed: 'gone' }), { left: 8 }, ...Array(9).fill({ left: 7, failed: 'gone' })]);
		await wait(u.FILL_START_MS);
		for(let i = 0; i < 20; i += 1){ await wait(u.FILL_GAP_MS); }   // eslint-disable-line no-await-in-loop
		expect(u.ask).toHaveBeenCalledTimes(8);
	});
	test('没有离线缓存接手、开着省流量:不补', ()=>{
		const { keepFilling } = require('../questPwa');
		expect(keepFilling({ nav: { serviceWorker: { controller: null } }, win: {} })).toBeNull();
		expect(keepFilling({ nav: { serviceWorker: { controller: {} }, connection: { saveData: true } }, win: {} })).toBeNull();
		expect(keepFilling({ nav: {}, win: {} })).toBeNull();
	});
});
