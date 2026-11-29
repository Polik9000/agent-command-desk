'use strict';
/* Dialog Nastavení: obecné volby, účty a výchozí projekt. Vyčleněno z app.js (FE-003): sdílí jeho globální stav, funkce se volají až po startu aplikace. */

/* ---------- Nastavení ---------- */
function setMsg(text, kind) {
  const m = $('#set-projects-msg');
  m.textContent = text || '';
  if (kind) m.dataset.kind = kind; else delete m.dataset.kind;
}

async function openSettings() {
  const d = $('#settings');
  setMsg('');
  renderSettingsAccounts();
  $('#set-perm').textContent = S.interactivePermissions
    ? _t('Žádosti o svolení: zapnuto. Když se Claude Code zeptá, objeví se v chatu karta Povolit jednou / Povolit vždy / Zamítnout. V režimu Auto se ptá jen výjimečně – většinu rozhodne sám; na každý zápis a příkaz se ptá v režimu Ručně.')
    : _t('Žádosti o svolení: vypnuto – na co by se Claude Code zeptal, to se samo zamítne. Zapnout jde volbou "interactivePermissions": true v local/config.json.');
  renderFullscreenButton();
  renderThemeChoice();
  renderNotifyToggle();
  $('#set-autocontinue').checked = autoOn();
  $('#set-drafts').checked = draftsOn();
  $('#set-orch').value = S.orchDefault;
  if (!d.open) d.showModal();
  try { const v = await apiJson('/api/settings'); renderSettingsProjects(v); renderSettingsAccountsFull(v); } catch (e) { setMsg(e.message, 'err'); }
}

function renderSettingsAccounts() {
  const ul = $('#set-accounts');
  ul.textContent = '';
  for (const a of S.accounts) {
    const li = el('li', 'set-item');
    const sw = el('i', 'swatch'); sw.style.background = a.accent; li.appendChild(sw);
    const main = el('div', 'set-item-main');
    main.appendChild(el('span', 'set-item-label', a.label));
    main.appendChild(el('span', 'set-item-path', a.ok ? accountWho(a) : _tr(a.error || '')));
    li.appendChild(main);
    li.appendChild(el('span', a.ok ? 'set-badge' : 'set-badge set-badge--bad', a.ok ? _t('ověřen') : _t('nedostupný')));
    ul.appendChild(li);
  }
}

function renderSettingsProjects(view) {
  const ul = $('#set-projects');
  ul.textContent = '';
  for (const p of view.projects) {
    const li = el('li', 'set-item');
    const main = el('div', 'set-item-main');
    main.appendChild(el('span', 'set-item-label', p.label));
    main.appendChild(el('span', 'set-item-path', p.path));
    li.appendChild(main);
    if (p.id === S.project) li.appendChild(el('span', 'set-badge', _t('otevřený')));
    const st = S.projects.find((x) => x.id === p.id);
    if (st && !st.exists) {
      main.appendChild(el('span', 'set-item-path set-item-err', _t('Složka neexistuje (přesunutá, přejmenovaná nebo smazaná).')));
      li.appendChild(el('span', 'set-badge set-badge--bad', _t('chybí')));
      li.appendChild(button(_t('Opravit cestu'), 'btn-ghost btn-small', () => {
        // Cesta jde jen přidat znovu: formulář se předvyplní názvem, stará položka se pak odebere.
        $('#set-add-label').value = p.label;
        const path = $('#set-add-path');
        path.value = '';
        path.focus();
        setMsg(_t('Zadejte novou cestu ke složce a přidejte projekt. Starou položku „{0}“ pak odeberte.', p.label));
      }));
    }
    if (p.id === view.defaultProject) li.appendChild(el('span', 'set-badge', _t('výchozí')));
    else {
      const d = button(_t('Nastavit jako výchozí'), 'btn-ghost btn-small', () => setDefaultProject(p));
      d.title = _t('Tento projekt se otevře při spuštění aplikace');
      li.appendChild(d);
    }
    li.appendChild(button(_t('Přejmenovat'), 'btn-ghost btn-small', () => startRename(li, p)));
    const rm = button(_t('Odebrat'), 'btn-danger btn-small', () => removeProject(p));
    rm.disabled = view.projects.length <= 1 || (!!S.run && p.id === S.project);
    if (rm.disabled) rm.title = view.projects.length <= 1 ? _t('Poslední projekt nelze odebrat.') : _t('V projektu právě běží Claude.');
    li.appendChild(rm);
    ul.appendChild(li);
  }
}

function startRename(li, p) {
  const main = li.querySelector('.set-item-main');
  const label = main.querySelector('.set-item-label');
  const input = el('input');
  input.type = 'text'; input.value = p.label; input.maxLength = 60;
  input.setAttribute('aria-label', _t('Nový název projektu {0}', p.label));
  main.replaceChild(input, label);
  input.focus(); input.select();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    if (!save || !v || v === p.label) { main.replaceChild(label, input); return; }
    await changeProject('PATCH', p.id, { label: v }, _t('Projekt přejmenován na „{0}“.', v));
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  input.addEventListener('blur', () => finish(true));
}

async function removeProject(p) {
  const current = p.id === S.project;
  if (!(await confirmDialog({ title: _t('Odebrat projekt „{0}“ ze seznamu?', p.label),
    body: _t('Složka ani sezení se nesmažou, projekt jen zmizí z aplikace.'), ok: _t('Odebrat projekt'), danger: true }))) return;
  if (current && !(await leaveContext())) return;
  await changeProject('DELETE', p.id, undefined, _t('Projekt „{0}“ odebrán.', p.label));
}

/** Zápis projektů → obnovit seznam v Nastavení i v hlavičce; zmizí-li otevřený projekt, přepnout. */
async function changeProject(method, id, body, okText) {
  const url = id ? `/api/settings/projects/${encodeURIComponent(id)}` : '/api/settings/projects';
  try {
    const view = await apiJson(url, { method, body });
    await loadState();
    if (!S.projects.some((x) => x.id === S.project)) {
      const next = S.projects.find((x) => x.exists) || S.projects[0];
      S.project = '';
      await switchProject(next.id);
    }
    renderSettingsProjects(view);
    setMsg(okText);
    return view;
  } catch (e) {
    setMsg(e.message, 'err');
    try { renderSettingsProjects(await apiJson('/api/settings')); } catch { }
    return null;
  }
}

async function addProjectSubmit(e) {
  e.preventDefault();
  const label = $('#set-add-label').value.trim();
  const path = $('#set-add-path').value.trim();
  if (!label || !path) return;
  const view = await changeProject('POST', '', { label, path }, _t('Projekt „{0}“ přidán – najdete ho v přepínači projektů.', label));
  if (view) { $('#set-add-label').value = ''; $('#set-add-path').value = ''; }
}

/** Jazyk rozhraní: uložit a okno znovu načíst (klíč se do adresy vrátí jen na okamžik, jako při spuštění). */
async function changeLanguage(lang) {
  const back = () => { for (const i of document.querySelectorAll('input[name="lang"]')) i.checked = i.value === ACD_LANG; };
  if (lang === ACD_LANG) return;
  if (S.run) { setMsg(_t('Jazyk jde změnit, až Claude doběhne.'), 'err'); back(); return; }
  if ((S.queue.length || S.pending.length) && !(await confirmDialog({ title: _t('Změnit jazyk?'),
    body: _t('Fronta a nepoužité přílohy se při změně jazyka zahodí. Rozepsaný text zůstane.'), ok: _t('Změnit jazyk'), danger: true }))) { back(); return; }
  saveDraft();
  S.queue.clear();
  discardPending();
  acdI18n.setLang(lang);
  reloadWindow();
}

/** Znovunačtení okna: klíč se do adresy vrátí jen na okamžik (po načtení se z ní zase odstraní), jinak by okno přišlo o přístup. */
function reloadWindow() {
  saveDraft();
  location.replace(`${location.pathname}#t=${S.token}`);
  location.reload();
}
/** F5, Ctrl+R, Ctrl+Shift+R, Cmd+R: bez tohoto by obnovení stránky okno zneplatnilo (klíč není v adrese ani v úložišti). */
function setupReloadKeys() {
  document.addEventListener('keydown', (e) => {
    const k = (e.key || '').toLowerCase();
    if (k === 'f5' || ((e.ctrlKey || e.metaKey) && !e.altKey && k === 'r')) { e.preventDefault(); reloadWindow(); }
  }, true);
}

/** Esc zastaví běh, když nic jiného Esc nepoužívá: prázdné pole, fokus v poli (nebo nikde), žádný dialog, našeptávač ani hledání. */
function setupEscStop() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.repeat || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (!S.run || $('#prompt').value !== '') return;
    const a = document.activeElement;
    if (a && a !== document.body && a !== $('#prompt')) return;
    if (document.querySelector('dialog[open]') || slashOpen() || !$('#find').hidden || $('#runopts').open) return;
    e.preventDefault();
    stop();
  }, true); // zachytávací fáze: našeptávač v poli by se jinak zavřel dřív, než se dozvíme, že byl otevřený
}

/** Neodchycená chyba v příslibu: nenápadná zpráva (nejvýš jednou za 5 s), ať okno nevypadá živé, když něco selhalo. */
function setupRejectionNotice() {
  let last = 0;
  window.addEventListener('unhandledrejection', (ev) => {
    const r = ev.reason;
    if (r && r.name === 'AbortError') return;
    console.error(r);
    const now = Date.now();
    if (now - last < 5000) return;
    last = now;
    const text = _t('Něco se nepovedlo na pozadí: {0}', (r && r.message) || String(r || '')).slice(0, 200);
    announce(text);
    if (!S.run) { setStatus(text); setTimeout(() => { if ($('#status').textContent === text) setStatus(''); }, 8000); }
  });
}

function renderThemeChoice() {
  const c = window.acdTheme ? window.acdTheme.get() : 'dark';
  for (const i of $('#set-theme').querySelectorAll('input')) i.checked = i.value === c;
}

function renderFullscreenButton() {
  const b = $('#set-fullscreen');
  const on = !!document.fullscreenElement;
  b.textContent = on ? _t('Ukončit celou obrazovku') : _t('Celá obrazovka');
  b.setAttribute('aria-pressed', on ? 'true' : 'false');
  b.disabled = !document.fullscreenEnabled;
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { /* prohlížeč odmítl */ }
}

function setupSettings() {
  $('#settings-open').addEventListener('click', openSettings);
  $('#settings-close').addEventListener('click', () => $('#settings').close());
  $('#settings').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }); // klik na pozadí
  $('#set-add').addEventListener('submit', addProjectSubmit);
  $('#set-add-account').addEventListener('submit', addAccountSubmit);
  $('#acc-auth').addEventListener('change', renderAccountAuthFields);
  renderAccountAuthFields();
  $('#acc-color').addEventListener('input', renderAccentPreview);
  renderAccentPreview();
  $('#set-fullscreen').addEventListener('click', toggleFullscreen);
  $('#set-theme').addEventListener('change', (e) => { if (window.acdTheme) window.acdTheme.set(e.target.value); });
  for (const i of document.querySelectorAll('input[name="lang"]')) i.checked = i.value === ACD_LANG;
  $('#set-lang').addEventListener('change', (e) => changeLanguage(e.target.value));
  document.addEventListener('fullscreenchange', renderFullscreenButton);
  $('#set-notify').addEventListener('click', toggleNotify);
  $('#set-autocontinue').addEventListener('change', (e) => { store(AUTO_KEY, e.target.checked ? '1' : '0'); if (!e.target.checked) cancelContinue(); });
  $('#set-drafts').addEventListener('change', (e) => {
    store(DRAFTS_ON_KEY, e.target.checked ? '1' : '0');
    if (!e.target.checked) { try { localStorage.removeItem(DRAFTS_KEY); } catch { } loadSessions(); }
  });
  $('#set-orch').addEventListener('change', async (e) => {
    const sel = e.target;
    sel.disabled = true;
    try {
      const r = await apiJson('/api/settings/orchestration', { method: 'PUT', body: { defaultMode: sel.value } });
      S.orchDefault = r.defaultMode === 'auto' ? 'auto' : 'off';
      renderRunOpts();
      announce(_t('Výchozí orchestrace pro nová sezení: {0}.', S.orchDefault === 'auto' ? 'Auto' : _t('Vypnuto')));
    } catch (err) { sel.value = S.orchDefault; showError(_t('Nastavení nejde uložit'), err.message); }
    finally { sel.disabled = false; }
  });
  $('#set-notify-kinds').addEventListener('change', () => {
    const o = {};
    for (const c of $('#set-notify-kinds').querySelectorAll('input')) o[c.value] = c.checked;
    localStorage.setItem(NOTIFY_KINDS_KEY, JSON.stringify(o));
  });
}

/* ---------- Nastavení: účty a výchozí projekt ---------- */
async function setDefaultProject(p) {
  try {
    const view = await apiJson(`/api/settings/default-project/${encodeURIComponent(p.id)}`, { method: 'PUT' });
    renderSettingsProjects(view);
    setMsg(_t('Výchozí projekt: „{0}“ – otevře se při příštím spuštění.', p.label));
  } catch (e) { setMsg(e.message, 'err'); }
}
/** Kdo je účet: e-mail přihlášení, u účtu s API klíčem „API klíč …abcd“ (klíč sám se do okna nikdy nedostane). */
function accountWho(a) {
  if (a.auth === 'apiKey') return a.keyHint ? _t('API klíč {0}', a.keyHint) : _t('API klíč nezadán');
  return a.email || a.expectedEmail || '';
}
function loginCommand(dir) {
  return navigator.userAgent.includes('Windows') ? `$env:CLAUDE_CONFIG_DIR = "${dir}"; claude` : `CLAUDE_CONFIG_DIR="${dir}" claude`;
}
function renderSettingsAccountsFull(view) {
  const ul = $('#set-accounts');
  ul.textContent = '';
  for (const a of view.accounts) {
    const st = accountById(a.id) || {};
    const li = el('li', 'set-item set-item--wrap');
    li.dataset.account = a.id;
    const sw = el('i', 'swatch'); sw.style.background = a.accent; li.appendChild(sw);
    const main = el('div', 'set-item-main');
    main.appendChild(el('span', 'set-item-label', a.label + (a.id === view.defaultAccount ? _t(' (výchozí)') : '')));
    main.appendChild(el('span', 'set-item-path', `${accountWho(a)} · ${a.configDir}`));
    if (!st.ok && st.error) main.appendChild(el('span', 'set-item-path set-item-err', _tr(st.error)));
    li.appendChild(main);
    const isKey = a.auth === 'apiKey';
    li.appendChild(el('span', st.ok ? 'set-badge' : 'set-badge set-badge--bad', st.ok ? _t('ověřen') : st.error === 'Ověřuji…' ? _t('ověřuji')
      : isKey && !a.keyHint ? _t('bez klíče') : isKey ? _t('nedostupný') : _t('nepřihlášen')));
    if (isKey) {
      const k = button(a.keyHint ? _t('Změnit API klíč') : _t('Zadat API klíč'), 'btn-ghost btn-small login-cmd', () => startKeyEdit(li, a));
      k.disabled = !!S.run && S.run.account === a.id;
      li.appendChild(k);
    } else if (!st.ok) {
      const cmd = loginCommand(a.configDir);
      const copy = button(_t('Příkaz pro přihlášení'), 'btn-ghost btn-small login-cmd', () => copyText(cmd, copy, _t('Příkaz je ve schránce – vložte ho do terminálu a napište /login.')));
      copy.title = cmd;
      li.appendChild(copy);
    }
    const rm = button(_t('Odebrat'), 'btn-danger btn-small', async () => {
      if (!(await confirmDialog({ title: _t('Odebrat účet „{0}“ z aplikace?', a.label),
        body: _t('Přihlášení ani sezení se nesmažou, účet jen zmizí ze seznamu.'), ok: _t('Odebrat účet'), danger: true }))) return;
      await changeAccount('DELETE', a.id, undefined, _t('Účet „{0}“ odebrán.', a.label));
    });
    rm.disabled = view.accounts.length <= 1 || (!!S.run && S.run.account === a.id);
    li.appendChild(rm);
    ul.appendChild(li);
  }
}
/** Náhled barvy nového účtu: text na barvě a kontrast; barvu jako text aplikace sama zesvětlí/ztmaví (applyAccentContrast). */
function renderAccentPreview() {
  const v = $('#acc-color').value, p = $('#acc-color-preview'), U = AcdUtil;
  const rgb = U.parseColor(v);
  if (!rgb) { p.textContent = ''; return; }
  const on = U.onAccent(v);
  const ratio = U.contrast(rgb, U.parseColor(on)).toLocaleString(LOC, { maximumFractionDigits: 1 });
  p.textContent = '';
  const chip = el('span', 'acc-preview-chip', _t('Ukázka textu'));
  chip.style.background = v;
  chip.style.color = on;
  p.append(chip, document.createTextNode(' ' + _t('Kontrast textu na barvě {0} : 1.', ratio)
    + (U.contrast(rgb, U.parseColor(on)) < 4.5 ? ' ' + _t('Text na ní bude hůř čitelný – zvolte světlejší nebo tmavší odstín.') : '')));
}
/** Inline pole pro nový API klíč (heslo, Enter uloží, Esc zruší). Klíč jde jen na server, ve stránce nezůstává. */
function startKeyEdit(li, a) {
  const main = li.querySelector('.set-item-main');
  if (main.querySelector('input')) return;
  const input = el('input');
  input.type = 'password'; input.maxLength = 320; input.autocomplete = 'off'; input.spellcheck = false; input.placeholder = 'sk-ant-…';
  input.setAttribute('aria-label', _t('Nový API klíč účtu {0} (Enter uloží, Esc zruší)', a.label));
  main.appendChild(input);
  input.focus();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const v = input.value.trim();
    input.value = '';
    input.remove();
    if (!save || !v) return;
    await changeAccount('PUT', a.id, { apiKey: v }, _t('API klíč účtu „{0}“ uložen.', a.label), '/api-key');
  };
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); finish(true); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
  });
  // Bez zrušení při blur: klíč se často kopíruje z jiného okna.
}
async function changeAccount(method, id, body, okText, suffix = '') {
  const m = $('#set-accounts-msg');
  try {
    const view = await apiJson(id ? `/api/settings/accounts/${encodeURIComponent(id)}${suffix}` : '/api/settings/accounts', { method, body });
    m.dataset.kind = ''; m.textContent = okText;
    await loadState();
    if (!S.accounts.some((a) => a.id === S.account)) await switchAccount(S.accounts[0].id);
    renderSettingsAccountsFull(view);
    // Ověření běží na pozadí – chvíli obnovovat stav.
    for (let i = 0; i < 6; i++) {
      await new Promise((r) => setTimeout(r, 2500)); await loadState();
      // Rozepsaný API klíč nepřekreslovat (smazal by se).
      if ($('#settings').open && !$('#set-accounts input')) renderSettingsAccountsFull(await apiJson('/api/settings'));
    }
    return view;
  } catch (e) { m.dataset.kind = 'err'; m.textContent = e.message; return null; }
}
/** Formulář nového účtu: e-mail pro přihlášení účtem Claude, nebo pole pro API klíč. */
function renderAccountAuthFields() {
  const key = $('#acc-auth').value === 'apiKey';
  $('#acc-email-field').hidden = key; $('#acc-email').disabled = key; $('#acc-email').required = !key;
  $('#acc-key-field').hidden = !key; $('#acc-key').disabled = !key; $('#acc-key').required = key;
  if (!key) $('#acc-key').value = ''; // skrytý klíč ve stránce nenechávat
}
async function addAccountSubmit(e) {
  e.preventDefault();
  const auth = $('#acc-auth').value === 'apiKey' ? 'apiKey' : 'login';
  const label = $('#acc-label').value.trim(), email = $('#acc-email').value.trim(), dir = $('#acc-dir').value.trim(), key = $('#acc-key').value.trim();
  if (!label || !dir || (auth === 'login' ? !email : !key)) return;
  const body = auth === 'apiKey'
    ? { label, auth, apiKey: key, configDir: dir, accent: $('#acc-color').value }
    : { label, expectedEmail: email, configDir: dir, accent: $('#acc-color').value };
  $('#acc-key').value = ''; // klíč jen v těle požadavku, ne v poli během ověřování
  const view = await changeAccount('POST', '', body, auth === 'apiKey'
    ? _t('Účet „{0}“ s API klíčem přidán. Platnost klíče se ukáže při prvním běhu.', label)
    : _t('Účet „{0}“ přidán. Pokud v té složce ještě nejste přihlášený, zkopírujte příkaz pro přihlášení a v terminálu napište /login.', label));
  if (view) { $('#acc-label').value = ''; $('#acc-email').value = ''; $('#acc-dir').value = ''; }
  else if (auth === 'apiKey') $('#acc-key').value = key; // chyba (např. složka) → klíč nepsat znovu
}
