import { test, mock } from 'node:test';
import assert from 'node:assert/strict';

Object.assign(process.env, { DISCORD_TOKEN: 'x', DISCORD_APP_ID: 'app', GUILD_ID: 'g1', CRON_SECRET: 'cron' });

let state = null;
mock.module('../lib/store.js', {
  namedExports: {
    getNews: async () => structuredClone(state),
    saveNews: async (s) => { state = structuredClone(s); },
  },
});

const item = (id, title, cat = 'Forever', date = `Wed, 25 Nov 2026 1${id % 10}:00:00 -0600`) => `
  <item>
    <title><![CDATA[${title}]]></title>
    <link>https://www.wowhead.com/news/item-${id}</link>
    <guid isPermaLink="true">https://www.wowhead.com/news/item-${id}</guid>
    <pubDate>${date}</pubDate>
    <category><![CDATA[${cat}]]></category>
    <description><![CDATA[<p>Leírás &amp; <b>részletek</b> ${id}</p>]]></description>
  </item>`;
let feedItems = [];
const rss = () => `<?xml version="1.0"?><rss version="2.0"><channel><title>Wowhead News</title>${feedItems.join('')}</channel></rss>`;

const posts = [];
let feedStatus = 200;
globalThis.fetch = async (url, init = {}) => {
  if (url.startsWith('https://www.wowhead.com/')) return new Response(feedStatus === 200 ? rss() : 'nope', { status: feedStatus });
  if (url === 'https://discord.com/api/v10/channels/news/messages' && init.method === 'POST') {
    posts.push(JSON.parse(init.body));
    return Response.json({ id: `m${posts.length}` });
  }
  throw new Error('unexpected ' + url);
};

const { parseRss, selectItems, BLIZZARD_RE, runNews } = await import('../lib/news.js');
const { BACKFILL } = await import('../lib/news-backfill.js');
const { GET } = await import('../api/news.js');
const call = async (auth = true) => GET(new Request('https://x/api/news', auth ? { headers: { authorization: 'Bearer cron' } } : {}));

test('RSS olvasás: CDATA, entitások, kategória, dátum, HTML nélküli leírás', () => {
  feedItems = [item(1, 'Fixes for Classes - WoW: Forever Hotfixes for November 25th')];
  const [it] = parseRss(rss());
  assert.equal(it.title, 'Fixes for Classes - WoW: Forever Hotfixes for November 25th');
  assert.equal(it.link, 'https://www.wowhead.com/news/item-1');
  assert.deepEqual(it.categories, ['Forever']);
  assert.equal(it.date, '2026-11-25T17:00:00.000Z');
  assert.equal(it.description, 'Leírás & részletek 1');
});

test('szűrés: csak Forever kategória; blizzard módban csak Blizzard-eredetű cím', () => {
  const items = parseRss(`<rss>${[
    item(1, 'WoW: Forever Hotfixes for November 25th'),
    item(2, 'Blizzard Addresses Spell Power Gear Shortage in WoW: Forever'),
    item(3, 'Take Advantage of Profession Cooldowns for Goldmaking in WoW: Forever'),
    item(4, 'Buy 365 Days of Game Time - New Limited Time Shop Offer', 'WoW'),
  ].join('')}</rss>`);
  assert.deepEqual(selectItems(items, 'blizzard').map((i) => i.link.slice(-1)), ['1', '2']);
  assert.deepEqual(selectItems(items, 'all').map((i) => i.link.slice(-1)), ['1', '2', '3']);
  // Valódi Wowhead-címek (2026-11-28/30): játékbeli változás → kimegy; guide, lore, közösségi hír → kimarad.
  for (const t of [
    'Balance Druid Talent Changes Now Live in WoW: Forever - 10% Damage Buff While in Moonkin Form',
    'Alterac Valley Zerg Strat Nerfed in WoW: Forever',
    'WoW: Forever PTR Added to Battle.Net Launcher',
    'Bugged Reagent Economy Legacy Talent Stops Working After Death in WoW: Forever',
    'World Buffs Removed on Any Loading Screen in WoW: Forever',
    "Night Watchman's Torch Can Be Used While Mounted Again in WoW: Forever",
    "Itemization of Crafted Tier Sets Revealed in WoW: Forever's First Raid Tier",
  ]) assert.ok(BLIZZARD_RE.test(t), t);
  for (const t of [
    'Take Advantage of Profession Cooldowns for Goldmaking in WoW: Forever',
    'The Best Way to Level Lockpicking to Max in WoW: Forever',
    'Every Quest for Level 30 to 40 Dungeons in WoW: Forever',
    "WoW: Forever Nominated for Players' Voice Award for The Game Awards",
    'Watch "Al\'Aketh Rising" - New Motion Comic for WoW: Forever',
    'Unlock a Dungeon Shortcut in WoW: Forever with the Compound Key',
    'Which Darkmoon Faire Buff Should You Pick in WoW: Forever?',
  ]) assert.ok(!BLIZZARD_RE.test(t), t);
  // A Wowhead saját hírei akkor is kimaradnak, ha a címben kulcsszó van.
  const own = parseRss(`<rss>${item(9, "Wowhead's Forever Tools Now Live and Updated for Launch")}</rss>`);
  assert.equal(selectItems(own, 'blizzard').length, 0);
});

test('végpont: titok nélkül 401, csatorna nélkül kikapcsolva', async () => {
  assert.equal((await call(false)).status, 401);
  delete process.env.NEWS_CHANNEL_ID;
  assert.equal((await (await call()).json()).status, 'kikapcsolva');
});

test('első futás csak megjegyez, utána csak az új (szűrt) cikkek mennek ki, legrégebbi elöl', async () => {
  process.env.NEWS_CHANNEL_ID = 'news';
  state = null;
  feedItems = [item(1, 'Old Hotfixes'), item(2, 'Old Goldmaking Guide')];
  let r = await (await call()).json();
  assert.equal(r.seeded, 2);
  assert.equal(posts.length, 0);
  assert.equal(state.seen.length, 2);

  feedItems = [
    item(5, 'Blizzard Announces Lockbox Change', 'Forever', 'Wed, 25 Nov 2026 15:00:00 -0600'),
    item(4, 'Gold Farming Guide', 'Forever', 'Wed, 25 Nov 2026 14:00:00 -0600'),
    item(3, 'WoW: Forever Hotfixes for November 25th', 'Forever', 'Wed, 25 Nov 2026 13:00:00 -0600'),
    ...feedItems,
  ];
  r = await (await call()).json();
  assert.equal(r.status, 'ok');
  assert.deepEqual(r.posted, ['WoW: Forever Hotfixes for November 25th', 'Blizzard Announces Lockbox Change']);
  assert.equal(posts[0].embeds[0].url, 'https://www.wowhead.com/news/item-3');
  assert.equal(posts[0].embeds[0].footer.text, 'Wowhead · WoW Forever');
  assert.deepEqual(posts[0].allowed_mentions, { parse: [] });
  assert.ok(state.seen.includes('https://www.wowhead.com/news/item-4'), 'a kiszűrt cikk is látott lesz');

  // Ismételt futás: nincs új poszt; „all” módra váltva sem jön utólag a már látott guide.
  process.env.NEWS_FILTER = 'all';
  r = await (await call()).json();
  assert.deepEqual(r.posted, []);
  assert.equal(posts.length, 2);
  delete process.env.NEWS_FILTER;
});

test('egy futás legfeljebb 8 cikket posztol, a többit kihagyja', async () => {
  const before = posts.length;
  feedItems = [...Array.from({ length: 11 }, (_, i) => item(20 + i, `Hotfixes part ${i}`, 'Forever', `Thu, 26 Nov 2026 ${String(10 + i).padStart(2, '0')}:00:00 -0600`)), ...feedItems];
  const r = await (await call()).json();
  assert.equal(r.posted.length, 8);
  assert.equal(r.skipped, 3);
  assert.equal(posts.length - before, 8);
  assert.equal(r.posted.at(-1), 'Hotfixes part 10', 'a legfrissebbek mennek ki');
});

test('hibás forrás: 502, az állapot nem változik', async () => {
  const snap = structuredClone(state);
  feedStatus = 403;
  const res = await call();
  assert.equal(res.status, 502);
  assert.match((await res.json()).error, /403/);
  assert.deepEqual(state, snap);
  feedStatus = 200;
});

test('visszamenőleges feltöltés: futásonként max. 25, időrendben, közben az új cikkek várnak', async () => {
  const bf = Array.from({ length: 30 }, (_, i) => [500 + i, `2026-11-${String(5 + (i % 20)).padStart(2, '0')}T10:00:00Z`, `Backfill hotfix ${i}`]);
  feedItems = [item(90, 'Brand New Hotfixes', 'Forever', 'Tue, 01 Dec 2026 10:00:00 -0600'), ...feedItems];
  state = { ...state, backfillDone: undefined, backfillPos: undefined };
  const before = posts.length;

  let r = await runNews({ backfill: bf });
  assert.equal(r.status, 'visszamenőleges feltöltés folyamatban');
  assert.equal(r.backfilled, 25);
  assert.equal(r.remaining, 5);
  assert.equal(posts.length - before, 25);
  assert.equal(posts[before].embeds[0].title, 'Backfill hotfix 0');
  assert.equal(posts[before].embeds[0].url, 'https://www.wowhead.com/news=500');
  assert.equal(posts[before].embeds[0].timestamp, bf[0][1]);
  assert.equal(posts[before].embeds[0].description, undefined);
  assert.ok(!state.seen.includes('https://www.wowhead.com/news/item-90'), 'az új cikk vár, nem lesz látott');
  assert.equal(state.backfillPos, 25);

  r = await runNews({ backfill: bf });
  assert.equal(r.status, 'ok');
  assert.equal(r.backfilled, 5);
  assert.deepEqual(r.posted, ['Brand New Hotfixes'], 'a feltöltés után jön az új cikk');
  assert.equal(posts.at(-1).embeds[0].title, 'Brand New Hotfixes');
  assert.equal(posts.at(-2).embeds[0].title, 'Backfill hotfix 29');
  assert.equal(state.backfillDone, true);

  r = await runNews({ backfill: bf });
  assert.equal(r.backfilled, undefined, 'csak egyszer fut');
  assert.deepEqual(r.posted, []);
});

test('a valódi visszamenőleges lista időrendi, egyedi, és mind átmenne a szűrőn', () => {
  assert.ok(BACKFILL.length > 50);
  const ids = BACKFILL.map(([id]) => id);
  assert.equal(new Set(ids).size, ids.length);
  for (let i = 1; i < BACKFILL.length; i++) assert.ok(BACKFILL[i - 1][1] <= BACKFILL[i][1], BACKFILL[i][2]);
  for (const [, date, title] of BACKFILL) {
    assert.ok(date >= '2026-11-04' && date < '2026-12-01', title);
    assert.ok(BLIZZARD_RE.test(title) && !/wowhead/i.test(title), title);
  }
});
