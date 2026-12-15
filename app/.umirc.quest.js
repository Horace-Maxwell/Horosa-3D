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
		// 桌面版启动流程起盘失败时弹的「本地服务未就绪」(重启后端、诊断):头显版没有本地服务,失败由自己的提示条说明
		config.plugin('quest-no-service-dialog').use(webpack.NormalModuleReplacementPlugin, [/ChartServiceErrorModal$/, path.join(__dirname, 'src/quest/noServiceDialog.js')]);
		config.entry('umi').prepend(path.join(__dirname, 'src/quest/questBoot.js'));
	},
};
