// The run digest (spec decision 31): a mechanical summary of a run's transcripts, written when the run ends, with no
// agent. `factory retro` starts from it. It reads each session's stream-json transcript in the run folder, and each
// batch's journal for the time its stages took.

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Edit-run-fail cycles on one file, with no passing run between, that make a loop: twice is a red-green cycle. */
const LOOP = 3;

/** The lines of a failed command's output kept as its excerpt. */
const EXCERPT = 15;

/** The tools that change a file, and where their input names it. */
const EDITS = { Edit: 'file_path', MultiEdit: 'file_path', Write: 'file_path', NotebookEdit: 'notebook_path' };

/** What a shell's output says when a command isn't there. */
const NOT_FOUND = /command not found|: not found|^Exit code 127\b/m;

/** The skills `build` may invoke without being expected to: each only when the change calls for it. */
const OPTIONAL = ['experience-review', 'clean-up'];

/**
 * The skills a session of `kind` is expected to invoke, from the pack's `roles`: a planning session the next-batch
 * role's, and a batch's session `build`'s steps and those of the skills it hands on to, `implement-and-review` and
 * `open-pr`, which runs the close role (skills/build/SKILL.md).
 */
const expectedSkills = (kind, roles) =>
  (kind === 'plan'
    ? [roles['next-batch']]
    : ['build', roles['spec-check'], 'spec-review', 'implement-and-review', roles.implement, 'code-review', 'security-review', 'open-pr', roles.close]
  ).filter(Boolean);

/**
 * Write `<runDir>/digest.md` from the run's transcripts: repeated identical tool calls per session, commands that
 * failed or weren't found, edit-run-fail loops on one file, time and tokens per stage, and the skills each session
 * invoked against those expected of it, given the pack's `roles`. Returns the digest's path.
 */
export function writeDigest(runDir, { roles = {} } = {}) {
  const sessions = readRun(runDir, { roles });
  const list = (lines) => (lines.length ? lines.map((line) => `- ${line}`).join('\n') : 'none');
  const each = (pick) => list(sessions.flatMap((s) => pick(s).map((line) => `${s.name}: ${line}`)));

  const text = `# The digest of run ${runDir.split('/').at(-1)}

## Repeated tool calls

${each((s) => s.repeated.map(({ call, count }) => `${call}, ${count} times`))}

## Commands not found

${each((s) => s.failed.filter((f) => f.notFound).map((f) => `\`${f.command}\``))}

## Commands that failed

${each((s) => s.failed.filter((f) => !f.notFound).map((f) => `\`${f.command}\`: ${f.output}`))}

## Edit-run-fail loops

${each((s) => s.loops.map(({ file, count }) => `${file}, ${count} times`))}

## Time and tokens per stage

| session | stage | time | tokens in | tokens out |
| --- | --- | --- | --- | --- |
${sessions.flatMap((s) => s.stages.map((t) => `| ${s.name} | ${t.stage} | ${t.ms === undefined ? 'unknown' : duration(t.ms)} | ${t.input} | ${t.output} |`)).join('\n')}

## Skills

${each((s) => [
  [
    `invoked ${s.skills.invoked.join(', ') || 'none'}`,
    ...(s.skills.missing.length ? [`expected but not invoked: ${s.skills.missing.join(', ')}`] : []),
    ...(s.skills.unexpected.length ? [`not expected: ${s.skills.unexpected.join(', ')}`] : []),
  ].join('; '),
])}
`;
  const path = join(runDir, 'digest.md');
  writeFileSync(path, text);
  return path;
}

/**
 * What each of the run's sessions shows, as the digest lists it: `{ name, repeated, failed, loops, stages, skills }`,
 * each failed command with an `excerpt` of its output.
 */
export const readRun = (runDir, { roles = {} } = {}) =>
  transcripts(runDir).map(({ name, kind, path, journal }) => ({ name, ...readSession(path, kind, journal, expectedSkills(kind, roles)) }));

/** The run's sessions: each `<folder>/<session>.jsonl` one level down, with its batch's journal; not the checkouts. */
function transcripts(runDir) {
  return readdirSync(runDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .flatMap(({ name: folder }) => {
      const journal = join(runDir, folder, 'journal.jsonl');
      return readdirSync(join(runDir, folder))
        .filter((file) => file.endsWith('.jsonl') && file !== 'journal.jsonl')
        .sort()
        .map((file) => ({
          name: `${folder}/${file.slice(0, -'.jsonl'.length)}`,
          kind: folder === 'plan' ? 'plan' : 'build',
          path: join(runDir, folder, file),
          journal: existsSync(journal) ? readJsonl(journal) : [],
        }));
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/** The JSON lines of `path`, skipping any that aren't. */
function readJsonl(path) {
  return readFileSync(path, 'utf8')
    .split('\n')
    .flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
}

/** What one session's transcript shows. */
function readSession(path, kind, journal, expected) {
  const calls = new Map(); // the call's text → how many times
  const bash = new Map(); // tool_use id → command
  const failed = [];
  const edited = new Set(); // files edited since the last command
  const fails = new Map(); // file → edit-run-fail cycles in a row
  const loops = new Map(); // file → the longest run of them
  const invoked = [];
  const stages = new Map(); // stage → { input, output }
  const usage = new Map(); // message id → { stage, input, output }
  let stage = kind === 'plan' ? 'planning' : 'building';
  let durationMs;
  const stageOf = (name) => stages.get(name) ?? stages.set(name, { stage: name, input: 0, output: 0 }).get(name);
  stageOf(stage);

  for (const event of readJsonl(path)) {
    if (event.type === 'result' && event.duration_ms !== undefined) durationMs = event.duration_ms;
    const content = Array.isArray(event.message?.content) ? event.message.content : [];
    if (event.type === 'assistant' && event.message?.usage) {
      const { input_tokens = 0, cache_creation_input_tokens = 0, cache_read_input_tokens = 0, output_tokens = 0 } = event.message.usage;
      // One message streams as an event per content block, each with the message's usage: count it once.
      usage.set(event.message.id ?? usage.size, { stage, input: input_tokens + cache_creation_input_tokens + cache_read_input_tokens, output: output_tokens });
    }
    for (const part of content) {
      if (event.type === 'assistant' && part.type === 'tool_use') {
        const text = part.name === 'Bash' ? `Bash \`${part.input?.command}\`` : `${part.name} \`${JSON.stringify(part.input ?? {})}\``;
        calls.set(text, (calls.get(text) ?? 0) + 1);
        if (part.name === 'Bash') bash.set(part.id, part.input?.command);
        if (EDITS[part.name] && part.input?.[EDITS[part.name]]) edited.add(part.input[EDITS[part.name]]);
        if (part.name === 'Skill' && part.input?.skill) {
          stage = part.input.skill;
          stageOf(stage);
          if (!invoked.includes(stage)) invoked.push(stage);
        }
      }
      if (event.type === 'user' && part.type === 'tool_result' && bash.has(part.tool_use_id)) {
        const output = typeof part.content === 'string' ? part.content : (part.content ?? []).map((p) => p.text ?? '').join('\n');
        const notFound = NOT_FOUND.test(output);
        const failure = part.is_error || notFound;
        if (failure) failed.push({ command: bash.get(part.tool_use_id), notFound, output: output.split('\n')[0].slice(0, 200), excerpt: output.split('\n').slice(0, EXCERPT).join('\n') });
        for (const file of edited) {
          const count = failure ? (fails.get(file) ?? 0) + 1 : 0;
          fails.set(file, count);
          loops.set(file, Math.max(loops.get(file) ?? 0, count));
        }
        edited.clear();
      }
    }
  }
  for (const { stage: name, input, output } of usage.values()) {
    stageOf(name).input += input;
    stageOf(name).output += output;
  }

  const times = journal.length ? stageTimes(journal) : new Map([[kind === 'plan' ? 'planning' : 'building', durationMs]]);
  return {
    repeated: [...calls].filter(([, count]) => count > 1).map(([call, count]) => ({ call, count })),
    failed,
    loops: [...loops].filter(([, count]) => count >= LOOP).map(([file, count]) => ({ file, count })),
    stages: [...stages.values()].map((s) => ({ ...s, ms: times.get(s.stage) })),
    skills: {
      invoked,
      missing: expected.filter((skill) => !invoked.includes(skill)),
      unexpected: invoked.filter((skill) => !expected.includes(skill) && !OPTIONAL.includes(skill)),
    },
  };
}

/** The time each stage took, from a batch's journal: from the entry that started it to the next. */
function stageTimes(journal) {
  const times = new Map();
  const timed = journal.filter((entry) => entry.stage && entry.at);
  for (const [i, entry] of timed.entries()) {
    const next = timed[i + 1];
    if (next) times.set(entry.stage, (times.get(entry.stage) ?? 0) + (Date.parse(next.at) - Date.parse(entry.at)));
  }
  return times;
}

/** `ms` as minutes and seconds. */
const duration = (ms) => `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
