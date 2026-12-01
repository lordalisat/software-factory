#!/usr/bin/env node
// The agent trial (spec decision 21): before a release, one small change goes through `build` and `open-pr` to a PR
// in a scratch repo with each supported agent. The release notes record the result per agent, and a supported
// agent that failed blocks the release. RELEASING.md says how to run it.
//
//   node scripts/agent-trial.js run --repo <scratch checkout> [--base <ref>] [<agent>…]
//       try each agent (every supported one by default) and record its result in RELEASE-NOTES.md
//   node scripts/agent-trial.js verdict
//       exit 1, naming why, unless RELEASE-NOTES.md shows this release may go out
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { AGENT_NAMES } from '../src/headless.js';

/** The release notes, at this repo's root. */
export const NOTES = 'RELEASE-NOTES.md';

/** Each trial line in `version`'s section of release notes `text`: `{ agent, result, note }`, the last line per agent winning. */
function results(text, version) {
  const section = text.split(/^(?=## )/m).find((s) => s.startsWith(`## v${version}\n`));
  if (section === undefined) return undefined;
  const lines = [...section.matchAll(/^- ([\w-]+): (pass|fail)(?: — (.*))?$/gm)];
  return new Map(lines.map(([, agent, result, note = '']) => [agent, { result, note: note.trim() }]));
}

/**
 * Why release `version` can't go out, given release notes `text` and the `supported` agents: one line per problem,
 * none when every supported agent passed its trial and any agent that failed has left the list with a note.
 */
export function verdict(text, version, supported) {
  const recorded = results(text, version);
  if (!recorded) return [`${NOTES} has no ## v${version} section: run the agent trial`];
  const problems = supported.map((agent) => {
    const { result, note } = recorded.get(agent) ?? {};
    if (!result) return `${agent} has no trial result for v${version}: run its trial`;
    if (result === 'fail') return `${agent} failed its trial (${note}): fix it and run its trial again, or take it off the supported list with a note`;
  });
  const left = [...recorded].filter(([agent, { result, note }]) => result === 'fail' && !note && !supported.includes(agent));
  return [
    ...problems.filter(Boolean),
    ...left.map(([agent]) => `${agent} failed its trial and left the supported list without a note: say why in its line`),
  ];
}

/** What each agent is handed: the scratch repo's one small change, through `build` and then `open-pr`. */
export const PROMPT =
  'This is the factory release trial. Use the build skill to build the ready tickets of the spec in .scratch/trial/ ' +
  'as one batch, then use the open-pr skill to open its PR. Stop when the PR is open.';

/** How each supported agent starts an interactive session already handed `prompt`. */
const INTERACTIVE = {
  'claude-code': (prompt) => ['claude', [prompt]],
  codex: (prompt) => ['codex', [prompt]],
  opencode: (prompt) => ['opencode', ['--prompt', prompt]],
  pi: (prompt) => ['pi', [prompt]],
};

/**
 * Try `agent` on release candidate `version` in scratch checkout `repo`: branch `trial/v<version>-<agent>` from
 * `base`, start the agent with the trial's prompt for a person to drive, and when its session ends check what can be
 * checked without one: the doctor passes, the before-PR results for HEAD passed, and a PR exists for the branch.
 * `factory` is this checkout's CLI; `run(program, args, { cwd, interactive })` returns `{ status, stdout, error }`.
 * Returns `{ agent, result: 'pass' | 'fail', note }`, the note naming the candidate and the PR or what failed.
 */
export function trial(agent, { repo, base, version, run, factory }) {
  const branch = `trial/v${version}-${agent}`;
  const done = (failed, pr) => ({ agent, result: failed.length ? 'fail' : 'pass', note: [`v${version}`, ...(failed.length ? [failed.join('; ')] : [pr])].join(', ') });
  if (run('git', ['switch', '-c', branch, base], { cwd: repo }).status !== 0) return done([`couldn't create ${branch} from ${base}`]);
  const [program, args] = INTERACTIVE[agent](PROMPT);
  const session = run(program, args, { cwd: repo, interactive: true });
  if (session.error === 'ENOENT') return done([`${program} is not installed`]);
  const doctor = run(process.execPath, [factory, 'doctor'], { cwd: repo });
  const beforePr = run(process.execPath, [factory, 'before-pr', 'show'], { cwd: repo });
  const pr = run('gh', ['pr', 'view', branch, '--json', 'url', '--jq', '.url'], { cwd: repo });
  const failed = [
    doctor.status !== 0 && 'the doctor fails',
    beforePr.status !== 0 && "HEAD's before-PR results didn't pass",
    (pr.status !== 0 || !pr.stdout.trim()) && `no PR for ${branch}`,
  ].filter(Boolean);
  return done(failed, pr.stdout?.trim());
}

/** Release notes `text` with `{ agent, result, note }` recorded in `version`'s section, replacing the agent's earlier line. */
export function record(text, version, { agent, result, note }) {
  const line = `- ${agent}: ${result} — ${note}`;
  const sections = text.split(/^(?=## )/m);
  const at = sections.findIndex((s) => s.startsWith(`## v${version}\n`));
  if (at < 0) {
    const first = sections.findIndex((s) => s.startsWith('## '));
    const fresh = `## v${version}\n\n### Agent trial\n\n${line}\n\n`;
    if (first < 0) return `${text.trimEnd()}\n\n${fresh.trimEnd()}\n`;
    sections.splice(first, 0, fresh);
    return sections.join('');
  }
  const section = sections[at];
  const own = new RegExp(`^- ${agent}: (?:pass|fail|pending).*$`, 'm');
  const last = [...section.matchAll(/^- [\w-]+: (?:pass|fail|pending).*$/gm)].at(-1);
  const end = last && last.index + last[0].length;
  sections[at] = own.test(section)
    ? section.replace(own, line)
    : last
      ? `${section.slice(0, end)}\n${line}${section.slice(end)}`
      : section.replace(/^.*\n\n?/, (heading) => `${heading.trimEnd()}\n\n### Agent trial\n\n${line}\n\n`);
  return sections.join('');
}

/** Runs `program` in `cwd`: on the terminal when `interactive`, otherwise capturing its output. */
const spawnRun = (program, args, { cwd, interactive }) => {
  const done = spawnSync(program, args, { cwd, encoding: 'utf8', stdio: interactive ? 'inherit' : ['ignore', 'pipe', 'inherit'] });
  return { status: done.status, stdout: done.stdout ?? '', error: done.error?.code };
};

function main([command, ...argv]) {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const notes = `${root}${NOTES}`;
  const version = JSON.parse(readFileSync(`${root}package.json`, 'utf8')).version;
  const release = version.replace(/-rc\.\d+$/, '');
  if (command === 'verdict') {
    const problems = verdict(readFileSync(notes, 'utf8'), release, AGENT_NAMES);
    for (const problem of problems) console.error(`✗ ${problem}`);
    if (!problems.length) console.log(`✓ every supported agent passed its trial for v${release}`);
    return problems.length ? 1 : 0;
  }
  if (command !== 'run') {
    console.error('usage: agent-trial.js run --repo <scratch checkout> [--base <ref>] [<agent>…] | verdict');
    return 2;
  }
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: { repo: { type: 'string' }, base: { type: 'string', default: 'origin/HEAD' } } });
  const unknown = positionals.filter((agent) => !AGENT_NAMES.includes(agent));
  if (!values.repo || unknown.length) {
    console.error(values.repo ? `not a supported agent: ${unknown.join(', ')} (${AGENT_NAMES.join(', ')})` : 'name the scratch checkout with --repo');
    return 2;
  }
  let failed = 0;
  for (const agent of positionals.length ? positionals : AGENT_NAMES) {
    console.log(`\n${agent}: hand over to ${agent}; end its session once the PR is open, or once it has failed`);
    const result = trial(agent, { repo: values.repo, base: values.base, version, run: spawnRun, factory: `${root}bin/factory.js` });
    writeFileSync(notes, record(readFileSync(notes, 'utf8'), release, result));
    console.log(`- ${agent}: ${result.result} — ${result.note}`);
    if (result.result === 'fail') failed++;
  }
  console.log(`\nrecorded in ${NOTES}; add to a line what a person saw that the checks can't`);
  return failed ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exitCode = main(process.argv.slice(2));
