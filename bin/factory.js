#!/usr/bin/env node
// The factory CLI: it only dispatches. Each command is `(args, { cwd, env, out, err }) => exit code`.
import { beforePr } from '../src/before-pr.js';
import { doctorCommand } from '../src/doctor.js';
import { AXES, reviewCommand } from '../src/review.js';
import { readinessCommand } from '../src/readiness.js';
import { roles } from '../src/roles.js';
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
  readiness [--quick]
                     report what this project lacks for agents to build good code, most limiting first, and exit 0;
                     it runs check, test one and coverage once each, and asks gh for the default branch's ruleset;
                     --quick runs none of them`;

const COMMANDS = { doctor: doctorCommand, roles, 'before-pr': beforePr, 'find-shadowed': findShadowed, review: reviewCommand, readiness: readinessCommand };

const [command, ...args] = process.argv.slice(2);
const io = { cwd: process.cwd(), env: process.env, out: (s) => process.stdout.write(s), err: (s) => process.stderr.write(s) };

if (Object.hasOwn(COMMANDS, command)) {
  process.exitCode = COMMANDS[command](args, io);
} else if (!command || ['help', '-h', '--help'].includes(command)) {
  console.log(USAGE);
} else {
  console.error(`unknown command: ${command}\n\n${USAGE}`);
  process.exitCode = 2;
}
