// Shadowing: a personal skill with the name of a skill the project pins, which some agents prefer over the project's.
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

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
