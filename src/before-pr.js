// `factory before-pr`: the before-PR checkpoint's results, recorded against the commit they ran on (spec decisions 8, 9).
// `build` records every cycle's results; `open-pr` shows HEAD's and opens a PR only when they passed.
// This is the only module that reads or writes the results format: `show --json` hands it on parsed, so
// open.js never parses it. They live in `.factory/before-pr/<commit>.md` at the repo's root, beside a `.gitignore` that ignores the folder.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail as failWith } from './fail.js';

/** The sections a results file must have: the check, then each review's heading as its skill reports it. */
const SECTIONS = ['Check', 'Standards', 'Spec', 'Experience', 'Security'];

export const USAGE = `usage: factory before-pr record <results-file>
       factory before-pr show [--json]
       factory before-pr carry <path>...`;

/**
 * The parts of results `text`: its verdict, the commit it's for, and its spec, a single path or null for `spec: none`.
 * A part the text lacks is undefined.
 */
function parse(text) {
  const line = (pattern) => text.match(pattern)?.[1];
  const spec = line(/^spec: (\S+)$/m);
  return {
    verdict: line(/^before-pr: (pass|fail)(?:\n|$)/),
    commit: line(/^commit: (\S+)$/m),
    spec: spec === 'none' ? null : spec,
  };
}

const realGit = (cwd) => (args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * Run `factory before-pr <args>`. Returns the exit code; writes through `out` and `err`.
 * `git(args)` returns git's stdout in the repo; it defaults to the real git in `cwd`.
 */
export function beforePr([command, ...args], { cwd, git = realGit(cwd), out, err }) {
  const fail = (message, code) => failWith(err, message, code);
  if (!['record', 'show', 'carry'].includes(command) || (command === 'record' && args.length !== 1) ||
    (command === 'show' && args.some((a) => a !== '--json')) || (command === 'carry' && !args.length)) {
    return fail(USAGE, 2);
  }
  try {
    return run(command, args, { git, out, fail });
  } catch (error) {
    return fail(`git failed: ${`${error.stderr ?? ''}`.trim() || error.message}`);
  }
}

function run(command, args, { git, out, fail }) {
  const folder = join(git(['rev-parse', '--show-toplevel']).trim(), '.factory', 'before-pr');
  const file = (commit) => join(folder, `${commit}.md`);
  const read = (commit) => (existsSync(file(commit)) ? readFileSync(file(commit), 'utf8') : undefined);
  const write = (commit, text) => {
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, '..', '.gitignore'), '*\n');
    writeFileSync(file(commit), text);
  };
  const passed = (text) => parse(text).verdict === 'pass';

  if (git(['status', '--porcelain', '--untracked-files=no']).trim()) {
    return fail("there are uncommitted changes, so the checkpoint didn't run on a commit: commit them, then run the before-PR checkpoint");
  }
  const [head, ...earlier] = git(['rev-list', 'HEAD']).trim().split('\n');
  const latest = earlier.find((commit) => read(commit));

  if (command === 'record') {
    const text = readFileSync(args[0], 'utf8');
    const [verdict, ...rest] = text.split('\n');
    const parts = parse(text);
    const missing = [
      ...(parts.verdict ? [] : ['a first line "before-pr: pass | fail"']),
      ...(parts.spec !== undefined ? [] : ['a "spec: <spec path | none>" line, one path without spaces']),
      ...SECTIONS.filter((s) => !new RegExp(`^## ${s}$`, 'm').test(text)).map((s) => `a "## ${s}" section`),
    ];
    if (missing.length) return fail(`${args[0]} isn't before-PR results; it needs ${missing.join(', ')}`);
    write(head, [verdict, `commit: ${head}`, ...rest].join('\n'));
    out(`${verdict} recorded for ${head}\n`);
    return 0;
  }

  if (command === 'show') {
    const text = read(head);
    if (!text) {
      const since = latest ? `; the latest are for ${latest}, ${earlier.indexOf(latest) + 1} commit(s) back` : '';
      return fail(`no before-PR results for HEAD ${head}${since}: run the before-PR checkpoint`);
    }
    out(args.includes('--json') ? `${JSON.stringify({ ...parse(text), passed: passed(text), text })}\n` : text);
    return passed(text) ? 0 : fail(`the before-PR checkpoint failed on HEAD ${head}: fix its findings and run it again`);
  }

  // carry: close's commit changes only the files close changed, so the results of the commit before carry over.
  if (read(head)) return fail(`HEAD ${head} has its own before-PR results; there's nothing to carry`);
  if (!latest || !passed(read(latest))) {
    return fail(`no passing before-PR results to carry to HEAD ${head}: run the before-PR checkpoint`);
  }
  const covered = (path) => args.some((given) => path === given || path.startsWith(`${given.replace(/\/$/, '')}/`));
  const changed = git(['diff', '--name-only', latest, 'HEAD']).trim().split('\n').filter(Boolean);
  const others = changed.filter((path) => !covered(path));
  if (others.length) {
    return fail(`since ${latest}, HEAD also changes ${others.join(', ')}, which close didn't: run the before-PR checkpoint`);
  }
  write(head, read(latest).replace(/^commit: .*$/m, `commit: ${head}\ncarried from ${latest}, close changed ${changed.join(', ')}`));
  out(`before-pr: pass carried from ${latest} to ${head}\n`);
  return 0;
}
