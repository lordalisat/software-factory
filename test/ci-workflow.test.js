import { test } from 'node:test';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { parse, stringify } from 'yaml';
import { project, ruleResult } from './fixtures.js';

const WORKFLOW = '.github/workflows/factory.yml';
const template = readFileSync(new URL('../templates/factory.yml', import.meta.url), 'utf8');
const upgradeTemplate = readFileSync(new URL('../templates/factory-upgrade.yml', import.meta.url), 'utf8');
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

test('the workflow fetches the public factory at the pinned release with no token, then runs the doctor and the check', () => {
  assert.doesNotMatch(template + upgradeTemplate, /GIT_CONFIG/);
  assert.match(
    template,
    /npx --yes --allow-git=root --package="git\+https:\/\/github\.com\/lordalisat\/software-factory\.git#v\$\(yq '\.factory' factory\.yaml\)" factory doctor/,
  );
  assert.match(template, /sh -c "\$\(yq '\.run\.check' factory\.yaml\)"/);
});

const { jobs } = parse(template);

test('the required factory job needs no agent, no API key and no secret', () => {
  const job = stringify(jobs.factory);
  assert.doesNotMatch(job, /secrets\./);
  assert.doesNotMatch(job, /claude|codex|opencode|anthropic|openai|api.key|review/i);
});

test('the workflow runs on pull requests only', () => {
  assert.deepEqual(Object.keys(parse(template).on), ['pull_request']);
});

test('the review job runs factory review security and code-review, advisory, posting with the job token', () => {
  const { review } = jobs;
  assert.equal(review['continue-on-error'], true);
  assert.deepEqual(review.permissions, { contents: 'read', 'pull-requests': 'write' });
  const last = review.steps.at(-1);
  for (const axis of ['security', 'code-review']) assert.match(last.run, new RegExp(`^factory review ${axis} \\|\\| failed=1$`, 'm'));
  assert.match(last.run, /exit "\$\{failed:-0\}"\n$/);
  assert.deepEqual(Object.keys(last.env), ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GH_TOKEN']);
});

test("the review job installs the factory at the release factory.yaml pins, and the reviews' step holds only its API keys and the job token", () => {
  const install = jobs.review.steps.find((step) => step.run?.includes('npm install --global --allow-git'));
  assert.match(
    install.run,
    /npm install --global --allow-git=root "git\+https:\/\/github\.com\/lordalisat\/software-factory\.git#v\$\(yq '\.factory' factory\.yaml\)"/,
  );
  const reviews = jobs.review.steps.find((step) => step.run?.includes('factory review'));
  assert.deepEqual([...new Set(stringify(reviews).match(/secrets\.\w+/g))], ['secrets.ANTHROPIC_API_KEY', 'secrets.OPENAI_API_KEY']);
  assert.doesNotMatch(reviews.run, /GIT_CONFIG/);
});

test("the review job restores the skills from the base branch's lock, so a PR can't change the brief its own review follows", () => {
  const restore = jobs.review.steps.find((step) => step.run?.includes('install --frozen-lockfile'));
  assert.equal(restore.env.BASE_REF, '${{ github.base_ref }}');
  assert.match(restore.run, /git show "origin\/\$BASE_REF:skills-lock\.json"/);
});

test("the example's workflow copy is the release template", () => {
  assert.equal(readFileSync(new URL(`../example/${WORKFLOW}`, import.meta.url), 'utf8'), template);
});

const RESTORE = `npx --yes skills@1.9.0 install --frozen-lockfile --agent $(yq '.agents | join(" ")' factory.yaml)\n`;

test("both jobs restore the skills for the manifest's agents only, as the devcontainer does, not every agent the CLI detects", () => {
  for (const job of ['factory', 'review']) {
    const restores = jobs[job].steps.filter((step) => step.run?.includes('install --frozen-lockfile'));
    assert.equal(restores.length, 1, job);
    assert.ok(restores[0].run.includes(RESTORE), job);
  }
});

test('the workflow restores the skills frozen to the lock, then runs the doctor, which sees them, then the check', () => {
  const doctor = template.indexOf('factory doctor\n');
  const restore = template.indexOf(RESTORE);
  const check = template.indexOf("yq '.run.check'");

  assert.ok(restore > 0 && restore < doctor && doctor < check, 'restore, then doctor, then check');
});

test('the review job restores the skills before the reviews, so the code review finds upstream-code-review', () => {
  const runs = jobs.review.steps.map((step) => step.run ?? '');
  const restore = runs.findIndex((run) => run.includes(RESTORE));
  const reviews = runs.findIndex((run) => run.includes('factory review'));

  assert.ok(restore > 0 && restore < reviews, 'restore, then the reviews');
});

const UPGRADE = '.github/workflows/factory-upgrade.yml';

test('a project without the upgrade workflow copy fails, with a fix', () => {
  const dir = project();
  rmSync(join(dir, UPGRADE));

  assert.deepEqual(ciResult(dir).problems, [
    {
      key: UPGRADE,
      message: `${UPGRADE} is missing`,
      fix: `add ${UPGRADE}: copy templates/factory-upgrade.yml from the factory at v0.1.0`,
    },
  ]);
});

test("the example's upgrade workflow copy is the release template", () => {
  assert.equal(readFileSync(new URL(`../example/${UPGRADE}`, import.meta.url), 'utf8'), upgradeTemplate);
});

test('the upgrade workflow runs on a schedule, and by hand', () => {
  const { on } = parse(upgradeTemplate);
  assert.deepEqual(Object.keys(on), ['schedule', 'workflow_dispatch']);
  assert.match(on.schedule[0].cron, /^\S+ \S+ \S+ \S+ \S+$/);
});

test('the upgrade workflow runs factory upgrade from the newest release tag, and opens its PR with the body upgrade wrote', () => {
  const steps = parse(upgradeTemplate).jobs.upgrade.steps.map((step) => step.run ?? '');
  const find = (pattern) => steps.findIndex((run) => pattern.test(run));
  const newest = find(/git ls-remote --tags --refs https:\/\/github\.com\/lordalisat\/software-factory/);
  const upgrade = find(/--package="git\+https:\/\/github\.com\/lordalisat\/software-factory\.git#\$NEWEST" factory upgrade/);
  const open = find(/gh pr create .*--body-file \.factory\/upgrade-pr\.md/);

  assert.ok(newest >= 0 && newest < upgrade && upgrade < open, 'newest tag, then upgrade, then the PR');
  assert.match(steps[newest], /grep -E '\^v\[0-9\]\+\\\.\[0-9\]\+\\\.\[0-9\]\+\$' \| sort -V \| tail -n 1/);
  assert.match(steps[newest], /branches\/factory-upgrade\/\$newest/, "it doesn't open a second PR for a release");
  assert.match(steps[open], /git add -A/, 'the manifest, the lock and the workflow copies go in one commit');
});

test('the upgrade PR is opened with a project token when there is one, so its checks start', () => {
  const open = parse(upgradeTemplate).jobs.upgrade.steps.at(-1);
  assert.equal(open.env.GH_TOKEN, '${{ secrets.FACTORY_UPGRADE_TOKEN || github.token }}');
  assert.match(open.run, /close and reopen this PR/);
});

test('a major version of this repo notes what a project must change, in UPGRADING.md', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const notes = readFileSync(new URL('../UPGRADING.md', import.meta.url), 'utf8');
  if (/^[1-9]\d*\.0\.0$/.test(version)) assert.match(notes, new RegExp(`^## v${version.replaceAll('.', '\\.')}$`, 'm'));
});
