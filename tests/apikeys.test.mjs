// Účty s API klíčem: úložiště klíčů, prostředí procesu claude, ověření účtu, konfigurace a zápis z Nastavení.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ApiKeyStore, checkApiKey, keyHint, redactKeyLike } from '../src/server/lib/apikeys.mjs';
import { EventEmitter } from 'node:events';
import { streamRun } from '../src/server/lib/runstream.mjs';
import { AccountGuard, claudeEnv, runEnv, accountKey } from '../src/server/lib/claude.mjs';
import { loadConfig, parseConfig } from '../src/server/lib/config.mjs';
import { changeProjects, settingsView } from '../src/server/lib/settings.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, '.test-state', 'apikeys');
const KEY = 'sk-ant-api03-abcdefghijklmnop_QRST-1234';
const KEY2 = 'sk-ant-api03-zyxwvutsrqponmlk_JIHG-9876';
const err = (status, rx) => (e) => e.status === status && rx.test(e.message);

beforeEach(() => { rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); });

test('checkApiKey: formát sk-ant-…, oříznutí; jinak 400', () => {
  assert.equal(checkApiKey(`  ${KEY}\n`), KEY);
  for (const v of ['', '   ', null, 42, 'abc', 'sk-ant-', 'sk-ant-krátký', `${KEY} x`, `${KEY}\u0000`, 'sk-proj-abcdefghijklmnopqrst'])
    assert.throws(() => checkApiKey(v), err(400, /API klíč/));
  assert.equal(keyHint(KEY), '…1234');
  assert.equal(keyHint(''), null);
});

test('ApiKeyStore: uloží, přečte po novém načtení, nápověda jen poslední 4 znaky, odebere', () => {
  const file = path.join(dir, 'state', 'api-keys.json');
  const s = new ApiKeyStore(file);
  assert.equal(s.get('a'), '');
  assert.equal(s.has('a'), false);
  s.set('a', KEY);
  assert.equal(s.get('a'), KEY);
  assert.equal(s.hint('a'), '…1234');
  if (process.platform !== 'win32') assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(new ApiKeyStore(file).get('a'), KEY);
  assert.throws(() => s.set('a', 'spatny'), err(400, /sk-ant-/));
  assert.equal(s.get('a'), KEY, 'neplatný klíč starý nepřepíše');
  s.set('a', KEY2);
  assert.equal(new ApiKeyStore(file).get('a'), KEY2);
  s.remove('a');
  s.remove('neni');
  assert.equal(new ApiKeyStore(file).get('a'), '');
});

test('ApiKeyStore: poškozený soubor nebo cizí hodnoty → žádné klíče, žádná výjimka', () => {
  const file = path.join(dir, 'api-keys.json');
  writeFileSync(file, 'tohle není json');
  assert.equal(new ApiKeyStore(file).get('a'), '');
  assert.equal(readFileSync(`${file}.bad`, 'utf8'), 'tohle není json', 'poškozený soubor se před přepsáním zálohuje');
  writeFileSync(file, JSON.stringify({ a: 'sk-ant-api03-abcdefghijklmnop', b: 'heslo', c: 7 }));
  const s = new ApiKeyStore(file);
  assert.equal(s.has('a'), true);
  assert.equal(s.has('b'), false);
  assert.equal(s.has('c'), false);
});

test('claudeEnv: ANTHROPIC_API_KEY jen pro účet s auth "apiKey"; zděděné ANTHROPIC_* nikdy', () => {
  const prev = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'sk-ant-zdedeny-z-prostredi-serveru';
  try {
    const login = { id: 'l', auth: 'login', configDirFull: dir };
    const keyed = { id: 'k', auth: 'apiKey', configDirFull: dir };
    assert.equal(claudeEnv(login).ANTHROPIC_API_KEY, undefined);
    assert.equal(claudeEnv(login, KEY).ANTHROPIC_API_KEY, undefined, 'účet s přihlášením klíč nedostane, ani když ho někdo předá');
    assert.equal(claudeEnv(keyed).ANTHROPIC_API_KEY, undefined);
    assert.equal(claudeEnv(keyed, KEY).ANTHROPIC_API_KEY, KEY);
    assert.equal(runEnv(keyed, KEY).ANTHROPIC_API_KEY, KEY);
    assert.equal(runEnv(keyed, KEY).CLAUDE_CONFIG_DIR, dir);
    const cfg = { apiKeys: { get: (id) => (id === 'k' || id === 'l' ? KEY : '') } };
    assert.equal(accountKey(cfg, keyed), KEY);
    assert.equal(accountKey(cfg, login), '');
    assert.equal(accountKey({}, keyed), '');
  } finally {
    if (prev === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = prev;
  }
});

/* ---------- AccountGuard ---------- */
const keyDir = () => path.join(dir, '.claude-api');
const keyAccount = () => ({ id: 'api', label: 'API', accent: '#fff', auth: 'apiKey', expectedEmail: '', configDirFull: keyDir() });
const keyOk = () => ({ loggedIn: true, authMethod: 'api_key', apiKeySource: 'ANTHROPIC_API_KEY', configDirectory: keyDir(), projectsDirectory: path.join(keyDir(), 'projects') });
const guardWith = (store, status, seen = []) => new AccountGuard(
  /** @type {any} */ ({ claudeExeFull: process.execPath, accounts: [keyAccount()], apiKeys: store }), () => {},
  async (cfg, a) => { seen.push(accountKey(cfg, a)); return { stdout: JSON.stringify(status), timedOut: false }; });

test('účet s API klíčem: bez klíče zamítnut bez spuštění claude', async () => {
  const seen = [];
  const s = await guardWith(new ApiKeyStore(path.join(dir, 'k.json')), keyOk(), seen).check(keyAccount());
  assert.equal(s.ok, false);
  assert.match(s.error, /Chybí API klíč/);
  assert.deepEqual(seen, []);
});

test('účet s API klíčem: složku založí, ověří zdroj klíče; ven jen nápověda', async () => {
  const store = new ApiKeyStore(path.join(dir, 'k.json'));
  store.set('api', KEY);
  const seen = [];
  const s = await guardWith(store, keyOk(), seen).check(keyAccount());
  assert.equal(s.ok, true, s.error);
  assert.equal(existsSync(keyDir()), true);
  assert.deepEqual(seen, [KEY], 'auth status běží s klíčem účtu');
  assert.equal(s.email, null);
  assert.equal(s.auth, 'apiKey');
  assert.equal(s.keyHint, '…1234');
  assert.equal(JSON.stringify(s).includes(KEY), false, 'stav účtu klíč neobsahuje');
});

test('účet s API klíčem: jiný způsob přihlášení nebo jiný zdroj klíče → zamítnuto', async () => {
  const store = new ApiKeyStore(path.join(dir, 'k.json'));
  store.set('api', KEY);
  for (const st of [
    { ...keyOk(), loggedIn: false },
    { ...keyOk(), authMethod: 'claude.ai', email: 'osobni@example.com' },
    { ...keyOk(), apiKeySource: 'apiKeyHelper' },
  ]) {
    const s = await guardWith(store, st).check(keyAccount());
    assert.equal(s.ok, false);
    assert.match(s.error, /nepoužívá zadaný API klíč/);
  }
  const s = await guardWith(store, { ...keyOk(), projectsDirectory: path.join(dir, 'jinde') }).check(keyAccount());
  assert.match(s.error, /mimo složku účtu/);
});

/* ---------- Konfigurace a Nastavení ---------- */
const cfgFile = () => path.join(dir, 'config.json');
const rawCfg = () => ({
  app: { id: 'acd-apikeys', name: 'ACD' },
  claudeExe: process.execPath,
  stateDir: path.join(dir, 'state'),
  accounts: [{ id: 'a', label: 'A', configDir: path.join(dir, 'acct'), expectedEmail: 'a@example.com' }],
  projects: [{ id: 'p', label: 'P', path: path.join(dir, 'proj') }],
});

test('konfigurace: auth výchozí "login"; "apiKey" nepotřebuje expectedEmail; jiná hodnota chyba', () => {
  const c = parseConfig(rawCfg(), 'x.json');
  assert.equal(c.accounts[0].auth, 'login');
  const r = rawCfg();
  r.accounts.push({ id: 'k', label: 'K', auth: 'apiKey', configDir: path.join(dir, 'k') });
  assert.equal(parseConfig(r, 'x.json').accounts[1].auth, 'apiKey');
  r.accounts[1].auth = 'token';
  assert.throws(() => parseConfig(r, 'x.json'), /auth musí být/);
  const r2 = rawCfg();
  delete r2.accounts[0].expectedEmail;
  assert.throws(() => parseConfig(r2, 'x.json'), /expectedEmail/);
});

test('Nastavení: přidat účet s API klíčem – bez e-mailu, klíč mimo konfiguraci; beforeWrite selže → nic se nezapíše', () => {
  for (const d of ['acct', 'proj', 'state']) mkdirSync(path.join(dir, d), { recursive: true });
  writeFileSync(cfgFile(), JSON.stringify(rawCfg(), null, 2));
  const cfg = loadConfig(cfgFile());
  cfg.apiKeys = new ApiKeyStore(path.join(dir, 'state', 'api-keys.json'));
  const add = (o, opts) => changeProjects(cfgFile(), cfg, { op: 'addAccount', label: 'API', auth: 'apiKey', configDir: path.join(dir, '.claude-api'), ...o }, opts);

  assert.throws(() => add({ auth: 'heslo' }), err(400, /způsob přihlášení/));
  const before = readFileSync(cfgFile(), 'utf8');
  assert.throws(() => add({}, { beforeWrite: () => { throw new Error('disk'); } }), /disk/);
  assert.equal(readFileSync(cfgFile(), 'utf8'), before, 'konfigurace beze změny');
  assert.equal(cfg.accounts.length, 1);

  const r = add({ expectedEmail: 'ignorovano@example.com' }, { beforeWrite: (id) => cfg.apiKeys.set(id, KEY) });
  assert.equal(r.id, 'api');
  const text = readFileSync(cfgFile(), 'utf8');
  assert.equal(text.includes(KEY), false, 'klíč není v konfiguraci');
  assert.deepEqual(JSON.parse(text).accounts[1], { id: 'api', label: 'API', auth: 'apiKey', configDir: path.join(dir, '.claude-api') });
  assert.equal(cfg.accounts[1].auth, 'apiKey');

  const v = settingsView(cfg);
  assert.equal(v.accounts[1].keyHint, '…1234');
  assert.equal(v.accounts[0].keyHint, null);
  assert.equal(JSON.stringify(v).includes(KEY), false, 'přehled pro okno klíč neobsahuje');

  // Druhý účet s klíčem nekoliduje kvůli prázdnému e-mailu.
  assert.equal(add({ label: 'API 2', configDir: path.join(dir, '.claude-api2') }).id, 'api-2');
});

test('cenzura: uložené klíče i řetězce ve tvaru klíče se do okna ani logu nedostanou', () => {
  const s = new ApiKeyStore(path.join(dir, 'k.json'));
  s.set('a', KEY);
  assert.equal(s.redact(`chyba: klíč ${KEY} odmítnut, znovu ${KEY}`), 'chyba: klíč sk-ant-… odmítnut, znovu sk-ant-…');
  assert.equal(s.redact('nic tajného'), 'nic tajného');
  assert.equal(redactKeyLike(`401 x-api-key: ${KEY2}`), '401 x-api-key: sk-ant-…');
  assert.equal(redactKeyLike(undefined), '');

  // Proud běhu (SSE) projde cenzurou celý.
  const run = Object.assign(new EventEmitter(), { release() {}, stop() {}, ended: false });
  let out = '';
  const res = Object.assign(new EventEmitter(), { writableEnded: false, writeHead() {}, write(c) { out += c; }, end() { this.writableEnded = true; } });
  streamRun(/** @type {any} */ (res), run, { runId: 'r' }, [], (t) => s.redact(t));
  run.emit('event', { type: 'error', message: `Invalid API key ${KEY}` });
  run.emit('end');
  assert.equal(out.includes(KEY), false);
  assert.match(out, /Invalid API key sk-ant-…/);
});
