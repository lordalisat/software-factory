#!/usr/bin/env node
// Open the PR for HEAD (spec decision 9):
//   open.js --title <title> --body <draft.md> --results <results.md> [--closing <closing-lines file>]
// The draft is the repo's PR template with its prose filled in. open.js fills two sections and leaves
// the rest as written: `## Evidence` gets the before-PR results, which must have passed on HEAD, and
// `## Batch` gets a `Spec:` line (none when the results' spec is none) and close's lines, copied.
// A section the draft lacks is appended. It writes the body back into the draft, then runs
// `gh pr create`. It reads HEAD from git and does nothing else with the branch.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const USAGE = 'usage: open.js --title <title> --body <draft.md> --results <results.md> [--closing <file>]';
const fail = (message, code = 1) => {
  console.error(message);
  process.exit(code);
};

let values;
try {
  ({ values } = parseArgs({ options: { title: { type: 'string' }, body: { type: 'string' }, results: { type: 'string' }, closing: { type: 'string' } } }));
} catch (error) {
  fail(`${error.message}\n${USAGE}`, 2);
}
const { title, body: draft, results: resultsFile, closing: closingFile } = values;
if (!title || !draft || !resultsFile) fail(USAGE, 2);

const results = readFileSync(resultsFile, 'utf8').trim();
const commit = results.match(/^commit: (\S+)$/m)?.[1];
const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (commit !== head) {
  fail(`${resultsFile} holds before-PR results for ${commit ?? 'no commit'}, not HEAD ${head}: run the before-PR checkpoint on HEAD`);
}
if (!results.startsWith('before-pr: pass\n')) {
  fail(`the before-PR checkpoint failed on HEAD ${head}; a PR opens only on passing results`);
}

const spec = results.match(/^spec: (\S+)$/m)?.[1];
const closing = closingFile ? readFileSync(closingFile, 'utf8').trim() : '';

// The results' own headings go one level down, so they sit inside `## Evidence`.
const evidence = results.replace(/^(#+ )/gm, '#$1');
const batch = [spec && spec !== 'none' ? `Spec: ${spec}` : '', closing].filter(Boolean).join('\n\n');

/** Replace the content of `## <heading>` up to the next `## ` heading, or append the section. */
function section(text, heading, content) {
  const at = new RegExp(`^## ${heading}[ \\t]*\\n[\\s\\S]*?(?=^## |(?![\\s\\S]))`, 'm');
  const filled = `## ${heading}\n\n${content}\n\n`;
  return at.test(text) ? text.replace(at, () => filled) : `${text.trimEnd()}\n\n${filled}`;
}

let body = section(readFileSync(draft, 'utf8'), 'Evidence', evidence);
if (batch) body = section(body, 'Batch', batch);
body = `${body.trimEnd()}\n`;
writeFileSync(draft, body);

const gh = spawnSync('gh', ['pr', 'create', '--title', title, '--body-file', '-'], { input: body, encoding: 'utf8' });
if (gh.status !== 0) {
  const why = gh.error ? 'gh is not available' : gh.stderr.trim() || `gh exited ${gh.status}`;
  fail(`couldn't open the PR (${why}); the body is in ${draft}`);
}
process.stdout.write(gh.stdout);
