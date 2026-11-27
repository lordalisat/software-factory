#!/usr/bin/env node
import { doctor } from '../src/doctor.js';
import { shadowingProblems } from '../src/shadowing.js';

const USAGE = `usage: factory <command>

commands:
  doctor             verify this project's structure against its pinned release, one line per conformance rule
  shadowed <skill>…  name each given skill a personal skills folder shadows; exits 1 if any is`;

const MARKS = { pass: '✓', fail: '✗', warn: '!', skip: '-', excused: '~' };

const [command, ...args] = process.argv.slice(2);

if (command === 'doctor') {
  const results = doctor(process.cwd());
  for (const { rule, status, reason, problems } of results) {
    if (status === 'skip') console.log(`${MARKS.skip} ${rule}: skipped`);
    else if (status === 'excused') console.log(`${MARKS.excused} ${rule}: excused, ${reason}`);
    else if (!problems.length) console.log(`${MARKS[status]} ${rule}`);
    for (const { message, fix } of problems) console.log(`${MARKS[status]} ${rule}: ${message}\n    fix: ${fix}`);
  }
  process.exitCode = results.some((r) => r.status === 'fail') ? 1 : 0;
} else if (command === 'shadowed') {
  if (!args.length) {
    console.error('usage: factory shadowed <skill>...');
    process.exitCode = 2;
  } else {
    const problems = shadowingProblems(args);
    for (const { message, fix } of problems) console.log(`${message}\n    fix: ${fix}`);
    process.exitCode = problems.length ? 1 : 0;
  }
} else if (!command || ['help', '-h', '--help'].includes(command)) {
  console.log(USAGE);
} else {
  console.error(`unknown command: ${command}\n\n${USAGE}`);
  process.exitCode = 2;
}
