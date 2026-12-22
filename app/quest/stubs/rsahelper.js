// 顶替桌面版的「与本机后端之间的加密」:头显版的计算全在浏览器里,从不发请求(见 utils/localCompute 的严格模式),
// 而它带着整套密码学库,是首屏脚本里最大的一块。万一哪天真走到这里,当场说清楚,不发没加密的东西。
export const RESPONSE_CRYPTO_HEADER = 'X-Horosa-Crypto';
const none = ()=>{ throw new Error('headset build has no server to talk to'); };
export const encryptRSA = none;
export const decryptRSA = none;
export const decryptGcmResponse = none;
export const responseCryptoCapability = ()=>null;
