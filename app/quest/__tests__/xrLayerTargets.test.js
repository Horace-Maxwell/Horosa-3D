// 投影层的渲染目标:按眼留住、每帧重新挂贴图;尺寸变了才重建。替身照引擎那一步的判断写。
import { reuseLayerTargets } from '../xr/layerTargets';

// 与引擎 _getRenderTargetForSubImage 同一判断:拿子图像的 textureWidth 比,浏览器里没有这个字段 → 每次都重建
function provider(){
	const p = {
		made: [], _lastSubImages: new Map(), _renderTargetTextures: [],
	};
	const proto = {
		_getRenderTargetForSubImage(sub, eye){
			const i = eye === 'right' ? 1 : 0;
			const last = this._lastSubImages.get(eye);
			if(!this._renderTargetTextures[i] || !last || last.textureWidth !== sub.colorTextureWidth){
				const hw = (t)=>({ t, set(x){ this.t = x; } });
				const rtt = {
					_texture: { _hardwareTexture: hw(sub.colorTexture) },
					renderTarget: {
						_depthStencilTexture: sub.depthStencilTexture ? { _hardwareTexture: hw(sub.depthStencilTexture) } : null,
						bound: [], _bindTextureRenderTarget(tex, at){ this.bound.push([tex._hardwareTexture.t, at]); },
					},
				};
				this.made.push(rtt);
				this._renderTargetTextures[i] = rtt;
			}
			this._lastSubImages.set(eye, sub);
			return this._renderTargetTextures[i];
		},
	};
	return Object.assign(Object.create(proto), p);
}
const manager = (make)=>({ _baseLayerRTTProvider: null, _setBaseLayerWrapper(w){ this._baseLayerRTTProvider = w ? make() : null; } });
const sub = (n, w = 100)=>({ colorTexture: `c${n}`, depthStencilTexture: `d${n}`, colorTextureWidth: w, colorTextureHeight: w, viewport: { n } });

test('没接上时引擎每帧重建(这条说明问题还在引擎里)', ()=>{
	const p = provider();
	for(let i = 0; i < 5; i++){ p._getRenderTargetForSubImage(sub(i), 'left'); }
	expect(p.made).toHaveLength(5);
});

test('一只眼一个,跨帧复用;每帧把当帧的颜色 / 深度贴图重新挂上', ()=>{
	const sm = manager(provider);
	expect(reuseLayerTargets(sm)).toBe(true);
	sm._setBaseLayerWrapper({});
	const p = sm._baseLayerRTTProvider;
	const L = p._getRenderTargetForSubImage(sub(0), 'left');
	const R = p._getRenderTargetForSubImage(sub(0), 'right');
	expect(L).not.toBe(R);
	for(let i = 1; i < 50; i++){
		expect(p._getRenderTargetForSubImage(sub(i % 3), 'left')).toBe(L);
		expect(p._getRenderTargetForSubImage(sub(i % 3), 'right')).toBe(R);
		expect(L.renderTarget.bound[i - 1]).toEqual([`c${i % 3}`, 0]);
		expect(L.renderTarget._depthStencilTexture._hardwareTexture.t).toBe(`d${i % 3}`);
		expect(p._lastSubImages.get('left').viewport.n).toBe(i % 3);   // 视口按当帧的取
	}
	expect(p.made).toHaveLength(2);
});

test('尺寸变了重建;换底层后新的也接上;baseLayer 那种不碰', ()=>{
	const sm = manager(provider);
	reuseLayerTargets(sm);
	sm._setBaseLayerWrapper({});
	const p = sm._baseLayerRTTProvider;
	const a = p._getRenderTargetForSubImage(sub(0), 'left');
	const b = p._getRenderTargetForSubImage(sub(1, 200), 'left');
	expect(b).not.toBe(a);
	expect(p._getRenderTargetForSubImage(sub(2, 200), 'left')).toBe(b);
	sm._setBaseLayerWrapper({});
	const q = sm._baseLayerRTTProvider;
	expect(q).not.toBe(p);
	expect(q._getRenderTargetForSubImage(sub(0), 'left')).toBe(q._getRenderTargetForSubImage(sub(1), 'left'));
	sm._setBaseLayerWrapper(null);
	expect(sm._baseLayerRTTProvider).toBe(null);
	const plain = { getRenderTargetTextureForEye(){ return null; } };
	expect(()=>reuseLayerTargets({ _baseLayerRTTProvider: plain, _setBaseLayerWrapper(){} })).not.toThrow();
	expect(Object.keys(plain)).toEqual(['getRenderTargetTextureForEye']);
	expect(reuseLayerTargets(null)).toBe(false);
});
