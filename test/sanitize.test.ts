import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

test('the private-context gate requires a successful listing and readable package files', () => {
  const valid = `echo '[{"files":[{"path":"README.md"}]}]'`;
  for (const command of [
    `${valid}; return 1`,
    'echo "[]"',
    'echo invalid',
    `echo '[{"files":[{"path":"missing-file-for-sanitize-test"}]}]'`,
  ]) {
    const result = spawnSync(
      'bash',
      ['-c', `npm() { ${command}; }; source "$0"`, 'scripts/sanitize-private-context.sh'],
      { encoding: 'utf8' },
    );
    assert.equal(result.error, undefined);
    assert.notEqual(result.status, 0, command);
    assert.doesNotMatch(result.stdout, /PASS/);
  }
});
