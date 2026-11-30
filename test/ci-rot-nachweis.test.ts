import assert from 'node:assert/strict';
import { test } from 'node:test';

/**
 * ABSICHTLICH ROT (Nachweis für team#10).
 *
 * Zeigt, dass die CI-Pipeline bei einem fehlerhaften Test abbricht und rot wird.
 * Wird im nächsten Commit wieder entfernt.
 */
test('CI-Nachweis: absichtlich fehlschlagender Test', () => {
  assert.equal(1 + 1, 3);
});
