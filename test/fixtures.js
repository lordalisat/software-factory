import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { doctor as runDoctor } from '../src/doctor.js';
import { folderHash, lockEntry, pinsFor } from '../src/skills.js';
import { setupStep } from '../src/packs.js';
import { AGENT_FILES, thisRelease, WORKFLOWS } from '../src/release.js';
import { beforePr } from '../src/before-pr.js';
import { dirname, join } from 'node:path';

export const validManifest = `\
factory: 0.1.0
pack: pocock
run:
  check: ./check
  serve: ./serve
  serve-stop: ./serve stop
  seed: ./seed
  test-one: ./check --one
  ui: [390, 1280]
agents: [claude-code, codex, opencode, pi]
`;

/** Executable scripts for every command in `validManifest`, by path. `check` leaves a mark when it runs. */
export const validScripts = {
  check: 'touch "$(dirname "$0")/check-ran"',
  serve: 'true',
  seed: 'true',
};

/**
 * A temp project dir, with factory.yaml holding `manifest` unless it is null,
 * and each of `scripts` as an executable shell script, unless its body is null, set up by the Pocock pack.
 */
export function project(manifest = validManifest, scripts = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-'));
  if (manifest !== null) writeFileSync(join(dir, 'factory.yaml'), manifest);
  writeLock(dir, lockFor(pinsFor('pocock')));
  setupStep(thisRelease().packs.pocock, dir);
  mkdirSync(join(dir, '.github', 'workflows'), { recursive: true });
  for (const [path, template] of Object.entries(WORKFLOWS)) copyFileSync(new URL(`../${template}`, import.meta.url), join(dir, path));
  for (const [path, source] of Object.entries(AGENT_FILES['claude-code'])) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    copyFileSync(new URL(`../${source}`, import.meta.url), join(dir, path));
  }
  for (const [path, body] of Object.entries({ ...validScripts, ...scripts })) {
    if (body === null) continue;
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  }
  return dir;
}

/** A temp home folder, with each of `skills` as a personal skill at its path, such as `.claude/skills/tdd`. */
export function home(...skills) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-home-'));
  for (const skill of skills) {
    mkdirSync(join(dir, skill), { recursive: true });
    writeFileSync(join(dir, skill, 'SKILL.md'), `---\nname: ${skill.split('/').pop()}\n---\n`);
  }
  return dir;
}

/** The doctor on the project in `dir`, with `personal` as the home folder, never the real one. */
export const doctor = (dir, personal = home()) => runDoctor(dir, { home: personal });

/** The doctor's result for `rule` on the project in `dir`. */
export const ruleResult = (dir, rule, personal) => doctor(dir, personal).find((r) => r.rule === rule);

/** A skills lock's `skills`, as the skills CLI writes them for `pins`. */
export const lockFor = (pins) => Object.fromEntries(pins.map((pin) => [pin.name, lockEntry(pin)]));

/** Write `skills` as the project's skills-lock.json. */
export const writeLock = (dir, skills) =>
  writeFileSync(join(dir, 'skills-lock.json'), JSON.stringify({ version: 2, skills }, null, 2));

/**
 * A fake git for a repo at `top` whose commits, newest (HEAD) first, are `commits`: `[sha, files it changed]` each.
 * `dirty` leaves a tracked change uncommitted. `diff` is the branch's diff against the default branch, as
 * `git diff --unified=0 origin/HEAD...HEAD` prints it.
 */
export const repo = (commits, { dirty = false, diff = '', top = mkdtempSync(join(tmpdir(), 'factory-repo-')) } = {}) => ({
  top,
  git: (args) => {
    const key = args.join(' ');
    if (key === 'rev-parse --show-toplevel') return `${top}\n`;
    if (key === 'rev-parse HEAD') return `${commits[0][0]}\n`;
    if (key === 'rev-list HEAD') return commits.map(([sha]) => `${sha}\n`).join('');
    if (key === 'status --porcelain --untracked-files=no') return dirty ? ' M src/app.js\n' : '';
    if (key === 'diff --unified=0 --no-color --no-ext-diff origin/HEAD...HEAD') return diff;
    const since = key.match(/^diff --name-only (\w+) HEAD$/);
    if (since) {
      const commitsSince = commits.slice(0, commits.findIndex(([sha]) => sha === since[1]));
      return [...new Set(commitsSince.flatMap(([, files]) => files))].map((f) => `${f}\n`).join('');
    }
    throw new Error(`unexpected git ${key}`);
  },
});

/**
 * What `factory before-pr show --json` prints for results recorded on `head`: the input open.js takes.
 * The results pass unless `verdict` is fail, and name `spec` (`none` for no spec).
 */
export function shownResults({ head, verdict = 'pass', spec = 'docs/specs/search.md' }) {
  const r = repo([[head, ['src/app.js']]]);
  const file = join(mkdtempSync(join(tmpdir(), 'factory-results-')), 'results.md');
  const sections = ['Check', 'Environment', 'Standards', 'Spec', 'Experience', 'Security'].map((s) => `## ${s}\n${s === 'Security' ? 'security: pass' : 'No findings.'}\n`);
  const impact = '## Impact\nimpact: low\nA small change to one handler.\n';
  writeFileSync(file, [`before-pr: ${verdict}`, `spec: ${spec}`, '', ...sections, impact].join('\n'));
  let out = '';
  const io = { cwd: r.top, git: r.git, out: (s) => (out += s), err: () => {} };
  if (beforePr(['record', file], io) !== 0) throw new Error('the fixture results were refused');
  out = '';
  beforePr(['show', '--json'], io);
  return out;
}

/**
 * A fake skills CLI, as `run(program, args, { cwd })` calls it, for the Pocock pack of `release`: `skills add`
 * writes each skill's lock entry, installs it under .agents/skills, and links it into .claude/skills only when
 * that folder already exists, as the real one does; `skills remove` takes each named skill out of the lock and
 * both folders. It records each call, with whether .claude existed then, the environment it added, and whether
 * its TMPDIR existed then.
 */
export function skillsCli({ status = 0, release = thisRelease() } = {}) {
  const pins = Object.fromEntries(pinsFor('pocock', release).map((pin) => [pin.name, pin]));
  const calls = [];
  const run = (program, args, { cwd, env = {} }) => {
    calls.push({ program, args, claudeFolder: existsSync(join(cwd, '.claude')), env, tmpExists: Boolean(env.TMPDIR && existsSync(env.TMPDIR)) });
    if (status) return { status };
    const command = args[2];
    assert.ok(program === 'npx' && ['add', 'remove'].includes(command), `unexpected ${program} ${args.join(' ')}`);
    const lockFile = join(cwd, 'skills-lock.json');
    const lock = existsSync(lockFile) ? JSON.parse(readFileSync(lockFile, 'utf8')) : { version: 2, skills: {} };
    if (command === 'remove') {
      for (const name of args.slice(3, args.indexOf('--agent'))) {
        delete lock.skills[name];
        for (const folder of ['.agents', '.claude']) rmSync(join(cwd, folder, 'skills', name), { recursive: true, force: true });
      }
    }
    const flag = (name) => args.flatMap((a, i) => (args[i - 1] === name ? [a] : []));
    const rename = flag('--rename')[0];
    for (const skill of command === 'add' ? flag('--skill') : []) {
      const pin = pins[rename ?? skill];
      const folder = join(cwd, '.agents', 'skills', pin.name);
      if (pin.ref) cpSync(join(release.root, pin.path), folder, { recursive: true });
      else {
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, 'SKILL.md'), `---\nname: ${pin.name}\n---\n`);
      }
      // An owned skill is locked at the ref it was added from, as `source@ref`.
      const ref = pin.ref && args[3].split('@')[1];
      lock.skills[pin.name] = { ...lockEntry(pin), ...(ref && { ref }), computedHash: folderHash(folder) };
      if (existsSync(join(cwd, '.claude')) && !existsSync(join(cwd, '.claude', 'skills', pin.name))) {
        mkdirSync(join(cwd, '.claude', 'skills'), { recursive: true });
        symlinkSync(join('..', '..', '.agents', 'skills', pin.name), join(cwd, '.claude', 'skills', pin.name));
      }
    }
    writeFileSync(lockFile, JSON.stringify(lock, null, 2));
    return { status: 0 };
  };
  return { run, calls };
}
