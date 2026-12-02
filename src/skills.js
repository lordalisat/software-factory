// The skills a release pins, and a project's skills lock (`skills-lock.json`, written by the skills CLI).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { thisRelease } from './release.js';

export const LOCK = 'skills-lock.json';
/** The skills CLI, pinned, since its `install` is still experimental. */
export const SKILLS_CLI = 'skills@1.9.0';
const INSTALLED = join('.agents', 'skills');
const MIRROR = join('.claude', 'skills');

/**
 * Whether listed agents `agents` need Claude Code's mirror: Claude Code with an agent that reads .agents/skills.
 * With Claude Code alone, the skills CLI installs into .claude/skills itself, and there is no .agents/skills.
 */
export const needsMirror = (agents) => agents.includes('claude-code') && agents.some((agent) => agent !== 'claude-code');

/** Where the skills CLI installs the skills for listed agents `agents`. */
export const installedIn = (agents) => (agents.length > 0 && agents.every((agent) => agent === 'claude-code') ? MIRROR : INSTALLED);

/** Where a project installs this release's owned skills from: this repo, at the release's tag. */
const OWNED_SOURCE = 'lordalisat/software-factory';
/** The owned skills under skills/ that are the factory's (spec decision 3); the rest are the backbone's. */
const FACTORY_OWNED = ['babysit', 'build', 'implement-and-review', 'open-pr'];

/**
 * The skills a project on pack `pack` must lock, for `release` (release.js): the backbone's, the factory's and
 * the pack's, upstream pins first, then the owned skills, each `{ name, part, source, ref, path, hash }`:
 * installed from this repo at the release's tag, with the content of the release's own folder.
 */
export function pinsFor(pack, release = thisRelease()) {
  const template = release.packs[pack];
  const skills = join(release.root, 'skills');
  const owned = (folder, names, part) =>
    [...names].sort().map((name) => ({
      name,
      part,
      source: OWNED_SOURCE,
      ref: release.ref,
      path: relative(release.root, join(folder, name)).split(sep).join('/'),
      hash: folderHash(join(folder, name)),
    }));
  return [
    ...release.pins.filter(({ part }) => ['backbone', 'factory', pack].includes(part)),
    ...owned(skills, release.skills.filter((name) => !FACTORY_OWNED.includes(name)), 'backbone'),
    ...owned(skills, release.skills.filter((name) => FACTORY_OWNED.includes(name)), 'factory'),
    ...owned(join(template.dir, 'skills'), template.owned, pack),
  ];
}

/**
 * The lock entry the skills CLI writes when it installs `pin`, one of `pinsFor`'s: an entry `lockProblems` accepts.
 * An upstream pin's entry has no `computedHash`: that's the installed content's hash, which the release doesn't know.
 */
export function lockEntry(pin) {
  return pin.ref
    ? { source: pin.source, ref: pin.ref, sourceType: 'github', skillPath: `${pin.path}/SKILL.md`, computedHash: pin.hash }
    : { source: pin.source, ref: pin.commit, commit: pin.commit, sourceType: 'github', ...(pin.skill && { skillName: pin.skill }) };
}

/** The lock's skills by name, or a problem when it's missing or unreadable. */
export function readLock(dir) {
  const fix = (why) => `${why}; restore it with npx skills install, or write it with factory init`;
  let text;
  try {
    text = readFileSync(join(dir, LOCK), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { problem: { key: LOCK, message: `${LOCK} is missing`, fix: fix(`add ${LOCK}`) } };
  }
  try {
    const lock = JSON.parse(text);
    if (lock?.skills && typeof lock.skills === 'object') return { skills: lock.skills };
  } catch {
    // reported below
  }
  return { problem: { key: LOCK, message: `${LOCK} is not a skills lock`, fix: fix(`fix ${LOCK}`) } };
}

/**
 * Problems with the lock against `wanted` pins: each pin missing, or locked from another source or commit.
 * Any other entry is the project's own, and none of the factory's business; one named like a pin is that pin's entry.
 */
export function lockProblems(skills, wanted) {
  const problem = (name, message, fix) => ({ key: `${LOCK}: ${name}`, message: `${name} ${message}`, fix });
  const reinstall = (pin) =>
    pin.ref
      ? `install it with npx skills add ${pin.source}@${pin.ref} --skill ${pin.name} --full-depth`
      : `install it with npx skills add ${pin.source}@${pin.commit} --skill ${pin.skill ?? pin.name}${pin.skill ? ` --rename ${pin.name}` : ''}`;
  const missing = wanted
    .filter((pin) => !skills[pin.name])
    .map((pin) => problem(pin.name, `is pinned by the release but not in ${LOCK}`, reinstall(pin)));
  const changed = wanted.flatMap((pin) => {
    const entry = skills[pin.name];
    if (!entry) return [];
    if (pin.ref) return ownedProblems(pin, entry, (message) => problem(pin.name, message, reinstall(pin)));
    if (entry.source !== pin.source || entry.commit !== pin.commit) {
      const at = `${entry.source ?? 'no source'}@${entry.commit ?? 'no commit'}`;
      return [problem(pin.name, `is locked at ${at}, not ${pin.source}@${pin.commit} as the release pins`, reinstall(pin))];
    }
    if ((entry.skillName ?? pin.name) !== (pin.skill ?? pin.name)) {
      return [problem(pin.name, `is locked as ${entry.skillName ?? pin.name}, not ${pin.skill ?? pin.name}`, reinstall(pin))];
    }
    return [];
  });
  return [...missing, ...changed];
}

/**
 * The folders under .claude/skills and .agents/skills of the project in `dir`, of skills named like one of `pins`,
 * that hold files git tracks: the project's own skills, which installing the pins would replace. A folder with the
 * release's own content for that skill isn't one: it's the factory's copy, committed or staged. `git(args)` returns
 * git's stdout in the project; outside a git repo there are none.
 */
export function ownSkillClashes(git, pins, dir) {
  const folders = pins.flatMap((pin) => [`.claude/skills/${pin.name}`, `.agents/skills/${pin.name}`].map((folder) => ({ folder, pin })));
  let tracked;
  try {
    tracked = git(['ls-files', '--', ...folders.map(({ folder }) => folder)]).split('\n').filter(Boolean);
  } catch {
    return [];
  }
  return folders
    .filter(({ folder }) => tracked.some((file) => file.startsWith(`${folder}/`)))
    .filter(({ folder, pin }) => !pin.hash || !existsSync(join(dir, folder)) || folderHash(join(dir, folder)) !== pin.hash)
    .map(({ folder }) => folder);
}

/** Problems with ownSkillClashes: each tracked skill folder named like one of `pins`. */
export function clashProblems(git, pins, dir) {
  return ownSkillClashes(git, pins, dir).map((folder) => ({
    key: folder,
    message: `${folder} is a skill the project commits, named like ${folder.split('/').pop()}, which the release pins`,
    fix: "rename the project's skill: its folder and the name: in its SKILL.md",
  }));
}

/** Problems with an owned skill's lock entry: it must come from this repo at the release's tag, with the release's content. */
function ownedProblems(pin, entry, problem) {
  if (entry.source !== pin.source || entry.ref !== pin.ref) {
    return [problem(`is locked at ${entry.source ?? 'no source'}@${entry.ref ?? 'no ref'}, not ${pin.source}@${pin.ref} as the release pins`)];
  }
  if (entry.computedHash !== pin.hash) return [problem(`is locked with other content than the release's ${pin.path}`)];
  return [];
}

/**
 * Problems with installed skills: each one under `root` (installedIn) whose content differs from the lock's hash.
 * A skill not installed yet isn't a problem; the restore installs it.
 */
export function hashProblems(skills, dir, root = INSTALLED) {
  return Object.entries(skills).flatMap(([name, { computedHash }]) => {
    const folder = join(dir, root, name);
    if (!existsSync(join(folder, 'SKILL.md')) || folderHash(folder) === computedHash) return [];
    return [
      {
        key: `${root}/${name}`,
        message: `${root}/${name} differs from the hash in ${LOCK}`,
        fix: `undo the local edits with npx skills install, or change the skill upstream and move its pin`,
      },
    ];
  });
}

/**
 * Problems with Claude Code's mirror (spec decision 18) of the skills named `names`: each in .agents/skills must
 * be in .claude/skills with the same content, and none may be there alone. Those in `locked` the skills CLI mirrors;
 * the others are the project's own, which init and upgrade link. A skill in neither isn't a problem; the restore installs both.
 */
export function mirrorProblems(names, dir, locked = names) {
  const content = (folder) => (existsSync(join(dir, folder, 'SKILL.md')) ? folderHash(join(dir, folder)) : null);
  const remirror = 'mirror it with npx skills install --agent claude-code';
  return [...new Set(names)].sort().flatMap((name) => {
    const [installed, mirrored] = [content(join(INSTALLED, name)), content(join(MIRROR, name))];
    const key = `${MIRROR}/${name}`;
    const relink = locked.includes(name) ? remirror : `link it with ln -s ../../${INSTALLED}/${name} ${key}, and commit the link`;
    if (installed === mirrored) return [];
    if (!mirrored) return [{ key, message: `${key} is missing, so Claude Code doesn't see ${name}`, fix: relink }];
    const message = installed ? `${key} differs from ${INSTALLED}/${name}` : `${key} is in the mirror but not in ${INSTALLED}`;
    return [{ key, message, fix: `remove ${key} and ${relink}` }];
  });
}

/** The skill folders under .agents/skills in the project at `dir`: the pins installed there, and the project's own. */
export function sharedSkills(dir) {
  const root = join(dir, INSTALLED);
  return existsSync(root) ? readdirSync(root).filter((name) => existsSync(join(root, name, 'SKILL.md'))).sort() : [];
}

/** A skill folder's content hash, as the skills CLI computes it. */
export function folderHash(folder) {
  const files = [];
  const root = realpathSync(folder);
  const collect = (path, prefix, ancestors) => {
    const real = realpathSync(path);
    if (ancestors.has(real)) return;
    const seen = new Set(ancestors).add(real);
    for (const entry of readdirSync(path, { withFileTypes: true })) {
      const full = join(path, entry.name);
      let isDir = entry.isDirectory();
      if (entry.isSymbolicLink()) {
        let target;
        try {
          target = realpathSync(full);
        } catch {
          continue;
        }
        if (target !== root && !target.startsWith(root + sep)) continue;
        isDir = statSync(target).isDirectory();
      } else if (!isDir && !entry.isFile()) continue;
      if (isDir ? EXCLUDED_DIRS.has(entry.name) : entry.name === 'metadata.json') continue;
      if (isDir) collect(full, `${prefix}${entry.name}/`, seen);
      else files.push({ path: Buffer.from(prefix + entry.name), content: normalize(readFileSync(full)) });
    }
  };
  collect(folder, '', new Set());
  files.sort((a, b) => Buffer.compare(a.path, b.path));
  const hash = createHash('sha256');
  for (const { path, content } of files) {
    hash.update(path).update('\0').update(String(content.length)).update('\0').update(content);
  }
  return hash.digest('hex');
}

const EXCLUDED_DIRS = new Set(['.git', '__pycache__', '__pypackages__']);

function normalize(content) {
  if (content.includes(0) || !content.includes('\r\n')) return content;
  return Buffer.from(content.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
}
