import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { init } from '../src/init.js';
import { thisRelease } from '../src/release.js';
import { pinsFor } from '../src/skills.js';
import { doctor, home, skillsCli, validScripts } from './fixtures.js';

const release = thisRelease();
const read = (dir, path) => readFileSync(join(dir, path), 'utf8');
const notARepo = () => {
  throw new Error('fatal: not a git repository');
};

/** A fresh repo: the run contract's scripts, and nothing of the factory's. */
function fresh(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-init-'));
  for (const [name, body] of Object.entries(validScripts)) writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  return dir;
}

/** `factory init <args>` in `dir`, with the fake skills CLI and no git repo. */
async function runInit(dir, args = [], cli = skillsCli(), io = {}) {
  let out = '';
  let err = '';
  const status = await init(args, { cwd: dir, env: { HOME: home() }, out: (s) => (out += s), err: (s) => (err += s), git: notARepo, run: cli.run, ...io });
  return { status, out, err, calls: cli.calls };
}

/**
 * `factory init <args>` in `dir` at a terminal, where the person gives `answers` in turn and the CLIs on PATH are
 * `onPath`. `prompts` are the questions asked; `left` the answers it never asked for.
 */
async function wizard(dir, args, answers, { onPath = [], release: rel } = {}) {
  const left = [...answers];
  const prompts = [];
  const ask = async (prompt) => {
    prompts.push(prompt);
    if (!left.length) throw new Error(`no answer left for: ${prompt}`);
    return left.shift();
  };
  const result = await runInit(dir, args, skillsCli(), { interactive: true, ask, onPath: (cli) => onPath.includes(cli), ...(rel && { release: rel }) });
  return { ...result, prompts, left };
}

test('on a fresh repo, init leaves a project the doctor passes', async () => {
  const dir = fresh();

  const { status, out } = await runInit(dir);

  assert.equal(status, 0, out);
  const failing = doctor(dir).filter((r) => !['pass', 'skip'].includes(r.status));
  assert.deepEqual(failing, []);
  assert.match(out, /^✓ pack setup$/m, 'it ends with the doctor');
});

test('init writes a manifest pinning this release, with the pack, the run contract and the agents', async () => {
  const dir = fresh();

  await runInit(dir, ['--agents', 'codex,pi']);

  assert.equal(
    read(dir, 'factory.yaml'),
    `factory: ${release.ref.slice(1)}
pack: pocock
run:
  check: ./check
  serve: ./serve
  serve-stop: ./serve stop
  seed: ./seed
  test-one: ./check --one
  ui: []
agents: [codex, pi]
`,
  );
});

test('a repo with no serve script, like a CLI, gets a manifest without serve, and the doctor passes', async () => {
  const dir = fresh();
  rmSync(join(dir, 'serve'));

  const { status, out } = await runInit(dir);

  assert.equal(status, 0, out);
  assert.doesNotMatch(read(dir, 'factory.yaml'), /serve/);
  assert.match(read(dir, 'factory.yaml'), /^ {2}ui: \[\]$/m);
});

test('init keeps a manifest the project has, and refuses one pinning another release', async () => {
  const dir = fresh({ 'factory.yaml': 'factory: 9.9.9\npack: pocock\n' });

  const { status, err, calls } = await runInit(dir);

  assert.equal(status, 1);
  assert.ok(
    err.includes(`factory.yaml pins factory 9.9.9, not ${release.ref.slice(1)}: run factory init from that release, or move the pin`),
    err,
  );
  assert.deepEqual(calls, []);
});

const SHA = '0123456789abcdef0123456789abcdef01234567';

test('with --ref <sha>, init pins the factory to that commit: the manifest, and the owned skills locked at it, and the doctor passes', async () => {
  const dir = fresh();

  const { status, out, err, calls } = await runInit(dir, ['--ref', SHA]);

  assert.equal(status, 0, out + err);
  assert.match(read(dir, 'factory.yaml'), new RegExp(`^factory: "${SHA}"\n`), 'quoted, so YAML never reads a sha as a number');
  const lock = JSON.parse(read(dir, 'skills-lock.json')).skills;
  assert.equal(lock.build.ref, SHA);
  assert.ok(calls.some(({ args }) => args.includes(`lordalisat/software-factory@${SHA}`)));
  assert.deepEqual(doctor(dir).filter((r) => !['pass', 'skip'].includes(r.status)), []);
});

test('a sha YAML would read as a number, such as 1234567e…, still pins: init quotes it', async () => {
  const numeric = '1234567e89012345678901234567890123456789';
  const dir = fresh();

  const { status, out, err } = await runInit(dir, ['--ref', numeric]);

  assert.equal(status, 0, out + err);
  assert.deepEqual(doctor(dir).filter((r) => !['pass', 'skip'].includes(r.status)), []);
});

test("init refuses a --ref that isn't a full commit sha, and keeps a manifest pinning that commit", async () => {
  const short = await runInit(fresh(), ['--ref', 'main']);
  assert.equal(short.status, 2);
  assert.match(short.err, /--ref takes a full commit sha/);

  const dir = fresh();
  await runInit(dir, ['--ref', SHA]);
  const again = await runInit(dir, ['--ref', SHA]);
  assert.equal(again.status, 0, again.err);
  const other = await runInit(dir);
  assert.equal(other.status, 1);
  assert.match(other.err, new RegExp(`factory\\.yaml pins factory ${SHA}, not ${release.ref.slice(1)}`));
});

test('init installs every skill the release pins for the pack, for each listed agent, with the skills CLI', async () => {
  const dir = fresh();

  const { calls } = await runInit(dir);

  const lock = JSON.parse(read(dir, 'skills-lock.json')).skills;
  assert.deepEqual(Object.keys(lock).sort(), pinsFor('pocock', release).map((p) => p.name).sort());
  for (const skill of ['to-spec', 'build', 'open-pr']) assert.ok(existsSync(join(dir, '.agents', 'skills', skill, 'SKILL.md')), skill);
  for (const { args } of calls) {
    assert.deepEqual(args.slice(0, 3), ['--yes', 'skills@1.9.0', 'add']);
    assert.deepEqual(args.slice(-6), ['--agent', 'claude-code', 'codex', 'opencode', 'pi', '-y']);
  }
});

test('Claude Code sees the skills when it is listed, though the repo had no Claude Code folder', async () => {
  const dir = fresh();

  const { calls } = await runInit(dir);

  assert.ok(calls.length && calls.every((c) => c.claudeFolder), 'the folder exists before the skills CLI runs');
  for (const skill of ['to-spec', 'build', 'open-pr']) assert.ok(existsSync(join(dir, '.claude', 'skills', skill, 'SKILL.md')), skill);
  assert.equal(read(dir, 'CLAUDE.md'), '@AGENTS.md\n');
});

test("an agent that isn't listed gets no adapter", async () => {
  const dir = fresh();

  await runInit(dir, ['--agents', 'codex']);

  assert.ok(!existsSync(join(dir, '.claude')));
  assert.ok(!existsSync(join(dir, 'CLAUDE.md')));
  assert.ok(!existsSync(join(dir, '.opencode')));
  assert.equal(read(dir, '.codex/hooks.json'), read(release.root, 'adapters/codex/hooks.json'));
});

test('init adds the CI workflows, the PR template, each session hook, and the devcontainer restore', async () => {
  const dir = fresh();

  await runInit(dir);

  for (const [path, { text }] of Object.entries(release.workflows)) assert.equal(read(dir, path), text, path);
  assert.equal(read(dir, '.github/pull_request_template.md'), read(release.root, 'templates/pull_request_template.md'));
  assert.equal(read(dir, '.claude/settings.json'), read(release.root, 'adapters/claude-code/settings.json'));
  assert.equal(read(dir, '.codex/hooks.json'), read(release.root, 'adapters/codex/hooks.json'));
  assert.equal(read(dir, '.opencode/plugins/factory-doctor.ts'), read(release.root, 'adapters/opencode/factory-doctor.ts'));
  assert.equal(read(dir, '.pi/extensions/factory-doctor.ts'), read(release.root, 'adapters/pi/factory-doctor.ts'));
  assert.equal(
    JSON.parse(read(dir, '.devcontainer/devcontainer.json')).postCreateCommand,
    'npx --yes skills@1.9.0 install --frozen-lockfile --agent claude-code codex opencode pi',
  );
  assert.match(read(dir, 'AGENTS.md'), /`factory\.yaml`[\s\S]*finish with `open-pr`/i);
});

test("init adds its section to the project's own AGENTS.md under a heading of its own, once", async () => {
  const dir = fresh({ 'AGENTS.md': '# Ours\n\n## Docs\n\nSee docs/.\n' });

  await runInit(dir);
  await runInit(dir);

  const text = read(dir, 'AGENTS.md');
  assert.match(text, /^## Docs\n\nSee docs\/\.\n\n## Working here\n\n`factory\.yaml` is/m, 'the manifest line opens the factory section');
  assert.equal(text.match(/## Working here/g).length, 1);
});

test("when init adds its section to the project's own AGENTS.md, it says to check it for steps before a PR", async () => {
  const dir = fresh({ 'AGENTS.md': '# Ours\n\nBefore a PR, run the linter.\n' });

  const first = await runInit(dir);
  const again = await runInit(dir);

  assert.match(first.out, /AGENTS\.md.*steps before a PR.*open-pr and implement-and-review/);
  assert.doesNotMatch(again.out, /steps before a PR/);
  assert.doesNotMatch((await runInit(fresh())).out, /steps before a PR/, 'not when init wrote AGENTS.md itself');
});

test("when the default test-one is ./check --one and ./check doesn't mention --one, init warns", async () => {
  const warning = /run\.test-one is \.\/check --one, but \.\/check doesn't mention --one/;

  assert.match((await runInit(fresh())).out, warning);
  assert.doesNotMatch((await runInit(dotnetReact())).out, warning, 'the stack template takes --one');
  const kept = fresh();
  await runInit(kept);
  assert.doesNotMatch((await runInit(kept)).out, warning, "not when the manifest is the project's");
});

test('with Claude Code listed, init writes the release\'s reviewer agent', async () => {
  const dir = fresh();

  await runInit(dir);

  assert.equal(read(dir, '.claude/agents/reviewer.md'), read(release.root, 'adapters/claude-code/agents/reviewer.md'));
});

test("init keeps a project's own reviewer agent that is the release's, and stops on one that isn't, having written nothing", async () => {
  const same = fresh({ '.claude/agents/reviewer.md': read(release.root, 'adapters/claude-code/agents/reviewer.md') });
  assert.equal((await runInit(same)).status, 0);

  const ours = fresh({ '.claude/agents/reviewer.md': '---\nname: reviewer\n---\nOurs.\n' });
  const { status, err, calls } = await runInit(ours);

  assert.equal(status, 1);
  assert.match(err, /init stopped, having written nothing: the project has its own \.claude\/agents\/reviewer\.md/);
  assert.match(err, /Rename the project's/);
  assert.deepEqual(calls, []);
  assert.ok(!existsSync(join(ours, 'factory.yaml')));
  assert.equal(read(ours, '.claude/agents/reviewer.md'), '---\nname: reviewer\n---\nOurs.\n');
});

test("init merges its session hook into the project's own Claude Code settings, once", async () => {
  const dir = fresh({ '.claude/settings.json': JSON.stringify({ permissions: { allow: ['Bash(ls)'] } }) });

  await runInit(dir);
  await runInit(dir);

  const settings = JSON.parse(read(dir, '.claude/settings.json'));
  assert.deepEqual(settings.permissions, { allow: ['Bash(ls)'] });
  assert.deepEqual(settings.hooks, JSON.parse(read(release.root, 'adapters/claude-code/settings.json')).hooks);
});

test("init replaces an earlier release's session hook in the project's settings, keeping the project's own hooks", async () => {
  const hook = (command) => ({ hooks: [{ type: 'command', command }] });
  const earlier = hook('cd "$CLAUDE_PROJECT_DIR" && npx -y --allow-git=root "github:lordalisat/software-factory#v$(sed -n \'s/^factory: *//p\' factory.yaml)" doctor --session-start');
  const dir = fresh({ '.claude/settings.json': JSON.stringify({ hooks: { SessionStart: [hook('echo ours'), earlier] } }) });

  await runInit(dir);

  const shipped = JSON.parse(read(release.root, 'adapters/claude-code/settings.json')).hooks.SessionStart;
  assert.deepEqual(JSON.parse(read(dir, '.claude/settings.json')).hooks.SessionStart, [hook('echo ours'), ...shipped]);
});

test("init adds the restore to a devcontainer's own post-create step", async () => {
  const dir = fresh({ '.devcontainer/devcontainer.json': JSON.stringify({ image: 'x', postCreateCommand: 'npm ci' }) });

  await runInit(dir, ['--agents', 'codex']);
  await runInit(dir, ['--agents', 'codex']);

  assert.deepEqual(JSON.parse(read(dir, '.devcontainer/devcontainer.json')), {
    image: 'x',
    postCreateCommand: 'npm ci && npx --yes skills@1.9.0 install --frozen-lockfile --agent codex',
  });
});

test("init adds the restore to the script a devcontainer's post-create step runs, once", async () => {
  const container = JSON.stringify({ image: 'x', postCreateCommand: '.devcontainer/post-create.sh' });
  const dir = fresh({ '.devcontainer/devcontainer.json': container, '.devcontainer/post-create.sh': '#!/bin/sh\nset -e\nnpm ci' });

  await runInit(dir, ['--agents', 'codex']);
  await runInit(dir);

  assert.equal(read(dir, '.devcontainer/devcontainer.json'), container);
  assert.equal(read(dir, '.devcontainer/post-create.sh'), '#!/bin/sh\nset -e\nnpm ci\nnpx --yes skills@1.9.0 install --frozen-lockfile --agent codex\n');
});

test("init reads a devcontainer.json with comments and trailing commas, adding the restore to the script its post-create step runs", async () => {
  const container = '{\n  // The image.\n  "image": "x", /* the toolchain */\n  "postCreateCommand": "./.devcontainer/post-create.sh",\n}\n';
  const dir = fresh({ '.devcontainer/devcontainer.json': container, '.devcontainer/post-create.sh': '#!/bin/sh\nnpm ci\n' });

  const { out } = await runInit(dir, ['--agents', 'codex']);

  assert.doesNotMatch(out, /by hand/);
  assert.equal(read(dir, '.devcontainer/devcontainer.json'), container);
  assert.equal(read(dir, '.devcontainer/post-create.sh'), '#!/bin/sh\nnpm ci\nnpx --yes skills@1.9.0 install --frozen-lockfile --agent codex\n');
});

test("init leaves a devcontainer.json with comments and an inline post-create step to the person, saying why", async () => {
  const container = '{\n  // The image.\n  "image": "x",\n  "postCreateCommand": "npm ci",\n}\n';
  const dir = fresh({ '.devcontainer/devcontainer.json': container });

  const { out } = await runInit(dir, ['--agents', 'codex']);

  assert.match(out, /! add the skills restore to \.devcontainer\/devcontainer\.json's postCreateCommand by hand: npx --yes skills@1\.9\.0 install .*: init won't rewrite it, since that would drop its comments/);
  assert.equal(read(dir, '.devcontainer/devcontainer.json'), container);
});

test("init names why it can't read a devcontainer.json, and the script its post-create step runs as the place for the restore", async () => {
  const dir = fresh({ '.devcontainer/devcontainer.json': '{ "image": "x" "postCreateCommand": ".devcontainer/post-create.sh" }', '.devcontainer/post-create.sh': 'npm ci\n' });

  const { out } = await runInit(dir, ['--agents', 'codex']);

  assert.match(out, /! add the skills restore to \.devcontainer\/post-create\.sh by hand: npx --yes skills@1\.9\.0 install [^\n]*: \.devcontainer\/devcontainer\.json isn't JSON init can read \(/);
});

/** The .gitignore block that ignores each skill the release pins for the Pocock pack, by name. */
const pinnedBlock = () =>
  [
    '# factory: the skills the release pins, which the skills CLI restores; factory init and upgrade rewrite this block',
    ...pinsFor('pocock').flatMap(({ name }) => [`.agents/skills/${name}`, `.claude/skills/${name}`]),
    '# end of the factory\'s skills',
  ].join('\n');

test('init gitignores .factory/, where runs keep their state, and each pinned skill by name', async () => {
  const dir = fresh({ '.gitignore': 'node_modules/\n' });

  await runInit(dir);
  await runInit(dir);

  assert.equal(read(dir, '.gitignore'), `node_modules/\n.factory/\n.claude/worktrees/\n${pinnedBlock()}\n`);
});

test("init gitignores Claude Code's worktrees, where the clean-up sweep finds them, only when claude-code is listed", async () => {
  const dir = fresh({ '.gitignore': '.claude/worktrees/\n' });
  await runInit(dir, ['--agents', 'claude-code']);
  assert.equal(read(dir, '.gitignore').split('\n').filter((line) => line === '.claude/worktrees/').length, 1);

  const without = fresh();
  await runInit(without, ['--agents', 'codex']);
  assert.ok(!read(without, '.gitignore').includes('.claude/worktrees/'));
});

test("init drops an earlier release's globs over the skills folders, so a project's own skill there is tracked", async () => {
  const dir = fresh({ '.gitignore': 'node_modules/\n.claude/skills/\n.factory/\n.agents/skills/*\n.claude/skills/*\n.agents/skills/\n!.claude/skills/ui-sdk/\n' });

  await runInit(dir);

  assert.equal(read(dir, '.gitignore'), `node_modules/\n.factory/\n!.claude/skills/ui-sdk/\n.claude/worktrees/\n${pinnedBlock()}\n`);
});

test("init links a project's own skill in .agents/skills into .claude/skills, so Claude Code sees it too", async () => {
  for (const agents of ['claude-code,codex,opencode,pi', 'claude-code']) {
    const dir = fresh({ '.agents/skills/deploy/SKILL.md': '---\nname: deploy\n---\nOurs.\n' });

    await runInit(dir, ['--agents', agents]);

    assert.equal(readlinkSync(join(dir, '.claude/skills/deploy')), '../../.agents/skills/deploy', agents);
    assert.equal(doctor(dir).find((r) => r.rule === 'skills mirror').status, 'pass', agents);
    assert.ok(!read(dir, '.gitignore').split('\n').some((line) => line.includes('deploy')), 'the link is committed, not ignored');
  }
});

test('init leaves a skill Claude Code already has alone, and links nothing for a project without Claude Code', async () => {
  const dir = fresh({ '.agents/skills/deploy/SKILL.md': 'shared', '.claude/skills/deploy/SKILL.md': 'Claude only' });
  await runInit(dir);
  assert.equal(read(dir, '.claude/skills/deploy/SKILL.md'), 'Claude only');

  const codex = fresh({ '.agents/skills/deploy/SKILL.md': 'shared' });
  await runInit(codex, ['--agents', 'codex']);
  assert.ok(!existsSync(join(codex, '.claude')));
});

test('init proposes the ruleset and the upgrade token secret, and applies neither', async () => {
  const dir = fresh();

  const { out, calls } = await runInit(dir);

  assert.match(out, /gh secret set FACTORY_UPGRADE_TOKEN/);
  assert.match(out, /gh api --method POST repos\/\{owner\}\/\{repo\}\/rulesets/);
  assert.match(out, /"context": "factory"/);
  assert.match(out, /"strict_required_status_checks_policy": true/);
  assert.deepEqual([...new Set(calls.map((c) => c.program))], ['npx']);
});

test("init runs the pack's setup step with the arguments after --, such as the GitHub tracker", async () => {
  const dir = fresh();

  await runInit(dir, ['--', '--tracker', 'github']);

  assert.equal(read(dir, 'docs/agents/issue-tracker.md'), read(release.root, 'packs/pocock/setup/issue-tracker-github.md'));
});

test("init runs the skills CLI with its temp folder in the project's gitignored .factory/, for a sandbox that lets git write only there", async () => {
  const dir = fresh();

  const { calls } = await runInit(dir);

  assert.ok(calls.length);
  for (const call of calls) {
    assert.deepEqual(call.env, { TMPDIR: join(dir, '.factory', 'tmp') });
    assert.ok(call.tmpExists, 'the folder exists before the skills CLI runs');
  }
  assert.match(read(dir, '.gitignore'), /^\.factory\/$/m);
});

test('init stops when the skills CLI fails, naming the command', async () => {
  const dir = fresh();

  const { status, err } = await runInit(dir, [], skillsCli({ status: 1 }));

  assert.equal(status, 1);
  assert.match(err, /^npx --yes skills@1\.9\.0 add .* exited 1/m);
});

test("init stops, having written nothing, when the project commits a skill of its own named like one the release pins", async () => {
  const dir = fresh({ '.claude/skills/clean-up/SKILL.md': '---\nname: clean-up\n---\nOurs.\n' });
  const git = (args) => {
    if (args[0] !== 'ls-files') return notARepo();
    const tracked = ['.claude/skills/clean-up/SKILL.md', 'src/app.js'];
    return tracked.filter((file) => args.slice(args.indexOf('--') + 1).some((path) => file.startsWith(`${path}/`))).map((f) => `${f}\n`).join('');
  };

  const { status, err, calls } = await runInit(dir, [], skillsCli(), { git });

  assert.equal(status, 1);
  assert.match(err, /\.claude\/skills\/clean-up/);
  assert.match(err, /rename the project's skill, its folder and the name: in its SKILL\.md, then run factory init again/);
  assert.deepEqual(calls, []);
  assert.equal(read(dir, '.claude/skills/clean-up/SKILL.md'), '---\nname: clean-up\n---\nOurs.\n');
  for (const path of ['factory.yaml', 'AGENTS.md', '.gitignore']) assert.ok(!existsSync(join(dir, path)), path);
});

test('init refuses an unknown agent or pack', async () => {
  assert.match((await runInit(fresh(), ['--agents', 'cursor'])).err, /cursor is not a supported agent; the agents are claude-code, codex, opencode, pi/);
  assert.match((await runInit(fresh(), ['--pack', 'openspec'])).err, /openspec is not a pack in this release; the packs are pocock/);
});

/** A fresh .NET + React repo, as `dotnet new sln`, `dotnet new webapi` and `npm create vite -- --template react-ts` leave it. */
function dotnetReact(files = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-init-stack-'));
  const repo = {
    'Chores.sln': 'Microsoft Visual Studio Solution File, Format Version 12.00\n',
    'src/Chores.Api/Chores.Api.csproj': '<Project Sdk="Microsoft.NET.Sdk.Web">\n  <ItemGroup>\n    <PackageReference Include="Npgsql.EntityFrameworkCore.PostgreSQL" Version="9.0.0" />\n  </ItemGroup>\n</Project>\n',
    'src/Chores.Api/appsettings.json': JSON.stringify({ ConnectionStrings: { Chores: 'Host=localhost' } }),
    'tests/Chores.Tests/Chores.Tests.csproj': '<Project Sdk="Microsoft.NET.Sdk"></Project>\n',
    'src/chores-web/package.json': JSON.stringify({ name: 'chores-web', dependencies: { react: '^19.0.0' } }),
    'src/chores-web/node_modules/x/package.json': JSON.stringify({ dependencies: { react: '^19.0.0' } }),
    ...files,
  };
  for (const [path, body] of Object.entries(repo)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  return dir;
}

test('on a fresh .NET + React repo, init scaffolds check, serve, seed and dev from the stack template, and the doctor passes', async () => {
  const dir = dotnetReact();

  const { status, out } = await runInit(dir);

  assert.equal(status, 0, out);
  for (const script of ['check', 'serve', 'seed', 'dev']) {
    assert.ok(statSync(join(dir, script)).mode & 0o100, `${script} is executable`);
    assert.doesNotMatch(read(dir, script), /\{\{/, `${script} has every blank filled`);
  }
  assert.match(read(dir, 'check'), /^solution="Chores\.sln"$/m);
  assert.match(read(dir, 'serve'), /^api="src\/Chores\.Api"$/m);
  assert.match(read(dir, 'serve'), /^web="src\/chores-web"$/m);
  assert.match(read(dir, 'serve'), /^database="postgres"$/m);
  assert.match(read(dir, 'serve'), /^connection="Chores"$/m);
  assert.match(read(dir, 'factory.yaml'), /^ {2}seed: \.\/seed\n {2}test-one: \.\/check --one\n {2}ui: \[390, 1280\]$/m);
  assert.deepEqual(doctor(dir).filter((r) => !['pass', 'skip'].includes(r.status)), []);
});

test("init keeps the run contract scripts a .NET + React repo already has", async () => {
  const dir = dotnetReact({ check: '#!/bin/sh\nmake test\n' });

  await runInit(dir);

  assert.equal(read(dir, 'check'), '#!/bin/sh\nmake test\n');
  assert.ok(existsSync(join(dir, 'serve')));
});

test('a repo of a stack without a template gets no scripts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'factory-init-none-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ dependencies: { vue: '^3.0.0' } }));

  await runInit(dir);

  for (const script of ['check', 'serve', 'seed']) assert.ok(!existsSync(join(dir, script)), script);
  assert.match(read(dir, 'factory.yaml'), /ui: \[\]/);
});

test('at a terminal, init asks for the agents, ticking those on PATH, and the pack\'s setup questions, and Enter keeps the defaults', async () => {
  const dir = fresh();

  const { status, out, left } = await wizard(dir, [], ['', '', '', ''], { onPath: ['claude', 'pi'] });

  assert.equal(status, 0, out);
  assert.deepEqual(left, []);
  assert.match(read(dir, 'factory.yaml'), /^agents: \[claude-code, pi\]$/m);
  assert.equal(read(dir, 'docs/agents/issue-tracker.md'), read(release.root, 'packs/pocock/setup/issue-tracker-markdown.md'));
  assert.ok(out.includes('factory init --pack pocock --agents claude-code,pi -- --tracker markdown --domain single'), out);
  assert.equal(read(dir, 'docs/agents/domain.md'), read(release.root, 'packs/pocock/setup/domain-single.md'));
});

test('typing agents replaces the ticked ones, and an answer naming none, or an unknown one, is asked again', async () => {
  const dir = fresh();

  const { status, out, prompts } = await wizard(dir, [], ['', 'cursor', ' codex , opencode', 'jira', 'github', 'multi', 'y']);

  assert.equal(status, 0, out);
  assert.equal(prompts.length, 7);
  assert.match(prompts[0], /\[ \] claude-code/, 'nothing is on PATH, so nothing is ticked');
  assert.match(out, /pick at least one agent/);
  assert.match(out, /cursor is not a supported agent/);
  assert.match(out, /jira isn't one of them/);
  assert.match(read(dir, 'factory.yaml'), /^agents: \[codex, opencode\]$/m);
  assert.equal(read(dir, 'docs/agents/issue-tracker.md'), read(release.root, 'packs/pocock/setup/issue-tracker-github.md'));
  assert.equal(read(dir, 'docs/agents/domain.md'), read(release.root, 'packs/pocock/setup/domain-multi.md'));
});

test('at a terminal, init asks only for what no flag gave, and asks nothing when the flags give it all', async () => {
  const some = await wizard(fresh(), ['--agents', 'pi'], ['', '', '']);
  assert.equal(some.prompts.length, 3);
  assert.match(some.prompts[0], /^\ntracker: /);
  assert.match(some.prompts[1], /^\ndomain: /);
  assert.ok(some.out.includes('factory init --pack pocock --agents pi -- --tracker markdown --domain single'), some.out);

  const all = await wizard(fresh(), ['--agents', 'pi', '--', '--tracker=github', '--domain', 'single'], []);
  assert.equal(all.status, 0, all.out);
  assert.deepEqual(all.prompts, []);
  assert.doesNotMatch(all.out, /Go on/);
});

test('when the person says no to the summary, init exits 1 having written nothing', async () => {
  const dir = fresh();

  const { status, err, calls } = await wizard(dir, [], ['pi', '', '', 'n'], { onPath: ['codex'] });

  assert.equal(status, 1);
  assert.match(err, /wrote nothing/);
  assert.deepEqual(calls, []);
  for (const path of ['factory.yaml', 'AGENTS.md', '.gitignore', '.github', 'docs']) assert.ok(!existsSync(join(dir, path)), path);
});

test('init asks for the pack only when the release has more than one', async () => {
  const two = { ...release, packs: { ...release.packs, other: { ...release.packs.pocock, name: 'other', questions: [] } } };

  const { status, out, prompts } = await wizard(fresh(), [], ['nope', 'other', 'pi', ''], { release: two });

  assert.equal(status, 0, out);
  assert.match(prompts[0], /^\npack: .*\n {2}pocock or other: $/);
  assert.match(out, /nope isn't one of them/);
  assert.ok(out.includes('factory init --pack other --agents pi\n'), out);
});

test("with a manifest, init takes the pack and agents from it and asks only the pack's setup questions", async () => {
  const dir = fresh();
  await runInit(dir, ['--agents', 'codex']);

  const { status, out, prompts } = await wizard(dir, [], ['', '', ''], { onPath: ['claude'] });

  assert.equal(status, 0, out);
  assert.equal(prompts.length, 3);
  assert.match(prompts[0], /^\ntracker: /);
  assert.ok(out.includes('factory init -- --tracker markdown --domain single\n'), out);
});

test('away from a terminal, as an agent or CI runs it, init asks nothing', async () => {
  const ask = () => assert.fail('init asked');

  const { status, out } = await runInit(fresh(), [], skillsCli(), { interactive: false, ask });

  assert.equal(status, 0, out);
});

test("at a terminal, init refuses a pack whose setup questions are malformed, before asking them", async () => {
  const broken = { ...release, packs: { pocock: { ...release.packs.pocock, questions: [{ flag: 'tracker', about: 'x', choices: [] }] } } };

  const { status, err, prompts } = await wizard(fresh(), ['--agents', 'pi'], [], { release: broken });

  assert.equal(status, 1);
  assert.match(err, /the pocock pack's tracker question has no choices; fix the pocock pack template/);
  assert.deepEqual(prompts, []);
});
