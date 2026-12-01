import { execFileSync } from 'node:child_process';

/**
 * The real git in `cwd`, as the modules that call git take it: `git(args)` returns git's stdout, and throws
 * when git exits non-zero, with its stderr on the error. Tests pass a fake of the same shape instead.
 */
export const gitIn = (cwd) => (args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
