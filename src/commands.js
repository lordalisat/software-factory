import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

/**
 * Why `command` can't run from `dir`: 'missing', 'not-executable', or null when it can.
 * The program is the command's first word: a path in the project when it has a slash, otherwise found on PATH.
 */
export function whyNotRunnable(command, dir) {
  const program = programOf(command);
  const candidates = program.includes('/')
    ? [resolve(dir, program)]
    : (process.env.PATH ?? '').split(delimiter).filter(Boolean).map((p) => join(p, program));
  const files = candidates.filter(isFile);
  if (!files.length) return 'missing';
  return files.some(isExecutable) ? null : 'not-executable';
}

/** The program `command` runs: its first word. */
export const programOf = (command) => command.trim().split(/\s+/)[0];

function isFile(path) {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isExecutable(path) {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

