// Izolovaná instance aplikace a headless Chrome přes CDP – pro scripts/screenshots.mjs a scripts/ui-check.mjs.
// Nic se neposílá skutečnému Claude: claudeExe je node, účty jsou fiktivní, config, stav, demo projekt i profil
// Chromu jsou v dočasné složce, která se na konci smaže. Chrome: proměnná CHROME, jinak výchozí cesta podle OS.
import { spawn, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync, mkdtempSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Cesta k Chromu: CHROME, jinak obvyklé umístění podle OS. */
export function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  if (process.platform === 'win32') return 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  if (process.platform === 'darwin') return '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  for (const p of ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser']) if (existsSync(p)) return p;
  return 'google-chrome';
}

/** Demo projekt: git se dvěma změnami (upravený kontakt.html, nový akce.html), ať je co ukázat v gitu a v souborech. */
export function demoProject(dir) {
  mkdirSync(path.join(dir, 'src', 'pages'), { recursive: true });
  writeFileSync(path.join(dir, 'src', 'pages', 'kontakt.html'), '<main>\n  <p>Napište nám.</p>\n</main>\n');
  writeFileSync(path.join(dir, 'README.md'), '# Website\n');
  const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=Demo', '-c', 'user.email=demo@example.com', ...a], { stdio: 'ignore' });
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  writeFileSync(path.join(dir, 'src', 'pages', 'kontakt.html'), '<main>\n  <p>Napište nám.</p>\n  <form></form>\n</main>\n');
  writeFileSync(path.join(dir, 'src', 'pages', 'akce.html'), '<main></main>\n');
  return dir;
}

/**
 * Spustí server s dočasným configem a headless Chrome a otevře aplikaci.
 * Vrací pomocníky: js (vyhodnotí výraz, výjimka v okně = chyba), shot, key, insertText, errors (chyby z konzole
 * a nezachycené výjimky okna), open (znovu otevřít aplikaci s klíčem), viewport, close.
 */
export async function launch({ width = 1382, height = 804, config = {}, prefix = 'acd-ui-', bypassCsp = false } = {}) {
  const tmp = mkdtempSync(path.join(os.tmpdir(), prefix));
  const project = demoProject(path.join(tmp, 'website'));
  const cfgFile = path.join(tmp, 'config.json');
  writeFileSync(cfgFile, JSON.stringify({
    app: { id: 'acd-shots', name: 'Agent Command Desk' }, claudeExe: process.execPath, stateDir: path.join(tmp, 'state'),
    accounts: [{ id: 'work', label: 'Work', configDir: path.join(tmp, 'w'), expectedEmail: 'work@example.com', accent: '#7aa2ff' },
      { id: 'client', label: 'Client', configDir: path.join(tmp, 'c'), expectedEmail: 'client@example.com', accent: '#7ee0a0' }],
    projects: [{ id: 'website', label: 'website', path: project }],
    ...config,
  }));
  const token = 'shots-token-0123456789abcdefghijklmnopqrstuvwxyz01';
  const srv = spawn(process.execPath, [path.join(root, 'src', 'server', 'server.mjs')], {
    env: { ...process.env, ACD_CONFIG: cfgFile, ACD_TOKEN: token, ACD_PORT: '0', ACD_OPEN_BROWSER: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let srvErr = '';
  srv.stderr.on('data', (d) => { srvErr += d; });
  const port = await new Promise((res, rej) => {
    let out = ''; srv.stdout.on('data', (d) => { out += d; const m = /127\.0\.0\.1:(\d+)/.exec(out); if (m) res(Number(m[1])); });
    srv.once('exit', (c) => rej(new Error(`server skončil (${c}): ${srvErr.slice(0, 500)}`)));
    setTimeout(() => rej(new Error('server se nespustil')), 15000);
  });

  // Chrome s volným portem pro CDP: číslo zapíše do DevToolsActivePort v profilu.
  const profile = path.join(tmp, 'chrome');
  const flags = ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, `--window-size=${width},${height}`,
    '--no-first-run', '--no-default-browser-check', '--hide-scrollbars'];
  if (process.platform === 'linux' && process.env.CI) flags.push('--no-sandbox'); // runner na Ubuntu omezuje sandbox Chromu
  const chrome = spawn(chromePath(), [...flags, 'about:blank'], { stdio: 'ignore' });
  let chromeFailed = null;
  chrome.once('error', (e) => { chromeFailed = e; });
  let ws;
  for (let i = 0; i < 100 && !ws; i++) {
    if (chromeFailed) break;
    try {
      const devPort = readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim();
      ws = (await (await fetch(`http://127.0.0.1:${devPort}/json`)).json()).find((x) => x.type === 'page')?.webSocketDebuggerUrl;
    } catch { /* Chrome ještě startuje */ }
    if (!ws) await sleep(200);
  }
  if (!ws) { srv.kill(); chrome.kill(); throw new Error(`Chrome se nespustil (${chromePath()})${chromeFailed ? ': ' + chromeFailed.message : ''}`); }

  const sock = new WebSocket(ws);
  await new Promise((r) => sock.addEventListener('open', r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  sock.addEventListener('message', (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); return; }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
    if (d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') errors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
  });
  const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); sock.send(JSON.stringify({ id: i, method, params })); });
  const js = async (expr) => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text || 'chyba skriptu');
    return r.result?.result?.value;
  };
  const shot = async (file) => {
    const r = await cdp('Page.captureScreenshot', { format: 'png' });
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, Buffer.from(r.result.data, 'base64'));
  };
  const KEYS = { Tab: 9, Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, ' ': 32 };
  /** Stisk klávesy (mods: 2 = Ctrl, 8 = Shift). */
  const key = async (k, mods = 0) => {
    const p = { key: k, code: k === ' ' ? 'Space' : k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: KEYS[k] ?? k.toUpperCase().charCodeAt(0), modifiers: mods };
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...p, text: k === 'Enter' ? '\r' : k === ' ' ? ' ' : undefined });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...p });
  };
  const insertText = (text) => cdp('Input.insertText', { text });
  const viewport = (w, h) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  /** Otevře aplikaci s klíčem a počká, až je načtená (seznam účtů ze serveru). */
  const open = async (wait = 3000) => {
    await cdp('Page.navigate', { url: 'about:blank' });
    await sleep(200);
    await cdp('Page.navigate', { url: `http://127.0.0.1:${port}/#t=${token}` });
    await sleep(wait);
  };

  await cdp('Runtime.enable');
  if (bypassCsp) await cdp('Page.setBypassCSP', { enabled: true });
  await viewport(width, height);
  const close = async () => {
    try { sock.close(); } catch { }
    chrome.kill(); srv.kill();
    await sleep(800);
    try { rmSync(tmp, { recursive: true, force: true }); } catch { /* Chrome může profil ještě chvíli držet */ }
  };
  return { port, token, tmp, project, cdp, js, shot, key, insertText, viewport, open, errors, close };
}
