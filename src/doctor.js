import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parse } from 'yaml';
import { programOf, whyNotRunnable } from './commands.js';
import { packTemplate, PACKS, roleProblems, setupProblems } from './packs.js';
import { shadowingProblems } from './shadowing.js';
import { hashProblems, lockProblems, mirrorProblems, pinsFor, readLock } from './skills.js';
import { COMMAND_ROLES, MANIFEST as FILE, about, validate } from './manifest.js';

const EXCEPTIONS = 'accepted exceptions';

/**
 * Verify the project in `dir` against its pinned release: one result per conformance rule,
 * each `{ rule, status: 'pass' | 'fail' | 'warn' | 'skip' | 'excused', problems }`.
 * A warning never fails the doctor. `home` is the home folder that holds the personal skills folders,
 * and `packs` is where the release's pack templates live.
 */
export function doctor(dir, { home = homedir(), packs = PACKS } = {}) {
  const { manifest, problems } = read(join(dir, FILE));
  if (problems.length) return [result('manifest', problems), skip('manifest schema'), ...RULES.map(({ rule }) => skip(rule))];

  const schemaProblems = validate(manifest);
  const sectionValid = (section) =>
    !schemaProblems.some(({ key }) => key === FILE || key === section || key.startsWith(`${section}.`));
  const excused = new Map(sectionValid('exceptions') ? (manifest.exceptions ?? []).map((e) => [e.rule, e.reason]) : []);
  return [
    result('manifest', []),
    result('manifest schema', schemaProblems),
    ...RULES.map(({ rule, needs, warns, problems }) => {
      if (excused.has(rule) && EXCUSABLE.includes(rule)) return { rule, status: 'excused', reason: excused.get(rule), problems: [] };
      return sectionValid(needs) ? result(rule, problems(manifest[needs], dir, { home, packs }), warns) : skip(rule);
    }),
  ];
}

/** The rules that read one section of the manifest, and skip while that section is invalid. A rule that `warns` never fails. */
const RULES = [
  { rule: 'run contract', needs: 'run', problems: (contract, dir) => runContract(contract, dir) },
  {
    rule: 'skills lock',
    needs: 'pack',
    problems: (pack, dir, { packs }) => withLock(dir, (skills) => lockProblems(skills, pinsFor(pack, packs))),
  },
  { rule: 'installed skills', needs: 'pack', problems: (_, dir) => withLock(dir, (skills) => hashProblems(skills, dir), []) },
  {
    rule: 'skills mirror',
    needs: 'agents',
    problems: (agents, dir) =>
      agents.includes('claude-code') ? withLock(dir, (skills) => mirrorProblems(Object.keys(skills), dir), []) : [],
  },
  { rule: 'pack roles', needs: 'pack', problems: (pack, _, { packs }) => roleProblems(packTemplate(pack, packs)) },
  { rule: 'pack setup', needs: 'pack', problems: (pack, dir, { packs }) => setupProblems(pack, dir, packs) },
  { rule: 'CI workflow', needs: 'factory', problems: (release, dir) => workflowProblems(release, dir) },
  { rule: EXCEPTIONS, needs: 'exceptions', problems: (exceptions = [], dir) => acceptedExceptions(exceptions, dir) },
  {
    rule: 'shadowing',
    needs: 'pack',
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
 */
function acceptedExceptions(exceptions, dir) {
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
  const base = defaultBranchExceptions(dir);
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
 * or null when there's no default branch to compare with (not a git repo, or no remote).
 */
function defaultBranchExceptions(dir) {
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  const ref = ['refs/remotes/origin/HEAD', 'refs/remotes/origin/main', 'refs/remotes/origin/master'].find((r) => {
    try {
      git('rev-parse', '--verify', '--quiet', r);
      return true;
    } catch {
      return false;
    }
  });
  if (!ref) return null;
  const name = ref.replace('refs/remotes/', '');
  let text;
  try {
    text = git('show', `${ref}:./${FILE}`);
  } catch {
    return { ref: name, rules: [] };
  }
  let exceptions;
  try {
    exceptions = parse(text)?.exceptions;
  } catch {
    exceptions = undefined;
  }
  return { ref: name, rules: Array.isArray(exceptions) ? exceptions.map((e) => e?.rule) : [] };
}

export const WORKFLOW = join('.github', 'workflows', 'factory.yml');
const TEMPLATE = 'templates/factory.yml';

/**
 * Problems with the project's copy of the CI workflow: it must be this release's template, byte for byte (ADR 0002).
 * The doctor runs at the release the manifest pins, so the template it ships is the pinned release's.
 */
function workflowProblems(release, dir) {
  const at = `the factory at v${release}`;
  let copy;
  try {
    copy = readFileSync(join(dir, WORKFLOW), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return [{ key: WORKFLOW, message: `${WORKFLOW} is missing`, fix: `add ${WORKFLOW}: copy ${TEMPLATE} from ${at}` }];
  }
  if (copy === readFileSync(new URL(`../${TEMPLATE}`, import.meta.url), 'utf8')) return [];
  return [
    {
      key: WORKFLOW,
      message: `${WORKFLOW} differs from the workflow template of factory ${release}`,
      fix: `replace ${WORKFLOW} with ${TEMPLATE} from ${at}, and don't edit the copy`,
    },
  ];
}

/** Problems with the run contract's commands: each must exist and be executable. It runs none of them. */
function runContract(contract, dir) {
  return COMMAND_ROLES.filter((role) => contract[role] !== undefined).flatMap((role) =>
    notRunnable(`run.${role}`, contract[role], dir),
  );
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

function read(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { problems: [{ key: FILE, message: `${FILE} is missing`, fix: `add ${FILE} at the project's root` }] };
  }
  try {
    return { manifest: parse(text), problems: [] };
  } catch (error) {
    return {
      problems: [{ key: FILE, message: `${FILE} is not valid YAML: ${error.message}`, fix: `fix the YAML syntax in ${FILE}` }],
    };
  }
}

const skip = (rule) => ({ rule, status: 'skip', problems: [] });
const result = (rule, problems, warns) => ({ rule, status: problems.length ? (warns ? 'warn' : 'fail') : 'pass', problems });
