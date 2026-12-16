# Pandemonium Bot (roster bot)

Discord-bot Vercelen (HTTP interactions, nincs állandóan futó folyamat). Élő cím: https://pandemonium-roster.vercel.app

- `/karakter` parancs vagy a #roster **✏️ gombja** → lépésenként: szerep → class (csak a szerephez illők) → main spec → offspec (opcionális) → **karakternév (kötelező)**: a Blizzard guild-listából választható (csak a választott class karakterei, amelyeket más tag még nem adott meg; a tag Discord-nevéhez illők elöl, legfeljebb 24 a menüben), vagy „Nincs a listában – beírom” gombbal beírható. Csak teljes „Név Vezetéknév” alakot fogad el, és ugyanazt a karaktert két tag nem adhatja meg. Ugyanígy **legfeljebb 4 alt** (➕ gomb; meglévő alt módosítása/törlése a lenyíló listából).
- Mentéskor a bot **beállítja a rangokat**: szerep-rang a main és az offspec alapján (🛡️ Tank / 💚 Healer / 🗡️ DPS), class-rang a main és az összes alt alapján. A klánrangokhoz (Panda, Friends…) nem nyúl.
- A **#roster** két üzenete minden mentéskor frissül: (1) Panda roster a mainekkel (és akik még nem töltötték ki) + **class-eloszlás** (mind a 9 class: darab, arány, sáv, Panda altok száma, hiányzó classok) + a többi rang statisztikája, (2) **Panda alt roster** szerepek szerint. A gombok (✏️, 🔄) az alt roster alatt vannak.
- **Class-színek:** a roster soraiban és a class-eloszlásban minden karakter előtt Blizzard class-színű kör áll. Ezek a bot saját (alkalmazás-) emojijai, a bot az első frissítéskor magától feltölti őket (`lib/png.js` rajzolja, `lib/emojis.js` tölti fel); amíg nincsenek meg, színes unicode jelek helyettesítik.
- **Blizzard guild-szinkron** (opcionális): ha a `BLIZZARD_CLIENT_ID` és `BLIZZARD_CLIENT_SECRET` be van állítva, a napi karbantartás, a `/api/cron` kézi hívása és a #roster 🔄 gombja (utóbbi legfeljebb 10 percenként) lekéri a Pändemonium guild tagjait és a karakterek szintjét / item levelét a hivatalos API-ból (`profile-forever-eu`). A rosterben a teljes névvel megadott karakterek mellé kiírja a szintet és az ilvl-t, az alt roster alá pedig guild-blokk kerül: class-megoszlás, legmagasabb szint, és a **rosterben nem szereplő guildkarakterek** listája. Forever: a karakterek csak 10. szinttől és kilépés után látszanak az API-ban. Hiba esetén a roster a korábbi adatokkal frissül.
- **Guild-párosítás:** a rosterkaraktereket a bot a Blizzard guildkarakterekhez rendeli: pontos teljes név → teljes név ékezet nélkül → keresztnév (azonos keresztnévnél a class dönt) → név nélküli karakternél a tag **Discord-neve + class** (a Discord-név valamelyik ≥3 betűs szava egyezik a kereszt- vagy vezetéknévvel). Csak egyértelmű találatot fogad el; a Discord-név alapján talált (automatikus) párosítás **dőlt** névvel jelenik meg.
- **Officer mód:** `/roster-admin tag:@valaki` vagy jobb klikk a tagon → Alkalmazások → **Roster szerkesztése**. Ugyanaz a varázsló nyílik meg a kiválasztott tag nevében (main, altok, nevek, törlés); a mentés az ő rangjait állítja. Csak *Rangok kezelése* (vagy Adminisztrátor) joggal látszik és működik – a bot minden kattintásnál újra ellenőrzi. A gombok custom_id-je ilyenkor `t<tagId>.` előtagot kap.
- **Guild-párosítás officereknek (`/parositas`):** listázza a Blizzard guild-listából a rosterben még nem szereplő karaktereket; **névkereső** a lista 🔍 gombjával vagy közvetlenül `/parositas nev:<részlet>` (kis-/nagybetű és ékezet nem számít). Egy karakter kiválasztása után Discord-tagot választasz, majd: a tag meglévő mainjének/altjának nevét a guildkarakterre állítod (csak azonos classnál), új mainként/altként felveszed (spec választással, rangkiosztással), vagy a bot **DM-ben megkéri**, hogy töltse ki. Egy gombbal emlékeztető DM megy minden Pandának, aki még nem töltötte ki (megerősítés után). A DM sikertelen, ha a tag letiltotta a szerver-tagoktól érkező üzeneteket – ezt a bot jelzi.
- **Armory-link:** ha a karakternév teljes (Forever: „Név Vezetéknév”, legfeljebb 32 karakter), a rosterben a név a **hivatalos Blizzard Forever armoryra** mutat (`https://worldofwarcraft.blizzard.com/en-gb/forever/eu/armory/character/nev-vezeteknev`). A Foreverben nincsenek realmok, a karaktert a teljes név azonosítja; csak keresztnévhez nincs link. A #roster gombjai között **🏰 Guild armory** gomb is van (Pändemonium guild oldal). Mindkettő cserélhető: `ARMORY_URL` (`{slug}` helyőrzővel), `GUILD_ARMORY_URL`.
- Ami tárolt adatot olvas (parancs, Vissza, összegzés, alt kiválasztása), az halasztott válasszal megy, így hidegindításnál sem lépi túl a Discord 3 mp-es határát. A futásidők a Vercel naplóban `[timing]` sorként látszanak.
- **Tagfelvétel (TGF):** ha a `TGF_CHANNEL_ID` be van állítva, a setup a TGF csatornába egy panelt tesz a jelentkezés menetének leírásával és **📝 Jelentkezem** gombbal. A gomb felugró ablakot nyit (hogyan szólítsunk, armory-link vagy teljes karakternév, class + main spec + offspec, szakmák – ez az egy nem kötelező –, bemutatkozás: mit játszana, mikor ér rá, honnan hallott rólunk). A karakternévből vagy a linkből a bot **Armory** gombot tesz a jelentkezésre; ha egyikből sem sikerül, figyelmeztet, de a jelentkezést nem utasítja el. Beküldéskor a bot a jelentkezőnek **saját privát csatornát** nyit (`tgf-<karakternév>`, a TGF csatorna kategóriájában vagy a `TGF_CATEGORY_ID` kategóriában), amit csak a jelentkező, a `TGF_VIEWER_ROLES` rangok (alapértelmezés: Panda, Officer, Klánvezető) és a bot lát; a jelentkezést beteszi oda, és megpingeli a `TGF_PING_ROLE` rangot (alapértelmezés: Officer). Ismételt beküldésnél nem nyit új csatornát, a meglévőbe teszi a frissített adatokat. A **🔒 Lezárás** gomb csak Officernek működik, döntéssel: **✅ Felvettük** (csak akkor zár le, ha a tagnak már van `TGF_MEMBER_ROLES` klánrangja – alapértelmezés: Panda, Friends, OldPanda) vagy **❌ Nem vettük fel**. Lezáráskor a csatorna törlődik; ha a `TGF_LOG_CHANNEL_ID` be van állítva, előtte a döntés és a jelentkezés összefoglalója oda kerül. A bot klánrangot nem oszt – az Officer adja meg kézzel.
- **Raid-időpont felmérés (`/raidido`, officereknek):** `/raidido panel` abba a csatornába tesz egy panelt, ahol a parancsot kiadták (opciók: `ping` – a Panda rang pingelése, alapból igen; `hatarido` – szöveges határidő; `uj` – új felmérés, a korábbi válaszok nem számítanak). A panel gombjai: **🗓️ Ráérés megadása** (csak a kitöltőnek látható felület: napválasztó → alatta kezdés 17:00–22:00 és vége 02:00-ig, félóránként, vagy **Nem érek rá**; egy nap után a következő üresre lép; **Másolás az üres napokra**; „Hetente hány estét raidelnél?”; kötelező teljes karakternév, a roster mainjéből előtöltve, ✏️ gombbal módosítható; a **Beküldés** csak teljes kitöltésnél aktív), **⚔️ Roster kitöltése** (a `/karakter` felület), **📊 Eredmény** (csak Officer). Amíg van aktív felmérés, a #roster gombjai között is ott a **🗓️ Raid-ráérésem** gomb (ugyanaz a kitöltő felület; a roster következő frissítésekor jelenik meg). A kitöltés állapota a gombok azonosítójában utazik, csak a Beküldés ír a Blobba (`raidpoll/<felmérés>/<tagId>.json`; az aktív felmérés a `config.json` `raidPoll` mezőjében). Az eredmény (`/raidido eredmeny` vagy a 📊 gomb) naponként a legjobb `RAIDPOLL_HOURS` órás ablakot mutatja (alapértelmezés 3; aki az egész ablakban ráér, az számít) létszámmal, Panda-számmal és szerepbontással (a roster main szerepe, + offspec), egy rácsot kezdési időpontonként, az esték számának eloszlását és a még ki nem töltő Pandákat. A Panda ping csak akkor értesít, ha a rang megemlíthető, vagy a bot rangjának van „@everyone, @here és minden rang megemlítése” joga; privát csatornában a bot rangjának megtekintés, üzenetküldés és hivatkozások beágyazása jog kell.
- **Napi karbantartás** (03:00 UTC): a szerverről kilépett tagok adatai törlődnek, a roster újraépül.
- **WoW Forever hírek** (ha a `NEWS_CHANNEL_ID` be van állítva): naponta egyszer (06:00 UTC, Vercel Cron; Hobby csomagon ±59 perc) a bot lekéri a Wowhead Forever-hírfolyamát (`https://www.wowhead.com/news/rss/forever`), és az új cikkeket beágyazott üzenetként (cím, link, rövid leírás, dátum) kiteszi a csatornába, pingelés nélkül. Csak a `Forever` kategóriájú cikkek mennek; `NEWS_FILTER=blizzard` (alapértelmezés) esetén ezek közül csak a Blizzard-eredetűek és a játékbeli változásokról szólók, cím alapján (hotfix, Blizzard, Blue post, patch, bejelentés, WoW Weekly, PTR, nerf/buff, javítás, eltávolítás…; a guide-ok, lore és közösségi hírek kimaradnak), `NEWS_FILTER=all` esetén mind. Az **első futás csak megjegyzi** a meglévő cikkeket (nem posztol); egy futás legfeljebb 8 cikket tesz ki (a legfrissebbeket). A látott cikkek a Blobban vannak (`news.json`). **Egyszeri visszamenőleges feltöltés:** a `lib/news-backfill.js` listája (2026-11-04 – 12-01, 69 cikk, időrendben) futásonként legfeljebb 25 cikkel kerül ki; amíg tart, az új cikkek várnak (állás: `news.json` → `backfillPos`, `backfillDone`). Új telepítésnél (üres `news.json`) nem fut. Kézzel: `/api/news` a `CRON_SECRET`-tel (`Authorization: Bearer …`).

## Fájlok
| Fájl | Szerep |
|---|---|
| `api/interactions.js` | Discord interakciók (parancs, gombok, menük, modal) |
| `api/setup.js` | `/karakter`, `/roster-admin` és a „Roster szerkesztése” menüpont regisztrálása + roster üzenet és TGF panel kitétele (`/api/setup?secret=…`) |
| `api/cron.js` | Napi karbantartás + Blizzard guild-szinkron |
| `api/news.js`, `lib/news.js` | WoW Forever hírek (Wowhead RSS) a hírcsatornába |
| `lib/news-backfill.js` | egyszeri visszamenőleges hírlista (2026-11-04 – 12-01) |
| `lib/tgf.js` | Tagfelvétel: panel, jelentkezési ablak, privát csatorna, lezárás |
| `lib/raidpoll.js` | Raid-időpont felmérés: panel, kitöltő felület, eredmény |
| `lib/pairing.js` | Officer guild-párosítás (`/parositas`) és DM-emlékeztetők |
| `lib/blizzard.js` | Hivatalos Blizzard API (OAuth, guild roster, karakterprofil) |
| `lib/emojis.js`, `lib/png.js` | Class-színű bot-emojik rajzolása és feltöltése |
| `lib/data.js` | Classok, specek, szerepek |
| `lib/roster.js` | A #roster üzenet felépítése |
| `lib/roles.js` | Rangkiosztás |
| `lib/store.js` | Adattárolás (Vercel Blob, privát) |

## Környezeti változók
| Név | Honnan |
|---|---|
| `DISCORD_APP_ID` | Developer Portal → General Information → Application ID |
| `DISCORD_PUBLIC_KEY` | Developer Portal → General Information → Public Key |
| `DISCORD_TOKEN` | Developer Portal → Bot → Reset Token (**titkos**, „Sensitive” típusként add meg) |
| `GUILD_ID` | `374715859727548417` |
| `ROSTER_CHANNEL_ID` | a #roster csatorna azonosítója |
| `SETUP_SECRET`, `CRON_SECRET` | opcionális; ha be vannak állítva, a setup és a cron csak ezzel indítható |
| `BLOB_READ_WRITE_TOKEN` | automatikusan, amikor a Blob tárat a projekthez kötöd |
| `BLIZZARD_CLIENT_ID`, `BLIZZARD_CLIENT_SECRET` | opcionális; develop.battle.net → API Access → kliens (a secret **titkos**, „Sensitive” típusként add meg). Enélkül a guild-szinkron ki van kapcsolva |
| `BLIZZARD_GUILD` | opcionális; a guild neve a Blizzard API-ban (alapértelmezés: `Pändemonium`) |
| `TGF_CHANNEL_ID` | opcionális; a tagfelvételi csatorna azonosítója (ide kerül a panel). Enélkül a TGF funkció ki van kapcsolva |
| `TGF_CATEGORY_ID` | opcionális; ebbe a kategóriába kerülnek a jelentkezők privát csatornái (alapértelmezés: a TGF csatorna kategóriája) |
| `TGF_VIEWER_ROLES` | opcionális; vesszővel elválasztott rangnevek, akik minden jelentkezést látnak (alapértelmezés: `Panda,Officer,Klánvezető`) |
| `TGF_MEMBER_ROLES` | opcionális; vesszővel elválasztott klánrangok, amelyek közül legalább egy kell a „Felvettük” lezáráshoz (alapértelmezés: `Panda,Friends,OldPanda`) |
| `TGF_PING_ROLE` | opcionális; új jelentkezésnél ezt a rangot pingeli (alapértelmezés: `Officer`; üres = nincs ping) |
| `TGF_LOG_CHANNEL_ID` | opcionális; lezáráskor ide kerül a jelentkezés összefoglalója (officer-csatorna) |
| `NEWS_CHANNEL_ID` | opcionális; a hírcsatorna azonosítója. Enélkül a hírfunkció ki van kapcsolva. A botnak ott *Send Messages* és *Embed Links* jog kell |
| `NEWS_FILTER` | opcionális; `blizzard` (alapértelmezés: Blizzard-eredetű és játékváltozásról szóló Forever-cikkek) vagy `all` (minden Forever-cikk) |
| `NEWS_FEED_URL` | opcionális; más RSS-forrás (alapértelmezés: Wowhead Forever) |
| `RAIDPOLL_HOURS` | opcionális; a raid-időpont felmérés kiértékelésében a raid-este hossza órában, 1–5 (alapértelmezés: 3) |
| `ARMORY_URL`, `GUILD_ARMORY_URL` | opcionális; karakter-armory minta `{slug}` helyőrzővel, illetve a guild armory címe (alapértelmezés: hivatalos Blizzard Forever armory, Pändemonium) |

## Telepítés (egyszer)
1. **Discord Developer Portal** → New Application („Pandemonium Roster”). Bot fülön: **Server Members Intent** bekapcsolása.
2. **Vercel**: a mappából `npx vercel@latest deploy --prod` (projektnév: `pandemonium-roster`).
3. Vercel → Storage → **Blob** tár létrehozása **Private** hozzáféréssel, összekötés a projekttel.
4. Környezeti változók beállítása, majd újratelepítés.
5. Bot meghívása a szerverre (*Manage Roles*, *View Channels*, *Send Messages*, *Embed Links* jog; a TGF-hez *Manage Channels* és *Read Message History* is – a bot csak olyan jogot adhat a privát csatornán, ami neki is megvan); a bot rangja kerüljön a szerep- és class-rangok **fölé**. Ha egy csatornát (pl. #roster, TGF) elrejtesz az @everyone elől, a botnak külön engedd meg rajta a megtekintést és az üzenetküldést.
6. Developer Portal → General Information → **Interactions Endpoint URL**: `https://<projekt>.vercel.app/api/interactions`
7. Böngészőben: `https://<projekt>.vercel.app/api/setup` (ha van SETUP_SECRET: `?secret=…`) → regisztrálja a parancsot és kiteszi a rostert.

## Teszt
`npm install && npm test`
