// 头显版的三个模块(顺序 = 顶栏顺序)。needsChart:要等主盘算出来才能画。
export const MODULES = [
	{ key: 'planetarium', label: '天文馆', icon: 'globe', needsChart: false },
	{ key: 'chart3d', label: '3D 星盘', icon: 'threeD', needsChart: true },
	{ key: 'pdsphere', label: '主限法天球', icon: 'sphere3d', needsChart: true },
];
