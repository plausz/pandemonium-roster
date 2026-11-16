import { CLASSES, ROLES, ROLE_ORDER, NAME_MAX, classesForRole, specsFor, specLabel, describeChar, isFullName, classOptionEmoji } from './data.js';

// A varázsló állapota a gombok/menük custom_id-jében utazik, így lépések között nincs mit tárolni.
// Formátum: w:<slot>:<lépés>:<R>:<C>:<P>   slot: m = main, a0…a3 = altok
// A meglévő karakternév a lépések végén "|név" utótagként utazik, hogy a névmegadás ne igényeljen olvasást.

export const MAX_ALTS = 4;
const EPHEMERAL = 64;

export const slotLabel = (slot) => (slot === 'm' ? 'Main' : `Alt ${Number(slot.slice(1)) + 1}`);
export const isSlot = (slot) => slot === 'm' || new RegExp(`^a[0-${MAX_ALTS - 1}]$`).test(slot);

const row = (...components) => ({ type: 1, components });
const button = (custom_id, label, style = 2, emoji, disabled = false) => ({ type: 2, custom_id, label, style, disabled, ...(emoji ? { emoji: { name: emoji } } : {}) });
const select = (custom_id, placeholder, options) => row({ type: 3, custom_id, placeholder, min_values: 1, max_values: 1, options: options.slice(0, 25) });

function msg(title, description, components, color) {
  color ??= 0x2b7bb9;
  return { flags: EPHEMERAL, content: '', embeds: [{ title, description, color }], components };
}

// Régi (egy altos) rekordok átalakítása az új formára.
export function normalize(rec) {
  if (!rec) return null;
  const alts = Array.isArray(rec.alts) ? rec.alts.filter(Boolean) : rec.alt ? [rec.alt] : [];
  const { alt, ...rest } = rec;
  return { ...rest, alts: alts.slice(0, MAX_ALTS) };
}

// opts.admin = { name }: officer szerkeszti egy másik tag adatait.
export function homeMessage(rawRec, note, opts = {}) {
  const rec = normalize(rawRec);
  const admin = opts.admin;
  const hasMain = !!rec?.main;
  const alts = rec?.alts ?? [];
  const lines = [
    note ? `${note}\n` : '',
    `**Main:** ${hasMain ? describeChar(rec.main, { link: true }) : '_még nincs megadva_'}`,
    alts.length ? alts.map((a, i) => `**Alt ${i + 1}:** ${describeChar(a, { link: true })}`).join('\n') : '**Alt:** _nincs_',
    '',
    admin ? `🛠️ **Officer mód:** ${admin.name} adatait szerkeszted. A mentés az ő rangjait és a rostert módosítja.\n` : '',
    `A szerep- és class-rangjaidat a bot ez alapján állítja be. Legfeljebb ${MAX_ALTS} altot adhatsz meg. A karakter teljes neve (Név Vezetéknév) kötelező: a klán listájából választhatod ki, és a rosterben armory-link lesz belőle.`,
  ];
  const buttons = [button('w:m:start', hasMain ? 'Main módosítása' : 'Main megadása', 1, '⚔️')];
  if (hasMain) {
    buttons.push(button(`w:a${alts.length}:start`, `Alt hozzáadása (${alts.length}/${MAX_ALTS})`, 2, '➕', alts.length >= MAX_ALTS));
    buttons.push(button('menu:delall', admin ? 'Adatok törlése' : 'Adataim törlése', 4));
  }
  const components = [row(...buttons)];
  if (alts.length) {
    components.push(select('menu:alt', 'Alt módosítása vagy törlése…', alts.map((a, i) => ({
      label: `Alt ${i + 1}: ${CLASSES[a.cls].specs[a.spec][0]} ${CLASSES[a.cls].name}`.slice(0, 100),
      description: a.name ? a.name.slice(0, 100) : undefined,
      value: String(i),
      emoji: { name: ROLES[a.role].emoji },
    }))));
  }
  return msg(admin ? `🛠️ ${admin.name} karakterei` : '🐼 Karaktereid', lines.filter((l, i) => l !== '' || i === 3).join('\n'), components, admin ? 0xe67e22 : undefined);
}

export function altMessage(rec, i, opts = {}) {
  const alt = normalize(rec)?.alts?.[i];
  if (!alt) return homeMessage(rec, 'Ez az alt már nem létezik.', opts);
  return msg(`Alt ${i + 1}`, describeChar(alt), [
    row(button(`w:a${i}:start`, 'Módosítás', 1, '✏️'), button(`menu:delalt:${i}`, 'Törlés', 4, '🗑️'), button('menu:home', 'Vissza', 2)),
  ]);
}

export function confirmDeleteMessage() {
  return msg('Biztosan törlöd?', 'A main és az összes alt adatod törlődik a rosterből, és a bot leveszi rólad a szerep- és class-rangokat.', [
    row(button('menu:delall2', 'Igen, törlés', 4), button('menu:home', 'Mégse', 2)),
  ], 0xed4245);
}

export function stepRole(slot) {
  return msg(`${slotLabel(slot)} — 1/4: szerep`, 'Milyen szerepben szeretnél játszani ezzel a karakterrel?', [
    select(`w:${slot}:r`, 'Válassz szerepet', ROLE_ORDER.map((r) => ({ label: ROLES[r].label, value: r, emoji: { name: ROLES[r].emoji } }))),
    row(button('menu:home', 'Vissza', 2)),
  ]);
}

export function stepClass(slot, R) {
  return msg(`${slotLabel(slot)} — 2/4: class`, `Szerep: ${ROLES[R].emoji} ${ROLES[R].label}\nCsak azok a classok jelennek meg, amelyek ezt a szerepet tudják.`, [
    select(`w:${slot}:c:${R}`, 'Válassz classt', classesForRole(R).map((c) => ({ label: c.name, value: String(c.index) }))),
    row(button(`w:${slot}:start`, 'Vissza', 2)),
  ]);
}

export function stepSpec(slot, R, C) {
  const specs = specsFor(C, R);
  return msg(`${slotLabel(slot)} — 3/4: main spec`, `${ROLES[R].emoji} ${ROLES[R].label} · ${CLASSES[C].name}`, [
    select(`w:${slot}:p:${R}:${C}`, 'Válassz specet', specs.map((s) => ({ label: specLabel(C, s.index), value: String(s.index) }))),
    row(button(`w:${slot}:r2:${R}`, 'Vissza', 2)),
  ]);
}

export function stepOff(slot, R, C, P) {
  const options = specsFor(C)
    .filter((s) => s.index !== P)
    .map((s) => ({ label: specLabel(C, s.index), value: String(s.index), emoji: { name: ROLES[s.role].emoji } }));
  options.push({ label: 'Nincs offspec', value: 'x' });
  return msg(`${slotLabel(slot)} — 4/4: offspec`, `${ROLES[R].emoji} ${specLabel(C, P)} ${CLASSES[C].name}\nVan offspeced? (Nem kötelező.)`, [
    select(`w:${slot}:o:${R}:${C}:${P}`, 'Válassz offspecet', options),
    row(button(`w:${slot}:c2:${R}:${C}`, 'Vissza', 2)),
  ]);
}

export const cleanName = (name) => (name ? name.replace(/[|:]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '');

// A karakternév kötelező. Ha van Blizzard guild-adat, a választott class guildkarakterei közül lehet választani
// (opts.candidates: [{ name, slug, cls, level, ilvl }], legfeljebb 24 fér a menübe); ha nincs a listában, beírható.
export function stepFinish(slot, R, C, P, O, existingName, opts = {}) {
  const name = cleanName(existingName);
  const ch = { role: R, cls: C, spec: P, off: O === 'x' ? null : O, name: name || null };
  const key = `${slot}:${R}:${C}:${P}:${O}`;
  const cands = (opts.candidates ?? []).slice(0, 24);
  const lines = [
    describeChar(ch),
    '',
    cands.length
      ? `**Válaszd ki a karaktered a klán listájából** (${CLASSES[C].name}), vagy ha nincs benne, írd be a teljes nevét. A név kötelező.`
      : '**Add meg a karakter teljes nevét** (Név Vezetéknév). A név kötelező.',
    opts.note ? `\n${opts.note}` : '',
  ].filter((l, i) => l !== '' || i === 1);
  const components = [];
  if (cands.length) {
    components.push(select(`s:${key}`, 'Karakter kiválasztása a klán listájából…', cands.map((g) => ({
      label: g.name.slice(0, 100),
      description: `${CLASSES[g.cls]?.name ?? '?'} · ${g.level ?? '?'}. szint${g.ilvl ? ` · ilvl ${g.ilvl}` : ''}`.slice(0, 100),
      value: g.slug,
      emoji: classOptionEmoji(g.cls),
      ...(name && g.name.toLocaleLowerCase('hu') === name.toLocaleLowerCase('hu') ? { default: true } : {}),
    }))));
  }
  const buttons = [button(`n:${key}|${name}`, cands.length ? 'Nincs a listában – beírom' : name ? 'Név módosítása' : 'Karakternév megadása', cands.length ? 2 : 1, '📝')];
  if (isFullName(name)) buttons.push(button(`v:${key}|${name}`, `Mentés (${name})`.slice(0, 80), 3, '✅'));
  buttons.push(button(`w:${slot}:o2:${R}:${C}:${P}`, 'Vissza', 2));
  components.push(row(...buttons));
  return msg(`${slotLabel(slot)} — összegzés`, lines.join('\n'), components);
}

export function nameModal(key, slot, existingName) {
  const name = cleanName(existingName);
  return {
    custom_id: `m:${key}`,
    title: `${slotLabel(slot)} karakter neve`,
    components: [
      row({ type: 4, custom_id: 'name', style: 1, label: 'Karakternév: Név Vezetéknév (kötelező)', placeholder: 'pl. Plausz Pandemonium', required: true, min_length: 5, max_length: NAME_MAX, ...(name ? { value: name } : {}) }),
    ],
  };
}

// Hibás vagy foglalt név: üzenet újrapróbálással (a névablak újranyitása) és visszalépéssel.
export function nameErrorMessage(k, text) {
  return msg('Nem jó a karakternév', `${text}\n\nA Forever-karakterek neve két részből áll: **Név Vezetéknév** (pl. *Plausz Pandemonium*).`, [
    row(button(`n:${k.key}|${k.name ?? ''}`, 'Újra beírom', 1, '📝'), button(`w:${k.slot}:o2:${k.R}:${k.C}:${k.P}`, 'Vissza', 2)),
  ], 0xed4245);
}

export function loadingMessage() {
  return msg('Betöltés…', 'Egy pillanat.', []);
}

export function savingMessage() {
  return msg('Mentés…', 'Mentem az adataidat, beállítom a rangjaidat és frissítem a #roster csatornát.', []);
}

export function errorMessage(text) {
  return msg('Hiba történt', `${text}\n\nPróbáld újra, vagy szólj egy Officernek.`, [row(button('menu:home', 'Vissza', 2))], 0xed4245);
}

// "slot:R:C:P:O[|név]" kulcsból választás (ellenőrzéssel).
export function parseKey(parts) {
  const joined = parts.join(':');
  const [keyPart, name = ''] = joined.split('|');
  const [slot, R, Cs, Ps, Os] = keyPart.split(':');
  const C = Number(Cs);
  const P = Number(Ps);
  const O = Os === 'x' ? 'x' : Number(Os);
  const cls = CLASSES[C];
  if (!isSlot(slot) || !ROLES[R] || !cls || !cls.specs[P] || cls.specs[P][1] !== R) throw new Error('Érvénytelen választás');
  if (O !== 'x' && (!cls.specs[O] || O === P)) throw new Error('Érvénytelen offspec');
  return { slot, R, C, P, O, key: keyPart, name: cleanName(name) || null };
}
