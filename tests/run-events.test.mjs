// Stav běhu podle událostí (wwwroot/run-events.js): čistá logika z handleEvent, načtená jako v prohlížeči.
// Část testů běží na skutečných událostech ze serveru (ClaudeRunner + tests/fixtures/fake-claude.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { ClaudeRunner } from '../src/server/lib/claude.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sandbox = { window: {} };
vm.runInNewContext(readFileSync(path.join(root, 'src', 'server', 'wwwroot', 'run-events.js'), 'utf8'), sandbox);
const { RunEvents } = sandbox.window;

/** Objekt běhu jako v startRun (app.js). */
const newRun = (mode = 'auto') => ({ runId: null, mode, sawPlan: false, resultText: null, resultError: false, hadError: false,
  cwd: null, limitShown: false, outcome: null, sessionId: null, replays: 0 });
/** Přehraje události a vrátí běh a pokyny pro rozhraní u každé události. */
function play(events, mode = 'auto') {
  const run = newRun(mode);
  const fx = events.map((ev) => ({ type: ev.type, ...RunEvents.reduce(run, ev) }));
  return { run, fx };
}

test('run a init: id běhu, navázání na proces, sezení, model a složka', () => {
  const { run } = play([{ type: 'run', runId: 'r1', warm: true }, { type: 'init', sessionId: 's1', model: 'opus', cwd: '/p' }]);
  assert.equal(run.runId, 'r1');
  assert.equal(run.warm, true);
  assert.equal(run.sessionId, 's1');
  assert.equal(run.initModel, 'opus');
  assert.equal(run.cwd, '/p');
  assert.equal(play([{ type: 'run', runId: 'r2', warm: 'yes' }]).run.warm, false, 'warm jen při true');
});

test('běžný konec → ok; v režimu Plán → plan', () => {
  const ok = play([{ type: 'result', result: 'hotovo' }, { type: 'exit', code: 0 }]);
  assert.equal(ok.run.outcome, 'ok');
  assert.deepEqual({ ...ok.fx[1] }, { type: 'exit', stderrError: false, planFromText: false });
  const plan = play([{ type: 'result', result: '1. krok' }, { type: 'exit', code: 0 }], 'plan');
  assert.equal(plan.run.outcome, 'plan');
  assert.equal(plan.fx[1].planFromText, true, 'bez souboru plánu je plán text odpovědi');
  const withFile = play([{ type: 'plan', content: '# Plán' }, { type: 'result', result: 'x' }, { type: 'exit', code: 0 }], 'plan');
  assert.equal(withFile.run.sawPlan, true);
  assert.equal(withFile.fx[2].planFromText, false);
});

test('chyby: výsledek s chybou, nenulový kód, událost error', () => {
  const r = play([{ type: 'result', isError: true, subtype: 'error_during_execution', result: 'boom' }, { type: 'exit', code: 0 }]);
  assert.equal(r.fx[0].error, true);
  assert.equal(r.run.resultError, true);
  assert.equal(r.run.outcome, 'error');
  const code = play([{ type: 'exit', code: 1, stderr: 'crash' }]);
  assert.equal(code.run.outcome, 'error');
  assert.equal(code.fx[0].stderrError, true);
  assert.equal(play([{ type: 'exit', code: 1, stderr: '' }]).fx[0].stderrError, false, 'bez stderr není co ukázat');
  assert.equal(play([{ type: 'error', message: 'x' }, { type: 'exit', code: 0 }]).run.outcome, 'error');
  const plan = play([{ type: 'result', isError: true, result: 'boom' }, { type: 'exit', code: 0 }], 'plan');
  assert.equal(plan.fx[1].planFromText, false, 'chybový výsledek není plán');
});

test('přerušení: výsledek s chybou po Stop není chyba, konec je stopped', () => {
  const r = play([{ type: 'result', isError: true, interrupted: true, result: 'interrupted' }, { type: 'exit', code: 0, stopped: true, stderr: 'x' }], 'plan');
  assert.equal(r.fx[0].error, undefined);
  assert.equal(r.run.resultError, false);
  assert.equal(r.run.outcome, 'stopped');
  assert.equal(r.fx[1].stderrError, false);
  assert.equal(r.fx[1].planFromText, false);
  assert.equal(RunEvents.unfinishedReason({ stopped: true }, r.run), 'stopped');
});

test('limit: rate_limit rejected i chybový výsledek 429 nebo s textem o limitu; zobrazí se jen jednou', () => {
  const a = play([{ type: 'rate_limit', status: 'rejected', resetsAt: 123 }, { type: 'result', isError: true, apiErrorStatus: 429 }, { type: 'exit', code: 1, stderr: 'x' }]);
  assert.equal(a.fx[0].limit, true);
  assert.equal(a.run.limitResetsAt, 123);
  assert.equal(a.fx[1].limit, undefined, 'limit už je vidět');
  assert.equal(a.fx[1].error, undefined, 'a není to další chyba');
  assert.equal(a.fx[2].stderrError, false);
  assert.equal(a.run.outcome, 'limit');
  assert.equal(RunEvents.unfinishedReason({}, a.run), 'limit');
  const b = play([{ type: 'result', isError: true, result: 'Claude AI usage limit reached' }, { type: 'exit', code: 0 }]);
  assert.equal(b.fx[0].limit, true);
  assert.equal(b.run.outcome, 'limit');
  assert.equal(play([{ type: 'rate_limit', status: 'allowed_warning' }]).fx[0].warn, true);
  assert.deepEqual({ ...play([{ type: 'rate_limit', status: 'allowed' }]).fx[0] }, { type: 'rate_limit' });
  assert.equal(RunEvents.looksLikeLimit({ isError: false, result: 'limit' }), false, 'jen chybový výsledek');
});

test('user_replay: první je úvodní zpráva, další zprávy poslané do běžícího tahu', () => {
  const { run, fx } = play([{ type: 'user_replay' }, { type: 'user_replay' }, { type: 'user_replay' }]);
  assert.equal(run.replays, 3);
  assert.deepEqual(fx.map((f) => (f.first ? 'first' : f.injected ? 'injected' : '')), ['first', 'injected', 'injected']);
});

test('žádosti o svolení: idle až po vyřízení poslední, počet neklesne pod nulu', () => {
  const run = newRun();
  run.pendingPermissions = 2;
  assert.equal(RunEvents.reduce(run, { type: 'permission_resolved' }).idle, false);
  assert.equal(RunEvents.reduce(run, { type: 'permission_resolved' }).idle, true);
  assert.equal(RunEvents.reduce(run, { type: 'permission_resolved' }).idle, true);
  assert.equal(run.pendingPermissions, 0);
});

test('neznámá událost nic nemění', () => {
  const run = newRun();
  const before = JSON.stringify(run);
  assert.deepEqual({ ...RunEvents.reduce(run, { type: 'text_delta', text: 'x' }) }, {});
  assert.equal(JSON.stringify(run), before);
});

test('openBlock: první nefinalizovaný blok téže zprávy', () => {
  const blocks = new Map([['m1:0', { messageId: 'm1' }], ['m1:1', { messageId: 'm1' }], ['m2:0', { messageId: 'm2' }]]);
  assert.equal(RunEvents.openBlock(blocks, new Set(), 'm1')[0], 'm1:0');
  assert.equal(RunEvents.openBlock(blocks, new Set(['m1:0']), 'm1')[0], 'm1:1');
  assert.equal(RunEvents.openBlock(blocks, new Set(['m1:0', 'm1:1']), 'm1'), null);
  assert.equal(RunEvents.openBlock(blocks, new Set(), 'm3'), null);
});

test('finishMissing: běžící úlohy, které v seznamu chybí, skončily', () => {
  const tasks = new Map([['a', { status: 'running' }], ['b', { status: 'running' }], ['c', { status: 'failed' }]]);
  assert.equal(RunEvents.finishMissing(tasks, ['a'], 42), 1);
  assert.equal(tasks.get('a').status, 'running');
  assert.deepEqual({ ...tasks.get('b') }, { status: 'completed', end: 42 });
  assert.equal(tasks.get('c').status, 'failed', 'ukončené úlohy se nemění');
});

test('nástroje úkolů a agentů', () => {
  assert.ok(RunEvents.TASK_TOOLS.has('TaskUpdate'));
  assert.ok(RunEvents.AGENT_TOOLS.has('Agent') && RunEvents.AGENT_TOOLS.has('Task'));
});

/* ---------- Skutečné události ze serveru (falešný claude) ---------- */
const FAKE = path.join(root, 'tests', 'fixtures', 'fake-claude.mjs');
const cfg = { claudeExeFull: process.execPath, interactivePermissions: false, appendSystemPrompt: '', disallowedTools: [], sessionProcessMinutes: 0 };
const account = { id: 'a', configDirFull: path.join(root, '.test-state', 'run-events-acc') };
const project = { id: 'p', pathFull: root };
const spawnFn = (exe, args, opts) => spawn(process.execPath, [FAKE, ...args], opts);

/** Jeden tah přes ClaudeRunner; události jdou do reduceru tak, jak by přišly do prohlížeče. */
async function serverTurn(prompt, mode) {
  const runner = new ClaudeRunner(cfg, () => {}, { spawnFn });
  const r = await runner.start(account, project, mode, prompt, null, { addDirs: [] });
  const events = [];
  r.on('event', (e) => events.push(e));
  await new Promise((s) => r.once('end', s));
  runner.stopAll();
  return { events, ...play(events, mode) };
}

test('skutečné události: běžná zpráva → ok', async () => {
  const t = await serverTurn('ahoj', 'auto');
  assert.ok(t.events.some((e) => e.type === 'exit'), t.events.map((e) => e.type).join(','));
  assert.equal(t.run.outcome, 'ok');
  assert.equal(t.run.resultError, false);
});

test('skutečné události: chybový výsledek → error', async () => {
  const t = await serverTurn('FAIL', 'auto');
  assert.equal(t.run.outcome, 'error');
  assert.ok(t.fx.some((f) => f.type === 'result' && (f.error || f.limit)));
});

test('skutečné události: ExitPlanMode v režimu Plán → plan', async () => {
  const t = await serverTurn('EXITPLAN', 'plan');
  assert.equal(t.run.outcome, 'plan');
  const exit = t.fx.find((f) => f.type === 'exit');
  assert.equal(exit.planFromText, !t.run.sawPlan && !!t.run.resultText, 'plán buď ze souboru, nebo z textu, ne obojí');
});
