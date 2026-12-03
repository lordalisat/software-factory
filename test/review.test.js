import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { home, project, validManifest } from './fixtures.js';
import { AXES, specLine } from '../src/review.js';

const bin = fileURLToPath(new URL('../bin/factory.js', import.meta.url));
const securityBrief = readFileSync(new URL('../skills/security-review/SKILL.md', import.meta.url), 'utf8');
const codeReviewSkill = readFileSync(new URL('../skills/code-review/SKILL.md', import.meta.url), 'utf8');
const specBrief = readFileSync(new URL('../skills/spec-review/REVIEW.md', import.meta.url), 'utf8');
const experienceBrief = readFileSync(new URL('../skills/experience-review/REVIEW.md', import.meta.url), 'utf8');

/**
 * A folder of stub programs, never a real agent: each records its arguments, and the API keys
 * it was given, as one JSON line in `calls`, reads stdin when it's `gh`, and prints `output`.
 */
function stubs(output = 'security: pass\n', programs = ['claude', 'codex', 'opencode', 'pi', 'gh'], status = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-stubs-'));
  const calls = join(dir, 'calls');
  for (const program of programs) {
    writeFileSync(
      join(dir, program),
      `#!${process.execPath}
const { appendFileSync, readFileSync } = process.getBuiltinModule('node:fs');
const stdin = ${JSON.stringify(program)} === 'gh' ? readFileSync(0, 'utf8') : undefined;
const recorded = (k) => ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'GITHUB_TOKEN', 'GH_TOKEN'].includes(k) || k.startsWith('GIT_CONFIG_');
const keys = Object.fromEntries(Object.keys(process.env).filter((k) => recorded(k) && process.env[k]).sort().map((k) => [k, process.env[k]]));
appendFileSync(${JSON.stringify(calls)}, JSON.stringify({ program: ${JSON.stringify(program)}, args: process.argv.slice(2), keys, stdin }) + '\\n');
process.stdout.write(${JSON.stringify(program === 'gh' ? '' : output)});
process.exit(${status});
`,
      { mode: 0o755 },
    );
  }
  return { dir, calls: () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n').map(JSON.parse) : []) };
}

/** Run `factory review ...` in `dir` with only the stubs on PATH, a temp HOME and `env` added. */
function factoryReview(dir, stub, args, env = {}) {
  const base = Object.fromEntries(
    Object.entries(process.env).filter(([k]) => !/^(GITHUB_|CI$|XDG_CONFIG_HOME$|ANTHROPIC_API_KEY$|OPENAI_API_KEY$|CODEX_API_KEY$|GH_TOKEN$|GIT_CONFIG_)/.test(k)),
  );
  return spawnSync(process.execPath, [bin, 'review', ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...base, HOME: home(), PATH: `${stub.dir}:/usr/bin:/bin`, ...env },
  });
}

/** A GitHub pull_request event file, with `body` as the PR's body. */
function prEvent(body = 'Fixes the thing.\n\nSpec: `specs/login.md`\n') {
  const path = join(mkdtempSync(join(tmpdir(), 'factory-event-')), 'event.json');
  writeFileSync(path, JSON.stringify({ pull_request: { number: 7, body, base: { ref: 'main' } } }));
  return path;
}

/** Whether an agent's argument is the review's prompt. */
const isPrompt = (arg) => arg.includes('Your input, and nothing else:');

const ci = (extra = {}) => ({ GITHUB_ACTIONS: 'true', GITHUB_EVENT_PATH: prEvent(), ANTHROPIC_API_KEY: 'sk-test', ...extra });

// Locally

test('locally, each supported agent runs the review in its own headless command', () => {
  const expected = {
    'claude-code': ['claude', '-p'],
    codex: ['codex', 'exec'],
    opencode: ['opencode', 'run'],
    pi: ['pi', '-p'],
  };
  for (const [agent, [program, flag]] of Object.entries(expected)) {
    const stub = stubs();
    const { status, stdout } = factoryReview(project(), stub, ['security', '--agent', agent]);

    assert.equal(status, 0, agent);
    assert.equal(stdout, 'security: pass\n', agent);
    const [call] = stub.calls();
    assert.equal(call.program, program, agent);
    assert.ok(call.args.includes(flag), agent);
  }
});

test("locally, the agent comes from the person's config when not on the command line", () => {
  const stub = stubs();
  const config = mkdtempSync(join(tmpdir(), 'factory-config-'));
  mkdirSync(join(config, 'factory'));
  writeFileSync(join(config, 'factory', 'config.yaml'), 'agent: pi\n');

  const { status } = factoryReview(project(), stub, ['security'], { XDG_CONFIG_HOME: config });

  assert.equal(status, 0);
  assert.equal(stub.calls()[0].program, 'pi');
});

test('the command line wins over the config', () => {
  const stub = stubs();
  const config = mkdtempSync(join(tmpdir(), 'factory-config-'));
  mkdirSync(join(config, 'factory'));
  writeFileSync(join(config, 'factory', 'config.yaml'), 'agent: pi\n');

  factoryReview(project(), stub, ['security', '--agent', 'codex'], { XDG_CONFIG_HOME: config });

  assert.equal(stub.calls()[0].program, 'codex');
});

test('locally, without an agent it says how to name one, and runs nothing', () => {
  const stub = stubs();
  const { status, stderr } = factoryReview(project(), stub, ['security']);

  assert.equal(status, 2);
  assert.match(stderr, /pass --agent <claude-code\|codex\|opencode\|pi>, or set agent: in ~\/\.config\/factory\/config\.yaml/);
  assert.deepEqual(stub.calls(), []);
});

test("an agent that isn't installed is named, with a fix", () => {
  const stub = stubs(undefined, []);
  const { status, stderr } = factoryReview(project(), stub, ['security', '--agent', 'codex']);

  assert.equal(status, 1);
  assert.match(stderr, /can't run codex for codex: ENOENT; install it, or pass --agent/);
});

test('an unknown axis or agent exits 2 and lists the known ones', () => {
  const stub = stubs();
  assert.match(factoryReview(project(), stub, ['style', '--agent', 'pi']).stderr, /unknown review axis: style; axes: spec-review, security/);
  assert.match(factoryReview(project(), stub, ['security', '--agent', 'cursor']).stderr, /unknown agent: cursor; agents: claude-code, codex, opencode, pi/);
  assert.deepEqual(stub.calls(), []);
});

test("the agent's exit code is the review's", () => {
  const stub = stubs('', ['pi'], 3);
  assert.equal(factoryReview(project(), stub, ['security', '--agent', 'pi']).status, 3);
});

// What a review starts from (A12)

test('the security review starts from only its brief and the diff against the fixed point, default origin/HEAD', () => {
  const stub = stubs();
  factoryReview(project(), stub, ['security', '--agent', 'pi']);
  const prompt = stub.calls()[0].args.find(isPrompt);

  assert.ok(prompt.startsWith('Review `git diff origin/HEAD...HEAD` for security issues.'));
  assert.match(prompt, /Hunt for:/);
  assert.doesNotMatch(prompt, /<fixed-point>|## Process|The Security review of the before-PR checkpoint/);
  assert.match(prompt, /Your input, and nothing else:\n- The diff: `git diff origin\/HEAD\.\.\.HEAD`, with its commits from `git log origin\/HEAD\.\.HEAD --oneline`\.\n\n/);
  assert.doesNotMatch(prompt, /The spec:/);
});

test('--base sets the fixed point, and a given spec is part of the input', () => {
  const stub = stubs();
  factoryReview(project(), stub, ['security', 'specs/login.md', '--agent', 'pi', '--base', 'main']);
  const prompt = stub.calls()[0].args.find(isPrompt);

  assert.match(prompt, /git diff main\.\.\.HEAD/);
  assert.match(prompt, /- The spec: `specs\/login\.md`\./);
});

test('the spec review starts from only REVIEW.md and the spec, without the diff', () => {
  const stub = stubs();
  factoryReview(project(), stub, ['spec-review', 'specs/login.md', '--agent', 'pi']);
  const prompt = stub.calls()[0].args.find(isPrompt);

  assert.ok(prompt.startsWith(specBrief.trim()));
  assert.match(prompt, /Your input, and nothing else:\n- The spec: `specs\/login\.md`\.\n/);
  assert.doesNotMatch(prompt, /git diff/);
});

test("the code review starts from the override's brief, which follows upstream-code-review, with the diff and the spec", () => {
  const stub = stubs();
  factoryReview(project(), stub, ['code-review', 'specs/login.md', '--agent', 'pi', '--base', 'main']);
  const prompt = stub.calls()[0].args.find(isPrompt);

  assert.match(prompt, /^Review `git diff main\.\.\.HEAD` by following the `upstream-code-review` skill/);
  assert.doesNotMatch(prompt, /<fixed-point>|## 1\./);
  assert.match(prompt, /Your input, and nothing else:\n- The diff: `git diff main\.\.\.HEAD`.*\n- The spec: `specs\/login\.md`\.\n/);
});

test('the code review runs without a spec, and its brief then asks for the Standards axis only', () => {
  const stub = stubs();
  const { status } = factoryReview(project(), stub, ['code-review', '--agent', 'pi']);
  const prompt = stub.calls()[0].args.find(isPrompt);

  assert.equal(status, 0);
  assert.match(prompt, /when it names none, run only the Standards axis/);
  assert.doesNotMatch(prompt, /- The spec:/);
});

test('the experience review starts from only REVIEW.md, the diff and the spec when given', () => {
  const stub = stubs();
  factoryReview(project(), stub, ['experience-review', 'specs/login.md', '--agent', 'pi', '--base', 'main']);
  const prompt = stub.calls()[0].args.find(isPrompt);

  assert.ok(prompt.startsWith(experienceBrief.trim().replaceAll('<fixed-point>', 'main')));
  assert.match(prompt, /UX baseline/);
  assert.doesNotMatch(prompt, /<fixed-point>/);
  assert.match(prompt, /Your input, and nothing else:\n- The diff: `git diff main\.\.\.HEAD`.*\n- The spec: `specs\/login\.md`\.\n/);
});

test('the experience review runs the app, so its session may run commands; the others only read', () => {
  const stub = stubs();
  factoryReview(project(), stub, ['experience-review', '--agent', 'claude-code']);
  factoryReview(project(), stub, ['security', '--agent', 'claude-code']);
  const [experience, security] = stub.calls().map((c) => c.args[c.args.indexOf('--allowedTools') + 1]);

  assert.match(experience, /Write,Bash$/);
  assert.doesNotMatch(security, /Write/);
});

test('in CI, the experience review is skipped: it runs the app, which only a local review does', () => {
  const stub = stubs();
  const { status, stdout } = factoryReview(project(), stub, ['experience-review'], ci());

  assert.equal(status, 0);
  assert.equal(stdout, 'experience-review review skipped: it runs the app, which only a local review does\n');
  assert.deepEqual(stub.calls(), []);
});

test('the spec review needs a spec', () => {
  const stub = stubs();
  const { status, stderr } = factoryReview(project(), stub, ['spec-review', '--agent', 'pi']);

  assert.equal(status, 2);
  assert.match(stderr, /the spec-review review needs a spec: factory review spec-review <spec-path>/);
});

test('the axes are the names the review skills give their fallback', () => {
  assert.deepEqual(Object.keys(AXES), ['spec-review', 'security', 'experience-review', 'code-review']);
  assert.match(securityBrief, /`factory review security`/);
  assert.match(readFileSync(new URL('../skills/experience-review/SKILL.md', import.meta.url), 'utf8'), /`factory review experience-review`/);
  assert.match(codeReviewSkill, /`factory review code-review \[<spec-path>\]`/);
  assert.match(readFileSync(new URL('../skills/spec-review/SKILL.md', import.meta.url), 'utf8'), /`factory review spec-review <spec-path>`/);
});

// In CI

test("in CI, the review runs the manifest's first agent and posts its report as a PR comment", () => {
  const stub = stubs('security: pass\n- nothing found\n');
  const dir = project(validManifest.replace('agents: [claude-code, codex, opencode, pi]', 'agents: [codex, claude-code]'));

  const { status, stdout } = factoryReview(dir, stub, ['security', '--agent', 'pi'], ci({ OPENAI_API_KEY: 'sk-openai' }));

  assert.equal(status, 0);
  assert.equal(stdout, 'security: pass\n- nothing found\n');
  const [agent, gh] = stub.calls();
  assert.equal(agent.program, 'codex');
  assert.equal(agent.keys.CODEX_API_KEY, 'sk-openai');
  assert.match(agent.args.find(isPrompt), /git diff origin\/main\.\.\.HEAD/);
  assert.deepEqual(gh.args, ['pr', 'comment', '7', '--body-file', '-']);
  assert.equal(
    gh.stdin,
    '## security review (advisory)\n\nsecurity: pass\n- nothing found\n\n' +
      '<sub>`factory review security` with codex, against `specs/login.md`. Advisory: it never blocks a merge.</sub>\n',
  );
});

test("in CI, the spec comes from the PR's Spec: line", () => {
  const stub = stubs('spec-review: pass\n');
  const { status } = factoryReview(project(), stub, ['spec-review'], ci());

  assert.equal(status, 0);
  assert.match(stub.calls()[0].args.find(isPrompt), /- The spec: `specs\/login\.md`\./);
});

test('in CI, a PR without a Spec: line skips the spec review, and the security review runs without a spec', () => {
  const env = ci({ GITHUB_EVENT_PATH: prEvent('No spec here.') });
  const stub = stubs();

  const skipped = factoryReview(project(), stub, ['spec-review'], env);
  assert.equal(skipped.status, 0);
  assert.equal(skipped.stdout, 'spec-review review skipped: the PR has no Spec: line\n');
  assert.deepEqual(stub.calls(), []);

  factoryReview(project(), stub, ['security'], env);
  assert.doesNotMatch(stub.calls()[0].args.find(isPrompt), /The spec:/);
});

test('in CI, a verdict of fail still exits 0: the review never blocks a merge', () => {
  const stub = stubs('security: fail\n- src/a.js:3: injection\n');
  assert.equal(factoryReview(project(), stub, ['security'], ci()).status, 0);
  assert.equal(stub.calls().length, 2);
});

test('in CI, the agent gets only the keys it runs on, and its report never shows a secret the job holds', () => {
  const stub = stubs('security: fail\n- leaked ghp_secret and sk-test\n');
  const { stdout } = factoryReview(project(), stub, ['security'], ci({ GITHUB_TOKEN: 'ghp_secret', GH_TOKEN: 'ghs_job', OPENAI_API_KEY: 'sk-openai' }));
  const [agent, gh] = stub.calls();

  assert.deepEqual(agent.keys, { ANTHROPIC_API_KEY: 'sk-test' });
  assert.equal(gh.keys.GH_TOKEN, 'ghs_job');
  assert.equal(stdout, 'security: fail\n- leaked [redacted] and [redacted]\n');
  assert.match(gh.stdin, /- leaked \[redacted\] and \[redacted\]/);
});

test("in CI, the agent never sees a token through git's environment config", () => {
  const stub = stubs();
  factoryReview(project(), stub, ['security'], ci({
    GIT_CONFIG_COUNT: '1',
    GIT_CONFIG_KEY_0: 'url.https://x-access-token:ghp_secret@github.com/.insteadOf',
    GIT_CONFIG_VALUE_0: 'https://github.com/',
  }));
  const [agent] = stub.calls();

  assert.deepEqual(agent.keys, { ANTHROPIC_API_KEY: 'sk-test' });
});

test('in CI without an API key for the agent, the review is skipped, and exits 0', () => {
  const stub = stubs();
  const { status, stdout } = factoryReview(project(), stub, ['security'], ci({ ANTHROPIC_API_KEY: '' }));

  assert.equal(status, 0);
  assert.equal(stdout, 'security review skipped: claude-code needs ANTHROPIC_API_KEY, and the project provides none\n');
  assert.deepEqual(stub.calls(), []);
});

test('in CI, an agent that fails posts no comment', () => {
  const stub = stubs('', ['claude', 'gh'], 1);
  const { status, stderr } = factoryReview(project(), stub, ['security'], ci());

  assert.equal(status, 1);
  assert.match(stderr, /claude exited 1; no comment posted/);
  assert.deepEqual(stub.calls().map((c) => c.program), ['claude']);
});

test('specLine reads the path from a Spec: line, with or without backticks', () => {
  assert.equal(specLine('a\nSpec: `specs/x.md`\nb'), 'specs/x.md');
  assert.equal(specLine('Spec: specs/x.md'), 'specs/x.md');
  assert.equal(specLine('The Spec: is missing'), undefined);
  assert.equal(specLine(null), undefined);
});

test("experience-review makes a seed missing a state this diff adds a hard finding; other seed gaps stay gaps", () => {
  const report = experienceBrief.slice(experienceBrief.indexOf('## Report'));
  const hard = report.split('\n').find((line) => line.startsWith('- **Hard findings**'));
  const gaps = report.split('\n').find((line) => line.startsWith('- **Gaps**'));

  assert.match(hard, /seed.*state this diff adds/);
  assert.match(gaps, /other states the seed lacks/);
  assert.match(readFileSync(new URL('../skills/experience-review/SKILL.md', import.meta.url), 'utf8'), /seed.*state the diff adds.*hard finding/);
});

test("experience-review seeds each state the touched screens need by name, empty included, and opens the app at serve's url: line, signing in with its login: line", () => {
  const read = experienceBrief.slice(experienceBrief.indexOf('## Read'), experienceBrief.indexOf('## Walk'));
  assert.match(read, /`run\.seed <state>`/);
  assert.match(read, /`empty`/);
  assert.match(read, /with no argument[^\n]*lists/);
  assert.match(read, /`url:`/);
  assert.match(read, /`login:`/);
  assert.match(readFileSync(new URL('../skills/experience-review/SKILL.md', import.meta.url), 'utf8'), /`empty` included/);
});

test('experience-review checks a browser it can drive is available before it starts, and says how to get one when not', () => {
  const skill = readFileSync(new URL('../skills/experience-review/SKILL.md', import.meta.url), 'utf8');
  for (const text of [skill, experienceBrief]) {
    assert.match(text, /browser you can drive/);
    assert.match(text, /agent-browser/);
    assert.match(text, /npm i -g agent-browser && agent-browser install/);
  }
});
