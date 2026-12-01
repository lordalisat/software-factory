#!/usr/bin/env node
import { doctor } from '../src/doctor.js';
import { parseArgs } from 'node:util';
import { MANIFEST, readManifest, sectionValid, validate } from '../src/manifest.js';
import { thisRelease } from '../src/release.js';
import { beforePr } from '../src/before-pr.js';
import { AXES, review } from '../src/review.js';
import { shadowingProblems } from '../src/shadowing.js';

const USAGE = `usage: factory <command>

commands:
  doctor [--session-start]
                     verify this project's structure against its pinned release, one line per conformance rule;
                     --session-start prints only failures and warnings, as session hook JSON, and always exits 0
  roles              print the skill filling each of the factory's roles, from this release's template of the manifest's pack
  before-pr record <results-file> | show [--json] | carry <path>…
                     record the before-PR checkpoint's results for HEAD; show HEAD's, exiting 1 unless they passed
                     (--json: parsed, as open-pr's open.js reads them);
                     carry the last passing results over a commit that changes only the given paths (close's)
  find-shadowed <skill>…
                     name each given skill a personal skills folder shadows; exits 1 if any is
  review <axis> [<spec-path>] [--agent <agent>] [--base <ref>]
                     run one review (${Object.keys(AXES).join(', ')}) in a fresh headless agent session`;

const MARKS = { pass: '✓', fail: '✗', warn: '!', skip: '-', excused: '~' };

const [command, ...args] = process.argv.slice(2);

if (command === 'doctor') {
  const results = doctor(process.cwd());
  const failed = results.some((r) => r.status === 'fail');
  const lines = results.flatMap(({ rule, status, reason, problems }) => {
    if (status === 'skip') return [`${MARKS.skip} ${rule}: skipped`];
    if (status === 'excused') return [`${MARKS.excused} ${rule}: excused, ${reason}`];
    if (!problems.length) return [`${MARKS[status]} ${rule}`];
    return problems.map(({ message, fix }) => `${MARKS[status]} ${rule}: ${message}\n    fix: ${fix}`);
  });
  if (args.includes('--session-start')) {
    // For the agents' session hooks (spec decision 14): only failures and warnings, as the JSON Claude Code's and
    // Codex's SessionStart hooks read. The person sees systemMessage, the agent additionalContext.
    // It exits 0 whatever the doctor finds, so it never blocks the session; CI is the enforcement.
    const report = lines.filter((line) => line.startsWith(MARKS.fail) || line.startsWith(MARKS.warn)).join('\n');
    if (report) {
      const summary = failed ? 'this project fails a conformance rule, so CI will too' : 'warnings';
      const output = {
        systemMessage: `factory doctor: ${summary}\n${report}`,
        hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `At session start, factory doctor reported:\n${report}` },
      };
      console.log(JSON.stringify(output));
    }
  } else {
    for (const line of lines) console.log(line);
    process.exitCode = failed ? 1 : 0;
  }
} else if (command === 'roles') {
  // build reads the roles here, so they come from the pinned release's pack template, never a pack's paths (ADR 0005).
  const { manifest } = readManifest(process.cwd());
  if (!manifest || !sectionValid(validate(manifest), 'pack')) {
    console.error(`${MANIFEST} names no pack this release has; run factory doctor for the fix`);
    process.exitCode = 1;
  } else {
    for (const [role, skill] of Object.entries(thisRelease().packs[manifest.pack].roles)) console.log(`${role}: ${skill}`);
  }
} else if (command === 'before-pr') {
  process.exitCode = beforePr(args, { cwd: process.cwd(), out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) });
} else if (command === 'find-shadowed') {
  if (!args.length) {
    console.error('usage: factory find-shadowed <skill>...');
    process.exitCode = 2;
  } else {
    const problems = shadowingProblems(args);
    for (const { message, fix } of problems) console.log(`${message}\n    fix: ${fix}`);
    process.exitCode = problems.length ? 1 : 0;
  }
} else if (command === 'review') {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { agent: { type: 'string' }, base: { type: 'string' } } });
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    process.exit(2);
  }
  const [axis, spec] = parsed.positionals;
  process.exitCode = review(
    { axis, spec, ...parsed.values },
    { cwd: process.cwd(), env: process.env, out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) },
  );
} else if (!command || ['help', '-h', '--help'].includes(command)) {
  console.log(USAGE);
} else {
  console.error(`unknown command: ${command}\n\n${USAGE}`);
  process.exitCode = 2;
}
