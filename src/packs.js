// Pack templates: each pack's folder under packs/ holds a pack.yaml naming its pins, its roles,
// and its setup step and setup check as commands (spec decision 6, ADR 0005).
// The backbone reads only pack.yaml and the skills/ folder beside it, never a pack's own layout.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';

/** Where this release's pack templates live. */
export const PACKS = fileURLToPath(new URL('../packs/', import.meta.url));
const TEMPLATE = 'pack.yaml';

/** The factory's roles a pack fills, required unless optional. */
export const ROLES = ['next-batch', 'implement', 'close', 'spec-check'];
const OPTIONAL_ROLES = ['spec-check'];

/** The packs this release ships: each folder under `root` with a pack template. */
export const packNames = (root = PACKS) =>
  readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, TEMPLATE)))
    .map((entry) => entry.name)
    .sort();

/**
 * Pack `name`'s template: `{ name, dir, pins, roles, setup, setupCheck, owned }`,
 * its pins with the pack's name as their part, and `owned` the skills under its skills/ folder.
 */
export function packTemplate(name, root = PACKS) {
  const dir = join(root, name);
  const template = parse(readFileSync(join(dir, TEMPLATE), 'utf8'));
  const skills = join(dir, 'skills');
  return {
    name,
    dir,
    pins: (template.pins ?? []).map((pin) => ({ ...pin, part: name })),
    roles: template.roles ?? {},
    setup: template.setup,
    setupCheck: template['setup-check'],
    owned: existsSync(skills)
      ? readdirSync(skills, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && existsSync(join(skills, entry.name, 'SKILL.md')))
          .map((entry) => entry.name)
      : [],
  };
}

/** Problems with a pack's roles: each required one filled, none unknown, each by a skill the pack pins or owns. */
export function roleProblems({ name, pins, roles, owned }) {
  const problem = (role, message) => ({
    key: `${name} pack: ${role}`,
    message,
    fix: `fix the ${name} pack template in this factory release, or move to a release where it's fixed`,
  });
  const missing = ROLES.filter((role) => !OPTIONAL_ROLES.includes(role) && !roles[role]).map((role) =>
    problem(role, `the ${name} pack names no skill for the ${role} role`),
  );
  const ours = [...pins.map((pin) => pin.name), ...owned];
  const unfilled = Object.entries(roles)
    .filter(([role, skill]) => ROLES.includes(role) && !ours.includes(skill))
    .map(([role, skill]) =>
      problem(
        role,
        `the ${name} pack's ${role} role names ${skill}, which the release doesn't pin and the pack doesn't own, for the ${name} pack`,
      ),
    );
  const unknown = Object.keys(roles)
    .filter((role) => !ROLES.includes(role))
    .map((role) => problem(role, `the ${name} pack names ${role}, which isn't a role; the roles are ${ROLES.join(', ')}`));
  return [...missing, ...unfilled, ...unknown];
}

/** Run pack `name`'s setup step in the project at `dir`, with `args`. */
export function setupStep(name, dir, args = [], root = PACKS) {
  const pack = packTemplate(name, root);
  execFileSync(resolve(pack.dir, pack.setup), args, { cwd: dir, stdio: 'ignore' });
}

/**
 * Problems from pack `name`'s setup check, run in the project at `dir`. On failure it prints each problem
 * on a line, with its fix on the next line after `fix:`; a problem without one gets "run the setup step".
 */
export function setupProblems(name, dir, root = PACKS) {
  const pack = packTemplate(name, root);
  try {
    execFileSync(resolve(pack.dir, pack.setupCheck), [], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return [];
  } catch (error) {
    const fallback = `run the ${name} pack's setup step`;
    const problems = [];
    for (const line of `${error.stdout ?? ''}`.split('\n').map((l) => l.trim()).filter(Boolean)) {
      const fix = line.match(/^fix:\s*(.*)$/);
      if (fix && problems.length) problems.at(-1).fix = fix[1];
      else problems.push({ key: `${name} pack setup`, message: line, fix: fallback });
    }
    if (problems.length) return problems;
    const why = `${error.stderr ?? ''}`.trim() || error.message;
    return [{ key: `${name} pack setup`, message: `the ${name} pack's setup check failed: ${why}`, fix: fallback }];
  }
}
