import test from 'node:test';
import assert from 'node:assert/strict';
import { validAssignment, validDate, validId } from './validation.js';

const example = {
  id: '5310c437-e85c-4c87-971c-63b71cc5c033',
  title: 'Homework', course: 'CS 4800', due: '2026-10-19',
  hours: 3, difficulty: 3, weight: 20, progress: 0
};
test('accepts a valid assignment', () => assert.equal(validAssignment(example), true));
test('rejects impossible dates', () => {
  assert.equal(validDate('2026-02-30'), false);
  assert.equal(validDate('2026-10-19'), true);
});
test('rejects invalid fields', () => {
  for (const patch of [{ progress: 101 }, { hours: -2 }, { difficulty: 6 }, { title: '' }, { due: 'bad' }])
    assert.equal(validAssignment({ ...example, ...patch }), false);
});
test('requires UUID IDs', () => {
  assert.equal(validId(example.id), true);
  assert.equal(validId('123'), false);
});
