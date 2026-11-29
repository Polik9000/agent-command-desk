// Čisté pomocné funkce rozhraní bez DOM (testy: tests/ui-util.test.mjs): kontrast barev účtu, posun nadpisů z Markdownu,
// srozumitelné vysvětlení častých chyb Claude Code. V prohlížeči window.AcdUtil, v testech globalThis.AcdUtil.
(function (root) {
  const _t = root._t || ((s, ...a) => s.replace(/\{(\d+)\}/g, (m, i) => (i < a.length ? String(a[i]) : m)));

  /** '#rgb' | '#rrggbb' | 'rgb(r, g, b)' → [r, g, b] nebo null. */
  function parseColor(s) {
    s = String(s || '').trim();
    let m = /^#([0-9a-f]{3})$/i.exec(s);
    if (m) return [...m[1]].map((c) => parseInt(c + c, 16));
    m = /^#([0-9a-f]{6})$/i.exec(s);
    if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
    m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(s);
    return m ? [+m[1], +m[2], +m[3]].map((v) => Math.min(255, v)) : null;
  }
  const hex = (rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  /** Relativní jas podle WCAG. */
  function luminance(rgb) {
    const [r, g, b] = rgb.map((v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  function contrast(a, b) {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  }
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  /** Barva textu na akcentu: černá, nebo bílá – podle vyššího kontrastu. */
  function onAccent(accent) {
    const a = parseColor(accent);
    if (!a) return '#000';
    return contrast(a, [0, 0, 0]) >= contrast(a, [255, 255, 255]) ? '#000' : '#fff';
  }
  /**
   * Akcent jako text na pozadí motivu (min. 4,5 : 1). Tmavý motiv: akcent sám, jinak zesvětlený; světlý motiv: výchozí
   * theme.css míchá 45 % akcentu s černou (zde aproximace, s rezervou), jinak se ztmaví.
   * @returns {{color: string, adjusted: boolean}|null} adjusted=false → ponechat výchozí hodnotu z theme.css
   */
  function accentInk(accent, bg, light) {
    const a = parseColor(accent), b = parseColor(bg);
    if (!a || !b) return null;
    const toward = light ? [0, 0, 0] : [255, 255, 255];
    const base = light ? mix(a, [0, 0, 0], 0.55) : a;
    if (contrast(base, b) >= (light ? 5 : 4.5)) return { color: hex(base), adjusted: false };
    for (let t = 0.05; t <= 1.0001; t += 0.05) {
      const c = mix(base, toward, t);
      if (contrast(c, b) >= 4.5) return { color: hex(c), adjusted: true };
    }
    return { color: hex(toward), adjusted: true };
  }
  /** Nadpis z Markdownu v konverzaci: o dvě úrovně níž (h1 → h3 … nejvýš h6), aby nepřebíjel nadpisy stránky. */
  const shiftHeading = (level) => Math.min(6, Math.max(1, level) + 2);

  /*
   * Časté chyby → česká věta, co dělat, a akce (tlačítko v aplikaci). Pořadí = priorita (první shoda vyhrává).
   * action: 'login' (Nastavení → Účty), 'model' (panel Model), 'restart' (zavřít a spustit znovu), 'new' (nové sezení), null.
   * Limity účtu řeší aplikace zvlášť (banner s odpočtem), sem nepatří.
   */
  const ERROR_RULES = [
    { re: /failed to fetch|networkerror when attempting|load failed|ECONNRESET.*127\.0\.0\.1|ECONNREFUSED 127\.0\.0\.1/i, action: 'restart',
      text: () => _t('Aplikace (její místní server) neodpovídá.'),
      hint: () => _t('Zavřete okno a spusťte aplikaci znovu spouštěčem. Rozpracované změny v souborech zůstávají.') },
    { re: /\bENOENT\b.*\b(spawn|claude)|spawn\b.*\bENOENT|is not recognized as (an internal|the name)|command not found|claude(\.exe)?: not found/i, action: null,
      text: () => _t('Claude Code se nepodařilo spustit – program nebyl nalezen.'),
      hint: () => _t('Zkontrolujte, že je Claude Code nainstalovaný (v terminálu: claude --version) a že cesta claudeExe v local/config.json je správná.') },
    { re: /(please )?run \/login|not logged in|please (log|sign) ?in|invalid api key|oauth token (has )?expired|authentication[_ ](error|failed)|(api error|http|status)[: ]*401\b|není ověřen|není přihlášen/i, action: 'login',
      text: () => _t('Účet není přihlášený nebo přihlášení vypršelo.'),
      hint: () => _t('Přihlaste účet znovu: Nastavení → Účty → Příkaz pro přihlášení, v terminálu pak /login. U účtu s API klíčem tam zadejte platný klíč.') },
    { re: /prompt is too long|context (length|window)|too many tokens|maximum context/i, action: 'new',
      text: () => _t('Konverzace se už nevejde do paměti modelu.'),
      hint: () => _t('Pošlete příkaz /compact (zhustí kontext), nebo začněte nové sezení.') },
    { re: /issue with the selected model|run \/model\b|(model|modelu)\b.{0,60}\b(not found|not_found|does not exist|invalid|not available|unknown|není k dispozici)|invalid model|unknown model|model_not_found/i, action: 'model',
      text: () => _t('Zvolený model není pro tento účet k dispozici.'),
      hint: () => _t('V panelu Model vyberte jiný model (nebo Výchozí) a pošlete zprávu znovu.') },
    { re: /\b529\b|overloaded/i, action: null,
      text: () => _t('Služba Claude je teď přetížená.'),
      hint: () => _t('Nejde o chybu u vás. Zkuste to prosím za pár minut znovu.') },
    { re: /(api error|http|status)[: ]*5\d\d\b|internal server error|api_error/i, action: null,
      text: () => _t('Služba Claude hlásí dočasnou chybu.'),
      hint: () => _t('Zkuste to za chvíli znovu. Pokud chyba trvá, podívejte se na status.anthropic.com.') },
    { re: /ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNREFUSED|ECONNRESET|getaddrinfo|network (error|is unreachable)|socket hang up|fetch failed/i, action: null,
      text: () => _t('Spojení se službou Claude se nepodařilo.'),
      hint: () => _t('Zkontrolujte připojení k internetu (případně VPN či proxy) a zkuste to znovu.') },
    { re: /ENOSPC|no space left/i, action: null,
      text: () => _t('Na disku došlo místo.'),
      hint: () => _t('Uvolněte místo na disku a zkuste to znovu.') },
    { re: /\bEACCES\b|\bEPERM\b|access is denied|přístup byl odepřen/i, action: null,
      text: () => _t('Chybí oprávnění ke složce nebo souboru.'),
      hint: () => _t('Soubor může mít otevřený jiný program, nebo je složka jen pro čtení. Zavřete ho a zkuste to znovu.') },
  ];
  /** Surový text chyby → { text, hint, action } nebo null (neznámá chyba – ukáže se, jak přišla). */
  function explainError(raw) {
    const s = String(raw || '');
    if (!s.trim()) return null;
    for (const r of ERROR_RULES) if (r.re.test(s)) return { text: r.text(), hint: r.hint(), action: r.action };
    return null;
  }

  /**
   * Kde končí „hotová“ část rozepsané odpovědi v Markdownu (PERF-001): index začátku posledního neodsazeného řádku
   * po prázdném řádku mimo blok kódu (``` nebo ~~~), který nezačíná položkou seznamu. Text před ním se vykreslí
   * stejně, ať přijde cokoli dál. Jinak 0.
   * Odsazený řádek hranicí není (pokračování položky by se samostatně vykreslilo jako blok kódu) a položka seznamu
   * taky ne (seznam s prázdnými řádky mezi položkami by se rozpadl na dva).
   */
  function stableCut(text) {
    const s = String(text || '');
    let pos = 0, cut = 0, fence = null, prevBlank = false;
    for (const line of s.split('\n')) {
      const body = line.replace(/\r$/, '');
      if (fence) {
        const m = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(body);
        if (m && m[1][0] === fence[0] && m[1].length >= fence.length) fence = null;
        prevBlank = false;
      } else {
        if (prevBlank && /^\S/.test(body) && !/^(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/.test(body)) cut = pos;
        const m = /^ {0,3}(`{3,}|~{3,})/.exec(body);
        if (m) fence = m[1];
        prevBlank = body.trim() === '';
      }
      pos += line.length + 1;
    }
    return cut;
  }

  root.AcdUtil = { parseColor, luminance, contrast, onAccent, accentInk, shiftHeading, explainError, stableCut };
})(typeof window !== 'undefined' ? window : globalThis);
