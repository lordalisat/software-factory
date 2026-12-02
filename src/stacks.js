// Stack templates (spec decision 22): for a stack the release has a template for, `factory init` scaffolds the
// run contract's `./check`, `./serve` and `./seed`, and `./dev`, through which they run in the devcontainer from the
// host, from `templates/stacks/<stack>/`, with the project's paths filled into each script's `{{blank}}`s. The first
// stack is .NET + React.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

export const STACK_SCRIPTS = ['check', 'serve', 'seed', 'dev'];

const SKIPPED = new Set(['node_modules', 'bin', 'obj', 'dist', 'build', '.git', '.factory', '.agents', '.claude']);
const DEPTH = 4;

/** The project's files up to `DEPTH` folders down, as paths relative to `cwd`, skipping build output and dependencies. */
function files(cwd, dir = cwd, depth = 0) {
  if (depth > DEPTH) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return SKIPPED.has(entry.name) ? [] : files(cwd, path, depth + 1);
    return entry.isFile() ? [relative(cwd, path)] : [];
  });
}

/** The database an ASP.NET Core project's EF Core provider names: postgres, sqlserver, sqlite or none. */
function databaseOf(csproj) {
  if (/Npgsql/i.test(csproj)) return 'postgres';
  if (/EntityFrameworkCore\.SqlServer|Microsoft\.Data\.SqlClient/i.test(csproj)) return 'sqlserver';
  if (/EntityFrameworkCore\.Sqlite|Microsoft\.Data\.Sqlite/i.test(csproj)) return 'sqlite';
  return 'none';
}

/** The name of the first connection string in the API's appsettings.json, or `Default`. */
function connectionOf(cwd, api) {
  try {
    return Object.keys(JSON.parse(readFileSync(join(cwd, api, 'appsettings.json'), 'utf8')).ConnectionStrings ?? {})[0] ?? 'Default';
  } catch {
    return 'Default';
  }
}

/**
 * The stack of the project at `cwd` that this release has a template for, with the blanks its scripts need:
 * `{ name, blanks }`, or undefined. .NET + React is one ASP.NET Core project (`Sdk="Microsoft.NET.Sdk.Web"`)
 * and one npm package that depends on react.
 */
export function detectStack(cwd) {
  const all = files(cwd);
  const read = (path) => readFileSync(join(cwd, path), 'utf8');
  const api = all.find((path) => path.endsWith('.csproj') && read(path).includes('Microsoft.NET.Sdk.Web'));
  const web = all.find((path) => {
    if (!path.endsWith('package.json')) return false;
    try {
      const { dependencies = {}, devDependencies = {} } = JSON.parse(read(path));
      return 'react' in dependencies || 'react' in devDependencies;
    } catch {
      return false;
    }
  });
  if (!api || !web) return undefined;
  const solution = all.find((path) => !path.includes('/') && /\.slnx?$/.test(path)) ?? api;
  return {
    name: 'dotnet-react',
    blanks: {
      solution,
      api: dirname(api),
      web: dirname(web),
      database: databaseOf(read(api)),
      connection: connectionOf(cwd, dirname(api)),
    },
  };
}

/** The text of `script` in `stack`'s template from release folder `root`, with the stack's blanks filled. */
export function stackScript(root, stack, script) {
  const template = readFileSync(join(root, 'templates', 'stacks', stack.name, script), 'utf8');
  return template.replace(/\{\{(\w+)\}\}/g, (blank, name) => stack.blanks[name] ?? blank);
}
