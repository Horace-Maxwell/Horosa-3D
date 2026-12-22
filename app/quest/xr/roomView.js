// 看见自己的房间(混合现实):天上的星、太阳系模型、星盘浮在真房间里。
// 头显要在开会话的那一刻就说好要不要透视,开了之后加不了;而装好的应用里会话一结束整个应用就关了 —— 所以这是一个「下次打开时生效」的
// 选择(启动脚本 site/xr-boot.js 照它去要透视的会话;要不到就照常开,不会打不开)。开成透视的会话之后,看不看房间随时能换:
//   off —— 照旧整片天空;dim —— 房间压暗,看得清星;clear —— 房间全亮。
import { L } from '../questI18n';
import '../questStorageKeys';

export const ROOM_KEY = 'horosa.quest.room.v1';           // '1' = 下次打开要透视的会话(启动脚本也读它)
export const LOOK_KEY = 'horosa.quest.roomLook.v1';
export const DIM = 0.62;                                  // 压暗时盖住房间多少
const read = (k)=>{ try{ return localStorage.getItem(k); }catch(e){ return null; } };
const write = (k, v)=>{ try{ localStorage.setItem(k, v); }catch(e){ /* 存不了就只管这一次 */ } };

// 应用自己画了好几秒都没事:启动脚本记的那一笔「正在试」擦掉(见 site/xr-boot.js)
export const TRY_KEY = 'horosa.quest.roomTry.v1';
export const STEADY_FRAMES = 360;
export function roomSteady(){ if(read(TRY_KEY) === '1'){ write(TRY_KEY, '0'); } }

export const canSeeRoom = (session)=>!!session && session.environmentBlendMode === 'alpha-blend';
let now = null;
export const roomLook = ()=>{
	if(now === null){ const v = read(LOOK_KEY); now = v === 'dim' || v === 'clear' ? v : 'off'; }
	return now;
};
export const roomWanted = ()=>read(ROOM_KEY) === '1';
// 这一刻房间露出多少:null = 不露(整片天空 / 黑底照旧),数 = 盖上一层多浓的黑
export function roomVeil(session){
	if(!canSeeRoom(session) || roomLook() === 'off'){ return null; }
	return roomLook() === 'dim' ? DIM : 0;
}
// 面板「更多」页那一行
export function roomItems(session){
	if(canSeeRoom(session)){
		return [
			{ id: 'room:off', label: L('不看', 'Hidden'), active: roomLook() === 'off' },
			{ id: 'room:dim', label: L('压暗', 'Dimmed'), active: roomLook() === 'dim' },
			{ id: 'room:clear', label: L('全亮', 'Clear'), active: roomLook() === 'clear' },
			{ id: 'room:ask', label: roomWanted() ? L('下次打开不用', 'Off next time') : L('下次打开也用', 'Keep next time') },
		];
	}
	return [{ id: 'room:ask', label: roomWanted() ? L('已选,下次打开生效', 'On at next launch') : L('下次打开时看见房间', 'Show room next time'), active: roomWanted() }];
}
export function roomAct(id){
	const v = id.slice(5);
	if(v === 'ask'){
		const on = !roomWanted();
		write(ROOM_KEY, on ? '1' : '0');
		if(on && roomLook() === 'off'){ now = 'dim'; write(LOOK_KEY, now); }      // 特地开了:下次一进去就看得见
		return on;
	}
	now = v === 'dim' || v === 'clear' ? v : 'off';
	write(LOOK_KEY, now);
	return now !== 'off';
}
