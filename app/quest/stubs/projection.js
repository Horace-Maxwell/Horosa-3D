// 顶替「天空 ⇄ 平面盘」的投影动画:桌面版化成的是占星盘 / 七政四余 / 印度盘三张平面盘,头显版没有那几页 ——
// 换成头显版两个要命盘的模块,把此刻这片天直接起成一盘。没有动画可做,换页的事当场就办。
import { MODULES } from '../questModules';

// key = 头显版模块键(QuestApp 听着 horosa:navigate);label 是取值器,跟着界面语言
export const FLAT_CHARTS = MODULES.filter((m)=>m.needsChart);
export function flattenSky({ go }){ go(); }
export function offerSky(){ return ()=>{}; }
export function riseToSky(key, go){ go(); }
