import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AGENT_NAMES, keysFor, runHeadless } from '../src/headless.js';

// Headless agent sessions, with a recording spawn in place of the agent: no test runs a real one.

/** A spawn that records each call and answers with `stdout` and `status`. */
function recorder({ stdout = 'security: pass\n', status = 0, error } = {}) {
  const calls = [];
  const spawn = (program, args, options) => {
    calls.push({ program, args, options });
    return error ? { error: { code: error }, status: null } : { stdout, status };
  };
  return { spawn, calls };
}

const JOB = {
  PATH: '/usr/bin',
  ANTHROPIC_API_KEY: 'sk-ant',
  OPENAI_API_KEY: 'sk-openai',
  FACTORY_TOKEN: 'ghp_factory',
  GH_TOKEN: 'ghs_job',
  GITHUB_TOKEN: 'ghs_github',
  GIT_CONFIG_COUNT: '1',
  GIT_CONFIG_KEY_0: 'url.https://x-access-token:ghp_factory@github.com/.insteadOf',
};
const secrets = (env) => Object.keys(env).filter((k) => k in JOB && k !== 'PATH').sort();

test('the supported agents are the four each release is tried with', () => {
  assert.deepEqual(AGENT_NAMES, ['claude-code', 'codex', 'opencode', 'pi']);
});

test('Claude Code and Codex only read, unless the session runs the app', () => {
  const at = (agent, runsApp) => {
    const r = recorder();
    runHeadless(agent, 'the prompt', { cwd: '/p', env: {}, runsApp, spawn: r.spawn });
    return r.calls[0].args;
  };
  const claude = at('claude-code', false);
  assert.equal(claude[claude.indexOf('--allowedTools') + 1], 'Read,Grep,Glob,Bash(git diff:*),Bash(git log:*),Bash(git show:*)');
  assert.deepEqual(at('codex', false).slice(0, 3), ['exec', '--sandbox', 'read-only']);

  const claudeApp = at('claude-code', true);
  assert.equal(claudeApp[claudeApp.indexOf('--allowedTools') + 1], 'Read,Grep,Glob,Write,Bash');
  assert.deepEqual(at('codex', true).slice(0, 5), ['exec', '--sandbox', 'workspace-write', '-c', 'sandbox_workspace_write.network_access=true']);
});

test('locally the session gets the whole environment and the terminal', () => {
  const r = recorder();
  const run = runHeadless('pi', 'the prompt', { cwd: '/p', env: JOB, spawn: r.spawn });

  assert.deepEqual(r.calls[0], { program: 'pi', args: ['-p', 'the prompt'], options: { cwd: '/p', env: JOB, stdio: 'inherit' } });
  assert.equal(run.status, 0);
  assert.equal(run.report, undefined);
});

test('in CI each agent gets only the keys it runs on: no GitHub or factory token, and no git config', () => {
  const expected = {
    'claude-code': ['ANTHROPIC_API_KEY'],
    codex: ['OPENAI_API_KEY'],
    opencode: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'],
    pi: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'],
  };
  for (const agent of AGENT_NAMES) {
    const r = recorder();
    runHeadless(agent, 'p', { cwd: '/p', env: JOB, ci: true, spawn: r.spawn });
    const { env } = r.calls[0].options;

    assert.deepEqual(secrets(env), expected[agent], agent);
    assert.deepEqual(keysFor(agent), expected[agent], agent);
    assert.equal(env.PATH, '/usr/bin', agent);
  }
});

test('in CI Codex gets its key as CODEX_API_KEY too, the name it reads in headless runs', () => {
  const r = recorder();
  runHeadless('codex', 'p', { cwd: '/p', env: JOB, ci: true, spawn: r.spawn });

  assert.equal(r.calls[0].options.env.CODEX_API_KEY, 'sk-openai');
});

test("in CI the report has every secret the job holds redacted, even the agent's own key", () => {
  const r = recorder({ stdout: 'found ghp_factory, ghs_job, ghs_github, sk-ant and sk-openai\n', status: 1 });
  const run = runHeadless('claude-code', 'p', { cwd: '/p', env: JOB, ci: true, spawn: r.spawn });

  assert.equal(run.report, 'found [redacted], [redacted], [redacted], [redacted] and [redacted]\n');
  assert.equal(run.status, 1);
});

test("a program that can't run is named, with the spawn error's code", () => {
  const r = recorder({ error: 'ENOENT' });
  const run = runHeadless('codex', 'p', { cwd: '/p', env: {}, ci: true, spawn: r.spawn });

  assert.equal(run.program, 'codex');
  assert.equal(run.error, 'ENOENT');
});
