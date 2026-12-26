// 桌面版组件的替身(stubs/)要用到的应用状态:桌面版从全站数据仓库取当前命盘,头显版的在 QuestApp 手里,由天文馆那一页交下来。
//   { module, profile, profiles, pick(命盘), manage() }:在哪一页、当前命盘、存过的命盘、换一盘、打开命盘面板
import { createContext } from 'react';

export const EMPTY_DESK = { module: '', profile: null, profiles: [], pick: ()=>{}, manage: ()=>{} };
export const QuestDesk = createContext(EMPTY_DESK);
