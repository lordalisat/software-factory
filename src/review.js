// `factory review <axis>`: one review in a fresh headless agent session (spec decision 20).
// The session starts from only the diff, the spec when given, and the axis's brief (A12).
// Locally it runs the person's own agent; in CI the manifest's, and posts an advisory PR comment.

import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { fail } from './fail.js';
import { MANIFEST, readManifest } from './manifest.js';
import { thisRelease } from './release.js';
import { AGENT_NAMES, keysFor, runHeadless } from './headless.js';

const skill = (path) => readFileSync(join(thisRelease().root, 'skills', path), 'utf8');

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
export function configuredAgent(env) {
  const dir = env.XDG_CONFIG_HOME || join(env.HOME || homedir(), '.config');
  try {
    return parse(readFileSync(join(dir, 'factory', 'config.yaml'), 'utf8'))?.agent;
  } catch {
    return undefined;
  }
}

const USAGE = 'usage: factory review <axis> [<spec-path>] [--agent <agent>] [--base <ref>]';

/** `factory review <axis> [<spec-path>] [--agent <agent>] [--base <ref>]`: `review`, from the command line. */
export function reviewCommand(args, io) {
  let parsed;
  try {
    parsed = parseArgs({ args, allowPositionals: true, options: { agent: { type: 'string' }, base: { type: 'string' } } });
  } catch (error) {
    return fail(io.err, `${error.message}\n${USAGE}`, 2);
  }
  const [axis, spec] = parsed.positionals;
  return review({ axis, spec, ...parsed.values }, io);
}

/**
 * Run one review. Returns the exit code; writes through `out` and `err`.
 * `env` is the process environment: GITHUB_ACTIONS=true makes it a CI review.
 */
export function review(args, { cwd, env, out, err }) {
  const { axis, spec: given, agent: chosen, base: givenBase } = args;
  if (!AXES[axis]) return fail(err, `unknown review axis: ${axis ?? '(none)'}; axes: ${Object.keys(AXES).join(', ')}`, 2);

  const ci = env.GITHUB_ACTIONS === 'true';
  return ci ? reviewInCi({ axis, given, givenBase }, { cwd, env, out, err }) : reviewLocally({ axis, given, chosen, givenBase }, { cwd, env, err });
}

function reviewLocally({ axis, given, chosen, givenBase }, { cwd, env, err }) {
  const agent = chosen ?? configuredAgent(env);
  if (!agent) return fail(err, `name your agent: pass --agent <${AGENT_NAMES.join('|')}>, or set agent: in ~/.config/factory/config.yaml`, 2);
  if (!AGENT_NAMES.includes(agent)) return fail(err, `unknown agent: ${agent}; agents: ${AGENT_NAMES.join(', ')}`, 2);
  if (AXES[axis].spec && !given) return fail(err, `the ${axis} review needs a spec: factory review ${axis} <spec-path>`, 2);

  const text = prompt(axis, { base: givenBase ?? 'origin/HEAD', spec: given });
  const run = runHeadless(agent, text, { cwd, env, runsApp: AXES[axis].runsApp });
  if (run.error) return fail(err, `can't run ${run.program} for ${agent}: ${run.error}; install it, or pass --agent`);
  return run.status;
}

function reviewInCi({ axis, given, givenBase }, { cwd, env, out, err }) {
  if (AXES[axis].runsApp) {
    out(`${axis} review skipped: it runs the app, which only a local review does\n`);
    return 0;
  }
  const agent = readManifest(cwd).manifest?.agents?.[0];
  if (!AGENT_NAMES.includes(agent)) return fail(err, `${MANIFEST} names no supported agent under agents; run factory doctor`);

  const keys = keysFor(agent);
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

  const run = runHeadless(agent, prompt(axis, { base: givenBase ?? `origin/${pr.base.ref}`, spec }), { cwd, env, ci: true });
  if (run.error) return fail(err, `can't run ${run.program} for ${agent}: ${run.error}`);
  // The report has the job's secrets redacted, so they never reach the log or the comment.
  const { report } = run;
  out(report);
  if (run.status !== 0) return fail(err, `${run.program} exited ${run.status}; no comment posted`, run.status);

  const body = `## ${axis} review (advisory)\n\n${report.trim()}\n\n<sub>\`factory review ${axis}\` with ${agent}${spec ? `, against \`${spec}\`` : ''}. Advisory: it never blocks a merge.</sub>\n`;
  const post = spawnSync('gh', ['pr', 'comment', String(pr.number), '--body-file', '-'], { cwd, env, input: body, encoding: 'utf8', stdio: ['pipe', 'inherit', 'inherit'] });
  if (post.error || post.status !== 0) return fail(err, `couldn't post the ${axis} review on PR #${pr.number}`);
  return 0;
}
