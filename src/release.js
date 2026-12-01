// What a factory release ships, read from its folder once: its tag, the upstream skills it pins, its owned
// skills, its pack templates and its CI workflow template. Every module that needs one of these takes a
// release, so a test can hand it a release folder of its own.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { packNames, packTemplate } from './packs.js';

export const WORKFLOW_TEMPLATE = 'templates/factory.yml';

/**
 * The release in folder `root`: `{ root, ref, packs, pins, skills, workflowTemplate }`.
 * `ref` is its tag, such as v0.1.0, from package.json; `packs` its pack templates by name, as `packTemplate`
 * reads them; `pins` the upstream skills it pins, `{ name, part, source, commit, skill? }` each, from
 * pins.yaml and each pack; `skills` the names of the owned skills under skills/; `workflowTemplate` the
 * CI workflow template's text.
 */
export function loadRelease(root) {
  const packsRoot = join(root, 'packs');
  const packs = Object.fromEntries(packNames(packsRoot).map((name) => [name, packTemplate(name, packsRoot)]));
  const skills = join(root, 'skills');
  return {
    root,
    ref: `v${JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version}`,
    packs,
    pins: [...parse(readFileSync(join(root, 'pins.yaml'), 'utf8')), ...Object.values(packs).flatMap((pack) => pack.pins)],
    skills: existsSync(skills) ? readdirSync(skills).filter((name) => existsSync(join(skills, name, 'SKILL.md'))).sort() : [],
    workflowTemplate: readFileSync(join(root, WORKFLOW_TEMPLATE), 'utf8'),
  };
}

let shipped;
/** The release this code ships in, loaded on first use. */
export const thisRelease = () => (shipped ??= loadRelease(fileURLToPath(new URL('../', import.meta.url))));
