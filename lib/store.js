import { put, get, list, del } from '@vercel/blob';

// Privát Blob tár; minden olvasás megkerüli a CDN-cache-t, így mindig a legfrissebb adatot látjuk.
const OPTS = { access: 'private' };

async function readJson(pathname) {
  const r = await get(pathname, { ...OPTS, useCache: false });
  if (!r || r.statusCode !== 200 || !r.stream) return null;
  const text = await new Response(r.stream).text();
  return JSON.parse(text);
}

async function writeJson(pathname, data) {
  await put(pathname, JSON.stringify(data), {
    ...OPTS,
    contentType: 'application/json',
    addRandomSuffix: false,
    allowOverwrite: true,
    cacheControlMaxAge: 60,
  });
}

export const getMember = (userId) => readJson(`members/${userId}.json`);
export const saveMember = (rec) => writeJson(`members/${rec.userId}.json`, { ...rec, updatedAt: new Date().toISOString() });
export const deleteMember = (userId) => del(`members/${userId}.json`);

export async function allMembers() {
  const paths = [];
  let cursor;
  do {
    const page = await list({ prefix: 'members/', cursor, limit: 1000 });
    paths.push(...page.blobs.map((b) => b.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  const recs = await Promise.all(paths.map((p) => readJson(p).catch(() => null)));
  return recs.filter(Boolean);
}

export const getConfig = async () => (await readJson('config.json')) ?? {};
export const saveConfig = (cfg) => writeJson('config.json', cfg);

// Tagfelvételi (TGF) jelentkezések: tagonként egy nyitott jelentkezés és a privát csatornája.
export const getApplication = (userId) => readJson(`tgf/${userId}.json`);
export const saveApplication = (rec) => writeJson(`tgf/${rec.userId}.json`, rec);
export const deleteApplication = (userId) => del(`tgf/${userId}.json`);
// Lezárt jelentkezések tagonként (archív posztok), az újrajelentkezés jelzéséhez.
export const getTgfHistory = (userId) => readJson(`tgfarchive/${userId}.json`);
export const saveTgfHistory = (rec) => writeJson(`tgfarchive/${rec.userId}.json`, rec);

// A Blizzard API-ból szinkronizált guild-adatok (a napi karbantartás frissíti).
export const getGuild = async () => (await readJson('guild.json')) ?? null;
export const saveGuild = (g) => writeJson('guild.json', g);

// Raid-időpont felmérés: felmérésenként és tagonként egy válasz (a Beküldés írja, kattintásonként nincs írás).
export const getPollAnswer = (pollId, userId) => readJson(`raidpoll/${pollId}/${userId}.json`);
export const savePollAnswer = (pollId, rec) => writeJson(`raidpoll/${pollId}/${rec.userId}.json`, { ...rec, updatedAt: new Date().toISOString() });
export async function allPollAnswers(pollId) {
  const paths = [];
  let cursor;
  do {
    const page = await list({ prefix: `raidpoll/${pollId}/`, cursor, limit: 1000 });
    paths.push(...page.blobs.map((b) => b.pathname));
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return (await Promise.all(paths.map((p) => readJson(p).catch(() => null)))).filter(Boolean);
}

// Wowhead hírek: a már látott cikkek azonosítói (az első futás csak ezt tölti fel).
export const getNews = () => readJson('news.json');
export const saveNews = (s) => writeJson('news.json', s);
