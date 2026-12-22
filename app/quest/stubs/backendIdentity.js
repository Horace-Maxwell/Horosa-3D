// 顶替桌面版的「本机后端身份握手」:它在页面起来两秒多之后去敲本机的几个端口,找桌面版的计算服务。
// 头显版没有后端(计算都在浏览器里),去敲只会在控制台留一条连不上的报错。
export const identityCheckDisabled = ()=>true;
export const verifyBackendIdentity = ()=>Promise.resolve({ ok: true });
export const renegotiateLocalServerRoot = ()=>Promise.resolve(null);
