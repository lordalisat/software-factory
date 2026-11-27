#!/usr/bin/env node
// This repo's skill lint: fails on owned skills, warns on upstream ones (see src/lint.js).
import { lintSkills } from '../src/lint.js';
import { pins } from '../src/skills.js';

const roots = process.argv.slice(2);
const findings = lintSkills(roots.length ? roots : ['skills', 'packs', 'example/.agents/skills'], pins().map((p) => p.name));
for (const { file, line, term, kind, neutral, level } of findings) {
  console.log(`${level}: ${file}:${line}: names the ${kind} ${term}\n    use instead: ${neutral}`);
}
process.exitCode = findings.some((f) => f.level === 'error') ? 1 : 0;
