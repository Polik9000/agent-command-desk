'use strict';
/* Git přehled (jen pro čtení) a komentáře k řádkům diffu. Vyčleněno z app.js (FE-003): sdílí jeho globální stav, funkce se volají až po startu aplikace. */

/* ---------- Git přehled (jen pro čtení) ---------- */
const GIT_CODES = { M: _t('změněno'), A: _t('přidáno'), D: _t('smazáno'), R: _t('přejmenováno'), C: _t('zkopírováno'), T: _t('změna typu'), U: _t('konflikt'), '?': _t('nový') };
const G = { files: null, sel: null, seq: 0 };

async function openGit() {
  const d = $('#gitdlg');
  if (!d.open) d.showModal();
  await loadGitFiles();
}

async function loadGitFiles() {
  const nav = $('#git-files');
  nav.textContent = '';
  $('#git-sub').textContent = _t('Načítám…');
  let r;
  try { r = await apiJson(`/api/projects/${encodeURIComponent(S.project)}/git/files`); }
  catch (e) { $('#git-sub').textContent = e.message; return; }
  if (!r.repo) { $('#git-sub').textContent = _t('Projekt není git repozitář.'); showDiff(null); return; }
  const ab = r.upstream ? ` • ${r.upstream}` + (r.ahead ? _t(' • {0} napřed', r.ahead) : '') + (r.behind ? _t(' • {0} pozadu', r.behind) : '') : '';
  $('#git-sub').textContent = _t('větev {0}{1} • {2} {3}', r.branch || _t('(odpojená HEAD)'), ab, r.files.length, plural(r.files.length, 'soubor', 'soubory', 'souborů'));
  const groups = [
    [_t('Konflikty'), r.files.filter((f) => f.kind === 'conflict').map((f) => [f, 'worktree', 'U'])],
    [_t('Připravené ke commitu'), r.files.filter((f) => f.kind !== 'conflict' && f.kind !== 'untracked' && f.x !== '.').map((f) => [f, 'staged', f.x])],
    [_t('Změněné'), r.files.filter((f) => f.kind !== 'conflict' && f.kind !== 'untracked' && f.y !== '.').map((f) => [f, 'worktree', f.y])],
    [_t('Nové (nesledované)'), r.files.filter((f) => f.kind === 'untracked').map((f) => [f, 'untracked', '?'])],
  ];
  const all = [];
  for (const [title, items] of groups) {
    if (!items.length) continue;
    const g = el('div', 'git-group');
    g.appendChild(el('h3', 'eyebrow', `${title} (${items.length})`));
    for (const [f, area, code] of items) {
      const b = el('button', 'git-file');
      b.type = 'button';
      const c = el('span', 'git-code', code); c.dataset.k = code; c.title = GIT_CODES[code] || code;
      b.appendChild(c);
      const p = el('span', 'git-path', f.path);
      if (f.orig && area === 'staged') p.appendChild(el('small', null, _t('dříve {0}', f.orig)));
      b.appendChild(p);
      b.setAttribute('aria-label', `${f.path} – ${GIT_CODES[code] || code}`);
      b.addEventListener('click', () => selectGitFile(b, f.path, area));
      b.dataset.key = `${area}\n${f.path}`;
      g.appendChild(b);
      all.push(b);
    }
    nav.appendChild(g);
  }
  renderCommentBar();
  if (!all.length) { showDiff(null, _t('Žádné změny – pracovní strom je čistý.')); return; }
  const keep = G.sel && all.find((b) => b.dataset.key === G.sel);
  const first = keep || all[0];
  const [area, path] = first.dataset.key.split('\n');
  selectGitFile(first, path, area);
}

async function selectGitFile(btn, path, area) {
  for (const b of $('#git-files').querySelectorAll('.git-file')) b.setAttribute('aria-current', b === btn ? 'true' : 'false');
  G.sel = `${area}\n${path}`;
  G.cur = { path, area };
  const seq = ++G.seq;
  showDiff(null, _t('Načítám…'));
  try {
    const r = await apiJson(`/api/projects/${encodeURIComponent(S.project)}/git/diff?path=${encodeURIComponent(path)}&area=${area}`);
    if (seq === G.seq) {
      showDiff(r);
      // Čtečce stačí shrnutí; celý diff si projde sama (živá oblast nad diffem by ho předčítala celý).
      const lines = (r.diff || '').split(/\n/);
      const add = lines.filter((l) => l.startsWith('+') && !l.startsWith('+++')).length;
      const del = lines.filter((l) => l.startsWith('-') && !l.startsWith('---')).length;
      $('#git-status').textContent = `${path}: ${add} ${plural(add, 'přidaný řádek', 'přidané řádky', 'přidaných řádků')}, `
        + `${del} ${plural(del, 'odebraný', 'odebrané', 'odebraných')}${r.note ? '. ' + r.note : ''}`;
    }
  } catch (e) { if (seq === G.seq) { showDiff(null, e.message); $('#git-status').textContent = e.message; } }
}

/** Unified diff → řádky s barvami (stejné třídy jako u karet nástrojů). */
function showDiff(r, message) {
  const box = $('#git-diff');
  box.textContent = '';
  if (!r) { if (message) box.appendChild(el('p', 'git-note', message)); return; }
  if (r.note) box.appendChild(el('p', 'git-note', r.note));
  if (r.diff) {
    const d = el('div', 'diff diff--review');
    const cur = G.cur || {};
    let first = true;
    for (const l of Review.diffLines(r.diff)) {
      const row = el('div', l.kind === 'meta' ? 'ctx' : l.kind, l.text);
      if (l.line != null) {
        row.classList.add('diff-line');
        row.setAttribute('role', 'button');
        row.tabIndex = first ? 0 : -1;
        first = false;
        row.dataset.line = String(l.line);
        row.dataset.side = l.side;
        row.setAttribute('aria-label', `${LINE_WORD[l.kind]} ${l.line}: ${l.text.slice(1).trim() || _t('(prázdný)')}`);
        LINE_INFO.set(row, { file: cur.path, area: cur.area, kind: l.kind, line: l.line, side: l.side, text: l.text });
      }
      d.appendChild(row);
    }
    box.appendChild(d);
    renderLineComments(d);
  }
  if (r.truncated) box.appendChild(el('p', 'git-note', _t('Diff je příliš dlouhý – zobrazen jen začátek.')));
}

/* ---------- Komentáře k řádkům diffu → zpráva pro Clauda (jen v paměti okna) ---------- */
const GC = { items: [], seq: 0 };
const LINE_INFO = new WeakMap(); // řádek diffu → {file, area, kind, line, side, text}
const LINE_WORD = { add: _t('přidaný řádek'), del: _t('odebraný řádek'), ctx: _t('řádek') };
const sameLine = (c, i) => c.file === i.file && c.area === i.area && c.line === i.line && c.side === i.side;

function diffRows() { return [...$('#git-diff').querySelectorAll('.diff-line')]; }

function renderLineComments(d = $('#git-diff .diff')) {
  if (!d) return;
  d.querySelectorAll('.diff-comment').forEach((n) => n.remove());
  for (const row of d.querySelectorAll('.diff-line')) {
    const info = LINE_INFO.get(row);
    const mine = GC.items.filter((c) => sameLine(c, info));
    row.classList.toggle('has-comment', mine.length > 0);
    let after = row;
    for (const c of mine) {
      const box = el('div', 'diff-comment');
      box.appendChild(el('p', null, c.note));
      const del = button(_t('Smazat'), 'btn-ghost btn-small', () => {
        GC.items = GC.items.filter((x) => x !== c);
        renderLineComments();
        renderCommentBar();
        announce(_t('Komentář smazán.'));
        row.focus();
      });
      del.setAttribute('aria-label', _t('Smazat komentář k řádku {0}', c.line));
      box.appendChild(del);
      after.after(box);
      after = box;
    }
  }
}

function renderCommentBar() {
  const n = GC.items.length;
  $('#git-comments').hidden = n === 0;
  $('#git-comments-count').textContent = `${n} ${plural(n, 'komentář', 'komentáře', 'komentářů')}`
    + (n ? ` v ${new Set(GC.items.map((c) => c.file)).size} ${plural(new Set(GC.items.map((c) => c.file)).size, 'souboru', 'souborech', 'souborech')}` : '');
  for (const b of $('#git-files').querySelectorAll('.git-file')) {
    const [area, path] = (b.dataset.key || '').split('\n');
    const k = GC.items.filter((c) => c.file === path && c.area === area).length;
    let badge = b.querySelector('.git-ccount');
    if (!k) { if (badge) badge.remove(); continue; }
    if (!badge) { badge = el('span', 'git-ccount'); badge.setAttribute('aria-hidden', 'true'); b.appendChild(badge); }
    badge.textContent = '';
    badge.append(icon('comment'), ` ${k}`);
  }
}

function openCommentForm(row) {
  const info = LINE_INFO.get(row);
  if (!info) return;
  closeCommentForm();
  const form = el('div', 'diff-form');
  const ta = el('textarea');
  ta.rows = 3;
  ta.maxLength = 2000;
  ta.setAttribute('aria-label', _t('Komentář k řádku {0} souboru {1}', info.line, info.file));
  ta.placeholder = _t('Co má Claude na tomto řádku změnit? (Ctrl+Enter přidá, Esc zruší)');
  const actions = el('div', 'diff-form-actions');
  const add = () => {
    const note = ta.value.trim();
    if (!note) { ta.focus(); return; }
    GC.items.push({ id: ++GC.seq, ...info, note });
    closeCommentForm();
    renderLineComments();
    renderCommentBar();
    announce(_t('Komentář přidán. Celkem {0}.', GC.items.length));
    row.focus();
  };
  actions.append(button(_t('Přidat komentář'), 'btn-accent btn-small', add),
    button(_t('Zrušit'), 'btn-ghost btn-small', () => { closeCommentForm(); row.focus(); }));
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeCommentForm(); row.focus(); }
  });
  form.append(ta, actions);
  let after = row;
  while (after.nextElementSibling && after.nextElementSibling.classList.contains('diff-comment')) after = after.nextElementSibling;
  after.after(form);
  ta.focus();
}
function closeCommentForm() { document.querySelectorAll('#git-diff .diff-form').forEach((f) => f.remove()); }

function sendComments() {
  if (!GC.items.length) return;
  const text = Review.commentsMessage(GC.items);
  $('#gitdlg').close();
  const ta = $('#prompt');
  if (ta.value.trim()) { ta.setSelectionRange(ta.value.length, ta.value.length); insertIntoPrompt(`\n\n${text}`, { replaceEmpty: false }); }
  else insertIntoPrompt(text);
  GC.items = [];
  renderCommentBar();
  announce(_t('Komentáře jsou ve zprávě – zkontrolujte ji a odešlete.'));
}

function setupGitComments() {
  const box = $('#git-diff');
  box.addEventListener('click', (e) => {
    const row = e.target.closest('.diff-line');
    if (row && !window.getSelection().toString()) openCommentForm(row); // označování textu myší komentář neotevře
  });
  box.addEventListener('focusin', (e) => {
    const row = e.target.closest('.diff-line');
    if (!row) return;
    for (const r of box.querySelectorAll('.diff-line[tabindex="0"]')) if (r !== row) r.tabIndex = -1;
    row.tabIndex = 0;
  });
  box.addEventListener('keydown', (e) => {
    const row = e.target.closest('.diff-line');
    if (!row || e.target !== row) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCommentForm(row); return; }
    const all = diffRows();
    const i = all.indexOf(row);
    const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1
      : e.key === 'PageDown' ? i + 20 : e.key === 'PageUp' ? i - 20 : null;
    if (to == null) return;
    e.preventDefault();
    const next = all[Math.max(0, Math.min(all.length - 1, to))];
    if (next) { next.focus(); next.scrollIntoView({ block: 'nearest' }); }
  });
  $('#gitdlg').addEventListener('cancel', (e) => {
    if ($('#git-diff .diff-form')) { e.preventDefault(); closeCommentForm(); }
  });
  $('#git-comments-send').addEventListener('click', sendComments);
  $('#git-comments-clear').addEventListener('click', async () => {
    const n = GC.items.length;
    if (!n || !(await confirmDialog({ title: _t('Zahodit {0} {1}?', n, plural(n, 'komentář', 'komentáře', 'komentářů')),
      body: _t('Komentáře ještě nebyly odeslány Claudovi.'), ok: _t('Zahodit komentáře'), cancel: _t('Ponechat'), danger: true }))) return;
    GC.items = [];
    renderLineComments();
    renderCommentBar();
  });
}

function setupGit() {
  setupGitComments();
  $('#git').addEventListener('click', openGit);
  $('#git-refresh').addEventListener('click', loadGitFiles);
  $('#git-close').addEventListener('click', () => $('#gitdlg').close());
  $('#gitdlg').addEventListener('close', () => { if (!S.run) loadGit(); });
}
