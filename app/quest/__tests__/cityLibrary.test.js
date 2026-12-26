// 大库边下边解:字节怎么切都读得全;坏了一行就整份不算(下次再取)。
import { TextDecoder, TextEncoder } from 'util';
import { readCities } from '../cityLibrary';
import BIG from '../../data/citiesFull.json';

beforeAll(()=>{ if(!global.TextDecoder){ global.TextDecoder = TextDecoder; } });
const PER_LINE = 50;
const textOf = (list)=>{ const rows = []; for(let i = 0; i < list.length; i += PER_LINE){ rows.push(JSON.stringify(list.slice(i, i + PER_LINE))); } return `${rows.join('\n')}\n`; };
const readerOf = (bytes, step)=>{ let at = 0; return { read: async ()=>{ if(at >= bytes.length){ return { done: true }; } const value = bytes.subarray(at, at + step); at += step; return { done: false, value }; } }; };

test('汉字劈在两段里也不乱;最后一行有没有换行都行', async ()=>{
	const few = BIG.slice(0, 130), bytes = new TextEncoder().encode(textOf(few));
	for(const step of [1, 7, 1000, bytes.length]){ expect(await readCities(readerOf(bytes, step), 1000)).toEqual(few); }
	expect(await readCities(readerOf(bytes.subarray(0, bytes.length - 1), 64), 1000)).toEqual(few);
});

test('整份读完一座不少,中间让出来过许多次', async ()=>{
	const rest = jest.spyOn(global, 'setTimeout'), bytes = new TextEncoder().encode(textOf(BIG));
	const got = await readCities(readerOf(bytes, 65536), 1);
	expect(got.length).toBe(BIG.length);
	expect(got[40000]).toEqual(BIG[40000]);
	expect(rest.mock.calls.length).toBeGreaterThan(3);
	rest.mockRestore();
});

test('断在半行:不给半份', async ()=>{
	const bytes = new TextEncoder().encode(textOf(BIG.slice(0, 100)));
	await expect(readCities(readerOf(bytes.subarray(0, bytes.length - 40), 4096), 1000)).rejects.toThrow();
});
