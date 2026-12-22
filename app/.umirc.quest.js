// 头显版构建配置:UMI_ENV=quest 时由 umi 与 .umirc.js 深合并(数组拼接、函数替换)。
// 只改「产物去哪 / 入口是谁 / 入口前先跑什么」,分包 / 主题 / antd 等全沿用桌面版同一份配置。
// 本文件在头显版仓库里(app/.umirc.quest.js),构建时由 scripts/horosa_src.sh 叠进主仓源码树;
// 构建入口:scripts/build_quest.sh(须同时带 BUILD_FOR_FILE=1,走相对路径 + hash 路由)。
import path from 'path';
import base from './.umirc';

export default {
	// 产物落到头显版仓库自己的 build/app(由构建脚本经 HOROSA_QUEST_APP_OUT 传入)。
	// 给相对路径:umi 3 用 path.join(cwd, outputPath) 拼,绝对路径会被拼成源码树里的 Users/… 子目录(产物白白落错地方)
	outputPath: process.env.HOROSA_QUEST_APP_OUT ? path.relative(__dirname, process.env.HOROSA_QUEST_APP_OUT) : 'dist-quest',
	title: '星阙 3D',
	routes: [
		{ path: '/', component: '@/quest/QuestApp' },
	],
	// 函数在合并时是整个替换:先照跑桌面版的分包配置,再把头显版启动模块排到入口最前
	chainWebpack(config, opts) {
		const { webpack } = opts;
		if (typeof base.chainWebpack === 'function') {
			base.chainWebpack(config, opts);
		}
		// 桌面版里头显用不到、却会被启动流程带进来的几件换成空替身(各自的缘由写在替身文件里)。
		// 不只是少几兆:它们背后牵着紫微 / 六壬 / 奇门等十几个页面和 PDF 导出,打进站点就要随离线缓存下载
		[
			[/ChartServiceErrorModal$/, 'noServiceDialog'],
			[/utils\/aiCaseShapeMigration$/, 'aiCaseShapeMigration'],
			[/\/idleWarmQueue$/, 'idleWarmQueue'],
			[/\/rsahelper$/, 'rsahelper'],
			[/^node-forge$/, 'nodeForge'],
			[/\/backendIdentity$/, 'backendIdentity'],
			[/scriptConvert\/(hantConverter|enConverter|jaConverter|en\/help\.json|ja\/help\.json)$/, 'uiConverter'],
		].forEach(([request, stub])=>{
			config.plugin(`quest-stub-${stub}`).use(webpack.NormalModuleReplacementPlugin, [request, path.join(__dirname, `src/quest/stubs/${stub}.js`)]);
		});
		// 看分包里装了什么、谁带进来的:HOROSA_QUEST_STATS=<输出 json> 时写一份(平时不写)
		if (process.env.HOROSA_QUEST_STATS) {
			config.plugin('quest-stats').use(class {
				apply(compiler) {
					compiler.hooks.done.tap('quest-stats', (stats)=>{
						const all = stats.toJson({ all: false, chunks: true, chunkModules: true, chunkOrigins: true, modules: true, reasons: true, nestedModules: false, maxModules: Infinity, ids: true, assets: true });
						require('fs').writeFileSync(process.env.HOROSA_QUEST_STATS, JSON.stringify(all));
					});
				}
			});
		}
		config.entry('umi').prepend(path.join(__dirname, 'src/quest/questBoot.js'));
	},
};
