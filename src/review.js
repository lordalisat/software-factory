// `factory review <axis>`: one review in a fresh headless agent session (spec decision 20).
// The session starts from only the diff, the spec when given, and the axis's brief (A12).
// Locally it runs the person's own agent; in CI the manifest's, and posts an advisory PR comment.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { MANIFEST } from './manifest.js';

const skill = (path) => readFileSync(new URL(`../skills/${path}`, import.meta.url), 'utf8');

/** The quoted text under `## The brief` at the end of a skill. */
const briefSection = (text) => text.split(/^## The brief\n/m)[1].trim().replace(/^"|"$/g, '');

/**
 * Each review axis, named as the review skill's fallback names it: its brief, from the skill shipped
 * with this release, and its inputs. `diff` axes review the branch's diff; `spec` axes can't run without a spec.
 * `runsApp` axes serve the app and drive a browser, so the agent may run commands; they run only locally.
 */
export const AXES = {
  'spec-review': { brief: () => skill('spec-review/REVIEW.md'), diff: false, spec: true },
  security: { brief: () => briefSection(skill('security-review/SKILL.md')), diff: true, spec: false },
  'experience-review': { brief: () => skill('experience-review/REVIEW.md'), diff: true, spec: false, runsApp: true },
  'code-review': { brief: () => briefSection(skill('code-review/SKILL.md')), diff: true, spec: false },
};

const READ_ONLY_CLAUDE = 'Read,Grep,Glob,Bash(git diff:*),Bash(git log:*),Bash(git show:*)';
const RUNS_APP_CLAUDE = 'Read,Grep,Glob,Write,Bash';
const RUNS_APP_CODEX = ['workspace-write', '-c', 'sandbox_workspace_write.network_access=true'];

/**
 * Each supported agent's headless command for `prompt`, the API keys it can run on in CI,
 * and any `env` it needs those keys under. Claude Code and Codex are limited to reading, unless
 * the review runs the app; OpenCode and Pi have no read-only headless mode.
 */
export const AGENTS = {
  'claude-code': {
    command: (prompt, { runsApp } = {}) => ['claude', ['-p', prompt, '--allowedTools', runsApp ? RUNS_APP_CLAUDE : READ_ONLY_CLAUDE]],
    keys: ['ANTHROPIC_API_KEY'],
  },
  codex: {
    command: (prompt, { runsApp } = {}) => ['codex', ['exec', '--sandbox', ...(runsApp ? RUNS_APP_CODEX : ['read-only']), prompt]],
    keys: ['OPENAI_API_KEY'],
    // Codex reads its key in headless runs as CODEX_API_KEY.
    env: (env) => ({ CODEX_API_KEY: env.OPENAI_API_KEY }),
  },
  opencode: { command: (prompt) => ['opencode', ['run', prompt]], keys: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'] },
  pi: { command: (prompt) => ['pi', ['-p', prompt]], keys: ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY'] },
};

/** The secrets a CI review job holds. */
const SECRETS = ['FACTORY_TOKEN', 'GH_TOKEN', 'GITHUB_TOKEN', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY'];

/** The prompt a review session starts from: the axis's brief, then its inputs and nothing else. */
export function prompt(axis, { base, spec }) {
  const { brief, diff } = AXES[axis];
  const inputs = [
    ...(diff ? [`- The diff: \`git diff ${base}...HEAD\`, with its commits from \`git log ${base}..HEAD --oneline\`.`] : []),
    ...(spec ? [`- The spec: \`${spec}\`.`] : []),
  ];
  return `${brief().replaceAll('<fixed-point>', base).trim()}\n\nYour input, and nothing else:\n${inputs.join('\n')}\n\nReturn your report and nothing else.\n`;
}

/** The spec's path from a PR body's `Spec:` line, or undefined. */
export const specLine = (body) => body?.match(/^Spec:[ \t]*`?([^`\s]+)`?[ \t]*$/m)?.[1];

/** The agent the person chose in their config, `agent:` in ~/.config/factory/config.yaml. */
function configuredAgent(env) {
  const dir = env.XDG_CONFIG_HOME || join(env.HOME || homedir(), '.config');
  try {
    return parse(readFileSync(join(dir, 'factory', 'config.yaml'), 'utf8'))?.agent;
  } catch {
    return undefined;
  }
}

/**
 * Run one review. Returns the exit code; writes through `out` and `err`.
 * `env` is the process environment: GITHUB_ACTIONS=true makes it a CI review.
 */
export function review(args, { cwd, env, out, err }) {
  const { axis, spec: given, agent: chosen, base: givenBase } = args;
  if (!AXES[axis]) return fail(err, `unknown review axis: ${axis ?? '(none)'}; axes: ${Object.keys(AXES).join(', ')}`);

  const ci = env.GITHUB_ACTIONS === 'true';
  return ci ? reviewInCi({ axis, given, givenBase }, { cwd, env, out, err }) : reviewLocally({ axis, given, chosen, givenBase }, { cwd, env, err });
}

function reviewLocally({ axis, given, chosen, givenBase }, { cwd, env, err }) {
  const agent = chosen ?? configuredAgent(env);
  if (!agent) return fail(err, `name your agent: pass --agent <${Object.keys(AGENTS).join('|')}>, or set agent: in ~/.config/factory/config.yaml`);
  if (!AGENTS[agent]) return fail(err, `unknown agent: ${agent}; agents: ${Object.keys(AGENTS).join(', ')}`);
  if (AXES[axis].spec && !given) return fail(err, `the ${axis} review needs a spec: factory review ${axis} <spec-path>`);

  const [program, argv] = AGENTS[agent].command(prompt(axis, { base: givenBase ?? 'origin/HEAD', spec: given }), AXES[axis]);
  const run = spawnSync(program, argv, { cwd, env, stdio: 'inherit' });
  if (run.error) return fail(err, `can't run ${program} for ${agent}: ${run.error.code}; install it, or pass --agent`, 1);
  return run.status ?? 1;
}

function reviewInCi({ axis, given, givenBase }, { cwd, env, out, err }) {
  if (AXES[axis].runsApp) {
    out(`${axis} review skipped: it runs the app, which only a local review does\n`);
    return 0;
  }
  let agent;
  try {
    agent = parse(readFileSync(join(cwd, MANIFEST), 'utf8'))?.agents?.[0];
  } catch {
    // Reported below.
  }
  if (!AGENTS[agent]) return fail(err, `${MANIFEST} names no supported agent under agents; run factory doctor`, 1);

  const { keys, env: keyEnv = () => ({}) } = AGENTS[agent];
  if (!keys.some((key) => env[key])) {
    out(`${axis} review skipped: ${agent} needs ${keys.join(' or ')}, and the project provides none\n`);
    return 0;
  }
  const pr = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8')).pull_request;
  if (!pr) {
    out(`${axis} review skipped: not a pull request\n`);
    return 0;
  }
  const spec = given ?? specLine(pr.body);
  if (AXES[axis].spec && !spec) {
    out(`${axis} review skipped: the PR has no Spec: line\n`);
    return 0;
  }

  const [program, argv] = AGENTS[agent].command(prompt(axis, { base: givenBase ?? `origin/${pr.base.ref}`, spec }));
  // The agent reads a diff anyone with push access wrote, so it gets only the keys it runs on:
  // no factory or GitHub token, and no git config from the environment, which can carry the factory token.
  const kept = ([name]) => (!SECRETS.includes(name) || keys.includes(name)) && !name.startsWith('GIT_CONFIG_');
  const agentEnv = { ...Object.fromEntries(Object.entries(env).filter(kept)), ...keyEnv(env) };
  const run = spawnSync(program, argv, { cwd, env: agentEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 16 * 1024 * 1024 });
  if (run.error) return fail(err, `can't run ${program} for ${agent}: ${run.error.code}`, 1);
  // A report that quotes a secret the job holds never reaches the log or the comment.
  const report = SECRETS.map((name) => env[name]).filter(Boolean).reduce((text, secret) => text.replaceAll(secret, '[redacted]'), run.stdout);
  out(report);
  if (run.status !== 0) return fail(err, `${program} exited ${run.status}; no comment posted`, run.status ?? 1);

  const body = `## ${axis} review (advisory)\n\n${report.trim()}\n\n<sub>\`factory review ${axis}\` with ${agent}${spec ? `, against \`${spec}\`` : ''}. Advisory: it never blocks a merge.</sub>\n`;
  const post = spawnSync('gh', ['pr', 'comment', String(pr.number), '--body-file', '-'], { cwd, env, input: body, encoding: 'utf8', stdio: ['pipe', 'inherit', 'inherit'] });
  if (post.error || post.status !== 0) return fail(err, `couldn't post the ${axis} review on PR #${pr.number}`, 1);
  return 0;
}

function fail(err, message, code = 2) {
  err(`${message}\n`);
  return code;
}
