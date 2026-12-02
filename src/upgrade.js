// `factory upgrade`: move a project to the release this code ships in (spec decision 17). It moves the manifest's
// release, the lock entries and the CI workflow copies together, rewrites each listed agent's adapter, and ends
// with the doctor. It writes the upgrade PR's body to .factory/upgrade-pr.md, with the notes of each release it
// crosses, for the scheduled upgrade workflow to open the PR with.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { doctorCommand } from './doctor.js';
import { fail } from './fail.js';
import { gitIn } from './git.js';
import { ignoredPins, install, ownAgentFiles, skillsCli, spawnRun, writeIn } from './init.js';
import { MANIFEST, readManifest, VERSION } from './manifest.js';
import { setupStep } from './packs.js';
import { atCommit, COMMIT, pinOf, thisRelease } from './release.js';
import { pinsFor, readLock } from './skills.js';

export const USAGE = 'usage: factory upgrade [--ref <commit sha>]';
export const PR_BODY = '.factory/upgrade-pr.md';

/**
 * `factory upgrade` in the project at `cwd`, to `release` (release.js). `run(program, args, { cwd })` runs the
 * skills CLI and returns `{ status }`; `git(args)` is git in `cwd`, for the doctor at the end. It exits with the
 * doctor's code, and writes the PR body either way once the project has moved. With `--ref <sha>` it moves the
 * project to that commit of the factory instead, the one it runs from. A project pinned to a commit may move to
 * any release; between releases it only moves forward.
 */
export function upgrade(args, { cwd, env, out, err, git = gitIn(cwd), run = spawnRun, release = thisRelease() }) {
  if (args.length && (args.length !== 2 || args[0] !== '--ref')) return fail(err, USAGE, 2);
  if (args.length && !COMMIT.test(args[1])) return fail(err, `--ref takes a full commit sha of the factory, not ${args[1]}`, 2);
  if (args.length) release = atCommit(release, args[1]);
  const to = pinOf(release);
  const { manifest, problem } = readManifest(cwd);
  if (problem) return fail(err, `${problem.message}; set the project up with factory init first`);
  const from = String(manifest?.factory ?? '');
  if (!(VERSION.test(from) || COMMIT.test(from)) || !release.packs[manifest.pack] || !Array.isArray(manifest.agents)) {
    return fail(err, `${MANIFEST} doesn't pin a release, a pack and agents; run factory doctor to see why`);
  }
  if (VERSION.test(from) && VERSION.test(to) && compare(from, to) > 0) return fail(err, `${MANIFEST} pins factory ${from}, which is newer than ${to}; run factory upgrade from a newer release`);
  const { pack, agents } = manifest;
  const own = ownAgentFiles(cwd, agents, release);
  if (own) return fail(err, `upgrade stopped, having written nothing: ${own}, then run factory upgrade again`);

  // The old release's pins are the names its .gitignore block lists. A release before the block allowed no other
  // lock entries, so then they are all of them. A project's own entry was never a pin, so it stays.
  const kept = pinsFor(pack, release).map((pin) => pin.name);
  const locked = Object.keys(readLock(cwd).skills ?? {});
  const dropped = (ignoredPins(cwd) ?? locked).filter((name) => locked.includes(name) && !kept.includes(name));
  const removed = dropped.length ? skillsCli(['remove', ...dropped], { cwd, agents, run, err }) : undefined;
  if (removed) return removed;
  const installed = install(cwd, { pack, agents, release, run, out, err });
  if (installed) return installed;

  const text = readFileSync(join(cwd, MANIFEST), 'utf8');
  writeIn(cwd, MANIFEST, text.replace(/^factory:([ \t]*)(["']?)[^\s#"']+\2/m, (_, space, quote) => {
    // A sha is quoted: YAML would read one like 1234567e89… as a number. A version needs no quotes.
    const q = COMMIT.test(to) ? quote || '"' : '';
    return `factory:${space}${q}${to}${q}`;
  }));
  try {
    setupStep(release.packs[pack], cwd);
  } catch (error) {
    return fail(err, `the ${pack} pack's setup step failed: ${`${error.stderr ?? ''}`.trim() || error.message}`);
  }

  let report = '';
  const tee = (s) => {
    report += s;
    out(s);
  };
  const status = doctorCommand([], { cwd, env, git, release, out: tee });
  writeIn(cwd, PR_BODY, prBody(from, to, release.notes, status ? report : ''));
  return status;
}

/**
 * The upgrade PR's body: the move, the notes of each release after `from` up to `to`, and the doctor's failures.
 * From a commit, it has the notes of `to` alone; to a commit, none.
 */
function prBody(from, to, notes, failures) {
  const crossed = (version) =>
    VERSION.test(to) && (COMMIT.test(from) ? compare(version, to) === 0 : compare(version, from) > 0 && compare(version, to) <= 0);
  const sections = notes
    .split(/^(?=## )/m)
    .filter((section) => {
      const version = section.match(/^## v(\d+\.\d+\.\d+)\s*$/m)?.[1];
      return version && crossed(version);
    })
    .map((section) => section.trimEnd());
  const major = VERSION.test(from) && VERSION.test(to) && Number(to.split('.')[0]) > Number(from.split('.')[0]);
  return [
    `Moves this project from factory ${from} to ${to}: \`${MANIFEST}\`, \`skills-lock.json\` and the CI workflow copies together, written by \`factory upgrade\`.`,
    major ? `**${to} is a major version.** Make the changes its notes below ask for on this branch before merging.` : '',
    sections.length ? `# What this project must change\n\n${sections.join('\n\n')}` : 'The releases this crosses ask nothing of the project.',
    failures ? `# The doctor fails at ${to}\n\nFix these on this branch:\n\n\`\`\`\n${failures.trimEnd()}\n\`\`\`` : '',
  ]
    .filter(Boolean)
    .join('\n\n')
    .concat('\n');
}

/**
 * -1, 0 or 1 as version `a` is older than, the same as, or newer than `b`. A release candidate (1.2.3-rc.1) comes
 * after the release before it and before its own release.
 */
function compare(a, b) {
  const parts = (v) => {
    const [core, rc] = v.split('-rc.');
    return [...core.split('.').map(Number), rc === undefined ? Infinity : Number(rc)];
  };
  const [x, y] = [a, b].map(parts);
  const i = x.findIndex((n, j) => n !== y[j]);
  return i < 0 ? 0 : Math.sign(x[i] - y[i]);
}
