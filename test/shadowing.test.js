import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { PERSONAL_FOLDERS } from '../src/shadowing.js';
import { doctor, home, project, ruleResult, validManifest } from './fixtures.js';

const shadowing = (personal, dir = project()) => ruleResult(dir, 'shadowing', personal);

test("each supported agent's personal skills folder is scanned", () => {
  assert.deepEqual(PERSONAL_FOLDERS, ['.claude/skills', '.agents/skills', '.config/opencode/skills', '.pi/agent/skills']);
  for (const folder of PERSONAL_FOLDERS) {
    const result = shadowing(home(`${folder}/tdd`));

    assert.equal(result.status, 'warn', folder);
    assert.deepEqual(result.problems.map((p) => p.key), [`~/${folder}/tdd`]);
  }
});

test('a shadowing skill warns, naming the skill, the folder and the fix', () => {
  const result = shadowing(home('.config/opencode/skills/grilling'));

  assert.deepEqual(result, {
    rule: 'shadowing',
    status: 'warn',
    problems: [
      {
        key: '~/.config/opencode/skills/grilling',
        message: "grilling in ~/.config/opencode/skills shadows the project's grilling",
        fix: 'remove ~/.config/opencode/skills/grilling, or rename it; the project pins grilling',
      },
    ],
  });
});

test('a skill shadowed in two folders warns once per folder', () => {
  const result = shadowing(home('.claude/skills/tdd', '.agents/skills/tdd'));

  assert.deepEqual(result.problems.map((p) => p.key), ['~/.claude/skills/tdd', '~/.agents/skills/tdd']);
});

test('shadowing warns but never fails the doctor', () => {
  const results = doctor(project(), home('.claude/skills/tdd', '.pi/agent/skills/grilling'));

  assert.ok(results.every((r) => r.status === 'pass' || r.rule === 'shadowing'));
  assert.equal(results.find((r) => r.rule === 'shadowing').status, 'warn');
});

test('with no personal folders, as in CI, shadowing passes', () => {
  assert.equal(shadowing(home()).status, 'pass');
});

test('a personal skill with a name not in the lock causes no warning', () => {
  assert.equal(shadowing(home('.claude/skills/grill-me', '.agents/skills/handoff')).status, 'pass');
});

test('a folder without SKILL.md is not a skill, so it shadows nothing', () => {
  const personal = home('.claude/skills/tdd');
  rmSync(join(personal, '.claude/skills/tdd/SKILL.md'));

  assert.equal(shadowing(personal).status, 'pass');
});

test('with no lock, shadowing passes and leaves the lock rule to fail', () => {
  const dir = project();
  rmSync(join(dir, 'skills-lock.json'));

  assert.equal(shadowing(home('.claude/skills/tdd'), dir).status, 'pass');
});

test('shadowing only warns, so a project cannot be excused from it', () => {
  const manifest = `${validManifest}exceptions:\n  - rule: shadowing\n    reason: mine\n`;
  const dir = project(manifest);

  assert.equal(ruleResult(dir, 'accepted exceptions').status, 'fail');
  assert.equal(shadowing(home('.claude/skills/tdd'), dir).status, 'warn');
});

test('shadowing reads only the lock, so it still warns while the manifest names an unknown pack', () => {
  const dir = project(validManifest.replace('pack: pocock', 'pack: nonesuch'));

  assert.equal(shadowing(home('.claude/skills/tdd'), dir).status, 'warn');
});
