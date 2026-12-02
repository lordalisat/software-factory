#!/usr/bin/env node
// The Pocock pack's setup check, run from the project's root: the issue tracker docs, with their
// wayfinding operations, the triage label docs and the domain docs are in place. Prints each problem, then its fix.
import { existsSync, readFileSync } from 'node:fs';

const TRACKER = 'docs/agents/issue-tracker.md';
const SETUP = "run the Pocock pack's setup step, which factory init runs, or write it by hand";

const problems = [];
for (const doc of [TRACKER, 'docs/agents/triage-labels.md', 'docs/agents/domain.md']) {
  if (!existsSync(doc)) problems.push([`${doc} is missing`, SETUP]);
}
if (existsSync(TRACKER) && !/^## Wayfinding operations$/m.test(readFileSync(TRACKER, 'utf8'))) {
  problems.push([
    `${TRACKER} has no ## Wayfinding operations section`,
    "add one saying how wayfinder keeps its map and tickets in your tracker; the Pocock pack's setup step writes it for markdown and GitHub",
  ]);
}
for (const [message, fix] of problems) console.log(`${message}\nfix: ${fix}`);
process.exitCode = problems.length ? 1 : 0;
