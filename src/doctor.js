import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { MANIFEST as FILE, validate } from './manifest.js';

/**
 * Check the project in `dir` against the factory: one result per conformance rule,
 * each `{ rule, status: 'pass' | 'fail' | 'skip', problems }`.
 */
export function doctor(dir) {
  const { manifest, problems } = read(join(dir, FILE));
  if (problems.length) {
    return [
      result('manifest', problems),
      { rule: 'manifest schema', status: 'skip', problems: [] },
    ];
  }
  return [result('manifest', []), result('manifest schema', validate(manifest))];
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

const result = (rule, problems) => ({ rule, status: problems.length ? 'fail' : 'pass', problems });
