// The .NET + React stack template's scripts, run as init scaffolds them, with fake dotnet, npm and docker on PATH
// that log each call. Nothing here can listen on a port, so serve is tested up to the app answering.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { thisRelease } from '../src/release.js';
import { STACK_SCRIPTS, stackScript } from '../src/stacks.js';

const blanks = { solution: 'Chores.sln', api: 'src/Chores.Api', web: 'src/chores-web', database: 'postgres', connection: 'Chores' };

/**
 * A project with the template's scripts filled with `blanks`, and fake tools; `failing` names a tool call that exits 1,
 * and `env(dir)` is added to the scripts' environment. A fake sleep copies the serving registry's entry to `captured`.
 */
function scaffolded(overrides = {}, { failing = '', env: extra = () => ({}) } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-stack-'));
  const stack = { name: 'dotnet-react', blanks: { ...blanks, ...overrides } };
  for (const script of STACK_SCRIPTS) writeFileSync(join(dir, script), stackScript(thisRelease().root, stack, script), { mode: 0o755 });
  mkdirSync(join(dir, 'src/chores-web/node_modules'), { recursive: true });
  const bin = join(dir, '.fake-bin');
  mkdirSync(bin);
  for (const tool of ['dotnet', 'npm', 'docker', 'sqlite3', 'npx']) {
    writeFileSync(
      join(bin, tool),
      `#!/bin/sh
echo "${tool} $* [$(basename "$PWD")]\${ConnectionStrings__Chores:+ db=$ConnectionStrings__Chores}" >> "${dir}/calls"
[ -t 0 ] || [ "${tool}" = npm ] || [ "${tool}" = dotnet ] || cat >> "${dir}/stdin"
case "${tool} $*" in "${failing}"*) [ -n "${failing}" ] && exit 1 ;; esac
case "$*" in run\\ --project*|*run\\ dev*) exec sleep 30 ;; esac
exit 0
`,
      { mode: 0o755 },
    );
  }
  writeFileSync(join(bin, 'sleep'), `#!/bin/sh
for f in "${dir}"/.factory/serving/*.json; do [ -f "$f" ] && cp "$f" "${dir}/captured"; done
exec /bin/sleep "$@"
`, { mode: 0o755 });
  const run = (script, ...args) => {
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, SERVE_WAIT: '1', API_PORT: '5981', WEB_PORT: '5982', DB_PORT: '5983', ...extra(dir) };
    const { status, stdout, stderr } = spawnSync(join(dir, script), args, { cwd: dir, env, encoding: 'utf8' });
    return { status, stdout, stderr, calls: existsSync(join(dir, 'calls')) ? readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n') : [] };
  };
  return { dir, run };
}

test('check builds, formats and tests the solution, then installs, lints, builds and tests the web app', () => {
  const { run } = scaffolded();

  const { status, calls } = run('check');

  assert.equal(status, 0);
  const commands = calls.map((c) => c.replace(/ \[.*$/, ''));
  assert.deepEqual(commands, [
    'dotnet restore Chores.sln',
    'dotnet format Chores.sln --verify-no-changes --no-restore',
    'dotnet build Chores.sln --no-restore -warnaserror',
    'dotnet test Chores.sln --no-build',
    'npm ci',
    'npm run lint --if-present',
    'npm run build',
    'npm test --if-present',
  ]);
  assert.ok(calls.slice(4).every((c) => c.endsWith('[chores-web]')), 'the web steps run in the web app');
});

test('check fails on the first failing step', () => {
  const { run } = scaffolded({}, { failing: 'dotnet build' });

  const { status, calls } = run('check');

  assert.notEqual(status, 0);
  assert.equal(calls.at(-1).replace(/ \[.*$/, ''), 'dotnet build Chores.sln --no-restore -warnaserror');
});

test('check --one runs a .NET test by filter, or a web test file in the web app', () => {
  const dotnet = scaffolded().run('check', '--one', 'Chores.Tests.ChoreTests');
  const web = scaffolded().run('check', '--one', 'src/chores-web/src/App.test.tsx');

  assert.deepEqual(dotnet.calls.map((c) => c.replace(/ \[.*$/, '')), ['dotnet test Chores.sln --filter Chores.Tests.ChoreTests']);
  assert.deepEqual(web.calls, ['npm test -- src/App.test.tsx [chores-web]']);
});

test('serve starts a throwaway Postgres, runs the API against it and the web app, and stops them when the app never answers', () => {
  const { dir, run } = scaffolded();

  const { status, stderr, calls } = run('serve');

  assert.equal(status, 1);
  assert.match(stderr, /timed out waiting for: answers 5981; the end of \.factory\/serve\/api\.log/);
  const db = 'Host=127.0.0.1;Port=5983;Database=app;Username=postgres;Password=Factory-serve-1';
  assert.ok(calls.some((c) => /^docker run -d --name factory-serve-\S+ -p 127\.0\.0\.1:5983:5432 .*POSTGRES_DB=app postgres:17/.test(c)), calls.join('\n'));
  assert.ok(calls.some((c) => c.startsWith('docker exec') && c.includes('pg_isready')));
  assert.ok(calls.includes(`dotnet run --project src/Chores.Api --no-launch-profile [${dir.split('/').pop()}] db=${db}`), calls.join('\n'));
  assert.ok(calls.some((c) => c.startsWith('npm --prefix src/chores-web run dev -- --host 127.0.0.1 --port 5982 --strictPort')));
  assert.ok(calls.at(-1).startsWith('docker rm -f factory-serve-'), 'it removes the database');
  assert.ok(!existsSync(join(dir, '.factory/serve/api.pid')) && !existsSync(join(dir, '.factory/serve/web.pid')));
  const alive = spawnSync('pgrep', ['-f', `${dir}/.fake-bin`], { encoding: 'utf8' }).stdout.trim();
  assert.equal(alive, '', 'the API and the web app were stopped');
});

test("serve records what it started in the main checkout's serving registry while it serves, and stop removes it", () => {
  const { dir, run } = scaffolded({ database: 'none' }, { env: (dir) => ({ FACTORY_MAIN_CHECKOUT: dir, FACTORY_CONTAINER: 'c0ffee' }) });

  const { status } = run('serve');

  assert.equal(status, 1, 'the fake app never answers');
  const entry = JSON.parse(readFileSync(join(dir, 'captured'), 'utf8'));
  assert.deepEqual({ ...entry, pids: entry.pids.length }, { checkout: '.', pids: 2, container: 'c0ffee' });
  assert.ok(entry.pids.every((pid) => Number.isInteger(pid) && pid > 1));
  assert.deepEqual(readdirSync(join(dir, '.factory', 'serving')), [], 'stop removed it');
});

test('serve on SQLite keeps its database in .factory/serve, and needs no container', () => {
  const { run } = scaffolded({ database: 'sqlite' });

  const { calls } = run('serve');

  assert.ok(calls.some((c) => c.startsWith('dotnet run') && c.endsWith('/.factory/serve/app.db')), calls.join('\n'));
  assert.ok(!calls.some((c) => c.startsWith('docker run')));
});

test('serve stop is safe when nothing is serving', () => {
  const { run } = scaffolded({ database: 'none' });

  assert.equal(run('serve', 'stop').status, 0);
});

test('seed with no argument lists its states, one per line, empty first; with one it runs it on the database serve started', () => {
  const { dir, run } = scaffolded();
  mkdirSync(join(dir, 'seeds'));
  writeFileSync(join(dir, 'seeds/many.sql'), 'insert into chores values (1);\n');
  writeFileSync(join(dir, 'seeds/empty.sql'), 'delete from chores;\n');

  const listed = run('seed');
  assert.equal(listed.status, 0);
  assert.equal(listed.stdout, 'empty\nmany\n');
  assert.match(run('seed', 'many').stderr, /nothing is serving: run \.\/serve first/);

  mkdirSync(join(dir, '.factory/serve'), { recursive: true });
  writeFileSync(join(dir, '.factory/serve/database'), 'postgres\nfactory-serve-x\nHost=127.0.0.1\n');
  const { status, stdout, calls } = run('seed', 'many');

  assert.equal(status, 0);
  assert.match(stdout, /seeded many/);
  assert.match(calls.at(-1), /^docker exec -i factory-serve-x psql -v ON_ERROR_STOP=1 -U postgres -d app /);
  assert.equal(readFileSync(join(dir, 'stdin'), 'utf8'), 'insert into chores values (1);\n');
  assert.match(run('seed', 'some').stderr, /no state some: the states are empty many/);
});

test('seed with no state files yet still lists empty, which serves the app afresh, as serve starts it with no data', () => {
  const { dir, run } = scaffolded({ database: 'sqlite' });
  assert.equal(run('seed').stdout, 'empty\n');

  writeFileSync(join(dir, 'serve'), `#!/bin/sh\necho "serve $*" >> "${dir}/calls"\n`, { mode: 0o755 });
  const { status, calls } = run('seed', 'empty');
  assert.equal(status, 0);
  assert.deepEqual(calls.slice(-2), ['serve stop', 'serve']);
});

test("serve doesn't seed, and prints the app's url: and login: lines the run contract names", () => {
  const text = readFileSync(join(thisRelease().root, 'templates/stacks/dotnet-react/serve'), 'utf8');
  assert.doesNotMatch(text, /seed/);
  assert.match(text, /^echo "url: http:\/\/127\.0\.0\.1:\$web_port"$/m);
  assert.match(text, /^\[ "\$login" = none \] \|\| echo "login: \$login"$/m);
});

// The scripts run themselves through ./dev only on the host; inside a container they'd run as they are.
const inContainer = existsSync('/.dockerenv') || existsSync('/run/.containerenv');

test('on the host, check, serve and seed run themselves in the devcontainer through ./dev, with their arguments', { skip: inContainer && 'in a container' }, () => {
  const { dir, run } = scaffolded();
  mkdirSync(join(dir, '.devcontainer'));
  writeFileSync(join(dir, '.devcontainer/devcontainer.json'), '{}');
  writeFileSync(join(dir, 'factory.yaml'), 'factory: 0.2.0\npack: pocock\n');

  for (const [script, ...args] of [['check', '--one', 'Chores.Tests'], ['serve', 'stop'], ['seed', 'many']]) {
    const { status, calls } = run(script, ...args);
    assert.equal(status, 0);
    assert.equal(calls.at(-1).replace(/ \[.*$/, ''), `npx -y --allow-git=root github:lordalisat/software-factory#v0.2.0 dev ./${script} ${args.join(' ')}`);
  }
  assert.ok(!readFileSync(join(dir, 'calls'), 'utf8').includes('dotnet'), 'nothing ran on the host');
});

test('dev runs factory dev at the release factory.yaml pins, quoted or not: its tag for a version, the commit itself for a sha', () => {
  const sha = '0123456789abcdef0123456789abcdef01234567';
  for (const [pin, ref] of [['0.2.0', 'v0.2.0'], [sha, sha], [`"${sha}"`, sha], ["'0.2.0'", 'v0.2.0']]) {
    const { dir, run } = scaffolded();
    writeFileSync(join(dir, 'factory.yaml'), `factory: ${pin}\npack: pocock\n`);

    const { status, calls } = run('dev', './check', '--one', 'x');

    assert.equal(status, 0);
    assert.equal(calls.at(-1).replace(/ \[.*$/, ''), `npx -y --allow-git=root github:lordalisat/software-factory#${ref} dev ./check --one x`);
  }
});
