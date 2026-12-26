// 说给人听的错:带 told 记号的,原话写在提示板上;别的错(引擎内部的字样、脚本没下载下来)只进控制台,板上写一句通用的
import { L } from '../../questI18n';

export const told = (zh, en)=>Object.assign(new Error(L(zh, en)), { told: true });
export const sayWhy = (e)=>(e && e.told ? e.message : L('这张盘没有画出来,再点一次试试', 'This chart could not be drawn. Try again'));
