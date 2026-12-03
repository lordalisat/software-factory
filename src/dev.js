// `factory dev <command>…`: run a command in the project's devcontainer, from the main checkout or any worktree
// under it. A worktree uses the main checkout's container, in the worktree's folder there, since a second
// devcontainer would fight the first over the ports it publishes.
import { spawnSync } from 'node:child_process';
import { basename, dirname, isAbsolute, join, relative } from 'node:path';
import { fail } from './fail.js';
import { gitIn } from './git.js';
import { containerRuntime, DEVCONTAINER_CLI, NO_RUNTIME } from './run-session.js';

export const USAGE = 'usage: factory dev <command>…';

/** Rootless Podman maps the container's user (uid 1000, as devcontainer images have) to the person's own. */
const PODMAN_USERNS = 'keep-id:uid=1000,gid=1000';

/**
 * Run `factory dev <args>` from `cwd`, resolving to the command's exit code. It starts the main checkout's
 * devcontainer when none is running. `git(args)` and `exec` (spawnSync's shape, for the runtime and the devcontainer
 * CLI) default to the real ones.
 */
export function dev(args, { cwd, env, git = gitIn(cwd), exec = (program, argv, options) => spawnSync(program, argv, { encoding: 'utf8', ...options }), err }) {
  if (!args.length) return fail(err, USAGE, 2);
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

  let container = exec(runtime, ['ps', '-q', '--filter', `label=devcontainer.local_folder=${main}`], { env }).stdout?.trim().split('\n')[0];
  if (!container) {
    const up = cli(['up', '--workspace-folder', main, '--docker-path', runtime, ...(podman ? ['--buildkit', 'never'] : [])], { stdio: ['ignore', 'pipe', 'inherit'] });
    container = up.status === 0 ? lastJson(up.stdout)?.containerId : undefined;
    if (!container) return fail(err, `the devcontainer didn't start: fix .devcontainer/ until \`npx ${DEVCONTAINER_CLI} up --workspace-folder ${main}\` passes`);
  }

  // The devcontainer mounts the main checkout at /workspaces/<its folder's name>, so a worktree under it is there too.
  // The command learns where the main checkout is and which container it runs in, so a serve can record what it
  // started in the main checkout's serving registry for factory clean-up.
  const mounted = join('/workspaces', basename(main));
  const folder = join(mounted, inMain);
  const remoteEnv = ['--remote-env', `FACTORY_MAIN_CHECKOUT=${mounted}`, '--remote-env', `FACTORY_CONTAINER=${container}`];
  const ran = cli(
    ['exec', '--workspace-folder', main, '--container-id', container, '--docker-path', runtime, ...remoteEnv, 'sh', '-c', 'cd "$1" && shift && exec "$@"', 'sh', folder, ...args],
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
