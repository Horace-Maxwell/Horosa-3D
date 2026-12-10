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
		nav.serviceWorker.register = jest.fn(()=>Promise.reject(new Error('insecure')));
		await expect(registerQuestPwa({ nav, dev: false })).resolves.toBe(null);
		expect(getPwaState().error).toBe('insecure');
	});
});
