// 顶替桌面版的「空闲预热队列」(见 .umirc.quest.js):它在空闲时把紫微、六壬、奇门这些技法的引擎逐个载进来,
// 并替用户没点的选项先算一遍盘。头显版没有那些页面;引擎只有一条线程,替没人点的选项算盘就是挡住正经的计算。
const nothing = ()=>{};
export const registerIdleWarmTask = nothing;
export const registerDataWarmTask = nothing;
export const buildRegisteredDataWarmTasks = ()=>[];
export const __engineWarmOrder = ()=>[];
export const scheduleDataWarmGroup = nothing;
export const startIdleWarmQueue = nothing;
export const __resetIdleWarmQueue = nothing;
export const __idleWarmStats = ()=>({});
