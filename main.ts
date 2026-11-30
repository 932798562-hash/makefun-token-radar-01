// Token Launch Radar: a make.fun token-radar-01 entry (Node 22, standard library only).
//
// Reads a sealed DefiLlama snapshot (default /input/snapshot.json, or --input <file|dir>),
// ranks every protocol that has traction but no token yet by the implied value of the
// token it has not launched, and writes a small static dashboard the judge can open:
//
//   board.json    the ranked board: one row per pre-token protocol, with a farm plan
//   data.js       the same radar as a window global for the dashboard
//   dashboard/    the page itself (index.html, app.css, app.js)
//   screenshots/  three stills of the page: board, detail, filtered
//   dossier.json  written last, with the vendored library, from what is on disk
//
// The output directory is --output, else $MAKEFUN_OUTPUT_DIR, else /output.
// The program is deterministic: same snapshot in, same bytes out.

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const root = fileURLToPath(new URL('.', import.meta.url));

// The grader's caps for the dossier: the text cap shapes the bytes, the rest only refuse.
const DOSSIER_CAPS = {
  text_max_bytes: 65536,
  screenshots: { max: 4, max_bytes: 524288 },
  dashboard: { max_files: 400, max_bytes: 4194304 },
};
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** One --flag's value from argv, in either `--flag value` or `--flag=value` form. */
function flagValue(name: string): string | undefined {
  const prefix = `--${name}=`;
  for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i]!;
    if (a === `--${name}`) return process.argv[i + 1];
    if (a.startsWith(prefix)) return a.slice(prefix.length);
  }
  return undefined;
}

function fail(message: string, code: number): never {
  process.stderr.write(`token-radar: ${message}\n`);
  process.exit(code);
}

// ---- read the snapshot

const inputArg = flagValue('input') ?? '/input';
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  fail(`no snapshot at ${inputFile} (pass --input <snapshot.json|dir>)`, 2);
}
const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));

// ---- run the model and hold the board to its own gate before writing anything

const { board, radar } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  fail(`the board fails its self-check: ${issue}`, 1);
}

// ---- write the outputs

const out = flagValue('output') ?? process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy a directory tree of plain files, skipping dotfiles and dot-directories. */
function copyTree(from: string, to: string): string[] {
  const copied: string[] = [];
  if (!existsSync(from)) return copied;
  const walk = (src: string, dst: string, rel: string): void => {
    mkdirSync(dst, { recursive: true });
    for (const name of readdirSync(src)) {
      if (name.startsWith('.')) continue;
      const s = join(src, name);
      const d = join(dst, name);
      const r = rel === '' ? name : `${rel}/${name}`;
      const st = statSync(s);
      if (st.isDirectory()) walk(s, d, r);
      else if (st.isFile()) {
        copyFileSync(s, d);
        copied.push(r);
      }
    }
  };
  walk(from, to, '');
  return copied;
}

const dashFiles = copyTree(join(root, 'dashboard'), join(out, 'dashboard'));
const shots = copyTree(join(root, 'screenshots'), join(out, 'screenshots'));
const goodShots = shots.filter((name) => SHOT_NAME.test(name));
if (goodShots.length < 3) {
  fail(`screenshots/ must hold at least 3 images with plain names; found ${goodShots.length}`, 1);
}
if (goodShots.length !== shots.length) {
  fail(`screenshots/ holds a name a dossier refuses: ${shots.find((n) => !SHOT_NAME.test(n))}`, 1);
}

// ---- the dossier goes last: it summarises the dashboard and screenshots on disk

writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, DOSSIER_CAPS),
);

process.stdout.write(
  `token-radar: snapshot of ${snapshot.as_of}: ${radar.counts.protocols} protocols, ` +
    `${radar.counts.ranked} ranked of ${radar.counts.pre_token} pre-token, ${radar.counts.tokenized} already trading, ` +
    `watchlist ${radar.counts.watchlist}/${snapshot.watchlist.length} covered\n` +
    `token-radar: wrote board.json (${board.length} rows), data.js, dashboard/ (${dashFiles.length} files), ` +
    `screenshots/ (${shots.length} images) and dossier.json to ${out}\n`,
);
