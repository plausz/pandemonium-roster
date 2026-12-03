import { ROLES, ROLE_ORDER, CLASSES, isFullName } from './data.js';
import { dc, guildRoles, displayName } from './discord.js';
import { getConfig, saveConfig, getMember, getPollAnswer, savePollAnswer, allPollAnswers } from './store.js';
import { normalize } from './wizard.js';
import { rosterState } from './roster.js';

// --- Raid-időpont felmérés ---
// Officer: `/raidido panel` → a csatornába kerül egy panel (Panda pinggel), rajta:
//   🗓️ Ráérés megadása – a kitöltő felület (csak a kitöltő látja),
//   ⚔️ Roster kitöltése – a megszokott /karakter felület,
//   📊 Eredmény – csak Officernek.
// A kitöltés állapota (napok, idők, név) a gombok/menük custom_id-jében utazik, így kattintásonként nincs Blob-írás;
// csak a Beküldés ment (raidpoll/<felmérés>/<tag>.json).

const EPHEMERAL = 64;
const GOLD = 0xedb443;
export const DAYS = ['Hétfő', 'Kedd', 'Szerda', 'Csütörtök', 'Péntek', 'Szombat', 'Vasárnap'];

// Időpontok félórás lépésben: k = 0 → 16:00, k = 20 → 02:00 (másnap).
const K_MAX = 20;
export const timeLabel = (k) => `${String((16 + Math.floor(k / 2)) % 24).padStart(2, '0')}:${k % 2 ? '30' : '00'}`;
export const FROM_KS = Array.from({ length: 11 }, (_, i) => i + 2); // 17:00 … 22:00
const TO_DEFAULT_FIRST = 6; // 19:00, ha még nincs kezdés
const NIGHTS = ['1', '2', '3', '4'];
const nightsLabel = (n) => (n === 4 ? '4 vagy több este' : `${n} este`);
export const raidHours = () => {
  const h = Number(process.env.RAIDPOLL_HOURS);
  return h >= 1 && h <= 5 ? h : 3;
};

// --- Állapot ↔ custom_id ---
// <nap 0-6><esték 0-4><roster jelző><7 × 2 karakter>[|név]
// Naponként: "__" = még nincs megadva, "--" = nem ér rá, egyébként kezdés + vége (a = 16:00, b = 16:30 …; "_" = hiányzik).
// Roster jelző: 0 = rendben, m = nincs main, n = a mainnek nincs teljes neve, o = nincs offspec.
const kChar = (k) => (k == null ? '_' : String.fromCharCode(97 + k));
const charK = (c) => (c === '_' ? null : c.charCodeAt(0) - 97);

export function encodeState(st) {
  const days = st.days.map((d) => (d === 'no' ? '--' : d ? kChar(d.f) + kChar(d.t) : '__')).join('');
  return `${st.day}${st.nights}${st.rs}${days}${st.name ? `|${st.name}` : ''}`;
}

export function decodeState(s) {
  const m = /^([0-6])([0-4])([0mno])((?:[a-u_-]{2}){7})(?:\|(.{1,40}))?$/u.exec(s ?? '');
  if (!m) return null;
  const days = [];
  for (let i = 0; i < 7; i++) {
    const pair = m[4].slice(i * 2, i * 2 + 2);
    if (pair === '__') days.push(null);
    else if (pair === '--') days.push('no');
    else if (pair.includes('-')) return null;
    else days.push({ f: charK(pair[0]), t: charK(pair[1]) });
  }
  return { day: Number(m[1]), nights: Number(m[2]), rs: m[3], days, name: m[5] ?? null };
}

const dayDone = (d) => d === 'no' || (d && d.f != null && d.t != null);
const dayText = (d) => {
  if (d === 'no') return 'nem érek rá';
  if (!d) return 'még nincs megadva';
  return `${d.f != null ? timeLabel(d.f) : '?'}–${d.t != null ? timeLabel(d.t) : '?'}`;
};
const dayIcon = (d) => (d === 'no' ? '❌' : dayDone(d) ? '✅' : '⬜');

export function missingParts(st) {
  const out = [];
  const days = st.days.filter((d) => !dayDone(d)).length;
  if (days) out.push(`${days} nap`);
  if (!st.nights) out.push('esték száma');
  if (!isFullName(st.name)) out.push('karakternév');
  return out;
}

// A következő még ki nem töltött nap (a mostani után, körbe), különben marad a mostani.
function advance(st) {
  for (let s = 1; s <= 7; s++) {
    const d = (st.day + s) % 7;
    if (!dayDone(st.days[d])) return { ...st, day: d };
  }
  return st;
}

const row = (...components) => ({ type: 1, components });
const button = (custom_id, label, style = 2, emoji, disabled = false) => ({ type: 2, custom_id, label: label.slice(0, 80), style, disabled, ...(emoji ? { emoji: { name: emoji } } : {}) });
const select = (custom_id, placeholder, options) => row({ type: 3, custom_id, placeholder: placeholder.slice(0, 150), min_values: 1, max_values: 1, options: options.slice(0, 25) });

const ROSTER_NOTES = {
  m: '⚠️ **A rosterben még nincs mained.** A panel **⚔️ Roster kitöltése** gombjával (vagy `/karakter`) add meg main és offspeccel, teljes karakternévvel.',
  n: '⚠️ A roster mainedhez nincs teljes karakternév. A panel **⚔️ Roster kitöltése** gombjával add meg.',
  o: 'ℹ️ A roster mainednél nincs offspec. Ha más szerepben is tudsz játszani, add meg a panel **⚔️ Roster kitöltése** gombjával.',
};

// A kitöltő felület (csak a kitöltő látja). A Discord egy üzenetben legfeljebb 5 komponens-sort enged:
// napválasztó · kezdés · vége · esték száma · gombok.
export function formMessage(st, note = '') {
  const id = (a) => `rp:${a}:${encodeState(st)}`;
  const cur = st.days[st.day];
  const dayName = DAYS[st.day];
  const missing = missingParts(st);
  const lines = [
    note ? `${note}\n` : '',
    isFullName(st.name) ? `**Karakter:** ${st.name}` : '⚠️ **Karakter:** _add meg a teljes neved (Név Vezetéknév) – ✏️ Karakternév gomb_',
    ROSTER_NOTES[st.rs] ?? '',
    '',
    ...DAYS.map((n, i) => `${i === st.day ? '▶️' : dayIcon(st.days[i])} **${n}:** ${dayText(st.days[i])}`),
    '',
    `**Hetente:** ${st.nights ? nightsLabel(st.nights) : '_még nincs megadva_'}`,
    '',
    '_Válassz napot, alatta add meg, mikortól és meddig érsz rá, vagy nyomd meg a **Nem érek rá** gombot. Egy nap után a következő üres napra lépünk. A **Másolás** a kiválasztott nap idejét beírja a még üres napokra._',
  ];
  const fromOpts = FROM_KS.map((k) => ({ label: timeLabel(k), value: String(k), default: cur?.f === k }));
  const toFirst = cur?.f != null ? cur.f + 1 : TO_DEFAULT_FIRST;
  const toOpts = [];
  for (let k = toFirst; k <= K_MAX; k++) toOpts.push({ label: timeLabel(k), value: String(k), default: cur?.t === k, ...(k >= 16 ? { description: 'éjfél után' } : {}) });
  return {
    flags: EPHEMERAL,
    content: '',
    embeds: [{ title: '🗓️ Ráérésed – raid-időpont felmérés', color: GOLD, description: lines.filter((l, i, a) => l !== '' || (a[i - 1] ?? '') !== '').join('\n') }],
    components: [
      select(id('d'), 'Nap kiválasztása', DAYS.map((n, i) => ({ label: n, value: String(i), description: dayText(st.days[i]), emoji: { name: dayIcon(st.days[i]) }, default: i === st.day }))),
      select(id('f'), `${dayName} – mikortól érsz rá?`, fromOpts),
      select(id('t'), `${dayName} – meddig érsz rá?`, toOpts),
      select(id('n'), 'Hetente hány estét raidelnél?', NIGHTS.map((n) => ({ label: nightsLabel(Number(n)), value: n, default: st.nights === Number(n) }))),
      row(
        button(id('x'), `${dayName}: nem érek rá`, 4, '❌'),
        button(id('c'), 'Másolás az üres napokra', 2, '📋', !(cur && cur !== 'no' && dayDone(cur)) || st.days.every(dayDone)),
        button(id('e'), 'Karakternév', 2, '✏️'),
        button(id('s'), missing.length ? `Beküldés (hiányzik: ${missing.join(', ')})` : 'Beküldés', 3, '✅', missing.length > 0),
      ),
    ],
  };
}

export function nameModal(st) {
  return {
    custom_id: `rp:m:${encodeState(st)}`,
    title: 'Karaktered teljes neve',
    components: [row({ type: 4, custom_id: 'name', label: 'Név Vezetéknév (a mained, amivel raidelnél)', style: 1, required: true, min_length: 5, max_length: 32, ...(st.name ? { value: st.name } : {}) })],
  };
}

export const cleanName = (s) => (s ?? '').replace(/[|:]/g, '').trim().split(/\s+/).filter(Boolean).join(' ').slice(0, 32);

// Egy kattintás a kitöltő felületen (az állapot a custom_id-ben). Visszaad: { update } vagy { modal } vagy { save: st }.
export function handleFormAction(action, stateStr, value) {
  const st = decodeState(stateStr);
  if (!st) return { update: errorMessage('A felmérés felülete elavult. Nyisd meg újra a panel 🗓️ Ráérés megadása gombjával.') };
  const days = [...st.days];
  const cur = days[st.day];
  const v = value != null ? Number(value) : null;
  switch (action) {
    case 'd':
      if (!(v >= 0 && v <= 6)) break;
      return { update: formMessage({ ...st, day: v }) };
    case 'f': {
      if (!FROM_KS.includes(v)) break;
      const t = cur && cur !== 'no' && cur.t != null && cur.t > v ? cur.t : null;
      days[st.day] = { f: v, t };
      const next = { ...st, days };
      return { update: formMessage(dayDone(days[st.day]) ? advance(next) : next) };
    }
    case 't': {
      if (!(v >= 1 && v <= K_MAX)) break;
      const f = cur && cur !== 'no' ? cur.f : null;
      if (f != null && v <= f) return { update: formMessage(st, '⚠️ A vége legyen a kezdés után.') };
      days[st.day] = { f, t: v };
      const next = { ...st, days };
      return { update: formMessage(dayDone(days[st.day]) ? advance(next) : next) };
    }
    case 'x':
      days[st.day] = 'no';
      return { update: formMessage(advance({ ...st, days })) };
    case 'c': {
      if (!(cur && cur !== 'no' && dayDone(cur))) return { update: formMessage(st, '⚠️ Előbb add meg a kiválasztott nap kezdését és végét.') };
      const filled = days.map((d) => (d ? d : { ...cur }));
      return { update: formMessage({ ...st, days: filled }, `📋 ${dayText(cur)} bemásolva a még üres napokra – a kivételeket javítsd.`) };
    }
    case 'n':
      if (!(v >= 1 && v <= 4)) break;
      return { update: formMessage({ ...st, nights: v }) };
    case 'e':
      return { modal: nameModal(st) };
    case 'm': {
      const name = cleanName(value);
      if (!isFullName(name)) return { update: formMessage(st, `⚠️ „${name}” nem teljes karakternév. Add meg így: **Név Vezetéknév**.`) };
      return { update: formMessage({ ...st, name }) };
    }
    case 's':
      if (missingParts(st).length) return { update: formMessage(st, `⚠️ Még hiányzik: ${missingParts(st).join(', ')}.`) };
      return { save: st };
  }
  return { update: formMessage(st, '⚠️ Érvénytelen választás.') };
}

export function errorMessage(text) {
  return { flags: EPHEMERAL, content: '', embeds: [{ title: 'Hiba', description: text, color: 0xed4245 }], components: [] };
}

// --- Megnyitás (tárolt válasz + roster alapján) ---
function rosterFlag(rec) {
  if (!rec?.main) return 'm';
  if (!isFullName(rec.main.name)) return 'n';
  if (rec.main.off == null) return 'o';
  return '0';
}

export async function openForm(userId) {
  const cfg = await getConfig();
  const poll = cfg.raidPoll;
  if (!poll?.id) return errorMessage('Jelenleg nincs aktív raid-időpont felmérés.');
  const [answer, rec] = await Promise.all([getPollAnswer(poll.id, userId), getMember(userId).then(normalize)]);
  const name = answer?.name ?? (isFullName(rec?.main?.name) ? cleanName(rec.main.name) : null);
  const days = answer?.days?.length === 7 ? answer.days.map((d) => (d === 'no' ? 'no' : d ? { f: d.f, t: d.t } : null)) : Array(7).fill(null);
  const st = { day: 0, nights: answer?.nights ?? 0, rs: rosterFlag(rec), days, name };
  const first = days.findIndex((d) => !dayDone(d));
  const note = answer ? `Már kitöltötted (${new Date(answer.updatedAt).toLocaleString('hu-HU', { timeZone: 'Europe/Budapest' })}). Módosíthatod, aztán küldd be újra.` : '';
  return formMessage({ ...st, day: first >= 0 ? first : 0 }, [note, poll.deadline ? `⏰ Határidő: **${poll.deadline}**` : ''].filter(Boolean).join('\n'));
}

export async function saveForm(member, st) {
  const cfg = await getConfig();
  const poll = cfg.raidPoll;
  if (!poll?.id) return errorMessage('Jelenleg nincs aktív raid-időpont felmérés, a válaszod nem mentettem.');
  await savePollAnswer(poll.id, {
    userId: member.user.id,
    discordName: displayName(member),
    name: st.name,
    days: st.days.map((d) => (d === 'no' ? 'no' : { f: d.f, t: d.t })),
    nights: st.nights,
  });
  return formMessage(st, '✅ **Elmentve, köszönjük!** A határidőig bármikor módosíthatod: a panel 🗓️ gombjával újra megnyílik.');
}

// --- Panel ---
const norm = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

export function panelPayload({ deadline, pingRoleId } = {}) {
  const roster = process.env.ROSTER_CHANNEL_ID ? `<#${process.env.ROSTER_CHANNEL_ID}>` : '#roster';
  return {
    content: pingRoleId ? `<@&${pingRoleId}>` : '',
    allowed_mentions: { parse: [], roles: pingRoleId ? [pingRoleId] : [] },
    embeds: [{
      title: '🗓️ Raid-időpont felmérés',
      color: GOLD,
      description: [
        'A raidek indulása előtt közösen döntünk a raid-napokról és az időpontról. Ehhez **két dolgot** kérünk mindenkitől, aki raidelne:',
        '',
        `**1. Roster** – a **⚔️ Roster kitöltése** gombbal (vagy \`/karakter\`, vagy a ${roster} ✏️ gombjával) add meg a mained **main és offspeccel**, a karakter **teljes nevével** (Név Vezetéknév). Ha már megadtad, nézd át, hogy az offspec és a név megvan-e. Az altjaidat is felveheted.`,
        '',
        '**2. Ráérés** – a **🗓️ Ráérés megadása** gombbal a hét minden napjára add meg, mikortól meddig érsz rá (magyar idő szerint), vagy jelöld, hogy aznap nem. Azt is, hetente hány estét raidelnél.',
        '',
        deadline ? `⏰ **Határidő: ${deadline}**` : '',
        'A válaszaidat bármikor módosíthatod: nyomd meg újra a gombot. A kitöltő felületet csak te látod, az Officerek az összesítést látják.',
      ].filter((l, i, a) => l !== '' || (a[i - 1] ?? '') !== '').join('\n'),
    }],
    components: [row(
      button('rp:open', 'Ráérés megadása', 1, '🗓️'),
      button('menu:home', 'Roster kitöltése', 2, '⚔️'),
      button('rp:r', 'Eredmény (Officer)', 2, '📊'),
    )],
  };
}

// Kiteszi a panelt a megadott csatornába. Új felmérés: ha még nincs, vagy fresh = true.
export async function publishRaidPanel({ channelId, deadline, ping = true, fresh = false }) {
  const cfg = await getConfig();
  let poll = cfg.raidPoll;
  if (!poll?.id || fresh) poll = { id: new Date().toISOString().slice(0, 16).replace(/[-:T]/g, ''), createdAt: new Date().toISOString(), panels: [] };
  if (deadline) poll = { ...poll, deadline };
  const pandaRole = ping ? (await guildRoles()).find((r) => norm(r.name) === 'panda') : null;
  const pingRoleId = pandaRole?.id ?? null;
  const msg = await dc('POST', `/channels/${channelId}/messages`, panelPayload({ deadline: poll.deadline, pingRoleId }));
  poll = { ...poll, panels: [...(poll.panels ?? []), { channelId, messageId: msg.id }] };
  await saveConfig({ ...cfg, raidPoll: poll });
  return { pollId: poll.id, messageId: msg.id, pingRoleId, mentionable: !!pandaRole?.mentionable, fresh: poll.panels.length === 1 };
}

// --- Eredmény (Officer) ---
const offRole = (ch) => (ch?.off != null ? CLASSES[ch.cls].specs[ch.off][1] : null);

export function bestWindows(answers, hours = raidHours()) {
  const L = hours * 2;
  return DAYS.map((_, d) => {
    let best = null;
    const grid = [];
    for (const s of FROM_KS) {
      if (s + L > K_MAX) { grid.push(null); continue; }
      const who = answers.filter((a) => {
        const v = a.days?.[d];
        return v && v !== 'no' && v.f <= s && v.t >= s + L;
      });
      grid.push(who.length);
      const pandas = who.filter((a) => a.rank === 'Panda').length;
      if (!best || who.length > best.who.length || (who.length === best.who.length && pandas > best.pandas)) best = { s, who, pandas };
    }
    return { day: d, best: best?.who.length ? best : null, grid };
  });
}

export async function pollResults() {
  const cfg = await getConfig();
  const poll = cfg.raidPoll;
  if (!poll?.id) return errorMessage('Még nem volt raid-időpont felmérés (`/raidido panel`).');
  const [answers, state] = await Promise.all([allPollAnswers(poll.id), rosterState({ guild: null })]);
  const { byId, rankOf, rows } = state;
  const mainOf = new Map(rows.map((r) => [r.userId, r.main]));
  const list = answers.filter((a) => byId.has(a.userId)).map((a) => ({ ...a, rank: rankOf(byId.get(a.userId)), main: mainOf.get(a.userId) ?? null }));
  const hours = raidHours();
  const res = bestWindows(list, hours);
  const pandaCount = list.filter((a) => a.rank === 'Panda').length;

  const roleLine = (who) => {
    const main = { T: 0, H: 0, D: 0 };
    const off = { T: 0, H: 0, D: 0 };
    let unknown = 0;
    for (const a of who) {
      if (!a.main) { unknown++; continue; }
      main[a.main.role]++;
      const o = offRole(a.main);
      if (o && o !== a.main.role) off[o]++;
    }
    return ROLE_ORDER.map((k) => `${ROLES[k].emoji}${main[k]}${off[k] ? `(+${off[k]} off)` : ''}`).join(' ') + (unknown ? ` ❔${unknown}` : '');
  };
  const dayLines = res.map(({ day, best }) => (best
    ? `**${DAYS[day]}** ${timeLabel(best.s)}–${timeLabel(best.s + hours * 2)} · **${best.who.length} fő** (Panda ${best.pandas}) · ${roleLine(best.who)}`
    : `**${DAYS[day]}** – senki nem ér rá ${hours} órán át`));

  // Rács: naponként, kezdési időpontonként, hányan érnek rá a teljes raid-ablakra.
  const header = 'Kezdés ' + FROM_KS.map((k) => (k % 2 ? ' ½' : timeLabel(k).slice(0, 2).padStart(2))).map((c) => c.padStart(3)).join('');
  const gridLines = res.map(({ day, grid }) => DAYS[day].slice(0, 3).padEnd(7) + grid.map((n) => (n == null ? '  ·' : String(n).padStart(3))).join(''));

  const nights = [1, 2, 3, 4].map((n) => `${nightsLabel(n)}: **${list.filter((a) => a.nights === n).length}**`).join(' · ');
  const answered = new Set(list.map((a) => a.userId));
  const missingPandas = [...byId.values()].filter((m) => rankOf(m) === 'Panda' && !answered.has(m.user.id)).map(displayName).sort((a, b) => a.localeCompare(b, 'hu'));
  const noMain = list.filter((a) => !a.main).length;

  const description = [
    `**${list.length} kitöltő** (Panda ${pandaCount}, egyéb rang ${list.length - pandaCount}). A raid-ablak **${hours} óra**: aki az egész ablakban ráér, az számít.`,
    '',
    '__Legjobb időpont naponként__',
    ...dayLines,
    '',
    `__Hányan érnek rá ${hours} órára, kezdési időpont szerint__`,
    '```',
    header,
    ...gridLines,
    '```',
    `__Hetente hány estét raidelne__\n${nights}`,
    noMain ? `\n❔ ${noMain} kitöltőnek nincs roster-mainje (szerep ismeretlen).` : '',
    missingPandas.length ? `\n**Még nem töltötte ki (Panda, ${missingPandas.length}):** ${missingPandas.join(', ')}`.slice(0, 1500) : '\n✅ Minden Panda kitöltötte.',
  ].filter((l) => l !== null).join('\n');
  return {
    flags: EPHEMERAL,
    content: '',
    embeds: [{
      title: '📊 Raid-időpont felmérés – eredmény',
      color: GOLD,
      description: description.slice(0, 4000),
      footer: { text: `Felmérés: ${poll.id}${poll.deadline ? ` · határidő: ${poll.deadline}` : ''} · szerep: a roster mainje (+ off: offspec)` },
    }],
    components: [],
  };
}
