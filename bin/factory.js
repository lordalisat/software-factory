#!/usr/bin/env node
// The factory CLI: it only dispatches. Each command is `(args, { cwd, env, out, err }) => exit code`, or a promise of one.
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline/promises';
import { beforePr } from '../src/before-pr.js';
import { cleanUp } from '../src/clean-up.js';
import { dev } from '../src/dev.js';
import { doctorCommand } from '../src/doctor.js';
import { init } from '../src/init.js';
import { AXES, reviewCommand } from '../src/review.js';
import { readinessCommand } from '../src/readiness.js';
import { retro } from '../src/retro.js';
import { roles } from '../src/roles.js';
import { answer, run } from '../src/run.js';
import { findShadowed } from '../src/shadowing.js';
import { upgrade } from '../src/upgrade.js';

const USAGE = `usage: factory <command>, or factory --version

commands:
  doctor [--session-start]
                     verify this project's structure against its pinned release, one line per conformance rule;
                     --session-start prints only failures and warnings, as session hook JSON, and always exits 0
  init [--pack <pack>] [--agents <agent>,…] [--ref <sha>] [-- <setup step arguments>]
                     prepare this project: the manifest, the pinned skills and the pack (with its setup step), each
                     agent's adapter, the CI workflow, the PR template and the devcontainer restore; it proposes the
                     ruleset and the upgrade token secret, and ends with the doctor; at a terminal it asks for each
                     choice no flag made (the agents, the pack when there's more than one, the pack's setup questions)
                     and shows them with the command that makes them without asking; elsewhere it asks nothing;
                     --ref pins the commit of the factory it runs from, not its release, to try a fix before its release
  upgrade [--ref <sha>]
                     run from a newer release, move this project to it: the manifest's release, the skills lock and the
                     CI workflow copies together, and each agent's adapter; it writes the upgrade PR's body, with
                     the notes of each release it crosses, to .factory/upgrade-pr.md, and ends with the doctor;
                     --ref moves it to the commit of the factory it runs from instead
  roles              print the skill filling each of the factory's roles, from this release's template of the manifest's pack
  before-pr record <results-file> | show [--json] | carry <path>…
                     record the before-PR checkpoint's results for HEAD; show HEAD's, exiting 1 unless they passed
                     (--json: parsed, as open-pr's open.js reads them);
                     carry the last passing results over a commit that changes only the given paths (close's)
  clean-up [--session] [-n]
                     after a merge, from any checkout: fetch, then remove each worktree whose branch is merged (into
                     the default branch, or by a merged PR), running run.serve-stop in it first, with its branch; keep
                     a locked or dirty one, saying why; delete merged branches gone on origin; prune; fast-forward the
                     default branch when it's checked out and clean; never deletes unmerged work or kills a process;
                     --session only runs run.serve-stop in this checkout; -n prints the plan and changes nothing
  dev [<command>…]   run a command in the project's devcontainer, starting it when it isn't running; with none, open the
                     container user's login shell (bash, else sh); from a worktree, in the main checkout's container
                     (found by its devcontainer.local_folder label), in the worktree's folder there; with Podman, it
                     maps the container's user to yours and builds without BuildKit
  find-shadowed <skill>…
                     name each given skill a personal skills folder shadows; exits 1 if any is
  review <axis> [<spec-path>] [--agent <agent>] [--base <ref>]
                     run one review (${Object.keys(AXES).join(', ')}) in a fresh headless agent session
  run <spec-path> [<item>…] [--parallel N]
                     build batches to PRs with no one at the keyboard: the pack's next-batch role plans the run, you
                     approve it once, then each batch runs build headless in Claude Code in a fresh container from the
                     project's devcontainer, N at a time (2 by default); with items, they are the one batch to build;
                     needs FACTORY_GITHUB_TOKEN and CLAUDE_CODE_OAUTH_TOKEN; a batch that asks a question is blocked
  run --resume [<run>] [--parallel N]
                     continue the batches the agent's usage limit paused, each from its journal in a fresh container
  answer <batch> [<answer>…]
                     resume a run's batch blocked on a question (<run>/<place>, or a place in the latest run) in a fresh
                     container, from where it stopped, with your answer; without one, it shows the question and asks
  retro [<run>] [--agent <agent>]
                     gather what a run produced (the latest by default) into <run>/retro.md: the digest, the commits,
                     the before-PR findings per cycle, the PRs' comments, the questions and answers and the impact
                     labels; then run the retro override on it in a headless session of your agent
  readiness [--quick]
                     report what this project lacks for agents to build good code, most limiting first, and exit 0;
                     it runs check, test one and coverage once each, and asks gh for the default branch's ruleset;
                     --quick runs none of them`;

const COMMANDS = { doctor: doctorCommand, init, upgrade, roles, 'before-pr': beforePr, 'clean-up': cleanUp, dev, 'find-shadowed': findShadowed, review: reviewCommand, run, answer, retro, readiness: readinessCommand };

const [command, ...args] = process.argv.slice(2);
/** Ask the person at the terminal `prompt`, resolving to their answer; Ctrl-C or Ctrl-D stops the command. */
async function ask(prompt) {
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let answered = false;
  terminal.on('SIGINT', () => terminal.close());
  terminal.on('close', () => {
    if (answered) return;
    process.stdout.write('\n');
    process.exit(130);
  });
  const answer = await terminal.question(prompt);
  answered = true;
  terminal.close();
  return answer;
}

// A command asks with `ask(prompt)` only when `interactive`: a person at a terminal, not an agent or CI.
const io = {
  cwd: process.cwd(),
  env: process.env,
  out: (s) => process.stdout.write(s),
  err: (s) => process.stderr.write(s),
  interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  ask,
};

if (Object.hasOwn(COMMANDS, command)) {
  process.exitCode = await COMMANDS[command](args, io);
} else if (['--version', '-v'].includes(command)) {
  console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
} else if (!command || ['help', '-h', '--help'].includes(command)) {
  console.log(USAGE);
} else {
  console.error(`unknown command: ${command}\n\n${USAGE}`);
  process.exitCode = 2;
}
