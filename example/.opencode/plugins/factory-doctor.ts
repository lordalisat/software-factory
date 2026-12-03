// The factory's session hook for OpenCode (spec decision 14), written by `factory init` and `factory upgrade`.
// When a session is created it runs `factory doctor` at the release (or commit) factory.yaml pins, and shows any failure
// or warning as a toast. It never blocks the session: CI is the enforcement.
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The doctor's session-start report for the project in `dir`: `{ systemMessage }`, or null when all is well. */
async function doctor(dir) {
  const manifest = await readFile(join(dir, 'factory.yaml'), 'utf8');
  // The pin may be quoted, as init writes a commit.
  const pin = /^factory: *["']?([^\s"'#]+)/m.exec(manifest)?.[1];
  // A release's ref is its tag, v<version>; a commit pin, to try a fix before its release, is its own ref.
  const ref = pin?.includes('.') ? `v${pin}` : pin;
  const args = ['-y', '--allow-git=root', `github:lordalisat/software-factory#${ref}`, 'doctor', '--session-start'];
  const stdout = await new Promise((resolve, reject) =>
    execFile('npx', args, { cwd: dir }, (error, out) => (error ? reject(error) : resolve(out))),
  );
  return stdout.trim() ? JSON.parse(stdout) : null;
}

export const FactoryDoctor = async ({ client, directory }) => ({
  event: async ({ event }) => {
    if (event.type !== 'session.created') return;
    let report;
    try {
      report = await doctor(directory);
    } catch (error) {
      report = { systemMessage: `factory doctor didn't run: ${error.message}` };
    }
    if (!report) return;
    const variant = /^✗/m.test(report.systemMessage) ? 'error' : 'warning';
    await client.tui.showToast({ body: { message: report.systemMessage, variant } });
  },
});
