// 拨响相位线(判定见 aspectStrum.js、抖法见 strings3.js;只有 3D 星盘给了相位线)
import { pickAspect } from '../aspectStrum';
import { createStrings } from '../strings3';
import { sessionVisible } from '../xrSupport';
import { fitFatLine } from './fatLines';

const STRUM_DEG = 1.2;        // 站在球心时相位线都投在黄道带上:门槛放窄,少误拨
const REREAD_FRAMES = 15;     // 相位线表隔这么多帧重读一次

export function createStrum({ session, overlay, read, sounds, head, eyePixels, rayFor, zooming }){
	const fx = createStrings(overlay, eyePixels);
	const by = new Map();      // 正捏着扫弦的手柄 → 上一条拨过的相位线 key
	let list = [];
	let at = -1e9;
	let frames = 0;
	const lines = (fresh)=>{
		if(fresh || frames - at > REREAD_FRAMES){
			try{
				list = read() || [];
			}catch(e){
				list = [];
			}
			at = frames;
		}
		return list;
	};
	const ring = (it)=>{
		fx.pluck(it, head());
		overlay.children.forEach(fitFatLine);
		sounds.strum(it.freqs, it.key);
	};
	return {
		lines,
		get size(){ return by.size; },
		drop: (c)=>by.delete(c),
		// 按下时没指着星:指着相位线就拨响它;返回是否接下了这一捏(不接走:另一只手也捏住 = 两手缩放,就不再扫弦)
		down(c, ray0){
			const ray = ray0 || rayFor(c);
			const it = ray ? pickAspect(ray, lines(true), STRUM_DEG) : null;
			if(!it){
				return false;
			}
			by.set(c, it.key);
			ring(it);
			return true;
		},
		// 捏着扫:射线扫到另一条就拨那一条(离开所有线再回来,同一条也再响)
		step(dt){
			frames += 1;
			if(by.size && !sessionVisible(session)){
				by.clear();   // 系统菜单盖上时可能收不到松手:不再扫
			}
			by.forEach((last, c)=>{
				if(c.userData.src && zooming(c.userData.src)){
					by.delete(c);   // 成了两手缩放:不再扫
					return;
				}
				const ray = rayFor(c);
				if(!ray){
					return;   // 这只手跟丢了:这一帧不扫
				}
				const it = pickAspect(ray, lines(false), STRUM_DEG);
				if(it && it.key !== last){
					ring(it);
				}
				by.set(c, it ? it.key : null);
			});
			fx.step(dt);
		},
		// 正抖着的相位线:原线放回来
		clear(){ fx.clear(); by.clear(); },
	};
}
