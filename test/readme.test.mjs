import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = new URL('..', import.meta.url); const readme = readFileSync(new URL('README.md', root), 'utf8');
test('the README shows what the demo really prints', () => {
  const shown = readme.match(/<!-- demo:start -->\n```text\n([\s\S]*?)\n```\n<!-- demo:end -->/)[1]; const dir = mkdtempSync(join(tmpdir(), 'bcm-readme-'));
  try {
    const recording = JSON.parse(readFileSync(new URL('fixtures/copperline/recording.json', root), 'utf8'));
    const r = spawnSync(process.execPath, ['bin/buying-committee-map.mjs', 'map', recording.company, '--domain', recording.domain, '--selling', recording.selling, '--recorded', 'fixtures/copperline', '--out', join(dir, 'a.account.json')], { cwd: root, encoding: 'utf8' });
    assert.ok(r.stdout.startsWith(shown), r.stdout + r.stderr);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('every file the README points to is here', () => {
  for (const [, f] of readme.matchAll(/\]\((?!https?:)([^)]+)\)/g)) assert.ok(readFileSync(new URL(f, root)).length, f);
});
