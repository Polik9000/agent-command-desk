# UI/UX & Product Audit

**Aplikace:** Agent Command Desk (repozitář `ctu-ui`, větev `feature/orchestration`, commit `64e2384`)
**Datum:** 2026-11-28
**Typ dokumentu:** nezávislý audit; nic v aplikaci se neměnilo

Značení důkazů u každého zjištění:
- **[živě]**: ověřeno v běžícím UI (izolovaná instance, headless Chrome)
- **[kód]**: ověřeno přímo ve zdrojovém kódu na uvedeném řádku
- **[pravděpodobné]**: vyplývá z kódu, ale chování se nepodařilo vyvolat
- **[hypotéza]**: odborný odhad, který je potřeba ověřit

---

## 1. Shrnutí

**Celkové zhodnocení.** Agent Command Desk je promyšlený a nadprůměrně pečlivě udělaný nástroj. Je to lokální okno nad
Claude Code pro lidi, kteří chtějí víc přehledu než v terminálu. Aplikace nepoužívá žádný framework ani závislosti,
přesto má konzistentní vizuální jazyk, dvě dobře zvládnutá barevná témata, češtinu i angličtinu a bezpečnostní model
s tokenem a allowlistem. Na přístupnost je pamatováno víc než u většiny interních nástrojů: skip link, nativní
`<dialog>`, viditelný focus, ovládání seznamů šipkami a alternativy k drag & drop. Automatický test axe-core našel
v sedmi otestovaných stavech jen jedno porušení (pořadí nadpisů).

**Současná úroveň UI/UX:** solidní, pro pokročilé uživatele produkčně použitelná. Slabší je pro nové nebo méně
technické uživatele, pro úzká či nízká okna a při chybách, které aplikace nepředvídá.

**Největší silné stránky**
- Bezpečí je srozumitelné přímo v UI: Git a Soubory jsou „jen pro čtení“, ověřuje se e-mail účtu, potvrzení říkají, co se
  nesmaže.
- Ke klíčovým scénářům terminálu (plán → schválení, fronta, zprávy do běžícího tahu, limity) má aplikace skutečně
  dotažené ovládání. Příkladem je auto-pokračování po limitu s odpočtem a zrušením.
- Tokenizovaný design systém (theme.css + `local/theme.css`), akcent podle účtu a silný kontrast textu (muted 9,5 : 1).
- Čistě oddělené a testované čisté moduly (fronta, review, agenti, editor, i18n parita) a správné ošetření XSS
  (marked → DOMPurify + CSP).

**Největší problémy**
1. Nedostupný účet (nepřihlášený, chybí složka) nechá uživatele psát a odeslat. Teprve potom přijde chyba
   „Běh se nepodařilo spustit“ a nikde není návod, co dělat. **[živě]**
2. Rozvržení s pevnou výškou: v menším okně, při zoomu nebo s bannerem a frontou zbude na konverzaci jen pár řádků.
   Panel *Model* při šířce 1024 px přetéká z obrazovky. **[živě]**
3. Několik míst, kde se tiše ztrácí práce nebo kontext: zpráva poslaná za běhu se při chybě nevrátí do pole, obnovení
   stránky (F5) zneplatní celé okno a „Přepnout na X a poslat znovu“ začne nové sezení bez předchozího kontextu.
   **[kód + živě]**

**Tři nejdůležitější doporučené změny**
1. **Stav účtu jako první krok (UX-001):** při nedostupném účtu zablokovat odeslání a v prázdném stavu i v banneru
   ukázat srozumitelný důvod a tlačítko „Jak se přihlásit“ s příkazem ke zkopírování.
2. **Pružný layout pro malá okna (RESP-001, RESP-002, UI-008):** minimální výška konverzace, sbalitelné postranní panely
   a omezení výšky i pozice panelu *Model*.
3. **Nikdy neztratit, co uživatel napsal (FE-001, UX-004, UX-005):** vrátit text při chybě odeslání, ošetřit F5
   a jasně říct, kdy akce začíná nové sezení.

---

## 2. Rozsah auditu a metodika

**Co bylo prozkoumáno**
- Dokumentace: `README.md`, `README.cs.md`, `docs/security.md`, `config.example.json`, `package.json`.
- Celý frontend v `src/server/wwwroot/`: `index.html`, `app.js` (4 178 ř.), `app.css`, `theme.css`, `queue.js`,
  `review.js`, `editor.js`, `agents.js`, `i18n.js`, `i18n.en.js`, `theme-init.js`.
- Části serveru, na kterých stojí UI: `server.mjs`, `lib/runstream.mjs`, `lib/guard.mjs`, `lib/platform.mjs`,
  `lib/config.mjs`.
- Stávající screenshoty `docs/screenshots/*.png`.

**Co bylo skutečně otestováno v běžícím UI**

Běžící instanci aplikace (port 49859) jsem záměrně neovládal. Běží v ní tato konverzace a klikání by spouštělo běhy
a měnilo nastavení. Místo toho jsem podle vzoru existujícího harnessu `.test-state/a11y.mjs` spustil **izolovanou
instanci** s tímto nastavením:
- dočasný config mimo repozitář, vlastní `stateDir` a dočasný demo projekt s gitem (1 změněný a 1 nový soubor);
- `claudeExe` = node, takže se nic neposílá skutečnému Claude a účty jsou realisticky „nedostupné“;
- headless Chrome přes CDP a axe-core 4.x (`wcag2a/aa, wcag21a/aa, wcag22aa, best-practice`).

Testované scénaře a stavy:
- úvodní obrazovka s nedostupnými účty a chybějícím projektem;
- pokus o odeslání zprávy bez dostupného účtu a prázdné odeslání;
- konverzace s vloženými událostmi: markdown, tabulka, kód, karta Edit/diff, zamítnutý Bash, karta agenta, plán ke
  schválení, chyba běhu, žádost o svolení, fronta 2 zpráv, seznam sezení s dlouhým názvem;
- dialogy Nastavení, Paleta příkazů, Statistiky, Změny v projektu (včetně diffu), Soubory, Přehled sezení, Otázka bokem;
  panel Model, hledání Ctrl+F;
- průchod klávesou Tab (30 kroků) a kontrola focus stavu, Esc v dialozích, Shift+Tab v poli;
- světlé a tmavé téma, přepnutí na angličtinu (reload);
- viewporty 1400×900, 1280×720, 1024×768, 768×1024 a 390×844: měření přetečení a cílů menších než 24 px.

Konzole prohlížeče během testů nezachytila žádnou chybu JavaScriptu.

**Agenti, kteří se podíleli** (specializovaní UI/a11y agenti v projektu nejsou, použil jsem dostupné read-only)

| Agent | Model | Oblast |
|---|---|---|
| `acd-explore` | Haiku | Inventář obrazovek, dialogů, stavů, zkratek a scénářů (kontrolní seznam pokrytí) |
| `acd-reviewer` A | Sonnet | UI / vizuální design: tokeny, kontrast, typografie, komponenty, screenshoty |
| `acd-reviewer` B | Sonnet | UX / produkt: toky, zpětná vazba, chybové stavy, terminologie |
| `acd-reviewer` C | Sonnet | Přístupnost a responzivita (statická analýza, WCAG 2.2 AA) |
| `acd-reviewer` D | Sonnet | Technická kvalita frontendu, výkon, ošetření stavů |
| Koordinátor | Opus | Živé testování v sandboxu, ověření tvrzení agentů v kódu, sloučení, priority |

**Ověření tvrzení agentů a opravy.** Všechna zjištění P1/P2 a technická tvrzení jsem ověřil v kódu nebo živě. Výsledek:
- **Opraveno:** tvrzení, že tlačítko *Model* neukazuje aktuální stav, neplatí. Živě se zobrazuje „Model: výchozí“.
- **Opraveno:** tvrzení, že textové pole nemá viditelný focus, neplatí. Okraj se mění na akcent (ověřeno s emulací
  focusu). Problém zůstává jen v režimu vysokého kontrastu (A11Y-001).
- **Sníženo z P1 na P3:** „přerušení streamu zabije běh“. Server běží na loopbacku, výpadky Wi-Fi se ho netýkají
  a zastavení po zavření okna je záměr. Zůstává jen zavádějící chybová hláška (FE-004).
- **Sníženo z P1 na P2:** ztráta zprávy poslané za běhu. Na loopbacku jde o vzácnou situaci, ale ztratí se napsaný text
  (FE-001).
- **Přesunuto do otevřených otázek:** podle inventáře README slibuje zkratky Esc, Shift+Tab, Ctrl+T a Ctrl+B.
  Tabulka v README ale ukazuje *odpovídající funkce* terminálu, ne zkratky aplikace. Jako drobnost zůstává jen Esc
  (UX-008).

**Prostředí:** Windows 11, Node 22+, Google Chrome (headless, nová verze), rozlišení viz výše.

**Co nebylo možné otestovat a proč**
- **Skutečný běh Claude** (streamování v reálném čase, přerušení, limity účtu, auto-pokračování, rewind, fork,
  zhuštění kontextu, MCP stavy). Vyžadovalo by to přihlášený účet a spouštělo by skutečnou práci. Karty a stavy jsem
  vykreslil vložením událostí do rendereru, takže chování v čase (rychlost, plynulost, závody) je ověřené jen v kódu.
- **Ruční režim a karty otázek** při skutečných žádostech o svolení (vykreslení karty ověřeno, rozhodovací tok ne).
- **Přidání nebo odebrání účtu či projektu, uložení nastavení, nahrávání příloh, přepínání účtů.** Jde o zápisové akce,
  které jsem záměrně nepotvrzoval.
- **Čtečky obrazovky** (NVDA, VoiceOver), **Windows High Contrast**, macOS. Hodnoceno jen z kódu.
- **Výkon u dlouhých sezení** (stovky tahů). Bez reálných dat jde o odhad z kódu.
- **Skutečné dotykové zařízení.** Úzké viewporty byly jen emulované.

---

## 3. Silné stránky aplikace

Tyto věci doporučuji při dalších úpravách zachovat:

1. **Bezpečnost viditelná v rozhraní.** Dialogy Git a Soubory výslovně říkají „jen pro čtení“. Soubory skrývají klíče
   a ignorované soubory. Účet se použije jen při shodě e-mailu. Potvrzení odebrání projektu nebo účtu říkají, co se
   *nesmaže*. **[živě + kód]**
2. **Plán → schválení.** Karta plánu má výrazné ohraničení, tlačítka *Schválit plán* a *Připomínkovat* a nápovědu, že
   schválení pokračuje v Autu. **[živě]**
3. **Fronta a „Poslat hned“.** Jde přesouvat šipkami i tažením a upravovat. Fronta drží scroll i focus při
   překreslení a při limitu nebo chybě se pozastaví. **[živě + kód]**
4. **Zacházení s limity.** Aplikace ukáže čas obnovení, nabídne auto-pokračování s odpočtem a zrušením, přepnutí na
   jiný účet a pozastaví frontu (`app.js:1853–1877`). **[kód]**
5. **Design tokeny a témata.** Témata světlé / tmavé / podle systému, `--accent-ink` ve světlém tématu, přepis přes
   `local/theme.css` a dokumentované kontrastní poměry (`theme.css:11`). **[kód]**
6. **Akcent podle účtu.** Horní linka, bubliny, focus a výběr se konzistentně barví podle účtu, takže je hned vidět,
   pod kterým účtem uživatel pracuje. Barevnou tečku doplňuje i název. **[živě]**
7. **Karty nástrojů a diffy.** Stav nese barva, text štítku i znak +/−, ne jen barva. Diff řádky mají `aria-label`
   a roving tabindex pro komentáře. **[živě + kód]**
8. **Přístupnost.** Skip link, landmarky (`header`, `aside`, `main`, `footer`), nativní `<dialog>` s návratem focusu
   (ověřeno Esc u 7 dialogů), 3px `:focus-visible` outline, `role=listbox` s `aria-activedescendant` u `/` a `@`,
   tablist ve Statistikách, `prefers-reduced-motion`, textová tabulka ke grafům. Výsledek axe: 0 porušení na úvodní
   obrazovce a ve všech dialozích. **[živě]**
9. **Klávesnice.** Ctrl+K paleta, Ctrl+F hledání bez ohledu na diakritiku (ověřeno: „readme“ → 1 z 5), šipky
   v seznamech a Ctrl+Enter / Ctrl+Shift+Enter. **[živě + kód]**
10. **Ochrana proti XSS a exfiltraci.** Markdown prochází DOMPurify se zakázanými `style`, `form` a `input`. CSP blokuje
    vzdálené obrázky (`guard.mjs`). **[kód]**
11. **Neruší čtečky.** Streamovaný výstup záměrně není live region. Stav běhu jde do `#status` (polite) a karty
    svolení berou focus jen tehdy, když uživatel nepíše. **[kód]**
12. **Testovatelné jádro.** Čistá logika (fronta, review, agenti, i18n parita, runstream) má testy v `tests/`. **[kód]**

---

## 4. Přehled všech zjištěných problémů

| ID | Priorita | Oblast | Název | Náročnost |
|---|---|---|---|---|
| UX-001 | P1 | UX | Nedostupný účet: dovolí odeslat, chybí návod k nápravě | S |
| UX-002 | P2 | UX / Onboarding | Chybí průvodce prvním spuštěním a přidáním projektu | M |
| UX-003 | P2 | UX | Surové chyby CLI bez vysvětlení a dalšího kroku | M |
| UX-004 | P2 | UX | Obnovení stránky (F5) zneplatní okno | S |
| UX-005 | P2 | UX | „Přepnout na X a poslat znovu“ tiše začne nové sezení | XS |
| UI-001 | P2 | UI | Vybraný režim vypadá stejně jako hlavní tlačítko Odeslat | S |
| UI-002 | P2 | UI / Accessibility | Okraje ovládacích prvků mají kontrast ~1,4 : 1 | XS |
| UI-003 | P2 | UI / Accessibility | Vlastní barva účtu může rozbít kontrast textu | S |
| A11Y-001 | P2 | Accessibility | Chybí podpora režimu vysokého kontrastu (forced-colors) | S |
| RESP-001 | P2 | Responsive | Pevná výška layoutu: konverzace se v menším okně téměř ztratí | M |
| RESP-002 | P2 | Responsive | Panel Model přetéká z obrazovky a nemá omezenou výšku | S |
| FE-001 | P2 | Frontend | Zpráva poslaná za běhu se při chybě ztratí | XS |
| FE-002 | P2 | Frontend | Rychlé přepnutí sezení může promíchat historii | S |
| FE-003 | P2 | Frontend / Dluh | `app.js` jako 4 200řádkový globální monolit bez testů UI vrstvy | L |
| PERF-001 | P2 | Performance | Streamovaná odpověď se každý snímek celá znovu parsuje a sanitizuje | M |
| UX-006 | P3 | UX | Žargon a hustota v liště psaní a patičce | S |
| UX-007 | P3 | UX | Nativní `confirm()` a skrytá ikona ↶ u návratu souborů | S |
| UX-008 | P3 | UX | Esc nezastaví běh (uživatelé terminálu to čekají) | XS |
| UX-009 | P3 | UX | Nekonzistentní pojmenování a duplicitní přepínač oznámení | XS |
| UX-010 | P3 | UX | Selhání „Zastavit“ se tiše spolkne, stav visí na „Zastavuji…“ | XS |
| UI-004 | P3 | UI | Čip vybraného nedostupného účtu je zároveň „vybraný“ i přeškrtnutý | XS |
| UI-005 | P3 | UI | Typografická škála: 20+ velikostí, mikro-popisky 10–11,5 px | M |
| UI-006 | P3 | UI | Unicode znaky jako ikony renderují nejednotně | S |
| UI-007 | P3 | UI | Slabá hierarchie tlačítek a nevýrazné hover stavy | S |
| UI-008 | P3 | UI / Responsive | Hlavička zabírá dva řádky i na širokém okně | S |
| UI-009 | P3 | Dokumentace | Zastaralé screenshoty v README | XS |
| A11Y-002 | P3 | Accessibility | Všechna hlášení čtečce jsou `assertive` | XS |
| A11Y-003 | P3 | Accessibility | Důležité vysvětlení jen v atributu `title` | XS |
| A11Y-004 | P3 | Accessibility | Malé a jen při hoveru viditelné ovládací prvky | XS |
| A11Y-005 | P3 | Accessibility | Pořadí nadpisů: karta plánu má `h1` uvnitř konverzace | XS |
| A11Y-006 | P3 | Accessibility | Sémantika palety příkazů (skupiny, `aria-expanded`) | XS |
| RESP-003 | P3 | Responsive | Fronta a Nastavení přetékají v úzkém okně (~390 px) | S |
| RESP-004 | P3 | Responsive | Široké dialogy v nízkém okně mohou zmenšit obsah na nulu | S |
| FE-004 | P3 | Frontend | Přerušený stream hlásí „Běh se nepodařilo spustit“ | S |
| FE-005 | P3 | Frontend | Tiché chyby síťových volání, duplicitní SSE parser, chybí indikátor offline | S |
| FE-006 | P3 | Frontend / i18n | Mezery v překladu (export „## Vy“, `key in EN`) | XS |
| PERF-002 | P3 | Performance | Načtení dlouhého sezení vykreslí vše najednou | M |

**Souhrn:** P0 = 0, P1 = 1, P2 = 14, P3 = 22 (celkem 37).

---

## 5. Detailní popis jednotlivých problémů

### P1 – Vysoká

#### UX-001 – Nedostupný účet: dovolí odeslat, chybí návod k nápravě
- **Priorita:** P1
- **Oblast:** UX / Onboarding
- **Místo:** hlavička (výběr účtu), úvodní banner, odeslání zprávy. `app.js:186–199` (renderAccounts),
  `app.js:4158–4163` (banner při startu), `send()` `app.js:2165–2182`
- **Současný stav [živě]:**
  - Když účet není ověřený, čip je disabled a přeškrtnutý. Důvod („Složka účtu neexistuje.“) je jen v `title`.
  - Banner „Účet Práce není dostupný: …“ nabízí tlačítko jen tehdy, když existuje jiný funkční účet. Jinak nemá žádnou
    akci.
  - Pole pro psaní i *Odeslat* zůstávají aktivní. Po odeslání zmizí text z pole, v chatu se objeví bublina a karta
    „BĚH SE NEPODAŘILO SPUSTIT – Účet Práce není ověřen…“. Banner přitom zmizí.
  - Návod („Příkaz pro přihlášení“) je jen v hintu v Nastavení → Účty.
- **Dopad na uživatele:** První dojem nového nebo méně technického uživatele je „nefunguje to“. Napíše zadání, odešle,
  dostane chybu a neví, kde je náprava. U zkušeného uživatele (vypršelé přihlášení) jde o zbytečný krok navíc.
- **Doporučená změna:**
  1. Když `!cur.ok`, deaktivovat *Odeslat* a zobrazit pod polem jednovětý důvod.
  2. Do banneru přidat tlačítko „Jak se přihlásit“: otevře Nastavení → Účty a zvýrazní *Příkaz pro přihlášení*
     s kopírováním.
  3. Prázdný stav („Co dnes uděláme?“) při nedostupném účtu nahradit krátkou kartou se třemi kroky.
  4. Kliknutí na nedostupný čip otevře stejnou nápovědu.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká

### P2 – Střední

#### UX-002 – Chybí průvodce prvním spuštěním a přidáním projektu
- **Priorita:** P2
- **Oblast:** UX / Onboarding
- **Místo:** prázdný stav `index.html:75–80`, výběr projektu `app.js:204–214`, Nastavení → Projekty
  `index.html:159` a dál
- **Současný stav [kód + živě]:**
  - Projekt se přidává ručním zadáním celé cesty ke složce. Výběr složky ani tlačítko „+ Přidat projekt“ u výběru
    projektu nejsou.
  - Chybějící projekt je ve výběru jen jako disabled „(chybí)“ bez vysvětlení.
  - Prvotní nastavení je popsané v README jako práce pro Claude Code, v UI chybí.
- **Dopad na uživatele:** Pro cílovou skupinu méně technických lidí je to bariéra. Uživatel musí vědět, co je
  „projekt“, odkud vzít cestu a jak přihlásit složku účtu.
- **Doporučená změna:**
  - Na konec výběru projektu přidat položku „+ Přidat projekt…“, která otevře příslušnou sekci Nastavení.
  - U „(chybí)“ ukázat tooltip a v Nastavení akci „Opravit cestu“.
  - Volitelně přidat dvoukrokovou úvodní kartu (projekt → účet), dokud nejsou oba v pořádku.
  - Nativní výběr složky v prohlížeči nedává cestu. Proto spíš nabídnout vložení cesty se schránkou a validací.
- **Odhad náročnosti:** M
- **Důvěra v závěr:** střední (záleží na tom, kdo aplikaci reálně nastavuje; viz otázky)

#### UX-003 – Surové chyby CLI bez vysvětlení a dalšího kroku
- **Priorita:** P2
- **Oblast:** UX
- **Místo:** `showError()` `app.js:1879–1885`, volání `app.js:2283–2284` a dál
- **Současný stav [kód; vykreslení živě]:**
  - Chyba běhu se zobrazí jako nadpis a `<pre>` se surovým textem (např. `Error: spawn claude ENOENT at
    Process.ChildProcess…`).
  - Kromě limitů nejsou časté situace rozpoznané: chybějící CLI, odhlášení, neplatný model, plný disk.
- **Dopad na uživatele:** Neprogramátor neví, co znamená ENOENT ani co má udělat. Chyba vypadá jako pád aplikace.
- **Doporučená změna:**
  - Udělat malou mapu vzorů (ENOENT/„not found“, „/login“/auth, ECONNREFUSED, „model“) na českou větu a akční tlačítko
    (Otevřít Nastavení → Účty, Zkopírovat příkaz).
  - Surový text nechat pod rozbalovacím „Podrobnosti“.
- **Odhad náročnosti:** M
- **Důvěra v závěr:** vysoká

#### UX-004 – Obnovení stránky (F5) zneplatní okno
- **Priorita:** P2
- **Oblast:** UX
- **Místo:** `app.js:51–57` (token se z URL po načtení odstraní), `app.js:4148` (beforeunload jen při běhu nebo
  frontě), hláška `i18n.en.js:364`
- **Současný stav [živě]:**
  - Po obnovení stránky se okno přepne do stavu „Chybí přístupový klíč – Okno otevřete spouštěčem aplikace…“.
    Všechny akce pak vrací 401.
  - Varování před opuštěním stránky se zobrazí jen při běhu, frontě nebo přílohách.
  - Přepnutí jazyka si token předá samo (`app.js:1774`), ale F5 a Ctrl+R ne.
- **Dopad na uživatele:** Ctrl+R nebo F5 je reflex, např. když se zdá, že UI „zamrzlo“. Výsledkem je mrtvé okno,
  takže uživatel musí zavřít okno a znovu spustit spouštěč.
- **Doporučená změna:** Uložit token do `sessionStorage`. Ten patří jen k tomuto oknu a zaniká s ním, na disk se
  nedostane mimo profil prohlížeče a kompromis je potřeba posoudit (viz otevřené otázky). Druhá možnost je
  zachytit F5 a Ctrl+R klávesou a nabídnout „Znovu načíst bez ztráty přístupu“ přes stávající mechanismus
  `location.replace(...#t=)`. Minimálně by hláška po reloadu měla mít tlačítko, které okno zavře.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká (chování), střední (vhodné řešení, protože jde o bezpečnostní rozhodnutí)

#### UX-005 – „Přepnout na X a poslat znovu“ tiše začne nové sezení
- **Priorita:** P2
- **Oblast:** UX
- **Místo:** banner limitu `app.js:1869–1874`, `switchAccount()` `app.js:621–634` (volá `newSession()`)
- **Současný stav [kód]:** Tlačítko pošle poslední prompt pod jiným účtem. Přepnutí účtu ale vždy založí nové sezení,
  takže Claude nevidí předchozí konverzaci. Popisek o tom nic neříká.
- **Dopad na uživatele:** Uživatel čeká pokračování a Claude začne od nuly. Výsledek pak může být nekonzistentní
  nebo práce proběhne dvakrát.
- **Doporučená změna:** Když má sezení zprávy, doplnit pod tlačítko „Začne nové sezení bez předchozí konverzace.“
  Případně tlačítko přejmenovat na „Začít znovu na X“.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### UI-001 – Vybraný režim vypadá stejně jako hlavní tlačítko Odeslat
- **Priorita:** P2
- **Oblast:** UI
- **Místo:** lišta psaní, `app.css:58` (`.seg-item` checked), `app.css:260` (`.btn-accent`)
- **Současný stav [živě]:** Vybraný režim (AUTO), vybraný účet a *ODESLAT* jsou všechno plné akcentové pilulky stejné
  výšky, řezu a velkých písmen, v jedné řadě vedle dalších šesti ohraničených pilulek.
- **Dopad na uživatele:** Při rychlém pohledu se hůř rozlišuje *stav* (co je nastavené) od *akce* (co udělám).
  Primární akce nevyčnívá.
- **Doporučená změna:** Režimy zobrazit jako segmentový přepínač (společný rámeček, vybraný segment s jemnou výplní
  nebo podtržením). Plnou akcentovou výplň nechat jen pro *Odeslat* / *Poslat hned*. *Zastavit* by měl použít
  existující `.btn-danger` (`app.css:265`).
- **Odhad náročnosti:** S
- **Důvěra v závěr:** střední (designové doporučení podložené screenshoty; styl *Zastavit* za běhu neověřen živě)

#### UI-002 – Okraje ovládacích prvků mají kontrast ~1,4 : 1
- **Priorita:** P2
- **Oblast:** UI / Accessibility (WCAG 1.4.11 Non-text Contrast)
- **Místo:** `theme.css:14` (`--line: #2a2f3a`), `theme.css:56` (světlé `#d3d6dc`), použití `app.css:54, 67, 203, 262`
- **Současný stav [kód; výpočet z tokenů]:**
  - `--line` vůči `--bg #0f1115` má kontrast 1,41 : 1. Výplň polí `--gray-1` vůči pozadí má cca 1,07 : 1.
  - Okraje pole pro psaní, selectů, vyhledávání a nevybraných pilulek proto v klidovém stavu téměř splývají
    s pozadím.
  - Text samotný má kontrast výborný.
- **Dopad na uživatele:** Hranice polí a nevybraných voleb jsou hůř rozpoznatelné, hlavně pro slabozraké a na horších
  displejích. WCAG pro hranice ovládacích prvků vyžaduje 3 : 1.
- **Doporučená změna:** Přidat token `--line-strong` (orientačně `#5a6070` tmavé, `#8a909c` světlé) pro okraje
  *interaktivních* prvků. `--line` nechat pro dělicí čáry.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### UI-003 – Vlastní barva účtu může rozbít kontrast textu
- **Priorita:** P2
- **Oblast:** UI / Accessibility (WCAG 1.4.3)
- **Místo:** `theme.css:19` (`--on-accent: #000` napevno), `applyAccent()` `app.js:216–218`, výběr barvy
  `index.html:174`
- **Současný stav [kód]:**
  - Akcent účtu jde zvolit libovolně, ale text na akcentu je vždy černý.
  - V tmavém tématu je `--accent-ink` přímo akcent, takže tmavý akcent jako text na tmavém pozadí neprojde.
- **Dopad na uživatele:** Při tmavé nebo syté barvě účtu (tmavě modrá, vínová, fialová) jsou vlastní zprávy, tlačítka
  a vybrané volby špatně čitelné.
- **Doporučená změna:**
  - V `applyAccent()` spočítat jas akcentu a nastavit `--on-accent` na `#000` nebo `#fff`.
  - V tmavém tématu míchat `--accent-ink` k bílé, když je kontrast vůči `--bg` pod 4,5 : 1 (zrcadlí stávající
    `color-mix` ve světlém tématu).
  - Volitelně varovat přímo ve výběru barvy.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká

#### A11Y-001 – Chybí podpora režimu vysokého kontrastu (forced-colors)
- **Priorita:** P2
- **Oblast:** Accessibility (WCAG 1.4.11, 2.4.7)
- **Místo:** `app.css` neobsahuje `@media (forced-colors: active)`. Dotčená pravidla:
  `app.css:86, 206, 352, 387, 451, 468, 614, 630` (`:focus { outline: none; border-color… }`), `.seg-item input`
  s `opacity:0` (`app.css:49–62`), výběr přes `box-shadow` inset (např. seznam sezení a soubory)
- **Současný stav [kód]:** Ve Windows High Contrast se barvy okrajů sjednotí a `box-shadow` zmizí. Proto:
  - textová pole nemají viditelný focus;
  - vybraný režim, účet, téma ani jazyk se nedají odlišit;
  - aktuální sezení nebo soubor nemá značku.
- **Dopad na uživatele:** Aplikace cílí na Windows. Uživatelé s High Contrast nevidí, kde jsou a co je vybrané.
- **Doporučená změna:**
  - `outline: none` nahradit `outline: 2px solid transparent` (v forced-colors se zviditelní).
  - Přidat blok `@media (forced-colors: active)` se `Highlight` / `HighlightText` pro `:checked + span`
    a `[aria-current]`.
  - Indikátory přes `box-shadow` doplnit `border-left`.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká (kód), neověřeno na skutečném zařízení

#### RESP-001 – Pevná výška layoutu: konverzace se v menším okně téměř ztratí
- **Priorita:** P2
- **Oblast:** Responsive / Accessibility (WCAG 1.4.10 Reflow)
- **Místo:** `app.css:12–16` (`html, body { height:100% }`, grid `auto 1fr auto`), `app.css:79`, `279–284`, `528–540`
- **Současný stav [živě]:**
  - Při 1400×900 s bannerem a frontou dvou zpráv zbývá na konverzaci zhruba 300 px výšky. Banner je navíc přišpendlený
    nahoře v chatu.
  - Při 390×844 se nad konverzaci naskládá hlavička, sezení a banner a fronta zabere zbytek, takže z konverzace zbude
    pruh několika pixelů.
  - Při zoomu 200–400 % na notebooku nastane totéž.
- **Dopad na uživatele:** Uživatel s přiblížením nebo okno přichycené k polovině či třetině obrazovky nevidí, co Claude
  píše, což je hlavní obsah aplikace.
- **Doporučená změna:**
  - Dát `.chat` minimální výšku (např. `16rem`).
  - Pod cca 40rem šířky nebo 36rem výšky přepnout na `body { height:auto; min-height:100dvh }` s posunem stránky.
  - Sezení a Průběh na úzkých oknech sbalit do rozbalovacích sekcí.
  - Frontu s více položkami sbalit na „Fronta (2) ▸“.
- **Odhad náročnosti:** M
- **Důvěra v závěr:** vysoká

#### RESP-002 – Panel Model přetéká z obrazovky a nemá omezenou výšku
- **Priorita:** P2
- **Oblast:** Responsive
- **Místo:** `.runopts-panel` `app.css:322` (`position:absolute; bottom:…; left:0; width:23rem`)
- **Současný stav [živě]:**
  - Při šířce 1024 px sahá pravý okraj panelu na 1061 px, takže selecty Model a Effort a nápověda jsou useknuté.
  - Panel nemá `max-height` ani `overflow`, takže v nízkém okně horní předvolby vyjedou nad viditelnou oblast.
- **Dopad na uživatele:** Na běžném notebooku nebo v polovičním okně nejsou volby modelu, effortu a orchestrace celé
  dostupné.
- **Doporučená změna:**
  - Přidat `max-height: calc(100dvh - 8rem); overflow:auto`.
  - Ukotvit podle volného místa (`right:0`, když je panel vpravo), na úzkých oknech použít `position:fixed;
    inset-inline:1rem`.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká

#### FE-001 – Zpráva poslaná za běhu se při chybě ztratí
- **Priorita:** P2
- **Oblast:** Frontend
- **Místo:** `send()` `app.js:2171–2176`, `injectNow()` `app.js:2185–2207`
- **Současný stav [kód]:**
  - `send()` nejdřív vymaže pole a čekající přílohy a teprve pak volá `injectNow`.
  - Při síťové chybě nebo při jiném stavu než 409/404 (400, 500) se jen zobrazí `showError`. Text ani přílohy se
    nevrátí.
- **Dopad na uživatele:** Delší zpráva napsaná během práce Clauda zmizí a nedá se obnovit. Koncept se po odeslání
  také maže (`app.js:2165`).
- **Doporučená změna:** V chybových větvích vrátit prompt do `#prompt` (pokud je prázdné) a obnovit `S.pending`, nebo
  zprávu automaticky zařadit do fronty s poznámkou.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### FE-002 – Rychlé přepnutí sezení může promíchat historii
- **Priorita:** P2
- **Oblast:** Frontend
- **Místo:** `openSession()` `app.js:576–618`
- **Současný stav [kód]:** Funkce vyčistí chat, čeká na `apiJson(...)` a pak přidává bubliny. Chybí kontrola, že mezitím
  uživatel neotevřel jiné sezení.
- **Dopad na uživatele:** Když uživatel klikne na sezení A a hned na B, může se zpráva A objevit v chatu B. Pak
  pokračuje „v B“ s matoucím obsahem. Na loopbacku se okno pro tuto chybu otevře hlavně u velkých sezení.
- **Doporučená změna:** `const seq = ++S.openSeq;` a po `await` provést `if (seq !== S.openSeq) return;`, případně
  použít `AbortController`.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká (kód), frekvence neověřena

#### FE-003 – `app.js` jako 4 200řádkový globální monolit bez testů UI vrstvy
- **Priorita:** P2
- **Oblast:** Frontend / technický dluh
- **Místo:** `src/server/wwwroot/app.js` (4 178 ř.). Globální stav `S` a ad-hoc singletony (`PR`, `BG`, `AG`, `SQ`,
  `CTX`…). `main()` drátuje zhruba 100 posluchačů. Testy v `tests/` pokrývají jen vyčleněné moduly a server.
- **Současný stav [kód]:** Renderování, síť, stav běhu, nastavení, git i paleta jsou v jednom souboru a sahají si
  navzájem do DOM přes `#id`.
- **Dopad na uživatele:** Nepřímý, ale reálný: každá úprava UI (včetně oprav z tohoto auditu) je dražší a snadno
  rozbije jiné místo. Chyby typu FE-001 a FE-002 nejsou pokryté testy.
- **Doporučená změna:**
  - Postupně, bez build kroku, rozdělit soubor na ES moduly podle existujících švů (api, markdown, chat-render,
    run-stream/handleEvent, sessions, git-review, settings, palette).
  - Jako první vyčlenit reducer událostí běhu, aby šel testovat s `tests/fixtures/fake-claude.mjs`.
  - Nedělat to najednou.
- **Odhad náročnosti:** L
- **Důvěra v závěr:** vysoká

#### PERF-001 – Streamovaná odpověď se každý snímek celá znovu parsuje a sanitizuje
- **Priorita:** P2
- **Oblast:** Performance
- **Místo:** `scheduleRender()` `app.js:2747–2751`, `renderMd()` `app.js:85–93`
- **Současný stav [kód]:** Při každém `requestAnimationFrame` se celý dosavadní text zprávy pošle do `marked.parse`
  a `DOMPurify.sanitize` a nahradí se `innerHTML`. Náklad tak roste kvadraticky s délkou odpovědi. Zvýraznění kódu je
  při streamu vypnuté, což pomáhá.
- **Dopad na uživatele:** U dlouhých odpovědí (desítky kB, hodně kódu) se psaní může zadrhávat. Výběr textu
  v právě streamované bublině se každý snímek zruší, takže zkopírovat kus rozepsané odpovědi nejde.
- **Doporučená změna:** Nejdřív render omezit na 100–150 ms. Pak vykreslovat stabilní prefix (do posledního prázdného
  řádku mimo blok kódu) jen jednou a přepisovat pouze konec.
- **Odhad náročnosti:** M
- **Důvěra v závěr:** vysoká (mechanismus), střední (míra dopadu nebyla měřena)

### P3 – Nízká

#### UX-006 – Žargon a hustota v liště psaní a patičce
- **Priorita:** P3
- **Oblast:** UX
- **Místo:** lišta `index.html:96–125`, patička `index.html:387–395`, panel Model
- **Současný stav [živě]:**
  - V jedné řadě je 8–9 prvků: 4 režimy, Model, stav, Bokem, Přiložit a Odeslat.
  - Pojmy „Bokem“, „Effort“, „Orchestrace agentů“ a „Zhustit“ předpokládají znalost Claude Code.
  - Hodnoty effortu se i v české verzi zobrazují anglicky (`low / medium / high / xhigh / max`).
  - Patička ukazuje technický řetězec „claude-sonnet-5-5 • default • v2.1 • MCP 0 připojeno, 1 selhalo“.
- **Dopad na uživatele:** Vyšší kognitivní zátěž pro nové uživatele. Předvolby (Rychlé / Běžná práce / Důkladné) to
  ale dobře zmírňují.
- **Doporučená změna:**
  - Přeložit hodnoty effortu (nízký… maximální) a pojem „Effort“ doplnit vysvětlením („jak dlouho přemýšlí“).
  - „Bokem“ → „Otázka bokem“.
  - Patičku zkrátit na model a stav, detail dát do tooltipu nebo Přehledu sezení.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** střední (záleží na cílové skupině)

#### UX-007 – Nativní `confirm()` a skrytá ikona ↶ u návratu souborů
- **Priorita:** P3
- **Oblast:** UX
- **Místo:** `confirm()` na 6 místech (`app.js:549, 1502, 1729, 1769, 3399, 3788`), rewind `app.js:3375–3400`, styl
  `app.css:617–618`
- **Současný stav [kód]:**
  - Potvrzení mají dobrý obsah, ale používají systémový dialog s tlačítky OK/Zrušit (jazyk podle OS, mimo vzhled
    aplikace).
  - ↶ se ukazuje jen při hoveru nad vlastní zprávou a nepopisuje, že vrací *jen soubory*, ne konverzaci.
- **Dopad na uživatele:** Méně jistoty u nevratných akcí. Funkce návratu je špatně objevitelná.
- **Doporučená změna:**
  - Jeden znovupoužitelný `<dialog>` pro potvrzení s akčními popisky („Vrátit soubory“ / „Ponechat“).
  - Text začít větou „Konverzace zůstane, vrátí se jen soubory.“
  - ↶ ukazovat i při `:focus-within`.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká

#### UX-008 – Esc nezastaví běh
- **Priorita:** P3
- **Oblast:** UX
- **Místo:** README tabulka „Jako Claude Code v terminálu“ (Esc → *Zastavit*). V `app.js` jsou jen lokální obsluhy
  Escape (`app.js:354, 519, 534, 1449, 1722, 2567, 2639, 3592, 3896`).
- **Současný stav [kód]:** Esc zavírá dialogy, našeptávač a hledání, ale běh nezastaví. README ho uvádí jako
  ekvivalent terminálového Esc.
- **Dopad na uživatele:** Uživatel z terminálu stiskne Esc a nic se nestane. Musí najít tlačítko *Zastavit*.
- **Doporučená změna:** Esc v prázdném poli pro psaní, když neběží žádný dialog ani našeptávač, zastaví běh.
  Případně dvojité Esc, aby nedošlo k nechtěnému zastavení. Druhá možnost je upřesnit README.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** střední (je otázka, zda šlo o slib zkratky)

#### UX-009 – Nekonzistentní pojmenování a duplicitní přepínač oznámení
- **Priorita:** P3
- **Oblast:** UX
- **Místo:** `index.html:42, 289`, `app.js:1138, 1152–1153`, `index.html:235, 394`
- **Současný stav [kód + živě]:**
  - Stejná funkce má různé názvy: „větev…“ (tlačítko) / „Změny v projektu“ (dialog) / „Změny v gitu“ (paleta, README).
  - „Statistiky“ / „Statistiky a limit účtu“ / „Statistiky v čase“ / „Historie a grafy“.
  - „Bokem“ / „Otázka bokem“.
  - Plán: „Plán čeká na schválení“ / „Plán ke schválení“ / „Plán je výše – schválit?“.
  - Přepínač oznámení je v patičce i v Nastavení.
- **Dopad na uživatele:** Hledání funkcí v paletě a orientace jsou mírně ztížené.
- **Doporučená změna:** Sjednotit na jeden název pro každou funkci (glosář v `i18n`), přepínač v patičce zrušit nebo
  změnit na ikonu se stavem.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### UX-010 – Selhání „Zastavit“ se tiše spolkne
- **Priorita:** P3
- **Oblast:** UX / Frontend
- **Místo:** `stop()` `app.js:2932–2939`
- **Současný stav [kód]:** `try { await api(...stop) } catch { }` a nekontroluje se `res.ok`. Stav zůstane „Zastavuji…“
  bez dalšího vývoje.
- **Dopad na uživatele:** Uživatel neví, zda Claude stále pracuje.
- **Doporučená změna:** Při chybě zobrazit banner „Zastavení se nepovedlo – zkusit znovu“. Po N sekundách použít
  `run.controller.abort()`, což zastaví běh i na serveru (`runstream.mjs:20`).
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### UI-004 – Čip vybraného nedostupného účtu je zároveň „vybraný“ i přeškrtnutý
- **Priorita:** P3
- **Oblast:** UI
- **Místo:** hlavička, `app.css:301–302`, `app.js:191–194`
- **Současný stav [živě]:** Vybraný, ale nedostupný účet má akcentovou výplň (vybraný) a současně přeškrtnutý
  a ztlumený text. Vypadá rozbitě a nečitelně.
- **Dopad na uživatele:** Nejasný stav: je účet aktivní, nebo ne?
- **Doporučená změna:** Nedostupný účet zobrazit s ikonou varování a textem, bez přeškrtnutí. Výplň zachovat jen pro
  skutečně použitelný účet.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** střední

#### UI-005 – Typografická škála: 20+ velikostí, mikro-popisky 10–11,5 px
- **Priorita:** P3
- **Oblast:** UI / Accessibility
- **Místo:** `app.css`. Tokeny existují jen `--fs-small` a `--fs-body`, jinak literály `.62–1.05rem`. Mikro-popisky
  `.tool-name`, `.tool-badge`, `.s-meta`, `.queue-mode`, `.set-badge`, `.attach-ext` (až `.62rem`) a grafy 11 px.
- **Současný stav [kód]:** Velikosti se liší o 1 px nebo méně. Malé verzálky s prostrkáním jsou na hranici čitelnosti.
- **Dopad na uživatele:** Nejednotný rytmus a horší čitelnost metadat.
- **Doporučená změna:** Zavést zhruba 5 kroků (`--fs-2xs .75rem` … `--fs-lg`) a minimum 12 px pro verzálkové štítky.
- **Odhad náročnosti:** M (mechanická práce)
- **Důvěra v závěr:** střední (spíš designové doporučení)

#### UI-006 – Unicode znaky jako ikony renderují nejednotně
- **Priorita:** P3
- **Oblast:** UI
- **Místo:** tlačítka fronty ↑ ↓ ✎ ↩ ✕, ⑂ a ✎ u sezení, ◆ ✓ ✕ ◌ • (`app.css:579–587`), + / − v kartách
- **Současný stav [živě]:** Znaky pocházejí z různých záložních fontů, takže se liší tloušťkou, velikostí a účařím
  (ve frontě je to vidět). Na některých systémech se mohou zobrazit jako emoji.
- **Dopad na uživatele:** Méně uhlazený dojem a nepředvídatelné vykreslení na macOS či jiných fontech.
- **Doporučená změna:** Malý inline SVG sprite (cca 8 ikon, `currentColor`). Rychlá varianta je přidat U+FE0E.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** střední

#### UI-007 – Slabá hierarchie tlačítek a nevýrazné hover stavy
- **Priorita:** P3
- **Oblast:** UI
- **Místo:** `app.css:253–264`, `.btn-accent:hover` `app.css:261`, `.tool > summary`
- **Současný stav [živě + kód]:**
  - Všechna tlačítka jsou ohraničené verzálkové pilulky (SOUBORY, PŘÍKAZY, NASTAVENÍ, BOKEM, PŘILOŽIT…) a navigace,
    nastavení i akce vypadají stejně.
  - Hover u akcentového tlačítka přepne výplň na téměř bílou (`var(--fg)`) a ztratí barvu účtu.
  - Klikatelná hlavička karty nástroje nemá hover.
- **Dopad na uživatele:** Vizuální šum a slabší rozlišení důležitého od vedlejšího.
- **Doporučená změna:**
  - Navigaci v hlavičce dát do běžného písma jako textová tlačítka, verzálkové pilulky nechat pro 2–3 klíčové
    ovládací prvky.
  - Hover u akcentu udělat přes `color-mix(in oklab, var(--accent), var(--fg) 18%)`.
  - Kartám přidat hover pozadí.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** střední (designové doporučení)

#### UI-008 – Hlavička zabírá dva řádky i na širokém okně
- **Priorita:** P3
- **Oblast:** UI / Responsive
- **Místo:** `index.html:26–46`. Srovnání `docs/screenshots/01-start.png` (jeden řádek, ~70 px) s živým stavem při
  1400 px (dva řádky, ~122 px).
- **Současný stav [živě]:** Po přidání tlačítek Soubory, Příkazy a Nastavení se název aplikace zalomil na samostatný
  řádek i při šířce 1400 px.
- **Dopad na uživatele:** Konverzace přijde o zhruba 50 px výšky, což zhoršuje RESP-001.
- **Doporučená změna:** Na širokých oknech vrátit jednořádkové uspořádání (název vlevo, ovládání vpravo, menší název)
  a zalamovat až pod cca 70rem.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká

#### UI-009 – Zastaralé screenshoty v README
- **Priorita:** P3
- **Oblast:** Dokumentace / produkt
- **Místo:** `docs/screenshots/01–04.png`
- **Současný stav [živě]:** Screenshoty nemají tlačítka Soubory, Příkazy, Nastavení, Model, Bokem ani režimy
  Úpravy a Ručně a ukazují starší jednořádkovou hlavičku.
- **Dopad na uživatele:** Nový uživatel (nebo Claude při instalaci podle README) čeká jiné rozhraní.
- **Doporučená změna:** Přegenerovat screenshoty, ideálně skriptem podle `.test-state/a11y.mjs`, aby to šlo opakovat.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### A11Y-002 – Všechna hlášení čtečce jsou `assertive`
- **Priorita:** P3
- **Oblast:** Accessibility (WCAG 4.1.3)
- **Místo:** `index.html:357` (`#announce aria-live="assertive"`), `announce()` v `app.js`
- **Současný stav [kód + živě]:** Rutinní potvrzení (zkopírováno, přejmenováno, CSV staženo) přerušují čtečku stejně
  jako žádost o svolení.
- **Dopad na uživatele:** Uživatel čtečky je zbytečně vyrušován.
- **Doporučená změna:** `announce(text, 'polite' | 'assertive')` se dvěma regiony. Assertive ponechat pro svolení,
  chyby a limity.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### A11Y-003 – Důležité vysvětlení jen v atributu `title`
- **Priorita:** P3
- **Oblast:** Accessibility (WCAG 3.3.2)
- **Místo:** režimy Úpravy a Ručně `index.html:101–102`, důvod nedostupnosti účtu (`app.js:197`), tlačítka
  `index.html:44, 119–120, 123`
- **Současný stav [kód]:** Vysvětlení se zobrazí jen při hoveru myší. Na klávesnici, dotyku a spolehlivě ani ve čtečce
  není dostupné.
- **Dopad na uživatele:** Uživatel bez myši nezjistí rozdíl mezi Úpravy a Ručně ani proč nejde použít účet.
- **Doporučená změna:** Vysvětlení dát do viditelné nápovědy nebo `aria-describedby` (jako u `.runopts-hint`).
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### A11Y-004 – Malé a jen při hoveru viditelné ovládací prvky
- **Priorita:** P3
- **Oblast:** Accessibility (WCAG 2.5.8)
- **Místo [živě, změřeno]:**
  - checkbox `#chrome-toggle` 16×16 px;
  - tlačítka v patičce (`#foot-overview`, `#foot-cost`, `#notify-toggle`) jsou vysoká 14 px;
  - `#git` 22 px;
  - ✎ a ⑂ u sezení a ↶ u zpráv mají `opacity:0` až do hoveru (`app.css:88–90, 617–618`).
- **Dopad na uživatele:** Hůř se trefují myší i dotykem. Akce u sezení jsou bez myši neobjevitelné (při focusu se
  zobrazí).
- **Doporučená změna:** Minimální výška 24 px (padding v patičce), `@media (hover:none) { opacity:1 }`, ↶ ukazovat i při
  `:focus-within`.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### A11Y-005 – Pořadí nadpisů: karta plánu má `h1` uvnitř konverzace
- **Priorita:** P3
- **Oblast:** Accessibility (best practice)
- **Místo:** karta plánu (markdown „# Plán“ se vykreslí jako `h1`) a `.perm-title` (`h3`)
- **Současný stav [živě, axe]:**
  - axe hlásí `heading-order` (moderate) u `.perm-title`.
  - Struktura nadpisů v konverzaci: `H1 Agent Command Desk | H2 Sezení | H1 Plán | H3 Bash`.
- **Dopad na uživatele:** Navigace čtečkou po nadpisech je méně logická.
- **Doporučená změna:** Nadpisy v markdownu odpovědí posunout o dvě úrovně (h1 → h3), nadpisy karet dát do `h2`/`h3`
  konzistentně.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### A11Y-006 – Sémantika palety příkazů
- **Priorita:** P3
- **Oblast:** Accessibility (WCAG 4.1.2)
- **Místo:** `app.js:1204–1205`, `index.html:279`
- **Současný stav [kód]:** Nadpisy skupin mají `role=presentation`, takže čtečka název skupiny nepřečte. `aria-expanded`
  je napevno `true` i bez výsledků. Přepínač oznámení navíc nese stav dvakrát (text „vypnuto“ i `aria-pressed`).
- **Dopad na uživatele:** Menší srozumitelnost pro uživatele čteček.
- **Doporučená změna:** `role=group` + `aria-labelledby`, `aria-expanded` podle počtu položek. U oznámení buď stálý
  popisek s `aria-pressed`, nebo měnící se text bez něj.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** střední

#### RESP-003 – Fronta a Nastavení přetékají v úzkém okně
- **Priorita:** P3
- **Oblast:** Responsive
- **Místo [živě, 390 px]:**
  - položky fronty sahají na 450 px: pět tlačítek akcí vytlačí text zprávy na jeden znak na řádek („D / a / l…“);
  - formulář Nastavení → Projekty sahá na 491 px.
- **Dopad na uživatele:** V úzkém okně (přichycené ke třetině obrazovky) jsou fronta a nastavení obtížně použitelné.
- **Doporučená změna:** Akce fronty pod cca 30rem schovat do menu „⋯“ nebo zalomit pod text. Pole nastavení dát pod
  sebe (`grid-template-columns: 1fr`).
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká (měřeno), relevance závisí na tom, jak se aplikace používá

#### RESP-004 – Široké dialogy v nízkém okně mohou zmenšit obsah na nulu
- **Priorita:** P3
- **Oblast:** Responsive
- **Místo:** `.dialog--wide` `app.css:363–367` (`height:min(88vh,60rem)`, `overflow:hidden`), `app.css:395`
- **Současný stav [pravděpodobné]:** Při nízkém okně zaberou hlavička, lišta komentářů a nápověda výšku a diff nebo
  náhled souboru se zmenší. Dialog sám nescrolluje. Při 900 px výšky bylo vše v pořádku (ověřeno), nižší výšky
  testovány nebyly.
- **Dopad na uživatele:** V nízkém okně nejde číst diff.
- **Doporučená změna:** Pod `max-height: 36rem` nastavit `.dialog--wide { height:auto; max-height:96vh; overflow:auto }`
  a dát `.git-body` `min-height: 18rem`.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** střední

#### FE-004 – Přerušený stream hlásí „Běh se nepodařilo spustit“
- **Priorita:** P3
- **Oblast:** Frontend
- **Místo:** `app.js:2283–2285`, `runstream.mjs:20`
- **Současný stav [kód]:**
  - Chyba čtení streamu uprostřed běhu (např. pád serveru) končí stejnou hláškou jako selhání startu.
  - Stream ukončený bez události `exit` se jako chyba nehlásí.
  - Zastavení běhu po zavření okna je záměrné a správné.
- **Dopad na uživatele:** Uživatel si myslí, že se nic nestalo, přitom Claude mohl už měnit soubory.
- **Doporučená změna:** Rozlišit chybu před první událostí a po ní („Spojení se serverem se přerušilo, běh byl
  zastaven – zkontrolujte změny“), s odkazem na *Změny v projektu*.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká

#### FE-005 – Tiché chyby síťových volání, duplicitní SSE parser, chybí indikátor offline
- **Priorita:** P3
- **Oblast:** Frontend
- **Místo:**
  - `app.js` obsahuje 33× `catch {`, z toho 10× prázdné `catch { }`;
  - SSE parser je dvakrát: `app.js:2269–2285` a `app.js:3485–3503` (verze pro Otázku bokem je méně robustní);
  - chybí handler `unhandledrejection`.
- **Současný stav [kód]:** Když server spadne v klidu, UI se nezmění, dokud neselže další akce. Selhání načtení sezení
  nebo gitu na pozadí nechá zastaralá data bez upozornění.
- **Dopad na uživatele:** Matoucí situace typu „nic se neděje“.
- **Doporučená změna:**
  - Jeden příznak `S.online` z pravidelného dotazu a chyb `fetch` se stálým čipem „Server nedostupný“.
  - Společná funkce `readSse(res)`.
  - Globální handler `unhandledrejection` s nenápadnou hláškou.
- **Odhad náročnosti:** S
- **Důvěra v závěr:** vysoká

#### FE-006 – Mezery v překladu
- **Priorita:** P3
- **Oblast:** Frontend / i18n
- **Místo:** `app.js:3532` (`'## Vy'` v exportu i v angličtině), `app.js:548` (česká podmínka mimo `_t`), `i18n.js:16`
  (`key in EN` na prostém objektu)
- **Současný stav [kód]:**
  - Export konverzace v angličtině obsahuje „## Vy“.
  - Lookup přes `in` by zachytil i klíče z `Object.prototype` (teoretické).
  - Jinak je překlad kvalitní, anglické UI bylo ověřeno živě.
- **Dopad na uživatele:** Drobné nekonzistence v anglické verzi.
- **Doporučená změna:** Řetězce protáhnout přes `_t()` a použít `Object.hasOwn(EN, key)`.
- **Odhad náročnosti:** XS
- **Důvěra v závěr:** vysoká

#### PERF-002 – Načtení dlouhého sezení vykreslí vše najednou
- **Priorita:** P3
- **Oblast:** Performance
- **Místo:** `openSession()` `app.js:596–610`
- **Současný stav [kód; dopad hypotéza]:** Každá zpráva projde `marked`, `DOMPurify` a `hljs` synchronně na hlavním
  vlákně. Každý `append` navíc volá posun dolů s vynuceným layoutem.
- **Dopad na uživatele:** U sezení se stovkami tahů může okno na pár sekund ztuhnout.
- **Doporučená změna:** Vykreslit posledních cca 30 položek a starší až na „Zobrazit starší“. Vkládat přes
  `DocumentFragment` a zvýrazňovat kód líně (IntersectionObserver).
- **Odhad náročnosti:** M
- **Důvěra v závěr:** střední (neměřeno)

---

## 6. Doporučená vylepšení

Nejde o chyby, ale o příležitosti s jasným přínosem:

1. **Startovní tipy v prázdném stavu.** Pod „Co dnes uděláme?“ dát 2–3 nenápadné příklady nebo zkratky (Ctrl+K,
   `/`, `@`, Plán vs. Auto). Velká plocha by pak pomáhala začít.
2. **Viditelnost orchestrace.** U volby „Orchestrace agentů“ dát krátkou poznámku „může rychleji čerpat limit“
   a v patičce malý odznak, když je zapnutá. Teď je informace jen v nápovědě panelu Model.
3. **„Připomínkovat“ → „Napsat připomínky k plánu“** a po odeslání zprávu, že Claude plán přepracuje a nebude ho
   spouštět.
4. **Archivace nebo skrytí sezení.** Seznam sezení jen roste. Archivace s možností vrátit by pomohla (jen pokud to
   Claude Code dovolí bez mazání dat).
5. **Uživatelské bubliny.** Dlouhé vlastní zprávy jsou celé tučně v nadpisovém fontu na syté výplni. U delších textů
   zvážit běžný řez nebo světlejší výplň s akcentovým okrajem.
6. **Pozadí kódu.** `--code-bg: #000` v tmavé kartě působí tvrdě. Zvážit `#0b0d11`.
7. **Skript na screenshoty a vizuální regresi.** Existující harness `.test-state/a11y.mjs` rozšířit o pevnou sadu
   snímků (4 viewporty × 2 témata) a axe do CI. Tím se pohlídá RESP-00x i budoucí změny.
8. **Kontrast akcentu přímo v Nastavení.** Při výběru barvy účtu ukázat náhled textu na akcentu s poměrem
   kontrastu.

---

## 7. Doporučený plán úprav

### Quick wins (malá náročnost, citelný přínos)
| Pořadí | ID | Proč teď |
|---|---|---|
| 1 | FE-001 | Několik řádků, zabrání ztrátě napsaného textu |
| 2 | UX-005 | Jedna věta v banneru, zabrání omylu s kontextem |
| 3 | UI-002 | Jeden nový token, splní WCAG 1.4.11 a zlepší čitelnost polí |
| 4 | RESP-002 | `max-height` a ukotvení panelu Model, opraví přetékání na 1024 px |
| 5 | UX-010, A11Y-002, A11Y-003, A11Y-004, A11Y-005 | Drobné úpravy přístupnosti a zpětné vazby |
| 6 | UX-009, FE-006, UI-009 | Sjednocení názvů, překlad, nové screenshoty |

### Krátkodobé (důležité, navazují)
1. **UX-001** stav účtu jako první krok (+ **UI-004** vzhled nedostupného čipu, + **UX-003** srozumitelné chyby).
   Jde o jeden balík „když něco nefunguje, řekni co dělat“.
2. **RESP-001 + UI-008 + RESP-003**: pružný layout pro menší okna. Začít minimální výškou chatu a jednořádkovou
   hlavičkou, sbalitelné panely přidat až potom.
3. **UX-004**: ošetření F5 (nejdřív rozhodnout o bezpečnostním kompromisu, viz otázky).
4. **UI-003 + A11Y-001**: kontrast vlastního akcentu a forced-colors (obojí jen v CSS a `applyAccent`).
5. **FE-002, FE-004, FE-005**: robustnost načítání sezení a síťových chyb.
6. **UI-001, UI-007**: hierarchie tlačítek (nejdřív se shodnout na směru, je to designová volba).

### Dlouhodobé (koncepční)
1. **FE-003**: postupné rozdělení `app.js` na moduly s testovatelným reducerem událostí běhu. Udělat to *před* většími
   novými funkcemi a ne najednou.
2. **PERF-001, PERF-002**: inkrementální render streamu a líné načítání dlouhých sezení (po FE-003 výrazně snazší).
3. **UX-002**: průvodce prvním spuštěním, pokud se potvrdí, že aplikaci budou nastavovat i netechničtí uživatelé.
4. **UI-005, UI-006**: typografická škála a SVG ikony jako jeden „design polish“ krok.

Celkovou změnu designu ani architektury nedoporučuji. Základ je zdravý a všechna doporučení na něj navazují.

---

## 8. Otevřené otázky a nejistoty

1. **Kdo je cílový uživatel?** Vývojář, který zná Claude Code, nebo i méně techničtí kolegové ze spolku? Podle toho se
   mění priorita UX-002, UX-006 a UX-003 (u vývojářů mohou klesnout na P3).
2. **Kdo aplikaci nastavuje?** README počítá s instalací přes Claude Code. Pokud nastavení dělá vždy technik, je
   průvodce prvním spuštěním (UX-002) méně důležitý.
3. **Token a F5 (UX-004):** je přijatelné držet token v `sessionStorage` okna? Nebo má být ztráta tokenu při reloadu
   zachována jako bezpečnostní vlastnost (`docs/security.md`, bod 2)?
4. **Jaké velikosti oken se reálně používají?** Malé notebooky, okno přichycené k polovině obrazovky, zoom? Na tom
   závisí priorita RESP-001 a RESP-003.
5. **Esc a zastavení (UX-008):** má tabulka v README znamenat zkratky, nebo jen odpovídající funkce?
6. **Jak dlouhá jsou typická sezení?** Bez reálných dat je dopad PERF-001 a PERF-002 jen odhad. Doporučuji jednou
   změřit v DevTools (Performance) na dlouhém sezení.
7. **Uživatelé s High Contrast nebo čtečkou:** jsou mezi uživateli? Pokud ano, A11Y-001 a A11Y-002 stoupají na P1/P2
   a je potřeba otestovat s NVDA.
8. **Mazání a archivace sezení:** záměrně chybí (data patří Claude Code), nebo je to mezera?
9. **Nenaměřené toky:** skutečný stream, limity, auto-pokračování, rewind a fork nebyly v tomto auditu živě
   vyzkoušené. Doporučuji jeden řízený průchod s testovacím účtem.

---

## 9. Závěrečné hodnocení

Agent Command Desk je kvalitně postavený nástroj s jasným účelem: dát práci s Claude Code přehled, bezpečí a pohodlí,
které terminál nemá. Zvlášť dobře zvládá těžké části: plánování se schválením, frontu, limity, bezpečnostní hranice
a přístupnost základních ovládacích prvků. To je vzácné u projektu bez frameworku a jedné hlavní autorské ruky.

Největší rezervy nejsou ve vzhledu, ale v **odolnosti vůči nečekaným situacím**: nedostupný účet, surová chyba, F5,
malé okno, selhání sítě. Zkušený uživatel tyto situace obejde, nový uživatel na nich ztroskotá. Druhou příležitostí je
**udržitelnost UI**: 4 200řádkový `app.js` začne brzdit každý další krok. Postupné rozdělení s testy pro tok událostí
se vrátí rychle.

Pokud se opraví quick wins a balík kolem UX-001 a RESP-001, aplikace se posune z „výborná pro autora a pokročilé“ na
„spolehlivá i pro nové kolegy“, a to bez zásahu do její podstaty.
