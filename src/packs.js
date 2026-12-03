// Pack templates: each pack's folder under packs/ holds a pack.yaml naming its pins, its roles,
// and its setup step and setup check as commands (spec decision 6, ADR 0005).
// The backbone reads only pack.yaml and the skills/ folder beside it, never a pack's own layout.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parse } from 'yaml';

const TEMPLATE = 'pack.yaml';

/** The factory's roles a pack fills, required unless optional. */
export const ROLES = ['next-batch', 'implement', 'close', 'spec-check'];
const OPTIONAL_ROLES = ['spec-check'];

/** The packs this release ships: each folder under `root` with a pack template. */
export const packNames = (root) =>
  readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, TEMPLATE)))
    .map((entry) => entry.name)
    .sort();

/**
 * Pack `name`'s template, from the packs folder `root`: `{ name, dir, pins, roles, questions, setup, setupCheck, owned }`,
 * its pins with the pack's name as their part, `questions` what init asks for its setup step (`[]` without any),
 * and `owned` the skills under its skills/ folder.
 * Read it through a release (release.js) rather than calling this.
 */
export function packTemplate(name, root) {
  const dir = join(root, name);
  const template = parse(readFileSync(join(dir, TEMPLATE), 'utf8'));
  const skills = join(dir, 'skills');
  return {
    name,
    dir,
    pins: (template.pins ?? []).map((pin) => ({ ...pin, part: name })),
    roles: template.roles ?? {},
    questions: template.questions ?? [],
    setup: template.setup,
    setupCheck: template['setup-check'],
    owned: existsSync(skills)
      ? readdirSync(skills, { withFileTypes: true })
          .filter((entry) => entry.isDirectory() && existsSync(join(skills, entry.name, 'SKILL.md')))
          .map((entry) => entry.name)
      : [],
  };
}

/**
 * Whether skill `skill` of the pack only a person may start: an owned one whose SKILL.md front matter sets
 * `disable-model-invocation: true`, or a pin marked `userOnly: true`. An agent can't run such a skill, so no role may name it.
 */
function userOnly({ dir, pins, owned }, skill) {
  if (owned.includes(skill)) {
    const front = readFileSync(join(dir, 'skills', skill, 'SKILL.md'), 'utf8').match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    return /^disable-model-invocation:\s*true\s*$/m.test(front);
  }
  return pins.some((pin) => pin.name === skill && pin.userOnly === true);
}

/**
 * Problems with a pack's roles: each required one filled, none unknown, each by a skill the pack pins or owns
 * and an agent may start.
 */
export function roleProblems(pack) {
  const { name, pins, roles, owned } = pack;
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
  const gated = Object.entries(roles)
    .filter(([role, skill]) => ROLES.includes(role) && ours.includes(skill) && userOnly(pack, skill))
    .map(([role, skill]) =>
      problem(role, `the ${name} pack's ${role} role names ${skill}, which only a person may start (disable-model-invocation), so no agent can run it`),
    );
  const unknown = Object.keys(roles)
    .filter((role) => !ROLES.includes(role))
    .map((role) => problem(role, `the ${name} pack names ${role}, which isn't a role; the roles are ${ROLES.join(', ')}`));
  return [...missing, ...unfilled, ...gated, ...unknown];
}

/**
 * Problems with the questions a pack's template asks for its setup step: a list of `{ flag, about, choices, default }`,
 * each flag a name its setup step takes as `--<flag>`, asked once, with a line saying what it asks, and a default among its choices.
 */
export function questionProblems({ name, questions }) {
  const problem = (message) => ({
    key: `${name} pack: questions`,
    message,
    fix: `fix the ${name} pack template in this factory release, or move to a release where it's fixed`,
  });
  if (!Array.isArray(questions)) return [problem(`the ${name} pack's questions aren't a list`)];
  const problems = [];
  const seen = new Set();
  questions.forEach((question, i) => {
    if (!question || typeof question !== 'object' || Array.isArray(question)) {
      problems.push(problem(`the ${name} pack's question ${i + 1} isn't a map of flag, about, choices and default`));
      return;
    }
    const { flag, about, choices, default: fallback } = question;
    if (typeof flag !== 'string' || !/^[a-z][a-z0-9-]*$/.test(flag)) {
      problems.push(problem(`the ${name} pack's question ${i + 1} has flag ${flag}, which isn't a flag name: lowercase letters, digits and dashes`));
      return;
    }
    const which = `the ${name} pack's ${flag} question`;
    if (typeof about !== 'string' || !about.trim()) problems.push(problem(`${which} has no about, the line that says what it asks`));
    const valid = Array.isArray(choices) && choices.length && choices.every((c) => typeof c === 'string' && /^\S+$/.test(c));
    if (!valid) problems.push(problem(`${which} has no choices`));
    if (!valid || !choices.includes(fallback)) problems.push(problem(`${which} defaults to ${fallback}, which isn't one of its choices`));
    if (seen.has(flag)) problems.push(problem(`the ${name} pack asks for --${flag} twice`));
    seen.add(flag);
  });
  return problems;
}

/** Run the setup step of `pack`, a pack template, in the project at `dir`, with `args`. */
export function setupStep(pack, dir, args = []) {
  execFileSync(resolve(pack.dir, pack.setup), args, { cwd: dir, stdio: 'ignore' });
}

/**
 * Problems from the setup check of `pack`, a pack template, run in the project at `dir`. On failure it prints each
 * problem on a line, with its fix on the next line after `fix:`; a problem without one gets "run the setup step".
 */
export function setupProblems(pack, dir) {
  const { name } = pack;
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
