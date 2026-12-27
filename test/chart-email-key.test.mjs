import test from 'node:test';
import assert from 'node:assert/strict';
import { findEmail } from '../src/chart/email.mjs';

test('a key the email finder prints never reaches the page', async () => {
  const env = { HUNTER_API_KEY: 'hunter/secret+1234', MILLIONVERIFIER_API_KEY: 'mv-secret-5678' };
  const command = [process.execPath, '-e', "console.error('refused: 401 for hunter/secret+1234 and key=hunter%2Fsecret%2B1234 and mv-secret-5678'); process.exit(1)", '--'];
  await assert.rejects(findEmail({ name: 'Dana Whitfield', domain: 'northwind.example', command, env }), (e) => {
    assert.match(e.message, /401/); assert.doesNotMatch(e.message, /secret/); return true;
  });
});
