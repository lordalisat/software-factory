// The skill lint: owned skills name capabilities, never one agent's tools, environment variables or folders.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Agent-specific wording, each with the neutral wording to use instead. */
const TERMS = [
  {
    kind: 'tool',
    pattern: /\b(AskUserQuestion|TodoWrite|TodoRead|WebFetch|WebSearch|NotebookEdit|ExitPlanMode|EnterPlanMode|MultiEdit|SlashCommand|apply_patch|update_plan|request_user_input)\b/,
    neutral: {
      AskUserQuestion: 'ask the person',
      request_user_input: 'ask the person',
      TodoWrite: 'keep a task list',
      TodoRead: 'keep a task list',
      update_plan: 'keep a task list',
      WebFetch: 'read the page',
      WebSearch: 'search the web',
      NotebookEdit: 'edit the notebook',
      ExitPlanMode: 'present the plan',
      EnterPlanMode: 'plan before changing anything',
      MultiEdit: 'edit the file',
      apply_patch: 'edit the file',
      SlashCommand: 'run the skill',
    },
  },
  {
    kind: 'tool',
    pattern: /\b(Agent|Task|Skill|Bash|Read|Write|Edit|Grep|Glob) tool\b/,
    neutral: {
      Agent: 'in a fresh context (a sub-agent where the agent has them)',
      Task: 'in a fresh context (a sub-agent where the agent has them)',
      Skill: 'run the skill by name',
      Bash: 'run the command',
      Read: 'read the file',
      Write: 'write the file',
      Edit: 'edit the file',
      Grep: 'search the code',
      Glob: 'find the files',
    },
  },
  {
    kind: 'environment variable',
    pattern: /\$?\{?\b((?:CLAUDE|CODEX|OPENCODE|PI_CODING_AGENT)_[A-Z0-9_]+)/,
    neutral: () => 'a path relative to the project root, or a value from the run contract',
  },
  {
    kind: 'folder',
    pattern: /(?:^|[\s`'"(~])((?:~\/)?\.(?:claude|codex|opencode|pi)\/)/,
    neutral: () => 'the project skills folder (.agents/skills/), or leave agent settings to its adapter',
  },
];

/**
 * Findings in the skills under each of `roots`: `{ file, line, term, kind, neutral, level }`,
 * `level` 'error' for owned skills and 'warning' for the upstream ones named in `upstream`.
 * Files under an `adapters` folder are exempt: they're where agent-specific wording belongs.
 */
export function lintSkills(roots, upstream = []) {
  return roots.filter(existsSync).flatMap((root) =>
    markdownFiles(root).flatMap((file) => {
      const skill = relative(root, file).split(sep)[0];
      const level = upstream.includes(skill) ? 'warning' : 'error';
      return readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((text, i) =>
          TERMS.flatMap(({ kind, pattern, neutral }) => {
            const match = text.match(pattern);
            if (!match) return [];
            const term = match[1];
            return [{ file, line: i + 1, term, kind, level, neutral: typeof neutral === 'function' ? neutral(term) : neutral[term] }];
          }),
        );
    }),
  );
}

function markdownFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === 'adapters' || entry.name === 'node_modules' ? [] : markdownFiles(path);
    return entry.name.endsWith('.md') ? [path] : [];
  });
}
