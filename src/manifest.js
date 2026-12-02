// The manifest's schema, and validation against it.
// Each key says what it holds, so a failure can tell the reader how to fix it.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { COMMIT, thisRelease } from './release.js';
import { AGENT_NAMES as AGENTS } from './headless.js';

export const MANIFEST = 'factory.yaml';

const string = (about) => ({ type: 'string', about });
const command = (about) => ({ ...string(about), command: true });
const object = (about, keys) => ({ type: 'object', about, keys });
const list = (about, items) => ({ type: 'list', about, items });
const optional = (schema) => ({ ...schema, optional: true });
const nonEmpty = (schema) => ({ ...schema, nonEmpty: true });
const oneOf = (about, values) => ({ type: 'string', about, values });
const shaped = (schema, is, test) => ({ ...schema, shape: { is, test } });

/** A release's version: 1.2.3, or a release candidate such as 1.2.3-rc.1, which the agent trial pins before a release. */
export const VERSION = /^\d+\.\d+\.\d+(-rc\.\d+)?$/;

/** The manifest's schema, for a release whose packs are `packs`. */
const schemaFor = (packs) => object('the manifest', {
  factory: shaped(
    string('the release this project pins, such as 0.1.0, or a commit of the factory to try before its release'),
    'a version like 1.2.3 or a full commit sha',
    (v) => VERSION.test(v) || COMMIT.test(v),
  ),
  pack: oneOf('the pack this project writes its specs with', packs),
  run: object('the run contract: one command per role', {
    check: command('the command that runs everything a PR must pass, as CI runs it'),
    serve: optional(command('the command that serves the app or service on a throwaway database, stoppable by serve-stop from the same checkout: it tags what it starts with the checkout, or keeps its PIDs or state under it')),
    'serve-stop': optional(command('the command that stops what serve started from the checkout it runs in, and nothing else, exiting 0 when nothing is serving')),
    seed: optional(command('the command that seeds data in every state a screen can show')),
    'test-one': command('the command that runs a single test file or name'),
    ui: list(
      'the widths in pixels the UI is reviewed at, such as [390, 1280], or [] when there is no UI',
      shaped({ type: 'number', about: 'a width in pixels' }, 'a positive whole number', (n) => Number.isInteger(n) && n > 0),
    ),
    coverage: optional(
      object('the tests with coverage, and the report they write', {
        command: command('the command that runs the tests with coverage'),
        report: string(
          'the path of the lcov or Cobertura report the coverage command writes, such as coverage/lcov.info',
        ),
      }),
    ),
  }),
  agents: nonEmpty(list('the supported agents this project uses, such as [claude-code, codex]', oneOf('a supported agent', AGENTS)),
  ),
  skills: optional(
    list(
      "the project's own skills in skills-lock.json, by name, such as [ui-sdk]: ones the release doesn't pin",
      nonEmpty(string('the name of a skill in skills-lock.json')),
    ),
  ),
  exceptions: optional(
    list(
      'the conformance rules this project is excused from, each with a reason; the list can only shrink',
      object('an accepted exception', {
        rule: string('the conformance rule this project is excused from, as the doctor names it'),
        reason: nonEmpty(string('why this project is excused from the rule')),
      }),
    ),
  ),
});

/** The schema's shape, for what doesn't depend on a release's packs. */
const schema = schemaFor([]);

/** The run contract's keys that hold a command, under `run`, such as check, serve and coverage.command (not ui). */
export const COMMAND_KEYS = (function commandKeys(node, key) {
  if (node.command) return [key];
  return node.type === 'object' ? Object.entries(node.keys).flatMap(([name, child]) => commandKeys(child, key ? `${key}.${name}` : name)) : [];
})(schema.keys.run, '');

/** What the manifest key `key` (like `run.seed`) holds, as the schema describes it. */
export function about(key) {
  return key.split('.').reduce((node, name) => node.keys[name], schema).about;
}

/**
 * The manifest of the project at `dir`, parsed but not validated: `{ manifest }`,
 * or `{ problem }` when it isn't YAML, or `{ problem, missing: true }` when it's missing.
 * With `at`, it reads the manifest committed at that git ref instead, through `git(args)`, which returns git's stdout.
 */
export function readManifest(dir, { at, git } = {}) {
  let text;
  try {
    text = at ? git(['show', `${at}:./${MANIFEST}`]) : readFileSync(join(dir, MANIFEST), 'utf8');
  } catch (error) {
    if (!at && error.code !== 'ENOENT') throw error;
    const where = at ? ` at ${at}` : '';
    return { problem: { key: MANIFEST, message: `${MANIFEST} is missing${where}`, fix: `add ${MANIFEST} at the project's root` }, missing: true };
  }
  try {
    return { manifest: parse(text) };
  } catch (error) {
    return { problem: { key: MANIFEST, message: `${MANIFEST} is not valid YAML: ${error.message}`, fix: `fix the YAML syntax in ${MANIFEST}` } };
  }
}

/** Problems with `manifest` against the schema, for `release` (release.js): `{ key, message, fix }` each. */
export function validate(manifest, release = thisRelease()) {
  if (typeOf(manifest) !== 'object') {
    return [
      {
        key: MANIFEST,
        message: `${MANIFEST} is ${NAMES[typeOf(manifest)]}, not a mapping`,
        fix: `write ${MANIFEST} as a mapping with the keys ${Object.keys(schema.keys).join(', ')}`,
      },
    ];
  }
  return [...problemsIn(manifest, schemaFor(Object.keys(release.packs)), ''), ...serveProblems(manifest.run)];
}

/**
 * Problems with `run`'s serve and serve-stop, which are optional alone: a project whose `ui` names widths needs
 * both, to serve the UI for review, and one that names `serve` needs `serve-stop`, to stop what it started.
 */
function serveProblems(run) {
  if (typeOf(run) !== 'object') return [];
  const missing = (name, why, fix) =>
    run[name] === undefined
      ? [{ key: `run.${name}`, message: `run.${name} is missing, and ${why}`, fix: `add run.${name} to ${MANIFEST}, or ${fix}: ${about(`run.${name}`)}` }]
      : [];
  if (Array.isArray(run.ui) && run.ui.length) {
    const why = 'run.ui names widths to review the UI at';
    const fix = 'set run.ui to [] when the project has no UI';
    return [...missing('serve', why, fix), ...missing('serve-stop', why, fix)];
  }
  if (run.serve !== undefined) return missing('serve-stop', 'run.serve names a command that serves the app', 'remove run.serve');
  return [];
}

/** Whether `section`, a top-level key such as `run`, has none of `problems`, as `validate` returned them. */
export const sectionValid = (problems, section) =>
  !problems.some(({ key }) => key === MANIFEST || key === section || key.startsWith(`${section}.`) || key.startsWith(`${section}[`));

function problemsIn(value, node, key) {
  const problem = (message, fix) => [{ key, message: `${key} ${message}`, fix: `${fix}: ${node.about}` }];

  if (value === undefined) return node.optional ? [] : problem('is missing', `add ${key} to ${MANIFEST}`);
  if (typeOf(value) !== node.type) {
    const quote = node.type === 'string' && typeOf(value) === 'number' ? ", in quotes so YAML doesn't read it as a number" : '';
    return problem(
      `is ${NAMES[typeOf(value)]}, not ${NAMES[node.type]}`,
      `set ${key} to ${NAMES[node.type]} in ${MANIFEST}${quote}`,
    );
  }
  if (node.values && !node.values.includes(value)) {
    const values = node.values.join(', ');
    return problem(`is ${value}, not one of ${values}`, `set ${key} to one of ${values} in ${MANIFEST}`);
  }
  if (node.shape && !node.shape.test(value)) {
    return problem(`is ${value}, not ${node.shape.is}`, `set ${key} to ${node.shape.is} in ${MANIFEST}`);
  }
  if (node.type === 'object') {
    const keyOf = (name) => (key ? `${key}.${name}` : name);
    const known = Object.keys(node.keys);
    const unknown = Object.keys(value)
      .filter((name) => !known.includes(name))
      .map((name) => ({
        key: keyOf(name),
        message: `${keyOf(name)} is not a manifest key`,
        fix: `remove ${keyOf(name)} from ${MANIFEST}, or rename it to one of ${known.map(keyOf).join(', ')}`,
      }));
    return [...Object.entries(node.keys).flatMap(([name, child]) => problemsIn(value[name], child, keyOf(name))), ...unknown];
  }
  if (node.nonEmpty && !(node.type === 'string' ? value.trim() : value).length) {
    return problem('is empty', node.type === 'list' ? `add at least one item to ${key} in ${MANIFEST}` : `fill in ${key} in ${MANIFEST}`);
  }
  if (node.type === 'list') return value.flatMap((item, i) => problemsIn(item, node.items, `${key}[${i}]`));
  return [];
}

const NAMES = {
  string: 'a string',
  number: 'a number',
  boolean: 'a boolean',
  object: 'a mapping',
  list: 'a list',
  null: 'empty',
};

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'list';
  return typeof value;
}
