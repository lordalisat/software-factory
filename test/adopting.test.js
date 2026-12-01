import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(`${root}/${path}`, 'utf8');
const guide = () => read('docs/adopting.md');

test('the README links the adoption guide', () => {
  assert.match(read('README.md'), /\]\(docs\/adopting\.md\)/);
});

test('every factory command the adoption guide names is one the CLI has', () => {
  const usage = spawnSync(process.execPath, [`${root}/bin/factory.js`, 'help'], { encoding: 'utf8' }).stdout;
  const commands = new Set([...usage.matchAll(/^ {2}([a-z-]+)/gm)].map(([, name]) => name));
  const named = new Set([...guide().matchAll(/`factory ([a-z-]+)/g)].map(([, name]) => name));
  assert.ok(named.size >= 4, 'the guide names the factory commands it uses');
  for (const name of named) assert.ok(commands.has(name), `factory ${name} is not a command`);
});

test('every skill the adoption guide tells the reader to run is one this repo owns or a pack provides', () => {
  const owned = [
    ...readdirSync(`${root}/skills`),
    ...readdirSync(`${root}/packs`).flatMap((pack) => (existsSync(`${root}/packs/${pack}/skills`) ? readdirSync(`${root}/packs/${pack}/skills`) : [])),
  ];
  const named = [...guide().matchAll(/the `([a-z-]+)` skill/g)].map(([, name]) => name);
  assert.ok(named.length, 'the guide names the skills it uses');
  for (const name of named) assert.ok(owned.includes(name), `${name} is not a skill this repo provides`);
});

test('the adoption guide marks each Chores-specific step as an example', () => {
  const paragraphs = guide().split(/\n\s*\n/).filter((p) => /Chores/.test(p) && !p.startsWith('#'));
  assert.ok(paragraphs.length, 'Chores is the worked example');
  for (const p of paragraphs) assert.match(p, /example/i, `not marked as an example:\n${p}`);
});
