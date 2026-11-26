// The manifest's schema, and validation against it.
// Each key says what it holds, so a failure can tell the reader how to fix it.

export const MANIFEST = 'factory.yaml';

const string = (about) => ({ type: 'string', about });
const object = (about, keys) => ({ type: 'object', about, keys });
const list = (about, items) => ({ type: 'list', about, items });
const optional = (schema) => ({ ...schema, optional: true });
const nonEmpty = (schema) => ({ ...schema, nonEmpty: true });
const oneOf = (about, values) => ({ type: 'string', about, values });
const shaped = (schema, is, test) => ({ ...schema, shape: { is, test } });

const AGENTS = ['claude-code', 'codex', 'opencode', 'pi'];

const schema = object('the manifest', {
  factory: shaped(string('the factory version this project pins, such as 0.1.0'), 'a version like 1.2.3', (v) =>
    /^\d+\.\d+\.\d+$/.test(v),
  ),
  pack: object('the pack and its binding', {
    name: string('the pack this project plans and builds with, such as pocock or openspec'),
    specs: string("the path of a branch's spec, with <feature> standing for the feature"),
    active: string('a command printing the path of each active spec, one per line'),
    criteria: string("a command printing a spec's acceptance-criterion IDs, given the spec's path"),
    work: object('where work items are and how work closes', {
      items: string("the path pattern of a spec's work items, with <feature> standing for the feature"),
      done: string('how a work item closes, such as "Status: resolved"'),
    }),
    entry: nonEmpty(list('the commands that plan and build, such as [/to-spec, /implement]', string('a command'))),
  }),
  run: object('the run contract: one command per role', {
    check: string('the command that runs everything a PR must pass, as CI runs it'),
    serve: string('the command that serves the app on a throwaway database'),
    'serve-stop': string('the command that stops what serve started'),
    seed: optional(string('the command that seeds data in every state a screen can show')),
    'test-one': string('the command that runs a single test file or name'),
    covered: string('the command printing the acceptance-criterion IDs that have a test naming them'),
    ui: list(
      'the widths in pixels the UI is reviewed at, such as [390, 1280], or [] when there is no UI',
      shaped({ type: 'number', about: 'a width in pixels' }, 'a positive whole number', (n) => Number.isInteger(n) && n > 0),
    ),
  }),
  agents: nonEmpty(list('the supported agents this project uses, such as [claude-code, codex]', oneOf('a supported agent', AGENTS)),
  ),
});

/** The run contract's roles that hold a command, such as check and serve (not ui). */
export const COMMAND_ROLES = Object.entries(schema.keys.run.keys)
  .filter(([, node]) => node.type === 'string')
  .map(([role]) => role);

/** What the manifest key `key` (like `run.seed`) holds, as the schema describes it. */
export function about(key) {
  return key.split('.').reduce((node, name) => node.keys[name], schema).about;
}

/** Problems with `manifest` against the schema: `{ key, message, fix }` each. */
export function validate(manifest) {
  if (typeOf(manifest) !== 'object') {
    return [
      {
        key: MANIFEST,
        message: `${MANIFEST} is ${NAMES[typeOf(manifest)]}, not a mapping`,
        fix: `write ${MANIFEST} as a mapping with the keys ${Object.keys(schema.keys).join(', ')}`,
      },
    ];
  }
  return problemsIn(manifest, schema, '');
}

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
  if (node.nonEmpty && !value.length) return problem('is empty', `add at least one item to ${key} in ${MANIFEST}`);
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
