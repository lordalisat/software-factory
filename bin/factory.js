#!/usr/bin/env node
// The factory CLI: it only dispatches. Each command is `(args, { cwd, env, out, err }) => exit code`, or a promise of one.
import { beforePr } from '../src/before-pr.js';
import { doctorCommand } from '../src/doctor.js';
import { AXES, reviewCommand } from '../src/review.js';
import { roles } from '../src/roles.js';
import { run } from '../src/run.js';
import { findShadowed } from '../src/shadowing.js';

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
                     run one review (${Object.keys(AXES).join(', ')}) in a fresh headless agent session
  run <spec-path> [<item>…] [--parallel N]
                     build batches to PRs with no one at the keyboard: the pack's next-batch role plans the run, you
                     approve it once, then each batch runs build headless in Claude Code in a fresh container from the
                     project's devcontainer, N at a time (2 by default); with items, they are the one batch to build;
                     needs FACTORY_GITHUB_TOKEN and CLAUDE_CODE_OAUTH_TOKEN`;

const COMMANDS = { doctor: doctorCommand, roles, 'before-pr': beforePr, 'find-shadowed': findShadowed, review: reviewCommand, run };

const [command, ...args] = process.argv.slice(2);
const io = { cwd: process.cwd(), env: process.env, out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) };

if (Object.hasOwn(COMMANDS, command)) {
  process.exitCode = await COMMANDS[command](args, io);
} else if (!command || ['help', '-h', '--help'].includes(command)) {
  console.log(USAGE);
} else {
  console.error(`unknown command: ${command}\n\n${USAGE}`);
  process.exitCode = 2;
}
