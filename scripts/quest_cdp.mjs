// 头显调试通道小工具(经 adb forward 的远程调试端口;须用户已在头显上允许 USB 调试):
//   node quest_cdp.mjs eval <url 片段> '<js 表达式>'      在已打开的页面里求值,打印 JSON
//   node quest_cdp.mjs shot <url 片段> <输出.png>         截当前页面(不含沉浸画面)
//   node quest_cdp.mjs reload <url 片段>                  刷新
//   node quest_cdp.mjs goto <url 片段> <新地址>            让这个页面改开新地址
// 环境:HOROSA_QUEST_CDP_PORT(缺省 9333)、HOROSA_PW_DIR(playwright-core 所在目录,含 node_modules)
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [cmd, frag, arg] = process.argv.slice(2);
const port = process.env.HOROSA_QUEST_CDP_PORT || '9333';
const pwDir = process.env.HOROSA_PW_DIR;
if(!pwDir){ throw new Error('设 HOROSA_PW_DIR 指向含 node_modules/playwright-core 的目录'); }
const { chromium } = await import(pathToFileURL(path.join(pwDir, 'node_modules/playwright-core/index.mjs')).href);
const browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
try{
  const page = browser.contexts().flatMap((c)=>c.pages()).find((p)=>p.url().includes(frag));
  if(!page){ throw new Error(`没有打开含「${frag}」的页面`); }
  if(cmd === 'eval'){
    console.log(JSON.stringify(await page.evaluate(arg), null, 1));
  }else if(cmd === 'shot'){
    await page.screenshot({ path: arg });
    console.log(arg);
  }else if(cmd === 'goto'){
    await page.goto(arg, { waitUntil: 'commit', timeout: 60000 });
    console.log(page.url());
  }else if(cmd === 'reload'){
    await page.reload({ waitUntil: 'commit', timeout: 60000 });
    console.log('reloaded');
  }else{
    throw new Error(`未知命令 ${cmd}`);
  }
}finally{
  await browser.close().catch(()=>{});
}
