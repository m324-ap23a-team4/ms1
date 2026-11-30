import assert from 'node:assert/strict';
import { test } from 'node:test';

/** ABSICHTLICH ROT (team#14): fehlschlagender Test für den Fehlervergleich. Wird im nächsten Commit entfernt. */
test('Variantenvergleich: absichtlich fehlschlagender Test', () => {
  assert.equal(1 + 1, 3);
});
