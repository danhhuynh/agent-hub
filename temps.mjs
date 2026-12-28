import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const DB = new URL('./temps.json', import.meta.url).pathname;
export const TEMP_TTL = 30 * 60e3;
export const loadTemps = () => existsSync(DB) ? JSON.parse(readFileSync(DB)) : {};
const save = ts => writeFileSync(DB, JSON.stringify(ts, null, 1));
export const touchTemp = (sid, path, upload) => {
  const ts = loadTemps(), t = ts[sid] || { path, uploads: [] };
  save({ ...ts, [sid]: { ...t, at: Date.now(), uploads: upload ? [...t.uploads, upload] : t.uploads } });
};
export const dropTemp = sid => { const { [sid]: gone, ...rest } = loadTemps(); if (gone) save(rest); };
export const tempInfo = (temps, sid) => temps[sid] && { temp: temps[sid].at + TEMP_TTL };
