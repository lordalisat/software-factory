#!/usr/bin/env node
// The Pocock pack's setup step, run from the project's root: writes the issue tracker docs
// (with their wayfinding operations), the triage label docs and the domain docs under docs/agents/.
// It also points AGENTS.md at them, under ## Agent skills, where the pack's skills look.
// setup.js [--tracker markdown|github] [--domain single|multi]; markdown and single by default.
// A doc the project already has is kept, and so is a pointer AGENTS.md already has.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const CHOICES = { tracker: ['markdown', 'github'], domain: ['single', 'multi'] };
const { values } = parseArgs({ options: { tracker: { type: 'string', default: 'markdown' }, domain: { type: 'string', default: 'single' } } });
for (const [flag, choices] of Object.entries(CHOICES)) {
  if (choices.includes(values[flag])) continue;
  console.error(`--${flag} is ${values[flag]}, not one of ${choices.join(', ')}`);
  process.exit(2);
}

const docs = {
  'docs/agents/issue-tracker.md': [`issue-tracker-${values.tracker}.md`, 'Issue tracker'],
  'docs/agents/triage-labels.md': ['triage-labels.md', 'Triage labels'],
  'docs/agents/domain.md': [`domain-${values.domain}.md`, 'Domain docs'],
};
mkdirSync('docs/agents', { recursive: true });
for (const [doc, [template]] of Object.entries(docs)) {
  if (existsSync(doc)) continue;
  copyFileSync(new URL(`setup/${template}`, import.meta.url), doc);
  console.log(`wrote ${doc}`);
}

// Each pointer AGENTS.md lacks goes at the end of its ## Agent skills section, which is added when missing.
const AGENTS = 'AGENTS.md';
let agents = existsSync(AGENTS) ? readFileSync(AGENTS, 'utf8') : '';
const missing = Object.entries(docs).filter(([doc]) => !agents.includes(`\`${doc}\``));
if (missing.length) {
  const pointers = missing.map(([doc, [, label]]) => `- **${label}**: see \`${doc}\`.\n`).join('');
  const heading = /^## Agent skills$/m.exec(agents);
  if (!heading) {
    const gap = agents && !agents.endsWith('\n\n') ? (agents.endsWith('\n') ? '\n' : '\n\n') : '';
    agents += `${gap}## Agent skills\n\n${pointers}`;
  } else {
    const after = heading.index + heading[0].length;
    const next = /^## /m.exec(agents.slice(after));
    const end = next ? after + next.index : agents.length;
    agents = `${agents.slice(0, end).replace(/\n*$/, '\n\n')}${pointers}${next ? `\n${agents.slice(end)}` : ''}`;
  }
  writeFileSync(AGENTS, agents);
  console.log(`pointed ${AGENTS} at ${missing.map(([doc]) => doc).join(', ')}`);
}
