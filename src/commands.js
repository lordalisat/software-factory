import { spawnSync } from 'node:child_process';
import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';

/**
 * Why `command` can't run from `dir`: "doesn't exist", "isn't executable", or null when it can.
 * The program is the command's first word: a path in the project when it has a slash, otherwise found on PATH.
 */
export function whyNotRunnable(command, dir) {
  const program = programOf(command);
  const candidates = program.includes('/')
    ? [resolve(dir, program)]
    : (process.env.PATH ?? '').split(delimiter).filter(Boolean).map((p) => join(p, program));
  const files = candidates.filter(isFile);
  if (!files.length) return "doesn't exist";
  return files.some(isExecutable) ? null : "isn't executable";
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

/** Run `command` in `dir` through the shell, with `args` appended as separate words: `{ ok, output, lines }`. */
export function run(command, dir, ...args) {
  const { status, stdout, stderr, error } = spawnSync('sh', ['-c', `${command} "$@"`, 'sh', ...args], {
    cwd: dir,
    encoding: 'utf8',
  });
  if (error) throw error;
  return {
    ok: status === 0,
    output: (stdout + stderr).trim(),
    lines: stdout.split('\n').map((line) => line.trim()).filter(Boolean),
  };
}
