// Headless agent sessions: how each supported agent runs one prompt with no person at the keyboard, and,
// in CI, how the session is kept from the job's secrets. `factory review` runs its reviews through it.
import { spawnSync } from 'node:child_process';

const READ_ONLY_CLAUDE = 'Read,Grep,Glob,Bash(git diff:*),Bash(git log:*),Bash(git show:*)';
const RUNS_APP_CLAUDE = 'Read,Grep,Glob,Write,Bash';
const RUNS_APP_CODEX = ['workspace-write', '-c', 'sandbox_workspace_write.network_access=true'];

/**
 * Each supported agent's headless command for `prompt`, the API keys it can run on in CI,
 * and any `env` it needs those keys under. Claude Code and Codex are limited to reading, unless
 * the session runs the app; OpenCode and Pi have no read-only headless mode.
 */
const AGENTS = {
  'claude-code': {
    command: (prompt, runsApp) => ['claude', ['-p', prompt, '--allowedTools', runsApp ? RUNS_APP_CLAUDE : READ_ONLY_CLAUDE]],
    keys: ['ANTHROPIC_API_KEY'],
  },
  codex: {
    command: (prompt, runsApp) => ['codex', ['exec', '--sandbox', ...(runsApp ? RUNS_APP_CODEX : ['read-only']), prompt]],
    keys: ['OPENAI_API_KEY'],
    // Codex reads its key in headless runs as CODEX_API_KEY.
    env: (env) => ({ CODEX_API_KEY: env.OPENAI_API_KEY }),
  },
  opencode: { command: (prompt) => ['opencode', ['run', prompt]], keys: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'] },
  pi: { command: (prompt) => ['pi', ['-p', prompt]], keys: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'] },
};

/** The supported agents, by the names the manifest and the person's config use. */
export const AGENT_NAMES = Object.keys(AGENTS);

/** The program supported agent `agent` runs as, such as `claude`. */
export const agentProgram = (agent) => AGENTS[agent].command('', false)[0];

/** The API keys supported agent `agent` can run on in CI, any one of which is enough. */
export const keysFor = (agent) => AGENTS[agent].keys;

/** The secrets a CI job holds. */
const SECRETS = ['GH_TOKEN', 'GITHUB_TOKEN', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY'];

/**
 * Run `prompt` in a fresh headless session of supported agent `agent`, in `cwd`.
 * `runsApp` lets the session run commands, to serve the app; otherwise Claude Code and Codex only read.
 * Locally the session gets `env` and the terminal. With `ci`, it reads a diff anyone with push access wrote, so
 * it gets only the keys it runs on (no GitHub token, and no git config from the environment, which can carry
 * a token), and its output is captured with every secret in `env` redacted.
 * Returns `{ program, status, error, report }`: `error` is the spawn error's code when the program couldn't run,
 * and `report` the redacted output, in CI only. `spawn` is spawnSync's shape; tests pass a recording one.
 */
export function runHeadless(agent, prompt, { cwd, env, runsApp = false, ci = false, spawn = spawnSync }) {
  const { command, keys, env: keyEnv = () => ({}) } = AGENTS[agent];
  const [program, argv] = command(prompt, runsApp);
  if (!ci) {
    const run = spawn(program, argv, { cwd, env, stdio: 'inherit' });
    return { program, status: run.status ?? 1, error: run.error?.code };
  }
  const kept = ([name]) => (!SECRETS.includes(name) || keys.includes(name)) && !name.startsWith('GIT_CONFIG_');
  const sessionEnv = { ...Object.fromEntries(Object.entries(env).filter(kept)), ...keyEnv(env) };
  const run = spawn(program, argv, { cwd, env: sessionEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 16 * 1024 * 1024 });
  const report = SECRETS.map((name) => env[name])
    .filter(Boolean)
    .reduce((text, secret) => text.replaceAll(secret, '[redacted]'), run.stdout ?? '');
  return { program, status: run.status ?? 1, error: run.error?.code, report };
}
