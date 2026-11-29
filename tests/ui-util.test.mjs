// Čisté pomocné funkce rozhraní (wwwroot/ui-util.js) – načtené do izolovaného kontextu jako v prohlížeči.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const W = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'server', 'wwwroot');
const sandbox = { window: {} };
vm.runInNewContext(readFileSync(path.join(W, 'ui-util.js'), 'utf8'), sandbox);
const U = sandbox.window.AcdUtil;

test('parseColor: #rgb, #rrggbb, rgb(); nesmysl → null', () => {
  assert.deepEqual([...U.parseColor('#fff')], [255, 255, 255]);
  assert.deepEqual([...U.parseColor(' #7aa2ff ')], [122, 162, 255]);
  assert.deepEqual([...U.parseColor('rgb(15, 17, 21)')], [15, 17, 21]);
  assert.equal(U.parseColor('modrá'), null);
  assert.equal(U.parseColor(''), null);
});

test('kontrast podle WCAG: černá/bílá 21 : 1, stejné barvy 1 : 1', () => {
  assert.equal(Math.round(U.contrast([0, 0, 0], [255, 255, 255])), 21);
  assert.equal(U.contrast([120, 120, 120], [120, 120, 120]), 1);
});

test('onAccent: na světlém akcentu černý text, na tmavém bílý', () => {
  assert.equal(U.onAccent('#7aa2ff'), '#000');
  assert.equal(U.onAccent('#ffe95a'), '#000');
  assert.equal(U.onAccent('#1a237e'), '#fff');
  assert.equal(U.onAccent('#7b1e3a'), '#fff');
  assert.equal(U.onAccent('nesmysl'), '#000');
});

test('accentInk: světlý akcent v tmavém motivu beze změny, tmavý se zesvětlí na ≥ 4,5 : 1', () => {
  const darkBg = '#0f1115';
  assert.equal(U.accentInk('#7aa2ff', darkBg, false).adjusted, false);
  const navy = U.accentInk('#1a237e', darkBg, false);
  assert.equal(navy.adjusted, true);
  assert.ok(U.contrast(U.parseColor(navy.color), U.parseColor(darkBg)) >= 4.5);
});

test('accentInk: světlý motiv – žlutý akcent se ztmaví, aby byl čitelný na světlém pozadí', () => {
  const lightBg = '#f6f6f4';
  const ink = U.accentInk('#ffe95a', lightBg, true);
  assert.ok(U.contrast(U.parseColor(ink.color), U.parseColor(lightBg)) >= 4.5);
  assert.equal(U.accentInk('#ffe95a', 'x', true), null);
});

test('shiftHeading: h1 → 3, h4 → 6, víc než h6 nejde', () => {
  assert.equal(U.shiftHeading(1), 3);
  assert.equal(U.shiftHeading(2), 4);
  assert.equal(U.shiftHeading(4), 6);
  assert.equal(U.shiftHeading(6), 6);
});

test('explainError: časté chyby CLI → věta, rada a akce', () => {
  const cases = [
    ['Error: spawn claude ENOENT\n    at Process.ChildProcess._handle.onexit', null, /nebyl nalezen/],
    ["'claude' is not recognized as an internal or external command", null, /nebyl nalezen/],
    ['Invalid API key · Please run /login', 'login', /přihlášený/],
    ['OAuth token has expired. Please obtain a new token or refresh your existing token.', 'login', /přihlášený/],
    ['Účet Práce není ověřen: Složka účtu neexistuje.', 'login', /přihlášený/],
    ['API Error: 400 {"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 210000 tokens > 200000 maximum"}}', 'new', /nevejde/],
    ['There\'s an issue with the selected model (claude-foo). It may not exist or you may not have access to it. Run /model to pick a different model.', 'model', /model/],
    ['API Error: 404 {"type":"error","error":{"type":"not_found_error","message":"model: claude-foo-9"}} model not found', 'model', /model/],
    ['API Error: 529 {"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}', null, /přetížená/],
    ['API Error: 500 Internal server error', null, /dočasnou/],
    ['request to https://api.anthropic.com failed, reason: getaddrinfo ENOTFOUND api.anthropic.com', null, /Spojení/],
    ['ENOSPC: no space left on device, write', null, /místo/],
    ["EPERM: operation not permitted, open 'C:\\x\\a.txt'", null, /oprávnění/],
    ['Failed to fetch', 'restart', /neodpovídá/],
  ];
  for (const [raw, action, re] of cases) {
    const r = U.explainError(raw);
    if (!re) { assert.equal(r, null, raw); continue; }
    assert.ok(r, `bez vysvětlení: ${raw}`);
    assert.match(r.text, re, raw);
    assert.equal(r.action, action, raw);
    assert.ok(r.hint.length > 10);
  }
});

test('explainError: neznámá nebo prázdná chyba → null (ukáže se surový text)', () => {
  assert.equal(U.explainError('něco se pokazilo'), null);
  // čísla řádků, cesty a běžné hlášky nesmí vypadat jako odhlášení nebo chyba služby
  assert.equal(U.explainError('SyntaxError at src/foo.js:401:12 Unexpected token'), null);
  assert.equal(U.explainError('See docs/login/README.md, line 500'), null);
  assert.equal(U.explainError('Permission to use Bash has been denied.'), null);
  assert.equal(U.explainError('API Error: 401 {"type":"error","error":{"type":"authentication_error"}}').action, 'login');
  assert.equal(U.explainError(''), null);
  assert.equal(U.explainError(undefined), null);
});

test('stableCut: hranice hotové části rozepsané odpovědi (PERF-001)', () => {
  const cut = (t) => { const i = U.stableCut(t); return [t.slice(0, i), t.slice(i)]; };
  assert.equal(U.stableCut(''), 0);
  assert.equal(U.stableCut(undefined), 0);
  assert.deepEqual(cut('Jeden odstavec, který se ještě píše'), ['', 'Jeden odstavec, který se ještě píše']);
  assert.deepEqual(cut('První.\n\nDruhý.\n\nTřetí se pí'), ['První.\n\nDruhý.\n\n', 'Třetí se pí']);
  assert.deepEqual(cut('Hotovo.\n\n'), ['', 'Hotovo.\n\n'], 'za prázdným řádkem zatím nic není');
  // Prázdný řádek uvnitř bloku kódu hranicí není; po uzavření bloku ano.
  assert.deepEqual(cut('Úvod.\n\n```js\nconst a = 1;\n\nconst b'), ['Úvod.\n\n', '```js\nconst a = 1;\n\nconst b']);
  assert.deepEqual(cut('```\nx\n\ny\n```\n\nKonec'), ['```\nx\n\ny\n```\n\n', 'Konec']);
  assert.deepEqual(cut('~~~\na\n\n~~~\n\nB'), ['~~~\na\n\n~~~\n\n', 'B']);
  // Kratší nebo jiné oplocení blok nezavře.
  assert.deepEqual(cut('````\na\n```\n\nb'), ['', '````\na\n```\n\nb']);
  assert.deepEqual(cut('```\na\n~~~\n\nb'), ['', '```\na\n~~~\n\nb']);
  // Odsazené pokračování položky seznamu (a odsazený kód) hranicí není.
  assert.deepEqual(cut('1. Položka\n\n    pokračování'), ['', '1. Položka\n\n    pokračování']);
  assert.deepEqual(cut('A\n\n\tkód\n\nB'), ['A\n\n\tkód\n\n', 'B']);
  // Před položkou seznamu hranice není: seznam s prázdnými řádky mezi položkami se nesmí rozpadnout na dva.
  assert.deepEqual(cut('Úvod.\n\n1. jedna\n\n2. dva\n\n3. tř'), ['', 'Úvod.\n\n1. jedna\n\n2. dva\n\n3. tř']);
  assert.deepEqual(cut('A.\n\nB.\n\n1. jedna\n\n2. dva'), ['A.\n\n', 'B.\n\n1. jedna\n\n2. dva']);
  assert.deepEqual(cut('- a\n\n- b\n\n* c\n\n+ d'), ['', '- a\n\n- b\n\n* c\n\n+ d']);
  assert.deepEqual(cut('1. a\n\n2) b\n\nKonec seznamu.\n\nDal'), ['1. a\n\n2) b\n\nKonec seznamu.\n\n', 'Dal']);
  assert.deepEqual(cut('A\n\n-pomlčka bez mezery'), ['A\n\n', '-pomlčka bez mezery'], 'značka seznamu jen s mezerou za ní');
  assert.deepEqual(cut('A\n\n2024. rok'), ['', 'A\n\n2024. rok'], '„2024. rok“ je v Markdownu číslovaný seznam');
  // Windows konce řádků.
  assert.deepEqual(cut('A\r\n\r\nB\r\n\r\nC'), ['A\r\n\r\nB\r\n\r\n', 'C']);
});
