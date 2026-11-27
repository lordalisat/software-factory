#!/usr/bin/env node
// File one retro finding as a needs-triage issue on the factory's repo: finding.js <finding.md>
// The file is `# <title>` followed by the **Part**, **Project**, **What happened**, **Evidence**
// and **Proposed change** fields (CONTRIBUTING.md). Opens the issue with gh, or, where gh can't,
// prints it ready to paste. Exits 1, opening nothing, when the finding is incomplete.
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const REPO = 'lordalisat/software-factory';
const LABEL = 'needs-triage';
const FIELDS = ['Part', 'Project', 'What happened', 'Evidence', 'Proposed change'];
const PARTS = ['pack', 'factory', 'backbone'];

const path = process.argv[2];
if (!path) {
  console.error('usage: finding.js <finding.md>');
  process.exit(2);
}

const text = readFileSync(path, 'utf8').trim();
const title = text.match(/^# (.+)$/m)?.[1].trim();
const body = `${text.replace(/^# .+\n*/m, '').trim()}\n`;

// A field's value runs from its `**Name**:` to the next field.
const value = (field) => body.match(new RegExp(`^\\*\\*${field}\\*\\*:([\\s\\S]*?)(?=^\\*\\*[A-Z][^*\\n]*\\*\\*:|$(?![\\s\\S]))`, 'm'))?.[1].trim();

const problems = [];
if (!title) problems.push('the finding has no `# <title>` line');
for (const field of FIELDS) if (!value(field)) problems.push(`the finding has no **${field}**`);
const part = value('Part')?.split(/\W/)[0].toLowerCase();
if (part && !PARTS.includes(part)) {
  problems.push(
    `**Part** is "${part}": only a finding for the pack, factory or backbone is an issue here; one only this project needs goes into its standards, checks or scripts`,
  );
}
if (problems.length) {
  for (const problem of problems) console.error(problem);
  process.exit(1);
}

const gh = spawnSync('gh', ['issue', 'create', '--repo', REPO, '--label', LABEL, '--title', title, '--body-file', '-'], {
  input: body,
  encoding: 'utf8',
});
if (gh.status === 0) {
  process.stdout.write(gh.stdout);
  process.exit(0);
}

const why = gh.error ? 'gh is not available' : gh.stderr.trim() || `gh exited ${gh.status}`;
console.log(`Couldn't open the issue (${why}). Here it is, ready to paste:

Open: https://github.com/${REPO}/issues/new
Label: ${LABEL}
Title: ${title}

${body}`);
