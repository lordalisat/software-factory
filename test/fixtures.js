import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const validManifest = `\
factory: 0.1.0
pack:
  name: pocock
  specs: .scratch/<feature>/spec.md
  criteria: ./scripts/criteria
  work:
    items: .scratch/<feature>/issues/NN-*.md
    done: "Status: resolved"
  entry: [/grill-with-docs, /to-spec, /to-tickets, /implement]
run:
  check: ./check
  serve: ./serve
  serve-stop: ./serve stop
  seed: ./seed
  test-one: ./check --one
  covered: ./covered
  ui: [390, 1280]
agents: [claude-code, codex, opencode, pi]
`;

/** A temp project dir, with factory.yaml holding `manifest` unless it is null. */
export function project(manifest = validManifest) {
  const dir = mkdtempSync(join(tmpdir(), 'factory-'));
  if (manifest !== null) writeFileSync(join(dir, 'factory.yaml'), manifest);
  return dir;
}
