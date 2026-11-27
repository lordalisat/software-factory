#!/usr/bin/env node
// Writes this release's owned skills into example/skills-lock.json, as `npx skills add` records them.
// Run it after changing an owned skill (skills/ or packs/*/skills/), whose hash the lock holds.
import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from 'yaml';
import { MANIFEST } from '../src/manifest.js';
import { LOCK, pinsFor } from '../src/skills.js';

const file = `example/${LOCK}`;
const { pack } = parse(readFileSync(`example/${MANIFEST}`, 'utf8'));
const lock = JSON.parse(readFileSync(file, 'utf8'));
for (const pin of pinsFor(pack).filter((p) => p.ref)) {
  lock.skills[pin.name] = {
    source: pin.source,
    ref: pin.ref,
    sourceType: 'github',
    skillPath: `${pin.path}/SKILL.md`,
    computedHash: pin.hash,
  };
}
lock.skills = Object.fromEntries(Object.entries(lock.skills).sort(([a], [b]) => (a < b ? -1 : 1)));
writeFileSync(file, `${JSON.stringify(lock, null, 2)}\n`);
