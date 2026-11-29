'use strict';
/* Paleta příkazů (Ctrl+K). Vyčleněno z app.js (FE-003): sdílí jeho globální stav, funkce se volají až po startu aplikace. */

/* ---------- Paleta příkazů (Ctrl+K) ---------- */
// Příkazy a skilly z posledního init daného účtu a projektu (localStorage – jen názvy, ne obsah zpráv).
// Nedávné zprávy jen v paměti okna (odeslané v tomto okně + zprávy otevřeného sezení); na disk se neukládají.
const CMDS_KEY = (acc, proj) => `acd.cmds.${acc}.${proj}`;
const P = { items: [], sel: 0, recent: [], sessionPrompts: [] };

function rememberCommands(ev) {
  const skills = (ev.skills || []).slice(0, 300);
  const commands = (ev.slashCommands || []).filter((x) => !skills.includes(x)).slice(0, 300);
  if (!commands.length && !skills.length) return;
  try { localStorage.setItem(CMDS_KEY(S.account, S.project), JSON.stringify({ commands, skills })); } catch { }
}
/** Příkazy a skilly z posledního init účtu a projektu: [{name, kind: 'cmd'|'skill'}]. */
function commandEntries() {
  let v;
  try { v = JSON.parse(localStorage.getItem(CMDS_KEY(S.account, S.project)) || '[]'); } catch { return []; }
  const str = (a) => (Array.isArray(a) ? a.filter((x) => typeof x === 'string') : []);
  if (Array.isArray(v)) return str(v).map((name) => ({ name, kind: 'cmd' })); // starší formát
  return [...str(v && v.commands).map((name) => ({ name, kind: 'cmd' })), ...str(v && v.skills).map((name) => ({ name, kind: 'skill' }))];
}
const knownCommands = () => commandEntries().map((c) => c.name);
function rememberPrompt(text) {
  const t = String(text || '').trim();
  if (!t) return;
  P.recent = [t, ...P.recent.filter((x) => x !== t)].slice(0, 20);
}

const MODE_LABELS = { auto: 'Auto', plan: _t('Plán'), acceptEdits: _t('Úpravy'), default: _t('Ručně') };
const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase(); // bez diakritiky a velikosti písmen

function paletteActions() {
  return [
    ...(document.querySelector('.perm:not([data-state="resolved"]) .perm-actions button:not(:disabled)')
      ? [{ label: _t('Žádost o svolení'), meta: _t('přejít na kartu'), run: () => {
        const b = document.querySelector('.perm:not([data-state="resolved"]) .perm-actions button:not(:disabled)');
        if (b) { b.scrollIntoView({ block: 'center' }); b.focus(); }
      } }] : []),
    { label: _t('Nové sezení'), run: () => newSession() },
    { label: _t('Režim Auto'), run: () => setMode('auto') },
    { label: _t('Režim Plán'), run: () => setMode('plan') },
    ...(S.modes.includes('default') ? [{ label: _t('Režim Ručně'), meta: _t('ptá se na každý zápis a příkaz'), run: () => setMode('default') }] : []),
    ...PRESETS.filter((x) => !x.model || S.models.some((m) => m.id === x.model))
      .map((p) => ({ label: _t('Model: {0}', p.label), meta: `${modelLabel(p.model)} · ${p.effort || _t('výchozí')}`, run: () => setRunOpts(p.model, p.effort) })),
    { label: _t('Přiložit soubory'), run: () => $('#file-input').click() },
    { label: _t('Změny v projektu'), meta: _t('git, komentáře k řádkům'), run: () => openGit() },
    { label: _t('Přehled sezení'), meta: _t('soubory, úkoly, agenti, MCP'), run: () => openOverview() },
    { label: _t('Režim Úpravy'), meta: _t('úpravy souborů bez ptaní, příkazy se ptají'), run: () => setMode('acceptEdits') },
    { label: _t('Otázka bokem'), meta: _t('nezapíše se do sezení'), run: () => openSide() },
    ...(S.sessionId && !S.run ? [{ label: _t('Pokračovat v kopii sezení'), meta: _t('původní zůstane beze změny'), run: () => forkSession(S.sessionId) },
      { label: _t('Kontext sezení'), meta: _t('co zabírá místo'), run: () => { renderContext(); $('#contextdlg').showModal(); loadContext(); } },
      { label: _t('Zhustit konverzaci'), meta: _t('/compact – uvolní kontext'), run: () => startRun('/compact', S.mode) },
      { label: _t('Exportovat konverzaci'), meta: 'Markdown', run: () => exportSession() }] : []),
    ...(S.interactivePermissions ? [{ label: chromeOn() ? _t('Vypnout Claude in Chrome') : _t('Zapnout Claude in Chrome'), meta: _t('ovládání prohlížeče, každá akce se schvaluje'),
      run: () => setChrome(!chromeOn()) }] : []),
    ...(PR.tasks.length || BG.tasks.size ? [{ label: PR.hidden ? _t('Ukázat průběh') : _t('Skrýt průběh'), run: () => { PR.hidden = !PR.hidden; renderProgress(); } }] : []),
    { label: _t('Hledat v konverzaci'), meta: 'Ctrl+F', run: () => openFind() },
    { label: _t('Soubory projektu'), meta: _t('hledání a náhled'), run: () => openFiles() },
    { label: _t('Nastavení'), run: () => openSettings() },
    { label: _t('Statistiky'), meta: _t('tokeny, cena, limit účtu'), run: () => openStats() },
    { label: _t('Statistiky – historie'), meta: _t('grafy, CSV'), run: () => { openStats(); selectStatsTab(true); } },
    { label: document.fullscreenElement ? _t('Ukončit celou obrazovku') : _t('Celá obrazovka'), run: () => toggleFullscreen() },
    ...[['dark', _t('Tmavý')], ['light', _t('Světlý')], ['system', _t('Podle systému')]].map(([v, l]) =>
      ({ label: _t('Motiv: {0}', l), run: () => window.acdTheme && window.acdTheme.set(v) })),
  ];
}

function insertIntoPrompt(text, { replaceEmpty = true } = {}) {
  const ta = $('#prompt');
  if (replaceEmpty && !ta.value.trim()) { ta.value = text; ta.setSelectionRange(text.length, text.length); }
  else {
    const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
    ta.value = ta.value.slice(0, a) + text + ta.value.slice(b);
    ta.setSelectionRange(a + text.length, a + text.length);
  }
  ta.focus();
  autoGrow();
  clearTimeout(DR.timer);
  DR.timer = setTimeout(saveDraft, 400);
}

function buildPalette(q) {
  const f = fold(q.trim());
  const match = (label) => !f || fold(label).includes(f);
  const score = (label) => (f && fold(label).startsWith(f) ? 0 : 1);
  const groups = [];
  const ci = commandInfo();
  const cmds = commandEntries().map((c) => {
    const [desc, hint] = ci.info[c.name] || ['', ''];
    return { kind: 'cmd', label: `/${c.name}${hint ? ` ${hint}` : ''}`, meta: desc ? desc.slice(0, 70) : c.kind === 'skill' ? 'skill' : '', run: () => insertIntoPrompt(`/${c.name} `) };
  }).filter((x) => match(x.label) || match(x.label.slice(1)) || match(x.meta));
  const agents = ci.agents.map((a) => ({ kind: 'cmd', label: _t('Agent {0}', a.name), meta: (a.description || '').slice(0, 70),
    run: () => insertIntoPrompt(_t('Použij agenta {0}: ', a.name)) })).filter((x) => match(x.label) || match(x.meta));
  const acts = paletteActions().map((a) => ({ kind: 'act', ...a })).filter((x) => match(x.label));
  const seen = new Set();
  const recent = [...P.recent, ...P.sessionPrompts.slice().reverse()].filter((t) => !seen.has(t) && seen.add(t)).slice(0, 30)
    .map((t) => ({ kind: 'msg', label: t.replace(/\s+/g, ' '), meta: t.length > 90 ? _t('{0} znaků', t.length) : '', run: () => insertIntoPrompt(t) }))
    .filter((x) => match(x.label));
  const sort = (a) => a.sort((x, y) => score(x.label) - score(y.label));
  // Lomítko na začátku = hledám příkaz.
  if (q.trim().startsWith('/')) groups.push([_t('Příkazy a skilly'), sort(cmds)]);
  else groups.push([_t('Akce'), sort(acts)], [_t('Příkazy a skilly'), sort(cmds)], [_t('Agenti'), sort(agents)], [_t('Nedávné zprávy'), recent]);
  return groups.filter(([, items]) => items.length);
}

function renderPalette() {
  const ul = $('#palette-list');
  ul.textContent = '';
  const groups = buildPalette($('#palette-input').value);
  P.items = [];
  for (const [title, items] of groups) {
    const grp = el('div');
    grp.setAttribute('role', 'group');
    const g = el('div', 'palette-group', title);
    g.id = `pal-group-${ul.children.length}`;
    grp.setAttribute('aria-labelledby', g.id);
    grp.appendChild(g);
    ul.appendChild(grp);
    for (const it of items) {
      const li = el('div', 'palette-item');
      li.id = `pal-${P.items.length}`;
      li.setAttribute('role', 'option');
      li.dataset.kind = it.kind;
      li.appendChild(el('span', 'palette-label', it.label));
      if (it.meta) li.appendChild(el('span', 'palette-meta', it.meta));
      const idx = P.items.length;
      li.addEventListener('mousemove', () => { if (P.sel !== idx) { P.sel = idx; markPalette(); } });
      li.addEventListener('click', () => { P.sel = idx; runPalette(); });
      grp.appendChild(li);
      P.items.push({ ...it, node: li });
    }
  }
  if (!P.items.length) {
    const e = el('div', 'palette-empty', knownCommands().length || $('#palette-input').value ? _t('Nic nenalezeno.') : _t('Nic nenalezeno. Příkazy se objeví po prvním běhu v tomto projektu.'));
    e.setAttribute('role', 'presentation');
    ul.appendChild(e);
  }
  P.sel = Math.min(P.sel, Math.max(0, P.items.length - 1));
  $('#palette-input').setAttribute('aria-expanded', String(P.items.length > 0));
  markPalette();
}

function markPalette() {
  P.items.forEach((it, i) => it.node.setAttribute('aria-selected', i === P.sel ? 'true' : 'false'));
  const cur = P.items[P.sel];
  const input = $('#palette-input');
  if (cur) { input.setAttribute('aria-activedescendant', cur.node.id); cur.node.scrollIntoView({ block: 'nearest' }); }
  else input.removeAttribute('aria-activedescendant');
}

function runPalette() {
  const it = P.items[P.sel];
  if (!it) return;
  $('#palette').close();
  it.run();
}

function openPalette() {
  const d = $('#palette');
  if (d.open) { d.close(); return; }
  for (const x of document.querySelectorAll('dialog[open]')) x.close();
  $('#palette-input').value = '';
  P.sel = 0;
  renderPalette();
  d.showModal();
  $('#palette-input').focus();
}

function setupPalette() {
  $('#palette-open').addEventListener('click', openPalette);
  $('#palette-input').addEventListener('input', () => { P.sel = 0; renderPalette(); });
  $('#palette-input').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); P.sel = Math.min(P.sel + 1, P.items.length - 1); markPalette(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); P.sel = Math.max(P.sel - 1, 0); markPalette(); }
    else if (e.key === 'Enter') { e.preventDefault(); runPalette(); }
  });
  $('#palette').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  });
}
