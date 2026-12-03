#!/usr/bin/env node
// Open the PR for HEAD (spec decision 9), or update an open PR's evidence (decision 10, for babysit):
//   open.js [--title <title>] --body <draft.md> --results <results.json> [--closing <closing-lines file>]
//   open.js --edit <PR> --results <results.json>
// The results are what `factory before-pr show --json` printed: the CLI owns their format, so this reads
// only its fields, never the results' lines.
// The draft is the repo's PR template with its prose filled in. open.js fills two sections and leaves
// the rest as written: `## Evidence` gets the before-PR results, which must have passed on HEAD, and
// `## Batch` gets a `Spec:` line (none when the results' spec is none) and close's lines, copied;
// with neither, the section is dropped.
// A section the draft lacks is appended. It writes the body back into the draft, then runs
// `gh pr create`, or, when the branch already has an open PR (such as the PR that set the factory up),
// `gh pr edit` on it: the body, and the title only when --title is given. A new PR needs --title.
// It reads HEAD from git and does nothing else with the branch.
// With --edit it replaces only `## Evidence` in the PR's current body, with passing results for the
// PR's head commit, and runs `gh pr edit`. It doesn't call git.
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';

const USAGE = `usage: open.js [--title <title>] --body <draft.md> --results <results.json> [--closing <file>]
       open.js --edit <PR> --results <results.json>`;
const fail = (message, code = 1) => {
  console.error(message);
  process.exit(code);
};

let values;
try {
  ({ values } = parseArgs({
    options: { title: { type: 'string' }, body: { type: 'string' }, results: { type: 'string' }, closing: { type: 'string' }, edit: { type: 'string' } },
  }));
} catch (error) {
  fail(`${error.message}\n${USAGE}`, 2);
}
const { title, body: draft, results: resultsFile, closing: closingFile, edit: pr } = values;
if (!resultsFile || (pr ? title || draft || closingFile : !draft)) fail(USAGE, 2);

let results;
try {
  results = JSON.parse(readFileSync(resultsFile, 'utf8'));
} catch {
  fail(`${resultsFile} isn't what \`factory before-pr show --json\` prints: save its output and pass that`);
}
const { commit, spec, passed, environment } = results;
// The results' own headings go one level down, so they sit inside `## Evidence`. Results recorded before the
// Environment section existed (`environment: null`) say so, rather than leave the reader to notice it's missing.
const recorded = results.text.trim().replace(/^(#+ )/gm, '#$1');
const evidence = environment === null ? `${recorded}\n\n### Environment\n\nNot recorded: these results predate the Environment section.` : recorded;

/** Replace the content of `## <heading>` up to the next `## ` heading, or append the section; drop it when `content` is empty. */
function section(text, heading, content) {
  const at = new RegExp(`^## ${heading}[ \\t]*\\n[\\s\\S]*?(?=^## |(?![\\s\\S]))`, 'm');
  const filled = content ? `## ${heading}\n\n${content}\n\n` : '';
  if (at.test(text)) return text.replace(at, () => filled);
  return filled ? `${text.trimEnd()}\n\n${filled}` : text;
}

/** Refuse results that aren't for `head` or didn't pass. `where` names the head, such as "HEAD" or "PR 7's head". */
function requirePassingFor(head, where, fix) {
  if (commit !== head) fail(`${resultsFile} holds before-PR results for ${commit ?? 'no commit'}, not ${where} ${head}: ${fix}`);
  if (!passed) fail(`the before-PR checkpoint failed on ${where} ${head}; only passing results open a PR or update its evidence`);
}

/** gh's stdout, or `{ why }` when it failed. */
function gh(args, input) {
  const run = spawnSync('gh', args, { input, encoding: 'utf8' });
  if (run.status === 0) return run.stdout;
  return { why: run.error ? 'gh is not available' : run.stderr.trim() || `gh exited ${run.status}` };
}

if (pr) {
  const viewed = gh(['pr', 'view', pr, '--json', 'body,headRefOid']);
  if (viewed.why) fail(`couldn't read PR ${pr} (${viewed.why})`);
  const { body: current, headRefOid: head } = JSON.parse(viewed);
  requirePassingFor(head, `PR ${pr}'s head`, 'push HEAD, or run the before-PR checkpoint on it');
  const edited = gh(['pr', 'edit', pr, '--body-file', '-'], `${section(current, 'Evidence', evidence).trimEnd()}\n`);
  if (edited.why) fail(`couldn't update PR ${pr}'s evidence (${edited.why})`);
  console.log(`PR ${pr}'s evidence is now the before-PR results for ${head}`);
  process.exit(0);
}

const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
requirePassingFor(head, 'HEAD', 'run the before-PR checkpoint on HEAD');

const closing = closingFile ? readFileSync(closingFile, 'utf8').trim() : '';
const batch = [spec ? `Spec: ${spec}` : '', closing].filter(Boolean).join('\n\n');

const body = `${section(section(readFileSync(draft, 'utf8'), 'Evidence', evidence), 'Batch', batch).trimEnd()}\n`;
writeFileSync(draft, body);

// The branch's open PR, when it has one, is the one to fill; `gh pr view` fails when the branch has none.
const viewed = gh(['pr', 'view', '--json', 'number,state,url']);
const open = viewed.why ? null : JSON.parse(viewed);
if (open?.state === 'OPEN') {
  const edited = gh(['pr', 'edit', `${open.number}`, ...(title ? ['--title', title] : []), '--body-file', '-'], body);
  if (edited.why) fail(`couldn't fill the branch's open PR ${open.number} (${edited.why}); the body is in ${draft}`);
  console.log(open.url);
  process.exit(0);
}

if (!title) fail(`the branch has no open PR, and a new one needs --title; the body is in ${draft}`, 2);
const created = gh(['pr', 'create', '--title', title, '--body-file', '-'], body);
if (created.why) fail(`couldn't open the PR (${created.why}); the body is in ${draft}`);
process.stdout.write(created);
