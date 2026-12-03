import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stringify } from 'yaml';
import { doctor } from '../src/doctor.js';
import { questionProblems, roleProblems, setupStep } from '../src/packs.js';
import { loadRelease, thisRelease } from '../src/release.js';
import { validate } from '../src/manifest.js';
import { project } from './fixtures.js';

const repo = fileURLToPath(new URL('..', import.meta.url));
const { pocock } = thisRelease().packs;
const packNames = () => Object.keys(thisRelease().packs);

test('no backbone code imports from packs/ or names a pack (A7)', () => {
  const files = (dir) =>
    readdirSync(join(repo, dir), { withFileTypes: true, recursive: true })
      .filter((e) => e.isFile() && e.name.endsWith('.js'))
      .map((e) => join(e.parentPath, e.name));
  for (const file of [...files('src'), ...files('bin')]) {
    const text = readFileSync(file, 'utf8');
    for (const name of packNames()) assert.doesNotMatch(text, new RegExp(name, 'i'), `${file} names the ${name} pack`);
    assert.doesNotMatch(text, /(?:from|import\()\s*['"][^'"]*packs\//, `${file} imports from packs/`);
  }
});

test("every pack's roles name a skill the release pins or the pack owns, for that pack", () => {
  assert.ok(packNames().length);
  for (const [name, pack] of Object.entries(thisRelease().packs)) assert.deepEqual(roleProblems(pack), [], name);
});

test("every pack's setup questions are well formed, and the Pocock pack asks for its tracker and its domain docs' shape", () => {
  for (const [name, pack] of Object.entries(thisRelease().packs)) assert.deepEqual(questionProblems(pack), [], name);
  assert.deepEqual(pocock.questions.map(({ flag, choices, default: fallback }) => ({ flag, choices, fallback })), [
    { flag: 'tracker', choices: ['markdown', 'github'], fallback: 'markdown' },
    { flag: 'domain', choices: ['single', 'multi'], fallback: 'single' },
  ]);
});

test('malformed setup questions fail the doctor, each naming what is wrong', () => {
  const release = releaseWith({
    ...stripped(),
    questions: [
      { flag: 'tracker', about: 'where issues live', choices: ['markdown', 'github'], default: 'jira' },
      { flag: '--Size', about: 'how big', choices: ['s'], default: 's' },
      { flag: 'tracker', choices: [], default: 'x' },
      'colour',
    ],
  }, { 'setup.sh': '#!/bin/sh\n', 'check.sh': '#!/bin/sh\n' });
  const result = doctor(project(), { release }).find((r) => r.rule === 'pack roles');

  assert.equal(result.status, 'fail');
  assert.deepEqual(
    result.problems.filter((p) => p.key === 'pocock pack: questions').map((p) => p.message),
    [
      "the pocock pack's tracker question defaults to jira, which isn't one of its choices",
      "the pocock pack's question 2 has flag --Size, which isn't a flag name: lowercase letters, digits and dashes",
      "the pocock pack's tracker question has no about, the line that says what it asks",
      "the pocock pack's tracker question has no choices",
      "the pocock pack's tracker question defaults to x, which isn't one of its choices",
      "the pocock pack asks for --tracker twice",
      "the pocock pack's question 4 isn't a map of flag, about, choices and default",
    ],
  );
  assert.match(result.problems[0].fix, /pocock pack template/);
});

test('the Pocock pack fills next batch with batch, implement with implement, and close, with no spec check', () => {
  const { roles, owned } = pocock;
  assert.deepEqual(roles, { 'next-batch': 'batch', implement: 'implement', close: 'close-batch' });
  assert.ok(owned.includes('batch') && owned.includes('close-batch'));
});

test("the Pocock pack's implement carries the upstream implement's steps, leaving the review to the before-PR checkpoint (ADR 0001)", () => {
  const { pins, owned } = pocock;
  assert.ok(owned.includes('implement'));
  assert.ok(!pins.some((pin) => pin.skill === 'implement' || pin.name === 'implement'), 'upstream implement is no longer pinned');

  const text = readFileSync(join(repo, 'packs/pocock/skills/implement/SKILL.md'), 'utf8');
  const front = text.match(/^---\n([\s\S]*?)\n---\n/)?.[1] ?? '';
  assert.match(front, /^name: implement$/m);
  assert.doesNotMatch(text, /upstream-implement/);
  assert.match(text, /mattpocock\/skills/);
  for (const step of ['state its title', '`tdd`', '`run.test-one`', 'Commit the work']) assert.ok(text.includes(step), step);
  assert.match(text, /Don't run `code-review`/);
  assert.match(text, /before-PR checkpoint/);
});

test("the Pocock pack's implement looks at each touched screen at each run.ui width before handing off, and fixes what's visibly broken", () => {
  const text = readFileSync(join(repo, 'packs/pocock/skills/implement/SKILL.md'), 'utf8');
  const look = text.slice(text.indexOf('## 3. Look at the screens'), text.indexOf('## 4. Report'));

  for (const part of ['`run.ui`', '`run.serve`', '`run.serve-stop`', 'a browser you can drive', 'visibly broken']) assert.ok(look.includes(part), part);
  assert.match(look, /no report/i);
  assert.match(text, /## 4\. Report[\s\S]*screens you looked at/);
});

test("the Pocock pack's implement adds a state a screen can show to run.seed in the same batch", () => {
  const text = readFileSync(join(repo, 'packs/pocock/skills/implement/SKILL.md'), 'utf8');

  assert.match(text, /`run\.seed`[^\n]*state a screen can show[^\n]*same batch/);
});

/**
 * A release folder like this one, but whose only pack is `name`, with `template` as its pack.yaml and `files`
 * (executable) beside it, loaded as a release.
 */
function releaseWith(template, files = {}, name = 'pocock') {
  const root = mkdtempSync(join(tmpdir(), 'release-'));
  for (const shared of ['package.json', 'pins.yaml', 'skills', 'templates', 'adapters']) symlinkSync(join(repo, shared), join(root, shared));
  const dir = join(root, 'packs', name);
  mkdirSync(join(dir, 'skills', 'own'), { recursive: true });
  writeFileSync(join(dir, 'skills', 'own', 'SKILL.md'), '---\nname: own\n---\n');
  writeFileSync(join(dir, 'pack.yaml'), stringify(template));
  for (const [path, body] of Object.entries(files)) writeFileSync(join(dir, path), body, { mode: 0o755 });
  return loadRelease(root);
}

/** The Pocock pack's template, with its pins and roles only, and the fixture's setup commands. */
const stripped = () => ({
  pins: pocock.pins.map(({ name, source, commit }) => ({ name, source, commit })),
  roles: pocock.roles,
  setup: 'setup.sh',
  'setup-check': 'check.sh',
});

const fixturePack = (roles, files, name) =>
  releaseWith(
    {
      pins: pocock.pins.map(({ name, source, commit }) => ({ name, source, commit })),
      roles,
      setup: 'setup.sh',
      'setup-check': 'check.sh',
    },
    { 'setup.sh': '#!/bin/sh\ntouch set-up\n', 'check.sh': '#!/bin/sh\n[ -e set-up ]\n', ...files },
    name,
  );

test("a role naming a skill the release doesn't pin or the pack doesn't own, for that pack, fails the doctor", () => {
  const release = fixturePack({ 'next-batch': 'own', implement: 'tdd', close: 'nowhere' });
  const result = doctor(project(), { release }).find((r) => r.rule === 'pack roles');

  assert.equal(result.status, 'fail');
  assert.deepEqual(
    result.problems.map((p) => p.message),
    [
      "the pocock pack's implement role names tdd, which the release doesn't pin and the pack doesn't own, for the pocock pack",
      "the pocock pack's close role names nowhere, which the release doesn't pin and the pack doesn't own, for the pocock pack",
    ],
  );
  assert.match(result.problems[0].fix, /pocock pack template/);
});

test('a role whose skill only a person may start fails the doctor: an owned one by its front matter, a pin by its userOnly flag', () => {
  const root = mkdtempSync(join(tmpdir(), 'release-'));
  for (const shared of ['package.json', 'pins.yaml', 'skills', 'templates', 'adapters']) symlinkSync(join(repo, shared), join(root, shared));
  const dir = join(root, 'packs', 'pocock');
  for (const [name, front] of [['own', ''], ['manual', 'disable-model-invocation: true\n']]) {
    mkdirSync(join(dir, 'skills', name), { recursive: true });
    writeFileSync(join(dir, 'skills', name, 'SKILL.md'), `---\nname: ${name}\n${front}---\n`);
  }
  const pins = [{ name: 'gated', source: 'a/b', commit: 'c'.repeat(40), userOnly: true }];
  writeFileSync(join(dir, 'pack.yaml'), stringify({ pins, roles: { 'next-batch': 'own', implement: 'manual', close: 'gated' } }));
  const problems = roleProblems(loadRelease(root).packs.pocock);

  assert.deepEqual(problems.map((p) => p.message), [
    "the pocock pack's implement role names manual, which only a person may start (disable-model-invocation), so no agent can run it",
    "the pocock pack's close role names gated, which only a person may start (disable-model-invocation), so no agent can run it",
  ]);
});

test('the pins mark each upstream skill only a person may start, and no pack role or override wraps one', () => {
  const pins = thisRelease().pins;
  const userOnly = pins.filter((pin) => pin.userOnly).map((pin) => pin.name).sort();
  assert.deepEqual(userOnly, ['grill-with-docs', 'to-questionnaire', 'to-spec', 'to-tickets', 'triage', 'wayfinder']);
  assert.ok(!pins.some((pin) => pin.skill && pin.userOnly), 'an override wraps a user-only skill');
});

test("the manifest's pack is checked against the release it's validated for, not only the one this code ships", () => {
  const release = fixturePack(pocock.roles, {}, 'other');
  const pack = (problems) => problems.filter((p) => p.key === 'pack').map((p) => p.message);

  assert.deepEqual(pack(validate({ pack: 'other' }, release)), []);
  assert.deepEqual(pack(validate({ pack: 'pocock' }, release)), ['pack is pocock, not one of other']);
});

test('a pack template missing a required role, or naming an unknown one, fails', () => {
  const problems = roleProblems(fixturePack({ implement: 'own', 'clean-up': 'own' }).packs.pocock);

  assert.deepEqual(
    problems.map((p) => p.message),
    [
      "the pocock pack names no skill for the next-batch role",
      "the pocock pack names no skill for the close role",
      "the pocock pack names clean-up, which isn't a role; the roles are next-batch, implement, close, spec-check",
    ],
  );
});

test("the pack setup rule runs the pack's setup check and reports its problems and fixes", () => {
  const release = fixturePack(pocock.roles, {
    'check.sh': '#!/bin/sh\necho "notes.md is missing"\necho "  fix: write notes.md"\necho "tracker is wrong"\nexit 1\n',
  });
  const result = doctor(project(), { release }).find((r) => r.rule === 'pack setup');

  assert.equal(result.status, 'fail');
  assert.deepEqual(
    result.problems.map(({ message, fix }) => ({ message, fix })),
    [
      { message: 'notes.md is missing', fix: 'write notes.md' },
      { message: 'tracker is wrong', fix: "run the pocock pack's setup step" },
    ],
  );
});

test('a project missing the Pocock tracker docs fails the pack setup rule; after the setup step it passes', () => {
  const dir = project();
  rmSync(join(dir, 'docs'), { recursive: true, force: true });

  const before = doctor(dir).find((r) => r.rule === 'pack setup');
  assert.equal(before.status, 'fail');
  assert.deepEqual(
    before.problems.map((p) => p.message),
    ['docs/agents/issue-tracker.md is missing', 'docs/agents/triage-labels.md is missing', 'docs/agents/domain.md is missing'],
  );
  assert.match(before.problems[0].fix, /setup step/);

  setupStep(pocock, dir);
  assert.equal(doctor(dir).find((r) => r.rule === 'pack setup').status, 'pass');
  assert.match(readFileSync(join(dir, 'docs/agents/issue-tracker.md'), 'utf8'), /## Wayfinding operations/);
});

test('the Pocock setup step writes a single-context domain doc by default, a multi-context one on request, and keeps one the project has', () => {
  const single = project();
  const doc = readFileSync(join(single, 'docs/agents/domain.md'), 'utf8');
  assert.match(doc, /# Domain docs/);
  assert.match(doc, /`GLOSSARY\.md`/);
  assert.match(doc, /`docs\/adr\/`/);
  assert.match(doc, /## Flag ADR conflicts/);

  const multi = project();
  rmSync(join(multi, 'docs/agents/domain.md'));
  setupStep(pocock, multi, ['--domain', 'multi']);
  assert.match(readFileSync(join(multi, 'docs/agents/domain.md'), 'utf8'), /more than one context/);
  assert.notEqual(readFileSync(join(multi, 'docs/agents/domain.md'), 'utf8'), doc);

  writeFileSync(join(multi, 'docs/agents/domain.md'), 'ours');
  setupStep(pocock, multi);
  assert.equal(readFileSync(join(multi, 'docs/agents/domain.md'), 'utf8'), 'ours');
});

test('the Pocock setup step refuses a domain shape it has no doc for', () => {
  assert.throws(() => setupStep(pocock, project(), ['--domain', 'triple']));
});

test('the Pocock setup step writes the GitHub tracker on request, and never overwrites a doc', () => {
  const dir = project();
  rmSync(join(dir, 'docs'), { recursive: true, force: true });
  setupStep(pocock, dir, ['--tracker', 'github']);
  assert.match(readFileSync(join(dir, 'docs/agents/issue-tracker.md'), 'utf8'), /# Issue tracker: GitHub/);

  writeFileSync(join(dir, 'docs/agents/triage-labels.md'), 'ours');
  setupStep(pocock, dir);
  assert.equal(readFileSync(join(dir, 'docs/agents/triage-labels.md'), 'utf8'), 'ours');
  assert.match(readFileSync(join(dir, 'docs/agents/issue-tracker.md'), 'utf8'), /# Issue tracker: GitHub/);
});

test("the Pocock setup step points AGENTS.md at the tracker, triage label and domain docs, once", () => {
  const dir = project();
  writeFileSync(join(dir, 'AGENTS.md'), '# Agents\n\nOurs.\n');
  setupStep(pocock, dir);
  setupStep(pocock, dir);

  assert.equal(
    readFileSync(join(dir, 'AGENTS.md'), 'utf8'),
    '# Agents\n\nOurs.\n\n## Agent skills\n\n- **Issue tracker**: see `docs/agents/issue-tracker.md`.\n- **Triage labels**: see `docs/agents/triage-labels.md`.\n- **Domain docs**: see `docs/agents/domain.md`.\n',
  );
});

test('the Pocock setup step adds the domain docs pointer to an Agent skills section that lacks it, at its end, once', () => {
  const dir = project();
  const before = '# Agents\n\n## Agent skills\n\n### Issue tracker\n\nSee `docs/agents/issue-tracker.md`.\n\n### Triage labels\n\nSee `docs/agents/triage-labels.md`.\n\n## Other\n\nOurs.\n';
  writeFileSync(join(dir, 'AGENTS.md'), before);
  setupStep(pocock, dir);
  setupStep(pocock, dir);

  assert.equal(
    readFileSync(join(dir, 'AGENTS.md'), 'utf8'),
    before.replace('\n\n## Other', '\n\n- **Domain docs**: see `docs/agents/domain.md`.\n\n## Other'),
  );
});

test('a tracker doc without wayfinding operations fails the Pocock setup check', () => {
  const dir = project();
  writeFileSync(join(dir, 'docs/agents/issue-tracker.md'), '# Issue tracker\n');
  const result = doctor(dir).find((r) => r.rule === 'pack setup');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems.map((p) => p.message), ['docs/agents/issue-tracker.md has no ## Wayfinding operations section']);
});

const close = (dir, ...batch) =>
  execFileSync(process.execPath, [join(pocock.dir, 'skills/close-batch/close.js'), ...batch], {
    cwd: dir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });

test("close ticks each resolved markdown ticket's acceptance checkboxes, leaving other text alone", () => {
  const dir = mkdtempSync(join(tmpdir(), 'close-'));
  writeFileSync(join(dir, '01-a.md'), '# 01: A\n\nStatus: ready-for-agent\n\n## Acceptance criteria\n\n- [ ] one\n  - [ ] nested\n- [x] two\n* [ ] three\n\nNot a box: - [ ] inline.\n');

  close(dir, '01-a.md');

  assert.equal(
    readFileSync(join(dir, '01-a.md'), 'utf8'),
    '# 01: A\n\nStatus: resolved\n\n## Acceptance criteria\n\n- [x] one\n  - [x] nested\n- [x] two\n* [x] three\n\nNot a box: - [ ] inline.\n',
  );
});

test("close marks the batch's markdown tickets resolved and returns their paths", () => {
  const dir = mkdtempSync(join(tmpdir(), 'close-'));
  mkdirSync(join(dir, 'issues'));
  writeFileSync(join(dir, 'issues/01-a.md'), '# 01: A\n\n**Status:** ready-for-agent\n\n- [ ] a\n');
  writeFileSync(join(dir, 'issues/02-b.md'), '# 02: B\n\nStatus: claimed\n');
  writeFileSync(join(dir, 'issues/03-c.md'), '# 03: C\n\nNo status yet.\n');

  const out = close(dir, 'issues/01-a.md', 'issues/02-b.md', 'issues/03-c.md');

  assert.equal(out, 'issues/01-a.md\nissues/02-b.md\nissues/03-c.md\n');
  assert.equal(readFileSync(join(dir, 'issues/01-a.md'), 'utf8'), '# 01: A\n\n**Status:** resolved\n\n- [x] a\n');
  assert.equal(readFileSync(join(dir, 'issues/02-b.md'), 'utf8'), '# 02: B\n\nStatus: resolved\n');
  assert.equal(readFileSync(join(dir, 'issues/03-c.md'), 'utf8'), '# 03: C\n\nStatus: resolved\n\nNo status yet.\n');
});

test('close with GitHub issues changes no files and returns Closes #N lines', () => {
  const dir = mkdtempSync(join(tmpdir(), 'close-'));
  const out = close(dir, '#12', '34');

  assert.equal(out, 'Closes #12\nCloses #34\n');
  assert.deepEqual(readdirSync(dir), []);
});

test('close refuses a ticket path that does not exist, changing nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'close-'));
  writeFileSync(join(dir, 'a.md'), 'Status: open\n');
  assert.throws(() => close(dir, 'a.md', 'missing.md'), /missing\.md/);
  assert.equal(readFileSync(join(dir, 'a.md'), 'utf8'), 'Status: open\n');
  assert.ok(!existsSync(join(dir, 'missing.md')));
});

const frontier = (dir, ...args) =>
  spawnSync(process.execPath, [join(pocock.dir, 'skills/batch/frontier.js'), ...args], {
    cwd: dir,
    encoding: 'utf8',
  });

const graph = (tickets) => {
  const dir = mkdtempSync(join(tmpdir(), 'frontier-'));
  mkdirSync(join(dir, 'feature/issues'), { recursive: true });
  writeFileSync(join(dir, 'feature/spec.md'), '# Spec\n');
  for (const [file, text] of Object.entries(tickets)) writeFileSync(join(dir, 'feature/issues', file), text);
  return dir;
};

test("batch's frontier lists only the unblocked, unresolved tickets of a spec's graph", () => {
  const dir = graph({
    '01-done.md': '# 01: Done\n\n**Blocked by:** None (can start immediately).\n\n**Status:** resolved\n',
    '02-open.md': '# 02: Open\n\n**Blocked by:** 01 (Done).\n\n**Status:** ready-for-agent\n',
    '03-waits.md': '# 03: Waits\n\n**Blocked by:** 01 (Done), 02 (Open).\n\n**Status:** ready-for-agent\n',
    '04-free.md': '# 04: Free\n\nStatus: needs-triage\n',
    '05-plain.md': '# 05: Plain\n\nBlocked by: 01, 04\nStatus: ready-for-agent\n',
    '06-dropped.md': '# 06: Dropped\n\nStatus: wontfix\n',
  });

  const run = frontier(dir, 'feature/spec.md');
  assert.equal(run.status, 0);
  assert.equal(run.stdout, 'feature/issues/02-open.md\tready-for-agent\t02: Open\nfeature/issues/04-free.md\tneeds-triage\t04: Free\n');
});

test("batch's frontier takes the spec's folder too, and is empty when everything left is blocked", () => {
  const dir = graph({
    '01-a.md': '# 01: A\n\nBlocked by: 02\nStatus: ready-for-agent\n',
    '02-b.md': '# 02: B\n\nBlocked by: 01\nStatus: ready-for-agent\n',
  });
  const run = frontier(dir, 'feature');
  assert.equal(run.status, 0);
  assert.equal(run.stdout, '');
});

test("batch's frontier counts a blocker with no ticket as open, and says so", () => {
  const dir = graph({ '01-a.md': '# 01: A\n\nBlocked by: 09 (Gone)\nStatus: ready-for-agent\n' });
  const run = frontier(dir, 'feature');
  assert.equal(run.status, 0);
  assert.equal(run.stdout, '');
  assert.match(run.stderr, /feature\/issues\/01-a\.md is blocked by 09, which has no ticket/);
});

test("batch's frontier refuses a spec with no issues folder", () => {
  const dir = mkdtempSync(join(tmpdir(), 'frontier-'));
  const run = frontier(dir, 'nowhere/spec.md');
  assert.equal(run.status, 1);
  assert.match(run.stderr, /no tickets at nowhere\/issues/);
});

test("the Pocock pack's implement adds a new state as a named seed state, and opens the app at serve's url: line with its login: line", () => {
  const text = readFileSync(join(repo, 'packs/pocock/skills/implement/SKILL.md'), 'utf8');
  assert.match(text, /named state `run\.seed` loads/);
  assert.match(text, /`url:`/);
  assert.match(text, /`login:`/);
});

test("the Pocock pack's implement checks for a browser it can drive before its look, and says how to get one", () => {
  const text = readFileSync(join(repo, 'packs/pocock/skills/implement/SKILL.md'), 'utf8');
  const look = text.slice(text.indexOf('## 3. Look at the screens'), text.indexOf('## 4. Report'));
  assert.match(look, /npm i -g agent-browser && agent-browser install/);
});
