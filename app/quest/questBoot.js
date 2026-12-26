// 头显版启动最早一步(由 .umirc.quest.js 排在 umi 入口最前,先于 dva 模型启动):
// 把计算接口接到本机引擎并打开严格模式 —— 从第一个请求起就不联网。
// 桌面版模型启动时会问两件只有服务器才有的事,这里给出头显版的答案:
//   /user/check   头显版没有账号体系 → 访客(空结果,模型按「未登录」走)
//   /common/time  服务器时间 → 本机时间
//   /ziwei/rules  紫微规则表预取(头显版没有紫微页)→ 空结果,预取方本就只缓存有效载荷
// 另:桌面版从 localhost 打开时会对本机后端做身份握手;头显版没有本机后端,关掉这项自检(桌面版同一个开关键)。
import { registerLocalComputeRoute } from '../utils/localCompute';
import { safeLocalStorageGet, safeLocalStorageSet } from '../utils/safeStorage';
import { getEngine } from './engine/engineClient';
import { installQuestRoutes } from './engine/routes';
import { installUiLang } from './questCanvasLang';
import { watchErase } from './eraseAll';

export const QUEST_ENGINE_BASE = './engine/';

registerLocalComputeRoute('/user/check', ()=>null);
registerLocalComputeRoute('/common/time', ()=>Date.now());
registerLocalComputeRoute('/ziwei/rules', ()=>null);
safeLocalStorageSet('horosaBackendIdentityOff', '1');   // 存不了也只是多一次本机握手失败,不影响使用
installQuestRoutes(getEngine({ baseUrl: QUEST_ENGINE_BASE }), { holdCharts: true });

// 界面语言(没选过的跟着头显走):先于页面画出来,桌面版页面里的字一开始就是当前语言
installUiLang();

watchErase();      // 别的页面清了资料:这一页别再写回去

// 主限法天球首次打开就站在球心(桌面版默认是外视整球的「天球仪」档)。只在头显上从没选过视角时种下;
// 之后用户在天球里切换的视角照常被记住。头显版的本机存储与桌面版互不相干
if(safeLocalStorageGet('horosa.pdsphere.viewMode') === null){   // 存储不可用时读出 null、写不进:按桌面版默认档
	safeLocalStorageSet('horosa.pdsphere.viewMode', 'center');
}
