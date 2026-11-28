'use strict';
/* Fronta zpráv – čistá logika bez DOM (testy: tests/queue.test.mjs).
   Položka patří k jednomu účtu, projektu a sezení a nikdy se neodešle jinam.
   Po přerušení (Stop, chyba, limit, plán ke schválení) je fronta pozastavena a nic se samo neodešle. */
(function (root) {
  const MAX_ITEMS = 20;
  const MAX_PROMPT = 100000;
  /** Důvody pozastavení → text pro UI. */
  const PAUSE_TEXT = {
    stopped: _t('Běh byl zastaven.'),
    error: _t('Běh skončil chybou.'),
    limit: _t('Účet narazil na limit.'),
    plan: _t('Plán čeká na schválení.'),
    context: _t('Fronta patří k jinému sezení, účtu nebo projektu.'),
    manual: _t('Pozastaveno.'),
  };

  class MessageQueue {
    constructor() {
      /** @type {{id:number, prompt:string, mode:string, account:string, project:string, sessionId:string|null, run:any, attachments:any[]}[]} */
      this.items = [];
      /** @type {string|null} */
      this.paused = null;
      this.nextId = 1;
    }

    get length() { return this.items.length; }
    get pauseText() { return this.paused ? PAUSE_TEXT[this.paused] || PAUSE_TEXT.manual : ''; }

    /**
     * Přidá zprávu. `run` = právě běžící běh; dokud nezná své sezení (nové sezení), doplní ho bindSession.
     * @returns {{id:number}} @throws {Error}
     */
    add({ prompt, mode, account, project, sessionId, run, attachments, opts }) {
      const text = String(prompt || '').trim();
      if (!text) throw new Error(_t('Prázdná zpráva.'));
      if (text.length > MAX_PROMPT) throw new Error(_t('Zpráva je příliš dlouhá.'));
      if (this.items.length >= MAX_ITEMS) throw new Error(_t('Fronta je plná (max. {0}).', MAX_ITEMS));
      if (!['auto', 'plan', 'acceptEdits', 'default'].includes(mode)) throw new Error(_t('Neplatný režim.'));
      const files = Array.isArray(attachments) ? attachments.slice(0, 10) : [];
      const item = { id: this.nextId++, prompt: text, mode, account, project, sessionId: sessionId || null, run: run || null,
        attachments: files, opts: opts && typeof opts === 'object' ? { ...opts } : {} };
      this.items.push(item);
      return item;
    }

    /** Běh se dozvěděl id sezení (init) → doplnit položkám, které na něj čekají. */
    bindSession(run, sessionId) {
      if (!run || !sessionId) return;
      for (const it of this.items) if (!it.sessionId && it.run === run) it.sessionId = sessionId;
    }

    remove(id) { this.items = this.items.filter((i) => i.id !== id); if (!this.items.length) this.paused = null; }

    move(id, delta) {
      const i = this.items.findIndex((x) => x.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= this.items.length) return false;
      const [it] = this.items.splice(i, 1);
      this.items.splice(j, 0, it);
      return true;
    }

    /** Přesune položku na pozici `index` (po vyjmutí; mimo rozsah se ořízne). */
    moveTo(id, index) {
      const i = this.items.findIndex((x) => x.id === id);
      if (i < 0) return false;
      const [it] = this.items.splice(i, 1);
      const j = Math.max(0, Math.min(this.items.length, index));
      this.items.splice(j, 0, it);
      return i !== j;
    }

    update(id, prompt) {
      const it = this.items.find((x) => x.id === id);
      const text = String(prompt || '').trim();
      if (!it) return false;
      if (!text) throw new Error(_t('Prázdná zpráva.'));
      if (text.length > MAX_PROMPT) throw new Error(_t('Zpráva je příliš dlouhá.'));
      it.prompt = text;
      return true;
    }

    clear() { this.items = []; this.paused = null; }
    pause(reason) { if (this.items.length) this.paused = reason || 'manual'; }
    resume() { this.paused = null; }

    /**
     * Konec běhu. outcome: 'ok' | 'stopped' | 'error' | 'limit' | 'plan'.
     * @returns {boolean} zda odeslat další položku
     */
    onRunEnd(outcome) {
      if (outcome !== 'ok') { this.pause(outcome); return false; }
      return !this.paused && this.items.length > 0;
    }

    /**
     * Vezme další položku, pokud patří k aktuálnímu účtu, projektu a sezení. Jinak frontu pozastaví.
     * @param {{account:string, project:string, sessionId:string|null}} ctx
     */
    takeNext(ctx) {
      if (this.paused || !this.items.length) return null;
      const it = this.items[0];
      if (it.account !== ctx.account || it.project !== ctx.project || (it.sessionId || null) !== (ctx.sessionId || null)) {
        this.paused = 'context';
        return null;
      }
      this.items.shift();
      return it;
    }
  }

  MessageQueue.MAX_ITEMS = MAX_ITEMS;
  root.MessageQueue = MessageQueue;
})(typeof window !== 'undefined' ? window : globalThis);

/* Čisté pomocné funkce rozhraní bez DOM (testy: tests/queue.test.mjs): kontrast barev účtu, posun nadpisů z Markdownu. */
(function (root) {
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
  root.AcdUtil = { parseColor, luminance, contrast, onAccent, accentInk, shiftHeading };
})(typeof window !== 'undefined' ? window : globalThis);
