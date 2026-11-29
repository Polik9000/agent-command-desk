// Integrační test strážce: spustí server (bez okna, testovací token a config, bez skutečného claude) a zkouší 401/403/200.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, rmSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { checkRequest, createSecret } from '../src/server/lib/guard.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stateDir = path.join(root, '.test-state', 'security');
const TOKEN = 'test-token-0123456789abcdefghijklmnopqrstuvwxyz';
let proc, port;

before(async () => {
  rmSync(stateDir, { recursive: true, force: true });
  mkdirSync(stateDir, { recursive: true });
  const configFile = path.join(stateDir, 'config.json');
  writeFileSync(configFile, JSON.stringify({
    app: { id: 'acd-test', name: 'ACD test' },
    claudeExe: process.execPath, // existující spustitelný soubor; účty neexistují, takže se nikdy nespustí
    stateDir,
    accounts: [{ id: 'a', label: 'A', configDir: path.join(stateDir, 'neexistuje'), expectedEmail: 'a@example.com' }],
    projects: [{ id: 'p', label: 'P', path: root }, { id: 'p2', label: 'P2', path: root }],
  }));
  proc = spawn(process.execPath, [path.join(root, 'src', 'server', 'server.mjs')], {
    env: { ...process.env, ACD_CONFIG: configFile, ACD_TOKEN: TOKEN, ACD_PORT: '0', ACD_OPEN_BROWSER: '0' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  port = await new Promise((resolve, reject) => {
    let out = '', err = '';
    proc.stdout.on('data', (d) => { out += d; const m = /naslouchá na http:\/\/127\.0\.0\.1:(\d+)/.exec(out); if (m) resolve(Number(m[1])); });
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('exit', (c) => reject(new Error(`server skončil ${c}: ${err}`)));
    setTimeout(() => reject(new Error('timeout')), 15000);
  });
});
after(() => proc?.kill());

/** Surový požadavek (fetch neumí přepsat Host). */
function req(method, p, headers = {}, payload) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { Host: `127.0.0.1:${port}`, ...headers } },
      (res) => { let body = ''; res.on('data', (c) => { body += c; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body })); });
    r.on('error', (e) => (e.code === 'ECONNRESET' || e.code === 'EPIPE' ? resolve({ status: 0, body: '' }) : reject(e)));
    r.end(payload);
  });
}

test('bez tokenu → 401', async () => assert.equal((await req('GET', '/api/ping')).status, 401));
test('špatný token → 401', async () => assert.equal((await req('GET', '/api/ping', { 'X-ACD-Token': 'x'.repeat(46) })).status, 401));
test('s tokenem → 200', async () => assert.equal((await req('GET', '/api/ping', { 'X-ACD-Token': TOKEN })).status, 200));
test('cizí Origin → 403', async () => assert.equal((await req('GET', '/api/ping', { 'X-ACD-Token': TOKEN, Origin: 'http://evil.example' })).status, 403));
test('cizí Host → 403', async () => assert.equal((await req('GET', '/api/ping', { 'X-ACD-Token': TOKEN, Host: 'evil.example' })).status, 403));
test('POST bez Origin → 403', async () => assert.equal((await req('POST', '/api/runs', { 'X-ACD-Token': TOKEN })).status, 403));
test('Sec-Fetch-Site cross-site → 403', async () => assert.equal((await req('GET', '/api/ping', { 'X-ACD-Token': TOKEN, 'Sec-Fetch-Site': 'cross-site' })).status, 403));
test('statika s CSP, mimo wwwroot nic', async () => {
  const r = await req('GET', '/');
  assert.equal(r.status, 200);
  assert.match(r.headers['content-security-policy'], /default-src 'self'/);
  assert.equal((await req('GET', '/..%2fconfig.example.json')).status, 404);
  assert.equal((await req('GET', '/%2e%2e/server.mjs')).status, 404);
  assert.equal((await req('GET', '/local/config.json')).status, 404);
  assert.equal((await req('GET', '/..%2f..%2f..%2flocal%2fconfig.json')).status, 404);
});
test('volitelné téma: bez local/theme.css prázdné CSS, ikona vždy', async () => {
  const t = await req('GET', '/theme.local.css');
  assert.equal(t.status, 200);
  assert.match(t.headers['content-type'], /text\/css/);
  assert.equal((await req('GET', '/theme.css')).status, 200);
  assert.equal((await req('GET', '/favicon.svg')).status, 200);
});
test('/api/state vrací název aplikace, ne cesty', async () => {
  const r = await req('GET', '/api/state', { 'X-ACD-Token': TOKEN });
  assert.equal(r.status, 200);
  const st = JSON.parse(r.body);
  assert.equal(st.app.name, 'ACD test');
  assert.equal(st.projects[0].path, undefined);
  assert.equal(st.projects[0].pathFull, undefined);
});

test('checkRequest bez serveru', () => {
  const s = createSecret(); s.port = 1234;
  const mk = (h, method = 'GET', url = '/api/x') => ({ method, url, headers: { host: '127.0.0.1:1234', ...h } });
  assert.deepEqual(checkRequest(mk({}), s), { status: 401, reason: 'token' });
  assert.equal(checkRequest(mk({ 'x-acd-token': s.token }), s), null);
  assert.equal(checkRequest(mk({ 'x-acd-token': s.token, origin: 'http://localhost:1234' }, 'POST'), s), null);
  assert.equal(checkRequest(mk({ host: 'localhost:9999' }), s).status, 403);
});

/* ---------- Přílohy ---------- */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const origin = () => ({ 'X-ACD-Token': TOKEN, Origin: `http://127.0.0.1:${port}` });
const upload = (name, data, { account = 'a', project = 'p', headers = origin() } = {}) =>
  req('POST', `/api/attachments?account=${account}&project=${project}&name=${encodeURIComponent(name)}`,
    { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': data.length }, data);

test('příloha: PNG se uloží do složky stavu, název bez cesty', async () => {
  const r = await upload('../../../zlý soubor.png', PNG);
  assert.equal(r.status, 200, r.body);
  const a = JSON.parse(r.body);
  assert.match(a.id, /^[0-9a-f]{32}$/);
  assert.equal(a.name, 'zlý soubor.png');
  assert.equal(a.type, 'image/png');
  assert.ok(existsSync(path.join(stateDir, 'attachments', 'a', 'p', a.id, 'zlý soubor.png')));
});
test('příloha: bez tokenu 401, bez Origin 403', async () => {
  assert.equal((await upload('x.png', PNG, { headers: { Origin: `http://127.0.0.1:${port}` } })).status, 401);
  assert.equal((await upload('x.png', PNG, { headers: { 'X-ACD-Token': TOKEN } })).status, 403);
});
test('příloha: nepovolený typ, podvržený obsah, binární text → 415', async () => {
  assert.equal((await upload('virus.exe', PNG)).status, 415);
  assert.equal((await upload('obrazek.png', Buffer.from('není to png'))).status, 415);
  assert.equal((await upload('poznamky.txt', Buffer.from([0x61, 0x00, 0x62]))).status, 415);
  assert.equal((await upload('bez-pripony', PNG)).status, 415);
});
test('příloha: příliš velká → 413, prázdná → 400, neznámý účet → 400', async () => {
  const big = await upload('velky.txt', Buffer.alloc(2 * 1024 * 1024 + 1, 0x61));
  assert.ok(big.status === 413 || big.status === 0, `status ${big.status}`);
  assert.equal((await upload('prazdny.txt', Buffer.alloc(0))).status, 400);
  assert.equal((await upload('x.png', PNG, { account: 'osobni' })).status, 400);
});
test('příloha: smazání jen ve svém účtu a projektu', async () => {
  const a = JSON.parse((await upload('smaz.png', PNG)).body);
  assert.equal(JSON.parse((await req('DELETE', `/api/attachments/${a.id}?account=a&project=p2`, origin())).body).removed, false);
  assert.equal(JSON.parse((await req('DELETE', `/api/attachments/${a.id}?account=a&project=p`, origin())).body).removed, true);
  assert.equal((await req('DELETE', `/api/attachments/${a.id}?account=a&project=p`, { 'X-ACD-Token': TOKEN })).status, 403);
});
test('běh: neexistující příloha nebo příloha z jiného projektu → 400 (claude se nespustí)', async () => {
  const a = JSON.parse((await upload('jinde.png', PNG, { project: 'p2' })).body);
  const run = (attachments) => {
    const body = Buffer.from(JSON.stringify({ account: 'a', project: 'p', mode: 'auto', prompt: 'ahoj', attachments }));
    return req('POST', '/api/runs', { ...origin(), 'Content-Type': 'application/json', 'Content-Length': body.length }, body);
  };
  const r1 = await run(['0'.repeat(32)]);
  assert.equal(r1.status, 400);
  assert.match(JSON.parse(r1.body).error, /Příloha/);
  assert.equal((await run([a.id])).status, 400);
  assert.equal((await run(['../../x'])).status, 400);
  assert.equal((await run(Array(11).fill(a.id))).status, 400);
});

test('běh: volby kopie, otázky bokem a Chrome', async () => {
  const run = (extra) => {
    const body = Buffer.from(JSON.stringify({ account: 'a', project: 'p', mode: 'auto', prompt: 'ahoj', ...extra }));
    return req('POST', '/api/runs', { ...origin(), 'Content-Type': 'application/json', 'Content-Length': body.length }, body);
  };
  assert.equal((await run({ fork: 'ano' })).status, 400);
  assert.match(JSON.parse((await run({ fork: true })).body).error, /Kopie/);
  assert.match(JSON.parse((await run({ side: true, resume: '11111111-1111-4111-8111-111111111111' })).body).error, /Plán/);
  assert.match(JSON.parse((await run({ chrome: true })).body).error, /Chrome/); // test běží bez interactivePermissions
});

test('za běhu a řízení sezení: token, Origin, neznámý běh', async () => {
  const body = Buffer.from(JSON.stringify({ mode: 'plan' }));
  const h = { 'Content-Type': 'application/json', 'Content-Length': body.length };
  for (const what of ['mode', 'model', 'task-stop']) {
    assert.equal((await req('POST', `/api/runs/abc123/${what}`, { 'X-ACD-Token': TOKEN, ...h }, body)).status, 403);
    assert.equal((await req('POST', `/api/runs/abc123/${what}`, { ...origin(), ...h }, body)).status, 404);
  }
  const id = '11111111-1111-4111-8111-111111111111';
  assert.equal((await req('GET', `/api/sessions/${id}/context?account=a&project=p`)).status, 401);
  assert.equal((await req('GET', `/api/sessions/${id}/context?account=a&project=p`, { 'X-ACD-Token': TOKEN })).status, 409);
  assert.equal((await req('POST', `/api/sessions/${id}/rewind?account=a&project=p`, { 'X-ACD-Token': TOKEN, ...h }, body)).status, 403);
  assert.equal((await req('GET', '/api/sessions/active?account=a&project=p', { 'X-ACD-Token': TOKEN })).status, 409);
});

test('zpráva do běhu: bez Origin 403, neexistující běh 404', async () => {
  const body = Buffer.from(JSON.stringify({ prompt: 'ahoj' }));
  const h = { 'Content-Type': 'application/json', 'Content-Length': body.length };
  assert.equal((await req('POST', '/api/runs/abc123/message', { 'X-ACD-Token': TOKEN, ...h }, body)).status, 403);
  assert.equal((await req('POST', '/api/runs/abc123/message', { ...origin(), ...h }, body)).status, 404);
  assert.equal((await req('POST', '/api/runs/zzz/message', { ...origin(), ...h }, body)).status, 404);
});

test('běh: model mimo allowlist a neplatný effort → 400 (claude se nespustí)', async () => {
  const run = (extra) => {
    const body = Buffer.from(JSON.stringify({ account: 'a', project: 'p', mode: 'auto', prompt: 'ahoj', ...extra }));
    return req('POST', '/api/runs', { ...origin(), 'Content-Type': 'application/json', 'Content-Length': body.length }, body);
  };
  assert.match(JSON.parse((await run({ model: 'gpt-5' })).body).error, /model/i);
  assert.equal((await run({ model: '--dangerously-skip-permissions' })).status, 400);
  assert.equal((await run({ model: 42 })).status, 400);
  assert.match(JSON.parse((await run({ effort: 'ultra' })).body).error, /effort/i);
  // režim Ručně (default) jen s interactivePermissions; ostatní režimy nikdy
  for (const mode of ['default', 'bypassPermissions', 'dontAsk', 'manual'])
    assert.match(JSON.parse((await run({ mode })).body).error, /Režim musí být auto, plan nebo acceptEdits/);
  assert.equal((await run({ mode: 'acceptEdits' })).status, 409); // povoleno → až neověřený účet
  // povolené hodnoty projdou validací (pak skončí na neověřeném účtu → 409)
  assert.equal((await run({ model: 'opus', effort: 'high' })).status, 409);
});
test('/api/state: seznam modelů a effortů', async () => {
  const st = JSON.parse((await req('GET', '/api/state', { 'X-ACD-Token': TOKEN })).body);
  assert.ok(st.models.some((m) => m.id === '' ) && st.models.some((m) => m.id === 'opus'));
  assert.deepEqual(st.efforts, ['', 'low', 'medium', 'high', 'xhigh', 'max']);
  assert.deepEqual(st.modes, ['auto', 'plan', 'acceptEdits']);
  assert.equal(st.orchestration.defaultMode, 'off');
  assert.deepEqual(st.orchestration.workers.map((w) => w.name), ['acd-explore', 'acd-plan', 'acd-implementer', 'acd-reviewer']);
  assert.equal(JSON.stringify(st.orchestration).includes('prompt'), false, 'prompty pracovníků do UI nejdou');
});
test('běh: neplatný režim orchestrace → 400; výchozí orchestrace jen s tokenem a Origin', async () => {
  const body = Buffer.from(JSON.stringify({ account: 'a', project: 'p', mode: 'auto', prompt: 'ahoj', orchestration: 'vzdy' }));
  const r = await req('POST', '/api/runs', { ...origin(), 'Content-Type': 'application/json', 'Content-Length': body.length }, body);
  assert.equal(r.status, 400);
  assert.match(JSON.parse(r.body).error, /orchestrace/);
  const ok = Buffer.from(JSON.stringify({ account: 'a', project: 'p', mode: 'auto', prompt: 'ahoj', orchestration: 'auto' }));
  assert.equal((await req('POST', '/api/runs', { ...origin(), 'Content-Type': 'application/json', 'Content-Length': ok.length }, ok)).status, 409, 'povoleno → až neověřený účet');
  const b2 = Buffer.from(JSON.stringify({ defaultMode: 'auto' }));
  const h = { 'Content-Type': 'application/json', 'Content-Length': b2.length };
  assert.equal((await req('PUT', '/api/settings/orchestration', { 'X-ACD-Token': TOKEN, ...h }, b2)).status, 403);
  const bad = Buffer.from(JSON.stringify({ defaultMode: 'x' }));
  assert.equal((await req('PUT', '/api/settings/orchestration', { ...origin(), 'Content-Type': 'application/json', 'Content-Length': bad.length }, bad)).status, 400);
});

test('Nastavení: jen s tokenem a Origin, neplatná cesta 400, přidání/přejmenování/odebrání projektu', async () => {
  const send = (method, p, obj, headers = origin()) => {
    const body = obj === undefined ? undefined : Buffer.from(JSON.stringify(obj));
    const h = body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {};
    return req(method, p, { ...headers, ...h }, body);
  };
  const extra = path.join(root, '.test-state', 'security-proj');
  mkdirSync(extra, { recursive: true });
  assert.equal((await req('GET', '/api/settings')).status, 401);
  assert.equal((await send('POST', '/api/settings/projects', { label: 'X', path: extra }, { 'X-ACD-Token': TOKEN })).status, 403);
  assert.equal((await send('DELETE', '/api/settings/projects/p2', undefined, { 'X-ACD-Token': TOKEN })).status, 403);
  assert.equal((await send('POST', '/api/settings/projects', { label: 'X', path: stateDir })).status, 400);
  assert.equal((await send('POST', '/api/settings/projects', { label: 'X', path: 'relativni' })).status, 400);
  // účty: jen s tokenem a Origin, neplatný vstup 400, poslední účet odebrat nejde
  assert.equal((await send('POST', '/api/settings/accounts', { label: 'X' }, { 'X-ACD-Token': TOKEN })).status, 403);
  assert.equal((await send('POST', '/api/settings/accounts', { label: 'X', expectedEmail: 'x', configDir: '~/.claude-x' })).status, 400);
  assert.equal((await send('DELETE', '/api/settings/accounts/a')).status, 400);
  assert.equal((await send('PUT', '/api/settings/default-project/nic')).status, 404);
  assert.equal((await req('GET', '/api/commands?account=a&project=p', { 'X-ACD-Token': TOKEN })).status, 409);

  const added = await send('POST', '/api/settings/projects', { label: 'Navíc', path: extra });
  assert.equal(added.status, 200);
  const view = JSON.parse(added.body);
  assert.equal(view.changed, 'navic');
  assert.ok(view.projects.some((x) => x.id === 'navic' && x.path === extra));
  let st = JSON.parse((await req('GET', '/api/state', { 'X-ACD-Token': TOKEN })).body);
  assert.ok(st.projects.some((x) => x.id === 'navic'));
  assert.equal((await send('PATCH', '/api/settings/projects/navic', { label: 'Navíc 2' })).status, 200);
  assert.equal((await send('DELETE', '/api/settings/projects/navic')).status, 200);
  st = JSON.parse((await req('GET', '/api/state', { 'X-ACD-Token': TOKEN })).body);
  assert.ok(!st.projects.some((x) => x.id === 'navic'));
  assert.ok(existsSync(path.join(stateDir, 'config.json.bak')));
  rmSync(extra, { recursive: true, force: true });
});

test('Git přehled: jen s tokenem, neznámý projekt 404, cesta mimo výpis status 404/400', async () => {
  assert.equal((await req('GET', '/api/projects/p/git/files')).status, 401);
  assert.equal((await req('GET', '/api/projects/nic/git/files', { 'X-ACD-Token': TOKEN })).status, 404);
  const files = await req('GET', '/api/projects/p/git/files', { 'X-ACD-Token': TOKEN });
  assert.equal(files.status, 200);
  assert.equal(typeof JSON.parse(files.body).repo, 'boolean');
  const diff = (q) => req('GET', `/api/projects/p/git/diff?${q}`, { 'X-ACD-Token': TOKEN });
  assert.ok([404, 409].includes((await diff('path=..%2F..%2Fetc%2Fpasswd&area=worktree')).status)); // 409 = checkout bez gitu
  assert.equal((await diff('path=package.json&area=rm')).status, 400);
  assert.equal((await diff('area=worktree')).status, 400);
});

test('hledání v sezeních: 2–100 znaků, jen ověřený účet a známý projekt', async () => {
  const s = (qs) => req('GET', `/api/sessions/search?${qs}`, { 'X-ACD-Token': TOKEN });
  assert.equal((await req('GET', '/api/sessions/search?account=a&project=p&q=abc')).status, 401);
  assert.equal((await s('account=a&project=p&q=x')).status, 400);
  assert.equal((await s(`account=a&project=p&q=${'x'.repeat(101)}`)).status, 400);
  assert.equal((await s('account=nic&project=p&q=abc')).status, 400);
  assert.equal((await s('account=a&project=p&q=abc')).status, 409); // účet v testu není ověřen
});

test('statistiky v čase: jen s tokenem, jen čísla', async () => {
  assert.equal((await req('GET', '/api/stats/history?days=7')).status, 401);
  const r = await req('GET', '/api/stats/history?days=9999', { 'X-ACD-Token': TOKEN });
  assert.equal(r.status, 200);
  const d = JSON.parse(r.body);
  assert.equal(d.days, 180);
  assert.ok(Array.isArray(d.runs) && Array.isArray(d.limits));
});

test('přehled sezení: jen s tokenem, ověřený účet a známý projekt', async () => {
  const id = '11111111-1111-4111-8111-111111111111';
  const o = (qs) => req('GET', `/api/sessions/${id}/overview?${qs}`, { 'X-ACD-Token': TOKEN });
  assert.equal((await req('GET', `/api/sessions/${id}/overview?account=a&project=p`)).status, 401);
  assert.equal((await o('account=nic&project=p')).status, 400);
  assert.equal((await o('account=a&project=nic')).status, 400);
  assert.equal((await o('account=a&project=p')).status, 409); // účet v testu není ověřen
});

test('svolení: jen s tokenem a Origin, neznámý běh 404', async () => {
  const body = Buffer.from(JSON.stringify({ requestId: 'r1', decision: 'always' }));
  const h = { 'Content-Type': 'application/json', 'Content-Length': body.length };
  assert.equal((await req('POST', '/api/runs/abc123/permission', { 'X-ACD-Token': TOKEN, ...h }, body)).status, 403);
  assert.equal((await req('POST', '/api/runs/abc123/permission', { ...origin(), ...h }, body)).status, 404);
  const st = JSON.parse((await req('GET', '/api/state', { 'X-ACD-Token': TOKEN })).body);
  assert.equal(st.interactivePermissions, false);
});

test('soubory projektu: jen s tokenem, traversal 400, mimo seznam 404, neznámý projekt 404', async () => {
  const get = (p, h = { 'X-ACD-Token': TOKEN }) => req('GET', p, h);
  assert.equal((await get('/api/projects/p/files', {})).status, 401);
  const list = JSON.parse((await get('/api/projects/p/files')).body);
  assert.ok(list.files.includes('package.json'));
  assert.equal(list.files.some((f) => f.startsWith('.test-state/') || f.startsWith('local/') || f.startsWith('node_modules/')), false);
  assert.equal((await get('/api/projects/p/file?path=' + encodeURIComponent('../package.json'))).status, 400);
  assert.equal((await get('/api/projects/p/file?path=' + encodeURIComponent('local/config.json'))).status, 404);
  assert.equal((await get('/api/projects/nic/files')).status, 404);
  assert.match(JSON.parse((await get('/api/projects/p/file?path=package.json')).body).content, /agent-command-desk/);
});

test('Nastavení: účet s API klíčem – klíč se uloží mimo konfiguraci a nikdy se nevrátí; jen s tokenem a Origin', async () => {
  const KEY = 'sk-ant-api03-securitytest_0123456789-WXYZ';
  const send = (method, p, obj, headers = origin()) => {
    const body = obj === undefined ? undefined : Buffer.from(JSON.stringify(obj));
    const h = body ? { 'Content-Type': 'application/json', 'Content-Length': body.length } : {};
    return req(method, p, { ...headers, ...h }, body);
  };
  const dir = path.join(os.tmpdir(), `acd-security-claude-api-${process.pid}`); // mimo projekty (ty jsou v repozitáři)
  assert.equal((await send('POST', '/api/settings/accounts', { label: 'API', auth: 'apiKey', apiKey: KEY, configDir: dir }, { 'X-ACD-Token': TOKEN })).status, 403);
  assert.equal((await send('POST', '/api/settings/accounts', { label: 'API', auth: 'apiKey', apiKey: 'heslo', configDir: dir })).status, 400);
  const added = await send('POST', '/api/settings/accounts', { label: 'API', auth: 'apiKey', apiKey: KEY, configDir: dir });
  assert.equal(added.status, 200, added.body);
  assert.equal(added.body.includes(KEY), false);
  const acc = JSON.parse(added.body).accounts.find((a) => a.id === 'api');
  assert.equal(acc.auth, 'apiKey');
  assert.equal(acc.keyHint, '…WXYZ');
  for (const p of ['/api/settings', '/api/state', '/api/accounts'])
    assert.equal((await req('GET', p, { 'X-ACD-Token': TOKEN })).body.includes(KEY), false, p);
  assert.equal(readFileSync(path.join(stateDir, 'config.json'), 'utf8').includes(KEY), false);
  assert.ok(readFileSync(path.join(stateDir, 'api-keys.json'), 'utf8').includes(KEY));

  const KEY2 = 'sk-ant-api03-securitytest_9876543210-ABCD';
  assert.equal((await send('PUT', '/api/settings/accounts/api/api-key', { apiKey: KEY2 }, { 'X-ACD-Token': TOKEN })).status, 403);
  assert.equal((await send('PUT', '/api/settings/accounts/a/api-key', { apiKey: KEY2 })).status, 400, 'účet s přihlášením klíč nemá');
  assert.equal((await send('PUT', '/api/settings/accounts/nic/api-key', { apiKey: KEY2 })).status, 404);
  assert.equal((await send('PUT', '/api/settings/accounts/api/api-key', { apiKey: 'x' })).status, 400);
  const changed = await send('PUT', '/api/settings/accounts/api/api-key', { apiKey: KEY2 });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.includes(KEY2), false);
  assert.equal(JSON.parse(changed.body).accounts.find((a) => a.id === 'api').keyHint, '…ABCD');

  assert.equal((await send('DELETE', '/api/settings/accounts/api')).status, 200);
  assert.equal(readFileSync(path.join(stateDir, 'api-keys.json'), 'utf8').includes(KEY2), false, 'odebraný účet → klíč smazán');
  rmSync(dir, { recursive: true, force: true }); // složku založilo ověření účtu
});
