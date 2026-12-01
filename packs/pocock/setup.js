#!/usr/bin/env node
// The Pocock pack's setup step, run from the project's root: writes the issue tracker docs
// (with their wayfinding operations) and the triage label docs under docs/agents/.
// setup.js [--tracker markdown|github]; markdown by default. A doc the project already has is kept.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';

const TRACKERS = ['markdown', 'github'];
const { values } = parseArgs({ options: { tracker: { type: 'string', default: 'markdown' } } });
if (!TRACKERS.includes(values.tracker)) {
  console.error(`--tracker is ${values.tracker}, not one of ${TRACKERS.join(', ')}`);
  process.exit(2);
}

const docs = {
  'docs/agents/issue-tracker.md': `issue-tracker-${values.tracker}.md`,
  'docs/agents/triage-labels.md': 'triage-labels.md',
};
mkdirSync('docs/agents', { recursive: true });
for (const [doc, template] of Object.entries(docs)) {
  if (existsSync(doc)) continue;
  copyFileSync(new URL(`setup/${template}`, import.meta.url), doc);
  console.log(`wrote ${doc}`);
}
