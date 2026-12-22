// 顶替 node-forge(近一兆的密码学库):头显版里只剩 utils/request 拿它给「发往后端的请求」签名,而头显版从不发请求
//(见 rsahelper.js)。真走到这里就当场说清楚。
const none = ()=>{ throw new Error('headset build has no server to talk to'); };
export const md = { sha256: { create: none } };
