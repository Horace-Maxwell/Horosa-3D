// 「解盘」与信息卡用的真命盘:引擎包自己算出来的六张(北半球、南半球、极圈里、恒星黄道、1200 年、2999 年),只留这几页读得到的键,数取七位小数。
import React from 'react';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { finishChart } from '../../engine/javaWire';
import { profileToFields } from '../../questProfile';
import { CHART_DEFAULTOPTS, DEFAULT_LOTS, DEFAULT_OBJECTS } from '../../../constants/AstroConst';

global.React = React;      // 测试里的编译不替组件引 React
const PACK = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, 'readingCharts.json.gz'))).toString('utf8'));
export const CHARTS = Object.keys(PACK);
/** 一张新的(每次都重新拆,谁改了都不串) */
export function chartOf(key){ const c = JSON.parse(JSON.stringify(PACK[key])); return finishChart(c.reply, c.params, c.body); }
export function fieldsOf(key){
	const { body } = PACK[key], fields = profileToFields({ date: body.date.replace(/\//g, '-'), time: body.time, zone: body.zone, name: body.name, place: { name: body.pos, lat: body.lat, lon: body.lon, gpsLat: body.gpsLat, gpsLon: body.gpsLon } });
	['hsys', 'zodiacal'].forEach((k)=>{ fields[k] = { ...fields[k], value: body[k] }; });
	return fields;
}
/** 桌面版 3D 星盘页的替身:只有读得到的那几样 */
export function mainOf(key, more = {}){
	return { props: { value: chartOf(key), fields: fieldsOf(key), planetDisplay: DEFAULT_OBJECTS, lotsDisplay: DEFAULT_LOTS, chartDisplay: CHART_DEFAULTOPTS, showPlanetHouseInfo: 0, showAstroMeaning: 0, ...more }, state: { centerMode: 'geo' } };
}
