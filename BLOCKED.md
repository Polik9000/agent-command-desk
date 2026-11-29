# Otevřená rozhodnutí (noční běh 2026-11-28, větev `overnight/2026-11-28`)

Položky z `docs/UI_UX_AUDIT.md`, které jsem bez vás nedokončil, protože jde o rozhodnutí, ne o opravu.
U každé je doporučení. Nic z toho nebrání sloučení větve.

## 1. UX-004 – F5 a přístupový klíč (rozhodnuto za vás, prosím potvrďte)
- **Co:** Po F5 okno dřív ztratilo přístup (401).
- **Co jsem udělal:** Klíč se **neukládá** do `sessionStorage` ani `localStorage`. F5, Ctrl+R a Cmd+R aplikace zachytí
  a znovu načte okno stejně jako při změně jazyka (klíč se na okamžik vrátí do `#t=` a nová stránka ho zase odstraní).
  Obnovení z menu prohlížeče přístup dál ztratí; hláška má tlačítko „Zavřít okno“. Popsáno v `docs/security.md` bod 2.
- **Možnosti:** (a) nechat takto (doporučuji, bezpečnostní model se nemění); (b) držet klíč v `sessionStorage`
  (přežije i reload z menu, ale klíč je v úložišti profilu prohlížeče).

## 2. FE-003 – rozdělení `app.js` (≈ 4 600 řádků) na moduly
- **Proč ne v noci:** Velký zásah (náročnost L) do kódu, který řídí skutečné běhy Claude. Ty jsem v noci nemohl
  vyzkoušet (izolovaná instance nemá přihlášený účet). Audit sám doporučuje postupovat po krocích.
- **Možnosti:** (a) klasické skripty jako dnes (`queue.js`, `ui-util.js`) – vyčleňovat čisté části; (b) přejít
  na ES moduly (`type="module"`), čistší, ale mění načítání a globály.
- **Doporučení:** (a). Jako první vyčlenit reducer událostí běhu (`handleEvent`) a otestovat ho
  s `tests/fixtures/fake-claude.mjs`.
- **Krok 1 hotový (2026-11-29):** stav běhu podle událostí je v `run-events.js` (`RunEvents.reduce`), `handleEvent` jen kreslí.
  Testy `tests/run-events.test.mjs`, včetně skutečných událostí z `fake-claude.mjs`. Další kroky: vyčleňovat sekce `app.js` po jedné.
- **Krok 2 hotový (2026-11-29):** statistiky a grafy v čase jsou v `stats.js` (přesun beze změn, −444 řádků z `app.js`).
- **Krok 3 hotový (2026-11-29):** paleta příkazů v `palette.js`, Nastavení (obě části) v `settings.js`. `app.js` má 3 676 řádků (původně 4 702).
- **Krok 4 hotový (2026-11-29):** git přehled s komentáři k diffu v `git.js`, soubory projektu (seznam, strom, náhled) v `files.js`. `app.js` má 3 242 řádků.
- **Krok 5 hotový (2026-11-29):** hledání v konverzaci v `find.js`, Přehled sezení a stav MCP v `overview.js`. `app.js` má 2 963 řádků.

## 3. UI-007 (zbytek) – hierarchie tlačítek v hlavičce ✅ vyřešeno 2026-11-29
- **Hotovo:** Hover u akcentu drží barvu účtu, karty nástrojů mají hover a Zastavit je červený.
- **Otevřené:** Navigace v hlavičce (Soubory, Příkazy, Nastavení) jako textová tlačítka bez verzálek. Je to
  designová volba, audit ji označil „nejdřív se shodnout na směru“.
- **Doporučení:** Udělat to spolu s UI-005/UI-006 jako jeden krok „design polish“, s náhledem před a po.
- **Výsledek:** Soubory, Příkazy a Nastavení jsou textová tlačítka (třída `btn-nav`) s podbarvením při najetí; verzálkové pilulky zůstaly akcím.

## 4. Audit kap. 6, bod 5 – vzhled vlastních bublin ✅ vyřešeno 2026-11-29
- Dlouhé vlastní zprávy jsou celé tučně na syté výplni. Návrh: běžný řez nebo světlejší výplň s akcentovým okrajem.
  Jde o čistě designové rozhodnutí. **Doporučení:** vyzkoušet na screenshotu 02 a rozhodnout.
- **Výsledek:** Běžný řez a textové písmo, výplň v barvě účtu zůstala (bubliny jsou dál poznat na první pohled).

## 5. Audit kap. 6, bod 4 – archivace sezení
- Sezení patří Claude Code (`~/.claude…/projects`). Skrytí v aplikaci by šlo jen jako seznam v `localStorage`.
  Opravdová archivace by znamenala sahat do dat Claude Code. **Potřebuji rozhodnutí,** jestli to vůbec chcete.

## 6. PERF-001 (2. část) – inkrementální render streamu ✅ vyřešeno 2026-11-29
- **Hotovo:** Render je omezený na 1× za 120 ms a nepřepisuje text, který máte právě označený.
- **Otevřené:** Stabilní prefix vykreslovat jen jednou. **Doporučení:** až po FE-003 a po změření na dlouhé odpovědi
  (DevTools → Performance). Bez měření nevím, jestli je to potřeba.
- **Výsledek:** hotová část odpovědi (`AcdUtil.stableCut`) se vykreslí jen jednou, přepisuje se jen rozepsaný konec.
  Odpověď 50 kB v headless Chrome: vykreslování celkem 100 s / 455× → 1 s / 85×. Konečná podoba beze změny.
  Označený text v hotové části už psaní nezastaví.

## 7. Drobnost z review (nejisté)
- Když běh selže dřív, než přijde první událost, text se vrátí do pole a bublina zprávy v chatu zůstane. Kdyby
  server běh přesto stihl spustit, opětovné odeslání by ho zdvojilo. Server ale vždy pošle aspoň `init`, takže to
  považuji za velmi nepravděpodobné. Nechal jsem to být.
