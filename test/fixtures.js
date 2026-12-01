import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { doctor as runDoctor } from '../src/doctor.js';
import { pinsFor } from '../src/skills.js';
import { setupStep } from '../src/packs.js';
import { thisRelease } from '../src/release.js';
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
  copyFileSync(new URL('../templates/factory.yml', import.meta.url), join(dir, '.github', 'workflows', 'factory.yml'));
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
export const lockFor = (pins) =>
  Object.fromEntries(
    pins.map((pin) => [
      pin.name,
      pin.ref
        ? { source: pin.source, ref: pin.ref, sourceType: 'github', skillPath: `${pin.path}/SKILL.md`, computedHash: pin.hash }
        : {
            source: pin.source,
            ref: pin.commit,
            commit: pin.commit,
            sourceType: 'github',
            ...(pin.skill && { skillName: pin.skill }),
            computedHash: 'not-installed',
          },
    ]),
  );

/** Write `skills` as the project's skills-lock.json. */
export const writeLock = (dir, skills) =>
  writeFileSync(join(dir, 'skills-lock.json'), JSON.stringify({ version: 2, skills }, null, 2));

/**
 * A fake git for a repo at `top` whose commits, newest (HEAD) first, are `commits`: `[sha, files it changed]` each.
 * `dirty` leaves a tracked change uncommitted.
 */
export const repo = (commits, { dirty = false, top = mkdtempSync(join(tmpdir(), 'factory-repo-')) } = {}) => ({
  top,
  git: (args) => {
    const key = args.join(' ');
    if (key === 'rev-parse --show-toplevel') return `${top}\n`;
    if (key === 'rev-parse HEAD') return `${commits[0][0]}\n`;
    if (key === 'rev-list HEAD') return commits.map(([sha]) => `${sha}\n`).join('');
    if (key === 'status --porcelain --untracked-files=no') return dirty ? ' M src/app.js\n' : '';
    const diff = key.match(/^diff --name-only (\w+) HEAD$/);
    if (diff) {
      const since = commits.slice(0, commits.findIndex(([sha]) => sha === diff[1]));
      return [...new Set(since.flatMap(([, files]) => files))].map((f) => `${f}\n`).join('');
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
  const sections = ['Check', 'Standards', 'Spec', 'Experience', 'Security'].map((s) => `## ${s}\n${s === 'Security' ? 'security: pass' : 'No findings.'}\n`);
  writeFileSync(file, [`before-pr: ${verdict}`, `spec: ${spec}`, '', ...sections].join('\n'));
  let out = '';
  const io = { cwd: r.top, git: r.git, out: (s) => (out += s), err: () => {} };
  if (beforePr(['record', file], io) !== 0) throw new Error('the fixture results were refused');
  out = '';
  beforePr(['show', '--json'], io);
  return out;
}
