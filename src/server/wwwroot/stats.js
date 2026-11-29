'use strict';
/* Statistiky: čísla tohoto okna a grafy v čase z /api/stats/history. Vyčleněno z app.js (FE-003): sdílí jeho globální stav, funkce se volají až po startu aplikace. */

/* ---------- Statistiky (jen v paměti okna) ---------- */
const fmtNum = (n) => Number(n || 0).toLocaleString(LOC);
const fmtTok = (n) => (n >= 1e6 ? `${(n / 1e6).toLocaleString(LOC, { maximumFractionDigits: 1 })} M`
  : n >= 1000 ? `${(n / 1000).toLocaleString(LOC, { maximumFractionDigits: 1 })} k` : fmtNum(n));
const tokTotal = (u) => (u ? u.input + u.output + u.cacheRead + u.cacheWrite : 0);
const emptyStats = () => ({ runs: 0, turns: 0, ms: 0, cost: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, allTokens: 0, partial: false });

function addRunStats(ev, run) {
  const u = ev.usage || { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const last = { runs: 1, turns: ev.numTurns || 0, ms: ev.durationMs || 0, cost: typeof ev.costUsd === 'number' ? ev.costUsd : 0, ...u,
    model: run.model, effort: run.effort };
  // Tokeny vč. pracovníků jen z result.modelUsage (nic se nesčítá dvakrát); bez údajů s pracovníky = neúplné.
  const all = Agents.allTokens(ev);
  Object.assign(last, { allTokens: all.tokens, partial: all.partial, byModel: Agents.turnUsage(ev.modelUsage),
    workers: (run.workers || []).slice(), spawned: (ev.subagents && ev.subagents.spawned) || 0 });
  S.stats.last = last;
  const sid = ev.sessionId || run.sessionId || S.sessionId;
  if (!S.stats.session || S.stats.session.id !== sid) S.stats.session = { id: sid, ...emptyStats() };
  const s = S.stats.session;
  for (const k of ['runs', 'turns', 'ms', 'cost', 'input', 'output', 'cacheRead', 'cacheWrite', 'allTokens']) s[k] += last[k];
  s.partial = s.partial || last.partial;
  renderFootStats();
  if ($('#statsdlg').open) renderStats();
}

function renderFootStats() {
  const b = $('#foot-cost');
  const l = S.stats.last;
  b.hidden = false;
  if (!l) { b.textContent = _t('Statistiky'); return; }
  b.textContent = _t('poslední běh {0} tokenů • odhad API ${1} • {2} {3} • {4} s', (l.partial ? '≥ ' : '') + fmtTok(l.allTokens), l.cost.toFixed(3), l.turns, plural(l.turns, 'tah', 'tahy', 'tahů'), (l.ms / 1000).toFixed(1));
}

function renderStats() {
  const box = $('#stats-body');
  box.textContent = '';
  const cols = [['last', _t('Poslední běh')], ['session', _t('Sezení (toto okno)')]].filter(([k]) => S.stats[k]);
  if (!cols.length) box.appendChild(el('p', 'stats-empty', _t('Zatím žádný běh v tomto okně.')));
  else {
    const t = el('table', 'stats-table');
    t.appendChild(el('caption', null, _t('Tokeny a odhad ceny')));
    const head = el('thead'); const hr = el('tr');
    hr.appendChild(el('th', null, '')); for (const [, label] of cols) { const th = el('th', null, label); th.scope = 'col'; hr.appendChild(th); }
    head.appendChild(hr); t.appendChild(head);
    const body = el('tbody');
    const rows = [
      [_t('Vstup'), (s) => fmtNum(s.input)], [_t('Výstup'), (s) => fmtNum(s.output)],
      [_t('Cache – čtení'), (s) => fmtNum(s.cacheRead)], [_t('Cache – zápis'), (s) => fmtNum(s.cacheWrite)],
      [_t('Tokeny hlavní konverzace'), (s) => fmtNum(tokTotal(s))],
      [_t('Tokeny vč. pracovníků'), (s) => (s.partial ? _t('{0} (neúplné – u pracovníků chybí údaje)', fmtNum(s.allTokens)) : fmtNum(s.allTokens))],
      [_t('Běhy / tahy'), (s) => `${s.runs} / ${s.turns}`],
      [_t('Doba'), (s) => `${(s.ms / 1000).toLocaleString(LOC, { maximumFractionDigits: 1 })} s`],
      [_t('Odhad ceny API'), (s) => `$${s.cost.toFixed(3)}`],
    ];
    for (const [label, f] of rows) {
      const tr = el('tr'); const th = el('th', null, label); th.scope = 'row'; tr.appendChild(th);
      for (const [k] of cols) tr.appendChild(el('td', null, f(S.stats[k])));
      body.appendChild(tr);
    }
    t.appendChild(body);
    box.appendChild(t);
    renderWorkerStats(box, S.stats.last);
  }
  const acc = accountById(S.account);
  box.appendChild(el('h3', 'eyebrow', _t('Limit účtu {0}', acc ? acc.label : '')));
  const lim = S.limits[S.account];
  if (!lim || !(lim.windows || []).length) {
    box.appendChild(el('p', 'stats-empty', _t('Zatím bez údajů – Claude Code je pošle během prvního běhu.')));
    return;
  }
  const names = { five_hour: _t('5 hodin'), seven_day: _t('7 dní'), seven_day_opus: _t('7 dní (Opus)'), seven_day_sonnet: _t('7 dní (Sonnet)') };
  for (const w of lim.windows) {
    const pct = w.utilization != null ? Math.round(w.utilization * 100) : null;
    const m = el('div', 'meter');
    m.dataset.level = pct != null && pct >= 80 ? 'warn' : 'ok';
    m.appendChild(el('span', null, names[w.type] || w.type));
    const bar = el('span', 'meter-bar');
    bar.setAttribute('role', 'meter'); bar.setAttribute('aria-valuemin', '0'); bar.setAttribute('aria-valuemax', '100');
    if (pct != null) bar.setAttribute('aria-valuenow', String(pct));
    bar.setAttribute('aria-label', _t('Využití limitu {0}', names[w.type] || w.type));
    const fill = el('i'); fill.style.width = `${Math.min(100, pct ?? 0)}%`; bar.appendChild(fill);
    m.appendChild(bar);
    m.appendChild(el('span', 'meter-text', `${pct != null ? `${pct} %` : '?'}${w.resetsAt ? _t(' • obnova {0}', fmtTime(w.resetsAt)) : ''}`));
    box.appendChild(m);
  }
  box.appendChild(el('p', 'stats-empty', _t('Stav z {0}.', new Date(lim.at).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' }))));
}

/** Poslední běh s pracovníky: tokeny po modelech (hlavní + pracovníci) a jednotliví pracovníci (údaje Claude Code). */
function renderWorkerStats(box, l) {
  if (!l || (!l.spawned && !(l.workers || []).length)) return;
  if (l.byModel && l.byModel.rows.length) {
    const t = el('table', 'stats-table');
    t.appendChild(el('caption', null, _t('Poslední běh po modelech (hlavní konverzace + pracovníci)')));
    const hr = el('tr');
    for (const h of ['', _t('Tokeny'), _t('Odhad ceny API')]) { const th = el('th', null, h); th.scope = 'col'; hr.appendChild(th); }
    const head = el('thead'); head.appendChild(hr); t.appendChild(head);
    const body = el('tbody');
    for (const r of [...l.byModel.rows, { model: _t('Celkem'), tokens: l.byModel.total, cost: l.byModel.cost }]) {
      const tr = el('tr'); const th = el('th', null, r.model); th.scope = 'row'; tr.appendChild(th);
      tr.append(el('td', null, fmtNum(r.tokens)), el('td', null, r.cost != null ? `$${r.cost.toFixed(4)}` : '–'));
      body.appendChild(tr);
    }
    t.appendChild(body);
    box.appendChild(t);
  } else box.appendChild(el('p', 'stats-empty', _t('Tokeny pracovníků po modelech: nedostupné (Claude Code je pro tento běh neposlal).')));
  if ((l.workers || []).length) {
    box.appendChild(el('h3', 'eyebrow', _t('Pracovníci posledního běhu')));
    const ul = el('ul', 'stats-workers');
    for (const w of l.workers)
      ul.appendChild(el('li', null, [w.nested ? '↳ ' + w.type : w.type, w.model ? modelLabel(w.model) : '',
        w.tokens ? _t('{0} tokenů', fmtTok(w.tokens)) : _t('tokeny neuvedeny'), w.ms ? fmtDur(w.ms) : '',
        w.status === 'completed' ? _t('hotovo') : _t('chyba')].filter(Boolean).join(' · ')));
    box.appendChild(ul);
  }
  box.appendChild(el('p', 'stats-empty', _t('Tokeny u pracovníků hlásí Claude Code po svém (nesčítají se do tabulky). Pracovníci čerpají stejné limity účtu jako hlavní konverzace.')));
}

function openStats() {
  renderStats();
  const d = $('#statsdlg');
  if (!d.open) d.showModal();
  if (!$('#stats-hist').hidden) loadHistory();
}

function setupStats() {
  renderFootStats(); // tlačítko je vidět hned po spuštění, ne až po první zprávě
  $('#foot-cost').addEventListener('click', openStats);
  $('#stats-close').addEventListener('click', () => $('#statsdlg').close());
  $('#statsdlg').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });
}

/* ---------- Statistiky v čase: grafy z /api/stats/history (jen čísla) ---------- */
// Barvy sérií: ověřená kategoriální paleta (5 slotů, pořadí pevné, nikdy cyklicky), zbytek = „Ostatní“ (šedá).
const H = { data: null, days: 30, seq: 0 };
const SERIES_MAX = 5;
const SVGNS = 'http://www.w3.org/2000/svg';
const svgEl = (tag, attrs = {}) => { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); return e; };
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayLabel = (key) => { const [, m, d] = key.split('-'); return `${Number(d)}. ${Number(m)}.`; };
const METRICS = {
  cost: { label: _t('Odhad ceny API'), get: (r) => r.cost || 0, fmt: (v) => `$${v.toLocaleString(LOC, { minimumFractionDigits: v < 10 ? 2 : 0, maximumFractionDigits: v < 10 ? 2 : 0 })}` },
  tokens: { label: _t('Tokeny'), get: (r) => (r.input || 0) + (r.output || 0) + (r.cacheRead || 0) + (r.cacheWrite || 0), fmt: (v) => fmtTok(v) },
  runs: { label: _t('Běhy'), get: () => 1, fmt: (v) => fmtNum(v) },
  minutes: { label: _t('Čas práce'), get: (r) => (r.ms || 0) / 60_000, fmt: (v) => (v < 60 ? _t('{0} min', Math.round(v)) : `${(v / 60).toLocaleString(LOC, { maximumFractionDigits: 1 })} h`) },
};
function groupLabel(kind, id) {
  if (kind === 'project') { const p = S.projects.find((x) => x.id === id); return p ? p.label : id || '?'; }
  if (kind === 'account') { const a = accountById(id); return a ? a.label : id || '?'; }
  return (id || _t('výchozí')).replace(/^claude-/, '');
}
/** Nice horní mez osy (1, 2, 2.5, 5 × 10^k). */
function niceMax(v) {
  if (!(v > 0)) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 2.5, 5, 10]) if (v <= m * p) return m * p;
  return 10 * p;
}

async function loadHistory() {
  const body = $('#hist-body');
  const seq = ++H.seq;
  body.textContent = '';
  body.appendChild(el('p', 'stats-empty', _t('Načítám…')));
  try { H.data = await apiJson(`/api/stats/history?days=${H.days}`); }
  catch (e) { if (seq === H.seq) { body.textContent = ''; body.appendChild(el('p', 'stats-empty', e.message)); } return; }
  if (seq === H.seq) renderHistory();
}

function renderHistory() {
  const body = $('#hist-body');
  body.textContent = '';
  const data = H.data;
  if (!data) return;
  const metric = METRICS[$('#hist-metric').value] || METRICS.cost;
  const kind = $('#hist-group').value;
  const runs = data.runs;
  // Dny od začátku období po dnešek.
  const days = [];
  for (let t = Date.now() - (data.days - 1) * 86_400_000; days.length < data.days; t += 86_400_000) days.push(dayKey(t));

  // Souhrn.
  const tiles = el('div', 'tiles');
  const sum = (f) => runs.reduce((a, r) => a + f(r), 0);
  for (const [label, value] of [[_t('Běhy'), fmtNum(runs.length)], [_t('Tokeny'), fmtTok(sum(METRICS.tokens.get))],
    [_t('Odhad ceny API'), METRICS.cost.fmt(sum(METRICS.cost.get))], [_t('Čas práce'), METRICS.minutes.fmt(sum(METRICS.minutes.get))],
    [_t('Chyby'), fmtNum(runs.filter((r) => r.error).length)]]) {
    const t = el('div', 'tile');
    t.append(el('span', 'tile-label', label), el('span', 'tile-value', value));
    tiles.appendChild(t);
  }
  body.appendChild(tiles);
  if (!runs.length) {
    body.appendChild(el('p', 'stats-empty', _t('Za posledních {0} dní zatím žádný běh. Historie se začala ukládat s touto verzí aplikace.', data.days)));
  } else {
    // Série: nejvýš 5 největších skupin podle ukazatele, zbytek „Ostatní“. Barva patří skupině (pořadí podle velikosti v období).
    const totals = new Map();
    for (const r of runs) totals.set(r[kind], (totals.get(r[kind]) || 0) + metric.get(r));
    const order = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
    const top = order.slice(0, order.length > SERIES_MAX ? SERIES_MAX - 1 : SERIES_MAX);
    const series = top.map((id, i) => ({ id, label: groupLabel(kind, id), color: `var(--s${i + 1})` }));
    if (order.length > top.length) series.push({ id: '\u0000other', label: _t('Ostatní'), color: 'var(--s-other)' });
    const idx = new Map(series.map((s, i) => [s.id, i]));
    const values = days.map(() => series.map(() => 0));
    const dayIdx = new Map(days.map((d, i) => [d, i]));
    for (const r of runs) {
      const di = dayIdx.get(dayKey(r.t));
      if (di == null) continue;
      const si = idx.has(r[kind]) ? idx.get(r[kind]) : idx.get('\u0000other');
      values[di][si] += metric.get(r);
    }
    body.appendChild(el('h3', 'eyebrow chart-title', _t('{0} po dnech – podle {1}', metric.label, $('#hist-group').selectedOptions[0].textContent)));
    body.appendChild(columnChart(days, series, values, metric.fmt));

    // Tabulka (přístupná podoba grafu) – skupiny za celé období.
    const t = el('table', 'stats-table');
    t.appendChild(el('caption', null, _t('Za {0} dní podle {1}', data.days, $('#hist-group').selectedOptions[0].textContent)));
    const hr = el('tr');
    for (const h of [{ project: _t('Projekt'), model: 'Model', account: _t('Účet') }[kind], _t('Běhy'), _t('Tokeny'), _t('Odhad ceny API'), _t('Čas práce'), _t('Chyby')]) { const th = el('th', null, h); th.scope = 'col'; hr.appendChild(th); }
    const thead = el('thead'); thead.appendChild(hr); t.appendChild(thead);
    const tb = el('tbody');
    for (const id of order) {
      const rs = runs.filter((r) => r[kind] === id);
      const tr = el('tr');
      const th = el('th', null, groupLabel(kind, id)); th.scope = 'row'; tr.appendChild(th);
      const s = (f) => rs.reduce((a, r) => a + f(r), 0);
      for (const v of [fmtNum(rs.length), fmtTok(s(METRICS.tokens.get)), METRICS.cost.fmt(s(METRICS.cost.get)), METRICS.minutes.fmt(s(METRICS.minutes.get)),
        fmtNum(rs.filter((r) => r.error).length)]) tr.appendChild(el('td', null, v));
      tb.appendChild(tr);
    }
    t.appendChild(tb);
    body.appendChild(t);
  }

  // Limit účtu v čase (aktuální účet).
  const acc = accountById(S.account);
  const lims = data.limits.filter((l) => l.account === S.account);
  body.appendChild(el('h3', 'eyebrow chart-title', _t('Využití limitu – účet {0}', acc ? acc.label : S.account)));
  if (!lims.length) body.appendChild(el('p', 'stats-empty', _t('Zatím bez údajů – Claude Code je posílá během běhů.')));
  else {
    const names = { five_hour: _t('5 hodin'), seven_day: _t('7 dní'), seven_day_opus: _t('7 dní (Opus)'), seven_day_sonnet: _t('7 dní (Sonnet)') };
    const wins = [...new Set(lims.map((l) => l.window))].slice(0, 3);
    const series = wins.map((w, i) => ({ label: names[w] || w, color: `var(--s${i + 1})`,
      points: lims.filter((l) => l.window === w).map((l) => ({ t: l.t, v: Math.min(100, l.utilization * 100) })) }));
    body.appendChild(lineChart(series, data.from, Date.now()));
  }
}

/** Legenda (pro ≥ 2 série) – barva jen u značky, text v barvě textu. */
function legend(series) {
  const ul = el('ul', 'legend');
  ul.setAttribute('aria-label', _t('Legenda'));
  for (const s of series) {
    const li = el('li');
    const sw = el('span', 'legend-swatch'); sw.style.background = s.color; sw.setAttribute('aria-hidden', 'true');
    li.append(sw, document.createTextNode(s.label));
    ul.appendChild(li);
  }
  return ul;
}

function chartTip(wrap) {
  const tip = el('div', 'chart-tip');
  tip.setAttribute('aria-hidden', 'true'); // přístupná je tabulka
  tip.hidden = true;
  wrap.appendChild(tip);
  return (rows, x, y) => {
    if (!rows) { tip.hidden = true; return; }
    tip.textContent = '';
    for (const [sw, text, strong] of rows) {
      const line = el('div', strong ? 'chart-tip-head' : null);
      if (sw) { const k = el('span', 'legend-swatch'); k.style.background = sw; line.appendChild(k); }
      line.appendChild(document.createTextNode(text));
      tip.appendChild(line);
    }
    tip.hidden = false;
    const w = wrap.clientWidth;
    tip.style.left = `${Math.min(Math.max(0, x + 12), w - tip.offsetWidth - 4)}px`;
    tip.style.top = `${Math.max(0, y - tip.offsetHeight - 8)}px`;
  };
}

/** Skládaný sloupcový graf po dnech: sloupce ≤ 24 px, 2px mezera mezi díly, zaoblený horní konec. */
function columnChart(days, series, values, fmt) {
  const wrap = el('div', 'chart');
  if (series.length >= 2) wrap.appendChild(legend(series));
  const W = 720, Hh = 220, L = 56, R = 8, T = 10, B = 26;
  const totals = values.map((v) => v.reduce((a, b) => a + b, 0));
  const max = niceMax(Math.max(...totals));
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${Hh}`, class: 'chart-svg', role: 'img',
    'aria-label': _t('Sloupcový graf, {0} dní, nejvíc {1} za den. Hodnoty jsou v tabulce pod grafem.', days.length, fmt(Math.max(...totals))) });
  const y = (v) => T + (Hh - T - B) * (1 - v / max);
  for (let i = 0; i <= 4; i++) {
    const v = (max / 4) * i;
    svg.appendChild(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'chart-grid' }));
    const tx = svgEl('text', { x: L - 6, y: y(v) + 4, class: 'chart-axis', 'text-anchor': 'end' }); tx.textContent = fmt(v); svg.appendChild(tx);
  }
  const band = (W - L - R) / days.length;
  const bw = Math.max(2, Math.min(24, band * 0.7));
  const every = Math.ceil(days.length / 8);
  const tip = chartTip(wrap);
  days.forEach((d, i) => {
    const cx = L + band * i + band / 2;
    if ((days.length - 1 - i) % every === 0) { // od dneška pozpátku – popisky se nepřekrývají
      const tx = svgEl('text', { x: cx, y: Hh - 8, class: 'chart-axis', 'text-anchor': 'middle' }); tx.textContent = dayLabel(d); svg.appendChild(tx);
    }
    let base = y(0);
    const segs = series.map((s, si) => [s, values[i][si]]).filter(([, v]) => v > 0);
    segs.forEach(([s, v], k) => {
      const h = base - y(v);
      const top = k === segs.length - 1;
      const hh = Math.max(1, h - (top ? 0 : 2)); // 2px mezera k dalšímu dílu
      const x0 = cx - bw / 2, y0 = base - h + (top ? 0 : 2);
      const r = top ? Math.min(4, hh, bw / 2) : 0;
      const path = `M${x0},${base} V${y0 + r} Q${x0},${y0} ${x0 + r},${y0} H${x0 + bw - r} Q${x0 + bw},${y0} ${x0 + bw},${y0 + r} V${base} Z`;
      const p = svgEl('path', { d: path, class: 'chart-bar' }); p.style.fill = s.color;
      svg.appendChild(p);
      base -= h;
    });
    // Zásah pro najetí myší je celý pruh dne, ne jen sloupec.
    const hit = svgEl('rect', { x: L + band * i, y: T, width: band, height: Hh - T - B, class: 'chart-hit' });
    hit.addEventListener('mouseenter', () => {
      const rect = svg.getBoundingClientRect(), scale = rect.width / W;
      tip([[null, _t('{0} – celkem {1}', dayLabel(d), fmt(totals[i])), true],
        ...series.map((s, si) => [s.color, `${s.label}: ${fmt(values[i][si])}`]).filter((_, si) => values[i][si] > 0)],
      cx * scale, y(totals[i]) * scale + (series.length >= 2 ? wrap.querySelector('.legend').offsetHeight : 0));
    });
    hit.addEventListener('mouseleave', () => tip(null));
    svg.appendChild(hit);
  });
  svg.appendChild(svgEl('line', { x1: L, x2: W - R, y1: y(0), y2: y(0), class: 'chart-base' }));
  wrap.appendChild(svg);
  return wrap;
}

/** Čárový graf 0–100 % v čase: čáry 2 px, koncové body s prstencem, popisek na konci, nitkový kříž. */
function lineChart(series, from, to) {
  const wrap = el('div', 'chart');
  if (series.length >= 2) wrap.appendChild(legend(series));
  const W = 720, Hh = 200, L = 44, R = 70, T = 10, B = 26;
  const x = (t) => L + (W - L - R) * Math.min(1, Math.max(0, (t - from) / Math.max(1, to - from)));
  const y = (v) => T + (Hh - T - B) * (1 - v / 100);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${Hh}`, class: 'chart-svg', role: 'img',
    'aria-label': _t('Využití limitu v čase: {0}.', series.map((s) => _t('{0} naposledy {1} %', s.label, Math.round(s.points.at(-1).v))).join(', ')) });
  for (const v of [0, 25, 50, 75, 100]) {
    svg.appendChild(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: v === 0 ? 'chart-base' : 'chart-grid' }));
    const tx = svgEl('text', { x: L - 6, y: y(v) + 4, class: 'chart-axis', 'text-anchor': 'end' }); tx.textContent = `${v} %`; svg.appendChild(tx);
  }
  const spanDays = (to - from) / 86_400_000;
  const ticks = Math.min(7, Math.max(2, Math.round(spanDays)));
  for (let i = 0; i <= ticks; i++) {
    const t = from + ((to - from) / ticks) * i;
    const tx = svgEl('text', { x: x(t), y: Hh - 8, class: 'chart-axis', 'text-anchor': i === 0 ? 'start' : i === ticks ? 'end' : 'middle' });
    tx.textContent = dayLabel(dayKey(t));
    svg.appendChild(tx);
  }
  for (const s of series) {
    const pts = s.points;
    const line = svgEl('polyline', { points: pts.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' '), class: 'chart-line' });
    line.style.stroke = s.color;
    svg.appendChild(line);
    const last = pts[pts.length - 1];
    const dot = svgEl('circle', { cx: x(last.t), cy: y(last.v), r: 4, class: 'chart-dot' }); dot.style.fill = s.color;
    svg.appendChild(dot);
  }
  // Popisky na konci čar jen když se nepřekrývají (jinak stačí legenda a nitkový kříž).
  const ends = series.map((s) => ({ s, last: s.points[s.points.length - 1] })).sort((a, b) => y(a.last.v) - y(b.last.v));
  if (series.length <= 4 && ends.every((e, i) => i === 0 || y(e.last.v) - y(ends[i - 1].last.v) >= 14)) {
    for (const { s, last } of ends) {
      const lab = svgEl('text', { x: x(last.t) + 8, y: y(last.v) + 4, class: 'chart-label' });
      lab.textContent = `${s.label} ${Math.round(last.v)} %`;
      svg.appendChild(lab);
    }
  }
  const cross = svgEl('line', { y1: T, y2: Hh - B, class: 'chart-cross', visibility: 'hidden' });
  svg.appendChild(cross);
  const hit = svgEl('rect', { x: L, y: T, width: W - L - R, height: Hh - T - B, class: 'chart-hit' });
  const tip = chartTip(wrap);
  hit.addEventListener('mousemove', (e) => {
    const rect = svg.getBoundingClientRect(), scale = rect.width / W;
    const t = from + ((e.clientX - rect.left) / scale - L) / (W - L - R) * (to - from);
    cross.setAttribute('x1', x(t)); cross.setAttribute('x2', x(t)); cross.setAttribute('visibility', 'visible');
    const rows = [[null, new Date(t).toLocaleString(LOC, { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }), true]];
    for (const s of series) {
      const before = s.points.filter((p) => p.t <= t).at(-1);
      if (before) rows.push([s.color, `${s.label}: ${Math.round(before.v)} %`]);
    }
    tip(rows, x(t) * scale, (series.length >= 2 ? wrap.querySelector('.legend').offsetHeight : 0) + 20);
  });
  hit.addEventListener('mouseleave', () => { cross.setAttribute('visibility', 'hidden'); tip(null); });
  svg.appendChild(hit);
  wrap.appendChild(svg);
  return wrap;
}

function downloadCsv() {
  const runs = (H.data && H.data.runs) || [];
  const head = [_t('datum'), _t('cas'), _t('ucet'), _t('projekt'), 'model', 'effort', _t('vstup'), _t('vystup'), _t('cache_cteni'), _t('cache_zapis'), _t('odhad_ceny_usd'), _t('doba_s'), _t('tahy'), _t('chyba')];
  const q = (v) => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const lines = [head.join(',')];
  for (const r of runs) {
    const d = new Date(r.t);
    lines.push([dayKey(r.t), d.toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' }), groupLabel('account', r.account),
      groupLabel('project', r.project), r.model, r.effort, r.input, r.output, r.cacheRead, r.cacheWrite, (r.cost || 0).toFixed(4),
      ((r.ms || 0) / 1000).toFixed(1), r.turns, r.error ? 1 : 0].map(q).join(','));
  }
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' }));
  const a = el('a');
  a.href = url;
  a.download = _t('statistiky-{0}-{1}dni.csv', dayKey(Date.now()), H.days);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  announce(_t('Staženo {0} {1}.', runs.length, plural(runs.length, 'záznam', 'záznamy', 'záznamů')));
}

function selectStatsTab(hist) {
  $('#stats-tab-now').setAttribute('aria-selected', String(!hist));
  $('#stats-tab-hist').setAttribute('aria-selected', String(hist));
  $('#stats-tab-now').tabIndex = hist ? -1 : 0;
  $('#stats-tab-hist').tabIndex = hist ? 0 : -1;
  $('#stats-body').hidden = hist;
  $('#stats-hist').hidden = !hist;
  $('#statsdlg').classList.toggle('stats--wide', hist);
  if (hist) loadHistory();
}

function setupHistory() {
  $('#stats-tab-now').addEventListener('click', () => selectStatsTab(false));
  $('#stats-tab-hist').addEventListener('click', () => selectStatsTab(true));
  $('.tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const hist = $('#stats-tab-now').getAttribute('aria-selected') === 'true';
    selectStatsTab(hist);
    (hist ? $('#stats-tab-hist') : $('#stats-tab-now')).focus();
  });
  $('#hist-range').addEventListener('change', (e) => { H.days = Number(e.target.value) || 30; loadHistory(); });
  $('#hist-metric').addEventListener('change', renderHistory);
  $('#hist-group').addEventListener('change', renderHistory);
  $('#hist-csv').addEventListener('click', downloadCsv);
}
