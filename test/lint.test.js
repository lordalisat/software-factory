import { test } from 'node:test';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';
import { lintSkills } from '../src/lint.js';

/** A temp skills root with `files` by path. */
function skills(files) {
  const root = mkdtempSync(join(tmpdir(), 'skills-'));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  }
  return root;
}

const brief = (findings) => findings.map(({ line, term, kind, level }) => [line, term, kind, level]);

test('an owned skill naming an agent tool, environment variable or folder fails, with the line and a neutral wording (A11)', () => {
  const root = skills({
    'batch/SKILL.md': [
      '# batch',
      'Use AskUserQuestion to confirm the batch.',
      'Read $CLAUDE_PROJECT_DIR/factory.yaml.',
      'Skills live in .claude/skills/.',
      'Review it with the Agent tool.',
      'Ask the person, then run the code-review skill.',
    ].join('\n'),
  });

  const findings = lintSkills([root]);

  assert.deepEqual(brief(findings), [
    [2, 'AskUserQuestion', 'tool', 'error'],
    [3, 'CLAUDE_PROJECT_DIR', 'environment variable', 'error'],
    [4, '.claude/', 'folder', 'error'],
    [5, 'Agent', 'tool', 'error'],
  ]);
  assert.equal(findings[0].neutral, 'ask the person');
  assert.match(findings[3].neutral, /fresh context/);
});

test('files beside SKILL.md are linted too', () => {
  const root = skills({ 'batch/SKILL.md': '# batch', 'batch/references/codex.md': 'Call apply_patch.' });

  assert.deepEqual(brief(lintSkills([root])), [[1, 'apply_patch', 'tool', 'error']]);
});

test('the same in an upstream skill warns and does not fail', () => {
  const root = skills({ 'tdd/SKILL.md': 'Use the Task tool.' });

  assert.deepEqual(brief(lintSkills([root], ['tdd'])), [[1, 'Task', 'tool', 'warning']]);
});

test('agent adapters are exempt', () => {
  const root = skills({ 'batch/SKILL.md': '# batch', 'batch/adapters/claude-code/hook.md': 'Write .claude/settings.json.' });

  assert.deepEqual(lintSkills([root]), []);
});

test('neutral wording and a missing root pass', () => {
  const root = skills({ 'batch/SKILL.md': 'Ask the person. Put skills in .agents/skills/. Read the file.' });

  assert.deepEqual(lintSkills([root, join(root, 'nope')]), []);
});
