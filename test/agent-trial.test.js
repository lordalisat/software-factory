import { test } from 'node:test';
import assert from 'node:assert/strict';
import { record, trial, verdict } from '../scripts/agent-trial.js';

const notes = (lines) => `# Release notes\n\n## v0.2.0\n\n### Agent trial\n\n${lines.join('\n')}\n\n## v0.1.0\n\n- pi: fail — old\n`;
const all = ['claude-code', 'codex', 'opencode', 'pi'];

test('a release passes the trial verdict when its notes record a pass for every supported agent', () => {
  const text = notes(all.map((agent) => `- ${agent}: pass — https://github.com/o/scratch/pull/1`));
  assert.deepEqual(verdict(text, '0.2.0', all), []);
});

test('a supported agent that failed its trial, or has no result, blocks the release', () => {
  const text = notes(['- claude-code: pass — pr', '- codex: fail — open-pr stopped: no sub-agents', '- opencode: pass — pr']);
  assert.deepEqual(verdict(text, '0.2.0', all), [
    'codex failed its trial (open-pr stopped: no sub-agents): fix it and run its trial again, or take it off the supported list with a note',
    'pi has no trial result for v0.2.0: run its trial',
  ]);
  assert.deepEqual(verdict(text, '0.3.0', all), ['RELEASE-NOTES.md has no ## v0.3.0 section: run the agent trial']);
});

test('an agent that failed may leave the supported list, but only with a note saying why', () => {
  const left = ['claude-code', 'codex', 'opencode'];
  assert.deepEqual(verdict(notes([...left.map((a) => `- ${a}: pass — pr`), '- pi: fail — skills from .agents/ not loaded; left the supported list']), '0.2.0', left), []);
  assert.deepEqual(verdict(notes([...left.map((a) => `- ${a}: pass — pr`), '- pi: fail']), '0.2.0', left), [
    'pi failed its trial and left the supported list without a note: say why in its line',
  ]);
});

/** A recording runner: each call's program and arguments, answering with `answers[program]` or a pass. */
function runner(answers = {}) {
  const calls = [];
  const run = (program, args, opts) => {
    calls.push([program, ...args, opts.cwd]);
    const answer = answers[args.includes('pr') ? 'gh pr' : args.includes('doctor') ? 'doctor' : args.includes('before-pr') ? 'before-pr' : program];
    return answer ?? { status: 0, stdout: 'https://github.com/o/scratch/pull/7\n' };
  };
  return { run, calls };
}

test("a trial branches from the base, hands the agent the change interactively, then checks the doctor, before-PR results and the PR", () => {
  const { run, calls } = runner();
  const result = trial('codex', { repo: '/scratch', base: 'origin/main', version: '0.2.0-rc.1', run, factory: '/f/bin/factory.js' });

  assert.deepEqual(result, { agent: 'codex', result: 'pass', note: 'v0.2.0-rc.1, https://github.com/o/scratch/pull/7' });
  assert.deepEqual(calls.map((c) => c.slice(0, 2)), [
    ['git', 'switch'],
    ['codex', calls[1][1]],
    [process.execPath, '/f/bin/factory.js'],
    [process.execPath, '/f/bin/factory.js'],
    ['gh', 'pr'],
  ]);
  assert.deepEqual(calls[0], ['git', 'switch', '-c', 'trial/v0.2.0-rc.1-codex', 'origin/main', '/scratch']);
  assert.match(calls[1][1], /build skill.*\.scratch\/trial\/.*open-pr skill/s);
  assert.deepEqual(calls[4].slice(0, 4), ['gh', 'pr', 'view', 'trial/v0.2.0-rc.1-codex']);
});

test('a trial fails with every check that failed, or when the agent is not installed', () => {
  const { run } = runner({ doctor: { status: 1 }, 'gh pr': { status: 1, stdout: '' } });
  assert.deepEqual(trial('pi', { repo: '/s', base: 'main', version: '0.2.0-rc.1', run, factory: 'f' }), {
    agent: 'pi',
    result: 'fail',
    note: 'v0.2.0-rc.1, the doctor fails; no PR for trial/v0.2.0-rc.1-pi',
  });

  const missing = runner({ opencode: { status: null, error: 'ENOENT' } });
  const notInstalled = trial('opencode', { repo: '/s', base: 'main', version: '0.2.0-rc.1', run: missing.run, factory: 'f' });
  assert.deepEqual(notInstalled, { agent: 'opencode', result: 'fail', note: 'v0.2.0-rc.1, opencode is not installed' });
  assert.equal(missing.calls.length, 2, 'nothing is checked after an agent that could not start');
});

test("record writes an agent's result into its release's section of the notes, replacing an earlier one", () => {
  const first = record('# Release notes\n\n## v0.1.0\n\n- pi: pass — old\n', '0.2.0', { agent: 'pi', result: 'fail', note: 'v0.2.0-rc.1, no PR' });
  assert.equal(first, '# Release notes\n\n## v0.2.0\n\n### Agent trial\n\n- pi: fail — v0.2.0-rc.1, no PR\n\n## v0.1.0\n\n- pi: pass — old\n');

  const again = record(first, '0.2.0', { agent: 'pi', result: 'pass', note: 'v0.2.0-rc.2, pr' });
  const added = record(again, '0.2.0', { agent: 'codex', result: 'pass', note: 'v0.2.0-rc.2, pr' });
  assert.equal(added, '# Release notes\n\n## v0.2.0\n\n### Agent trial\n\n- pi: pass — v0.2.0-rc.2, pr\n- codex: pass — v0.2.0-rc.2, pr\n\n## v0.1.0\n\n- pi: pass — old\n');
});

test("record replaces an agent's pending line, and the verdict counts pending as no result", () => {
  const pending = '# Release notes\n\n## v0.1.0\n\n### Agent trial\n\n- codex: pending\n- pi: pending\n';
  assert.deepEqual(verdict(pending, '0.1.0', ['codex']), ['codex has no trial result for v0.1.0: run its trial']);
  assert.equal(
    record(pending, '0.1.0', { agent: 'codex', result: 'pass', note: 'v0.1.0-rc.1, pr' }),
    '# Release notes\n\n## v0.1.0\n\n### Agent trial\n\n- codex: pass — v0.1.0-rc.1, pr\n- pi: pending\n',
  );
});
