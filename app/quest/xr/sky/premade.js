// 天空里两样照固定种子算出来的数:山脊轮廓(components/planetarium/sky/horizon.js)与水纹噪声(shapes.js)。每次打开都一样,
// 头显上各要算几十毫秒,正卡在进天空的当口 —— 装配站点时算好存成一个文件(scripts/make_sky_shapes.mjs),这里取来解开。
// 取不到、解不开、这个浏览器解不了压:照旧现算,画面一样。
import { keepRidges, RIDGE_ROWS, RIDGE_WIDTH } from '../../../components/planetarium/sky/horizon';

export const SHAPES_FILE = 'sky/shapes.bin';
export const NOISE_SIZE = 256;
const RIDGE_N = RIDGE_WIDTH * RIDGE_ROWS;

// 解压后:[版本 1, 一格多高 step, 最低 low](三个 float32),山脊四个通道(逐个与前一个的差,uint16,低字节全在前、高字节全在后),噪声三个通道(与左、上两格推出来的差,uint8)
export const PACKED_BYTES = 12 + RIDGE_N * 4 * 2 + NOISE_SIZE * NOISE_SIZE * 3;
export function unpackShapes(buffer){
	const head = new DataView(buffer), b = new Uint8Array(buffer, 12);
	if(buffer.byteLength !== PACKED_BYTES || head.getFloat32(0, true) !== 1){ throw new Error('sky.shapes'); }
	const step = head.getFloat32(4, true), low = head.getFloat32(8, true), n = RIDGE_N * 4, ridge = new Float32Array(n), noise = new Uint8Array(NOISE_SIZE * NOISE_SIZE * 4);
	for(let c = 0, k = 0; c < 4; c += 1){
		for(let i = c, v = 0; i < n; i += 4, k += 1){ v = (v + b[k] + (b[n + k] << 8)) & 65535; ridge[i] = low + v * step; }
	}
	const S = NOISE_SIZE * 4;
	for(let c = 0, k = n * 2; c < 3; c += 1){
		for(let y = 0, i = c; y < NOISE_SIZE; y += 1){
			for(let x = 0; x < NOISE_SIZE; x += 1, i += 4, k += 1){
				const left = x ? noise[i - 4] : 0, up = y ? noise[i - S] : 0, both = x && y ? noise[i - S - 4] : 0;
				noise[i] = b[k] + left + up - both;
			}
		}
	}
	for(let i = 3; i < noise.length; i += 4){ noise[i] = 255; }
	return { ridge, noise };
}

let noise = null, asked = null;
export const premadeNoise = ()=>noise;
export function loadShapes(){
	if(!asked){
		asked = (async ()=>{
			if(typeof DecompressionStream !== 'function'){ return false; }
			const res = await fetch(`./${SHAPES_FILE}`);
			if(!res.ok || !res.body){ return false; }
			const got = unpackShapes(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
			keepRidges(got.ridge);
			noise = got.noise;
			return true;
		})().catch(()=>false);
	}
	return asked;
}
