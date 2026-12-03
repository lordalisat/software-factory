import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { project, ruleResult, validManifest } from './fixtures.js';

const AGENT = '.claude/agents/reviewer.md';
const SOURCE = 'adapters/claude-code/agents/reviewer.md';
const shipped = readFileSync(new URL(`../${SOURCE}`, import.meta.url), 'utf8');
const agentResult = (dir) => ruleResult(dir, 'agent files');

test('the Claude Code reviewer agent reads and runs, and can never edit', () => {
  const front = parse(shipped.match(/^---\n([\s\S]*?)\n---\n/)[1]);
  assert.equal(front.name, 'reviewer');
  assert.match(front.description, /review skills' sub-agents/);
  const tools = front.tools.split(',').map((t) => t.trim());
  assert.deepEqual(tools.sort(), ['Bash', 'Glob', 'Grep', 'Read']);
  assert.match(shipped, /never edit/i);
});

test("each review skill starts its sub-agents as the reviewer agent where the agent has agent types", () => {
  for (const skill of ['code-review', 'experience-review', 'security-review', 'spec-review', 'implement-and-review']) {
    const text = readFileSync(new URL(`../skills/${skill}/SKILL.md`, import.meta.url), 'utf8');
    assert.match(text, /as the `reviewer` agent where your agent supports agent types/, skill);
  }
});

test("the example's reviewer agent is the release's", () => {
  assert.equal(readFileSync(new URL(`../example/${AGENT}`, import.meta.url), 'utf8'), shipped);
});

test("a project listing Claude Code with the release's reviewer agent passes the agent files rule", () => {
  assert.equal(agentResult(project()).status, 'pass');
});

test('a project listing Claude Code without the reviewer agent, or with an edited one, fails, with a fix', () => {
  const missing = project();
  rmSync(join(missing, AGENT));
  assert.deepEqual(agentResult(missing).problems, [
    {
      key: AGENT,
      message: `${AGENT} is missing`,
      fix: `run factory upgrade, which writes it, or copy ${SOURCE} from the factory at v0.1.0`,
    },
  ]);

  const edited = project();
  writeFileSync(join(edited, AGENT), `${shipped}Also fix what you find.\n`);
  assert.deepEqual(agentResult(edited).problems, [
    {
      key: AGENT,
      message: `${AGENT} differs from the factory's ${SOURCE}`,
      fix: `replace ${AGENT} with ${SOURCE} from the factory at v0.1.0, and don't edit the copy; give a reviewer of the project's own another name`,
    },
  ]);
});

test("a project that doesn't list Claude Code needs no reviewer agent", () => {
  const dir = project(validManifest.replace('agents: [claude-code, codex, opencode, pi]', 'agents: [codex]'));
  rmSync(join(dir, AGENT));
  assert.equal(agentResult(dir).status, 'pass');
});
