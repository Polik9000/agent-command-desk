// axe-core pro kontrolu přístupnosti (jen pro testy, do aplikace se nedostane). Pevná verze; stáhne se jednou
// přes `npm pack` (jen tarball, bez instalačních skriptů) do .test-state/axe/ a dál se bere odtud.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, copyFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { root } from './browser.mjs';

export const AXE_VERSION = '4.10.2';

/** Zdrojový kód axe.min.js (stáhne ho, když v .test-state/axe/ ještě není). */
export function axeSource() {
  const dir = path.join(root, '.test-state', 'axe');
  const file = path.join(dir, `axe-core-${AXE_VERSION}.min.js`);
  if (!existsSync(file)) {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'acd-axe-'));
    try {
      // npm: přes `npm run` je známá cesta k npm-cli.js (spustí ho node), jinak npm z PATH (na Windows přes cmd).
      const args = ['pack', `axe-core@${AXE_VERSION}`, '--silent', '--ignore-scripts'];
      const [cmd, cmdArgs] = process.env.npm_execpath ? [process.execPath, [process.env.npm_execpath, ...args]]
        : process.platform === 'win32' ? [process.env.ComSpec || 'cmd.exe', ['/d', '/c', 'npm', ...args]] : ['npm', args];
      const out = execFileSync(cmd, cmdArgs, { cwd: tmp, encoding: 'utf8' }).trim().split(/\r?\n/).pop();
      execFileSync('tar', ['-xzf', out], { cwd: tmp });
      mkdirSync(dir, { recursive: true });
      copyFileSync(path.join(tmp, 'package', 'axe.min.js'), file);
    } finally { rmSync(tmp, { recursive: true, force: true }); }
  }
  return readFileSync(file, 'utf8');
}

/** Výraz pro Runtime.evaluate: spustí axe (WCAG 2.0–2.2 A/AA + best-practice) a vrátí porušení ve zkrácené podobě. */
export const AXE_RUN = `axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })
  .then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help,
    nodes: v.nodes.slice(0, 6).map((n) => n.target.join(' ') + (n.any?.[0]?.message ? ' :: ' + n.any[0].message.slice(0, 140) : '')) })))`;
