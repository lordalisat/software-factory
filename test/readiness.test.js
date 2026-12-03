import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cpSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { project, validManifest } from './fixtures.js';
import { readinessCommand } from '../src/readiness.js';
import { thisRelease } from '../src/release.js';
import { stackScript } from '../src/stacks.js';

/** A fake runner that records each command it's given and returns `result` for it: a passing run in a second. */
const runner = (result = () => ({ status: 0, ms: 1000 })) => {
  const calls = [];
  return { calls, run: (command, dir) => (calls.push(command), result(command, dir)) };
};

/** A fake gh for a repo whose default branch, main, has `rules`. */
const ghWith = (rules) => (args) => {
  const key = args.join(' ');
  if (key.startsWith('repo view')) return 'main\n';
  if (key === 'api repos/{owner}/{repo}/rules/branches/main') return JSON.stringify(rules);
  throw new Error(`unexpected gh ${key}`);
};
/** A runner that really runs the command, for the tests that read what it writes. */
const realRun = (command, dir) => ({ status: spawnSync('sh', ['-c', command], { cwd: dir }).status, ms: 0 });
const RULESET = [
  { type: 'pull_request', ruleset_id: 1 },
  { type: 'required_status_checks', ruleset_id: 1, parameters: { strict_required_status_checks_policy: true, required_status_checks: [{ context: 'factory' }] } },
];

/** `factory readiness <args>` on the project in `dir`: its exit code and what it printed. */
function readiness(dir, args = [], { run = runner().run, gh = ghWith(RULESET), onPath = () => true } = {}) {
  let out = '';
  const status = readinessCommand(args, { cwd: dir, run, gh, onPath, out: (s) => (out += s), err: (s) => (out += s) });
  return { status, out, findings: out.split('\n').filter((l) => /^\d+\. /.test(l)) };
}

test('a project without a devcontainer, lint, tests or coverage names each with a fix, and exits zero (A23)', () => {
  const { status, findings } = readiness(project());

  assert.equal(status, 0);
  for (const lacking of [/no devcontainer/, /check runs no linter/, /no tests/, /no coverage role/]) {
    const line = findings.find((f) => lacking.test(f));
    assert.ok(line, `no finding matches ${lacking} in:\n${findings.join('\n')}`);
    assert.match(line, /; fix: \S/);
  }
});

test("a project without a devcontainer is told CI then runs check on the bare runner, without the project's toolchain", () => {
  const line = readiness(project()).findings.find((f) => /no devcontainer/.test(f));

  assert.match(line, /CI runs check on the bare runner/);
  assert.match(line, /fix: add \.devcontainer\/devcontainer\.json/);
});

test("on example/, every finding is one the example really lacks: no linter, typecheck, end-to-end tests, format check, standards or glossary", () => {
  // A copy, so the coverage report the fake writes doesn't race example.test.js's real one.
  const example = mkdtempSync(join(tmpdir(), 'factory-example-'));
  cpSync(fileURLToPath(new URL('../example/', import.meta.url)), example, { recursive: true });
  mkdirSync(join(example, 'reports'), { recursive: true });
  const { run, calls } = runner((command, dir) => {
    if (command === './coverage') writeFileSync(join(dir, 'reports', 'lcov.info'), 'SF:server.js\nLF:10\nLH:9\nend_of_record\n');
    return { status: 0, ms: 1000 };
  });

  const { findings } = readiness(example, [], { run });

  assert.deepEqual(findings, [
    '1. check runs no linter; fix: add a linter and run it from ./check, failing on warnings',
    '2. check runs no typecheck; fix: add a typechecker (or a compiler) and run it from ./check',
    '3. no end-to-end tests, though the run contract has a UI; fix: add end-to-end tests in an e2e/ folder that drive the UI, and run them from check',
    '4. check runs no format check; fix: add a formatter and run its check mode from ./check',
    '5. no CODING_STANDARDS.md; fix: add CODING_STANDARDS.md with the rules code review holds code to',
    '6. no GLOSSARY.md; fix: add GLOSSARY.md with the domain terms agents should name things by',
  ]);
  assert.deepEqual(calls, ['./check', 'node --test test/page.test.js', './coverage']);
});

test('findings are ranked most limiting first: no tests before no devcontainer before no ruleset before no glossary', () => {
  const { findings } = readiness(project(), [], { gh: ghWith([]) });

  const rank = (pattern) => findings.findIndex((f) => pattern.test(f));
  const order = [/no tests/, /no devcontainer/, /no ruleset/, /no linter/, /no coverage role/, /no GLOSSARY/].map(rank);
  assert.ok(order.every((i) => i >= 0), findings.join('\n'));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.match(findings[0], /^1\. no tests;/);
});

test('it times check and test one once each, and a slow test one or a failing check is a finding', () => {
  const dir = project(undefined, { check: '# usage: ./check, or ./check --one <test file>', 'test/a.test.js': "test('a', () => {})" });
  const { run, calls } = runner((command) => (command === './check' ? { status: 2, ms: 3000 } : { status: 0, ms: 45_000 }));

  const { out, findings } = readiness(dir, [], { run });

  assert.deepEqual(calls, ['./check', './check --one test/a.test.js']);
  assert.match(out, /^check: 3\.0s, failing with exit 2$/m);
  assert.match(out, /^test one: 45\.0s \(\.\/check --one test\/a\.test\.js\)$/m);
  assert.ok(findings.some((f) => /check fails \(exit 2\); fix: make \.\/check pass/.test(f)), findings.join('\n'));
  assert.ok(findings.some((f) => /test one takes 45\.0s; fix:/.test(f)), findings.join('\n'));
});

test("test one isn't timed when nothing says what test-one's argument is", () => {
  const dir = project(undefined, { 'test/a.test.js': "test('a', () => {})" });
  const { run, calls } = runner();

  const { out } = readiness(dir, [], { run });

  assert.deepEqual(calls, ['./check']);
  assert.match(out, /^test one: not timed: test-one's argument isn't known$/m);
});

test("with the .NET + React stack template's check, test one takes a .NET test filter, or a test file under the web app", () => {
  const stack = { name: 'dotnet-react', blanks: { solution: 'App.sln', api: 'src/Api', web: 'web', database: 'none', connection: 'Default' } };
  const check = stackScript(thisRelease().root, stack, 'check').replace(/^#!.*\n/, '');
  const dotnet = project(undefined, { check, 'tests/Api.Tests/ApiTests.cs': '[Fact] public void A() {}' });
  const web = project(undefined, { check, 'web/src/App.test.tsx': "test('a', () => {})" });

  const ran = (dir) => {
    const { run, calls } = runner();
    readiness(dir, [], { run });
    return calls[1];
  };

  assert.equal(ran(dotnet), './check --one ApiTests');
  assert.equal(ran(web), './check --one web/src/App.test.tsx');
});

test('tests are counted by kind, from their paths', () => {
  const dir = project(undefined, {
    'test/a.test.js': "test('a', () => {}); test('b', () => {})",
    'test/integration/db.test.js': "it('c', () => {})",
    'e2e/home.spec.ts': "test('d', async () => {})",
  });

  const { out } = readiness(dir, ['--quick']);

  assert.match(out, /^tests: 2 unit, 1 integration, 1 end-to-end, in 3 files$/m);
});

test('.NET tests in a project that references Mvc.Testing, or that use WebApplicationFactory, count as integration', () => {
  const dir = project(undefined, {
    'tests/Api.Tests/Api.Tests.csproj': '<PackageReference Include="Microsoft.AspNetCore.Mvc.Testing" Version="8.0.0" />',
    'tests/Api.Tests/ApiTests.cs': '[Fact] public void A() {} [Fact] public void B() {}',
    'tests/Web.Tests/Web.Tests.csproj': '<PackageReference Include="xunit" Version="2.9.0" />',
    'tests/Web.Tests/HostTests.cs': 'class HostTests(WebApplicationFactory<Program> app) { [Fact] public void C() {} }',
    'tests/Web.Tests/ModelTests.cs': '[Fact] public void D() {}',
  });

  const { out } = readiness(dir, ['--quick']);

  assert.match(out, /^tests: 1 unit, 3 integration, 0 end-to-end, in 3 files$/m);
});

test('line coverage comes from the coverage role, its report read as lcov or Cobertura', () => {
  const manifest = (report) =>
    validManifest.replace('  ui: [390, 1280]', `  ui: [390, 1280]\n  coverage: { command: ./coverage, report: ${report} }`);
  const lcov = project(manifest('lcov.info'), { coverage: 'printf "SF:a.js\\nLF:10\\nLH:4\\nend_of_record\\n" > lcov.info' });
  const cobertura = project(manifest('cobertura.xml'), { coverage: `echo '<coverage line-rate="0.9" branch-rate="0">' > cobertura.xml` });

  const low = readiness(lcov, [], { run: realRun });
  const high = readiness(cobertura, [], { run: realRun });

  assert.match(low.out, /^coverage: 40% of lines \(lcov\.info\)$/m);
  assert.ok(low.findings.some((f) => /the tests cover 40% of lines; fix:/.test(f)), low.findings.join('\n'));
  assert.match(high.out, /^coverage: 90% of lines \(cobertura\.xml\)$/m);
  assert.ok(!high.findings.some((f) => /coverage/.test(f)), high.findings.join('\n'));
});

test('--quick runs no project command, and says which findings it skipped', () => {
  const dir = project(undefined, { 'test/a.test.js': "test('a', () => {})" });
  const { run, calls } = runner();
  const gh = () => assert.fail('gh ran');

  const { status, out } = readiness(dir, ['--quick'], { run, gh });

  assert.equal(status, 0);
  assert.deepEqual(calls, []);
  assert.match(
    out,
    /^skipped, as --quick runs no command: whether check passes and how long it takes; how long test one takes; the ruleset on the default branch$/m,
  );
});

test("when gh can't tell whether the default branch has a ruleset, it says so rather than reporting a finding", () => {
  const gh = () => {
    throw Object.assign(new Error('gh exited 4'), { stderr: 'gh auth login required\n' });
  };

  const { status, out, findings } = readiness(project(), [], { gh });

  assert.equal(status, 0);
  assert.ok(!findings.some((f) => /ruleset/.test(f)));
  assert.match(out, /^not checked: the ruleset on the default branch, as gh failed: gh auth login required$/m);
});

test('a ruleset that requires no factory status check is a finding naming the gap, and the ruleset init proposes as the fix', () => {
  const prOnly = [{ type: 'pull_request', ruleset_id: 1 }];
  const otherCheck = [{ type: 'required_status_checks', ruleset_id: 1, parameters: { required_status_checks: [{ context: 'build' }] } }];

  for (const rules of [prOnly, otherCheck]) {
    const line = readiness(project(), [], { gh: ghWith(rules) }).findings.find((f) => /ruleset/.test(f));

    assert.match(line ?? '', /the default branch's ruleset doesn't require the factory status check, so a PR that fails check can still merge; fix: .*factory init proposes/);
  }
  assert.ok(!readiness(project()).findings.some((f) => /ruleset/.test(f)));
});

test('configured external tools are listed, not reported as findings', () => {
  const dir = project(undefined, {
    'sonar-project.properties': 'sonar.projectKey=x',
    'codecov.yml': 'coverage: {}',
    '.coderabbit.yaml': 'reviews: {}',
  });

  const { out, findings } = readiness(dir, ['--quick']);

  assert.match(out, /^external tools: SonarQube, Codecov, CodeRabbit$/m);
  assert.ok(!findings.some((f) => /SonarQube|Codecov|CodeRabbit/.test(f)));
});

test('factory readiness --quick on the CLI prints its findings and exits zero', () => {
  const bin = fileURLToPath(new URL('../bin/factory.js', import.meta.url));

  const { status, stdout } = spawnSync(process.execPath, [bin, 'readiness', '--quick'], { cwd: project(), encoding: 'utf8' });

  assert.equal(status, 0);
  assert.match(stdout, /^readiness: \d+ findings, most limiting first\n1\. no tests;/);
});

test('with a UI in the run contract and no browser an agent can drive on the PATH, it names agent-browser and how to get it', () => {
  const asked = [];
  const onPath = (program) => (asked.push(program), false);
  const line = readiness(project(), ['--quick'], { onPath }).findings.find((f) => /browser/.test(f));

  assert.deepEqual(asked, ['agent-browser']);
  assert.match(line, /no browser an agent can drive/);
  assert.match(line, /fix: install one, such as agent-browser: npm i -g agent-browser && agent-browser install/);
  assert.ok(!readiness(project(), ['--quick']).findings.some((f) => /browser/.test(f)), 'none when one is on the PATH');
  const noUi = project(validManifest.replace('ui: [390, 1280]', 'ui: []'));
  assert.ok(!readiness(noUi, ['--quick'], { onPath }).findings.some((f) => /browser/.test(f)), 'none without a UI');
});
