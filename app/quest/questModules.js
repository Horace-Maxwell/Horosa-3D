// 头显版的三个模块(顺序 = 顶栏顺序)。needsChart:要等主盘算出来才能画。
// label 是取值器:每次读都按当前界面语言给(切语言不用重载)。page:桌面版里这一页的名字(英文对照按它分区,见 uiEnglish.js)
import { L } from './questI18n';

export const MODULES = [
	{ key: 'planetarium', page: 'planetarium', get label(){ return L('天文馆', 'Planetarium'); }, icon: 'globe', needsChart: false },
	{ key: 'chart3d', page: 'astrochart3D', get label(){ return L('3D 星盘', '3D chart'); }, icon: 'threeD', needsChart: true },
	{ key: 'pdsphere', page: 'direction', get label(){ return L('主限法天球', 'Primary directions'); }, icon: 'sphere3d', needsChart: true },
];
