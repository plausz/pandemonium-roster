import { dc, APP_ID, GUILD_ID } from '../lib/discord.js';
import { managedRoleMap } from '../lib/roles.js';
import { publishRoster } from '../lib/roster.js';
import { publishTgfPanel, prepareArchive } from '../lib/tgf.js';

// Egyszeri / ismételhető beállítás: regisztrálja a /karakter parancsot és kiteszi (vagy frissíti) a roster üzenetet.
// Hívás: GET /api/setup (ha SETUP_SECRET be van állítva: /api/setup?secret=<SETUP_SECRET>).
// Idempotens: újra meghívva csak felülírja ugyanazt a parancsot és frissíti ugyanazt a roster üzenetet.
export async function GET(request) {
  const url = new URL(request.url);
  if (process.env.SETUP_SECRET && url.searchParams.get('secret') !== process.env.SETUP_SECRET) {
    return new Response('unauthorized', { status: 401 });
  }
  const report = {};
  const commands = await dc('PUT', `/applications/${APP_ID()}/guilds/${GUILD_ID()}/commands`, [
    {
      name: 'karakter',
      description: 'Add meg vagy módosítsd a main és alt karaktered (szerep, class, spec, offspec)',
      type: 1,
      dm_permission: false,
    },
    // Officereknek (Rangok kezelése jog): más tag roster-adatainak megadása / módosítása.
    {
      name: 'roster-admin',
      description: 'Egy tag roster-adatainak megadása vagy módosítása (officereknek)',
      type: 1,
      dm_permission: false,
      default_member_permissions: String(1 << 28),
      options: [{ type: 6, name: 'tag', description: 'Akinek a karaktereit szerkeszted', required: true }],
    },
    // Officereknek: a Blizzard guild-listából a rosterben nem szereplő karakterek hozzárendelése tagokhoz.
    {
      name: 'parositas',
      description: 'Guildkarakterek párosítása tagokhoz, emlékeztető a ki nem töltötteknek (officereknek)',
      type: 1,
      dm_permission: false,
      default_member_permissions: String(1 << 28),
      options: [{ type: 3, name: 'nev', description: 'Keresés a karakternevek között (névrészlet, ékezet nélkül is)', required: false, max_length: 40 }],
    },
    // Officereknek: raid-időpont felmérés (panel kitétele Panda pinggel, eredmény).
    {
      name: 'raidido',
      description: 'Raid-időpont felmérés: panel kitétele, eredmény (officereknek)',
      type: 1,
      dm_permission: false,
      default_member_permissions: String(1 << 28),
      options: [
        {
          type: 1,
          name: 'panel',
          description: 'A felmérés paneljének kitétele ebbe a csatornába',
          options: [
            { type: 5, name: 'ping', description: 'A Panda rang megpingelése (alapértelmezés: igen)', required: false },
            { type: 3, name: 'hatarido', description: 'Határidő szövegesen, pl. december 10. (szerda)', required: false, max_length: 60 },
            { type: 5, name: 'uj', description: 'Új felmérés indítása: a korábbi válaszok nem számítanak (alapértelmezés: nem)', required: false },
          ],
        },
        { type: 1, name: 'eredmeny', description: 'A felmérés összesítése (csak neked látszik)' },
      ],
    },
    // Ugyanez jobb klikkel: tag → Alkalmazások → Roster szerkesztése
    { name: 'Roster szerkesztése', type: 2, dm_permission: false, default_member_permissions: String(1 << 28) },
  ]);
  report.commands = commands.map((c) => c.name);

  const map = await managedRoleMap();
  report.missingRoles = Object.entries(map).filter(([, id]) => !id).map(([k]) => k);

  report.rosterMessageId = await publishRoster();
  // Tagfelvételi panel (csak ha TGF_CHANNEL_ID be van állítva); a hiányzó rangokat névvel jelzi.
  report.tgf = await publishTgfPanel().catch((e) => ({ error: e.message }));
  // Archívum: ha a TGF napló-csatorna fórum, létrehozza a „Felvettük” / „Nem vettük fel” címkéket.
  if (report.tgf?.enabled) report.tgf.archive = await prepareArchive().catch((e) => ({ error: e.message }));
  return Response.json(report);
}
