// `factory init`: prepare a project for the factory (spec decision 22). It writes the manifest, installs the
// pinned skills and the pack with the skills CLI, runs the pack's setup step, writes each listed agent's adapter,
// adds the CI workflow, the PR template and the devcontainer restore, and gitignores `.factory/`. For a stack it has
// a template for, it scaffolds the run contract's `./check`, `./serve` and `./seed`, and `./dev` (stacks.js). It
// proposes the ruleset and the upgrade token secret, and applies neither. It ends with the doctor.
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { doctorCommand } from './doctor.js';
import { fail } from './fail.js';
import { gitIn } from './git.js';
import { AGENT_NAMES, agentProgram } from './headless.js';
import { MANIFEST, readManifest } from './manifest.js';
import { questionProblems, setupStep } from './packs.js';
import { AGENT_FILES, atCommit, COMMIT, FACTORY_WRITES, pinOf, thisRelease } from './release.js';
import { ownSkillClashes, pinsFor, sharedSkills, SKILLS_CLI } from './skills.js';
import { detectStack, STACK_SCRIPTS, stackScript } from './stacks.js';

export const USAGE = `usage: factory init [--pack <pack>] [--agents <agent>,…] [--ref <commit sha>] [-- <the pack's setup step's arguments>]`;

/** Each agent's adapter files: `[source in the release, target in the project]`. JSON ones are merged into the project's own. */
export const ADAPTERS = {
  'claude-code': [
    ['adapters/claude-code/settings.json', '.claude/settings.json'],
    ...Object.entries(AGENT_FILES['claude-code']).map(([path, source]) => [source, path]),
  ],
  codex: [['adapters/codex/hooks.json', '.codex/hooks.json']],
  opencode: [['adapters/opencode/factory-doctor.ts', '.opencode/plugins/factory-doctor.ts']],
  pi: [['adapters/pi/factory-doctor.ts', '.pi/extensions/factory-doctor.ts']],
};

/** The lines earlier releases ignored the installed skills with, as globs over both folders; init removes them. */
const IGNORED_BEFORE = ['.agents/skills/', '.claude/skills/', '.agents/skills/*', '.claude/skills/*'];
/**
 * The marker lines around the .gitignore block that ignores each pinned skill by name, in both skills folders, so
 * any other skill there, the project's own, is tracked. A name without a trailing slash also ignores the mirror's links.
 */
const BLOCK_START = '# factory: the skills the release pins, which the skills CLI restores; factory init and upgrade rewrite this block';
const BLOCK_END = "# end of the factory's skills";

/** The ruleset init proposes: the factory job required on the default branch, with branches up to date (spec decision 13). */
const RULESET = {
  name: 'factory',
  target: 'branch',
  enforcement: 'active',
  conditions: { ref_name: { include: ['~DEFAULT_BRANCH'], exclude: [] } },
  rules: [
    {
      type: 'required_status_checks',
      parameters: { strict_required_status_checks_policy: true, required_status_checks: [{ context: 'factory' }] },
    },
  ],
};

/** Run `program` with `args` in `cwd`, with `env` added to this process's, showing its output: the shape `init` takes as `run`. */
export const spawnRun = (program, args, { cwd, env }) => spawnSync(program, args, { cwd, env: { ...process.env, ...env }, stdio: 'inherit' });

/** Whether `program` is on the PATH in `env`. */
export const onPathIn = (env) => (program) => (env?.PATH ?? '').split(delimiter).some((dir) => dir && existsSync(join(dir, program)));

/**
 * `factory init` in the project at `cwd`. `run(program, args, { cwd })` runs the skills CLI and returns `{ status }`;
 * `git(args)` is git in `cwd`, for the doctor at the end; `release` is the release to set up (release.js).
 * When `interactive` (a person at a terminal), it asks with `ask(prompt)`, a promise of their answer, for each choice
 * no flag made, ticking the agents whose program `onPath(program)` finds, then shows the choices and asks to go on.
 */
export async function init(args, { cwd, env, out, err, git = gitIn(cwd), run = spawnRun, release = thisRelease(), interactive = false, ask, onPath = onPathIn(env) }) {
  const split = args.indexOf('--');
  const [own, setupArgs] = split < 0 ? [args, []] : [args.slice(0, split), args.slice(split + 1)];
  const flags = {};
  for (let i = 0; i < own.length; i += 2) {
    if (!['--pack', '--agents', '--ref'].includes(own[i]) || own[i + 1] === undefined) return fail(err, USAGE, 2);
    flags[own[i].slice(2)] = own[i + 1];
  }
  const { ref, ...choices } = flags;
  if (ref !== undefined && !COMMIT.test(ref)) return fail(err, `--ref takes a full commit sha of the factory, not ${ref}`, 2);
  if (ref) release = atCommit(release, ref);

  let asked = 0;
  const prompt = interactive && ask ? (text) => (asked++, ask(text)) : undefined;
  const kept = existsSync(join(cwd, MANIFEST));
  if (prompt && !kept) {
    const packs = Object.keys(release.packs);
    if (!choices.pack && packs.length > 1) choices.pack = await choose(prompt, out, { flag: 'pack', about: "the pack, the skills that write the project's specs and fill the factory's roles", choices: packs });
    if (!choices.agents) choices.agents = (await chooseAgents(prompt, out, onPath)).join(',');
  }

  const stack = detectStack(cwd);
  const manifest = manifestFor(cwd, choices, release, stack);
  if (manifest.problem) return fail(err, manifest.problem, manifest.code);
  const { pack, agents } = manifest;
  const clashes = ownSkillClashes(git, pinsFor(pack, release), cwd);
  if (clashes.length) {
    return fail(
      err,
      `init stopped, having written nothing: the project commits skills of its own named like ones the release pins, which installing would replace: ${clashes.join(', ')}. ` +
        "For each, rename the project's skill, its folder and the name: in its SKILL.md, then run factory init again",
    );
  }
  const ownFiles = ownAgentFiles(cwd, agents, release);
  if (ownFiles) return fail(err, `init stopped, having written nothing: ${ownFiles}, then run factory init again`);
  const given = (flag) => setupArgs.some((arg) => arg === `--${flag}` || arg.startsWith(`--${flag}=`));
  if (prompt) {
    const [malformed] = questionProblems(release.packs[pack]);
    if (malformed) return fail(err, `${malformed.message}; ${malformed.fix}`);
    for (const question of release.packs[pack].questions.filter((q) => !given(q.flag))) {
      setupArgs.push(`--${question.flag}`, await choose(prompt, out, question));
    }
  }
  if (asked) {
    out(summary({ pack, agents, kept, ref, setupArgs, questions: release.packs[pack].questions }));
    if (!(await goOn(prompt))) return fail(err, 'init stopped; it wrote nothing');
  }
  const has = (path) => existsSync(join(cwd, path));
  const shipped = (path) => readFileSync(join(release.root, path), 'utf8');

  for (const script of stack ? STACK_SCRIPTS : []) {
    if (!has(script)) writeFileSync(join(cwd, script), stackScript(release.root, stack, script), { mode: 0o755 });
  }
  if (manifest.text) writeIn(cwd, MANIFEST, manifest.text);
  if (manifest.text?.includes('test-one: ./check --one') && has('check') && !readFileSync(join(cwd, 'check'), 'utf8').includes('--one')) {
    out("! run.test-one is ./check --one, but ./check doesn't mention --one: point run.test-one in factory.yaml at the project's command that runs a single test\n");
  }
  if (writeAgentsFile(cwd, shipped('templates/AGENTS.md'))) {
    out("! init added its section to the project's AGENTS.md: check it for steps before a PR, which open-pr and implement-and-review now do, and remove them\n");
  }
  if (agents.includes('claude-code') && !has('CLAUDE.md')) writeIn(cwd, 'CLAUDE.md', '@AGENTS.md\n');
  if (!has('.github/pull_request_template.md')) writeIn(cwd, '.github/pull_request_template.md', shipped('templates/pull_request_template.md'));
  const installed = install(cwd, { pack, agents, release, run, out, err });
  if (installed) return installed;

  try {
    setupStep(release.packs[pack], cwd, setupArgs);
  } catch (error) {
    return fail(err, `the ${pack} pack's setup step failed: ${`${error.stderr ?? ''}`.trim() || error.message}`);
  }

  out(proposal());
  return doctorCommand([], { cwd, env, out, git, release });
}

/**
 * What init and upgrade both bring to `release`: the .gitignore lines, each of `agents`' adapter, the CI workflows, the devcontainer
 * restore, and the skills the release pins for `pack`, installed with the skills CLI through `run`. It returns
 * an exit code when the skills CLI fails, and nothing otherwise.
 */
export function install(cwd, { pack, agents, release, run, out, err }) {
  const pins = pinsFor(pack, release);
  ignore(cwd, pins.map(({ name }) => name), agents);
  const has = (path) => existsSync(join(cwd, path));
  const shipped = (path) => readFileSync(join(release.root, path), 'utf8');
  for (const [source, target] of agents.flatMap((agent) => ADAPTERS[agent])) {
    const text = target.endsWith('.json') && has(target) ? mergeHooks(readFileSync(join(cwd, target), 'utf8'), shipped(source)) : shipped(source);
    writeIn(cwd, target, text);
  }
  for (const [path, { text }] of Object.entries(release.workflows)) writeIn(cwd, path, text);
  const restore = `npx --yes ${SKILLS_CLI} install --frozen-lockfile --agent ${agents.join(' ')}`;
  const devcontainer = withRestore(cwd, restore);
  if (devcontainer.problem) out(`${devcontainer.problem}\n`);
  else writeIn(cwd, devcontainer.path, devcontainer.text);

  // The skills CLI links skills only into agent folders that exist (spec decision 18).
  if (agents.includes('claude-code')) mkdirSync(join(cwd, '.claude'), { recursive: true });
  for (const skillArgs of installs(pins)) {
    const failed = skillsCli(['add', ...skillArgs], { cwd, agents, run, err });
    if (failed) return failed;
  }
  if (agents.includes('claude-code')) mirrorShared(cwd);
}

/**
 * What's wrong when the project has a file of its own where one of `agents`' adapters writes one (AGENT_FILES), or
 * nothing. A copy that is the release's, or that an earlier release wrote, is the factory's.
 */
export function ownAgentFiles(cwd, agents, release) {
  const own = agents
    .flatMap((agent) => Object.entries(AGENT_FILES[agent] ?? {}))
    .filter(([path, source]) => {
      if (!existsSync(join(cwd, path))) return false;
      const text = readFileSync(join(cwd, path), 'utf8');
      return text !== readFileSync(join(release.root, source), 'utf8') && !text.includes(FACTORY_WRITES);
    })
    .map(([path]) => path);
  if (!own.length) return;
  return `the project has its own ${own.join(', ')}, where the factory writes its own for its review skills. Rename the project's: its file and the name: in it`;
}

/**
 * Link each skill folder under .agents/skills that Claude Code lacks into .claude/skills, as the skills CLI mirrors
 * the pins: the project's own skills, whose links the project commits, so a fresh clone has them.
 */
function mirrorShared(cwd) {
  for (const name of sharedSkills(cwd)) {
    const link = join(cwd, '.claude', 'skills', name);
    if (lstatSync(link, { throwIfNoEntry: false })) continue;
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(join('..', '..', '.agents', 'skills', name), link);
  }
}

/**
 * Run the skills CLI with `args` for `agents` through `run`: nothing when it succeeds, or the exit code after
 * telling `err` which command failed. Its temp folder, where it clones the skills' repos, is the project's
 * gitignored `.factory/tmp`, so it runs under a sandbox that lets git write only inside the project.
 */
export function skillsCli(args, { cwd, agents, run, err }) {
  const argv = ['--yes', SKILLS_CLI, ...args, '--agent', ...agents, '-y'];
  const tmp = join(cwd, '.factory', 'tmp');
  mkdirSync(tmp, { recursive: true });
  const { status, error } = run('npx', argv, { cwd, env: { TMPDIR: tmp } });
  if (status !== 0) return fail(err, `npx ${argv.join(' ')} exited ${status ?? error?.code}; fix that and run the command again`);
}

/** Write `text` to `path` in the project at `cwd`, making its folder. */
export function writeIn(cwd, path, text) {
  mkdirSync(dirname(join(cwd, path)), { recursive: true });
  writeFileSync(join(cwd, path), text);
}

/**
 * The project's pack and agents, and the manifest's text when init writes it: `{ pack, agents, text? }`,
 * or `{ problem, code }`. A manifest the project has is kept, but must pin this release (or the commit init runs from). A `stack` init scaffolds
 * for brings a seed and a UI, reviewed at a phone's and a desktop's width.
 */
function manifestFor(cwd, flags, release, stack) {
  const version = pinOf(release);
  if (existsSync(join(cwd, MANIFEST))) {
    const { manifest, problem } = readManifest(cwd);
    if (problem) return { problem: `${problem.message}; ${problem.fix}`, code: 1 };
    if (Object.keys(flags).length) return { problem: `${MANIFEST} exists, so init takes the pack and agents from it; edit it instead`, code: 2 };
    if (manifest?.factory !== version) {
      return { problem: `${MANIFEST} pins factory ${manifest?.factory}, not ${version}: run factory init from that release, or move the pin`, code: 1 };
    }
    if (!release.packs[manifest.pack] || !Array.isArray(manifest.agents) || manifest.agents.some((a) => !AGENT_NAMES.includes(a))) {
      return { problem: `${MANIFEST} doesn't name a pack and supported agents; run factory doctor to see why`, code: 1 };
    }
    return { pack: manifest.pack, agents: manifest.agents };
  }
  const packs = Object.keys(release.packs);
  const pack = flags.pack ?? (packs.length === 1 ? packs[0] : undefined);
  if (!packs.includes(pack)) {
    const which = pack ? `${pack} is not a pack in this release` : 'pass --pack';
    return { problem: `${which}; the packs are ${packs.join(', ')}`, code: 2 };
  }
  const agents = flags.agents ? flags.agents.split(',').map((a) => a.trim()) : AGENT_NAMES;
  const unknown = agents.find((a) => !AGENT_NAMES.includes(a));
  if (unknown) return { problem: `${unknown} is not a supported agent; the agents are ${AGENT_NAMES.join(', ')}`, code: 2 };
  const has = (script) => stack || existsSync(join(cwd, script));
  const serve = has('serve') ? '  serve: ./serve\n  serve-stop: ./serve stop\n' : '';
  const seed = has('seed') ? '  seed: ./seed\n' : '';
  // A sha is quoted: YAML would read one like 1234567e89… as a number.
  const text = `factory: ${COMMIT.test(version) ? `"${version}"` : version}
pack: ${pack}
run:
  check: ./check
${serve}${seed}  test-one: ./check --one
  ui: ${stack ? '[390, 1280]' : '[]'}
agents: [${agents.join(', ')}]
`;
  return { pack, agents, text };
}

/**
 * The skills CLI's `add` arguments that install `pins`: one call per source and version, and one per renamed skill,
 * since `--rename` takes one skill. Owned skills sit deeper in this repo than the CLI looks by default.
 */
function installs(pins) {
  const groups = new Map();
  const renamed = [];
  for (const pin of pins) {
    if (pin.skill) renamed.push([`${pin.source}@${pin.commit}`, '--skill', pin.skill, '--rename', pin.name]);
    else {
      const at = `${pin.source}@${pin.ref ?? pin.commit}`;
      if (!groups.has(at)) groups.set(at, [at, ...(pin.ref ? ['--full-depth'] : [])]);
      groups.get(at).push('--skill', pin.name);
    }
  }
  return [...groups.values(), ...renamed];
}

/**
 * Gitignore `.factory/`, Claude Code's worktrees when `agents` lists it, and each skill in `names` by name, in the
 * block between the markers, written where the block was or at the end; drop the globs of IGNORED_BEFORE.
 */
function ignore(cwd, names, agents) {
  const file = join(cwd, '.gitignore');
  const before = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const lines = before.split('\n');
  if (lines.at(-1) === '') lines.pop();
  const block = [BLOCK_START, ...names.flatMap((name) => [`.agents/skills/${name}`, `.claude/skills/${name}`]), BLOCK_END];
  const [start, end] = [lines.indexOf(BLOCK_START), lines.indexOf(BLOCK_END)];
  const kept = start >= 0 && end > start ? [...lines.slice(0, start), null, ...lines.slice(end + 1)] : [...lines, null];
  const outside = kept.filter((line) => !IGNORED_BEFORE.includes(line?.trim()));
  const own = ['.factory/', ...(agents.includes('claude-code') ? ['.claude/worktrees/'] : [])];
  for (const line of own) if (!outside.some((kept) => kept?.trim() === line)) outside.splice(outside.indexOf(null), 0, line);
  const after = `${outside.flatMap((line) => line ?? block).join('\n')}\n`;
  if (after !== before) writeFileSync(file, after);
}

/**
 * The skills the project's .gitignore block names: the pins of the release that last wrote it, or null without
 * a block, as an earlier release left the project.
 */
export function ignoredPins(cwd) {
  const file = join(cwd, '.gitignore');
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
  const [start, end] = [lines.indexOf(BLOCK_START), lines.indexOf(BLOCK_END)];
  if (start < 0 || end < start) return null;
  return lines.slice(start + 1, end).flatMap((line) => line.match(/^\.agents\/skills\/(.+)$/)?.[1] ?? []);
}

/**
 * Write AGENTS.md from `template`, or add the template's sections to one that doesn't mention `open-pr`:
 * whether it added them to the project's own.
 */
function writeAgentsFile(cwd, template) {
  const file = join(cwd, 'AGENTS.md');
  if (!existsSync(file)) {
    writeFileSync(file, template);
    return false;
  }
  const text = readFileSync(file, 'utf8');
  if (text.includes('`open-pr`')) return false;
  writeFileSync(file, `${text.trimEnd()}\n\n${template.replace(/^# .*\n+/, '')}`);
  return true;
}

/**
 * The project's hook JSON `mine` with each SessionStart hook group of the adapter's `theirs` it lacks, in place of
 * the groups an earlier release's adapter added: those that run the factory's doctor with another command.
 */
function mergeHooks(mine, theirs) {
  const settings = JSON.parse(mine);
  const commands = (groups) => (groups ?? []).flatMap((g) => g.hooks.map((h) => h.command));
  const factory = (command) => command.includes('lordalisat/software-factory') && command.includes('doctor --session-start');
  settings.hooks ??= {};
  for (const [event, groups] of Object.entries(JSON.parse(theirs).hooks)) {
    const shipped = commands(groups);
    const earlier = (g) => commands([g]).some((c) => factory(c) && !shipped.includes(c));
    if (settings.hooks[event]) settings.hooks[event] = settings.hooks[event].filter((g) => !earlier(g));
    const have = commands(settings.hooks[event]);
    const add = groups.filter((g) => !commands([g]).every((c) => have.includes(c)));
    if (add.length) settings.hooks[event] = [...(settings.hooks[event] ?? []), ...add];
  }
  return `${JSON.stringify(settings, null, 2)}\n`;
}

/**
 * The file that runs `restore` in the project's devcontainer post-create step, with it added: `{ path, text }`.
 * That's devcontainer.json, or the script in the repo its post-create step runs. It's `{ problem }`, saying why,
 * when it can't be added safely: devcontainer.json init can't read, a post-create step that isn't one command, or
 * an inline one in a devcontainer.json with comments, which rewriting would drop.
 */
function withRestore(cwd, restore) {
  const path = '.devcontainer/devcontainer.json';
  const file = join(cwd, path);
  if (!existsSync(file)) {
    const container = { name: 'factory', image: 'mcr.microsoft.com/devcontainers/javascript-node:24', postCreateCommand: restore };
    return { path, text: `${JSON.stringify(container, null, 2)}\n` };
  }
  const manual = (why, where = `${path}'s postCreateCommand`) => ({ problem: `! add the skills restore to ${where} by hand: ${restore}: ${why}` });
  const raw = readFileSync(file, 'utf8');
  const plain = withoutComments(raw);
  let container;
  try {
    container = JSON.parse(plain);
  } catch (error) {
    const step = /"postCreateCommand"\s*:\s*"([\w./-]+)"/.exec(plain)?.[1];
    const script = step && scriptIn(cwd, step);
    return manual(`${path} isn't JSON init can read (${error.message})`, script ?? undefined);
  }
  const step = container.postCreateCommand;
  if (step !== undefined && typeof step !== 'string') return manual('its postCreateCommand is more than one command');
  const script = step && scriptIn(cwd, step);
  if (script) {
    const text = readFileSync(join(cwd, script), 'utf8');
    if (text.includes(`${SKILLS_CLI} install`)) return { path: script, text: text.replace(RESTORE_LINE, restore) };
    return { path: script, text: `${text}${text && !text.endsWith('\n') ? '\n' : ''}${restore}\n` };
  }
  if (plain !== raw) return manual("init won't rewrite it, since that would drop its comments");
  if (step?.includes(`${SKILLS_CLI} install`)) {
    container.postCreateCommand = step.replace(RESTORE_LINE, restore);
  } else container.postCreateCommand = step ? `${step} && ${restore}` : restore;
  return { path, text: `${JSON.stringify(container, null, 2)}\n` };
}

/** The script in the repo at `cwd` that post-create step `step` runs, as a path from the repo's root; undefined when it's not one. */
function scriptIn(cwd, step) {
  const script = step.trim().replace(/^\.\//, '');
  return /^[\w./-]+$/.test(script) && existsSync(join(cwd, script)) && statSync(join(cwd, script)).isFile() ? script : undefined;
}

/** JSONC `text` as plain JSON: without its comments and trailing commas, leaving strings as they are. */
function withoutComments(text) {
  return text
    .replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (match, string) => string ?? '')
    .replace(/("(?:\\.|[^"\\])*")|,(\s*[}\]])/g, (match, string, close) => string ?? close);
}

/** The skills restore in a post-create step or script, up to the end of its command. */
const RESTORE_LINE = /npx --yes \S+ install --frozen-lockfile --agent [^&;|\n]*?(?=\s*(?:&&|;|\||$))/m;

/** Ask `question`, `{ flag, about, choices, default? }`, until the answer is one of its choices; Enter takes the default. */
async function choose(prompt, out, { flag, about, choices, default: fallback }) {
  const options = `${choices.slice(0, -1).join(', ')}${choices.length > 1 ? ' or ' : ''}${choices.at(-1)}`;
  for (;;) {
    const answer = (await prompt(`\n${flag}: ${about}\n  ${options}${fallback ? ` [${fallback}]` : ''}: `)).trim() || fallback;
    if (choices.includes(answer)) return answer;
    out(`  ${answer ? `${answer} isn't one of them` : 'pick one'}\n`);
  }
}

/** Ask which agents to set up, ticking those whose program is on the PATH, until the answer names at least one. */
async function chooseAgents(prompt, out, onPath) {
  const ticked = AGENT_NAMES.filter((agent) => onPath(agentProgram(agent)));
  const list = AGENT_NAMES.map((agent) => `  [${ticked.includes(agent) ? 'x' : ' '}] ${agent}\n`).join('');
  for (;;) {
    const answer = (await prompt(`\nagents to set up (ticked: its program is on your PATH):\n${list}  Enter keeps the ticked ones, or name them, comma-separated: `)).trim();
    const agents = answer ? answer.split(',').map((a) => a.trim()).filter(Boolean) : ticked;
    const unknown = agents.find((a) => !AGENT_NAMES.includes(a));
    if (unknown) out(`  ${unknown} is not a supported agent; the agents are ${AGENT_NAMES.join(', ')}\n`);
    else if (!agents.length) out('  pick at least one agent\n');
    else return agents;
  }
}

/** Ask whether to go on, until yes or no; Enter is yes. */
async function goOn(prompt) {
  for (;;) {
    const answer = (await prompt('Go on? [Y/n] ')).trim().toLowerCase();
    if (['', 'y', 'yes'].includes(answer)) return true;
    if (['n', 'no'].includes(answer)) return false;
  }
}

/** The choices init made, on one screen, with the command that makes them without asking. */
function summary({ pack, agents, kept, ref, setupArgs, questions }) {
  const value = (flag) => {
    const at = setupArgs.findIndex((arg) => arg === `--${flag}` || arg.startsWith(`--${flag}=`));
    return setupArgs[at].includes('=') ? setupArgs[at].split('=').slice(1).join('=') : setupArgs[at + 1];
  };
  const rows = [['pack', pack], ['agents', agents.join(', ')], ...questions.map(({ flag }) => [flag, value(flag)])];
  const width = Math.max(...rows.map(([name]) => name.length));
  const quote = (arg) => (/^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replaceAll("'", "'\\''")}'`);
  const command = ['factory', 'init', ...(kept ? [] : ['--pack', pack, '--agents', agents.join(',')]), ...(ref ? ['--ref', ref] : []), ...(setupArgs.length ? ['--', ...setupArgs] : [])];
  return `
init will set this project up with:
${rows.map(([name, v]) => `  ${name.padEnd(width)}  ${v}\n`).join('')}${kept ? `  (the pack and agents are ${MANIFEST}'s)\n` : ''}
To make the same choices without the questions:
  ${command.map(quote).join(' ')}

`;
}

/** What init leaves to the person: the ruleset and the upgrade token secret, as commands to run. */
function proposal() {
  return `
init doesn't apply these; run them once you agree (they need admin access to the repo):

1. A ruleset that requires the factory job on the default branch, with branches up to date before merging:

gh api --method POST repos/{owner}/{repo}/rulesets --input - <<'EOF'
${JSON.stringify(RULESET, null, 2)}
EOF

2. The scheduled upgrade workflow opens a PR for each new release. PRs opened with GitHub's own token start no
   checks, so give it a fine-grained token for this repo with read and write access to Contents and Pull requests:

gh secret set FACTORY_UPGRADE_TOKEN

   Without it, allow GitHub Actions to create pull requests in the repo's settings, and close and reopen each
   upgrade PR to start its checks.

The doctor, on what init wrote:
`;
}
