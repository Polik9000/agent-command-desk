// Kontrola rozhraní v headless Chrome (CI i lokálně): izolovaná instance aplikace s demo projektem, stavy vykreslené
// vložením událostí (nic se neposílá skutečnému Claude). Selže, když axe-core najde porušení přístupnosti (WCAG 2.2 AA
// + best-practice), když okno zapíše chybu do konzole nebo vyhodí výjimku, nebo když neplatí očekávané chování
// (fokus, klávesy, hledání, stream dlouhé odpovědi, šířky okna 390–1382 px).
// Použití: npm run ui-check   nebo   node scripts/ui-check.mjs [--shots složka]
import path from 'node:path';
import { launch, sleep } from './lib/browser.mjs';
import { axeSource, AXE_RUN } from './lib/axe.mjs';

const argShots = process.argv.indexOf('--shots');
const shotsDir = argShots > 0 ? path.resolve(process.argv[argShots + 1] || 'ui-check-shots') : null;

const t = await launch({ width: 1400, height: 900, config: { interactivePermissions: true }, prefix: 'acd-ui-', bypassCsp: true });
const { js, key, insertText } = t;
const failures = [];
const results = [];
let current = '';
const fail = (msg) => failures.push(`${current}: ${msg}`);
/** Ověření: když neplatí, zapíše se jako chyba (běh pokračuje, ať je vidět všechno najednou). */
const expect = (what, ok, got) => { if (!ok) fail(`${what}${got !== undefined ? ` (je: ${JSON.stringify(got)})` : ''}`); };
const shot = async (name) => { if (shotsDir) await t.shot(path.join(shotsDir, `${name}.png`)); };
let axeCount = 0;
/** axe nad celou stránkou; každé porušení je chyba. */
const axe = async (name) => {
  axeCount++;
  const v = await js(AXE_RUN);
  for (const x of v) fail(`axe [${x.impact}] ${x.id}: ${x.help} → ${x.nodes.join(' | ')}`);
  await shot(name);
};
const focused = () => js(`(() => { const a = document.activeElement; if (!a || a === document.body) return 'BODY';
  return a.tagName.toLowerCase() + (a.id ? '#' + a.id : ''); })()`);
const theme = async (name) => { await js(`window.acdTheme.set('${name}')`); await sleep(500); };
/** Jeden scénář: chyby v konzoli během něj se počítají jako selhání. */
async function scenario(name, fn) {
  current = name;
  const before = failures.length;
  const errBefore = t.errors.length;
  try { await fn(); } catch (e) { fail(`výjimka: ${String(e.message || e).split('\n')[0]}`); }
  for (const e of t.errors.slice(errBefore)) fail(`chyba v konzoli: ${String(e).split('\n')[0]}`);
  const n = failures.length - before;
  results.push([name, n]);
  console.log(`${n ? '✗' : '✓'} ${name}${n ? ` (${n})` : ''}`);
}

try {
  await t.open(3000);
  await js(axeSource());

  await scenario('Úvod a pořadí Tab', async () => {
    await axe('01-uvod');
    await js(`document.activeElement?.blur(); window.scrollTo(0, 0)`);
    const order = [];
    for (let i = 0; i < 25; i++) { await key('Tab'); order.push(await focused()); }
    for (const id of ['#prompt', '#send', '#settings-open', '#palette-open']) expect(`Tab dojde na ${id}`, order.some((o) => o.endsWith(id)), order);
  });

  await scenario('Konverzace: nástroje, plán, chyba, svolení, fronta', async () => {
    await js(`(() => {
      const run = { mode: 'default', account: S.account, injectedBubbles: [], runId: 'x', pendingPermissions: 0 };
      const st = { msgBlocks: new Map(), finalized: new Set() };
      window.__run = run; window.__st = st;
      const h = (e) => handleEvent(e, run, st);
      append(userBubble('Uprav prosím README a spusť testy.', []));
      h({ type: 'text_delta', messageId: 'm1', index: 0, text: 'Upravím **README**:\\n\\n\`\`\`js\\nconst n = 42;\\n\`\`\`\\n\\n- jedna\\n- [odkaz](https://example.com)' });
      h({ type: 'tool_start', id: 't1', name: 'Edit' });
      h({ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: 'README.md', old_string: 'stará', new_string: 'nová' } });
      h({ type: 'tool_result', id: 't1', isError: false, content: 'ok' });
      h({ type: 'tool_start', id: 't2', name: 'Bash' });
      h({ type: 'tool_use', id: 't2', name: 'Bash', input: { command: 'rm -rf build' } });
      h({ type: 'tool_result', id: 't2', isError: true, denied: true, content: 'zamítnuto', decisionReason: 'Uživatel akci zamítl.' });
      // dlouhý výstup nástroje (posouvá se) a dlouhý řádek kódu v odpovědi
      h({ type: 'tool_start', id: 't3', name: 'Bash' });
      h({ type: 'tool_use', id: 't3', name: 'Bash', input: { command: 'npm test' } });
      h({ type: 'tool_result', id: 't3', isError: false, content: Array.from({ length: 120 }, (_, i) => 'ok ' + (i + 1) + ' - test číslo ' + (i + 1)).join('\\n') });
      [...document.querySelectorAll('.tool')].pop().open = true;
      h({ type: 'text', messageId: 'm9', text: 'Dlouhý řádek:\\n\\n\`\`\`\\n' + 'x'.repeat(400) + '\\n\`\`\`' });
      showPlanCard('1. Upravit README\\n2. Spustit testy', 'Plán ke schválení');
      showError('Chyba běhu', 'něco se pokazilo');
      h({ type: 'permission_request', requestId: 'r1', toolName: 'Bash', displayName: 'Bash', description: 'Spustit testy', preview: { command: 'npm test' }, alwaysRules: ['Bash(npm test *)'], timeoutMs: 600000 });
      S.queue.add({ prompt: 'Další zpráva ve frontě', mode: 'auto', account: S.account, project: S.project, sessionId: null, run: null, attachments: [], opts: {} });
      S.queue.add({ prompt: 'Druhá zpráva', mode: 'plan', account: S.account, project: S.project, sessionId: null, run: null, attachments: [], opts: {} });
      renderQueue();
      window.__origApi = window.apiJson;
      window.apiJson = async (p, o) => !p.startsWith('/api/sessions') ? window.__origApi(p, o) : [
        { id: 's1', title: 'Oprava README', updated: new Date().toISOString(), busy: false },
        { id: 's2', title: 'Nový web', updated: new Date(Date.now() - 86400000).toISOString(), busy: true }];
      loadSessions();
    })()`);
    await sleep(800);
    expect('karty nástrojů', (await js(`document.querySelectorAll('.tool').length`)) >= 2);
    await js(`document.querySelector('#prompt').focus()`);
    await js(`handleEvent({ type: 'permission_request', requestId: 'r2', toolName: 'Write', displayName: 'Write', preview: { path: 'a.txt' }, alwaysRules: [], timeoutMs: 600000 }, window.__run, window.__st)`);
    await sleep(200);
    expect('nová žádost o svolení nebere fokus při psaní', (await focused()) === 'textarea#prompt', await focused());
    expect('čtečka hlásí žádost o svolení', /svolení/.test(await js(`document.querySelector('#announce').textContent`)));
    expect('nadpis karty plánu', /Plán ke schválení/.test(await js(`[...document.querySelectorAll('h3')].map((h) => h.textContent).join('|')`)));
    await axe('02-konverzace');
    await theme('light');
    await axe('03-konverzace-svetly');
    await theme('dark');
  });

  await scenario('Dialogy: fokus dovnitř, Esc zavře a vrátí fokus', async () => {
    for (const [name, open, sel] of [['04-nastaveni', 'openSettings()', '#settings'], ['05-paleta', 'openPalette()', '#palette'],
      ['06-statistiky', 'openStats()', '#statsdlg'], ['07-git', 'openGit()', '#gitdlg']]) {
      await js(`document.querySelector('#settings-open').focus()`);
      await js(open);
      await sleep(900);
      expect(`${name}: fokus je v dialogu`, await js(`document.querySelector('${sel}').contains(document.activeElement)`), await focused());
      await axe(name);
      await key('Escape');
      await sleep(250);
      expect(`${name}: Esc zavře`, !(await js(`document.querySelector('${sel}').open`)));
      expect(`${name}: fokus zpět na otevírací tlačítko`, (await focused()) === 'button#settings-open', await focused());
    }
  });

  await scenario('Paleta, Model a našeptávání příkazů z klávesnice', async () => {
    await key('k', 2); await sleep(300);
    expect('Ctrl+K otevře paletu', await js(`document.querySelector('#palette').open`));
    await key('ArrowDown'); await key('ArrowDown');
    expect('šipky vyberou položku', await js(`(() => { const a = document.querySelector('#palette-input').getAttribute('aria-activedescendant'); return !!a && !!document.getElementById(a); })()`));
    await key('Escape'); await sleep(150);
    await js(`document.querySelector('#runopts-summary').focus()`); await key('Enter'); await sleep(200);
    expect('Enter otevře Model', await js(`document.querySelector('#runopts').open`));
    await axe('08-model');
    await key('Escape'); await sleep(150);
    expect('Esc zavře Model a fokus zůstane na něm', !(await js(`document.querySelector('#runopts').open`)) && (await focused()) === 'summary#runopts-summary', await focused());
    await js(`localStorage.setItem('acd.cmds.' + S.account + '.' + S.project, JSON.stringify({ commands: ['review', 'compact', 'release-notes'], skills: ['plakat', 'prispevek'] })); clearChat(); const p = document.querySelector('#prompt'); p.value = ''; p.focus();`);
    await insertText('/re'); await sleep(150);
    expect('/re nabídne /review a /release-notes', /\/review.*\/release-notes/.test(await js(`[...document.querySelectorAll('#slash-list li')].map((l) => l.textContent).join(',')`)));
    await axe('09-slash');
    await key('ArrowDown'); await key('Enter');
    expect('Enter vloží příkaz a zavře nabídku', (await js(`document.querySelector('#prompt').value`)) === '/release-notes ' && (await js(`document.querySelector('#slash-list').hidden`)));
    await js(`document.querySelector('#prompt').value = ''`);
    await insertText('/pla'); await sleep(100); await key('Escape');
    expect('Esc zavře nabídku a text nechá', (await js(`document.querySelector('#slash-list').hidden`)) && (await js(`document.querySelector('#prompt').value`)) === '/pla');
    await js(`document.querySelector('#prompt').value = ''`);
  });

  await scenario('Soubory projektu: hledání, náhled, strom', async () => {
    await js(`window.apiJson = window.__origApi || window.apiJson; openFiles()`);
    await sleep(1500);
    expect('fokus v hledání', (await focused()) === 'input#files-filter', await focused());
    await insertText('kontakt'); await sleep(400);
    expect('najde kontakt.html', /1 soubor/.test(await js(`document.querySelector('#files-status').textContent`)), await js(`document.querySelector('#files-status').textContent`));
    await key('Enter'); await sleep(800);
    expect('náhled se zvýrazněním', await js(`/kontakt\\.html/.test(document.querySelector('#files-status').textContent) && !!document.querySelector('#files-view code.hljs')`));
    await axe('10-soubory');
    await js(`document.querySelector('#files-filter').value = '.env'; renderFiles();`);
    expect('.env se nenajde', /Nic nenalezeno/.test(await js(`document.querySelector('#files-list').textContent`)));
    await js(`document.querySelector('#files-filter').value = ''; setFilesView(true)`); await sleep(200);
    await js(`[...document.querySelectorAll('#files-list .files-dir')].find((b) => b.textContent.includes('src'))?.click()`); await sleep(200);
    expect('strom složek', /src\//.test(await js(`document.querySelector('#files-list').textContent`)));
    await axe('11-soubory-strom');
    await js(`setFilesView(false); document.querySelector('#filesdlg').close()`);
  });

  await scenario('Odpověď: MCP, kopírování, hledání Ctrl+F', async () => {
    await js(`(() => {
      clearChat();
      const run = { mode: 'auto', account: S.account, injectedBubbles: [], runId: 'y', pendingPermissions: 0 };
      const st = { msgBlocks: new Map(), finalized: new Set() };
      const h = (e) => handleEvent(e, run, st);
      append(userBubble('Oprav README a přidej Čtenářský piknik.', []));
      h({ type: 'init', sessionId: '11111111-1111-4111-8111-111111111111', model: 'claude-x', permissionMode: 'auto', version: '9',
        mcpServers: [{ name: 'github', status: 'connected', source: 'user' }, { name: 'claude.ai Gmail', status: 'needs-auth', source: 'claudeai' },
          { name: 'plugin:np:kindora', status: 'failed', source: 'plugin' }, { name: 'claude.ai Quizlet', status: 'pending', source: 'claudeai' }] });
      h({ type: 'text', messageId: 'm1', text: 'Upravil jsem **README** – čtenářský piknik je přidaný.' });
      h({ type: 'tool_start', id: 'x1', name: 'Bash' });
      h({ type: 'tool_use', id: 'x1', name: 'Bash', input: { command: 'grep -n piknik README.md' } });
      h({ type: 'tool_result', id: 'x1', isError: false, content: '12: Ctenarsky PIKNIK v parku' });
      h({ type: 'text', messageId: 'm2', text: 'Hotovo, piknik najdete na řádku 12.' });
    })()`);
    await sleep(300);
    expect('poznámka o MCP, který se nepřipojil', /kindora/.test(await js(`[...document.querySelectorAll('.msg--note')].map((n) => n.textContent).join('|')`)));
    expect('patička hlásí selhání MCP', /MCP: 1/.test(await js(`document.querySelector('#foot-model').textContent`)));
    await t.cdp('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
    await js(`document.querySelector('.msg--claude .msg-copy').click()`); await sleep(300);
    expect('Kopírovat dá do schránky Markdown', (await js(`navigator.clipboard.readText().catch((e) => 'ERR ' + e.message)`)) === 'Upravil jsem **README** – čtenářský piknik je přidaný.');
    await js(`document.querySelector('#prompt').focus()`);
    await key('f', 2); await sleep(200);
    expect('Ctrl+F dá fokus do hledání', (await focused()) === 'input#find-input', await focused());
    await insertText('ctenarsky piknik'); await sleep(400);
    expect('hledání bez diakritiky', (await js(`document.querySelector('#find-count').textContent`)) === '1 z 3', await js(`document.querySelector('#find-count').textContent`));
    await key('Enter'); await sleep(200);
    expect('Enter = další výskyt', (await js(`document.querySelector('#find-count').textContent`)) === '2 z 3');
    await axe('12-hledani');
    await key('Escape'); await sleep(150);
    expect('Esc zavře hledání, fokus do pole, bez zvýraznění', (await js(`document.querySelector('#find').hidden`)) && (await focused()) === 'textarea#prompt' && !(await js(`CSS.highlights.has('acd-find')`)));
  });

  await scenario('Přehled sezení', async () => {
    await js(`(() => {
      const orig = window.__origApi || window.apiJson;
      window.apiJson = async (p, o) => !p.includes('/overview') ? orig(p, o) : ({
        files: [{ path: 'README.md', outside: false, edits: 2, writes: 0, failed: 0, main: true, agent: false },
          { path: 'src/app.js', outside: false, edits: 1, writes: 1, failed: 1, main: true, agent: true },
          { path: 'C:/Users/x/.claude/plans/plan.md', outside: true, edits: 0, writes: 1, failed: 0, main: true, agent: false }],
        agents: [{ description: 'Průzkum kódu', type: 'Explore', status: 'done' }, { description: 'Testy na pozadí', type: 'general-purpose', status: 'background' }],
        todos: [{ content: 'Upravit README', status: 'completed' }, { content: 'Spustit testy', status: 'in_progress' }, { content: 'Napsat shrnutí', status: 'pending' }],
        todosAt: new Date().toISOString(), tools: [{ name: 'Edit', count: 3 }, { name: 'Bash', count: 2 }], mcp: [{ name: 'github', count: 4 }],
        userMessages: 3, replies: 5, started: new Date(Date.now() - 3600e3).toISOString(), updated: new Date().toISOString() });
    })()`);
    await js(`document.querySelector('#foot-overview').focus()`);
    await key('Enter'); await sleep(600);
    expect('sekce Přehledu', /Úkoly – 1 z 3 hotovo.*Upravené soubory \(3\).*Agenti \(2\)/.test(await js(`[...document.querySelectorAll('#overview-body h3')].map((h) => h.textContent).join(' | ')`)));
    await js(`document.querySelector('#overview-body .ov-more').open = true; document.querySelector('#overviewdlg').scrollTop = 9999`);
    await axe('13-prehled');
    await theme('light');
    await axe('13b-prehled-svetly');
    await theme('dark');
    await key('Escape'); await sleep(200);
    expect('Esc vrátí fokus na Přehled sezení', (await focused()) === 'button#foot-overview', await focused());
  });

  await scenario('Git: komentář k řádku diffu do zprávy', async () => {
    await js(`window.apiJson = window.__origApi || window.apiJson; openGit()`);
    await sleep(2000);
    if (!(await js(`!!document.querySelector('#git-diff .diff-line')`))) {
      await js(`[...document.querySelectorAll('#git-files button')].find((b) => /kontakt/.test(b.textContent))?.click()`);
      await sleep(1200);
    }
    expect('diff má řádky', (await js(`document.querySelectorAll('#git-diff .diff-line').length`)) > 0);
    await js(`document.querySelector('#git-diff .diff-line').focus()`);
    await key('ArrowDown');
    expect('šipky chodí po řádcích', /diff-line/.test(await js(`document.activeElement.className`)));
    await key('Enter'); await sleep(100);
    expect('Enter otevře formulář', (await focused()) === 'textarea');
    await insertText('Tady použij konstantu.');
    await key('Enter', 2); await sleep(150);
    expect('Ctrl+Enter přidá komentář', /^1 /.test(await js(`document.querySelector('#git-comments-count').textContent`)) && (await js(`!!document.querySelector('.diff-comment')`)));
    await axe('14-git-komentare');
    await js(`document.querySelector('#prompt').value = ''; document.querySelector('#git-comments-send').click()`); await sleep(150);
    expect('komentáře jsou ve zprávě a dialog se zavřel', /Tady použij konstantu/.test(await js(`document.querySelector('#prompt').value`)) && !(await js(`document.querySelector('#gitdlg').open`)) && (await js(`GC.items.length`)) === 0);
    await js(`document.querySelector('#prompt').value = ''`);
  });

  await scenario('Průběh, agent, práce na pozadí, svolení s diffem, otázka', async () => {
    await js(`(() => {
      document.querySelectorAll('dialog[open]').forEach((d) => d.close());
      S.queue.clear(); renderQueue();
      newSession();
      const run = { mode: 'auto', account: S.account, injectedBubbles: [], runId: 'z', pendingPermissions: 0, cwd: 'C:/p', replays: 0 };
      const st = { msgBlocks: new Map(), finalized: new Set() };
      window.__run3 = run; window.__st3 = st;
      S.run = run;
      run.bubble = append(userBubble('Udělej to ve třech krocích.'), true);
      const h = (e) => handleEvent(e, run, st);
      h({ type: 'user_replay', text: 'x', uuid: '11111111-1111-4111-8111-111111111111' });
      ['Vytvořit a.txt', 'Ověřit existenci', 'Přidat řádek', 'Spočítat řádky', 'Přejmenovat'].forEach((subject, i) => {
        h({ type: 'tool_start', id: 'tc' + i, name: 'TaskCreate' });
        h({ type: 'tool_use', id: 'tc' + i, name: 'TaskCreate', input: { subject } });
        h({ type: 'tool_result', id: 'tc' + i, content: 'Task #' + (i + 1) + ' created successfully: ' + subject });
      });
      for (const [id, s] of [['1', 'in_progress'], ['1', 'completed'], ['2', 'in_progress'], ['2', 'completed'], ['3', 'in_progress']])
        h({ type: 'tool_use', id: 'tu' + id + s, name: 'TaskUpdate', input: { taskId: id, status: s } });
      h({ type: 'tool_start', id: 'ag1', name: 'Agent' });
      h({ type: 'tool_use', id: 'ag1', name: 'Agent', input: { description: 'Spočítat soubory', subagent_type: 'Explore', prompt: 'Zjisti počet souborů.' } });
      h({ type: 'task', phase: 'started', taskId: 'ta1', toolUseId: 'ag1', description: 'Spočítat soubory', taskType: 'local_agent', subagentType: 'Explore' });
      h({ type: 'tool_start', id: 'sub1', name: 'Bash', parent: 'ag1' });
      h({ type: 'tool_use', id: 'sub1', name: 'Bash', parent: 'ag1', input: { command: 'find . -type f | wc -l' } });
      h({ type: 'tool_result', id: 'sub1', parent: 'ag1', content: '2' });
      h({ type: 'text', messageId: 'am1', parent: 'ag1', text: 'Ve složce jsou **2** soubory.' });
      h({ type: 'task', phase: 'progress', taskId: 'ta1', toolUseId: 'ag1', tokens: 33627, toolUses: 1, ms: 4296, lastTool: 'Bash' });
      h({ type: 'tool_start', id: 'bg1', name: 'Bash' });
      h({ type: 'tool_use', id: 'bg1', name: 'Bash', input: { command: 'npm run dev', run_in_background: true } });
      h({ type: 'task', phase: 'started', taskId: 'b705sv7oz', toolUseId: 'bg1', description: 'npm run dev', taskType: 'local_bash', background: true });
      h({ type: 'permission_request', requestId: 'pe1', toolName: 'Edit', displayName: 'Edit', preview: { path: 'C:/p/a.txt' }, alwaysRules: [], timeoutMs: 600000,
        edit: { file: 'C:/p/a.txt', edits: [{ old: 'ahoj', new: 'ahoj\\nsvět' }] } });
      h({ type: 'permission_request', requestId: 'q1', toolName: 'AskUserQuestion', displayName: 'AskUserQuestion', preview: {}, alwaysRules: [], timeoutMs: 600000,
        questions: [{ question: 'Jakou barvu chcete?', header: 'Barva', multiSelect: false, options: [{ label: 'Červenou', description: 'Teplá' }, { label: 'Modrou', description: 'Studená' }] }] });
      renderProgress();
    })()`);
    await sleep(300);
    expect('průběh 40 %', (await js(`document.querySelector('#progress-pct').textContent`)) === '40 %', await js(`document.querySelector('#progress-pct').textContent`));
    expect('úloha na pozadí v seznamu', /npm run dev/.test(await js(`document.querySelector('#bg-list').textContent`)));
    expect('agent ukazuje svůj postup', await js(`(() => { const a = document.querySelector('.tool.agent'); a.open = true; return /find \\./.test(a.textContent) && /2 soubory/.test(a.textContent); })()`));
    expect('otázka s volbami a diff ve svolení', await js(`document.querySelectorAll('.question input[type=radio]').length === 2 && !!document.querySelector('.perm .diff .add')`));
    await axe('15-prubeh-agenti');
    await theme('light');
    await axe('15b-prubeh-svetly');
    await theme('dark');
    await js(`(() => { const h = (e) => handleEvent(e, window.__run3, window.__st3);
      for (const id of ['3', '4', '5']) { h({ type: 'tool_use', id: 'x' + id, name: 'TaskUpdate', input: { taskId: id, status: 'in_progress' } }); h({ type: 'tool_use', id: 'y' + id, name: 'TaskUpdate', input: { taskId: id, status: 'completed' } }); }
      h({ type: 'task', phase: 'notification', taskId: 'ta1', toolUseId: 'ag1', status: 'completed' });
      S.run = null; renderProgress(); })()`);
    expect('po dokončení 100 %', (await js(`document.querySelector('#progress-pct').textContent`)) === '100 %');
  });

  await scenario('Kontext, otázka bokem, kopie sezení', async () => {
    await js(`(() => { S.sessionId = '11111111-1111-4111-8111-111111111111'; CTX.data = { percentage: 42.4, totalTokens: 84800, maxTokens: 200000, autoCompactThreshold: 160000, autoCompact: true, model: 'claude-sonnet-5-5',
      categories: [{ name: 'System prompt', tokens: 2557 }, { name: 'Skills', tokens: 9943 }, { name: 'System tools (deferred)', tokens: 21361, deferred: true }, { name: 'Messages', tokens: 50000 }] };
      renderContext(); document.querySelector('#contextdlg').showModal(); })()`);
    await sleep(200);
    expect('kontext 42 %', /42 %/.test(await js(`document.querySelector('#context-body').textContent`)));
    await axe('16-kontext');
    await key('Escape');
    await js(`openSide()`); await sleep(200);
    expect('otázka bokem: fokus do pole', (await focused()) === 'textarea#side-input', await focused());
    await axe('17-bokem');
    await key('Escape');
    await js(`forkSession(S.sessionId)`); await sleep(200);
    expect('kopie sezení: poznámka', !(await js(`document.querySelector('#fork-note').hidden`)));
    await js(`document.querySelector('#fork-cancel').click()`);
  });

  await scenario('Koncept, @ soubory, automatické pokračování po limitu', async () => {
    await js(`(() => { localStorage.removeItem('acd.drafts'); S.sessionId = '11111111-1111-4111-8111-111111111111'; const p = document.querySelector('#prompt'); p.value = ''; p.focus(); })()`);
    await insertText('Rozepsaná zpráva pro sezení 1'); await sleep(600);
    await js(`newSession()`);
    expect('nové sezení má prázdné pole', (await js(`document.querySelector('#prompt').value`)) === '');
    await js(`(() => { S.sessionId = '11111111-1111-4111-8111-111111111111'; restoreDraft(); })()`);
    expect('koncept se vrátí', (await js(`document.querySelector('#prompt').value`)) === 'Rozepsaná zpráva pro sezení 1');
    await js(`(() => { const p = document.querySelector('#prompt'); p.value = ''; p.focus(); })()`);
    await insertText('Podívej se na @kontak'); await sleep(1500);
    expect('@ nabídne soubor', /kontakt\.html/.test(await js(`[...document.querySelectorAll('#slash-list li')].map((l) => l.getAttribute('aria-label')).join(',')`)));
    await axe('18-zavinac');
    await key('Enter');
    expect('Enter vloží cestu', (await js(`document.querySelector('#prompt').value`)) === 'Podívej se na @src/pages/kontakt.html ');
    await js(`(() => { document.querySelector('#prompt').value = ''; AC.attempts = {};
      scheduleContinue({ account: S.account, sessionId: S.sessionId, mode: 'auto', model: '', effort: '', limitResetsAt: Math.floor(Date.now() / 1000) + 7200 }); })()`);
    expect('banner automatického pokračování', /Automaticky pokračuji/.test(await js(`document.querySelector('#banner').textContent`)));
    await axe('19-limit');
    await js(`[...document.querySelectorAll('#banner button')].find((b) => b.textContent.includes('Nepokračovat'))?.click()`);
    expect('Nepokračovat zruší časovač', await js(`AC.timer === null`));
    await js(`(() => { window.__started = null; const orig = window.startRun;
      window.startRun = (p, m, f, o, x) => { window.__started = { p, m, auto: !!(x && x.auto) }; };
      scheduleContinue({ account: S.account, sessionId: S.sessionId, mode: 'plan', model: '', effort: '', limitResetsAt: Math.floor(Date.now() / 1000) - 120 });
      AC.at = Date.now() - 1; tickContinue(); window.startRun = orig; })()`);
    const started = await js(`window.__started`);
    expect('po obnově limitu se pokračuje v režimu Plán', started && started.m === 'plan' && started.auto === true, started);
    await js(`hideBanner()`);
  });

  await scenario('Nastavení: účty, práce, vzhled', async () => {
    await js(`openSettings()`); await sleep(1200);
    expect('volby práce', await js(`!!document.getElementById('set-autocontinue') && !!document.getElementById('set-drafts')`));
    expect('oba účty', (await js(`document.querySelectorAll('#set-accounts > li').length`)) === 2);
    await axe('20-nastaveni');
    await js(`document.querySelector('#set-accounts-title').scrollIntoView()`);
    await axe('20b-nastaveni-ucty');
    await key('Escape');
  });

  await scenario('Statistiky v čase', async () => {
    await js(`(() => {
      document.querySelectorAll('dialog[open]').forEach((d) => d.close());
      const orig = window.__origApi || window.apiJson;
      const now = Date.now(), DAY = 86400000, runs = [], limits = [];
      let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const models = ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-haiku-5-5'];
      for (let d = 29; d >= 0; d--) {
        const n = Math.floor(rnd() * 6);
        for (let i = 0; i < n; i++) {
          const m = models[Math.floor(rnd() * 3)];
          runs.push({ kind: 'run', t: now - d * DAY - rnd() * 3e7, account: rnd() < 0.7 ? 'work' : 'client', project: 'website', model: m, effort: '',
            input: 50, output: Math.round(rnd() * 4000), cacheRead: Math.round(rnd() * 200000), cacheWrite: 3000, cost: rnd() * (m.includes('opus') ? 2 : 0.4), ms: rnd() * 300000, turns: 3, error: rnd() < 0.05 ? 1 : 0 });
        }
        for (let h = 0; h < 24; h += 6) limits.push({ kind: 'limit', t: now - d * DAY + h * 3600000 - DAY / 2, account: S.account, window: 'five_hour', utilization: rnd() });
        limits.push({ kind: 'limit', t: now - d * DAY - DAY / 2, account: S.account, window: 'seven_day', utilization: (30 - d) / 40 });
      }
      window.apiJson = async (p, o) => p.startsWith('/api/stats/history') ? { days: 30, from: now - 30 * DAY, runs, limits } : orig(p, o);
      openStats(); selectStatsTab(true);
    })()`);
    await sleep(800);
    expect('dlaždice a grafy', (await js(`document.querySelectorAll('.tile').length`)) === 5 && (await js(`document.querySelectorAll('#hist-body .chart-title').length`)) >= 2);
    await js(`document.querySelector('#statsdlg').scrollTop = 0`);
    await axe('21-historie');
    await js(`document.querySelectorAll('#hist-body .chart-hit')[25].dispatchEvent(new MouseEvent('mouseenter'))`);
    expect('bublina nad sloupcem', !!(await js(`document.querySelector('#hist-body .chart-tip:not([hidden])')?.textContent`)));
    await js(`document.querySelector('#hist-group').value = 'model'; renderHistory();`);
    expect('podle modelů: legenda', /sonnet|opus|haiku/.test(await js(`document.querySelector('#hist-body').textContent`)));
    await theme('light');
    await axe('21b-historie-svetly');
    await theme('dark');
    await js(`document.querySelector('#stats-tab-hist').focus()`);
    await key('ArrowLeft');
    expect('šipka přepne záložku', (await focused()) === 'button#stats-tab-now' && (await js(`document.querySelector('#stats-hist').hidden`)));
    await key('Escape');
    await js(`window.apiJson = window.__origApi || window.apiJson`);
  });

  await scenario('Na konec a rostoucí pole pro psaní', async () => {
    await js(`(() => { clearChat(); for (let i = 0; i < 40; i++) append(el('div', 'msg msg--note', 'řádek ' + i)); chat().scrollTop = 0; chat().dispatchEvent(new Event('scroll')); append(el('div', 'msg msg--note', 'nový')); })()`);
    await sleep(200);
    expect('tlačítko Na konec, když nejste dole', !(await js(`document.querySelector('#to-bottom').hidden`)) && (await js(`chat().scrollTop`)) === 0);
    await axe('22-na-konec');
    await js(`(() => { const p = document.querySelector('#prompt'); p.value = Array.from({ length: 12 }, (_, i) => (i + 1) + '. řádek').join(String.fromCharCode(10)); p.focus(); autoGrow(); })()`);
    expect('pole roste s textem', (await js(`document.querySelector('#prompt').offsetHeight`)) > 150);
    await js(`(() => { const p = document.querySelector('#prompt'); p.value = ''; autoGrow(); clearChat(); })()`);
  });

  await scenario('Stream dlouhé odpovědi (PERF-001)', async () => {
    const r = await js(`(async () => {
      const parts = [];
      for (let i = 1; parts.join('').length < 20000; i++) {
        parts.push('## Část ' + i + '\\n\\nOdstavec ' + i + ' s **tučným** textem a \`kódem\`. Čteme spolu.\\n\\n');
        parts.push('- bod ' + i + '\\n- druhý\\n  - vnořený\\n\\n1. jedna\\n\\n2. dva\\n\\n    pokračování\\n\\n');
        parts.push('\`\`\`js\\nfunction f' + i + '() {\\n\\n  return ' + i + ';\\n}\\n\`\`\`\\n\\n| A | B |\\n|---|---|\\n| ' + i + ' | x |\\n\\n> citace\\n\\n');
      }
      const md = parts.join(''), sleep = (ms) => new Promise((s) => setTimeout(s, ms));
      const run = { mode: 'auto', account: S.account, injectedBubbles: [], runId: 's', pendingPermissions: 0 };
      const st = { msgBlocks: new Map(), finalized: new Set() };
      const full = (x) => { const d = document.createElement('div'); renderMd(d, Review.progressMarks(x, true).clean, false); return d.innerHTML; };
      const block = () => [...st.msgBlocks.values()][0];
      let checks = 0, mismatch = 0, sel = null;
      for (let i = 0; i < md.length; i += 40) {
        handleEvent({ type: 'text_delta', messageId: 'p1', index: 0, text: md.slice(i, i + 40) }, run, st);
        await sleep(2);
        if (i === 40 * 150) {
          const r = document.createRange(); r.selectNodeContents(block().body.querySelector('p'));
          const s = getSelection(); s.removeAllRanges(); s.addRange(r); sel = { text: s.toString(), len: block().body.innerHTML.length };
        }
        if (i % (40 * 100) === 0 && i > 0) { await sleep(300); const b = block(); if (!b.pending) { checks++; if (b.body.innerHTML !== full(b.raw)) mismatch++; } }
      }
      const s = getSelection();
      const kept = !!sel && s.toString() === sel.text && block().body.innerHTML.length > sel.len;
      s.removeAllRanges();
      for (const b of st.msgBlocks.values()) flushRender(b);
      const endOk = block().body.innerHTML === full(block().raw);
      handleEvent({ type: 'text', messageId: 'p1', text: md }, run, st);
      const d = document.createElement('div'); renderMd(d, md, true);
      return { checks, mismatch, kept, endOk, finalOk: block().body.innerHTML === d.innerHTML };
    })()`);
    expect('během streamu stejné jako celé vykreslení', r.checks > 0 && r.mismatch === 0, r);
    expect('výběr v hotové části přežije a text dál přibývá', r.kept, r);
    expect('konec streamu i konečná podoba sedí', r.endOk && r.finalOk, r);
    await js(`clearChat()`);
  });

  await scenario('Šířky okna 390–1382 px, tmavé i světlé téma', async () => {
    await js(`(() => { const run = { mode: 'auto', account: S.account, injectedBubbles: [], runId: 'v', pendingPermissions: 0 };
      const st = { msgBlocks: new Map(), finalized: new Set() };
      append(userBubble('Přidej na stránku Kontakt formulář s validací.', []));
      handleEvent({ type: 'text', messageId: 'v1', text: 'Podívám se, jak je stránka postavená, a formulář přidám.\\n\\n\`\`\`html\\n<form class="contact" novalidate></form>\\n\`\`\`' }, run, st);
      S.queue.add({ prompt: 'Pak přidej odeslání na /api/contact.', mode: 'auto', account: S.account, project: S.project, sessionId: null, run: null, attachments: [], opts: {} });
      renderQueue(); })()`);
    for (const [w, h] of [[1382, 804], [1024, 768], [768, 1024], [390, 844]]) {
      for (const th of ['dark', 'light']) {
        await t.viewport(w, h);
        await theme(th);
        const m = await js(`(() => { const r = (s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top, b: b.bottom, w: b.width }; };
          return { sw: document.documentElement.scrollWidth, iw: innerWidth, ih: innerHeight, prompt: r('#prompt'), send: r('#send'), brand: r('.brand-name') }; })()`);
        // Pod 40rem šířky nebo 36rem výšky se podle RESP-001 posouvá celá stránka: pole a Odeslat stačí, když jsou
        // celé v šířce okna. Na větším okně musí být vidět bez posouvání.
        const scrollsPage = w < 640 || h < 576;
        const inside = (x) => x && x.w > 0 && x.l >= 0 && x.r <= m.iw + 1 && (scrollsPage || x.b <= m.ih + 1);
        expect(`${w}px ${th}: bez vodorovného posuvníku`, m.sw <= m.iw, m);
        expect(`${w}px ${th}: pole a Odeslat ${scrollsPage ? 'jsou v šířce okna' : 'jsou vidět'}`, inside(m.prompt) && inside(m.send), m);
        if (th === 'dark' && (w === 390 || w === 768)) await axe(`23-sirka-${w}`);
        else await shot(`23-sirka-${w}-${th}`);
      }
    }
    await t.viewport(1400, 900);
    await theme('dark');
    await js(`S.queue.clear(); renderQueue(); clearChat()`);
  });
} finally {
  await t.close();
}

const failed = results.filter(([, n]) => n).length;
console.log(`\n${results.length} scénářů, ${axeCount} kontrol axe-core, ${failed ? `${failures.length} chyb` : 'bez chyb'}.`);
if (failures.length) {
  console.log('\nChyby:');
  for (const f of failures) console.log(`- ${f}`);
}
if (shotsDir) console.log(`Snímky: ${shotsDir}`);
process.exit(failures.length ? 1 : 0);
