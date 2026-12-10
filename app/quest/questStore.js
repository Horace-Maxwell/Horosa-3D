// 头显版本机存储:命盘列表 + 上次状态(当前命盘 / 模块)。只存在头显浏览器本机,不外传。
// 键名都以 horosa.quest. 开头,与桌面版存储键不相交。
import './questStorageKeys';
import { validateProfile } from './questProfile';
import { safeStorageSetOn } from '../utils/safeStorage';

export const PROFILES_KEY = 'horosa.quest.profiles.v1';
export const SESSION_KEY = 'horosa.quest.session.v1';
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

// 读出全部命盘(坏条目丢弃,不让一条坏数据拖垮整页)
export function loadProfiles(){
	const list = readJson(PROFILES_KEY, []);
	if(!Array.isArray(list)){
		return [];
	}
	return list.filter((p)=>p && p.id && validateProfile(p).ok);
}

// 新增或覆盖(按 id),最近改的排最前
export function saveProfile(profile){
	const list = loadProfiles().filter((p)=>p.id !== profile.id);
	const next = [{ ...profile, updatedAt: Date.now() }, ...list].slice(0, MAX_PROFILES);
	return writeJson(PROFILES_KEY, next) ? next : list;
}

export function removeProfile(id){
	const next = loadProfiles().filter((p)=>p.id !== id);
	writeJson(PROFILES_KEY, next);
	return next;
}

export function loadSession(){
	const s = readJson(SESSION_KEY, null);
	return s && typeof s === 'object' ? s : null;
}

export function saveSession(session){
	return writeJson(SESSION_KEY, session);
}
