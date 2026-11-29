// Snímky do README (docs/screenshots/01–04.png): izolovaná instance aplikace s dočasným configem a demo projektem,
// headless Chrome přes CDP (scripts/lib/browser.mjs), stavy vykreslené vložením událostí (nic se neposílá skutečnému Claude).
// Použití: node scripts/screenshots.mjs [výstupní složka]   (Chrome: proměnná CHROME, jinak výchozí cesta podle OS)
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { launch, root, sleep } from './lib/browser.mjs';

const outDir = path.resolve(process.argv[2] || path.join(root, 'docs', 'screenshots'));
const W = 1382, H = 804;
const t = await launch({ width: W, height: H, prefix: 'acd-shots-' });
const { cdp, js } = t;
mkdirSync(outDir, { recursive: true });
const shot = async (name) => { await sleep(400); const r = await cdp('Page.captureScreenshot', { format: 'png' });
  writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(r.result.data, 'base64')); console.log(`${name}.png`); };

await t.open(3000);

// Společná příprava: účty jako přihlášené, seznam sezení, patička s modelem.
const SETUP = `(() => {
  S.accounts.forEach((a) => { a.ok = true; a.error = null; a.email = a.id + '@example.com'; });
  renderAccounts();
  const min = 60000, day = 86400000, now = Date.now();
  const orig = window.apiJson;
  window.apiJson = async (p, o) => !p.startsWith('/api/sessions') ? orig(p, o) : p.includes('/api/sessions?') || p === '/api/sessions' || /\\/api\\/sessions\\?/.test(p) ? [
    { id: 's1', title: 'Kontaktní formulář s validací', updated: new Date(now - 2 * min).toISOString() },
    { id: 's2', title: 'Oprav rozbité odkazy v patičce', updated: new Date(now - 60 * min).toISOString() },
    { id: 's3', title: 'Návrh struktury stránky Akce', updated: new Date(now - 3 * day).toISOString() },
    { id: 's4', title: 'Aktualizuj závislosti a spusť testy', updated: new Date(now - 4 * day).toISOString() }] : orig(p, o);
  return loadSessions();
})()`;
const RUN = `window.__run = { mode: 'auto', account: S.account, injectedBubbles: [], runId: 'r', pendingPermissions: 0, queue: [], orchestration: 'off', workers: [], events: 0 };
  window.__st = { msgBlocks: new Map(), finalized: new Set() };
  window.__h = (e) => handleEvent(e, window.__run, window.__st); 0`;
const INIT = `__h({ type: 'init', model: 'claude-opus-5-5', permissionMode: 'auto', version: '2.1.332', sessionId: 's1', mcpServers: [] }); S.sessionId = 's1'; markCurrentSession(); setStatus(''); 0`;

try {
  await js(SETUP);
  await sleep(500);
  await shot('01-start');

  // 02 – konverzace s nástroji a diffem
  await js(RUN);
  await js(INIT);
  await js(`(() => {
    append(userBubble('Přidej na stránku Kontakt jednoduchý formulář (jméno, e-mail, zpráva) s validací v prohlížeči.', []));
    __h({ type: 'message_start', messageId: 'm1' });
    __h({ type: 'text', messageId: 'm1', index: 0, text: 'Podívám se nejdřív, jak je stránka Kontakt postavená.' });
    __h({ type: 'tool_start', id: 't1', name: 'Read' });
    __h({ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'src/pages/kontakt.html' } });
    __h({ type: 'tool_result', id: 't1', isError: false, content: '<main>…</main>' });
    __h({ type: 'tool_start', id: 't2', name: 'Edit' });
    __h({ type: 'tool_use', id: 't2', name: 'Edit', input: { file_path: 'src/pages/kontakt.html', old_string: '  <p>Napište nám.</p>\\n</main>',
      new_string: '  <p>Napište nám.</p>\\n  <form class="contact" novalidate>\\n    <label>Jméno <input name="name" required></label>\\n    <label>E-mail <input name="email" type="email" required></label>\\n    <label>Zpráva <textarea name="message" required minlength="10"></textarea></label>\\n    <button>Odeslat</button>\\n  </form>\\n</main>' } });
    __h({ type: 'tool_result', id: 't2', isError: false, content: 'The file has been updated successfully.' });
    const edit = [...document.querySelectorAll('.tool')].pop(); if (edit) edit.open = true;
    setStatus(_t('Hotovo.'));
  })()`);
  await shot('02-konverzace');

  // 03 – práce: zpráva do běžícího tahu, fronta, přílohy
  await js(`(() => { clearChat(); S.run = __run; setRunning(true); setStatus(_t('Nástroj {0}…', 'Edit'), true);
    append(userBubble('Zkontroluj přístupnost formuláře a oprav, co najdeš.', []));
    __h({ type: 'message_start', messageId: 'm2' });
    __h({ type: 'text', messageId: 'm2', index: 0, text: 'Projdu popisky, chybové hlášky a pořadí fokusu.' });
    __h({ type: 'tool_start', id: 't3', name: 'Grep' });
    __h({ type: 'tool_use', id: 't3', name: 'Grep', input: { pattern: 'aria-', path: 'src' } });
    __h({ type: 'tool_result', id: 't3', isError: false, content: '3' });
    const b = userBubble('Chybové hlášky ať jsou česky.', []); b.classList.add('msg--injected');
    b.appendChild(el('span', 'msg-inject-state', _t('Claude si zprávu přečetl'))); append(b, true);
    const q = { account: S.account, project: S.project, sessionId: 's1', run: __run, attachments: [], opts: {} };
    S.queue.add({ ...q, prompt: 'Pak přidej odeslání formuláře na /api/contact a zobraz potvrzení.', mode: 'auto' });
    S.queue.add({ ...q, prompt: 'Nakonec navrhni texty potvrzovacího e-mailu.', mode: 'plan' });
    renderQueue();
    S.pending = [{ id: 'a1', key: 1, name: 'schránka-142210.png', type: 'image/png', size: 46080, status: 'ok', thumb: null },
      { id: 'a2', key: 2, name: 'zadání formuláře.pdf', type: 'application/pdf', size: 34816, status: 'ok', thumb: null }];
    renderAttachments();
    const t = document.querySelector('#prompt'); t.value = 'Tady je screenshot, jak to má vypadat na mobilu.'; autoGrow();
  })()`);
  await shot('03-prace-fronta-prilohy');

  // 04 – plán ke schválení
  await js(`(() => { S.queue.clear(); renderQueue(); S.pending = []; renderAttachments(); S.run = null; setRunning(false);
    document.querySelector('#prompt').value = ''; autoGrow(); clearChat(); setMode('plan');
    append(userBubble('Naplánuj stránku Akce: seznam akcí s filtrem podle měsíce.', []));
    showPlanCard('## Plán: stránka Akce\\n\\n1. **Data** – \`src/data/akce.json\` (název, datum, místo, popis).\\n2. **Šablona** – \`src/pages/akce.html\` se seznamem karet.\\n3. **Filtr podle měsíce** – výběr nahoře, bez načítání stránky.\\n4. **Odkaz v menu** a test, že se stránka sestaví.\\n\\nRiziko: starší prohlížeče – filtr bude fungovat i bez JavaScriptu (všechny akce).', _t('Plán čeká na schválení'));
    setStatus(_t('Hotovo.'));
    chat().scrollTop = 0;
  })()`);
  await shot('04-plan');
} finally {
  await t.close();
}
process.exit(0);
