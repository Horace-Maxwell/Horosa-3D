// 看见房间:会话能透视才给三档;不能的话给「下次打开时」;启动脚本照这个选择要透视的会话,要不到照常开,
// 上次一要就出事的下次不再要。
import fs from 'fs';
import path from 'path';
import { DIM, ROOM_KEY, TRY_KEY, canSeeRoom, roomAct, roomItems, roomSteady, roomVeil, roomWanted } from '../xr/roomView';

const AR = { environmentBlendMode: 'alpha-blend' };
const VR = { environmentBlendMode: 'opaque' };
beforeEach(()=>localStorage.clear());

test('不能透视的会话:只给一颗「下次打开时看见房间」;点了记下来,再点取消;这一次的画面不变', ()=>{
	expect(canSeeRoom(VR)).toBe(false);
	expect(roomItems(VR).map((x)=>x.id)).toEqual(['room:ask']);
	roomAct('room:ask');
	expect(roomWanted()).toBe(true);
	expect(roomVeil(VR)).toBeNull();
	expect(roomVeil(AR)).toBe(DIM);          // 下次一进去就看得见,先压暗
	roomAct('room:ask');
	expect(roomWanted()).toBe(false);
});

test('能透视的会话:不看 / 压暗 / 全亮随时换', ()=>{
	expect(roomItems(AR).map((x)=>x.id)).toEqual(['room:off', 'room:dim', 'room:clear', 'room:ask']);
	roomAct('room:off');
	expect(roomVeil(AR)).toBeNull();
	roomAct('room:clear');
	expect(roomVeil(AR)).toBe(0);
	expect(roomItems(AR)[2].active).toBe(true);
});

describe('启动脚本', ()=>{
	const SRC = fs.readFileSync(path.resolve(process.cwd(), '../../../../site/xr-boot.js'), 'utf8');
	const at = SRC.indexOf('	var ROOM = ');
	const code = SRC.slice(at, SRC.indexOf('	function attempt(i){'));
	const make = (answer)=>{
		const asked = [];
		const ends = [];
		const ok = (m)=>Promise.resolve({ m, addEventListener: (t, f)=>ends.push(f) });
		const no = (name)=>Promise.reject(Object.assign(new Error(name), { name }));
		const nav = { xr: { requestSession: (m)=>{ asked.push(m); return answer(m, ok, no); } } };
		// eslint-disable-next-line no-new-func
		const boot = { leaving: false, yielding: false };
		const open = new Function('win', 'nav', 'boot', `${code}; return open;`)(window, nav, boot);
		return { open: ()=>open('immersive-vr'), asked, ends, boot };
	};
	const trying = ()=>localStorage.getItem(TRY_KEY);
	test('没选:照常;选了:要透视的;应用画稳了、或人自己退出,才擦掉「正在试」', async ()=>{
		const a = make((m, ok)=>ok(m));
		expect((await a.open()).m).toBe('immersive-vr');
		localStorage.setItem(ROOM_KEY, '1');
		expect((await a.open()).m).toBe('immersive-ar');
		expect(trying()).toBe('1');
		roomSteady();
		expect(trying()).toBe('0');
		await a.open();
		expect(trying()).toBe('1');
		a.boot.leaving = true;
		a.ends[a.ends.length - 1]();
		expect(trying()).toBe('0');
	});
	test('给了透视、一进去就没了:连着三回就不再要(开关在头显里,进不去就关不掉);中间画稳过一回就重新数', async ()=>{
		localStorage.setItem(ROOM_KEY, '1');
		const a = make((m, ok)=>ok(m));
		const once = async (steady = false)=>{
			const { m } = await a.open();
			if(steady){ roomSteady(); }
			a.ends[a.ends.length - 1]();
			a.ends[a.ends.length - 1]();      // 「会话结束」与「离开页面」都会报:只数一回
			return m;
		};
		expect([await once(), await once(), await once(true)]).toEqual(['immersive-ar', 'immersive-ar', 'immersive-ar']);
		expect(trying()).toBe('0');
		expect([await once(), await once(), await once()]).toEqual(['immersive-ar', 'immersive-ar', 'immersive-ar']);
		expect(localStorage.getItem(ROOM_KEY)).toBe('0');
		expect(await once()).toBe('immersive-vr');
	});
	test('画不下去才退的(broke)照样数,人自己退的不数;让给别的页面以后不再改它的记号', async ()=>{
		window.dispatchEvent(new Event('pagehide'));      // 前面几项没结束的会话:先都收掉
		localStorage.clear();
		localStorage.setItem(ROOM_KEY, '1');
		const a = make((m, ok)=>ok(m));
		a.boot.leaving = true;
		a.boot.broke = true;
		for(let i = 0; i < 3; i += 1){ expect((await a.open()).m).toBe('immersive-ar'); a.ends[a.ends.length - 1](); }   // eslint-disable-line no-await-in-loop
		expect(localStorage.getItem(ROOM_KEY)).toBe('0');
		localStorage.setItem(ROOM_KEY, '1');
		a.boot.broke = false;
		a.boot.yielding = true;
		await a.open();
		a.ends[a.ends.length - 1]();
		localStorage.setItem(TRY_KEY, '1');      // 新页面正在试
		window.dispatchEvent(new Event('pagehide'));
		expect(trying()).toBe('1');
	});
	test('不给透视(不支持、或说要先点一下):同一次里就退回沉浸的,这次打开不再要;下次照旧先问', async ()=>{
		for(const name of ['NotSupportedError', 'SecurityError']){   // eslint-disable-line no-restricted-syntax
			localStorage.setItem(ROOM_KEY, '1');
			const b = make((m, ok, no)=>(m === 'immersive-ar' ? no(name) : ok(m)));
			expect((await b.open()).m).toBe('immersive-vr');   // eslint-disable-line no-await-in-loop
			expect((await b.open()).m).toBe('immersive-vr');   // eslint-disable-line no-await-in-loop
			expect(b.asked).toEqual(['immersive-ar', 'immersive-vr', 'immersive-vr']);
			expect(trying()).toBe('0');
			expect(localStorage.getItem(ROOM_KEY)).toBe('1');
		}
	});
	test('上次要了就没下文(应用没了):这次不再要,并把选择关掉;别人占着会话的照原来的办法重试', async ()=>{
		localStorage.setItem(ROOM_KEY, '1');
		localStorage.setItem(TRY_KEY, '1');
		const a = make((m, ok)=>ok(m));
		expect((await a.open()).m).toBe('immersive-vr');
		expect(localStorage.getItem(ROOM_KEY)).toBe('0');
		localStorage.setItem(ROOM_KEY, '1');
		const b = make((m, ok, no)=>no('InvalidStateError'));
		await expect(b.open()).rejects.toThrow('InvalidStateError');
		expect(b.asked).toEqual(['immersive-ar']);
	});
});
