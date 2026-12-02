// What a factory release ships, read from its folder once: its tag, the upstream skills it pins, its owned
// skills, its pack templates, its CI workflow templates and its upgrade notes. Every module that needs one of these takes a
// release, so a test can hand it a release folder of its own.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { packNames, packTemplate } from './packs.js';

/** The CI workflows a project copies from the release, and never edits (ADR 0002): its path → the template's. */
export const WORKFLOWS = {
  '.github/workflows/factory.yml': 'templates/factory.yml',
  '.github/workflows/factory-upgrade.yml': 'templates/factory-upgrade.yml',
};

/**
 * The release in folder `root`: `{ root, ref, packs, pins, skills, workflows, notes }`.
 * `ref` is its tag, such as v0.1.0, from package.json (`atCommit` makes it a commit instead); `packs` its pack templates by name, as `packTemplate`
 * reads them; `pins` the upstream skills it pins, `{ name, part, source, commit, skill? }` each, from
 * pins.yaml and each pack; `skills` the names of the owned skills under skills/; `workflows` the CI workflows
 * a project copies, by their path in the project, `{ template, text }` each; `notes` UPGRADING.md's text, or '' without one.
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
    workflows: Object.fromEntries(
      Object.entries(WORKFLOWS).map(([path, template]) => [path, { template, text: readFileSync(join(root, template), 'utf8') }]),
    ),
    notes: existsSync(join(root, 'UPGRADING.md')) ? readFileSync(join(root, 'UPGRADING.md'), 'utf8') : '',
  };
}

/** A full commit sha of this repo, which a project may pin instead of a release version, to try a fix before its release. */
export const COMMIT = /^[0-9a-f]{40}$/;

/** The git ref of `factory`, the manifest's pin: the release's tag, v<version>, or the commit itself. */
export const refOf = (factory) => (COMMIT.test(factory) ? factory : `v${factory}`);

/** What the manifest's `factory:` pins for `release`: its version, or the commit it runs from. */
export const pinOf = (release) => (COMMIT.test(release.ref) ? release.ref : release.ref.slice(1));

/** `release` run from commit `sha` instead of its tag: the same files, locked and pinned at that commit. */
export const atCommit = (release, sha) => ({ ...release, ref: sha });

let shipped;
/** The release this code ships in, loaded on first use. */
export const thisRelease = () => (shipped ??= loadRelease(fileURLToPath(new URL('../', import.meta.url))));
