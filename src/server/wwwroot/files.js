'use strict';
/* Soubory projektu (jen pro čtení): seznam, strom složek a náhled. Vyčleněno z app.js (FE-003): sdílí jeho globální stav, funkce se volají až po startu aplikace. */

/* ---------- Soubory projektu (jen pro čtení) ---------- */
const F = { files: [], sel: null, seq: 0, timer: null, project: null };
const FILES_SHOWN = 300;
const HL_EXT = { js: 'javascript', mjs: 'javascript', cjs: 'javascript', ts: 'typescript', tsx: 'typescript', jsx: 'javascript',
  json: 'json', css: 'css', scss: 'scss', html: 'xml', htm: 'xml', xml: 'xml', svg: 'xml', md: 'markdown', py: 'python',
  cs: 'csharp', ps1: 'powershell', sh: 'bash', yml: 'yaml', yaml: 'yaml', sql: 'sql', astro: 'xml', vue: 'xml', php: 'php',
  java: 'java', go: 'go', rs: 'rust', rb: 'ruby', toml: 'ini', ini: 'ini', c: 'c', h: 'c', cpp: 'cpp', kt: 'kotlin', swift: 'swift' };

async function openFiles() {
  const d = $('#filesdlg');
  if (F.project !== S.project) { F.project = S.project; F.sel = null; $('#files-filter').value = ''; $('#files-view').textContent = ''; }
  if (!d.open) d.showModal();
  $('#files-filter').focus();
  await loadFiles(false);
}

async function loadFiles(fresh) {
  $('#files-sub').textContent = _t('Načítám…');
  try {
    const r = await apiJson(`/api/projects/${encodeURIComponent(S.project)}/files${fresh ? '?fresh=1' : ''}`);
    F.files = r.files;
    $('#files-sub').textContent = `${r.files.length} ${plural(r.files.length, 'soubor', 'soubory', 'souborů')}`
      + (r.truncated ? _t(' (zkráceno)') : '') + (r.source === 'git' ? _t(' • podle gitu, bez ignorovaných') : _t(' • bez build a cache složek'));
  } catch (e) { F.files = []; $('#files-sub').textContent = e.message; }
  renderFiles();
}

function renderFiles() {
  const nav = $('#files-list');
  const q = fold($('#files-filter').value.trim());
  const terms = q.split(/\s+/).filter(Boolean);
  const hits = terms.length ? F.files.filter((p) => { const f = fold(p); return terms.every((t) => f.includes(t)); }) : F.files;
  if (filesTree()) {
    nav.textContent = '';
    if (!hits.length) nav.appendChild(el('p', 'git-note', terms.length ? _t('Nic nenalezeno.') : _t('Žádné soubory.')));
    else renderTree(nav, hits, terms.length > 0);
    $('#files-status').textContent = terms.length ? `${hits.length} ${plural(hits.length, 'soubor', 'soubory', 'souborů')}` : '';
    return;
  }
  // Shoda v názvu souboru před shodou jen ve složce.
  const name = (p) => fold(p.slice(p.lastIndexOf('/') + 1));
  const sorted = terms.length ? hits.slice().sort((x, y) => (name(x).includes(terms[0]) ? 0 : 1) - (name(y).includes(terms[0]) ? 0 : 1)) : hits;
  nav.textContent = '';
  for (const p of sorted.slice(0, FILES_SHOWN)) {
    const b = el('button', 'git-file');
    b.type = 'button';
    const slash = p.lastIndexOf('/');
    const sp = el('span', 'git-path', p.slice(slash + 1));
    if (slash > 0) sp.appendChild(el('small', null, p.slice(0, slash)));
    b.appendChild(sp);
    b.setAttribute('aria-label', p);
    if (p === F.sel) b.setAttribute('aria-current', 'true');
    b.addEventListener('click', () => showFile(b, p));
    nav.appendChild(b);
  }
  if (!sorted.length) nav.appendChild(el('p', 'git-note', terms.length ? _t('Nic nenalezeno.') : _t('Žádné soubory.')));
  else if (sorted.length > FILES_SHOWN) nav.appendChild(el('p', 'git-note', _t('Zobrazeno {0} z {1} – zpřesněte hledání.', FILES_SHOWN, sorted.length)));
  $('#files-status').textContent = terms.length ? `${sorted.length} ${plural(sorted.length, 'soubor', 'soubory', 'souborů')}` : '';
}

async function showFile(btn, p) {
  for (const b of $('#files-list').querySelectorAll('.git-file')) b.setAttribute('aria-current', b === btn ? 'true' : 'false');
  F.sel = p;
  const seq = ++F.seq;
  const view = $('#files-view');
  view.textContent = '';
  view.appendChild(el('p', 'git-note', _t('Načítám…')));
  let r;
  try { r = await apiJson(`/api/projects/${encodeURIComponent(S.project)}/file?path=${encodeURIComponent(p)}`); }
  catch (e) { if (seq === F.seq) { view.textContent = ''; view.appendChild(el('p', 'git-note', e.message)); $('#files-status').textContent = e.message; } return; }
  if (seq !== F.seq) return;
  view.textContent = '';
  const head = el('div', 'files-head');
  head.appendChild(el('h3', null, p));
  head.appendChild(button(_t('Vložit cestu do zprávy'), 'btn-ghost btn-small', () => {
    $('#filesdlg').close();
    insertIntoPrompt(p.includes(' ') ? `"${p}" ` : `${p} `, { replaceEmpty: false });
  }));
  if (r.content != null) head.appendChild(button(_t('Kopírovat obsah'), 'btn-ghost btn-small', async (e) => {
    try { await navigator.clipboard.writeText(r.content); e.target.textContent = _t('Zkopírováno'); } catch { e.target.textContent = _t('Kopírování selhalo'); }
  }));
  view.appendChild(head);
  if (r.note) { view.appendChild(el('p', 'git-note', r.note)); $('#files-status').textContent = `${p}: ${r.note}`; return; }
  const pre = el('pre', 'files-code');
  pre.tabIndex = 0; // posouvání klávesnicí
  pre.setAttribute('aria-label', _t('Obsah {0}', p));
  const code = el('code', null, r.content);
  const lang = HL_EXT[(p.split('.').pop() || '').toLowerCase()];
  if (lang && window.hljs && hljs.getLanguage(lang) && r.content.length <= 200_000) {
    try { code.innerHTML = hljs.highlight(r.content, { language: lang, ignoreIllegals: true }).value; code.classList.add('hljs'); } catch { code.textContent = r.content; }
  }
  pre.appendChild(code);
  view.appendChild(pre);
  const lines = r.content ? r.content.split('\n').length : 0;
  $('#files-status').textContent = `${p}: ${lines} ${plural(lines, 'řádek', 'řádky', 'řádků')}`;
}

function setupFiles() {
  for (const i of document.querySelectorAll('input[name="files-view"]')) {
    i.checked = (i.value === 'tree') === filesTree();
    i.addEventListener('change', () => setFilesView(i.value === 'tree'));
  }
  $('#files-open').addEventListener('click', openFiles);
  $('#files-refresh').addEventListener('click', () => loadFiles(true));
  $('#files-close').addEventListener('click', () => $('#filesdlg').close());
  $('#filesdlg').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
  $('#files-filter').addEventListener('input', () => { clearTimeout(F.timer); F.timer = setTimeout(renderFiles, 120); });
  $('#files-filter').addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { const b = $('#files-list .git-file'); if (b) { e.preventDefault(); b.focus(); } }
    else if (e.key === 'Enter') { const b = $('#files-list .git-file'); if (b) { e.preventDefault(); b.click(); } }
  });
  // Šipky v seznamu souborů.
  $('#files-list').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...$('#files-list').querySelectorAll('.git-file')];
    const i = all.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    if (e.key === 'ArrowUp' && i === 0) { $('#files-filter').focus(); return; }
    all[Math.min(all.length - 1, Math.max(0, i + (e.key === 'ArrowDown' ? 1 : -1)))].focus();
  });
}

/* ---------- Soubory projektu jako strom složek ---------- */
const FILES_VIEW_KEY = 'acd.files.view';
const filesTree = () => load(FILES_VIEW_KEY) === 'tree';
F.open = new Set();
function buildTree(paths) {
  const root = { dirs: new Map(), files: [] };
  for (const p of paths) {
    const parts = p.split('/');
    let n = root;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!n.dirs.has(parts[i])) n.dirs.set(parts[i], { dirs: new Map(), files: [], path: parts.slice(0, i + 1).join('/') });
      n = n.dirs.get(parts[i]);
    }
    n.files.push(p);
  }
  return root;
}
function renderTree(nav, paths, expandAll) {
  const tree = buildTree(paths);
  let shown = 0;
  const walk = (node, depth, parent) => {
    const dirs = [...node.dirs.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [name, d] of dirs) {
      if (shown > FILES_SHOWN * 2) return;
      const open = expandAll || F.open.has(d.path);
      const b = el('button', 'git-file files-dir');
      b.type = 'button';
      b.style.paddingLeft = `${0.5 + depth * 1.1}em`;
      b.setAttribute('aria-expanded', String(open));
      b.setAttribute('aria-label', _t('Složka {0}', d.path));
      b.append(el('span', 'files-caret', open ? '▾' : '▸'), el('span', 'git-path', `${name}/`));
      b.addEventListener('click', () => { if (F.open.has(d.path)) F.open.delete(d.path); else F.open.add(d.path); renderFiles(); focusFileButton(_t('Složka {0}', d.path)); });
      parent.appendChild(b);
      shown++;
      if (open) walk(d, depth + 1, parent);
    }
    for (const p of node.files.sort((a, b) => a.localeCompare(b))) {
      if (shown > FILES_SHOWN * 2) return;
      const b = el('button', 'git-file');
      b.type = 'button';
      b.style.paddingLeft = `${0.5 + depth * 1.1 + 1}em`;
      b.appendChild(el('span', 'git-path', p.slice(p.lastIndexOf('/') + 1)));
      b.setAttribute('aria-label', p);
      if (p === F.sel) b.setAttribute('aria-current', 'true');
      b.addEventListener('click', () => showFile(b, p));
      parent.appendChild(b);
      shown++;
    }
  };
  walk(tree, 0, nav);
  if (shown > FILES_SHOWN * 2) nav.appendChild(el('p', 'git-note', _t('Seznam je zkrácený – zpřesněte hledání.')));
}
function focusFileButton(label) {
  const b = [...$('#files-list').querySelectorAll('.git-file')].find((x) => x.getAttribute('aria-label') === label);
  if (b) b.focus();
}
function setFilesView(tree) {
  store(FILES_VIEW_KEY, tree ? 'tree' : 'list');
  for (const i of document.querySelectorAll('input[name="files-view"]')) i.checked = (i.value === 'tree') === tree;
  renderFiles();
}
