// `factory readiness`: what a project lacks for agents to build good code (spec decisions 29, 30).
// Unlike the doctor it's advisory: ranked findings, one line each with a fix, and it always exits 0.
// It reports only what files and commands show; it runs check, test one and coverage once each,
// and asks GitHub for the default branch's rules. `--quick` runs none of them.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { programOf } from './commands.js';
import { ghIn } from './gh.js';
import { onPathIn } from './init.js';
import { MANIFEST, readManifest, sectionValid, validate } from './manifest.js';

/** A finding's rank: the lower, the more it limits what agents can build well. */
const RANKS = [
  'run contract',
  'tests',
  'check fails',
  'check tests',
  'CI',
  'devcontainer',
  'ruleset',
  'lint',
  'typecheck',
  'coverage',
  'test one slow',
  'end-to-end',
  'browser',
  'format',
  'check slow',
  'coding standards',
  'glossary',
];

/** Above these, an agent waits too long on test one after each change, or on check before each PR. */
const SLOW_TEST_ONE_MS = 30_000;
const SLOW_CHECK_MS = 15 * 60_000;
const LOW_COVERAGE = 60;

/**
 * Run `factory readiness [--quick]` on the project at `cwd`. `run(command, dir)` runs a project command
 * and returns `{ status, ms }`; `gh(args)` returns gh's stdout and throws when gh fails; `onPath(program)` says
 * whether a program is on the PATH. Tests pass fakes.
 */
export function readinessCommand(args, { cwd, env, run = runCommand, gh = ghIn(cwd, env), onPath = onPathIn(env), out }) {
  const quick = args.includes('--quick');
  const report = readiness(cwd, { quick, run, gh, onPath });
  const { findings } = report;
  out(`readiness: ${findings.length ? `${findings.length} findings, most limiting first` : 'no findings'}\n`);
  findings.forEach(({ message, fix }, i) => out(`${i + 1}. ${message}; fix: ${fix}\n`));
  for (const line of report.facts) out(`${line}\n`);
  if (report.skipped.length) out(`skipped, as --quick runs no command: ${report.skipped.join('; ')}\n`);
  for (const line of report.unknown) out(`not checked: ${line}\n`);
  return 0;
}

/**
 * The project's findings, most limiting first, the facts it reports beside them, what --quick skipped, and what
 * couldn't be checked. `--quick` needs neither `run` nor `gh`.
 */
export function readiness(dir, { quick, run, gh, onPath = () => true }) {
  const findings = [];
  const facts = [];
  const skipped = [];
  const unknown = [];
  const find = (id, message, fix) => findings.push({ id, message, fix });

  const { manifest } = readManifest(dir);
  const contract = manifest && sectionValid(validate(manifest), 'run') ? manifest.run : null;
  if (!contract) {
    find('run contract', `${MANIFEST} has no valid run contract, so readiness can't read or run its commands`, 'run factory doctor and fix what it reports');
  }

  if (!['.devcontainer/devcontainer.json', '.devcontainer.json'].some((p) => existsSync(join(dir, p)))) {
    find(
      'devcontainer',
      "no devcontainer, which factory run builds each batch in; without one, CI runs check on the bare runner, without the project's toolchain",
      'add .devcontainer/devcontainer.json with the toolchain check needs, which CI then runs check in',
    );
  }

  const tests = testFiles(dir);
  const counts = { unit: 0, integration: 0, 'end-to-end': 0 };
  for (const { kind, count } of tests) counts[kind] += count;
  facts.push(`tests: ${Object.entries(counts).map(([kind, n]) => `${n} ${kind}`).join(', ')}, in ${tests.length} file${tests.length === 1 ? '' : 's'}`);
  if (!tests.length) find('tests', 'no tests', 'add tests beside the code, and run them from check');
  else if (contract?.ui?.length && !counts['end-to-end']) {
    find('end-to-end', 'no end-to-end tests, though the run contract has a UI', 'add end-to-end tests in an e2e/ folder that drive the UI, and run them from check');
  }

  // experience-review and the implement role's look drive a browser; agent-browser is the one the factory suggests.
  if (contract?.ui?.length && !onPath('agent-browser')) {
    find(
      'browser',
      'no browser an agent can drive on the PATH, though the run contract has a UI, so experience-review and the look before handing off can only stop',
      'install one, such as agent-browser: npm i -g agent-browser && agent-browser install',
    );
  }

  if (contract) {
    const steps = checkSteps(contract.check, dir);
    const missing = (step, id, what, fix) => !steps[step] && find(id, `check runs no ${what}`, fix);
    if (tests.length) missing('tests', 'check tests', 'tests', `run the tests from ${contract.check}`);
    missing('lint', 'lint', 'linter', `add a linter and run it from ${contract.check}, failing on warnings`);
    missing('typecheck', 'typecheck', 'typecheck', `add a typechecker (or a compiler) and run it from ${contract.check}`);
    missing('format', 'format', 'format check', `add a formatter and run its check mode from ${contract.check}`);
    if (!contract.coverage) {
      find('coverage', 'no coverage role, so nothing measures what the tests cover', `add run.coverage to ${MANIFEST}: a command that runs the tests with coverage, and the lcov or Cobertura report it writes`);
    }

    if (quick) {
      skipped.push('whether check passes and how long it takes', 'how long test one takes');
      if (contract.coverage) skipped.push('line coverage');
    } else {
      timeCommands(contract, dir, tests, run, { find, facts });
      if (contract.coverage) coverage(contract.coverage, dir, run, { find, facts });
    }
  }

  if (!ciRunsCheck(dir, contract?.check)) {
    find('CI', 'no CI runs check', `add .github/workflows/factory.yml from the factory's workflow template, which runs check on every PR`);
  }
  if (quick) skipped.push('the ruleset on the default branch');
  else ruleset(gh, { find, unknown });

  if (!existsSync(join(dir, 'CODING_STANDARDS.md'))) {
    find('coding standards', 'no CODING_STANDARDS.md', 'add CODING_STANDARDS.md with the rules code review holds code to');
  }
  if (!existsSync(join(dir, 'GLOSSARY.md'))) {
    find('glossary', 'no GLOSSARY.md', 'add GLOSSARY.md with the domain terms agents should name things by');
  }

  const tools = externalTools(dir);
  facts.push(`external tools: ${tools.length ? tools.join(', ') : 'none configured'}`);
  findings.sort((a, b) => RANKS.indexOf(a.id) - RANKS.indexOf(b.id));
  return { findings, facts, skipped, unknown };
}

/** Time check and test one, each run once; test one runs the first test it can take, when its argument is known. */
function timeCommands(contract, dir, tests, run, { find, facts }) {
  const check = run(contract.check, dir);
  facts.push(`check: ${seconds(check.ms)}${check.status ? `, failing with exit ${check.status}` : ''}`);
  if (check.status) find('check fails', `check fails (exit ${check.status})`, `make ${contract.check} pass, so agents don't take its failures for theirs`);
  if (check.ms > SLOW_CHECK_MS) find('check slow', `check takes ${seconds(check.ms)}`, `make ${contract.check} take under ${seconds(SLOW_CHECK_MS)}, as agents run it before each PR`);

  if (!tests.length) return;
  const argument = testOneArgument(contract['test-one'], dir, tests);
  if (!argument) {
    facts.push("test one: not timed: test-one's argument isn't known");
    return;
  }
  const command = `${contract['test-one']} ${argument}`;
  const one = run(command, dir);
  facts.push(`test one: ${seconds(one.ms)} (${command})${one.status ? `, failing with exit ${one.status}` : ''}`);
  if (one.ms > SLOW_TEST_ONE_MS) find('test one slow', `test one takes ${seconds(one.ms)}`, `make a single test file run in under ${seconds(SLOW_TEST_ONE_MS)}, as agents run it after each change`);
}

/** Test runners whose arguments are test files. */
const FILE_RUNNERS = /^(?:node --test|(?:npx |bunx )?(?:vitest|jest|mocha|pytest|rspec)|python3? -m pytest|bun test|deno test)\b/;

/**
 * What to pass `testOne` to run one of `tests`: a test file, or for the .NET + React stack template's check a .NET
 * test filter (the test class) or a test file under its web app. Undefined when nothing says what it takes: a file
 * only when it's a runner that takes files or its script's usage says so, as running it to ask could run every test.
 */
function testOneArgument(testOne, dir, tests) {
  const program = programOf(testOne);
  const script = program.includes('/') ? read(join(dir, program)) : '';
  const web = script.includes('--one <test name filter | $web/<test file>>') && script.match(/^web="(.+)"$/m)?.[1];
  if (web) {
    for (const { path } of tests) {
      if (path.endsWith('.cs')) return basename(path, '.cs');
      if (path.startsWith(`${web}/`)) return path;
    }
    return undefined;
  }
  if (FILE_RUNNERS.test(testOne) || /^.*\b(?:usage|one test)\b.*\bfile\b/im.test(script)) return tests[0].path;
  return undefined;
}

/** Run the coverage command once and read the line coverage from its report. */
function coverage({ command, report }, dir, run, { find, facts }) {
  const { status } = run(command, dir);
  const percent = status ? undefined : lineCoverage(join(dir, report));
  if (percent === undefined) {
    const why = status ? `fails (exit ${status})` : `writes no readable report at ${report}`;
    find('coverage', `the coverage command ${why}`, `make ${command} pass and write an lcov or Cobertura report to ${report}`);
    return;
  }
  facts.push(`coverage: ${percent}% of lines (${report})`);
  if (percent < LOW_COVERAGE) find('coverage', `the tests cover ${percent}% of lines`, `add tests for the code they miss, until they cover ${LOW_COVERAGE}% or more`);
}

/** The percentage of lines an lcov or Cobertura report says the tests cover, or undefined when it can't be read. */
export function lineCoverage(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
  const rate = text.match(/<coverage\b[^>]*\bline-rate="([\d.]+)"/);
  if (rate) return Math.round(Number(rate[1]) * 100);
  const sum = (key) => [...text.matchAll(new RegExp(`^${key}:(\\d+)$`, 'gm'))].reduce((n, m) => n + Number(m[1]), 0);
  const found = sum('LF');
  return found ? Math.round((sum('LH') / found) * 100) : undefined;
}

/** Whether a ruleset on the default branch requires the factory status check, as gh reports the branch's rules. */
function ruleset(gh, { find, unknown }) {
  let rules;
  try {
    const branch = gh(['repo', 'view', '--json', 'defaultBranchRef', '--jq', '.defaultBranchRef.name']).trim();
    rules = JSON.parse(gh(['api', `repos/{owner}/{repo}/rules/branches/${branch}`]));
  } catch (error) {
    unknown.push(`the ruleset on the default branch, as gh failed: ${`${error.stderr ?? ''}`.trim() || error.message}`);
    return;
  }
  if (!rules.length) {
    find('ruleset', 'no ruleset on the default branch', 'add a ruleset on the default branch that requires a PR and the factory check');
  } else if (!rules.some((rule) => rule.parameters?.required_status_checks?.some(({ context }) => context === 'factory'))) {
    find(
      'ruleset',
      "the default branch's ruleset doesn't require the factory status check, so a PR that fails check can still merge",
      'require the factory status check, with branches up to date, in a ruleset on the default branch: the ruleset factory init proposes',
    );
  }
}

/** Which kinds of step check runs, read from its command, its script and the package.json scripts it calls. */
function checkSteps(check, dir) {
  const text = commandText(check, dir);
  return {
    lint: /lint|biome (check|ci)|ruff check|rubocop|clippy|analyzers/i.test(text),
    format: /prettier|format|fmt\b|black\b|biome (check|ci)/i.test(text),
    typecheck: /\btsc\b|typecheck|type-check|mypy|pyright|dotnet (build|test)|go (build|vet|test)|cargo|mvn|gradle/i.test(text),
    tests: /\btest\b|jest|vitest|pytest|mocha|playwright|cypress|rspec/i.test(text),
  };
}

/** `command`, with the script it runs when that's a file in the project and the package.json scripts it names. */
function commandText(command, dir) {
  const parts = [command];
  const program = programOf(command);
  if (program.includes('/')) parts.push(read(join(dir, program)));
  const scripts = JSON.parse(read(join(dir, 'package.json')) || '{}').scripts ?? {};
  for (let i = 0; i < parts.length; i++) {
    for (const [, name] of parts[i].matchAll(/\b(?:npm|pnpm|yarn|bun)(?: run)? ([\w:-]+)/g)) {
      if (scripts[name] && !parts.includes(scripts[name])) parts.push(scripts[name]);
    }
  }
  return parts.join('\n').replace(/^\s*#.*$/gm, '');
}

const read = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

const SKIP = new Set(['node_modules', 'bin', 'obj', 'dist', 'build', 'vendor', 'target', 'coverage', 'reports']);
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py)$|^test_\w+\.py$|Tests?\.cs$/;
const TEST_CASE = /\b(?:test|it)(?:\.\w+)?\s*\(\s*['"`]|\[(?:Fact|Theory|Test|TestMethod|TestCase)\b|^\s*def test_|^func Test/gm;

/** The project's test files, each with its kind and how many tests it holds, sorted by path. */
function testFiles(dir) {
  const files = [];
  (function walk(folder) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || SKIP.has(entry.name)) continue;
      const path = join(folder, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (TEST_FILE.test(entry.name)) files.push(relative(dir, path));
    }
  })(dir);
  return files.sort().map((path) => {
    const text = readFileSync(join(dir, path), 'utf8');
    const integration = /integration/i.test(path) || (path.endsWith('.cs') && (text.includes('WebApplicationFactory') || hostsTheApp(dir, path)));
    return {
      path,
      kind: /e2e|end-to-end|playwright|cypress/i.test(path) ? 'end-to-end' : integration ? 'integration' : 'unit',
      count: (text.match(TEST_CASE) ?? []).length,
    };
  });
}

/** Whether the .NET project a test file is in (the nearest .csproj above it) references Microsoft.AspNetCore.Mvc.Testing. */
function hostsTheApp(dir, path) {
  for (let folder = dirname(join(dir, path)); folder.startsWith(dir); folder = dirname(folder)) {
    const project = readdirSync(folder).find((f) => f.endsWith('.csproj'));
    if (project) return read(join(folder, project)).includes('Microsoft.AspNetCore.Mvc.Testing');
    if (folder === dir) break;
  }
  return false;
}

/** Whether a CI config runs check: the factory's workflow, which runs the run contract's check, or one naming it. */
function ciRunsCheck(dir, check) {
  const workflows = join(dir, '.github', 'workflows');
  const configs = [
    ...(existsSync(workflows) ? readdirSync(workflows).map((f) => join(workflows, f)) : []),
    ...['.gitlab-ci.yml', 'azure-pipelines.yml', '.circleci/config.yml'].map((f) => join(dir, f)),
  ];
  return configs.some((path) => {
    const text = read(path);
    return text.includes('.run.check') || (check && text.includes(check));
  });
}

/** External quality tools (decision 30), by the config files that set them up. */
const TOOLS = [
  ['SonarQube', ['sonar-project.properties'], /sonarsource\//i],
  ['Codecov', ['codecov.yml', '.codecov.yml'], /codecov\/codecov-action/],
  ['CodeRabbit', ['.coderabbit.yaml', '.coderabbit.yml'], null],
  ['CodeQL', [], /github\/codeql-action/],
  ['DeepSource', ['.deepsource.toml'], null],
  ['Code Climate', ['.codeclimate.yml'], null],
  ['Snyk', ['.snyk'], /snyk\//],
  ['Dependabot', ['.github/dependabot.yml'], null],
  ['Renovate', ['renovate.json', '.github/renovate.json', '.renovaterc'], null],
];

/** The external quality tools configured in the project, by name. */
function externalTools(dir) {
  const workflows = join(dir, '.github', 'workflows');
  const ci = existsSync(workflows) ? readdirSync(workflows).map((f) => read(join(workflows, f))).join('\n') : '';
  return TOOLS.filter(([, files, inCi]) => files.some((f) => existsSync(join(dir, f))) || inCi?.test(ci)).map(([name]) => name);
}

const seconds = (ms) => `${(ms / 1000).toFixed(1)}s`;

/** Run `command` in a shell in `dir`, its output discarded: its exit status and how long it took. */
function runCommand(command, dir) {
  const start = Date.now();
  const { status } = spawnSync('sh', ['-c', command], { cwd: dir, stdio: 'ignore' });
  return { status: status ?? 1, ms: Date.now() - start };
}
