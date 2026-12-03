import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

const { jobs } = parse(template);

const SHA = '0123456789abcdef0123456789abcdef01234567';

/**
 * Run a workflow step's script with `factory:` pinned to `pin`, stubbing yq, and each of `stubs` (a program's name
 * → its shell body); `npx` and `npm` print their arguments. It returns the script's output and what it wrote to
 * GITHUB_OUTPUT.
 */
function runStep(script, pin, stubs = {}) {
  const bin = mkdtempSync(join(tmpdir(), 'factory-step-'));
  const programs = { yq: `echo ${pin}`, npx: 'echo "npx $*"', npm: 'echo "npm $*"', ...stubs };
  for (const [name, body] of Object.entries(programs)) writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  const output = join(bin, 'github-output');
  writeFileSync(output, '');
  const { stdout, stderr, status } = spawnSync('sh', ['-c', script], {
    encoding: 'utf8',
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'o/p' },
  });
  assert.equal(status, 0, stderr);
  return { stdout, output: readFileSync(output, 'utf8') };
}

const FACTORY = 'git+https://github.com/lordalisat/software-factory.git';
const stepRunning = (job, pattern) => jobs[job].steps.find((step) => pattern.test(step.run ?? '')).run;

test('the workflow fetches the public factory at the pinned release with no token, then runs the doctor and the check', () => {
  assert.doesNotMatch(template + upgradeTemplate, /GIT_CONFIG/);
  const doctor = stepRunning('factory', /factory doctor/);
  assert.match(runStep(doctor, '0.2.0-rc.3').stdout, new RegExp(`^npx --yes --allow-git=root --package=${FACTORY.replaceAll('.', '\\.').replace('+', '\\+')}#v0\\.2\\.0-rc\\.3 factory doctor$`, 'm'));
  assert.match(template, /sh -c "\$\(yq '\.run\.check' factory\.yaml\)"/);
});

test("the factory job runs check in the project's devcontainer, and on the bare runner only when it has none", () => {
  const steps = jobs.factory.steps;
  const contract = steps.find((step) => step.id === 'contract');
  const inContainer = steps.find((step) => step.uses?.startsWith('devcontainers/ci@'));
  const bare = steps.find((step) => /yq '\.run\.check'/.test(step.run ?? '') && step !== contract);

  assert.match(inContainer.uses, /^devcontainers\/ci@v\d+\.\d+\.\d+$/, 'pinned to a release');
  assert.equal(inContainer.with.runCmd, '${{ steps.contract.outputs.check }}');
  assert.equal(inContainer.with.push, 'never');
  assert.match(inContainer.if, /steps\.contract\.outputs\.devcontainer == 'true'/);
  assert.match(bare.if, /steps\.contract\.outputs\.devcontainer == 'false'/);
  assert.ok(steps.indexOf(contract) > steps.findIndex((step) => /factory doctor/.test(step.run ?? '')), 'after the skills restore and the doctor');

  const dir = mkdtempSync(join(tmpdir(), 'factory-contract-'));
  const step = (script) => runStep(`cd ${dir} && ${script}`, './check --all').output;
  assert.equal(step(contract.run), 'check<<FACTORY_CHECK\n./check --all\nFACTORY_CHECK\ndevcontainer=false\n');
  mkdirSync(join(dir, '.devcontainer'));
  writeFileSync(join(dir, '.devcontainer/devcontainer.json'), '{}');
  assert.match(step(contract.run), /^devcontainer=true$/m);
});

test('both jobs fetch the factory at the commit factory.yaml pins, when it pins one', () => {
  assert.ok(runStep(stepRunning('factory', /factory doctor/), SHA).stdout.includes(`--package=${FACTORY}#${SHA} factory doctor`));
  assert.ok(runStep(stepRunning('review', /npm install --global --allow-git/), SHA).stdout.includes(`npm install --global --allow-git=root ${FACTORY}#${SHA}`));
});

test('the required factory job needs no agent, no API key and no secret', () => {
  const job = stringify(jobs.factory);
  assert.doesNotMatch(job, /secrets\./);
  assert.doesNotMatch(job, /claude|codex|opencode|anthropic|openai|api.key|review/i);
});

test('the workflow runs on pull requests, and the factory job (not the review job) on a push to the default branch', () => {
  const { on } = parse(template);
  assert.deepEqual(Object.keys(on), ['pull_request', 'push']);
  assert.deepEqual(on.push.branches, ['main', 'master']);
  assert.equal(jobs.factory.if, "github.event_name == 'pull_request' || github.ref_name == github.event.repository.default_branch");
  assert.equal(jobs.review.if, "github.event_name == 'pull_request'");
});

/** The reviews' step run with no API key, for `agent`, with a fake gh that logs its calls and lists `comments`' ids for the marker. */
function skippedReview(agent, comments = '') {
  const bin = mkdtempSync(join(tmpdir(), 'factory-gh-'));
  const log = join(bin, 'calls');
  const reviews = jobs.review.steps.find((step) => step.run?.includes('factory review')).run;
  const gh = `printf '%s\\n' "gh $*" >> ${log}; case "$*" in *--jq*) printf '${comments}' ;; esac`;
  const { stdout } = runStep(`export PR=12; unset ANTHROPIC_API_KEY OPENAI_API_KEY; ${reviews}`, agent, { gh, factory: 'echo "factory $*"' });
  return { stdout, calls: readFileSync(log, 'utf8').trim().split('\n') };
}

test('with no API key, the review job posts one line saying the review was skipped, and updates that comment on a rerun', () => {
  const MARK = '<!-- factory: review skipped -->';
  const first = skippedReview('claude-code');
  assert.doesNotMatch(first.stdout, /factory review/);
  assert.deepEqual(first.calls.slice(1), [`gh pr comment 12 --body review skipped: no ANTHROPIC_API_KEY secret ${MARK}`]);

  const rerun = skippedReview('codex', '991\\n');
  assert.deepEqual(rerun.calls.slice(1), [`gh api --method PATCH repos/o/p/issues/comments/991 -f body=review skipped: no OPENAI_API_KEY secret ${MARK}`]);

  assert.match(skippedReview('pi').calls.at(-1), /no ANTHROPIC_API_KEY or OPENAI_API_KEY secret/);
});

test('the review job runs factory review security and code-review, advisory, posting with the job token', () => {
  const { review } = jobs;
  assert.equal(review['continue-on-error'], true);
  assert.deepEqual(review.permissions, { contents: 'read', 'pull-requests': 'write' });
  const last = review.steps.at(-1);
  for (const axis of ['security', 'code-review']) assert.match(last.run, new RegExp(`^factory review ${axis} \\|\\| failed=1$`, 'm'));
  assert.match(last.run, /exit "\$\{failed:-0\}"\n$/);
  assert.deepEqual(Object.keys(last.env), ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GH_TOKEN', 'PR']);
  assert.equal(last.env.PR, '${{ github.event.pull_request.number }}');
});

test("the review job installs the factory at the release factory.yaml pins, and the reviews' step holds only its API keys and the job token", () => {
  const install = stepRunning('review', /npm install --global --allow-git/);
  assert.ok(runStep(install, '0.2.0').stdout.includes(`npm install --global --allow-git=root ${FACTORY}#v0.2.0`));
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

/** The upgrade workflow's step that finds the newest release, run with the tags `tags` and the branches that exist. */
function newestRelease(pin, tags, branches = []) {
  const step = parse(upgradeTemplate).jobs.upgrade.steps.find((s) => s.id === 'release').run;
  const git = `printf '${tags.map((t) => `abc\\trefs/tags/${t}\\n`).join('')}'`;
  const gh = `case "$2" in ${branches.map((b) => `*/branches/${b}) exit 0 ;;`).join(' ')} *) exit 1 ;; esac`;
  return runStep(step, pin, { git, gh }).output;
}

test('the upgrade workflow opens the PR to the newest release only when the pin is older', () => {
  assert.equal(newestRelease('0.1.0', ['v0.1.0', 'v0.2.0', 'v0.3.0-rc.1']), 'newest=v0.2.0\n');
  assert.equal(newestRelease('0.2.0', ['v0.1.0', 'v0.2.0']), '');
  assert.equal(newestRelease('0.3.0-rc.1', ['v0.2.0']), '');
});

test('on a commit pin, the upgrade workflow opens the PR to the newest release, unless its branch exists', () => {
  assert.equal(newestRelease(SHA, ['v0.1.0', 'v0.2.0']), 'newest=v0.2.0\n');
  assert.equal(newestRelease(SHA, ['v0.2.0'], ['factory-upgrade/v0.2.0']), '');
});
