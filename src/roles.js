// `factory roles`: the skill filling each of the factory's roles, from the pinned release's template of the
// manifest's pack. build reads the roles here, so they never come from a pack's own paths (ADR 0005).
import { fail } from './fail.js';
import { MANIFEST, readManifest, sectionValid, validate } from './manifest.js';
import { thisRelease } from './release.js';

/** Print a `<role>: <skill>` line per role for the project at `cwd`; exits 1 when its manifest names no pack this release has. */
export function roles(args, { cwd, out, err }) {
  const { manifest } = readManifest(cwd);
  if (!manifest || !sectionValid(validate(manifest), 'pack')) {
    return fail(err, `${MANIFEST} names no pack this release has; run factory doctor for the fix`);
  }
  for (const [role, skill] of Object.entries(thisRelease().packs[manifest.pack].roles)) out(`${role}: ${skill}\n`);
  return 0;
}
