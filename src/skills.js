// The skills a release pins, and a project's skills lock (`skills-lock.json`, written by the skills CLI).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { join, sep } from 'node:path';
import { parse } from 'yaml';
import { PACKS, packNames, packTemplate } from './packs.js';

export const LOCK = 'skills-lock.json';
const INSTALLED = join('.agents', 'skills');

/**
 * The upstream skills this release pins: `{ name, part, source, commit, skill? }` each,
 * from pins.yaml for the backbone and the factory, and from each pack template under `packs`.
 */
export const pins = (packs = PACKS) => [
  ...parse(readFileSync(new URL('../pins.yaml', import.meta.url), 'utf8')),
  ...packNames(packs).flatMap((name) => packTemplate(name, packs).pins),
];

/** The pins a project on pack `pack` must lock: the backbone's, the factory's and the pack's. */
export const pinsFor = (pack, packs = PACKS) => pins(packs).filter(({ part }) => ['backbone', 'factory', pack].includes(part));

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

/** Problems with the lock against `wanted` pins: each skill missing, extra, or from another source or commit. */
export function lockProblems(skills, wanted) {
  const problem = (name, message, fix) => ({ key: `${LOCK}: ${name}`, message: `${name} ${message}`, fix });
  const reinstall = (pin) =>
    `install it with npx skills add ${pin.source}@${pin.commit} --skill ${pin.skill ?? pin.name}${pin.skill ? ` --rename ${pin.name}` : ''}`;
  const missing = wanted
    .filter((pin) => !skills[pin.name])
    .map((pin) => problem(pin.name, `is pinned by the release but not in ${LOCK}`, reinstall(pin)));
  const changed = wanted.flatMap((pin) => {
    const entry = skills[pin.name];
    if (!entry) return [];
    if (entry.source !== pin.source || entry.commit !== pin.commit) {
      const at = `${entry.source ?? 'no source'}@${entry.commit ?? 'no commit'}`;
      return [problem(pin.name, `is locked at ${at}, not ${pin.source}@${pin.commit} as the release pins`, reinstall(pin))];
    }
    if ((entry.skillName ?? pin.name) !== (pin.skill ?? pin.name)) {
      return [problem(pin.name, `is locked as ${entry.skillName ?? pin.name}, not ${pin.skill ?? pin.name}`, reinstall(pin))];
    }
    return [];
  });
  const names = wanted.map((pin) => pin.name);
  const extra = Object.keys(skills)
    .filter((name) => !names.includes(name))
    .map((name) => problem(name, "is in the lock but the release doesn't pin it", `remove it with npx skills remove ${name}`));
  return [...missing, ...changed, ...extra];
}

/**
 * Problems with installed skills: each one under .agents/skills whose content differs from the lock's hash.
 * A skill not installed yet isn't a problem; the restore installs it.
 */
export function hashProblems(skills, dir) {
  return Object.entries(skills).flatMap(([name, { computedHash }]) => {
    const folder = join(dir, INSTALLED, name);
    if (!existsSync(join(folder, 'SKILL.md')) || folderHash(folder) === computedHash) return [];
    return [
      {
        key: `${INSTALLED}/${name}`,
        message: `${INSTALLED}/${name} differs from the hash in ${LOCK}`,
        fix: `undo the local edits with npx skills install, or change the skill upstream and move its pin`,
      },
    ];
  });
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
