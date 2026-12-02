#!/usr/bin/env node
// Close a batch, run from the project's root: close.js <ticket>...
// Markdown tickets (paths) are marked `Status: resolved`, their acceptance checkboxes ticked, and their paths printed.
// GitHub issues (#N or N) change no files: each prints `Closes #N`, and GitHub closes it when the PR merges.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const batch = process.argv.slice(2);
if (!batch.length) {
  console.error('usage: close.js <ticket path or #issue>...');
  process.exit(2);
}

const issue = (ticket) => ticket.match(/^#?(\d+)$/)?.[1];
const missing = batch.filter((ticket) => !issue(ticket) && !existsSync(ticket));
if (missing.length) {
  console.error(`no such ticket: ${missing.join(', ')}`);
  process.exit(1);
}

for (const ticket of batch) {
  const number = issue(ticket);
  if (number) {
    console.log(`Closes #${number}`);
    continue;
  }
  // Resolving a ticket meets its acceptance criteria: tick each of its list checkboxes.
  const text = readFileSync(ticket, 'utf8').replace(/^([ \t]*[-*+][ \t]+)\[ \]/gm, '$1[x]');
  const status = /^((?:\*\*)?Status:(?:\*\*)?)[ \t]*.*$/m;
  writeFileSync(
    ticket,
    status.test(text) ? text.replace(status, '$1 resolved') : text.replace(/^(#.*\n)?/, (title) => `${title}${title ? '\n' : ''}Status: resolved\n`),
  );
  console.log(ticket);
}
