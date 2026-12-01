import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { parse } from 'yaml';

const read = (path) => readFileSync(new URL(`../example/${path}`, import.meta.url), 'utf8');

test("the example's devcontainer restores the pinned skills for each of its agents, frozen to the lock (A1)", () => {
  const { postCreateCommand } = JSON.parse(read('.devcontainer/devcontainer.json'));
  const { agents } = parse(read('factory.yaml'));

  assert.equal(postCreateCommand, `npx --yes skills@1.9.0 install --frozen-lockfile --agent ${agents.join(' ')}`);
});

test("the example doesn't commit installed skills, which its devcontainer and CI restore, or run state", () => {
  assert.deepEqual(read('.gitignore').split('\n').filter(Boolean), ['.factory/', '.agents/skills/', '.claude/skills/']);
});
