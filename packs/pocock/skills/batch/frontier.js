#!/usr/bin/env node
// A spec's frontier, run from the project's root: frontier.js <spec path or its folder>
// Reads the markdown tickets in the spec's issues/ folder and prints each ticket that is open and unblocked,
// one per line: <path>\t<status>\t<title>. A ticket is open unless its Status: is resolved or wontfix,
// and unblocked when every ticket its Blocked by: line names is resolved.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

const spec = process.argv[2];
if (!spec) {
  console.error('usage: frontier.js <spec path or its folder>');
  process.exit(2);
}

const issues = join(existsSync(spec) && statSync(spec).isDirectory() ? spec : dirname(spec), 'issues');
if (!existsSync(issues)) {
  console.error(`no tickets at ${issues}`);
  process.exit(1);
}

const line = (text, key) => text.match(new RegExp(`^(?:\\*\\*)?${key}:(?:\\*\\*)?[ \\t]*(.*)$`, 'm'))?.[1].trim() ?? '';

const tickets = readdirSync(issues)
  .filter((file) => /^\d+-.*\.md$/.test(file))
  .sort()
  .map((file) => {
    const path = join(issues, file);
    const text = readFileSync(path, 'utf8');
    return {
      path,
      number: Number(basename(file).match(/^\d+/)[0]),
      title: text.match(/^#\s+(.*)$/m)?.[1].trim() ?? file,
      status: line(text, 'Status'),
      // "01 (A title), 09 (Another)" or "01, 09": the numbers outside the parentheses.
      blockers: [...line(text, 'Blocked by').replace(/\([^)]*\)/g, '').matchAll(/\d+/g)].map(([n]) => n),
    };
  });

const byNumber = new Map(tickets.map((ticket) => [ticket.number, ticket]));
const resolved = (n) => {
  const blocker = byNumber.get(Number(n));
  return blocker ? blocker.status === 'resolved' : false;
};

for (const ticket of tickets) {
  if (['resolved', 'wontfix'].includes(ticket.status)) continue;
  for (const n of ticket.blockers.filter((n) => !byNumber.has(Number(n)))) {
    console.error(`${ticket.path} is blocked by ${n}, which has no ticket`);
  }
  if (ticket.blockers.every(resolved)) console.log(`${ticket.path}\t${ticket.status}\t${ticket.title}`);
}
