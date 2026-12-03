// `factory dev [<command>…]`: run a command (or, with none, a login shell) in the project's devcontainer, from the main checkout or any worktree
// under it. A worktree uses the main checkout's container, in the worktree's folder there, since a second
// devcontainer would fight the first over the ports it publishes.
import { spawnSync } from 'node:child_process';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { fail } from './fail.js';
import { gitIn } from './git.js';
import { containerRuntime, DEVCONTAINER_CLI, NO_RUNTIME } from './run-session.js';

/** What `factory dev` runs with no command: the container user's login shell, bash where the image has it. */
const SHELL = ['sh', '-c', 'if command -v bash >/dev/null; then exec bash -l; else exec sh -l; fi'];

/** Rootless Podman maps the container's user (uid 1000, as devcontainer images have) to the person's own. */
const PODMAN_USERNS = 'keep-id:uid=1000,gid=1000';

/**
 * Run `factory dev <args>` from `cwd`, resolving to the command's exit code; with no args, a login shell. It starts the
 * main checkout's devcontainer when none is running, once the container runtime answers. `git(args)` and `exec` (spawnSync's shape, for the runtime and the devcontainer
 * CLI) default to the real ones.
 */
export function dev(args, { cwd, env, git = gitIn(cwd), exec = (program, argv, options) => spawnSync(program, argv, { encoding: 'utf8', ...options }), err }) {
  const main = dirname(git(['rev-parse', '--path-format=absolute', '--git-common-dir']).trim());
  const inMain = relative(main, cwd);
  if (inMain.startsWith('..') || isAbsolute(inMain)) {
    return fail(err, `${cwd} is outside the main checkout ${main}, whose devcontainer sees only its own folder: make the worktree under it, as in .claude/worktrees/`);
  }
  const found = containerRuntime({ exec, env });
  if (!found) return fail(err, NO_RUNTIME);
  const { runtime, podman } = found;
  const cliEnv = podman ? { ...env, PODMAN_USERNS } : env;
  const cli = (argv, options) => exec('npx', ['--yes', DEVCONTAINER_CLI, ...argv], { env: cliEnv, ...options });

  const ps = exec(runtime, ['ps', '-q', '--filter', `label=devcontainer.local_folder=${main}`], { env });
  if (ps.error || ps.status !== 0) {
    const why = (ps.stderr || ps.error?.message || `exit ${ps.status}`).trim().split('\n').at(-1);
    return fail(err, `${runtime} doesn't answer: ${why}; start it (podman machine start, or Docker Desktop), or let this session reach it, then try again`);
  }
  let container = ps.stdout?.trim().split('\n')[0];
  if (!container) {
    const up = cli(['up', '--workspace-folder', main, '--docker-path', runtime, ...(podman ? ['--buildkit', 'never'] : [])], { stdio: ['ignore', 'pipe', 'inherit'] });
    const result = lastJson(up.stdout);
    container = up.status === 0 ? result?.containerId : undefined;
    if (!container) {
      const why = result?.message ? `: ${result.message}` : '';
      return fail(err, `the devcontainer didn't start${why}. Fix .devcontainer/ until \`npx ${DEVCONTAINER_CLI} up --workspace-folder ${main}\` passes`);
    }
  }

  // The devcontainer mounts the main checkout at /workspaces/<its folder's name>, so a worktree under it is there too.
  // The command learns where the main checkout is and which container it runs in, so a serve can record what it
  // started in the main checkout's serving registry for factory clean-up.
  const mounted = join('/workspaces', basename(main));
  const folder = join(mounted, inMain);
  const remoteEnv = ['--remote-env', `FACTORY_MAIN_CHECKOUT=${mounted}`, '--remote-env', `FACTORY_CONTAINER=${container}`];
  const ran = cli(
    ['exec', '--workspace-folder', main, '--container-id', container, '--docker-path', runtime, ...remoteEnv, 'sh', '-c', 'cd "$1" && shift && exec "$@"', 'sh', folder, ...(args.length ? args : SHELL)],
    { stdio: 'inherit' },
  );
  return ran.status ?? 1;
}

/** The JSON object on the last line of `text`, as `devcontainer up` ends its output with; undefined when there's none. */
function lastJson(text = '') {
  try {
    return JSON.parse(text.trim().split('\n').at(-1));
  } catch {
    return undefined;
  }
}
