// @ts-check
// API klíče účtů s přihlášením klíčem (auth: "apiKey"). Uložené v <stav aplikace>/api-keys.json – mimo repozitář,
// mimo local/config.json i jeho zálohu; soubor jen pro vlastníka (0600, na Windows dědí oprávnění profilu).
// Klíč se nikdy neposílá do prohlížeče ani do logu: ven jde jen nápověda „…abcd“. Procesu claude ho předá
// claudeEnv jako ANTHROPIC_API_KEY (viz claude.mjs).
import { readFileSync, writeFileSync, renameSync, mkdirSync, unlinkSync, chmodSync, copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';

const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const KEY_RX = /^sk-ant-[A-Za-z0-9_-]{10,500}$/;
const ANY_KEY_RX = /sk-ant-[A-Za-z0-9_-]{6,}/g;

/** Diagnostický text (stderr claude): každý řetězec ve tvaru klíče → „sk-ant-…“. */
export const redactKeyLike = (s) => String(s ?? '').replace(ANY_KEY_RX, 'sk-ant-…');

/** Ověří API klíč z formuláře (bez mezer a řídicích znaků, formát sk-ant-…). Vrací oříznutý klíč. */
export function checkApiKey(v) {
  const k = typeof v === 'string' ? v.trim() : '';
  if (!k) throw bad('Zadejte API klíč.');
  if (!KEY_RX.test(k)) throw bad('API klíč musí začínat sk-ant- a obsahovat jen písmena, číslice, - a _.');
  return k;
}

/** Nápověda pro zobrazení: poslední 4 znaky. */
export const keyHint = (k) => (k ? `…${k.slice(-4)}` : null);

export class ApiKeyStore {
  /** @param {string} file */
  constructor(file) {
    this.file = file;
    /** @type {Record<string,string> | null} */
    this.keys = null;
  }

  #load() {
    if (this.keys) return this.keys;
    /** @type {Record<string,string>} */
    const keys = {};
    if (existsSync(this.file)) {
      try {
        const raw = JSON.parse(readFileSync(this.file, 'utf8'));
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('není objekt');
        for (const [id, k] of Object.entries(raw)) if (typeof k === 'string' && KEY_RX.test(k)) keys[id] = k;
      } catch {
        // Poškozený soubor se příštím uložením nepřepíše bez zálohy (klíče ostatních účtů by se ztratily).
        try { copyFileSync(this.file, `${this.file}.bad`); } catch { /* aspoň zkusit */ }
      }
    }
    this.keys = keys;
    return keys;
  }

  #save() {
    const keys = this.#load();
    mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, JSON.stringify(keys, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    try { chmodSync(tmp, 0o600); } catch { /* Windows: oprávnění řeší ACL profilu */ }
    try { renameSync(tmp, this.file); } catch (e) { try { unlinkSync(tmp); } catch { /* nevznikl */ } throw e; }
  }

  /** @param {string} id */
  get(id) { return this.#load()[id] ?? ''; }
  /** @param {string} id */
  has(id) { return !!this.get(id); }
  /** @param {string} id */
  hint(id) { return keyHint(this.get(id)); }
  /** @param {string} id @param {unknown} key */
  set(id, key) {
    const k = checkApiKey(key);
    const keys = this.#load();
    const prev = keys[id];
    keys[id] = k;
    try { this.#save(); } catch (e) { if (prev) keys[id] = prev; else delete keys[id]; throw e; }
  }
  /** Text pro okno nebo log: uložené klíče (i neúplné výskyty) → „sk-ant-…“. */
  redact(s) {
    let out = String(s ?? '');
    for (const k of Object.values(this.#load())) if (out.includes(k)) out = out.split(k).join('sk-ant-…');
    return out;
  }
  /** @param {string} id */
  remove(id) {
    const keys = this.#load();
    if (!(id in keys)) return;
    delete keys[id];
    this.#save();
  }
}
