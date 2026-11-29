'use strict';
/* Stav běhu podle událostí ze serveru – čistá logika bez DOM (testy: tests/run-events.test.mjs).
   reduce(run, ev) upraví pole objektu běhu a vrátí, co má rozhraní udělat. Kreslení zůstává v handleEvent (app.js).
   Pořadí kontrol odpovídá dřívějšímu kódu v handleEvent, ať se chování nemění. */
(function (root) {
  /** Nástroje seznamu úkolů: v chatu jako karty nástrojů nic neříkají, ukazují se v Průběhu práce. */
  const TASK_TOOLS = new Set(['TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet']);
  /** Nástroje, kterými Claude spouští subagenta. */
  const AGENT_TOOLS = new Set(['Agent', 'Task']);
  const LIMIT_RE = /limit|rate.?limit|usage/i;

  /** Chybový výsledek, který vypadá jako limit účtu (HTTP 429 nebo zmínka o limitu v textu). */
  function looksLikeLimit(ev) {
    return !!ev.isError && (ev.apiErrorStatus === 429 || LIMIT_RE.test(ev.result || ''));
  }

  /** Jak běh skončil: stopped | limit | error | plan | ok. */
  function exitOutcome(ev, run) {
    if (ev.stopped) return 'stopped';
    if (run.limitShown) return 'limit';
    if (ev.code !== 0 || run.resultError || run.hadError) return 'error';
    return run.mode === 'plan' ? 'plan' : 'ok';
  }

  /**
   * Upraví stav běhu podle události. Vrací pokyny pro rozhraní (prázdný objekt = jen běžné vykreslení):
   * - rate_limit: { limit } (účet narazil na limit) nebo { warn } (blíží se limitu)
   * - user_replay: { first } (potvrzení úvodní zprávy) nebo { injected } (zpráva poslaná do běžícího tahu)
   * - result: { limit } nebo { error }
   * - permission_resolved: { idle } (žádná další žádost o svolení nečeká)
   * - exit: { stderrError } (proces skončil nenulovým kódem a má co ukázat), { planFromText } (plán je text odpovědi)
   */
  function reduce(run, ev) {
    switch (ev.type) {
      case 'run':
        run.runId = ev.runId;
        run.warm = ev.warm === true; // navázáno na čekající proces claude (bez startu)
        return {};
      case 'init':
        run.sessionId = ev.sessionId;
        run.initModel = ev.model || '';
        run.cwd = ev.cwd;
        return {};
      case 'rate_limit':
        if (ev.status === 'rejected') { run.limitShown = true; run.limitResetsAt = ev.resetsAt; return { limit: true }; }
        if (ev.status === 'allowed_warning') return { warn: true };
        return {};
      case 'user_replay':
        // První potvrzení je úvodní prompt; další = zprávy poslané do běžícího tahu, v pořadí odeslání.
        run.replays = (run.replays || 0) + 1;
        return run.replays === 1 ? { first: true } : { injected: true };
      case 'plan':
        run.sawPlan = true;
        return {};
      case 'result':
        run.resultText = ev.result;
        run.resultError = !!ev.isError && !ev.interrupted;
        if (looksLikeLimit(ev) && !run.limitShown) { run.limitShown = true; return { limit: true }; }
        if (ev.isError && !run.limitShown && !ev.interrupted) return { error: true };
        return {};
      case 'permission_resolved':
        run.pendingPermissions = Math.max(0, (run.pendingPermissions || 0) - 1);
        return { idle: !run.pendingPermissions };
      case 'exit':
        run.outcome = exitOutcome(ev, run);
        return {
          stderrError: !ev.stopped && ev.code !== 0 && !!ev.stderr && !run.limitShown,
          planFromText: run.mode === 'plan' && !run.sawPlan && !ev.stopped && !run.resultError && !!run.resultText,
        };
      case 'error':
        run.hadError = true;
        return {};
      default:
        return {};
    }
  }

  /** Blok textu, do kterého patří hotový text zprávy: první nefinalizovaný blok téže zprávy, jinak null. */
  function openBlock(msgBlocks, finalized, messageId) {
    for (const [key, b] of msgBlocks) if (b.messageId === messageId && !finalized.has(key)) return [key, b];
    return null;
  }

  /** Úlohy na pozadí, které „běží“, ale v aktuálním seznamu už nejsou, skončily. Vrací počet změněných. */
  function finishMissing(tasks, liveIds, now) {
    const live = new Set(liveIds);
    let n = 0;
    for (const [id, t] of tasks) if (t.status === 'running' && !live.has(id)) { t.status = 'completed'; t.end = now; n++; }
    return n;
  }

  /** Proč seznam úkolů zůstal nedokončený: stopped | limit | early. */
  function unfinishedReason(ev, run) {
    return ev.stopped ? 'stopped' : run.limitShown ? 'limit' : 'early';
  }

  root.RunEvents = { reduce, exitOutcome, looksLikeLimit, openBlock, finishMissing, unfinishedReason, TASK_TOOLS, AGENT_TOOLS };
})(typeof window !== 'undefined' ? window : globalThis);
