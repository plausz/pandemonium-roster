import { dc } from './discord.js';
import { getNews, saveNews } from './store.js';

// WoW Forever hírek a Wowhead RSS-ből egy Discord csatornába (NEWS_CHANNEL_ID).
// Az első futás csak megjegyzi a meglévő cikkeket (nem posztol), utána minden futás csak az újakat teszi ki.

export const DEFAULT_FEED = 'https://www.wowhead.com/news/rss/forever';
const MAX_POSTS_PER_RUN = 8; // napi egy futás; ha ennél több gyűlt össze, csak a legfrissebbek mennek ki
const MAX_SEEN = 400;
const COLOR = 0xb0272e;

// „blizzard” szűrő: a Wowhead Forever-cikkek közül a Blizzard-eredetűek és a játékbeli változásokról szólók
// (hotfix, bejelentés, Blue post, PTR, nerf/buff, javítás, eltávolítás…); a guide-ok, lore és közösségi hírek kimaradnak.
// Cím alapú becslés – a Wowhead nem jelöli külön, melyik cikk Blizzard-forrású. 2026-11-28/30-i mintán: 27/39 cikk.
export const BLIZZARD_RE = new RegExp([
  'hotfix', 'blizzard', 'blue post', 'patch', 'developer', 'dev(?:s)? (?:update|notes?)', 'announc', 'maintenance',
  'wow weekly', 'class (?:changes|tuning|design)', 'known issues', 'revealed',
  '\\bptr\\b', 'nerf', '\\bbuff', 'now live', '\\bagain\\b', '\\bbug', '\\bfix(?:es|ed)?\\b', 'exploit',
  'disabled', 'reverted', 'increased', 'reduced', 'removed', 'no longer', 'changes? (?:to|coming)', 'talent changes',
].join('|'), 'i');

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function decode(s) {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&([a-z]+);/gi, (m, n) => ENTITIES[n.toLowerCase()] ?? m)
    .trim();
}
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i'));
  return m ? decode(m[1]) : '';
};
const stripHtml = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

// Minimális RSS 2.0 olvasó (külső csomag nélkül): cím, link, guid, dátum, kategóriák, leírás.
export function parseRss(xml) {
  const items = [];
  for (const m of xml.matchAll(/<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi)) {
    const x = m[1];
    const link = tag(x, 'link');
    const title = tag(x, 'title');
    if (!link || !title) continue;
    const categories = [...x.matchAll(/<category(?:\s[^>]*)?>([\s\S]*?)<\/category>/gi)].map((c) => decode(c[1]));
    const date = new Date(tag(x, 'pubDate'));
    items.push({
      title,
      link,
      guid: tag(x, 'guid') || link,
      date: Number.isNaN(date.getTime()) ? null : date.toISOString(),
      categories,
      description: clip(stripHtml(decode(tag(x, 'description'))), 300),
    });
  }
  return items;
}

export function filterMode() {
  return (process.env.NEWS_FILTER || 'blizzard').toLowerCase() === 'all' ? 'all' : 'blizzard';
}

// Csak a „Forever” kategóriájú cikkek; „blizzard” módban ezek közül is csak a Blizzard-eredetűek.
export function selectItems(items, mode = filterMode()) {
  return items.filter((it) => {
    if (!it.categories.some((c) => /forever/i.test(c))) return false;
    return mode === 'all' || BLIZZARD_RE.test(it.title);
  });
}

export function newsMessage(it) {
  return {
    embeds: [{
      title: clip(it.title, 256),
      url: it.link,
      ...(it.description ? { description: it.description } : {}),
      color: COLOR,
      footer: { text: 'Wowhead · WoW Forever' },
      ...(it.date ? { timestamp: it.date } : {}),
    }],
    allowed_mentions: { parse: [] },
  };
}

async function fetchFeed(url) {
  const res = await fetch(url, { headers: { 'User-Agent': 'PandemoniumBot/1.0 (+https://pandemonium-roster.vercel.app)', Accept: 'application/rss+xml, application/xml, text/xml' } });
  if (!res.ok) throw new Error(`hírforrás → ${res.status}`);
  return res.text();
}

export async function runNews() {
  const channel = process.env.NEWS_CHANNEL_ID;
  if (!channel) return { status: 'kikapcsolva' };
  const feed = process.env.NEWS_FEED_URL || DEFAULT_FEED;
  const items = parseRss(await fetchFeed(feed));
  if (!items.length) throw new Error('a hírforrás üres vagy nem RSS');

  const state = await getNews();
  const allIds = items.map((i) => i.guid);
  if (!state) {
    await saveNews({ seen: allIds.slice(0, MAX_SEEN), initializedAt: new Date().toISOString() });
    return { status: 'első futás – a meglévő cikkeket megjegyeztem, nem posztoltam', seeded: allIds.length };
  }

  const seen = new Set(state.seen);
  const fresh = selectItems(items.filter((i) => !seen.has(i.guid)))
    .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '')); // legrégebbi elöl
  const toPost = fresh.slice(-MAX_POSTS_PER_RUN);
  const posted = [];
  for (const it of toPost) {
    await dc('POST', `/channels/${channel}/messages`, newsMessage(it));
    posted.push(it.title);
  }
  // Minden letöltött cikk „látott” lesz (a kiszűrtek és a limit miatt kihagyottak is), így szűrőváltáskor sem jön áradat.
  const merged = [...allIds, ...state.seen.filter((id) => !allIds.includes(id))].slice(0, MAX_SEEN);
  await saveNews({ ...state, seen: merged, lastRun: new Date().toISOString() });
  return { status: 'ok', mode: filterMode(), posted, skipped: fresh.length - toPost.length };
}
