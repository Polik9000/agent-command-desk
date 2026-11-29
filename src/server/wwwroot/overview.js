'use strict';
/* Přehled sezení (soubory, úkoly, agenti, nástroje, MCP) a stav MCP serverů. Vyčleněno z app.js (FE-003): sdílí jeho globální stav, funkce se volají až po startu aplikace. */

/* ---------- MCP servery (stav z init; nastavení účtu se nečte) ---------- */
const MCP_LABELS = { connected: _t('připojeno'), failed: 'selhalo', 'needs-auth': _t('vyžaduje přihlášení'), pending: _t('připojuje se'),
  disabled: 'vypnuto', unknown: _t('neznámý stav') };
const MCP_SOURCES = { claudeai: _t('konektor claude.ai'), plugin: 'plugin', user: _t('váš (uživatel)'), project: _t('projekt (.mcp.json)'),
  local: _t('váš (lokální)'), dynamic: _t('dynamický'), enterprise: _t('organizace'), managed: _t('organizace') };
const MCP_ORDER = { failed: 0, pending: 1, connected: 2, unknown: 3, disabled: 4, 'needs-auth': 5 };
/** Upozornit v konverzaci jen na selhání – nepřihlášené konektory claude.ai jsou běžné. */
function rememberMcp(ev, run) {
  if (!Array.isArray(ev.mcpServers)) return;
  const key = `${run.account}|${S.project}`;
  S.mcp[key] = { servers: ev.mcpServers, at: Date.now() };
  const failed = ev.mcpServers.filter((s) => s.status === 'failed');
  const sig = failed.map((s) => s.name).join(',');
  if (sig && S.mcpWarned[key] !== sig)
    append(el('div', 'msg msg--note', _t('MCP {0}: ', plural(failed.length, 'server se nepřipojil', 'servery se nepřipojily', 'serverů se nepřipojilo'))
      + _t('{0}. Podrobnosti v Přehledu sezení.', failed.map((s) => s.name).join(', '))));
  S.mcpWarned[key] = sig;
}
function mcpFoot(servers) {
  if (!Array.isArray(servers) || !servers.length) return '';
  const ok = servers.filter((s) => s.status === 'connected').length;
  const failed = servers.filter((s) => s.status === 'failed').length;
  return _t(' • MCP {0} připojeno{1}', ok, failed ? _t(', {0} selhalo', failed) : '');
}

/* ---------- Přehled sezení: soubory, úkoly, agenti, nástroje, MCP ---------- */
const OV = { seq: 0 };
const TODO_MARK = { completed: ['✓', _t('hotovo')], in_progress: ['▶', _t('probíhá')], pending: ['○', _t('čeká')] };
const AGENT_STATUS = { done: [_t('dokončeno'), 'ok'], background: [_t('běží na pozadí'), 'run'], running: [_t('běží'), 'run'], error: [_t('chyba'), 'bad'] };

function ovSection(title) {
  const sec = el('section', 'ov-section');
  const h = el('h3', 'eyebrow', title);
  h.id = `ov-${Math.random().toString(36).slice(2, 8)}`;
  sec.setAttribute('aria-labelledby', h.id);
  sec.appendChild(h);
  return sec;
}
function ovBadge(text, kind) { const b = el('span', 'ov-badge', text); if (kind) b.dataset.k = kind; return b; }
const fmtWhen = (iso) => (iso ? fmtTime(Date.parse(iso) / 1000) : '');

async function openOverview() {
  const d = $('#overviewdlg');
  if (!d.open) d.showModal();
  await loadOverview();
}

async function openFileInViewer(p) {
  $('#overviewdlg').close();
  await openFiles();
  $('#files-filter').value = p;
  renderFiles();
  const b = [...$('#files-list').querySelectorAll('.git-file')].find((x) => x.getAttribute('aria-label') === p);
  if (b) { b.focus(); showFile(b, p); }
  else $('#files-status').textContent = _t('Soubor v projektu už není, nebo ho git ignoruje.');
}

async function loadOverview() {
  const body = $('#overview-body'), sub = $('#overview-sub');
  const seq = ++OV.seq;
  let o = null, err = null;
  if (S.sessionId) {
    sub.textContent = _t('Načítám…');
    try {
      o = await apiJson(`/api/sessions/${encodeURIComponent(S.sessionId)}/overview?account=${encodeURIComponent(S.account)}&project=${encodeURIComponent(S.project)}`);
    } catch (e) { err = e.message; }
    if (seq !== OV.seq) return;
  }
  body.textContent = '';
  if (!S.sessionId) sub.textContent = _t('Nové sezení – přehled se ukáže po první zprávě.');
  else if (err) sub.textContent = /neexistuje|not exist/i.test(err) ? _t('Přepis sezení zatím není uložený – zkuste Obnovit za chvíli.') : err;
  else {
    const parts = [_t('{0} {1} od vás', o.userMessages, plural(o.userMessages, 'zpráva', 'zprávy', 'zpráv')),
      `${o.replies} ${plural(o.replies, 'odpověď', 'odpovědi', 'odpovědí')}`];
    if (o.started) parts.push(_t('od {0}', fmtWhen(o.started)));
    if (o.updated) parts.push(_t('naposledy {0}', fmtWhen(o.updated)));
    sub.textContent = parts.join(' • ');
  }

  if (o) {
    // Úkoly (poslední TodoWrite)
    const sec = ovSection(_t('Úkoly'));
    if (o.todos && o.todos.length) {
      const done = o.todos.filter((t) => t.status === 'completed').length;
      sec.querySelector('h3').textContent = _t('Úkoly – {0} z {1} hotovo', done, o.todos.length);
      const ul = el('ul', 'ov-list ov-todos');
      for (const t of o.todos) {
        const li = el('li');
        li.dataset.status = t.status;
        const [mark, word] = TODO_MARK[t.status] || TODO_MARK.pending;
        const m = el('span', 'ov-mark', mark); m.setAttribute('aria-hidden', 'true');
        li.append(m, el('span', 'sr-only', `${word}: `), el('span', 'ov-main', t.content || _t('(bez textu)')));
        ul.appendChild(li);
      }
      sec.appendChild(ul);
      if (o.todosAt) sec.appendChild(el('p', 'ov-empty', _t('Seznam z {0}.', fmtWhen(o.todosAt))));
    } else sec.appendChild(el('p', 'ov-empty', _t('Claude v tomto sezení nevedl seznam úkolů.')));
    body.appendChild(sec);

    // Upravené soubory
    const fsec = ovSection(_t('Upravené soubory ({0})', o.files.length));
    if (o.files.length) {
      const ul = el('ul', 'ov-list');
      for (const f of o.files) {
        const li = el('li');
        if (f.outside) li.appendChild(el('span', 'ov-main ov-path', f.path));
        else {
          const b = el('button', 'ov-file', f.path);
          b.type = 'button';
          b.title = _t('Otevřít v náhledu souborů');
          b.addEventListener('click', () => openFileInViewer(f.path));
          const wrap = el('span', 'ov-main'); wrap.appendChild(b); li.appendChild(wrap);
        }
        const meta = [];
        if (f.edits) meta.push(_t('{0}× úprava', f.edits));
        if (f.writes) meta.push(_t('{0}× zápis', f.writes));
        li.appendChild(el('span', 'ov-meta', meta.join(' · ')));
        if (f.agent) li.appendChild(ovBadge(f.main ? _t('i agent') : _t('agent')));
        if (f.outside) li.appendChild(ovBadge(_t('mimo projekt')));
        if (f.failed) li.appendChild(ovBadge(_t('{0}× chyba', f.failed), 'bad'));
        ul.appendChild(li);
      }
      fsec.appendChild(ul);
    } else fsec.appendChild(el('p', 'ov-empty', _t('Žádný soubor upravený nástroji Edit nebo Write.')));
    body.appendChild(fsec);

    // Agenti
    const asec = ovSection(_t('Agenti ({0})', o.agents.length));
    if (o.agents.length) {
      const ul = el('ul', 'ov-list');
      for (const a of o.agents) {
        const li = el('li');
        li.appendChild(el('span', 'ov-main', a.description));
        if (a.type) li.appendChild(el('span', 'ov-meta', a.type));
        const [word, kind] = AGENT_STATUS[a.status] || AGENT_STATUS.running;
        li.appendChild(ovBadge(word, kind));
        ul.appendChild(li);
      }
      asec.appendChild(ul);
    } else asec.appendChild(el('p', 'ov-empty', _t('Claude v tomto sezení nespustil žádného agenta.')));
    body.appendChild(asec);

    // Nástroje
    if (o.tools.length) {
      const tsec = ovSection(_t('Nástroje'));
      tsec.appendChild(el('p', 'ov-tools', o.tools.map((t) => `${t.name} ${t.count}×`).join(' · ')));
      body.appendChild(tsec);
    }
  }

  // MCP servery: stav z posledního spuštění + použití v sezení
  const msec = ovSection(_t('MCP servery'));
  const st = S.mcp[`${S.account}|${S.project}`];
  const used = new Map((o ? o.mcp : []).map((m) => [m.name, m.count]));
  // Použité v sezení se jmenují podle nástroje (mcp__<server>__…) – u konektorů jiným tvarem než v init, proto zvlášť.
  const servers = st ? st.servers.slice().sort((a, b) => (MCP_ORDER[a.status] ?? 9) - (MCP_ORDER[b.status] ?? 9) || a.name.localeCompare(b.name)) : [];
  const mcpRow = (s) => {
    const li = el('li');
    li.appendChild(el('span', 'ov-main ov-path', s.name));
    if (s.source) li.appendChild(el('span', 'ov-meta', MCP_SOURCES[s.source] || s.source));
    li.appendChild(ovBadge(MCP_LABELS[s.status] || s.status, s.status === 'connected' ? 'ok' : s.status === 'failed' ? 'bad' : s.status === 'pending' ? 'run' : ''));
    return li;
  };
  if (servers.length) {
    const main = servers.filter((s) => s.status !== 'needs-auth');
    const auth = servers.filter((s) => s.status === 'needs-auth');
    msec.querySelector('h3').textContent = _t('MCP servery – {0} z {1} připojeno', servers.filter((s) => s.status === 'connected').length, servers.length);
    if (main.length) { const ul = el('ul', 'ov-list'); main.forEach((s) => ul.appendChild(mcpRow(s))); msec.appendChild(ul); }
    if (auth.length) {
      const det = el('details', 'ov-more');
      det.appendChild(el('summary', null, _t('Nepřihlášené ({0}) – připojí se až po přihlášení v Claude Code (/mcp)', auth.length)));
      const ul = el('ul', 'ov-list'); auth.forEach((s) => ul.appendChild(mcpRow(s))); det.appendChild(ul);
      msec.appendChild(det);
    }
    msec.appendChild(el('p', 'ov-empty', _t('Stav ze spuštění v {0}.', new Date(st.at).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' }))));
  } else msec.appendChild(el('p', 'ov-empty', st ? _t('Účet v tomto projektu nemá žádný MCP server.')
    : _t('Stav se ukáže po první zprávě v tomto projektu (Claude Code ho hlásí při spuštění).')));
  if (used.size) msec.appendChild(el('p', 'ov-tools', _t('Použito v sezení: {0}', [...used].map(([n, c]) => `${n} ${c}×`).join(' · '))));
  body.appendChild(msec);
}

function setupOverview() {
  $('#foot-overview').addEventListener('click', openOverview);
  $('#overview-refresh').addEventListener('click', loadOverview);
  $('#overview-close').addEventListener('click', () => $('#overviewdlg').close());
  $('#overviewdlg').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
}
