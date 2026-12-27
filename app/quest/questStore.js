// 头显版本机存储:命盘列表 + 上次状态(当前命盘 / 模块)。只存在头显浏览器本机,不外传。
// 键名都以 horosa.quest. 开头,与桌面版存储键不相交。
import './questStorageKeys';
import { validateProfile } from './questProfile';
import { safeStorageSetOn } from '../utils/safeStorage';

export const PROFILES_KEY = 'horosa.quest.profiles.v1';
export const SESSION_KEY = 'horosa.quest.session.v1';
const DRAFT_KEY = 'horosa.quest.draft.v1';
export const MAX_PROFILES = 200;

function storage(){
	try{
		return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
	}catch(e){
		return null;
	}
}

function readJson(key, fallback){
	const s = storage();
	if(!s){
		return fallback;
	}
	try{
		const raw = s.getItem(key);
		return raw ? JSON.parse(raw) : fallback;
	}catch(e){
		return fallback;
	}
}

function writeJson(key, value){
	const s = storage();
	if(!s){
		return false;
	}
	let text;
	try{
		text = JSON.stringify(value);
	}catch(e){
		return false;
	}
	return safeStorageSetOn(s, key, text);   // 存储单源:撞配额先清可再生缓存再写
}

export function newProfileId(){
	return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// 存着的原样(只丢连编号都没有的):眼下读不懂的那几条不显示,但改别的盘时照原样留着,不能顺手抹掉
function readKept(){
	const list = readJson(PROFILES_KEY, []);
	return Array.isArray(list) ? list.filter((p)=>p && p.id) : [];
}
const readable = (list)=>list.filter((p)=>validateProfile(p).ok);

// 读出全部命盘(坏条目不给,不让一条坏数据拖垮整页)
export function loadProfiles(){
	return readable(readKept());
}

// 新增或覆盖(按 id),最近改的排最前。存满了不收新的:挤掉最早的那张等于悄悄删人家的盘
export function saveProfile(profile){
	const kept = readKept(), rest = kept.filter((p)=>p.id !== profile.id);
	if(rest.length === kept.length && readable(kept).length >= MAX_PROFILES){ return readable(kept); }
	const next = [{ ...profile, updatedAt: Date.now() }, ...rest];
	return writeJson(PROFILES_KEY, next) ? readable(next) : loadProfiles();   // 没写进去:存着什么就还是什么(覆盖旧盘没成时,旧的那份还在)
}

export function removeProfile(id){
	const next = readKept().filter((p)=>p.id !== id), half = draftShelf.read();
	if(half && half.id === id){ draftShelf.write(null); }      // 照着它改到一半的那份也不留
	return writeJson(PROFILES_KEY, next) ? readable(next) : loadProfiles();
}

// 命盘页上改到一半、还没起盘的那一份。读不懂的当没有:日期可以还没敲对(那一页自己写着哪里不对),但得是一张命盘的样子
const isDraft = (p)=>!!p && ['date', 'time', 'zone'].every((k)=>typeof p[k] === 'string') && !!p.place && ['gpsLat', 'gpsLon'].every((k)=>p.place[k] !== null && p.place[k] !== '' && Number.isFinite(Number(p.place[k])));
export const draftShelf = {
	read(){ const p = readJson(DRAFT_KEY, null); return isDraft(p) ? p : null; },
	write(p){ if(p){ writeJson(DRAFT_KEY, p); return; } try{ const s = storage(); if(s){ s.removeItem(DRAFT_KEY); } }catch(e){ /* 存储不可用 */ } },
};

export function loadSession(){
	const s = readJson(SESSION_KEY, null);
	return s && typeof s === 'object' ? s : null;
}

export function saveSession(session){
	return writeJson(SESSION_KEY, session);
}
