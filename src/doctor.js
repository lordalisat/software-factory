import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { gitIn } from './git.js';
import { programOf, whyNotRunnable } from './commands.js';
import { questionProblems, roleProblems, setupProblems } from './packs.js';
import { AGENT_FILES, atCommit, COMMIT, refOf, thisRelease } from './release.js';
import { shadowingProblems } from './shadowing.js';
import { clashProblems, hashProblems, installedIn, lockProblems, mirrorProblems, needsMirror, pinsFor, readLock, sharedSkills } from './skills.js';
import { COMMAND_KEYS, MANIFEST as FILE, about, readManifest, sectionValid, validate } from './manifest.js';

const EXCEPTIONS = 'accepted exceptions';

const MARKS = { pass: '✓', fail: '✗', warn: '!', skip: '-', excused: '~' };

/**
 * `factory doctor [--session-start]` in the project at `cwd`, with the personal skills folders under `env.HOME`:
 * one line per conformance rule, exiting 1 when one fails. With --session-start it prints only failures and
 * warnings, as the JSON Claude Code's and Codex's SessionStart hooks read (spec decision 14): the person sees
 * systemMessage, the agent additionalContext. It then exits 0 whatever the doctor finds, so it never blocks
 * the session; CI is the enforcement.
 */
export function doctorCommand(args, { cwd, env, out, git, release }) {
  const results = doctor(cwd, { home: env.HOME || homedir(), git, release });
  const failed = results.some((r) => r.status === 'fail');
  const lines = results.flatMap(({ rule, status, reason, problems }) => {
    if (status === 'skip') return [`${MARKS.skip} ${rule}: skipped`];
    if (status === 'excused') return [`${MARKS.excused} ${rule}: excused, ${reason}`];
    if (!problems.length) return [`${MARKS[status]} ${rule}`];
    return problems.map(({ message, fix }) => `${MARKS[status]} ${rule}: ${message}\n    fix: ${fix}`);
  });
  if (!args.includes('--session-start')) {
    for (const line of lines) out(`${line}\n`);
    return failed ? 1 : 0;
  }
  const pin = readManifest(cwd).manifest?.factory;
  const fromCommit = COMMIT.test(pin) ? [`${MARKS.warn} pin: ${FILE} pins commit ${pin}, so this session runs the factory from a commit, not a release`] : [];
  const report = [...lines.filter((line) => line.startsWith(MARKS.fail) || line.startsWith(MARKS.warn)), ...fromCommit].join('\n');
  if (report) {
    const summary = failed ? 'this project fails a conformance rule, so CI will too' : 'warnings';
    const output = {
      systemMessage: `factory doctor: ${summary}\n${report}`,
      hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `At session start, factory doctor reported:\n${report}` },
    };
    out(`${JSON.stringify(output)}\n`);
  }
  return 0;
}

/**
 * Verify the project in `dir` against its pinned release: one result per conformance rule,
 * each `{ rule, status: 'pass' | 'fail' | 'warn' | 'skip' | 'excused', problems }`.
 * A warning never fails the doctor. `home` is the home folder that holds the personal skills folders,
 * `release` is the release to verify against (release.js), and `git(args)` returns git's stdout in `dir`.
 * A manifest that pins a commit runs the doctor from that commit, so the release's ref is that commit.
 */
export function doctor(dir, { home = homedir(), release = thisRelease(), git = gitIn(dir) } = {}) {
  const { manifest, problem } = readManifest(dir);
  if (problem) return [result('manifest', [problem]), skip('manifest schema'), ...RULES.map(({ rule }) => skip(rule))];

  if (COMMIT.test(manifest?.factory)) release = atCommit(release, manifest.factory);
  const schemaProblems = validate(manifest, release);
  const valid = (section) => sectionValid(schemaProblems, section);
  const excused = new Map(valid('exceptions') ? (manifest.exceptions ?? []).map((e) => [e.rule, e.reason]) : []);
  return [
    result('manifest', []),
    result('manifest schema', schemaProblems),
    ...RULES.map(({ rule, needs, warns, problems }) => {
      if (excused.has(rule) && EXCUSABLE.includes(rule)) return { rule, status: 'excused', reason: excused.get(rule), problems: [] };
      return !needs || valid(needs) ? result(rule, problems(manifest?.[needs], dir, { home, release, git, manifest }), warns) : skip(rule);
    }),
  ];
}

/**
 * The conformance rules. A rule that `needs` a section of the manifest reads it, and skips while that section is invalid;
 * the others read only the project. A rule that `warns` never fails.
 */
const RULES = [
  { rule: 'run contract', needs: 'run', problems: (contract, dir) => runContract(contract, dir) },
  {
    rule: 'skills lock',
    needs: 'pack',
    problems: (pack, dir, { release, git }) => {
      const pins = pinsFor(pack, release);
      return [...withLock(dir, (skills) => lockProblems(skills, pins)), ...clashProblems(git, pins, dir)];
    },
  },
  {
    rule: 'installed skills',
    needs: 'agents',
    problems: (agents, dir) => withLock(dir, (skills) => hashProblems(skills, dir, installedIn(agents)), []),
  },
  {
    rule: 'skills mirror',
    needs: 'agents',
    problems: (agents, dir) => {
      if (!agents.includes('claude-code')) return [];
      // With Claude Code alone, the pins install into .claude/skills itself; .agents/skills holds the project's own.
      const locked = needsMirror(agents) ? withLock(dir, (skills) => Object.keys(skills), []) : [];
      return mirrorProblems([...locked, ...sharedSkills(dir)], dir, locked);
    },
  },
  {
    rule: 'pack roles',
    needs: 'pack',
    problems: (pack, _, { release }) => [...roleProblems(release.packs[pack]), ...questionProblems(release.packs[pack])],
  },
  { rule: 'pack setup', needs: 'pack', problems: (pack, dir, { release }) => setupProblems(release.packs[pack], dir) },
  { rule: 'CI workflow', needs: 'factory', problems: (version, dir, { release }) => workflowProblems(version, dir, release) },
  { rule: 'agent files', needs: 'agents', problems: (agents, dir, { release, manifest }) => agentFileProblems(agents, dir, release, manifest.factory) },
  { rule: EXCEPTIONS, needs: 'exceptions', problems: (exceptions = [], dir, { git }) => acceptedExceptions(exceptions, dir, git) },
  {
    rule: 'shadowing',
    warns: true,
    problems: (_, dir, { home }) => withLock(dir, (skills) => shadowingProblems(Object.keys(skills), home), []),
  },
];

/** `check(skills)` on the project's lock, or the lock's own problem (or `orElse`) when it can't be read. */
function withLock(dir, check, orElse) {
  const { skills, problem } = readLock(dir);
  return skills ? check(skills) : (orElse ?? [problem]);
}

/** The rules a project may be excused from: all but the one that guards the list, and those that only warn. */
const EXCUSABLE = RULES.filter(({ rule, warns }) => rule !== EXCEPTIONS && !warns).map(({ rule }) => rule);

/**
 * Problems with the accepted exceptions: each must name a rule that can be excused,
 * and none may be new compared with the default branch, so the list only shrinks.
 * A default branch with no manifest yet, as when adopting the factory, takes the PR's list as the starting one.
 */
function acceptedExceptions(exceptions, dir, git) {
  const unknown = exceptions.flatMap(({ rule }, i) =>
    EXCUSABLE.includes(rule)
      ? []
      : [
          {
            key: `exceptions[${i}].rule`,
            message: `exceptions[${i}].rule is ${rule}, not a rule a project can be excused from`,
            fix: `set exceptions[${i}].rule in ${FILE} to one of ${EXCUSABLE.join(', ')}, or remove the exception`,
          },
        ],
  );
  const base = defaultBranchExceptions(dir, git);
  if (!base) return unknown;
  const added = exceptions.flatMap(({ rule }, i) =>
    base.rules.includes(rule)
      ? []
      : [
          {
            key: `exceptions[${i}]`,
            message: `exceptions[${i}] excuses ${rule}, which ${base.ref} doesn't; the list can only shrink`,
            fix: `remove exceptions[${i}] from ${FILE} and make the project pass ${rule}`,
          },
        ],
  );
  return [...unknown, ...added];
}

/**
 * The rules the default branch's manifest excuses, with the branch's ref,
 * or null when there's nothing to compare with: not a git repo, no remote, or no manifest on the default branch yet.
 * A default branch whose manifest isn't YAML excuses nothing.
 */
function defaultBranchExceptions(dir, git) {
  const ref = ['refs/remotes/origin/HEAD', 'refs/remotes/origin/main', 'refs/remotes/origin/master'].find((r) => {
    try {
      git(['rev-parse', '--verify', '--quiet', r]);
      return true;
    } catch {
      return false;
    }
  });
  if (!ref) return null;
  const { manifest, missing } = readManifest(dir, { at: ref, git });
  if (missing) return null;
  const exceptions = manifest?.exceptions;
  return { ref: ref.replace('refs/remotes/', ''), rules: Array.isArray(exceptions) ? exceptions.map((e) => e?.rule) : [] };
}

/**
 * Problems with the project's copies of the CI workflows: each must be this release's template, byte for byte (ADR 0002).
 * The doctor runs at the release the manifest pins, so the templates it ships are the pinned release's.
 */
function workflowProblems(version, dir, release) {
  const at = `the factory at ${refOf(version)}`;
  return Object.entries(release.workflows).flatMap(([path, { template, text }]) => {
    let copy;
    try {
      copy = readFileSync(join(dir, path), 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      return [{ key: path, message: `${path} is missing`, fix: `add ${path}: copy ${template} from ${at}` }];
    }
    if (copy === text) return [];
    return [
      {
        key: path,
        message: `${path} differs from the workflow template of factory ${version}`,
        fix: `replace ${path} with ${template} from ${at}, and don't edit the copy`,
      },
    ];
  });
}

/**
 * Problems with the files the listed `agents`' adapters copy whole (AGENT_FILES), such as Claude Code's reviewer agent:
 * each must be the release's, byte for byte, like the CI workflows.
 */
function agentFileProblems(agents, dir, release, version) {
  const at = `the factory at ${refOf(String(version))}`;
  return agents
    .flatMap((agent) => Object.entries(AGENT_FILES[agent] ?? {}))
    .flatMap(([path, source]) => {
      let copy;
      try {
        copy = readFileSync(join(dir, path), 'utf8');
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return [{ key: path, message: `${path} is missing`, fix: `run factory upgrade, which writes it, or copy ${source} from ${at}` }];
      }
      if (copy === readFileSync(join(release.root, source), 'utf8')) return [];
      return [
        {
          key: path,
          message: `${path} differs from the factory's ${source}`,
          fix: `replace ${path} with ${source} from ${at}, and don't edit the copy; give a reviewer of the project's own another name`,
        },
      ];
    });
}

/** Problems with the run contract's commands: each must exist and be executable. It runs none of them. */
function runContract(contract, dir) {
  return COMMAND_KEYS.map((key) => [key, key.split('.').reduce((value, name) => value?.[name], contract)])
    .filter(([, command]) => command !== undefined)
    .flatMap(([key, command]) => notRunnable(`run.${key}`, command, dir));
}

/** A problem, as a list of zero or one, when the command at manifest key `key` can't run. */
function notRunnable(key, command, dir) {
  const why = whyNotRunnable(command, dir);
  if (!why) return [];
  const program = programOf(command);
  const remedy =
    why === 'not-executable'
      ? `make ${program} executable (chmod +x ${program})`
      : program.includes('/')
        ? `add ${program} to the project`
        : `install ${program} on PATH`;
  return [
    {
      key,
      message: `${key} runs ${program}, which ${why === 'missing' ? "doesn't exist" : "isn't executable"}`,
      fix: `${remedy}, or point ${key} in ${FILE} at ${about(key)}`,
    },
  ];
}

const skip = (rule) => ({ rule, status: 'skip', problems: [] });
const result = (rule, problems, warns) => ({ rule, status: problems.length ? (warns ? 'warn' : 'fail') : 'pass', problems });
