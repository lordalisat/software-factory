import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { programOf, whyNotRunnable } from './commands.js';
import { COMMAND_ROLES, MANIFEST as FILE, about, validate } from './manifest.js';

/**
 * Verify the project in `dir` against its pinned release: one result per conformance rule,
 * each `{ rule, status: 'pass' | 'fail' | 'skip', problems }`.
 */
export function doctor(dir) {
  const { manifest, problems } = read(join(dir, FILE));
  if (problems.length) return [result('manifest', problems), skip('manifest schema'), ...RULES.map(({ rule }) => skip(rule))];

  const schemaProblems = validate(manifest);
  const sectionValid = (section) =>
    !schemaProblems.some(({ key }) => key === FILE || key === section || key.startsWith(`${section}.`));
  return [
    result('manifest', []),
    result('manifest schema', schemaProblems),
    ...RULES.map(({ rule, needs, problems }) =>
      sectionValid(needs) ? result(rule, problems(manifest[needs], dir)) : skip(rule),
    ),
  ];
}

/** The rules that read one section of the manifest, and skip while that section is invalid. */
const RULES = [
  { rule: 'run contract', needs: 'run', problems: (contract, dir) => runContract(contract, dir) },
];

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
const result = (rule, problems) => ({ rule, status: problems.length ? 'fail' : 'pass', problems });
