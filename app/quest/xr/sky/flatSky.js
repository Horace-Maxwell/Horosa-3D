// 平面页面那张天空画布:用到才建,沉浸期间让出显存,出来再还原。
// 头显浏览器的内存很紧:平面那一套(星、贴图、字)和沉浸那一套同时占着,来回换几次模块页面就可能被杀掉;
// 在沉浸里换到天文馆时,平面画布根本没人看,一次都不必画。
import { SkyRenderer } from '../../../components/planetarium/sky/SkyRenderer';
import { SkyEngine } from '../../../components/planetarium/sky/SkyEngine';

const AGAIN_MS = 400, TRIES = 150;
const NONE = new Set();
const pool = ()=>(typeof window !== 'undefined' ? window.__horosaGlPool : null);
const immersed = ()=>{ const p = pool(); return !!(p && p.live && p.live()); };
// 没画也要交代天体在画面哪儿:引擎接着排名字、看有没有大圆面都要问它
const nowhere = (scene)=>{ if(scene && scene.bodies){ Object.values(scene.bodies).forEach((b)=>{ if(!b.screen){ b.screen = [-1e5, -1e5]; b.px = 0; } }); } };

export class FlatSky{
	constructor(canvas, catalog, onReady){
		this.canvas = canvas;
		this.catalog = catalog;
		this.onReady = onReady;
		this.real = null;
		this.size = null;
		this.asleep = false;
	}

	get limit(){ return this.real ? this.real.limit : 6; }

	get drawnStars(){ return this.real ? this.real.drawnStars : 0; }

	// 星太多一帧送不完:引擎看到它就接着要下一帧
	get unfinished(){ return !!(this.real && !this.asleep && this.real.unfinished); }

	get photoShown(){ return this.real ? this.real.photoShown : NONE; }

	get tierBuf(){ return this.real ? this.real.tierBuf : null; }

	set tierBuf(v){ if(this.real){ this.real.tierBuf = v; } }

	resize(w, h, dpr){ this.size = [w, h, dpr]; if(this.real && !this.asleep){ this.real.resize(w, h, dpr); } }

	draw(...a){
		if(immersed() || this.asleep){ nowhere(a[0]); }
		// 沉浸会话还开着:不画;会话结束后自己再叫一次(没有别的事会叫它)
		if(immersed()){ if(!this.later){ this.later = setTimeout(()=>{ this.later = 0; if(this.onReady){ this.onReady(); } }, AGAIN_MS); } return; }
		if(this.asleep){ return; }
		if(!this.real){
			this.real = new SkyRenderer(this.canvas, this.catalog, ()=>{ if(this.onReady){ this.onReady(); } });
			if(this.size){ this.real.resize(...this.size); }
		}
		this.real.draw(...a);
	}

	fineMap(id){ return this.real && !this.asleep ? this.real.fineMap(id) : null; }

	fetchMaps(id){ if(this.real && !this.asleep){ this.real.fetchMaps(id); } }

	restore(){ if(this.real){ this.asleep = false; this.real.restore(); if(this.size){ this.real.resize(...this.size); } } }

	// 主动丢掉显卡上下文:显存当场还给系统
	sleep(){
		if(!this.real || this.asleep){ return false; }
		this.ext = this.real.gl.getExtension('WEBGL_lose_context');
		if(!this.ext || this.real.gl.isContextLost()){ return false; }
		this.asleep = true;
		this.ext.loseContext();
		return true;
	}

	// 要回来:浏览器把「丢了」的通知送完才肯还原,刚丢就要的话隔一会儿再试。还原后由主仓引擎自己的 webglcontextrestored 重建
	wake(){
		if(!this.asleep){ return; }
		let n = 0;
		const go = ()=>{
			if(!this.asleep || !this.ext || n >= TRIES){ return; }
			n += 1;
			if(this.real.gl.isContextLost()){ this.ext.restoreContext(); }
			this.waking = setTimeout(go, 60);
		};
		go();
	}

	dispose(){
		clearTimeout(this.later); clearTimeout(this.waking);
		this.onReady = null; this.ext = null;
		if(this.real){ this.real.dispose(); }
	}
}

export function installFlatSky(){ SkyEngine.painter = (canvas, catalog, onReady)=>new FlatSky(canvas, catalog, onReady); }
