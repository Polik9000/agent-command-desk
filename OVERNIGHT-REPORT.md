# Noční běh 2026-11-28 – opravy z UI/UX auditu

**Větev:** `overnight/2026-11-28` (z `feature/orchestration`, 17 commitů, nic nepushnuto).
**Navázáno na:** předchozí session (dva agenti). CSS agent dokončil vše. JS agent skončil na limitu uprostřed práce,
jeho rozpracované změny jsem zkontroloval, ověřil testy a commitnul jako „phase 1“.

## Stav položek auditu (37 + doporučení z kap. 6)
- **P1:** UX-001 hotovo.
- **P2, hotovo:** UX-002 (bez průvodce), UX-003, UX-004, UX-005, UI-001, UI-002, UI-003, A11Y-001, RESP-001, RESP-002,
  FE-001, FE-002.
- **P2, částečně:** PERF-001 (omezení renderu ano, inkrementální prefix ne).
- **P2, neudělané:** FE-003 (rozdělení `app.js`) → BLOCKED.md.
- **P3:** všechny hotové kromě zbytku UI-007 → BLOCKED.md.
- **Kap. 6:** hotové body 1, 2, 3, 6 a 8. Bod 7 částečně: skript na screenshoty ano, axe v CI ne. Body 4 a 5 jsou
  v BLOCKED.md.
- **Navíc nalezeno a opraveno:**
  - lišta psaní přetékala přes patičku, když byla nad polem fronta i přílohy;
  - „Odeslat“ se odtrhávalo na samostatný řádek;
  - hlavička se zalamovala kvůli delšímu názvu projektu;
  - po F5 nebo změně jazyka se neobnovil koncept nové zprávy, i když to README slibuje;
  - klíč konceptu závisel na jazyku;
  - text pole se po doběhnutí lišil od textu při startu.

## 1. Změněné soubory (`git diff --stat 64e2384..HEAD`)
- `src/server/wwwroot/app.js` (+748/−…): logika oprav (účet jako první krok, chyby, potvrzovací dialog, offline,
  ikony, F5, Esc…)
- `src/server/wwwroot/app.css`, `theme.css`: kontrast, forced-colors, responzivita, nové komponenty
- `src/server/wwwroot/index.html`: karta „Než začneme“, poznámka pod polem, dialog potvrzení, offline hláška,
  nápovědy režimů, tipy
- `src/server/wwwroot/ui-util.js` (nový): kontrast barev, posun nadpisů, `explainError` (přesunuto z `queue.js`)
- `src/server/wwwroot/i18n.en.js` (+121 překladů), `i18n.js`, `queue.js`
- `tests/ui-util.test.mjs` (nový, 8 testů), `tests/i18n.test.mjs` (kontroluje i `ui-util.js`), `package.json` (check)
- `scripts/screenshots.mjs` (nový), `docs/screenshots/01–04.png` (nové snímky)
- `README.md`, `README.cs.md`, `docs/security.md`, `docs/UI_UX_AUDIT.md` (audit, poprvé v gitu)

## 2. Jak bylo ověřeno
- **`npm test`:** 166 testů, 164 pass, 2 skipped, 0 fail. Výchozí stav byl 156 pass, nových je 8 testů v `ui-util`.
- **`npm run check`:** OK.
- **`node .test-state/a11y.mjs`:** izolovaná instance, headless Chrome a axe-core, 29 stavů včetně světlého tématu.
  Výsledek je **0 porušení**. Jedno porušení v paletě (`aria-allowed-role`) vzniklo touto prací a je opravené.
  Kontrola `settingsWork` padá kvůli zastaralému ID přímo v harnessu (`set-progress` v `index.html` dávno není),
  nesouvisí s touto prací.
- **Živé scénáře** (`.test-state/live.mjs` + `scen-*.mjs`, izolovaný server a headless Chrome):
  - **UX-001:** text zůstane v poli, fokus jde na „Jak se přihlásit“, klik na čip otevře Nastavení s fokusem na
    příkazu, axe 0.
  - **UX-003:** vysvětlené chyby (ENOENT, /login), neznámá chyba se ukáže surově.
  - **UX-007:**
    - Esc zavře jen horní dialog, Nastavení zůstane;
    - OK i Esc fungují;
    - dvě potvrzení za sebou fungují (chybu našel review subagent, opraveno).
  - **UX-002:** položka „+ Přidat projekt…“ a „Opravit cestu“ fungují.
  - **A11Y-003:** nápověda je viditelná při fokusu a má `aria-describedby`.
  - **FE-005:** offline hláška se ukáže a zase zmizí, abort ji nespouští.
  - **F5:** okno se obnoví s přístupem, adresa je bez klíče, koncept zůstane.
  - **Angličtina:** po přepnutí není viditelný žádný český text kromě volby „Čeština“.
  - **Hlavička:**
    - jeden řádek od 1280 px;
    - mezi 1120 a 1279 px dva řádky, nic nepřetéká.
  - **Responzivita:**
    - šířky 390, 768, 1024 a 1400 px a nízká okna (560, 520 a 480 px výšky): žádné vodorovné přetečení;
    - panel Model zůstává uvnitř okna;
    - Nastavení na 390 px je v jednom sloupci;
    - Git dialog na 480 px výšky je čitelný.
- **Nezávislý review:** subagent (Sonnet) prošel celý diff. Našel 1 pravděpodobnou chybu a 3 drobnosti, opraveny jsou
  v commitu `de4252f`. Pátá položka je nejistá a je v BLOCKED.md.
- Screenshoty jsem kontroloval vizuálně po každém kroku.

## 3. Otevřená rozhodnutí
Viz **[BLOCKED.md](BLOCKED.md)**:
- F5 a klíč: rozhodnuto bez úložiště, prosím potvrďte;
- FE-003 (rozdělení `app.js`);
- tlačítka v hlavičce;
- vzhled bublin;
- archivace sezení;
- PERF-001, 2. část.

## 4. Co můžete udělat jen vy
- **Skutečný běh s přihlášeným účtem:** stream, Zastavit / Esc (5s pojistka), limit a auto-pokračování, zprávy do
  běžícího tahu, rewind s novým dialogem, Otázka bokem. Izolovaná instance neměla přihlášený účet, takže tyto toky
  jsou ověřené jen v kódu a vložením událostí.
- **Windows High Contrast (forced-colors) a čtečka obrazovky (NVDA):** zatím ověřeno jen v kódu.
- **Vizuální schválení:** nové vzhledy (segmentový přepínač režimů, čárkovaný nedostupný účet s „!“, karta „Než
  začneme“, SVG ikony, nové screenshoty v README).
- **Sloučení:** zkontrolovat a sloučit větev `overnight/2026-11-28` (push ani PR jsem nedělal).
- **Starší koncept:** případný koncept nového sezení uložený v anglickém rozhraní před touto změnou se nepřenese
  (klíč konceptu se změnil). Jde nejvýš o jeden koncept.
