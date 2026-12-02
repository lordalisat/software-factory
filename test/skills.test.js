import { test } from 'node:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import assert from 'node:assert/strict';
import { folderHash, lockEntry, lockProblems, pinsFor } from '../src/skills.js';
import { thisRelease } from '../src/release.js';

const pins = () => thisRelease().pins;
const { ref } = thisRelease();
import { lockFor, project, ruleResult, validManifest, writeLock } from './fixtures.js';

test('the release lists each pinned skill with its source, commit, install name and part', () => {
  for (const pin of pins()) {
    assert.match(pin.name, /^[a-z-]+$/);
    assert.match(pin.source, /^[\w-]+\/[\w-]+$/);
    assert.match(pin.commit, /^[0-9a-f]{40}$/);
    assert.ok(['backbone', 'factory', 'pocock'].includes(pin.part), pin.part);
  }
  const overrides = pins().filter((pin) => pin.skill);
  assert.deepEqual(
    overrides.map((pin) => [pin.name, pin.skill]),
    [
      ['upstream-code-review', 'code-review'],
      ['upstream-retro', 'retro'],
      ['upstream-implement', 'implement'],
    ],
  );
});

const lockResult = (dir) => ruleResult(dir, 'skills lock');

test('a missing lock fails, with a fix', () => {
  const dir = project();
  rmSync(join(dir, 'skills-lock.json'));

  assert.deepEqual(lockResult(dir).problems.map((p) => p.message), ['skills-lock.json is missing']);
});

test('a lock entry missing, extra, or at another commit fails, naming the skill', () => {
  const dir = project();
  const skills = lockFor(pinsFor('pocock'));
  delete skills.tdd;
  skills.grilling.commit = 'abc';
  skills['my-own'] = { source: 'me/skills', commit: 'def' };
  writeLock(dir, skills);

  const result = lockResult(dir);

  assert.equal(result.status, 'fail');
  assert.deepEqual(
    result.problems.map((p) => p.message),
    [
      'tdd is pinned by the release but not in skills-lock.json',
      `grilling is locked at mattpocock/skills@abc, not mattpocock/skills@${pinsFor('pocock')[0].commit} as the release pins`,
      "my-own is in the lock but the release doesn't pin it",
    ],
  );
  assert.match(result.problems[0].fix, /npx skills add mattpocock\/skills@[0-9a-f]{40} --skill tdd$/);
});

test('an override installed without its upstream rename fails, with a fix that renames it', () => {
  const dir = project();
  const skills = lockFor(pinsFor('pocock'));
  delete skills['upstream-retro'].skillName;
  writeLock(dir, skills);

  const [problem] = lockResult(dir).problems;

  assert.equal(problem.message, 'upstream-retro is locked as upstream-retro, not retro');
  assert.match(problem.fix, /--skill retro --rename upstream-retro$/);
});

test("the lock holds only the project's pack, not another pack's skills", () => {
  const dir = project();
  writeLock(dir, lockFor([...pins(), ...pinsFor('pocock').filter((pin) => pin.ref)]));

  assert.equal(lockResult(dir).status, 'pass');
});

/** Install `name` under `root` (.agents/skills by default) with `files`, and lock it at the hash of `locked` files. */
function install(dir, name, files, locked = files, root = join('.agents', 'skills')) {
  const folder = join(dir, root, name);
  const write = (content) => {
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(folder, { recursive: true });
    for (const [path, body] of Object.entries(content)) {
      mkdirSync(dirname(join(folder, path)), { recursive: true });
      writeFileSync(join(folder, path), body);
    }
  };
  write(locked);
  const skills = lockFor(pinsFor('pocock'));
  skills[name].computedHash = folderHash(folder);
  writeLock(dir, skills);
  write(files);
}

test('an installed skill whose content differs from the lock hash fails', () => {
  const dir = project();
  install(dir, 'tdd', { 'SKILL.md': 'edited locally' }, { 'SKILL.md': 'upstream' });

  const result = ruleResult(dir, 'installed skills');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems.map((p) => p.key), ['.agents/skills/tdd']);
});

const claudeOnly = () => project(validManifest.replace('agents: [claude-code, codex, opencode, pi]', 'agents: [claude-code]'));

test('with Claude Code the only agent, a skill installed in .claude/skills whose content differs from the lock hash fails', () => {
  const dir = claudeOnly();
  install(dir, 'tdd', { 'SKILL.md': 'edited locally' }, { 'SKILL.md': 'upstream' }, join('.claude', 'skills'));

  const result = ruleResult(dir, 'installed skills');

  assert.equal(result.status, 'fail');
  assert.deepEqual(result.problems.map((p) => p.key), ['.claude/skills/tdd']);
});

test('with Claude Code the only agent, a skill installed in .claude/skills matching its lock hash passes', () => {
  const dir = claudeOnly();
  install(dir, 'tdd', { 'SKILL.md': 'upstream' }, { 'SKILL.md': 'upstream' }, join('.claude', 'skills'));

  assert.equal(ruleResult(dir, 'installed skills').status, 'pass');
});

test('an installed skill matching its lock hash passes, ignoring metadata.json and CRLF line endings', () => {
  const dir = project();
  install(dir, 'tdd', { 'SKILL.md': 'a\r\nb', 'metadata.json': '{}' }, { 'SKILL.md': 'a\nb' });

  assert.equal(ruleResult(dir, 'installed skills').status, 'pass');
});

test('the content hash matches the skills CLI for a known folder', () => {
  const dir = project();
  install(dir, 'tdd', { 'SKILL.md': '# tdd\n', 'refs/a.md': 'x' });

  // Computed with the skills CLI 1.9.0's computeSkillFolderHash on the same files.
  assert.equal(folderHash(join(dir, '.agents', 'skills', 'tdd')), EXPECTED);
});
const EXPECTED = '82816de4a087798f02090c61c0afd66415f14265a6c245fbcf584d4146407fd1';

test('the release lists its owned skills, by part, and the pack\'s, locked from this repo at the release tag', () => {
  const owned = pinsFor('pocock').filter((pin) => !pin.commit);

  assert.deepEqual(
    owned.map((pin) => [pin.name, pin.part, pin.source, pin.ref, pin.path]),
    [
      ['clean-up', 'backbone', 'lordalisat/software-factory', ref, 'skills/clean-up'],
      ['code-review', 'backbone', 'lordalisat/software-factory', ref, 'skills/code-review'],
      ['experience-review', 'backbone', 'lordalisat/software-factory', ref, 'skills/experience-review'],
      ['retro', 'backbone', 'lordalisat/software-factory', ref, 'skills/retro'],
      ['security-review', 'backbone', 'lordalisat/software-factory', ref, 'skills/security-review'],
      ['setup-factory', 'backbone', 'lordalisat/software-factory', ref, 'skills/setup-factory'],
      ['spec-review', 'backbone', 'lordalisat/software-factory', ref, 'skills/spec-review'],
      ['babysit', 'factory', 'lordalisat/software-factory', ref, 'skills/babysit'],
      ['build', 'factory', 'lordalisat/software-factory', ref, 'skills/build'],
      ['implement-and-review', 'factory', 'lordalisat/software-factory', ref, 'skills/implement-and-review'],
      ['open-pr', 'factory', 'lordalisat/software-factory', ref, 'skills/open-pr'],
      ['batch', 'pocock', 'lordalisat/software-factory', ref, 'packs/pocock/skills/batch'],
      ['close-batch', 'pocock', 'lordalisat/software-factory', ref, 'packs/pocock/skills/close-batch'],
      ['implement', 'pocock', 'lordalisat/software-factory', ref, 'packs/pocock/skills/implement'],
    ],
  );
  for (const pin of owned) assert.equal(pin.hash, folderHash(new URL(`../${pin.path}`, import.meta.url).pathname));
});

test('an owned skill missing, at another tag, or with other content than the release fails, naming it', () => {
  const dir = project();
  const skills = lockFor(pinsFor('pocock'));
  delete skills.batch;
  skills['spec-review'].ref = 'v0.0.9';
  skills['close-batch'].computedHash = 'edited';
  writeLock(dir, skills);

  const result = lockResult(dir);

  assert.deepEqual(
    result.problems.map((p) => p.message),
    [
      'batch is pinned by the release but not in skills-lock.json',
      `spec-review is locked at lordalisat/software-factory@v0.0.9, not lordalisat/software-factory@${ref} as the release pins`,
      "close-batch is locked with other content than the release's packs/pocock/skills/close-batch",
    ],
  );
  assert.equal(result.problems[0].fix, `install it with npx skills add lordalisat/software-factory@${ref} --skill batch --full-depth`);
});

test("the lock entry the release builds for each pin is one the lock check accepts, for every pack", () => {
  for (const pack of Object.keys(thisRelease().packs)) {
    const wanted = pinsFor(pack);
    const skills = Object.fromEntries(wanted.map((pin) => [pin.name, lockEntry(pin)]));
    assert.deepEqual(lockProblems(skills, wanted), [], pack);
  }
});

const withProjectSkills = (...names) => `${validManifest}skills: [${names.join(', ')}]\n`;
const uiSdk = { source: 'vercel-labs/ui', ref: 'main', sourceType: 'github', computedHash: 'abc' };

test("a lock entry the manifest lists under skills is the project's own, not extra", () => {
  const dir = project(withProjectSkills('ui-sdk'));
  writeLock(dir, { ...lockFor(pinsFor('pocock')), 'ui-sdk': uiSdk });

  assert.equal(lockResult(dir).status, 'pass');
});

test("a lock entry neither the release pins nor the manifest lists is still extra", () => {
  const dir = project(withProjectSkills('ui-sdk'));
  writeLock(dir, { ...lockFor(pinsFor('pocock')), 'ui-sdk': uiSdk, stale: uiSdk });

  assert.deepEqual(lockResult(dir).problems.map((p) => p.message), ["stale is in the lock but the release doesn't pin it"]);
  assert.match(lockResult(dir).problems[0].fix, /or list it under skills in factory\.yaml/);
});

test('a project skill named like one the release pins fails, as a name clash', () => {
  const dir = project(withProjectSkills('tdd'));

  assert.deepEqual(lockResult(dir).problems.map((p) => p.message), ['tdd is listed under skills in factory.yaml, but the release pins a skill of that name']);
});

test("a project skill's installed copy is checked against its lock hash like any other", () => {
  const dir = project(withProjectSkills('ui-sdk'));
  mkdirSync(join(dir, '.agents', 'skills', 'ui-sdk'), { recursive: true });
  writeFileSync(join(dir, '.agents', 'skills', 'ui-sdk', 'SKILL.md'), 'edited');
  writeLock(dir, { ...lockFor(pinsFor('pocock')), 'ui-sdk': uiSdk });

  assert.deepEqual(ruleResult(dir, 'installed skills').problems.map((p) => p.key), ['.agents/skills/ui-sdk']);
  assert.deepEqual(ruleResult(dir, 'skills mirror').problems.map((p) => p.key), ['.claude/skills/ui-sdk']);
});

test('skills in the manifest must be a list of names', () => {
  const dir = project(`${validManifest}skills: ui-sdk\n`);

  assert.deepEqual(ruleResult(dir, 'manifest schema').problems.map((p) => p.message), ['skills is a string, not a list']);
});
