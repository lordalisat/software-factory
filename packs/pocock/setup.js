#!/usr/bin/env node
// The Pocock pack's setup step, run from the project's root: writes the issue tracker docs
// (with their wayfinding operations) and the triage label docs under docs/agents/.
// It also points AGENTS.md at them, under ## Agent skills, where the pack's skills look.
// setup.js [--tracker markdown|github]; markdown by default. A doc the project already has is kept.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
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

const AGENTS = 'AGENTS.md';
const agents = existsSync(AGENTS) ? readFileSync(AGENTS, 'utf8') : '';
if (!/^## Agent skills$/m.test(agents)) {
  const pointers = '## Agent skills\n\n- **Issue tracker**: see `docs/agents/issue-tracker.md`.\n- **Triage labels**: see `docs/agents/triage-labels.md`.\n';
  appendFileSync(AGENTS, `${agents && !agents.endsWith('\n\n') ? (agents.endsWith('\n') ? '\n' : '\n\n') : ''}${pointers}`);
  console.log(`pointed ${AGENTS} at them`);
}
