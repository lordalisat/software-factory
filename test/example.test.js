import { test } from 'node:test';
import { execSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { parse } from 'yaml';

const read = (path) => readFileSync(new URL(`../example/${path}`, import.meta.url), 'utf8');

test("the example's devcontainer restores the pinned skills for each of its agents, frozen to the lock (A1)", () => {
  const { postCreateCommand } = JSON.parse(read('.devcontainer/devcontainer.json'));
  const { agents } = parse(read('factory.yaml'));

  assert.equal(postCreateCommand, `npx --yes skills@1.9.0 install --frozen-lockfile --agent ${agents.join(' ')}`);
});

test("the example doesn't commit installed skills, which its devcontainer and CI restore, or run state", () => {
  const lines = read('.gitignore').split('\n');
  assert.ok(lines.includes('.factory/'));
  for (const name of Object.keys(JSON.parse(read('skills-lock.json')).skills)) {
    assert.ok(lines.includes(`.agents/skills/${name}`) && lines.includes(`.claude/skills/${name}`), name);
  }
});

test("the example's coverage command writes an lcov report to the path its manifest names", () => {
  const { command, report } = parse(read('factory.yaml')).run.coverage;
  const example = fileURLToPath(new URL('../example/', import.meta.url));
  rmSync(`${example}${report}`, { force: true });

  // Without the outer test runner's context, so the inner one writes its own reports.
  const { NODE_TEST_CONTEXT: _, ...env } = process.env;
  execSync(command, { cwd: example, env, stdio: 'ignore' });

  assert.match(read(report), /^SF:.*server\.js$/m);
});

test("the example's serve records what it started in the main checkout's serving registry, and serve stop removes it", () => {
  const main = mkdtempSync(join(tmpdir(), 'factory-example-main-'));
  const example = join(main, 'example');
  cpSync(fileURLToPath(new URL('../example/', import.meta.url)), example, { recursive: true });
  const env = { ...process.env, FACTORY_MAIN_CHECKOUT: main, TMPDIR: main, PORT: '0' };
  const entryAt = join(main, '.factory', 'serving', 'example.json');

  try {
    execSync('./serve', { cwd: example, env, stdio: 'ignore' });
    const entry = JSON.parse(readFileSync(entryAt, 'utf8'));
    assert.equal(entry.checkout, 'example');
    assert.equal(entry.pids.length, 1);
    assert.ok(Number.isInteger(entry.pids[0]) && entry.pids[0] > 1);
  } finally {
    execSync('./serve stop', { cwd: example, env, stdio: 'ignore' });
  }

  assert.ok(!existsSync(entryAt));
});
