import { test } from 'node:test';
import { cpSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { project, ruleResult, validManifest } from './fixtures.js';

const mirrorResult = (dir) => ruleResult(dir, 'skills mirror');

/** Install `name` under .agents/skills, as the restore does. */
function install(dir, name, body = `---\nname: ${name}\n---\n`) {
  mkdirSync(join(dir, '.agents', 'skills', name), { recursive: true });
  writeFileSync(join(dir, '.agents', 'skills', name, 'SKILL.md'), body);
}

/** Link `name` into .claude/skills, as the skills CLI mirrors it. */
function mirror(dir, name) {
  mkdirSync(join(dir, '.claude', 'skills'), { recursive: true });
  symlinkSync(join('..', '..', '.agents', 'skills', name), join(dir, '.claude', 'skills', name));
}

test('a project with nothing installed passes; the restore installs both', () => {
  assert.equal(mirrorResult(project()).status, 'pass');
});

test('skills linked into .claude/skills pass', () => {
  const dir = project();
  install(dir, 'tdd');
  mirror(dir, 'tdd');

  assert.equal(mirrorResult(dir).status, 'pass');
});

test('a skill Claude Code is missing fails, with a fix that restores the mirror', () => {
  const dir = project();
  install(dir, 'tdd');

  assert.deepEqual(mirrorResult(dir).problems, [
    {
      key: '.claude/skills/tdd',
      message: ".claude/skills/tdd is missing, so Claude Code doesn't see tdd",
      fix: 'mirror it with npx skills install --agent claude-code',
    },
  ]);
});

test('a mirror that differs from .agents/skills fails, naming the skill', () => {
  const dir = project();
  install(dir, 'tdd');
  cpSync(join(dir, '.agents', 'skills'), join(dir, '.claude', 'skills'), { recursive: true });
  writeFileSync(join(dir, '.claude', 'skills', 'tdd', 'SKILL.md'), 'edited');
  install(dir, 'grilling');
  mkdirSync(join(dir, '.claude', 'skills', 'implement'));
  writeFileSync(join(dir, '.claude', 'skills', 'implement', 'SKILL.md'), 'only for Claude');

  const result = mirrorResult(dir);

  assert.equal(result.status, 'fail');
  assert.deepEqual(
    result.problems.map((p) => p.message),
    [
      ".claude/skills/grilling is missing, so Claude Code doesn't see grilling",
      '.claude/skills/implement is in the mirror but not in .agents/skills',
      '.claude/skills/tdd differs from .agents/skills/tdd',
    ],
  );
  assert.equal(result.problems[2].fix, 'remove .claude/skills/tdd and mirror it with npx skills install --agent claude-code');
});

test('a project whose only agent is Claude Code needs no mirror: .claude/skills is the install itself', () => {
  const dir = project(validManifest.replace('agents: [claude-code, codex, opencode, pi]', 'agents: [claude-code]'));
  mkdirSync(join(dir, '.claude', 'skills', 'tdd'), { recursive: true });
  writeFileSync(join(dir, '.claude', 'skills', 'tdd', 'SKILL.md'), '---\nname: tdd\n---\n');

  assert.equal(mirrorResult(dir).status, 'pass');
});

test('Claude Code with one agent that uses .agents/skills needs the mirror', () => {
  const dir = project(validManifest.replace('agents: [claude-code, codex, opencode, pi]', 'agents: [claude-code, pi]'));
  install(dir, 'tdd');

  assert.equal(mirrorResult(dir).status, 'fail');
});

test('a project that doesn\'t list Claude Code needs no mirror', () => {
  const dir = project(validManifest.replace('claude-code, ', ''));
  install(dir, 'tdd');

  assert.equal(mirrorResult(dir).status, 'pass');
});

const claudeOnly = () => project(validManifest.replace('agents: [claude-code, codex, opencode, pi]', 'agents: [claude-code]'));

test("a project's own skill in .agents/skills, outside the lock, that Claude Code is missing fails, with a fix that links it", () => {
  for (const dir of [project(), claudeOnly()]) {
    install(dir, 'deploy');

    assert.deepEqual(mirrorResult(dir).problems, [
      {
        key: '.claude/skills/deploy',
        message: ".claude/skills/deploy is missing, so Claude Code doesn't see deploy",
        fix: 'link it with ln -s ../../.agents/skills/deploy .claude/skills/deploy, and commit the link',
      },
    ]);
  }
});

test("a project's own skill linked into .claude/skills passes, with Claude Code alone or with other agents", () => {
  for (const dir of [project(), claudeOnly()]) {
    install(dir, 'deploy');
    mirror(dir, 'deploy');

    assert.equal(mirrorResult(dir).status, 'pass');
  }
});
