import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { programOf, run, whyNotRunnable } from './commands.js';
import { MANIFEST as FILE, about, validate } from './manifest.js';

/**
 * Check the project in `dir` against the factory: one result per conformance rule,
 * each `{ rule, status: 'pass' | 'fail' | 'skip', problems }`.
 */
export function doctor(dir) {
  const { manifest, problems } = read(join(dir, FILE));
  if (problems.length) {
    return [
      result('manifest', problems),
      skip('manifest schema'),
      skip('run contract'),
      skip('acceptance criteria'),
    ];
  }
  const invalid = validate(manifest);
  return [
    result('manifest', []),
    result('manifest schema', invalid),
    ...(invalid.length ? [skip('run contract'), skip('acceptance criteria')] : [
      result('run contract', runContract(manifest.run, dir)),
      result('acceptance criteria', acceptanceCriteria(manifest.pack, dir)),
    ]),
  ];
}

const COMMANDS = ['check', 'serve', 'serve-stop', 'seed', 'test-one', 'covered'];

/** Problems with the run contract's commands: each must exist and be executable. It runs none of them. */
function runContract(contract, dir) {
  return COMMANDS.filter((role) => contract[role] !== undefined).flatMap((role) => {
    const why = whyNotRunnable(contract[role], dir);
    if (!why) return [];
    const key = `run.${role}`;
    const program = programOf(contract[role]);
    return [
      {
        key,
        message: `${key} runs ${program}, which ${why}`,
        fix: `${remedy(why, program)}, or point ${key} in ${FILE} at ${about(key)}`,
      },
    ];
  });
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

/** Problems with the active specs' acceptance criteria: `pack.criteria` must print some for each. */
function acceptanceCriteria(pack, dir) {
  const active = run(pack.active, dir);
  if (!active.ok) {
    return [
      {
        key: 'pack.active',
        message: `pack.active failed: ${active.output}`,
        fix: `make pack.active succeed: ${about('pack.active')}`,
      },
    ];
  }
  return active.lines.flatMap((spec) => {
    const criteria = run(pack.criteria, dir, spec);
    if (!criteria.ok) {
      return [
        {
          key: 'pack.criteria',
          message: `pack.criteria failed for ${spec}: ${criteria.output}`,
          fix: `make pack.criteria succeed for ${spec}: ${about('pack.criteria')}`,
        },
      ];
    }
    if (criteria.lines.length) return [];
    return [
      {
        key: 'pack.criteria',
        message: `${spec} has no acceptance criteria`,
        fix: `add acceptance criteria to ${spec}, or make sure pack.criteria prints its IDs when given its path`,
      },
    ];
  });
}

function remedy(why, program) {
  if (why === "isn't executable") return `make ${program} executable (chmod +x ${program})`;
  return program.includes('/') ? `add ${program} to the project` : `install ${program} on PATH`;
}

const skip = (rule) => ({ rule, status: 'skip', problems: [] });
const result = (rule, problems) => ({ rule, status: problems.length ? 'fail' : 'pass', problems });
