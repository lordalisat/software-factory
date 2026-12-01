// Shadowing: a personal skill with the name of a skill the project pins, which some agents prefer over the project's.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fail } from './fail.js';

/** The supported agents' personal skills folders, under the home folder. `.agents/skills` serves Codex, OpenCode and Pi. */
export const PERSONAL_FOLDERS = ['.claude/skills', '.agents/skills', '.config/opencode/skills', '.pi/agent/skills'];

/**
 * A problem for each of `names` that a personal skills folder under `home` also has, once per folder:
 * a folder named after the skill, with a SKILL.md.
 */
export function shadowingProblems(names, home = homedir()) {
  return names.flatMap((name) =>
    PERSONAL_FOLDERS.filter((folder) => existsSync(join(home, folder, name, 'SKILL.md'))).map((folder) => ({
      key: `~/${folder}/${name}`,
      message: `${name} in ~/${folder} shadows the project's ${name}`,
      fix: `remove ~/${folder}/${name}, or rename it; the project pins ${name}`,
    })),
  );
}

/** `factory find-shadowed <skill>...`: name each given skill a personal skills folder under `env.HOME` shadows; exits 1 if any is. */
export function findShadowed(args, { env, out, err }) {
  if (!args.length) return fail(err, 'usage: factory find-shadowed <skill>...', 2);
  const problems = shadowingProblems(args, env.HOME || homedir());
  for (const { message, fix } of problems) out(`${message}\n    fix: ${fix}\n`);
  return problems.length ? 1 : 0;
}
