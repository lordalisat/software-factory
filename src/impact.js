// The impact label (spec decision 28): low, medium or high, with its reason, recorded with the before-PR results.
// The agent judges the label; this weighs the branch's diff against the default branch (its size, and the paths
// it touches: auth, migrations, CI, the manifest) and the coverage of its changed lines where the run contract
// has `coverage`, and raises the agent's label to medium when any of those says it can't be low.
// Nothing merges on it: the labels are the evidence auto-merge would need (Later).

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MANIFEST, readManifest } from './manifest.js';

export const LABELS = ['low', 'medium', 'high'];

/** Changed lines above this make a diff large, so never low. */
const LARGE = 400;
/** Changed lines covered below this share make the change never low. */
const COVERED = 0.5;

/** The kinds of path that make a change never low: a name, and whether a path is one. */
const SENSITIVE = [
  ['CI', (p) => /^\.github\/(workflows|actions)\//.test(p) || /^(\.gitlab-ci\.yml|\.circleci\/|azure-pipelines\.yml|Jenkinsfile$)/.test(p)],
  ['a migration', (p) => p.split('/').some((part) => /^migrations?$/i.test(part)) || p.includes('db/migrate/')],
  ['auth', (p) => p.split('/').some((part) => /auth/i.test(part))],
  ['the manifest', (p) => p === MANIFEST],
];

/**
 * The recorded impact for `judged`, the agent's `{ label, reason }`, on the repo at `top`:
 * `{ label, section }`, the label after weighing and the `## Impact` section's body, label line first.
 * `git(args)` returns git's stdout in the repo.
 */
export function impact(judged, { top, git }) {
  const diff = parseDiff(git(['diff', '--unified=0', '--no-color', '--no-ext-diff', 'origin/HEAD...HEAD']));
  const coverage = coverageOf(diff, top);

  const size = diff.added + diff.removed;
  const files = diff.files.length;
  const touched = SENSITIVE.map(([kind, is]) => [kind, diff.files.map((f) => f.path).filter(is)]).filter(([, paths]) => paths.length);
  const raisers = [
    ...touched.map(([kind, paths]) => `it touches ${kind} (${paths.join(', ')})`),
    ...(size > LARGE ? [`it changes ${size} lines, more than ${LARGE}`] : []),
    ...(coverage.share !== undefined && coverage.share < COVERED ? [`only ${percent(coverage.share)} of its changed lines are covered`] : []),
  ];

  const raised = judged.label === 'low' && raisers.length;
  const label = raised ? 'medium' : judged.label;
  const signals = [
    ...(raised ? [`Raised from low: ${raisers.join('; ')}.`] : []),
    `Size: ${size} lines changed in ${files} file${files === 1 ? '' : 's'}.`,
    `Paths: ${touched.length ? touched.map(([kind, paths]) => `${kind} (${paths.join(', ')})`).join('; ') : 'no auth, migration, CI or manifest paths'}.`,
    `Coverage: ${coverage.says}.`,
  ];
  const section = [`impact: ${label}`, judged.reason, signals.map((s) => `- ${s}`).join('\n')].filter(Boolean).join('\n\n');
  return { label, section };
}

/** The files a `git diff --unified=0` changes, each `{ path, lines }` with its added line numbers, and the lines added and removed. */
function parseDiff(text) {
  const files = [];
  let added = 0;
  let removed = 0;
  let file;
  for (const line of text.split('\n')) {
    const header = line.match(/^diff --git a\/(.*) b\/(.*)$/);
    const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (header) files.push((file = { path: header[2], lines: [] }));
    else if (hunk && file) {
      const [start, count = 1] = [Number(hunk[1]), Number(hunk[2] ?? 1)];
      for (let n = start; n < start + count; n++) file.lines.push(n);
    } else if (/^\+(?!\+\+ )/.test(line)) added++;
    else if (/^-(?!-- )/.test(line)) removed++;
  }
  return { files, added, removed };
}

/**
 * The coverage of `diff`'s changed lines: `{ says, share }`, share undefined when it isn't known.
 * It reads the report the run contract's `coverage` role names, as it is on disk: the checkpoint runs the command first.
 */
function coverageOf(diff, top) {
  const coverage = readManifest(top).manifest?.run?.coverage;
  if (!coverage?.report || !coverage.command) return { says: "not known; the run contract has no `coverage` role" };
  const at = join(top, coverage.report);
  if (!existsSync(at)) return { says: `not known; ${coverage.report} isn't there: run ${coverage.command} before recording` };

  const hits = parseReport(readFileSync(at, 'utf8'));
  const sameFile = (reported, changed) => reported === changed || reported.endsWith(`/${changed}`) || changed.endsWith(`/${reported}`);
  let coverable = 0;
  let covered = 0;
  for (const { path, lines } of diff.files) {
    const reported = [...hits.keys()].find((r) => sameFile(r, path));
    for (const n of reported ? lines : []) {
      const count = hits.get(reported).get(n);
      if (count === undefined) continue;
      coverable++;
      if (count > 0) covered++;
    }
  }
  if (!coverable) return { says: `no changed line is in ${coverage.report}` };
  const share = covered / coverable;
  return { share, says: `${covered} of ${coverable} changed lines covered (${percent(share)}), from ${coverage.report}` };
}

const percent = (share) => `${Math.round(share * 100)}%`;

/** An lcov or Cobertura report's hits: a Map of reported path to a Map of line number to hit count. */
function parseReport(text) {
  const hits = new Map();
  const lines = (path) => hits.get(path) ?? hits.set(path, new Map()).get(path);
  if (text.trimStart().startsWith('<')) {
    for (const [, path, body] of text.matchAll(/<class\b[^>]*\bfilename="([^"]+)"[^>]*>([\s\S]*?)<\/class>/g)) {
      for (const [, n, count] of body.matchAll(/<line\b[^>]*\bnumber="(\d+)"[^>]*\bhits="(\d+)"/g)) lines(path).set(Number(n), Number(count));
    }
    return hits;
  }
  let current;
  for (const line of text.split('\n')) {
    const source = line.match(/^SF:(.*)$/);
    const data = line.match(/^DA:(\d+),(\d+)/);
    if (source) current = lines(source[1].trim());
    else if (data && current) current.set(Number(data[1]), Number(data[2]));
  }
  return hits;
}
