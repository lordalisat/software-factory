import { test } from 'node:test';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { project, ruleResult } from './fixtures.js';

const WORKFLOW = '.github/workflows/factory.yml';
const template = readFileSync(new URL('../templates/factory.yml', import.meta.url), 'utf8');
const ciResult = (dir) => ruleResult(dir, 'CI workflow');

test('a workflow copy that matches the release template passes', () => {
  assert.equal(ciResult(project()).status, 'pass');
});

test('a workflow copy that differs from the release template fails, with a fix', () => {
  const dir = project();
  writeFileSync(join(dir, WORKFLOW), template.replace('factory doctor', 'true'));

  assert.deepEqual(ciResult(dir), {
    rule: 'CI workflow',
    status: 'fail',
    problems: [
      {
        key: WORKFLOW,
        message: `${WORKFLOW} differs from the workflow template of factory 0.1.0`,
        fix: `replace ${WORKFLOW} with templates/factory.yml from the factory at v0.1.0, and don't edit the copy`,
      },
    ],
  });
});

test('a project without the workflow copy fails, with a fix', () => {
  const dir = project();
  rmSync(join(dir, WORKFLOW));

  assert.deepEqual(ciResult(dir).problems, [
    {
      key: WORKFLOW,
      message: `${WORKFLOW} is missing`,
      fix: `add ${WORKFLOW}: copy templates/factory.yml from the factory at v0.1.0`,
    },
  ]);
});

test('the workflow fetches the factory at the pinned release with a token, then runs the doctor and the check', () => {
  assert.match(template, /FACTORY_TOKEN: \$\{\{ secrets\.FACTORY_TOKEN \}\}/);
  assert.match(
    template,
    /npx --yes --allow-git=root --package="git\+https:\/\/github\.com\/lordalisat\/software-factory\.git#v\$\(yq '\.factory' factory\.yaml\)" factory doctor/,
  );
  assert.match(template, /sh -c "\$\(yq '\.run\.check' factory\.yaml\)"/);
});

test('the workflow needs no agent and no API key', () => {
  assert.deepEqual([...new Set(template.match(/secrets\.\w+/g))], ['secrets.FACTORY_TOKEN']);
  assert.doesNotMatch(template, /claude|codex|opencode|anthropic|openai|api.key/i);
});

test("the example's workflow copy is the release template", () => {
  assert.equal(readFileSync(new URL(`../example/${WORKFLOW}`, import.meta.url), 'utf8'), template);
});

test('the workflow restores the skills frozen to the lock, after the doctor and before the check', () => {
  const doctor = template.indexOf('factory doctor\n');
  const restore = template.indexOf('npx --yes skills@1.9.0 install --frozen-lockfile\n');
  const check = template.indexOf("yq '.run.check'");

  assert.ok(doctor > 0 && doctor < restore && restore < check, 'doctor, then restore, then check');
});
