import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

// --- Teszt-környezet (mint a flow.test.js-ben): kulcspár, memóriás tár, hamis Discord API ---
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const rawPub = publicKey.export({ format: 'der', type: 'spki' }).subarray(12).toString('hex');
Object.assign(process.env, { DISCORD_PUBLIC_KEY: rawPub, DISCORD_TOKEN: 'x', DISCORD_APP_ID: 'app', GUILD_ID: 'g1', ROSTER_CHANNEL_ID: 'roster' });

const db = new Map();
const pending = [];
mock.module('@vercel/functions', { namedExports: { waitUntil: (p) => pending.push(p) } });
mock.module('../lib/store.js', {
  namedExports: {
    getMember: async (id) => structuredClone(db.get(`m/${id}`) ?? null),
    saveMember: async (r) => db.set(`m/${r.userId}`, structuredClone(r)),
    deleteMember: async (id) => db.delete(`m/${id}`),
    allMembers: async () => [...db].filter(([k]) => k.startsWith('m/')).map(([, v]) => structuredClone(v)),
    getConfig: async () => structuredClone(db.get('cfg') ?? {}),
    saveConfig: async (c) => db.set('cfg', structuredClone(c)),
    getGuild: async () => null,
    saveGuild: async () => {},
    getApplication: async () => null,
    saveApplication: async () => {},
    deleteApplication: async () => {},
    getTgfHistory: async () => null,
    saveTgfHistory: async () => {},
    getPollAnswer: async (p, id) => structuredClone(db.get(`rp/${p}/${id}`) ?? null),
    savePollAnswer: async (p, r) => db.set(`rp/${p}/${r.userId}`, structuredClone({ ...r, updatedAt: '2026-12-03T20:00:00.000Z' })),
    allPollAnswers: async (p) => [...db].filter(([k]) => k.startsWith(`rp/${p}/`)).map(([, v]) => structuredClone(v)),
    getNews: async () => null,
    saveNews: async () => {},
  },
});

const ROLES = [{ id: 'panda', name: 'Panda', mentionable: false }, { id: 'friends', name: 'Friends' }, { id: 'officer', name: 'Officer' }];
const MEMBERS = [
  { user: { id: 'u1', username: 'plausz' }, nick: 'Plausz', roles: ['panda', 'officer'] },
  { user: { id: 'u2', username: 'zulu' }, nick: 'Zulu', roles: ['panda'] },
  { user: { id: 'u3', username: 'haver' }, roles: ['friends'] },
  { user: { id: 'u4', username: 'lusta' }, nick: 'Lusta', roles: ['panda'] },
];
const posts = [];
let lastEdit = null;
let denyChannel = null;
globalThis.fetch = async (url, init = {}) => {
  const path = url.replace('https://discord.com/api/v10', '');
  const body = init.body ? JSON.parse(init.body) : null;
  if (path.endsWith('/roles')) return Response.json(ROLES);
  if (path.includes('/members?')) return Response.json(MEMBERS);
  if (path.startsWith('/webhooks/')) { lastEdit = body; return Response.json({}); }
  const cm = path.match(/^\/channels\/(\w+)\/messages$/);
  if (cm && init.method === 'POST') {
    if (cm[1] === denyChannel) return new Response('{"message":"Missing Access","code":50001}', { status: 403 });
    posts.push({ ch: cm[1], body });
    return Response.json({ id: `p${posts.length}` });
  }
  throw new Error(`unexpected ${init.method} ${path}`);
};

const { POST } = await import('../api/interactions.js');
const RP = await import('../lib/raidpoll.js');

function signed(payload) {
  const body = JSON.stringify(payload);
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = crypto.sign(null, Buffer.from(ts + body), privateKey).toString('hex');
  return new Request('https://x/api/interactions', { method: 'POST', body, headers: { 'x-signature-ed25519': sig, 'x-signature-timestamp': ts } });
}
const officer = { user: { id: 'u1', username: 'plausz' }, nick: 'Plausz', roles: ['panda', 'officer'], permissions: String(1 << 28) };
const zulu = { user: { id: 'u2', username: 'zulu' }, nick: 'Zulu', roles: ['panda'], permissions: '0' };
const as = (member, payload) => signed({ guild_id: 'g1', token: 'tok', channel_id: 'hirek', member, ...payload });
const send = async (req) => (await POST(req)).json();
const drain = async () => { while (pending.length) await pending.shift(); };
const comps = (msg) => msg.components.flatMap((r) => r.components);
const byPrefix = (msg, p) => comps(msg).find((c) => c.custom_id?.startsWith(p));
const click = (member, custom_id, values, ephemeral = true) => as(member, { type: 3, data: { custom_id, values }, message: { flags: ephemeral ? 64 : 0 } });

test('állapot: kódolás ↔ visszafejtés, hibás állapot', () => {
  const st = { day: 3, nights: 2, rs: 'o', days: [{ f: 8, t: 14 }, 'no', null, { f: 2, t: null }, { f: null, t: 20 }, 'no', null], name: 'Plausz Legendaddy' };
  const s = RP.encodeState(st);
  assert.ok(`rp:s:${s}`.length <= 100, 'belefér a 100 karakteres custom_id-be');
  assert.deepEqual(RP.decodeState(s), st);
  assert.equal(RP.decodeState('9xx'), null);
  assert.equal(RP.decodeState('000-a____________'), null);
  assert.equal(RP.timeLabel(0), '16:00');
  assert.equal(RP.timeLabel(9), '20:30');
  assert.equal(RP.timeLabel(16), '00:00');
  assert.equal(RP.timeLabel(20), '02:00');
});

test('panel: csak officer teheti ki; Panda ping, gombok; jogosultsághiba érthető üzenettel', async () => {
  const cmd = (member, options) => as(member, { type: 2, data: { name: 'raidido', options: [{ type: 1, name: 'panel', options }] } });
  let r = await send(cmd(zulu, []));
  assert.match(r.data.content, /Officer/);

  r = await send(cmd(officer, [{ name: 'hatarido', value: ' december 10. (szerda) ' }]));
  assert.deepEqual(r, { type: 5, data: { flags: 64 } });
  await drain();
  const panel = posts.at(-1);
  assert.equal(panel.ch, 'hirek');
  assert.equal(panel.body.content, '<@&panda>');
  assert.deepEqual(panel.body.allowed_mentions, { parse: [], roles: ['panda'] });
  assert.match(panel.body.embeds[0].description, /main és offspeccel/);
  assert.match(panel.body.embeds[0].description, /Határidő: december 10\. \(szerda\)/);
  assert.match(panel.body.embeds[0].description, /<#roster>/);
  assert.deepEqual(panel.body.components[0].components.map((b) => b.custom_id), ['rp:open', 'menu:home', 'rp:r']);
  assert.match(lastEdit.content, /új felmérés/);
  assert.match(lastEdit.content, /nem megemlíthető/);
  const pollId = db.get('cfg').raidPoll.id;

  // újra kitéve ping nélkül: ugyanaz a felmérés folytatódik
  r = await send(cmd(officer, [{ name: 'ping', value: false }]));
  await drain();
  assert.equal(posts.at(-1).body.content, '');
  assert.deepEqual(posts.at(-1).body.allowed_mentions.roles, []);
  assert.equal(db.get('cfg').raidPoll.id, pollId);
  assert.equal(db.get('cfg').raidPoll.deadline, 'december 10. (szerda)');
  assert.equal(db.get('cfg').raidPoll.panels.length, 2);
  assert.match(lastEdit.content, /korábbi folytatása/);

  denyChannel = 'hirek';
  await send(cmd(officer, []));
  await drain();
  assert.match(lastEdit.content, /nincs joga írni/);
  denyChannel = null;
});

test('kitöltés: rosterből előtöltött név, nap → kezdés → vége, nem érek rá, másolás, beküldés', async () => {
  db.set('m/u2', { userId: 'u2', main: { role: 'H', cls: 5, spec: 2, off: 0, name: 'Zug Zugson' }, alts: [] });
  let r = await send(click(zulu, 'rp:open', undefined, false));
  assert.deepEqual(r, { type: 5, data: { flags: 64 } }, 'a nyilvános panelről új, csak a kitöltőnek látható üzenet');
  await drain();
  let msg = lastEdit;
  assert.match(msg.embeds[0].description, /\*\*Karakter:\*\* Zug Zugson/);
  assert.match(msg.embeds[0].description, /Határidő/);
  assert.equal(msg.components.length, 5, 'Discord: legfeljebb 5 sor');
  assert.ok(byPrefix(msg, 'rp:s:').disabled, 'hiányos kitöltésnél a Beküldés tiltva');
  assert.match(byPrefix(msg, 'rp:s:').label, /7 nap, esték száma/);

  // Hétfő 20:30–00:00 → automatikusan a keddre lép
  r = await send(click(zulu, byPrefix(msg, 'rp:f:').custom_id, ['9']));
  assert.equal(r.type, 7);
  r = await send(click(zulu, byPrefix(r.data, 'rp:t:').custom_id, ['16']));
  let st = RP.decodeState(byPrefix(r.data, 'rp:s:').custom_id.slice(5));
  assert.deepEqual(st.days[0], { f: 9, t: 16 });
  assert.equal(st.day, 1);
  assert.match(r.data.embeds[0].description, /Hétfő:\*\* 20:30–00:00/);

  // a vége nem lehet a kezdés előtt
  r = await send(click(zulu, byPrefix(r.data, 'rp:f:').custom_id, ['10']));
  const bad = await send(click(zulu, byPrefix(r.data, 'rp:t:').custom_id.replace(/^rp:t:/, 'rp:t:'), ['8']));
  assert.match(bad.data.embeds[0].description, /a kezdés után/);
  r = await send(click(zulu, byPrefix(r.data, 'rp:t:').custom_id, ['16']));
  // szerda: nem ér rá
  r = await send(click(zulu, byPrefix(r.data, 'rp:x:').custom_id));
  st = RP.decodeState(byPrefix(r.data, 'rp:s:').custom_id.slice(5));
  assert.equal(st.days[2], 'no');
  assert.equal(st.day, 3);
  // vissza a hétfőre, másolás a még üres napokra (csüt, pén, szo, vas)
  r = await send(click(zulu, byPrefix(r.data, 'rp:d:').custom_id, ['0']));
  r = await send(click(zulu, byPrefix(r.data, 'rp:c:').custom_id));
  st = RP.decodeState(byPrefix(r.data, 'rp:s:').custom_id.slice(5));
  assert.deepEqual(st.days, [{ f: 9, t: 16 }, { f: 10, t: 16 }, 'no', { f: 9, t: 16 }, { f: 9, t: 16 }, { f: 9, t: 16 }, { f: 9, t: 16 }]);
  // vasárnap: nem
  r = await send(click(zulu, byPrefix(r.data, 'rp:d:').custom_id, ['6']));
  r = await send(click(zulu, byPrefix(r.data, 'rp:x:').custom_id));
  assert.ok(byPrefix(r.data, 'rp:s:').disabled);
  r = await send(click(zulu, byPrefix(r.data, 'rp:n:').custom_id, ['2']));
  const submit = byPrefix(r.data, 'rp:s:');
  assert.equal(submit.disabled, false);
  assert.equal(submit.label, 'Beküldés');

  // beküldés → mentés
  r = await send(click(zulu, submit.custom_id));
  assert.equal(r.type, 6);
  await drain();
  assert.match(lastEdit.embeds[0].description, /Elmentve/);
  const pollId = db.get('cfg').raidPoll.id;
  const saved = db.get(`rp/${pollId}/u2`);
  assert.equal(saved.name, 'Zug Zugson');
  assert.equal(saved.nights, 2);
  assert.equal(saved.days[6], 'no');

  // újranyitás: a mentett válasz töltődik be
  await send(click(zulu, 'rp:open', undefined, false));
  await drain();
  assert.match(lastEdit.embeds[0].description, /Már kitöltötted/);
  assert.equal(byPrefix(lastEdit, 'rp:s:').disabled, false);
});

test('karakternév: kötelező, modal, csak teljes név; roster-figyelmeztetés', async () => {
  const lusta = { user: { id: 'u4', username: 'lusta' }, nick: 'Lusta', roles: ['panda'], permissions: '0' };
  await send(click(lusta, 'rp:open', undefined, false));
  await drain();
  assert.match(lastEdit.embeds[0].description, /rosterben még nincs mained/);
  assert.match(lastEdit.embeds[0].description, /add meg a teljes neved/);
  assert.match(byPrefix(lastEdit, 'rp:s:').label, /karakternév/);
  const r = await send(click(lusta, byPrefix(lastEdit, 'rp:e:').custom_id));
  assert.equal(r.type, 9);
  const modalId = r.data.custom_id;
  const modal = (v) => as(lusta, { type: 5, data: { custom_id: modalId, components: [{ type: 1, components: [{ type: 4, custom_id: 'name', value: v }] }] }, message: { flags: 64 } });
  let m = await send(modal('Lusta'));
  assert.equal(m.type, 7);
  assert.match(m.data.embeds[0].description, /nem teljes karakternév/);
  m = await send(modal('  Lusta   Lajos|: '));
  assert.match(m.data.embeds[0].description, /\*\*Karakter:\*\* Lusta Lajos/);

  db.set('m/u4', { userId: 'u4', main: { role: 'D', cls: 7, spec: 0, off: null, name: 'Lusta Lajos' }, alts: [] });
  await send(click(lusta, 'rp:open', undefined, false));
  await drain();
  assert.match(lastEdit.embeds[0].description, /nincs offspec/);
});

test('eredmény: csak officer; legjobb ablak naponként, szerepbontás, hiányzó Pandák', async () => {
  const pollId = db.get('cfg').raidPoll.id;
  db.set('m/u1', { userId: 'u1', main: { role: 'T', cls: 0, spec: 2, off: 1, name: 'Lewarrina Tankos' }, alts: [] });
  db.set(`rp/${pollId}/u1`, { userId: 'u1', name: 'Lewarrina Tankos', nights: 3, days: [{ f: 8, t: 16 }, 'no', { f: 10, t: 18 }, 'no', 'no', 'no', 'no'] });
  db.set(`rp/${pollId}/u3`, { userId: 'u3', name: 'Haver Kozos', nights: 1, days: [{ f: 6, t: 12 }, 'no', 'no', 'no', 'no', 'no', 'no'] });

  let r = await send(click(zulu, 'rp:r', undefined, false));
  assert.match(r.data.content, /csak Officer/);
  r = await send(click(officer, 'rp:r', undefined, false));
  assert.equal(r.type, 5);
  await drain();
  const d = lastEdit.embeds[0].description;
  assert.match(d, /\*\*3 kitöltő\*\* \(Panda 2, egyéb rang 1\)/);
  // hétfő: u1 (20:00–00:00) és u2 (20:30–00:00) 3 órára 20:30-tól; u3 (19:00–22:00) 3 órára csak 19:00-kor → 2 fő Pandával
  // szerep: u1 Prot Warrior (off Fury), u2 Resto Shaman (off Elemental)
  assert.match(d, /\*\*Hétfő\*\* 20:30–23:30 · \*\*2 fő\*\* \(Panda 2\) · 🛡️1 💚1 🗡️0\(\+2 off\)/);
  assert.match(d, /\*\*Szerda\*\* 21:00–00:00 · \*\*1 fő\*\*/);
  assert.match(d, /\*\*Vasárnap\*\* – senki nem ér rá 3 órán át/);
  assert.match(d, /2 este: \*\*1\*\*/);
  assert.match(d, /Még nem töltötte ki \(Panda, 1\):\*\* Lusta/);
  assert.match(d, /```\nKezdés/);
});

test('RAIDPOLL_HOURS: az ablak hossza állítható', () => {
  const answers = [{ rank: 'Panda', days: [{ f: 6, t: 10 }, null, null, null, null, null, null] }];
  assert.equal(RP.bestWindows(answers, 3)[0].best, null);
  assert.equal(RP.bestWindows(answers, 2)[0].best.s, 6);
  process.env.RAIDPOLL_HOURS = '2';
  assert.equal(RP.raidHours(), 2);
  process.env.RAIDPOLL_HOURS = 'x';
  assert.equal(RP.raidHours(), 3);
  delete process.env.RAIDPOLL_HOURS;
});
